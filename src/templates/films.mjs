// Templates catalogue: film layouts for the Film Editor (src/timeline.mjs). A layout holds no media at all.
// The timeline has no "empty slot" item, so a slot is shown with words the timeline does have:
//   Titles layer:      title cards that stay in the film (opening words, names, the last card), with words to change.
//   Shot notes layer:  a guide layer, one note per shot ("Shot 2: the product. 5 s") over an EMPTY stretch of the Video layer, where the clip goes.
//   Voice ideas and Music ideas layers: guide layers too, hidden to start with, so they do not crowd the preview. Guide notes are never in the saved film.
// Sound items need a real file, and a guide layer holds titles only, so these ideas cannot sit on the Voice and Music sound layers. Those stay empty and
// ordinary (a guide flag there would leave the person's own recordings out of the film). Pure and deterministic.
import { createFilm, validateFilm } from '../timeline.mjs';

const FPS = 24;
const NOTE_SIZE = 4.5, CARD_SIZE = 9;
// spec: { shots: [[seconds, label, what to film]], cards: [[at, seconds, words, 'middle'|'low']], voice: [[at, seconds, words]], music: [[at, seconds, words]] }
function build({ shots, cards = [], voice = [], music = [] }) {
  const film = createFilm({ width: 1280, height: 720, fps: FPS });
  const guide = (id, name, hidden) => ({ id, kind: 'picture', name, muted: false, hidden, guide: true });
  const before = (id) => film.tracks.findIndex((t) => t.id === id);
  film.tracks.splice(before('over'), 0, guide('layer-3', 'Shot notes', false));
  film.tracks.splice(before('voice'), 0, guide('layer-1', 'Voice ideas', true), guide('layer-2', 'Music ideas', true));
  let n = 0;
  const title = (track, start, seconds, name, text, y, size) => film.items.push({ id: `item-${++n}`, track, kind: 'title', name, start: Math.round(start * FPS), length: Math.round(seconds * FPS),
    offset: 0, fadeIn: 0, fadeOut: 0, text, size, color: '#ffffff', font: 'Inter', backing: true, x: 50, y });
  let t = 0;
  shots.forEach(([seconds, label, what], i) => { title('layer-3', t, seconds, `Shot ${i + 1}: ${label}`, `Shot ${i + 1}: ${label} (${seconds} s)\n${what}`, 84, NOTE_SIZE); t += seconds; });
  cards.forEach(([start, seconds, words, where = 'middle'], i) => title('titles', start, seconds, `Title ${i + 1}`, words, where === 'low' ? 66 : 45, where === 'low' ? 6 : CARD_SIZE));
  voice.forEach(([start, seconds, words], i) => title('layer-1', start, seconds, `Voice ${i + 1}`, `Voice: ${words}`, 20, NOTE_SIZE));
  music.forEach(([start, seconds, words], i) => title('layer-2', start, seconds, `Music ${i + 1}`, `Music: ${words}`, 10, NOTE_SIZE));
  const error = validateFilm(film);
  if (error) throw new Error(error);
  return film;
}
const entry = (id, name, tags, about, spec) => Object.freeze({ id, name, type: 'film', category: 'Film layouts', tags: Object.freeze(tags), about, film: () => build(spec) });

