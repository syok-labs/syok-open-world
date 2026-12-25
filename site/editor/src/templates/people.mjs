// Templates catalogue: ready characters. Each entry is one person, or a small group, for the world's cast layer (src/cast.mjs).
// Only the look fields of src/look.mjs are used. Positions are around [0,0,0] and everyone faces the front (heading 0).
// Pure and deterministic: no DOM, no network, no clock, no random numbers. Names are plain descriptions, never a real or made-up person.
import { makeCastMember } from '../cast.mjs';

const look = (height, build, top, bottom, bottomColour, head, headColour, skin, carry = 'none') => ({ height, build, top, bottom, bottomColour, head, headColour, skin, carry });
const who = (id, name, role, l, x = 0, z = 0) => ({ id, kind: 'person', name, role, position: [x, 0, z], look: l });
const make = (members) => () => members.map((m) => makeCastMember(structuredClone(m)));
const entry = (id, name, tags, about, members) => Object.freeze({ id, name, type: 'character', category: 'Characters', tags: Object.freeze(tags), about, cast: make(members) });

const SKIN = { light: '#f1c9a5', tan: '#dba577', bronze: '#c07f4a', brown: '#8d5524', deep: '#5c3a21' };
const WHITE = '#f2f2f2', BLACK = '#1c1c1c', NAVY = '#22304f', KHAKI = '#a08050', GREY = '#4a4a4a', DARK_HAIR = '#17120f', BROWN_HAIR = '#3b2415', PALE_HAIR = '#a8a8a8';

const team = [[-1.8, 0], [-0.9, 0.5], [0, 0], [0.9, 0.5], [1.8, 0]].map(([x, z], i) => who(`player-${i + 1}`, `Football player ${i + 1}`, 'football player in a red shirt',
  look([1.76, 1.82, 1.71, 1.79, 1.86][i], 'slim', '#d62828', 'trousers', WHITE, ['short_hair', 'big_hair', 'bun', 'bald', 'short_hair'][i], i % 2 ? BROWN_HAIR : DARK_HAIR, [SKIN.tan, SKIN.deep, SKIN.light, SKIN.brown, SKIN.bronze][i]), x, z));

