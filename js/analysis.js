// BEN&FIT · Analyse des reps — moteur d'analyse (pur JS, sans dépendance)
// data = { frames:[{t, lm, wlm, bar}|null] sur une grille régulière, fps (images par seconde de VIDÉO),
//          timeScale (1 = temps réel, 8 = ralenti x8), raw (images brutes), plate {cx,cy,r}, plateDiam (m) }
import { MOVEMENTS, checksFor } from './movements.js';

export const J = {
  nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHe: 29, rHe: 30, lFt: 31, rFt: 32,
};
export const G = 9.81;

// ---------- utilitaires ----------
const DEG = 180 / Math.PI;
export const median = (a) => {
  const v = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
export const percentile = (a, p) => {
  const v = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!v.length) return NaN;
  const i = Math.min(v.length - 1, Math.max(0, Math.round((p / 100) * (v.length - 1))));
  return v[i];
};

export function interpolate(arr) {
  const out = arr.slice();
  const n = out.length;
  const first = out.findIndex(Number.isFinite);
  if (first < 0) return out.fill(0);
  for (let i = 0; i < first; i++) out[i] = out[first];
  let prev = first;
  for (let i = first + 1; i < n; i++) {
    if (Number.isFinite(out[i])) {
      for (let k = prev + 1; k < i; k++) out[k] = out[prev] + ((out[i] - out[prev]) * (k - prev)) / (i - prev);
      prev = i;
    }
  }
  for (let i = prev + 1; i < n; i++) out[i] = out[prev];
  return out;
}

export function smooth(arr, w) {
  if (w < 3) return arr.slice();
  const h = w >> 1, n = arr.length, out = new Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - h); k <= Math.min(n - 1, i + h); k++) { s += arr[k]; c++; }
    out[i] = s / c;
  }
  return out;
}

export function derivative(arr, fps, win) {
  const n = arr.length;
  const d = arr.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return ((arr[b] - arr[a]) * fps) / ((b - a) || 1);
  });
  return smooth(d, win);
}

const oddWin = (fps, sec) => Math.max(3, Math.round(fps * sec) | 1);

// ---------- extraction des séries ----------
function pickSide(frames) {
  const ids = { l: [11, 13, 15, 23, 25, 27, 29], r: [12, 14, 16, 24, 26, 28, 30] };
  const score = { l: 0, r: 0 };
  for (const f of frames) {
    if (!f || !f.lm) continue;
    for (const s of ['l', 'r']) for (const i of ids[s]) score[s] += f.lm[i][3] ?? 0;
  }
  return score.l >= score.r ? 'l' : 'r';
}

function series(frames, idx, minVis = 0.3) {
  const xs = [], ys = [], vs = [];
  for (const f of frames) {
    const p = f && f.lm && f.lm[idx];
    const ok = p && (p[3] ?? 1) >= minVis;
    xs.push(ok ? p[0] : NaN);
    ys.push(ok ? p[1] : NaN);
    vs.push(p ? (p[3] ?? 1) : 0);
  }
  return { xs, ys, vs };
}

// Angle de la caméra : de profil (épaules superposées) ou de face / de dos (épaules écartées)
export function detectView(frames) {
  const r = [];
  for (const f of frames) {
    if (!f || !f.lm) continue;
    const l = f.lm[11], rr = f.lm[12], lh = f.lm[23], rh = f.lm[24];
    if ((l[3] ?? 1) < 0.4 || (rr[3] ?? 1) < 0.4) continue;
    const sw = Math.abs(l[0] - rr[0]);
    const torso = Math.hypot((l[0] + rr[0]) / 2 - (lh[0] + rh[0]) / 2, (l[1] + rr[1]) / 2 - (lh[1] + rh[1]) / 2);
    if (torso > 1) r.push(sw / torso);
  }
  const m = median(r);
  return Number.isFinite(m) && m > 0.42 ? 'front' : 'side';
}

