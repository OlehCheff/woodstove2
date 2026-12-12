// BOM (Bill of Materials) + технічні дані з конфігу.
// Розміри деталей рахуються за тими ж формулами, що й у stove-builder.js,
// щоб специфікація збігалася з 3D-моделлю 1:1.
import { PhysicsModel } from './physics-model.js';
import { doorOpening, DOOR_OVERLAP_CM, rearOutletLayout, cleanoutPortLayout, primaryOvalLayout, bottomIntakeGeometry, secondaryDamperLayout, secondaryRiserLayout, airWashLayout, AIR_WASH_BEND_R_CM, AIR_WASH_RIB_H_CM, hasDoorGlass, doorGlassSize, smokeHoodY, secondaryHolePattern, baffleAngleSizeCm, INTAKE_MIN_STOP_PCT, LEG_SIZE_CM } from './config.js';
import {
  ISO2768_M, ISO13920_B, tolFor, steelStrain, stainlessStrain, fireclayStrain,
  DESIGN_TEMP_C, FIT_MM, gapPerSideMm, filletA, stitch, weldSymbolSVG, ceilTo,
} from './production.js';
import { PROD_TXT, STR } from './i18n.js';
import { safetyShortLines, safetyDxfNote, dxfAscii } from './safety.js';
import { buildCutLayout, ELLIPSE_SEGMENTS } from './cutlayout.js';
import { BLANK_ALLOWANCE, BLANK_ALLOWANCE_PCT } from './thresholds.js';

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const clampBom = (v, a, b) => Math.max(a, Math.min(b, v));
// Нержавійка (secondary/tertiary труби) — теж метал: входить у масу й "Площу металу".
// У DXF ці труби не йдуть: їх купують готовими (див. прапорець flat у add()).
const METAL_RX = /steel|сталь|нерж|stainless/;

const NAME_EN = {
  'Днище': 'Bottom', 'Бічна панель (Л/П)': 'Side panel (L/R)', 'Задня панель': 'Back panel',
  'Передня панель — бічна (Л/П)': 'Front panel — side (L/R)', 'Передня панель — під дверима': 'Front panel — below door',
  'Передня панель — над дверима': 'Front panel — above door', 'Верх — передня смуга': 'Top — front strip',
  'Верх — задня смуга': 'Top — rear strip', 'Верх — бічні смуги (Л/П)': 'Top — side strips (L/R)',
  'Дверцята — планки рами гориз. (верх/низ)': 'Door — frame bars horiz. (top/bottom)',
  'Дверцята — планки рами верт. (Л/П)': 'Door — frame bars vert. (L/R)',
  'Скло дверцят': 'Door glass', 'Дверцята — суцільна панель': 'Door — solid panel', 'Air-wash упорні кільця осі': 'Air-wash axle stop collars', 'Петля дверцят (кріплення + втулка)': 'Door hinge (mount + bushing)',
  'Пружинна ручка-спіраль': 'Spring coil handle', 'Засувка дверцят (клямка)': 'Door latch',
  'Бафль (пластина)': 'Baffle plate', 'Refractory плита над бафлем': 'Refractory plate above baffle',
  'Засувка вторинного повітря': 'Secondary air damper', 'Димова полиця': 'Smoke shelf',
  'Задня перепускна стінка': 'Rear bypass wall', 'Внутрішня димова труба (flue bell)': 'Internal flue bell',
  'Люк чистки + кришка': 'Cleaning port + cap', 'Панель primary + задвижка': 'Primary panel + gate',
  'Secondary стояки (Л/П)': 'Secondary risers (L/R)', 'Secondary manifold': 'Secondary manifold',
  'Air-wash канали (Л/П)': 'Air-wash channels (L/R)', 'Air-wash корпус + щілина': 'Air-wash box + slot',
  'Верхнє піддувало': 'Upper vent', 'Колосник (прути)': 'Grate bars', 'Зольник (ящик + фасад)': 'Ash pan (box + front)',
  'Шамот — дно': 'Firebrick — floor', 'Шамот — стіни (Л/П/З)': 'Firebrick — walls (L/R/back)',
  'Ізоляція топки (4 сторони)': 'Firebox insulation (4 sides)', 'Комір димоходу': 'Flue collar', 'Ніжки 50×50': 'Legs 50×50',
  'Тепловий екран — задній': 'Heat shield — rear', 'Тепловий екран — бічні (Л/П)': 'Heat shield — sides (L/R)',
  'Primary — 2 овальні отвори + заслінка': 'Primary — 2 oval holes + gate',
  'Secondary труба впоперек (SS)': 'Secondary cross tube (SS)',
  'Air-wash козирок (гнутий)': 'Air-wash hood (bent)',
  'Air-wash козирок — боковинки (Л/П)': 'Air-wash hood — side plates (L/R)', 'Air-wash заслінка (флоп)': 'Air-wash flap',
  'Напрямні primary-заслінки (Л/П)': 'Primary gate guides (L/R)', 'Упор primary-заслінки (нижній)': 'Primary gate bottom stop',
  'Air-wash ручка заслінки': 'Air-wash damper handle', 'Вісь air-wash заслінки (пруток Ø8)': 'Air-wash damper axle (Ø8 rod)',
  'Уголки бафля (Л/П, 2 шт)': 'Baffle angle supports (L/R, 2 pcs)',
  'Третинна труба (tertiary)': 'Tertiary tube', 'Каталітичний стільник': 'Catalytic honeycomb',
  'Нижній вхід — канал поздовжній': 'Bottom intake — longitudinal duct',
  'Нижній вхід — колектор поперечний': 'Bottom intake — cross collector',
  'Нижній вхід — плита з щілиною': 'Bottom intake — slotted face plate',
  'Нижній вхід — повзун + ручка': 'Bottom intake — slider + knob',
  'Верх (суцільний)': 'Top (solid)', 'Задня панель (виріз під задній вихід)': 'Back panel (rear outlet cut-out)',
  'Комір заднього виходу': 'Rear flue collar', 'Горизонтальний патрубок': 'Horizontal connector',
  'Трійник 90° з ревізією': '90° tee with cleanout',
  'Горизонталь до стінного димоходу': 'Horizontal run to wall chimney', 'Коліно 90°': '90° elbow',
};
function translateNote(s, lang) {
  if (lang !== 'en' || !s) return s;
  return s
    .replace(/розгортка короба/g, 'developed duct').replace(/розгортка/g, 'developed').replace(/з ручкою/g, 'with handle').replace(/переріз/g, 'section')
    .replace(/щілина/g, 'slot').replace(/кут/g, 'angle').replace(/зазор/g, 'clearance').replace(/знімний/g, 'removable')
    .replace(/Л \+ П \+ задня/g, 'L+R+back').replace(/Л \+ П/g, 'L+R').replace(/покупна\/токарка/g, 'purchased/machined')
    .replace(/кручена/g, 'coiled').replace(/з зачепом/g, 'with catch').replace(/термостійке/g, 'heat-resistant')
    .replace(/гориз\./g, 'horiz.').replace(/верт\./g, 'vert.').replace(/профільна труба/g, 'profile tube')
    .replace(/опора дефлекторів/g, 'deflector support').replace(/отвори в передній плиті під дверцятами/g, 'holes in front plate, under the door')
    .replace(/на всю ширину/g, 'full width').replace(/права стінка/g, 'right wall').replace(/звʼязок з флопом/g, 'linked to the flap')
    .replace(/у корпусі перед трубою/g, 'in housing, ahead of the tube')
    .replace(/см/g, 'cm').replace(/мм/g, 'mm');
}
function translateMat(s, lang) {
  if (lang !== 'en') return s;
  return s.replace(/сталь/g, 'steel').replace(/шамот/g, 'firebrick').replace(/скло/g, 'glass')
    .replace(/вермикуліт/g, 'vermiculite').replace(/нерж\.?/g, 'stainless').replace(/каталізатор/g, 'catalyst media')
    .replace(/профіль/g, 'profile').replace(/покупна/g, 'purchased').replace(/мм/g, 'mm');
}

// Похідна геометрія корпусу — винесена з buildBOM без зміни формул, щоб її
// могли використати і buildWeldPlan/buildFitPlan (виробничий шар G), і сам
// buildBOM, не дублюючи вирази.
export function bomGeometry(cfg) {
  const w = cfg.dimensions.widthCm, d = cfg.dimensions.depthCm, h = cfg.dimensions.heightCm, legH = cfg.dimensions.legHeightCm;
  const steelMm = cfg.materials.steelThicknessMm, steelCm = steelMm / 10;
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const thermal = cfg.thermal || {};
  const insT = Math.min(Math.max(thermal.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm, 0), 8);
  const refrT = Math.min(Math.max(thermal.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm, 0), 8);
  const innerW = Math.max(10, w - steelCm * 2), innerD = Math.max(10, d - steelCm * 2);
  const { doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW } = doorOpening(cfg, steelCm);
  const frameT = cfg.door.frameThicknessCm;
  const baffleGap = Math.min(cfg.baffle.frontGapCm, innerD * 0.45);
  const baffleDepth = Math.max(8, innerD - baffleGap);
  const chimR = cfg.chimney.diameterCm / 2, chimZ = -d * 0.2, collarR = chimR * 1.08;
  const flueBellBottom = Math.min(h - steelCm * 2, Math.max(cfg.baffle.heightCm + steelCm * 4, h * 0.55));
  const flueBellH = Math.max(6, (h - steelCm) - flueBellBottom);
  const frontStrip = (d / 2 - chimZ) - collarR - steelCm;
  const rearStrip = Math.max(1, (chimZ + d / 2) - collarR);
  const midW = Math.max(1, w / 2 - collarR);
  const hoodY = smokeHoodY(cfg, steelCm);
  const hoodDepth = Math.max(8, (d / 2 - steelCm) - (chimZ + collarR) - 1.5);
  const rearHgt = Math.max(6, (hoodY - cfg.baffle.heightCm) * 0.55);
  const angleLen = clampBom(innerD * 0.5, 6, 24);
  const { legCm: angleLegCm, tCm: angleTCm } = baffleAngleSizeCm(cfg);
  const tubeLen = secondaryHolePattern(cfg).tubeLenCm;
  const tertLen = Math.max(14, innerW * 0.8);
  const cw = Math.max(10, w - steelCm * 2), cd = Math.max(10, d - steelCm * 2);
  const linerTopY = Math.max(steelCm * 4, Math.min(h - steelCm * 2 - insT, cfg.baffle.heightCm - steelCm));
  const brickH = Math.max(10, linerTopY - steelCm - insT - brickT);
  const isRear = cfg.chimney.outlet === 'rear';
  const rl = rearOutletLayout(cfg);
  return {
    w, d, h, legH, steelMm, steelCm, brickT, insT, refrT, innerW, innerD, doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW, frameT,
    baffleGap, baffleDepth, chimR, chimZ, collarR, flueBellBottom, flueBellH, frontStrip, rearStrip, midW, hoodY, hoodDepth, rearHgt,
    angleLen, angleLegCm, angleTCm, tubeLen, tertLen, cw, cd, linerTopY, brickH, isRear, rl,
  };
}

