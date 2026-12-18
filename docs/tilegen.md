# 手绘卡通地块生成器 — 技术文档

> 适用范围：`tools/tilegen/` 下的全部脚本与 `assets/tiles/` 下的生成产物
> 最后更新：2026-12-18（柔和手绘风格 v3）

本文档说明这套零依赖 Node 地块生成器：它做什么、产物有哪些、视觉风格怎么定义、无缝与过渡拼接的数学原理、Tiled 角模式（Corner / Wang）16 块集的映射关系、如何调参、如何验证与扩展。

---

## 1. 概览

生成三种资产，全部 48×48、2D 俯视、手绘卡通风、无外部图像库（只用 `node:zlib` 自写 PNG 编码器）：

| 资产 | 说明 |
|---|---|
| 草地单块 `grass_48.png` | 48×48 无缝平铺的卡通草地地块 |
| 黄泥单块 `dirt_48.png` | 48×48 无缝平铺的卡通黄泥地块 |
| Tiled 角模式过渡集 `grass_dirt_wang.*` | 4×4 共 16 块（2 地形 × 4 角 = 2⁴）、带 `.tsx`（corner 型 Wang 集已预填）、演示地图 |

核心设计原则：

1. **无缝**：所有噪声、笔触、颗粒从构造上按 48 px 周期回绕，不依赖后期修边。
2. **可复现**：固定种子（默认 `20261218`）下输出逐字节确定；换种子得同风格变体。
3. **可组合**：地形画法集中在 `terrains.mjs`，单块脚本与过渡集脚本共用同一套函数，保证风格一致。
4. **Tiled 即用**：`.tsx` 显式写出每个 tile 的 `wangid`，导入 Tiled 即可用 Terrain Brush，无需手动画地形。

---

## 2. 快速开始

环境：Node.js（ESM，实测 v24；仅使用内置模块 `node:fs` / `node:path` / `node:url` / `node:zlib`）。

```powershell
# 单块草地
node tools/tilegen/grass_tile.mjs            # 默认种子 20261218
node tools/tilegen/grass_tile.mjs 7          # 同风格换种子

# 单块黄泥
node tools/tilegen/dirt_tile.mjs
node tools/tilegen/dirt_tile.mjs 7

# Tiled 角模式 16 块集（图集 + .tsx + 预览 + demo 地图）
node tools/tilegen/grass_dirt_wang.mjs
node tools/tilegen/grass_dirt_wang.mjs 7
```

耗时参考：单块脚本 < 0.5 s，16 块集约 3–4 s（每块都要画草和泥两套基底）。

调试开关（仅单块脚本）：

| 环境变量 | 效果 |
|---|---|
| `DEBUG_BASE=1` | 只画基底（跳过细节与颗粒），输出前缀改为 `dbg_base` |
| `DEBUG_BASE=2` | 跳过细节、保留颗粒，输出前缀 `dbg_base` |

```powershell
$env:DEBUG_BASE='1'; node tools/tilegen/dirt_tile.mjs; Remove-Item Env:\DEBUG_BASE
```

---

## 3. 产出文件

```
assets/tiles/
├── grass_48.png                  48×48   草地块本体（RGBA8）
├── grass_48_tiled_4x4.png        192×192 4×4 平铺预览（1:1）
├── grass_48_zoom_4x.png          384×384 2×2 平铺、4× 最近邻放大
├── grass_48_tile_8x.png          384×384 单块 8× 最近邻放大（审图用）
├── dirt_48.png                   48×48   黄泥地块本体
├── dirt_48_tiled_4x4.png         192×192
├── dirt_48_zoom_4x.png           384×384
├── dirt_48_tile_8x.png           384×384
├── grass_dirt_wang.png           192×192 4×4 图集 = 16 块 48×48
├── grass_dirt_wang.tsx                   Tiled tileset（corner Wang 集已填好）
├── grass_dirt_wang_tileset_2x.png 384×384 图集 2× 放大
└── grass_dirt_wang_demo.png      480×384 10×8 格示意地图（16 块全覆盖）
```

工具目录：

```
tools/tilegen/
├── lib.mjs               公共工具：周期噪声、PNG 编码、回绕画布、预览/接缝校验、颗粒收尾
├── terrains.mjs          两种地形的调色板与绘制函数（基底 + 细节）
├── grass_tile.mjs        单块草地脚本（薄封装）
├── dirt_tile.mjs         单块黄泥脚本（薄封装）
├── grass_dirt_wang.mjs   Tiled 角模式 16 块集脚本
└── README.md             速查（命令、输出、原理摘要）
```

`docs/tilegen.md`（本文件）为完整说明。

---

## 4. 视觉风格规格（柔和手绘 v3）

### 4.1 总原则

- **低饱和柔和配色**：以参考游戏截图（俯视卡通冒险地图）为基准——鼠尾草绿草地 + 浅沙色土路，整体偏灰、不刺眼。
- **宽缓斑块**：主色铺满后，用**宽过渡带**（约 0.14 宽度的 smoothstep）叠出大暗斑 / 大亮斑，并叠一层整体明度细斑驳（±3% 量级）；不追求赛璐璐式硬边。
- **静默小物件**：三叶小草丛（三叶草状）、细草枝、扁灰石、卵石、小土块、零星小白花；**全部不要重墨线轮廓**，靠「底色暗面 + 左上受光面」两三层软色阶表达体积。
- **软投影**：物件右下方向一个低透明度偏移投影（α 0.30–0.45），统一光源在左上。
- **干净表面**：纸纹颗粒压到极弱（见 4.5），不画裂纹、排线短划这类写实细节。
- **俯视 + 轻微 3/4 读法**：草叶向上扇形张开、物件受光面统一在左上、投影统一落在右下。

### 4.2 调色板（`terrains.mjs` 顶部 `GRASS` / `DIRT`）

**草地 `GRASS`**

| 键 | RGB | Hex | 用途 |
|---|---|---|---|
| `DEEP` | 118,150,82 | `#769652` | 暗斑、物件软投影、分界草侧贴边 |
| `MID` | 140,170,98 | `#8CAA62` | 主体色（鼠尾草绿，占大部分面积） |
| `LIGHT` | 156,184,112 | `#9CB870` | 受光大斑 |
| `WARM` | 172,196,126 | `#ACC47E` | 亮斑内的淡色高光斑、浅色散点 |
| `INK` | 80,110,60 | `#506E3C` | 深绿辅助色（v3 不再作粗墨线） |
| `BLADE` | 162,190,118 | `#A2BE76` | 草叶/草枝亮面笔触 |
| `TUFT` | 82,116,58 | `#52743A` | 三叶小草丛 / 草枝暗面笔触 |
| `TUFT_LIT` | 114,146,82 | `#729252` | 小草丛叶片受光面 |
| `STONE_BODY` | 168,171,156 | `#A8AB9C` | 扁石 / 卵石本体（暖灰） |
| `STONE_LIT` | 190,193,179 | `#BEC1B3` | 扁石受光顶 / 卵石高光 |
| `STONE_DK` | 132,136,120 | `#848878` | 扁石暗底 / 卵石暗面 |
| `PETAL` | 238,236,216 | `#EEECD8` | 小白花花瓣 |
| `POLLEN` | 230,204,126 | `#E6CC7E` | 花蕊 |