export function buildTrack(frames, fps, opts = {}) {
  const view = opts.view === 'front' || opts.view === 'side' ? opts.view : detectView(frames);
  const side = pickSide(frames);
  const s = side;
  const names = ['Sh', 'El', 'Wr', 'Hip', 'Kn', 'An', 'He', 'Ft'];
  const w = oddWin(fps, 0.1);
  const track = { side, n: frames.length, fps, view };
  const visAvg = {};
  const sm = (raw) => { const x = smooth(interpolate(raw.xs), w), y = smooth(interpolate(raw.ys), w); return x.map((xx, i) => ({ x: xx, y: y[i] })); };
  track.L = {}; track.R = {};
  for (const nm of names) {
    const rl = series(frames, J['l' + nm]), rr = series(frames, J['r' + nm]);
    track.L[nm] = sm(rl); track.R[nm] = sm(rr);
    if (view === 'front') {
      // de face : on suit le milieu gauche/droite
      track[nm] = track.L[nm].map((p, i) => ({ x: (p.x + track.R[nm][i].x) / 2, y: (p.y + track.R[nm][i].y) / 2 }));
      visAvg[nm] = (rl.vs.reduce((a, b) => a + b, 0) + rr.vs.reduce((a, b) => a + b, 0)) / Math.max(1, rl.vs.length * 2);
    } else {
      const raw = s === 'l' ? rl : rr;
      track[nm] = s === 'l' ? track.L[nm] : track.R[nm];
      visAvg[nm] = raw.vs.reduce((a, b) => a + b, 0) / Math.max(1, raw.vs.length);
    }
  }
  track.visAvg = visAvg;

  // Disque suivi (haltéro) : trajectoire de barre précise
  const bx = frames.map((f) => (f && f.bar && f.bar[2] >= 0.35 ? f.bar[0] : NaN));
  const okBar = bx.filter(Number.isFinite).length;
  if (opts.plate && okBar > frames.length * 0.5) {
    const by = frames.map((f) => (f && f.bar && f.bar[2] >= 0.35 ? f.bar[1] : NaN));
    const pw = oddWin(fps, 0.05);
    const X = smooth(interpolate(bx), pw), Y = smooth(interpolate(by), pw);
    track.Bar = X.map((x, i) => ({ x, y: Y[i] }));
    track.barLost = 1 - okBar / frames.length;
  }

  // Échelle pixels -> mètres
  if (opts.plate && track.Bar) {
    track.ppm = opts.plate.r / (opts.plateDiam / 2);
    track.scaleSource = 'disque';
  } else if (view === 'front' && !opts.preferHeight) {
    // de face : largeur d'épaules (dans le plan de l'image, peu déformée)
    const ratios = [];
    frames.forEach((f) => {
      if (!f || !f.lm || !f.wlm) return;
      const px = Math.hypot(f.lm[11][0] - f.lm[12][0], f.lm[11][1] - f.lm[12][1]);
      const m = Math.hypot(f.wlm[11][0] - f.wlm[12][0], f.wlm[11][1] - f.wlm[12][1], f.wlm[11][2] - f.wlm[12][2]);
      if (m > 0.2 && px > 10) ratios.push(px / m);
    });
    track.ppm = median(ratios);
    track.scaleSource = 'épaules';
    if (!Number.isFinite(track.ppm) && opts.heightM > 1) {
      const hs = frames.map((f) => (f && f.lm ? Math.hypot(f.lm[J[s + 'He']][0] - f.lm[0][0], f.lm[J[s + 'He']][1] - f.lm[0][1]) : NaN));
      track.ppm = percentile(hs, 90) / (0.935 * opts.heightM);
      track.scaleSource = 'taille';
    }
  } else if (opts.heightM > 1) {
    // taille de l'athlète : du nez au talon ≈ 93,5 % de la taille, quand il est debout
    // distance nez → talon (marche debout, allongé ou suspendu)
    const hs = frames.map((f) => (f && f.lm ? Math.hypot(f.lm[J[s + 'He']][0] - f.lm[0][0], f.lm[J[s + 'He']][1] - f.lm[0][1]) : NaN));
    track.ppm = percentile(hs, 90) / (0.935 * opts.heightM);
    track.scaleSource = 'taille';
  } else {
    const ratios = [];
    const segs = [['Sh', 'Hip'], ['Hip', 'Kn'], ['Kn', 'An']];
    frames.forEach((f) => {
      if (!f || !f.lm || !f.wlm) return;
      let px = 0, m = 0;
      for (const [a, b] of segs) {
        const A = f.lm[J[s + a]], B = f.lm[J[s + b]], wa = f.wlm[J[s + a]], wb = f.wlm[J[s + b]];
        px += Math.hypot(A[0] - B[0], A[1] - B[1]);
        m += Math.hypot(wa[0] - wb[0], wa[1] - wb[1], wa[2] - wb[2]);
      }
      if (m > 0.3) ratios.push(px / m);
    });
    track.ppm = median(ratios);
    track.scaleSource = 'corps';
    if (!Number.isFinite(track.ppm)) {
      const h = frames.map((f) => (f && f.lm ? f.lm[J[s + 'He']][1] - f.lm[0][1] : NaN));
      track.ppm = median(h) / 1.62;
    }
  }

  // Sol : position basse des pieds
  const footY = track.He.map((p, i) => Math.max(p.y, track.An[i].y, track.Ft[i].y));
  track.floorY = percentile(footY, 60);
  track.facing = view === 'front' ? 1 : Math.sign(median(track.Ft.map((p, i) => p.x - track.He[i].x))) || 1;
  track.midfootX = track.He.map((p, i) => (p.x + track.Ft[i].x) / 2);
  track.feetVisible = visAvg.He > 0.5 && visAvg.Ft > 0.5;
  return track;
}

