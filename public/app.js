'use strict';
const $ = id => document.getElementById(id);
const mk = () => document.createElement('canvas');

const tc = mk(), tctx = tc.getContext('2d'); // tiny canvas used for pixelation

function applyRedaction(targetCtx, srcCanvas, boxes, mode) {
  const cw = srcCanvas.width, ch = srcCanvas.height;
  for (let { x, y, w, h } of boxes) {
    x = Math.max(0, x);
    y = Math.max(0, y);
    w = Math.min(cw - x, w);
    h = Math.min(ch - y, h);
    if (w <= 0 || h <= 0) continue;
    if (mode === 'black') {
      targetCtx.fillStyle = '#000';
      targetCtx.fillRect(x, y, w, h);
    } else if (mode === 'blur') {
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(x, y, w, h);
      targetCtx.clip();
      targetCtx.filter = `blur(${Math.max(w, h) / 5}px)`;
      targetCtx.drawImage(srcCanvas, 0, 0);
      targetCtx.restore();
    } else {
      const k = Math.max(8, Math.max(w, h) / 10);
      tc.width = Math.max(1, Math.round(w / k));
      tc.height = Math.max(1, Math.round(h / k));
      tctx.drawImage(srcCanvas, x, y, w, h, 0, 0, tc.width, tc.height);
      targetCtx.imageSmoothingEnabled = false;
      targetCtx.drawImage(tc, 0, 0, tc.width, tc.height, x, y, w, h);
      targetCtx.imageSmoothingEnabled = true;
    }
  }
}

/* =========================================================
   IMAGE MODE (manual bbox drawing, 100% client-side)
   ========================================================= */
const imgCanvas = $('img-out'), ictx = imgCanvas.getContext('2d');
const imgSrc = mk(), imgSrcCtx = imgSrc.getContext('2d');
let imgBoxes = [], imgName = 'image', imgLoaded = false;
let drawing = false, startPt = null, previewBox = null;

function updateImageUI() {
  $('img-undo').disabled = !imgBoxes.length;
  $('img-clear').disabled = !imgBoxes.length;
  $('img-dl').disabled = !imgLoaded;
}

function drawImageCanvas(includePreview = true) {
  if (!imgLoaded) return;
  ictx.clearRect(0, 0, imgCanvas.width, imgCanvas.height);
  ictx.drawImage(imgSrc, 0, 0);
  applyRedaction(ictx, imgSrc, imgBoxes, $('img-mode').value);
  if (includePreview && previewBox) {
    ictx.save();
    ictx.fillStyle = 'rgba(36, 71, 245, 0.18)';
    ictx.strokeStyle = '#2447f5';
    ictx.lineWidth = Math.max(2, imgCanvas.width / 400);
    ictx.setLineDash([8, 6]);
    ictx.fillRect(previewBox.x, previewBox.y, previewBox.w, previewBox.h);
    ictx.strokeRect(previewBox.x, previewBox.y, previewBox.w, previewBox.h);
    ictx.restore();
  }
}

function canvasPoint(e) {
  const r = imgCanvas.getBoundingClientRect();
  return {
    x: Math.min(Math.max(0, (e.clientX - r.left) * (imgCanvas.width / r.width)), imgCanvas.width),
    y: Math.min(Math.max(0, (e.clientY - r.top) * (imgCanvas.height / r.height)), imgCanvas.height)
  };
}

$('img-file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  imgName = f.name.replace(/\.[^.]+$/, '');
  const url = URL.createObjectURL(f);
  const img = new Image();
  img.onload = () => {
    imgSrc.width = imgCanvas.width = img.naturalWidth;
    imgSrc.height = imgCanvas.height = img.naturalHeight;
    imgSrcCtx.drawImage(img, 0, 0);
    imgBoxes = [];
    previewBox = null;
    imgLoaded = true;
    $('img-stage').hidden = false;
    $('img-hint').textContent = 'Drag on the image to add redaction boxes. Change mask style anytime, then download.';
    drawImageCanvas();
    updateImageUI();
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    $('img-hint').textContent = 'Could not load that image file.';
  };
  img.src = url;
};

imgCanvas.addEventListener('pointerdown', e => {
  if (!imgLoaded) return;
  drawing = true;
  startPt = canvasPoint(e);
  previewBox = { x: startPt.x, y: startPt.y, w: 0, h: 0 };
  imgCanvas.setPointerCapture(e.pointerId);
});

imgCanvas.addEventListener('pointermove', e => {
  if (!drawing) return;
  const pt = canvasPoint(e);
  previewBox = {
    x: Math.min(startPt.x, pt.x),
    y: Math.min(startPt.y, pt.y),
    w: Math.abs(pt.x - startPt.x),
    h: Math.abs(pt.y - startPt.y)
  };
  drawImageCanvas(true);
});

const finishDraw = e => {
  if (!drawing) return;
  drawing = false;
  if (imgCanvas.hasPointerCapture(e.pointerId)) imgCanvas.releasePointerCapture(e.pointerId);
  if (previewBox && previewBox.w >= 4 && previewBox.h >= 4) {
    imgBoxes.push(previewBox);
  }
  previewBox = null;
  drawImageCanvas(false);
  updateImageUI();
};
imgCanvas.addEventListener('pointerup', finishDraw);
imgCanvas.addEventListener('pointercancel', finishDraw);

$('img-mode').onchange = () => drawImageCanvas(false);
$('img-undo').onclick = () => { imgBoxes.pop(); drawImageCanvas(false); updateImageUI(); };
$('img-clear').onclick = () => { imgBoxes = []; drawImageCanvas(false); updateImageUI(); };
$('img-dl').onclick = () => {
  if (!imgLoaded) return;
  drawImageCanvas(false);
  imgCanvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${imgName}-redacted.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
};