**黄泥 `DIRT`**

| 键 | RGB | Hex | 用途 |
|---|---|---|---|
| `DEEP` | 200,179,131 | `#C8B383` | 暗斑、深色散点 |
| `DAMP` | 183,160,114 | `#B7A072` | 深色湿斑、物件软投影 |
| `MID` | 217,195,144 | `#D9C390` | 主体色（浅沙色土路） |
| `LIGHT` | 227,208,161 | `#E3D0A1` | 受光大斑 |
| `WARM` | 240,224,182 | `#F0E0B6` | 亮斑内高光斑、浅色散点 |
| `INK` | 148,122,84 | `#947A54` | 深棕辅助色（v3 不再作粗墨线） |
| `CLOD` | 206,184,138 | `#CEB88A` | 小土块本体 |
| `CLOD_LIT` | 226,210,170 | `#E2D2AA` | 土块受光顶 |
| `CLOD_SHADE` | 182,158,116 | `#B69E74` | 土块暗沿（替代墨线） |
| `PEBBLE` | 196,190,172 | `#C4BEAC` | 卵石本体（浅色，暖灰） |
| `PEBBLE_LIT` | 220,214,198 | `#DCD6C6` | 卵石受光面 |
| `PEBBLE_DK` | 166,158,136 | `#A69E88` | 卵石本体（深色变体） |

**角模式过渡带专用色**（`grass_dirt_wang.mjs`）：

| 常量 | RGB | 说明 |
|---|---|---|
| `C_EDGE_INK` | 100,114,70 | 分界细软描边（柔和棕绿，低透明度，不是重墨线） |
| `C_EDGE_SHADOW` | 176,150,108 | 草缘投在泥土上的窄幅软阴影 |
| `C_RIM_LIGHT` | 166,192,124 | 草侧更内层的淡亮边 |
| （草侧贴边） | = `GRASS.DEEP` (118,150,82) | 紧贴分界线的草侧深色贴边，见 7.5 |

### 4.3 基底配方（两种地形同构）

1. **域扭曲**：`uu = u + 0.16·(pnoise(u,v,2,seed+411) − 0.5)`，`vv` 同理（种子 +433）。
2. **场**：`m = fbm(uu, vv, freq=2, octaves=2, seed+11)` —— 只要大块简单形状。
3. **自动色阶**：对整张 192×192 超采样网格求均值/标准差，`z = (m−mean)/std`，`M = clamp01(0.5 + 0.34·z)`。任何种子色调分布均衡。
4. **柔和档位**（宽阈值区间 → 柔边大斑块，不再硬边平涂）：
   - `t1 = smooth(0.28, 0.42, M)` → `DEEP → MID`；
   - `t2 = smooth(0.60, 0.74, M)` → `MID → LIGHT`；
   - 中间约一半面积为 `MID`，两端各约 20% 为 `DEEP` / `LIGHT` 大斑，过渡带宽 0.14 形成手绘晕染边。
5. **整体明度细斑驳**：`mott = (fbm(u,v,6,2,seed+307) − 0.5)·0.06`（草地）/ `·0.05`（泥土），`col = col·(1 + mott)`（三通道同乘，轻微起伏避免大面积死平）。
6. **亮斑内高光斑**：`n3 = clamp01(0.5 + (fbm(u,v,4,1,seed+203) − 0.5)·3.4)`，`t3 = smooth(0.58,0.78,n3)·t2`，混入 `WARM` ×0.55（草地与泥土同）。
7. **泥土额外软湿斑**：`nD = clamp01(0.5 + (fbm(uu,vv,3,1,seed+321) − 0.5)·2.6)`，`damp = smooth(0.56,0.80,nD)·(1−t2)`，混入 `DAMP` ×0.45。

### 4.4 细节物件配方

> v3 约定：所有物件都用 `maskDisc / maskEllipse + maskFlush` 做「暗底 → 本体 → 左上受光面」的软色阶，**不使用不透明墨线环**；投影均为低透明度偏移软圆盘。

**草地细节** `paintGrassDetails(rng)`（全部经回绕绘制）

| 物件 | 数量 | 关键参数 |
|---|---|---|
| 三叶小草丛 `drawClover` | 抖动 2×2 网格每格 20% 跳过，格内 55% 概率三叶草 / 否则草枝；**另加 2 丛** `placeSpaced`（环面间距 ≥11） | scale 1.35–1.80（额外丛 1.15–1.50）；3 片圆叶绕心 120° 分布（距心 1.15·scale，叶半径 1.22·scale·(0.9–1.15)）+ 中心 0.78·rad 补心 → `TUFT` α0.96；每叶左上偏移 (0.36,0.42)·scale 的 0.50·rad 受光面 → `TUFT_LIT` α0.85；中心深色凹点 0.30·rad `DEEP` α0.55；底部 `DEEP` 软投影 α0.32 |
| 细草枝 `drawSprig` | 同上（未被选为三叶草时） | 2–3 片叶，扇形半角 0.42–0.58；叶长 (4.6+2.0·rand)·scale；暗面笔触 `TUFT` `0.84→0.18 ×scale` α0.92，亮面笔触 `BLADE` `0.40→0.09 ×scale`（向右上偏 0.24/0.12）α0.9；底部 `DEEP` 软投影 α0.30 |
| 小“v”草 tick `drawTick` | 5 | 2 根短叶，长 2.9–4.2；暗面 `TUFT` `0.62→0.16` α0.9 + 亮面 `BLADE` `0.34→0.09` α0.85 |
| 散点 | 9 | 半径 0.5–1.2；`DEEP` / `WARM` 各半；alpha 0.35 |
| 扁灰石 `drawGrassStone` | 1（环面间距 ≥14，且避开草丛中心） | 旋转椭圆 rx 3.6–4.6、ry 1.9–2.4（±0.45 rad）；`DEEP` 软投影 α0.40 → 暗底 `STONE_DK` α0.85 → 本体 `STONE_BODY` α0.95（左上偏 0.28/0.34）→ 受光顶 `STONE_LIT` α0.75（0.46/0.40 rx/ry，偏 0.55/0.62） |
| 小卵石 `drawGrassPebble` | 2（间距 ≥8） | s 0.95–1.30；`DEEP` 投影 α0.40 → `STONE_DK` r=1.00s α0.9 → `STONE_BODY` 0.80s（偏 0.14/0.18s）→ `STONE_LIT` 0.40s（偏 0.32/0.36s）α0.9 |
| 小白花 | 1 | 4 片 `PETAL` 花瓣（r 0.48，距心 0.82，角度随机转 ±0.5 rad）α0.88 + `POLLEN` 花蕊 r 0.34 |

