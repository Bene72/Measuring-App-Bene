// Rapport d'une page (PDF A4) à la DA BEN&FIT : ce que tu envoies à l'athlète.
import { MOVEMENTS, DOSE, DEFAULT_DRILLS, checksFor } from './movements.js';
import { drawFrame } from './render.js';
import { seek } from './tracker.js';

const NAVY = '#0A206B', BLUE = '#2E6BFF', ORANGE = '#FF7A1A', RED = '#FF3B3B', INK = '#0A206B', MUTED = '#6b7699', LINE = '#e3e7f2';
const TITLE = '"Anton", Impact, "Arial Narrow", sans-serif';
const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PW = 1240, PH = 1754, M = 70;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function wrap(ctx, text, maxW) {
  const words = String(text).split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
function textBlock(ctx, text, x, y, maxW, lh, maxLines = 99) {
  let lines = wrap(ctx, text, maxW);
  if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] += '…'; }
  lines.forEach((l, k) => ctx.fillText(l, x, y + k * lh));
  return lines.length * lh;
}
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f0 = (v) => (Number.isFinite(v) ? Math.round(v).toString() : '–');

async function stills(video, data, an, idxs) {
  const out = [];
  if (!video) return out;
  const t0 = video.currentTime;
  const s = Math.min(1, 900 / Math.max(data.width, data.height));
  for (const idx of idxs) {
    const cv = document.createElement('canvas');
    cv.width = Math.round(data.width * s); cv.height = Math.round(data.height * s);
    const t = Math.max(0, Math.min(data.duration - 0.03, idx / data.fps));
    await seek(video, t);
    drawFrame(cv.getContext('2d'), video, data, an, t, { noPanel: true, noTip: true });
    out.push(cv);
  }
  await seek(video, t0);
  return out;
}

function header(ctx, an, athlete, meta, big, bigSub) {
  ctx.fillStyle = NAVY; ctx.fillRect(0, 0, PW, 280);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.font = `52px ${TITLE}`; ctx.fillText('BEN&FIT', M, 100);
  ctx.font = `700 20px ${FONT}`; ctx.globalAlpha = 0.75;
  ctx.fillText('CHECK TECHNIQUE VIDÉO', M + 215, 92);
  ctx.globalAlpha = 1;
  ctx.font = `78px ${TITLE}`;
  ctx.fillText((athlete || 'Athlète').toUpperCase(), M, 198);
  ctx.font = `500 25px ${FONT}`; ctx.globalAlpha = 0.8;
  ctx.fillText(meta, M, 244);
  ctx.globalAlpha = 1;
  // pastille du score
  const cx = PW - M - 95, cy = 150, r = 95;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.fillStyle = NAVY; ctx.textAlign = 'center';
  ctx.font = `${big.length > 4 ? 58 : 74}px ${TITLE}`; ctx.fillText(big, cx, cy + 22);
  ctx.font = `700 15px ${FONT}`; ctx.fillStyle = MUTED; ctx.fillText(bigSub, cx, cy + 52);
  ctx.textAlign = 'left';
}

function sectionTitle(ctx, txt, x, y) {
  ctx.fillStyle = INK; ctx.font = `34px ${TITLE}`; ctx.textAlign = 'left';
  ctx.fillText(txt.toUpperCase(), x, y);
}

