// Shared terrain painters for the 48x48 hand-drawn STORYBOOK tile generators.
//
// Each paint* function draws into the shared supersampled `canvas` from
// lib.mjs. They are the exact per-terrain routines used by both the single
// terrain tiles (grass_tile.mjs / dirt_tile.mjs) and the Tiled corner-mode
// transition set (grass_dirt_wang.mjs).
//
// Style (v3, reference-matched): soft muted painterly hand-drawn ground —
// low-saturation sage greens and pale sandy-beige dirt, soft large blotches,
// quiet props without heavy ink outlines, minimal grain.
//
//   paintGrassBase(seed)    / paintGrassDetails(rng)
//   paintDirtBase(seed)     / paintDirtDetails(rng)

import {
  TILE, W, clamp01, smooth, mix, pnoise, fbm,
  canvas, flush, paintDisc, traceStroke, maskDisc, maskEllipse, maskFlush, bladeCurve,
} from './lib.mjs';

// ---------------------------------------------------------------------------
// GRASS palette (v3: muted sage green, soft dark-green accents)
// ---------------------------------------------------------------------------
export const GRASS = {
  DEEP:  [118, 150, 82],    // soft shaded patch
  MID:   [140, 170, 98],    // main grass colour (sage green)
  LIGHT: [156, 184, 112],   // sunlit patch
  WARM:  [172, 196, 126],   // pale highlight spot
  INK:   [80, 110, 60],     // muted dark green (soft contours / dark strokes)
  BLADE: [162, 190, 118],   // light blade stroke
  TUFT:  [82, 116, 58],     // clover / tuft foliage
  TUFT_LIT: [114, 146, 82], // lit leaf face
  STONE_BODY: [168, 171, 156],
  STONE_LIT:  [190, 193, 179],
  STONE_DK:   [132, 136, 120],
  PETAL:  [238, 236, 216],
  POLLEN: [230, 204, 126],
};

// ---------------------------------------------------------------------------
// Grass motifs (v3: quiet foliage clusters, no heavy ink outlines)
// ---------------------------------------------------------------------------

// Clover-like rosette: 3 rounded leaflets in a soft dark green with a lit top.
export function drawClover(rng, cx, cy, scale) {
  const rot = rng() * Math.PI * 2;
  const leaves = 3;
  const dist = 1.15 * scale;
  const rad = 1.22 * scale * (0.9 + rng() * 0.25);

  // soft contact shadow below-right
  paintDisc(cx + 0.5 * scale, cy + 0.7 * scale, 2.0 * scale, GRASS.DEEP, 0.32);

  // leafy cluster body
  for (let i = 0; i < leaves; i++) {
    const a = rot + (i * Math.PI * 2) / leaves;
    maskDisc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist * 0.92, rad);
  }
  maskDisc(cx, cy, rad * 0.78);
  maskFlush(GRASS.TUFT, 0.96);

  // lit upper-left faces (slightly separated per leaf => reads as 3 leaves)
  for (let i = 0; i < leaves; i++) {
    const a = rot + (i * Math.PI * 2) / leaves;
    maskDisc(
      cx + Math.cos(a) * dist - 0.36 * scale,
      cy + Math.sin(a) * dist * 0.92 - 0.42 * scale,
      rad * 0.50,
    );
  }
  maskFlush(GRASS.TUFT_LIT, 0.85);

  // tiny centre notch
  paintDisc(cx + 0.1 * scale, cy + 0.15 * scale, rad * 0.30, GRASS.DEEP, 0.55);
}