**泥土细节** `paintDirtDetails(rng)`

| 物件 | 数量 | 关键参数 |
|---|---|---|
| 软压实斑 | 5 | 半径 1.6–3.8；`DEEP` 60% / `WARM` 40%；alpha 0.22（大面积轻微明暗斑） |
| 小土块 `drawClod` | 2，环面间距 ≥11 | s 0.95–1.30；2–3 个圆并集（半径 (0.68–1.06)·s，圆心散布 ≤0.45s）；`DAMP` 软投影 α0.45（偏 0.45/0.60s）→ 暗沿 `CLOD_SHADE` 外扩 +0.14s α0.9 → 本体 `CLOD`（偏 0.12/0.16s）→ 受光顶 `CLOD_LIT` 0.48r 偏 (0.34,0.46)s α0.95 |
| 小卵石 `drawDirtPebble` | 4（间距 ≥7.5）+ 1 小（间距 ≥6） | 大 s 0.85–1.25（30% 深色变体），小 s 0.6；旋转椭圆（拉伸 ±20%）；`DAMP` 软投影 α0.45（偏 0.55/0.65s）→ 本体 `PEBBLE`/`PEBBLE_DK` α0.95 → 受光椭圆 (0.66·rx × 0.58·ry) 偏 (0.24,0.30)s → `PEBBLE_LIT`（深色变体用 `PEBBLE`）α0.9 |
| 散点 | 12 | 半径 0.35–0.85；`DEEP` 55% / `WARM` 45%；alpha 0.4 |

**不画**：裂纹、排线短划、细碎沙粒（写实 v1 有，v2 起已删除）；v3 也不再画重墨线轮廓。

### 4.5 纸纹颗粒

收尾由 `finishWithGrain({seed, grainAmp, fibreAmp, warmAmp})`（`lib.mjs`）在盒式下采样后的 48×48 上叠加，三个噪声全部周期性：

```
grain = hash2(x, y, seed+901) − 0.5      // 逐像素纸纹
fibre = pnoise(u, v, 12, seed+733) − 0.5 // ~4px 纤维斑
warm  = pnoise(u, v, 5, seed+551) − 0.5  // 低频色温漂移

lum = 1 + grain·grainAmp + fibre·fibreAmp
r' = r·lum + warm·warmAmp
g' = g·(1 + grain·0.07 + fibre·0.05)
b' = b·lum − warm·(warmAmp·7/9)
```

| 脚本 | grainAmp | fibreAmp | warmAmp |
|---|---|---|---|
| `grass_tile.mjs` | **0.02**（v1: 0.085, v2: 0.035） | **0.012**（0.06 / 0.02） | **2**（9 / 3） |
| `dirt_tile.mjs` | **0.025**（0.10 / 0.04） | **0.015**（0.07 / 0.025） | **3**（10 / 4） |
| `grass_dirt_wang.mjs` | 纯泥块 0.025，其它 0.02 | 0.015 / 0.012 | 3 / 2 |

---

## 5. 架构与模块

### 5.1 依赖关系

```
grass_tile.mjs ─┐
dirt_tile.mjs  ─┼─► terrains.mjs ─► lib.mjs
grass_dirt_wang.mjs ─┘
```

### 5.2 `lib.mjs` API

常量：`TILE = 48`，`SS = 4`（超采样倍率），`W = TILE·SS = 192`（超采样画布边长）。

| 类别 | 导出 | 说明 |
|---|---|---|
| 数学 | `clamp01`, `clamp255`, `lerp`, `smooth(e0,e1,x)`, `mix(c1,c2,t)` | `smooth` 是平滑步进（smoothstep）；`mix` 是 RGB 三通道 lerp |
| 随机/噪声 | `mulberry32(seed)` | 32 位 PRNG，返回 [0,1) 生成器（细节散布用） |
| | `hash2(ix, iy, seed)` | 整数晶格哈希 → [0,1)，用于逐像素颗粒与噪声梯度 |
| | `pnoise(u, v, freq, seed)` | **周期性梯度（Perlin 型）噪声**，`freq` 必须为整数；输出 [0,1] |
| | `fbm(u, v, freq, octaves, seed, gain=0.5)` | 多个倍频 `pnoise` 叠加，频率逐倍翻（仍为整数→仍周期） |
| PNG | `encodePNG(w, h, rgba)` | 手写编码器：RGBA8、filter 0、`zlib.deflateSync(level 9)`、标准 CRC32 |
| 画布 | `canvas` | 共享 Float32 超采样画布（`W×W×3`，单位 RGB 0–255） |
| | `wrapIdx(x, y)` | 坐标按画布尺寸取模 → 回绕索引 |
| 描边 | `stamp(cx, cy, r)` + `flush(color, alpha)` | 锥形笔触：先往“逐笔蒙版”里累积软圆盘覆盖率（取 max），再**一次性**按 alpha 合成到画布（避免沿笔触重复叠加变浓），合成后清空蒙版 |
| 形状 | `maskDisc(cx,cy,r)` / `maskEllipse(cx,cy,rx,ry,rot)` / `maskFlush(color,alpha)` | 多 stamp 形状共用一个临时蒙版（土块多圆并集、椭圆卵石），一次合成 |
| | `paintDisc(cx, cy, r, color, alpha)` | 单个软圆盘直接合成（居中覆盖率 = clamp01(r·SS − d + 0.5)，抗锯齿边宽 0.5 个采样像素） |
| | `traceStroke(p0, p1, p2, r0, r1)` | 二次贝塞尔锥形笔触（步长 0.4 采样像素，半径按 t^0.85 从 r0 收到 r1），输出到 `stamp` 蒙版 |
| | `bladeCurve(bx, by, ang, len, bend)` | 由基点、角度、长度、侧弯量生成 3 个贝塞尔控制点 |
| 预览 | `tileImage(tile, nx, ny)`、`scaleNearest(img, w, h, s)` | 平铺预览、最近邻放大 |
| 校验 | `seamReport(tile)`、`logSeamReport(tile)` | 接缝指标（见 6.5） |
| 输出 | `writeTileSet(outDir, prefix, tile)` | 写 `<prefix>.png` + `_tiled_4x4` + `_zoom_4x` + `_tile_8x` |
| 收尾 | `finishWithGrain({seed, grainAmp, fibreAmp, warmAmp})` | 4×4 盒式下采样 + 周期颗粒（见 4.5），返回 48×48 RGBA 字节数组 |

### 5.3 `terrains.mjs` API

