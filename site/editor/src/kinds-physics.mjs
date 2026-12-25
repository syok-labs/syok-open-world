// The two plain things the falling-and-colliding sentences add: one crate and one ball. Hidden kinds, like the furniture: the words prompt
// does not list them.
export function registerPhysicsKinds({ def, P, box, ball, C }) {
  def('crate', 'One wooden crate.', [P('size', 0.3, 0.9, 1.5)], (p) => [box(p.size, p.size, p.size, 0, 0, 0, C.wood)], true);
  def('ball', 'A ball that can roll.', [P('size', 0.2, 0.6, 3)], (p) => [ball(p.size, 0, 0, 0, C.red)], true);
}
