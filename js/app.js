import { MOVEMENTS, MOVEMENT_LIST, checksFor } from './movements.js';
import { analyze } from './analysis.js';
import { loadVideo, trackVideo, resample, seek, sampleRate, LiveSession } from './tracker.js';
import { drawFrame, exportVideo, C } from './render.js';
import { slim, saveAnalysis, listAnalyses, getAnalysis, deleteAnalysis, exportAll, importAll } from './store.js';
import { buildReportPDF } from './pdf.js';
import { MVT, hasLVP, lvPoints, lvProfile, lvSvg, zonesHtml } from './vbt.js';

const $ = (s) => document.querySelector(s);
const GRID_FPS = 30;
const state = {
  movement: localStorage.getItem('bf-move') || 'pushpress',
  video: null, url: null, data: null, an: null, abort: null, raf: 0, historyId: null, live: null,
};
if (!MOVEMENTS[state.movement]) state.movement = 'pushpress';
const mv = () => MOVEMENTS[state.movement];

// ---------- navigation ----------
const VIEWS = ['viewHome', 'viewTap', 'viewWork', 'viewResult', 'viewHistory', 'viewLive', 'viewAthletes', 'viewAthlete'];
function show(id) {
  for (const v of VIEWS) $('#' + v).hidden = v !== id;
  $('#btnHome').hidden = id === 'viewHome';
  $('#topbar').hidden = id === 'viewLive';
  window.scrollTo(0, 0);
}
$('#btnHome').onclick = goHome;
$('#btnNew').onclick = goHome;
function goHome() {
  stopPlayer();
  closeLive();
  if (state.abort) state.abort.abort();
  releaseWake();
  show('viewHome');
  renderHistory();
}

let wake = null;
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch (e) {} }
function releaseWake() { try { wake && wake.release(); } catch (e) {} wake = null; }

// ---------- accueil ----------
const TIPS = {
  lift: [
    '<b>De profil</b>, téléphone posé (pas à la main), à hauteur de hanches.',
    '<b>Corps entier + barre</b> visibles du début à la fin, pieds compris.',
    'Bonne lumière, <b>une seule personne</b> dans le cadre.',
    '10 à 30 s, 1 à 6 reps d’un seul mouvement.',
  ],
  oly: [
    '<b>De profil</b>, téléphone posé, à 3–4 m, à hauteur de barre au sol.',
    'Le <b>disque côté caméra</b> doit rester visible tout le mouvement : tu le toucheras au début.',
    'Corps entier dans le cadre, barre au-dessus de la tête comprise.',
    'Une rep par vidéo, ou plusieurs avec la barre reposée au sol entre chaque.',
  ],
  broad: [
    '<b>De profil, plan large</b> : téléphone posé à 4–5 m, perpendiculaire au saut.',
    'Le <b>départ et la réception</b> doivent être dans le cadre, pieds visibles.',
    'Indique la <b>taille</b> de l’athlète : c’est la règle qui sert à mesurer la distance.',
    'Atterris et <b>tiens la réception 1 s</b> sans reculer.',
  ],
  jump: [
    '<b>De profil</b>, téléphone posé <b>au sol ou à hauteur des chevilles</b>.',
    '<b>Pieds bien visibles</b> : la hauteur se calcule au décollage et à l’atterrissage.',
    'Mains sur les hanches, atterris jambes tendues puis amortis.',
    'Pour la précision : <b>importe une vidéo en ralenti</b> (120 ou 240 i/s) et indique-le.',
  ],
};
function renderGroups() {
  const sel = $('#moveSelect');
  if (!sel.options.length) {
    const groups = [...new Set(MOVEMENT_LIST.map((m) => m.group))];
    for (const g of groups) {
      const og = document.createElement('optgroup');
      og.label = g;
      for (const m of MOVEMENT_LIST.filter((x) => x.group === g)) {
        const o = document.createElement('option');
        o.value = m.id; o.textContent = m.name;
        og.appendChild(o);
      }
      sel.appendChild(og);
    }
    sel.onchange = () => { state.movement = sel.value; localStorage.setItem('bf-move', sel.value); renderGroups(); };
  }
  sel.value = state.movement;
  const m = mv();
  const k = m.kind === 'jump' ? (m.broad ? 'broad' : 'jump') : m.oly ? 'oly' : 'lift';
  $('#moveHint').textContent = `À filmer ${m.view || 'de profil'}.` + (m.kind !== 'jump' ? ' De face, l’app mesure aussi la barre de niveau, les coudes et les genoux.' : '') + (m.hang ? ' Départ barre au-dessus des genoux.' : '') + (m.broad ? ' Indique la taille de l’athlète : elle sert de règle pour la distance.' : '');
  $('#tipsList').innerHTML = TIPS[k].map((t) => `<li>${t}</li>`).join('');
  $('#loadField').hidden = m.kind === 'jump';
}

const pref = (id, key, dflt) => {
  const el = $(id);
  const v = localStorage.getItem(key);
  if (el.type === 'checkbox') { el.checked = v == null ? dflt : v === '1'; el.onchange = () => localStorage.setItem(key, el.checked ? '1' : '0'); }
  else { el.value = v ?? dflt; el.onchange = () => localStorage.setItem(key, el.value); }
};
pref('#lite', 'bf-lite', false);
pref('#beep', 'bf-beep', true);
pref('#plateDiam', 'bf-plate', '45');
pref('#athlete', 'bf-athlete', '');
pref('#camView', 'bf-view', 'auto');
pref('#vlThr', 'bf-vl', '20');
pref('#height', 'bf-height', '');
const plateDiam = () => Math.max(0.1, (parseFloat($('#plateDiam').value) || 45) / 100);
const heightM = () => { const v = parseFloat($('#height').value); return v >= 120 && v <= 230 ? v / 100 : null; };
const loadKg = () => { const v = parseFloat($('#load').value); return Number.isFinite(v) ? v : null; };

$('#fileLib').onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (f) runImport(f);
};
$('#btnLive').onclick = openLive;

async function renderHistory() {
  const box = $('#history');
  let items = [];
  try { items = await listAnalyses(); } catch (e) {}
  if (!items.length) { box.innerHTML = '<p class="muted">Tes analyses apparaîtront ici.</p>'; return; }
  box.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'hitem';
    const d = new Date(it.createdAt);
    const isJump = it.kind === 'jump';
    const n = isJump ? (it.jumps || []).length : it.reps.length;
    const sc = isJump ? (it.summary.best ? `${(it.summary.best * 100).toFixed(0)}<small style="font-size:13px"> cm</small>` : '–') : (it.summary.avgScore || '–');
    b.innerHTML = `${it.thumb ? `<img src="${it.thumb}" alt="">` : '<img alt="">'}
      <div><div class="t">${MOVEMENTS[it.movement]?.name || it.movement}${it.load ? ' · ' + it.load + ' kg' : ''}</div>
      <div class="s">${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${n} ${isJump ? 'saut' : 'rep'}${n > 1 ? 's' : ''}</div></div>
      <div class="sc">${sc}</div>`;
    b.onclick = () => openHistory(it.id);
    box.appendChild(b);
  }
}
async function openHistory(id) {
  const rec = await getAnalysis(id);
  if (!rec) return;
  state.historyId = id;
  renderReport($('#report2'), rec);
  show('viewHistory');
}
$('#btnDelete').onclick = async () => {
  if (!state.historyId || !confirm('Supprimer cette analyse ?')) return;
  await deleteAnalysis(state.historyId);
  goHome();
};

// ---------- suivi des athlètes ----------
const normName = (s) => (s || '').trim().toLowerCase();
const dateShort = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
$('#btnAthletes').onclick = openAthletes;
async function openAthletes() {
  let recs = [];
  try { recs = await listAnalyses(); } catch (e) {}
  const groups = new Map();
  for (const r of recs) {
    const k = normName(r.athlete) || '—';
    if (!groups.has(k)) groups.set(k, { name: r.athlete || 'Sans nom', recs: [] });
    groups.get(k).recs.push(r);
  }
  const box = $('#athleteList');
  box.innerHTML = groups.size ? '' : '<p class="muted">Aucune analyse pour l’instant. Indique le nom de l’athlète sur l’accueil avant d’analyser.</p>';
  [...groups.values()].sort((a, b) => b.recs[0].createdAt - a.recs[0].createdAt).forEach((g) => {
    const b = document.createElement('button');
    b.className = 'hitem';
    const mvs = [...new Set(g.recs.map((r) => MOVEMENTS[r.movement]?.name || r.movement))];
    b.innerHTML = `<div style="width:52px;height:52px;border-radius:50%;background:var(--navy);color:#fff;display:grid;place-items:center;font-family:var(--title);font-size:24px">${esc((g.name[0] || '?').toUpperCase())}</div>
      <div><div class="t">${esc(g.name)}</div><div class="s">${g.recs.length} analyse${g.recs.length > 1 ? 's' : ''} · ${esc(mvs.slice(0, 3).join(', '))}${mvs.length > 3 ? '…' : ''}</div></div>
      <div class="sc" style="font-size:14px;font-family:var(--font);font-weight:700">${dateShort(g.recs[0].createdAt)}</div>`;
    b.onclick = () => openAthlete(g.name, g.recs);
    box.appendChild(b);
  });
  show('viewAthletes');
}