// Small quiet sprig: 2-3 soft blades, dark base stroke + light face stroke.
export function drawSprig(rng, cx, cy, scale) {
  const blades = 2 + Math.floor(rng() * 2);
  const spread = 0.42 + rng() * 0.16;
  const tilt = (rng() - 0.5) * 0.4;

  paintDisc(cx + 0.35 * scale, cy + 0.55 * scale, 1.5 * scale, GRASS.DEEP, 0.30);

  for (let i = 0; i < blades; i++) {
    const k = i - (blades - 1) / 2;
    const ang = -Math.PI / 2 + k * spread + tilt + (rng() - 0.5) * 0.16;
    const len = (4.6 + rng() * 2.0) * scale * (1 - Math.abs(k) * 0.06);
    const bend = (rng() - 0.5) * 1.3 * scale + k * 0.8 * scale;
    const bx = cx + k * 0.65 * scale + (rng() - 0.5) * 0.4;
    const by = cy + (rng() - 0.5) * 0.4;
    const [p0, p1, p2] = bladeCurve(bx, by, ang, len, bend);
    traceStroke(p0, p1, p2, 0.84 * scale, 0.18 * scale);
    flush(GRASS.TUFT, 0.92);

    const [q0, q1, q2] = bladeCurve(bx + 0.24 * scale, by - 0.12 * scale, ang, len * 0.86, bend);
    traceStroke(q0, q1, q2, 0.40 * scale, 0.09 * scale);
    flush(GRASS.BLADE, 0.9);
  }
}

// Thin little "v" tick in muted tones (no ink outline).
export function drawTick(rng, cx, cy) {
  const ang0 = -Math.PI / 2 + (rng() - 0.5) * 1.1;
  for (let i = 0; i < 2; i++) {
    const ang = ang0 + (i - 0.5) * 0.66 + (rng() - 0.5) * 0.1;
    const len = 2.9 + rng() * 1.3;
    const bend = (rng() - 0.5) * 0.9;
    const bx = cx + (rng() - 0.5) * 0.7, by = cy + (rng() - 0.5) * 0.5;
    const [p0, p1, p2] = bladeCurve(bx, by, ang, len, bend);
    traceStroke(p0, p1, p2, 0.62, 0.16);
    flush(GRASS.TUFT, 0.9);
    const [q0, q1, q2] = bladeCurve(bx + 0.22, by + 0.10, ang, len * 0.8, bend);
    traceStroke(q0, q1, q2, 0.34, 0.09);
    flush(GRASS.BLADE, 0.85);
  }
}

// Flat gray field stone: soft shadow, dark base ring, body, lit crown.
function drawGrassStone(rng, x, y, rx, ry) {
  const rot = (rng() - 0.5) * 0.9;
  maskEllipse(x + 0.6, y + 0.7, rx * 1.05, ry * 1.05, rot);
  maskFlush(GRASS.DEEP, 0.40);
  maskEllipse(x, y, rx, ry, rot);
  maskFlush(GRASS.STONE_DK, 0.85);
  maskEllipse(x - 0.28, y - 0.34, rx * 0.88, ry * 0.84, rot);
  maskFlush(GRASS.STONE_BODY, 0.95);
  maskEllipse(x - 0.55, y - 0.62, rx * 0.46, ry * 0.40, rot);
  maskFlush(GRASS.STONE_LIT, 0.75);
}

// Small soft pebble (no ink ring).
function drawGrassPebble(rng, x, y, s) {
  paintDisc(x + 0.40 * s, y + 0.55 * s, 1.05 * s, GRASS.DEEP, 0.40);
  paintDisc(x, y, 1.00 * s, GRASS.STONE_DK, 0.9);
  paintDisc(x - 0.14 * s, y - 0.18 * s, 0.80 * s, GRASS.STONE_BODY, 1);
  paintDisc(x - 0.32 * s, y - 0.36 * s, 0.40 * s, GRASS.STONE_LIT, 0.9);
}

