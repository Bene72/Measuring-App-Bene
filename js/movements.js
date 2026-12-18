// BEN&FIT · Analyse des reps — définition des mouvements et des critères
// Chaque critère : valeur mesurée -> cible (ok) / limite (warn) / à corriger (au-delà).
// Les seuils sont modifiables ici, c'est le fichier à ajuster selon ta façon de coacher.

const DEG = 180 / Math.PI;
const ang = (a, b, c) => {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  return d ? Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * DEG : NaN;
};
// Inclinaison du buste par rapport à la verticale (+ = vers l'avant, − = en arrière)
const torso = (tr, i) => Math.atan2((tr.Sh[i].x - tr.Hip[i].x) * tr.facing, tr.Hip[i].y - tr.Sh[i].y) * DEG;
const knee = (tr, i) => ang(tr.Hip[i], tr.Kn[i], tr.An[i]);
const elbow = (tr, i) => ang(tr.Sh[i], tr.El[i], tr.Wr[i]);
const hipAng = (tr, i) => ang(tr.Sh[i], tr.Hip[i], tr.Kn[i]);
const argBest = (arr, a, b, cmp) => { let k = a; for (let i = a; i <= b; i++) if (cmp(arr[i], arr[k])) k = i; return k; };
const argMax = (arr, a, b) => argBest(arr, a, b, (x, y) => x > y);
const argMin = (arr, a, b) => argBest(arr, a, b, (x, y) => x < y);
const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };
const clampI = (i, n) => Math.max(0, Math.min(n - 1, Math.round(i)));