function lineSvg(pts, unit) {
  if (pts.length < 2) return '';
  const Wd = 640, Hd = 170, l = 44, r = 14, t = 14, bm = 28;
  const ys = pts.map((p) => p.y);
  const mn = Math.min(...ys) * 0.95, mx = Math.max(...ys) * 1.05 || 1;
  const X = (k) => l + (k / (pts.length - 1)) * (Wd - l - r);
  const Y = (v) => t + (1 - (v - mn) / (mx - mn || 1)) * (Hd - t - bm);
  let out = `<svg viewBox="0 0 ${Wd} ${Hd}" class="chart">`;
  for (const v of [mn, (mn + mx) / 2, mx]) out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7f2"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${unit === 'm/s' ? v.toFixed(2) : Math.round(v)}</text>`;
  out += `<path d="${pts.map((p, k) => `${k ? 'L' : 'M'}${X(k)},${Y(p.y)}`).join(' ')}" fill="none" stroke="#2E6BFF" stroke-width="3" stroke-linejoin="round"/>`;
  pts.forEach((p, k) => { out += `<circle cx="${X(k)}" cy="${Y(p.y)}" r="5" fill="#0A206B"/>`; if (k === 0 || k === pts.length - 1 || pts.length <= 6) out += `<text x="${X(k)}" y="${Hd - 8}" text-anchor="middle" class="ax">${dateShort(p.t)}</text>`; });
  return out + '</svg>';
}

function openAthlete(name, recs) {
  const byMv = new Map();
  for (const r of recs) { if (!byMv.has(r.movement)) byMv.set(r.movement, []); byMv.get(r.movement).push(r); }
  let html = `<div class="rep-head"><h1>${esc(name)}</h1><div class="meta">${recs.length} analyse${recs.length > 1 ? 's' : ''} · depuis le ${new Date(recs[recs.length - 1].createdAt).toLocaleDateString('fr-FR')}</div></div><section class="card">`;
  for (const [mvId, rs] of byMv) {
    const m = MOVEMENTS[mvId];
    if (!m) continue;
    const asc = rs.slice().sort((a, b) => a.createdAt - b.createdAt);
    html += `<div class="ath-mv"><h3>${esc(m.name)}</h3>`;
    if (m.kind === 'jump') {
      const pts = asc.filter((r) => r.summary && Number.isFinite(r.summary.best)).map((r) => ({ t: r.createdAt, y: r.summary.best * 100 }));
      if (pts.length) {
        const d = pts[pts.length - 1].y - pts[0].y;
        html += `<p class="trend">Meilleur ${m.broad ? 'saut' : 'saut'} : <b>${pts[pts.length - 1].y.toFixed(m.broad ? 0 : 1)} cm</b>${pts.length > 1 ? ` · depuis le début : <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d.toFixed(m.broad ? 0 : 1)} cm</b>` : ''}</p>`;
        html += lineSvg(pts, 'cm');
      }
    } else {
      // vitesse à charge égale : première et dernière fois à la même charge
      const byLoad = new Map();
      for (const r of asc) {
        const v = Math.max(...(r.reps || []).map((x) => x.metrics?.meanVel).filter(Number.isFinite));
        if (!(r.load > 0) || !Number.isFinite(v)) continue;
        if (!byLoad.has(r.load)) byLoad.set(r.load, []);
        byLoad.get(r.load).push({ t: r.createdAt, v });
      }
      const same = [...byLoad.entries()].filter(([, a]) => a.length > 1).sort((a, b) => b[0] - a[0]);
      for (const [load, a] of same.slice(0, 2)) {
        const d = a[a.length - 1].v - a[0].v;
        html += `<p class="trend">À ${load} kg : <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d.toFixed(2)} m/s</b> (${a[0].v.toFixed(2)} → ${a[a.length - 1].v.toFixed(2)} m/s, ${dateShort(a[0].t)} → ${dateShort(a[a.length - 1].t)})</p>`;
      }
      if (hasLVP(mvId)) {
        const pts = lvPoints(recs, name, mvId);
        const prof = lvProfile(pts, mvId);
        if (prof && Number.isFinite(prof.e1rm)) html += `<p class="trend">1RM estimé : <b>${Math.round(prof.e1rm)} kg</b> ${prof.reliable ? '' : '(approximatif)'}</p>`;
        if (pts.length) html += lvSvg(pts, prof);
      }
      const sc = asc.filter((r) => r.summary && r.summary.avgScore).map((r) => ({ t: r.createdAt, y: r.summary.avgScore }));
      if (sc.length > 1) html += `<p class="clbl">Score technique /100</p>` + lineSvg(sc, '');
    }
    html += `<div class="tbl-wrap"><table class="tbl measures compact"><thead><tr><th>Date</th><th>${m.kind === 'jump' ? 'Meilleur' : 'Charge'}</th><th>${m.kind === 'jump' ? 'Sauts' : 'V. moy. max'}</th><th>${m.kind === 'jump' ? '' : 'Score'}</th></tr></thead><tbody>`;
    for (const r of rs) {
      const v = Math.max(...(r.reps || []).map((x) => x.metrics?.meanVel).filter(Number.isFinite));
      html += m.kind === 'jump'
        ? `<tr class="linkrow" data-id="${r.id}"><td>${dateShort(r.createdAt)}</td><td class="v">${r.summary?.best ? (r.summary.best * 100).toFixed(m.broad ? 0 : 1) + ' cm' : '–'}</td><td class="v">${(r.jumps || []).length}</td><td>›</td></tr>`
        : `<tr class="linkrow" data-id="${r.id}"><td>${dateShort(r.createdAt)}</td><td class="v">${r.load ? r.load + ' kg' : '–'}</td><td class="v">${Number.isFinite(v) ? v.toFixed(2) + ' m/s' : '–'}</td><td class="v">${r.summary?.avgScore ?? '–'} ›</td></tr>`;
    }
    html += `</tbody></table></div></div>`;
  }
  html += `</section>`;
  const el = $('#athleteDetail');
  el.innerHTML = html;
  el.querySelectorAll('.linkrow').forEach((tr) => { tr.onclick = () => openHistory(tr.dataset.id); });
  show('viewAthlete');
}

