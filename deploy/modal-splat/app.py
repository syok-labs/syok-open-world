"""Photos-to-splat example endpoint for YOUR OWN Modal account.   *** UNTESTED: nothing in this file has been run on a GPU (or at all). ***

Read README.md first. What this does, if it works as written:
  POST /submit   (multipart: `job` = the JSON from the Syok page, `photos` = a zip of JPEG/PNG photos)
                 -> checks the request with the same limits as src/splatjob.mjs, stores the zip in a Modal Volume, starts the GPU job, answers {status, job_id}.
  GET  /status?job_id=...  -> {status: queued | running | succeeded | failed | refused, reasons?, result?, gpu_seconds?}
  GET  /result?job_id=...  -> the finished .ply (only when the status is succeeded)
The job: COLMAP (through pycolmap, BSD-3-Clause) finds where each photo was taken, then gsplat (Apache-2.0), the trainer in nerfstudio's gsplat repository
(examples/simple_trainer.py), trains the splat and writes a .ply.
NOT used on purpose: the original 3D Gaussian Splatting code (graphdeco-inria) is for non-commercial use; MoGe-2's pretrained weights are CC BY-NC-SA 4.0 (non-commercial),
so NO scale estimate is made here. The person sets the real scale in the Captured panel with two points and a typed distance.
No key is in this file. The endpoint is protected by Modal's own proxy auth tokens (you create those in your Modal settings). Do not paste a token into the Syok page.
"""
import json
import os
import re
import subprocess
import tempfile
import time
import uuid
import zipfile

import modal

APP_NAME = "syok-splat-example"
VOLUME_NAME = "syok-splat-jobs"
GPU = os.environ.get("SPLAT_GPU", "L40S")   # not measured: any card with enough memory for the photo count and size may do; the page's cost figure stays "unknown"
JOBS_DIR = "/jobs"
GSPLAT_REF = os.environ.get("GSPLAT_REF", "main")   # PIN THIS to a commit of nerfstudio-project/gsplat that you have read before you deploy
GSPLAT_DIR = "/opt/gsplat"

# ---- limits: the SAME numbers as src/splatjob.mjs (test/splatjob.test.mjs compares them, so they cannot drift apart silently) ----
CONTRACT = "syok-splat-job/1"
MIN_PHOTOS, MAX_PHOTOS = 30, 300
MAX_PHOTO_BYTES = 25 * 1024 * 1024
MAX_TOTAL_BYTES = 1024 * 1024 * 1024
ITER_MIN, ITER_MAX, ITER_DEFAULT = 1000, 30000, 7000
LONG_SIDE_MIN, LONG_SIDE_MAX = 640, 2400
MATCHERS = ("exhaustive", "sequential")
MIN_REGISTERED_SHARE = 0.6
JOB_TIMEOUT_SECONDS = 60 * 60
ALLOWED_EXT = (".jpg", ".jpeg", ".png")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "build-essential", "ninja-build", "libgl1", "libglib2.0-0")
    .pip_install("torch==2.9.1", "torchvision==0.24.1")   # the versions gsplat's examples/requirements.txt pins (read 24 Dec 2026); check against the ref you pin
    .pip_install("fastapi[standard]", "python-multipart", "pycolmap>=3.10.0", "pillow", "numpy")
    .run_commands(
        f"git clone https://github.com/nerfstudio-project/gsplat {GSPLAT_DIR}",
        f"cd {GSPLAT_DIR} && git checkout {GSPLAT_REF}",
        # the trainer script needs the package and its example requirements; building the CUDA parts may need a GPU image: UNTESTED
        f"cd {GSPLAT_DIR} && pip install -e . && pip install -r examples/requirements.txt --no-build-isolation",
    )
)
app = modal.App(APP_NAME, image=image)
volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)

REASONS = {
    "bad_request": "The request did not match the contract.",
    "too_few_photos": f"At least {MIN_PHOTOS} photos are needed.",
    "too_many_photos": f"At most {MAX_PHOTOS} photos.",
    "photo_too_large": f"A photo is bigger than {MAX_PHOTO_BYTES // 1048576} MiB.",
    "total_too_large": "The zip is too big.",
    "bad_file": "The zip holds something that is not a JPEG or PNG, or an unsafe path.",
    "no_poses": "COLMAP could not place any photo.",
    "few_registered": "COLMAP placed fewer than 60% of the photos.",
    "out_of_memory": "The GPU ran out of memory.",
    "timeout": "The job took too long.",
}


