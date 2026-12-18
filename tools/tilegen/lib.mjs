// Shared toolkit for the seamless hand-drawn 48x48 tile generators.
// Zero dependencies: only node:zlib for PNG compression.
//
// Seamlessness strategy shared by every generator:
//   * Base colour comes from periodic gradient noise (integer lattice
//     frequencies wrapped modulo the frequency) -> the field wraps.
//   * Every stroke/disc wraps its write coordinates modulo the canvas.
//   * Per-texel grain / tone drift are periodic by construction.
//   Nothing is drawn outside the tile, so opposite edges stay continuous.

import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

export const TILE = 48;
export const SS = 4;        // supersampling factor
export const W = TILE * SS; // supersampled canvas size

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------
export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const clamp255 = (t) => (t < 0 ? 0 : t > 255 ? 255 : t);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
export const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// ---------------------------------------------------------------------------
// Deterministic RNG + hashing + periodic noise
// ---------------------------------------------------------------------------
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Periodic gradient (Perlin-style) noise on the unit torus -> [0, 1].
// Integer freq wraps cleanly around the tile; gradient noise gives organic
// contour shapes (value noise leaves axis-aligned, blocky blotches).
export function pnoise(u, v, freq, seed) {
  const x = u * freq, y = v * freq;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = x - x0, ty = y - y0;
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (i, j) => {
    const ix = (((x0 + i) % freq) + freq) % freq;
    const iy = (((y0 + j) % freq) + freq) % freq;
    const a = hash2(ix, iy, seed) * Math.PI * 2;
    return Math.cos(a) * (tx - i) + Math.sin(a) * (ty - j);
  };
  const sx = fade(tx), sy = fade(ty);
  const top = lerp(dot(0, 0), dot(1, 0), sx);
  const bot = lerp(dot(0, 1), dot(1, 1), sx);
  return lerp(top, bot, sy) * 0.7071 + 0.5;
}

export function fbm(u, v, freq, octaves, seed, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0, f = freq;
  for (let o = 0; o < octaves; o++) {
    sum += pnoise(u, v, f, seed + o * 101) * amp;
    norm += amp; amp *= gain; f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA8, filter 0)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buff) {
  let c = 0xffffffff;
  for (let i = 0; i < buff.length; i++) c = CRC_TABLE[(c ^ buff[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type 0 (none)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Painting canvas (supersampled, wrap-around writes)
// ---------------------------------------------------------------------------
export const canvas = new Float32Array(W * W * 3);
const strokeMask = new Float32Array(W * W);
const touched = [];
const tmpMask = new Float32Array(W * W);
const tmpTouched = [];

export function wrapIdx(x, y) {
  const wx = ((x % W) + W) % W, wy = ((y % W) + W) % W;
  return wy * W + wx;
}

// Accumulate coverage of a soft-edged disc into a scratch mask.
function stampInto(mask, list, cx, cy, r) {
  const sxc = cx * SS, syc = cy * SS, sr = r * SS;
  const x0 = Math.floor(sxc - sr - 1), x1 = Math.ceil(sxc + sr + 1);
  const y0 = Math.floor(syc - sr - 1), y1 = Math.ceil(syc + sr + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - sxc, y + 0.5 - syc);
      const cov = clamp01(sr - d + 0.5);
      if (cov <= 0) continue;
      const idx = wrapIdx(x, y);
      if (cov > mask[idx]) {
        if (mask[idx] === 0) list.push(idx);
        mask[idx] = cov;
      }
    }
  }
}

function applyMask(mask, list, color, alpha) {
  for (let k = 0; k < list.length; k++) {
    const idx = list[k];
    const a = mask[idx] * alpha;
    const i = idx * 3;
    canvas[i]     = lerp(canvas[i],     color[0], a);
    canvas[i + 1] = lerp(canvas[i + 1], color[1], a);
    canvas[i + 2] = lerp(canvas[i + 2], color[2], a);
    mask[idx] = 0;
  }
}

// Accumulate coverage of a soft-edged disc into the per-stroke mask.
export function stamp(cx, cy, r) { stampInto(strokeMask, touched, cx, cy, r); }

// Composite the accumulated stroke mask once (no alpha build-up along a stroke).
export function flush(color, alpha) {
  applyMask(strokeMask, touched, color, alpha);
  touched.length = 0;
}

// Shared temp mask for multi-stamp shapes (ellipses, clods, cracks).
export function maskDisc(cx, cy, r) { stampInto(tmpMask, tmpTouched, cx, cy, r); }

export function maskEllipse(cx, cy, rx, ry, rot = 0) {
  const sxc = cx * SS, syc = cy * SS, srx = rx * SS, sry = ry * SS;
  const ext = Math.max(srx, sry) + 1;
  const x0 = Math.floor(sxc - ext), x1 = Math.ceil(sxc + ext);
  const y0 = Math.floor(syc - ext), y1 = Math.ceil(syc + ext);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const minR = Math.min(srx, sry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - sxc, dy = y + 0.5 - syc;
      const lx = dx * cr + dy * sr, ly = -dx * sr + dy * cr;
      const q = Math.hypot(lx / srx, ly / sry); // normalised radius (1 = edge)
      const cov = clamp01((1 - q) * minR + 0.5); // approx edge distance in ss px
      if (cov <= 0) continue;
      const idx = wrapIdx(x, y);
      if (cov > tmpMask[idx]) {
        if (tmpMask[idx] === 0) tmpTouched.push(idx);
        tmpMask[idx] = cov;
      }
    }
  }
}

export function maskFlush(color, alpha) {
  applyMask(tmpMask, tmpTouched, color, alpha);
  tmpTouched.length = 0;
}

// Single soft disc composited directly (no accumulation issue for one stamp).
export function paintDisc(cx, cy, r, color, alpha) {
  const sxc = cx * SS, syc = cy * SS, sr = r * SS;
  const x0 = Math.floor(sxc - sr - 1), x1 = Math.ceil(sxc + sr + 1);
  const y0 = Math.floor(syc - sr - 1), y1 = Math.ceil(syc + sr + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - sxc, y + 0.5 - syc);
      const cov = clamp01(sr - d + 0.5);
      if (cov <= 0) continue;
      const a = cov * alpha;
      const i = wrapIdx(x, y) * 3;
      canvas[i]     = lerp(canvas[i],     color[0], a);
      canvas[i + 1] = lerp(canvas[i + 1], color[1], a);
      canvas[i + 2] = lerp(canvas[i + 2], color[2], a);
    }
  }
}