// План швів (виробничий шар G): 12 фіксованих груп ISO 2553, ID не
// перенумеровуються, коли групи немає (наприклад, немає ніжок). byPart —
// довжина шва на 1 деталь (укр. ключ назви, як у buildBOM) — джерело
// поля weldCm у BOM замість старого хардкоду "повний периметр панелі"
// (кожне спільне ребро рахувалось двічі, завищення ~2.1×).
export function buildWeldPlan(cfg) {
  const g = bomGeometry(cfg);
  const t = g.steelMm;
  const aShell = filletA(t);
  const rows = [];
  const byPart = {};
  const partRef = {}; // укр. назва деталі → id групи шва (W#), для weldRef у BOM
  // own() викликається ПЕРЕД add() для тієї самої групи, тож id наступного
  // рядка (rows.length + 1) — це якраз id групи, якій належить ця деталь.
  const own = (part, cm) => { byPart[part] = round((byPart[part] || 0) + cm, 1); partRef[part] = 'W' + (rows.length + 1); };
  const add = (row) => { rows.push({ id: 'W' + (rows.length + 1), process: '135', quality: 'C', sides: 'arrow', ...row, lengthCm: round(row.lengthCm, 1) }); };
  // W1 — оболонка: кожне ребро коробки один раз
  own('Днище', 2 * (g.w + g.d));
  own('Бічна панель (Л/П)', 2 * g.h);
  if (g.isRear) own('Задня панель (виріз під задній вихід)', 2 * (g.w + g.h) + Math.PI * g.rl.collarR * 2);
  else own('Задня панель', 2 * (g.w + g.h));
  if (g.isRear) own('Верх (суцільний)', 2 * (g.w + g.d));
  else {
    own('Верх — передня смуга', g.w + 2 * g.frontStrip);
    own('Верх — задня смуга', g.w + 2 * g.rearStrip);
    own('Верх — бічні смуги (Л/П)', g.collarR * 2);
  }
  add({ key: 'shell', type: 'fillet', a: aShell, lengthCm: 4 * (g.w + g.d + g.h) });
  // W2 — стикові шви смуг фасаду й верху (лицьові — зачистити врівень). Фасад: бічні смуги - лише до верху отвору
  // (вертикальні шви з панеллю під дверима), панель «над дверима» - на всю ширину печі (горизонтальні шви з бічними).
  const frontSeams = 2 * g.openingBottom + 2 * g.sideW;
  own('Передня панель — бічна (Л/П)', frontSeams / 2);
  const seamsAll = g.isRear ? frontSeams : frontSeams + 4 * g.midW;
  if (!g.isRear) own('Верх — бічні смуги (Л/П)', (byPart['Верх — бічні смуги (Л/П)'] || 0) + 2 * g.midW);
  add({ key: 'seams', type: t <= 4 ? 'butt-I' : 'butt-V', s: t, flush: true, lengthCm: seamsAll });
  // W3 — комір ↔ верх, кругом
  const collarPart = g.isRear ? 'Комір заднього виходу' : 'Комір димоходу';
  own(collarPart, Math.PI * g.collarR * 2);
  add({ key: 'collar', type: 'fillet', a: filletA(Math.min(t, 3)), allAround: true, lengthCm: Math.PI * g.collarR * 2 });
  // W4 — внутрішня труба ↔ верх (зсередини), кругом; лише у верхнього виходу
  // (у заднього кришка суцільна — внутрішньої труби немає, group.lengthCm=0).
  if (!g.isRear) own('Внутрішня димова труба (flue bell)', Math.PI * g.chimR * 2.12 + g.flueBellH);
  add({ key: 'bell', type: 'fillet', a: 3, allAround: true, lengthCm: g.isRear ? 0 : Math.PI * g.chimR * 2.12 });
  // W5 — поздовжній шов вальцьованої труби (flue bell + димохід)
  add({ key: 'tubeSeam', type: 'butt-I', s: 3, lengthCm: (g.isRear ? 0 : g.flueBellH) + cfg.chimney.heightCm });
  // W6 — ніжки 50×50 ↔ днище, кругом
  if (g.legH > 0) { own('Ніжки 50×50', 20); add({ key: 'legs', type: 'fillet', a: 3, allAround: true, lengthCm: 4 * 20 }); }
  // W7 — кути рами дверцят, з двох боків
  own('Дверцята — планки рами верт. (Л/П)', 4 * g.frameT);
  add({ key: 'doorFrame', type: 'fillet', a: 3, sides: 'both', lengthCm: 8 * g.frameT });
  // W8 — петлі ↔ корпус і рама
  own('Петля дверцят (кріплення + втулка)', 4 * 6);
  add({ key: 'hinges', type: 'fillet', a: 3, sides: 'both', lengthCm: 2 * 4 * 6 });
  // W9 — уголки бафля ↔ бічні стінки, переривчасто
  const st9 = stitch(g.angleLen * 10);
  own('Уголки бафля (Л/П, 2 шт)', st9.weldMm / 10);
  add({ key: 'rails', type: 'fillet', a: 3, stitch: st9, lengthCm: 2 * st9.weldMm / 10 });
  // W10 — газоходи ↔ корпус, переривчасто 50 (100)
  const e10 = (L) => stitch(L * 10, 50, 100);
  const shelf = e10(g.innerW + 2 * g.hoodDepth), rear = e10(g.innerW + 2 * g.rearHgt);
  own('Димова полиця', shelf.weldMm / 10);
  own('Задня перепускна стінка', rear.weldMm / 10);
  add({ key: 'gasPath', type: 'fillet', a: 3, stitch: shelf, lengthCm: (shelf.weldMm + rear.weldMm) / 10 });
  // W11 — повітряні канали (secondary стояки, air-wash козирок) — суцільно, герметично
  const riserL = secondaryRiserLayout(cfg).lenCm;
  const wash = airWashLayout(cfg, cfg.materials.steelThicknessMm / 10);
  const washShelfSeam = wash ? wash.hoodWCm : 0;                             // край полиці козирка ↔ передня панель над щілиною
  const washSideSeams = wash ? 2 * (wash.sideWCm + 2 * wash.sideHCm) : 0;    // кожна боковинка: ↔ полиця, ↔ стінка козирка, ↔ передня панель
  own('Secondary стояки (Л/П)', 2 * riserL);
  if (wash) { // дверцята без скла: швів козирка немає
    own('Air-wash козирок (гнутий)', washShelfSeam);
    own('Air-wash козирок — боковинки (Л/П)', washSideSeams);
  }
  add({ key: 'airDucts', type: 'fillet', a: 3, lengthCm: 2 * 2 * riserL + washShelfSeam + washSideSeams });
  // W12 — люк чистки ↔ корпус, кругом
  own('Люк чистки + кришка', Math.PI * 8.2);
  add({ key: 'cleanout', type: 'fillet', a: 3, allAround: true, lengthCm: Math.PI * 8.2 });
  const totalCm = rows.reduce((s, r) => s + r.lengthCm, 0);
  return { rows, byPart, partRef, aShell, totalM: round(totalCm / 100, 1) };
}