export const ENTRIES = Object.freeze([
  entry('film_advert_15', '15 second advert', ['advert', 'short', 'sales'], 'Hook, product and call to action in fifteen seconds.', {
    shots: [[4, 'Hook', 'Something surprising that stops people'], [7, 'Product', 'Your product close up, being used'], [4, 'Call to action', 'The product and where to get it']],
    cards: [[11, 4, 'Get yours today']],
    voice: [[0, 4, 'one question the viewer cares about'], [4, 7, 'what it does for them'], [11, 4, 'what to do next']],
    music: [[0, 15, 'bright and quick']],
  }),
  entry('film_trailer_30', '30 second trailer', ['trailer', 'teaser', 'story'], 'A teaser that builds up and ends on your title.', {
    shots: [[5, 'The place', 'A wide view of where it happens'], [5, 'The person', 'Who the story is about'], [4, 'The problem', 'Something goes wrong'], [3, 'Action 1', 'A quick exciting moment'],
      [3, 'Action 2', 'Another, from a new angle'], [3, 'Action 3', 'The biggest moment so far'], [7, 'Title', 'A still, quiet picture behind your title']],
    cards: [[23, 4, 'Your film title'], [27, 3, 'Coming soon']],
    voice: [[5, 8, 'one or two lines that set up the story']],
    music: [[0, 30, 'starts quiet, gets big, stops at the title']],
  }),
  entry('film_short_story_60', '60 second story', ['story', 'short film', 'five shots'], 'A one minute short story told in five shots.', {
    shots: [[10, 'Opening', 'Show where we are and who is there'], [12, 'Want', 'Show what the person wants'], [14, 'Trouble', 'Something gets in the way'], [14, 'Try', 'The person does something about it'], [10, 'Ending', 'What changed']],
    cards: [[0, 3, 'Your story title'], [56, 4, 'The end']],
    voice: [[3, 7, 'set the scene, if you want a narrator'], [50, 6, 'one last thought']],
    music: [[0, 60, 'gentle, rising in the middle']],
  }),
  entry('film_interview', 'Interview with cutaways', ['interview', 'talking', 'documentary'], 'A talking person, cut with pictures of what they talk about.', {
    shots: [[8, 'Who they are', 'The person, waist up, looking just beside the camera'], [5, 'Cutaway 1', 'Their hands or their tools'], [10, 'First answer', 'The person again'], [5, 'Cutaway 2', 'The place they talk about'],
      [10, 'Second answer', 'The person, a little closer'], [5, 'Cutaway 3', 'Them doing the thing'], [7, 'Last word', 'The person, then hold still']],
    cards: [[1, 4, 'Name, what they do', 'low'], [46, 4, 'Thank you']],
    voice: [[0, 50, 'the interview sound, recorded close to the person']],
    music: [[0, 8, 'soft, fades down when they speak']],
  }),
  entry('film_product_demo', 'Product demo', ['product', 'demo', 'how it works'], 'Show the problem, the product and three things it does.', {
    shots: [[6, 'Problem', 'The annoying thing without your product'], [6, 'The product', 'It turns or sits on a clean table'], [8, 'Feature 1', 'Hands using the first thing'], [8, 'Feature 2', 'Hands using the second thing'],
      [8, 'Feature 3', 'Hands using the third thing'], [6, 'Result', 'A happy person with the finished job'], [3, 'Where to buy', 'The product again']],
    cards: [[6, 3, 'Product name'], [42, 3, 'Price and where to buy']],
    voice: [[0, 6, 'name the problem'], [12, 24, 'say what each feature does']],
    music: [[0, 45, 'light and steady']],
  }),
  entry('film_travel_montage', 'Travel montage', ['travel', 'holiday', 'montage'], 'Eight short shots of a trip cut to one piece of music.', {
    shots: [[5, 'Arrive', 'The road, train or plane window'], [4, 'Big view', 'The widest view you have'], [3, 'Street', 'People walking by'], [3, 'Food', 'A close up of something tasty'], [3, 'Detail', 'A door, sign or flower'], [4, 'Friends', 'Faces smiling or laughing'], [4, 'Water or sky', 'Something slow and calm'], [6, 'Sunset', 'The last view of the day']],
    cards: [[0, 3, 'Place name, month and year'], [28, 4, 'Until next time']],
    music: [[0, 32, 'happy, with a clear beat to cut on']],
  }),
  entry('film_music_video', 'Music video', ['music', 'song', 'verse and chorus'], 'Verse, chorus, verse and chorus pictures for one song.', {
    shots: [[8, 'Intro', 'A slow picture while the song starts'], [8, 'Verse 1a', 'The singer, close'], [8, 'Verse 1b', 'The singer walking'], [8, 'Chorus 1a', 'Bright wide shot, lots of movement'], [8, 'Chorus 1b', 'Singer to the camera'],
      [8, 'Verse 2a', 'A new place'], [8, 'Verse 2b', 'The story goes on'], [8, 'Chorus 2a', 'The wide shot again, bigger'], [8, 'Chorus 2b', 'Everyone together'], [8, 'Outro', 'Slow picture as the song fades']],
    cards: [[1, 4, 'Song title and singer', 'low']],
    music: [[0, 80, 'your song goes on the Music layer from the start']],
  }),
  entry('film_recipe_six', 'Recipe in six steps', ['food', 'cooking', 'how to'], 'Ingredients, six cooking steps and the finished dish.', {
    shots: [[5, 'Finished dish', 'A taste of the end, close up'], [6, 'Ingredients', 'Everything laid out, seen from above'], [6, 'Step 1', 'Hands doing step one'], [6, 'Step 2', 'Hands doing step two'], [6, 'Step 3', 'Hands doing step three'],
      [6, 'Step 4', 'Hands doing step four'], [6, 'Step 5', 'Hands doing step five'], [6, 'Step 6', 'Hands doing step six'], [6, 'Serve', 'The dish on the table']],
    cards: [[0, 4, 'Name of the dish'], [5, 5, 'You need: list your ingredients', 'low'], [11, 3, '1. What to do', 'low'], [17, 3, '2. What to do', 'low'], [23, 3, '3. What to do', 'low'], [29, 3, '4. What to do', 'low'], [35, 3, '5. What to do', 'low'], [41, 3, '6. What to do', 'low']],
    voice: [[5, 42, 'read each step out, or leave it to the words on screen']],
    music: [[0, 53, 'warm and relaxed']],
  }),
  entry('film_before_after', 'Before and after', ['change', 'makeover', 'comparison'], 'Show how it looked, the work, and how it looks now.', {
    shots: [[5, 'Before', 'The old state, camera held still'], [3, 'Before close up', 'The worst detail'], [8, 'The work', 'Hands at work, sped up if you like'], [6, 'After', 'Same camera spot as shot 1'], [3, 'After close up', 'The same detail now']],
    cards: [[0, 3, 'Before'], [16, 3, 'After']],
    voice: [[8, 8, 'say what you changed']],
    music: [[0, 25, 'builds up and lands on the word After']],
  }),
  entry('film_news_report', 'News report', ['news', 'report', 'presenter'], 'A presenter, pictures of the event, a quote and a sign off.', {
    shots: [[8, 'Presenter', 'Waist up, facing the camera, at the place'], [7, 'The scene', 'A wide view of what happened'], [6, 'Close up', 'The most important detail'], [12, 'Witness', 'Someone who saw it, looking beside the camera'], [6, 'More pictures', 'People dealing with it'], [6, 'Sign off', 'The presenter again']],
    cards: [[0, 5, 'Headline', 'low'], [21, 4, 'Name, who they are', 'low']],
    voice: [[0, 8, 'what happened, where and when'], [8, 13, 'more facts over the pictures'], [39, 6, 'your name and where you are']],
    music: [[0, 3, 'a short news sting']],
  }),
  entry('film_property_tour', 'Property tour', ['house', 'home', 'sales', 'rooms'], 'Walk a buyer from the front door through each room.', {
    shots: [[6, 'Outside', 'The front of the home from across the road'], [5, 'Front door', 'Walk towards and through it'], [7, 'Living room', 'Pan slowly from one corner'], [6, 'Kitchen', 'From the doorway, lights on'], [6, 'Bedroom', 'From the corner, curtains open'],
      [5, 'Bathroom', 'From the doorway'], [6, 'Garden or view', 'The nicest thing outside'], [4, 'Contact', 'The front of the home again']],
    cards: [[0, 4, 'Address or area'], [41, 4, 'Price and how to contact']],
    voice: [[6, 35, 'one sentence for each room']],
    music: [[0, 45, 'calm and light']],
  }),
  entry('film_explainer_60', 'One minute explainer', ['explain', 'teaching', 'how to'], 'A question, three points with pictures and a short recap.', {
    shots: [[8, 'Question', 'A picture that raises the question'], [15, 'Point 1', 'Show the first idea'], [15, 'Point 2', 'Show the second idea'], [15, 'Point 3', 'Show the third idea'], [7, 'Recap', 'All three together']],
    cards: [[0, 4, 'Your question?'], [8, 3, '1. First point', 'low'], [23, 3, '2. Second point', 'low'], [38, 3, '3. Third point', 'low'], [56, 4, 'Now you know']],
    voice: [[0, 8, 'ask the question'], [8, 45, 'explain the three points simply'], [53, 7, 'say the answer in one line']],
    music: [[0, 60, 'very quiet under the voice']],
  }),
]);