function drawStills(ctx, imgs, labels, y, h) {
  const gap = 30, w = (PW - 2 * M - 2 * gap) / 3;
  imgs.forEach((cv, k) => {
    const x = M + k * (w + gap);
    ctx.save();
    rr(ctx, x, y, w, h, 18); ctx.clip();
    ctx.fillStyle = NAVY; ctx.fillRect(x, y, w, h);
    const s = Math.max(w / cv.width, h / cv.height); // remplit la case (recadrage au centre)
    const dw = cv.width * s, dh = cv.height * s;
    ctx.drawImage(cv, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
    // étiquette
    ctx.font = `700 21px ${FONT}`;
    const lab = `${k + 1} · ${labels[k] || ''}`;
    const tw = ctx.measureText(lab).width;
    rr(ctx, x + 14, y + 14, tw + 28, 40, 20); ctx.fillStyle = 'rgba(10,32,107,0.92)'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(lab, x + 28, y + 41);
  });
}

function table(ctx, x, y, w, cols, rows, foot) {
  const rh = 46;
  ctx.font = `700 17px ${FONT}`; ctx.fillStyle = MUTED; ctx.textAlign = 'left';
  let cx = x;
  cols.forEach((c) => { ctx.fillText(c.t.toUpperCase(), cx, y); cx += c.w * w; });
  ctx.fillStyle = NAVY; ctx.fillRect(x, y + 12, w, 3);
  rows.forEach((r, k) => {
    const yy = y + 15 + (k + 1) * rh - 14;
    cx = x;
    r.forEach((cell, j) => {
      ctx.font = j === 0 ? `600 21px ${FONT}` : `700 22px ${FONT}`;
      ctx.fillStyle = cell && cell.color ? cell.color : INK;
      ctx.fillText(cell && cell.t !== undefined ? cell.t : cell, cx, yy);
      cx += cols[j].w * w;
    });
    ctx.fillStyle = LINE; ctx.fillRect(x, yy + 15, w, 1.5);
  });
  let end = y + 15 + rows.length * rh + 10;
  if (foot) {
    ctx.font = `600 20px ${FONT}`; ctx.fillStyle = foot.color || INK;
    ctx.fillText(foot.t, x, end + 22);
    end += 34;
  }
  return end;
}

function barChart(ctx, x, y, w, h, series, labels, title, unit) {
  ctx.fillStyle = '#f6f8fd'; rr(ctx, x, y, w, h, 16); ctx.fill();
  ctx.fillStyle = MUTED; ctx.font = `700 17px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText(title.toUpperCase(), x + 20, y + 34);
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  const max = Math.max(0.01, ...all) * 1.15;
  const px = x + 20, pw = w - 40, py = y + 60, ph = h - 135;
  const n = labels.length;
  const gw = pw / Math.max(1, n);
  const bw = Math.min(34, (gw * 0.7) / series.length);
  labels.forEach((lab, k) => {
    series.forEach((s, j) => {
      const v = s.values[k];
      if (!Number.isFinite(v)) return;
      const bh = (v / max) * ph;
      const bx = px + k * gw + (gw - bw * series.length) / 2 + j * bw;
      ctx.fillStyle = s.color; rr(ctx, bx, py + ph - bh, bw - 4, bh, 5); ctx.fill();
    });
    ctx.fillStyle = INK; ctx.font = `600 16px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(lab, px + k * gw + gw / 2, py + ph + 26);
  });
  // légende
  ctx.textAlign = 'left';
  let lx = x + 20;
  series.forEach((s) => {
    ctx.fillStyle = s.color; ctx.fillRect(lx, y + h - 28, 16, 16);
    ctx.fillStyle = MUTED; ctx.font = `600 16px ${FONT}`;
    ctx.fillText(s.name, lx + 22, y + h - 14);
    lx += ctx.measureText(s.name).width + 50;
  });
  ctx.textAlign = 'right'; ctx.fillStyle = MUTED; ctx.font = `600 15px ${FONT}`;
  ctx.fillText(`max ${max.toFixed(unit === 'cm' ? 0 : 2)} ${unit}`, x + w - 20, y + 34);
  ctx.textAlign = 'left';
}

