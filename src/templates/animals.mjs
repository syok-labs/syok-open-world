// Templates catalogue: ready animals. Each entry is one animal, or a small group, for the world's cast layer, so it can be given a
// walking path like a person. The shapes are the hidden kinds of src/kinds-animals.mjs. Pure and deterministic.
import { makeCastMember } from '../cast.mjs';

// one: [kind without "animal_", name, x, z, heading, scale, y]
const make = (role, members) => () => members.map(([kind, name, x = 0, z = 0, heading = 0, scale = 1, y = 0], i) =>
  makeCastMember({ id: `${kind.replace(/_/g, '-')}-${i + 1}`, kind: `animal_${kind}`, name, role, position: [x, y, z], heading, scale }));
const entry = (id, name, tags, about, role, members) => Object.freeze({ id, name, type: 'animal', category: 'Animals', tags: Object.freeze(tags), about, cast: make(role, members) });
// title: the card's name (2 to 4 words); name: what the animal is called in the cast list
const one = (kind, title, name, tags, about, role, y = 0) => entry(`animal_${kind}`, title, tags, about, role, [[kind, name, 0, 0, 0, 1, y]]);
const group = (kind, name, at) => at.map(([x, z, heading = 0, scale = 1, y = 0], i) => [kind, `${name} ${i + 1}`, x, z, heading, scale, y]);

export const ENTRIES = Object.freeze([
  one('dog', 'Brown dog', 'Dog', ['pet', 'puppy'], 'A brown dog with floppy ears and a raised tail.', 'brown dog'),
  one('cat', 'Grey cat', 'Cat', ['pet', 'kitten'], 'A grey cat with pointed ears and white paws.', 'grey cat'),
  one('horse', 'Chestnut horse', 'Horse', ['farm', 'riding'], 'A tall chestnut horse with a dark mane and tail.', 'chestnut horse'),
  one('cow', 'Dairy cow', 'Cow', ['farm', 'cattle'], 'A black and white dairy cow with small horns.', 'black and white cow'),
  one('sheep', 'Woolly sheep', 'Sheep', ['farm', 'wool'], 'A woolly sheep with a dark face and legs.', 'woolly sheep'),
  one('pig', 'Pink pig', 'Pig', ['farm', 'piglet'], 'A round pink pig with a flat snout and a curly stub of a tail.', 'pink pig'),
  one('chicken', 'White chicken', 'Chicken', ['farm', 'hen', 'bird'], 'A white hen with a red comb and yellow legs.', 'white hen'),
  one('duck', 'Yellow duck', 'Duck', ['pond', 'bird'], 'A yellow duck with an orange bill and feet.', 'yellow duck'),
  one('bird', 'Bird in flight', 'Bird', ['sky', 'wings'], 'A white bird with wings spread, flying three metres up.', 'white bird flying', 3),
  one('deer', 'Antlered deer', 'Deer', ['forest', 'antlers'], 'A brown deer with antlers and a white tail.', 'brown deer with antlers'),
  one('bear', 'Brown bear', 'Bear', ['forest', 'wild'], 'A large brown bear with round ears, standing on four legs.', 'brown bear'),
  one('elephant', 'Grey elephant', 'Elephant', ['wild', 'safari', 'zoo'], 'A grey elephant with big ears, a trunk and two tusks.', 'grey elephant'),
  one('lion', 'Male lion', 'Lion', ['wild', 'safari', 'zoo'], 'A lion with a thick dark mane and a tufted tail.', 'lion with a dark mane'),
  one('monkey', 'Brown monkey', 'Monkey', ['jungle', 'zoo'], 'A small brown monkey with a pale face and a curled-up tail.', 'brown monkey'),
  one('fish', 'Orange fish', 'Fish', ['sea', 'water'], 'A small orange fish with a fan tail.', 'orange fish'),
  one('shark', 'Grey shark', 'Shark', ['sea', 'water', 'ocean'], 'A grey shark with a tall back fin and white teeth.', 'grey shark'),
  one('dolphin', 'Blue dolphin', 'Dolphin', ['sea', 'water', 'ocean'], 'A blue dolphin with a long snout and a flat tail.', 'blue dolphin'),
  one('crocodile', 'Green crocodile', 'Crocodile', ['river', 'wild'], 'A long green crocodile with a ridged back and a wide snout.', 'green crocodile'),
  one('snake', 'Green snake', 'Snake', ['wild', 'reptile'], 'A green snake in a wavy line with its head raised.', 'green snake'),
  one('rabbit', 'Small rabbit', 'Rabbit', ['pet', 'bunny'], 'A small rabbit with long ears and a white tail.', 'small rabbit'),
  entry('animal_flock_of_sheep', 'Flock of sheep', ['farm', 'group', 'wool'], 'Six woolly sheep standing together, one of them a lamb.', 'woolly sheep',
    group('sheep', 'Sheep', [[0, 0, 20], [1.4, 0.6, 340], [-1.3, 0.9, 50], [0.5, -1.4, 10], [-0.9, -1.1, 300], [1.7, -0.9, 0, 0.6]])),
  entry('animal_herd_of_cows', 'Herd of cows', ['farm', 'group', 'cattle'], 'Four cows grazing near each other, one of them a calf.', 'black and white cow',
    group('cow', 'Cow', [[0, 0, 30], [2.6, 0.8, 340], [-2.5, -0.6, 70], [0.6, 2.4, 110, 0.6]])),
  entry('animal_seagulls', 'Flock of seagulls', ['sea', 'sky', 'group', 'birds'], 'Five white seagulls flying at different heights.', 'seagull flying',
    group('bird', 'Seagull', [[0, 0, 0, 1, 3], [-1.8, -1.2, 10, 0.9, 3.8], [1.9, -0.8, 350, 1, 2.6], [-0.9, 1.6, 20, 0.8, 4.4], [1.2, 1.9, 340, 0.9, 3.4]])),
]);
