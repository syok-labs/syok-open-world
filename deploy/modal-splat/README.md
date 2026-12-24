# Photos to splat on your own Modal account (example, UNTESTED)

**Status: written, never run.** No GPU was available when this was made, and no Modal account, key or token was used. Even the Python was only syntax-checked (`python3 -m py_compile`). Every step below is what the official documents say; the first real run will probably need fixes. Nothing here is started by the Syok Open World page.

The "From photos" section of the Captured panel is **off by default**. This folder is only the example you can deploy yourself if you decide to use it. Syok never hosts it, never holds your keys, and never downloads anything for you.

## What it does, if it works as written

1. `POST /submit`: a zip of 30 to 300 JPEG or PNG photos plus the job description JSON (the contract the page shows; `src/splatjob.mjs` builds it). It is checked with the same limits as the page, stored in a Modal Volume in your account, and a GPU job is started. You get `{status: "queued", job_id}`.
2. The job: **COLMAP** (through `pycolmap`) finds where each photo was taken; then the example trainer of **gsplat** (`examples/simple_trainer.py`) trains a Gaussian splat and writes a `.ply`.
3. `GET /status?job_id=...` says `queued`, `running`, `succeeded`, `failed` or `refused` (with reason codes the page knows). `GET /result?job_id=...` returns the `.ply`. (Modal's web calls time out after 150 seconds; this is why the job is started and then polled, as Modal's own document suggests.)
4. You load the `.ply` in the Captured panel like any other splat, then level it and set the real scale by hand.

## Licences read (24 Dec 2026, from the primary files)

| Part | Licence | Opened |
|---|---|---|
| gsplat (nerfstudio-project/gsplat), library and `examples/simple_trainer.py` | **Apache-2.0** | `LICENSE` on the default branch: https://github.com/nerfstudio-project/gsplat/blob/main/LICENSE |
| COLMAP and pycolmap | **BSD-3-Clause** ("new BSD", ETH Zurich and UNC Chapel Hill, COLMAP Contributors). The file says the text covers COLMAP itself, not its dependencies, and building with dependencies may change the licence of the result; the PyPI wheel is used here, not a build. | `LICENSE` on the default branch: https://github.com/colmap/colmap/blob/main/LICENSE ; PyPI metadata for pycolmap 4.2.1 says BSD-3-Clause |
| Extra packages the example trainer installs (`examples/requirements.txt`): fused-ssim | MIT | https://github.com/rahul-goel/fused-ssim (LICENSE) |
| fused-bilagrid | MIT | https://github.com/harry7557558/fused-bilagrid (LICENSE) |
| ppisp (NVIDIA) | Apache-2.0 | https://github.com/nv-tlabs/ppisp (LICENSE) |
| nerfview | Apache-2.0 | https://github.com/nerfstudio-project/nerfview (LICENSE) |

**Not used, on purpose:**

- The **original 3D Gaussian Splatting code** (graphdeco-inria/gaussian-splatting) is under a licence for non-commercial research use only. Not used.
- **MoGe-2** (Microsoft) would give a scale estimate, but its **pretrained weights are CC BY-NC-SA 4.0, non-commercial only** (the model card at huggingface.co/microsoft/moge-2-vitl-normal says so, and so does the "License" section of github.com/microsoft/MoGe; the code is MIT but is useless without the weights). Not used. **So this example makes no scale estimate**; the person sets the real scale with two points and a typed distance, as already built. A different depth model with commercial weights was **not** looked for or checked.

**Not read:** the licence of the packages not listed above that `pip` pulls in (torch, torchvision, tyro, viser, torchmetrics and the rest), of the weights the trainer downloads at start-up (see below), and the licence of Modal's own base images. Check them before you sell anything made with this.

## What you need

1. A Modal account (modal.com). **GPU seconds for one place are not measured, so the cost is unknown.** The GPU is listed per second (L40S US$0.000553, A100 80 GB US$0.000747, H100 US$0.001192 a second, read 23 Dec 2026, prices change). Set a spending limit in Modal before you try.
2. Python 3.11 or newer on the computer where you run the Modal commands.
3. A set of photos you took yourself (or have the right to use). Keep people and number plates out of them.

## Steps

```
pip install modal
modal setup
# open app.py and PIN GSPLAT_REF to a commit of nerfstudio-project/gsplat that you have read (the default "main" can change under you)
modal deploy app.py
```