$('#btnBackup').onclick = async () => {
  try {
    const blob = await exportAll();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `BENFIT-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    $('#backupTxt').textContent = 'Sauvegarde téléchargée. Garde ce fichier (Drive, mail…).';
  } catch (e) { $('#backupTxt').textContent = 'Sauvegarde impossible : ' + e.message; }
};
$('#fileRestore').onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { const n = await importAll(f); $('#backupTxt').textContent = `${n} analyse${n > 1 ? 's' : ''} restaurée${n > 1 ? 's' : ''}.`; openAthletes(); }
  catch (err) { $('#backupTxt').textContent = 'Restauration impossible : ' + err.message; }
};

// ---------- réglage du disque sur la 1re image (import) ----------
function askPlate(video, W, H, t0 = 0) {
  return new Promise(async (resolve) => {
    await seek(video, t0);
    const cv = $('#tapCanvas');
    const s = Math.min(1, 1080 / Math.max(W, H));
    cv.width = Math.round(W * s); cv.height = Math.round(H * s);
    const ctx = cv.getContext('2d');
    let center = null, r = 0;
    const paint = () => {
      ctx.drawImage(video, 0, 0, cv.width, cv.height);
      const u = Math.min(cv.width, cv.height) / 100;
      if (center) {
        ctx.strokeStyle = C.orange; ctx.fillStyle = C.orange; ctx.lineWidth = u * 0.6;
        if (r) { ctx.beginPath(); ctx.arc(center.x * s, center.y * s, r * s, 0, Math.PI * 2); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(center.x * s, center.y * s, u * 1.2, 0, Math.PI * 2); ctx.fill();
      }
      $('#tapHint').textContent = 'Le disque sert de règle : la trajectoire, la hauteur et la vitesse de barre sont bien plus précises.';
      $('#btnTapSkip').textContent = 'Passer : suivre la barre par les poignets';
      $('#tapMsg').innerHTML = !center ? '1/2 · Touche le <b>centre</b> du disque' : !r ? '2/2 · Touche le <b>bord</b> du disque' : `Disque réglé (Ø ${Math.round(plateDiam() * 100)} cm). Valide ou recommence.`;
      $('#btnTapOk').disabled = !(center && r);
    };
    cv.onpointerdown = (e) => {
      const rect = cv.getBoundingClientRect();
      const k = Math.min(rect.width / cv.width, rect.height / cv.height);
      const ox = (rect.width - cv.width * k) / 2, oy = (rect.height - cv.height * k) / 2;
      const p = { x: (e.clientX - rect.left - ox) / k / s, y: (e.clientY - rect.top - oy) / k / s };
      if (!center || r) { center = p; r = 0; }
      else { r = Math.hypot(p.x - center.x, p.y - center.y); if (r < 6) r = 0; }
      paint();
    };
    $('#btnTapReset').onclick = () => { center = null; r = 0; paint(); };
    $('#btnTapOk').onclick = () => resolve({ cx: center.x, cy: center.y, r });
    $('#btnTapSkip').onclick = () => resolve(null);
    show('viewTap');
    paint();
  });
}

// ---------- choix de l'athlète (quand il y a du monde dans le cadre) ----------
function askAthlete(video, W, H) {
  // un seul écran : couper la vidéo + (si besoin) toucher l'athlète
  return new Promise(async (resolve) => {
    const D = video.duration;
    let t0 = 0, t1 = D, pt = null, showT = 0;
    const cv = $('#tapCanvas');
    const s = Math.min(1, 1080 / Math.max(W, H));
    cv.width = Math.round(W * s); cv.height = Math.round(H * s);
    const ctx = cv.getContext('2d');
    const fmtT = (t) => t.toFixed(1).replace('.', ',') + ' s';
    const paint = () => {
      ctx.drawImage(video, 0, 0, cv.width, cv.height);
      const u = Math.min(cv.width, cv.height) / 100;
      if (pt) {
        const S = Math.min(W, H) * 0.9 * s;
        ctx.strokeStyle = C.orange; ctx.lineWidth = u * 0.6; ctx.setLineDash([u * 2, u * 1.5]);
        ctx.strokeRect(pt.x * s - S / 2, pt.y * s - S / 2, S, S); ctx.setLineDash([]);
        ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(pt.x * s, pt.y * s, u * 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `700 ${u * 3.2}px Inter, sans-serif`; ctx.textAlign = 'center';
        ctx.fillText('athlète', pt.x * s, pt.y * s - u * 3.5);
      }
      $('#tapMsg').innerHTML = pt ? 'Athlète choisi ✓ Ajuste le début / la fin si besoin, puis continue.' : 'Du monde dans le cadre ? <b>Touche l’athlète</b>. Sinon, continue.';
      $('#trimStartTxt').textContent = fmtT(t0); $('#trimEndTxt').textContent = fmtT(t1);
      $('#trimInfo').textContent = `Analyse de ${fmtT(t1 - t0)} sur ${fmtT(D)}. Coupe les moments où tu poses le téléphone ou repars : moins de fausses reps.`;
    };
    const showAt = async (t) => { showT = t; await seek(video, Math.min(D - 0.03, t)); if (showT === t) paint(); };
    $('#trimBox').hidden = false;
    $('#trimStart').value = 0; $('#trimEnd').value = 1000;
    $('#trimStart').oninput = (e) => { t0 = Math.min((e.target.value / 1000) * D, t1 - 1); e.target.value = (t0 / D) * 1000; showAt(t0); };
    $('#trimEnd').oninput = (e) => { t1 = Math.max((e.target.value / 1000) * D, t0 + 1); e.target.value = (t1 / D) * 1000; showAt(t1); };
    cv.onpointerdown = (e) => {
      const rect = cv.getBoundingClientRect();
      const k = Math.min(rect.width / cv.width, rect.height / cv.height);
      const ox = (rect.width - cv.width * k) / 2, oy = (rect.height - cv.height * k) / 2;
      pt = { x: (e.clientX - rect.left - ox) / k / s, y: (e.clientY - rect.top - oy) / k / s };
      paint();
    };
    $('#tapHint').textContent = 'L’athlète touché est le seul suivi, même s’il y a du monde derrière.';
    $('#btnTapReset').textContent = 'Effacer l’athlète';
    $('#btnTapReset').onclick = () => { pt = null; paint(); };
    $('#btnTapOk').textContent = 'Continuer';
    $('#btnTapOk').disabled = false;
    $('#btnTapOk').onclick = async () => {
      $('#trimBox').hidden = true;
      $('#btnTapReset').textContent = 'Recommencer'; $('#btnTapOk').textContent = 'Valider';
      $('#btnTapSkip').hidden = false;
      await seek(video, t0);
      resolve({ athlete: pt, trim: t0 > 0.05 || t1 < D - 0.05 ? { t0, t1 } : null });
    };
    $('#btnTapSkip').hidden = true;
    show('viewTap');
    await showAt(0);
  });
}

// ---------- import ----------
async function runImport(file) {
  stopPlayer();
  const movement = state.movement;
  const m = MOVEMENTS[movement];
  show('viewWork');
  setWork(0, 'Chargement de la vidéo…');
  state.abort = new AbortController();
  try {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(file);
    const video = await loadVideo(state.url);
    if (video.duration > 120) throw new Error('Vidéo trop longue : garde moins de 2 minutes, un seul mouvement.');
    const W = video.videoWidth, H = video.videoHeight;
    const timeScale = parseFloat($('#slowmo').value) || 1;
    const { athlete, trim } = await askAthlete(video, W, H);
    const plate = m.usesPlate && $('#camView').value !== 'front' ? await askPlate(video, W, H, trim ? trim.t0 : 0) : null;
    show('viewWork');
    keepAwake();
    setWork(0, 'Chargement du moteur d’analyse…');
    const rate = 1;
    const target = m.kind === 'jump' ? 60 : m.oly ? 30 : 20;
    const res = await trackVideo(video, {
      rate, target, plate, athlete, trim,
      complexity: $('#lite').checked ? 0 : 1,
      signal: state.abort.signal,
      onProgress: (p) => setWork(p, 'Suivi du squelette' + (plate ? ' et du disque' : '') + '…'),
    });
    setWork(1, 'Calcul des reps…');
    const data = {
      frames: resample(res.poses, res.bars, res.duration, GRID_FPS), fps: GRID_FPS, timeScale,
      raw: res.poses, plate, plateDiam: plateDiam(), heightM: heightM(), view: $('#camView').value, trim, width: W, height: H, duration: res.duration,
      rate: sampleRate(res.poses) * timeScale,
    };
    await finish(video, data, movement);
  } catch (e) {
    if (e.message !== 'Analyse annulée') alert(e.message || String(e));
    goHome();
  } finally {
    state.abort = null;
    releaseWake();
  }
}
$('#btnCancel').onclick = () => { if (state.abort) state.abort.abort(); goHome(); };
function setWork(p, txt) {
  $('#workPct').textContent = Math.round(p * 100) + ' %';
  $('#workBar').style.width = p * 100 + '%';
  $('#workTxt').textContent = txt;
}

async function finish(video, data, movement) {
  const an = analyze(data, movement, { load: MOVEMENTS[movement].kind === 'jump' ? null : loadKg() });
  if (an.error) throw new Error(an.error);
  an.sampleRate = an.sampleRate || data.rate;
  an.athlete = ($('#athlete').value || '').trim() || null;
  if (data.rate && data.rate < 12 && an.summary && an.summary.warnings) {
    an.summary.warnings.unshift(`Seulement ${Math.round(data.rate)} images analysées par seconde : ton téléphone n'a pas suivi. Les reps et vitesses peuvent être fausses. Active le mode rapide dans les réglages, ou importe la vidéo.`);
  }
  Object.assign(state, { video, data, an });
  try { const rec = slim(an, await makeThumb(video, data, an)); await saveAnalysis(rec); an.savedId = rec.id; } catch (e) { console.warn(e); }
  openResult();
}

async function makeThumb(video, data, an) {
  const t = an.kind === 'jump' ? (an.jumps[0] ? an.jumps[0].g0 / data.fps : 0) : an.reps[0] ? an.reps[0].peak / data.fps : data.duration / 2;
  await seek(video, Math.min(data.duration - 0.05, Math.max(0, t)));
  const c = document.createElement('canvas');
  const s = 120 / Math.max(data.width, data.height);
  c.width = Math.round(data.width * s); c.height = Math.round(data.height * s);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

// ---------- LIVE ----------
let audio = null;
function beep(freq = 880) {
  if (!$('#beep').checked) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.25, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.18);
    o.start(); o.stop(audio.currentTime + 0.2);
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate(60); } catch (e) {}
}

const L = { tapStep: 0, center: null, plate: null, timer: 0, count: 0, raf: 0, recStart: 0, lastAn: null };

async function openLive() {
  if (!navigator.mediaDevices?.getUserMedia) { alert('La caméra n’est pas accessible ici. Ouvre l’app depuis son adresse https (ou depuis l’écran d’accueil).'); return; }
  const m = mv();
  Object.assign(L, { tapStep: 0, center: null, plate: null, count: 0, lastAn: null, alerted: 0 });
  $('#btnLiveWho').classList.remove('on');
  $('#liveMove').textContent = m.short;
  $('#liveCountLbl').textContent = m.kind === 'jump' ? 'sauts' : 'reps';
  $('#liveCount').textContent = '0';
  $('#liveStat').innerHTML = '';
  $('#liveState').textContent = 'Prêt · pose le téléphone';
  $('#liveState').classList.remove('rec');
  $('#btnRec').classList.remove('on');
  $('#btnLivePlate').hidden = !m.usesPlate;
  $('#btnLivePlate').classList.remove('on');
  show('viewLive');
  try {
    state.live = new LiveSession($('#liveVideo'), { complexity: $('#lite').checked ? 0 : 1 });
    await state.live.start('environment');
  } catch (e) {
    alert('Impossible d’ouvrir la caméra : ' + (e.message || e) + '\nAutorise l’accès à la caméra pour cette app.');
    goHome();
    return;
  }
  keepAwake();
  if (m.usesPlate) liveMsg('Touche ◎ puis le disque pour suivre la barre (recommandé)', 3500);
  drawLive();
}

