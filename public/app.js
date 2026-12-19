'use strict';
const $ = id => document.getElementById(id);
const mk = () => document.createElement('canvas');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const once = (el, ev) => new Promise(r => el.addEventListener(ev, r, { once: true }));
const fmt = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

const MAX_DEMO_SECONDS = 5;
const DETECT_INTERVAL_MS = 250; // ~4 FPS during playback for fast demo usage
const MAX_DETECT_WIDTH = 640;
const tc = mk(), tctx = tc.getContext('2d'); // tiny canvas used for pixelation

/* ---------- shared redaction helper ---------- */
function applyRedaction(targetCtx, srcCanvas, boxes, mode, padX = 0, padY = 0) {
  const cw = srcCanvas.width, ch = srcCanvas.height;
  for (let { x, y, w, h } of boxes) {
    const px = w * padX, py = h * padY;
    x = Math.max(0, x - px); y = Math.max(0, y - py);
    w = Math.min(cw - x, w + 2 * px); h = Math.min(ch - y, h + 2 * py);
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

/* ---------- tabs ---------- */
let activeTab = 'video';
const setTab = tab => {
  activeTab = tab;
  const isVideo = tab === 'video';
  $('tab-video').setAttribute('aria-selected', String(isVideo));
  $('tab-image').setAttribute('aria-selected', String(!isVideo));
  $('panel-video').hidden = !isVideo;
  $('panel-image').hidden = isVideo;
  if (!isVideo) v.pause();
};
$('tab-video').onclick = () => setTab('video');
$('tab-image').onclick = () => setTab('image');

/* =========================================================
   VIDEO MODE (auto face detection, capped to 5s for demo)
   ========================================================= */
const v = $('src'), out = $('out'), octx = out.getContext('2d');
const fc = mk(), fctx = fc.getContext('2d'); // snapshot of the current source frame
const dc = mk(), dctx = dc.getContext('2d'); // downscaled snapshot sent to /detect
let modelReady = false, busy = false, pending = false, exporting = false, fname = 'video';
let lastBoxes = [], lastDetectAt = 0, demoDuration = 0;

const status = (t, ok) => { $('status').textContent = t; $('status').dataset.ok = !!ok; };
const updateUI = () => { $('export').disabled = !(modelReady && v.videoWidth) || exporting; };

/* ---------- model health ---------- */
fetch('/health')
  .then(response => {
    if (!response.ok) throw new Error(`Model server returned ${response.status}`);
    return response.json();
  })
  .then(() => {
    modelReady = true;
    status('Model ready', true);
    updateUI();
    render(true);
  })
  .catch(error => {
    console.error(error);
    status('Model unavailable (Image mode still works)');
  });

/* ---------- detection ---------- */
async function detect() {
  const scale = fc.width > MAX_DETECT_WIDTH ? MAX_DETECT_WIDTH / fc.width : 1;
  dc.width = Math.max(1, Math.round(fc.width * scale));
  dc.height = Math.max(1, Math.round(fc.height * scale));
  dctx.drawImage(fc, 0, 0, dc.width, dc.height);
  const image = await new Promise(resolve => dc.toBlob(resolve, 'image/jpeg', 0.65));
  if (!image) throw new Error('Could not encode the video frame.');
  const response = await fetch(`/detect?confidence=${encodeURIComponent($('conf').value)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: image
  });
  if (!response.ok) throw new Error(`Face detection failed (${response.status}): ${await response.text()}`);
  const boxes = await response.json();
  if (scale === 1) return boxes;
  const inv = 1 / scale;
  return boxes.map(b => ({ x: b.x * inv, y: b.y * inv, w: b.w * inv, h: b.h * inv, s: b.s }));
}

function drawVideoFrame(boxes) {
  octx.drawImage(fc, 0, 0);
  applyRedaction(octx, fc, boxes, $('mode').value, 0.2, 0.25);
}

/* The right canvas only ever receives an already-redacted frame, so an unredacted frame is never shown or recorded. */
async function render(force = false) {
  if (!modelReady || v.readyState < 2 || !fc.width) return;
  if (activeTab !== 'video' && !exporting) return;

  const now = performance.now();
  const shouldDetect = force || ((!v.paused || exporting) && now - lastDetectAt >= DETECT_INTERVAL_MS);

  if (!shouldDetect || busy) {
    if (shouldDetect && busy) pending = true;
    if (!v.paused || exporting || force) {
      fctx.drawImage(v, 0, 0);
      drawVideoFrame(lastBoxes);
    }
    return;
  }

  busy = true;
  try {
    do {
      pending = false;
      fctx.drawImage(v, 0, 0);
      lastBoxes = await detect();
      lastDetectAt = performance.now();
      drawVideoFrame(lastBoxes);
    } while (pending);
  } catch (e) {
    console.error(e);
    status('Detection failed. Check the server logs.');
  }
  busy = false;
}

const onFrame = f => v.requestVideoFrameCallback ? v.requestVideoFrameCallback(f) : requestAnimationFrame(f);
const loop = () => {
  if (demoDuration && v.currentTime >= demoDuration && !v.paused && !exporting) {
    v.pause();
    v.currentTime = demoDuration;
  }
  render(false);
  onFrame(loop);
};
onFrame(loop);

v.addEventListener('loadedmetadata', () => {
  fc.width = out.width = v.videoWidth;
  fc.height = out.height = v.videoHeight;
  lastBoxes = [];
  lastDetectAt = 0;
  demoDuration = Math.min(v.duration || 0, MAX_DEMO_SECONDS);
  const note = $('vnote');
  if (v.duration > MAX_DEMO_SECONDS) {
    note.textContent = `Demo limit: using the first ${MAX_DEMO_SECONDS}s of this ${v.duration.toFixed(1)}s video.`;
    note.hidden = false;
  } else {
    note.hidden = true;
  }
  $('time').textContent = `${fmt(0)} / ${fmt(demoDuration)}`;
  updateUI();
});
v.addEventListener('loadeddata', () => render(true));
v.addEventListener('seeked', () => render(true));
$('conf').oninput = e => { $('confv').value = e.target.value; render(true); };
$('mode').onchange = () => {
  if (fc.width && v.readyState >= 2) drawVideoFrame(lastBoxes);
};

/* ---------- player ---------- */
$('file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  fname = f.name.replace(/\.[^.]+$/, '');
  $('dl').hidden = true;
  v.src = URL.createObjectURL(f);
};
$('play').onclick = () => {
  if (v.paused) {
    if (demoDuration && v.currentTime >= demoDuration) v.currentTime = 0;
    v.play();
  } else {
    v.pause();
  }
};
v.onplay = () => $('play').textContent = 'Pause';
v.onpause = () => $('play').textContent = 'Play';
document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
  if (b.dataset.frame) v.pause(); // frame stepping assumes ~30 fps
  const maxT = demoDuration || v.duration || 0;
  v.currentTime = Math.min(Math.max(0, v.currentTime + +b.dataset.d), maxT);
});
let drag = false;
$('seek').oninput = e => {
  drag = true;
  const maxT = demoDuration || v.duration || 0;
  v.currentTime = e.target.value / 1000 * maxT;
};
$('seek').onchange = () => drag = false;
v.ontimeupdate = () => {
  const maxT = demoDuration || v.duration || 0;
  if (maxT && v.currentTime >= maxT && !v.paused && !exporting) {
    v.pause();
    v.currentTime = maxT;
  }
  const cur = Math.min(v.currentTime, maxT);
  if (!drag) $('seek').value = maxT ? cur / maxT * 1000 : 0;
  $('time').textContent = `${fmt(cur)} / ${fmt(maxT)}`;
};
$('rate').onchange = e => v.playbackRate = +e.target.value;
addEventListener('keydown', e => {
  if (activeTab !== 'video' || /INPUT|SELECT/.test(e.target.tagName)) return;
  const id = { ' ': 'play', ArrowLeft: 'b10', ArrowRight: 'f10', ',': 'prev', '.': 'next' }[e.key];
  if (id) { e.preventDefault(); $(id).click(); }
});

/* ---------- export: play once up to demoDuration while recording the redacted canvas + original audio ---------- */
$('export').onclick = async () => {
  exporting = true; updateUI(); v.pause(); v.playbackRate = 1; $('rate').value = 1; $('dl').hidden = true;
  if (v.currentTime) { v.currentTime = 0; await once(v, 'seeked'); }
  await render(true);
  const maxT = demoDuration || v.duration || 0;
  const types = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)), ext = mime.includes('mp4') ? 'mp4' : 'webm';
  const stream = out.captureStream(30);
  try { v.captureStream().getAudioTracks().forEach(t => stream.addTrack(t)); } catch (e) { console.warn('No audio', e); }
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }), chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = once(rec, 'stop');
  $('prog').hidden = false; $('prog').value = 0; rec.start(1000);
  const finish = new Promise(resolve => {
    const done = () => { v.removeEventListener('ended', done); clearInterval(tick); resolve(); };
    const tick = setInterval(() => {
      $('prog').value = maxT ? Math.min(v.currentTime / maxT, 1) : 0;
      if (maxT && v.currentTime >= maxT) { v.pause(); done(); }
    }, 100);
    v.addEventListener('ended', done);
  });
  await v.play();
  await finish;
  while (busy) await sleep(30);
  await sleep(250); rec.stop(); await stopped;
  const a = $('dl'); a.href = URL.createObjectURL(new Blob(chunks, { type: mime.split(';')[0] }));
  a.download = `${fname}-redacted.${ext}`; a.hidden = false;
  $('prog').hidden = true; exporting = false; updateUI();
};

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
  applyRedaction(ictx, imgSrc, imgBoxes, $('img-mode').value, 0, 0);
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
