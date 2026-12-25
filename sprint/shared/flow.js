// Where the boxes of a workflow stand when nobody has moved them yet.
export const BOX = { w: 158, h: 46 };
/** Rows that turn back like a snake, so arrows between neighbours stay short. wired: there are arrows between the boxes. */
export function placeFlow(n, wired) {
  const per = wired ? (n <= 4 ? n : n <= 6 ? 3 : 4) : n <= 5 ? n : Math.min(5, Math.ceil(n / 2));
  const step = wired ? (per > 3 ? 232 : 300) : 186;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / per),
      col = i % per;
    return { x: 42 + (row % 2 ? per - 1 - col : col) * step, y: 96 + row * (wired ? 176 : 132) };
  });
}
