import { getNodeShapePath } from './layout';
import type { NodeShape } from './layout';

export function renderNodeShape(shape: NodeShape, w: number, h: number, fill: string, stroke: string, strokeWidth: number, strokeDasharray?: string) {
  const common = { fill, stroke, strokeWidth, strokeDasharray };
  if (shape === 'rect') return <rect width={w} height={h} rx={0} {...common} />;
  if (shape === 'rounded') return <rect width={w} height={h} rx={8} {...common} />;
  if (shape === 'pill') return <rect width={w} height={h} rx={h / 2} {...common} />;
  if (shape === 'circle') return <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />;
  if (shape === 'cloud') {
    const d = [
      `M ${w * 0.1} ${h * 0.6}`,
      `C ${w * 0.03} ${h * 0.58}, ${w * 0.03} ${h * 0.32}, ${w * 0.2} ${h * 0.33}`,
      `C ${w * 0.22} ${h * 0.12}, ${w * 0.42} ${h * 0.08}, ${w * 0.52} ${h * 0.22}`,
      `C ${w * 0.68} ${h * 0.07}, ${w * 0.9} ${h * 0.2}, ${w * 0.82} ${h * 0.4}`,
      `C ${w * 0.95} ${h * 0.44}, ${w * 0.96} ${h * 0.7}, ${w * 0.76} ${h * 0.7}`,
      `L ${w * 0.22} ${h * 0.7}`,
      `C ${w * 0.16} ${h * 0.72}, ${w * 0.08} ${h * 0.7}, ${w * 0.1} ${h * 0.6} Z`,
    ].join(' ');
    return <path d={d} {...common} />;
  }
  return <polygon points={getNodeShapePath(shape, w, h)} {...common} />;
}