// ---------- détection des reps ----------
// Repère les "excursions" du signal vers le haut : départ -> sommet -> retour.
// openEnd : accepte une rep qui finit en haut (ex. barre gardée au-dessus de la tête en fin de vidéo)
export function detectReps(sig, fps, minAmp, { openEnd = false } = {}) {
  const lo0 = percentile(sig, 5), hi0 = percentile(sig, 95), r = hi0 - lo0;
  if (!(r >= minAmp)) return [];
  const hi = lo0 + 0.6 * r, lo = lo0 + 0.3 * r, n = sig.length;
  const reps = [];
  let state = sig[0] > hi ? 'high' : 'low';
  let crossUp = -1, lastEnd = 0;
  const close = (crossDown, isOpen) => {
    let mn = Infinity;
    for (let k = lastEnd; k <= crossUp; k++) mn = Math.min(mn, sig[k]);
    let start = lastEnd;
    for (let k = crossUp; k >= lastEnd; k--) if (sig[k] <= mn + 0.015) { start = k; break; }
    let peak = crossUp;
    for (let k = crossUp; k <= crossDown; k++) if (sig[k] > sig[peak]) peak = k;
    let end = crossDown;
    if (!isOpen) {
      let nextUp = n - 1;
      for (let k = crossDown; k < n; k++) if (sig[k] > hi) { nextUp = k; break; }
      let mn2 = Infinity;
      for (let k = crossDown; k <= nextUp; k++) mn2 = Math.min(mn2, sig[k]);
      end = nextUp;
      for (let k = crossDown; k <= nextUp; k++) if (sig[k] <= mn2 + 0.015) { end = k; break; }
    }
    const fullStart = sig[start] <= lo; // on ignore une rep déjà commencée au début
    if (fullStart && (end - start) / fps >= 0.4) reps.push({ start, peak, end, from: lastEnd, open: isOpen });
    lastEnd = end;
  };
  for (let i = 1; i < n; i++) {
    if (state === 'low' && sig[i] > hi) { state = 'high'; crossUp = i; }
    else if (state === 'high' && sig[i] < lo) {
      state = 'low';
      if (crossUp < 0) { lastEnd = i; continue; }
      close(i, false);
      crossUp = -1;
    }
  }
  if (openEnd && state === 'high' && crossUp >= 0) close(n - 1, true);
  return reps;
}

// ---------- statut d'un critère ----------
export function statusOf(v, ok, warn) {
  if (!Number.isFinite(v)) return 'na';
  if (v >= ok[0] && v <= ok[1]) return 'ok';
  if (warn && v >= warn[0] && v <= warn[1]) return 'warn';
  return 'fix';
}


// ---------- mesures par rep (tableau « les chiffres ») ----------
const ang3 = (a, b, c) => {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  return d ? Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * DEG : NaN;
};
function repMetrics(mv, ph, rep, ctx) {
  if (!mv.keys) return null;
  const { tr, barH, vel, fps } = ctx;
  const n = barH.length;
  const cl = (i) => Math.max(0, Math.min(n - 1, Math.round(i ?? 0)));
  const k = mv.keys(ph);
  const a = cl(k.conStart), b = cl(Math.max(k.conEnd, (k.conStart ?? 0) + 1));
  let pv = a;
  for (let i = a; i <= b; i++) if (vel[i] > vel[pv]) pv = i;
  const rom = Math.abs(barH[b] - barH[a]);
  const tCon = (b - a) / fps;
  const torsoAt = (i) => Math.atan2((tr.Sh[i].x - tr.Hip[i].x) * tr.facing, tr.Hip[i].y - tr.Sh[i].y) * DEG;
  const at = (i) => ({
    knee: ang3(tr.Hip[i], tr.Kn[i], tr.An[i]), elbow: ang3(tr.Sh[i], tr.El[i], tr.Wr[i]),
    hip: ang3(tr.Sh[i], tr.Hip[i], tr.Kn[i]), torso: torsoAt(i),
  });
  const bot = cl(k.bottom), top = cl(k.top);
  // point mort : la barre ralentit nettement pendant la montée, puis repart
  let stick = null;
  if (!mv.oly && b - a > 6) {
    let p1 = -1;
    for (let i = a + 1; i < b; i++) if (vel[i] > 0.12 && vel[i] >= vel[i - 1] && vel[i] >= vel[i + 1]) { p1 = i; break; }
    if (p1 > 0) {
      let mn = p1;
      for (let i = p1; i <= b - 2; i++) if (vel[i] < vel[mn]) mn = i;
      let after = 0;
      for (let i = mn; i <= b; i++) after = Math.max(after, vel[i]);
      if (mn > p1 && mn < b - 2 && vel[mn] < 0.8 * vel[p1] && after > vel[mn] * 1.15) stick = mn;
    }
  }
  return {
    stickIdx: stick, stickH: stick != null ? (barH[stick] - barH[a]) * 100 : NaN, stickVel: stick != null ? vel[stick] : NaN,
    conStart: a, conEnd: b, peakIdx: pv, bottomIdx: bot, topIdx: top,
    rom: rom * 100, meanVel: tCon > 0.05 ? rom / tCon : NaN, peakVel: vel[pv], tCon,
    duration: ((rep.open ? rep.end : (ph.ret ?? rep.end)) - rep.start) / fps,
    bottom: at(bot), top: at(top),
  };
}

