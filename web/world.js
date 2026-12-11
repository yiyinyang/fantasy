import { createLayout } from '../src/layout.js';

// 画布比球场多留一点地板，所以可视行数比 layout.height 稍大。
export const VIEW_ROWS = 26.5;

// 世界坐标直接复用终端版校准好的球场数据：x = 列，y = 行，1 行 ≈ 2 列宽
export function createWebWorld() {
  const layout = createLayout(80, 30);
  return {
    layout,
    width: layout.width,
    viewRows: VIEW_ROWS,
    aspect: layout.width / (VIEW_ROWS * 2),
  };
}

// 世界坐标 → CSS 像素。竖直方向 ×2 是为了还原“1 行 = 2 列宽”的视觉比例。
export function createProjector({ world, cssWidth }) {
  const unit = cssWidth / world.width;
  return {
    unit,
    width: cssWidth,
    height: world.viewRows * 2 * unit,
    aspect: world.width / (world.viewRows * 2),
    px: (x) => x * unit,
    py: (y) => y * 2 * unit,
    size: (v) => v * unit,
    sizeY: (v) => v * 2 * unit,
  };
}
