# Tile generators (seamless 48×48, hand-drawn storybook top-down)

Zero-dependency Node scripts (only `node:zlib`), shared toolkit in `lib.mjs`,
shared terrain painters in `terrains.mjs`.

Style (v3): **soft muted painterly hand-drawn** — sage-green grass and pale
sandy-beige dirt, wide-ramp soft blotches, quiet props (clover rosettes,
sprigs, flat gray stone, soft pebbles, tiny wildflower) with no heavy ink
outlines, soft low-alpha shadows, and minimal grain. Palettes live at the top
of `terrains.mjs` (`GRASS`, `DIRT`); grain amounts in each script's
`finishWithGrain(...)` call.

| Script | Terrain | Output prefix |
|---|---|---|
| `grass_tile.mjs` | hand-drawn grass ground | `grass_48` |
| `dirt_tile.mjs` | hand-drawn pale sandy dirt / path | `dirt_48` |
| `grass_dirt_wang.mjs` | Tiled corner-mode (Wang) 16-tile grass ↔ dirt transition set | `grass_dirt_wang` |

```powershell
node tools/tilegen/dirt_tile.mjs        # default seed 20261218
node tools/tilegen/dirt_tile.mjs 7      # same style, different seed
node tools/tilegen/grass_dirt_wang.mjs  # 16-tile Tiled corner set + .tsx
```

📖 **完整文档（中文）**：`docs/tilegen.md` — 风格规格与调色板、算法与无缝原理、
Tiled 角模式映射表与用法、调参手册、验证清单、扩展指南、变更记录。

Each run writes into `assets/tiles/`:

- `<name>.png` — the 48×48 RGBA tile
- `<name>_tiled_4x4.png` — 4×4 tiling preview (192×192)
- `<name>_zoom_4x.png` — 2×2 tiles magnified 4× nearest (384×384)
- `<name>_tile_8x.png` — single tile magnified 8× nearest (384×384)

and prints a seam report (wrapped-edge pixel difference vs. average interior
neighbour difference; ratio ≈ 1 means no visible seam).

Debug: `DEBUG_BASE=1` -> base colour only (no details, no grain);
`DEBUG_BASE=2` -> details skipped, grain kept (outputs `dbg_base*.png`).

## Seamlessness

- Base colour: periodic gradient noise with integer lattice frequencies
  (wrapped modulo frequency) + periodic domain warp.
- Every stroke/disc/clod writes through `wrapIdx()` (modulo canvas size).
- Per-texel paper grain, fibre blotches and hue drift are periodic.
- Detail placement uses torus distances so spacing also wraps across the seam.

## Tiled corner-mode set (`grass_dirt_wang.mjs`)

Outputs into `assets/tiles/`:

- `grass_dirt_wang.png` — 4×4 tileset image (192×192, 16 tiles of 48×48)
- `grass_dirt_wang.tsx` — Tiled tileset with the **corner** Wang set pre-filled
  (`Dirt` = colour 1, `Grass` = colour 2), so opening it in Tiled gives you a
  ready Terrain Brush; no manual terrain painting needed
- `grass_dirt_wang_tileset_2x.png` — tileset zoomed 2× for inspection
- `grass_dirt_wang_demo.png` — demo map rendered from the set (uses all 16
  tiles) to verify the transitions connect

Layout follows Tiled's corner template order
(`WangId::templateWangIdAt`): `tileIndex = TL*8 + BL*4 + BR*2 + TR*1`
(TL = top-left …), bit 1 = Grass, 0 = Dirt, row-major 4 per row.
`wangid` in the .tsx lists Tiled's 8 slots
(`Top, TopRight, Right, BottomRight, Bottom, BottomLeft, Left, TopLeft`);
edges are 0 (unset) and corner colour ids are 1-based.

Why the tiles connect: the grass/dirt field inside a tile is the eased
bilinear blend of its 4 corner bits plus a **tile-periodic** wobble noise.
Along every shared edge the field therefore depends only on that edge's two
corner bits and the periodic wobble, so both neighbouring tiles cross the
boundary at exactly the same points. Hand-drawn styling on top: a thin soft
pencil-like contour, a narrow soft shadow cast on the dirt, a slightly deeper
grass fringe hugging the rim, a faint outer lit rim, and small soft grass
sprigs overhanging the edge. All tiles share the same seamless base field and
grain, so pure grass / pure dirt areas line up across tile borders
(`tile 15 == grass_48.png`, `tile 0 == dirt_48.png`).

Using it in Tiled: open `grass_dirt_wang.tsx` (or drag it into a map's
Tilesets), then pick the Terrain Brush → the "Ground" corner set appears with
Dirt/Grass — paint and Tiled picks the right transition tiles automatically.