// ---------- analyse complète ----------
export function analyze(data, movementId, opts = {}) {
  const mv = MOVEMENTS[movementId];
  if (!mv) throw new Error('Mouvement inconnu : ' + movementId);
  const frames = data.frames;
  const fps = data.fps * (data.timeScale || 1); // images par seconde RÉELLE
  const valid = frames.filter((f) => f && f.lm).length;
  if (valid < Math.min(fps, frames.filter(Boolean).length * 0.3) || valid < 10) {
    return { error: "Je n'ai pas réussi à suivre ton corps sur la vidéo. Filme de profil, corps entier visible, une seule personne dans le cadre." };
  }
  if (mv.kind === 'jump') return analyzeJumps(data, movementId, opts);

  const tr = buildTrack(frames, fps, { plate: data.plate, plateDiam: data.plateDiam || 0.45, heightM: data.heightM, view: data.view });
  const CK = checksFor(movementId, tr.view);
  const Hf = (p) => (tr.floorY - p.y) / tr.ppm; // hauteur au-dessus du sol (m)
  const barPts = tr.Bar && mv.usesPlate ? tr.Bar : tr[mv.barJoint];
  const barH = barPts.map(Hf);
  const hipH = tr.Hip.map(Hf);
  const shH = tr.Sh.map(Hf);
  const vel = derivative(barH, fps, oddWin(fps, tr.Bar && mv.usesPlate ? 0.08 : 0.15));

  let sig;
  if (mv.repSignal === 'hipDown') sig = hipH.map((h) => -h);
  else if (mv.repSignal === 'barDown') sig = barH.map((h) => -h);
  else if (mv.repSignal === 'relShoulder') sig = smooth(barH.map((h, i) => h - shH[i]), oddWin(fps, 0.1));
  else if (mv.repSignal === 'aboveShoulder') sig = smooth(barH.map((h, i) => Math.max(-0.15, h - shH[i])), oddWin(fps, 0.1));
  else sig = barH;
  const reps = detectReps(sig, fps, mv.minAmp, { openEnd: !!mv.openEnd });
  const ctx = { tr, fps, barH, hipH, vel, sig, H: Hf, mv, bar: barPts, frames };

  // découpage de chaque rep : aller → maintien → retour
  const nF = sig.length;
  const phase = new Array(nF).fill(0); // 0 = repos, 1 = montée (concentrique), 2 = maintien, 3 = descente (excentrique)
  for (const rep of reps) {
    const pk = sig[rep.peak], base = Math.min(sig[rep.start], sig[rep.end]);
    const thr = pk - 0.05 * (pk - base);
    let a1 = rep.peak, b0 = rep.peak;
    for (let k = rep.start; k <= rep.peak; k++) if (sig[k] >= thr) { a1 = k; break; }
    for (let k = rep.end; k >= rep.peak; k--) if (sig[k] >= thr) { b0 = k; break; }
    rep.split = { a0: rep.start, a1, b0, b1: rep.end };
    const fc = mv.firstConcentric !== false;
    for (let k = rep.start; k <= rep.end; k++) phase[k] = k < a1 ? (fc ? 1 : 3) : k <= b0 ? 2 : (fc ? 3 : 1);
  }
  // courbe affichée : ce que l'on suit (barre, haltère, épaules, hanches), en cm au-dessus de son point bas
  const curveRaw = mv.repSignal === 'hipDown' ? hipH : mv.repSignal === 'aboveShoulder' || mv.repSignal === 'relShoulder' ? barH.map((h, i) => h - shH[i]) : barH;
  const cmin = percentile(curveRaw, 2);
  const curve = curveRaw.map((v) => (v - cmin) * 100);

  const repResults = reps.map((rep, i) => {
    const phases = { start: rep.start, end: rep.end, peak: rep.peak, ...mv.phases(rep, ctx) };
    const checks = CK.map((c) => {
      const value = c.compute(phases, ctx);
      const status = c.info ? (Number.isFinite(value) ? 'info' : 'na') : statusOf(value, c.ok, c.warn);
      return { id: c.id, value, status };
    });
    let score = 100;
    for (const c of checks) score -= c.status === 'warn' ? 5 : c.status === 'fix' ? 12 : 0;
    const metrics = repMetrics(mv, phases, rep, ctx);
    const sp = rep.split, fc = mv.firstConcentric !== false, names = mv.phaseNames || ['Aller', 'Maintien', 'Retour'];
    const tempo = [
      { name: names[0], t: (sp.a1 - sp.a0) / fps, type: fc ? 1 : 3 },
      { name: names[1], t: Math.max(0, sp.b0 - sp.a1) / fps, type: 2 },
      { name: names[2], t: (sp.b1 - sp.b0) / fps, type: fc ? 3 : 1 },
    ];
    return { index: i + 1, ...rep, phases, checks, metrics, tempo, score: Math.max(0, score), peakVel: phases.peakVel };
  });

  const v1 = repResults[0]?.peakVel;
  repResults.forEach((r) => { r.velDrop = v1 ? (1 - r.peakVel / v1) * 100 : 0; });
  const m1 = repResults[0]?.metrics?.meanVel;
  repResults.forEach((r) => { if (r.metrics) r.metrics.meanLoss = m1 ? (1 - r.metrics.meanVel / m1) * 100 : NaN; });

  const summary = summarize(mv, repResults, tr, opts, CK);
  return {
    kind: 'lift', movement: movementId, fps, side: tr.side, ppm: tr.ppm, floorY: tr.floorY, facing: tr.facing,
    feetVisible: tr.feetVisible, barH, vel, hipH, bar: barPts, midfootX: tr.midfootX, plate: !!tr.Bar && mv.usesPlate,
    curve, phase, curveLabel: mv.curveLabel || 'Hauteur de la barre', heightM: data.heightM || null,
    scaleSource: tr.scaleSource, view: tr.view, reps: repResults, summary, load: opts.load || null, createdAt: Date.now(),
  };
}

