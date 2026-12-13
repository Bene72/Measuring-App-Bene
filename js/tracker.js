// Suivi du squelette (MediaPipe Pose, exécuté dans le téléphone) + suivi du disque
import { createPlateFollower } from './plate.js';

let poseInstance = null;
let lastResult = null;

export async function getPose(complexity = 1) {
  if (poseInstance && poseInstance._cx === complexity) return poseInstance;
  if (poseInstance) { try { await poseInstance.close(); } catch (e) {} }
  // eslint-disable-next-line no-undef
  const pose = new Pose({ locateFile: (f) => `vendor/mediapipe/${f}` });
  pose.setOptions({
    modelComplexity: complexity,
    smoothLandmarks: true,
    enableSegmentation: false,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  pose.onResults((r) => { lastResult = r; });
  await pose.initialize();
  pose._cx = complexity;
  poseInstance = pose;
  return pose;
}

async function detect(pose, image, tsMs, W, H) {
  lastResult = null;
  await pose.send({ image }, tsMs);
  const r = lastResult;
  if (!r || !r.poseLandmarks) return null;
  return {
    lm: r.poseLandmarks.map((p) => [p.x * W, p.y * H, p.z, p.visibility ?? 1]),
    wlm: r.poseWorldLandmarks ? r.poseWorldLandmarks.map((p) => [p.x, p.y, p.z]) : null,
  };
}

function waitEvent(el, ev) {
  return new Promise((res, rej) => {
    const ok = () => { el.removeEventListener(ev, ok); el.removeEventListener('error', ko); res(); };
    const ko = () => { el.removeEventListener(ev, ok); el.removeEventListener('error', ko); rej(new Error('Vidéo illisible')); };
    el.addEventListener(ev, ok);
    el.addEventListener('error', ko);
  });
}

// Les vidéos doivent être dans la page pour que le navigateur décode les images.
function park(video) {
  Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' });
  if (!video.isConnected) document.body.appendChild(video);
}

export async function loadVideo(url) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.preload = 'auto';
  video.src = url;
  park(video);
  await waitEvent(video, 'loadeddata');
  // les vidéos enregistrées par le navigateur n'ont parfois pas de durée : on la force
  if (!Number.isFinite(video.duration)) {
    video.currentTime = 1e7;
    await waitEvent(video, 'seeked').catch(() => {});
    video.currentTime = 0;
    await waitEvent(video, 'seeked').catch(() => {});
  }
  return video;
}

export async function seek(video, t) {
  if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return;
  const p = waitEvent(video, 'seeked');
  video.currentTime = t;
  await p;
}

/**
 * Remet des images irrégulières sur une grille régulière (fps images par seconde de vidéo).
 * poses : [{t, lm, wlm}], bars : [{t, x, y, score}]
 */
export function resample(poses, bars, duration, fps) {
  const n = Math.max(1, Math.floor(duration * fps));
  const frames = new Array(n).fill(null);
  const lerpArr = (a, b, u) => a.map((p, k) => p.map((v, j) => v + (b[k][j] - v) * u));
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    while (j + 1 < poses.length && poses[j + 1].t <= t) j++;
    const a = poses[j], b = poses[j + 1];
    let f = null;
    if (a && b && a.t <= t && b.t >= t && b.t - a.t <= 0.25) {
      const u = (t - a.t) / (b.t - a.t || 1);
      f = { t, lm: lerpArr(a.lm, b.lm, u), wlm: a.wlm && b.wlm ? lerpArr(a.wlm, b.wlm, u) : a.wlm };
    } else {
      const c = [a, b].filter(Boolean).sort((p, q) => Math.abs(p.t - t) - Math.abs(q.t - t))[0];
      if (c && Math.abs(c.t - t) <= 0.07) f = { t, lm: c.lm, wlm: c.wlm };
    }
    frames[i] = f;
  }
  if (bars && bars.length) {
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      while (k + 1 < bars.length && bars[k + 1].t <= t) k++;
      const a = bars[k], b = bars[k + 1];
      let bar = null;
      if (a && b && a.t <= t && b.t >= t) {
        const u = (t - a.t) / (b.t - a.t || 1);
        bar = [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, Math.min(a.score, b.score)];
      } else if (a) bar = [a.x, a.y, a.score];
      if (!frames[i]) frames[i] = { t, lm: null, wlm: null };
      frames[i].bar = bar;
    }
  }
  return frames;
}

