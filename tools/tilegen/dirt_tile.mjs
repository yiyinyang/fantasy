#!/usr/bin/env node
// Seamless 48x48 hand-drawn top-down YELLOW DIRT (soil) tile generator.
//
// Usage: node tools/tilegen/dirt_tile.mjs [seed]
//
// Outputs (assets/tiles/):
//   dirt_48.png, dirt_48_tiled_4x4.png, dirt_48_zoom_4x.png, dirt_48_tile_8x.png
//
// DEBUG_BASE=1 -> base colour only (no details, no grain), DEBUG_BASE=2 -> no details.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, logSeamReport, writeTileSet, finishWithGrain } from './lib.mjs';
import { paintDirtBase, paintDirtDetails } from './terrains.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'tiles');
const SEED = Number(process.argv[2] ?? 20261218);
const DETAIL_SEED = 0x5bd1e995;

function main() {
  const dbg = process.env.DEBUG_BASE ?? '';
  paintDirtBase(SEED);
  if (dbg === '') paintDirtDetails(mulberry32(SEED ^ DETAIL_SEED));
  const noGrain = dbg === '1';
  const tile = finishWithGrain({
    seed: SEED,
    grainAmp: noGrain ? 0 : 0.025,
    fibreAmp: noGrain ? 0 : 0.015,
    warmAmp: noGrain ? 0 : 3,
  });

  writeTileSet(OUT_DIR, dbg === '' ? 'dirt_48' : 'dbg_base', tile);
  logSeamReport(tile);
}

main();
