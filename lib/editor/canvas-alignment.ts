export function snapCanvasAxis(position: number, length: number, previous?: number) {
  if (!(length > 0)) return undefined;
  const distance = (target: number) => Math.abs(position - target) * length;
  if (previous !== undefined && distance(previous) <= (previous === 0.5 ? 14 : 9))
    return previous;
  if (distance(0.5) <= 10) return 0.5;
  const mark = Math.round(position * 10) / 10;
  if (mark > 0 && mark < 1 && distance(mark) <= 6) return mark;
}