// Tapered quadratic-bezier stroke -> mask (points in tile units, wrapped).
export function traceStroke(p0, p1, p2, r0, r1) {
  const approx = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const steps = Math.max(6, Math.ceil((approx * SS) / 0.4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
    const y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
    const r = lerp(r0, r1, Math.pow(t, 0.85));
    stamp(x, y, r);
  }
}

// Quadratic curve for a single grass blade (base, angle, length, sideways bow).
export function bladeCurve(bx, by, ang, len, bend) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const nx = -dy, ny = dx;
  return [
    [bx, by],
    [bx + dx * len * 0.55 + nx * bend * 0.55, by + dy * len * 0.55 + ny * bend * 0.55],
    [bx + dx * len + nx * bend, by + dy * len + ny * bend],
  ];
}

// ---------------------------------------------------------------------------
// Previews + seam validation + output writing
// ---------------------------------------------------------------------------
export function tileImage(tile, nx, ny) {
  const w = TILE * nx, h = TILE * ny;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((y % TILE) * TILE + (x % TILE)) * 4;
      const di = (y * w + x) * 4;
      out[di] = tile[si]; out[di + 1] = tile[si + 1];
      out[di + 2] = tile[si + 2]; out[di + 3] = 255;
    }
  }
  return { img: out, w, h };
}

export function scaleNearest(img, w, h, s) {
  const nw = w * s, nh = h * s;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const si = (((y / s) | 0) * w + ((x / s) | 0)) * 4;
      const di = (y * nw + x) * 4;
      out[di] = img[si]; out[di + 1] = img[si + 1];
      out[di + 2] = img[si + 2]; out[di + 3] = 255;
    }
  }
  return { img: out, w: nw, h: nh };
}

