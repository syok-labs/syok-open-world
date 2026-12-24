"""LTX-2.5 example endpoint for YOUR OWN Modal account.   *** UNTESTED: nothing in this file has been run on a GPU. ***

Read README.md first. What this does, if it works as written:
  1. `modal run app.py::download` downloads the LTX-2.5 weights (about 66 GiB, from Hugging Face) into a Modal Volume in your account.
  2. `modal deploy app.py` publishes one POST endpoint. It checks the request with the same limits as src/ltx.mjs, runs the documented
     ltx_pipelines.distilled command once, and returns the .mp4.
No key is in this file. Your Hugging Face token lives in a Modal Secret you create yourself; the endpoint is protected by Modal's own proxy
auth tokens (you create those in your Modal settings). Do not paste either into the Syok page.

Licence: the LTX-2.x weights are under the LTX-2.x Community License (Lightricks), not Apache-2.0. Read README.md section "Licence" before you deploy.
"""
import os
import subprocess
import tempfile

import modal

APP_NAME = "syok-ltx-example"
VOLUME_NAME = "syok-ltx-weights"
HF_SECRET_NAME = "huggingface"            # create it yourself: modal secret create huggingface HF_TOKEN=<your read token>
LTX_REF = os.environ.get("LTX_REF", "main")   # PIN THIS to a commit you have read before you deploy
GPU = os.environ.get("LTX_GPU", "H100")   # H100 or A100-80GB; not measured: a smaller card may run out of memory
WEIGHTS_DIR = "/weights"
REPO_ID = "Lightricks/LTX-2.5"
FILES = [   # the five files the repository's Quick Start downloads for DistilledPipeline
    "diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors",
    "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
    "vae/ltx-2.5-video-vae-bf16.safetensors",
    "vae/ltx-2.5-audio-vae-bf16.safetensors",
    "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors",
]

# ---- limits: the SAME numbers as src/ltx.mjs (test/ltx.test.mjs compares them, so they cannot drift apart silently) ----
PIPELINE = "distilled"
SIZE_DIVISOR = 64
FRAME_STEP = 8
FPS = 24
MIN_W, MIN_H, MAX_W, MAX_H = 256, 256, 1920, 1088
MIN_FRAMES, MAX_FRAMES = 9, 121
MAX_PROMPT_WORDS, MAX_PROMPT_CHARS = 200, 2000
MAX_SEED = 2147483647

app = modal.App(APP_NAME)
volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "ffmpeg")
    .pip_install("huggingface_hub", "fastapi[standard]")
    # UNTESTED install path: the repository is a uv workspace; if pip cannot resolve it, follow the repository's own installation guide instead.
    .run_commands(
        "git clone https://github.com/Lightricks/LTX-2 /opt/ltx2",
        f"cd /opt/ltx2 && git checkout {LTX_REF}",
        "cd /opt/ltx2 && pip install -e packages/ltx-core -e packages/ltx-pipelines",
    )
)


def problems(body: dict) -> list:
    """Every reason this request is refused (same rules as ltxProblems in src/ltx.mjs)."""
    p = []
    prompt = body.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        p.append("The prompt is empty.")
    else:
        if len(prompt.strip()) > MAX_PROMPT_CHARS:
            p.append(f"The prompt is longer than {MAX_PROMPT_CHARS} characters.")
        if len(prompt.split()) > MAX_PROMPT_WORDS:
            p.append(f"The prompt is longer than {MAX_PROMPT_WORDS} words.")
    if body.get("pipeline", PIPELINE) != PIPELINE:
        p.append(f'Only the "{PIPELINE}" pipeline is supported.')

    def whole(v):
        return isinstance(v, int) and not isinstance(v, bool)

    for name, lo, hi in (("width", MIN_W, MAX_W), ("height", MIN_H, MAX_H)):
        v = body.get(name)
        if not whole(v):
            p.append(f"{name} must be a whole number.")
        elif v % SIZE_DIVISOR:
            p.append(f"{name} {v} is not a multiple of {SIZE_DIVISOR}.")
        elif not lo <= v <= hi:
            p.append(f"{name} {v} is outside {lo} to {hi}.")
    n = body.get("num_frames")
    if not whole(n):
        p.append("num_frames must be a whole number.")
    elif (n - 1) % FRAME_STEP:
        p.append(f"num_frames {n} must be {FRAME_STEP} x k + 1.")
    elif not MIN_FRAMES <= n <= MAX_FRAMES:
        p.append(f"num_frames {n} is outside {MIN_FRAMES} to {MAX_FRAMES}.")
    if body.get("frame_rate") != FPS:
        p.append(f"frame_rate must be {FPS}.")
    seed = body.get("seed")
    if not whole(seed) or not 0 <= seed <= MAX_SEED:
        p.append(f"seed must be a whole number from 0 to {MAX_SEED}.")
    return p


@app.function(image=image, volumes={WEIGHTS_DIR: volume}, secrets=[modal.Secret.from_name(HF_SECRET_NAME)], timeout=60 * 60 * 3)
def download():
    """Run once: modal run app.py::download . Needs your Hugging Face account to have accepted the LTX-2.5 terms."""
    from huggingface_hub import hf_hub_download

    for f in FILES:
        hf_hub_download(REPO_ID, f, local_dir=WEIGHTS_DIR, token=os.environ["HF_TOKEN"])
    volume.commit()


@app.cls(image=image, gpu=GPU, volumes={WEIGHTS_DIR: volume}, timeout=60 * 20, scaledown_window=60)
class Ltx:
    @modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
    def generate(self, body: dict):
        from fastapi import HTTPException, Response

        bad = problems(body)
        if bad:
            raise HTTPException(status_code=422, detail=bad)
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out.mp4")
            cmd = [
                "python", "-m", "ltx_pipelines.distilled",
                "--transformer-path", f"{WEIGHTS_DIR}/{FILES[0]}",
                "--text-encoder-path", f"{WEIGHTS_DIR}/{FILES[1]}",
                "--video-vae-path", f"{WEIGHTS_DIR}/{FILES[2]}",
                "--audio-vae-path", f"{WEIGHTS_DIR}/{FILES[3]}",
                "--spatial-upsampler-path", f"{WEIGHTS_DIR}/{FILES[4]}",
                "--height", str(body["height"]), "--width", str(body["width"]),
                "--num-frames", str(body["num_frames"]), "--frame-rate", str(body["frame_rate"]),
                "--seed", str(body["seed"]), "--prompt", body["prompt"].strip(), "--output-path", out,
            ]
            # Do not add flags that turn off safety, watermark or disclosure features: the licence forbids it (README, Licence).
            run = subprocess.run(cmd, capture_output=True, text=True)
            if run.returncode != 0:
                raise HTTPException(status_code=500, detail=run.stderr[-2000:])
            with open(out, "rb") as fh:
                return Response(content=fh.read(), media_type="video/mp4")
