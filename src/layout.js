// 场地尺寸换算：终端格子 → 球场上各个固定点的位置。
// 注意：终端字符宽高比约 1:2，所以竖直方向 1 行 ≈ 水平方向 2 列。

export const MIN_CANVAS_WIDTH = 56;
export const MIN_CANVAS_HEIGHT = 18;
export const MAX_CANVAS_WIDTH = 84; // 太宽的终端留白没意义，超出的部分让画面居中
export const MAX_CANVAS_HEIGHT = 26;

export const RIM_HEIGHT = 8; // 篮筐（篮圈所在行）离地面的行数
export const BOARD_HEIGHT = 5; // 篮板高度（行）

export function createLayout(cols = 80, rows = 30, { playerX = 6 } = {}) {
  const width = Math.max(MIN_CANVAS_WIDTH, Math.min((cols || 80) - 1, MAX_CANVAS_WIDTH));
  const height = Math.max(MIN_CANVAS_HEIGHT, Math.min((rows || 30) - 5, MAX_CANVAS_HEIGHT));

  const groundY = height - 1; // 地面所在行
  const headRow = groundY - 3; // 人物头顶行
  const release = { x: playerX + 1, y: headRow - 1 }; // 出手点：头顶上方一格
  const rimY = Math.max(4, groundY - RIM_HEIGHT);
  const boardTop = Math.max(1, rimY - BOARD_HEIGHT);

  const maxDistance = Math.min(38, width - release.x - 12);
  const minDistance = Math.min(20, Math.max(10, maxDistance - 18));

  return {
    cols,
    rows,
    width,
    height,
    groundY,
    headRow,
    release,
    rimY,
    boardTop,
    playerX,
    minDistance,
    maxDistance,
  };
}

// 终端太窄/太矮时给个提示（游戏仍能跑，只是画面被压缩）
export function isLayoutCramped(layout) {
  return layout.width < 64 || layout.height < 20;
}