Create a Modal **proxy auth token** (Modal dashboard, or `modal workspace proxy-tokens create --name syok-splat`). The endpoint refuses any call without it (`requires_proxy_auth=True`). **Do not paste the token into the Syok page.**

## The request it takes

`POST <your address>/submit`, multipart form: `job` = this JSON (exactly what the Captured panel shows), `photos` = the zip. Send `Modal-Key` and `Modal-Secret` headers with your proxy token.

```
{ "contract": "syok-splat-job/1",
  "photos": { "count": 80, "total_bytes": 240000000, "min_short_side": 3000 },
  "params": { "sfm": "colmap", "matcher": "exhaustive", "trainer": "gsplat", "iterations": 7000, "max_long_side": 1600, "output": "ply" },
  "scale": { "method": "typed_by_person", "estimator": null },
  "gate": { "ok": true, "warnings": ["overlap_unmeasured"], "unmeasured": ["people", "overlap"] } }
```

| Field | Rule | Where it comes from |
|---|---|---|
| photos.count | 30 to 300 | 30 is the capture gate's minimum (`src/capturegate.mjs`); 300 is our own cost cap |
| each photo / the zip | at most 25 MiB each, 1 GiB together, JPEG or PNG | our own caps |
| iterations | 1,000 to 30,000, default 7,000 | gsplat's example trains 30,000 steps and saves at 7,000 and 30,000; the range is ours |
| max_long_side | 640 to 2,400 pixels, default 1,600; photos are scaled down to this before COLMAP | our own cap (memory) |
| matcher | `exhaustive` or `sequential` (names in walking order) | pycolmap's two matchers |
| scale.estimator | must be `null` | no commercially usable scale model has been wired in |

A bad request gets a 422 with reason codes and **starts no GPU work**. The numbers in `app.py` are compared with `src/splatjob.mjs` by `test/splatjob.test.mjs`, so they cannot drift apart silently.

## What the Syok page does and does not do

- Switching it on (Settings > Advanced, risk box, Apply) and saving a Cloud GPU endpoint named `SPLAT` only **shows** a "From photos" section in the Captured panel. It looks at your photos **on your device** (size and sharpness), applies the capture gate, and shows the request above.
- **The page does not call your endpoint.** Sending is not built, and the page's content rules do not allow its address. You can call it yourself (for example with `curl -F job=@job.json -F photos=@photos.zip -H "Modal-Key: ..." -H "Modal-Secret: ..." <address>/submit`).
- It does **not** look for people in the photos and does **not** measure overlap between photos (the gate warns that they were not measured).

## Not verified

- That `app.py` installs, builds the CUDA parts, starts or generates anything. The `pip install -r examples/requirements.txt --no-build-isolation` step may need a GPU image or extra build tools; the torch versions are copied from gsplat's `requirements.txt` as read on 24 Dec 2026.
- The pycolmap calls (`extract_features`, `match_exhaustive`, `match_sequential`, `incremental_mapping`, `Reconstruction.num_reg_images`, `CameraMode.SINGLE`) were checked **by name and signature only** against pycolmap 4.2.1 installed on a computer without a GPU; nothing was run on photos. PyPI's pycolmap wheel is CPU-only, so matching may be slow with 300 photos.
- The trainer's command-line names (`default`, `--data_dir`, `--result_dir`, `--data_factor`, `--max_steps`, `--save_ply`, `--ply_steps`, `--eval_steps`, `--save_steps`, `--disable_viewer`, `--disable_video`) were read in `simple_trainer.py` on 24 Dec 2026, not run. Setting `--eval_steps` and `--save_steps` to 10**9 is meant to skip evaluation, but the script still builds its LPIPS metric when it starts, which downloads the weights of a small image network (torchvision's AlexNet by default). **The licence of those downloaded weights was not checked.**
- That the `.ply` gsplat writes loads in the Captured panel (the panel's own tests use a synthetic splat only), how large it is, and whether 7,000 steps give a usable place.
- Whether the Modal Volume calls, `spawn`, `scaledown_window` and `modal.asgi_app(requires_proxy_auth=True)` match the Modal version you install (checked only against Modal's pages on proxy auth and web timeouts).
- GPU seconds per place, the best card, cold-start time, and what fraction of real phone captures COLMAP can place.

To remove everything: `modal app stop syok-splat-example`, then delete the Volume `syok-splat-jobs` in Modal (it holds your photos and results).
