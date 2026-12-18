// Dessin de la vidéo annotée (squelette, trajet de barre, panneau de données) + export
import { MOVEMENTS, checksFor } from './movements.js';

export const C = {
  navy: '#0A206B', blue: '#2E6BFF', white: '#FFFFFF', orange: '#FF7A1A', red: '#FF3B3B',
  dim: 'rgba(255,255,255,0.55)',
};
export const STATUS_COLOR = { ok: '#22C55E', warn: C.orange, fix: C.red, info: C.white, na: 'rgba(255,255,255,0.35)' };

const LINKS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]];
const LEFT = new Set([11, 13, 15, 23, 25, 27, 29, 31]);
const GREEN = '#22C55E';
const SEG_COLOR = { ok: GREEN, warn: '#FF7A1A', fix: '#FF3B3B' };
// segments du corps touchés par chaque critère, et l'instant où le critère est jugé
const SEG = {
  torso: [[11, 23], [12, 24]], thigh: [[23, 25], [24, 26]], shin: [[25, 27], [26, 28]],
  arm: [[11, 13], [13, 15], [12, 14], [14, 16]], foot: [[27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]],
};
const CHECK_VIS = {
  torsoDip: { seg: ['torso'], at: ['dip'] }, dipKnee: { seg: ['thigh', 'shin'], at: ['dip'] },
  elbowLock: { seg: ['arm'], at: ['lock', 'lockIdx'] }, armTop: { seg: ['arm'], at: ['lock'] },
  barMidfoot: { bar: true, at: ['lock', 'start'] }, leanTop: { seg: ['torso'], at: ['lock'] },
  forearmRack: { seg: ['arm'], at: ['rack'] }, lowering: { seg: [], at: ['ret'] },
  hipShoot: { seg: ['torso', 'thigh'], at: ['third', 'kneePass'] }, shoulderBar: { seg: ['torso'], at: ['lift'] },
  barPath: { bar: true, at: ['lift'] }, hipLock: { seg: ['torso', 'thigh'], at: ['lock'] },
  kneeLock: { seg: ['thigh', 'shin'], at: ['lock'] }, depth: { seg: ['thigh'], at: ['bottom'] },
  torsoBottom: { seg: ['torso'], at: ['bottom'] }, heel: { seg: ['foot'], at: ['start'] }, descent: { seg: [], at: ['bottom'] },
  dxKnee: { bar: true, at: ['kneePass'] }, loop: { bar: true, at: ['pv'] }, dxCatch: { bar: true, at: ['cat'] },
  // vue de face
  barLevel: { bar: true, seg: ['arm'], at: ['bottom', 'peak'] }, elbowFlare: { seg: ['arm'], at: ['bottom', 'peak'] },
  forearmVert: { seg: ['arm'], at: ['bottom', 'start'] }, elbowSym: { seg: ['arm'], at: ['top', 'peak'] },
  kneeValgus: { seg: ['thigh', 'shin'], at: ['bottom', 'cat', 'peak'] }, hipShift: { seg: ['torso'], at: ['bottom', 'peak'] },
  shoulderLevel: { seg: ['torso'], at: ['bottom', 'peak'] }, powerCatch: { seg: ['thigh'], at: ['cat'] },
  softKnees: { seg: ['thigh', 'shin'], at: ['bottom'] }, hipsBack: { seg: ['torso'], at: ['bottom'] }, rdlDepth: { bar: true, at: ['bottom'] },
  elbowsUp: { seg: ['arm'], at: ['bottom'] },
};
const RANK = { fix: 3, warn: 2, ok: 1 };

/** État des segments et du trajet de barre à l'image i (critères déjà jugés dans la rep en cours). */
export function formState(an, i) {
  const out = { seg: {}, bar: null, worst: null, judged: 0 };
  if (!an || an.kind === 'jump' || !an.reps) return out;
  const fps = an.fps / 1; // indices de la grille
  const rep = an.reps.find((r) => i >= r.start && i <= r.end + 15);
  if (!rep) return out;
  const mv = MOVEMENTS[an.movement];
  for (const c of rep.checks) {
    const vis = CHECK_VIS[c.id];
    if (!vis || !(c.status in RANK)) continue;
    const key = vis.at.find((k) => Number.isFinite(rep.phases[k]));
    const t = key ? rep.phases[key] : rep.peak;
    if (i < t) continue;
    out.judged++;
    for (const sname of vis.seg || []) for (const [a, b] of SEG[sname]) {
      const k = a + '-' + b;
      if (!out.seg[k] || RANK[c.status] > RANK[out.seg[k]]) out.seg[k] = c.status;
    }
    if (vis.bar && (!out.bar || RANK[c.status] > RANK[out.bar])) out.bar = c.status;
    if (c.status !== 'ok' && (!out.worst || RANK[c.status] > RANK[out.worst.status])) {
      const def = checksFor(an.movement, an.view).find((d) => d.id === c.id);
      out.worst = { status: c.status, label: def.label, cue: c.status === 'fix' ? def.cueFix : def.cueWarn };
    }
  }
  out.rep = rep;
  return out;
}
const FONT_TITLE = '"Anton", "Impact", "Arial Narrow", sans-serif';
const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const angAt = (a, b, c) => {
  const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  return d ? (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180) / Math.PI : NaN;
};

