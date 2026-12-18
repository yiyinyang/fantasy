# 河床 · 150×150 手绘风俯视图

2D 俯视的河床底图：浅浅的水下铺着沙地与卵石，手绘风格（抖动墨线、草稿复描、铅笔排线、水彩晕染、纸纹颗粒）。

![预览](riverbed@4x.png)

## 文件

| 文件 | 说明 |
| --- | --- |
| `riverbed.svg` | 主文件：150×150 纯 SVG 矢量图，无外部依赖 |
| `riverbed.png` | 150×150 实际像素 PNG |
| `riverbed@4x.png` | 600×600 放大预览 PNG |
| `preview.html` | 浏览器预览页（1× / 3× 像素 / 3× 矢量），底部有 WebGL 版入口 |
| `water.html` | **WebGL 水面着色器演示页**：在静态底图上实时叠加焦散 / 折射 / 涟漪 / 手绘抖动 |
| `water-texture.js` | 自动生成：`riverbed.png` 的 base64 data URL（供 WebGL 上传贴图，避免 `file://` 跨源） |
| `tools/gen-riverbed.mjs` | SVG 生成器（固定随机种子，结果可复现） |
| `tools/render.mjs` | 调用本机 Chrome / Edge 无头模式导出 PNG |
| `tools/embed-texture.mjs` | 把 PNG 内嵌成 `water-texture.js` |

## 用法

```bash
npm run gen     # 重新生成 riverbed.svg
npm run render  # 导出 PNG（需要本机装有 Chrome 或 Edge）
npm run embed   # 把 riverbed.png 内嵌进 water-texture.js（WebGL 贴图用）
npm run build   # gen + render + embed
```

## 调整方式

编辑 `tools/gen-riverbed.mjs`：

- `HEROES`：大石的位置 / 大小 / 朝向 / 材质
- `CLUSTERS`：小石围绕各石簇的随机点缀范围
- `OPEN_ZONES`：留白水面区（不放大石，露出沙纹与焦散）
- `PAL`：石头的亮 / 中 / 暗 / 墨线配色
- `RIPPLES` / `CAUSTICS`：沙纹与水面焦散光纹

改完运行 `npm run build` 即可重新出图（`water-texture.js` 会同步更新）。

## WebGL 水面着色器（water.html）

双击 `water.html` 即可运行（无需本地服务器，贴图已内嵌），或从 `preview.html` 底部链接进入。

- **焦散光网**：片元着色器内多组互相扭曲的正弦场叠加成网状亮线，用噪声打断 + 错位复描，模拟断续的手绘铅笔光纹
- **水波折射**：沿水流方向（右上 → 左下）漂移的两层 fbm 高度场，有限差分求梯度 → UV 偏移 + 红蓝色散，石头边缘会被水波轻轻扰动
- **涟漪**：点击水面产生；也会定时自动落点（最多 6 个活跃波源），带折射扰动 + 白色波环
- **手绘线条沸腾**：采样坐标按 7fps 取整随机微偏移，模拟逐帧手绘动画的线条抖动感
- **交互面板**：动画开关、焦散强度、水波折射、手绘抖动；移动指针可扰动水面
- 渲染画布 600×600（贴图的 4 倍分辨率），WebGL1 单文件实现，无外部依赖

着色器内可调常量：`FLOW`（水流方向）、`caustic()` 里的频率与幂次、`surface()` 里的噪声频率与波速。