// ---------------------------------------------------------------------------
// Grass base: soft painterly MID green with wide-ramp DEEP / LIGHT blotches
// ---------------------------------------------------------------------------
export function paintGrassBase(seed) {
  const field = new Float32Array(W * W);
  let sum = 0, sum2 = 0;
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W, v = (py + 0.5) / W;
      const wu = pnoise(u, v, 2, seed + 411) - 0.5;
      const wv = pnoise(u, v, 2, seed + 433) - 0.5;
      const uu = u + wu * 0.16, vv = v + wv * 0.16;

      const m = fbm(uu, vv, 2, 2, seed + 11); // big simple blobs
      field[py * W + px] = m;
      sum += m; sum2 += m * m;
    }
  }
  const count = W * W;
  const mean = sum / count;
  const std = Math.sqrt(Math.max(1e-9, sum2 / count - mean * mean));

  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const idx = py * W + px;
      const m = clamp01(0.5 + ((field[idx] - mean) / std) * 0.34);

      // soft painterly patch tones (wide ramps, no cel cut-out)
      const t1 = smooth(0.28, 0.42, m); // DEEP -> MID
      const t2 = smooth(0.60, 0.74, m); // MID -> LIGHT
      let col = mix(GRASS.DEEP, GRASS.MID, t1);
      col = mix(col, GRASS.LIGHT, t2);

      // broad gentle value mottling
      const u = (px + 0.5) / W, v = (py + 0.5) / W;
      const mott = (fbm(u, v, 6, 2, seed + 307) - 0.5) * 0.06;
      col = [col[0] * (1 + mott), col[1] * (1 + mott), col[2] * (1 + mott)];

      // faint pale highlight spots inside the light patches
      const n3 = clamp01(0.5 + (fbm(u, v, 4, 1, seed + 203) - 0.5) * 3.4);
      const t3 = smooth(0.58, 0.78, n3) * t2;
      col = mix(col, GRASS.WARM, t3 * 0.55);

      const i = idx * 3;
      canvas[i] = col[0];
      canvas[i + 1] = col[1];
      canvas[i + 2] = col[2];
    }
  }
}

// ---------------------------------------------------------------------------
// Grass details: quiet clover rosettes / sprigs, thin ticks, soft speckles,
// one flat stone + small pebbles, rare wildflower
// ---------------------------------------------------------------------------
export function paintGrassDetails(rng) {
  const taken = [];

  // Clover rosettes or sprigs on a jittered 2x2 grid.
  const cells = 2;
  const cell = TILE / cells;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      if (rng() < 0.20) continue;
      const cx = (gx + 0.5) * cell + (rng() - 0.5) * cell * 0.55;
      const cy = (gy + 0.5) * cell + (rng() - 0.5) * cell * 0.55;
      taken.push([cx, cy]); // keep stones/pebbles off the clumps
      if (rng() < 0.55) drawClover(rng, cx, cy, 1.35 + rng() * 0.45);
      else drawSprig(rng, cx, cy, 1.15 + rng() * 0.35);
    }
  }

  // Two extra small clumps between the grid cells (keeps grass lively).
  for (let i = 0; i < 2; i++) {
    const [cx, cy] = placeSpaced(rng, taken, 11);
    if (rng() < 0.7) drawClover(rng, cx, cy, 1.15 + rng() * 0.35);
    else drawSprig(rng, cx, cy, 1.05 + rng() * 0.30);
  }

  // Thin little ticks between the clumps.
  for (let i = 0; i < 5; i++) drawTick(rng, rng() * TILE, rng() * TILE);

  // Soft light & dark speckles.
  for (let i = 0; i < 9; i++) {
    const x = rng() * TILE, y = rng() * TILE;
    const r = 0.5 + rng() * 0.7;
    paintDisc(x, y, r, rng() < 0.5 ? GRASS.DEEP : GRASS.WARM, 0.35);
  }

  // One flat field stone + two small pebbles.
  {
    const [sx, sy] = placeSpaced(rng, taken, 14);
    drawGrassStone(rng, sx, sy, 3.6 + rng() * 1.0, 1.9 + rng() * 0.5);
  }
  for (let i = 0; i < 2; i++) {
    const [x, y] = placeSpaced(rng, taken, 8);
    drawGrassPebble(rng, x, y, 0.95 + rng() * 0.35);
  }

  // Rare tiny wildflower (4 small pale petals + pollen centre).
  {
    const x = rng() * TILE, y = rng() * TILE;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + rng() * 0.5;
      paintDisc(x + Math.cos(a) * 0.82, y + Math.sin(a) * 0.82, 0.48, GRASS.PETAL, 0.88);
    }
    paintDisc(x, y, 0.34, GRASS.POLLEN, 1);
  }
}