export function currentRep(an, i) {
  let cur = null;
  for (const r of an.reps) {
    if (i >= r.start && i <= r.end) return { rep: r, live: true };
    if (i > r.end) cur = r;
  }
  return cur ? { rep: cur, live: false } : null;
}

/**
 * Dessine une image annotée.
 * sx, sy : facteur entre la taille d'origine de la vidéo et la taille du canvas.
 */
export function drawFrame(ctx, video, data, an, t, opts = {}) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const sx = W / data.width, sy = H / data.height;
  const u = Math.min(W, H) / 100; // unité relative
  ctx.drawImage(video, 0, 0, W, H);
  const i = Math.max(0, Math.min(data.frames.length - 1, Math.round(t * data.fps)));
  const f = data.frames[i];
  const nearLeft = an && an.side === 'l';
  const fs = formState(an, i);

  // ligne du milieu du pied
  if (an && an.kind !== 'jump' && an.view !== 'front' && an.feetVisible) {
    const mx = an.midfootX.slice().sort((a, b) => a - b)[an.midfootX.length >> 1] * sx;
    ctx.save();
    ctx.setLineDash([u * 1.2, u * 1.2]);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = u * 0.35;
    ctx.beginPath(); ctx.moveTo(mx, H * 0.04); ctx.lineTo(mx, an.floorY * sy); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 ${u * 2.2}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('milieu du pied', mx, an.floorY * sy + u * 3);
  }

  // trajet de barre : toute la rep en cours (haltéro) ou les 1,5 dernières secondes
  const mvd = an && MOVEMENTS[an.movement];
  if (an && an.kind !== 'jump') {
    const cr = mvd.oly ? currentRep(an, i) : null;
    const from = cr ? Math.max(0, cr.rep.start) : Math.max(0, i - Math.round(1.5 * data.fps));
    if (cr) {
      // ligne verticale de départ de la barre
      const x0 = an.bar[cr.rep.start].x * sx;
      ctx.save();
      ctx.setLineDash([u * 0.8, u * 0.8]);
      ctx.strokeStyle = 'rgba(255,122,26,0.7)'; ctx.lineWidth = u * 0.3;
      ctx.beginPath(); ctx.moveTo(x0, H * 0.03); ctx.lineTo(x0, H * 0.97); ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(46,107,255,0.9)'; ctx.shadowBlur = u * 1.5;
    ctx.strokeStyle = fs.bar && fs.bar !== 'ok' ? SEG_COLOR[fs.bar] : C.white; ctx.lineWidth = u * (mvd.oly ? 0.8 : 0.6);
    ctx.beginPath();
    for (let k = from; k <= i; k++) {
      const p = an.bar[k];
      if (k === from) ctx.moveTo(p.x * sx, p.y * sy); else ctx.lineTo(p.x * sx, p.y * sy);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (an && an.kind === 'jump' && an.broad) {
    for (const j of an.jumps || []) {
      if (!(i >= (j.gLand ?? j.g1)) || !Number.isFinite(j.distance)) continue;
      const fy = an.floorY * sy + u * 2, xa = j.x0 * sx, xb = j.x1 * sx;
      ctx.save();
      ctx.strokeStyle = C.orange; ctx.lineWidth = u * 0.7;
      ctx.beginPath(); ctx.moveTo(xa, fy); ctx.lineTo(xb, fy); ctx.stroke();
      for (const xx of [xa, xb]) { ctx.beginPath(); ctx.moveTo(xx, fy - u * 2); ctx.lineTo(xx, fy + u * 2); ctx.stroke(); }
      const txt = `${Math.round(j.distance * 100)} cm`;
      ctx.font = `${u * 4.5}px ${FONT_TITLE}`;
      const tw = ctx.measureText(txt).width;
      rr(ctx, (xa + xb) / 2 - tw / 2 - u * 1.5, fy - u * 8.5, tw + u * 3, u * 6, u * 1.5);
      ctx.fillStyle = 'rgba(10,32,107,0.9)'; ctx.fill();
      ctx.fillStyle = C.white; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, (xa + xb) / 2, fy - u * 5.5);
      ctx.restore();
    }
  }
  if (an && an.kind === 'jump') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = u * 0.4;
    ctx.setLineDash([u * 1.2, u * 1.2]);
    ctx.beginPath(); ctx.moveTo(0, an.floorY * sy); ctx.lineTo(W, an.floorY * sy); ctx.stroke();
    ctx.restore();
  }

  // squelette
  if (f) {
    const P = (k) => [f.lm[k][0] * sx, f.lm[k][1] * sy];
    ctx.save();
    ctx.lineCap = 'round';
    for (const [a, b] of LINKS) {
      if ((f.lm[a][3] ?? 1) < 0.25 || (f.lm[b][3] ?? 1) < 0.25) continue;
      const isNear = (an && an.view === 'front') || (LEFT.has(a) === nearLeft && LEFT.has(b) === nearLeft);
      const st = fs.seg[a + '-' + b];
      ctx.strokeStyle = isNear ? (st ? SEG_COLOR[st] : C.blue) : 'rgba(46,107,255,0.35)';
      ctx.lineWidth = isNear ? u * 0.9 : u * 0.5;
      const A = P(a), B = P(b);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    }
    const joints = nearLeft ? [11, 13, 15, 23, 25, 27] : [12, 14, 16, 24, 26, 28];
    for (const k of joints) {
      if ((f.lm[k][3] ?? 1) < 0.25) continue;
      const [x, y] = P(k);
      ctx.fillStyle = C.white; ctx.strokeStyle = C.navy; ctx.lineWidth = u * 0.35;
      ctx.beginPath(); ctx.arc(x, y, u * 1.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // repères numérotés (1 coude, 2 épaule/buste, 3 hanche, 4 genou) + angle du coude et du genou
    if (an && an.kind !== 'jump') {
      const ids = an.view === 'front' ? [13, 14, 25, 26] : LIVE_JOINTS[an.side === 'l' ? 'l' : 'r'];
      ids.forEach((k, n) => {
        if ((f.lm[k][3] ?? 1) < 0.35) return;
        const [x, y] = P(k);
        const off = (an.facing > 0 ? -1 : 1) * u * 3.2;
        numBadge(ctx, x + off, y, u * 1.5, n + 1);
      });
    }
    ctx.restore();
    if (an && an.kind !== 'jump' && !an.plate) {
      const p = an.bar[i];
      ctx.fillStyle = C.orange; ctx.strokeStyle = C.white; ctx.lineWidth = u * 0.4;
      ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, u * 1.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  // point mort : badge sur la barre au moment où elle ralentit
  if (an && an.reps) {
    const r = an.reps.find((x) => x.metrics && x.metrics.stickIdx != null && Math.abs(i - x.metrics.stickIdx) <= Math.round(an.fps * 0.4));
    if (r) {
      const p = an.bar[r.metrics.stickIdx];
      const txt = 'Point mort';
      ctx.save();
      ctx.font = `700 ${u * 2.6}px ${FONT}`;
      const tw = ctx.measureText(txt).width;
      const bx = p.x * sx + u * 3, by = p.y * sy - u * 7;
      rr(ctx, bx, by, tw + u * 4.5, u * 4.2, u * 2.1);
      ctx.fillStyle = 'rgba(255,59,59,0.95)'; ctx.fill();
      ctx.fillStyle = C.white; ctx.beginPath(); ctx.arc(bx + u * 1.8, by + u * 2.1, u * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillText(txt, bx + u * 3.2, by + u * 2.2);
      ctx.restore();
    }
  }
  if (an && an.plate && data.plate) {
    const p = an.bar[i];
    ctx.save();
    ctx.strokeStyle = C.orange; ctx.lineWidth = u * 0.6;
    ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, data.plate.r * sx, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = C.orange;
    ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, u * 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (an && !opts.noPanel) {
    if (an.kind === 'jump') drawJumpPanel(ctx, data, an, i, u);
    else if (an.view === 'front') drawTopPanel(ctx, data, an, i, u);
    else drawPanel(ctx, data, an, i, u, opts);
  }
  if (an && an.kind !== 'jump' && !opts.noTip && fs.judged) drawTip(ctx, fs, u);
}

const PHASE_COLOR = { 1: '#2E6BFF', 2: '#FFFFFF', 3: '#FF7A1A' };

function drawPanel(ctx, data, an, i, u, opts) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const mv = MOVEMENTS[an.movement];
  const portrait = H >= W;
  const pw = portrait ? W * 0.42 : W * 0.3;
  const m = u * 2.5;
  const x = W - pw - m, y = m;
  const pad = pw * 0.06;
  const cr = currentRep(an, i);
  const rep = cr && cr.rep;
  const checks = checksFor(an.movement, an.view);
  const rowH = pw * 0.066;
  const curveH = pw * 0.30, velH = pw * 0.10;
  const hasPhase = !!an.phase;
  const f = data.frames[i];
  let showLive = !!(f && f.lm);
  const base = pad * 2 + pw * (0.14 + 0.06 + (hasPhase ? 0.09 : 0) + 0.13 + 0.23 + 0.06) + curveH + velH + pw * 0.09 + pw * 0.08;
  let nChecks = checks.length;
  let ph = base + (showLive ? rowH * 4 + pw * 0.08 : 0) + rowH * nChecks + pw * 0.06;
  if (ph > H - 2 * m) { showLive = false; ph = base + rowH * nChecks + pw * 0.06; }
  while (ph > H - 2 * m && nChecks > 3) { nChecks--; ph -= rowH; }

  ctx.save();
  rr(ctx, x, y, pw, ph, pw * 0.05);
  ctx.fillStyle = 'rgba(10,32,107,0.88)';
  ctx.fill();
  ctx.textBaseline = 'alphabetic';
  const L = x + pad, R = x + pw - pad;

  // titre + score de la rep
  let cy = y + pad + pw * 0.11;
  ctx.fillStyle = C.white; ctx.textAlign = 'left';
  ctx.font = `${pw * (mv.short.length > 14 ? 0.085 : 0.11)}px ${FONT_TITLE}`;
  ctx.fillText(mv.short, L, cy);
  ctx.textAlign = 'right'; ctx.fillStyle = C.blue;
  ctx.font = `${pw * 0.13}px ${FONT_TITLE}`;
  ctx.fillText(rep ? String(rep.score) : '—', R, cy + pw * 0.01);
  cy += pw * 0.06;
  ctx.textAlign = 'left'; ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.04}px ${FONT}`;
  ctx.fillText(`${an.view === 'front' ? 'de face' : 'de profil'} · ${rep ? `rep ${rep.index} sur ${an.reps.length}` : `${an.reps.length} rep${an.reps.length > 1 ? 's' : ''}`}${an.load ? ` · ${an.load} kg` : ''}`, L, cy);
  ctx.textAlign = 'right'; ctx.fillText('score /100', R, cy);

  // phases (puce active)
  if (hasPhase) {
    cy += pw * 0.03;
    const names = mv.phaseNames || ['Aller', 'Maintien', 'Retour'];
    const fc = mv.firstConcentric !== false;
    const types = [fc ? 1 : 3, 2, fc ? 3 : 1];
    const cur = an.phase[i] || 0;
    const cw = (pw - pad * 2 - pw * 0.02 * 2) / 3, chh = pw * 0.06;
    names.forEach((nm, k) => {
      const cx = L + k * (cw + pw * 0.02);
      const on = cur === types[k];
      rr(ctx, cx, cy, cw, chh, chh / 2);
      ctx.fillStyle = on ? PHASE_COLOR[types[k]] : 'rgba(255,255,255,0.1)'; ctx.fill();
      ctx.fillStyle = on && types[k] === 2 ? C.navy : C.white;
      ctx.font = `700 ${pw * 0.034}px ${FONT}`; ctx.textAlign = 'center';
      let t = nm; while (ctx.measureText(t).width > cw - 6 && t.length > 3) t = t.slice(0, -2) + '…';
      ctx.fillText(t, cx + cw / 2, cy + chh * 0.68);
    });
    cy += chh + pw * 0.0;
  }

  // tuiles des reps
  cy += pw * 0.03;
  const nt = Math.min(5, Math.max(1, an.reps.length));
  const first = rep ? Math.max(0, Math.min(an.reps.length - nt, rep.index - 3)) : 0;
  const tw = (pw - pad * 2 - (nt - 1) * pw * 0.02) / nt, th = pw * 0.1;
  for (let k = 0; k < nt; k++) {
    const r = an.reps[first + k];
    const tx = L + k * (tw + pw * 0.02);
    rr(ctx, tx, cy, tw, th, pw * 0.015);
    const cur = r && rep && r.index === rep.index;
    ctx.fillStyle = cur ? 'rgba(46,107,255,0.35)' : 'rgba(255,255,255,0.08)'; ctx.fill();
    if (cur) { ctx.strokeStyle = C.blue; ctx.lineWidth = Math.max(1.5, pw * 0.006); ctx.stroke(); }
    ctx.textAlign = 'left'; ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.03}px ${FONT}`;
    ctx.fillText(r ? `rep ${r.index}` : '', tx + pw * 0.015, cy + pw * 0.035);
    const done = r && i > (r.phases.ret ?? r.end);
    ctx.textAlign = 'right'; ctx.fillStyle = C.white; ctx.font = `${pw * 0.055}px ${FONT_TITLE}`;
    ctx.fillText(r && (done || cur) ? String(r.score) : '–', tx + tw - pw * 0.015, cy + th - pw * 0.018);
    // petites barres : un trait par critère
    if (r && (done || cur)) {
      const cs = r.checks.filter((c) => c.status in { ok: 1, warn: 1, fix: 1 });
      const bw = (tw * 0.55) / Math.max(1, cs.length);
      cs.forEach((c, j) => { ctx.fillStyle = STATUS_COLOR[c.status]; ctx.fillRect(tx + pw * 0.015 + j * bw, cy + th - pw * 0.022, bw * 0.7, pw * 0.01); });
    }
  }
  cy += th;

  // vitesse instantanée
  cy += pw * 0.2;
  const v = an.vel[i];
  ctx.textAlign = 'left'; ctx.fillStyle = C.white;
  ctx.font = `${pw * 0.2}px ${FONT_TITLE}`;
  const vt = Math.abs(v) < 0.04 ? '0.00' : Math.abs(v).toFixed(2);
  ctx.fillText(vt, L, cy);
  const vw = ctx.measureText(vt).width;
  ctx.font = `700 ${pw * 0.045}px ${FONT}`;
  ctx.fillStyle = Math.abs(v) < 0.04 ? C.dim : v > 0 ? C.blue : C.orange;
  ctx.fillText(Math.abs(v) < 0.04 ? '● arrêt' : v > 0 ? '▲ montée' : '▼ descente', L + vw + pw * 0.03, cy - pw * 0.09);
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.04}px ${FONT}`;
  ctx.fillText('m/s · vitesse ' + (mv.barJoint === 'Sh' && !an.plate ? 'des épaules' : mv.gym && !an.plate ? 'de la charge' : 'de la barre'), L + vw + pw * 0.03, cy - pw * 0.02);

  // courbe de position colorée par phase + bande de vitesse
  cy += pw * 0.09;
  const gx = L, gw = pw - pad * 2, gy = cy, gh = curveH;
  const cv = an.curve || an.barH.map((h) => h * 100);
  let mn = Infinity, mx = -Infinity;
  for (const h of cv) { if (h < mn) mn = h; if (h > mx) mx = h; }
  const span = Math.max(5, mx - mn);
  const X = (k) => gx + (k / (cv.length - 1)) * gw;
  const Y = (h) => gy + gh - ((h - mn) / span) * gh * 0.86 - gh * 0.07;
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.036}px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText(an.curveLabel || 'hauteur de barre', gx, gy - pw * 0.02);
  ctx.textAlign = 'right'; ctx.fillStyle = C.white;
  ctx.fillText(`${Math.round(cv[i])} cm`, gx + gw, gy - pw * 0.02);
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, gx, gy, gw, gh + velH, pw * 0.02); ctx.fill();
  for (const r of an.reps) {
    if (rep && r.index === rep.index) { ctx.fillStyle = 'rgba(46,107,255,0.18)'; ctx.fillRect(X(r.start), gy, X(r.end) - X(r.start), gh + velH); }
    ctx.fillStyle = C.dim; ctx.font = `700 ${pw * 0.03}px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(String(r.index), X(r.peak), gy + pw * 0.035);
  }
  ctx.lineWidth = Math.max(1.5, pw * 0.008); ctx.lineCap = 'round';
  for (let k = 1; k < cv.length; k++) {
    const pt = an.phase ? an.phase[k] : 0;
    ctx.strokeStyle = pt ? PHASE_COLOR[pt] : 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.moveTo(X(k - 1), Y(cv[k - 1])); ctx.lineTo(X(k), Y(cv[k])); ctx.stroke();
  }
  // vitesse : remplie vers le haut (bleu) / vers le bas (orange)
  const vy0 = gy + gh + velH / 2;
  let vmax = 0.3;
  for (const q of an.vel) vmax = Math.max(vmax, Math.abs(q));
  for (let k = 0; k < an.vel.length; k++) {
    const q = an.vel[k];
    ctx.fillStyle = q >= 0 ? 'rgba(46,107,255,0.9)' : 'rgba(255,122,26,0.9)';
    const hh = (q / vmax) * (velH / 2 - 2);
    ctx.fillRect(X(k), q >= 0 ? vy0 - hh : vy0, Math.max(1, gw / an.vel.length + 0.5), Math.abs(hh));
  }
  ctx.strokeStyle = C.orange; ctx.lineWidth = Math.max(2, pw * 0.008);
  ctx.beginPath(); ctx.moveTo(X(i), gy); ctx.lineTo(X(i), gy + gh + velH); ctx.stroke();
  ctx.beginPath(); ctx.arc(X(i), Y(cv[i]), pw * 0.012, 0, Math.PI * 2); ctx.fillStyle = C.white; ctx.fill();
  cy = gy + gh + velH + pw * 0.06;

  // Live : angles numérotés (mêmes numéros que sur le corps)
  if (showLive) {
    ctx.textAlign = 'left'; ctx.fillStyle = C.white; ctx.font = `700 ${pw * 0.042}px ${FONT}`;
    ctx.fillText('En direct', L, cy);
    cy += rowH * 0.9;
    const live = liveAngles(f, an);
    live.forEach((lv, k) => {
      numBadge(ctx, L + rowH * 0.25, cy - rowH * 0.2, rowH * 0.27, k + 1);
      ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.font = `500 ${rowH * 0.5}px ${FONT}`;
      ctx.fillText(lv.label, L + rowH * 0.65, cy);
      ctx.textAlign = 'right'; ctx.font = `700 ${rowH * 0.5}px ${FONT}`;
      ctx.fillText(Number.isFinite(lv.v) ? (lv.unit ? `${lv.v.toFixed(1)}${lv.unit}` : `${lv.sign && lv.v > 0 ? '+' : ''}${Math.round(lv.v)}°`) : '–', R, cy);
      cy += rowH;
    });
    cy += pw * 0.02;
  }

  // critères de la rep
  ctx.textAlign = 'left'; ctx.fillStyle = C.white; ctx.font = `700 ${pw * 0.042}px ${FONT}`;
  ctx.fillText(rep ? `Rep ${rep.index} : critères` : 'Critères', L, cy);
  cy += rowH * 0.95;
  for (const c of checks.slice(0, nChecks)) {
    const res = rep && rep.checks.find((k) => k.id === c.id);
    const done = rep && (!cr.live || i >= (rep.phases.ret ?? rep.end));
    const st = res && done ? res.status : 'na';
    ctx.fillStyle = STATUS_COLOR[st];
    ctx.fillRect(L, cy - rowH * 0.36, rowH * 0.28, rowH * 0.28);
    ctx.fillStyle = C.white; ctx.textAlign = 'left';
    ctx.font = `500 ${rowH * 0.48}px ${FONT}`;
    let label = c.label;
    const maxW = pw * 0.6;
    while (ctx.measureText(label).width > maxW && label.length > 4) label = label.slice(0, -2) + '…';
    ctx.fillText(label, L + rowH * 0.45, cy);
    ctx.textAlign = 'right';
    ctx.font = `700 ${rowH * 0.48}px ${FONT}`;
    ctx.fillText(res && done && Number.isFinite(res.value) ? c.fmt(res.value) : '–', R, cy);
    cy += rowH;
  }
  ctx.fillStyle = C.white;
  ctx.font = `${pw * 0.05}px ${FONT_TITLE}`;
  ctx.textAlign = 'right';
  ctx.fillText('BEN&FIT', R, y + ph - pad * 0.7);
  ctx.restore();
}

// Vue de face : bandeau en haut (la personne est au centre de l'image)
function drawTopPanel(ctx, data, an, i, u) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const mv = MOVEMENTS[an.movement];
  const m = u * 2.5, x = m, y = m, pw = W - 2 * m;
  const ph = Math.min(H * 0.3, pw * 0.5);
  const pad = pw * 0.03;
  const cr = currentRep(an, i);
  const rep = cr && cr.rep;
  ctx.save();
  rr(ctx, x, y, pw, ph, u * 2.5);
  ctx.fillStyle = 'rgba(10,32,107,0.86)'; ctx.fill();
  const colW = pw * 0.56;
  // colonne gauche : courbe + vitesse
  const L = x + pad;
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.024}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(an.curveLabel || 'Hauteur de barre', L, y + pad + pw * 0.02);
  ctx.textAlign = 'right';
  ctx.fillText(rep ? `rep ${rep.index} sur ${an.reps.length}` : `${an.reps.length} reps`, x + colW - pad, y + pad + pw * 0.02);
  const gx = L, gy = y + pad + pw * 0.035, gw = colW - 2 * pad, gh = ph * 0.42;
  const cv = an.curve || an.barH.map((h) => h * 100);
  let mn = Infinity, mx = -Infinity;
  for (const h of cv) { if (h < mn) mn = h; if (h > mx) mx = h; }
  const span = Math.max(5, mx - mn);
  const X = (k) => gx + (k / (cv.length - 1)) * gw;
  const Y = (h) => gy + gh - ((h - mn) / span) * gh * 0.86 - gh * 0.07;
  for (const r of an.reps) if (rep && r.index === rep.index) { ctx.fillStyle = 'rgba(46,107,255,0.2)'; ctx.fillRect(X(r.start), gy, X(r.end) - X(r.start), gh); }
  ctx.lineWidth = Math.max(1.5, u * 0.45); ctx.lineCap = 'round';
  for (let k = 1; k < cv.length; k++) {
    const pt = an.phase ? an.phase[k] : 0;
    ctx.strokeStyle = pt ? PHASE_COLOR[pt] : 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.moveTo(X(k - 1), Y(cv[k - 1])); ctx.lineTo(X(k), Y(cv[k])); ctx.stroke();
  }
  ctx.strokeStyle = C.orange; ctx.lineWidth = Math.max(2, u * 0.4);
  ctx.beginPath(); ctx.moveTo(X(i), gy); ctx.lineTo(X(i), gy + gh); ctx.stroke();
  // vitesse
  const v = an.vel[i];
  const vy = gy + gh + ph * 0.3;
  ctx.textAlign = 'left'; ctx.fillStyle = C.white; ctx.font = `${ph * 0.26}px ${FONT_TITLE}`;
  const vt = Math.abs(v) < 0.04 ? '0.00' : Math.abs(v).toFixed(2);
  ctx.fillText(vt, L, vy);
  const vw = ctx.measureText(vt).width;
  ctx.font = `700 ${pw * 0.026}px ${FONT}`;
  ctx.fillStyle = Math.abs(v) < 0.04 ? C.dim : v > 0 ? C.blue : C.orange;
  const ph3 = an.phase ? an.phase[i] : 0;
  const names = mv.phaseNames || ['Aller', 'Maintien', 'Retour'];
  const fc = mv.firstConcentric !== false;
  const phName = ph3 === 1 ? names[fc ? 0 : 2] : ph3 === 3 ? names[fc ? 2 : 0] : ph3 === 2 ? names[1] : 'barre immobile';
  ctx.fillText(`m/s · ${phName.toLowerCase()}`, L + vw + pw * 0.015, vy - ph * 0.1);
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.024}px ${FONT}`;
  ctx.fillText(`${mv.name}${an.load ? ' · ' + an.load + ' kg' : ''} · score ${rep ? rep.score : '–'}`, L, vy + ph * 0.1);
  // colonne droite : en direct
  const f = data.frames[i];
  const R0 = x + colW, R = x + pw - pad;
  ctx.fillStyle = C.white; ctx.font = `700 ${pw * 0.028}px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText('En direct', R0, y + pad + pw * 0.02);
  if (f && f.lm) {
    const rowH = (ph - pad * 2 - pw * 0.05) / 5;
    let cy = y + pad + pw * 0.06 + rowH * 0.5;
    const live = liveAngles(f, an);
    const P = (k) => f.lm[k];
    const sw = Math.abs(P(11)[0] - P(12)[0]);
    live.push({ label: 'Prise', v: sw > 5 ? Math.abs(P(15)[0] - P(16)[0]) / sw : NaN, unit: '×' });
    live.forEach((lv, k) => {
      numBadge(ctx, R0 + rowH * 0.22, cy - rowH * 0.15, rowH * 0.22, k + 1);
      ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.font = `500 ${rowH * 0.42}px ${FONT}`;
      ctx.fillText(lv.label, R0 + rowH * 0.55, cy);
      ctx.textAlign = 'right'; ctx.font = `700 ${rowH * 0.42}px ${FONT}`;
      ctx.fillText(Number.isFinite(lv.v) ? (lv.unit ? `${lv.v.toFixed(1)}${lv.unit}` : `${Math.round(lv.v)}°`) : '–', R, cy);
      cy += rowH;
    });
  }
  ctx.fillStyle = C.white; ctx.font = `${pw * 0.03}px ${FONT_TITLE}`; ctx.textAlign = 'right';
  ctx.fillText('BEN&FIT', R, y + ph - pad * 0.6);
  ctx.restore();
}

