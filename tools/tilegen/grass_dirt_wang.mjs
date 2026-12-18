#!/usr/bin/env node
// Tiled corner-mode (Wang "Corner" terrain set) 16-tile transition set:
// hand-drawn GRASS <-> YELLOW DIRT, 48x48 tiles, 4x4 tileset image.
//
// Usage: node tools/tilegen/grass_dirt_wang.mjs [seed]
//
// Outputs (assets/tiles/):
//   grass_dirt_wang.png          4x4 tileset (192x192), 16 tiles
//   grass_dirt_wang.tsx          Tiled tileset with the corner Wang set filled in
//   grass_dirt_wang_tileset_2x.png   tileset zoomed 2x nearest (384x384)
//   grass_dirt_wang_demo.png     demo map rendered with the 16 tiles (seam check)
//
// Tile index <-> corners follows Tiled's templateWangIdAt() order for a
// 2-colour corner set:  n = TL*8 + BL*4 + BR*2 + TR*1   (bit 1 = grass)
// WangId index order (Tiled): 0 Top, 1 TopRight, 2 Right, 3 BottomRight,
// 4 Bottom, 5 BottomLeft, 6 Left, 7 TopLeft.  Corner sets leave edges unset (0)
// and colour ids are 1-based (1 = first wangcolor = Dirt, 2 = Grass).
//
// Transition certainty: inside a tile the grass/dirt field is the eased
// bilinear interpolation of the 4 corner bits plus a tile-periodic wobble
// noise.  Along any shared edge the field only depends on the two corner
// bits of that edge and on the (periodic) wobble, so two neighbouring tiles
// always cross the boundary at the exact same point => tiles connect.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TILE, W, SS, clamp01, lerp, smooth, mix, mulberry32, pnoise,
  canvas, flush, traceStroke, bladeCurve,
  encodePNG, finishWithGrain, scaleNearest,
} from './lib.mjs';
import {
  GRASS, DIRT, paintGrassBase, paintGrassDetails, paintDirtBase, paintDirtDetails,
} from './terrains.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'tiles');
const SEED = Number(process.argv[2] ?? 20261218);

// boundary styling (v3: soft pencil contour, narrow dirt shadow, grass fringe)
const C_EDGE_INK    = [100, 114, 70];          // muted green-brown contour line
const C_EDGE_SHADOW = [176, 150, 108];         // soft shadow cast on the dirt
const C_RIM_LIGHT   = [166, 192, 124];         // faint lit rim inside the grass

const ease = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------
// Transition field: eased bilinear corner blend + tile-periodic wobble
// ---------------------------------------------------------------------------
const wobble = new Float32Array(W * W);
let wobbleMax = 0;
for (let py = 0; py < W; py++) {
  for (let px = 0; px < W; px++) {
    const u = (px + 0.5) / W, v = (py + 0.5) / W;
    const w = (pnoise(u, v, 2, SEED + 811) - 0.5) + 0.3 * (pnoise(u, v, 4, SEED + 823) - 0.5);
    wobble[py * W + px] = w;
    if (Math.abs(w) > wobbleMax) wobbleMax = Math.abs(w);
  }
}
// keep pure tiles strictly one-sided: |AMP * wobble| must stay well below 0.5
const AMP = Math.min(0.72, 0.42 / wobbleMax);

const F = new Float32Array(W * W);   // grass/dirt field (0..1, 0.5 = boundary)
const dArr = new Float32Array(W * W); // signed distance to boundary (tile px, + = grass)

function buildField(tl, tr, br, bl) {
  for (let py = 0; py < W; py++) {
    const sy = ease((py + 0.5) / W);
    for (let px = 0; px < W; px++) {
      const sx = ease((px + 0.5) / W);
      const top = tl + (tr - tl) * sx;
      const bot = bl + (br - bl) * sx;
      const b = top + (bot - top) * sy;
      F[py * W + px] = b + AMP * wobble[py * W + px];
    }
  }
  // signed distance to the iso-contour F = 0.5 (approximated with the
  // local gradient; flat regions get a large distance)
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const idx = py * W + px;
      const xl = px > 0 ? idx - 1 : idx;
      const xr = px < W - 1 ? idx + 1 : idx;
      const yu = py > 0 ? idx - W : idx;
      const yd = py < W - 1 ? idx + W : idx;
      const fx = (F[xr] - F[xl]) * SS * 0.5; // dF per tile px
      const fy = (F[yd] - F[yu]) * SS * 0.5;
      const g = Math.max(Math.hypot(fx, fy), 1e-4);
      const d = (F[idx] - 0.5) / g;
      dArr[idx] = d > 50 ? 50 : d < -50 ? -50 : d;
    }
  }
}