- `GRASS`、`DIRT`：调色板常量对象。
- `paintGrassBase(seed)` / `paintDirtBase(seed)`：把 48×48 基底画满到 `canvas`（192×192 采样）。
- `paintGrassDetails(rng)` / `paintDirtDetails(rng)`：在已有基底之上绘制细节（依赖传入的 PRNG，故可换种子/按图块变化）。
- `drawClover`、`drawSprig`、`drawTick`：导出的草地小物件绘制函数（三叶小草丛 / 细草枝 / 小 tick，也可被扩展脚本复用）。

### 5.4 绘制管线（每个 48×48 地块）

```
paintXBase(seed)          → canvas（192×192 超采样基底）
paintXDetails(rng)        → canvas 上叠加细节（软圆盘/贝塞尔笔触/椭圆等）
finishWithGrain(...)      → 4×4 盒式下采样 → 48×48 → 叠周期颗粒 → RGBA 字节
writeTileSet / 图集拼装    → PNG
```

抗锯齿策略：所有图元在 192×192 画出，软 0.5–1 采样像素边缘 + 盒式下采样即得平滑边缘；无需解析式 AA。

---

## 6. 无缝原理

### 6.1 周期梯度噪声 `pnoise`

- 把单位正方形 `(u,v)∈[0,1)²` 映射到 `freq×freq` 整数晶格；晶格点 `(ix, iy)` 的梯度角来自 `hash2(ix mod freq, iy mod freq, seed)`。
- 因为坐标取模，`u=0` 与 `u=1`（即像素 48 与 0）处的值、梯度完全一致 → 噪声在 48 px 上首尾相接。
- 用梯度噪声而非值噪声：值噪声等值线带轴对齐的方块感，梯度噪声轮廓圆滑（这也是 v1→v2 之前就做过的替换）。
- `fbm` 的倍频频率保持整数（freq→2·freq→…）→ 叠加后仍然周期。

### 6.2 周期域扭曲

基底噪声用 `pnoise(u,v,2,…)` 生成的偏移去扭曲采样坐标（偏移本身周期），扭曲后仍以 48 px 为周期，只让色块轮廓更有机、更像笔刷。

### 6.3 回绕绘制

- `stampInto` / `paintDisc` / `maskEllipse` 的写入索引一律经过 `wrapIdx`（`x mod W`、`y mod W`）。跨边界的图元会“从对側冒出来”，在相邻图块里严丝合缝接续。
- 细节摆放：草地的 tuft 用抖动网格（自带边界内聚）；泥土的土块/卵石用 `placeSpaced(rng, placed, minDist)`，距离按**环面距离**算（`torusDist`，>24 px 时取 48−d），因此间距跨接缝也成立。

### 6.4 周期颗粒与色温漂移

`finishWithGrain` 的三个叠加项均在 48 px 上周期：`grain` 是 `hash2(x mod 48, y mod 48)`；`fibre`、`warm` 是整数频率的 `pnoise`。所以同一 seed 下任意两块相同地形的图块颗粒完全对齐（这是角模式 16 块共用 seed 的基础，见 7.6）。

### 6.5 接缝校验指标

`seamReport(tile)` 定义（在最终 48×48 RGBA 上）：

- 接缝差 `hSeam` = 左右边界的平均逐像素色差：`mean_y |px(47,y) − px(0,y)|`；
- 内部差 `hInner` = 所有内部相邻列的平均差：`mean_{x∈[0,46], y} |px(x,y) − px(x+1,y)|`；
- 比值 `ratio = hSeam / hInner`。同分布白噪的期望比值 ≈ 1；**明显大于 1 才说明有可见接缝**（<1 表示接缝处比内部还平滑）。纵向同理。

当前结果（默认种子）：

| 地块 | 横向 ratio | 纵向 ratio |
|---|---|---|
| `grass_48.png` | 0.72 | 1.22 |
| `dirt_48.png` | 1.00 | 0.77 |

> 草地纵向 1.22 略大于 1 是因为三叶草丛/卵石恰好跨在上下接缝上（跨缝图元在 seam 差分里算作大色差），属于统计量正常波动；4×4 平铺预览中接缝处无任何异常（构造上是回绕绘制）。

另外 4×4 平铺预览（`*_tiled_4x4.png` / `*_zoom_4x.png`）供目检：任何裁剪错误/接缝都会在其中显形。角模式集用 10×8 的 demo 地图（`grass_dirt_wang_demo.png`）做同样的目检，并打印 16 块的使用次数以确认全覆盖。

---

## 7. Tiled 角模式（Corner / Wang）16 块集

### 7.1 依据（Tiled 源码）

查阅 `mapeditor/tiled` 的 `src/libtiled/wangset.h` / `wangset.cpp`：

- `WangId::Index` 8 槽顺序：`0=Top, 1=TopRight, 2=Right, 3=BottomRight, 4=Bottom, 5=BottomLeft, 6=Left, 7=TopLeft`。
- `cornerColor(i)`：`0=右上, 1=右下, 2=左下, 3=左上`。
- 颜色编号 1-based：`WangSet::colorAt(index) = mColors.at(index - 1)`，**0 表示空（unset）**。corner 型集合的 4 个边槽写 0。
- `WangSet::templateWangIdAt(n)`（2 色 corner 模板）：从 `i = 3`（左上）到 `i = 0`（右上）依次取位 → **index n 的四角编码 = TL×8 + BL×4 + BR×2 + TR×1**，每个角取值 0/1（+1 后得到颜色编号 1/2）。

文档（`Using Terrains`）确认：“Corner Set: Tiles that needs to match neighboring tiles at their corners… A complete set with 2 terrains has 16 tiles.”

### 7.2 本图集的约定

- 2 种地形颜色：**1 = Dirt**（`#d9c390`），**2 = Grass**（`#8cae62`）。
- tile index `n`（0–15）四角色位：`tl=(n>>3)&1`、`bl=(n>>2)&1`、`br=(n>>1)&1`、`tr=n&1`，bit 1 = 草，0 = 土。
- 图集图 `grass_dirt_wang.png` 4 列行主序：tile n 位于 `(n%4, ⌊n/4⌋)`，每块 48×48，整图 192×192。
- `.tsx` 里每个 tile 的 `wangid = "0,{1+tr},0,{1+br},0,{1+bl},0,{1+tl}"`。

### 7.3 16 块映射表

