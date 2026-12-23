# Phase 5: sound (plan notes and first module)

Written 23 December 2026. Everything marked READ was opened from its source page on this date; everything marked NOT READ is an open question, not a fact.

## What the masterplan says (PLAN text read)
- "Sound, music and dialogue: the plan has no sound stage yet." Leads: Kokoro-82M for spoken lines (Apache-2.0 tag, English), ACE-Step 1.5 for music (MIT), Wan2.2-S2V for video driven by a voice track (Apache-2.0 tag).
- Not in the first release. The owner decided on 22 December 2026 that sound joins Phase 5 (Ease and depth), so Phase 4 stays on getting a finished shot out.
- The plan lists "sound" as a job with no building block yet, and the Library already has a "sound" item type.
- LTX-2.5 can make sound with the picture; whether Layout to Render shots come with sound is not stated. The Foley add-on is old (LTX-2.3), up to about 7 s, no speech or music, part of its training data is non-commercial. A lead, not a pick.
- Agent memory (Hindsight) is a separate Phase 5 lead and is NOT touched here.

## Routes that exist today in the router (READ from hosehmanagement/syok-ai-router src)
1. `src/voice.ts`: speech to text with Whisper large-v3-turbo and text to speech with MeloTTS, both on the user's own Cloudflare Workers AI. Its own comment says MeloTTS is about 19 neurons per audio minute, English/Spanish/French only, text cut at 1500 characters, and the free allowance is 10,000 neurons a day. (Those figures are the router author's comment; not re-measured.)
2. `src/fishaudio.ts`: `/v1/fish/speak`, `/voices`, `/clone`, `/design`, `/transcribe` on the owner's own Fish Audio key. Default model is `s2.1-pro-free` (the free developer tier, per the code comment).
3. `src/fal.ts`: `/v1/fal/run` takes `kind: audio`; model names `stable-audio` and `music` both map to `fal-ai/stable-audio`. This is the only music route found. `src/falextra.ts` lets some video models take reference sound and a soundtrack.
4. `src/providers/media.ts`: media kinds are only `image` and `video`; no audio kind there.
- Not found: any route that runs Kokoro, ACE-Step or Wan2.2-S2V. I did not find where voice.ts `speak()` is exposed as an HTTP path (I looked in webapi.ts, syokapi.ts, devapi.ts, index.ts, router.ts; a large file may have been cut by the API). Treat "MeloTTS is reachable from the app" as UNCONFIRMED.

## Licences (READ on 23 Dec 2026)
| Item | What I read | Catch |
|---|---|---|
| Kokoro-82M | Hugging Face card header `license: apache-2.0`; card says trained only on permissive or non-copyrighted audio, no synthetic or cloned audio; github.com/hexgrad/kokoro LICENSE is Apache 2.0 | Card lists CC BY audio in training (Koniwa under 1 h CC BY 3.0, SIWIS under 11 h CC BY 4.0): a credit line is the safe thing. Card says to install `espeak-ng`; its COPYING file starts "GNU GENERAL PUBLIC LICENSE Version 3". It is a separate program the model calls, not Apache; whether that matters depends on whether we ship it, so NOT decided. Card voices are English-centred; 8 languages and 54 voices claimed. |
| ACE-Step 1.5 | Card header `license: mit`; github.com/ace-step/ACE-Step-1.5 LICENSE is MIT, "Copyright (c) 2026 ACEStep". Card claims commercial use is fine and training data is licensed plus royalty-free | The commercial and data claims are the authors' own words, not checked by anyone independent. The card's small language model is built on Qwen3 (0.6B, 1.7B, 4B); I did NOT read Qwen3's licence. Needs a GPU: card says under 4 GB of video memory, under 10 s per song on an RTX 3090. |
| Wan2.2-S2V-14B | Card header `license: apache-2.0`; github Wan-Video/Wan2.2 LICENSE.txt is Apache 2.0 | Card says single-GPU run needs at least 80 GB video memory, so this is a rented-GPU job, not a browser job. The card's download list was not checked for other parts' licences (NOT READ). |

## Cost per use
No price for any route was read from a price page today, so no number below is a quote.
- Kokoro: the card's own note says the market rate over an API was under US$1 per million characters (April 2025, about 1000 characters per minute of speech). Old figure, not re-read at a provider.
- Cloudflare MeloTTS and Fish Audio free model: free inside their allowances per the router code comments; limits may have changed.
- fal stable-audio: price NOT READ.
- Wan2.2-S2V: no price; needs an 80 GB card.

## Recommended first route (cheapest that works with keys the owner already has)
1. Spoken lines: Fish Audio `s2.1-pro-free` through the existing `/v1/fish/speak` (free tier, owner's key). Fallback: MeloTTS on the owner's Cloudflare (free neurons) if it is exposed. Both are existing; no new server.
2. Music bed: fal `music` (stable-audio) through `/v1/fal/run` with `kind: audio`, owner's fal key. Price and licence of that model are unchecked, so the first trial must read both before use. A trial, not a pick.
3. Ambience: no route yet; leave as cue-sheet entries only until a source is chosen.
4. Kokoro, ACE-Step and Wan2.2-S2V stay leads that need a GPU room we do not have; try only after 1 and 2 are judged.
Stop rule for a trial (proposed, owner to confirm): one world with 3 lines and one 20 s bed; stop if any step needs a payment card the owner has not approved, or a licence turns out non-commercial.

## Unknowns
- Where voice.ts speak is exposed; whether MeloTTS sounds usable for film.
- Real prices of fal stable-audio and Fish beyond the free tier; current free limits.
- Licence of the Qwen3 part inside ACE-Step and of espeak-ng use by Kokoro.
- Whether lines should be timed by the estimate (2.5 words a second, not measured) or by the real audio length after it is made.
- Wan2.2-S2V (talking video) is far too heavy for now.

## What was built
`src/soundplan.mjs` + `test/soundplan.test.mjs`: from a world's cast, shoot (duration, cuts) and events layers it builds a sound cue sheet: spoken lines (speaker, estimated time, which camera is on), music beds (mood, length) and ambience, with checks and caps (200 cues, 300 characters a line, 20,000 spoken characters, 600 s of music, same cap as the clip). It sends nothing and makes no sound. No Film panel section was added: the panel needs a design decision on where lines are typed, and it is not small.
Events-layer items it reads: `sound_dialogue` {cast, text, t}, `sound_music` {mood, start, end}, `sound_ambience` {what, start, end}.

## Sound panel (24 December 2026 slice)
`src/soundshots.mjs` + `site/editor/sound-panel.js`: per shot (one per camera, same rule as the Film panel) the owner edits TEXT cues (spoken line: person, time, words; music: mood, from-to; ambience: kind, from-to). Times are seconds from the start of the shot and are saved as world time in the events layer as the `sound_*` items `soundplan.mjs` already reads, through the internal `set_sound` operation (one Undo step; not offered to the words feature). World validation now checks `sound_*` items; older files without them load unchanged. Checks: cue inside the shot, person exists, line at most 300 characters; speech running past the shot end (estimate, 2.5 words a second) is a warning only.
NOT built: any audio. No speech, music or ambience is generated, sent or played, and no engine is called. Not added to the edit export (EDL/OTIO/FCPXML carry no sound cues yet).