// ---------------------------------------------------------------------------
// DIRT palette (v3: pale sandy beige path, soft brown accents)
// ---------------------------------------------------------------------------
export const DIRT = {
  DEEP:  [200, 179, 131],  // shaded sand patch
  DAMP:  [183, 160, 114],  // deeper damp patch / soft drop shadows
  MID:   [217, 195, 144],  // main pale sandy-beige dirt colour
  LIGHT: [227, 208, 161],  // sunlit patch
  WARM:  [240, 224, 182],  // pale highlight spot
  INK:   [148, 122, 84],   // soft brown accent
  CLOD:      [206, 184, 138],
  CLOD_LIT:  [226, 210, 170],
  CLOD_SHADE: [182, 158, 116],
  PEBBLE:     [196, 190, 172],
  PEBBLE_LIT: [220, 214, 198],
  PEBBLE_DK:  [166, 158, 136],
};

// ---------------------------------------------------------------------------
// Placement helpers (torus-aware so spacing wraps across the tile seam)
// ---------------------------------------------------------------------------
const torusDist = (ax, ay, bx, by) => {
  let dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  if (dx > TILE / 2) dx = TILE - dx;
  if (dy > TILE / 2) dy = TILE - dy;
  return Math.hypot(dx, dy);
};

function placeSpaced(rng, placed, minDist, tries = 40) {
  for (let t = 0; t < tries; t++) {
    const x = rng() * TILE, y = rng() * TILE;
    let ok = true;
    for (const [px, py] of placed) {
      if (torusDist(x, y, px, py) < minDist) { ok = false; break; }
    }
    if (ok) { placed.push([x, y]); return [x, y]; }
  }
  const x = rng() * TILE, y = rng() * TILE;
  placed.push([x, y]);
  return [x, y];
}

// ---------------------------------------------------------------------------
// Dirt motifs (v3: soft shaded pebbles & clods, no heavy ink rings)
// ---------------------------------------------------------------------------
function drawDirtPebble(rng, x, y, s, dark = false) {
  const rot = (rng() - 0.5) * 1.2;
  const stretch = 1 + (rng() - 0.5) * 0.4;
  const rx = 1.0 * s * stretch, ry = 1.0 * s / stretch;

  // soft contact shadow
  maskEllipse(x + 0.55 * s, y + 0.65 * s, rx * 1.05, ry * 0.95, rot);
  maskFlush(DIRT.DAMP, 0.45);

  // body (slightly darker base = soft embedded edge)
  maskEllipse(x, y, rx, ry, rot);
  maskFlush(dark ? DIRT.PEBBLE_DK : DIRT.PEBBLE, 0.95);

  // lit top-left face
  maskEllipse(x - 0.24 * s, y - 0.30 * s, rx * 0.66, ry * 0.58, rot);
  maskFlush(dark ? DIRT.PEBBLE : DIRT.PEBBLE_LIT, 0.9);
}

// Soft soil lump: overlapping discs, darker rim tone + lit body + crown.
function drawClod(rng, x, y, s) {
  const parts = [];
  const n = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const d = rng() * 0.45 * s;
    parts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, (0.68 + rng() * 0.38) * s]);
  }
  // soft drop shadow lower-right
  for (const [px, py, pr] of parts) maskDisc(px + 0.45 * s, py + 0.60 * s, pr);
  maskFlush(DIRT.DAMP, 0.45);
  // darker rim (reads as a soft outline)
  for (const [px, py, pr] of parts) maskDisc(px, py, pr + 0.14 * s);
  maskFlush(DIRT.CLOD_SHADE, 0.9);
  // lit body shifted up-left
  for (const [px, py, pr] of parts) maskDisc(px - 0.12 * s, py - 0.16 * s, pr);
  maskFlush(DIRT.CLOD, 1);
  // soft lit crown
  for (const [px, py, pr] of parts) maskDisc(px - 0.34 * s, py - 0.46 * s, pr * 0.48);
  maskFlush(DIRT.CLOD_LIT, 0.95);
}