// angles en direct : 1 coude, 2 buste, 3 hanche, 4 genou (côté caméra)
const LIVE_JOINTS = { l: [13, 11, 23, 25], r: [14, 12, 24, 26] };
function liveAngles(f, an) {
  if (an.view === 'front') {
    const P = (k) => f.lm[k];
    const flare = (angAt(P(13), P(11), P(23)) + angAt(P(14), P(12), P(24))) / 2;
    const lvl = an.ppm ? (Math.abs(P(15)[1] - P(16)[1]) / an.ppm) * 100 : NaN;
    return [
      { label: 'Coude gauche', v: angAt(P(11), P(13), P(15)) },
      { label: 'Coude droit', v: angAt(P(12), P(14), P(16)) },
      { label: 'Ouverture coudes', v: flare },
      { label: 'Niveau barre', v: lvl, unit: ' cm' },
    ];
  }
  const s = an.side === 'l' ? [11, 13, 15, 23, 25, 27] : [12, 14, 16, 24, 26, 28];
  const [sh, el, wr, hip, kn, ank] = s.map((k) => f.lm[k]);
  const torsoA = (Math.atan2((sh[0] - hip[0]) * (an.facing || 1), hip[1] - sh[1]) * 180) / Math.PI;
  return [
    { label: 'Coude', v: angAt(sh, el, wr) },
    { label: 'Buste (vs verticale)', v: torsoA, sign: true },
    { label: 'Hanche', v: angAt(sh, hip, kn) },
    { label: 'Genou', v: angAt(hip, kn, ank) },
  ];
}
function numBadge(ctx, x, y, r, n) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = C.white; ctx.fill();
  ctx.fillStyle = C.navy; ctx.font = `800 ${r * 1.25}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x, y + r * 0.05);
  ctx.textBaseline = 'alphabetic';
}

function drawJumpPanel(ctx, data, an, i, u) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const portrait = H >= W;
  const pw = portrait ? W * 0.42 : W * 0.3;
  const m = u * 2.5, x = W - pw - m, y = m, pad = pw * 0.06;
  const js = an.jumps || [];
  const rowH = pw * 0.075;
  const chartH = pw * 0.36;
  const rows = Math.min(js.length, 8);
  const ph = pad * 2 + pw * 0.14 + pw * 0.08 + pw * 0.24 + pw * 0.12 + chartH + pad + rowH * Math.max(1, rows) + pw * 0.08;
  // saut en cours ou dernier saut terminé
  let cur = null, inAir = false;
  for (const j of js) {
    if (i >= j.g0 && i <= j.g1) { cur = j; inAir = true; break; }
    if (i > j.g1) cur = j;
  }
  ctx.save();
  rr(ctx, x, y, pw, ph, pw * 0.05);
  ctx.fillStyle = 'rgba(10,32,107,0.88)'; ctx.fill();
  let cy = y + pad + pw * 0.11;
  ctx.fillStyle = C.white; ctx.textAlign = 'left';
  ctx.font = `${pw * 0.11}px ${FONT_TITLE}`;
  ctx.fillText(MOVEMENTS[an.movement].short, x + pad, cy);
  cy += pw * 0.08;
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.045}px ${FONT}`;
  ctx.fillText(cur ? `Saut ${cur.index} / ${js.length}` : `${js.length} saut${js.length > 1 ? 's' : ''}`, x + pad, cy);
  ctx.textAlign = 'right';
  ctx.fillStyle = inAir ? C.orange : C.dim;
  ctx.fillText(inAir ? '● EN L’AIR' : 'au sol', x + pw - pad, cy);
  cy += pw * 0.24;
  ctx.textAlign = 'left'; ctx.fillStyle = C.white;
  ctx.font = `${pw * 0.22}px ${FONT_TITLE}`;
  const val = (j) => (an.broad ? j.distance * 100 : j.height * 100);
  const big = cur && !inAir && Number.isFinite(val(cur)) ? val(cur).toFixed(an.broad ? 0 : 1) : '—';
  ctx.fillText(big, x + pad, cy);
  const bw = ctx.measureText(big).width;
  ctx.font = `700 ${pw * 0.05}px ${FONT}`; ctx.fillStyle = C.blue;
  ctx.fillText('cm', x + pad + bw + pw * 0.03, cy - pw * 0.1);
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.045}px ${FONT}`;
  ctx.fillText(cur && !inAir ? `vol ${(cur.flight * 1000).toFixed(0)} ms` : an.broad ? 'distance' : 'hauteur du saut', x + pad + bw + pw * 0.03, cy - pw * 0.02);
  // graphique hauteur de hanche
  cy += pw * 0.12;
  const gx = x + pad, gw = pw - pad * 2, gy = cy, gh = chartH;
  const hh = an.hipH;
  let mn = Infinity, mx = -Infinity;
  for (const h of hh) { if (h < mn) mn = h; if (h > mx) mx = h; }
  const span = Math.max(0.1, mx - mn);
  const X = (k) => gx + (k / (hh.length - 1)) * gw;
  const Y = (h) => gy + gh - ((h - mn) / span) * gh * 0.9 - gh * 0.05;
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; rr(ctx, gx, gy, gw, gh, pw * 0.02); ctx.fill();
  for (const j of js) {
    ctx.fillStyle = cur && j.index === cur.index ? 'rgba(255,122,26,0.35)' : 'rgba(46,107,255,0.3)';
    ctx.fillRect(X(j.g0), gy, Math.max(2, X(j.g1) - X(j.g0)), gh);
  }
  ctx.strokeStyle = C.white; ctx.lineWidth = Math.max(1.5, pw * 0.007);
  ctx.beginPath();
  for (let k = 0; k < hh.length; k++) { if (k === 0) ctx.moveTo(X(k), Y(hh[k])); else ctx.lineTo(X(k), Y(hh[k])); }
  ctx.stroke();
  ctx.strokeStyle = C.orange; ctx.lineWidth = Math.max(2, pw * 0.01);
  ctx.beginPath(); ctx.moveTo(X(i), gy); ctx.lineTo(X(i), gy + gh); ctx.stroke();
  ctx.fillStyle = C.dim; ctx.font = `600 ${pw * 0.04}px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText('hauteur de hanche', gx, gy - pw * 0.02);
  // liste des sauts
  cy = gy + gh + pad + rowH * 0.6;
  const best = js.length ? Math.max(...js.map((j) => (an.broad ? j.distance || 0 : j.height))) : 0;
  js.slice(0, 8).forEach((j) => {
    const shown = i > j.g1;
    const jv = an.broad ? j.distance || 0 : j.height;
    ctx.fillStyle = jv === best && shown ? C.orange : C.blue;
    ctx.beginPath(); ctx.arc(x + pad + rowH * 0.18, cy - rowH * 0.18, rowH * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.font = `500 ${rowH * 0.5}px ${FONT}`;
    ctx.fillText(`Saut ${j.index}`, x + pad + rowH * 0.5, cy);
    ctx.textAlign = 'right'; ctx.font = `700 ${rowH * 0.5}px ${FONT}`;
    ctx.fillText(shown && Number.isFinite(jv) ? `${(jv * 100).toFixed(an.broad ? 0 : 1)} cm` : '–', x + pw - pad, cy);
    cy += rowH;
  });
  ctx.fillStyle = C.white; ctx.font = `${pw * 0.05}px ${FONT_TITLE}`; ctx.textAlign = 'right';
  ctx.fillText('BEN&FIT', x + pw - pad, y + ph - pad * 0.7);
  ctx.restore();
}

