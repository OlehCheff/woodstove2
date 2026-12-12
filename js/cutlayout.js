// Розкладка листових деталей по стандартних листах для DXF (лазер/плазма).
// Чистий модуль без DOM, часу й випадковості: той самий вхід завжди дає ту саму
// розкладку. Нічого не імпортує (немає циклу з bom.js). Одиниці - міліметри.
// Розкладка проста (полиці): це НЕ оптимальний розкрій. Без компенсації ширини
// різу й підводів.
//
// Орієнтація деталей (opts.orient): 'long' - довга сторона деталі вздовж листа
// (вісь X); 'tall' - «стоячи»: довга сторона вздовж Y, якщо вона вміщується в Y з
// полями (інакше як 'long'); 'auto' (за замовчуванням) - обидві розкладки
// рахуються повністю, береться та, де менше аркушів, а при рівності 'long'.

export const SHEET_LEN_MM = 2500;        // довга сторона листа (вісь X)
export const SHEET_WID_MM = 1250;        // коротка сторона листа (вісь Y)
export const SHEET_MARGIN_MM = 10;       // поле від краю листа
export const PART_GAP_MM = 10;           // проміжок між деталями
export const SHEET_PITCH_GAP_MM = 500;   // зазор між аркушами у файлі
export const HOLE_EDGE_MIN_MM = 2;       // мінімальна перемичка отвір-край і отвір-отвір
export const ELLIPSE_SEGMENTS = 72;      // еліпс пишеться як 72-кутник (у R12 немає сутності ELLIPSE); найбільший овал primary відхиляється до 0.06 мм (36-кутник - до 0.22 мм)

// Пріоритет отворів при перекритті: менший номер лишається.
const FEATURE_PRIORITY = { rearOutlet: 0, cleanout: 1 };

const round = (v, n = 3) => { const k = 10 ** n; const r = Math.round(v * k) / k; return r === 0 ? 0 : r; };

// Габарит отвору (центр + розміри) у системі деталі.
function featureBox(f) {
  if (f.type === 'circle') return { x0: f.cxMm - f.rMm, x1: f.cxMm + f.rMm, y0: f.cyMm - f.rMm, y1: f.cyMm + f.rMm };
  if (f.type === 'ellipse') return { x0: f.cxMm - f.rxMm, x1: f.cxMm + f.rxMm, y0: f.cyMm - f.ryMm, y1: f.cyMm + f.ryMm };
  return { x0: f.cxMm - f.wMm / 2, x1: f.cxMm + f.wMm / 2, y0: f.cyMm - f.hMm / 2, y1: f.cyMm + f.hMm / 2 };
}

// Поворот на 90 градусів за годинниковою стрілкою (не дзеркало): u' = v, v' = W - u. Лінія (type 'line', кінці
// x1Mm/y1Mm - x2Mm/y2Mm) повертається обома кінцями.
function rotateFeature(f, wMm) {
  if (f.type === 'line') return { key: f.key, type: f.type, x1Mm: f.y1Mm, y1Mm: wMm - f.x1Mm, x2Mm: f.y2Mm, y2Mm: wMm - f.x2Mm };
  const out = { key: f.key, type: f.type, cxMm: f.cyMm, cyMm: wMm - f.cxMm };
  if (f.type === 'circle') out.rMm = f.rMm;
  else if (f.type === 'ellipse') { out.rxMm = f.ryMm; out.ryMm = f.rxMm; } else { out.wMm = f.hMm; out.hMm = f.wMm; }
  return out;
}

// Перевірка отворів однієї деталі (у її системі координат). Отвір, що не
// вміщується чи перекриває інший, не ріжеться й не зсувається: лише попередження.
// Лінії (type 'line': лінія згину) - не отвори, а розмітка: не перевіряються й не відсіюються.
function acceptFeatures(part, wMm, hMm, warnings) {
  const lines = (part.features || []).filter((f) => f.type === 'line');
  const list = (part.features || []).filter((f) => f.type !== 'line')
    .sort((a, b) => (FEATURE_PRIORITY[a.key] ?? 9) - (FEATURE_PRIORITY[b.key] ?? 9));
  const kept = [];
  for (const f of list) {
    const b = featureBox(f);
    const finite = Object.values(b).every(Number.isFinite);
    if (!finite || b.x0 < HOLE_EDGE_MIN_MM || b.y0 < HOLE_EDGE_MIN_MM || b.x1 > wMm - HOLE_EDGE_MIN_MM || b.y1 > hMm - HOLE_EDGE_MIN_MM) {
      warnings.push({ code: 'FEATURE_OUTSIDE', no: part.no, key: f.key, text: `WARN #${part.no} feature ${f.key} skipped (outside the part)` });
      continue;
    }
    const hit = kept.find((k) => {
      const c = featureBox(k);
      return !(b.x1 + HOLE_EDGE_MIN_MM <= c.x0 || c.x1 + HOLE_EDGE_MIN_MM <= b.x0 || b.y1 + HOLE_EDGE_MIN_MM <= c.y0 || c.y1 + HOLE_EDGE_MIN_MM <= b.y0);
    });
    if (hit) {
      warnings.push({ code: 'FEATURE_OVERLAP', no: part.no, key: f.key, text: `WARN #${part.no} feature ${f.key} skipped (overlaps ${hit.key})` });
      continue;
    }
    kept.push(f);
  }
  return kept.concat(lines);
}