function closeLive() {
  cancelAnimationFrame(L.raf);
  clearInterval(L.timer);
  if (state.live) { state.live.stopCamera(); state.live = null; }
}

let msgTimer = 0;
function liveMsg(txt, ms) {
  const el = $('#liveMsg');
  clearTimeout(msgTimer);
  if (!txt) { el.hidden = true; return; }
  el.textContent = txt; el.hidden = false;
  if (ms) msgTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function liveGeom() {
  const cv = $('#liveOverlay');
  const ses = state.live;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const ew = cv.clientWidth, eh = cv.clientHeight;
  if (cv.width !== Math.round(ew * dpr)) { cv.width = Math.round(ew * dpr); cv.height = Math.round(eh * dpr); }
  const k = Math.min(ew / ses.W, eh / ses.H);
  return { cv, dpr, k, ox: (ew - ses.W * k) / 2, oy: (eh - ses.H * k) / 2 };
}

function drawLive() {
  const ses = state.live;
  if (!ses) return;
  const { cv, dpr, k, ox, oy } = liveGeom();
  const ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
  const u = Math.min(ses.W, ses.H) / 100;
  const f = ses.last;
  if (f) {
    const LINKS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30]];
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.blue; ctx.lineWidth = u * 0.8;
    for (const [a, b] of LINKS) {
      if ((f.lm[a][3] ?? 1) < 0.3 || (f.lm[b][3] ?? 1) < 0.3) continue;
      ctx.beginPath(); ctx.moveTo(f.lm[a][0], f.lm[a][1]); ctx.lineTo(f.lm[b][0], f.lm[b][1]); ctx.stroke();
    }
    ctx.fillStyle = C.white;
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      if ((f.lm[i][3] ?? 1) < 0.3) continue;
      ctx.beginPath(); ctx.arc(f.lm[i][0], f.lm[i][1], u * 0.9, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (L.plate && ses.lastBar) {
    ctx.strokeStyle = ses.lastBar.score > 0.35 ? C.orange : C.red; ctx.lineWidth = u * 0.6;
    ctx.beginPath(); ctx.arc(ses.lastBar.x, ses.lastBar.y, L.plate.r, 0, Math.PI * 2); ctx.stroke();
  }
  if (L.center && !L.plate) {
    ctx.fillStyle = C.orange;
    ctx.beginPath(); ctx.arc(L.center.x, L.center.y, u * 1.2, 0, Math.PI * 2); ctx.fill();
  }
  if (ses.recording) {
    const s = (performance.now() - L.recStart) / 1000;
    $('#liveState').textContent = `● REC ${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }
  L.raf = requestAnimationFrame(drawLive);
}

$('#liveOverlay').onpointerdown = (e) => {
  if (!L.tapStep || !state.live) return;
  const { k, ox, oy } = liveGeom();
  const rect = $('#liveOverlay').getBoundingClientRect();
  const p = { x: (e.clientX - rect.left - ox) / k, y: (e.clientY - rect.top - oy) / k };
  if (L.tapStep === 'who') {
    state.live.setAthlete(p);
    L.tapStep = 0;
    $('#btnLiveWho').classList.add('on');
    liveMsg('Athlète choisi ✓ L’app ne suit que lui.', 2000);
    return;
  }
  if (L.tapStep === 1) { L.center = p; L.tapStep = 2; liveMsg('Touche maintenant le bord du disque'); }
  else if (L.tapStep === 2) {
    const r = Math.hypot(p.x - L.center.x, p.y - L.center.y);
    if (r < 6) return;
    L.plate = { cx: L.center.x, cy: L.center.y, r };
    state.live.setPlate(L.plate);
    L.tapStep = 0; L.center = null;
    $('#btnLivePlate').classList.add('on');
    liveMsg('Disque suivi ✓ Ne bouge plus le téléphone.', 2000);
  }
};
$('#btnLiveWho').onclick = () => {
  if (state.live?.recording) return;
  L.tapStep = 'who';
  liveMsg('Touche l’athlète à suivre');
};
$('#btnLivePlate').onclick = () => {
  if (state.live?.recording) return;
  if (L.plate) { L.plate = null; state.live.setPlate(null); $('#btnLivePlate').classList.remove('on'); }
  L.tapStep = 1; L.center = null;
  liveMsg('Touche le centre du disque');
};
$('#btnLiveFlip').onclick = async () => {
  if (!state.live || state.live.recording) return;
  try { await state.live.start(state.live.facing === 'environment' ? 'user' : 'environment'); } catch (e) {}
  L.plate = null; $('#btnLivePlate').classList.remove('on');
};
$('#btnLiveClose').onclick = goHome;

$('#btnRec').onclick = async () => {
  const ses = state.live;
  if (!ses) return;
  if (!ses.recording) {
    beep(660); // débloque le son sur iPhone
    L.tapStep = 0; liveMsg('');
    L.alerted = 0;
    ses.record();
    L.recStart = performance.now();
    L.count = 0;
    $('#btnRec').classList.add('on');
    $('#liveState').classList.add('rec');
    L.timer = setInterval(liveTick, 700);
  } else {
    clearInterval(L.timer);
    $('#btnRec').classList.remove('on');
    $('#liveState').classList.remove('rec');
    $('#liveState').textContent = 'Analyse…';
    const movement = state.movement;
    try {
      const rec = await ses.stopRecording();
      closeLive();
      show('viewWork');
      setWork(1, 'Préparation du résultat…');
      if (state.url) URL.revokeObjectURL(state.url);
      state.url = URL.createObjectURL(rec.blob);
      const video = await loadVideo(state.url);
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, rec.duration) : rec.duration;
      // si la vidéo enregistrée n'a pas la même taille que l'aperçu, on remet les points à l'échelle
      const kx = (video.videoWidth || rec.width) / rec.width, ky = (video.videoHeight || rec.height) / rec.height;
      if (Math.abs(kx - 1) > 0.01 || Math.abs(ky - 1) > 0.01) {
        for (const f of rec.poses) for (const q of f.lm) { q[0] *= kx; q[1] *= ky; }
        for (const b of rec.bars) { b.x *= kx; b.y *= ky; }
        if (L.plate) L.plate = { cx: L.plate.cx * kx, cy: L.plate.cy * ky, r: L.plate.r * Math.sqrt(kx * ky) };
        rec.width = video.videoWidth; rec.height = video.videoHeight;
      }
      const data = {
        frames: resample(rec.poses, rec.bars, duration, GRID_FPS), fps: GRID_FPS, timeScale: 1,
        raw: rec.poses, plate: L.plate, plateDiam: plateDiam(), heightM: heightM(), view: $('#camView').value, width: rec.width, height: rec.height, duration,
        rate: sampleRate(rec.poses),
      };
      await finish(video, data, movement);
    } catch (e) {
      alert(e.message || String(e));
      goHome();
    } finally {
      releaseWake();
    }
  }
};

function liveTick() {
  const ses = state.live;
  if (!ses || !ses.recording) return;
  const dur = (performance.now() - L.recStart) / 1000;
  if (dur < 1.5 || ses.poses.length < 15) return;
  let an;
  try {
    const data = { frames: resample(ses.poses, ses.bars, dur, GRID_FPS), fps: GRID_FPS, timeScale: 1, raw: ses.poses, plate: L.plate, plateDiam: plateDiam(), heightM: heightM(), view: $('#camView').value };
    an = analyze(data, state.movement, {});
  } catch (e) { return; }
  if (!an || an.error) return;
  const isJump = an.kind === 'jump';
  const count = isJump ? an.jumps.length : an.reps.length;
  if (count > L.count) { beep(); L.count = count; }
  $('#liveCount').textContent = String(count);
  if (isJump && count) {
    const j = an.jumps[count - 1];
    $('#liveStat').innerHTML = `<b>${(j.height * 100).toFixed(1)} cm</b><span>dernier saut · ±${Math.max(1, Math.round(j.precision * 100))} cm en Live</span>`;
  } else if (!isJump && count) {
    const r = an.reps[count - 1];
    const mv0 = r.metrics?.meanVel;
    const best = Math.max(...an.reps.map((x) => x.metrics?.meanVel).filter(Number.isFinite));
    const loss = Number.isFinite(mv0) && best > 0 ? (1 - mv0 / best) * 100 : NaN;
    const thr = parseFloat($('#vlThr').value) || 0;
    $('#liveStat').innerHTML = `<b>${Number.isFinite(mv0) ? mv0.toFixed(2) : r.peakVel.toFixed(2)} m/s</b><span>vitesse moy. · rep ${r.index}${count > 1 && Number.isFinite(loss) ? ` · −${Math.max(0, Math.round(loss))} %` : ''} · score ${r.score}</span>`;
    if (thr && count > 1 && loss >= thr && L.alerted !== count) {
      L.alerted = count;
      const el = $('#liveMsg');
      el.classList.add('live-alert');
      liveMsg(`STOP · vitesse −${Math.round(loss)} %`, 4000);
      setTimeout(() => el.classList.remove('live-alert'), 4000);
      beep(440); setTimeout(() => beep(440), 250); setTimeout(() => beep(330), 500);
      try { navigator.vibrate && navigator.vibrate([200, 100, 200, 100, 400]); } catch (e) {}
    }
  }
}

// ---------- lecteur ----------
const stage = $('#stage');
const sctx = stage.getContext('2d');
const SPEEDS = [1, 0.5, 0.25];
let speedIdx = 0;

function openResult() {
  const { data, an, video } = state;
  const s = Math.min(1, 1080 / Math.max(data.width, data.height));
  stage.width = Math.round(data.width * s);
  stage.height = Math.round(data.height * s);
  speedIdx = 0;
  $('#btnSpeed').textContent = '1×';
  resetDownloads();
  $('#pdfName').value = an.athlete || ($('#athlete').value || '').trim();
  renderReport($('#report'), an);
  show('viewResult');
  let t0 = 0;
  if (an.kind === 'jump' && an.jumps[0]) t0 = Math.max(0, an.jumps[0].g0 / data.fps - 0.8);
  else if (an.reps && an.reps[0]) t0 = an.reps[0].start / data.fps;
  // le rapport PDF se prépare tout de suite : un seul appui pour le télécharger
  makePdf().then(() => seek(video, Math.min(data.duration - 0.05, t0))).then(draw);
}

function draw() {
  const { data, an, video } = state;
  if (!data) return;
  drawFrame(sctx, video, data, an, Math.min(video.currentTime, data.duration));
  $('#scrub').value = Math.round((video.currentTime / data.duration) * 1000);
}
function loop() {
  draw();
  const v = state.video;
  if (v && !v.paused && !v.ended && v.currentTime < state.data.duration) state.raf = requestAnimationFrame(loop);
  else { if (v) v.pause(); $('#btnPlay').textContent = '▶'; }
}
function stopPlayer() {
  cancelAnimationFrame(state.raf);
  if (state.video) state.video.pause();
  $('#btnPlay').textContent = '▶';
}
$('#btnPlay').onclick = async () => {
  const v = state.video;
  if (!v) return;
  if (v.paused) {
    await pdfBusy;
    if (v.ended || v.currentTime >= state.data.duration - 0.05) await seek(v, 0);
    v.playbackRate = SPEEDS[speedIdx];
    await v.play();
    $('#btnPlay').textContent = '❚❚';
    loop();
  } else stopPlayer();
};
$('#btnSpeed').onclick = () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  $('#btnSpeed').textContent = SPEEDS[speedIdx] + '×';
  if (state.video) state.video.playbackRate = SPEEDS[speedIdx];
};
$('#scrub').oninput = (e) => {
  if (!state.video) return;
  stopPlayer();
  seek(state.video, (e.target.value / 1000) * state.data.duration).then(draw);
};
// ---------- téléchargements (lien direct : marche sur Android et iPhone) ----------
const DL = { pdf: null, video: null };
const safeName = (t) => (t || 'athlete').normalize('NFD').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'athlete';
function setLink(el, blob, name, label) {
  if (el._url) URL.revokeObjectURL(el._url);
  el._url = URL.createObjectURL(blob);
  el.href = el._url;
  el.download = name;
  el.textContent = label;
  el.setAttribute('aria-disabled', 'false');
  el.hidden = false;
}
function updateShare() {
  const files = [DL.video, DL.pdf].filter(Boolean);
  $('#btnShare').hidden = !(files.length && navigator.canShare && navigator.canShare({ files }));
}
function resetDownloads() {
  DL.pdf = null; DL.video = null;
  const p = $('#dlPdf');
  p.removeAttribute('href'); p.setAttribute('aria-disabled', 'true'); p.textContent = '📄 Préparation du rapport…';
  $('#dlVideo').hidden = true; $('#videoOut').hidden = true; $('#vprog').hidden = true;
  $('#btnMakeVideo').hidden = false; $('#btnMakeVideo').disabled = false;
  $('#btnShare').hidden = true; $('#exportTxt').textContent = '';
}

let pdfBusy = null;
async function makePdf() {
  const link = $('#dlPdf');
  link.setAttribute('aria-disabled', 'true'); link.textContent = '📄 Préparation du rapport…';
  const run = async () => {
    const athlete = ($('#pdfName').value || '').trim();
    if ((state.an.athlete || null) !== (athlete || null) && state.an.savedId) {
      try { const rec = await getAnalysis(state.an.savedId); if (rec) { rec.athlete = athlete || null; await saveAnalysis(rec); } } catch (e) {}
    }
    state.an.athlete = athlete || null;
    const wasT = state.video.currentTime;
    const { blob } = await buildReportPDF({ an: state.an, data: state.data, video: state.video, athlete });
    await seek(state.video, wasT);
    const name = `BENFIT-rapport-${safeName(athlete)}-${new Date(state.an.createdAt).toISOString().slice(0, 10)}.pdf`;
    DL.pdf = new File([blob], name, { type: 'application/pdf' });
    setLink(link, blob, name, '📄 Télécharger le rapport PDF');
    updateShare();
  };
  pdfBusy = (pdfBusy || Promise.resolve()).then(run).catch((e) => {
    link.textContent = '📄 Rapport impossible : ' + (e.message || e);
  });
  return pdfBusy;
}
$('#pdfName').onchange = () => { if (state.an) { stopPlayer(); makePdf().then(draw); } };

$('#btnMakeVideo').onclick = async () => {
  const btn = $('#btnMakeVideo');
  stopPlayer();
  await pdfBusy; // le rapport utilise aussi la vidéo
  btn.disabled = true;
  btn.textContent = '🎬 Création en cours… laisse l’écran allumé';
  $('#vprog').hidden = false;
  keepAwake();
  try {
    const blob = await exportVideo(state.video, state.data, state.an, {
      onProgress: (p) => { $('#vprogBar').style.width = Math.round(Math.min(1, p) * 100) + '%'; },
    });
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const name = `BENFIT-${state.an.movement}-${safeName(($('#pdfName').value || '').trim())}-${new Date().toISOString().slice(0, 10)}.${ext}`;
    DL.video = new File([blob], name, { type: blob.type });
    setLink($('#dlVideo'), blob, name, `⬇︎ Télécharger la vidéo (${ext.toUpperCase()})`);
    const out = $('#videoOut');
    out.src = $('#dlVideo')._url; out.hidden = false;
    btn.hidden = true;
    $('#exportTxt').textContent = ext === 'webm'
      ? 'Ton téléphone a créé un fichier WebM : il se lit partout sur Android, mais certaines applis (Insta) préfèrent le MP4.'
      : '';
    updateShare();
  } catch (e) {
    btn.textContent = '🎬 Réessayer la vidéo annotée';
    $('#exportTxt').textContent = 'Vidéo impossible : ' + (e.message || e);
  } finally {
    btn.disabled = false;
    $('#vprog').hidden = true;
    releaseWake();
    draw();
  }
};

$('#btnShare').onclick = async () => {
  const files = [DL.video, DL.pdf].filter(Boolean);
  try { await navigator.share({ files, title: 'Analyse BEN&FIT' }); }
  catch (e) { if (e.name !== 'AbortError') $('#exportTxt').textContent = 'Partage impossible ici : utilise les boutons Télécharger.'; }
};



// ---------- courbes (SVG) ----------
function seriesView(an) {
  // depuis l'analyse en cours (complète) ou l'historique (allégée)
  if (an.curveStep) return { curve: an.curve, vel: an.vel, phase: an.phase, hipH: an.hipH, fps: an.fps, reps: an.repIdx || [] };
  return { curve: an.curve, vel: an.vel, phase: an.phase, hipH: an.hipH, fps: an.fps,
    reps: (an.reps || []).map((r) => ({ start: r.start, end: r.end, peak: r.peak, c0: r.metrics?.conStart, c1: r.metrics?.conEnd })) };
}
const PH_COL = { 1: '#2E6BFF', 2: '#9aa6c7', 3: '#FF7A1A' };
function svgChart({ data, phase, fps, reps, unit, label, fill, marks }) {
  if (!data || data.length < 3) return '';
  const Wd = 640, Hd = 190, l = 40, r = 10, t = 14, b = 26;
  let mn = Math.min(...data), mx = Math.max(...data);
  if (fill) { const a = Math.max(Math.abs(mn), Math.abs(mx), 0.2); mn = -a; mx = a; }
  const span = mx - mn || 1;
  const X = (k) => l + (k / (data.length - 1)) * (Wd - l - r);
  const Y = (v) => t + (1 - (v - mn) / span) * (Hd - t - b);
  let out = `<svg viewBox="0 0 ${Wd} ${Hd}" class="chart" role="img" aria-label="${esc(label)}">`;
  for (const m of marks || []) out += `<rect x="${X(m.a)}" y="${t}" width="${Math.max(2, X(m.b) - X(m.a))}" height="${Hd - t - b}" fill="${m.c}" />`;
  // axes
  for (const v of [mn, (mn + mx) / 2, mx]) out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7f2"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${unit === 'm/s' ? v.toFixed(1) : Math.round(v)}</text>`;
  const dur = (data.length - 1) / fps;
  const stepS = dur > 40 ? 10 : dur > 15 ? 5 : dur > 6 ? 2 : 1;
  for (let s = 0; s <= dur; s += stepS) out += `<text x="${X(s * fps)}" y="${Hd - 8}" text-anchor="middle" class="ax">${s}s</text>`;
  if (fill) {
    out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(0)}" y2="${Y(0)}" stroke="#0A206B" stroke-width="1"/>`;
    let up = `M${X(0)},${Y(0)}`, dn = `M${X(0)},${Y(0)}`;
    data.forEach((v, k) => { up += ` L${X(k)},${Y(Math.max(0, v))}`; dn += ` L${X(k)},${Y(Math.min(0, v))}`; });
    up += ` L${X(data.length - 1)},${Y(0)} Z`; dn += ` L${X(data.length - 1)},${Y(0)} Z`;
    out += `<path d="${up}" fill="#2E6BFF" opacity="0.85"/><path d="${dn}" fill="#FF7A1A" opacity="0.85"/>`;
  } else {
    // ligne colorée par phase
    let cur = null, d = '';
    const flush = () => { if (d) out += `<path d="${d}" fill="none" stroke="${PH_COL[cur] || '#0A206B'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`; };
    data.forEach((v, k) => {
      const ph = phase ? phase[k] || 0 : 0;
      if (ph !== cur) { flush(); cur = ph; d = k ? `M${X(k - 1)},${Y(data[k - 1])} L${X(k)},${Y(v)}` : `M${X(k)},${Y(v)}`; }
      else d += ` L${X(k)},${Y(v)}`;
    });
    flush();
  }
  (reps || []).forEach((rp, k) => { if (rp.peak != null) out += `<text x="${X(rp.peak)}" y="${t + 10}" text-anchor="middle" class="rn">${k + 1}</text>`; });
  return out + '</svg>';
}
function svgOverlay(vel, fps, reps) {
  const segs = reps.filter((r) => r.c0 != null && r.c1 > r.c0).map((r) => vel.slice(r.c0, r.c1 + 1));
  if (!segs.length) return '';
  const Wd = 640, Hd = 190, l = 40, r = 10, t = 14, b = 26;
  const maxLen = Math.max(...segs.map((s) => s.length));
  const mx = Math.max(0.2, ...segs.flat()) * 1.1;
  const X = (k) => l + (k / Math.max(1, maxLen - 1)) * (Wd - l - r);
  const Y = (v) => t + (1 - Math.max(0, v) / mx) * (Hd - t - b);
  let out = `<svg viewBox="0 0 ${Wd} ${Hd}" class="chart">`;
  for (const v of [0, mx / 2, mx]) out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7f2"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${v.toFixed(1)}</text>`;
  const durS = (maxLen - 1) / fps;
  out += `<text x="${Wd - r}" y="${Hd - 8}" text-anchor="end" class="ax">${durS.toFixed(1)} s</text><text x="${l}" y="${Hd - 8}" class="ax">0 s</text>`;
  segs.forEach((sg, k) => {
    const a = segs.length === 1 ? 1 : 0.35 + 0.65 * (k / (segs.length - 1));
    const col = k === segs.length - 1 && segs.length > 1 ? '#FF7A1A' : '#2E6BFF';
    out += `<path d="${sg.map((v, j) => `${j ? 'L' : 'M'}${X(j)},${Y(v)}`).join(' ')}" fill="none" stroke="${col}" stroke-opacity="${a}" stroke-width="2.6" stroke-linecap="round"/>`;
    const pk = sg.indexOf(Math.max(...sg));
    out += `<text x="${X(pk)}" y="${Y(sg[pk]) - 6}" text-anchor="middle" class="rn">${k + 1}</text>`;
  });
  return out + '</svg>';
}

function curvesSection(an) {
  const sv = seriesView(an);
  if (!sv.vel) return '';
  const m = MOVEMENTS[an.movement];
  if (an.kind === 'jump') {
    const marks = (an.jumps || []).map((j) => ({ a: Math.floor(j.g0 / (an.curveStep || 1)), b: Math.ceil(j.g1 / (an.curveStep || 1)), c: 'rgba(255,122,26,0.18)' }));
    const hip = sv.hipH ? sv.hipH.map((h) => h * 100) : null;
    return `<section class="card"><h2 class="h">Les courbes</h2>
      <p class="clbl">Hauteur des hanches (cm) · vols en orange</p>${svgChart({ data: hip, fps: sv.fps, unit: 'cm', label: 'hanches', marks })}
      <p class="clbl">Vitesse verticale des hanches (m/s) · <b class="cb">montée</b> / <b class="co">descente</b></p>${svgChart({ data: sv.vel, fps: sv.fps, unit: 'm/s', label: 'vitesse', fill: true, marks })}
    </section>`;
  }
  const names = m.phaseNames || ['Aller', 'Maintien', 'Retour'];
  const fc = m.firstConcentric !== false;
  const types = [fc ? 1 : 3, 2, fc ? 3 : 1];
  const legend = names.map((n, k) => `<span><i style="background:${PH_COL[types[k]]}"></i>${esc(n)}</span>`).join('');
  return `<section class="card"><h2 class="h">Les courbes</h2>
    <p class="clbl">${esc(an.curveLabel || 'Hauteur de la barre')} (cm), colorée par phase</p>
    ${svgChart({ data: sv.curve, phase: sv.phase, fps: sv.fps, reps: sv.reps, unit: 'cm', label: 'position' })}
    <div class="plegend">${legend}</div>
    <p class="clbl">Vitesse (m/s) · <b class="cb">vers le haut</b> / <b class="co">vers le bas</b></p>
    ${svgChart({ data: sv.vel, fps: sv.fps, unit: 'm/s', label: 'vitesse', fill: true, reps: sv.reps })}
    ${sv.reps.length > 1 ? `<p class="clbl">Vitesse de chaque rep pendant la ${fc ? 'montée' : 'poussée'}, superposées (dernière en orange)</p>${svgOverlay(sv.vel, sv.fps, sv.reps)}` : ''}
  </section>`;
}

function tempoSection(an) {
  const reps = (an.reps || []).filter((r) => r.tempo);
  if (!reps.length) return '';
  const names = reps[0].tempo.map((p) => p.name);
  const col = (t) => PH_COL[t];
  return `<section class="card"><h2 class="h">Le tempo de chaque rep</h2>
    <div class="tbl-wrap"><table class="tbl measures"><thead><tr><th>Rep</th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}<th>Total</th><th>Tempo</th></tr></thead>
    <tbody>${reps.map((r) => { const tot = r.tempo.reduce((a, p) => a + p.t, 0); return `<tr><td>Rep ${r.index}</td>${r.tempo.map((p) => `<td class="v"><span class="dot" style="background:${col(p.type)}"></span>${p.t.toFixed(1)} s</td>`).join('')}<td class="v">${tot.toFixed(1)} s</td><td class="v">${r.tempo.map((p) => p.t.toFixed(1)).join(' – ')}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="tempo-bars">${reps.map((r) => { const tot = r.tempo.reduce((a, p) => a + p.t, 0) || 1; return `<div class="tbar"><span>R${r.index}</span><div>${r.tempo.map((p) => `<i style="width:${(p.t / tot) * 100}%;background:${col(p.type)}"></i>`).join('')}</div></div>`; }).join('')}</div>
  </section>`;
}

function calibLine(an) {
  if (!an.ppm) return '';
  const cmPx = 100 / an.ppm;
  if (an.scaleSource === 'taille' && an.heightM) {
    const px = Math.round(an.heightM * 0.935 * an.ppm);
    return `Ta taille ${Math.round(an.heightM * 100)} cm → environ ${px.toLocaleString('fr-FR')} px du nez au talon dans la vidéo → 1 pixel = ${cmPx.toFixed(3).replace('.', ',')} cm.`;
  }
  if (an.scaleSource === 'disque') return `Le disque sert de règle → 1 pixel = ${cmPx.toFixed(3).replace('.', ',')} cm.`;
  return `Échelle estimée par la longueur des segments du corps → 1 pixel ≈ ${cmPx.toFixed(3).replace('.', ',')} cm. Indique ta taille pour plus de justesse.`;
}

// ---------- rapport ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function ring(score, label) {
  const r = 27, c = 2 * Math.PI * r, col = score >= 88 ? '#2E6BFF' : score >= 75 ? '#FF7A1A' : '#FF3B3B';
  return `<div class="ring"><svg width="64" height="64"><circle cx="32" cy="32" r="${r}" fill="#fff" stroke="#e3e7f2" stroke-width="6"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="${col}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * score) / 100} ${c}"/></svg>
    <b>${score}</b><small>${label}</small></div>`;
}

// Profil charge-vitesse (avec l'historique de l'athlète pour ce mouvement)
async function fillLvp(el, an) {
  const curId = an.savedId || an.id;
  const box = el.querySelector('.lvp');
  if (!box || !hasLVP(an.movement)) return;
  if (!an.athlete) { box.hidden = false; box.innerHTML = `<h2 class="h">Profil charge-vitesse</h2><p class="hint">Indique le nom de l’athlète et la charge à chaque analyse : l’app construira son profil charge-vitesse et estimera son 1RM.</p>`; return; }
  let recs = [];
  try { recs = await listAnalyses(); } catch (e) {}
  const pts = lvPoints(recs, an.athlete, an.movement);
  const prof = lvProfile(pts, an.movement);
  box.hidden = false;
  const m = MOVEMENTS[an.movement];
  if (!prof) {
    box.innerHTML = `<h2 class="h">Profil charge-vitesse</h2>
      <p class="verdict">${pts.length ? `${pts.length} série${pts.length > 1 ? 's' : ''} enregistrée${pts.length > 1 ? 's' : ''} pour ${esc(an.athlete)} au ${esc(m.name.toLowerCase())}.` : ''} Il faut au moins <b>2 charges différentes</b> (idéalement 3 à 5, de légère à lourde) pour estimer le 1RM.</p>
      ${lvSvg(pts, null, { current: curId })}`;
    return;
  }
  box.innerHTML = `<h2 class="h">Profil charge-vitesse</h2>
    <div class="kpis" style="margin-top:0">
      <div class="kpi"><b>${Number.isFinite(prof.e1rm) ? Math.round(prof.e1rm) : '–'}</b><span>1RM estimé (kg)</span></div>
      <div class="kpi"><b>${prof.loads}</b><span>charges différentes</span></div>
      <div class="kpi"><b>${prof.r2.toFixed(2)}</b><span>qualité (R², 1 = parfait)</span></div>
    </div>
    ${lvSvg(pts, prof, { current: curId })}
    ${zonesHtml(prof)}
    <p class="hint">${prof.reliable ? 'Profil fiable.' : 'Profil encore approximatif : ajoute des séries à d’autres charges (3 charges ou plus, R² ≥ 0,8).'}
    1RM estimé = charge où la vitesse moyenne descendrait à ${prof.mvt.toFixed(2)} m/s (valeur moyenne publiée pour ce mouvement). Points foncés = séries récentes, orange = cette série.</p>`;
}

export function renderReport(el, an) {
  if (an.kind === 'jump') return renderJumpReport(el, an);
  setTimeout(() => fillLvp(el, an), 0);
  const m = MOVEMENTS[an.movement];
  const s = an.summary;
  const d = new Date(an.createdAt);
  const warn = (s.warnings || []).map((w) => `<div class="warn-box">${esc(w)}</div>`).join('');
  if (!an.reps.length) {
    el.innerHTML = `<div class="rep-head"><h1>Analyse technique :<br>${esc(m.name)}</h1></div>
      <div class="card"><p class="verdict">${esc(s.verdict)}</p>${warn}</div>`;
    return;
  }
  const fmtVal = (row, v) => {
    const c = checksFor(an.movement, an.view).find((k) => k.id === row.id);
    return Number.isFinite(v) ? c.fmt(v) : '–';
  };
  const n = an.reps.length;
  const hasScore = s.rows.some((r) => r.worst !== 'info' && r.worst !== 'na');
  el.innerHTML = `
  <div class="rep-head">
    <h1>Analyse technique :<br>${esc(m.name)}</h1>
    <div class="meta">${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}${an.load ? ' · ' + an.load + ' kg' : ''} · ${n} rep${n > 1 ? 's' : ''}${an.plate ? ' · barre suivie au disque' : ''}</div>
    ${hasScore ? `<div class="rings">${an.reps.map((r) => ring(r.score, 'rep ' + r.index)).join('')}</div>` : ''}
    <div class="kpis">
      <div class="kpi"><b>${n}</b><span>reps analysées</span></div>
      <div class="kpi"><b>${s.avgScore}</b><span>score moyen /100</span></div>
      <div class="kpi"><b>${Number.isFinite(s.avgPeakVel) ? s.avgPeakVel.toFixed(2) : '–'}</b><span>vitesse max moy. (m/s)</span></div>
    </div>
  </div>

  <section class="card">
    <h2 class="h">Verdict</h2>
    ${(() => { const sc = s.rows.filter((r) => r.worst !== 'info' && r.worst !== 'na'); const okN = sc.filter((r) => r.worst === 'ok').length; return sc.length ? `<p class="okcount"><b>${okN}/${sc.length}</b> contrôles validés sur toute la série · filmé ${an.view === 'front' ? 'de face' : 'de profil'}</p>` : ''; })()}
    <p class="verdict">${esc(s.verdict)}</p>
    ${warn}
  </section>

  ${curvesSection(an)}
  ${tempoSection(an)}

  ${s.fixes.length ? `<section class="card">
    <h2 class="h">Prochaine séance : ${s.fixes.length} chose${s.fixes.length > 1 ? 's' : ''}</h2>
    <ol class="fixes">${s.fixes.map((f) => `<li class="${f.level}"><div><b>${esc(f.label)}</b><span>${esc(f.cue)}</span></div></li>`).join('')}</ol>
  </section>` : ''}

  ${measuresTable(an)}
  <section class="card lvp" hidden></section>

  <section class="card">
    <h2 class="h">Ce que montre chaque rep</h2>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Critère</th>${an.reps.map((r) => `<th>Rep ${r.index}</th>`).join('')}<th>Cible</th><th>Conclusion</th></tr></thead>
      <tbody>${s.rows.map((row) => `<tr>
        <td>${esc(row.label)}</td>
        ${row.values.map((v, k) => `<td class="v"><span class="dot ${row.statuses[k]}"></span>${fmtVal(row, v)}</td>`).join('')}
        <td class="c">${esc(row.target || '')}</td>
        <td class="c">${esc(row.conclusion)}</td></tr>`).join('')}
      </tbody></table></div>
    <div class="legend"><span><i class="dot ok"></i>dans la cible</span><span><i class="dot warn"></i>limite</span><span><i class="dot fix"></i>à corriger</span><span><i class="dot info"></i>mesure</span><span><i class="dot na"></i>non mesurable</span></div>
  </section>

  ${s.works.length ? `<section class="card"><h2 class="h">Ce qui marche</h2><div class="works">${s.works.map((w) => `<span>✓ ${esc(w)}</span>`).join('')}</div></section>` : ''}

  <section class="card">
    <h2 class="h">Comment c'est mesuré</h2>
    <p class="note">Le squelette (33 points) est suivi image par image dans le téléphone, puis chaque critère est comparé à une cible.
    ${an.plate ? 'La barre est suivie par le disque, qui sert aussi de règle (diamètre connu) : trajectoire, hauteurs et vitesses sont les mesures les plus fiables de ce rapport.' : 'La barre est estimée par les poignets (les épaules pour le squat) et l’échelle par la longueur des segments du corps : les vitesses sont des tendances (environ 10 à 15 % d’écart possible).'}
    ${calibLine(an)}
    Les angles sont mesurés en 2D, de profil : quelques degrés d'écart sont normaux. Le score part de 100 : −5 par critère limite, −12 par critère à corriger.</p>
  </section>`;
}

function measuresTable(an) {
  const reps = (an.reps || []).filter((r) => r.metrics);
  if (!reps.length) return '';
  const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
  const f0 = (v, u = '') => (Number.isFinite(v) ? Math.round(v) + u : '–');
  const ang = (o) => (o ? `${f0(o.knee, '°')} / ${f0(o.elbow, '°')} / ${f0(o.torso, '°')}` : '–');
  const n = reps.length;
  const loss = n > 1 ? reps[n - 1].metrics.meanLoss : NaN;
  const vd = n > 1 ? reps[n - 1].velDrop : NaN;
  return `<section class="card">
    <h2 class="h">Les chiffres de chaque rep</h2>
    <div class="tbl-wrap"><table class="tbl measures">
      <thead><tr><th>Rep</th><th>Course</th><th>V. max</th><th>V. moy. montée</th><th>Montée</th><th>Rep entière</th><th>Point mort</th><th>En bas : genou / coude / buste</th><th>En haut : genou / coude / buste</th></tr></thead>
      <tbody>${reps.map((r) => { const m = r.metrics; return `<tr><td>Rep ${r.index}</td><td class="v">${f0(m.rom, ' cm')}</td><td class="v">${f2(m.peakVel)} m/s</td><td class="v">${f2(m.meanVel)} m/s</td>
        <td class="v">${Number.isFinite(m.tCon) ? m.tCon.toFixed(2) + ' s' : '–'}</td><td class="v">${Number.isFinite(m.duration) ? m.duration.toFixed(1) + ' s' : '–'}</td>
        <td class="v">${Number.isFinite(m.stickH) ? `à ${Math.round(m.stickH)} cm · ${m.stickVel.toFixed(2)} m/s` : 'aucun'}</td>
        <td class="v">${ang(m.bottom)}</td><td class="v">${ang(m.top)}</td></tr>`; }).join('')}
        ${n > 1 ? `<tr class="foot"><td colspan="9">Perte de vitesse 1re → dernière rep : ${Number.isFinite(vd) ? (vd > 0 ? '−' : '+') + Math.abs(Math.round(vd)) + ' % (max)' : '–'} · ${Number.isFinite(loss) ? (loss > 0 ? '−' : '+') + Math.abs(Math.round(loss)) + ' % (moyenne)' : '–'}</td></tr>` : ''}
      </tbody></table></div>
    <p class="hint">Point mort : endroit de la montée où la barre ralentit le plus avant de repartir (mesuré depuis le bas). Buste : angle par rapport à la verticale (+ = penché en avant). Échelle : ${an.scaleSource === 'disque' ? 'disque' : an.scaleSource === 'taille' ? 'ta taille' : 'segments du corps (indique ta taille pour plus de justesse)'}.</p>
  </section>`;
}

function renderBroadReport(el, an) {
  const s = an.summary;
  const d = new Date(an.createdAt);
  const js = (an.jumps || []).filter((j) => Number.isFinite(j.distance));
  const warn = (s.warnings || []).map((w) => `<div class="warn-box">${esc(w)}</div>`).join('');
  if (!js.length) { el.innerHTML = `<div class="rep-head"><h1>Analyse :<br>broad jump</h1></div><div class="card"><p class="verdict">${esc(s.verdict)}</p>${warn}</div>`; return; }
  const best = s.best;
  const cm0 = (v) => (Number.isFinite(v) ? Math.round(v * 100) : '–');
  el.innerHTML = `
  <div class="rep-head">
    <h1>Analyse :<br>broad jump</h1>
    <div class="meta">${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} · ${js.length} saut${js.length > 1 ? 's' : ''}${an.heightM ? ` · règle : taille ${Math.round(an.heightM * 100)} cm` : ''}</div>
    <div class="kpis">
      <div class="kpi"><b>${cm0(best)}</b><span>meilleur saut (cm)</span></div>
      <div class="kpi"><b>${cm0(s.avg)}</b><span>moyenne (cm)</span></div>
      <div class="kpi"><b>${js.length > 1 ? s.cv.toFixed(1) + ' %' : '–'}</b><span>écart entre sauts</span></div>
    </div>
    <div class="jumps">${js.map((j) => `<div class="jrow ${j.distance === best ? 'best' : ''}"><span>Saut ${j.index}</span>
      <div class="track"><i style="width:${Math.max(4, (j.distance / best) * 100)}%"></i></div><b>${cm0(j.distance)}</b></div>`).join('')}</div>
  </div>
  <section class="card"><h2 class="h">Verdict</h2><p class="verdict">${esc(s.verdict)}</p>${warn}</section>
  ${curvesSection(an)}
  <section class="card">
    <h2 class="h">Détail par saut</h2>
    <div class="tbl-wrap"><table class="tbl measures">
      <thead><tr><th>Mesure</th>${js.map((j) => `<th>Saut ${j.index}</th>`).join('')}</tr></thead>
      <tbody>
        <tr><td>Distance</td>${js.map((j) => `<td class="v">${cm0(j.distance)} cm</td>`).join('')}</tr>
        <tr><td>Temps de vol</td>${js.map((j) => `<td class="v">${Math.round(j.flight * 1000)} ms</td>`).join('')}</tr>
        <tr><td>Angle d’envol</td>${js.map((j) => `<td class="v">${Number.isFinite(j.angle) ? Math.round(j.angle) + '°' : '–'}</td>`).join('')}</tr>
        <tr><td>Montée de la hanche</td>${js.map((j) => `<td class="v">${cm0(j.hipHeight)} cm</td>`).join('')}</tr>
        <tr><td>Profondeur de l’élan</td>${js.map((j) => `<td class="v">${cm0(j.depth)} cm</td>`).join('')}</tr>
        <tr><td>Temps jusqu’au décollage</td>${js.map((j) => `<td class="v">${Number.isFinite(j.ttt) ? j.ttt.toFixed(2) + ' s' : '–'}</td>`).join('')}</tr>
        <tr><td>Genou le plus fléchi à la réception</td>${js.map((j) => `<td class="v">${Number.isFinite(j.landingKnee) ? Math.round(j.landingKnee) + '°' : '–'}</td>`).join('')}</tr>
      </tbody></table></div>
  </section>
  <section class="card"><h2 class="h">Comment c'est mesuré</h2>
    <p class="note">Distance = de la pointe des pieds au décollage jusqu’au talon le plus en arrière à la réception, comme en test officiel.
    La taille de l’athlète sert de règle (${calibLine(an) || 'indique-la sur l’accueil'}). Filmé bien de côté, l’écart est de quelques centimètres ; de biais, la distance est faussée.
    Angle d’envol = direction de la hanche juste après le décollage (35–45° est classique).</p>
  </section>`;
}

function renderJumpReport(el, an) {
  if (an.broad) return renderBroadReport(el, an);
  const s = an.summary;
  const d = new Date(an.createdAt);
  const js = an.jumps || [];
  const warn = (s.warnings || []).map((w) => `<div class="warn-box">${esc(w)}</div>`).join('');
  if (!js.length) {
    el.innerHTML = `<div class="rep-head"><h1>Analyse : counter jump</h1></div><div class="card"><p class="verdict">${esc(s.verdict)}</p>${warn}</div>`;
    return;
  }
  const best = s.best;
  const cm = (v) => (Number.isFinite(v) ? (v * 100).toFixed(1) : '–');
  el.innerHTML = `
  <div class="rep-head">
    <h1>Analyse :<br>counter jump</h1>
    <div class="meta">${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} · ${js.length} saut${js.length > 1 ? 's' : ''} · ${Math.round(an.sampleRate || 0)} images/s réelles</div>
    <div class="kpis">
      <div class="kpi"><b>${cm(best)}</b><span>meilleur saut (cm)</span></div>
      <div class="kpi"><b>${cm(s.avg)}</b><span>moyenne (cm)</span></div>
      <div class="kpi"><b>±${Math.max(0.5, Math.round(s.precision * 1000) / 10)}</b><span>précision estimée (cm)</span></div>
    </div>
    <div class="jumps">${js.map((j) => `<div class="jrow ${j.height === best ? 'best' : ''}"><span>Saut ${j.index}</span>
      <div class="track"><i style="width:${Math.max(4, (j.height / best) * 100)}%"></i></div><b>${cm(j.height)}</b></div>`).join('')}</div>
  </div>
  <section class="card">
    <h2 class="h">Verdict</h2>
    <p class="verdict">${esc(s.verdict)}</p>
    ${warn}
  </section>
  ${curvesSection(an)}
  <section class="card">
    <h2 class="h">Détail par saut</h2>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Mesure</th>${js.map((j) => `<th>Saut ${j.index}</th>`).join('')}</tr></thead>
      <tbody>
        <tr><td>Hauteur (temps de vol)</td>${js.map((j) => `<td class="v">${cm(j.height)} cm</td>`).join('')}</tr>
        <tr><td>Temps de vol</td>${js.map((j) => `<td class="v">${Math.round(j.flight * 1000)} ms</td>`).join('')}</tr>
        <tr><td>Montée de la hanche (contrôle)</td>${js.map((j) => `<td class="v">${cm(j.hipHeight)} cm</td>`).join('')}</tr>
        <tr><td>Profondeur du contre-mouvement</td>${js.map((j) => `<td class="v">${cm(j.depth)} cm</td>`).join('')}</tr>
        <tr><td>Temps jusqu’au décollage</td>${js.map((j) => `<td class="v">${Number.isFinite(j.ttt) ? j.ttt.toFixed(2) + ' s' : '–'}</td>`).join('')}</tr>
        <tr><td>RSI modifié</td>${js.map((j) => `<td class="v">${Number.isFinite(j.rsi) ? j.rsi.toFixed(2) : '–'}</td>`).join('')}</tr>
        <tr><td>Genou le plus fléchi à la réception</td>${js.map((j) => `<td class="v">${Number.isFinite(j.landingKnee) ? Math.round(j.landingKnee) + '°' : '–'}</td>`).join('')}</tr>
      </tbody></table></div>
  </section>
  <section class="card">
    <h2 class="h">Comment c'est mesuré</h2>
    <p class="note">La hauteur vient du temps de vol (décollage → atterrissage des pieds) : h = g × t² / 8, la méthode des applis de saut validées.
    La précision dépend surtout du nombre d'images par seconde : environ ±3 à 5 cm à 30 i/s, ±1 à 2 cm à 60 i/s, moins de ±1 cm en ralenti 120–240 i/s.
    La « montée de la hanche » est un contrôle indépendant : si elle est très différente de la hauteur, la vidéo est sans doute mal cadrée.
    Le RSI modifié = hauteur ÷ temps jusqu'au décollage (explosivité).</p>
  </section>`;
}

// ---------- démarrage ----------
renderGroups();
renderHistory();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// accès pour les tests
window.__bf = { state, analyze, runImport, L, renderReport, show, drawFrame };