// Conseil court en bas de la vidéo
function drawTip(ctx, fs, u) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const good = !fs.worst;
  const txt = good ? `Rep ${fs.rep.index} : propre ✓` : `${fs.worst.label} : ${fs.worst.cue}`;
  const col = good ? GREEN : SEG_COLOR[fs.worst.status];
  const fsz = u * 3;
  ctx.save();
  ctx.font = `700 ${fsz}px ${FONT}`;
  const maxW = W - u * 12;
  // découpe en 2 lignes max
  const words = txt.split(' ');
  const lines = [''];
  for (const w of words) {
    const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && lines[lines.length - 1]) { if (lines.length === 2) { lines[1] += '…'; break; } lines.push(w); }
    else lines[lines.length - 1] = t;
  }
  const bh = fsz * 1.35 * lines.length + u * 3;
  const bw = Math.min(W - u * 5, Math.max(...lines.map((l) => ctx.measureText(l).width)) + u * 7);
  const x = (W - bw) / 2, y = H - bh - u * 4;
  rr(ctx, x, y, bw, bh, u * 2);
  ctx.fillStyle = 'rgba(10,32,107,0.92)'; ctx.fill();
  ctx.fillStyle = col;
  rr(ctx, x, y, u * 1.2, bh, u * 0.6); ctx.fill();
  ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((l, k) => ctx.fillText(l, x + u * 3.5, y + u * 1.5 + k * fsz * 1.35));
  ctx.restore();
}

