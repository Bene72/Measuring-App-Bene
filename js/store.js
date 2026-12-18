// Historique des analyses (stocké dans le téléphone, IndexedDB). Les vidéos ne sont pas stockées.
const DB = 'benfit-reps', STORE = 'analyses';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  });
}

// courbes allégées (≤ 600 points) pour revoir les graphiques depuis l'historique
function seriesFor(an) {
  const src = an.curve || an.hipH;
  if (!src) return {};
  const step = Math.max(1, Math.ceil(src.length / 600));
  const pick = (a) => (a ? a.filter((_, i) => i % step === 0).map((v) => Math.round(v * 1000) / 1000) : null);
  return { curve: pick(an.curve), vel: pick(an.vel), phase: an.phase ? an.phase.filter((_, i) => i % step === 0) : null, hipH: pick(an.hipH), fps: an.fps / step, curveStep: step,
    repIdx: (an.reps || []).map((r) => ({ start: Math.floor(r.start / step), end: Math.floor(r.end / step), peak: Math.floor(r.peak / step), c0: r.metrics ? Math.floor(r.metrics.conStart / step) : null, c1: r.metrics ? Math.ceil(r.metrics.conEnd / step) : null })) };
}

export function slim(an, thumb) {
  return {
    id: an.createdAt + '-' + Math.random().toString(36).slice(2, 7),
    kind: an.kind, createdAt: an.createdAt, movement: an.movement, load: an.load, thumb,
    feetVisible: an.feetVisible, plate: an.plate, sampleRate: an.sampleRate,
    reps: (an.reps || []).map((r) => ({ index: r.index, score: r.score, peakVel: r.peakVel, velDrop: r.velDrop, checks: r.checks, metrics: r.metrics, tempo: r.tempo })),
    athlete: an.athlete, scaleSource: an.scaleSource, broad: an.broad, view: an.view, ppm: an.ppm, heightM: an.heightM, curveLabel: an.curveLabel,
    ...seriesFor(an),
    jumps: (an.jumps || []).map((j) => ({ ...j })),
    summary: an.summary,
  };
}
export const saveAnalysis = (rec) => tx('readwrite', (s) => s.put(rec));
export const listAnalyses = async () => {
  const all = await tx('readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.createdAt - a.createdAt);
};
export const getAnalysis = (id) => tx('readonly', (s) => s.get(id));
export const deleteAnalysis = (id) => tx('readwrite', (s) => s.delete(id));

// sauvegarde / restauration (fichier .json) pour ne rien perdre si le téléphone est vidé
export async function exportAll() {
  const all = await listAnalyses();
  return new Blob([JSON.stringify({ app: 'benfit-reps', version: 1, exportedAt: Date.now(), analyses: all })], { type: 'application/json' });
}
export async function importAll(file) {
  const data = JSON.parse(await file.text());
  const list = Array.isArray(data) ? data : data.analyses;
  if (!Array.isArray(list)) throw new Error('Fichier non reconnu');
  let n = 0;
  for (const r of list) if (r && r.id && r.createdAt) { await saveAnalysis(r); n++; }
  return n;
}