| index | 图集位置 (行,列) | TL / TR / BR / BL | 布局 | wangid |
|---|---|---|---|---|
| 0 | 0,0 | 土 / 土 / 土 / 土 | 纯泥土 | `0,1,0,1,0,1,0,1` |
| 1 | 0,1 | 土 / 草 / 土 / 土 | 单角草（右上） | `0,2,0,1,0,1,0,1` |
| 2 | 0,2 | 土 / 土 / 草 / 土 | 单角草（右下） | `0,1,0,2,0,1,0,1` |
| 3 | 0,3 | 土 / 草 / 草 / 土 | 右侧草 | `0,2,0,2,0,1,0,1` |
| 4 | 1,0 | 土 / 土 / 土 / 草 | 单角草（左下） | `0,1,0,1,0,2,0,1` |
| 5 | 1,1 | 土 / 草 / 土 / 草 | 对角草 TR+BL | `0,2,0,1,0,2,0,1` |
| 6 | 1,2 | 土 / 土 / 草 / 草 | 下侧草 | `0,1,0,2,0,2,0,1` |
| 7 | 1,3 | 土 / 草 / 草 / 草 | 三角草（缺左上） | `0,2,0,2,0,2,0,1` |
| 8 | 2,0 | 草 / 土 / 土 / 土 | 单角草（左上） | `0,1,0,1,0,1,0,2` |
| 9 | 2,1 | 草 / 草 / 土 / 土 | 上侧草 | `0,2,0,1,0,1,0,2` |
| 10 | 2,2 | 草 / 土 / 草 / 土 | 对角草 TL+BR | `0,1,0,2,0,1,0,2` |
| 11 | 2,3 | 草 / 草 / 草 / 土 | 三角草（缺左下） | `0,2,0,2,0,1,0,2` |
| 12 | 3,0 | 草 / 土 / 土 / 草 | 左侧草 | `0,1,0,1,0,2,0,2` |
| 13 | 3,1 | 草 / 草 / 土 / 草 | 三角草（缺右下） | `0,2,0,1,0,2,0,2` |
| 14 | 3,2 | 草 / 土 / 草 / 草 | 三角草（缺右上） | `0,1,0,2,0,2,0,2` |
| 15 | 3,3 | 草 / 草 / 草 / 草 | 纯草地 | `0,2,0,2,0,2,0,2` |

### 7.4 `.tsx` 结构

```xml
<?xml version="1.0" encoding="UTF-8"?>
<tileset version="1.10" tiledversion="1.12.2" name="grass_dirt_wang"
         tilewidth="48" tileheight="48" tilecount="16" columns="4">
 <image source="grass_dirt_wang.png" width="192" height="192"/>
 <wangsets>
  <wangset name="Ground" type="corner" tile="-1">
   <wangcolor name="Dirt"  color="#d9c390" tile="-1" probability="1"/>
   <wangcolor name="Grass" color="#8cae62" tile="-1" probability="1"/>
   <wangtile tileid="0" wangid="0,1,0,1,0,1,0,1"/>
   <!-- …15 条，见 7.3 表… -->
  </wangset>
 </wangsets>
</tileset>
```

注意：`wangcolor` 顺序决定 1-based 编号，Dirt 必须排在第一个（编号 1）、Grass 第二个（编号 2）。

### 7.5 过渡场、距离场与描边合成

**(a) 分界场（`buildField`）**——对超采样像素 `(px,py)`：

```
sx = ease((px+0.5)/W),  sy = ease((py+0.5)/W)        ease(t)=3t²−2t³
top = lerp(tl, tr, sx);  bot = lerp(bl, br, sx)
B   = lerp(top, bot, sy)                              // 四角位 0/1 的缓动双线性
F   = B + AMP · wobble(u,v)                           // 周期抖动
```

- `wobble(u,v) = (pnoise(u,v,2,SEED+811)−0.5) + 0.3·(pnoise(u,v,4,SEED+823)−0.5)`，u/v 为瓦片归一化坐标 → **周期（首尾相接）**。v2 相比 v1 降低了高频占比（0.5/5 倍频 → 0.3/4 倍频），轮廓更平滑；v3 沿用同一曲线。
- `AMP = min(0.72, 0.42 / max|wobble|)`：保证纯色块 `B=0` 或 `B=1` 时 `|AMP·wobble| ≤ 0.42 < 0.5`，不会被噪声“咬”出脏边。默认种子下 `max|wobble| = 0.369`、`AMP = 0.72`、最大抖动项 0.266。
- 等值线 `F = 0.5` 即草/泥分界。特性形状：单角 → 约四分之一圆鼓包；上下/左右两侧 → 中带波浪；对角 → 中心相交的 X 形曲线；三角 → 缺角圆鼓包。

**(b) 有符号距离（`dArr`）**：对 `F` 用中心差分求梯度，换算到“每地块像素”单位：

```
fx = (F[x+1] − F[x−1])·SS/2 ,  fy = (F[y+1] − F[y−1])·SS/2
g  = max(hypot(fx,fy), 1e-4)
d  = clamp((F − 0.5)/g, −50, +50)     // 单位：地块像素；>0 为草侧
```

**(c) 合成（`composeMixed`）**，按顺序对每个超采样像素：

| 步骤 | 公式 | 颜色 / 强度 |
|---|---|---|
| 草/泥覆盖率 | `M = clamp01(d·SS + 0.5)` | 边缘宽 1 采样像素的抗锯齿轮廓 |
| 混合 | `c = lerp(dirt, grass, M)` | — |
| 软阴影（泥土侧） | `sh = smooth(−3.2, −0.9, d)·(1−M)` | 混入 `C_EDGE_SHADOW` ×0.45；约 2 px 宽、外沿柔化 |
| 细软分界线 | `ink = smooth(−1.0, −0.35, d) · smooth(1.05, 0.45, d)` | 混入 `C_EDGE_INK` ×0.75；柔边约 2 px、核心 <1 px（低透明度，不是重墨线） |
| 草侧深色贴边 | `fringe = smooth(0.35, 0.9, d) · smooth(2.6, 1.5, d)` | 混入 `GRASS.DEEP` ×0.42；紧贴分界线的暗绿窄带 |
| 草侧淡亮边 | `rim = smooth(2.4, 3.1, d) · smooth(4.4, 3.6, d)` | 混入 `C_RIM_LIGHT` ×0.30；更内层的很淡亮边 |

**(d) 压边草枝（`drawEdgeBlades`）**：沿草缘分两步扫描采样网格（步长 3 采样像素）：

- 候选条件：`d ∈ [0.25, 0.95]`（分界线草侧）、`rng() ≤ 0.34`、与已有根部环面距离 ≥ 8、每块最多 5 枝；
- 方向：`−∇F`（由草指向泥土），抖 ±0.3 rad；长 2.4–4.0 px，侧弯 ±0.5；
- 双笔触（无墨线）：暗面 `TUFT` `traceStroke(0.62→0.16)` α0.95 + 亮面 `BLADE` `traceStroke(0.30→0.08)` α0.9（向右上偏 0.22/0.12）。草枝从分界线探到泥土上，构成柔和“草压边”。

### 7.6 共用基底与颗粒（消除拼块色差）

每块的两个地形层都调用同一 `seed = SEED`：

