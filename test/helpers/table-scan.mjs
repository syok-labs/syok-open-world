// A MADE-UP place for the opening-view tests: a flat 10 x 10 floor with a table and a few tall things in the middle. y is up. Not a capture.
export function tablePlace() {
  const pts = [];
  for (let i = 0; i < 61; i++) for (let j = 0; j < 61; j++) pts.push([-5 + i / 6, 0, -5 + j / 6]);
  for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) pts.push([-1 + i / 12, 0.8, -1 + j / 12]);   // the table top
  for (const [x, z] of [[-0.3, -0.3], [0.3, 0], [0, 0.3]]) for (let i = 0; i < 40; i++) pts.push([x, 0.8 + i / 40, z]);
  return pts;
}