const fmt = {
  deg: (v) => `${Math.round(v)}°`,
  cm: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} cm`,
  cmAbs: (v) => `${Math.round(v)} cm`,
  s: (v) => `${v.toFixed(1)} s`,
  ratio: (v) => v.toFixed(2),
  ms: (v) => `${v.toFixed(2)} m/s`,
  m: (v) => `${v.toFixed(2)} m`,
  cm1: (v) => `${Math.round(v)} cm`,
};

// Fin du maintien en haut, retour en position, vitesse max
function topAndReturn(rep, ctx, returnFrac) {
  const { barH, fps } = ctx, n = barH.length;
  const startH = barH[rep.start], peakH = barH[rep.peak];
  let topEnd = rep.peak;
  while (topEnd + 1 < n && barH[topEnd + 1] >= peakH - 0.03) topEnd++;
  const target = startH + returnFrac * (peakH - startH);
  let ret = Math.min(rep.end, n - 1);
  for (let k = topEnd; k <= Math.min(n - 1, rep.end + fps); k++) if (barH[k] <= target) { ret = k; break; }
  return { topEnd, ret, startH, peakH };
}

// Arraché / épaulé : du sol à la réception
function olyPull(rep, ctx) {
  const { tr, barH, hipH, vel, fps, bar } = ctx;
  const n = barH.length;
  const startH = barH[rep.start];
  let lift = rep.start;
  while (lift < rep.peak && barH[lift] < startH + 0.02) lift++;
  const pv = argMax(vel, lift, clampI(Math.min(rep.peak, lift + 1.6 * fps), n));
  let top = pv;
  const topLim = clampI(pv + 0.6 * fps, n - 1);
  while (top < topLim && vel[top] > 0) top++;
  // réception : barre au plus bas avant que l'athlète se relève
  let cat = top;
  for (let k = top; k <= clampI(top + 0.9 * fps, n); k++) {
    if (barH[k] < barH[cat]) cat = k;
    if (barH[k] > barH[cat] + 0.05) break;
  }
  let kneePass = lift;
  while (kneePass < pv && barH[kneePass] < (tr.floorY - tr.Kn[kneePass].y) / tr.ppm) kneePass++;
  const dx = (k) => ((bar[k].x - bar[lift].x) * tr.facing / tr.ppm) * 100; // + = vers l'avant
  let loop = 0;
  for (let k = pv; k <= cat; k++) loop = Math.max(loop, dx(k) - dx(pv));
  const db = barH[kneePass] - barH[lift];
  const elbArr = range(0, n - 1).map((i) => elbow(tr, i));
  const lockIdx = argMax(elbArr, cat, clampI(cat + 0.3 * fps, n));
  return {
    lift, pv, top, cat, kneePass, lockIdx, ret: cat,
    peakVel: vel[pv], maxH: barH[top], drop: (barH[top] - barH[cat]) * 100, turnover: (cat - top) / fps,
    dxKnee: dx(kneePass), loop, dxCatch: dx(cat),
    hipShoot: db > 0.05 ? (hipH[kneePass] - hipH[lift]) / db : NaN,
    catchDepth: ((tr.Hip[cat].y - tr.Kn[cat].y) / tr.ppm) * 100,
  };
}

// Push press / jeté : rack -> dip -> poussée
function dipDrive(rep, ctx) {
  const { tr, barH, vel, fps } = ctx;
  const n = barH.length;
  const lo = clampI(Math.max(rep.from ?? 0, rep.peak - 1.5 * fps), n);
  const dipBar = argMin(barH, lo, rep.peak); // point le plus bas de la barre avant la poussée
  let rack = dipBar;
  const lim = clampI(dipBar - 0.8 * fps, n);
  while (rack > lim && vel[rack - 1] < -0.05) rack--;
  if (rack > lim) rack--;
  const kneeArr = range(0, n - 1).map((i) => knee(tr, i));
  const dip = argMin(kneeArr, rack, clampI(dipBar + 0.15 * fps, n));
  const peakVel = Math.max(...vel.slice(dipBar, rep.peak + 1));
  const pv = argMax(vel, dipBar, rep.peak);
  return { rack, dip, dipBar, peakVel, peakVelIdx: pv };
}

const speedInfo = {
  id: 'peakVel', label: 'Vitesse max de la barre', unit: 'm/s', target: 'repère de fatigue', info: true, fmt: fmt.ms,
  compute: (m) => m.peakVel,
  infoText: (vals, reps) => {
    if (reps.length < 2) return 'une seule rep : pas de comparaison';
    const d = reps[reps.length - 1].velDrop;
    return d > 15 ? `baisse de ${Math.round(d)} % sur la série : fatigue` : `stable (${d > 0 ? '−' : '+'}${Math.abs(Math.round(d))} % sur la série)`;
  },
};

export const MOVEMENTS = {
  pushpress: {
    name: 'Push press',
    short: 'PUSH PRESS',
    kind: 'lift', group: 'Muscu', usesPlate: true,
    barJoint: 'Wr',
    repSignal: 'aboveShoulder',
    minAmp: 0.2,
    phases(rep, ctx) {
      const { tr, vel, fps } = ctx;
      return { ...dipDrive(rep, ctx), ...(() => {
        const n = ctx.barH.length;
        const { topEnd, ret } = topAndReturn(rep, ctx, 0.15);
        const elbArr = range(0, n - 1).map((i) => elbow(tr, i));
        const lock = argMax(elbArr, clampI(rep.peak - 0.2 * fps, n), topEnd);
        return { lock, topEnd, ret, lowering: (ret - topEnd) / fps };
      })() };
    },
    checks: [
      { id: 'torsoDip', label: 'Buste dans le dip', unit: '°', target: '≤ 4° de bascule', fmt: fmt.deg,
        compute: (m, { tr }) => Math.abs(torso(tr, m.dip) - torso(tr, m.rack)), ok: [0, 4], warn: [4, 7],
        cueWarn: 'le buste bascule un peu', cueFix: 'le buste part en avant dans le dip',
        drill: 'Dip vertical : talons au sol, buste droit, genoux vers l’avant. 3 dips à vide avant chaque série.' },
      { id: 'dipKnee', label: 'Profondeur du dip (genou)', unit: '°', target: '120–155°', fmt: fmt.deg,
        compute: (m, { tr }) => knee(tr, m.dip), ok: [120, 155], warn: [110, 165],
        cueWarn: 'dip un peu hors cible', cueFix: 'dip trop profond ou absent',
        drill: 'Dip court et sec : 10 à 15 cm, genou vers 130°, puis pousse tout de suite.' },
      { id: 'elbowLock', label: 'Coude au verrouillage', unit: '°', target: '≥ 168°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.lock), ok: [168, 181], warn: [160, 168],
        cueWarn: 's’arrête juste avant le verrouillage', cueFix: 'bras pas verrouillés en haut',
        drill: 'Finis le verrouillage : pousse jusqu’à ce que les biceps touchent les oreilles, tiens 1 s.' },
      { id: 'armTop', label: 'Bras en haut (vs verticale)', unit: '°', target: '≤ 6°', fmt: fmt.deg,
        compute: (m, { tr }) => Math.atan2(Math.abs(tr.Wr[m.lock].x - tr.Sh[m.lock].x), tr.Sh[m.lock].y - tr.Wr[m.lock].y) * DEG, ok: [0, 6], warn: [6, 10],
        cueWarn: 'barre un peu devant', cueFix: 'barre finit devant la tête',
        drill: 'Passe la tête sous la barre : en haut, poignets au-dessus des épaules, barre au-dessus de la nuque.' },
      { id: 'barMidfoot', label: 'Barre vs milieu du pied (en haut)', unit: 'cm', target: '± 5 cm', fmt: fmt.cm, needsFeet: true,
        compute: (m, { tr }) => tr.feetVisible ? ((tr.Wr[m.lock].x - tr.midfootX[m.lock]) * tr.facing / tr.ppm) * 100 : NaN, ok: [-5, 5], warn: [-9, 9],
        cueWarn: 'barre légèrement décalée', cueFix: 'barre loin du milieu du pied',
        drill: 'Trajet vertical : pense « barre au-dessus des lacets » du début à la fin.' },
      { id: 'leanTop', label: 'Cambrure en haut', unit: '°', target: '≤ 6° en arrière', fmt: fmt.deg,
        compute: (m, { tr }) => -torso(tr, m.lock), ok: [-6, 6], warn: [-9, 10],
        cueWarn: 'légère cambrure', cueFix: 'bas du dos cambré en haut',
        drill: 'Gainage en haut : serre fessiers et abdos au verrouillage, côtes rentrées.' },
      { id: 'forearmRack', label: 'Avant-bras au rack', unit: '°', target: '≤ 20° de la verticale', fmt: fmt.deg,
        compute: (m, { tr }) => Math.atan2(Math.abs(tr.Wr[m.rack].x - tr.El[m.rack].x), Math.abs(tr.El[m.rack].y - tr.Wr[m.rack].y)) * DEG, ok: [0, 20], warn: [20, 30],
        cueWarn: 'coudes un peu décalés', cueFix: 'coudes pas sous les poignets',
        drill: 'Rack : coudes juste sous les poignets, avant-bras verticaux avant de lancer le dip.' },
      { id: 'lowering', label: 'Descente', unit: 's', target: '1,0–2,5 s', fmt: fmt.s,
        compute: (m) => m.lowering, ok: [1.0, 2.5], warn: [0.7, 3.5],
        cueWarn: 'descente un peu rapide', cueFix: 'descente trop rapide',
        drill: 'Descente contrôlée : ramène la barre aux épaules en 1 à 2 s, amortis avec les jambes.' },
      speedInfo,
    ],
  },

  deadlift: {
    name: 'Soulevé de terre',
    short: 'DEADLIFT',
    kind: 'lift', group: 'Muscu', usesPlate: true,
    barJoint: 'Wr',
    repSignal: 'barUp',
    minAmp: 0.25,
    phases(rep, ctx) {
      const { tr, barH, hipH, vel, fps } = ctx;
      const n = barH.length;
      const { topEnd, ret, startH, peakH } = topAndReturn(rep, ctx, 0.1);
      let lift = rep.start;
      while (lift < rep.peak && barH[lift] < startH + 0.02) lift++;
      let third = lift;
      while (third < rep.peak && barH[third] < startH + (peakH - startH) / 3) third++;
      const hipArr = range(0, n - 1).map((i) => hipAng(tr, i));
      const lock = argMax(hipArr, clampI(rep.peak - 0.2 * fps, n), topEnd);
      const db = barH[third] - barH[lift];
      const peakVel = Math.max(...vel.slice(rep.start, rep.peak + 1));
      return { lift, third, lock, topEnd, ret, peakVel, hipShoot: db > 0.02 ? (hipH[third] - hipH[lift]) / db : NaN, lowering: (ret - topEnd) / fps };
    },
    checks: [
      { id: 'hipShoot', label: 'Hanches vs barre au décollage', unit: '', target: '≤ 1,3 (hanches et barre ensemble)', fmt: fmt.ratio,
        compute: (m) => m.hipShoot, ok: [0, 1.3], warn: [1.3, 1.7],
        cueWarn: 'les hanches montent un peu avant la barre', cueFix: 'les hanches partent avant la barre',
        drill: 'Pousse le sol : au décollage, hanches et épaules montent à la même vitesse. Pense « jambes d’abord ».' },
      { id: 'shoulderBar', label: 'Épaules vs barre au départ', unit: 'cm', target: '0 à +10 cm devant', fmt: fmt.cm,
        compute: (m, { tr }) => ((tr.Sh[m.lift].x - tr.Wr[m.lift].x) * tr.facing / tr.ppm) * 100, ok: [0, 10], warn: [-3, 15],
        cueWarn: 'position des épaules à ajuster', cueFix: 'épaules mal placées par rapport à la barre',
        drill: 'Placement : épaules juste devant la barre, bras verticaux, dos gainé avant de tirer.' },
      { id: 'barPath', label: 'Barre vs milieu du pied (trajet)', unit: 'cm', target: '≤ 6 cm d’écart', fmt: fmt.cmAbs, needsFeet: true,
        compute: (m, { tr }) => {
          if (!tr.feetVisible) return NaN;
          let mx = 0;
          for (let i = m.lift; i <= m.lock; i++) mx = Math.max(mx, Math.abs(tr.Wr[i].x - tr.midfootX[i]));
          return (mx / tr.ppm) * 100;
        }, ok: [0, 6], warn: [6, 10],
        cueWarn: 'barre qui s’écarte un peu', cueFix: 'barre loin des jambes',
        drill: 'Barre collée : fais-la glisser contre les tibias puis les cuisses, dorsaux serrés.' },
      { id: 'hipLock', label: 'Hanches au verrouillage', unit: '°', target: '≥ 168°', fmt: fmt.deg,
        compute: (m, { tr }) => hipAng(tr, m.lock), ok: [168, 181], warn: [158, 168],
        cueWarn: 'verrouillage presque complet', cueFix: 'hanches pas verrouillées',
        drill: 'Finis avec les fessiers : debout, hanches sous les épaules, sans te pencher en arrière.' },
      { id: 'kneeLock', label: 'Genoux au verrouillage', unit: '°', target: '≥ 165°', fmt: fmt.deg,
        compute: (m, { tr }) => knee(tr, m.lock), ok: [165, 181], warn: [155, 165],
        cueWarn: 'genoux presque tendus', cueFix: 'genoux restés fléchis en haut',
        drill: 'Tends les genoux en haut en même temps que tu verrouilles les hanches.' },
      { id: 'leanTop', label: 'Hyperextension en haut', unit: '°', target: '≤ 6° en arrière', fmt: fmt.deg,
        compute: (m, { tr }) => -torso(tr, m.lock), ok: [-8, 6], warn: [-12, 10],
        cueWarn: 'tu te penches un peu en arrière', cueFix: 'hyperextension en haut',
        drill: 'Debout, c’est fini : pas besoin de partir en arrière, gaine les abdos en haut.' },
      { id: 'lowering', label: 'Descente', unit: 's', target: '0,6–3 s', fmt: fmt.s,
        compute: (m) => m.lowering, ok: [0.6, 3], warn: [0.35, 4],
        cueWarn: 'descente rapide', cueFix: 'barre lâchée à la descente',
        drill: 'Accompagne la barre : hanches en arrière d’abord, puis plie les genoux une fois la barre sous les genoux.' },
      speedInfo,
    ],
  },

  squat: {
    name: 'Back squat',
    short: 'BACK SQUAT',
    kind: 'lift', group: 'Muscu', usesPlate: true,
    barJoint: 'Sh',
    repSignal: 'hipDown',
    minAmp: 0.15,
    phases(rep, ctx) {
      const { tr, vel, fps } = ctx;
      const n = vel.length;
      const bottom = rep.peak;
      const kneeArr = range(0, n - 1).map((i) => knee(tr, i));
      const lock = argMax(kneeArr, clampI(rep.end - 0.3 * fps, n), clampI(rep.end + 0.5 * fps, n));
      const peakVel = Math.max(...vel.slice(bottom, rep.end + 1));
      return { bottom, lock, peakVel, descent: (bottom - rep.start) / fps, start: rep.start, end: rep.end };
    },
    checks: [
      { id: 'depth', label: 'Profondeur (hanche vs genou)', unit: 'cm', target: '≥ 0 (parallèle cassée)', fmt: fmt.cm,
        compute: (m, { tr }) => ((tr.Hip[m.bottom].y - tr.Kn[m.bottom].y) / tr.ppm) * 100, ok: [0, 60], warn: [-6, 0],
        cueWarn: 'juste à la parallèle', cueFix: 'pas assez profond',
        drill: 'Profondeur : descends jusqu’à ce que le pli de hanche passe sous le genou. Box squat si besoin.' },
      { id: 'torsoBottom', label: 'Buste en bas', unit: '°', target: '≤ 50° vers l’avant', fmt: fmt.deg,
        compute: (m, { tr }) => torso(tr, m.bottom), ok: [-10, 50], warn: [50, 60],
        cueWarn: 'buste assez penché', cueFix: 'buste trop penché en bas',
        drill: 'Poitrine haute : coudes sous la barre, regard devant, pousse le haut du dos dans la barre.' },
      { id: 'barMidfoot', label: 'Barre vs milieu du pied', unit: 'cm', target: '≤ 6 cm d’écart', fmt: fmt.cmAbs, needsFeet: true,
        compute: (m, { tr }) => {
          if (!tr.feetVisible) return NaN;
          let mx = 0;
          for (let i = m.start; i <= m.end; i++) mx = Math.max(mx, Math.abs(tr.Sh[i].x - tr.midfootX[i]));
          return (mx / tr.ppm) * 100;
        }, ok: [0, 6], warn: [6, 10],
        cueWarn: 'barre un peu décalée', cueFix: 'barre qui sort du milieu du pied',
        drill: 'Équilibre : poids sur tout le pied, la barre monte et descend au-dessus du milieu du pied.' },
      { id: 'heel', label: 'Talons', unit: 'cm', target: '≤ 2 cm de décollement', fmt: fmt.cmAbs, needsFeet: true,
        compute: (m, { tr }) => {
          if (!tr.feetVisible) return NaN;
          let mn = Infinity;
          for (let i = m.start; i <= m.end; i++) mn = Math.min(mn, tr.He[i].y);
          return Math.max(0, ((tr.He[m.start].y - mn) / tr.ppm) * 100);
        }, ok: [0, 2], warn: [2, 4],
        cueWarn: 'talons légers', cueFix: 'talons qui décollent',
        drill: 'Talons au sol : travaille la mobilité de cheville, ou squatte avec des chaussures d’haltéro.' },
      { id: 'kneeLock', label: 'Genoux en haut', unit: '°', target: '≥ 165°', fmt: fmt.deg,
        compute: (m, { tr }) => knee(tr, m.lock), ok: [165, 181], warn: [155, 165],
        cueWarn: 'presque debout', cueFix: 'pas complètement debout',
        drill: 'Finis chaque rep debout, genoux et hanches tendus, avant de redescendre.' },
      { id: 'descent', label: 'Descente', unit: 's', target: '1–3,5 s', fmt: fmt.s,
        compute: (m) => m.descent, ok: [1, 3.5], warn: [0.6, 5],
        cueWarn: 'descente rapide', cueFix: 'descente non contrôlée',
        drill: 'Descente contrôlée : 2 s pour descendre, puis remonte fort.' },
      speedInfo,
    ],
  },
  // ------------------------------------------------------------------ HALTÉRO
  snatch: {
    name: 'Arraché',
    short: 'ARRACHÉ',
    kind: 'lift', group: 'Haltéro', usesPlate: true, oly: true,
    barJoint: 'Wr', repSignal: 'barUp', minAmp: 0.5, openEnd: true,
    phases: (rep, ctx) => olyPull(rep, ctx),
    checks: [],
  },
  clean: {
    name: 'Épaulé',
    short: 'ÉPAULÉ',
    kind: 'lift', group: 'Haltéro', usesPlate: true, oly: true,
    barJoint: 'Wr', repSignal: 'barUp', minAmp: 0.4, openEnd: true,
    phases: (rep, ctx) => olyPull(rep, ctx),
    checks: [],
  },
  jerk: {
    name: 'Jeté',
    short: 'JETÉ',
    kind: 'lift', group: 'Haltéro', usesPlate: true, oly: true,
    barJoint: 'Wr', repSignal: 'aboveShoulder', minAmp: 0.25, openEnd: true,
    phases(rep, ctx) {
      const { tr, barH, vel, fps } = ctx;
      const n = barH.length;
      const dd = dipDrive(rep, ctx);
      let top = dd.peakVelIdx;
      const topLim = clampI(top + 0.6 * fps, n - 1);
      while (top < topLim && vel[top] > 0) top++;
      let cat = top;
      for (let k = top; k <= clampI(top + 0.7 * fps, n); k++) {
        if (barH[k] < barH[cat]) cat = k;
        if (barH[k] > barH[cat] + 0.05) break;
      }
      // verrouillage : coude le plus tendu autour de la réception
      const elbArr = range(0, n - 1).map((i) => elbow(tr, i));
      const lock = argMax(elbArr, cat, clampI(cat + 0.4 * fps, n));
      return { ...dd, top, cat, lock, ret: cat, maxH: barH[top], drive: (barH[top] - barH[dd.dipBar]) * 100,
        drop: (barH[top] - barH[cat]) * 100, turnover: (cat - top) / fps };
    },
    checks: [],
  },

  // ------------------------------------------------------------------ SAUTS
  cmj: {
    name: 'Counter jump (CMJ)',
    short: 'COUNTER JUMP',
    kind: 'jump', group: 'Sauts', usesPlate: false,
    checks: [],
  },
};

export const MOVEMENT_LIST = []; // rempli en fin de fichier

// ------------------------------------------------------------------ critères haltéro
const olyCommon = [
  { id: 'hipShoot', label: 'Hanches vs barre (1er tirage)', unit: '', target: '≤ 1,3', fmt: fmt.ratio,
    compute: (m) => m.hipShoot, ok: [0, 1.3], warn: [1.3, 1.7],
    cueWarn: 'les hanches montent un peu vite', cueFix: 'les hanches partent avant la barre',
    drill: 'Décollage : garde le même angle de dos jusqu’aux genoux. Tirage lent du sol, puis accélère.' },
  { id: 'dxKnee', label: 'Barre au passage des genoux', unit: 'cm', target: '0 à −10 cm (vers toi)', fmt: fmt.cm,
    compute: (m) => m.dxKnee, ok: [-10, 1], warn: [-14, 4],
    cueWarn: 'barre à surveiller au genou', cueFix: 'barre qui part devant au 1er tirage',
    drill: '1er tirage : ramène la barre vers toi en décollant (dorsaux serrés), elle doit frôler les tibias.' },
  { id: 'loop', label: 'Barre qui s’éloigne après l’extension', unit: 'cm', target: '≤ 8 cm', fmt: fmt.cm1,
    compute: (m) => m.loop, ok: [-50, 8], warn: [8, 13],
    cueWarn: 'boucle un peu large', cueFix: 'la barre part devant après l’extension',
    drill: 'Extension : contact barre-hanches, puis tire les coudes hauts et vers l’arrière pour garder la barre près du corps.' },
  { id: 'dxCatch', label: 'Réception vs départ', unit: 'cm', target: '−15 à +3 cm', fmt: fmt.cm,
    compute: (m) => m.dxCatch, ok: [-15, 3], warn: [-22, 8],
    cueWarn: 'réception un peu décalée', cueFix: 'réception loin de la position de départ',
    drill: 'Réception : reçois la barre au-dessus du milieu du pied. Si elle finit devant, la barre est partie devant au 2e tirage.' },
];
const olyInfo = [
  speedInfo,
  { id: 'maxH', label: 'Hauteur max de la barre', unit: 'm', target: 'repère', info: true, fmt: fmt.m, compute: (m) => m.maxH,
    infoText: (v) => { const x = v.filter(Number.isFinite); return x.length ? `meilleure : ${Math.max(...x).toFixed(2)} m` : ''; } },
  { id: 'drop', label: 'Chute sous la barre', unit: 'cm', target: 'repère', info: true, fmt: fmt.cm1, compute: (m) => m.drop,
    infoText: () => 'de la hauteur max à la réception' },
  { id: 'turnover', label: 'Temps pour passer sous la barre', unit: 's', target: 'repère', info: true, fmt: (v) => `${v.toFixed(2)} s`, compute: (m) => m.turnover,
    infoText: () => 'de la hauteur max à la réception' },
];
MOVEMENTS.snatch.checks = [
  ...olyCommon,
  { id: 'elbowLock', label: 'Bras verrouillés à la réception', unit: '°', target: '≥ 165°', fmt: fmt.deg,
    compute: (m, { tr }) => elbow(tr, m.lockIdx), ok: [165, 181], warn: [155, 165],
    cueWarn: 'bras presque verrouillés', cueFix: 'bras pas verrouillés (press-out)',
    drill: 'Punch : verrouille les bras en passant sous la barre, pas après. Travaille l’arraché en suspension et le drop snatch.' },
  { id: 'catchDepth', label: 'Profondeur de réception', unit: 'cm', target: 'repère', info: true, fmt: fmt.cm,
    compute: (m) => m.catchDepth, infoText: (v) => v.some((x) => x > 0) ? 'réception en squat complet' : 'réception haute (power)' },
  ...olyInfo,
];
MOVEMENTS.clean.checks = [
  ...olyCommon,
  { id: 'catchDepth', label: 'Profondeur de réception', unit: 'cm', target: 'repère', info: true, fmt: fmt.cm,
    compute: (m) => m.catchDepth, infoText: (v) => v.some((x) => x > 0) ? 'réception en squat complet' : 'réception haute (power)' },
  ...olyInfo,
];
MOVEMENTS.jerk.checks = [
  { id: 'torsoDip', label: 'Buste dans le dip', unit: '°', target: '≤ 4° de bascule', fmt: fmt.deg,
    compute: (m, { tr }) => Math.abs(torso(tr, m.dip) - torso(tr, m.rack)), ok: [0, 4], warn: [4, 7],
    cueWarn: 'le buste bascule un peu', cueFix: 'le buste part en avant dans le dip',
    drill: 'Dip vertical : talons au sol, buste droit, la barre doit descendre droit.' },
  { id: 'dipKnee', label: 'Profondeur du dip (genou)', unit: '°', target: '115–150°', fmt: fmt.deg,
    compute: (m, { tr }) => knee(tr, m.dip), ok: [115, 150], warn: [105, 160],
    cueWarn: 'dip un peu hors cible', cueFix: 'dip trop profond ou trop court',
    drill: 'Dip : 10 % de ta taille environ, rapide, et pousse sans pause en bas.' },
  { id: 'elbowLock', label: 'Bras verrouillés à la réception', unit: '°', target: '≥ 165°', fmt: fmt.deg,
    compute: (m, { tr }) => elbow(tr, m.lock), ok: [165, 181], warn: [155, 165],
    cueWarn: 'bras presque verrouillés', cueFix: 'bras pas verrouillés (press-out)',
    drill: 'Passe sous la barre en verrouillant : pense « je me pousse sous la barre », pas « je pousse la barre ».' },
  { id: 'armTop', label: 'Barre au-dessus de la tête (vs verticale)', unit: '°', target: '≤ 8°', fmt: fmt.deg,
    compute: (m, { tr }) => Math.atan2(Math.abs(tr.Wr[m.lock].x - tr.Sh[m.lock].x), tr.Sh[m.lock].y - tr.Wr[m.lock].y) * DEG, ok: [0, 8], warn: [8, 13],
    cueWarn: 'barre un peu devant', cueFix: 'barre devant la tête à la réception',
    drill: 'Tête à travers les bras à la réception : barre au-dessus de la nuque.' },
  speedInfo,
  { id: 'drive', label: 'Hauteur de poussée', unit: 'cm', target: 'repère', info: true, fmt: fmt.cm1, compute: (m) => m.drive,
    infoText: () => 'du bas du dip au point le plus haut' },
  olyInfo[2], olyInfo[3],
];

// ------------------------------------------------------------------ images clés et mesures
// conStart → conEnd : phase de montée (concentrique). bottom / top : positions basse et haute.
const KEYS = {
  pushpress: { f: (m) => ({ conStart: m.dipBar, conEnd: m.lock, bottom: m.dip, top: m.lock }), labels: ['Bas du dip', 'Vitesse max', 'Verrouillage'] },
  deadlift: { f: (m) => ({ conStart: m.lift, conEnd: m.lock, bottom: m.lift, top: m.lock }), labels: ['Décollage', 'Vitesse max', 'Verrouillage'] },
  squat: { f: (m) => ({ conStart: m.bottom, conEnd: m.lock, bottom: m.bottom, top: m.lock }), labels: ['Bas du squat', 'Vitesse max', 'Debout'] },
  snatch: { f: (m) => ({ conStart: m.lift, conEnd: m.top, bottom: m.lift, top: m.cat }), labels: ['Décollage', 'Vitesse max', 'Réception'] },
  clean: { f: (m) => ({ conStart: m.lift, conEnd: m.top, bottom: m.lift, top: m.cat }), labels: ['Décollage', 'Vitesse max', 'Réception'] },
  jerk: { f: (m) => ({ conStart: m.dipBar, conEnd: m.top, bottom: m.dip, top: m.lock }), labels: ['Bas du dip', 'Vitesse max', 'Réception'] },
};
for (const [id, k] of Object.entries(KEYS)) { MOVEMENTS[id].keys = k.f; MOVEMENTS[id].keyLabels = k.labels; }
MOVEMENTS.cmj.keyLabels = ['Bas du contre-mouvement', 'Décollage', 'Sommet du saut'];

// ------------------------------------------------------------------ exercices correctifs (dosage)
export const DOSE = {
  torsoDip: '3 × 5 dips à vide, puis 3 × 3 dip + poussée légère',
  dipKnee: '3 × 5 dips arrêtés 2 s en bas, barre légère',
  elbowLock: '3 × 5 push press + 2 s de tenue bras verrouillés',
  armTop: '3 × 30 s de tenue barre au-dessus de la tête, prise large',
  barMidfoot: '3 × 5 reps à 60 %, en pensant « barre au-dessus des lacets »',
  leanTop: '3 × 30 s de gainage hollow + 3 × 5 reps légères, fessiers serrés en haut',
  forearmRack: '2 × 60 s de mobilité rack (barre en front squat)',
  lowering: '3 × 5 reps avec descente en 2 s',
  hipShoot: '3 × 4 tirages lents jusqu’aux genoux (2 s) à 70 %',
  shoulderBar: '3 × 3 tirages avec pause 2 s juste après le décollage',
  barPath: '3 × 5 RDL barre collée aux cuisses, à 60 %',
  hipLock: '3 × 8 hip thrust, 2 s de tenue en haut',
  kneeLock: '3 × 5 reps légères en finissant debout 1 s',
  depth: '3 × 5 box squat à hauteur de parallèle, à 60 %',
  torsoBottom: '3 × 5 squats tempo 3 s de descente, poitrine haute, à 60 %',
  heel: '2 × 60 s de mobilité cheville genou au mur, chaque côté',
  descent: '3 × 5 squats tempo 2-0-X (2 s de descente)',
  dxKnee: '3 × 3 tirages arrêtés au genou (2 s), à 70 %',
  loop: '3 × 3 tirages hauts coudes vers l’arrière, à 70 %',
  dxCatch: '3 × 3 réceptions (drop) légères, pieds au même endroit',
};
export const DEFAULT_DRILLS = {
  pushpress: ['3 × 5 dips + poussée à vide|Dip et poussée', '3 × 5 strict press à 60 %|Force de bras', '3 × 30 s de tenue au-dessus de la tête|Stabilité en haut'],
  deadlift: ['3 × 5 RDL à 60 %|Charnière de hanche', '3 × 3 tirages arrêtés au genou|Position au décollage', '3 × 8 hip thrust|Verrouillage'],
  squat: ['3 × 5 squats tempo 3 s à 60 %|Contrôle', '3 × 5 squats arrêtés 2 s en bas|Position basse', '2 × 60 s de mobilité cheville|Mobilité'],
  snatch: ['3 × 3 arrachés en suspension|Vitesse sous la barre', '3 × 3 tirages d’arraché à 90 %|Extension', '3 × 3 overhead squats|Réception'],
  clean: ['3 × 3 épaulés en suspension|Vitesse sous la barre', '3 × 3 tirages d’épaulé à 90 %|Extension', '3 × 3 front squats|Réception'],
  jerk: ['3 × 3 push jerks|Dip et poussée', '3 × 3 jerk dips arrêtés|Dip', '3 × 30 s de tenue en fente bras tendus|Réception'],
  cmj: ['4 × 3 squat jumps, récupération complète|Puissance', '3 × 5 drop jumps (boîte 30 cm)|Réactivité', '3 × 20 s de pogo jumps|Raideur cheville'],
};


// ------------------------------------------------------------------ SALLE DE SPORT (exercices de base)
// Phases génériques : chaque rep = aller (phase A) → maintien → retour (phase B), calculées dans analysis.js (rep.split).
function gymBase(rep, ctx, firstConcentric) {
  const { vel, fps } = ctx;
  const { a0, a1, b0, b1 } = rep.split;
  const conc = firstConcentric ? [a0, a1] : [b0, b1];
  const ecc = firstConcentric ? [b0, b1] : [a0, a1];
  let pv = conc[0];
  for (let i = conc[0]; i <= conc[1]; i++) if (vel[i] > vel[pv]) pv = i;
  return {
    start: rep.start, end: rep.end, peak: rep.peak,
    bottomIdx: firstConcentric ? rep.start : rep.peak, topIdx: firstConcentric ? rep.peak : rep.end,
    conStart: conc[0], conEnd: conc[1], peakVel: vel[pv], peakVelIdx: pv,
    concT: (conc[1] - conc[0]) / fps, holdT: Math.max(0, b0 - a1) / fps, lowering: (ecc[1] - ecc[0]) / fps,
    ret: rep.end, lock: firstConcentric ? rep.peak : rep.end, bottom: firstConcentric ? rep.start : rep.peak,
    top: firstConcentric ? rep.peak : rep.end,
  };
}
const rangeOf = (fn, a, b) => { let mn = Infinity, mx = -Infinity; for (let i = a; i <= b; i++) { const v = fn(i); if (v < mn) mn = v; if (v > mx) mx = v; } return mx - mn; };
const minOf = (fn, a, b) => { let mn = Infinity; for (let i = a; i <= b; i++) mn = Math.min(mn, fn(i)); return mn; };
const maxOf = (fn, a, b) => { let mx = -Infinity; for (let i = a; i <= b; i++) mx = Math.max(mx, fn(i)); return mx; };
const upperArm = (tr, i) => Math.atan2(Math.abs(tr.El[i].x - tr.Sh[i].x), tr.El[i].y - tr.Sh[i].y) * DEG; // 0 = bras le long du corps
const bodyLine = (tr, i) => ang(tr.Sh[i], tr.Hip[i], tr.An[i]);
const loweringCheck = (ok, warn, target) => ({ id: 'lowering', label: 'Temps de descente', unit: 's', target, fmt: fmt.s,
  compute: (m) => m.lowering, ok, warn, cueWarn: 'descente un peu rapide', cueFix: 'descente trop rapide',
  drill: `Descente contrôlée : compte « 1, 2 » pendant la descente (${target}).` });
const holdInfo = (label) => ({ id: 'holdT', label, unit: 's', target: 'repère', info: true, fmt: fmt.s, compute: (m) => m.holdT, infoText: () => 'pause entre l’aller et le retour' });
const concInfo = (label) => ({ id: 'concT', label, unit: 's', target: 'repère', info: true, fmt: fmt.s, compute: (m) => m.concT, infoText: () => 'phase de poussée / tirage' });

Object.assign(MOVEMENTS, {
  bench: {
    name: 'Développé couché', short: 'DÉVELOPPÉ COUCHÉ', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: true, gym: true,
    barJoint: 'Wr', repSignal: 'barDown', minAmp: 0.15, firstConcentric: false,
    phaseNames: ['Descente', 'Poitrine', 'Poussée'], curveLabel: 'Hauteur de la barre',
    phases(rep, ctx) { return gymBase(rep, ctx, false); },
    checks: [
      { id: 'elbowBottom', label: 'Amplitude (coude en bas)', unit: '°', target: '≤ 95°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.bottom), ok: [0, 95], warn: [95, 110], cueWarn: 'amplitude un peu courte', cueFix: 'la barre ne descend pas assez',
        drill: 'Amplitude complète : la barre vient toucher le bas des pectoraux à chaque rep.' },
      { id: 'elbowLock', label: 'Verrouillage en haut', unit: '°', target: '≥ 165°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.top), ok: [165, 181], warn: [155, 165], cueWarn: 'presque verrouillé', cueFix: 'bras pas tendus en haut',
        drill: 'Finis chaque rep bras tendus, barre au-dessus des épaules.' },
      { id: 'hipsDown', label: 'Fessiers sur le banc', unit: 'cm', target: '≤ 3 cm de décollement', fmt: fmt.cmAbs,
        compute: (m, { tr }) => (rangeOf((i) => tr.Hip[i].y, m.start, m.end) / tr.ppm) * 100, ok: [0, 3], warn: [3, 6], cueWarn: 'fessiers qui bougent', cueFix: 'fessiers qui décollent du banc',
        drill: 'Pieds ancrés, fessiers collés au banc : pousse avec les jambes vers l’arrière, pas vers le haut.' },
      loweringCheck([1.0, 3.5], [0.6, 5], '1 à 2 s'),
      holdInfo('Pause sur la poitrine'), concInfo('Temps de poussée'), speedInfo,
    ],
  },
  ohp: {
    name: 'Développé militaire', short: 'DÉVELOPPÉ MILITAIRE', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: true, gym: true,
    barJoint: 'Wr', repSignal: 'aboveShoulder', minAmp: 0.2, firstConcentric: true,
    phaseNames: ['Poussée', 'Verrouillage', 'Descente'], curveLabel: 'Barre vs épaules',
    phases(rep, ctx) { return gymBase(rep, ctx, true); },
    checks: [
      { id: 'noLegs', label: 'Sans élan des jambes', unit: '°', target: 'genou ≥ 165°', fmt: fmt.deg,
        compute: (m, { tr }) => minOf((i) => knee(tr, i), m.start, m.peak), ok: [165, 181], warn: [155, 165], cueWarn: 'léger élan', cueFix: 'tu t’aides des jambes',
        drill: 'Strict : genoux verrouillés, fessiers serrés. Si ça bloque, baisse la charge.' },
      { id: 'elbowLock', label: 'Coude au verrouillage', unit: '°', target: '≥ 168°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.peak), ok: [168, 181], warn: [160, 168], cueWarn: 'presque verrouillé', cueFix: 'bras pas verrouillés',
        drill: 'Pousse jusqu’à ce que les biceps touchent les oreilles, tiens 1 s.' },
      { id: 'armTop', label: 'Bras en haut (vs verticale)', unit: '°', target: '≤ 6°', fmt: fmt.deg,
        compute: (m, { tr }) => Math.atan2(Math.abs(tr.Wr[m.peak].x - tr.Sh[m.peak].x), tr.Sh[m.peak].y - tr.Wr[m.peak].y) * DEG, ok: [0, 6], warn: [6, 10],
        cueWarn: 'barre un peu devant', cueFix: 'barre finit devant la tête', drill: 'Passe la tête sous la barre en haut : poignets au-dessus des épaules.' },
      { id: 'leanBack', label: 'Cambrure', unit: '°', target: '≤ 8° en arrière', fmt: fmt.deg,
        compute: (m, { tr }) => -minOf((i) => torso(tr, i), m.start, m.end), ok: [-20, 8], warn: [8, 12],
        cueWarn: 'légère cambrure', cueFix: 'tu te cambres pour pousser', drill: 'Côtes rentrées, abdos et fessiers serrés pendant toute la poussée.' },
      loweringCheck([1.0, 3.5], [0.6, 5], '1 à 2 s'),
      concInfo('Temps de poussée'), speedInfo,
    ],
  },
  pullup: {
    name: 'Traction', short: 'TRACTION', kind: 'lift', group: 'Muscu', view: 'de profil ou de dos', usesPlate: false, gym: true,
    barJoint: 'Sh', repSignal: 'barUp', minAmp: 0.15, firstConcentric: true,
    phaseNames: ['Tirage', 'Haut', 'Descente'], curveLabel: 'Épaules au-dessus de la suspension',
    phases(rep, ctx) { return gymBase(rep, ctx, true); },
    checks: [
      { id: 'deadHang', label: 'Bras tendus en bas', unit: '°', target: '≥ 150°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.start), ok: [150, 181], warn: [135, 150], cueWarn: 'presque tendus', cueFix: 'tu ne repars pas bras tendus',
        drill: 'Repars de la suspension complète à chaque rep, épaules engagées.' },
      { id: 'chinOver', label: 'Menton au-dessus des mains', unit: 'cm', target: '≥ 0 cm', fmt: fmt.cm,
        compute: (m, { tr, frames }) => { const f = frames[m.peak]; if (!f || !f.lm) return NaN; const wy = (f.lm[15][1] + f.lm[16][1]) / 2; return ((wy - f.lm[0][1]) / tr.ppm) * 100 - 6; },
        ok: [0, 80], warn: [-6, 0], cueWarn: 'juste à la barre', cueFix: 'le menton ne passe pas la barre', drill: 'Tirage complet : poitrine vers la barre, coudes vers les hanches.' },
      { id: 'sway', label: 'Balancement des hanches', unit: 'cm', target: '≤ 10 cm', fmt: fmt.cmAbs,
        compute: (m, { tr }) => (rangeOf((i) => tr.Hip[i].x, m.start, m.end) / tr.ppm) * 100, ok: [0, 10], warn: [10, 18], cueWarn: 'un peu d’élan', cueFix: 'tu prends de l’élan (kipping)',
        drill: 'Corps gainé, jambes serrées et légèrement devant : pas de balancier.' },
      loweringCheck([1.0, 4], [0.6, 5], '1 à 2 s'),
      holdInfo('Pause en haut'), concInfo('Temps de tirage'), speedInfo,
    ],
  },
  pushup: {
    name: 'Pompe', short: 'POMPE', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: false, gym: true,
    barJoint: 'Sh', repSignal: 'barDown', minAmp: 0.08, firstConcentric: false,
    phaseNames: ['Descente', 'Bas', 'Poussée'], curveLabel: 'Hauteur des épaules',
    phases(rep, ctx) { return gymBase(rep, ctx, false); },
    checks: [
      { id: 'depth', label: 'Profondeur (coude en bas)', unit: '°', target: '≤ 90°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.bottom), ok: [0, 90], warn: [90, 105], cueWarn: 'presque assez bas', cueFix: 'pas assez bas', drill: 'Descends jusqu’à ce que la poitrine frôle le sol (un poing sous la poitrine).' },
      { id: 'bodyLine', label: 'Corps aligné (gainage)', unit: '°', target: '≥ 165°', fmt: fmt.deg,
        compute: (m, { tr }) => minOf((i) => bodyLine(tr, i), m.start, m.end), ok: [165, 181], warn: [155, 165], cueWarn: 'bassin un peu bas ou haut', cueFix: 'corps cassé au bassin',
        drill: 'Gainage : fessiers et abdos serrés, épaules-bassin-chevilles sur une ligne. Planche 3 × 30 s.' },
      { id: 'elbowLock', label: 'Bras tendus en haut', unit: '°', target: '≥ 160°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.top), ok: [160, 181], warn: [150, 160], cueWarn: 'presque tendus', cueFix: 'tu ne remontes pas jusqu’en haut', drill: 'Remonte jusqu’à bras tendus à chaque rep.' },
      loweringCheck([0.8, 3], [0.5, 4], '1 s environ'),
      concInfo('Temps de poussée'), speedInfo,
    ],
  },
  curl: {
    name: 'Curl biceps', short: 'CURL BICEPS', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: false, gym: true,
    barJoint: 'Wr', repSignal: 'relShoulder', minAmp: 0.15, firstConcentric: true,
    phaseNames: ['Montée', 'Serrage', 'Descente'], curveLabel: 'Haltère vs épaule',
    phases(rep, ctx) { return gymBase(rep, ctx, true); },
    checks: [
      { id: 'fullExt', label: 'Bras tendu en bas', unit: '°', target: '≥ 150°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.start), ok: [150, 181], warn: [135, 150], cueWarn: 'presque tendu', cueFix: 'tu ne tends pas le bras en bas', drill: 'Amplitude complète : bras tendu en bas à chaque rep.' },
      { id: 'fullCurl', label: 'Flexion complète en haut', unit: '°', target: '≤ 60°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.peak), ok: [0, 60], warn: [60, 75], cueWarn: 'presque en haut', cueFix: 'tu ne montes pas jusqu’en haut', drill: 'Monte l’haltère jusqu’à l’épaule, serre 1 s.' },
      { id: 'elbowPinned', label: 'Coude fixe', unit: '°', target: '≤ 20° de bras en avant', fmt: fmt.deg,
        compute: (m, { tr }) => maxOf((i) => upperArm(tr, i), m.start, m.end), ok: [0, 20], warn: [20, 30], cueWarn: 'coude qui avance', cueFix: 'le coude part en avant',
        drill: 'Coude collé au corps : seul l’avant-bras bouge. Essaie dos au mur.' },
      { id: 'noSwing', label: 'Pas de balancier du buste', unit: '°', target: '≤ 8°', fmt: fmt.deg,
        compute: (m, { tr }) => rangeOf((i) => torso(tr, i), m.start, m.end), ok: [0, 8], warn: [8, 14], cueWarn: 'petit balancier', cueFix: 'tu balances le buste', drill: 'Buste immobile : baisse la charge plutôt que de tricher avec le dos.' },
      loweringCheck([1.5, 4], [1.0, 5], '2 s'),
      holdInfo('Serrage en haut'), concInfo('Temps de montée'), speedInfo,
    ],
  },
  row: {
    name: 'Rowing', short: 'ROWING', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: false, gym: true,
    barJoint: 'Wr', repSignal: 'barUp', minAmp: 0.12, firstConcentric: true,
    phaseNames: ['Tirage', 'Serrage', 'Descente'], curveLabel: 'Hauteur de l’haltère',
    phases(rep, ctx) { return gymBase(rep, ctx, true); },
    checks: [
      { id: 'stretch', label: 'Étirement complet en bas', unit: '°', target: '≥ 150°', fmt: fmt.deg,
        compute: (m, { tr }) => elbow(tr, m.start), ok: [150, 181], warn: [135, 150], cueWarn: 'presque tendu', cueFix: 'tu ne relâches pas en bas', drill: 'Laisse le bras se tendre en bas, épaule vers le sol.' },
      { id: 'toHip', label: 'Haltère jusqu’à la hanche', unit: 'cm', target: '≤ 10 cm sous la hanche', fmt: fmt.cmAbs,
        compute: (m, { tr }) => Math.max(0, ((tr.Wr[m.peak].y - tr.Hip[m.peak].y) / tr.ppm) * 100), ok: [0, 10], warn: [10, 18], cueWarn: 'tirage un peu court', cueFix: 'tirage trop court', drill: 'Tire le coude vers la hanche, pas vers le plafond.' },
      { id: 'torsoStill', label: 'Buste stable', unit: '°', target: '≤ 10° de variation', fmt: fmt.deg,
        compute: (m, { tr }) => rangeOf((i) => torso(tr, i), m.start, m.end), ok: [0, 10], warn: [10, 18], cueWarn: 'le buste se relève un peu', cueFix: 'le buste se relève au tirage',
        drill: 'Poitrine basse et immobile pendant tout le tirage. Appui sur un banc si besoin.' },
      { id: 'hipsStill', label: 'Hanches immobiles', unit: 'cm', target: '≤ 5 cm', fmt: fmt.cmAbs,
        compute: (m, { tr }) => (rangeOf((i) => tr.Hip[i].y, m.start, m.end) / tr.ppm) * 100, ok: [0, 5], warn: [5, 9], cueWarn: 'hanches qui bougent', cueFix: 'tu t’aides des hanches', drill: 'Hanches fixes : seul le bras bouge.' },
      loweringCheck([1.0, 3.5], [0.6, 5], '1 à 2 s'),
      holdInfo('Serrage en haut'), concInfo('Temps de tirage'), speedInfo,
    ],
  },
});
const GYM_KEYS = (m) => ({ conStart: m.conStart, conEnd: m.conEnd, bottom: m.bottomIdx, top: m.topIdx });
for (const id of ['bench', 'ohp', 'pullup', 'pushup', 'curl', 'row']) {
  MOVEMENTS[id].keys = GYM_KEYS;
  MOVEMENTS[id].keyLabels = { bench: ['Barre sur la poitrine', 'Vitesse max', 'Bras tendus'], ohp: ['Départ', 'Vitesse max', 'Verrouillage'], pullup: ['Suspension', 'Vitesse max', 'En haut'],
    pushup: ['En bas', 'Vitesse max', 'En haut'], curl: ['Bras tendu', 'Vitesse max', 'En haut'], row: ['Bras tendu', 'Vitesse max', 'Serrage'] }[id];
}
// phases des mouvements existants (pour la coloration des courbes)
Object.assign(MOVEMENTS.pushpress, { firstConcentric: true, phaseNames: ['Poussée', 'Verrouillage', 'Descente'], curveLabel: 'Barre vs épaules', view: 'de profil' });
Object.assign(MOVEMENTS.deadlift, { firstConcentric: true, phaseNames: ['Tirage', 'Verrouillage', 'Descente'], curveLabel: 'Hauteur de la barre', view: 'de profil' });
Object.assign(MOVEMENTS.squat, { firstConcentric: false, phaseNames: ['Descente', 'Bas', 'Remontée'], curveLabel: 'Hauteur des hanches', view: 'de profil' });
for (const id of ['snatch', 'clean']) Object.assign(MOVEMENTS[id], { firstConcentric: true, phaseNames: ['Tirage', 'Haut', 'Réception / relevé'], curveLabel: 'Hauteur de la barre', view: 'de profil' });
Object.assign(MOVEMENTS.jerk, { firstConcentric: true, phaseNames: ['Poussée', 'Haut', 'Retour'], curveLabel: 'Barre vs épaules', view: 'de profil' });
Object.assign(MOVEMENTS.cmj, { view: 'de profil' });

Object.assign(DOSE, {
  elbowBottom: '3 × 5 développés avec pause 1 s sur la poitrine, à 60 %',
  hipsDown: '3 × 5 reps légères, pieds ancrés, en pensant « fessiers collés »',
  noLegs: '3 × 6 développés militaires assis, à 60 %',
  leanBack: '3 × 30 s de gainage hollow + 3 × 6 développés à genoux',
  deadHang: '3 × 20 s de suspension active, épaules engagées',
  chinOver: '3 × 3 tractions négatives (5 s de descente)',
  sway: '3 × 5 tractions strictes, jambes serrées devant',
  bodyLine: '3 × 30 s de planche + 3 × 8 pompes lentes',
  fullExt: '3 × 10 curls à amplitude complète, charge −20 %',
  fullCurl: '3 × 10 curls avec 1 s de serrage en haut',
  elbowPinned: '3 × 10 curls dos au mur',
  noSwing: '3 × 10 curls dos au mur, charge −20 %',
  stretch: '3 × 10 rowings avec 1 s d’étirement en bas',
  toHip: '3 × 10 rowings coude vers la hanche, 1 s de serrage',
  torsoStill: '3 × 10 rowings poitrine appuyée sur banc incliné',
  hipsStill: '3 × 10 rowings un bras, appui genou et main sur banc',
});
Object.assign(DEFAULT_DRILLS, {
  bench: ['3 × 5 développés avec pause sur la poitrine|Contrôle en bas', '3 × 8 pompes lestées|Volume', '3 × 10 rowings|Équilibre dos'],
  ohp: ['3 × 6 développés assis|Force stricte', '3 × 30 s de tenue barre au-dessus|Stabilité', '3 × 10 face pulls|Épaules'],
  pullup: ['3 × 3 tractions négatives (5 s)|Force', '3 × 20 s de suspension active|Épaules', '3 × 10 rowings inversés|Volume'],
  pushup: ['3 × 30 s de planche|Gainage', '3 × 8 pompes tempo 3 s|Contrôle', '3 × 10 pompes déclinées|Force'],
  curl: ['3 × 10 curls dos au mur|Strict', '3 × 10 curls tempo 3 s de descente|Excentrique', '3 × 12 curls marteau|Avant-bras'],
  row: ['3 × 10 rowings poitrine sur banc|Strict', '3 × 8 rowings barre|Force', '3 × 12 tirages poulie basse|Volume'],
});


// ------------------------------------------------------------------ VARIANTES (v5)
const clone = (base, over) => Object.assign(Object.create(null), base, over);
// squats : même moteur que le back squat, buste plus droit attendu en front / zercher
function squatVariant(name, short, torsoOk, torsoWarn, barJoint, extra = []) {
  const base = MOVEMENTS.squat;
  const checks = base.checks.map((c) => c.id !== 'torsoBottom' ? c : { ...c, target: `≤ ${torsoOk}° vers l’avant`, ok: [-10, torsoOk], warn: [torsoOk, torsoWarn] });
  return clone(base, { name, short, barJoint, checks: [...checks.slice(0, -1), ...extra, checks[checks.length - 1]] });
}
MOVEMENTS.frontsquat = squatVariant('Front squat', 'FRONT SQUAT', 35, 45, 'Sh', [
  { id: 'elbowsUp', label: 'Coudes hauts en bas', unit: '°', target: 'bras ≥ 70° (proche de l’horizontale)', fmt: fmt.deg,
    compute: (m, { tr }) => upperArm(tr, m.bottom), ok: [70, 180], warn: [55, 70], cueWarn: 'coudes qui tombent un peu', cueFix: 'les coudes tombent en bas',
    drill: 'Coudes hauts : pense « coudes vers le mur d’en face » en remontant. Mobilité rack avant la séance.' },
]);
MOVEMENTS.zercher = squatVariant('Zercher squat', 'ZERCHER SQUAT', 40, 50, 'El');
MOVEMENTS.inclinebench = clone(MOVEMENTS.bench, { name: 'Développé incliné', short: 'DÉVELOPPÉ INCLINÉ', checks: MOVEMENTS.bench.checks });

// RDL (soulevé de terre jambes semi-tendues) : depuis debout, la barre descend puis remonte
MOVEMENTS.rdl = {
  name: 'RDL (soulevé roumain)', short: 'RDL', kind: 'lift', group: 'Muscu', view: 'de profil', usesPlate: true, gym: true,
  barJoint: 'Wr', repSignal: 'barDown', minAmp: 0.15, firstConcentric: false,
  phaseNames: ['Descente', 'Bas', 'Remontée'], curveLabel: 'Hauteur de la barre',
  phases(rep, ctx) { return gymBase(rep, ctx, false); },
  checks: [
    { id: 'softKnees', label: 'Genoux légèrement fléchis', unit: '°', target: '145–175° en bas', fmt: fmt.deg,
      compute: (m, { tr }) => knee(tr, m.bottom), ok: [145, 176], warn: [130, 181], cueWarn: 'genoux un peu hors cible', cueFix: 'tu plies trop les genoux (ça devient un deadlift)',
      drill: 'RDL : fléchis à peine les genoux au départ, puis ne bouge plus les genoux — seules les hanches reculent.' },
    { id: 'hipsBack', label: 'Hanches vers l’arrière', unit: 'cm', target: '≥ 10 cm de recul', fmt: fmt.cmAbs,
      compute: (m, { tr }) => (((tr.Hip[m.start].x - tr.Hip[m.bottom].x) * tr.facing) / tr.ppm) * 100, ok: [10, 80], warn: [5, 10], cueWarn: 'hanches qui reculent peu', cueFix: 'les hanches ne reculent pas',
      drill: 'Charnière de hanche : pousse les fesses vers le mur derrière toi, comme pour fermer une porte.' },
    { id: 'rdlDepth', label: 'Amplitude (barre vs genou)', unit: 'cm', target: 'barre au niveau du genou ou plus bas', fmt: fmt.cm,
      compute: (m, { tr, bar }) => ((bar[m.bottom].y - tr.Kn[m.bottom].y) / tr.ppm) * 100, ok: [-5, 60], warn: [-15, -5], cueWarn: 'amplitude un peu courte', cueFix: 'la barre s’arrête bien au-dessus des genoux',
      drill: 'Descends jusqu’à sentir l’étirement des ischios, barre au moins au niveau des genoux, dos plat.' },
    { id: 'barPath', label: 'Barre collée aux jambes', unit: 'cm', target: '≤ 6 cm d’écart', fmt: fmt.cmAbs, needsFeet: true,
      compute: (m, { tr, bar }) => { if (!tr.feetVisible) return NaN; let mx = 0; for (let i = m.start; i <= m.end; i++) mx = Math.max(mx, Math.abs(bar[i].x - tr.midfootX[i])); return (mx / tr.ppm) * 100; },
      ok: [0, 6], warn: [6, 10], cueWarn: 'barre qui s’écarte un peu', cueFix: 'barre loin des jambes', drill: 'Fais glisser la barre le long des cuisses, dorsaux serrés.' },
    { id: 'hipLock', label: 'Hanches verrouillées en haut', unit: '°', target: '≥ 168°', fmt: fmt.deg,
      compute: (m, { tr }) => hipAng(tr, m.top), ok: [168, 181], warn: [158, 168], cueWarn: 'presque verrouillé', cueFix: 'tu ne finis pas debout', drill: 'Finis chaque rep debout, fessiers serrés.' },
    loweringCheck([1.5, 4], [1.0, 5], '2 s'),
    holdInfo('Pause en bas'), concInfo('Temps de remontée'), speedInfo,
  ],
};
MOVEMENTS.rdl.keys = (m) => ({ conStart: m.conStart, conEnd: m.conEnd, bottom: m.bottomIdx, top: m.topIdx });
MOVEMENTS.rdl.keyLabels = ['En bas', 'Vitesse max', 'Debout'];

// variantes haltéro : power (réception haute) et suspendu (départ au-dessus des genoux)
const powerCheck = { id: 'powerCatch', label: 'Réception haute (power)', unit: 'cm', target: 'hanche au-dessus du genou', fmt: fmt.cm,
  compute: (m) => -m.catchDepth, ok: [0, 80], warn: [-6, 0], cueWarn: 'réception juste à la parallèle', cueFix: 'tu reçois en squat complet',
  drill: 'Power : tire plus haut et reçois plus tôt, pieds à peine écartés, hanche au-dessus du genou.' };
function olyVariant(base, id, name, short, { power = false, hang = false }) {
  const b = MOVEMENTS[base];
  let checks = b.checks.filter((c) => !(hang && (c.id === 'hipShoot' || c.id === 'dxKnee')) && !(power && c.id === 'catchDepth'));
  if (power) checks = [...checks.slice(0, checks.findIndex((c) => c.info)), powerCheck, ...checks.slice(checks.findIndex((c) => c.info))];
  MOVEMENTS[id] = clone(b, { name, short, checks, minAmp: hang ? 0.35 : b.minAmp, hang });
  MOVEMENTS[id].keyLabels = hang ? ['Départ suspendu', 'Vitesse max', 'Réception'] : b.keyLabels;
}
olyVariant('clean', 'powerclean', 'Power clean', 'POWER CLEAN', { power: true });
olyVariant('clean', 'hangclean', 'Épaulé suspendu', 'HANG CLEAN', { hang: true });
olyVariant('clean', 'hangpowerclean', 'Hang power clean', 'HANG POWER CLEAN', { power: true, hang: true });
olyVariant('snatch', 'powersnatch', 'Power snatch', 'POWER SNATCH', { power: true });
olyVariant('snatch', 'hangpowersnatch', 'Hang power snatch', 'HANG POWER SNATCH', { power: true, hang: true });
MOVEMENTS.clean.name = 'Épaulé (squat clean)';
MOVEMENTS.snatch.name = 'Arraché (squat snatch)';

// broad jump (saut en longueur sans élan)
MOVEMENTS.broad = { name: 'Broad jump (saut en longueur)', short: 'BROAD JUMP', kind: 'jump', broad: true, group: 'Sauts', view: 'de profil, plan large', usesPlate: false, checks: [],
  keyLabels: ['Contre-mouvement', 'Décollage', 'Réception'] };

Object.assign(DOSE, {
  softKnees: '3 × 8 RDL légers, genoux fixés, en reculant les hanches',
  hipsBack: '3 × 10 good mornings au bâton, fesses vers le mur',
  rdlDepth: '3 × 8 RDL tempo 3 s, jusqu’à l’étirement des ischios',
  elbowsUp: '2 × 60 s de mobilité rack + 3 × 5 front squats légers coudes hauts',
  powerCatch: '3 × 3 tirages hauts + 3 × 3 power depuis les blocs',
});
Object.assign(DEFAULT_DRILLS, {
  frontsquat: ['3 × 5 front squats tempo 3 s|Contrôle', '2 × 60 s de mobilité rack|Coudes hauts', '3 × 5 front squats arrêtés 2 s|Position basse'],
  zercher: ['3 × 5 zercher squats tempo 3 s|Contrôle', '3 × 30 s de gainage hollow|Buste', '3 × 8 good mornings|Chaîne postérieure'],
  inclinebench: DEFAULT_DRILLS.bench,
  rdl: ['3 × 8 RDL tempo 3 s|Charnière', '3 × 10 good mornings au bâton|Hanches', '3 × 10 hip thrusts|Verrouillage'],
  powerclean: DEFAULT_DRILLS.clean, hangclean: DEFAULT_DRILLS.clean, hangpowerclean: DEFAULT_DRILLS.clean,
  powersnatch: DEFAULT_DRILLS.snatch, hangpowersnatch: DEFAULT_DRILLS.snatch,
  broad: ['4 × 3 broad jumps, récupération complète|Puissance horizontale', '3 × 5 sauts sur boîte|Explosivité', '3 × 6 fentes sautées|Unilatéral'],
});

// liste ordonnée pour l'accueil
const ORDER = ['squat', 'frontsquat', 'zercher', 'deadlift', 'rdl', 'bench', 'inclinebench', 'ohp', 'pushpress', 'pullup', 'row', 'pushup', 'curl', 'clean', 'powerclean', 'hangclean', 'hangpowerclean', 'snatch', 'powersnatch', 'hangpowersnatch', 'jerk', 'cmj', 'broad'];
const GROUPS = {
  'Squats': ['squat', 'frontsquat', 'zercher'],
  'Soulevés de terre': ['deadlift', 'rdl'],
  'Développés': ['bench', 'inclinebench', 'ohp', 'pushpress'],
  'Haut du corps': ['pullup', 'row', 'pushup', 'curl'],
  'Haltéro · épaulé': ['clean', 'powerclean', 'hangclean', 'hangpowerclean'],
  'Haltéro · arraché': ['snatch', 'powersnatch', 'hangpowersnatch'],
  'Haltéro · jeté': ['jerk'],
  'Sauts': ['cmj', 'broad'],
};
for (const [g, ids] of Object.entries(GROUPS)) for (const id of ids) { const m = MOVEMENTS[id]; MOVEMENT_LIST.push({ id, name: m.name, group: g, kind: m.kind, view: m.view }); }

// ------------------------------------------------------------------ VUE DE FACE (v6)
// De face ou de dos, on ne voit pas les angles de profil : on garde les critères qui restent justes
// et on ajoute ceux qu'on ne voit QUE de face (barre de niveau, coudes ouverts, genoux qui rentrent, symétrie).
const FRONT_OK = new Set(['depth', 'lowering', 'descent', 'elbowLock', 'elbowBottom', 'hipShoot', 'deadHang', 'chinOver', 'fullExt', 'fullCurl',
  'noLegs', 'powerCatch', 'catchDepth', 'drop', 'turnover', 'maxH', 'peakVel', 'holdT', 'concT', 'rdlDepth', 'sway', 'hipsDown', 'deadHang', 'stretch', 'kneeLock']);
const xdeg = (a, b, c) => ang(a, b, c);
const FAM = (id) => {
  if (['bench', 'inclinebench', 'pushup'].includes(id)) return 'press-lying';
  if (['ohp', 'pushpress', 'jerk'].includes(id)) return 'press-over';
  if (['squat', 'frontsquat', 'zercher'].includes(id)) return 'squat';
  if (['deadlift', 'rdl'].includes(id)) return 'hinge';
  if (MOVEMENTS[id] && MOVEMENTS[id].oly) return 'oly';
  if (['pullup', 'row', 'curl'].includes(id)) return 'upper';
  return 'other';
};
const levelOf = (P, a, b, tr) => { let mx = 0; for (let i = a; i <= b; i++) mx = Math.max(mx, Math.abs(P.L[i].y - P.R[i].y)); return (mx / tr.ppm) * 100; };
const FRONT_CHECKS = [
  { id: 'barLevel', fam: ['press-lying', 'press-over', 'hinge', 'oly'], label: 'Barre de niveau', unit: 'cm', target: '≤ 3 cm d’écart gauche/droite', fmt: fmt.cmAbs,
    compute: (m, { tr }) => levelOf({ L: tr.L.Wr, R: tr.R.Wr }, m.start, m.end ?? m.peak, tr), ok: [0, 3], warn: [3, 5],
    cueWarn: 'barre un peu penchée', cueFix: 'un côté pousse plus que l’autre', drill: 'Barre de niveau : regarde un point fixe, pousse égal des deux mains. Travaille aussi en haltères pour équilibrer.' },
  { id: 'shoulderLevel', fam: ['squat'], label: 'Épaules de niveau', unit: 'cm', target: '≤ 3 cm d’écart', fmt: fmt.cmAbs,
    compute: (m, { tr }) => levelOf({ L: tr.L.Sh, R: tr.R.Sh }, m.start, m.end, tr), ok: [0, 3], warn: [3, 5],
    cueWarn: 'barre un peu penchée', cueFix: 'tu bascules d’un côté', drill: 'Pousse égal sur les deux pieds, barre bien centrée sur le dos.' },
  { id: 'elbowFlare', fam: ['press-lying'], label: 'Ouverture des coudes (en bas)', unit: '°', target: '30–65°', fmt: fmt.deg,
    compute: (m, { tr }) => { const i = m.bottom ?? m.peak; return (xdeg(tr.L.El[i], tr.L.Sh[i], tr.L.Hip[i]) + xdeg(tr.R.El[i], tr.R.Sh[i], tr.R.Hip[i])) / 2; },
    ok: [30, 65], warn: [65, 75], cueWarn: 'coudes un peu ouverts', cueFix: 'les coudes s’ouvrent trop',
    drill: 'Coudes serrés à ~45° du buste en descendant : pense « plier la barre ». Ça protège les épaules et pousse plus fort.' },
  { id: 'forearmVert', fam: ['press-lying', 'press-over'], label: 'Avant-bras verticaux', unit: '°', target: '≤ 15°', fmt: fmt.deg,
    compute: (m, { tr }) => { const i = m.bottom ?? m.start; const f = (S) => Math.atan2(Math.abs(S.Wr[i].x - S.El[i].x), Math.abs(S.El[i].y - S.Wr[i].y)) * DEG; return Math.max(f(tr.L), f(tr.R)); },
    ok: [0, 15], warn: [15, 25], cueWarn: 'avant-bras un peu inclinés', cueFix: 'prise trop large ou trop serrée', drill: 'Ajuste la prise : en bas, les avant-bras doivent être à la verticale, poignets au-dessus des coudes.' },
  { id: 'elbowSym', fam: ['press-lying', 'press-over', 'upper'], label: 'Symétrie des bras', unit: '°', target: '≤ 10° d’écart', fmt: fmt.deg,
    compute: (m, { tr }) => { let mx = 0; for (let i = m.start; i <= (m.end ?? m.peak); i++) mx = Math.max(mx, Math.abs(ang(tr.L.Sh[i], tr.L.El[i], tr.L.Wr[i]) - ang(tr.R.Sh[i], tr.R.El[i], tr.R.Wr[i]))); return mx; },
    ok: [0, 10], warn: [10, 18], cueWarn: 'un bras en retard', cueFix: 'un bras travaille plus que l’autre', drill: 'Ajoute du travail unilatéral (haltères) et filme-toi de face pour garder les deux bras ensemble.' },
  { id: 'kneeValgus', fam: ['squat', 'hinge', 'oly', 'other'], label: 'Genoux dans l’axe des pieds', unit: '', target: 'écart genoux / pieds ≥ 0,9', fmt: fmt.ratio,
    compute: (m, { tr }) => { const i = m.bottom ?? m.cat ?? m.peak; const kn = Math.abs(tr.L.Kn[i].x - tr.R.Kn[i].x), an = Math.abs(tr.L.An[i].x - tr.R.An[i].x); return an > 5 ? kn / an : NaN; },
    ok: [0.9, 5], warn: [0.8, 0.9], cueWarn: 'genoux qui rentrent un peu', cueFix: 'les genoux rentrent vers l’intérieur',
    drill: 'Genoux vers l’extérieur, dans l’axe des orteils. Échauffe avec 2 × 10 squats mini-band au-dessus des genoux.' },
  { id: 'hipShift', fam: ['squat', 'hinge'], label: 'Bassin centré', unit: 'cm', target: '≤ 4 cm de décalage', fmt: fmt.cmAbs,
    compute: (m, { tr }) => { const i = m.bottom ?? m.peak; const hip = (tr.L.Hip[i].x + tr.R.Hip[i].x) / 2, ft = (tr.L.An[i].x + tr.R.An[i].x) / 2; return (Math.abs(hip - ft) / tr.ppm) * 100; },
    ok: [0, 4], warn: [4, 7], cueWarn: 'léger décalage du bassin', cueFix: 'tu te décales d’un côté en bas', drill: 'Travail unilatéral (fentes, split squats) et mobilité de hanche du côté le plus raide.' },
  { id: 'gripWidth', fam: ['press-lying', 'press-over', 'oly', 'hinge'], label: 'Largeur de prise', unit: '×', target: 'repère', info: true, fmt: (v) => `${v.toFixed(1)}× épaules`,
    compute: (m, { tr }) => { const i = m.start; const sw = Math.abs(tr.L.Sh[i].x - tr.R.Sh[i].x); return sw > 5 ? Math.abs(tr.L.Wr[i].x - tr.R.Wr[i].x) / sw : NaN; },
    infoText: (v) => { const x = v.filter(Number.isFinite); return x.length ? `${(x.reduce((a, b) => a + b, 0) / x.length).toFixed(1)} × la largeur d’épaules` : ''; } },
];
const _cache = new Map();
/** Critères utilisés selon l'angle de la caméra ('side' ou 'front'). */
export function checksFor(id, view) {
  const m = MOVEMENTS[id];
  if (!m) return [];
  if (view !== 'front') return m.checks;
  const key = id + '@front';
  if (!_cache.has(key)) {
    const fam = FAM(id);
    const keep = m.checks.filter((c) => FRONT_OK.has(c.id));
    const extra = FRONT_CHECKS.filter((c) => c.fam.includes(fam));
    const scored = [...keep.filter((c) => !c.info), ...extra.filter((c) => !c.info)];
    const info = [...extra.filter((c) => c.info), ...keep.filter((c) => c.info)];
    _cache.set(key, [...scored, ...info]);
  }
  return _cache.get(key);
}
for (const id of Object.keys(MOVEMENTS)) if (MOVEMENTS[id].kind !== 'jump' && MOVEMENTS[id].view === 'de profil') MOVEMENTS[id].view = 'de profil ou de face';

Object.assign(DOSE, {
  barLevel: '3 × 8 développés aux haltères, en gardant les deux mains à la même hauteur',
  shoulderLevel: '3 × 8 split squats par jambe, charge légère',
  elbowFlare: '3 × 8 reps à 60 % en pensant « plier la barre », coudes à 45°',
  forearmVert: '3 × 6 reps à 60 % en ajustant la prise (avant-bras verticaux en bas)',
  elbowSym: '3 × 8 reps unilatérales aux haltères, côté faible en premier',
  kneeValgus: '2 × 10 squats mini-band au-dessus des genoux + 3 × 8 squats gobelet',
  hipShift: '3 × 8 fentes bulgares par jambe + mobilité de hanche côté raide',
});