// ---------------------------------------------------------------------------
// Compose one transition tile into `canvas`
//   grassBuf / dirtBuf: fully painted grass & dirt layers of this tile
// ---------------------------------------------------------------------------
const grassBuf = new Float32Array(W * W * 3);
const dirtBuf = new Float32Array(W * W * 3);

function composeMixed() {
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const idx = py * W + px;
      const i = idx * 3;
      const d = dArr[idx];
      const M = clamp01(d * SS + 0.5); // anti-aliased grass coverage

      let r = lerp(dirtBuf[i], grassBuf[i], M);
      let g = lerp(dirtBuf[i + 1], grassBuf[i + 1], M);
      let b = lerp(dirtBuf[i + 2], grassBuf[i + 2], M);

      // soft shadow the grass casts on the dirt just outside the edge
      const sh = smooth(-3.2, -0.9, d) * (1 - M);
      r = lerp(r, C_EDGE_SHADOW[0], sh * 0.45);
      g = lerp(g, C_EDGE_SHADOW[1], sh * 0.45);
      b = lerp(b, C_EDGE_SHADOW[2], sh * 0.45);

      // thin soft pencil-like contour at the boundary (not full-opacity ink)
      const ink = smooth(-1.0, -0.35, d) * smooth(1.05, 0.45, d);
      r = lerp(r, C_EDGE_INK[0], ink * 0.75);
      g = lerp(g, C_EDGE_INK[1], ink * 0.75);
      b = lerp(b, C_EDGE_INK[2], ink * 0.75);

      // slightly deeper grass fringe hugging the rim
      const fringe = smooth(0.35, 0.9, d) * smooth(2.6, 1.5, d);
      r = lerp(r, GRASS.DEEP[0], fringe * 0.42);
      g = lerp(g, GRASS.DEEP[1], fringe * 0.42);
      b = lerp(b, GRASS.DEEP[2], fringe * 0.42);

      // faint lit rim a little further inside the grass
      const rim = smooth(2.4, 3.1, d) * smooth(4.4, 3.6, d);
      r = lerp(r, C_RIM_LIGHT[0], rim * 0.30);
      g = lerp(g, C_RIM_LIGHT[1], rim * 0.30);
      b = lerp(b, C_RIM_LIGHT[2], rim * 0.30);

      canvas[i] = r; canvas[i + 1] = g; canvas[i + 2] = b;
    }
  }
}

// ---------------------------------------------------------------------------
// Hand-drawn grass blades overhanging the dirt edge
// ---------------------------------------------------------------------------
const torusDist = (ax, ay, bx, by) => {
  let dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  if (dx > TILE / 2) dx = TILE - dx;
  if (dy > TILE / 2) dy = TILE - dy;
  return Math.hypot(dx, dy);
};

function drawEdgeBlades(rng) {
  const roots = [];
  let placed = 0;
  for (let py = 3; py < W - 3 && placed < 5; py += 3) {
    for (let px = 3; px < W - 3 && placed < 5; px += 3) {
      const idx = py * W + px;
      const d = dArr[idx];
      if (d < 0.25 || d > 0.95) continue; // only along the grass rim
      if (rng() > 0.34) continue;
      const x = (px + 0.5) / SS, y = (py + 0.5) / SS;
      let ok = true;
      for (const [rx, ry] of roots) {
        if (torusDist(x, y, rx, ry) < 8.0) { ok = false; break; }
      }
      if (!ok) continue;

      // outward (grass -> dirt) direction is -grad F
      const fx = (F[idx + 1] - F[idx - 1]) * 0.5;
      const fy = (F[idx + W] - F[idx - W]) * 0.5;
      if (Math.hypot(fx, fy) < 1e-4) continue;

      roots.push([x, y]);
      const ang = Math.atan2(-fy, -fx) + (rng() - 0.5) * 0.6;
      const len = 2.4 + rng() * 1.6;
      const bend = (rng() - 0.5) * 1.0;
      // soft two-tone sprig poking onto the dirt (dark stroke + light face)
      const [p0, p1, p2] = bladeCurve(x, y, ang, len, bend);
      traceStroke(p0, p1, p2, 0.62, 0.16);
      flush(GRASS.TUFT, 0.95);
      const [q0, q1, q2] = bladeCurve(x + 0.22, y - 0.12, ang, len * 0.85, bend);
      traceStroke(q0, q1, q2, 0.30, 0.08);
      flush(GRASS.BLADE, 0.9);
      placed++;
    }
  }
}