/**
 * Analyse une vidéo importée.
 * Mode rapide : la vidéo est lue et chaque image affichée est analysée (requestVideoFrameCallback).
 * Repli : image par image avec des sauts dans la vidéo.
 */
export async function trackVideo(video, { rate = 1, target = 20, complexity = 1, plate = null, onProgress, signal } = {}) {
  const pose = await getPose(complexity);
  const W = video.videoWidth, H = video.videoHeight;
  const scale = Math.min(1, 640 / Math.max(W, H));
  const cw = Math.round(W * scale), ch = Math.round(H * scale);
  const work = document.createElement('canvas');
  work.width = cw; work.height = ch;
  const wctx = work.getContext('2d');
  const duration = video.duration;
  const follower = plate ? createPlateFollower(W, H, plate) : null;
  const poses = [], bars = [];
  park(video);

  if (video.requestVideoFrameCallback) {
    video.pause();
    await seek(video, 0);
    video.muted = true;
    // 1re image analysée à l'arrêt : chauffe le moteur et mesure sa vitesse
    wctx.drawImage(video, 0, 0, cw, ch);
    let s0 = performance.now();
    let r0 = await detect(pose, work, 0, W, H);
    s0 = performance.now();
    r0 = await detect(pose, work, 1, W, H) || r0;
    let infer = (performance.now() - s0) / 1000;
    if (r0) poses.push({ t: 0, ...r0 });
    if (follower) bars.push({ t: 0, ...follower.step(video) });
    video.playbackRate = Math.max(0.0625, Math.min(rate, 1 / (target * infer)));
    await new Promise((resolve, reject) => {
      let busy = false, done = false, pending = null, lastTs = 1;
      const finish = () => {
        if (done) return;
        if (busy) { pending = finish; return; }
        done = true;
        resolve();
      };
      const onFrame = (now, meta) => {
        if (done) return;
        if (signal && signal.aborted) { done = true; video.pause(); reject(new Error('Analyse annulée')); return; }
        const t = meta.mediaTime;
        if (follower) { const b = follower.step(video); bars.push({ t, ...b }); }
        if (!busy) {
          busy = true;
          wctx.drawImage(video, 0, 0, cw, ch);
          const s0 = performance.now();
          lastTs = Math.max(t * 1000, lastTs + 1);
          detect(pose, work, lastTs, W, H).then((r) => {
            if (r) poses.push({ t, ...r });
            // vitesse de lecture adaptée au téléphone : au moins « target » images analysées par seconde de vidéo
            const d = (performance.now() - s0) / 1000;
            infer = infer ? 0.8 * infer + 0.2 * d : d;
            const want = Math.max(0.0625, Math.min(rate, 1 / (target * infer)));
            if (Math.abs(want - video.playbackRate) > 0.05) video.playbackRate = want;
            busy = false;
            if (pending) { const p = pending; pending = null; p(); }
          }).catch(() => { busy = false; });
        }
        onProgress && onProgress(Math.min(1, t / duration));
        if (!video.ended) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
      video.addEventListener('ended', finish, { once: true });
      // sécurité si l'évènement « ended » ne vient pas
      const guard = setInterval(() => {
        if (done) return clearInterval(guard);
        if (video.currentTime >= duration - 0.05 && video.paused) { clearInterval(guard); finish(); }
      }, 500);
      video.play().catch(reject);
    });
    video.pause();
  } else {
    const fps = 30;
    const n = Math.max(1, Math.floor(duration * fps));
    for (let i = 0; i < n; i++) {
      if (signal && signal.aborted) throw new Error('Analyse annulée');
      const t = Math.min(duration - 0.001, i / fps);
      await seek(video, t);
      if (follower) bars.push({ t, ...follower.step(video) });
      wctx.drawImage(video, 0, 0, cw, ch);
      const r = await detect(pose, work, t * 1000, W, H);
      if (r) poses.push({ t, ...r });
      onProgress && onProgress((i + 1) / n);
    }
  }
  poses.sort((a, b) => a.t - b.t);
  bars.sort((a, b) => a.t - b.t);
  return { poses, bars, width: W, height: H, duration };
}

/** Débit réel d'analyse (images analysées par seconde de vidéo) */
export function sampleRate(poses) {
  const d = [];
  for (let i = 1; i < poses.length; i++) d.push(poses[i].t - poses[i - 1].t);
  d.sort((a, b) => a - b);
  const m = d[d.length >> 1];
  return m ? 1 / m : 0;
}

// ---------------------------------------------------------------------------
// Mode Live : caméra du téléphone, analyse en direct, enregistrement
// ---------------------------------------------------------------------------
export class LiveSession {
  constructor(videoEl, { complexity = 1, onFrame } = {}) {
    this.video = videoEl;
    this.complexity = complexity;
    this.onFrame = onFrame;
    this.recording = false;
    this.last = null;
    this.follower = null;
    this.lastBar = null;
  }

  async start(facing = 'environment') {
    this.stopCamera();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
    });
    this.facing = facing;
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    if (!this.video.videoWidth) await waitEvent(this.video, 'loadeddata');
    this.W = this.video.videoWidth; this.H = this.video.videoHeight;
    const scale = Math.min(1, 640 / Math.max(this.W, this.H));
    this.work = document.createElement('canvas');
    this.work.width = Math.round(this.W * scale); this.work.height = Math.round(this.H * scale);
    this.wctx = this.work.getContext('2d');
    this.pose = await getPose(this.complexity);
    this.running = true;
    this.busy = false;
    this._loop();
  }

  setPlate(plate) {
    this.follower = plate ? createPlateFollower(this.W, this.H, plate) : null;
    this.plate = plate;
  }

  _loop() {
    if (!this.running) return;
    const tick = () => {
      if (!this.running) return;
      const now = performance.now();
      const t = this.recording ? (now - this.t0) / 1000 : null;
      if (this.follower) {
        const b = this.follower.step(this.video);
        this.lastBar = b;
        if (this.recording) this.bars.push({ t, ...b });
      }
      if (!this.busy) {
        this.busy = true;
        this.wctx.drawImage(this.video, 0, 0, this.work.width, this.work.height);
        const tt = t;
        detect(this.pose, this.work, now, this.W, this.H).then((r) => {
          this.busy = false;
          this.last = r;
          if (r && this.recording && tt != null) this.poses.push({ t: tt, ...r });
          this.onFrame && this.onFrame(r);
        }).catch(() => { this.busy = false; });
      }
      if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    };
    tick();
  }

  record() {
    this.poses = []; this.bars = [];
    this.chunks = [];
    const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mime = types.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
    this.mime = (mime || 'video/webm').split(';')[0];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(500);
    this.t0 = performance.now();
    this.recording = true;
  }

  async stopRecording() {
    this.recording = false;
    const duration = (performance.now() - this.t0) / 1000;
    const done = new Promise((r) => { this.rec.onstop = r; });
    this.rec.stop();
    await done;
    const blob = new Blob(this.chunks, { type: this.mime });
    return { blob, poses: this.poses.slice(), bars: this.bars.slice(), width: this.W, height: this.H, duration };
  }

  stopCamera() {
    this.running = false;
    if (this.rec && this.rec.state !== 'inactive') try { this.rec.stop(); } catch (e) {}
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
