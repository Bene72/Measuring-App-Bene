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

async function detect(pose, image, tsMs, W, H, rect) {
  lastResult = null;
  await pose.send({ image }, tsMs);
  const r = lastResult;
  if (!r || !r.poseLandmarks) return null;
  const R = rect || { x: 0, y: 0, w: W, h: H };
  return {
    lm: r.poseLandmarks.map((p) => [R.x + p.x * R.w, R.y + p.y * R.h, p.z, p.visibility ?? 1]),
    wlm: r.poseWorldLandmarks ? r.poseWorldLandmarks.map((p) => [p.x, p.y, p.z]) : null,
  };
}

/**
 * Prépare l'image envoyée au suivi du squelette.
 * Sans athlète choisi : toute l'image. Avec un athlète touché : un cadre qui le suit,
 * pour ignorer les autres personnes et gagner en précision.
 */
export function makeFramer(W, H, athlete) {
  const work = document.createElement('canvas');
  const ctx = work.getContext('2d');
  const full = { x: 0, y: 0, w: W, h: H };
  let cx = athlete ? athlete.x : W / 2, cy = athlete ? athlete.y : H / 2;
  const minS = Math.min(W, H) * 0.35;
  let S = athlete ? Math.min(W, H) * 0.9 : 0;
  const rectNow = () => {
    if (!athlete) return full;
    const w = Math.min(W, S), h = Math.min(H, S);
    const x = Math.max(0, Math.min(W - w, cx - w / 2)), y = Math.max(0, Math.min(H - h, cy - h / 2));
    return { x, y, w, h };
  };
  return {
    work,
    /** dessine l'image courante et renvoie le cadre utilisé */
    draw(source) {
      const R = rectNow();
      const k = Math.min(1, 640 / Math.max(R.w, R.h));
      const ww = Math.max(16, Math.round(R.w * k)), hh = Math.max(16, Math.round(R.h * k));
      if (work.width !== ww || work.height !== hh) { work.width = ww; work.height = hh; }
      ctx.drawImage(source, R.x, R.y, R.w, R.h, 0, 0, ww, hh);
      return R;
    },
    /** recentre le cadre sur l'athlète après chaque détection */
    update(r) {
      if (!athlete) return;
      if (!r) { S = Math.min(Math.max(W, H), S * 1.15); return; }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of r.lm) { if ((p[3] ?? 1) < 0.5) continue; x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      if (!Number.isFinite(x0)) return;
      const ncx = (x0 + x1) / 2, ncy = (y0 + y1) / 2;
      const nS = Math.max(minS, Math.max(x1 - x0, y1 - y0) * 1.6);
      cx = 0.6 * ncx + 0.4 * cx; cy = 0.6 * ncy + 0.4 * cy; S = 0.6 * nS + 0.4 * S;
    },
    get active() { return !!athlete; },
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
export async function trackVideo(video, { rate = 1, target = 20, complexity = 1, plate = null, athlete = null, trim = null, onProgress, signal } = {}) {
  const pose = await getPose(complexity);
  const W = video.videoWidth, H = video.videoHeight;
  const framer = makeFramer(W, H, athlete);
  const work = framer.work;
  const duration = video.duration;
  const T0 = trim ? Math.max(0, trim.t0) : 0, T1 = trim ? Math.min(duration, trim.t1) : duration;
  const follower = plate ? createPlateFollower(W, H, plate) : null;
  const poses = [], bars = [];
  park(video);

  if (video.requestVideoFrameCallback) {
    video.pause();
    await seek(video, T0);
    video.muted = true;
    // 1re image analysée à l'arrêt : chauffe le moteur et mesure sa vitesse
    let R = framer.draw(video);
    let s0 = performance.now();
    let r0 = await detect(pose, work, 0, W, H, R);
    framer.update(r0);
    R = framer.draw(video);
    s0 = performance.now();
    r0 = await detect(pose, work, 1, W, H, R) || r0;
    framer.update(r0);
    let infer = (performance.now() - s0) / 1000;
    if (r0) poses.push({ t: T0, ...r0 });
    if (follower) bars.push({ t: T0, ...follower.step(video) });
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
        if (t >= T1) { video.pause(); finish(); return; }
        if (follower) { const b = follower.step(video); bars.push({ t, ...b }); }
        if (!busy) {
          busy = true;
          const R = framer.draw(video);
          const s0 = performance.now();
          lastTs = Math.max(t * 1000, lastTs + 1);
          detect(pose, work, lastTs, W, H, R).then((r) => {
            framer.update(r);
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
        onProgress && onProgress(Math.min(1, (t - T0) / (T1 - T0 || 1)));
        if (!video.ended) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
      video.addEventListener('ended', finish, { once: true });
      // sécurité si l'évènement « ended » ne vient pas
      const guard = setInterval(() => {
        if (done) return clearInterval(guard);
        if ((video.currentTime >= duration - 0.05 || video.currentTime >= T1) && video.paused) { clearInterval(guard); finish(); }
      }, 500);
      video.play().catch(reject);
    });
    video.pause();
  } else {
    const fps = 30;
    const n = Math.max(1, Math.floor((T1 - T0) * fps));
    for (let i = 0; i < n; i++) {
      if (signal && signal.aborted) throw new Error('Analyse annulée');
      const t = Math.min(duration - 0.001, T0 + i / fps);
      await seek(video, t);
      if (follower) bars.push({ t, ...follower.step(video) });
      const R = framer.draw(video);
      const r = await detect(pose, work, t * 1000, W, H, R);
      framer.update(r);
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
    this.framer = makeFramer(this.W, this.H, this.athlete || null);
    this.pose = await getPose(this.complexity);
    this.running = true;
    this.busy = false;
    this._loop();
  }

  setAthlete(pt) {
    this.athlete = pt;
    if (this.W) this.framer = makeFramer(this.W, this.H, pt);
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
        const R = this.framer.draw(this.video);
        const tt = t;
        detect(this.pose, this.framer.work, now, this.W, this.H, R).then((r) => {
          this.framer.update(r);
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