function summarize(mv, reps, tr, opts, CK) {
  const warnings = [];
  if (!tr.feetVisible) warnings.push("Pieds peu visibles : les hauteurs et la position du milieu du pied sont moins fiables. Filme avec les pieds dans le cadre.");
  if (mv.usesPlate && !tr.Bar && tr.view !== 'front') warnings.push('Disque non suivi : la barre est estimée par les poignets (moins précis). Touche le disque au début pour un vrai trajet de barre.');
  if (tr.Bar && tr.barLost > 0.15) warnings.push(`Le disque a été perdu sur ${Math.round(tr.barLost * 100)} % de la vidéo : vérifie qu'il reste visible et net.`);
  if (!tr.Bar && tr.visAvg.Wr < 0.5 && mv.barJoint === 'Wr') warnings.push('Poignets mal suivis : la trajectoire de barre est approximative.');
  if (!reps.length) {
    return { verdict: "Aucune rep complète détectée. Vérifie que la vidéo montre le mouvement en entier (départ → retour) et que le bon mouvement est choisi.", fixes: [], works: [], rows: [], avgScore: 0, warnings, repCount: 0 };
  }
  const rows = CK.map((c) => {
    const vals = reps.map((r) => r.checks.find((x) => x.id === c.id));
    const sts = vals.map((v) => v.status);
    const worst = sts.includes('fix') ? 'fix' : sts.includes('warn') ? 'warn' : sts.every((s) => s === 'na') ? 'na' : c.info ? 'info' : 'ok';
    const bad = sts.map((s, i) => (s === 'fix' || s === 'warn' ? i + 1 : 0)).filter(Boolean);
    let conclusion;
    if (c.info) conclusion = c.infoText ? c.infoText(vals.map((v) => v.value), reps) : '';
    else if (worst === 'ok') conclusion = 'dans la cible' + (reps.length > 1 ? ' sur toutes les reps' : '');
    else if (worst === 'na') conclusion = 'non mesurable sur cette vidéo';
    else conclusion = (worst === 'fix' ? 'à corriger' : 'limite') + ' — rep' + (bad.length > 1 ? 's ' : ' ') + bad.join(', ') + ' · ' + (worst === 'fix' ? c.cueFix : c.cueWarn);
    return { id: c.id, label: c.label, unit: c.unit, target: c.target, values: vals.map((v) => v.value), statuses: sts, worst, conclusion };
  });
  const avgScore = Math.round(reps.reduce((a, r) => a + r.score, 0) / reps.length);
  const weight = { fix: 3, warn: 1 };
  const ranked = rows
    .filter((r) => r.worst === 'fix' || r.worst === 'warn')
    .map((r) => ({ r, w: r.statuses.reduce((a, s) => a + (weight[s] || 0), 0) }))
    .sort((a, b) => b.w - a.w);
  const fixes = ranked.slice(0, 3).map(({ r }) => {
    const c = CK.find((x) => x.id === r.id);
    return { label: r.label, cue: c.drill || c.cueFix, level: r.worst };
  });
  const works = rows.filter((r) => r.worst === 'ok').map((r) => r.label);
  const level = avgScore >= 88 ? 'Technique solide et régulière.' : avgScore >= 75 ? 'Technique correcte, avec quelques points à travailler.' : 'Technique à reprendre : plusieurs points sortent de la cible.';
  const main = ranked[0] ? ` Le point principal : ${ranked[0].r.label.toLowerCase()} (${ranked[0].r.conclusion.split(' · ')[0]}).` : ' Rien ne sort de la cible.';
  const v = reps.map((r) => r.peakVel).filter(Number.isFinite);
  const drop = reps.length > 1 ? reps[reps.length - 1].velDrop : 0;
  const fatigue = reps.length > 1 && drop > 15 ? ` La vitesse baisse de ${Math.round(drop)} % entre la 1re et la dernière rep : la fatigue arrive.` : '';
  return {
    verdict: level + main + fatigue,
    fixes, works, rows, avgScore, warnings,
    repCount: reps.length,
    avgPeakVel: v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN,
  };
}

