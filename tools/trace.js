// 调试用：打印一球的逐帧状态
import { createLayout } from '../src/layout.js';
import { createHoop, createShot, courtEnv, stepShot, findScoringShot } from '../src/physics.js';

const layout = createLayout(80, 26);
const hoop = createHoop({ distance: 33, releaseX: layout.release.x, rimY: layout.rimY, boardTop: layout.boardTop });
const env = courtEnv(layout);
const combo = findScoringShot(layout, hoop);
console.log('layout', layout);
console.log('hoop', hoop);
console.log('combo', combo);

const shot = createShot({ angleDeg: combo.angleDeg, power: combo.power, release: layout.release, hoop });
let frame = 0;
while (!shot.done && frame++ < 120) {
  stepShot(shot, env);
  const minY = Math.min(...shot.trail.map((p) => p[1]));
  console.log(
    `f${String(frame).padStart(2)} x=${shot.x.toFixed(2)} y=${shot.y.toFixed(2)} vx=${shot.vx.toFixed(2)} vy=${shot.vy.toFixed(2)}` +
      ` scored=${shot.scored} rim=${shot.touchedRim} board=${shot.touchedBoard} minY=${minY.toFixed(1)} done=${shot.done}`,
  );
}
console.log('trail span x', Math.min(...shot.trail.map((p) => p[0])), Math.max(...shot.trail.map((p) => p[0])));
console.log('trail span y', Math.min(...shot.trail.map((p) => p[1])), Math.max(...shot.trail.map((p) => p[1])));