function velOverlay(ctx, x, y, w, h, an) {
  const reps = an.reps.filter((r) => r.metrics && r.metrics.conEnd > r.metrics.conStart);
  const segs = reps.map((r) => an.vel.slice(r.metrics.conStart, r.metrics.conEnd + 1));
  ctx.fillStyle = '#f6f8fd'; rr(ctx, x, y, w, h, 16); ctx.fill();
  ctx.fillStyle = MUTED; ctx.font = `700 17px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText('VITESSE DE MONTÉE', x + 20, y + 34);
  if (!segs.length) return;
  const maxLen = Math.max(...segs.map((s) => s.length));
  const mx = Math.max(0.2, ...segs.flat()) * 1.12;
  const px = x + 46, pw = w - 66, py = y + 56, ph = h - 100;
  ctx.strokeStyle = LINE; ctx.lineWidth = 1.5; ctx.fillStyle = MUTED; ctx.font = `600 14px ${FONT}`; ctx.textAlign = 'right';
  for (const v of [0, mx / 2, mx]) { const yy = py + ph - (v / mx) * ph; ctx.beginPath(); ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy); ctx.stroke(); ctx.fillText(v.toFixed(1), px - 8, yy + 5); }
  segs.forEach((sg, k) => {
    const last = k === segs.length - 1 && segs.length > 1;
    ctx.strokeStyle = last ? ORANGE : BLUE; ctx.globalAlpha = segs.length === 1 || last ? 1 : 0.35 + 0.55 * (k / (segs.length - 1));
    ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    sg.forEach((v, j) => { const xx = px + (j / Math.max(1, maxLen - 1)) * pw, yy = py + ph - (Math.max(0, v) / mx) * ph; if (j) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); });
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left'; ctx.font = `600 15px ${FONT}`;
  ctx.fillStyle = BLUE; ctx.fillRect(x + 20, y + h - 30, 16, 6); ctx.fillStyle = MUTED; ctx.fillText('reps (de clair à foncé)', x + 42, y + h - 22);
  if (segs.length > 1) { ctx.fillStyle = ORANGE; ctx.fillRect(x + 230, y + h - 30, 16, 6); ctx.fillStyle = MUTED; ctx.fillText('dernière', x + 252, y + h - 22); }
  ctx.textAlign = 'right'; ctx.fillText(`m/s · ${((maxLen - 1) / an.fps).toFixed(1)} s`, x + w - 20, y + 34);
  ctx.textAlign = 'left';
}

function twoBoxes(ctx, y, strengths, fix) {
  const gap = 30, w = (PW - 2 * M - gap) / 2, h = 230;
  // points forts
  ctx.fillStyle = '#eef3ff'; rr(ctx, M, y, w, h, 18); ctx.fill();
  ctx.fillStyle = INK; ctx.font = `30px ${TITLE}`; ctx.fillText('2 POINTS FORTS', M + 26, y + 50);
  let yy = y + 100;
  strengths.slice(0, 2).forEach((s) => {
    ctx.fillStyle = BLUE; ctx.font = `700 26px ${FONT}`; ctx.fillText('✓', M + 26, yy);
    ctx.fillStyle = INK; ctx.font = `700 21px ${FONT}`;
    yy += textBlock(ctx, s.title, M + 62, yy, w - 90, 27, 1);
    ctx.font = `500 19px ${FONT}`; ctx.fillStyle = '#334';
    yy += textBlock(ctx, s.text, M + 62, yy, w - 90, 25, 2) + 16;
  });
  // correction
  const x2 = M + w + gap;
  ctx.fillStyle = '#fff4ec'; rr(ctx, x2, y, w, h, 18); ctx.fill();
  ctx.fillStyle = ORANGE; rr(ctx, x2, y, 10, h, 5); ctx.fill();
  ctx.fillStyle = INK; ctx.font = `30px ${TITLE}`; ctx.fillText('LA CORRECTION N°1', x2 + 30, y + 50);
  ctx.font = `700 23px ${FONT}`; ctx.fillStyle = fix.color || INK;
  let y2 = y + 98;
  y2 += textBlock(ctx, fix.title, x2 + 30, y2, w - 60, 29, 2) + 6;
  ctx.font = `500 20px ${FONT}`; ctx.fillStyle = '#334';
  textBlock(ctx, fix.text, x2 + 30, y2, w - 60, 27, 4);
  return y + h;
}

function drills(ctx, y, list) {
  sectionTitle(ctx, '3 exercices pour la semaine', M, y);
  const gap = 24, w = (PW - 2 * M - 2 * gap) / 3, h = 186, top = y + 26;
  list.slice(0, 3).forEach((d, k) => {
    const x = M + k * (w + gap);
    ctx.strokeStyle = LINE; ctx.lineWidth = 2; rr(ctx, x, top, w, h, 16); ctx.stroke();
    ctx.fillStyle = BLUE; ctx.font = `46px ${TITLE}`; ctx.fillText(String(k + 1).padStart(2, '0'), x + 22, top + 62);
    ctx.fillStyle = MUTED; ctx.font = `700 16px ${FONT}`;
    textBlock(ctx, (d.why || '').toUpperCase(), x + 90, top + 44, w - 110, 20, 2);
    ctx.fillStyle = INK; ctx.font = `600 21px ${FONT}`;
    textBlock(ctx, d.dose, x + 22, top + 104, w - 44, 27, 3);
  });
  return top + h;
}

function footer(ctx, note) {
  ctx.fillStyle = NAVY; ctx.fillRect(0, PH - 78, PW, 78);
  ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.8; ctx.font = `500 17px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText(note, M, PH - 32);
  ctx.globalAlpha = 1; ctx.textAlign = 'right'; ctx.font = `34px ${TITLE}`;
  ctx.fillText('BEN&FIT', PW - M, PH - 26);
  ctx.textAlign = 'left';
}