- `paintGrassBase(SEED)`、`paintDirtBase(SEED)` → 所有图块的草基底/泥基底**逐像素相同**，任意两块接在一起底色斑块无缝对齐；
- `finishWithGrain({ seed: SEED, ... })` → 颗粒/色温漂移也逐像素相同；
- 细节散布（草 tuft、石子、土块）使用按块派生的 PRNG：
  - 草细节 `mulberry32(SEED ^ 0x9e3779b9)`（纯草块 n=15），否则 `mulberry32((SEED + n·7919) ^ 0x9e3779b9)`；
  - 泥细节同理的 `0x5bd1e995`；压边草叶 `mulberry32((SEED + n·7919) ^ 0x3c6ef372)`。

结果：**tile 15 与 `grass_48.png`、tile 0 与 `dirt_48.png` 逐字节一致**；混合块里被裁切的细节也会沿轮廓干净截断。

### 7.7 为什么相邻图块必然接上

设两块左右相邻：左块 A 的右边缘两角 `(TR, BR)`，右块 B 的左边缘两角 `(TL, BL)`。在 Tiled corner 模式里相邻格共享这两个顶点，因此 `A.TR = B.TL`、`A.BR = B.BL`。

- 沿共享边 `x → 48⁻`（A）与 `x → 0⁺`（B）：
  - A 侧 `B_A → lerp(TR, BR, sy)`（sx→1）；
  - B 侧 `B_B → lerp(TL, BL, sy)`（sx→0）；
  - 代入角相等 → 两侧的 `B` 作为 `y` 的函数**完全相同**；
- `wobble(u,v)` 是瓦片周期的 → 两侧在对应 `y` 上取到**同一个** `wobble` 值；
- 因此 `F` 沿共享边相同 → 等值线 `F=0.5` 的穿越点、墨线/阴影/亮边带的位置全部一致；上下相邻同理。
- 对角线 tile（TL+BR 或 TR+BL）的 X 形在中心汇合，四个角值分别匹配相邻的侧向/角块，同样满足边一致性。

推论：只要地图的顶点地形网格合法（每个顶点一个值），任意相邻图块拼接的过渡线都是连续曲线——这正是 demo 地图验证的内容。

### 7.8 单块构建流程（`buildTile(n)`）

```
1. 若 n≠0：canvas←0；paintGrassBase(SEED)；存 grassBuf；paintGrassDetails(rngG)；存 grassBuf
2. 若 n≠15：canvas←0；paintDirtBase(SEED)；存 dirtBuf；paintDirtDetails(rngD)；存 dirtBuf
3. n=15 → canvas←grassBuf；n=0 → canvas←dirtBuf
   否则：buildField(四角) → composeMixed() → drawEdgeBlades(rngB)
4. finishWithGrain({seed:SEED, 泥块用 (.025,.015,3) 否则 (.02,.012,2)})
5. 拼入 192×192 图集；输出 .tsx；拼 10×8 demo 地图并统计 16 块使用次数
```

### 7.9 demo 地图

`buildDemo(tiles)` 用 `(CW+1)×(CH+1) = 11×9` 的**顶点网格**（顶点为草/土）生成 10×8 格（480×384）地图：每格 `n = TL·8 + BL·4 + BR·2 + TR`。图案由三部分组成，保证 16 块全部出现（输出统计：`0:10 1:7 2:3 3:1 4:1 5:3 6:3 7:3 8:5 9:4 10:2 11:7 12:5 13:4 14:2 15:20`）：

- 顶部草带 + 波浪边界：`vy < 4.4 + 1.15·sin(0.8vx+0.4) + 0.45·sin(1.9vx+1.2)`；
- 草带内泥土空地：圆心 (6.6, 1.2)、半径 1.5；
- 泥土里的草岛：对角对 `(2,6)(3,7)`、反对角对 `(5,6)(4,7)`、L 形 `(7,6)(8,6)(8,7)`；
- 草带内的泥点：单顶点洞 `(2,2)`、竖槽 `(4,1)(4,2)`。

---

## 8. 在 Tiled 中使用

1. 把 `assets/tiles/grass_dirt_wang.tsx`（与同目录的 `.png`）放进工程/地图旁。
2. 打开地图 → 侧栏 *Tilesets* → **New Tileset… → “Add External Tileset” 指向该 `.tsx`**（也可直接把 `.tsx` 拖进地图窗口）。
3. 打开 tileset 编辑页可见 *Terrain Sets* 已有一个 **Ground (Corner)** 集，含 **Dirt**、**Grass** 两种地形色，且 16 个 tile 的角标已全部填好（来自 `.tsx` 的 `wangtile` 条目）——无需手动画地形。
4. 回到地图，选 **Terrain Brush**，选 Dirt 或 Grass，直接涂抹：
   - Tiled 会按角点自动挑选 16 块中的正确图块；
   - 修改时会自动修补邻近图块；
   - corner 模式的编辑粒度是**顶点（格点）**：一刷会改动相邻 1–4 格的四角归属。
5. 可选项：Tileset 属性里启用 *Flip/Rotate* 可额外获得镜像变体（本图集带上左光源与右下投影，建议保持禁用，或仅启用水平翻转）。

`.tsx` 关键属性（Tiled 1.5+，格式版本写 1.10）：

```xml
<tileset version="1.10" tiledversion="1.12.2" name="grass_dirt_wang"
         tilewidth="48" tileheight="48" tilecount="16" columns="4">
  <image source="grass_dirt_wang.png" width="192" height="192"/>
  <wangsets>
    <wangset name="Ground" type="corner" tile="-1">
      <wangcolor name="Dirt" color="#d9c390" tile="-1" probability="1"/>
      <wangcolor name="Grass" color="#8cae62" tile="-1" probability="1"/>
      …16 条 wangtile…
```

若其它引擎需要 code 形式的 Wang 数据，可参考 7.3 表格自建映射；`grass_dirt_wang_demo.png` 的拼接规则即最小示例（`n = TL·8 + BL·4 + BR·2 + TR`）。

---

## 9. 调参手册

“想改什么 → 改哪里”速查（全部都在 `tools/tilegen/` 下）：