// ---------------------------------------------------------------------------
// Build one tile of the 16-tile set
// ---------------------------------------------------------------------------
function buildTile(n) {
  const tl = (n >> 3) & 1, bl = (n >> 2) & 1, br = (n >> 1) & 1, tr = n & 1;
  const pureGrass = n === 15;
  const pureDirt = n === 0;
  // Every tile shares the SAME seamless base field + grain (seed SEED) so
  // same-terrain areas line up across tile borders; only the scatter of
  // details varies per tile.  Pure tiles therefore equal the standalone
  // grass_48.png / dirt_48.png exactly.
  const detailSeed = SEED + n * 7919;

  if (!pureDirt) {
    canvas.fill(0);
    paintGrassBase(SEED);
    grassBuf.set(canvas);
    paintGrassDetails(mulberry32(pureGrass ? (SEED ^ 0x9e3779b9) : (detailSeed ^ 0x9e3779b9)));
    grassBuf.set(canvas); // details were painted on top of the base
  }
  if (!pureGrass) {
    canvas.fill(0);
    paintDirtBase(SEED);
    dirtBuf.set(canvas);
    paintDirtDetails(mulberry32(pureDirt ? (SEED ^ 0x5bd1e995) : (detailSeed ^ 0x5bd1e995)));
    dirtBuf.set(canvas);
  }

  if (pureGrass) {
    canvas.set(grassBuf);
  } else if (pureDirt) {
    canvas.set(dirtBuf);
  } else {
    buildField(tl, tr, br, bl);
    composeMixed();
    drawEdgeBlades(mulberry32(detailSeed ^ 0x3c6ef372));
  }

  return finishWithGrain({
    seed: SEED,
    grainAmp: pureDirt ? 0.025 : 0.02,
    fibreAmp: pureDirt ? 0.015 : 0.012,
    warmAmp: pureDirt ? 3 : 2,
  });
}

// ---------------------------------------------------------------------------
// Output helpers: tileset image, .tsx with the corner Wang set, demo map
// ---------------------------------------------------------------------------
function blit(dst, dw, tile, x0, y0) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const si = (y * TILE + x) * 4;
      const di = ((y0 + y) * dw + (x0 + x)) * 4;
      dst[di] = tile[si]; dst[di + 1] = tile[si + 1];
      dst[di + 2] = tile[si + 2]; dst[di + 3] = 255;
    }
  }
}

// Tile index n -> corners (bit 1 = Grass).  WangId order (Tiled):
// 0 Top, 1 TopRight, 2 Right, 3 BottomRight, 4 Bottom, 5 BottomLeft,
// 6 Left, 7 TopLeft.  Colour ids: 1 = Dirt, 2 = Grass; 0 = unset (edges).
function buildTsx() {
  const col = (bit) => 1 + bit; // 1 = Dirt, 2 = Grass
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tileset version="1.10" tiledversion="1.12.2" name="grass_dirt_wang" tilewidth="48" tileheight="48" tilecount="16" columns="4">',
    ' <image source="grass_dirt_wang.png" width="192" height="192"/>',
    ' <wangsets>',
    '  <wangset name="Ground" type="corner" tile="-1">',
    '   <wangcolor name="Dirt" color="#d9c390" tile="-1" probability="1"/>',
    '   <wangcolor name="Grass" color="#8cae62" tile="-1" probability="1"/>',
  ];
  for (let n = 0; n < 16; n++) {
    const tl = (n >> 3) & 1, bl = (n >> 2) & 1, br = (n >> 1) & 1, tr = n & 1;
    const wangid = ['0', col(tr), '0', col(br), '0', col(bl), '0', col(tl)].join(',');
    lines.push(`   <wangtile tileid="${n}" wangid="${wangid}"/>`);
  }
  lines.push('  </wangset>', ' </wangsets>', '</tileset>', '');
  return lines.join('\n');
}

