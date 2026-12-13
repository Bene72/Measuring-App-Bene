// Suivi du disque (haltéro) par corrélation d'image.
// On travaille sur une image réduite et floutée où le disque fait ~14 px de rayon :
// les logos sont gommés, ce qui rend le suivi peu sensible à la rotation de la barre.

export const PLATE_R_SMALL = 14;

/** Convertit un canvas en niveaux de gris flouté (Float32Array). */
export function grayFromCanvas(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  // flou boîte 3x3
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += g[yy * w + xx]; c++;
        }
      }
      o[y * w + x] = s / c;
    }
  }
  return o;
}

export class PlateTracker {
  /** cx, cy, r : centre et rayon du disque dans l'image réduite */
  init(gray, w, h, cx, cy, r) {
    this.w = w; this.h = h; this.r = r;
    const R = Math.round(r * 1.1);
    const G = 21; // grille 21x21 d'échantillons
    this.off = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      this.off.push([Math.round(-R + (2 * R * i) / (G - 1)), Math.round(-R + (2 * R * j) / (G - 1))]);
    }
    this.R = R;
    // profil radial (moyenne par anneau) : insensible à la rotation du disque
    this.rings = [];
    const fr = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.05, 1.2, 1.35];
    for (const f of fr) {
      const ring = [];
      const na = f === 0 ? 1 : 12;
      for (let a = 0; a < na; a++) {
        const th = (a / na) * Math.PI * 2;
        ring.push([Math.round(Math.cos(th) * f * r), Math.round(Math.sin(th) * f * r)]);
      }
      this.rings.push(ring);
    }
    this.x = cx; this.y = cy; this.vx = 0; this.vy = 0;
    this.tpl = this._sample(gray, Math.round(cx), Math.round(cy));
    this._norm(this.tpl);
    this.prof = this._norm(this._profile(gray, Math.round(cx), Math.round(cy)));
    this.lost = 0;
    return this;
  }

  _sample(g, cx, cy) {
    const out = new Float32Array(this.off.length);
    const { w, h } = this;
    for (let k = 0; k < this.off.length; k++) {
      const x = Math.min(w - 1, Math.max(0, cx + this.off[k][0]));
      const y = Math.min(h - 1, Math.max(0, cy + this.off[k][1]));
      out[k] = g[y * w + x];
    }
    return out;
  }

  _norm(a) {
    let m = 0; for (const v of a) m += v; m /= a.length;
    let s = 0; for (let i = 0; i < a.length; i++) { a[i] -= m; s += a[i] * a[i]; }
    s = Math.sqrt(s / a.length) || 1;
    for (let i = 0; i < a.length; i++) a[i] /= s;
    return a;
  }

  _profile(g, cx, cy) {
    const { w, h } = this;
    const out = new Float32Array(this.rings.length);
    this.rings.forEach((ring, k) => {
      let s = 0;
      for (const [dx, dy] of ring) {
        const x = Math.min(w - 1, Math.max(0, cx + dx)), y = Math.min(h - 1, Math.max(0, cy + dy));
        s += g[y * w + x];
      }
      out[k] = s / ring.length;
    });
    return out;
  }

  _profScore(g, cx, cy) {
    const p = this._profile(g, cx, cy);
    let m = 0; for (const v of p) m += v; m /= p.length;
    let ss = 0, st = 0;
    for (let k = 0; k < p.length; k++) { const d = p[k] - m; ss += d * d; st += d * this.prof[k]; }
    const sd = Math.sqrt(ss / p.length) || 1e-6;
    return st / (p.length * sd);
  }

  _score(g, cx, cy) {
    return 0.4 * this._gridScore(g, cx, cy) + 0.6 * this._profScore(g, cx, cy);
  }

  _gridScore(g, cx, cy) {
    const { w, h, off, tpl } = this;
    const N = off.length;
    let s = 0, ss = 0, st = 0;
    for (let k = 0; k < N; k++) {
      const x = cx + off[k][0], y = cy + off[k][1];
      const v = x < 0 || y < 0 || x >= w || y >= h ? 0 : g[y * w + x];
      s += v; ss += v * v; st += v * tpl[k];
    }
    const mean = s / N;
    const sd = Math.sqrt(Math.max(1e-6, ss / N - mean * mean));
    return st / (N * sd); // tpl est centré : la moyenne n'intervient pas
  }

  /** Cherche le disque dans la nouvelle image. Renvoie {x, y, score}. */
  update(g) {
    const px = this.x + this.vx, py = this.y + this.vy;
    const S = Math.round(Math.max(6, this.r * 1.2 + Math.hypot(this.vx, this.vy)) * (this.lost ? 2 : 1));
    let best = -2, bx = Math.round(px), by = Math.round(py);
    // passe grossière (pas de 2), puis fine
    for (let dy = -S; dy <= S; dy += 2) for (let dx = -S; dx <= S; dx += 2) {
      const sc = this._score(g, Math.round(px) + dx, Math.round(py) + dy);
      if (sc > best) { best = sc; bx = Math.round(px) + dx; by = Math.round(py) + dy; }
    }
    const cx0 = bx, cy0 = by;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const sc = this._score(g, cx0 + dx, cy0 + dy);
      if (sc > best) { best = sc; bx = cx0 + dx; by = cy0 + dy; }
    }
    // affinage sous-pixel (parabole)
    const fx = (a, b, c) => { const d = a - 2 * b + c; return d < 0 ? (0.5 * (a - c)) / d : 0; };
    const sx = fx(this._score(g, bx - 1, by), best, this._score(g, bx + 1, by));
    const sy = fx(this._score(g, bx, by - 1), best, this._score(g, bx, by + 1));
    const nx = bx + Math.max(-0.5, Math.min(0.5, sx)), ny = by + Math.max(-0.5, Math.min(0.5, sy));

    if (best < 0.35) {
      // perdu : on garde la prédiction, sans mettre à jour le modèle
      this.lost++;
      this.x = px; this.y = py; this.vx *= 0.7; this.vy *= 0.7;
      return { x: px, y: py, score: best };
    }
    this.lost = 0;
    this.vx = 0.6 * (nx - this.x) + 0.4 * this.vx;
    this.vy = 0.6 * (ny - this.y) + 0.4 * this.vy;
    this.x = nx; this.y = ny;
    if (best > 0.6) {
      // le modèle s'adapte doucement (rotation, lumière, flou de mouvement)
      const cur = this._norm(this._sample(g, bx, by));
      for (let k = 0; k < cur.length; k++) this.tpl[k] = 0.75 * this.tpl[k] + 0.25 * cur[k];
      this._norm(this.tpl);
      const cp = this._norm(this._profile(g, bx, by));
      for (let k = 0; k < cp.length; k++) this.prof[k] = 0.9 * this.prof[k] + 0.1 * cp[k];
      this._norm(this.prof);
    }
    return { x: nx, y: ny, score: best };
  }
}

/**
 * Prépare le suivi pour une vidéo de taille W x H.
 * plate = { cx, cy, r } en pixels de la vidéo d'origine.
 * Renvoie un objet avec step(source) -> {x, y, score} en pixels d'origine.
 */
export function createPlateFollower(W, H, plate) {
  const scale = Math.min(1, PLATE_R_SMALL / plate.r);
  const w = Math.max(16, Math.round(W * scale)), h = Math.max(16, Math.round(H * scale));
  const sx = w / W, sy = h / H;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tracker = new PlateTracker();
  let started = false;
  return {
    step(source) {
      ctx.drawImage(source, 0, 0, w, h);
      const g = grayFromCanvas(ctx, w, h);
      if (!started) {
        tracker.init(g, w, h, plate.cx * sx, plate.cy * sy, plate.r * sx);
        started = true;
        return { x: plate.cx, y: plate.cy, score: 1 };
      }
      const r = tracker.update(g);
      return { x: r.x / sx, y: r.y / sy, score: r.score };
    },
  };
}