function reasonOf(p) {
  if (p.kind === 'bar') return 'bar';
  if (p.kind === 'tube') return 'tube';
  if (p.kind === 'purchased') return 'purchased';
  return 'nonmetal';
}

// Мітка деталі: #N (одна копія) або #N-K (кілька копій).
export const partLabel = (no, copy, qty) => (qty > 1 ? `#${no}-${copy}` : `#${no}`);

// Одна розкладка з заданою політикою орієнтації ('long' | 'tall'); вибір між ними - у buildCutLayout.
function layoutWith(parts, opts, orient) {
  const LEN = opts.lenMm ?? SHEET_LEN_MM, WID = opts.widMm ?? SHEET_WID_MM;
  const M = opts.marginMm ?? SHEET_MARGIN_MM, GAP = opts.gapMm ?? PART_GAP_MM, PITCH = opts.pitchGapMm ?? SHEET_PITCH_GAP_MM;
  const warnings = [], oversize = [], notCut = [], items = [];

  for (const p of parts) {
    if (!p.cutFromSheet) {
      // tMm - товщина ДО округлення tCm: труби 1,5 мм інакше друкувалися б як 2 мм.
      notCut.push({ no: p.no, name: p.name, qty: p.qty, kind: p.kind, reason: reasonOf(p), wCm: p.wCm, hCm: p.hCm, tCm: p.tCm, tMm: p.tMm });
      continue;
    }
    if (!Number.isFinite(p.tMm) || p.tMm <= 0) {
      warnings.push({ code: 'NO_THICKNESS', no: p.no, text: `WARN #${p.no} skipped (no sheet thickness)` });
      continue;
    }
    const wMm = Math.round(p.wCm * 10), hMm = Math.round(p.hCm * 10);
    if (!(Number.isFinite(wMm) && Number.isFinite(hMm) && wMm > 0 && hMm > 0)) {
      warnings.push({ code: 'BAD_SIZE', no: p.no, text: `WARN #${p.no} skipped (bad size)` });
      continue;
    }
    const qty = Math.round(p.qty);
    if (!(Number.isFinite(qty) && qty >= 1)) {
      warnings.push({ code: 'BAD_QTY', no: p.no, text: `WARN #${p.no} skipped (bad quantity)` });
      continue;
    }
    // 'long': довга сторона вздовж X (повертаємо, якщо висота більша за ширину). 'tall': довга сторона вздовж Y
    // (повертаємо, якщо ширина більша за висоту), але лише коли довга сторона вміщується в Y, а коротка - в X; інакше як 'long'.
    const standing = orient === 'tall' && Math.max(wMm, hMm) <= WID - 2 * M && Math.min(wMm, hMm) <= LEN - 2 * M;
    const rotated = standing ? wMm > hMm : hMm > wMm;
    const W = rotated ? hMm : wMm, H = rotated ? wMm : hMm;
    const feats = acceptFeatures(p, wMm, hMm, warnings).map((f) => (rotated ? rotateFeature(f, wMm) : f));
    for (let copy = 1; copy <= qty; copy++) {
      const label = partLabel(p.no, copy, qty);
      if (W > LEN - 2 * M || H > WID - 2 * M) {
        oversize.push({ no: p.no, copy, name: p.name, wMm: W, hMm: H, tMm: p.tMm });
        warnings.push({ code: 'OVERSIZE', no: p.no, text: `WARN ${label} does not fit sheet ${LEN}x${WID} (usable ${LEN - 2 * M}x${WID - 2 * M}): ${W}x${H} mm t${p.tMm}` });
        continue;
      }
      items.push({ no: p.no, copy, qty, label, name: p.name, tMm: p.tMm, W, H, rotated, features: feats });
    }
  }

  // Групи за товщиною (за зростанням); у групі: висота спадно, ширина спадно, номер, копія.
  const thicknesses = [...new Set(items.map((i) => i.tMm))].sort((a, b) => a - b);
  const sheets = [];
  for (const t of thicknesses) {
    const group = items.filter((i) => i.tMm === t)
      .sort((a, b) => b.H - a.H || b.W - a.W || a.no - b.no || a.copy - b.copy);
    let sheet = null, x = M, y = M, shelfH = 0;
    const newSheet = () => {
      const index = sheets.length + 1;
      sheet = { index, tMm: t, x0: (index - 1) * (LEN + PITCH), y0: 0, wMm: LEN, hMm: WID, placements: [], usedAreaMm2: 0 };
      sheets.push(sheet); x = M; y = M; shelfH = 0;
    };
    for (const it of group) {
      if (!sheet) newSheet();
      else if (x + it.W > LEN - M) {
        y = round(y + shelfH + GAP); x = M; shelfH = 0;
        if (y + it.H > WID - M) newSheet();
      }
      const px = sheet.x0 + x, py = y;
      const h = round(Math.max(2.5, Math.min(15, Math.max(3, 0.2 * Math.min(it.W, it.H)))), 1);
      let markH = h;
      if (it.label.length * 0.8 * markH > it.W - 8) markH = round(Math.max(2.5, (it.W - 8) / (it.label.length * 0.8)), 1);
      // Відступ мітки від лівого краю 4 мм. У 'tall' вузька деталь стоїть (її ширина по X мала), тож відступ зменшується, щоб текст
      // лишився всередині контуру; у 'long' лівий відступ завжди 4 мм (як у раунді 1).
      const textW = it.label.length * 0.8 * markH;
      const markInset = orient === 'tall' && 4 + textW > it.W ? Math.max(0.5, (it.W - textW) / 2) : 4;
      // Верхній відступ мітки 4 мм; на вузькій смузі (коміри заввишки 7..10 мм) він дорівнює половині вільного місця, щоб напис
      // не сидів на нижньому контурі (для деталей, вищих за markH + 8 мм, відступ 4 мм, як було).
      const markGap = Math.min(4, (it.H - markH) / 2);
      // Повернута деталь із лінією згину: вертикальна лінія не має проходити крізь напис, тож мітка йде праворуч від неї
      // (якщо там вистачає місця).
      let markXLocal = markInset;
      for (const f of it.features) {
        if (f.type === 'line' && f.x1Mm === f.x2Mm && f.x1Mm > markXLocal - 1 && f.x1Mm < markXLocal + textW + 1 && f.x1Mm + 2 + textW <= it.W - 0.5) markXLocal = f.x1Mm + 2;
      }
      sheet.placements.push({
        no: it.no, copy: it.copy, qty: it.qty, label: it.label, name: it.name, tMm: it.tMm,
        xMm: round(px), yMm: round(py), wMm: it.W, hMm: it.H, rotated: it.rotated,
        markX: round(px + markXLocal), markY: round(py + it.H - markGap - markH), markH,
        features: it.features.map((f) => {
          if (f.type === 'line') return { key: f.key, type: f.type, x1: round(px + f.x1Mm), y1: round(py + f.y1Mm), x2: round(px + f.x2Mm), y2: round(py + f.y2Mm) };
          const o = { key: f.key, type: f.type, cx: round(px + f.cxMm), cy: round(py + f.cyMm) };
          if (f.type === 'circle') o.r = round(f.rMm);
          else if (f.type === 'ellipse') { o.rx = round(f.rxMm); o.ry = round(f.ryMm); } else { o.w = round(f.wMm); o.h = round(f.hMm); }
          return o;
        }),
      });
      sheet.usedAreaMm2 += it.W * it.H;
      x = round(x + it.W + GAP); shelfH = Math.max(shelfH, it.H);
    }
  }

  const placed = sheets.flatMap((s) => s.placements);
  return {
    sheets, oversize, notCut, warnings,
    totals: {
      placedParts: placed.length,
      placedAreaMm2: placed.reduce((s, p) => s + p.wMm * p.hMm, 0),
      oversizeAreaMm2: oversize.reduce((s, p) => s + p.wMm * p.hMm, 0),
      sheetCount: sheets.length,
    },
    sheet: { lenMm: LEN, widMm: WID, marginMm: M, gapMm: GAP, pitchGapMm: PITCH },
    orient,
  };
}

