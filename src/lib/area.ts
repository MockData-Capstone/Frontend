export type AreaUnit = '㎡' | '평';

const SQUARE_METERS_PER_PYEONG = 3.305785;

export function convertArea(value: number, from: AreaUnit, to: AreaUnit): number {
  if (from === to) return value;
  return from === '평' ? value * SQUARE_METERS_PER_PYEONG : value / SQUARE_METERS_PER_PYEONG;
}