// Compare the wrapped-edge pixel difference with the average interior
// neighbour difference. Ratio ~1 => the seam is indistinguishable from
// any other pixel boundary in the tile.
export function seamReport(tile) {
  const diff = (i1, i2) => {
    const o1 = i1 * 4, o2 = i2 * 4;
    return (
      Math.abs(tile[o1] - tile[o2]) +
      Math.abs(tile[o1 + 1] - tile[o2 + 1]) +
      Math.abs(tile[o1 + 2] - tile[o2 + 2])
    ) / 3;
  };
  const at = (x, y) => y * TILE + x;

  let hSeam = 0, hInner = 0, hCount = 0;
  for (let y = 0; y < TILE; y++) {
    hSeam += diff(at(TILE - 1, y), at(0, y));
    for (let x = 0; x < TILE - 1; x++) { hInner += diff(at(x, y), at(x + 1, y)); hCount++; }
  }
  let vSeam = 0, vInner = 0, vCount = 0;
  for (let x = 0; x < TILE; x++) {
    vSeam += diff(at(x, TILE - 1), at(x, 0));
    for (let y = 0; y < TILE - 1; y++) { vInner += diff(at(x, y), at(x, y + 1)); vCount++; }
  }
  hSeam /= TILE; vSeam /= TILE;
  hInner /= hCount; vInner /= vCount;
  return {
    horizontal: { seam: hSeam, inner: hInner, ratio: hSeam / hInner },
    vertical: { seam: vSeam, inner: vInner, ratio: vSeam / vInner },
  };
}

export function logSeamReport(tile) {
  const rep = seamReport(tile);
  const f = (n) => n.toFixed(2);
  console.log('seam check (ratio ~1.0 = seamless):');
  console.log(`  horizontal wrap: seam ${f(rep.horizontal.seam)} vs inner ${f(rep.horizontal.inner)} -> ratio ${f(rep.horizontal.ratio)}`);
  console.log(`  vertical wrap:   seam ${f(rep.vertical.seam)} vs inner ${f(rep.vertical.inner)} -> ratio ${f(rep.vertical.ratio)}`);
  return rep;
}

// Writes the tile plus tiling/zoom previews:
//   <prefix>.png, <prefix>_tiled_4x4.png, <prefix>_zoom_4x.png, <prefix>_tile_8x.png
export function writeTileSet(outDir, prefix, tile) {
  fs.mkdirSync(outDir, { recursive: true });
  const tiled = tileImage(tile, 4, 4);
  const zoom = scaleNearest(tiled.img, tiled.w, tiled.h, 2);
  const single = scaleNearest(tile, TILE, TILE, 8);
  const files = [
    [`${prefix}.png`, TILE, TILE, tile],
    [`${prefix}_tiled_4x4.png`, tiled.w, tiled.h, tiled.img],
    [`${prefix}_zoom_4x.png`, zoom.w, zoom.h, zoom.img],
    [`${prefix}_tile_8x.png`, single.w, single.h, single.img],
  ];
  for (const [name, w, h, img] of files) {
    const p = path.join(outDir, name);
    fs.writeFileSync(p, encodePNG(w, h, img));
    console.log(`wrote ${path.relative(process.cwd(), p)} (${w}x${h})`);
  }
}

// Downsample the supersampled canvas with a box filter, then apply periodic
// paper grain / fibre blotches / hue drift ("finishing" pass).
export function finishWithGrain({ seed, grainAmp = 0.085, fibreAmp = 0.06, warmAmp = 9 }) {
  const out = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * W + (x * SS + sx)) * 3;
          r += canvas[i]; g += canvas[i + 1]; b += canvas[i + 2]; n++;
        }
      }
      r /= n; g /= n; b /= n;

      const u = (x + 0.5) / TILE, v = (y + 0.5) / TILE;
      const grain = hash2(x, y, seed + 901) - 0.5;        // per-texel paper grain
      const fibre = pnoise(u, v, 12, seed + 733) - 0.5;   // ~4px fibre blotches
      const warm = pnoise(u, v, 5, seed + 551) - 0.5;     // large hue drift
      const lum = 1 + grain * grainAmp + fibre * fibreAmp;
      r = r * lum + warm * warmAmp;
      g = g * (1 + grain * 0.07 + fibre * 0.05);
      b = b * lum - warm * ((warmAmp * 7) / 9);

      const o = (y * TILE + x) * 4;
      out[o] = clamp255(Math.round(r));
      out[o + 1] = clamp255(Math.round(g));
      out[o + 2] = clamp255(Math.round(b));
      out[o + 3] = 255;
    }
  }
  return out;
}
