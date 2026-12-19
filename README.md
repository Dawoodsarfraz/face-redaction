# Face Redactor

The app loads `models/yolov6n-face.pt` directly with Ultralytics. It runs locally; video frames are sent only to the local Python server, never to an external service.

## Setup

From the project directory, sync the dependencies and start the local server:

```bash
uv sync
uv run server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in Chrome or Edge. The server loads the model at startup. Keep the terminal open while using the app.

## Controls

Space play/pause, ← → jump 10 seconds, `,` `.` step one frame. Export records the redacted video in real time.
