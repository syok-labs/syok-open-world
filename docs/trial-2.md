# Trial 2: does a captured place stay recognisable after a video engine repaints a whitebox shot?

Status: **designed, not run.** Nothing in this file has been generated or paid for. Written 22 Dec 2026.

Sources: the masterplan text (local copy `masterplan_r259.md`, dated 10 Dec 2026; the project record doc named `claude/2026-12-10-world-builder-atlas-cinemap-blend-research-and-masterplan-record.md` could not be opened by the author of this file, see Open points) and `PLAN.md`. Every number below is marked **[record]** (taken from the masterplan) or **[proposed]** (the author's choice, to be confirmed by Lau before the run). Anything the record does not say is listed under Open points and is not filled in.

## 1. Question and why it matters

The masterplan's blend is "a captured real place underneath, an editable filmable set on top, finished by a video engine". It says (Phase 0): *a captured place must stay recognisable after a video engine repaints a whitebox shot filmed inside it*, run as a one-week trial with a stop rule, and that "a fail changes the plan before Phase 1 starts" **[record]**. The masterplan also admits this is unproven: "Every proof so far is one demo chosen by the builder" **[record]**.

The trial answers one thing only: after the engine repaints a grey whitebox shot of a real place, can a person who knows the place still tell it is that place, and does the layout survive? It does not test video quality in general, character identity, camera accuracy, sound or upscaling.

## 2. Engines (free or cheap only)

| Role | Engine | Licence | Where it runs | Cost basis |
|---|---|---|---|---|
| Default | Wan 2.1 VACE (14B, or 1.3B if the 14B does not fit the card) | Apache-2.0 **[record]** | Open model on the user's own Modal account, inside Modal's free credit of US$30 a month **[record]**. Fallback: the Hugging Face Space route (VACE 1.3B, 5 GPU minutes a day free) **[record]**. | Record estimate: 160 to 390 five-second drafts per US$30, **not measured** **[record]** |
| Optional | LTX-2.5 with Layout to Render | LTX-2.x Community License, free under US$10M revenue; optional and never bundled, decision 6 **[record]** | Rented GPU with 32 GB or more; core download about 66 GB **[record]** | Not measured. Run only if the default arm has been finished and the ceiling in section 7 still has room. |

No paid hosted engine (Seedance, Kling, Runway) is used. The Alibaba route (wan2.1-vace-plus, 50 free seconds once, 5-second clips, 720P) **[record]** may be used for at most one extra clip as a cross-check, and only inside its free part.

Licence gate: any model or library used in the scripts must pass `policy/approved.json` (`src/gate.mjs`). LTX stays outside the gate's approved list and is never added to the repo.

## 3. Fixed inputs (frozen before any run; changing one after day 1 means a new trial version)

1. **One place.** One real place that Lau can recognise on sight and that has at least 12 own photos taken from different spots (the capture guide in the record says 12 to 16 views for a room **[record]**). Photos are Lau's own, so no third-party rights are involved. The place is not named in the record: see Open points. [proposed]
2. **Whitebox.** The place blocked out in plain clay-grey geometry in the Phase 0 scene tooling (three.js), scaled to the real layout, no textures, no labels, no helper lines in frame. Exactly one whitebox, built once. [proposed]
3. **Three camera paths** through the whitebox: a slow forward push, a sideways pan, a short orbit. Each clip is 5 seconds (the Alibaba limit and a standard Wan clip length; Wan's default frame count and fps are not stated in the record) [proposed]. Rendered once; the same three files go to every arm.
4. **Control inputs per clip:** the whitebox clip as the control video, plus a depth pass of the same path. [record: the plan records a clip, a depth pass and a camera path.]
5. **Draft size:** the lowest size the engine allows at or near 960 by 544 (the plan's draft size) **[record]**; both sides of every comparison are resized to the same size before measuring. Wan VACE's exact supported sizes are not in the record.
6. **Two look arms:**
   - **Arm A (place look):** one of Lau's photos of the place, taken from a spot that is **not** on any of the three camera paths, as the first-frame look picture, plus a fixed short prompt: "a photograph of this place in daylight, realistic". [proposed]
   - **Arm B (blind look):** no photo of the place; the same fixed prompt plus a one-line text description of the place. This is the control. If Arm B scores about the same as Arm A, the engine is following the whitebox, not the place's look; the result is then reported as "layout survives, look does not". [proposed]
7. **Seeds:** two fixed seeds (1 and 2), same in both arms. No cherry-picking: every clip generated is scored. [proposed]
8. **Count:** 3 paths × 2 arms × 2 seeds = **12 clips** on the default engine. LTX, if run, repeats only Arm A with seed 1: 3 clips. [proposed]
9. **Frames scored:** 5 per clip, at 0%, 25%, 50%, 75%, 100% of the clip, so 60 frame pairs on the default engine. [proposed]

## 4. How recognisability is judged

Two independent checks. Both must pass. Neither can be tuned after the run.

### 4a. Structure check (a script, no eyeballing)

For each frame pair (whitebox frame W, repainted frame R, same size):

- **S1, edge-layout score:** Canny edges of both frames (fixed thresholds 100 and 200 on a 5x5-blurred grey image), then edge F-score with a 4-pixel match tolerance at 832 pixels width (scaled for other widths). This asks: are the walls, openings and skyline lines still where the whitebox put them?
- **S2, structural similarity:** SSIM (window 7) between the Sobel gradient-magnitude maps of W and R at one quarter size. Gradient maps are used because the whitebox is flat grey and the repaint is coloured; raw-pixel SSIM would punish the intended colour change.
- **Control score S1c and S2c:** the same scores for R against a *different* frame of the same whitebox (the frame two positions later in the 5-frame list, wrapping). This shows how much of the score is just "any street-like picture matches a street-like picture". The real score must beat the control.
- **Sanity run, free, before any paid run:** the scripts are run on W against itself (must score about 1.0) and on W against blurred noise (must score near 0). If either fails, the scripts are fixed and nothing else changes. This tests the scripts, not the thresholds.

Scripts live in `scripts/` and are tested with `npm test` before the first paid run [proposed]. Not built yet.

Optional third score, reported but **not** part of the pass bar: LightGlue with DISK features (Apache-2.0 **[record]**) between each Arm A frame and the nearest of Lau's real photos, counting matched points. Reported only, because the record gives no basis for a bar.

### 4b. By-eye table for Lau (blind)

For each of the 12 clips, Lau sees the middle frame of the clip (R at 50%) mixed in random order with the same frames from the other clips, **without** being told arm, seed or path. Lau fills one row per frame:

| Frame # | Which place is this? (pick one of 4: the real place, or decoys 1 to 3) | Same place as the real one? 1 = no, 5 = yes, unmistakable | What gave it away or what is wrong (one line) |
|---|---|---|---|
| | | | |

Decoys: three other places, each a repainted whitebox of a different real place that Lau does **not** know, so Lau cannot pick the true one by elimination of style. If decoy places are not available, the by-eye check falls back to the 1 to 5 score and the multiple-choice line is dropped (the pass bar below then uses only the score). [proposed]

Lau judges the 12 mid frames. Time needed: about 15 minutes. The script also logs which arm each frame belongs to; the sheet is unblinded only after Lau has filled it in.

## 5. Pass bar (written before any run, frozen)

All numbers are **[proposed]** and are the author's judgment, not taken from the record. They are untested against real output, which is a stated limit: if the bar turns out badly set, the trial is reported as it came out and a new version of this file with a new bar is a *new* trial. The bar is never loosened to turn a fail into a pass.

The trial **passes** only if the default engine's **Arm A** meets all of these, over all 6 Arm A clips (3 paths × 2 seeds):

| # | Condition | Threshold |
|---|---|---|
| P1 | Median S1 over the 30 Arm A frame pairs | at least 0.45 |
| P2 | Median S2 over the 30 Arm A frame pairs | at least 0.30 |
| P3 | Real score beats control: median S1 minus median S1c, and median S2 minus median S2c | each at least 0.10 |
| P4 | No path fails badly: median S1 per clip | at least 0.35 on every one of the 6 clips |
| P5 | Lau picks the true place from 4 on the Arm A mid frames | at least 5 of 6 (chance is 1.5 of 6) |
| P6 | Lau's "same place" score on the Arm A mid frames, median | at least 4 out of 5 |

Reading Arm B (not part of pass/fail, decides what to write in the result):
- If Arm B also meets P1 to P4 and P5, the engine keeps the layout and the place is recognised from the layout alone: report "recognised by layout".
- If Arm B meets P1 to P4 but fails P5, the layout survives and the look comes only from Arm A's photo: report "recognised only with a place photo as the look picture" (a real finding for the Film step: the look picture becomes mandatory).
- If Arm A passes P1 to P4 but fails P5 or P6, the result is **fail**: the structure survives but a person does not recognise the place.

Result values: **PASS**, **FAIL** (any of P1 to P6 missed), **STOPPED** (a stop rule in section 6 fired before all 12 clips were scored, reason named), **NOT RUN**. A partial pass is a fail.

## 6. One-week limit and stop rules

Day 0 is the day Lau approves this file and the place. Calendar days are counted from there.

| Rule | Trigger | Action |
|---|---|---|
| R1 Setup stop | No VACE clip produced by end of day 3 | Switch once to the Hugging Face Space route or the Alibaba free part. If still no clip by day 5, result STOPPED (engine would not run), reported as "could not be tried", not as a fail of the idea. |
| R2 Early fail | After the first 4 clips (one path, both arms, both seeds) are scored, median S1 of Arm A is below 0.225 (half of P1) | Stop. Result FAIL, with the 4 clips as evidence. Saves the rest of the budget. |
| R3 Cost | Spend reaches the ceiling in section 7 | Stop at once; score what exists; report STOPPED with the clips done. |
| R4 Week end | Day 7 reached | Stop. Score what exists. If fewer than 6 Arm A clips are done, STOPPED; otherwise judged on what is done and the missing count is written next to the result. |
| R5 Licence | Any model or weight outside the Apache-2.0 / approved list is needed | Do not use it. If it is the only way on, STOPPED. |
| R6 Faces and people | A frame shows a real, identifiable person | Drop that frame from the by-eye sheet and note it. The place photos were chosen without bystanders. |

No stop rule may be added after the first paid clip. Re-running a clip to get a better score is not allowed: a clip regenerated for a reason other than a crashed job counts as a new clip and its cost counts against the ceiling.

## 7. Cost ceiling

- **Planned spend: US$0 in cash**, using Modal's free monthly credit of US$30 **[record]**.
- **Hard ceiling: US$5 in total** (credit plus any cash), of which the default engine's 12 clips are planned at roughly US$1 to US$3 using the record's estimate (US$30 divided by 160 to 390 drafts gives about US$0.08 to US$0.19 per five-second draft; this estimate is **not measured** for VACE, and the 14B model at a larger size may cost more) [proposed ceiling]. The first clip's real cost is written down and the ceiling re-checked against it before clip 2: if one clip costs over US$0.40, stop under R3 at the ceiling rather than extending it.
- LTX: only if the default engine has finished and the total spent is under US$3; one run of 3 clips; stop if the card needed is not available inside the ceiling. LTX is never a reason to pass or fail the trial: its result is reported beside the default's.
- No Syok Code agent run is part of this trial (Lau declined that; it stays closed).

If Modal asks for a payment card (the record warns it may), Lau decides; no card is added by the author.

## 8. What each result changes in the plan (proposals for Lau to confirm; the record only says "a fail changes the plan before Phase 1 starts")

| Result | Plan change |
|---|---|
| **PASS, Arm B also recognised** | Film step keeps Wan 2.1 VACE as default as written. Phase 4 can promise "same place, repainted". |
| **PASS, Arm B not recognised** | Film step keeps VACE but makes the look picture mandatory (a photo of the place) and the estimate screen says so. |
| **FAIL: structure fails (P1 to P4)** | The engine does not follow the whitebox well enough for a place. Phase 4's claim changes from "finishes your shots" to "stages and exports the whitebox package; finishing is up to the engine you choose". Run the optional LTX arm before locking that wording, if budget remains. The first-release "captured place under a filmable set" promise is re-opened by Lau before Phase 1. |
| **FAIL: structure holds, person does not recognise (P5/P6)** | Captured detail is lost in the repaint. Phase 4 labels shots as "inspired by" the place, not "the place". Real-place import (Phase 4) is kept for staging and whitebox only. |
| **STOPPED** | Plan unchanged, but the row stays open and the Phase 1 gate in the record ("a fail changes the plan before Phase 1 starts") is not treated as passed. Lau decides whether to start Phase 1 anyway. |

## 9. Report format

The write-up goes in `docs/trial-2-result.md` and the PLAN.md row is updated. It must show: result value, the P1 to P6 numbers against the bar, all 12 clip costs and the total, the by-eye sheet as filled in by Lau, 6 example frame pairs (whitebox, Arm A, Arm B), Arm B reading, any stop rule that fired, and the limits (one place, one whitebox, two seeds, one person judging).

## 10. Limits that will remain after the trial

- One place, one judge (Lau), who already knows the place well; "recognisable to the owner" is not "recognisable to a stranger".
- The thresholds in section 5 are not calibrated on any prior run.
- Two seeds per path is a small sample.
- Edge and gradient scores measure layout, not whether fine detail (signs, textures) of the real place survives. The by-eye table covers that.
- Wan VACE at draft size only. Upscaling is not tested.

## 11. Open points (the record does not say)

1. **Which place.** The record names no place for the trial. Lau must pick one with at least 12 own photos.
2. **How the whitebox of that place is built.** Photo-to-splat capture is a Phase 4 item and not built; the trial assumes a hand-built grey block-out. The record does not say whether the trial should use a splat render as the "captured" layer.
3. **What "recognisable" means in the record.** It gives no definition, number or judge. Sections 4 and 5 are the author's proposal.
4. **Wan VACE specifics.** The record gives no supported frame size, frame count, fps or card size for VACE 14B. A VACE room on Modal does not exist yet (the record lists it as new work), so day 1 to 3 includes building the minimum run.
5. **Cost per VACE clip.** Not measured. The only reference points are the record's 160 to 390 drafts per US$30 estimate and a 3-second 480p clip in 48 seconds on a warm L40S (a different, smaller Wan model).
6. **Modal card.** The record says Modal may ask for a payment card.
7. **Blind decoys.** Lau needs three other places repainted the same way for the by-eye multiple choice; the record does not provide them.
8. **Trial 1's by-eye step** (PLAN.md) is also still open; the two trials share Lau's judging time.
9. **The project record doc named in the task could not be opened** from the session that wrote this file; the masterplan copy used is dated 10 Dec 2026 and may not include later decisions beyond those in `PLAN.md`.