| 目标 | 位置 | 具体 |
|---|---|---|
| 整体配色（更亮/更灰） | `terrains.mjs` 顶部 `GRASS` / `DIRT` | 改 RGB 常量，三套图同步生效；`.tsx` 的 `wangcolor` 颜色只影响 Tiled 面板显示，可同步改 |
| 斑块更硬/更软 | `paintGrassBase`、`paintDirtBase` | `t1 = smooth(0.28,0.42,M)`、`t2 = smooth(0.60,0.74,M)`：收窄区间→更接近平涂，放宽→更晕染；`·0.34` 控制斑块覆盖比例 |
| 斑块更大/更少 | 同上 | `fbm(uu,vv,2,2,…)` 改 `fbm(uu,vv,1,2,…)`（更大），或改 `octaves` |
| 整体明度斑驳强弱 | 同上 | `mott` 的 `·0.06`（草）/`·0.05`（泥），设 0 关闭 |
| 三叶草丛/草枝密度 | `paintGrassDetails` | 网格 `cells = 2`、跳过率 `0.20`、三叶草概率 `0.55`、额外丛 `for (2)` + 间距 `11`；缩放 `1.35 + rng()*0.45` |
| 三叶草丛更粗/更细 | `drawClover` | 叶距 `1.15*scale`、叶径 `1.22*scale`、受光面 `rad*0.50`；颜色 `GRASS.TUFT / TUFT_LIT` |
| 草枝 / tick 粗细 | `drawSprig` / `drawTick` | 暗面 `traceStroke(0.84*scale, 0.18*scale)` / `(0.62, 0.16)`；亮面 `(0.40, 0.09)` / `(0.34, 0.09)` |
| tick / 散点 / 扁石 / 卵石 / 白花 | `paintGrassDetails` | `for (5)` tick、`for (9)` 散点、1 扁石（`drawGrassStone(...)`）、`for (2)` 卵石、1 白花 |
| 泥土压实斑/土块/卵石/散点数量 | `paintDirtDetails` | `for (5)` 压实斑、`for (2)` 土块、`for (4)` + 1 小卵石、`for (12)` 散点；间距 `placeSpaced(..., 11 / 7.5 / 6)` |
| 土块/卵石对比 | `drawClod` / `drawDirtPebble`、`DIRT.CLOD / CLOD_LIT / CLOD_SHADE` | 暗沿外扩 `+0.14*s`、受光顶 `0.48r`；卵石受光面 `0.66/0.58 rx/ry` |
| 纸纹多少 | 各脚本 `finishWithGrain({...})` | `grainAmp / fibreAmp / warmAmp`，设 0 即无颗粒 |
| 过渡线波浪幅度 | `grass_dirt_wang.mjs` 顶部 | `wobble` 的 `0.3·(pnoise…,4,…)` 系数、或 `AMP` 上限 `0.72`（不得突破 `0.42 / max|wobble|` 安全线） |
| 过渡线更平滑/更碎 | 同上 | 换倍频（2+4 → 2+6 更碎，单 2 更平） |
| 分界线粗细/软硬 | `composeMixed()` | `ink = smooth(−1.0,−0.35,d)·smooth(1.05,0.45,d)`，末尾乘数 `0.75`；调 1.05/0.45 改宽度，调 0.75 改浓淡 |
| 泥土侧阴影宽度 | `composeMixed()` | `sh = smooth(−3.2,−0.9,d)` 区间与 `×0.45` 系数 |
| 草侧深色贴边 / 淡亮边 | `composeMixed()` | `fringe = smooth(0.35,0.9,d)·smooth(2.6,1.5,d)` ×0.42；`rim = smooth(2.4,3.1,d)·smooth(4.4,3.6,d)` ×0.30 |
| 压边草枝数量/长度 | `drawEdgeBlades` | `placed < 5`、`rng() > 0.34`、`len = 2.4 + rng()*1.6`、根部间距 `8.0` |
| 过渡带颜色 | 顶部 `C_EDGE_INK / C_EDGE_SHADOW / C_RIM_LIGHT` | 草侧贴边直接引用 `GRASS.DEEP` |
| demo 图案 | `buildDemo` | `edge` 公式、`clearing`、`islands`、`holes`；跑脚本看统计确保 16 块全覆盖 |
| 默认种子 | 各脚本 `SEED = Number(process.argv[2] ?? 20261218)` | 也可命令行传参 |

改任何东西后：跑对应脚本，看 `seam check`（单块）或 demo 图（角模式），确认 `seam` 比值仍 ≈1 且 demo 无缝、16 块统计均 > 0。

---

## 10. 验证与回归

日常验证三步（无需单元测试框架）：

```powershell
node tools/tilegen/grass_tile.mjs        # 末尾打印 seam check
node tools/tilegen/dirt_tile.mjs         # 末尾打印 seam check
node tools/tilegen/grass_dirt_wang.mjs   # 打印 wobble/AMP 安全值 + demo 使用统计
```

检查点：

- **接缝指标**：`seamReport` 比值接近或小于 1（见 6.5 表）。构造上周期保证无缝，比值用于捕捉回归（例如误把 `wrapIdx` 去掉会立刻 >1 并在预览中看到直线）。
- **wobble 安全**：输出 `max |wobble term|` 必须 < 0.5（当前 0.266）；否则纯色块会被噪点咬出脏边。
- **demo 覆盖率**：`demo tile usage` 16 个索引的计数全部 > 0。
- **XML 校验**：`[xml](Get-Content assets\tiles\grass_dirt_wang.tsx -Raw)` 可解析，`type=corner`、16 条 `wangtile`、`wangid` 与 7.3 表一致。
- **尺寸校验**：`grass_48.png` / `dirt_48.png` 48×48、图集 192×192、demo 480×384（读 PNG 的 IHDR 即可）。
- **风格回归参考图**：`*_tile_8x.png`（单块）与 `grass_dirt_wang_tileset_2x.png`（图集）用于目检风格是否漂移。

历史回归记录：

- 绘制函数从单块脚本原样抽出到 `terrains.mjs` 后重跑，`grass_48.png` 的 SHA-256 与抽取前**逐字节一致**（证明抽象未改变行为；当时哈希 `EC3981B2…`）。
- 卡通化（v2）后重新用 8× 单块、2× 图集、4×4 平铺、demo 地图逐项目检。
- 柔和手绘化（v3）后同样逐项目检；`wobble` 安全值不变（`max|w| = 0.369`、`AMP = 0.720`、最大抖动项 0.266），demo 16 块覆盖率不变；接缝比值见 6.5（草地纵向 1.22 为跨缝草丛造成的统计波动，平铺预览确认无缝）。

---

## 11. 扩展指南

### 11.1 新增一种地形（例如沙地）

1. 在 `terrains.mjs` 加 `export const SAND = {...}` 调色板、`paintSandBase(seed)`、`paintSandDetails(rng)`（照草/泥的结构改写，物件用 lib 原语画）。
2. 新建 `sand_tile.mjs`：拷贝 `grass_tile.mjs`，改 import 与 `writeTileSet` 前缀为 `sand_48`，给 `finishWithGrain` 传风格参数。
3. 想并入角模式过渡集：在新脚本里复用 `grass_dirt_wang.mjs` 的 `buildField / composeMixed` 框架，把两种地形层换成目标两种（如 Dirt/Sand），`.tsx` 的 `wangcolor` 名称/颜色相应替换即可。本框架对 2 地形最直接；多于 2 种建议改用分层 wangset 或 Mixed 集。

### 11.2 同一组合多张变体（减少重复感）