function dateFr(ts) {
  return new Date(ts).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

// ---------------------------------------------------------------- page « muscu / haltéro »
async function liftPage(ctx, an, data, video, athlete) {
  const mv = MOVEMENTS[an.movement];
  const s = an.summary;
  const reps = an.reps;
  const n = reps.length;
  header(ctx, an, athlete, `${mv.name}${an.load ? ' · ' + an.load + ' kg' : ''} · ${n} rep${n > 1 ? 's' : ''} · ${dateFr(an.createdAt)}`, String(s.avgScore), 'SCORE /100');

  // 3 images de la rep qui a le plus besoin de correction
  const worst = reps.slice().sort((a, b) => a.score - b.score)[0];
  let y = 330;
  sectionTitle(ctx, `La rep ${worst.index} en 3 images`, M, y);
  y += 26;
  const m = worst.metrics || {};
  const idxs = [m.bottomIdx ?? worst.start, m.peakIdx ?? worst.peak, m.topIdx ?? worst.peak];
  const imgs = await stills(video, data, an, idxs);
  const stillH = 390;
  if (imgs.length) drawStills(ctx, imgs, mv.keyLabels || ['Départ', 'Vitesse max', 'Fin'], y, stillH);
  else { ctx.fillStyle = '#f6f8fd'; rr(ctx, M, y, PW - 2 * M, stillH, 18); ctx.fill(); }
  y += stillH + 62;

  // tableau des reps + graphique de vitesse
  sectionTitle(ctx, 'Les chiffres de chaque rep', M, y);
  y += 50;
  const tw = 700;
  const scoreCol = (v) => ({ t: String(v), color: v >= 88 ? BLUE : v >= 75 ? ORANGE : RED });
  const rows = reps.slice(0, 8).map((r) => [
    `Rep ${r.index}`, scoreCol(r.score), f2(r.metrics?.peakVel ?? r.peakVel), f2(r.metrics?.meanVel), f0(r.metrics?.rom), Number.isFinite(r.metrics?.tCon) ? r.metrics.tCon.toFixed(2) : '–',
  ]);
  const loss = reps.length > 1 ? reps[reps.length - 1].metrics?.meanLoss : NaN;
  const tEnd = table(ctx, M, y, tw, [
    { t: 'Rep', w: 0.15 }, { t: 'Score', w: 0.14 }, { t: 'V. max m/s', w: 0.2 }, { t: 'V. moy. m/s', w: 0.2 }, { t: 'Course cm', w: 0.17 }, { t: 'Montée s', w: 0.14 },
  ], rows, Number.isFinite(loss) ? { t: `Perte de vitesse moyenne 1re → dernière rep : ${Math.round(loss) === 0 ? '' : loss > 0 ? '−' : '+'}${Math.abs(Math.round(loss))} %`, color: loss > 20 ? RED : loss > 10 ? ORANGE : INK } : null);
  if (an.vel) velOverlay(ctx, M + tw + 30, y - 30, PW - 2 * M - tw - 30, Math.max(280, tEnd - y + 30), an);
  y = Math.max(tEnd, y - 30 + 280) + 30;

  // points forts / correction
  const okRows = s.rows.filter((r) => r.worst === 'ok');
  const def = (id) => checksFor(an.movement, an.view).find((c) => c.id === id);
  const avg = (vals) => { const v = vals.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
  const strengths = okRows.slice(0, 2).map((r) => ({ title: r.label, text: `${def(r.id).fmt(avg(r.values))} en moyenne · cible ${r.target}` }));
  if (strengths.length < 2 && n > 1) {
    const vd = reps[n - 1].velDrop;
    strengths.push({ title: 'Vitesse tenue sur la série', text: `${vd > 0 ? '−' : '+'}${Math.abs(Math.round(vd))} % entre la 1re et la dernière rep` });
  }
  if (strengths.length < 2) strengths.push({ title: 'Série complète', text: `${n} rep${n > 1 ? 's' : ''} analysée${n > 1 ? 's' : ''} du début à la fin` });
  const ranked = s.rows.filter((r) => r.worst === 'fix' || r.worst === 'warn')
    .sort((a, b) => b.statuses.filter((x) => x === 'fix').length * 3 + b.statuses.filter((x) => x === 'warn').length - (a.statuses.filter((x) => x === 'fix').length * 3 + a.statuses.filter((x) => x === 'warn').length));
  const main = ranked[0];
  const fix = main
    ? { title: `${main.label} — ${main.conclusion.split(' · ')[0]}`, text: def(main.id).drill || def(main.id).cueFix, color: main.worst === 'fix' ? RED : ORANGE }
    : { title: 'Rien à corriger en priorité', text: 'Tous les critères sont dans la cible. Prochaine étape : monter la charge en gardant la même vitesse de barre.', color: BLUE };
  y = twoBoxes(ctx, y, strengths, fix);
  y = Math.max(y + 60, PH - 78 - 36 - 186 - 26);

  // exercices
  const list = ranked.slice(0, 3).map((r) => ({ why: r.label, dose: DOSE[r.id] || def(r.id).drill }));
  for (const d of DEFAULT_DRILLS[an.movement] || []) {
    if (list.length >= 3) break;
    const [dose, why] = d.split('|');
    list.push({ dose, why });
  }
  drills(ctx, y, list);
  footer(ctx, `Analyse vidéo 2D de profil · valeurs indicatives · ${an.plate ? 'barre suivie au disque' : 'charge estimée par le squelette'}`);
}

// ---------------------------------------------------------------- page « sauts »
async function broadPage(ctx, an, data, video, athlete) {
  const s = an.summary, js = an.jumps.filter((j) => Number.isFinite(j.distance));
  header(ctx, an, athlete, `Broad jump · ${js.length} saut${js.length > 1 ? 's' : ''} · ${dateFr(an.createdAt)}`, String(Math.round(s.best * 100)), 'MEILLEUR SAUT CM');
  const best = js.reduce((a, b) => (b.distance > a.distance ? b : a), js[0]);
  let y = 330;
  sectionTitle(ctx, `Le saut ${best.index} en 3 images`, M, y);
  y += 26;
  const imgs = await stills(video, data, an, [best.gLow ?? best.g0 - 8, best.g0, (best.gLand ?? best.g1) + 2]);
  const stillH = 390;
  if (imgs.length) drawStills(ctx, imgs, MOVEMENTS.broad.keyLabels, y, stillH);
  y += stillH + 62;
  sectionTitle(ctx, 'Les chiffres de chaque saut', M, y);
  y += 50;
  const tw = 700;
  const rows = js.slice(0, 8).map((j) => [
    `Saut ${j.index}`, { t: String(Math.round(j.distance * 100)), color: j === best ? ORANGE : INK }, String(Math.round(j.flight * 1000)), Number.isFinite(j.angle) ? Math.round(j.angle) + '°' : '–', f0(j.depth * 100), Number.isFinite(j.ttt) ? j.ttt.toFixed(2) : '–',
  ]);
  const tEnd = table(ctx, M, y, tw, [
    { t: 'Saut', w: 0.16 }, { t: 'Distance cm', w: 0.2 }, { t: 'Vol ms', w: 0.15 }, { t: 'Envol', w: 0.14 }, { t: 'Élan cm', w: 0.17 }, { t: 'Décoll. s', w: 0.18 },
  ], rows, { t: an.heightM ? `Règle : taille ${Math.round(an.heightM * 100)} cm · filmé de profil` : 'Taille non indiquée : distance indicative', color: MUTED });
  barChart(ctx, M + tw + 30, y - 30, PW - 2 * M - tw - 30, Math.max(280, tEnd - y + 30),
    [{ name: 'distance', color: BLUE, values: js.slice(0, 8).map((j) => j.distance * 100) }], js.slice(0, 8).map((j) => `S${j.index}`), 'Distance des sauts', 'cm');
  y = Math.max(tEnd, y - 30 + 280) + 30;
  const strengths = [{ title: `Meilleur saut : ${Math.round(s.best * 100)} cm`, text: `moyenne ${Math.round(s.avg * 100)} cm sur ${js.length} saut${js.length > 1 ? 's' : ''}` }];
  const ang = js.map((j) => j.angle).filter(Number.isFinite);
  const am = ang.length ? ang.reduce((a, b) => a + b, 0) / ang.length : NaN;
  if (js.length > 2 && s.cv <= 4) strengths.push({ title: 'Sauts réguliers', text: `écart de ${s.cv.toFixed(1)} % d'un saut à l'autre` });
  else if (Number.isFinite(am)) strengths.push({ title: `Angle d’envol : ${Math.round(am)}°`, text: '35 à 45° est la zone la plus efficace' });
  let fix;
  if (Number.isFinite(am) && am < 25) fix = { title: `Envol trop bas (${Math.round(am)}°)`, text: 'Pousse plus vers le haut au décollage : lance les bras vers l’avant-haut et vise un point devant, au-dessus de l’horizon.', color: ORANGE };
  else if (Number.isFinite(am) && am > 50) fix = { title: `Envol trop haut (${Math.round(am)}°)`, text: 'Vise plus loin, moins haut : penche-toi davantage vers l’avant avant de pousser.', color: ORANGE };
  else if (js.length > 2 && s.cv > 8) fix = { title: 'Sauts irréguliers', text: 'Même élan à chaque saut : même balancier de bras, même profondeur, réception tenue 1 s.', color: ORANGE };
  else fix = { title: 'Prochain objectif : +5 cm', text: 'Garde la même technique et refais le test dans 4 semaines, échauffé pareil.', color: BLUE };
  y = twoBoxes(ctx, y, strengths, fix);
  y = Math.max(y + 60, PH - 78 - 36 - 186 - 26);
  drills(ctx, y, DEFAULT_DRILLS.broad.map((d) => { const [dose, why] = d.split('|'); return { dose, why }; }));
  footer(ctx, 'Distance : pointe des pieds au départ → talon à la réception · analyse vidéo 2D · valeurs indicatives');
}

async function jumpPage(ctx, an, data, video, athlete) {
  if (an.broad) return broadPage(ctx, an, data, video, athlete);
  const s = an.summary, js = an.jumps;
  header(ctx, an, athlete, `Counter jump · ${js.length} saut${js.length > 1 ? 's' : ''} · ${dateFr(an.createdAt)}`, (s.best * 100).toFixed(1), 'MEILLEUR SAUT CM');
  const best = js.reduce((a, b) => (b.height > a.height ? b : a), js[0]);
  let y = 330;
  sectionTitle(ctx, `Le saut ${best.index} en 3 images`, M, y);
  y += 26;
  const imgs = await stills(video, data, an, [best.gLow ?? best.g0 - 8, best.g0, best.gTop ?? Math.round((best.g0 + best.g1) / 2)]);
  const stillH = 390;
  if (imgs.length) drawStills(ctx, imgs, MOVEMENTS.cmj.keyLabels, y, stillH);
  y += stillH + 62;
  sectionTitle(ctx, 'Les chiffres de chaque saut', M, y);
  y += 50;
  const tw = 700;
  const rows = js.slice(0, 8).map((j) => [
    `Saut ${j.index}`, { t: (j.height * 100).toFixed(1), color: j === best ? ORANGE : INK }, String(Math.round(j.flight * 1000)), f0(j.depth * 100), Number.isFinite(j.ttt) ? j.ttt.toFixed(2) : '–', f2(j.rsi),
  ]);
  const tEnd = table(ctx, M, y, tw, [
    { t: 'Saut', w: 0.16 }, { t: 'Hauteur cm', w: 0.18 }, { t: 'Vol ms', w: 0.15 }, { t: 'Profond. cm', w: 0.19 }, { t: 'Décoll. s', w: 0.16 }, { t: 'RSI mod.', w: 0.16 },
  ], rows, { t: `Précision estimée : ±${Math.max(0.5, Math.round(s.precision * 1000) / 10)} cm · ${Math.round(an.sampleRate || 0)} images/s réelles`, color: MUTED });
  barChart(ctx, M + tw + 30, y - 30, PW - 2 * M - tw - 30, Math.max(280, tEnd - y + 30),
    [{ name: 'hauteur', color: BLUE, values: js.slice(0, 8).map((j) => j.height * 100) }], js.slice(0, 8).map((j) => `S${j.index}`), 'Hauteur des sauts', 'cm');
  y = Math.max(tEnd, y - 30 + 280) + 30;
  const strengths = [{ title: `Meilleur saut : ${(s.best * 100).toFixed(1)} cm`, text: `moyenne ${(s.avg * 100).toFixed(1)} cm sur ${js.length} saut${js.length > 1 ? 's' : ''}` }];
  if (js.length > 2 && s.cv <= 8) strengths.push({ title: 'Sauts réguliers', text: `écart de ${s.cv.toFixed(1)} % d'un saut à l'autre` });
  else { const r = Math.max(...js.map((j) => j.rsi).filter(Number.isFinite)); if (Number.isFinite(r)) strengths.push({ title: `RSI modifié : ${r.toFixed(2)}`, text: 'hauteur ÷ temps jusqu’au décollage (explosivité)' }); }
  const ttt = js.map((j) => j.ttt).filter(Number.isFinite);
  const avgTtt = ttt.length ? ttt.reduce((a, b) => a + b, 0) / ttt.length : NaN;
  let fix;
  if (js.length > 2 && s.drop > 10) fix = { title: `Fatigue : dernier saut ${Math.round(s.drop)} % sous le meilleur`, text: 'Récupère 60 à 90 s entre les sauts quand tu testes ta détente : on mesure la qualité, pas l’endurance.', color: ORANGE };
  else if (js.length > 2 && s.cv > 8) fix = { title: 'Sauts irréguliers', text: 'Même consigne à chaque saut : mains sur les hanches, descente rapide jusqu’à la même profondeur, puis saute le plus haut possible.', color: ORANGE };
  else if (avgTtt > 0.85) fix = { title: `Décollage lent (${avgTtt.toFixed(2)} s)`, text: 'Descends plus vite et enchaîne sans pause en bas : le contre-mouvement doit être un rebond, pas un squat.', color: ORANGE };
  else fix = { title: 'Prochain objectif : +1 à 2 cm', text: 'Garde la même consigne et refais le test dans 4 semaines, à la même heure et échauffé pareil.', color: BLUE };
  y = twoBoxes(ctx, y, strengths, fix);
  y = Math.max(y + 60, PH - 78 - 36 - 186 - 26);
  drills(ctx, y, DEFAULT_DRILLS.cmj.map((d) => { const [dose, why] = d.split('|'); return { dose, why }; }));
  footer(ctx, 'Hauteur calculée par le temps de vol (h = g·t²/8) · analyse vidéo 2D · valeurs indicatives');
}

/** Construit le PDF. Renvoie { blob, preview } (preview = canvas de la page). */
export async function buildReportPDF({ an, data, video, athlete }) {
  try { await Promise.all([document.fonts.load(`40px "Anton"`), document.fonts.load(`700 20px "Inter"`), document.fonts.load(`500 20px "Inter"`)]); } catch (e) {}
  const cv = document.createElement('canvas');
  cv.width = PW; cv.height = PH;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
  if (an.kind === 'jump') await jumpPage(ctx, an, data, video, athlete);
  else await liftPage(ctx, an, data, video, athlete);
  // eslint-disable-next-line no-undef
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  doc.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 595.28, 841.89);
  doc.setProperties({ title: `BEN&FIT · Check technique · ${athlete || ''}`, creator: 'BEN&FIT' });
  return { blob: doc.output('blob'), preview: cv };
}
