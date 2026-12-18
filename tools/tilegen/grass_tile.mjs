#!/usr/bin/env node
// Seamless 48x48 hand-drawn top-down GRASS tile generator.
//
// Usage: node tools/tilegen/grass_tile.mjs [seed]
//
// Outputs (assets/tiles/):
//   grass_48.png, grass_48_tiled_4x4.png, grass_48_zoom_4x.png, grass_48_tile_8x.png
//
// DEBUG_BASE=1 -> base colour only (no details, no grain), DEBUG_BASE=2 -> no details.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, logSeamReport, writeTileSet, finishWithGrain } from './lib.mjs';
import { paintGrassBase, paintGrassDetails } from './terrains.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'tiles');
const SEED = Number(process.argv[2] ?? 20261218);
const DETAIL_SEED = 0x9e3779b9;

function main() {
  const dbg = process.env.DEBUG_BASE ?? '';
  paintGrassBase(SEED);
  if (dbg === '') paintGrassDetails(mulberry32(SEED ^ DETAIL_SEED));
  const noGrain = dbg === '1';
  const tile = finishWithGrain({
    seed: SEED,
    grainAmp: noGrain ? 0 : 0.02,
    fibreAmp: noGrain ? 0 : 0.012,
    warmAmp: noGrain ? 0 : 2,
  });

  writeTileSet(OUT_DIR, dbg === '' ? 'grass_48' : 'dbg_base', tile);
  logSeamReport(tile);
}

main();