Tiled 允许同一组角位对应多个 tile（用 `probability` 控制权重，默认 1，越小越少见）。做法：对目标角位 `n` 用不同细节种子多生成几张——例如 `detailSeed = SEED + n·7919 + variant·104729`（基底、wobble、颗粒 seed 保持不变即可仍无缝）——把变体依次追加进图集并扩大 `.tsx`（`tilecount`、`columns`、图片高度，追加同 `wangid` 的 `wangtile`，按需设 `probability`）。

### 11.3 其它地形组合

`buildField + composeMixed + drawEdgeBlades` 可套用于任意两种地形（草/沙、草/石、泥/水……）。仅需：两层 `XxxBuf`；把 `C_EDGE_INK` 换成分界侧合适的墨色（泥→棕墨，草→绿墨）；可选地把 `drawEdgeBlades` 换成合适的边缘物件（如探出的草叶/小石子）。

---

## 12. 已知限制与后续想法

- **无变体**：每个角组合只有 1 张图，大面积铺设时 48 px 周期重复可见（解决见 11.2）。Tiled 的 Flip/Rotate 也能免费提供镜像变化，但本图集带方向光/投影，仅水平翻转较安全。
- **角模式粒度**：corner 集以格点为最小单位，无法表达窄于 1 格（48 px）的细长特征（如 1–2 px 沟壑、窄路）；需要更细过渡可考虑 47 块 Blob 集或 Mixed 集。
- **对角块形状约束**：缓动双线性在对角位必然产生中心鞍点（X 形）过渡，做不出“两条分离的 S 形”独立曲线。
- **单套只支持 2 种地形**；多于 2 种需分层 wangset 或 Mixed 集。
- **输出为不压缩 RGBA8**（PNG filter 0）；大尺寸图集不是本工具目标。
- **接缝指标是统计量**：比值偶尔 >1（如草地纵向 1.22，因草丛/卵石恰好跨在接缝上）属正常波动；真回归请结合预览图判断。
- **生成器依赖 Node**（产物是纯 PNG，引擎运行时不需要 Node）。

---

## 13. 变更记录

### v3 — 柔和手绘（当前，参考游戏截图风格）

- 调色板整体降饱和、降对比：草地改为鼠尾草绿（主色 `#8CAA62`，`DEEP #769652 / LIGHT #9CB870 / WARM #ACC47E`），土的暖橙黄改为浅沙色（主色 `#D9C390`，`DEEP #C8B383 / LIGHT #E3D0A1 / WARM #F0E0B6`）；新增 `TUFT / TUFT_LIT`（三叶草丛）、`STONE_DK`（扁石/卵石暗面）、`PETAL / POLLEN`（小白花）。
- 基底：域扭曲 0.14 → 0.16；自动色阶 0.30 → 0.34；平涂窄阈值（0.18–0.28 / 0.72–0.82）→ 宽缓阈值（0.28–0.42 / 0.60–0.74）；新增整体明度细斑驳 `mott`（草 0.06 / 泥 0.05）；高光斑 `freq 5 ×4.2` → `freq 4 ×3.4`、混入 0.75 → 0.55；泥土湿斑 `×4.2 / 0.70–0.84 ×0.6` → `×2.6 / 0.56–0.80 ×0.45`。
- 细节：**取消全部重墨线轮廓**。草 `drawTuft`（粗墨线草丛）→ `drawClover`（三叶小草丛：3 圆叶 + `TUFT` 体 + `TUFT_LIT` 受光面 + 中心凹点）与 `drawSprig`（2–3 片软草枝，`TUFT` 暗面 + `BLADE` 亮面）；tick 加细；散点 7 → 9 且更淡；石子由墨环卡通石改为 1 颗扁灰石 `drawGrassStone` + 2 颗软卵石；新增 1 朵小白花。土：土块 3 → 2 且缩小；卵石 4+1 缩小、取消墨环改软暗底 + 受光面；新增 5 个软压实斑；散点 10 → 12、更淡。
- 颗粒：草 0.035/0.02/3 → 0.02/0.012/2；泥 0.04/0.025/4 → 0.025/0.015/3；角模式 0.02/0.012/2（纯泥 0.025/0.015/3）。
- 角模式：`C_EDGE_INK` 由 `GRASS.INK` 满不透明改为独立柔和棕绿 `100,114,70` ×0.75、带宽收窄（−1.0…1.05）；阴影由硬色带（−2.2…−1.8 ×0.5）改为窄幅软阴影 `C_EDGE_SHADOW (176,150,108)`（−3.2…−0.9 ×0.45）；新增草侧深色贴边 `GRASS.DEEP`（0.35…2.6 ×0.42）；原内亮边改为更外层的淡亮边 `C_RIM_LIGHT (166,192,124)`（2.4…4.4 ×0.30）；压边草叶 ≤4 粗墨线 → ≤5 软草枝（`TUFT` + `BLADE` 双笔触）。
- `.tsx`：`wangcolor` 颜色更新为 `Dirt #d9c390`、`Grass #8cae62`（编号与顺序不变，仍是 1=Dirt、2=Grass）。
- 保持不变：wobble 曲线与 `AMP` 安全策略、角编码 `TL·8+BL·4+BR·2+TR`、16 块共用 `SEED` 基底与颗粒、demo 图案与覆盖率统计、`tile 15 ≡ grass_48.png` / `tile 0 ≡ dirt_48.png` 的字节一致性。

### v2 — 卡通化

- 调色板整体提亮提饱和（草：鲜绿平涂；土：暖橙黄），墨色加深加纯。
- 基底：多倍频水彩 → 2 倍频大斑 + 窄阈值平涂（约 60% 面积纯主色）。
- 细节：草丛 3–5 片 → 2–3 片粗叶、墨线全不透明、尺寸加大、数量减少；tick 4 个加粗；散点 18/46 → 7/10 且变大；土块加大提对比；**删除裂纹、排线短划与细碎沙粒**。
- 颗粒：草 0.085/0.06/9 → 0.035/0.02/3；泥 0.10/0.07/10 → 0.04/0.025/4。
- 角模式：wobble 降高频（0.5×freq5 → 0.3×freq4）；墨线加粗至满不透明（−0.6…1.5）；投影改平色带；压边草叶 ≤6 → ≤4 且更粗。
- 结构：抽出 `terrains.mjs`（草/泥调色板与绘制函数），单块脚本变薄封装；重构前后 `grass_48.png` 哈希一致。

### v1 — 写实水彩初始版

- 多倍频 fbm 水彩三档斑块 + 暖色碎斑；墨线+亮填草叶（细）；裂纹、排线短划、细碎沙粒与细颗粒纸纹。
- 角模式 16 块集：wobble 2 + 0.5×freq5 倍频、细墨线（α 0.85）、渐变投影、压边草叶 ≤6。

