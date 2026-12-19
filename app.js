'use strict';
const $ = id => document.getElementById(id);
const v = $('src'), out = $('out'), octx = out.getContext('2d');
const mk = () => document.createElement('canvas');
const fc = mk(), fctx = fc.getContext('2d');     // snapshot of the current source frame
const tc = mk(), tctx = tc.getContext('2d');     // tiny canvas used for pixelation
let modelReady = false, busy = false, pending = false, exporting = false, fname = 'video';

const status = (t, ok) => { $('status').textContent = t; $('status').dataset.ok = !!ok; };
const fmt = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const once = (el, ev) => new Promise(r => el.addEventListener(ev, r, { once: true }));
const updateUI = () => { $('export').disabled = !(modelReady && v.videoWidth) || exporting; };

/* ---------- model ---------- */
fetch('/health')
  .then(response => {
    if (!response.ok) throw new Error(`Local model server returned ${response.status}`);
    return response.json();
  })
  .then(() => {
    modelReady = true;
    status('Model ready', true);
    updateUI();
    render();
  })
  .catch(error => {
    console.error(error);
    status('Model server unavailable. Start it with: .venv/bin/python server.py');
  });

/* ---------- detection ---------- */
const iou = (a, b) => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = w * h; return i / (a.w * a.h + b.w * b.h - i);
};
async function detect() {
  const image = await new Promise(resolve => fc.toBlob(resolve, 'image/jpeg', 0.85));
  if (!image) throw new Error('Could not encode the video frame.');
  const response = await fetch(`/detect?confidence=${encodeURIComponent($('conf').value)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: image
  });
  if (!response.ok) throw new Error(`Face detection failed (${response.status}): ${await response.text()}`);
  return response.json();
}

/* ---------- redaction ---------- */
function redact(boxes) {
  const m = $('mode').value;
  for (let { x, y, w, h } of boxes) {
    const px = w * 0.2, py = h * 0.25;                       // pad the box so edges of the face are covered
    x = Math.max(0, x - px); y = Math.max(0, y - py);
    w = Math.min(out.width - x, w + 2 * px); h = Math.min(out.height - y, h + 2 * py);
    if (m === 'black') { octx.fillStyle = '#000'; octx.fillRect(x, y, w, h); }
    else if (m === 'blur') {
      octx.save(); octx.beginPath(); octx.rect(x, y, w, h); octx.clip();
      octx.filter = `blur(${Math.max(w, h) / 5}px)`; octx.drawImage(fc, 0, 0); octx.restore();
    } else {
      const k = Math.max(8, Math.max(w, h) / 10);
      tc.width = Math.max(1, Math.round(w / k)); tc.height = Math.max(1, Math.round(h / k));
      tctx.drawImage(fc, x, y, w, h, 0, 0, tc.width, tc.height);
      octx.imageSmoothingEnabled = false; octx.drawImage(tc, 0, 0, tc.width, tc.height, x, y, w, h); octx.imageSmoothingEnabled = true;
    }
  }
}

/* The right canvas only ever receives an already-redacted frame, so an unredacted frame is never shown or recorded. */
async function render() {
  if (busy) { pending = true; return; }
  if (!modelReady || v.readyState < 2 || !fc.width) return;
  busy = true;
  try {
    do { pending = false; fctx.drawImage(v, 0, 0); const b = await detect(); octx.drawImage(fc, 0, 0); redact(b); } while (pending);
  } catch (e) { console.error(e); status('Detection failed. Check the local server logs.'); }
  busy = false;
}
const onFrame = f => v.requestVideoFrameCallback ? v.requestVideoFrameCallback(f) : requestAnimationFrame(f);
const loop = () => { render(); onFrame(loop); };
onFrame(loop);
v.addEventListener('loadedmetadata', () => { fc.width = out.width = v.videoWidth; fc.height = out.height = v.videoHeight; updateUI(); });
v.addEventListener('loadeddata', render);
v.addEventListener('seeked', render);
$('conf').oninput = e => { $('confv').value = e.target.value; render(); };
$('mode').onchange = render;

/* ---------- player ---------- */
$('file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  fname = f.name.replace(/\.[^.]+$/, ''); $('dl').hidden = true; v.src = URL.createObjectURL(f);
};
$('play').onclick = () => v.paused ? v.play() : v.pause();
v.onplay = () => $('play').textContent = 'Pause';
v.onpause = () => $('play').textContent = 'Play';
document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
  if (b.dataset.frame) v.pause();                            // frame stepping assumes ~30 fps
  v.currentTime = Math.min(Math.max(0, v.currentTime + +b.dataset.d), v.duration || 0);
});
let drag = false;
$('seek').oninput = e => { drag = true; v.currentTime = e.target.value / 1000 * v.duration; };
$('seek').onchange = () => drag = false;
v.ontimeupdate = () => {
  if (!drag) $('seek').value = v.currentTime / v.duration * 1000 || 0;
  $('time').textContent = `${fmt(v.currentTime)} / ${fmt(v.duration)}`;
};
$('rate').onchange = e => v.playbackRate = +e.target.value;
addEventListener('keydown', e => {
  if (/INPUT|SELECT/.test(e.target.tagName)) return;
  const id = { ' ': 'play', ArrowLeft: 'b10', ArrowRight: 'f10', ',': 'prev', '.': 'next' }[e.key];
  if (id) { e.preventDefault(); $(id).click(); }
});

/* ---------- export: play once from the start while recording the redacted canvas + original audio ---------- */
$('export').onclick = async () => {
  exporting = true; updateUI(); v.pause(); v.playbackRate = 1; $('rate').value = 1; $('dl').hidden = true;
  if (v.currentTime) { v.currentTime = 0; await once(v, 'seeked'); }
  await render();
  const types = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)), ext = mime.includes('mp4') ? 'mp4' : 'webm';
  const stream = out.captureStream(30);
  try { v.captureStream().getAudioTracks().forEach(t => stream.addTrack(t)); } catch (e) { console.warn('No audio', e); }
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }), chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = once(rec, 'stop');
  $('prog').hidden = false; rec.start(1000);
  const tick = setInterval(() => $('prog').value = v.currentTime / v.duration, 200);
  const ended = once(v, 'ended'); await v.play(); await ended;
  while (busy) await sleep(30);
  await sleep(250); rec.stop(); await stopped; clearInterval(tick);
  const a = $('dl'); a.href = URL.createObjectURL(new Blob(chunks, { type: mime.split(';')[0] }));
  a.download = `${fname}-redacted.${ext}`; a.hidden = false;
  $('prog').hidden = true; exporting = false; updateUI();
};
