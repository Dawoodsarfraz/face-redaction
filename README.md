# Face Redactor

Manually redact faces in images directly in your browser. Everything runs 100% client-side with no server, model, or upload required.

## Features

- Upload any image supported by your browser.
- Click and drag to draw one or more redaction boxes.
- Switch mask style anytime (**Black box**, **Pixelate**, or **Blur**).
- **Undo** the last box or **Clear boxes**.
- Download the redacted PNG.

## Local Setup

```bash
python3 -m http.server 8000 --directory public
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000).

## Deploying on Vercel

`vercel.json` configures the project as a static site serving `public/` directly with no Python build or package installation. `.vercelignore` excludes the unused backend files (`server.py`, `pyproject.toml`, `uv.lock`, `yolov6n-face.pt`) from deployments while keeping them in the repository.

In Vercel **Project Settings** (if previously configured for FastAPI):

- **Framework Preset:** `Other`
- **Build Command:** *(empty)*
- **Output Directory:** `public`
- Remove `VERCEL_SUPPORT_LARGE_FUNCTIONS` from Environment Variables (no longer needed).