def whole(v):
    return isinstance(v, int) and not isinstance(v, bool)


def job_problems(job):
    """Request body checks. Returns a list of reason codes (empty = fine). Same rules as splatRefusals in src/splatjob.mjs for the numbers a request carries."""
    p = []
    if not isinstance(job, dict) or job.get("contract") != CONTRACT:
        return ["bad_request"]
    params = job.get("params") or {}
    if params.get("sfm") != "colmap" or params.get("trainer") != "gsplat" or params.get("output") != "ply":
        p.append("bad_request")
    if params.get("matcher") not in MATCHERS:
        p.append("bad_request")
    it, side = params.get("iterations"), params.get("max_long_side")
    if not whole(it) or not ITER_MIN <= it <= ITER_MAX:
        p.append("bad_request")
    if not whole(side) or not LONG_SIDE_MIN <= side <= LONG_SIDE_MAX:
        p.append("bad_request")
    ph = job.get("photos") or {}
    n = ph.get("count")
    if not whole(n) or n < MIN_PHOTOS:
        p.append("too_few_photos")
    elif n > MAX_PHOTOS:
        p.append("too_many_photos")
    if (job.get("scale") or {}).get("estimator") is not None:
        p.append("bad_request")   # no scale estimator exists here
    return sorted(set(p))


def safe_photos(zip_path):
    """Lists the photo entries of a zip, refusing unsafe paths, wrong types, too many, too big, and a zip bomb (declared sizes are checked before anything is extracted)."""
    out, total = [], 0
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():
            if info.is_dir() or info.filename.startswith("__MACOSX/") or os.path.basename(info.filename).startswith("."):
                continue
            name = info.filename
            if name.startswith("/") or ".." in name.split("/") or "\\" in name or not name.lower().endswith(ALLOWED_EXT):
                return None, "bad_file"
            if info.file_size > MAX_PHOTO_BYTES:
                return None, "photo_too_large"
            total += info.file_size
            if total > MAX_TOTAL_BYTES:
                return None, "total_too_large"
            out.append(name)
    if len(out) < MIN_PHOTOS:
        return None, "too_few_photos"
    if len(out) > MAX_PHOTOS:
        return None, "too_many_photos"
    return out, None


def write_status(job_dir, **fields):
    with open(os.path.join(job_dir, "status.json"), "w") as fh:
        json.dump(fields, fh)
    volume.commit()


