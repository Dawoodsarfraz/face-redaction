# Face Redactor

Redact faces in short videos automatically with `yolov6n-face.pt` (Ultralytics), or manually redact images directly in the browser without any model.

## Modes

- **Video (auto detect):** Loads `yolov6n-face.pt` on the FastAPI server (`server.py`). For demo friendliness, playback, seeking, and export are capped at the **first 5 seconds**. Frames are downscaled to max `640px` wide (JPEG quality `0.65`) and sent to `/detect` at **~4 FPS** (`imgsz=416`), reusing boxes between calls. Export records the redacted canvas and audio in real time.
- **Image (draw boxes):** Runs **100% client-side** with no model or server required. Upload an image, click and drag to draw one or more bounding boxes, switch mask style (**Black box**, **Pixelate**, or **Blur**), use **Undo** / **Clear boxes**, and download the redacted PNG.

## Local Setup

### Full app (Video + Image modes)

```bash
uv lock
uv sync
uv run server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in Chrome or Edge. The server loads the model at startup.

### Image mode only (no PyTorch install)

```bash
python3 -m http.server 8000 --directory public
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) and switch to the **Image (draw boxes)** tab.

## Video Controls

- `Space`: play / pause
- `←` / `→`: jump 1 second
- `,` / `.`: step one frame

## Deploying on Vercel

Static frontend files live in `public/` and Vercel auto-detects `server.py` (FastAPI) via `pyproject.toml` (configured with CPU-only PyTorch and `opencv-python-headless`).

1. Generate and commit `uv.lock` locally (`uv lock`).
2. In Vercel **Project Settings → Environment Variables**, add:
   ```env
   VERCEL_SUPPORT_LARGE_FUNCTIONS=1
   ```
3. Push to your connected Git repository.

> **Notes:** On Vercel, request bodies are capped at **4.5 MB** (`server.py` enforces `4 MB` when `VERCEL` is set). Hobby plan functions run on 1 vCPU / 2 GB RAM with a 4 CPU-hour/month cap, so expect a cold start on the first video detection request. When deployed remotely, video frames are uploaded to your server for detection; **Image mode** never leaves the browser.