// ---------------------------------------------------------------------------
// Sauts (counter movement jump) : hauteur par le temps de vol
// ---------------------------------------------------------------------------
const FOOT = [27, 28, 29, 30, 31, 32];

export function analyzeJumps(data, movementId, opts = {}) {
  const ts = data.timeScale || 1;
  const fpsGrid = data.fps * ts;
  const tr = buildTrack(data.frames, fpsGrid, { heightM: data.heightM });
  const ppm = tr.ppm;
  const broad = !!MOVEMENTS[movementId].broad;
  // images brutes (temps réel)
  const raw = (data.raw && data.raw.length ? data.raw : data.frames.filter((f) => f && f.lm))
    .filter((f) => f && f.lm)
    .map((f) => ({ t: f.t / ts, lm: f.lm }));
  if (raw.length < 10) return { error: 'Pas assez d’images exploitables pour analyser un saut.' };

  // point le plus bas des pieds (y le plus grand) et hanche
  const lowY = raw.map((f) => {
    let m = -Infinity;
    for (const k of FOOT) if ((f.lm[k][3] ?? 1) >= 0.4) m = Math.max(m, f.lm[k][1]);
    return Number.isFinite(m) ? m : NaN;
  });
  const lowS = interpolate(lowY).map((v, i, a) => { // médiane sur 3 images (anti-saut parasite)
    const w = [a[Math.max(0, i - 1)], v, a[Math.min(a.length - 1, i + 1)]].sort((x, y) => x - y);
    return w[1];
  });
  const hipY = interpolate(raw.map((f) => {
    const a = f.lm[23], b = f.lm[24];
    const ys = [a, b].filter((p) => (p[3] ?? 1) >= 0.4).map((p) => p[1]);
    return ys.length ? ys.reduce((x, y) => x + y, 0) / ys.length : NaN;
  }));
  const T = raw.map((f) => f.t);
  const floorY = percentile(lowS, 55);
  const thr = Math.max(3, 0.025 * ppm); // 2,5 cm
  const height = lowS.map((y) => (floorY - y)); // px au-dessus du sol
  const air = height.map((h) => h > thr);

  // phases en l'air
  const jumps = [];
  let i = 0;
  while (i < raw.length) {
    if (!air[i]) { i++; continue; }
    let j = i;
    while (j + 1 < raw.length && air[j + 1]) j++;
    const a = i - 1, b = j + 1; // dernière image au sol / première image au sol
    if (a >= 0 && b < raw.length) {
      // instant où le pied franchit le seuil, puis correction jusqu'au vrai contact (vitesse du pied)
      const cross = (k1, k2) => {
        const h1 = height[k1], h2 = height[k2];
        const u = (thr - h1) / ((h2 - h1) || 1e-6);
        return T[k1] + (T[k2] - T[k1]) * Math.max(0, Math.min(1, u));
      };
      const tUp = cross(a, a + 1);
      const tDown = cross(b, b - 1);
      // vitesse du pied juste après le décollage / juste avant l'atterrissage
      const up2 = Math.min(j, a + 3), dn2 = Math.max(i, b - 3);
      const vUp = (height[up2] - height[a + 1]) / ((T[up2] - T[a + 1]) || 1e-6);
      const vDn = (height[dn2] - height[b - 1]) / ((T[b - 1] - T[dn2]) || 1e-6);
      const t0 = tUp - (vUp > 0 ? Math.min(0.04, thr / vUp) : 0);
      const t1 = tDown + (vDn > 0 ? Math.min(0.04, thr / vDn) : 0);
      const flight = t1 - t0;
      const peakPx = Math.max(...height.slice(i, j + 1));
      if (flight >= 0.12 && flight <= 1.2 && peakPx / ppm >= 0.04) {
        jumps.push({ i, j, a, b, t0, t1, flight });
      }
    }
    i = j + 1;
  }

  // hanche debout de référence, contre-mouvement, temps jusqu'au décollage
  const results = jumps.map((jp, n) => {
    const hFlight = (G * jp.flight * jp.flight) / 8;
    const prevEnd = n > 0 ? jumps[n - 1].b : 0;
    // point le plus bas de la hanche avant le décollage (dans la seconde précédente)
    let k = jp.a;
    const lim = Math.max(prevEnd, raw.findIndex((f) => f.t >= jp.t0 - 1.2));
    let lowIdx = jp.a;
    for (let q = jp.a; q >= lim; q--) if (hipY[q] > hipY[lowIdx]) lowIdx = q;
    // position debout = médiane de la hanche avant le contre-mouvement
    const standWin = [];
    for (let q = lim; q < lowIdx; q++) standWin.push(hipY[q]);
    const stand = standWin.length ? percentile(standWin, 15) : hipY[lim];
    // début du contre-mouvement : la hanche descend de plus de 2 cm
    let onset = lowIdx;
    for (k = lowIdx; k >= lim; k--) { if (hipY[k] - stand < 0.02 * ppm) { onset = k; break; } }
    const depth = (hipY[lowIdx] - stand) / ppm;
    const ttt = jp.t0 - T[onset];
    // hauteur atteinte par la hanche
    let top = jp.i;
    for (let q = jp.i; q <= jp.j; q++) if (hipY[q] < hipY[top]) top = q;
    const hHip = (stand - hipY[top]) / ppm;
    // amorti : genou le plus fléchi après l'atterrissage
    let kneeMin = NaN;
    const kneeAt = (f) => {
      const s = tr.side === 'l' ? [23, 25, 27] : [24, 26, 28];
      const [A, B, C] = s.map((x) => f.lm[x]);
      const v1x = A[0] - B[0], v1y = A[1] - B[1], v2x = C[0] - B[0], v2y = C[1] - B[1];
      const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
      return d ? Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * DEG : NaN;
    };
    for (let q = jp.b; q < raw.length && T[q] <= jp.t1 + 0.6; q++) {
      const a = kneeAt(raw[q]);
      if (Number.isFinite(a)) kneeMin = Number.isFinite(kneeMin) ? Math.min(kneeMin, a) : a;
    }
    const dt = Math.max(T[jp.a + 1] - T[jp.a], T[jp.b] - T[jp.b - 1]);
    // broad jump : de la pointe des pieds au décollage au talon le plus en arrière à la réception
    let distance = NaN, x0 = NaN, x1 = NaN, angle = NaN, gLand = null;
    if (broad) {
      const fc = tr.facing;
      const vis = (p) => (p[3] ?? 1) >= 0.4;
      const fa = raw[jp.a];
      const toes = [31, 32].map((k) => fa.lm[k]).filter(vis).map((p) => p[0] * fc);
      let q = jp.b;
      while (q + 1 < raw.length && T[q] < jp.t1 + 0.25) q++;
      const heels = [29, 30].map((k) => raw[q].lm[k]).filter(vis).map((p) => p[0] * fc);
      if (toes.length && heels.length) {
        x0 = Math.max(...toes) * fc; x1 = Math.min(...heels) * fc;
        distance = ((x1 - x0) * fc) / ppm;
      }
      // angle d'envol : trajectoire de la hanche juste après le décollage
      const h0 = raw[jp.a], h1 = raw[Math.min(jp.j, jp.a + Math.max(2, Math.round(0.08 / (dt || 0.033))))];
      const hx = (f) => (f.lm[23][0] + f.lm[24][0]) / 2, hy = (f) => (f.lm[23][1] + f.lm[24][1]) / 2;
      angle = Math.atan2(hy(h0) - hy(h1), (hx(h1) - hx(h0)) * fc) * DEG;
      gLand = Math.round(T[q] * ts * data.fps);
    }
    return {
      distance, x0, x1, angle, gLand,
      index: n + 1, t0: jp.t0, t1: jp.t1, flight: jp.flight, height: hFlight, hipHeight: hHip,
      depth, ttt, rsi: ttt > 0.2 ? hFlight / ttt : NaN, landingKnee: kneeMin,
      precision: (G * jp.flight / 4) * dt * 0.6, // erreur typique estimée (m)
      // indices sur la grille de lecture (temps vidéo)
      g0: Math.round(jp.t0 * ts * data.fps), g1: Math.round(jp.t1 * ts * data.fps),
      gLow: Math.round(T[lowIdx] * ts * data.fps), gTop: Math.round(T[top] * ts * data.fps),
    };
  });

  // séries pour l'affichage (grille)
  const gridHip = tr.Hip.map((p) => (tr.floorY - p.y) / ppm);
  const rate = 1 / (median(T.slice(1).map((t, q) => t - T[q])) || 1);
  const summary = broad ? summarizeBroad(results, rate, tr) : summarizeJumps(results, rate, tr);
  return {
    kind: 'jump', movement: movementId, fps: fpsGrid, side: tr.side, ppm, floorY: tr.floorY, facing: tr.facing,
    feetVisible: tr.feetVisible, hipH: gridHip, barH: gridHip, vel: derivative(gridHip, fpsGrid, oddWin(fpsGrid, 0.08)),
    bar: tr.Hip, midfootX: tr.midfootX, jumps: results, reps: [], summary, sampleRate: rate,
    load: opts.load || null, createdAt: Date.now(), broad, scaleSource: tr.scaleSource, heightM: data.heightM || null,
  };
}

