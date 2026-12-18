// Entraînement basé sur la vitesse : profil charge-vitesse et 1RM estimé
// Vitesse moyenne de montée au 1RM (valeurs moyennes publiées, à ajuster par athlète).
export const MVT = {
  squat: 0.3, frontsquat: 0.3, zercher: 0.3,
  deadlift: 0.15, rdl: 0.2,
  bench: 0.17, inclinebench: 0.2, ohp: 0.19, pushpress: 0.3,
  row: 0.5, pullup: 0.25,
};
export const hasLVP = (movement) => movement in MVT;

const norm = (s) => (s || '').trim().toLowerCase();

/** Un point par série : charge + vitesse moyenne de la rep la plus rapide. */
export function lvPoints(records, athlete, movement) {
  return records
    .filter((r) => r.kind !== 'jump' && r.movement === movement && norm(r.athlete) === norm(athlete) && r.load > 0)
    .map((r) => {
      const v = Math.max(...(r.reps || []).map((x) => x.metrics?.meanVel).filter(Number.isFinite));
      return { load: r.load, v, date: r.createdAt, id: r.id };
    })
    .filter((p) => Number.isFinite(p.v) && p.v > 0.05)
    .sort((a, b) => a.date - b.date);
}

/** Régression linéaire vitesse = a + b × charge, et 1RM estimé. */
export function lvProfile(points, movement) {
  const loads = new Set(points.map((p) => p.load));
  if (points.length < 2 || loads.size < 2) return null;
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.load, 0) / n, my = points.reduce((s, p) => s + p.v, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of points) { sxx += (p.load - mx) ** 2; sxy += (p.load - mx) * (p.v - my); syy += (p.v - my) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  const r2 = syy ? (sxy * sxy) / (sxx * syy) : 0;
  const mvt = MVT[movement] ?? 0.3;
  const e1rm = b < 0 ? (mvt - a) / b : NaN;
  const loadAt = (v) => (b < 0 ? (v - a) / b : NaN);
  return { a, b, r2, mvt, e1rm, loadAt, n, loads: loads.size, reliable: loads.size >= 3 && r2 >= 0.8 };
}

/** Graphique SVG : points (plus foncés = plus récents), droite, 1RM. */
export function lvSvg(points, prof, { current } = {}) {
  if (!points.length) return '';
  const Wd = 640, Hd = 260, l = 46, r = 16, t = 16, bm = 34;
  const maxL = Math.max(...points.map((p) => p.load), prof && Number.isFinite(prof.e1rm) ? prof.e1rm : 0) * 1.08;
  const minL = Math.min(...points.map((p) => p.load)) * 0.85;
  const maxV = Math.max(...points.map((p) => p.v), 0.5) * 1.15;
  const X = (x) => l + ((x - minL) / (maxL - minL || 1)) * (Wd - l - r);
  const Y = (v) => t + (1 - v / maxV) * (Hd - t - bm);
  let out = `<svg viewBox="0 0 ${Wd} ${Hd}" class="chart">`;
  for (const v of [0, maxV / 2, maxV]) out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e7f2"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${v.toFixed(1)}</text>`;
  const step = Math.max(5, Math.round((maxL - minL) / 5 / 5) * 5);
  for (let x = Math.ceil(minL / step) * step; x <= maxL; x += step) out += `<text x="${X(x)}" y="${Hd - 10}" text-anchor="middle" class="ax">${x} kg</text>`;
  if (prof) {
    const x0 = minL, x1 = Number.isFinite(prof.e1rm) ? prof.e1rm : maxL;
    out += `<line x1="${X(x0)}" y1="${Y(prof.a + prof.b * x0)}" x2="${X(x1)}" y2="${Y(Math.max(0, prof.a + prof.b * x1))}" stroke="#2E6BFF" stroke-width="2.5" stroke-dasharray="6 5"/>`;
    out += `<line x1="${l}" x2="${Wd - r}" y1="${Y(prof.mvt)}" y2="${Y(prof.mvt)}" stroke="#FF7A1A" stroke-width="1.5" stroke-dasharray="3 4"/>`;
    out += `<text x="${l + 6}" y="${Y(prof.mvt) - 6}" class="ax" fill="#FF7A1A">vitesse au 1RM ≈ ${prof.mvt.toFixed(2)} m/s</text>`;
    if (Number.isFinite(prof.e1rm)) out += `<circle cx="${X(prof.e1rm)}" cy="${Y(prof.mvt)}" r="7" fill="#FF7A1A"/><text x="${X(prof.e1rm) - 12}" y="${Y(prof.mvt) + 24}" text-anchor="end" class="rn">1RM ≈ ${Math.round(prof.e1rm)} kg</text>`;
  }
  const t0 = points[0].date, t1 = points[points.length - 1].date;
  for (const p of points) {
    const a = t1 > t0 ? 0.3 + 0.7 * ((p.date - t0) / (t1 - t0)) : 1;
    const cur = current && p.id === current;
    out += `<circle cx="${X(p.load)}" cy="${Y(p.v)}" r="${cur ? 8 : 6}" fill="${cur ? '#FF7A1A' : '#0A206B'}" fill-opacity="${cur ? 1 : a}" stroke="#fff" stroke-width="1.5"/>`;
  }
  return out + '</svg>';
}

/** Tableau de charges conseillées par zone de vitesse. */
export function zonesHtml(prof) {
  if (!prof || !(prof.b < 0)) return '';
  const zones = [
    ['Force max', 0.5, '≤ 0,5 m/s'], ['Force', 0.75, '0,5–0,75 m/s'], ['Force-vitesse', 1.0, '0,75–1,0 m/s'], ['Vitesse-force', 1.3, '1,0–1,3 m/s'],
  ];
  const rows = zones.map(([n, v, lab], k) => {
    const hi = prof.loadAt(k === 0 ? prof.mvt : zones[k - 1][1]);
    const lo = prof.loadAt(v);
    const fmt = (x) => (Number.isFinite(x) && x > 0 ? Math.round(x) : '–');
    return `<tr><td>${n}</td><td class="v">${lab}</td><td class="v">${fmt(lo)}–${fmt(hi)} kg</td></tr>`;
  }).join('');
  return `<div class="tbl-wrap"><table class="tbl measures compact"><thead><tr><th>Zone</th><th>Vitesse moy.</th><th>Charge</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