@app.function(gpu=GPU, volumes={JOBS_DIR: volume}, timeout=JOB_TIMEOUT_SECONDS)
def run_job(job_id: str):
    """The GPU job. Reads /jobs/<id>/photos.zip and job.json, writes status.json and result.ply."""
    import pycolmap
    from PIL import Image

    volume.reload()
    job_dir = os.path.join(JOBS_DIR, job_id)
    started = time.time()
    with open(os.path.join(job_dir, "job.json")) as fh:
        job = json.load(fh)
    params = job["params"]

    def refuse(code, status="refused"):
        write_status(job_dir, status=status, reasons=[{"code": code}], gpu_seconds=round(time.time() - started, 1))

    names, why = safe_photos(os.path.join(job_dir, "photos.zip"))
    if why:
        return refuse(why)
    write_status(job_dir, status="running")
    work = os.path.join(job_dir, "work")
    images = os.path.join(work, "images")
    os.makedirs(images, exist_ok=True)
    with zipfile.ZipFile(os.path.join(job_dir, "photos.zip")) as z:
        for i, name in enumerate(sorted(names)):
            with z.open(name) as src, tempfile.TemporaryFile() as tmp:
                tmp.write(src.read(MAX_PHOTO_BYTES + 1))
                tmp.seek(0)
                im = Image.open(tmp)
                im.load()
            im = im.convert("RGB")
            k = min(1.0, params["max_long_side"] / max(im.size))
            if k < 1.0:
                im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
            im.save(os.path.join(images, f"{i:04d}.jpg"), quality=95)   # sorted names keep the walking order for the sequential matcher

    # 1. camera positions with COLMAP (pycolmap, BSD-3-Clause). CPU SIFT from the PyPI wheel: slower than a GPU build, no extra licence.
    db = os.path.join(work, "database.db")
    sparse = os.path.join(work, "sparse")
    os.makedirs(sparse, exist_ok=True)
    pycolmap.extract_features(db, images, camera_mode=pycolmap.CameraMode.SINGLE)
    if params["matcher"] == "sequential":
        pycolmap.match_sequential(db)
    else:
        pycolmap.match_exhaustive(db)
    maps = pycolmap.incremental_mapping(db, images, sparse)
    if not maps:
        return refuse("no_poses", "failed")
    best = max(maps.values(), key=lambda m: m.num_reg_images())
    if best.num_reg_images() < MIN_REGISTERED_SHARE * len(names):
        return refuse("few_registered", "failed")
    os.makedirs(os.path.join(sparse, "0"), exist_ok=True)
    best.write(os.path.join(sparse, "0"))   # the layout examples/datasets/colmap.py reads: <data_dir>/sparse/0 and <data_dir>/images

    # 2. training with gsplat's own example trainer (Apache-2.0). Evaluation is pushed out of reach (step 10**9) so no metric network is needed;
    #    the trainer still builds one at start-up, which downloads its weights: UNTESTED, see README "Not verified".
    result_dir = os.path.join(work, "result")
    steps = params["iterations"]
    cmd = [
        "python", "simple_trainer.py", "default",
        "--data_dir", work, "--result_dir", result_dir, "--data_factor", "1",
        "--max_steps", str(steps), "--save_ply", "--ply_steps", str(steps), "--eval_steps", str(10**9), "--save_steps", str(10**9),
        "--disable_viewer", "--disable_video",
    ]
    run = subprocess.run(cmd, cwd=os.path.join(GSPLAT_DIR, "examples"), capture_output=True, text=True)
    if run.returncode != 0:
        oom = "out of memory" in (run.stderr or "").lower()
        return refuse("out_of_memory" if oom else "bad_request", "failed")
    plys = sorted(f for f in os.listdir(os.path.join(result_dir, "ply")) if f.endswith(".ply"))
    if not plys:
        return refuse("bad_request", "failed")
    final = os.path.join(job_dir, "result.ply")
    os.replace(os.path.join(result_dir, "ply", plys[-1]), final)
    write_status(
        job_dir, status="succeeded", gpu_seconds=round(time.time() - started, 1),
        result={"format": "ply", "bytes": os.path.getsize(final), "photos_total": len(names), "photos_registered": best.num_reg_images()},
    )   # no scale_estimate: none is made


def _make_web():
    from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile

    web = FastAPI()

    def read_status(job_id):
        if not re.fullmatch(r"[0-9a-f]{32}", job_id):
            raise HTTPException(status_code=422, detail=["bad_request"])
        volume.reload()
        path = os.path.join(JOBS_DIR, job_id, "status.json")
        if not os.path.exists(path):
            raise HTTPException(status_code=404, detail=["bad_request"])
        with open(path) as fh:
            return json.load(fh), os.path.join(JOBS_DIR, job_id)

    @web.post("/submit")
    async def submit_route(job: str = Form(...), photos: UploadFile = File(...)):
        try:
            body = json.loads(job)
        except ValueError:
            raise HTTPException(status_code=422, detail=["bad_request"])
        bad = job_problems(body)
        if bad:
            raise HTTPException(status_code=422, detail={"status": "refused", "reasons": [{"code": c} for c in bad]})
        job_id = uuid.uuid4().hex
        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir)
        size = 0
        with open(os.path.join(job_dir, "photos.zip"), "wb") as fh:
            while chunk := await photos.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_TOTAL_BYTES:
                    raise HTTPException(status_code=413, detail={"status": "refused", "reasons": [{"code": "total_too_large"}]})
                fh.write(chunk)
        with open(os.path.join(job_dir, "job.json"), "w") as fh:
            json.dump(body, fh)
        write_status(job_dir, status="queued")
        run_job.spawn(job_id)
        return {"status": "queued", "job_id": job_id}

    @web.get("/status")
    def status_route(job_id: str):
        st, _ = read_status(job_id)
        return st

    @web.get("/result")
    def result_route(job_id: str):
        st, d = read_status(job_id)
        if st.get("status") != "succeeded":
            raise HTTPException(status_code=409, detail=st)
        with open(os.path.join(d, "result.ply"), "rb") as fh:
            return Response(content=fh.read(), media_type="application/octet-stream")

    return web


@app.function(volumes={JOBS_DIR: volume}, timeout=600, scaledown_window=60)
@modal.asgi_app(requires_proxy_auth=True)
def web():
    """The three routes above behind Modal's proxy auth (callers send the Modal-Key and Modal-Secret headers). UNTESTED."""
    return _make_web()