// parts - bom.parts (поля no, name, qty, kind, cutFromSheet, wCm, hCm, tCm, tMm, features).
// opts.orient: 'auto' (за замовчуванням, також будь-яке інше значення) | 'long' | 'tall' (для тестів і порівнянь).
// 'auto' рахує обидві розкладки повністю й бере ту, де менше аркушів; при рівності - 'long', тож там, де 'long'
// виграє чи рівна, результат той самий, що давала лише ця політика. Результат має поле orient з обраною політикою
// ('long' чи 'tall').
// Попередження (warnings[].code): OVERSIZE (деталь більша за лист), FEATURE_OUTSIDE / FEATURE_OVERLAP (отвір не
// вміщується чи перекриває інший), NO_THICKNESS, BAD_SIZE, BAD_QTY (чужий вхід без товщини, розміру чи кількості).
// Деталь без товщини, з некоректним розміром чи кількістю на лист не потрапляє, але й не зникає мовчки: кожне
// попередження дає рядок WARN у DXF. Попередження й oversize від політики не залежать.
export function buildCutLayout(parts, opts = {}) {
  if (opts.orient === 'long' || opts.orient === 'tall') return layoutWith(parts, opts, opts.orient);
  const long = layoutWith(parts, opts, 'long');
  const tall = layoutWith(parts, opts, 'tall');
  return tall.sheets.length < long.sheets.length ? tall : long;
}
