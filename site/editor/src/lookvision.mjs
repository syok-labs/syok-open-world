// "Ask the AI to look at the picture" (Look check): the words sent with a picture of the view, and the reading of the answer.
// The answer is advice only: plain lines shown in the box. Nothing in the world is changed by it. Pure: no DOM, no network.
import { extractJson } from './words.mjs';
import { clean } from './bible.mjs';

export const MAX_NOTES = 6;
export const MAX_NOTE = 200;
export const lookPrompt = () => `The picture is a 3D scene built for a film. Say what makes it look fake. Answer with ONLY a JSON array of at most ${MAX_NOTES} objects {"what":"one short plain sentence about something visible","try":"one short plain sentence a beginner can do about it"}. Only mention what you can see in the picture. If nothing looks fake, answer [].`;
// What is said before the tick. The page cannot know the price, so it does not guess one.
export const LOOK_ESTIMATE = 'Estimate: one picture-reading request on your Syok account (paid plan). It is read with your own Gemini key if you added one, and Google’s prices then apply; otherwise by Syok’s built-in picture reader. This page does not know the price.';

// null when the answer cannot be read; [] when the AI saw nothing fake.
export function readNotes(reply) {
  let got;
  try { got = extractJson(reply); } catch { return null; }
  if (!Array.isArray(got)) return null;
  return got.map((n) => ({ what: clean(n?.what, MAX_NOTE), try: clean(n?.try, MAX_NOTE) })).filter((n) => n.what).slice(0, MAX_NOTES);
}