// План посадок (виробничий шар G): теплові зазори за EN 1993-1-2, розрахунковий
// випадок — гаряча деталь у холодному корпусі (розпал). ID фіксовані за
// ключем. status:'fix' відзначає ДЕФЕКТИ поточної геометрії (полиця
// кутника/перекриття дверцят), а не косметичні зазори — навмисно НЕ маскуємо.
export function buildFitPlan(cfg) {
  const g = bomGeometry(cfg);
  const tBaffle = DESIGN_TEMP_C.baffle;
  const epsB = steelStrain(tBaffle), epsSS = stainlessStrain(DESIGN_TEMP_C.stainless), epsBr = fireclayStrain(DESIGN_TEMP_C.firebrick);
  const ID = { baffle: 'F1', rail: 'F2', baffleRear: 'F3', board: 'F4', tube: 'F5', tertiary: 'F6', brick: 'F7', glass: 'F8', door: 'F9', flue: 'F10' };
  const rows = [];
  const add = (r) => rows.push({ id: ID[r.key], status: 'ok', ...r });
  const Lb = round(g.innerW * 10, 0);
  const gB = gapPerSideMm(Lb, epsB);
  add({ key: 'baffle', lengthMm: Lb, tempC: tBaffle, growthMm: round(Lb * epsB, 1), gapMm: gB, cutMm: round(Lb - 2 * gB, 0) });
  // Найгірший випадок: бафль зсунутий до однієї стінки — опора з іншого боку = полиця − 2·зазор.
  const railLegMm = g.angleLegCm * 10; // L25×25×3 / L30×30×3 (config.js:baffleAngleSizeCm)
  const bearing = railLegMm - 2 * gB;
  const need = 2 * gB + FIT_MM.railBearingMin;
  const legNeed = [25, 30, 40, 50].find((s) => s >= need) || 50;
  add({ key: 'rail', lengthMm: round(g.angleLen * 10, 0), legMm: railLegMm, bearingMm: round(bearing, 1), legNeedMm: legNeed, status: bearing >= FIT_MM.railBearingMin ? 'ok' : 'fix' });
  const Ld = round(g.baffleDepth * 10, 0);
  // Передній упор (рішення власника): гарячий бафль росте НАЗАД, передній
  // прохід (frontGap) лишається таким, як у моделі; холодна задня щілина
  // працює як байпас на розпалі.
  const rearGap = ceilTo(Ld * epsB + FIT_MM.assembly, 0.5);
  add({ key: 'baffleRear', lengthMm: Ld, tempC: tBaffle, growthMm: round(Ld * epsB, 1), gapMm: rearGap, hotGapMm: round(rearGap - Ld * epsB, 1), frontGapMm: round(g.baffleGap * 10, 0), cutMm: round(Ld - rearGap, 0) });
  if (g.refrT > 0) add({ key: 'board', lengthMm: Lb, gapMm: FIT_MM.board, cutMm: round(Lb - 2 * FIT_MM.board, 0) });
  const Lt = round(g.tubeLen * 10, 0);
  add({ key: 'tube', lengthMm: Lt, tempC: DESIGN_TEMP_C.stainless, growthMm: round(Lt * epsSS, 1), floatMm: ceilTo(Lt * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: 32 + FIT_MM.tubeHoleClear });
  if (cfg.combustion && cfg.combustion.tertiary && cfg.combustion.tertiary.enabled) {
    const L3 = round(g.tertLen * 10, 0);
    add({ key: 'tertiary', lengthMm: L3, tempC: DESIGN_TEMP_C.stainless, growthMm: round(L3 * epsSS, 1), floatMm: ceilTo(L3 * epsSS + FIT_MM.tubeAxialExtra, 0.5), holeMm: 16 + FIT_MM.tubeHoleClear });
  }
  const Lbr = round(Math.max(g.cw - 2 * g.insT, g.cd - 2 * g.insT) * 10, 0);
  add({ key: 'brick', lengthMm: Lbr, tempC: DESIGN_TEMP_C.firebrick, growthMm: round(Lbr * epsBr, 1), gapMm: Math.max(FIT_MM.brickMin, gapPerSideMm(Lbr, epsBr, 0.5)) });
  if (hasDoorGlass(cfg)) add({ key: 'glass', gapMm: FIT_MM.glassSide, tolMm: FIT_MM.glassCutTol });
  // Дверцята: перекриття отвору вже 15 мм/бік (config.js:DOOR_OVERLAP_CM,
  // doorOpening) — дефект відкритих питань дослідження зачинено в геометрії,
  // тут лише підтверджуємо це числом на кресленні.
  const overlap = round((g.doorW - g.openingW) / 2 * 10, 1);
  add({ key: 'door', overlapMm: overlap, needMm: FIT_MM.doorOverlapMin, status: overlap >= FIT_MM.doorOverlapMin ? 'ok' : 'fix' });
  const pipeMm = cfg.chimney.diameterCm * 10;
  add({ key: 'flue', pipeMm, collarIdMm: pipeMm + FIT_MM.flueSlip, insertMm: FIT_MM.flueInsertMin });
  return { tBaffle, rows };
}

// Допуск ISO 2768-mK для різаної деталі (лист/планка/розгортка): за
// найбільшим лінійним розміром (мм). Покупні деталі допуску не отримують —
// їх виготовляє постачальник, а не цех.
function partTolMm(kind, wCm, hCm) {
  if (kind === 'purchased') return null;
  return tolFor(ISO2768_M, Math.max(wCm, hCm) * 10);
}

export function buildBOM(cfg, physicsResult = null, lang = 'uk') {
  const trName = (s) => (lang === 'en' ? (NAME_EN[s] || s.replace('Димохід', 'Flue').replace(/ см/g, ' cm').replace('підйом', 'rise').replace('вертикаль', 'vertical').replace('підйом', 'rise').replace('вертикаль', 'vertical')) : s);
  const g = bomGeometry(cfg);
  const {
    w, d, h, legH, steelMm, steelCm, brickT, insT, refrT, innerW, doorW, doorH,
    openingW, openingBottom, openingTop, sideW, frameT, baffleDepth,
    chimR, chimZ, collarR, flueBellBottom, flueBellH, isRear, rl,
  } = g;
  void flueBellBottom; void doorH;
  // Виробничий шар (блок G): план швів (ISO 2553, 12 груп) і план посадок
  // (теплові зазори EN 1993-1-2, розрахунковий випадок — розпал) — єдине
  // джерело weldCm/weldRef і виробничих розмірів вільних деталей нижче.
  // Номінальна геометрія тут і в 3D (stove-builder.js) лишається 1:1;
  // вільні деталі (бафль, refractory-плита, шамот) отримують виробничий
  // розмір = номінал − теплові зазори (buildFitPlan).
  const weldPlan = buildWeldPlan(cfg);
  const fitPlan = buildFitPlan(cfg);
  const fitByKey = Object.fromEntries(fitPlan.rows.map(r => [r.key, r]));

  const parts = [];
  const densityOf = (mat) => {
    if (mat === 'шамот') return 0.0021;                 // шамот ~2.1 г/см³
    if (mat.includes('скло')) return 0.0025;            // скло ~2.5 г/см³
    if (mat.includes('vermiculite') || mat.includes('CFB')) return 0.0005; // вермикуліт/CFB ~0.5 г/см³
    return 0.00785;                                     // сталь 7.85 г/см³
  };
  // kind: sheet | bar | tube | purchased. weldCm деталі береться з плану
  // швів (weldPlan.byPart за укр. назвою) — раніше тут був хардкод "повний
  // периметр панелі", що для спільних ребер рахував кожен шов двічі (2.1×).
  // flat (останній параметр, за замовчуванням false): розгортка з листа - плоска заготовка, яку ріжуть лазером чи
  // плазмою з листа, а потім гнуть або вальцюють (стояки, коміри). Тип kind лишається 'tube' (у CSV
  // «розгортка»). Труби (димохід, горизонтальні ділянки, flue bell, труби вторинного й третинного повітря) і профільні
  // труби купують готовими (рішення власника), тож flat НЕ мають, як і прутки (kind 'bar'): з листа їх не ріжуть.
  const add = (name, qty, wCm, hCm, tCm, mat, note = '', kind = 'sheet', ownWeldCm = 0, flat = false) => {
    const areaCm2 = round(wCm * hCm, 1);
    const massKg = round(areaCm2 * tCm * densityOf(mat), 2);
    // Деталі з 12-групового плану швів (W1–W12) отримують перелічену довжину
    // звідти (раніше тут був хардкод "повний периметр панелі", 2.1× завищення).
    // Деталі поза планом (напр. канали нижнього входу) лишають свою власну
    // оцінку ownWeldCm — вона не входить в офіційний totals.weldMeters
    // (=weldPlan.totalM), лишається лише довідково в рядку деталі.
    const inPlan = Object.prototype.hasOwnProperty.call(weldPlan.byPart, name);
    const weldCm = inPlan ? weldPlan.byPart[name] : ownWeldCm;
    const weldRef = weldPlan.partRef[name] || null;
    const part = {
      name: trName(name), qty, wCm: round(wCm, 1), hCm: round(hCm, 1), tCm: round(tCm, 1),
      areaCm2, massKg, mat: translateMat(mat, lang), note: translateNote(note, lang), kind,
      weldCm: round(weldCm, 1), weldRef, tolMm: partTolMm(kind, wCm, hCm), fitRef: null, estimate: true,
      // Фаза 4 (DXF): товщина в мм ДО округлення tCm, ознака різу з листа (лист або розгортка flat; метал - за укр. рядком
      // матеріалу), отвори деталі (мм від лівого нижнього кута заготовки) і номер рядка (no) - його присвоює buildBOM
      // після останнього add().
      tMm: round(tCm * 10, 2), flat: flat === true, cutFromSheet: (kind === 'sheet' || flat === true) && METAL_RX.test(mat), features: [],
    };
    parts.push(part);
    return part;
  };

  // Корпус — сталь (шви: контур днища + вертикальні стики + верх)
  const floorP = add('Днище', 1, w, d, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + d));
  const sideP = add('Бічна панель (Л/П)', 2, d, h, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (d + h));
  let backP;
  if (isRear) {
    // Нотатку формуємо за мовою, а не регулярками translateNote: у EN-CSV
    // не має бути жодної кирилиці (тест 24).
    const cutNote = lang === 'en'
      ? `Ø${round(rl.collarR * 2, 1)} cm cut-out, centre ${round(rl.yCm, 1)} cm from the bottom`
      : `виріз Ø${round(rl.collarR * 2, 1)} см, центр ${round(rl.yCm, 1)} см від низу`;
    backP = add('Задня панель (виріз під задній вихід)', 1, w, h, steelCm, `сталь ${steelMm} мм`, cutNote, 'sheet', 2 * (w + h) + Math.PI * rl.collarR * 2);
  } else {
    backP = add('Задня панель', 1, w, h, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + h));
  }
  // Щілина air-wash ширша за отвір дверцят, тому панель «над дверима» - на всю ширину печі, а бічні смуги - лише до
  // верху отвору. Сумарна площа листа фасаду від цього не міняється.
  add('Передня панель — бічна (Л/П)', 2, sideW, openingTop, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (sideW + openingTop));
  const underDoorP = add('Передня панель — під дверима', 1, openingW, openingBottom, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (openingW + openingBottom));
  const overDoorP = add('Передня панель — над дверима', 1, w, h - openingTop, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + (h - openingTop)));
  // Верх: у заднього виходу кришка суцільна — повноцінна варильна поверхня.
  if (isRear) {
    add('Верх (суцільний)', 1, w, d, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + d));
  } else {
    // Верх з вирізом під комір
    const frontStrip = (d / 2 - chimZ) - collarR - steelCm;
    const rearStrip = Math.max(1, (chimZ + d / 2) - collarR);
    const midW = Math.max(1, w / 2 - collarR);
    add('Верх — передня смуга', 1, w, frontStrip, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + frontStrip));
    add('Верх — задня смуга', 1, w, rearStrip, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (w + rearStrip));
    add('Верх — бічні смуги (Л/П)', 2, midW, collarR * 2, steelCm, `сталь ${steelMm} мм`, '', 'sheet', 2 * (midW + collarR * 2));
  }
  // Дверцята — рама з 4 окремих планок
  const frameSide = Math.max(2, doorH - frameT * 2);
  add('Дверцята — планки рами гориз. (верх/низ)', 2, doorW, frameT, frameT, 'сталь', '', 'bar');
  add('Дверцята — планки рами верт. (Л/П)', 2, frameSide, frameT, frameT, 'сталь', '', 'bar');
  // Скло (покупне) або, без скла, суцільна панель того самого розміру з листа печі (ріжеться, йде в DXF).
  const pane = doorGlassSize(cfg, steelCm);
  const fGlass = fitByKey.glass;
  if (hasDoorGlass(cfg)) {
    const glassNote = lang === 'en' ? `heat-resistant; gap ${fGlass.gapMm} mm/side, cut tol +-${fGlass.tolMm} mm` : `термостійке; зазор ${fGlass.gapMm} мм/бік, допуск різу ±${fGlass.tolMm} мм`;
    const glassP = add('Скло дверцят', 1, pane.wCm, pane.hCm, 0.7, 'скло 7 мм', glassNote, 'purchased');
    glassP.fitRef = fGlass.id;
    glassP.tolMm = fGlass.tolMm;
  } else {
    add('Дверцята — суцільна панель', 1, pane.wCm, pane.hCm, steelCm, `сталь ${steelMm} мм`,
      lang === 'en' ? 'in place of the glass, same size; its fixing in the door frame is not designed' : 'замість скла, того самого розміру; кріплення в рамі дверцят не спроєктовано');
  }
  add('Петля дверцят (кріплення + втулка)', 2, 2.4, 6, 2.4, 'сталь', 'Ø12 мм, покупна/токарка', 'purchased');
  add('Пружинна ручка-спіраль', 1, 14, 2.2, 2.2, 'сталь Ø8', 'кручена, Ø8 мм', 'purchased');
  add('Засувка дверцят (клямка)', 1, 8, 3, 0.6, 'сталь', 'з зачепом', 'purchased');
  // Бафль + уголки + refractory. Передній дефлектор прибрано з 3D і BOM
  // (рішення власника): у геометрії він на 100% похований у refractory-плиті,
  // не над проходом газів, і фізика його не враховує — дублює smokeHood/
  // rearBaffleWall нижче.
  // Виробничі розміри бафля — номінал мінус тепловий зазор (F1 ширина, F3
  // глибина; передній упор на уголках, задня щілина — байпас на розпалі).
  const fF1 = fitByKey.baffle, fF3 = fitByKey.baffleRear, fF2 = fitByKey.rail;
  const baffleWCm = fF1 ? fF1.cutMm / 10 : innerW;
  const baffleHCm = fF3 ? fF3.cutMm / 10 : baffleDepth;
  const baffleNote = lang === 'en'
    ? `angle ${cfg.baffle.angleDeg} deg, removable; gap ${fF1 ? fF1.gapMm : 0}/side, rear ${fF3 ? fF3.gapMm : 0} mm (front stop)`
    : `кут ${cfg.baffle.angleDeg}°, знімний; зазор ${fF1 ? fF1.gapMm : 0} мм/бік, задній ${fF3 ? fF3.gapMm : 0} мм (передній упор)`;
  const baffleP = add('Бафль (пластина)', 1, baffleWCm, baffleHCm, steelCm, `сталь ${steelMm} мм`, baffleNote);
  baffleP.fitRef = fF3 ? `${fF1.id}/${fF3.id}` : fF1?.id || null;
  const angleNote = lang === 'en'
    ? `baffle support, L${round(g.angleLegCm * 10, 0)}x${round(g.angleLegCm * 10, 0)}x${round(g.angleTCm * 10, 0)}${fF2 && fF2.status === 'fix' ? ` — bearing ${fF2.bearingMm} mm, needs L${fF2.legNeedMm}` : ''}`
    : `опора бафля, L${round(g.angleLegCm * 10, 0)}×${round(g.angleLegCm * 10, 0)}×${round(g.angleTCm * 10, 0)}${fF2 && fF2.status === 'fix' ? ` — опора ${fF2.bearingMm} мм, потрібен L${fF2.legNeedMm}` : ''}`;
  const angleP = add('Уголки бафля (Л/П, 2 шт)', 2, g.angleLen, g.angleLegCm, g.angleTCm, `сталь ${round(g.angleTCm * 10, 0)} мм`, angleNote, 'bar');
  angleP.fitRef = fF2?.id || null;
  if (refrT > 0) {
    const fBoard = fitByKey.board;
    const boardWCm = fBoard ? fBoard.cutMm / 10 : innerW;
    const boardP = add('Refractory плита над бафлем', 1, boardWCm, baffleHCm, refrT, 'vermiculite/CFB', fBoard ? `${lang === 'en' ? 'gap' : 'зазор'} ${fBoard.gapMm} мм/${lang === 'en' ? 'side' : 'бік'}` : '');
    boardP.fitRef = fBoard?.id || null;
  }
  // Засувка вторинного повітря (колишня «Засувка бафля»): фізично airflowPct
  // масштабує площу вторинних отворів (physics-model.js), тож деталь стоїть
  // у стовп-builder перед трубою вторинного повітря, не під бафлем.
  const damper = secondaryDamperLayout(cfg);
  add('Засувка вторинного повітря', 1, damper.flapCm, damper.flapCm, damper.tCm, 'сталь', 'у корпусі перед трубою Ø32');
  // Газові канали. Бічні напрямні верхнього ходу прибрано (рішення власника):
  // за 2.5 мм від бічних стінок — невидимий дубль без функції.
  const hoodY = smokeHoodY(cfg, steelCm);
  const hoodDepth = Math.max(8, (d / 2 - steelCm) - (chimZ + collarR) - 1.5);
  add('Димова полиця', 1, innerW, hoodDepth, steelCm, `сталь ${steelMm} мм`);
  add('Задня перепускна стінка', 1, innerW, Math.max(6, (hoodY - cfg.baffle.heightCm) * 0.55), steelCm, `сталь ${steelMm} мм`);
  // Внутрішня димова труба закриває комірний отвір у КРИШЦІ; у заднього
  // виходу кришка суцільна, тож ця деталь не потрібна.
  if (!isRear) add('Внутрішня димова труба (flue bell)', 1, Math.PI * chimR * 1.06 * 2, flueBellH, 0.3, 'сталь 3 мм', 'Ø' + round(chimR * 2.12, 1) + ' см, розгортка', 'tube', Math.PI * chimR * 2);
  add('Люк чистки + кришка', 1, 8.2, 8.2, 0.9, 'сталь', 'Ø68/82 мм', 'purchased');
  // Повітряні системи — короби з листа 3 мм і готові труби (маса = розгортка × товщина стінки).
  const wallT = 0.3;
  // Primary: 2 овальні отвори в передній плиті + одна заслінка 3 мм на обидва, ходить угору. Розмір - з тієї самої
  // функції, що й у 3D (primaryOvalLayout).
  const oval = primaryOvalLayout(cfg, steelCm);
  // Низька піч: у верхньому положенні пластина заходить під раму дверцят - кажемо це прямо в нотатці.
  const gateUnderDoor = oval.yCm + oval.travelCm + oval.gateHCm / 2 > oval.openingBottom - DOOR_OVERLAP_CM;
  const travelMm = Math.round(oval.travelCm * 10);
  const gateNote = lang === 'en'
    ? `holes in the front plate, under the door; the gate slides ${travelMm} mm up in guides, a detent holds it open${gateUnderDoor ? '; note: fully open it reaches behind the door frame' : ''}`
    : `отвори в передній плиті під дверцятами; заслінка ходить угору на ${travelMm} мм у напрямних, фіксатор тримає відкритою${gateUnderDoor ? '; увага: у верхньому положенні заходить під раму дверцят' : ''}`;
  add('Primary — 2 овальні отвори + заслінка', 1, oval.gateWCm, oval.gateHCm, oval.gateTCm, 'сталь 3 мм', gateNote);
  add('Напрямні primary-заслінки (Л/П)', 2, 1.5, oval.guideHCm, 0.7, 'сталь', lang === 'en' ? '4 mm spacer + 3 mm cover; slot for the 3 mm plate' : 'прокладка 4 мм + накладка 3 мм; паз під пластину 3 мм', 'bar');
  add('Упор primary-заслінки (нижній)', 1, oval.stopWCm, oval.stopHCm, oval.stopTCm, 'сталь', lang === 'en' ? 'weld under the closed plate: without it the gate drops out of the guides' : 'приварити під закритою пластиною: без нього заслінка випаде з напрямних', 'bar');
  // Secondary: 2 стояки + поперечна SS-труба з отворами.
  const intake = bottomIntakeGeometry(cfg);
  const pattern = secondaryHolePattern(cfg);
  const secRiserDev = 2 * (cfg.secondaryAir.channelWidthCm + cfg.secondaryAir.channelDepthCm);
  // Довжина - та сама, що в 3D: стояк доходить до поперечної труби, preheatLengthCm тут лише верхня межа.
  const riserLen = secondaryRiserLayout(cfg).lenCm;
  add('Secondary стояки (Л/П)', 2, secRiserDev, riserLen, wallT, 'сталь 3 мм', 'розгортка короба', 'tube', 0, true);
  const fTube = fitByKey.tube;
  const holeNote = lang === 'en'
    ? `D32x1.5, ${pattern.count}xD${round(pattern.diaCm * 10, 0)} mm in ${pattern.rows} row(s), pitch ${round(pattern.pitchCm, 1)} cm${fTube ? `; axial float ${fTube.floatMm} mm, hole D${fTube.holeMm} mm` : ''}`
    : `Ø32×1.5, ${pattern.count}×Ø${round(pattern.diaCm * 10, 0)} мм у ${pattern.rows} ряд(и), крок ${round(pattern.pitchCm, 1)} см${fTube ? `; осьовий хід ${fTube.floatMm} мм, отвір Ø${fTube.holeMm} мм` : ''}`;
  const tubeP = add('Secondary труба впоперек (SS)', 1, Math.PI * 3.2, pattern.tubeLenCm, 0.15, 'нерж. 1.5 мм', holeNote, 'tube');
  tubeP.fitRef = fTube?.id || null;
  // Нижній вхід secondary: профільний канал під днищем + щілина з повзуном.
  // Маса профілю рахується як розгортка стінки (kind 'tube'), а не як суцільний
  // брусок — інакше труба 60×40×2 «важила» б як пруток.
  let facePlateP = null;
  if (intake.buildable) {
    const ductDev = 2 * (intake.ductW + intake.ductH);
    const armDev = 2 * (intake.ductD + intake.ductH);
    const ductNote = lang === 'en'
      ? `profile tube ${round(intake.ductW * 10, 0)}×${round(intake.ductH * 10, 0)}×2, under the stove bottom, between the legs`
      : `профільна труба ${round(intake.ductW * 10, 0)}×${round(intake.ductH * 10, 0)}×2, під днищем, між ніжками`;
    const holeSize = `${round(intake.holeW * 10, 0)}×${round(intake.holeDepth * 10, 0)}`;
    const armNote = lang === 'en'
      ? `profile tube ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×2 along the rear edge, 2 slots ${holeSize} mm into the bottom, clear of the legs`
      : `профільна труба ${round(intake.ductD * 10, 0)}×${round(intake.ductH * 10, 0)}×2 вздовж задньої кромки, 2 вікна ${holeSize} мм у днищі, повз ніжки`;
    const faceNote = lang === 'en'
      ? `slot ${intake.slotW}×${intake.slotH} cm = ${intake.slotAreaCm2} cm2`
      : `щілина ${intake.slotW}×${intake.slotH} см = ${intake.slotAreaCm2} см2`;
    const sliderNote = lang === 'en'
      ? `travel ${intake.slotW} cm, mechanical stop min. ${INTAKE_MIN_STOP_PCT} %`
      : `хід ${intake.slotW} см, механічний упор мін. ${INTAKE_MIN_STOP_PCT} %`;
    add('Нижній вхід — канал поздовжній', 1, ductDev, intake.ductLenCm, 0.2, 'сталь/профіль 2 мм', ductNote, 'tube', 2 * intake.ductLenCm + ductDev);
    add('Нижній вхід — колектор поперечний', 1, armDev, intake.armSpanCm, 0.2, 'сталь/профіль 2 мм', armNote, 'tube', 2 * intake.armSpanCm + armDev + 4 * (intake.holeW + intake.holeDepth));
    facePlateP = add('Нижній вхід — плита з щілиною', 1, intake.ductW + 1.2, intake.ductH + 0.6, 0.3, 'сталь 3 мм', faceNote, 'sheet', 2 * (intake.ductW + intake.ductH));
    add('Нижній вхід — повзун + ручка', 1, intake.slotW + 1.6, intake.slotH + 1.2, 0.3, 'сталь 3 мм', sliderNote, 'sheet');
  }
  // Отвори листових деталей для різу (DXF): координати в мм від лівого нижнього кута заготовки, центр за ЗАОКРУГЛЕНИМ
  // розміром деталі з BOM. Формули - ті самі, що в 3D (config.js: cleanoutPortLayout, primaryOvalLayout, rearOutletLayout,
  // bottomIntakeGeometry). Щілину air-wash і отвори під її вісь додає блок air-wash нижче.
  const mm3 = (v) => round(v * 10, 3);
  const cleanout = cleanoutPortLayout(cfg, steelCm);
  backP.features.push({ key: 'cleanout', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: mm3(cleanout.yCm), rMm: mm3(cleanout.rCm) });
  if (isRear) backP.features.push({ key: 'rearOutlet', type: 'circle', cxMm: mm3(backP.wCm / 2), cyMm: mm3(rl.yCm), rMm: mm3(rl.collarR) });
  if (intake.buildable) {
    for (const sx of [-1, 1]) {
      floorP.features.push({ key: 'floorWindow', type: 'rect', cxMm: mm3(floorP.wCm / 2 + sx * intake.riserX), cyMm: mm3(intake.holeZ + d / 2), wMm: mm3(intake.holeW), hMm: mm3(intake.holeDepth) });
    }
    facePlateP.features.push({ key: 'intakeSlot', type: 'rect', cxMm: mm3(facePlateP.wCm / 2), cyMm: mm3(facePlateP.hCm / 2), wMm: mm3(intake.slotW), hMm: mm3(intake.slotH) });
  }
  for (const sx of [-1, 1]) {
    underDoorP.features.push({ key: 'primaryOval', type: 'ellipse', cxMm: mm3(underDoorP.wCm / 2 + sx * oval.xCm), cyMm: mm3(oval.yCm), rxMm: mm3(oval.ovalWCm / 2), ryMm: mm3(oval.ovalHCm / 2) });
  }
  if (cfg.combustion && cfg.combustion.tertiary && cfg.combustion.tertiary.enabled) {
    const fTert = fitByKey.tertiary;
    const tertNote = `${cfg.combustion.tertiary.holeCount}×Ø${cfg.combustion.tertiary.holeDiameterCm} см` + (fTert ? (lang === 'en' ? `; axial float ${fTert.floatMm} mm, hole D${fTert.holeMm} mm` : `; осьовий хід ${fTert.floatMm} мм, отвір Ø${fTert.holeMm} мм`) : '');
    const tertP = add('Третинна труба (tertiary)', 1, Math.PI * 1.6, Math.max(14, innerW * 0.8), 0.15, 'нерж. 1.5 мм', tertNote, 'tube');
    tertP.fitRef = fTert?.id || null;
  }
  if (cfg.combustion && cfg.combustion.catalyst && cfg.combustion.catalyst.enabled) {
    add('Каталітичний стільник', 1, cfg.chimney.diameterCm, cfg.chimney.diameterCm, 2.5, 'каталізатор', '', 'purchased');
  }
  // Air-wash: щілина в панелі над дверцятами, за нею гнутий козирок (одна деталь) з боковинками, заслінка на осі, упорні
  // кільця й ручка. Дверцята без скла: жодної з цих деталей та отворів немає.
  const wash = airWashLayout(cfg, steelCm);
  if (wash) {
    const longFlap = wash.flapWCm > 40;
    const washWarn = (wash.underShelf ? '' : lang === 'en' ? '; note: too little room above the door, the hood runs into the smoke shelf' : '; увага: над дверцятами замало місця, козирок заходить у димову полицю')
      + (wash.aboveDoorOk ? '' : lang === 'en' ? '; note: the slot does not fit above the door' : '; увага: щілина не вміщується над дверцятами');
    // Числа нотаток - мм із розкладки (config.js); в українському тексті десяткова кома.
    const mmTxt = (cm) => String(round(cm * 10, 1)).replace('.', lang === 'en' ? '.' : ',');
    const bendR = mmTxt(AIR_WASH_BEND_R_CM), reach = mmTxt(wash.hoodOutCm), bendAt = mmTxt(wash.hoodBendCm), holeD = mmTxt(wash.holeRCm * 2);
    const maxDeg = Math.round(wash.flapMaxDeg), ribH = mmTxt(AIR_WASH_RIB_H_CM), ribAt = Math.ceil(wash.ribFromEdgeCm * 10 - 1e-6);
    const hoodP = add('Air-wash козирок (гнутий)', 1, wash.hoodWCm, wash.hoodFlatCm, wash.wallTCm, 'сталь 3 мм', (lang === 'en'
      ? `one 90° bend, inner radius ${bendR} mm, reach ${reach} mm from the front panel; bend line (layer MARK in the DXF) ${bendAt} mm from the edge welded to the panel above the slot, the wall hangs down; the height is the developed length - check it on your press brake`
      : `один згин 90°, внутрішній радіус ${bendR} мм, виступ ${reach} мм від передньої панелі; лінія згину (шар MARK у DXF) за ${bendAt} мм від краю, який приварюється до панелі над щілиною, стінка йде вниз; висота заготовки - розгортка, перевірити під свій листогиб`) + washWarn);
    const washSideP = add('Air-wash козирок — боковинки (Л/П)', 2, wash.sideWCm, wash.sideHCm, wash.wallTCm, 'сталь 3 мм', lang === 'en'
      ? `inside the hood profile, front edge against the front panel; hole D${holeD} for the axle; chamfer the corner at the bend by ${bendR} mm (inner bend radius)`
      : `усередині профілю козирка, передньою кромкою до передньої панелі; отвір Ø${holeD} під вісь; кут біля згину зняти фаскою ${bendR} мм (внутрішній радіус згину)`);
    add('Air-wash заслінка (флоп)', 1, wash.flapWCm, wash.flapHCm, wash.wallTCm, 'сталь 3 мм',
      (lang === 'en' ? `weld the top edge to the axle; closed it covers the slot, turning the axle swings it back until it rests on the hood wall (about ${maxDeg}°)` : `приварити верхнім краєм до осі; закрита - перекриває щілину, поворот осі відводить назад до упору в стінку козирка (≈${maxDeg}°)`)
      + (!longFlap ? '' : lang === 'en'
        ? `; long strip: an edge flange does not fit here; for stiffness add a strip up to ${ribH} mm high on the firebox face, no closer than ${ribAt} mm to the bottom edge, or make two sections`
        : `; довга смуга: відбортовка краю тут не вміщується; для жорсткості - смужка до ${ribH} мм заввишки на грані з боку топки, не ближче ${ribAt} мм до нижнього краю, або дві секції`));
    add('Вісь air-wash заслінки (пруток Ø8)', 1, wash.rodLenCm, wash.rodDCm, wash.rodDCm, 'сталь', lang === 'en' ? 'through the hood side plates and both side panels' : 'крізь боковинки козирка й обидві боковини печі', 'bar');
    const playMm = round(wash.collarPlayCm * 10, 1), boreMm = round(wash.rodDCm * 10, 0), odMm = round(wash.collarODCm * 10, 0), collarMm = round(wash.collarWCm * 10, 0);
    add('Air-wash упорні кільця осі', 2, wash.collarODCm, wash.collarODCm, wash.collarWCm, 'сталь', lang === 'en'
      ? `bore D${boreMm}, outer D${odMm}, width ${collarMm} mm, set screw; inside the hood between the flap ends and the side plates, play ${playMm} mm per side`
      : `отвір Ø${boreMm}, зовні Ø${odMm}, ширина ${collarMm} мм, зі стопорним гвинтом; усередині козирка між торцями заслінки й боковинками, люфт ${String(playMm).replace('.', ',')} мм з боку`, 'purchased');
    add('Air-wash ручка заслінки', 1, 6, 3, 0.8, 'сталь', lang === 'en' ? 'on the right end of the axle, lever pointing back; a spring washer holds the position' : 'на правому кінці осі, важіль назад; пружинна шайба тримає положення', 'bar');
    // Отвори й лінії під це в листових деталях: щілина над дверцятами, вісь крізь боковини печі й боковинки козирка,
    // лінія згину козирка (шар MARK, не отвір) за hoodBendCm від краю заготовки, що приварюється до панелі.
    overDoorP.features.push({ key: 'airWashSlot', type: 'rect', cxMm: mm3(overDoorP.wCm / 2), cyMm: mm3(wash.slotYCm - openingTop), wMm: mm3(wash.slotWCm), hMm: mm3(wash.slotHCm) });
    sideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(steelCm + wash.rodBackCm), cyMm: mm3(wash.rodYCm), rMm: mm3(wash.holeRCm) });
    washSideP.features.push({ key: 'airWashRod', type: 'circle', cxMm: mm3(wash.rodBackCm), cyMm: mm3(wash.rodYCm - wash.hoodBottomY), rMm: mm3(wash.holeRCm) });
    hoodP.features.push({ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: mm3(wash.hoodBendCm), x2Mm: mm3(hoodP.wCm), y2Mm: mm3(wash.hoodBendCm) });
  }
  // Шамот + ізоляція
  const cw = Math.max(10, w - steelCm * 2);
  const cd = Math.max(10, d - steelCm * 2);
  const linerTopY = Math.max(steelCm * 4, Math.min(h - steelCm * 2 - insT, cfg.baffle.heightCm - steelCm));
  const brickH = Math.max(10, linerTopY - steelCm - insT - brickT);
  const fBrick = fitByKey.brick;
  const brickGapNote = fBrick ? (lang === 'en' ? `gap ${fBrick.gapMm} mm/side` : `зазор ${fBrick.gapMm} мм/бік`) : '';
  const brickFloorP = add('Шамот — дно', 1, cw - insT * 2 - (fBrick ? fBrick.gapMm / 5 : 0), cd - insT * 2 - (fBrick ? fBrick.gapMm / 5 : 0), brickT, 'шамот', brickGapNote);
  brickFloorP.fitRef = fBrick?.id || null; brickFloorP.tolMm = fBrick ? 2 : null;
  const brickWallP = add('Шамот — стіни (Л/П/З)', 3, brickH, Math.max(10, cd - insT * 2) - (fBrick ? fBrick.gapMm / 5 : 0), brickT, 'шамот', ['Л + П + задня', brickGapNote].filter(Boolean).join('; '));
  brickWallP.fitRef = fBrick?.id || null; brickWallP.tolMm = fBrick ? 2 : null;
  if (insT > 0) add('Ізоляція топки (4 сторони)', 4, cw, linerTopY - steelCm, insT, 'vermiculite/CFB');
  // Димохід
  if (isRear) {
    // Вертикаль починається над трійником і доходить до тієї самої
    // абсолютної висоти, що й у верхнього виходу (та сама формула, що в 3D).
    const riseY0 = rl.yCm + rl.teeH / 2;
    const topAbs = h - rl.steelT / 2 + cfg.chimney.heightCm;
    const riserLen = Math.max(10, topAbs - riseY0);
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см', 1, Math.PI * chimR * 2, riserLen, 0.3, 'сталь 3 мм', 'розгортка', 'tube', Math.PI * chimR * 2);
    add('Комір заднього виходу', 1, Math.PI * collarR * 2, steelCm * 2.2, 0.3, 'сталь', '', 'tube', 0, true);
    const connNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, slope up towards the tee (practical recommendation, about 2%)`
      : `Ø${cfg.chimney.diameterCm} см, ухил угору до трійника (практична рекомендація, близько 2%)`;
    add('Горизонтальний патрубок', 1, Math.PI * chimR * 2, rl.connectorCm, 0.3, 'сталь 3 мм', connNote, 'tube', Math.PI * chimR * 2);
    const teeNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, cleanout cap at the bottom`
      : `Ø${cfg.chimney.diameterCm} см, заглушка ревізії знизу`;
    add('Трійник 90° з ревізією', 1, cfg.chimney.diameterCm, cfg.chimney.diameterCm * 1.3, 0.3, 'сталь', teeNote, 'purchased');
  } else if (cfg.chimney.route === 'wall') {
    // Верхній вихід у стінний димохід — ті самі формули, що в stove-builder.js:
    // підйом над кришкою (wallRiseCm), горизонталь назад 0.3·D + патрубок,
    // вертикаль до тієї ж абсолютної висоти, два коліна 90°.
    const wallRiseCm = Math.min(cfg.chimney.heightCm * 0.5, 40);
    const runCm = d * 0.3 + rl.connectorCm;
    const pipeDev = Math.PI * chimR * 2;
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см — підйом', 1, pipeDev, wallRiseCm, 0.3, 'сталь 3 мм', 'розгортка', 'tube', pipeDev);
    const runNote = lang === 'en'
      ? `Ø${cfg.chimney.diameterCm} cm, slope up towards the wall (practical recommendation, about 2%)`
      : `Ø${cfg.chimney.diameterCm} см, ухил угору до стіни (практична рекомендація, близько 2%)`;
    add('Горизонталь до стінного димоходу', 1, pipeDev, runCm, 0.3, 'сталь 3 мм', runNote, 'tube', pipeDev);
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см — вертикаль', 1, pipeDev, Math.max(10, cfg.chimney.heightCm - wallRiseCm), 0.3, 'сталь 3 мм', 'розгортка', 'tube', pipeDev);
    add('Коліно 90°', 2, cfg.chimney.diameterCm, cfg.chimney.diameterCm * 1.3, 0.3, 'сталь', `Ø${cfg.chimney.diameterCm}`, 'purchased');
    add('Комір димоходу', 1, Math.PI * collarR * 2, steelCm * 2.2, 0.3, 'сталь', '', 'tube', 0, true);
  } else {
    add('Димохід Ø' + cfg.chimney.diameterCm + ' см', 1, Math.PI * chimR * 2, cfg.chimney.heightCm, 0.3, 'сталь 3 мм', 'розгортка', 'tube', Math.PI * chimR * 2);
    add('Комір димоходу', 1, Math.PI * collarR * 2, steelCm * 2.2, 0.3, 'сталь', '', 'tube', 0, true);
  }
  // Ніжки
  // Ніжки — ПРОФІЛЬНА труба 50×50×3 (≈4.4 кг/м), а не суцільний пруток:
  // раніше рядок рахувався як 5×5 см суцільного перерізу (19.6 кг/м) і на
  // Standard давав 11.8 кг замість ~2.8 кг. Маса = розгортка стінки × товщина,
  // так само, як в інших профілів/коробів (kind 'tube').
  if (legH > 0) {
    const legNote = lang === 'en'
      ? 'profile tube 50×50×3, welded to the 5 mm bottom'
      : 'профільна труба 50×50×3, приварена до днища 5 мм';
    add('Ніжки 50×50', 4, LEG_SIZE_CM * 4, legH, 0.3, 'сталь/профіль', legNote, 'tube', LEG_SIZE_CM * 4);
  }
  // Теплові екрани
  // Теплові екрани — лише якщо увімкнені (опція).
  if (cfg.visibility && cfg.visibility.shields) {
    // Задній екран доводиться обрізати під комір, інакше він перетинає трубу
    // (у свипі — 942/1800 печей). Бічні екрани лишаються повними.
    const shieldH = isRear ? Math.max(6, Math.min(h * 0.78, rl.yCm - rl.collarR - 6)) : h * 0.78;
    add('Тепловий екран — задній', 1, w - 4, shieldH, 0.3, 'сталь 3 мм', 'зазор 3.2 см');
    add('Тепловий екран — бічні (Л/П)', 2, d - 4, h * 0.78, 0.3, 'сталь 3 мм');
  }

  // Номер деталі = 1-based індекс рядка BOM (перший стовпчик CSV і мітка в DXF). Новий рядок додавати лише за наявним порядком add().
  parts.forEach((p, i) => { p.no = i + 1; });
  const steelMass = parts.filter(p => METAL_RX.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const brickMass = parts.filter(p => /firebrick|шамот/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const glassMass = parts.filter(p => /glass|скло/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const insMass = parts.filter(p => /vermiculite|CFB|вермикуліт/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0);
  const cutParts = parts.filter(p => METAL_RX.test(p.mat) && (p.kind === 'sheet' || p.kind === 'bar' || p.kind === 'tube'));
  const cutAreaCm2 = cutParts.reduce((s, p) => s + p.areaCm2 * p.qty, 0);
  const physics = physicsResult || PhysicsModel.evaluate(cfg);
  const fitIssues = fitPlan.rows.filter(r => r.status === 'fix').length;

  return {
    estimate: true,
    stationary: true, // фізика — стаціонарна модель (transitionDisclaimer), не розпал/дозавантаження
    parts,
    weldPlan,
    fitPlan,
    fitIssues,
    totals: {
      steelMassKg: round(steelMass, 1),
      brickMassKg: round(brickMass, 1),
      insulationMassKg: round(insMass, 1),
      glassMassKg: round(glassMass, 2),
      totalMassKg: round(steelMass + brickMass + glassMass + insMass, 1),
      steelAreaM2: round(cutAreaCm2 / 10000, 2),
      cutAreaM2: round((cutAreaCm2 * BLANK_ALLOWANCE) / 10000, 2), // площа заготовок із запасом (оцінка), НЕ довжина/площа різу й не результат розкладки
      // Джерело — план швів (12 груп ISO 2553), а не сума per-деталь weldCm:
      // деталі поза планом (напр. нижній вхід) у офіційний підсумок не входять.
      weldMeters: weldPlan.totalM,
      purchasedCount: parts.filter(p => p.kind === 'purchased').reduce((s, p) => s + p.qty, 0),
      partCount: parts.reduce((s, p) => s + p.qty, 0),
    },
    metrics: {
      heatOutputKw: physics.metrics.heatOutputKw,
      efficiencyPct: physics.metrics.efficiencyPct,
      fireboxLiters: physics.metrics.fireboxLiters,
    },
  };
}

// Запас до площі заготовок (BLANK_ALLOWANCE, thresholds.js) — константа-ОЦІНКА, плоска
// надбавка; реальної розкладки (nesting) у коді немає.

export function bomToCsv(bom, lang = 'uk') {
  const head = lang === 'en'
    ? 'No,Part,Qty,Width cm,Height cm,Thickness cm,Type,Blank area cm2,Mass kg,Material,Weld cm,Note'
    : '№,Деталь,К-ть,Ширина см,Висота см,Товщина см,Тип,Площа заготовки см2,Маса кг,Матеріал,Шов см,Примітка';
  const kindTxt = lang === 'en'
    ? { sheet: 'sheet', bar: 'bar', tube: 'developed', purchased: 'purchased' }
    : { sheet: 'лист', bar: 'планка', tube: 'розгортка', purchased: 'покупна' };
  const esc = (v) => { const s = String(v == null ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const tx = PROD_TXT[lang] || PROD_TXT.uk;
  const noteOf = (p) => {
    const tol = p.tolMm != null ? `±${p.tolMm} ${tx.tolUnit}` : '';
    return [p.note, p.weldRef, p.fitRef, tol].filter(Boolean).join('; ');
  };
  const rows = bom.parts.map((p) => [
    p.no, p.name, p.qty, p.wCm, p.hCm, p.tCm, kindTxt[p.kind] || p.kind,
    (p.kind === 'purchased' ? '' : p.areaCm2), p.massKg, p.mat, p.weldCm, noteOf(p),
  ].map(esc).join(','));
  // Підсумок — теж рівно 12 полів (як заголовок і кожен рядок деталі): решта
  // колонок порожні, а зведення тексту йде в останню (Примітка/Note), інакше
  // короткий "РАЗОМ,,сталь Х кг,..." рядок ламав табличні парсери, які
  // очікують однакову кількість полів у кожному рядку CSV.
  const summary = lang === 'en'
    ? `steel ${bom.totals.steelMassKg} kg, brick ${bom.totals.brickMassKg} kg, glass ${bom.totals.glassMassKg} kg, blanks ${bom.totals.cutAreaM2} m2 (+${BLANK_ALLOWANCE_PCT}% allowance), weld ${bom.totals.weldMeters} m, purchased ${bom.totals.purchasedCount} pcs, total ${bom.totals.totalMassKg} kg (estimate)`
    : `сталь ${bom.totals.steelMassKg} кг, шамот ${bom.totals.brickMassKg} кг, скло ${bom.totals.glassMassKg} кг, заготовки ${bom.totals.cutAreaM2} м2 (+${BLANK_ALLOWANCE_PCT}% запас), шов ${bom.totals.weldMeters} м, покупних ${bom.totals.purchasedCount} шт, загалом ${bom.totals.totalMassKg} кг (оцінка)`;
  const totalsRow = ['', lang === 'en' ? 'TOTAL' : 'РАЗОМ', '', '', '', '', '', '', '', '', '', summary].map(esc).join(',');
  // Виробничий шар (блок G): ще 2 рядки по 12 полів — довідка про допуски й
  // дисклеймер стаціонарної моделі. Ті самі 12 колонок, решта полів порожні
  // (як і в рядку РАЗОМ; мітка в колонці «Деталь», «№» порожня), текст — в останньому полі (Примітка/Note).
  const S = STR[lang] || STR.uk;
  const tolRow = ['', tx.csvTolLabel, '', '', '', '', '', '', '', '', '', tx.csvTolerances].map(esc).join(',');
  const noteRow = ['', tx.csvNoteLabel, '', '', '', '', '', '', '', '', '', S.transitionDisclaimerShort].map(esc).join(',');
  return [head, ...rows, totalsRow, tolRow, noteRow].join('\n');
}

// DXF R12 ASCII для лазерного/плазмового різу: листові сталеві деталі (kind sheet) і розгортки з листа (kind tube з
// прапорцем flat у add()), розкладені js/cutlayout.js по листах 1250x2500 мм (окремі аркуші за товщиною). Одиниці -
// міліметри. Сутності: LINE, CIRCLE, TEXT.
// Шари: CUT (контури), HOLE (отвори), MARK (номери деталей = перший стовпчик BOM, лінії згину - features type 'line',
// їх позначають, а не ріжуть, і службові рядки INFO/WARN), SHEET
// (контур аркуша), NOTE (затверджена нотатка безпеки з js/safety.js). Нотатка: коментар групи 999 ПЕРШИМ рядком файлу
// і окремий TEXT на шарі NOTE поза листами (y < 0). Кирилиці в DXF немає навмисно: R12 не знає UTF-8, а кодової
// сторінки у файлі немає. Параметр lang на DXF не впливає (завжди англійський BOM). Без компенсації різу й підводів.
const DXF_LAYERS = [['CUT', 1], ['HOLE', 5], ['MARK', 3], ['SHEET', 8], ['NOTE', 2]];

// Повертає { text, layout }: рядок DXF і розкладка (sheets, oversize, notCut, warnings, orient) для перевірок і звітів.
// opts - необов'язкові параметри buildCutLayout (для тестів і порівнянь; buildDXF їх не передає: орієнтація 'auto').
export function buildDXFExport(cfg, opts = {}) {
  const bom = buildBOM(cfg, null, 'en');
  const layout = buildCutLayout(bom.parts, opts);
  const { lenMm, widMm, marginMm, gapMm } = layout.sheet;
  const out = [];
  const f3 = (v) => (Math.abs(v) < 0.0005 ? 0 : v).toFixed(3);
  const line = (layer, x1, y1, x2, y2) => {
    out.push('0', 'LINE', '8', layer, '10', f3(x1), '20', f3(y1), '30', f3(0), '11', f3(x2), '21', f3(y2), '31', f3(0));
  };
  const circle = (layer, cx, cy, r) => {
    out.push('0', 'CIRCLE', '8', layer, '10', f3(cx), '20', f3(cy), '30', f3(0), '40', f3(r));
  };
  const text = (tx, ty, h, s, layer = 'MARK') => {
    out.push('0', 'TEXT', '8', layer, '10', f3(tx), '20', f3(ty), '30', f3(0), '40', f3(h), '1', dxfAscii(s).slice(0, 200) || 'PART');
  };
  const rect = (layer, x0, y0, x1, y1) => { line(layer, x0, y0, x1, y0); line(layer, x1, y0, x1, y1); line(layer, x1, y1, x0, y1); line(layer, x0, y1, x0, y0); };

  // Службові рядки під нотаткою (y < 0): NOTE (10 мм) у (20, -30), далі INFO/WARN із кроком 14 мм від y = -50.
  const note = safetyDxfNote();
  text(20, -30, 10, note, 'NOTE');
  const service = [`INFO UNITS MM. SHEET ${lenMm}X${widMm}. MARGIN ${marginMm} GAP ${gapMm}. NO KERF COMPENSATION, NO LEAD-INS. NUMBERS = BOM NO. SIMPLE SHELF LAYOUT, NOT OPTIMISED.`];
  if (layout.sheets.some((s) => s.placements.some((p) => p.features.some((f) => f.type === 'line')))) service.push('INFO A LINE ON LAYER MARK IS A BEND LINE: MARK IT, DO NOT CUT.');
  for (const w of layout.warnings) service.push(w.text);
  // У DXF лише ASCII: знаки з назв замінюємо на читані, інакше dxfAscii лишив би пробіл («Ø17.5» -> «17.5», «50×50» -> «50 50»).
  const asciiName = (s) => s.replace(/Ø/g, 'D').replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[—–]/g, '-');
  for (const n of layout.notCut) {
    service.push(`INFO #${n.no} x${n.qty} ${n.reason} ${Math.round(n.wCm * 10)}x${Math.round(n.hCm * 10)} t${n.tMm} mm - ${asciiName(n.name)}`);
  }
  service.forEach((s, i) => text(20, -50 - 14 * i, 6, s));

  for (const s of layout.sheets) {
    rect('SHEET', s.x0, s.y0, s.x0 + s.wMm, s.y0 + s.hMm);
    text(s.x0, s.hMm + 20, 20, `SHEET ${s.index} T${s.tMm} MM ${s.wMm}X${s.hMm} PARTS ${s.placements.length}`, 'SHEET');
    for (const p of s.placements) {
      for (const hf of p.features) {
        if (hf.type === 'line') line('MARK', hf.x1, hf.y1, hf.x2, hf.y2); // лінія згину: гравірувати, не різати
        else if (hf.type === 'circle') circle('HOLE', hf.cx, hf.cy, hf.r);
        else if (hf.type === 'rect') rect('HOLE', hf.cx - hf.w / 2, hf.cy - hf.h / 2, hf.cx + hf.w / 2, hf.cy + hf.h / 2);
        else {
          const pts = Array.from({ length: ELLIPSE_SEGMENTS }, (_, k) => {
            const a = (2 * Math.PI * k) / ELLIPSE_SEGMENTS;
            return [hf.cx + hf.rx * Math.cos(a), hf.cy + hf.ry * Math.sin(a)];
          });
          pts.forEach((pt, k) => { const q = pts[(k + 1) % pts.length]; line('HOLE', pt[0], pt[1], q[0], q[1]); });
        }
      }
      rect('CUT', p.xMm, p.yMm, p.xMm + p.wMm, p.yMm + p.hMm);
      text(p.markX, p.markY, p.markH, p.label);
    }
  }

  const head = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '70', '1', '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', String(DXF_LAYERS.length),
    ...DXF_LAYERS.flatMap(([name, color]) => ['0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS']),
    '0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  return { text: ['999', note, ...head, ...out, '0', 'ENDSEC', '0', 'EOF'].join('\n'), layout };
}

export function buildDXF(cfg, lang = 'uk') {
  void lang;
  return buildDXFExport(cfg).text;
}

// Технічне креслення у SVG: front/side/top. Підлога — внизу (Y інвертований коректно).
export function buildDrawingSVG(cfg, lang = 'uk') {
  const { widthCm: W, depthCm: D, heightCm: H, legHeightCm: L } = cfg.dimensions;
  const steelMm = cfg.materials.steelThicknessMm;
  const steelCm = steelMm / 10;
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const scale = 3; // px per cm
  const margin = 70;
  const px = (v) => round(v * scale, 1);
  const u = lang === 'en' ? 'cm' : 'см';
  const lbBody = lang === 'en' ? 'Body H' : 'H корпусу';
  const lbLegs = lang === 'en' ? 'Legs' : 'Ніжки';
  const lbTotal = lang === 'en' ? 'Overall H' : 'H загальна';
  const lbDoor = lang === 'en' ? 'door' : 'дверцята';
  const lbBaffle = lang === 'en' ? 'baffle Y' : 'бафль Y';
  const lbRear = lang === 'en' ? 'rear outlet Ø' : 'задній вихід Ø';
  const lbConn = lang === 'en' ? 'connector' : 'патрубок';
  const lbOutletY = lang === 'en' ? 'outlet Y' : 'Y виходу';
  const lbBack = lang === 'en' ? 'back' : 'зад';
  const lbFront = lang === 'en' ? 'front' : 'перед';
  const lbTee = lang === 'en' ? 'tee' : 'трійник';
  // ВЛАСНІ імена для нових величин: L і D у цій функції вже означають ніжки
  // і глибину корпусу, тож «довжина патрубка» й «діаметр труби» — окремо.
  const lbIntake = lang === 'en' ? 'bottom intake' : 'нижній вхід';
  const isRearView = cfg.chimney?.outlet === 'rear';
  const rl = rearOutletLayout(cfg);
  // Виробничий шар (блок G): план швів/посадок — джерело виносок ISO 2553,
  // таблиці посадок і технічних вимог на кресленні.
  const weldPlan = buildWeldPlan(cfg);
  const fitPlan = buildFitPlan(cfg);
  const tx = PROD_TXT[lang] || PROD_TXT.uk;
  const bomForMass = buildBOM(cfg, null, lang);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Нижній канал secondary малюємо на всіх видах: інакше креслення й BOM
  // розійшлися б на цілий вузол під днищем (і монтажник приварив би ніжки
  // там, де має проходити канал).
  const bi = bottomIntakeGeometry(cfg);
  const connLenCm = isRearView ? rl.connectorCm : 0;
  const flueDiaCm = cfg.chimney.diameterCm;
  const outletYCm = rl.yCm;
  const dimLine = (x1, y1, x2, y2, label, side = 'top') => {
    const midX = (x1 + x2) / 2, midY = (y1 + y2) / 2;
    const tx = side === 'top' ? midX : midX - 6;
    const ty = side === 'top' ? midY - 8 : midY + 4;
    // Плашка під підпис має підлаштовуватись під довжину тексту, інакше довші
    // підписи ("H корпусу 95 см", "H загальна 110 см") вилазять за рамку 64px
    // і перекриваються з сусідніми.
    const boxW = Math.max(64, label.length * 6.3 + 14);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#333" stroke-width="1" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
      <rect x="${tx - boxW / 2}" y="${ty - 10}" width="${boxW}" height="16" rx="3" fill="#fff" stroke="#4f8cff"/><text x="${tx}" y="${ty + 2}" text-anchor="middle" font-size="10" fill="#172033">${label}</text>`;
  };

  // ---- FRONT VIEW ----
  const fw = px(W), fh = px(H + L);
  const fx0 = margin, fy0 = margin;
  const floorY = fy0 + fh;                      // низ = підлога
  const sy = (cm) => floorY - px(cm);           // см від підлоги → екран Y
  const doorW = Math.min(cfg.door.widthCm, W - steelCm * 4);
  const doorH = Math.min(cfg.door.heightCm, H - steelCm * 4);
  const doorCenterCm = L + H * 0.48;
  const dx0 = fx0 + (fw - px(doorW)) / 2;
  const dyTop = sy(doorCenterCm + doorH / 2);
  const baffleY = Math.max(steelCm * 4, Math.min(H - steelCm * 2, cfg.baffle.heightCm));
  const front = `
    <rect x="${fx0}" y="${fy0}" width="${fw}" height="${fh}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${L > 0 ? `<line x1="${fx0}" y1="${sy(L)}" x2="${fx0 + fw}" y2="${sy(L)}" stroke="#172033" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    <rect x="${dx0}" y="${dyTop}" width="${px(doorW)}" height="${px(doorH)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1" stroke-dasharray="4 2"/>
    <text x="${dx0 + px(doorW) / 2}" y="${dyTop + px(doorH) / 2}" text-anchor="middle" font-size="10" fill="#4f8cff">${lbDoor}</text>
    <line x1="${fx0}" y1="${sy(L + baffleY)}" x2="${fx0 + fw}" y2="${sy(L + baffleY)}" stroke="#c56a2d" stroke-width="1.5" stroke-dasharray="6 3"/>
    <text x="${fx0 + fw - 8}" y="${sy(L + baffleY) - 4}" text-anchor="end" font-size="9" fill="#c56a2d">${lbBaffle}=${cfg.baffle.heightCm} ${u}</text>
    ${isRearView ? `<circle cx="${fx0 + fw / 2}" cy="${sy(L + outletYCm)}" r="${px(flueDiaCm / 2)}" fill="none" stroke="#4f8cff" stroke-width="1" stroke-dasharray="4 2"/>
    <text x="${fx0 + fw / 2}" y="${sy(L + outletYCm) - px(flueDiaCm / 2) - 4}" text-anchor="middle" font-size="9" fill="#4f8cff">${lbRear}${flueDiaCm} ${u}</text>` : ''}
    ${bi.buildable ? `<rect x="${fx0 + fw / 2 - px(bi.ductW / 2)}" y="${sy(L)}" width="${px(bi.ductW)}" height="${px(bi.ductH)}" fill="#eafaf0" stroke="#22c55e" stroke-width="1"/>
    <rect x="${fx0 + fw / 2 - px(bi.slotW / 2)}" y="${sy(L - (bi.ductH - bi.slotH) / 2)}" width="${px(bi.slotW)}" height="${px(bi.slotH)}" fill="#fff" stroke="#22c55e" stroke-width="1" stroke-dasharray="3 2"/>
    <text x="${fx0 + fw / 2 + px(bi.ductW / 2) + 4}" y="${sy(L - bi.ductH / 2) + 3}" font-size="9" fill="#22c55e">${lbIntake} ${bi.slotW}×${bi.slotH} ${u}</text>` : ''}
    ${dimLine(fx0, floorY + 20, fx0 + fw, floorY + 20, `W ${W} ${u} ±${tolFor(ISO13920_B, W * 10)}`, 'top')}
    ${dimLine(fx0 + fw + 20, sy(L), fx0 + fw + 20, sy(L + H), `${lbBody} ${H} ${u} ±${tolFor(ISO13920_B, H * 10)}`, 'side')}
    ${L > 0 ? dimLine(fx0 + fw + 48, sy(0), fx0 + fw + 48, sy(L + H), `${lbTotal} ${H + L} ${u} ±${tolFor(ISO13920_B, (H + L) * 10)}`, 'side') : ''}
    ${L > 0 ? dimLine(fx0 - 22, sy(0), fx0 - 22, sy(L), `${lbLegs} ${L} ${u} ±${tolFor(ISO13920_B, L * 10)}`, 'side') : ''}
  `;
  // ---- SIDE VIEW ---- (лівий край = ЗАД печі, як і верхній край виду зверху)
  // Задній патрубок малюється ліворуч від виду, тож зсуваємо вид і на ту саму
  // величину збільшуємо totalW — інакше патрубок до 150 см (450 px) наїхав би
  // на фронтальний вид, а бічний вид обрізався б по краю полотна.
  const sideShift = isRearView ? px(connLenCm + flueDiaCm) : 0;
  const sx0 = margin + fw + 150 + sideShift;
  const sw = px(D);
  const connX0 = sx0 - px(connLenCm);
  const outletCy = sy(L + outletYCm);
  const rearSide = isRearView ? `
    <rect x="${connX0}" y="${outletCy - px(flueDiaCm / 2)}" width="${px(connLenCm)}" height="${px(flueDiaCm)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <rect x="${connX0 - px(flueDiaCm / 2)}" y="${outletCy - px(rl.teeH / 2)}" width="${px(flueDiaCm)}" height="${px(rl.teeH)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <text x="${connX0}" y="${outletCy + px(rl.teeH / 2) + 11}" text-anchor="middle" font-size="9" fill="#4f8cff">${lbTee}</text>
    <line x1="${connX0}" y1="${outletCy - px(rl.teeH / 2)}" x2="${connX0}" y2="${fy0 - 14}" stroke="#4f8cff" stroke-width="1" stroke-dasharray="5 3"/>
    ${dimLine(connX0, outletCy - px(flueDiaCm / 2) - 16, sx0, outletCy - px(flueDiaCm / 2) - 16, `${lbConn} ${connLenCm} ${u}`, 'top')}
    ${dimLine(sx0 + sw + 20, sy(L), sx0 + sw + 20, outletCy, `${lbOutletY} ${round(outletYCm, 1)} ${u}`, 'side')}
  ` : '';
  const side = `
    <rect x="${sx0}" y="${fy0}" width="${sw}" height="${fh}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${L > 0 ? `<line x1="${sx0}" y1="${sy(L)}" x2="${sx0 + sw}" y2="${sy(L)}" stroke="#172033" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    <rect x="${sx0}" y="${sy(L + baffleY)}" width="${sw}" height="${px(brickT)}" fill="#f5e3d0" stroke="#c56a2d"/>
    ${isRearView ? '' : `<circle cx="${sx0 + px(D * 0.3)}" cy="${sy(L + H)}" r="${px(flueDiaCm / 2)}" fill="none" stroke="#172033" stroke-width="1"/>`}
    <text x="${sx0 + 3}" y="${fy0 - 5}" font-size="9" fill="#666">${lbBack}</text>
    <text x="${sx0 + sw - 3}" y="${fy0 - 5}" text-anchor="end" font-size="9" fill="#666">${lbFront}</text>
    ${bi.buildable ? `<rect x="${sx0}" y="${sy(L)}" width="${sw}" height="${px(bi.ductH)}" fill="#eafaf0" stroke="#22c55e" stroke-width="1"/>
    <text x="${sx0 + sw - 3}" y="${sy(L - bi.ductH) - 3}" text-anchor="end" font-size="9" fill="#22c55e">${lbIntake} ${bi.ductW}×${bi.ductH} ${u}</text>` : ''}
    ${rearSide}
    ${dimLine(sx0, floorY + 20, sx0 + sw, floorY + 20, `D ${D} ${u} ±${tolFor(ISO13920_B, D * 10)}`, 'top')}
  `;
  // ---- TOP VIEW ---- (перед унизу, зад/димохід — вище)
  // Той самий зсув по вертикалі: патрубок заднього виходу виходить ЗА задній
  // край кришки, тож вид зверху опускаємо (totalH рахується від ty0).
  const ty0 = fy0 + fh + 80 + (isRearView ? px(connLenCm + flueDiaCm) : 0);
  // Вид зверху — єдине місце, де видно головне обмеження компонування:
  // канал мусить пройти МІЖ ніжками, а отвори в днищі — повз їхній слід.
  const tX = (x) => fx0 + fw / 2 + px(x);
  const tZ = (z) => ty0 + px(D / 2 + z);
  const legPlan = L > 0 ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) =>
    `<rect x="${tX(sx * (W / 2 - 6) - 2.5)}" y="${tZ(sz * (D / 2 - 6) - 2.5)}" width="${px(5)}" height="${px(5)}" fill="#dfe3ea" stroke="#172033" stroke-width="1"/>`).join('') : '';
  const topIntake = `${legPlan}${bi.buildable ? `
    <rect x="${tX(-bi.ductW / 2)}" y="${tZ(-D / 2 + bi.ductD)}" width="${px(bi.ductW)}" height="${px(bi.ductLenCm)}" fill="none" stroke="#22c55e" stroke-width="1" stroke-dasharray="5 3"/>
    <rect x="${tX(-bi.armSpanCm / 2)}" y="${tZ(-D / 2)}" width="${px(bi.armSpanCm)}" height="${px(bi.ductD)}" fill="none" stroke="#22c55e" stroke-width="1" stroke-dasharray="5 3"/>
    ${[-bi.riserX, bi.riserX].map((hx) => `<rect x="${tX(hx - bi.holeW / 2)}" y="${tZ(bi.holeZ - bi.holeDepth / 2)}" width="${px(bi.holeW)}" height="${px(bi.holeDepth)}" fill="#22c55e" stroke="#22c55e" stroke-width="1"/>`).join('')}
    <text x="${tX(0)}" y="${tZ(D / 2) - 6}" text-anchor="middle" font-size="9" fill="#22c55e">${lbIntake}</text>` : ''}`;
  const top = `
    <rect x="${fx0}" y="${ty0}" width="${fw}" height="${sw}" fill="#f8f9fb" stroke="#172033" stroke-width="1.5"/>
    ${isRearView ? `<rect x="${fx0 + fw / 2 - px(flueDiaCm / 2)}" y="${ty0 - px(connLenCm)}" width="${px(flueDiaCm)}" height="${px(connLenCm)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <circle cx="${fx0 + fw / 2}" cy="${ty0 - px(connLenCm)}" r="${px(flueDiaCm / 2)}" fill="#fff" stroke="#4f8cff" stroke-width="1"/>
    <text x="${fx0 + fw / 2 + px(flueDiaCm / 2) + 4}" y="${ty0 - px(connLenCm) / 2}" font-size="9" fill="#4f8cff">${lbConn} ${connLenCm} ${u}</text>`
    : `<circle cx="${fx0 + fw / 2}" cy="${ty0 + px(D * 0.3)}" r="${px(flueDiaCm / 2)}" fill="#eef3fa" stroke="#4f8cff" stroke-width="1"/>
    <text x="${fx0 + fw / 2}" y="${ty0 + px(D * 0.3) - px(flueDiaCm / 2) - 5}" text-anchor="middle" font-size="9" fill="#4f8cff">Ø${flueDiaCm} ${u}</text>`}
    ${topIntake}
    ${dimLine(fx0, ty0 + sw + 20, fx0 + fw, ty0 + sw + 20, `W ${W} ${u}`, 'top')}
  `;

  // ---- ВИНОСКИ ЗВАРНИХ ШВІВ (ISO 2553) — компактний гліф на виді ----
  // Колонка виносок ліворуч від фронтального виду: кожен W# зʼявляється тут
  // (виноска) і ще раз у повній таблиці швів праворуч (тест: data-weld
  // кожної групи трапляється щонайменше двічі).
  const calloutX = fx0 - 18;
  const calloutY0 = fy0 + 14;
  const callouts = weldPlan.rows.map((r, i) => {
    const ky = calloutY0 + i * 16;
    return weldSymbolSVG(calloutX + 20, ky, calloutX, ky, { ...r, tail: r.id }, { refLen: 20, compact: true });
  }).join('');

  // ---- ПАНЕЛЬ ПРАВОРУЧ: таблиця швів + посадки + технічні вимоги ----
  const panelX = sx0 + sw + 100;
  const panelW = 500;
  let py = fy0;
  const weldRowsSvg = weldPlan.rows.map((r) => {
    const y = py; py += 24;
    const full = weldSymbolSVG(panelX + 96, y, panelX + 8, y, { ...r, tail: r.process }, { refLen: 88, compact: false });
    const nm = tx.weld[r.key] || r.key;
    return `${full}<text x="${panelX + 200}" y="${y + 3}" font-size="10" fill="#172033">${nm}</text><text x="${panelX + panelW}" y="${y + 3}" text-anchor="end" font-size="10" fill="#555">${round(r.lengthCm / 100, 2)} ${tx.unitM}</text>`;
  }).join('');
  const weldsTop = fy0 - 18;
  py += 6;
  const totalRowY = py; py += 22;
  const fitsTop = py;
  py += 20;
  const fitRowsSvg = fitPlan.rows.map((r) => {
    const y = py; py += 14;
    const fn = tx.fit[r.key];
    const txt = fn ? fn(r) : r.key;
    const color = r.status === 'fix' ? '#b42318' : '#172033';
    const mark = r.status === 'fix' ? '⚠ ' : '';
    return `<text x="${panelX}" y="${y}" font-size="8.6" fill="${color}">${mark}${esc(txt)}</text>`;
  }).join('');
  py += 10;
  const notesTop = py;
  py += 20;
  // Без скла примітка про зазори вільних деталей скла не згадує.
  const notes = hasDoorGlass(cfg) ? tx.notes : tx.notes.map((n) => n.replace(', скло)', ')').replace(', glass)', ')'));
  const notesSvg = notes.map((n) => { const y = py; py += 13; return `<text x="${panelX}" y="${y}" font-size="8.6" fill="#333">${esc(n)}</text>`; }).join('');
  const panelBottom = py + 8;

  // ---- ШТАМП (title block) — на всю ширину, з дисклеймером стаціонарної моделі ----
  const massKg = bomForMass.totals.totalMassKg;
  const tbY = Math.max(panelBottom, ty0 + sw + 20) + 30;
  const totalW = Math.max(margin * 2 + fw + 150 + sw + sideShift + (isRearView ? 30 : 0), panelX + panelW + margin);
  const titleBlock = `
    <line x1="${margin}" y1="${tbY}" x2="${totalW - margin}" y2="${tbY}" stroke="#172033" stroke-width="1"/>
    <text x="${margin}" y="${tbY + 16}" font-size="11" font-weight="bold" fill="#172033">${tx.tb.title}</text>
    <text x="${margin}" y="${tbY + 32}" font-size="9" fill="#555">${tx.tb.steel} ${steelMm} mm · ${tx.tb.mass} ${massKg} kg · ${tx.tb.scale} · ${tx.tb.date} ${new Date().toLocaleDateString()}</text>
    <text x="${margin}" y="${tbY + 48}" font-size="9.5" font-style="italic" fill="#8a4b00">${esc((STR[lang] || STR.uk).transitionDisclaimerShort)}</text>
  `;
  // ---- ФУТЕР БЕЗПЕКИ (js/safety.js): короткий рядок «оцінка, не сертифікація» мовою lang під штампом ----
  // <text> у SVG не переноситься сам, тож рядок розбито наперед за СТАЛОЮ кількістю символів (не за totalW): число
  // рядків не залежить від конфігу, і полотно росте лише від самого креслення (рівно 3 px/см патрубка). Футер стоїть
  // НИЖЧЕ штампа й розширює viewBox донизу, тому не накладається на креслення; кожен рядок екранований (esc).
  const safetyLines = safetyShortLines(lang);
  const safetyY0 = tbY + 76;
  const safetyFooter = `
    <g id="safety-footer">
      <line x1="${margin}" y1="${tbY + 62}" x2="${totalW - margin}" y2="${tbY + 62}" stroke="#c9a66b" stroke-width="0.8"/>
      ${safetyLines.map((ln, i) => `<text x="${margin}" y="${safetyY0 + i * 13}" font-size="9.5" font-weight="bold" fill="#8a4b00">${esc(ln)}</text>`).join('\n      ')}
    </g>
  `;
  const totalH = safetyY0 + (safetyLines.length - 1) * 13 + 14;

  const title = lang === 'en' ? 'Woodstove 2 — technical drawing (cm)' : 'Woodstove 2 — технічне креслення (см)';
  const sub = lang === 'en'
    ? `steel ${steelMm} mm · firebrick ${brickT} cm · ${new Date().toLocaleDateString()}`
    : `сталь ${steelMm} мм · шамот ${brickT} см · ${new Date().toLocaleDateString()}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" font-family="Arial">
    <defs>
      <marker id="arrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 Z" fill="#333"/>
      </marker>
    </defs>
    <rect width="${totalW}" height="${totalH}" fill="#fff"/>
    <text x="${margin}" y="${30}" font-size="14" font-weight="bold" fill="#172033">${title}</text>
    <text x="${margin}" y="${48}" font-size="10" fill="#666">${sub}</text>
    ${front}${side}${top}
    ${callouts}
    <text x="${panelX}" y="${weldsTop}" font-size="11" font-weight="bold" fill="#172033">${tx.weldsTitle}</text>
    ${weldRowsSvg}
    <text x="${panelX}" y="${totalRowY}" font-size="10" font-weight="bold" fill="#172033">${tx.total}: ${weldPlan.totalM} ${tx.unitM}</text>
    <text x="${panelX}" y="${fitsTop}" font-size="11" font-weight="bold" fill="#172033">${tx.fitsTitle}</text>
    ${fitRowsSvg}
    <text x="${panelX}" y="${notesTop}" font-size="11" font-weight="bold" fill="#172033">${tx.notesTitle}</text>
    ${notesSvg}
    ${titleBlock}
    ${safetyFooter}
  </svg>`;
}