// Render a demo map from a vertex grid: each cell picks the tile matching
// its 4 corner vertices -> exercises every transition in the set.
function buildDemo(tiles) {
  const CW = 10, CH = 8;
  const clearing = { x: 6.6, y: 1.2, r: 1.5 };
  const islands = new Set([
    '2,6', '3,7',       // diagonal pair  (TL+BR)
    '5,6', '4,7',       // anti-diagonal pair (TR+BL)
    '7,6', '8,6', '8,7', // small L-shaped island
  ]);
  const holes = new Set([
    '2,2',          // single dirt vertex hole -> 3-corner grass tiles
    '4,1', '4,2',   // vertical dirt slot -> right-side grass tiles
  ]);
  const isGrass = (vx, vy) => {
    if (islands.has(`${vx},${vy}`)) return true;
    if (holes.has(`${vx},${vy}`)) return false;
    const edge = 4.4 + 1.15 * Math.sin(vx * 0.8 + 0.4) + 0.45 * Math.sin(vx * 1.9 + 1.2);
    if (vy >= edge) return false;
    if (Math.hypot(vx - clearing.x, vy - clearing.y) < clearing.r) return false;
    return true;
  };
  const VX = CW + 1, VY = CH + 1;
  const v = new Uint8Array(VX * VY);
  for (let vy = 0; vy < VY; vy++) {
    for (let vx = 0; vx < VX; vx++) v[vy * VX + vx] = isGrass(vx, vy) ? 1 : 0;
  }
  const dw = CW * TILE, dh = CH * TILE;
  const img = new Uint8Array(dw * dh * 4);
  const counts = new Array(16).fill(0);
  for (let cy = 0; cy < CH; cy++) {
    for (let cx = 0; cx < CW; cx++) {
      const tl = v[cy * VX + cx], tr = v[cy * VX + cx + 1];
      const bl = v[(cy + 1) * VX + cx], br = v[(cy + 1) * VX + cx + 1];
      const n = tl * 8 + bl * 4 + br * 2 + tr;
      counts[n]++;
      blit(img, dw, tiles[n], cx * TILE, cy * TILE);
    }
  }
  return { img, w: dw, h: dh, counts };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const tiles = [];
  for (let n = 0; n < 16; n++) tiles.push(buildTile(n));
  console.log(`wobble: max|w|=${wobbleMax.toFixed(3)}  AMP=${AMP.toFixed(3)}  (max |wobble term|=${(wobbleMax * AMP).toFixed(3)})`);

  const TS = 4 * TILE;
  const set = new Uint8Array(TS * TS * 4);
  for (let n = 0; n < 16; n++) {
    blit(set, TS, tiles[n], (n % 4) * TILE, Math.floor(n / 4) * TILE);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const write = (name, w, h, img) => {
    const p = path.join(OUT_DIR, name);
    fs.writeFileSync(p, encodePNG(w, h, img));
    console.log(`wrote ${path.relative(process.cwd(), p)} (${w}x${h})`);
  };
  write('grass_dirt_wang.png', TS, TS, set);

  const zoom = scaleNearest(set, TS, TS, 2);
  write('grass_dirt_wang_tileset_2x.png', zoom.w, zoom.h, zoom.img);

  const tsxPath = path.join(OUT_DIR, 'grass_dirt_wang.tsx');
  fs.writeFileSync(tsxPath, buildTsx());
  console.log(`wrote ${path.relative(process.cwd(), tsxPath)}`);

  const demo = buildDemo(tiles);
  write('grass_dirt_wang_demo.png', demo.w, demo.h, demo.img);
  console.log('demo tile usage (index:count): ' + demo.counts.map((c, i) => `${i}:${c}`).join(' '));
}

main();
