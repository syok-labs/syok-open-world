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

## Sound generation client (24 December 2026, slice 2: first sound trial)
Owner decisions followed: the first sound trial uses free routes only; it shows an estimate and asks for confirmation before any spend; it stops at any card payment or non-commercial licence; a Sound switch per shot; spoken lines are timed by the real audio length.

What was built: `src/soundgen.mjs` (pure, tested with a fake bridge and a fake decoder in `test/soundgen.test.mjs`), a Make sound section in the Sound panel (`site/editor/sound-panel.js`), a measure-only decoder `site/editor/audio-length.js`, and `test/e2e/soundgen.mjs` (a fake bridge inside the page and a real MP3 from ffmpeg; no router and no network).

Routes used (READ in hosehmanagement/syok-ai-router `src/customer-worker-entry.ts`, `src/fishaudio.ts`, `src/voice.ts`, `src/aws.ts` on 24 Dec 2026; **never called**):
| Id | Route | Why it is on the free list | Catch found in the code |
|---|---|---|---|
| melo | `POST /v1/voice/speak` with `{ text, lang }` (en, es, fr; 1500 characters), answer is audio/mpeg bytes | MeloTTS on the owner's own Cloudflare Workers AI, free daily allowance per the router's comment (about 19 neurons per audio minute of 10,000 a day: the router author's figure, not re-measured) | If the owner has switched Amazon Polly on for read-aloud, the router tries Polly first and AWS may charge. The client asks `GET /v1/aws` first and refuses to speak when `use.speak` is not exactly false (an unreadable answer also stops it), and a reply whose `X-Syok-Voice` header names Polly stops the run. The paid `voice: "premium"` (Aura-2) and `speaker` are never sent. |
| fish | `POST /v1/fish/speak` with `{ text, model: "s2.1-pro-free", format: "mp3" }`, answer `{ url: "data:audio/...", model }` | The router's default is the free developer tier model | Needs the owner's own Fish Audio key saved in the Syok app (checked with `GET /v1/fish/status`; this page never sees a key). Only that model is sent and the answer must name it. No voice id is sent (a library voice's licence is unread). |
Music and ambience have no free route and are refused with a reason (the only music route found, fal stable-audio, is paid; its price and licence were not read). The guard `assertFreeRequest` re-checks every request at send time and a unit test pins the module to exactly four router paths.

Flow: Sound switch for the shot (off whenever the page opens) -> Make sound (needs signed in and `isPaid`, the same two checks the words feature makes; works from the SAVED cues only) -> estimate shown (lines, characters, estimated seconds, the allowance, 0 money, what will not be sent), nothing sent -> Confirm (the only place a request is sent; a confirmation counts for one exact plan, so editing a word needs a new one) -> requests one at a time, stop at the first payment, rate-limit, bad-audio or model-mismatch answer, no retries -> audio kept as a Blob in this tab only (never in the world file, never in browser storage, never uploaded), length measured by decoding it (`OfflineAudioContext`, opens no sound device), line timing and overlap warnings use the measured length (the estimate only when decoding failed, and it says so).
Run caps (my proposal for the trial, change only on purpose): 10 lines and 2000 characters per run.

UNVERIFIED, shown in the panel: how either voice sounds (nobody listened to real output); the real free limits of Cloudflare Workers AI and of the Fish free model; whether Fish free-model audio may be used in a commercial film (its terms were not read); that a live route answers as the source says (nothing was sent to a real route); MP3 decoding was proven only in headless Chrome on an ffmpeg-made MP3. The per-shot Sound switch is kept for the visit only (not saved in the world file): a saved flag would change the world format and is left for the owner to decide. Not added to the edit export (EDL/OTIO/FCPXML still carry text cues only).

## Sound for this film (25 December 2026, plan item 8)
In the Film Editor. Three groups, each put on its own sound layer as one Undo step; every made sound is also kept in the Library.
- **Voices:** every spoken line of the open scene, through the two free routes above only. One estimate for the batch, a tick and a press. Lines are sent one at a time; a payment, limit or settings problem ends the batch, a single bad answer is reported and that line can be retried alone. A line already made (same words, same voice) is taken from the Library and not sent again. Each person keeps one voice (the `voice` field of their lines). There is one free voice per language, so there are at most four different voices.
- **Ambience and effects:** made on the device from seeded numbers (`src/soundmake.mjs`, played into an `OfflineAudioContext`): rain, wind, sea waves, water, crowd, city hum, quiet room, footsteps on six kinds of ground, door, whoosh. No sample or audio file is in the repository. Footsteps follow each walking person's route and the leg swing of the figure.
- **Music:** a simple temp track (chords and a pulse, tempo, major or minor), labelled as temporary. `src/musicengines.mjs` is the slot for a real engine; none can send.
Not verified: no voice route was called for real, and nobody has judged by ear how the made sounds or the temp track sound.