function summarizeBroad(js, rate, tr) {
  const warnings = [];
  if (tr.scaleSource !== 'taille') warnings.push('Indique la taille de l’athlète sur l’accueil : c’est elle qui sert de règle pour la distance. Sans elle, la distance peut être fausse de 10 à 15 %.');
  if (!tr.feetVisible) warnings.push('Pieds peu visibles : le décollage et la réception sont moins bien repérés.');
  warnings.push('Filme bien de côté, téléphone posé, avec tout le saut dans le cadre (départ et réception) : si la caméra est de biais, la distance est faussée.');
  const ok = js.filter((j) => Number.isFinite(j.distance) && j.distance > 0.3);
  if (!ok.length) return { verdict: 'Aucun saut mesurable. Filme de profil en plan large, pieds visibles au départ et à la réception.', warnings, jumpCount: 0, avgScore: 0, rows: [], fixes: [], works: [] };
  const ds = ok.map((j) => j.distance);
  const best = Math.max(...ds), avg = ds.reduce((a, b) => a + b, 0) / ds.length;
  const sd = Math.sqrt(ds.reduce((a, b) => a + (b - avg) ** 2, 0) / ds.length);
  const cv = (sd / avg) * 100;
  const drop = (1 - ds[ds.length - 1] / best) * 100;
  let verdict = `Meilleur saut : ${(best * 100).toFixed(0)} cm, moyenne ${(avg * 100).toFixed(0)} cm sur ${ok.length} saut${ok.length > 1 ? 's' : ''}.`;
  if (ok.length > 2) verdict += cv <= 4 ? ' Sauts réguliers.' : cv <= 8 ? ' Régularité correcte.' : ' Sauts irréguliers : garde le même élan de bras et la même profondeur.';
  const ang = ok.map((j) => j.angle).filter(Number.isFinite);
  const am = ang.length ? ang.reduce((a, b) => a + b, 0) / ang.length : NaN;
  if (Number.isFinite(am)) verdict += am < 25 ? ` Envol bas (${Math.round(am)}°) : pousse un peu plus vers le haut.` : am > 50 ? ` Envol haut (${Math.round(am)}°) : vise plus loin, moins haut.` : ` Angle d’envol correct (${Math.round(am)}°).`;
  return { verdict, warnings, jumpCount: ok.length, best, avg, cv, drop, precision: 0, rows: [], fixes: [], works: [], avgScore: Math.round(best * 100) };
}