export const ENTRIES = Object.freeze([
  entry('person_chef', 'Kitchen chef', ['kitchen', 'cook', 'restaurant'], 'A chef in a white jacket and a round white cap.',
    [who('chef', 'Chef', 'chef', look(1.74, 'heavy', WHITE, 'trousers', BLACK, 'round_cap', WHITE, SKIN.tan))]),
  entry('person_police_officer', 'Police officer', ['police', 'uniform', 'street'], 'A police officer in a dark blue uniform and cap.',
    [who('police-officer', 'Police officer', 'police officer', look(1.8, 'average', '#23395b', 'trousers', '#17213a', 'cap', '#17213a', SKIN.bronze))]),
  entry('person_delivery_rider', 'Delivery rider', ['delivery', 'parcel', 'courier'], 'A delivery rider in an orange shirt with a cap and a backpack.',
    [who('delivery-rider', 'Delivery rider', 'delivery rider', look(1.7, 'slim', '#f77f00', 'trousers', BLACK, 'cap', '#f77f00', SKIN.brown, 'backpack'))]),
  entry('person_old_fisherman', 'Old fisherman', ['sea', 'boat', 'elderly'], 'An old fisherman in a sun hat and a faded blue shirt.',
    [who('old-fisherman', 'Old fisherman', 'old fisherman', look(1.66, 'average', '#5a7d9a', 'trousers', '#5b3a29', 'sun_hat', '#c8a165', SKIN.bronze))]),
  entry('person_office_worker', 'Office worker', ['office', 'business', 'work'], 'An office worker in a pale shirt and grey trousers.',
    [who('office-worker', 'Office worker', 'office worker', look(1.72, 'average', '#cfe0f5', 'trousers', GREY, 'short_hair', BROWN_HAIR, SKIN.light))]),
  entry('person_nurse', 'Hospital nurse', ['hospital', 'clinic', 'care'], 'A nurse in a light green tunic with hair tied in a bun.',
    [who('nurse', 'Nurse', 'nurse', look(1.65, 'slim', '#7fd1c1', 'trousers', '#4fa897', 'bun', DARK_HAIR, SKIN.brown))]),
  entry('person_schoolchild', 'Young schoolchild', ['school', 'child', 'student'], 'A small schoolchild in a white shirt, carrying a backpack.',
    [who('schoolchild', 'Schoolchild', 'schoolchild', look(1.2, 'slim', WHITE, 'trousers', NAVY, 'short_hair', DARK_HAIR, SKIN.tan, 'backpack'))]),
  entry('person_street_musician', 'Street musician', ['music', 'guitar', 'street'], 'A street musician with big hair and a guitar case on the back.',
    [who('street-musician', 'Street musician', 'street musician', look(1.78, 'slim', '#7b2cbf', 'trousers', '#22304f', 'big_hair', BROWN_HAIR, SKIN.light, 'guitar_case'))]),
  entry('person_farmer', 'Field farmer', ['farm', 'field', 'countryside'], 'A farmer in a green shirt and a wide sun hat.',
    [who('farmer', 'Farmer', 'farmer', look(1.73, 'heavy', '#56705a', 'trousers', '#5b3a29', 'sun_hat', '#d8b76a', SKIN.tan))]),
  entry('person_hiker', 'Mountain hiker', ['mountain', 'walking', 'outdoors'], 'A hiker with a backpack, a cap and khaki trousers.',
    [who('hiker', 'Hiker', 'hiker', look(1.77, 'average', '#0f8b8d', 'trousers', KHAKI, 'cap', '#8c2f39', SKIN.light, 'backpack'))]),
  entry('person_construction_worker', 'Construction worker', ['building', 'site', 'safety'], 'A construction worker in a bright vest and a yellow hard hat.',
    [who('construction-worker', 'Construction worker', 'construction worker in a yellow hard hat', look(1.79, 'heavy', '#ffd23f', 'trousers', '#4a4a4a', 'round_cap', '#ffb300', SKIN.brown))]),
  entry('person_waiter', 'Cafe waiter', ['cafe', 'restaurant', 'service'], 'A waiter in a black waistcoat and black trousers.',
    [who('waiter', 'Waiter', 'waiter', look(1.75, 'slim', BLACK, 'trousers', BLACK, 'short_hair', DARK_HAIR, SKIN.light))]),
  entry('person_astronaut', 'Space astronaut', ['space', 'moon', 'suit'], 'An astronaut in a white suit with a white helmet and air pack.',
    [who('astronaut', 'Astronaut', 'astronaut in a white space suit', look(1.85, 'heavy', '#eef0f3', 'trousers', '#eef0f3', 'headscarf', '#f7f8fa', SKIN.tan, 'backpack'))]),
  entry('person_knight', 'Armoured knight', ['castle', 'armour', 'history'], 'A knight dressed in grey armour with a steel helmet.',
    [who('knight', 'Knight', 'knight in steel armour', look(1.84, 'heavy', '#9aa0a8', 'trousers', '#6c7079', 'headscarf', '#8d939c', SKIN.light))]),
  entry('person_pirate', 'Sea pirate', ['sea', 'ship', 'costume'], 'A pirate with a red head scarf, a dark shirt and dark red trousers.',
    [who('pirate', 'Pirate', 'pirate', look(1.76, 'average', '#2b1d14', 'trousers', '#8c2f39', 'headscarf', '#c0392b', SKIN.bronze))]),
  entry('person_robot_helper', 'Robot helper', ['robot', 'future', 'machine'], 'A silver robot helper with a smooth head and a power pack.',
    [who('robot-helper', 'Robot helper', 'silver robot helper', look(1.6, 'average', '#b8c2cc', 'trousers', '#8894a0', 'bald', '#b8c2cc', '#c9d1d9', 'backpack'))]),
  entry('person_family_of_four', 'Family of four', ['family', 'parents', 'children'], 'Two parents and two children standing side by side.', [
    who('mother', 'Mother', 'mother', look(1.66, 'average', '#ff8fb3', 'skirt', '#22304f', 'long_hair', BROWN_HAIR, SKIN.tan), -0.9, 0),
    who('father', 'Father', 'father', look(1.8, 'average', '#1d4ed8', 'trousers', KHAKI, 'short_hair', DARK_HAIR, SKIN.bronze), 0.9, 0),
    who('daughter', 'Daughter', 'young daughter', look(1.18, 'slim', '#ffd23f', 'skirt', '#d62828', 'bun', DARK_HAIR, SKIN.tan), -0.25, 0.25),
    who('son', 'Son', 'young son', look(1.05, 'slim', '#2e9e44', 'trousers', NAVY, 'short_hair', BROWN_HAIR, SKIN.bronze), 0.3, 0.25),
  ]),
  entry('person_football_team', 'Football team of five', ['sport', 'football', 'team'], 'Five players in matching red shirts and white trousers.', team),
  entry('person_wedding_couple', 'Wedding couple', ['wedding', 'bride', 'groom'], 'A bride in a long white dress beside a groom in a black suit.', [
    who('bride', 'Bride', 'bride in a white dress', look(1.68, 'slim', '#fbfaf6', 'sarong', '#fbfaf6', 'bun', BROWN_HAIR, SKIN.light), -0.35, 0),
    who('groom', 'Groom', 'groom in a black suit', look(1.82, 'average', BLACK, 'trousers', BLACK, 'short_hair', DARK_HAIR, SKIN.brown), 0.35, 0),
  ]),
  entry('person_yoga_teacher', 'Yoga teacher', ['exercise', 'studio', 'health'], 'A slim yoga teacher in a teal top with long grey hair.',
    [who('yoga-teacher', 'Yoga teacher', 'yoga teacher', look(1.69, 'slim', '#0f8b8d', 'trousers', GREY, 'long_hair', PALE_HAIR, SKIN.deep))]),
]);
