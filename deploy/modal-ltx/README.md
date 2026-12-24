# LTX on your own Modal account (example, UNTESTED)

**Status: written, never run.** No GPU was available when this was made, and no Modal account, Hugging Face token or key was used. Every step below is what the official documents say; the first real run may need fixes. Nothing here is started by the Syok Open World page.

The optional LTX engine in Film is **off by default**. This folder is only the example you can deploy yourself if you decide to use it. Syok never hosts it, never holds your keys, and never bundles the weights.

## Licence (read this before you deploy)

Read from the primary files on 24 Dec 2026 (details and exact section numbers: `docs/film-successor.md`, section "LTX"):

- The code at github.com/Lightricks/LTX-2 is **Apache-2.0**.
- The **model weights are not Apache-2.0.** LTX-2.5 uses the **LTX-2.x Community License** (dated 11 Aug 2026, amended 11 Nov 2026). It is free to use for any purpose for entities under **US$10,000,000 annual revenue**, counted together with affiliates under common control. At or above that, you need a paid licence from Lightricks (licensing@ltx.io) for commercial use.
- The licence has a use list (Attachment A) you must follow, including: do not remove safety or watermark features, say content is machine generated where it is shown, do not impersonate people without consent, no use in a product that directly competes with Lightricks. The text you receive with the weights is the one that binds you.
- **Not checked:** whether your company is under the revenue limit. That is yours to confirm.
- The weights are gated on Hugging Face: you accept the terms on your own account and download with your own token.

## What you need

1. A Modal account (modal.com). Its Starter plan lists US$30 of free credit a month; the H100 is listed at US$0.001192 a second (read 23 Dec 2026, prices change). **How many GPU seconds one clip takes is not measured, so the cost of a clip is unknown.** Set a spending limit in Modal before you try.
2. A Hugging Face account that has accepted the LTX-2.5 terms, and a **read** token (fine-grained tokens need "read gated repos").
3. Python 3.12 on the computer where you run the Modal commands.

## Steps

```
pip install modal
modal setup
modal secret create huggingface HF_TOKEN=<your read token>     # stays in Modal; never in this repository
modal run app.py::download                                      # about 66 GiB into a Modal Volume in your account
modal deploy app.py
```

Then create a Modal **proxy auth token** (Settings in the Modal dashboard, or `modal workspace proxy-tokens create --name syok-ltx`). The endpoint refuses any call without it (`requires_proxy_auth=True`). **Do not paste the token into the Syok page.**

Before deploying, pin `LTX_REF` in `app.py` to a commit of the LTX-2 repository you have looked at (the default `main` can change under you).

## The request it takes

One POST with a JSON body. The page's own builder (`src/ltx.mjs`, `buildLtxJob`) makes exactly this:

```
{ "pipeline": "distilled", "prompt": "...", "width": 960, "height": 512, "num_frames": 121, "frame_rate": 24, "seed": 0 }
```

| Field | Rule | Where it comes from |
|---|---|---|
| width, height | multiples of **64**, 256 to 1920 wide and 256 to 1088 high | LTX-2 `helpers.py`: two-stage pipelines need 64 (the distilled pipeline is two-stage). The command-line help and the model card say 32, which is the one-stage rule. 1920 by 1088 is our own cap. |
| default size | 960 by **512** ("540p") | 540 is not a multiple of 64; 512 is the nearest valid height below it. (Film's 960 by 544 draft size is a multiple of 32 only, so it is valid for a one-stage run, not for this pipeline.) |
| num_frames | 8 x k + 1, from 9 to **121** | `snap_frames_to_grid` in `helpers.py` and the model card (`num_frames % 8 == 1`). 121 is our cap: it is the only length shown in the documents; no maximum is stated. |
| frame_rate | 24 | the only rate in the documented examples |
| prompt | at most 200 words, 2000 characters | the repository README ("keep within 200 words") |
| seed | whole number 0 to 2147483647 | our cap |

A bad request gets a 422 with the reasons and **starts no GPU work**. A good one returns the `.mp4`.

## What the Syok page does and does not do

- Switching LTX on (Settings > Advanced, risk box, Apply) only **lists** it under Film > Engine and shows the request it would send. It also needs a Cloud GPU endpoint saved under the name `LTX`.
- **The page does not call your endpoint.** Sending is not built in this version, and the page's content rules do not allow its address. You can call the endpoint yourself (for example with `curl`, sending your proxy token in the `Modal-Key` and `Modal-Secret` headers) using the request the Film package shows.
- The request is **text only**. The whitebox clip, depth pass and look picture are not part of it, so this engine does not hold the layout of your shot.

## Not verified

- That `app.py` installs, starts or generates anything. The install line for the LTX-2 packages is a guess from the repository layout.
- That `requires_proxy_auth=True`, `scaledown_window` and `modal.Image` calls match the Modal version you install (checked only against Modal's published page for proxy auth).
- Whether an H100 is needed, or a smaller card is enough; GPU seconds per clip; cold-start time.
- Whether the Gemma 4 text encoder bundled in the LTX-2.5 files carries any extra terms (for LTX-2.3 the README says the Gemma encoder "stays under Google's license"; for 2.5 it says it is bundled with the model and does not say).

To remove everything: `modal app stop syok-ltx-example`, then delete the Volume `syok-ltx-weights` in Modal.