function summarizeJumps(js, rate, tr) {
  const warnings = [];
  if (!tr.feetVisible) warnings.push('Pieds peu visibles : le décollage et l’atterrissage sont moins bien repérés.');
  if (rate < 50) warnings.push(`Analysé à ${Math.round(rate)} images/s réelles : la hauteur est approximative (environ ±3 à 5 cm). Pour des mesures précises, importe une vidéo en ralenti (120 ou 240 i/s) et indique le ralenti.`);
  if (!js.length) {
    return { verdict: 'Aucun saut détecté. Filme de profil, pieds bien visibles, téléphone posé au sol ou sur un support.', warnings, jumpCount: 0, avgScore: 0, rows: [], fixes: [], works: [] };
  }
  const hs = js.map((j) => j.height);
  const best = Math.max(...hs);
  const avg = hs.reduce((a, b) => a + b, 0) / hs.length;
  const sd = Math.sqrt(hs.reduce((a, b) => a + (b - avg) ** 2, 0) / hs.length);
  const cv = avg ? (sd / avg) * 100 : 0;
  const last = hs[hs.length - 1];
  const drop = best ? (1 - last / best) * 100 : 0;
  const prec = Math.max(...js.map((j) => j.precision));
  let verdict = `Meilleur saut : ${(best * 100).toFixed(1)} cm, moyenne ${(avg * 100).toFixed(1)} cm sur ${js.length} saut${js.length > 1 ? 's' : ''}.`;
  if (js.length > 2) verdict += cv <= 5 ? ' Sauts réguliers.' : cv <= 10 ? ' Régularité correcte.' : ' Sauts irréguliers : vérifie la consigne (mains sur les hanches, même profondeur).';
  if (js.length > 2 && drop > 10) verdict += ` Le dernier saut est ${Math.round(drop)} % sous le meilleur : fatigue neuromusculaire possible.`;
  const depths = js.map((j) => j.depth).filter(Number.isFinite);
  const depthSpread = depths.length > 1 ? (Math.max(...depths) - Math.min(...depths)) * 100 : 0;
  if (depthSpread > 8) verdict += ` La profondeur du contre-mouvement varie de ${Math.round(depthSpread)} cm d'un saut à l'autre.`;
  return { verdict, warnings, jumpCount: js.length, best, avg, cv, drop, precision: prec, rows: [], fixes: [], works: [], avgScore: Math.round(best * 1000) / 10 };
}