function pickMime() {
  const list = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

/** Enregistre la vidéo annotée en temps réel. */
export async function exportVideo(video, data, an, { onProgress } = {}) {
  const scale = Math.min(1, 1920 / Math.max(data.width, data.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((data.width * scale) / 2) * 2;
  canvas.height = Math.round((data.height * scale) / 2) * 2;
  const ctx = canvas.getContext('2d');
  const mime = pickMime();
  if (!mime) throw new Error("L'export vidéo n'est pas supporté par ce navigateur.");
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((res) => { rec.onstop = res; });
  const T0 = data.trim ? data.trim.t0 : 0, T1 = data.trim ? data.trim.t1 : data.duration;
  video.pause();
  video.currentTime = T0;
  await new Promise((r) => video.addEventListener('seeked', r, { once: true }));
  drawFrame(ctx, video, data, an, T0);
  rec.start(250);
  video.playbackRate = 1;
  await video.play();
  await new Promise((resolve) => {
    let finished = false;
    const finish = () => { if (!finished) { finished = true; resolve(); } };
    video.addEventListener('ended', finish, { once: true });
    setTimeout(finish, (T1 - T0 + 5) * 1000); // sécurité
    const tick = () => {
      if (finished) return;
      drawFrame(ctx, video, data, an, video.currentTime);
      onProgress && onProgress((video.currentTime - T0) / (T1 - T0 || 1));
      if (video.ended || video.currentTime >= T1 - 0.03) return finish();
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
    };
    tick();
  });
  drawFrame(ctx, video, data, an, Math.min(video.currentTime, T1 - 0.01));
  await new Promise((r) => setTimeout(r, 300));
  rec.stop();
  await done;
  video.pause();
  return new Blob(chunks, { type: mime.split(';')[0] });
}
