#!/usr/bin/env python3
"""Serve the local face-redaction app and its PyTorch model."""

import io
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from ultralytics import YOLO
import uvicorn

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "models" / "yolov6n-face.pt"
MAX_IMAGE_BYTES = 20 * 1024 * 1024

if not MODEL_PATH.is_file():
    raise FileNotFoundError(f"Face model not found: {MODEL_PATH}")

model = YOLO(str(MODEL_PATH))
app = FastAPI()


@app.get("/")
def index() -> FileResponse:
    return FileResponse(ROOT / "index.html")


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ready": True}


@app.post("/detect")
async def detect(
    request: Request,
    confidence: float = Query(0.35, ge=0.1, le=0.9),
) -> list[dict[str, float]]:
    image_bytes = await request.body()
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be between 1 byte and 20 MB.")

    try:
        image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(status_code=400, detail="Request body must be a valid image.") from exc

    results = model.predict(
        source=image,
        imgsz=640,
        conf=confidence,
        verbose=False,
    )
    boxes = results[0].boxes
    if boxes is None:
        return []

    detections = []
    for coordinates, score in zip(boxes.xyxy.tolist(), boxes.conf.tolist()):
        x1, y1, x2, y2 = coordinates
        detections.append({
            "x": x1,
            "y": y1,
            "w": x2 - x1,
            "h": y2 - y1,
            "s": score,
        })
    return detections


app.mount("/", StaticFiles(directory=ROOT), name="static")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