// ---------------------------------------------------------------------------
// Dirt base: soft painterly pale sand with wide-ramp DEEP / LIGHT blotches
// ---------------------------------------------------------------------------
export function paintDirtBase(seed) {
  const field = new Float32Array(W * W);
  let sum = 0, sum2 = 0;
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W, v = (py + 0.5) / W;
      const wu = pnoise(u, v, 2, seed + 411) - 0.5;
      const wv = pnoise(u, v, 2, seed + 433) - 0.5;
      const uu = u + wu * 0.16, vv = v + wv * 0.16;

      const m = fbm(uu, vv, 2, 2, seed + 11); // big simple blobs
      field[py * W + px] = m;
      sum += m; sum2 += m * m;
    }
  }
  const count = W * W;
  const mean = sum / count;
  const std = Math.sqrt(Math.max(1e-9, sum2 / count - mean * mean));

  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const idx = py * W + px;
      const m = clamp01(0.5 + ((field[idx] - mean) / std) * 0.34);

      // soft painterly patch tones (wide ramps, no cel cut-out)
      const t1 = smooth(0.28, 0.42, m); // DEEP -> MID
      const t2 = smooth(0.60, 0.74, m); // MID -> LIGHT
      let col = mix(DIRT.DEEP, DIRT.MID, t1);
      col = mix(col, DIRT.LIGHT, t2);

      // broad gentle value mottling
      const mott = (fbm((px + 0.5) / W, (py + 0.5) / W, 6, 2, seed + 307) - 0.5) * 0.05;
      col = [col[0] * (1 + mott), col[1] * (1 + mott), col[2] * (1 + mott)];

      // soft damp patches (blurred blobs, no hard cut-out)
      const u = (px + 0.5) / W, v = (py + 0.5) / W;
      const wu = pnoise(u, v, 2, seed + 411) - 0.5;
      const wv = pnoise(u, v, 2, seed + 433) - 0.5;
      const uu = u + wu * 0.16, vv = v + wv * 0.16;
      const nD = clamp01(0.5 + (fbm(uu, vv, 3, 1, seed + 321) - 0.5) * 2.6);
      const damp = smooth(0.56, 0.80, nD) * (1 - t2);
      col = mix(col, DIRT.DAMP, damp * 0.45);

      // faint pale highlight spots inside the light patches
      const n3 = clamp01(0.5 + (fbm(u, v, 4, 1, seed + 203) - 0.5) * 3.4);
      const t3 = smooth(0.58, 0.78, n3) * t2;
      col = mix(col, DIRT.WARM, t3 * 0.55);

      const i = idx * 3;
      canvas[i] = col[0];
      canvas[i + 1] = col[1];
      canvas[i + 2] = col[2];
    }
  }
}

// ---------------------------------------------------------------------------
// Dirt details: soft tamped patches, small clods, small pebbles, soft specks
// ---------------------------------------------------------------------------
export function paintDirtDetails(rng) {
  const taken = [];

  // Soft tamped / worn patches.
  for (let i = 0; i < 5; i++) {
    const x = rng() * TILE, y = rng() * TILE;
    const r = 1.6 + rng() * 2.2;
    paintDisc(x, y, r, rng() < 0.6 ? DIRT.DEEP : DIRT.WARM, 0.22);
  }

  // A couple of small soft clods.
  for (let i = 0; i < 2; i++) {
    const [x, y] = placeSpaced(rng, taken, 11);
    drawClod(rng, x, y, 0.95 + rng() * 0.35);
  }

  // Small pebbles: 4 + 1 tiny.
  for (let i = 0; i < 4; i++) {
    const [x, y] = placeSpaced(rng, taken, 7.5);
    drawDirtPebble(rng, x, y, 0.85 + rng() * 0.40, rng() < 0.3);
  }
  const [tx, ty] = placeSpaced(rng, taken, 6);
  drawDirtPebble(rng, tx, ty, 0.6, rng() < 0.5);

  // Soft speckles (grit / dark grains).
  for (let i = 0; i < 12; i++) {
    const x = rng() * TILE, y = rng() * TILE;
    const r = 0.35 + rng() * 0.5;
    paintDisc(x, y, r, rng() < 0.55 ? DIRT.DEEP : DIRT.WARM, 0.4);
  }
}
