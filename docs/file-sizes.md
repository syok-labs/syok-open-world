# How big a file can be

| What | Most | Where the number is |
| --- | --- | --- |
| A `.glb` picked from the computer | 100, 200 or 300 MB, by the device's memory; its pictures are made smaller until it is 50 MB | `src/modelshrink.mjs`, `src/glbimport.mjs` |
| A model in a `.zip` | 800 MB unpacked | `src/modelzip.mjs` |
| A captured scan | 500 MB, 3,000,000 points | `src/splatlayer.mjs` |
| A world file with everything in it | 800 MB | `src/worldbundle.mjs` |
| One file in the person's own Syok storage | 1 GB (it was 90 MB) | the router, `src/storeparts.ts` |
| Friends building live, through the room | 10 MB a file, 20 MB together | `src/livefiles.mjs` |
| Friends building live, through the owner's storage | 800 MB together | `src/livefiles.mjs` |

**Why there was a wall at 90 MB.** Cloudflare refuses a request over 100 MB, and a world went to storage as one request.

**Block by block** (`sendBlocks` in `src/cloudworlds.mjs`). A file over 24 MB is cut into 16 MB blocks, two on their way at a time. A block that
fails is sent again, up to four times. The storage joins the blocks and checks the size; until then nothing is listed and nothing can be opened.
If it still stops, pressing the same button again goes on with the blocks that are missing. A storage that does not offer blocks yet
(`partsMaxBytes` is missing from its usage) keeps the 90 MB way.

**Downloads** (`site/editor/kept-download.js`) go on from where they stopped when the connection drops, up to five times.

**Friends building live.** Small files travel over the room as before. For bigger ones the owner presses "Send the big files too": they go to
the folder "Open World/friends" in the owner's own storage. The friend presses "Get the big files". Each file is checked against its hash.
The copies are deleted when the owner stops sharing; if the page was simply closed they stay in the storage list, where Delete removes them.
Fab models follow the same rule as in the room: only with the tick, and deleted when the tick is taken back.
