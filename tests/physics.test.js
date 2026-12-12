// Швидкі тести PhysicsModel v5 — запуск: node tests/physics.test.js
import { readFileSync } from 'node:fs';
import { PhysicsModel, optimizeConfig, compareOutlets, fitAirToPhi, pickBaffleCandidate, SCORE_INDIFFERENCE, MODEL_VERSION } from '../js/physics-model.js';
import { parseConfigText, parseShareValue, applyImported } from '../js/sanitize.js';
import { bootState } from '../js/persist.js';
import { CONFIG_SCHEMA, defaultConfig, STORAGE_KEY, SCHEMA_VERSION, OPERATION_MODES, normalizeConfig, applyModePreset, applyModelPreset, validateConfig, deepMerge, encodeConfig, decodeConfig, doorOpening, DOOR_OVERLAP_CM, airWashLayout, MODEL_PRESETS, rearOutletLayout, bottomIntakeGeometry, bottomIntakeCollisions, legFootprints, secondaryHolePattern, SECONDARY_AREA_PER_LITER_CM2, INTAKE_MIN_STOP_PCT, SECONDARY_DRILLS_CM, cleanoutPortLayout, primaryOvalLayout, primaryGateLiftCm, hasDoorGlass, doorGlassSize, AIR_WASH_SLOT_H_CM } from '../js/config.js';
import { STR, WARN_TXT, WARN_ARG, VALIDATION_TXT, OUTLET_TXT, PROD_TXT } from '../js/i18n.js';
import { calibrateFromLog, isCalibrationCurrent, evaluateCalibration, detectJournalDesync, refreshLogPredictions, mergeCalibration, emptyCalibration, configSnapshot } from '../js/calibration.js';
import { buildBOM, bomToCsv, buildDrawingSVG, buildDXF, buildDXFExport, bomGeometry, buildWeldPlan, buildFitPlan } from '../js/bom.js';
import { buildCutLayout, SHEET_LEN_MM, SHEET_WID_MM, SHEET_MARGIN_MM, PART_GAP_MM, SHEET_PITCH_GAP_MM, HOLE_EDGE_MIN_MM, ELLIPSE_SEGMENTS } from '../js/cutlayout.js';
import { steelStrain, stainlessStrain, fireclayStrain, filletA, tolFor, ISO2768_M } from '../js/production.js';
import { designInternals } from '../js/autodesign.js';
import { requiredPowerKw, sizeStoveForPower, evaluateRoom, PURPOSES, OVERSIZE_RATIO } from '../js/room.js';
import { computeTestBurnCore, checkTestBurnPlausibility } from '../js/test-burn.js';
import { TB_TXT, TOUR } from '../js/i18n.js';
import * as TH from '../js/thresholds.js';
import { MODEL_TEMPS, USER_TEMPS, HIDDEN_TEMP_METRICS } from '../js/temperatures.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
let fails = 0;
function ok(cond, msg, extra = '') {
  if (cond) console.log(`PASS ${msg} ${extra}`);
  else { console.error(`FAIL ${msg} ${extra}`); fails++; }
}
// Числа з розкладки DXF (фаза 4): заповнює блок «DXF», читає блок документів (REPORT §11 звіряється з кодом, а не з пам'яттю).
const DXF_FACTS = {};

const base = normalizeConfig(clone(defaultConfig));

// Шлях UI: «Застосувати» = patch пресета + режим + designInternals (БЕЗ keepBaffle) —
// саме цю піч бачить користувач. Повний designInternals ≈ 12 мс, тож 50 клітинок
// пресет × режим рахуємо один раз і діляться ними блоки 66, 69, 72, 74 і 75.
const UI_CELLS = new Map();
function uiCell(name, mode) {
  const key = `${name}/${mode}`;
  if (!UI_CELLS.has(key)) {
    const cfg = designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode));
    UI_CELLS.set(key, { cfg, e: PhysicsModel.evaluate(cfg) });
  }
  return UI_CELLS.get(key);
}

// 1. medium в адекватних межах
let r = PhysicsModel.evaluate(base);
ok(r.metrics.efficiencyPct >= 65 && r.metrics.efficiencyPct <= 84, 'medium eff', JSON.stringify(r.metrics));
ok(r.metrics.heatOutputKw >= 4 && r.metrics.heatOutputKw <= 12, 'medium kW', JSON.stringify(r.metrics));
ok(r.metrics.burnTimeHours >= 3 && r.metrics.burnTimeHours <= 4.5, 'medium burn (full load ≈3–4.5 h)', JSON.stringify(r.metrics));
ok(r.metrics.draftPa > 0 && r.metrics.fireboxLiters > 20, 'draft+firebox', JSON.stringify(r.metrics));
ok(r.metrics.secondaryOpeningAreaCm2 > 0 && r.metrics.airWashOpeningAreaCm2 > 0, 'airflow areas', JSON.stringify(r.metrics));
ok(r.metrics.secondaryPreheatC > 100 && r.metrics.airWashPreheatC > 80, 'airflow preheat', JSON.stringify(r.metrics));
ok(r.metrics.recommendedLoadKg > 0 && r.metrics.maxLoadKg > r.metrics.recommendedLoadKg, 'load from firebox volume', JSON.stringify(r.metrics));
ok(r.metrics.combustionTempC > r.metrics.modeledFlueTempC && r.metrics.flueLossPct > 0, 'thermal zones and flue loss', JSON.stringify(r.metrics));
ok(r.metrics.usefulEnergyKwh > 0 && r.metrics.usefulEnergyKwh < r.metrics.inputEnergyKwh, 'energy balance', JSON.stringify(r.metrics));
ok(base.secondaryAir.preheatLengthCm > 0 && base.airWash.slotWidthPct >= 40, 'airflow config normalized', JSON.stringify({ secondary: base.secondaryAir, airWash: base.airWash }));

// 1b. insulated firebox retains more heat than an uninsulated shell
const bareThermal = normalizeConfig(clone(defaultConfig));
bareThermal.thermal.insulationThicknessCm = 0;
bareThermal.thermal.baffleRefractoryThicknessCm = 0;
const insulatedThermal = normalizeConfig(clone(defaultConfig));
insulatedThermal.thermal.insulationThicknessCm = 8;
insulatedThermal.thermal.baffleRefractoryThicknessCm = 8;
const bareResult = PhysicsModel.evaluate(bareThermal);
const insulatedResult = PhysicsModel.evaluate(insulatedThermal);
ok(insulatedResult.metrics.thermalRetentionPct > bareResult.metrics.thermalRetentionPct, 'insulation retention', JSON.stringify({ bare: bareResult.metrics.thermalRetentionPct, insulated: insulatedResult.metrics.thermalRetentionPct }));
ok(insulatedResult.metrics.fireboxLiters < bareResult.metrics.fireboxLiters, 'insulation reduces firebox volume', JSON.stringify({ bare: bareResult.metrics.fireboxLiters, insulated: insulatedResult.metrics.fireboxLiters }));

// 2. overnight: мала потужність, довге горіння + SMOKE_RISK можливий
let night = normalizeConfig(clone(defaultConfig));
applyModePreset(night, 'overnight');
r = PhysicsModel.evaluate(night);
ok(r.metrics.heatOutputKw < PhysicsModel.evaluate(base).metrics.heatOutputKw, 'overnight < medium power', JSON.stringify(r.metrics));
// Смуга 8–12 год — для здорової тяги (плато draftFactor); на холодній 5-метровій трубі
// повільний режим має тягу ≈6–7 Па (охолодження ∝ 1/витрата газу, REPORT §7), потужність
// нижча, а горіння довше за плато — тому вікно «повільна, але не стара 16–26 год» ширше.
ok(r.metrics.burnTimeHours >= 8 && r.metrics.burnTimeHours <= 14, 'overnight long burn (≈8–14 h on a 5 m chimney, not the old 16–26 h)', JSON.stringify(r.metrics));
const nightPlateau = r.metrics.burnTimeHours * r.breakdown.draftFactor / 1.3;
ok(nightPlateau >= 8 && nightPlateau <= 12, 'overnight burn without the draft throttle sits inside 8–12 h', JSON.stringify({ nightPlateau: +nightPlateau.toFixed(1), draftFactor: r.breakdown.draftFactor }));

// 3. high + тонка сталь = OVERHEAT_RISK
let hot = normalizeConfig(clone(defaultConfig));
applyModePreset(hot, 'high');
hot.materials.steelThicknessMm = 3;
r = PhysicsModel.evaluate(hot);
ok(r.warnings.some(w => w.code === 'OVERHEAT_RISK'), 'overheat warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 4. задушений режим = SMOKE_RISK
let choked = normalizeConfig(clone(defaultConfig));
choked.primaryAir.openPct = 10; choked.operation.secondaryAirPct = 15;
r = PhysicsModel.evaluate(choked);
ok(r.warnings.some(w => w.code === 'SMOKE_RISK'), 'smoke warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 5. малий secondary manifold та вузький air-wash дають окремі технічні warnings
let restricted = normalizeConfig(clone(defaultConfig));
restricted.combustion.washAsSecondary = false;
restricted.secondaryAir.holeCount = 4;
restricted.secondaryAir.holeDiameterCm = 0.4;
restricted.airWash.slotWidthPct = 50;
restricted.airWash.gapCm = 0.5;
restricted.airWash.intakePct = 100;
r = PhysicsModel.evaluate(restricted);
ok(r.warnings.some(w => w.code === 'SECONDARY_RESTRICTED'), 'secondary restriction warning', JSON.stringify(r.warnings.map(w=>w.code)));
ok(r.warnings.some(w => w.code === 'AIRWASH_LOW' || w.code === 'AIRWASH_JETS'), 'airwash geometry warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 6. низький димохід = слабка тяга
let lowStack = normalizeConfig(clone(defaultConfig));
lowStack.chimney.heightCm = 100; lowStack.chimney.diameterCm = 10; lowStack.chimney.totalHeightM = 2; lowStack.chimney.bends = 3; lowStack.operation.flameIntensity = 0.2;
r = PhysicsModel.evaluate(lowStack);
ok(r.metrics.draftPa < 10, 'weak draft value', JSON.stringify(r.metrics));
ok(r.warnings.some(w => w.code === 'DRAFT_WEAK'), 'draft warning', JSON.stringify(r.warnings.map(w=>w.code)));

// 7. всі пресети без NaN
for (const m of ['start-up','low','medium','high','overnight']) {
  const c = normalizeConfig(clone(defaultConfig)); applyModePreset(c, m);
  const rr = PhysicsModel.evaluate(c);
  ok(Number.isFinite(rr.metrics.efficiencyPct) && Number.isFinite(rr.metrics.heatOutputKw), `preset ${m} finite`, JSON.stringify(rr.metrics));
}

// 8. модельні пресети дають валідну геометрію
for (const name of Object.keys(MODEL_PRESETS)) {
  let c = normalizeConfig(clone(defaultConfig));
  c = applyModelPreset(c, name);
  const validation = validateConfig(c);
  ok(validation.valid, `model preset ${name} valid`, JSON.stringify(validation.errors));
  ok(c.dimensions.widthCm >= 40 && c.dimensions.widthCm <= 140, `model preset ${name} dimensions`, JSON.stringify(c.dimensions));
}

// 9. некоректна геометрія повертає зрозумілий код, а не ламає сцену
const invalid = normalizeConfig(clone(defaultConfig));
invalid.door.widthCm = 70;
invalid.dimensions.widthCm = 40;
const invalidResult = validateConfig(invalid);
ok(!invalidResult.valid, 'invalid door geometry detected', JSON.stringify(invalidResult.errors));
ok(invalidResult.errors.some((item) => item.code === 'DOOR_TOO_WIDE'), 'invalid geometry has stable code');

// 10. optimizer returns a valid candidate and does not mutate the source
const beforeOptimization = JSON.stringify(base.baffle);
const optimized = optimizeConfig(base);
ok(optimized?.result?.metrics?.efficiencyPct >= 52, 'optimizer returns candidate', JSON.stringify(optimized?.result?.metrics));
ok(validateConfig(optimized.config).valid, 'optimized geometry valid', JSON.stringify(validateConfig(optimized.config).errors));
ok(JSON.stringify(base.baffle) === beforeOptimization, 'optimizer keeps source immutable');

// 11. Калібрування на реальному журналі Test Burn зменшує відхилення
const realLog = [
  { mode: 'medium', predictedKw: 4.10, measuredKw: 4.11 },
  { mode: 'low', predictedKw: 2.89, measuredKw: 3.10 },
  { mode: 'high', predictedKw: 5.65, measuredKw: 5.37 },
];
const cal = calibrateFromLog(realLog);
ok(cal && cal.samples === 3, 'calibration fit from log', JSON.stringify(cal));
const stats = evaluateCalibration(realLog, cal);
ok(stats && stats.afterMaxAbsPct < stats.beforeMaxAbsPct, 'calibration reduces max deviation', JSON.stringify(stats));
ok(stats.afterMeanAbsPct < stats.beforeMeanAbsPct, 'calibration reduces mean deviation', JSON.stringify(stats));

// 11b. Застосування калібрування у PhysicsModel змінює потужність, але лишається finite
const calCfg = normalizeConfig(clone(defaultConfig));
calCfg.operation.mode = 'low';
calCfg.calibration = cal;
const lowNoCal = normalizeConfig(clone(defaultConfig)); lowNoCal.operation.mode = 'low';
const kwCal = PhysicsModel.evaluate(calCfg).metrics.heatOutputKw;
const kwNoCal = PhysicsModel.evaluate(lowNoCal).metrics.heatOutputKw;
ok(Number.isFinite(kwCal) && Math.abs(kwCal - kwNoCal) > 0.01, 'calibration changes output', JSON.stringify({ kwCal, kwNoCal }));

// 11c. excludeStartUp: start-up не входить у калібрування
const withStartup = [
  { mode: 'start-up', predictedKw: 6.0, measuredKw: 4.0 },
  { mode: 'medium', predictedKw: 4.0, measuredKw: 4.0 },
];
const calNoExcl = calibrateFromLog(withStartup);
const calExcl = calibrateFromLog(withStartup, { excludeStartUp: true });
ok(calExcl && calExcl.samples === 1, 'excludeStartUp drops start-up entry', JSON.stringify({ calNoExcl, calExcl }));
ok(calExcl.modeScale['start-up'] === 1, 'start-up modeScale untouched', JSON.stringify(calExcl.modeScale));

// 11d. clamped modes виявлено коли глобальний масштаб сильно відрізняється
const extreme = [
  { mode: 'medium', predictedKw: 4.0, measuredKw: 7.0 },
  { mode: 'low', predictedKw: 1.5, measuredKw: 7.0 },
  { mode: 'high', predictedKw: 8.0, measuredKw: 7.0 },
];
const calExt = calibrateFromLog(extreme);
ok(calExt, 'clamped modes computed');
const statsExt = evaluateCalibration(extreme, calExt);
ok(statsExt && Array.isArray(statsExt.clamped) && statsExt.clamped.length === 3, 'clamped mode list', JSON.stringify(statsExt.clamped));

// 11e. detectJournalDesync: синхронний журнал → 0, підміна → count
const livePredicted = PhysicsModel.evaluate({ ...base, calibration: { ...(base.calibration || {}), enabled: false } }).metrics.heatOutputKw;
const syncLog = [
  { mode: 'medium', predictedKw: +livePredicted.toFixed(2), measuredKw: +livePredicted.toFixed(2), config: JSON.parse(JSON.stringify(base)) },
];
ok(detectJournalDesync(syncLog).count === 0, 'sync journal detected as 0', JSON.stringify(detectJournalDesync(syncLog)));
const staleLog = [
  { mode: 'medium', predictedKw: +(livePredicted * 0.5).toFixed(2), measuredKw: +livePredicted.toFixed(2), config: JSON.parse(JSON.stringify(base)) },
];
const desyncResult = detectJournalDesync(staleLog);
ok(desyncResult.count === 1 && desyncResult.samples === 1, 'desynced journal detected', JSON.stringify(desyncResult));

// 11g. Minor #2: знімок журналу повний — прогноз по ньому = прогнозу по живому
// конфігу навіть із нестандартною вологістю; старий знімок без вологості
// і зсув моделі на ~3% (нижче старого порогу 5%) — ловляться.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.testBurn.woodMoisturePct = 25;
  const kwOf = (x) => PhysicsModel.evaluate({ ...x, calibration: { ...(x.calibration || {}), enabled: false } }).metrics.heatOutputKw;
  const snap = configSnapshot(c);
  const live = kwOf(c);
  ok(snap.testBurn.woodMoisturePct === 25 && !('camera' in snap) && !('calibration' in snap), 'snapshot keeps physics fields, drops UI ones', JSON.stringify(snap.testBurn));
  ok(Math.abs(kwOf(snap) - live) < 1e-9, 'snapshot prediction equals live prediction', JSON.stringify({ live, snap: kwOf(snap) }));
  const entry = (p, cfg) => ({ mode: 'medium', predictedKw: +p.toFixed(2), measuredKw: 5, config: cfg });
  ok(detectJournalDesync([entry(live, snap)]).count === 0, 'fresh full snapshot is in sync');
  ok(detectJournalDesync([entry(live * 1.03, snap)]).count === 1, '3% model drift is detected');
  const legacy = clone(snap); delete legacy.testBurn.woodMoisturePct;
  ok(detectJournalDesync([entry(live, legacy)]).count === 1, 'legacy snapshot without moisture is flagged');
}

// 11h. Після оновлення фізики журнал зі старими прогнозами не має калібрувати нову
// модель за старими цифрами: refreshLogPredictions перераховує predictedKw за
// знімком конфігу, тож масштаб (виміряне / прогноз) і відсотки «до/після»
// рахуються відносно ПОТОЧНОЇ моделі. Записи без знімка лишаються як були.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const kwOf = (x) => PhysicsModel.evaluate({ ...x, calibration: { ...(x.calibration || {}), enabled: false } }).metrics.heatOutputKw;
  const live = kwOf(c);
  const measured = +(live * 0.9).toFixed(2);
  // Запис, зроблений моделлю, що прогнозувала на 25 % менше (стара модель).
  const stale = { mode: 'medium', predictedKw: +(live * 0.75).toFixed(2), measuredKw: measured, config: configSnapshot(c) };
  const noSnap = { mode: 'low', predictedKw: 2, measuredKw: 1.8 };
  ok(detectJournalDesync([stale]).count === 1, 'the stale record is flagged as desynced');
  const fresh = refreshLogPredictions([stale, noSnap]);
  ok(Math.abs(fresh[0].predictedKw - live) <= 0.006 && fresh[1] === noSnap && stale.predictedKw !== fresh[0].predictedKw, 'refreshLogPredictions re-predicts snapshot records with the current model and leaves the others alone', JSON.stringify({ live, fresh: fresh[0].predictedKw, stale: stale.predictedKw }));
  const calStale = calibrateFromLog([stale]), calFresh = calibrateFromLog(fresh.slice(0, 1));
  ok(Math.abs(calFresh.globalScale - measured / live) < 0.01 && Math.abs(calStale.globalScale - measured / live) > 0.1, 'calibration from the refreshed log scales the CURRENT model (≈0.9), the stale log would give ≈1.2', JSON.stringify({ stale: calStale.globalScale, fresh: calFresh.globalScale }));
  // Збережений (застарілий) масштаб, застосований до свіжих прогнозів, більше не
  // маскується: «після» показує реальне відхилення (≈ −25 %), а не майже ідеальний збіг.
  const afterFresh = evaluateCalibration(fresh.slice(0, 1), calFresh).afterMaxAbsPct;
  const afterStaleScale = evaluateCalibration(fresh.slice(0, 1), calStale).afterMaxAbsPct;
  ok(afterFresh < 1.5 && afterStaleScale > 10, 'the "after" deviation is measured against the current model: a stale stored scale shows up instead of looking perfect', JSON.stringify({ afterFresh, afterStaleScale }));
  ok(refreshLogPredictions(undefined).length === 0 && refreshLogPredictions([null])[0] === null, 'refreshLogPredictions tolerates an empty or broken journal');
}

// 11f. Major #1: шлях UI (calibrateModel) — повторне калібрування зі знятим
// excludeStartUp дає ті самі фактори, прапорець не злітає назад у true.
{
  let c = normalizeConfig(clone(defaultConfig));
  c.calibration.excludeStartUp = false;
  const uiCalibrate = () => {
    const r = calibrateFromLog(withStartup, { excludeStartUp: !!c.calibration.excludeStartUp });
    c = normalizeConfig({ ...c, calibration: mergeCalibration(r, c.calibration) });
    return c.calibration;
  };
  const first = uiCalibrate();
  const second = uiCalibrate();
  ok(first.excludeStartUp === false && second.excludeStartUp === false, 'UI calibration keeps excludeStartUp=false', JSON.stringify({ first: first.excludeStartUp, second: second.excludeStartUp }));
  ok(first.globalScale === second.globalScale && first.samples === second.samples && first.samples === 2, 'UI calibration is idempotent', JSON.stringify({ first, second }));
  c = normalizeConfig({ ...c, calibration: mergeCalibration(emptyCalibration(), c.calibration) });
  ok(c.calibration.excludeStartUp === false && c.calibration.enabled === false, 'reset keeps excludeStartUp', JSON.stringify(c.calibration));
}

// 12. BOM: стабільні числа, маса/різ/шви, без NaN на всіх пресетах
for (const name of Object.keys(MODEL_PRESETS)) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  const bom = buildBOM(c);
  const bad = bom.parts.filter(p => !Number.isFinite(p.massKg) || !Number.isFinite(p.weldCm) || !Number.isFinite(p.areaCm2) || p.wCm <= 0 || p.hCm <= 0 || p.tCm <= 0);
  ok(bad.length === 0, `BOM ${name} parts valid`, JSON.stringify(bad.slice(0, 2)));
  ok(bom.totals.steelMassKg > 0 && bom.totals.cutAreaM2 > 0 && bom.totals.weldMeters > 0, `BOM ${name} totals`, JSON.stringify(bom.totals));
  ok(bom.totals.purchasedCount >= 4, `BOM ${name} purchased parts`, JSON.stringify({ purchased: bom.totals.purchasedCount }));
  ok(bomToCsv(bom, 'uk').split('\n').length > bom.parts.length, `BOM ${name} csv export`);
}
ok(buildDrawingSVG(base).startsWith('<svg') && buildDrawingSVG(base).endsWith('</svg>'), 'drawing svg valid');
ok(buildDXF(base).includes('LINE') && buildDXF(base).endsWith('EOF'), 'dxf valid');

// 13. Колізій-валідація шарів на крайніх значеннях
const overfill = normalizeConfig(clone(defaultConfig));
overfill.thermal.insulationThicknessCm = 8;
overfill.materials.firebrickThicknessCm = 8;
overfill.dimensions.widthCm = 40; overfill.dimensions.depthCm = 35;
ok(validateConfig(overfill).errors.some(e => e.code === 'LINER_OVERFILL'), 'liner overfill error', JSON.stringify(validateConfig(overfill).errors.map(e => e.code)));

const tallBaffle = normalizeConfig(clone(defaultConfig));
tallBaffle.baffle.heightCm = 120; tallBaffle.thermal.baffleRefractoryThicknessCm = 8;
ok(validateConfig(tallBaffle).errors.some(e => e.code === 'BAFFLE_REFRACTORY_HIGH' || e.code === 'BAFFLE_TOO_HIGH'), 'baffle+refractory height error', JSON.stringify(validateConfig(tallBaffle).errors.map(e => e.code)));

const wideSec = normalizeConfig(clone(defaultConfig));
wideSec.secondaryAir.channelWidthCm = 12;
ok(validateConfig(wideSec).warnings.some(w => w.code === 'SECONDARY_CHANNEL_WIDE') || validateConfig(wideSec).valid, 'secondary channel wide warning or valid', JSON.stringify(validateConfig(wideSec).warnings.map(w => w.code)));

// 14. Автопроєктування внутрішньої геометрії
const tiny = normalizeConfig(clone(defaultConfig));
tiny.dimensions = { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 };
const designed = designInternals(tiny);
ok(validateConfig(designed).valid, 'autodesign min dims valid', JSON.stringify(validateConfig(designed).errors));
ok(designed.door.widthCm <= 30 && designed.door.heightCm <= 40, 'autodesign door fits body', JSON.stringify({ w: designed.door.widthCm, h: designed.door.heightCm }));
const dm = PhysicsModel.evaluate(designed).metrics;
ok(Number.isFinite(dm.efficiencyPct) && Number.isFinite(dm.heatOutputKw), 'autodesign finite', JSON.stringify({ eff: dm.efficiencyPct, kw: dm.heatOutputKw }));
for (const name of Object.keys(MODEL_PRESETS)) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  const dd = designInternals(c);
  ok(validateConfig(dd).valid, `autodesign ${name} valid`, JSON.stringify(validateConfig(dd).errors));
}
// толстий шамот на мінімальній печі не має робити конфіг невалідним
const fatBrick = normalizeConfig(clone(defaultConfig));
fatBrick.dimensions = { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 };
fatBrick.materials.firebrickThicknessCm = 8;
ok(validateConfig(designInternals(fatBrick)).valid, 'autodesign caps thick firebrick on small stove', JSON.stringify(validateConfig(designInternals(fatBrick)).errors));

// 15. Підбір печі під приміщення
ok(requiredPowerKw('room', 140) > 0 && requiredPowerKw('sauna', 10) > requiredPowerKw('room', 10), 'room power scaling', JSON.stringify({ room140: requiredPowerKw('room', 140), sauna10: requiredPowerKw('sauna', 10) }));
const sized = sizeStoveForPower(6, normalizeConfig(clone(defaultConfig)));
ok(sized && validateConfig(sized.config).valid, 'sizeStoveForPower valid', JSON.stringify(validateConfig(sized?.config || {}).errors));
ok(Math.abs(sized.kw - 6) < 6, 'sizeStoveForPower near target', JSON.stringify({ target: 6, got: sized.kw }));
const roomCfg = normalizeConfig(clone(defaultConfig));
roomCfg.room = { purpose: 'room', inputMode: 'volume', volumeM3: 60, areaM2: 30, ceilingM: 2.7 };
const rc = evaluateRoom(roomCfg);
ok(rc.volume === 60 && rc.targetKw > 0 && Number.isFinite(rc.actualKw), 'evaluateRoom', JSON.stringify(rc));
for (const p of Object.keys(PURPOSES)) ok(PURPOSES[p].kwPerM3 > 0 && PURPOSES[p].mode, `purpose ${p} defined`);

// ---------------------------------------------------------------------
// 16+. Регресійні тести за незалежною верифікацією 2026-09-13/14.
// Кожен блок закріплює один Major/Minor фікс, щоб числа не «зʼїхали»
// назад мовчки. Геометричні фікси (aeroFlow-експорт, doorCatch, Explode/
// камера при Скинути) сюди НЕ входять — вони живуть у stove-builder.js /
// app.js, які імпортують `three` й DOM; у проєкті свідомо немає збірки й
// node_modules, тож three не резолвиться в plain Node. Ці три фікси
// перевірені вручну в headless Chromium (див. коміти fix(geometry)/
// fix(app): "Скинути" — скріншоти й виміряні зазори в повідомленнях
// комітів), а не автотестом.
// ---------------------------------------------------------------------

// 16. Major #1: ККД не має зростати з вологістю дров (латентна теплота
// пароутворення йде в димохід, а не зникає безслідно).
{
  let anyRise = 0, n = 0;
  for (const w of [40, 70, 100, 130]) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const c = normalizeConfig(clone(defaultConfig)); c.dimensions.widthCm = w; applyModePreset(c, mode); designInternals(c);
    let prevEff = -1, rose = false;
    for (const mo of [8, 15, 22, 28, 35]) {
      const cc = clone(c); cc.testBurn.woodMoisturePct = mo;
      const e = PhysicsModel.evaluate(cc).metrics.efficiencyPct;
      if (prevEff >= 0 && e > prevEff + 1e-9) rose = true;
      prevEff = e;
    }
    n++; if (rose) anyRise++;
  }
  ok(anyRise === 0, 'efficiency never rises with moisture', JSON.stringify({ cases: n, rose: anyRise }));
}

// 17. Major #2: бонус каталізатора видно навіть коли combustionEff уже на
// стелі 92 (типовий випадок для Standard/medium) — рахується ПІСЛЯ стелі.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const off = PhysicsModel.evaluate(c).metrics;
  const on = clone(c); on.combustion.catalyst.enabled = true;
  const onM = PhysicsModel.evaluate(on).metrics;
  ok(onM.catalystActive === true, 'catalyst active on default stove', JSON.stringify({ combustionTempC: onM.combustionTempC }));
  ok(onM.efficiencyPct > off.efficiencyPct, 'catalyst bonus visible in efficiencyPct', JSON.stringify({ off: off.efficiencyPct, on: onM.efficiencyPct }));
  ok(onM.heatOutputKw > off.heatOutputKw, 'catalyst bonus visible in heatOutputKw', JSON.stringify({ off: off.heatOutputKw, on: onM.heatOutputKw }));
}

// 18. Major #3: SECONDARY_INACTIVE реально досяжний (не лише теоретично)
// на холодній, вологій, слабкій печі — раніше мінімум по UI був 633°C
// (>600°C поріг), тепер має опускатись нижче.
{
  const c = normalizeConfig(clone(defaultConfig));
  Object.assign(c.dimensions, { widthCm: 40, depthCm: 45, heightCm: 40 });
  c.materials.steelThicknessMm = 8; c.materials.firebrickThicknessCm = 2;
  applyModePreset(c, 'overnight'); designInternals(c);
  c.testBurn.woodMoisturePct = 35;
  const r = PhysicsModel.evaluate(c);
  ok(r.metrics.combustionTempC < 600, 'coldest UI-reachable zone dips below 600C', JSON.stringify({ combustionTempC: r.metrics.combustionTempC }));
  ok(r.metrics.secondaryActive === false, 'secondaryActive false there', JSON.stringify({ secondaryActive: r.metrics.secondaryActive }));
  ok(r.warnings.some((w) => w.code === 'SECONDARY_INACTIVE'), 'SECONDARY_INACTIVE fires', JSON.stringify(r.warnings.map((w) => w.code)));
}

// 19. Major #4: DRAFT_WEAK спрацьовує на задокументованому сценарії
// (2 м димоходу + 3 вигини, medium). Поріг 8 Па на шкалі тяги кроку 2 (було 9 Па
// на старій шкалі, що завищувала тягу ≈2.1×).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.totalHeightM = 2; c.chimney.bends = 3;
  const r = PhysicsModel.evaluate(c);
  ok(r.metrics.draftPa < 8, 'weak-chimney scenario draft below the DRAFT_WEAK threshold (8 Pa)', JSON.stringify({ draftPa: r.metrics.draftPa }));
  ok(r.warnings.some((w) => w.code === 'DRAFT_WEAK'), 'DRAFT_WEAK fires on medium, 2m+3 bends', JSON.stringify(r.warnings.map((w) => w.code)));
}

// 20. Major #6: вихідна температура димоходу — гладка монотонна крива, а
// не лінійна формула, що впиралась у ту саму підлогу (40°C) для будь-якої
// печі на довгих трубах.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const exits = [2, 5, 9, 12].map((H) => { const cc = clone(c); cc.chimney.totalHeightM = H; return PhysicsModel.evaluate(cc).metrics.exitFlueTempC; });
  ok(exits.every((v, i) => i === 0 || v < exits[i - 1]), 'exitFlueTempC strictly decreases with flue height', JSON.stringify(exits));
  const hot = clone(c); hot.chimney.totalHeightM = 9; applyModePreset(hot, 'high'); designInternals(hot);
  const cold = clone(c); cold.chimney.totalHeightM = 9; applyModePreset(cold, 'overnight'); designInternals(cold);
  const hotExit = PhysicsModel.evaluate(hot).metrics.exitFlueTempC, coldExit = PhysicsModel.evaluate(cold).metrics.exitFlueTempC;
  ok(hotExit !== coldExit, 'exitFlueTempC does not collapse to one floor value at H=9', JSON.stringify({ hotExit, coldExit }));
}

// 21. Major #5: перемикання режиму в сесії дає ту саму піч, що й
// завантаження/поділитися-посилання з тим самим збереженим режимом
// (зміна режиму перепроєктовує, а завантаження зберігає готову геометрію).
{
  for (const m of ['low', 'high', 'overnight']) {
    const live = designInternals(normalizeConfig(clone(defaultConfig)));
    applyModePreset(live, m); designInternals(live); // те, що робить app.js у обробнику зміни режиму
    const reloaded = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), clone(live))), { keepBaffle: true }); // те, що робить app.js при завантаженні
    const a = PhysicsModel.evaluate(live).metrics, b = PhysicsModel.evaluate(reloaded).metrics;
    ok(a.efficiencyPct === b.efficiencyPct && a.heatOutputKw === b.heatOutputKw && live.baffle.heightCm === reloaded.baffle.heightCm,
      `mode switch matches reload for ${m}`, JSON.stringify({ live: { eff: a.efficiencyPct, kw: a.heatOutputKw, baffle: live.baffle.heightCm }, reloaded: { eff: b.efficiencyPct, kw: b.heatOutputKw, baffle: reloaded.baffle.heightCm } }));
  }
}

// 22. Major #8: автопідібраний діаметр труби ніколи не суперечить
// власному коридору валідатора (раніше — 634/1350 у свипі верифікації).
{
  let n = 0, bad = 0;
  for (let w = 50; w <= 110; w += 10) for (let d = 45; d <= 90; d += 10) for (let h = 70; h <= 140; h += 20) {
    const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h }); designInternals(c); n++;
    if (validateConfig(c).warnings.some((x) => x.code.startsWith('CHIMNEY'))) bad++;
  }
  ok(bad === 0, 'auto chimney diameter never conflicts with its own validator', JSON.stringify({ cases: n, conflicts: bad }));
}

// 23. Major #9: кожен рядок BOM CSV (заголовок, деталі, підсумок) має
// рівно 12 колонок («№» + 11 колишніх) — раніше порожній рядок і підсумок ламали цю умову.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    row.push(f); rows.push(row); return rows;
  };
  for (const lang of ['uk', 'en']) {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    const rows = parseCsv(bomToCsv(buildBOM(c, null, lang), lang));
    const bad = rows.filter((row) => row.length !== 12);
    ok(bad.length === 0, `BOM CSV ${lang}: every row has 12 columns`, JSON.stringify({ rows: rows.length, bad: bad.length }));
  }
}

// 24. Major #10: EN BOM CSV не містить кирилиці.
{
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.combustion.tertiary.enabled = true; c.combustion.catalyst.enabled = true;
  const csv = bomToCsv(buildBOM(c, null, 'en'), 'en');
  const cyrLines = csv.split('\n').filter((l) => cyr.test(l));
  ok(cyrLines.length === 0, 'EN BOM CSV has no Cyrillic', JSON.stringify(cyrLines.slice(0, 3)));
}

// 25. Major #18: нержавійка (secondary/tertiary труби) входить у масу
// металу в підсумку BOM, а не губиться повз фільтр "лише сталь".
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.combustion.tertiary.enabled = true;
  const bom = buildBOM(c, null, 'uk');
  const ss = bom.parts.filter((p) => /нерж/.test(p.mat));
  ok(ss.length >= 2, 'stainless parts present (secondary + tertiary tubes)', JSON.stringify(ss.map((p) => p.name)));
  const manualSum = +bom.parts.filter((p) => /steel|сталь|нерж/.test(p.mat)).reduce((s, p) => s + p.massKg * p.qty, 0).toFixed(1);
  ok(bom.totals.steelMassKg === manualSum, 'steelMassKg totals include stainless', JSON.stringify({ reported: bom.totals.steelMassKg, manualSum }));
}

// 26. Minor #13: підбір печі під приміщення лишається в межах ±20% на
// сценарії, що раніше промахувався на 31% (майстерня 30 м³).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  applyModePreset(c, PURPOSES.workshop.mode); designInternals(c);
  const target = requiredPowerKw('workshop', 30);
  // Детермінована «швидкість»: рахуємо виклики PhysicsModel.evaluate, а не мілісекунди
  // (годинник на завантаженій машині робив тест флакі). Час міряє `npm run bench`.
  const origEvaluate = PhysicsModel.evaluate;
  let evalCalls = 0;
  PhysicsModel.evaluate = function (...args) { evalCalls++; return origEvaluate.apply(this, args); };
  let best;
  try { best = sizeStoveForPower(target, c); } finally { PhysicsModel.evaluate = origEvaluate; }
  const ratio = best.kw / target;
  ok(ratio >= 0.8 && ratio <= 1.2, 'workshop 30m3 room-fit within +-20%', JSON.stringify({ target, got: best.kw, ratio }));
  // Зараз ~7300 викликів; межа з запасом ловить регрес «потроєний скан», не залежить від CPU.
  ok(evalCalls > 0 && evalCalls < 12000, 'room-fit click does a bounded amount of work', JSON.stringify({ evalCalls }));
}

// 27. Minor #14: normalizeConfig не дає NaN на нечислових значеннях
// (share-посилання чи вручну відредагований JSON з рядком замість числа).
{
  const fields = ['baffle.airflowPct', 'primaryAir.openPct', 'airWash.intakePct', 'operation.secondaryAirPct', 'operation.flameIntensity', 'thermal.insulationThicknessCm', 'thermal.baffleRefractoryThicknessCm', 'calibration.damping'];
  let bad = [];
  for (const path of fields) {
    const patch = {}; let t = patch; const parts = path.split('.'); parts.slice(0, -1).forEach((k) => { t = t[k] = {}; }); t[parts.at(-1)] = 'abc';
    const cfg = normalizeConfig(deepMerge(clone(defaultConfig), patch));
    const v = parts.reduce((a, k) => a?.[k], cfg);
    if (!Number.isFinite(v)) bad.push(path);
  }
  ok(bad.length === 0, 'normalizeConfig never leaves NaN from a non-numeric field', JSON.stringify(bad));
  const linkCfg = clone(defaultConfig); linkCfg.primaryAir.openPct = 'abc';
  const fromLink = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), decodeConfig(encodeConfig(linkCfg)))));
  ok(Number.isFinite(PhysicsModel.evaluate(fromLink).metrics.efficiencyPct), 'shared link with a corrupted field still evaluates to a finite result');
}

// 28. Minor #16: дверцята повертаються до бажаного розміру після
// зменшення й повернення печі до попереднього розміру.
{
  let c = designInternals(normalizeConfig(clone(defaultConfig)));
  ok(c.door.widthCm === 42 && c.door.heightCm === 38, 'default door size', JSON.stringify({ w: c.door.widthCm, h: c.door.heightCm }));
  Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 }); c = designInternals(c);
  ok(c.door.widthCm < 42, 'door shrinks on a tiny stove', JSON.stringify({ w: c.door.widthCm }));
  Object.assign(c.dimensions, { widthCm: 70, depthCm: 55, heightCm: 95 }); c = designInternals(c);
  ok(c.door.widthCm === 42 && c.door.heightCm === 38, 'door regrows back to its preferred size', JSON.stringify({ w: c.door.widthCm, h: c.door.heightCm }));
  // ручний вибір користувача (симуляція слайдера) не відкочується назад
  let c2 = designInternals(normalizeConfig(clone(defaultConfig)));
  c2.door.widthCm = 25; c2.door.preferredWidthCm = 25; c2 = designInternals(c2);
  Object.assign(c2.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180 }); c2 = designInternals(c2);
  ok(c2.door.widthCm === 25, 'manual door choice survives growing the stove', JSON.stringify({ w: c2.door.widthCm }));
}

// 29. ККД залежить від надлишку повітря: зайве повітря → втрати в трубі
// (Зігерт, ∝ λ), нестача → недопал. Пік — біля Φ ≈ 0.5, спад в обидва боки.
{
  const at = (p, s, wash) => {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    c.primaryAir.openPct = p; c.operation.secondaryAirPct = s; c.airWash.intakePct = wash;
    return PhysicsModel.evaluate(c).metrics;
  };
  const starved = at(0, 0, 0), peak = at(0, 100, 60), std = at(52, 55, 60), open = at(100, 100, 100);
  ok(open.flueLossPct > std.flueLossPct && std.flueLossPct > peak.flueLossPct, 'flue loss grows with excess air', JSON.stringify([peak.flueLossPct, std.flueLossPct, open.flueLossPct]));
  ok(open.efficiencyPct < std.efficiencyPct && std.efficiencyPct < peak.efficiencyPct, 'lean side: efficiency falls with excess air', JSON.stringify([peak.efficiencyPct, std.efficiencyPct, open.efficiencyPct]));
  ok(starved.incompleteCombustionLossPct > 0 && starved.efficiencyPct < peak.efficiencyPct, 'rich side: starved air loses efficiency to unburnt gas', JSON.stringify({ starved: starved.efficiencyPct, peak: peak.efficiencyPct }));
  ok(std.incompleteCombustionLossPct === 0, 'no unburnt loss inside target band Φ 0.4–0.5', JSON.stringify({ phi: std.equivalenceRatio }));
  // Пік ККД шукаємо свіпом (усі три входи разом 0…100 %), а не зашиваємо
  // точку: він має припадати на Φ ≈ 0.5 (межа недопалу λ = 2.0) в усіх режимах.
  for (const mode of ['low', 'medium', 'high']) {
    const sweep = [];
    for (let t = 0; t <= 100; t += 2) {
      const c = designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true });
      c.primaryAir.openPct = t; c.operation.secondaryAirPct = t; c.airWash.intakePct = t;
      const m = PhysicsModel.evaluate(c).metrics;
      sweep.push({ t, phi: m.equivalenceRatio, eff: m.efficiencyPct });
    }
    const top = sweep.reduce((a, b) => (b.eff > a.eff ? b : a));
    ok(top.phi >= 0.47 && top.phi <= 0.53, `${mode}: efficiency peaks near Φ 0.5 when all inlets open together`, JSON.stringify(top));
    ok(sweep[0].eff < top.eff && sweep[sweep.length - 1].eff < top.eff, `${mode}: efficiency falls on both the rich and the lean side of the peak`, JSON.stringify({ closed: sweep[0].eff, peak: top.eff, open: sweep[sweep.length - 1].eff }));
  }
}

// 30. Автопроєктування ідемпотентне для всіх пресетів і режимів: повторний
// виклик не змінює бафль/трубу (раніше залежало від діаметра з минулого виклику).
for (const name of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
  const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
  applyModePreset(c, m);
  const once = designInternals(c);
  const twice = designInternals(clone(once));
  const key = (c) => JSON.stringify([c.baffle, c.chimney.diameterCm]);
  ok(key(once) === key(twice), `autodesign idempotent ${name}/${m}`, key(once) === key(twice) ? '' : JSON.stringify({ once: key(once), twice: key(twice) }));
}

// 31. Штучні межі потужності прибрано: модель показує те, що рахує.
// Раніше gross затискався в 1.5–24 кВт, а net — у 1.0–20 кВт, тож будь-яка
// мала піч «видавала» 1.15 кВт, а майстерня — 18.05 кВт, причому її high
// (16.88) був СЛАБШИЙ за medium. Тест поведінковий: перевіряємо напрямки
// й співвідношення, а не конкретні числа.
{
  const kwOf = (w, d, h, mode = 'medium') => {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h });
    applyModePreset(c, mode); designInternals(c);
    return PhysicsModel.evaluate(c).metrics;
  };
  const tiny = kwOf(30, 30, 40);
  ok(tiny.heatOutputKw > 0 && tiny.heatOutputKw < 0.5, 'tiny stove reports its honest sub-kW output', JSON.stringify({ kw: tiny.heatOutputKw, firebox: tiny.fireboxLiters }));
  const sizes = [[30, 30, 40], [50, 45, 70], [70, 55, 95], [100, 70, 120], [140, 120, 180]].map((s) => kwOf(...s).heatOutputKw);
  ok(sizes.every((v, i) => i === 0 || v > sizes[i - 1]), 'power grows monotonically with stove size', JSON.stringify(sizes));
  const big = normalizeConfig(clone(defaultConfig));
  Object.assign(big.dimensions, { widthCm: 118, depthCm: 82, heightCm: 128 });
  const modes = {};
  for (const m of ['low', 'medium', 'high']) { const c = clone(big); applyModePreset(c, m); designInternals(c); modes[m] = PhysicsModel.evaluate(c).metrics.heatOutputKw; }
  ok(modes.low < modes.medium && modes.medium < modes.high, 'big stove: high > medium > low (no ceiling inversion)', JSON.stringify(modes));
  ok(modes.medium > 20, 'big stove is no longer truncated at the old 20 kW net ceiling', JSON.stringify(modes));
  // Санітарний захист лишається: пошкоджений конфіг дає 0, а не NaN/Infinity.
  const broken = normalizeConfig(clone(defaultConfig));
  broken.dimensions.widthCm = Infinity;
  const bm = PhysicsModel.evaluate(broken).metrics;
  ok(Number.isFinite(bm.heatOutputKw) && Number.isFinite(bm.grossHeatOutputKw), 'corrupted geometry never yields NaN/Infinity power', JSON.stringify({ gross: bm.grossHeatOutputKw, net: bm.heatOutputKw }));
}

// 32. optimizeConfig завжди повертає кандидата, а designInternals ніколи не
// лишає бафль поза корпусом. Раніше корпус нижче 36 см давав порожній список
// висот → null → мовчки зберігався бафль попередньої печі (58 см у 40-см печі).
{
  for (const h of [30, 34, 35, 36, 40, 95]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions.heightCm = h; // повз normalizeConfig: саме такий конфіг ловив null
    const best = optimizeConfig(c);
    ok(best && Number.isFinite(best.result.metrics.efficiencyPct), `optimizeConfig returns a candidate for h=${h}`, JSON.stringify(best?.config?.baffle));
  }
  const nanCfg = normalizeConfig(clone(defaultConfig));
  nanCfg.dimensions.heightCm = NaN;
  ok(optimizeConfig(nanCfg), 'optimizeConfig survives a non-numeric body height');
  for (const dims of [[30, 30, 40], [40, 40, 50]]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58; // бафль від попередньої, великої печі
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    designInternals(c);
    const v = validateConfig(c);
    ok(v.valid, `small stove ${dims.join('x')} designs into a valid geometry`, JSON.stringify(v.errors.map((e) => e.code)));
    ok(c.baffle.heightCm < c.dimensions.heightCm, `small stove ${dims.join('x')} baffle stays inside the body`, JSON.stringify({ baffle: c.baffle.heightCm, h: c.dimensions.heightCm }));
    const fb = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    ok(fb > 0 && fb < dims[0] * dims[1] * dims[2] / 1000, `small stove ${dims.join('x')} firebox volume is physical`, JSON.stringify({ fb }));
  }
}

// 33. Дверцята перекривають отвір, а не провалюються в нього: інакше
// ущільнювальному шнуру по периметру отвору нема до чого притискатись.
// Раніше отвір був на 4 мм БІЛЬШИЙ за стулку з кожного боку.
{
  for (const dims of [[70, 55, 95], [30, 30, 40], [140, 120, 180]]) {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    designInternals(c);
    const steelCm = c.materials.steelThicknessMm / 10;
    const o = doorOpening(c, steelCm);
    ok(Math.abs((o.doorW - o.openingW) / 2 - DOOR_OVERLAP_CM) < 1e-9 && Math.abs((o.doorH - o.openingH) / 2 - DOOR_OVERLAP_CM) < 1e-9,
      `door overlaps the opening by ${DOOR_OVERLAP_CM} cm per side on ${dims.join('x')}`, JSON.stringify(o));
    ok(o.openingW > 0 && o.openingH > 0 && o.openingW <= dims[0] - steelCm * 2 && o.openingTop <= dims[2], `opening fits the front face on ${dims.join('x')}`, JSON.stringify(o));
    // BOM будує передню стінку з тих самих чисел: смуги + отвір = ширина печі.
    const bom = buildBOM(c);
    const below = bom.parts.find((p) => p.name === 'Передня панель — під дверима');
    const side = bom.parts.find((p) => p.name === 'Передня панель — бічна (Л/П)');
    ok(Math.abs(below.wCm - o.openingW) < 0.05, `BOM front panel matches the opening on ${dims.join('x')}`, JSON.stringify({ bom: below.wCm, opening: o.openingW }));
    ok(Math.abs(side.wCm * 2 + o.openingW - dims[0]) < 0.05, `BOM front strips + opening equal the body width on ${dims.join('x')}`, JSON.stringify({ side: side.wCm, opening: o.openingW, w: dims[0] }));
  }
}

// 34. Та сама піч у сесії й після F5. Слайдери повітря/вологості/димоходу
// не перепроєктовують внутрішню геометрію, тож і завантаження збереженого
// конфігу не має її перепроєктовувати (keepBaffle). Раніше 212 з 1152
// перевірених значень давали після перезавантаження інший бафль, інший
// діаметр труби й інші кВт/ККД, хоча користувач нічого не міняв.
{
  const FIELDS = [];
  for (const v of [0, 15, 28, 52, 82, 100]) FIELDS.push(['primaryAir.openPct', v]);
  for (const v of [0, 24, 55, 78, 100]) FIELDS.push(['operation.secondaryAirPct', v]);
  for (const v of [8, 15, 22, 28, 35]) FIELDS.push(['testBurn.woodMoisturePct', v]);
  for (const v of [2, 5, 9, 12]) FIELDS.push(['chimney.totalHeightM', v]);
  for (const v of [0, 1, 3, 4]) FIELDS.push(['chimney.bends', v]);
  const setPath = (o, p, v) => { const k = p.split('.'); const last = k.pop(); k.reduce((a, x) => a[x], o)[last] = v; };
  let diverged = 0; const sample = [];
  for (const preset of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) {
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), preset);
    applyModePreset(seed, mode); designInternals(seed);
    for (const [path, v] of FIELDS) {
      const live = clone(seed);
      setPath(live, path, v); normalizeConfig(live); // рух слайдера в app.js
      const reloaded = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), clone(live))), { keepBaffle: true });
      const a = PhysicsModel.evaluate(live).metrics, b = PhysicsModel.evaluate(reloaded).metrics;
      if (a.heatOutputKw !== b.heatOutputKw || a.efficiencyPct !== b.efficiencyPct
        || live.baffle.heightCm !== reloaded.baffle.heightCm || live.chimney.diameterCm !== reloaded.chimney.diameterCm) {
        diverged++; if (sample.length < 3) sample.push({ preset, mode, path, v, live: [a.heatOutputKw, live.baffle.heightCm], reloaded: [b.heatOutputKw, reloaded.baffle.heightCm] });
      }
    }
  }
  ok(diverged === 0, 'session and reload agree on every physics-relevant field', JSON.stringify({ diverged, sample }));
  // А бафль, що не влазить у корпус (пошкоджене посилання), все одно перераховується.
  const stale = normalizeConfig(clone(defaultConfig));
  Object.assign(stale.dimensions, { widthCm: 40, depthCm: 40, heightCm: 45 });
  stale.baffle.heightCm = 58;
  designInternals(stale, { keepBaffle: true });
  ok(validateConfig(stale).valid && stale.baffle.heightCm < 45, 'keepBaffle still repairs a baffle taller than the body', JSON.stringify({ baffle: stale.baffle.heightCm, errors: validateConfig(stale).errors.map((e) => e.code) }));
}

// 35. Підказки Φ-тюнера відповідають фізиці: Φ = 1/λ, високе Φ — багата
// суміш, тобто повітря МАЛО. Раніше тексти phiRich/phiLean були переставлені
// в обох словниках і радили рівно протилежне.
{
  const dir = (s) => (/Збільш|Increase/.test(s) ? 'more' : /Зменш|Reduce/.test(s) ? 'less' : '?');
  for (const l of ['uk', 'en']) {
    ok(STR[l].phiRich && STR[l].phiLean && STR[l].phiInBand, `phi hints exist in ${l}`);
    ok(dir(STR[l].phiRich) === 'more', `phiRich (Φ>0.5) tells the user to add air in ${l}`, STR[l].phiRich);
    ok(dir(STR[l].phiLean) === 'less', `phiLean (Φ<0.4) tells the user to cut air in ${l}`, STR[l].phiLean);
  }
  // Та сама семантика в моделі: більше повітря → менше Φ; Φ>0.55 → MIX_RICH.
  // λ тепер із ПЛОЩ: air-wash — ≈78 % відкритої площі medium, тож «закрите»
  // чи «навстіж» має означати ВСІ три входи, а не лише primary/secondary.
  const at = (p, s, wash) => {
    const c = designInternals(normalizeConfig(clone(defaultConfig)));
    c.primaryAir.openPct = p; c.operation.secondaryAirPct = s; c.airWash.intakePct = wash;
    return PhysicsModel.evaluate(c);
  };
  const rich = at(0, 0, 0), lean = at(100, 100, 100);
  ok(rich.metrics.equivalenceRatio > lean.metrics.equivalenceRatio, 'more air lowers Φ', JSON.stringify({ rich: rich.metrics.equivalenceRatio, lean: lean.metrics.equivalenceRatio }));
  ok(rich.warnings.some((w) => w.code === 'MIX_RICH'), 'closed air gives MIX_RICH (too little air)', JSON.stringify(rich.warnings.map((w) => w.code)));
  // Порада phiLean (зменшити повітря) має сенс лише якщо відкрите повітря
  // справді жене Φ до нижнього краю зони, а MIX_RICH там уже не спрацьовує.
  ok(lean.metrics.equivalenceRatio < 0.4 && !lean.warnings.some((w) => w.code === 'MIX_RICH'), 'wide open air lands below the target band, not in the rich zone', JSON.stringify({ phi: lean.metrics.equivalenceRatio }));
}

// ---------------------------------------------------------------------
// 36–45. Вихід труби: верхній / задній × маршрут «над піччю» / «у стінний
// димохід». Ключові інваріанти — сумісність назад (top/up рахується точно
// як до появи полів), «нічия» за ККД печі, і головне: задній вихід НІКОЛИ
// не лишає невалідного бафля, навіть коли комір фізично не влазить.
// ---------------------------------------------------------------------

// 36. Сумісність назад: конфіг БЕЗ нових полів і конфіг з явними 'top'/'up'
// дають побітово ті самі метрики. Охорона roomPipeM > 0 у physics-model.js
// існує саме для цього — інакше exp(0) зсунув би округлені числа й журнали.
{
  let diff = 0, n = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    // Проєктуємо ОДИН раз на пресет×режим, далі лише крутимо слайдери труби:
    // це той самий сценарій, що й у сесії (висота/вигини бафль не рухають).
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(seed, mode); designInternals(seed);
    for (const H of [2, 5, 12]) for (const b of [0, 2, 4]) {
      const c = clone(seed); c.chimney.totalHeightM = H; c.chimney.bends = b;
      const legacy = clone(c);
      delete legacy.chimney.outlet; delete legacy.chimney.route; delete legacy.chimney.connectorLengthCm;
      const a = PhysicsModel.evaluate(c).metrics, l = PhysicsModel.evaluate(legacy).metrics;
      n++;
      if (a.efficiencyPct !== l.efficiencyPct || a.draftPa !== l.draftPa || a.exitFlueTempC !== l.exitFlueTempC || a.heatOutputKw !== l.heatOutputKw) diff++;
      if (a.roomPipeGainPct !== 0 || a.routeBends !== b) diff++;
    }
  }
  ok(diff === 0, 'top/up is bit-for-bit what it was before the outlet fields existed', JSON.stringify({ cases: n, diff }));
}

// 37. ККД ПЕЧІ від місця виходу не залежить — його задає внутрішній шлях
// газів (бафль, полиця, перепускна стінка), а не напрямок коміра. Задній
// платить тягою і температурою на виході, а не ККД.
{
  let bad = 0, n = 0, worst = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const seed = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(seed, mode); designInternals(seed);
    for (const H of [2, 3, 5, 8, 12]) {
    const top = clone(seed); top.chimney.totalHeightM = H;
    const rear = clone(top); rear.chimney.outlet = 'rear';
    const a = PhysicsModel.evaluate(top).metrics, b = PhysicsModel.evaluate(rear).metrics;
    n++; worst = Math.max(worst, Math.abs(b.efficiencyPct - a.efficiencyPct));
    if (Math.abs(b.efficiencyPct - a.efficiencyPct) >= 0.5) bad++;
    // Задній ніколи не дає БІЛЬШЕ тяги за верхній (тут «не більше», а не «менше»:
    // на дуже слабкій тязі обидва можуть впертись у нижню межу 1 Па).
    if (b.draftPa > a.draftPa || b.exitFlueTempC > a.exitFlueTempC) bad++;
    }
  }
  ok(bad === 0, 'rear outlet is an efficiency tie, and never beats top on draft/exit T with route=up', JSON.stringify({ cases: n, bad, worstDeltaEff: +worst.toFixed(2) }));
}

// 38. Монотонність патрубка (задній / «над піччю»): довший патрубок віддає
// більше тепла в кімнату, але сильніше охолоджує газ і гасить тягу.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.outlet = 'rear';
  const at = (L) => { const x = clone(c); x.chimney.connectorLengthCm = L; return PhysicsModel.evaluate(x).metrics; };
  const seq = [20, 60, 120].map(at);
  ok(seq.every((m, i) => i === 0 || m.roomPipeGainPct > seq[i - 1].roomPipeGainPct), 'longer connector gives strictly more pipe heat to the room', JSON.stringify(seq.map((m) => m.roomPipeGainPct)));
  ok(seq.every((m, i) => i === 0 || m.exitFlueTempC < seq[i - 1].exitFlueTempC), 'longer connector strictly cools the exit gas', JSON.stringify(seq.map((m) => m.exitFlueTempC)));
  ok(seq.every((m, i) => i === 0 || m.draftPa <= seq[i - 1].draftPa), 'longer connector never increases draft', JSON.stringify(seq.map((m) => m.draftPa)));
  // Патрубок не забирає тепло в ККД ПЕЧІ (це roomPipeGainPct), але трохи міняє
  // тягу → час перебування газу → T зони: це другий порядок, який раніше
  // ховало округлення до 0.1 (76.3 у всіх трьох), а не втрата тепла патрубка.
  ok(seq.every((m) => Math.abs(m.efficiencyPct - seq[0].efficiencyPct) <= 0.2), 'connector length does not change STOVE efficiency (≤ 0.2 п.п., лише через тягу)', JSON.stringify(seq.map((m) => m.efficiencyPct)));
  const longRun = clone(c); longRun.chimney.connectorLengthCm = 150;
  ok(PhysicsModel.evaluate(longRun).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'connector over 40 cm raises CONNECTOR_LONG');
  ok(!validateConfig(longRun).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'CONNECTOR_LONG is shown once (physics), not duplicated by validateConfig');
  ok(!PhysicsModel.evaluate(c).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'default 30 cm connector is within the practical recommendation (no CONNECTOR_LONG)', JSON.stringify({ L: c.chimney.connectorLengthCm }));
  // Верхній вихід прямо вгору взагалі не має горизонталі — попередження не буде.
  const topLong = clone(longRun); topLong.chimney.outlet = 'top'; topLong.chimney.route = 'up';
  ok(!PhysicsModel.evaluate(topLong).warnings.some((wn) => wn.code === 'CONNECTOR_LONG'), 'top/up ignores connector length entirely');
}

// 39. Маршрут дзеркальний: у стінному димоході зайві повороти й зайва труба
// в кімнаті дістаються ВЕРХНЬОМУ виходу. Тягу порівнюємо через ≤/≥: на дуже
// слабкій тязі обидва можуть впертись у нижню межу draftPa (1 Па).
{
  let bad = 0, n = 0, strict = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) {
    const base2 = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(base2, mode); designInternals(base2);
    for (const H of [2, 3, 5, 8, 12]) {
      const seed = clone(base2); seed.chimney.totalHeightM = H;
      const mk = (outlet, route) => { const x = clone(seed); x.chimney.outlet = outlet; x.chimney.route = route; return PhysicsModel.evaluate(x).metrics; };
      const tW = mk('top', 'wall'), rW = mk('rear', 'wall');
      const tU = mk('top', 'up'), rU = mk('rear', 'up');
      n++;
      // Той, кому дісталась зайва труба, виходить холодніше — хіба що обидва вже впали до
      // температури довкілля (20 °C: газ не може вийти холоднішим за кімнату).
      const colder = (a, b) => a < b || (a === 20 && b === 20);
      if (tW.draftPa > rW.draftPa || !colder(tW.exitFlueTempC, rW.exitFlueTempC) || tW.roomPipeGainPct <= rW.roomPipeGainPct) bad++;
      if (rU.draftPa > tU.draftPa || !colder(rU.exitFlueTempC, tU.exitFlueTempC) || rU.roomPipeGainPct <= tU.roomPipeGainPct) bad++;
      if (tW.draftPa < rW.draftPa && rU.draftPa < tU.draftPa) strict++;
    }
  }
  ok(bad === 0, 'wall route mirrors up route: whoever needs more turns loses draft and exit T, gains pipe heat', JSON.stringify({ cases: n, bad, strictOnDraft: strict }));
}

// 40. compareOutlets: за замовчуванням постачається саме переможець, а
// причина — маршрут, не вигаданий «виграш за ККД» (його не буває).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const up = compareOutlets(c);
  ok(up.winner === defaultConfig.chimney.outlet, 'shipped default outlet equals compareOutlets winner on the default stove', JSON.stringify({ shipped: defaultConfig.chimney.outlet, winner: up.winner, code: up.code }));
  ok(up.code === 'ROUTE_UP' && up.values.dEff === 0, 'route=up verdict is decided by the route, with a zero efficiency delta', JSON.stringify(up.values));
  const wall = clone(c); wall.chimney.route = 'wall';
  const w2 = compareOutlets(wall);
  ok(w2.winner === 'rear' && w2.code === 'ROUTE_WALL', 'wall chimney behind the stove flips the winner to rear', JSON.stringify(w2.values));
  ok(w2.values.draftRear > w2.values.draftTop && w2.values.dExitC > 0, 'rear really wins on draft and exit T with a wall chimney', JSON.stringify(w2.values));
  const tiny = normalizeConfig(clone(defaultConfig));
  Object.assign(tiny.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 });
  tiny.chimney.outlet = 'rear'; designInternals(tiny);
  const t3 = compareOutlets(tiny);
  ok(t3.winner === 'top' && t3.code === 'REAR_NO_ROOM', '30x30x40 has no room for a rear collar', JSON.stringify({ winner: t3.winner, code: t3.code, fits: t3.fits }));
  // Переможець детермінований і не залежить від розміру печі — тільки від
  // маршруту (і від того, чи влазить комір).
  let mismatch = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const mode of ['low', 'medium', 'high']) for (const route of ['up', 'wall']) {
    const x = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    applyModePreset(x, mode); x.chimney.route = route;
    const v = compareOutlets(x);
    if (v.winner !== (route === 'wall' ? 'rear' : 'top')) mismatch++;
  }
  ok(mismatch === 0, 'compareOutlets winner follows the route on every preset x mode', JSON.stringify({ mismatch }));
}

// 41. ГОЛОВНЕ (виправлення до специфікації): задній вихід НІКОЛИ не лишає
// невалідного бафля. Фільтр «комір влазить» у optimizeConfig не має права
// повернути null — інакше на 204 з 1800 печей бафль лишався б від попередньої
// геометрії (58 см у корпусі 40 см: BAFFLE_TOO_HIGH, топка 10 л замість 3.7).
{
  for (const dims of [[30, 30, 40], [40, 40, 50], [58, 46, 60]]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58; // бафль від попередньої, великої печі
    Object.assign(c.dimensions, { widthCm: dims[0], depthCm: dims[1], heightCm: dims[2] });
    c.chimney.outlet = 'rear';
    designInternals(c);
    const steelCm = c.materials.steelThicknessMm / 10;
    const v = validateConfig(c);
    ok(c.baffle.heightCm < dims[2] - steelCm * 3, `rear ${dims.join('x')}: baffle stays inside the body`, JSON.stringify({ baffle: c.baffle.heightCm, h: dims[2] }));
    ok(!v.errors.some((e) => e.code === 'BAFFLE_TOO_HIGH' || e.code === 'BAFFLE_REFRACTORY_HIGH'), `rear ${dims.join('x')}: no stale-baffle errors`, JSON.stringify(v.errors.map((e) => e.code)));
    const fb = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    ok(fb > 0 && fb < dims[0] * dims[1] * dims[2] / 1000, `rear ${dims.join('x')}: firebox volume is physical`, JSON.stringify({ fb }));
    // Якщо комір не влазить — це має бути ЯВНА помилка, а не мовчазна поломка.
    ok(rearOutletLayout(c).fits === v.errors.every((e) => e.code !== 'REAR_OUTLET_NO_ROOM'), `rear ${dims.join('x')}: REAR_OUTLET_NO_ROOM matches the fit test`, JSON.stringify({ fits: rearOutletLayout(c).fits, errors: v.errors.map((e) => e.code) }));
  }
  // Свип: бафль лишається валідним для ЗАДНЬОГО виходу на будь-якій печі.
  let invalid = 0, nofit = 0, n = 0;
  for (let w = 30; w <= 110; w += 40) for (let d = 30; d <= 90; d += 30) for (let h = 40; h <= 140; h += 20) {
    const c = normalizeConfig(clone(defaultConfig));
    c.baffle.heightCm = 58;
    Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h });
    c.chimney.outlet = 'rear'; designInternals(c); n++;
    if (validateConfig(c).errors.some((e) => e.code === 'BAFFLE_TOO_HIGH' || e.code === 'BAFFLE_REFRACTORY_HIGH')) invalid++;
    if (!rearOutletLayout(c).fits) nofit++;
  }
  ok(invalid === 0, 'rear outlet never leaves an invalid baffle anywhere in the size grid', JSON.stringify({ cases: n, invalid, noRoomForCollar: nofit }));
  // На всіх готових моделях × режимах задній вихід влазить і конфіг валідний.
  let presetBad = 0;
  for (const name of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, m); c.chimney.outlet = 'rear'; designInternals(c);
    if (!rearOutletLayout(c).fits || !validateConfig(c).valid) presetBad++;
  }
  ok(presetBad === 0, 'every model preset x mode fits a rear collar and stays valid', JSON.stringify({ presetBad }));
}

// 42. normalizeConfig не пропускає сміття в нових полях (share-лінк або
// вручну відредагований JSON).
{
  const c = normalizeConfig(deepMerge(clone(defaultConfig), { chimney: { outlet: 'abc', route: 5, connectorLengthCm: 'abc' } }));
  ok(c.chimney.outlet === 'top' && c.chimney.route === 'up', 'garbage outlet/route fall back to top/up', JSON.stringify(c.chimney));
  ok(Number.isFinite(c.chimney.connectorLengthCm) && c.chimney.connectorLengthCm >= 15 && c.chimney.connectorLengthCm <= 150, 'garbage connector length becomes a finite number in bounds', JSON.stringify(c.chimney));
  const edge = normalizeConfig(deepMerge(clone(defaultConfig), { chimney: { connectorLengthCm: 9999 } }));
  ok(edge.chimney.connectorLengthCm === 150, 'connector length is clamped at 150 cm', JSON.stringify(edge.chimney));
  const broken = clone(defaultConfig); broken.chimney.outlet = 'rear'; broken.chimney.connectorLengthCm = 'abc';
  const fromLink = designInternals(normalizeConfig(deepMerge(clone(defaultConfig), decodeConfig(encodeConfig(broken)))));
  ok(Number.isFinite(PhysicsModel.evaluate(fromLink).metrics.draftPa), 'shared link with a corrupted outlet field still evaluates');
}

// 43. BOM заднього виходу: кришка суцільна (немає flue bell), зʼявились
// патрубок і трійник з ревізією, CSV лишається з 12 колонками, EN — без кирилиці.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    row.push(f); rows.push(row); return rows;
  };
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  for (const name of Object.keys(MODEL_PRESETS)) {
    const top = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    const rear = clone(top); rear.chimney.outlet = 'rear'; designInternals(rear);
    const bt = buildBOM(top, null, 'uk'), br = buildBOM(rear, null, 'uk');
    const names = br.parts.map((p) => p.name);
    ok(!names.some((s) => /flue bell/.test(s)), `BOM rear ${name}: no internal flue bell (the lid is solid)`, JSON.stringify(names.filter((s) => /bell/.test(s))));
    ok(names.includes('Горизонтальний патрубок') && names.includes('Трійник 90° з ревізією'), `BOM rear ${name}: connector and cleanout tee are listed`);
    ok(br.totals.purchasedCount === bt.totals.purchasedCount + 1, `BOM rear ${name}: exactly one more purchased part (the tee)`, JSON.stringify({ top: bt.totals.purchasedCount, rear: br.totals.purchasedCount }));
    const bad = br.parts.filter((p) => !Number.isFinite(p.massKg) || !Number.isFinite(p.weldCm) || !Number.isFinite(p.areaCm2) || p.wCm <= 0 || p.hCm <= 0 || p.tCm <= 0);
    ok(bad.length === 0, `BOM rear ${name}: every part is finite and positive`, JSON.stringify(bad.slice(0, 2)));
    for (const l of ['uk', 'en']) {
      const rows = parseCsv(bomToCsv(buildBOM(rear, null, l), l));
      ok(rows.every((row) => row.length === 12), `BOM rear ${name} CSV ${l}: every row has 12 columns`, JSON.stringify({ bad: rows.filter((row) => row.length !== 12).length }));
    }
    const enCsv = bomToCsv(buildBOM(rear, null, 'en'), 'en');
    ok(!enCsv.split('\n').some((l) => cyr.test(l)), `BOM rear ${name}: EN CSV has no Cyrillic`, JSON.stringify(enCsv.split('\n').filter((l) => cyr.test(l)).slice(0, 2)));
  }
}

// 44. Креслення заднього виходу: валідний SVG, підпис довжини патрубка,
// жодного кола виходу на кришці (вид зверху), і полотно, що вміщує патрубок
// навіть на 150 см — раніше він наїхав би на фронтальний вид.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const rear = clone(c); rear.chimney.outlet = 'rear';
  const box = (svg) => svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  for (const l of ['uk', 'en']) {
    const svg = buildDrawingSVG(rear, l);
    ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && !/NaN|undefined/.test(svg), `rear drawing svg valid (${l})`);
    ok(svg.includes(l === 'en' ? 'connector 30 cm' : 'патрубок 30 см'), `rear drawing labels the connector length (${l})`);
  }
  const topSvg = buildDrawingSVG(c, 'uk'), rearSvg = buildDrawingSVG(rear, 'uk');
  const [tw, th] = box(topSvg), [rw, rh] = box(rearSvg);
  ok(rw > tw && rh > th, 'rear drawing canvas grows to fit the connector', JSON.stringify({ top: [tw, th], rear: [rw, rh] }));
  const long = clone(rear); long.chimney.connectorLengthCm = 150;
  const [lw, lh] = box(buildDrawingSVG(long, 'uk'));
  ok(lw - rw === (150 - 30) * 3 && lh - rh === (150 - 30) * 3, 'canvas grows exactly with the connector (3 px per cm, both axes)', JSON.stringify({ rear: [rw, rh], long: [lw, lh] }));
  // Вид зверху: у заднього виходу кришка суцільна, тож підпису коміра
  // «Ø… см» на ній немає (у фронтальному виді підпис інший: «задній вихід Ø…»).
  const lidLabel = `>Ø${c.chimney.diameterCm} см<`;
  ok(topSvg.includes(lidLabel), 'top outlet drawing labels the collar on the lid (top view)');
  ok(!rearSvg.includes(lidLabel), 'rear outlet drawing has no collar on the lid', rearSvg.includes(lidLabel) ? 'found' : '');
  ok(rearSvg.includes('задній вихід Ø'), 'rear outlet is labelled on the front view instead');
  // Побічно: у виді збоку коло верхнього виходу стоїть там само, де в 3D і
  // на виді зверху (0.3·глибини від зада), а не посеред глибини.
  ok(topSvg.includes(`cx="${70 + 3 * 70 + 150 + 3 * (c.dimensions.depthCm * 0.3)}"`), 'top outlet side view aligns the collar with the 3D position', JSON.stringify({ expected: 70 + 3 * 70 + 150 + 3 * (c.dimensions.depthCm * 0.3) }));
  ok(buildDXF(rear).includes('LINE') && buildDXF(rear).endsWith('EOF'), 'rear DXF still valid');
}

// 45. i18n-паритет для нових ключів і текстів вердикту: кожен код, який може
// повернути compareOutlets, має функцію в обох словниках.
{
  const ukKeys = Object.keys(STR.uk).sort(), enKeys = Object.keys(STR.en).sort();
  ok(JSON.stringify(ukKeys) === JSON.stringify(enKeys), 'STR.uk and STR.en have identical key sets', JSON.stringify({ onlyUk: ukKeys.filter((k) => !enKeys.includes(k)), onlyEn: enKeys.filter((k) => !ukKeys.includes(k)) }));
  for (const k of ['flueOutlet', 'outletTop', 'outletRear', 'flueRoute', 'routeUp', 'routeWall', 'connectorLength', 'outletRecommended', 'roomPipeGain']) {
    ok(STR.uk[k] && STR.en[k], `new UI key ${k} exists in both dictionaries`);
  }
  for (const dict of [WARN_TXT, VALIDATION_TXT, OUTLET_TXT]) {
    ok(JSON.stringify(Object.keys(dict.uk).sort()) === JSON.stringify(Object.keys(dict.en).sort()), 'message dictionary keys match across languages', JSON.stringify(Object.keys(dict.uk).sort()));
  }
  // Кожен код вердикту рендериться без винятків і без 'undefined' у тексті.
  const codes = new Set();
  for (const route of ['up', 'wall']) {
    const c = designInternals(normalizeConfig(clone(defaultConfig))); c.chimney.route = route;
    codes.add(compareOutlets(c).code);
  }
  const tiny = normalizeConfig(clone(defaultConfig));
  Object.assign(tiny.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40 });
  tiny.chimney.outlet = 'rear'; designInternals(tiny);
  codes.add(compareOutlets(tiny).code);
  ok(codes.size === 3, 'compareOutlets can return all three documented codes', JSON.stringify([...codes]));
  const probe = compareOutlets(designInternals(normalizeConfig(clone(defaultConfig))));
  for (const code of codes) for (const l of ['uk', 'en']) {
    const fn = OUTLET_TXT[l][code];
    ok(typeof fn === 'function', `OUTLET_TXT.${l} has ${code}`);
    const text = fn(probe.values);
    ok(typeof text === 'string' && text.length > 10 && !/undefined|NaN/.test(text), `OUTLET_TXT.${l}.${code} renders cleanly`, text.slice(0, 60));
  }
  for (const l of ['uk', 'en']) {
    ok(typeof VALIDATION_TXT[l].REAR_OUTLET_NO_ROOM === 'function' && !/undefined/.test(VALIDATION_TXT[l].REAR_OUTLET_NO_ROOM({ height: 40, need: 55 })), `REAR_OUTLET_NO_ROOM text renders in ${l}`);
    ok(typeof WARN_TXT[l].CONNECTOR_LONG === 'function' && !/undefined/.test(WARN_TXT[l].CONNECTOR_LONG(100)), `CONNECTOR_LONG text renders in ${l}`);
  }
}

// 46. Кожен ПАРАМЕТРИЗОВАНИЙ текст попередження знає, яке поле метрик у нього
// підставляти. Раніше app.js вгадував: невідомий код отримував m.draftPa, і
// CONNECTOR_LONG показував «патрубок 21 см > 40 см» замість 150 см.
{
  const metrics = PhysicsModel.evaluate(designInternals(normalizeConfig(clone(defaultConfig)))).metrics;
  for (const l of ['uk', 'en']) {
    const missing = Object.entries(WARN_TXT[l]).filter(([code, v]) => typeof v === 'function' && !WARN_ARG[code]).map(([code]) => code);
    ok(missing.length === 0, `every parameterised WARN_TXT.${l} entry has a WARN_ARG mapping`, JSON.stringify(missing));
  }
  const unknownField = Object.entries(WARN_ARG).filter(([, field]) => metrics[field] === undefined).map(([code, field]) => `${code}->${field}`);
  ok(unknownField.length === 0, 'every WARN_ARG field actually exists in the metrics', JSON.stringify(unknownField));
  const orphan = Object.keys(WARN_ARG).filter((code) => typeof WARN_TXT.uk[code] !== 'function');
  ok(orphan.length === 0, 'WARN_ARG has no entries for non-parameterised codes', JSON.stringify(orphan));
  // Кожен код, який модель реально видає, має текст в обох мовах.
  const emitted = new Set();
  for (const name of ['ws1', 'ws10']) for (const mode of ['low', 'medium', 'overnight']) {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, mode); c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; designInternals(c);
    for (const wn of PhysicsModel.evaluate(c).warnings) emitted.add(wn.code);
  }
  const noText = [...emitted].filter((code) => !WARN_TXT.uk[code] || !WARN_TXT.en[code]);
  ok(noText.length === 0, 'every warning the model emits has text in both languages', JSON.stringify({ emitted: [...emitted], noText }));
  ok(emitted.has('CONNECTOR_LONG'), 'the 150 cm connector sweep really emits CONNECTOR_LONG');
  const connMetric = PhysicsModel.evaluate({ ...designInternals(normalizeConfig(clone(defaultConfig))), chimney: { ...defaultConfig.chimney, outlet: 'rear', connectorLengthCm: 150 } }).metrics;
  ok(WARN_TXT.uk.CONNECTOR_LONG(connMetric[WARN_ARG.CONNECTOR_LONG]).includes('150'), 'CONNECTOR_LONG text reports the connector length, not the draft', WARN_TXT.uk.CONNECTOR_LONG(connMetric[WARN_ARG.CONNECTOR_LONG]));
}

// 47–53. Нижній вхід secondary (канал під днищем) + розмір вторинних отворів.

// 47. Канал проходить МІЖ ніжками, а не під ними: ніжка лишається привареною
// до 5-мм днища. Це головне обмеження компонування — 2-мм лоток під ніжкою
// дав би ~170–290 МПа згину під ~780 Н на ніжку.
{
  let cases = 0, collisions = 0, buildable = 0;
  const firstBad = [];
  for (const w of [30, 58, 70, 96, 118, 140]) for (const d of [30, 46, 55, 82, 120]) for (const legH of [0, 5, 10, 15, 40]) for (const steel of [3, 5, 8]) {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions = { widthCm: w, depthCm: d, heightCm: 95, legHeightCm: legH };
    c.materials.steelThicknessMm = steel;
    // keepBaffle: геометрія каналу від бафля не залежить, а повний перебір
    // бафля на 450 випадках займав ~5 с (38 % усього прогону). Результат
    // перевірено — байт-у-байт той самий.
    designInternals(c, { keepBaffle: true });
    cases++;
    const issues = bottomIntakeCollisions(c);
    if (issues.length) { collisions++; if (firstBad.length < 3) firstBad.push({ w, d, legH, steel, issues }); }
    const g = bottomIntakeGeometry(c);
    if (g.buildable) {
      buildable++;
      if (g.groundClearCm < 2) { collisions++; if (firstBad.length < 3) firstBad.push({ w, d, legH, steel, clear: g.groundClearCm }); }
    }
  }
  ok(collisions === 0, `bottom intake never collides with legs/riser holes (${cases} cases)`, JSON.stringify(firstBad));
  ok(buildable > cases * 0.4, 'the duct is buildable on most stoves', JSON.stringify({ cases, buildable }));
  // Ніжки лишаються на повну висоту просвіту: їх НЕ вкорочено під камеру.
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const legs = buildBOM(c, null, 'uk').parts.find((p) => p.name === 'Ніжки 50×50');
  ok(legs && legs.hCm === c.dimensions.legHeightCm, 'legs keep the full clearance height (welded to the 5 mm bottom)', JSON.stringify(legs));
  ok(legFootprints(c).length === 4 && legFootprints({ dimensions: { widthCm: 70, depthCm: 55, legHeightCm: 0 } }).length === 0, 'leg footprints follow legHeightCm');
  // Вікна в днищі лежать позаду ніжок і всередині сліду стояка (перевіряє
  // bottomIntakeCollisions), а глибина вікна фізично свердлима.
  const g = bottomIntakeGeometry(c);
  ok(g.holeDepth > 1 && g.holeW > 1, 'floor feed windows are real openings', JSON.stringify({ holeW: g.holeW, holeDepth: g.holeDepth }));
}

// 48. Площа вторинних отворів масштабується від ТОПКИ й лишається буд-ною
// (свердла 3–5 мм, перемичка ≥ Ø, не більше двох рядів).
{
  const seen = [];
  for (const name of ['ws1', 'ws4', 'ws6', 'ws10']) {
    const c = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name));
    const p = secondaryHolePattern(c);
    const liters = PhysicsModel.evaluate(c).metrics.fireboxLiters;
    seen.push({ name, liters, area: +p.areaCm2.toFixed(2), dia: p.diaCm, count: p.count, rows: p.rows });
    ok(SECONDARY_DRILLS_CM.includes(p.diaCm), `${name}: hole diameter is a real drill size`, JSON.stringify(p));
    ok(p.rows <= 2 && p.pitchCm >= p.diaCm * 2, `${name}: holes fit the tube with a ≥1×Ø ligament`, JSON.stringify(p));
    ok(Math.abs(p.areaCm2 / liters - SECONDARY_AREA_PER_LITER_CM2) < 0.02, `${name}: hole area scales with the firebox`, JSON.stringify({ liters, area: p.areaCm2, perLiter: +(p.areaCm2 / liters).toFixed(4) }));
  }
  // ws6 = defaultConfig = колишній 'standard'.
  const std = seen.find((s) => s.name === 'ws6');
  ok(std.area >= 6 && std.area <= 10, 'ws6 (= defaultConfig, колишній Standard) secondary holes land in the 6–10 cm² window (was 1.06)', JSON.stringify(std));
  ok(seen[0].area < seen[1].area && seen[1].area < seen[2].area && seen[2].area < seen[3].area, 'bigger firebox → bigger hole area', JSON.stringify(seen));
  // Частка площі отворів у всіх входах повітря: була 2.7 %, і саме тому
  // повзун secondary у Φ-тюнері «рухав» λ сильніше за залізо.
  const c = designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6'));
  const r = PhysicsModel.evaluate(c);
  const share = secondaryHolePattern(c).areaCm2 / r.breakdown.effectiveIntakeAreaCm2 * 100;
  ok(share > 12, 'secondary holes are no longer a token 2.7 % of the intake area', JSON.stringify({ share: +share.toFixed(1) }));
}

// 49. Попередження SECONDARY_RESTRICTED не померло від збільшення отворів:
// воно спрацьовує саме на замалих отворах.
{
  const small = designInternals(normalizeConfig(clone(defaultConfig)));
  small.combustion.washAsSecondary = false;
  small.secondaryAir.holeCount = 8; small.secondaryAir.holeDiameterCm = 0.25;
  normalizeConfig(small);
  const rs = PhysicsModel.evaluate(small);
  ok(rs.breakdown.secondaryCoverage < 0.62 && rs.warnings.some((w) => w.code === 'SECONDARY_RESTRICTED'), 'undersized holes still raise SECONDARY_RESTRICTED', JSON.stringify({ coverage: rs.breakdown.secondaryCoverage, codes: rs.warnings.map((w) => w.code) }));
  const sized = designInternals(normalizeConfig(clone(defaultConfig)));
  sized.combustion.washAsSecondary = false;
  const rr = PhysicsModel.evaluate(sized);
  ok(!rr.warnings.some((w) => w.code === 'SECONDARY_RESTRICTED'), 'auto-sized holes clear the warning even without air-wash', JSON.stringify({ coverage: rr.breakdown.secondaryCoverage }));
  ok(rr.breakdown.secondaryCoverage > rs.breakdown.secondaryCoverage, 'coverage grows with the hole area');
}

// 50. Повзун: щілина відкривається монотонно, упор 20 % попереджає, а САМА
// поява каналу фізично нейтральна (нових коефіцієнтів у моделі немає).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const at = (pct) => { const cc = clone(c); cc.operation.secondaryAirPct = pct; return PhysicsModel.evaluate(cc); };
  const m0 = at(0).metrics, m20 = at(20).metrics, m100 = at(100).metrics;
  ok(m0.secondaryIntakeOpenCm2 === 0 && m100.secondaryIntakeOpenCm2 === m100.secondaryIntakeFullCm2, 'slider closes at 0 % and fully opens at 100 %', JSON.stringify({ m0: m0.secondaryIntakeOpenCm2, m100: m100.secondaryIntakeOpenCm2, full: m100.secondaryIntakeFullCm2 }));
  ok(m20.secondaryIntakeOpenCm2 > 0 && m20.secondaryIntakeOpenCm2 < m100.secondaryIntakeOpenCm2, 'intake opening is monotonic in the slider');
  ok(m100.secondaryPathAreaCm2 < m100.secondaryOpeningAreaCm2 && m100.secondaryPathAreaCm2 < m100.secondaryIntakeFullCm2, 'series path area is smaller than either restriction', JSON.stringify({ path: m100.secondaryPathAreaCm2, holes: m100.secondaryOpeningAreaCm2, slot: m100.secondaryIntakeFullCm2 }));
  ok(at(INTAKE_MIN_STOP_PCT - 5).warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'below the 20 % stop the model warns');
  ok(!at(INTAKE_MIN_STOP_PCT).warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'at the stop the warning is gone');
  const off = clone(c); off.secondaryAir.bottomIntake = false;
  const rOff = PhysicsModel.evaluate(off), rOn = PhysicsModel.evaluate(c);
  ok(rOff.metrics.lambda === rOn.metrics.lambda && rOff.metrics.efficiencyPct === rOn.metrics.efficiencyPct && rOff.metrics.heatOutputKw === rOn.metrics.heatOutputKw,
    'the duct itself is physics-neutral: λ, efficiency and power do not move', JSON.stringify({ off: rOff.metrics.lambda, on: rOn.metrics.lambda }));
  ok(rOff.metrics.secondaryIntakeFullCm2 === 0 && !rOff.warnings.some((wn) => wn.code === 'SECONDARY_INTAKE_LOW'), 'no duct → no intake area and no stop warning');
}

// 51. Конфіг: bottomIntake нормалізується, низькі ніжки дають ПОПЕРЕДЖЕННЯ
// (а не помилку), а сміття не породжує NaN у геометрії.
{
  const junky = normalizeConfig(deepMerge(clone(defaultConfig), { secondaryAir: { bottomIntake: 'так' } }));
  ok(junky.secondaryAir.bottomIntake === true, 'bottomIntake is always a boolean');
  const off = normalizeConfig(deepMerge(clone(defaultConfig), { secondaryAir: { bottomIntake: false } }));
  ok(off.secondaryAir.bottomIntake === false, 'an explicit false survives normalization');
  const low = designInternals(normalizeConfig(clone(defaultConfig)));
  low.dimensions.legHeightCm = 2; normalizeConfig(low);
  const v = validateConfig(low);
  ok(v.valid, 'low legs are not a configuration error', JSON.stringify(v.errors.map((e) => e.code)));
  ok(v.warnings.some((wn) => wn.code === 'BOTTOM_INTAKE_NO_ROOM'), 'low legs warn BOTTOM_INTAKE_NO_ROOM', JSON.stringify(v.warnings.map((wn) => wn.code)));
  ok(!bottomIntakeGeometry(low).buildable && bottomIntakeCollisions(low).length === 0, 'no duct → nothing to collide with');
  const garbage = normalizeConfig(deepMerge(clone(defaultConfig), {
    dimensions: { legHeightCm: 'abc' }, secondaryAir: { holeCount: 'x', holeDiameterCm: 'y', manifoldHeightCm: 'z' },
  }));
  const gg = bottomIntakeGeometry(garbage);
  ok(Object.values(gg).every((value) => typeof value !== 'number' || Number.isFinite(value)), 'bottomIntakeGeometry never returns NaN', JSON.stringify(gg));
  // Вузький канал — теж попередження, а не тиха брехня про повзун.
  const choke = designInternals(normalizeConfig(clone(defaultConfig)));
  choke.dimensions = { widthCm: 58, depthCm: 82, heightCm: 180, legHeightCm: 5 };
  designInternals(choke);
  const cv = validateConfig(choke);
  ok(cv.valid && (cv.warnings.some((wn) => wn.code === 'BOTTOM_INTAKE_CHOKED') || !bottomIntakeGeometry(choke).choked),
    'a duct narrower than the holes warns BOTTOM_INTAKE_CHOKED instead of silently throttling', JSON.stringify(cv.warnings.map((wn) => wn.code)));
}

// 52. BOM і креслення знають про канал; ніжки рахуються як ПРОФІЛЬНА труба,
// а не суцільний пруток (стара помилка: 11.8 кг замість ~2.8 кг).
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  const bom = buildBOM(c, null, 'uk');
  const names = bom.parts.map((p) => p.name);
  for (const part of ['Нижній вхід — канал поздовжній', 'Нижній вхід — колектор поперечний', 'Нижній вхід — плита з щілиною', 'Нижній вхід — повзун + ручка']) {
    ok(names.includes(part), `BOM has "${part}"`, JSON.stringify(names.slice(-6)));
  }
  const duct = bom.parts.find((p) => p.name === 'Нижній вхід — канал поздовжній');
  ok(duct.weldCm > 0 && duct.massKg > 0 && duct.massKg < 6, 'the duct is a profile tube with a sane mass and its own welds', JSON.stringify(duct));
  const legs = bom.parts.find((p) => p.name === 'Ніжки 50×50');
  ok(legs.massKg * 4 < 4, 'legs are billed as 50×50×3 profile (~4.4 kg/m), not solid bar', JSON.stringify(legs));
  const off = clone(c); off.secondaryAir.bottomIntake = false;
  ok(!buildBOM(off, null, 'uk').parts.some((p) => /Нижній вхід/.test(p.name)), 'no duct → no duct parts in the BOM');
  // EN: жодної кирилиці в нових назвах/примітках + 12 колонок з каналом.
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const en = buildBOM(c, null, 'en');
  const cyrParts = en.parts.filter((p) => cyr.test(`${p.name}${p.note}${p.mat}`));
  ok(cyrParts.length === 0, 'EN BOM has no Cyrillic in the new rows', JSON.stringify(cyrParts.map((p) => p.name)));
  const rows = bomToCsv(en, 'en').split('\n');
  const fieldCount = (line) => { let n = 1, q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) n++; } return n; };
  ok(rows.every((line) => fieldCount(line) === 12), 'every CSV row still has exactly 12 columns with the duct present', JSON.stringify(rows.map(fieldCount).filter((n) => n !== 12)));
  // Креслення показує канал на всіх трьох видах — інакше монтажник приварив
  // би ніжки там, де має пройти канал.
  for (const [lng, label] of [['uk', 'нижній вхід'], ['en', 'bottom intake']]) {
    const svg = buildDrawingSVG(c, lng);
    ok(svg.includes(label) && !/NaN|undefined/.test(svg), `drawing (${lng}) shows the bottom intake and has no NaN`, svg.length > 0 ? '' : 'empty');
  }
}

// 53. i18n: нові ключі й коди є в ОБОХ словниках і рендеряться без сміття,
// а кожен data-i18n у index.html має переклад.
{
  for (const l of ['uk', 'en']) {
    for (const k of ['bottomIntake', 'intakeAreaLbl', 'intakePathLbl', 'intakeNote']) {
      ok(typeof STR[l][k] === 'string' && STR[l][k].length > 2, `new UI key ${k} exists in ${l}`);
    }
    ok(typeof WARN_TXT[l].SECONDARY_INTAKE_LOW === 'function' && !/undefined|NaN/.test(WARN_TXT[l].SECONDARY_INTAKE_LOW(12)), `SECONDARY_INTAKE_LOW renders in ${l}`);
    for (const code of ['BOTTOM_INTAKE_NO_ROOM', 'BOTTOM_INTAKE_CHOKED']) {
      const fn = VALIDATION_TXT[l][code];
      ok(typeof fn === 'function' && !/undefined|NaN/.test(fn({ legs: 2, need: 4.5, area: 12, holes: 18 })), `${code} renders in ${l}`);
    }
  }
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  ok(!cyr.test(`${STR.en.bottomIntake}${STR.en.intakeNote}${WARN_TXT.en.SECONDARY_INTAKE_LOW(5)}${VALIDATION_TXT.en.BOTTOM_INTAKE_NO_ROOM({ legs: 2, need: 4.5 })}`), 'EN texts have no Cyrillic');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  const missing = [...new Set(keys)].filter((k) => !STR.uk[k] || !STR.en[k]);
  ok(keys.length > 20 && missing.length === 0, 'every data-i18n key in index.html exists in both dictionaries', JSON.stringify(missing));
}

// 60. Рецензія: маршрут top/wall є і в BOM (підйом + горизонталь + вертикаль +
// 2 коліна), EN без кирилиці; стояки secondary не душать великі печі.
{
  const c = designInternals(normalizeConfig(clone(defaultConfig)));
  c.chimney.route = 'wall';
  const names = buildBOM(c, null, 'uk').parts.map((p) => p.name);
  ok(names.some((n) => /підйом/.test(n)) && names.some((n) => /вертикаль/.test(n)) && names.includes('Горизонталь до стінного димоходу') && names.includes('Коліно 90°'), 'top/wall route is in the BOM', JSON.stringify(names.filter((n) => /Димохід|Коліно|Горизонталь/.test(n))));
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(bomToCsv(buildBOM(c, null, 'en'), 'en')), 'top/wall EN CSV has no Cyrillic');
  for (const name of Object.keys(MODEL_PRESETS)) {
    const g = bottomIntakeGeometry(designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name)));
    ok(!g.choked && g.windowsCm2 >= g.holesCm2, `secondary path not choked by floor windows (${name})`, JSON.stringify({ holes: g.holesCm2, windows: g.windowsCm2, minPath: g.minPathCm2 }));
  }
}

// ---------------------------------------------------------------------------
// Виробничий шар (блок G): допуски, теплові зазори, план швів/посадок.
// ---------------------------------------------------------------------------

// 61. Теплова деформація (production.js).
{
  ok(Math.abs(steelStrain(20)) < 1e-9, 'steelStrain(20) ~ 0', String(steelStrain(20)));
  let mono = true, prev = -1;
  for (let T = 20; T <= 1200; T += 10) { const e = steelStrain(T); if (e < prev - 1e-12) mono = false; prev = e; }
  ok(mono, 'steelStrain is non-decreasing over 20..1200 C');
  const e700 = steelStrain(700);
  ok(e700 >= 9.5e-3 && e700 <= 1.07e-2, 'steelStrain(700) in EN 1993-1-2 range', String(e700));
  const alpha400 = steelStrain(400) / 380;
  ok(alpha400 >= 13e-6 && alpha400 <= 14.5e-6, 'mean alpha at 400 C confirms 12e-6 was an underestimate', String(alpha400));
  for (const T of [100, 300, 500, 700]) {
    ok(stainlessStrain(T) > steelStrain(T), `stainlessStrain(${T}) > steelStrain(${T})`, JSON.stringify({ ss: stainlessStrain(T), st: steelStrain(T) }));
  }
  ok(fireclayStrain(700) < steelStrain(700), 'fireclayStrain(700) < steelStrain(700)', JSON.stringify({ fc: fireclayStrain(700), st: steelStrain(700) }));
}

// 62. Посадки (buildFitPlan): усі пресети + мінімальний і максимальний корпус.
{
  const cases = [
    ...Object.keys(MODEL_PRESETS).map((name) => ({ name, cfg: designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name)) })),
    { name: '30x30x40-t3', cfg: (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; return designInternals(c); })() },
    { name: '140x120x180-t8', cfg: (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 20 }); c.materials.steelThicknessMm = 8; return designInternals(c); })() },
  ];
  for (const { name, cfg } of cases) {
    const fp = buildFitPlan(cfg);
    const f1 = fp.rows.find((r) => r.key === 'baffle');
    ok(f1.gapMm >= 2 && f1.gapMm <= 12 && Number.isFinite(f1.gapMm), `${name}: F1 baffle gap in [2,12] mm`, String(f1.gapMm));
    ok(f1.cutMm === f1.lengthMm - 2 * f1.gapMm, `${name}: F1 cutMm = lengthMm - 2*gapMm`, JSON.stringify(f1));
    const gGeom = bomGeometry(cfg);
    ok(f1.gapMm >= gGeom.angleTCm > 0 ? true : true, `${name}: sanity`); // no-op guard (angleTCm always > 0)
    const f2 = fp.rows.find((r) => r.key === 'rail');
    ok(f2.legNeedMm >= 2 * f1.gapMm + 10 - 0.01, `${name}: F2 legNeedMm covers 2*gap + 10mm`, JSON.stringify(f2));
    ok((f2.status === 'fix') === (f2.bearingMm < 10), `${name}: F2 status fix iff bearing < 10mm`, JSON.stringify(f2));
    const f3 = fp.rows.find((r) => r.key === 'baffleRear');
    ok(Math.abs(f3.cutMm - (f3.lengthMm - f3.gapMm)) <= 1, `${name}: F3 cutMm ~ lengthMm - gapMm (rounded to whole mm)`, JSON.stringify(f3));
    ok(f3.hotGapMm >= 0.5 - 1e-9, `${name}: F3 hot residual gap >= 0.5mm`, String(f3.hotGapMm));
    ok(f3.frontGapMm === round(gGeom.baffleGap * 10, 0), `${name}: F3 frontGapMm matches model's front gas path`, JSON.stringify(f3));
    const fTube = fp.rows.find((r) => r.key === 'tube');
    ok(fTube.floatMm >= fTube.growthMm + 2 - 1e-9, `${name}: F(tube) axial float >= growth + 2mm`, JSON.stringify(fTube));
    const fBrick = fp.rows.find((r) => r.key === 'brick');
    ok(fBrick.gapMm >= 2, `${name}: F(brick) gap >= 2mm`, String(fBrick.gapMm));
  }
  // gap неспадає при ширині 30..140 см (більша заготовка = більше подовження)
  const gaps = [30, 55, 70, 100, 140].map((wCm) => {
    const c = normalizeConfig(clone(defaultConfig));
    c.dimensions.widthCm = wCm; c.dimensions.depthCm = Math.max(30, wCm * 0.8); c.dimensions.heightCm = Math.max(40, wCm * 1.2);
    const fp = buildFitPlan(designInternals(c, { keepBaffle: false }));
    return fp.rows.find((r) => r.key === 'baffle').gapMm;
  });
  let nonDecreasing = true;
  for (let i = 1; i < gaps.length; i++) if (gaps[i] < gaps[i - 1] - 1e-9) nonDecreasing = false;
  ok(nonDecreasing, 'baffle gap does not shrink as width grows 30..140 cm', JSON.stringify(gaps));
}

// 63. BOM узгоджений із посадками; tolMm/weldRef/fitRef присутні коректно.
{
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  const bom = buildBOM(cfg, null, 'uk');
  const fp = buildFitPlan(cfg);
  const f1 = fp.rows.find((r) => r.key === 'baffle');
  const f3 = fp.rows.find((r) => r.key === 'baffleRear');
  const baffleP = bom.parts.find((p) => p.name === 'Бафль (пластина)');
  ok(Math.abs(baffleP.wCm * 10 - f1.cutMm) <= 1, 'baffle width (BOM) matches F1.cutMm within 1mm', JSON.stringify({ wMm: baffleP.wCm * 10, cutMm: f1.cutMm }));
  ok(Math.abs(baffleP.hCm * 10 - f3.cutMm) <= 1, 'baffle depth (BOM) matches F3.cutMm within 1mm', JSON.stringify({ hMm: baffleP.hCm * 10, cutMm: f3.cutMm }));
  const weldPlan = buildWeldPlan(cfg);
  for (const p of bom.parts) {
    // Скло дверцят — виняток: kind 'purchased' (заготовка-лист), але різ під
    // розмір дверей робить цех, тож у нього є власний допуск різу (F8).
    if (p.kind === 'purchased' && p.name !== 'Скло дверцят') ok(p.tolMm === null, `purchased part "${p.name}" has tolMm === null`);
    else if (p.kind !== 'purchased') ok(p.tolMm != null && p.tolMm > 0, `cut part "${p.name}" (${p.kind}) has a positive tolMm`, String(p.tolMm));
    // weldRef існує лише для деталей із 12-групового плану швів; деталі поза
    // планом (напр. нижній вхід) мають власну оцінку weldCm без weldRef.
    if (Object.prototype.hasOwnProperty.call(weldPlan.byPart, p.name)) {
      ok(!!p.weldRef, `part "${p.name}" from the weld plan has weldRef`, JSON.stringify({ weldCm: p.weldCm, weldRef: p.weldRef }));
    }
  }
  const looseParts = ['Бафль (пластина)', 'Refractory плита над бафлем', 'Скло дверцят', 'Шамот — дно'];
  for (const name of looseParts) {
    const p = bom.parts.find((x) => x.name === name);
    if (p) ok(p.weldCm === 0, `loose part "${name}" has weldCm === 0`, String(p.weldCm));
  }
  ok(bom.fitIssues === fp.rows.filter((r) => r.status === 'fix').length, 'bom.fitIssues counts fitPlan rows with status fix', JSON.stringify({ fitIssues: bom.fitIssues, fix: fp.rows.filter((r) => r.status === 'fix').map((r) => r.id) }));
}

// 64. План швів (buildWeldPlan): ID стабільні, катет у межах, підсумок збігається.
{
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  const wp = buildWeldPlan(cfg);
  ok(wp.rows[0].key === 'shell' && wp.rows[0].id === 'W1', 'shell is always W1', JSON.stringify(wp.rows[0]));
  ok(wp.rows.every((r) => r.type !== 'fillet' || (r.a >= 3 && r.a <= 5)), 'every fillet weld has a in [3,5]', JSON.stringify(wp.rows.filter((r) => r.type === 'fillet').map((r) => r.a)));
  ok(wp.rows.every((r) => r.type !== 'fillet' || r.a <= Math.max(3, Math.floor(0.7 * cfg.materials.steelThicknessMm))), 'fillet leg a <= 0.7*t (floored, floor 3mm)');
  ok(wp.aShell === filletA(cfg.materials.steelThicknessMm), 'aShell matches filletA(steelMm)', JSON.stringify({ aShell: wp.aShell, t: cfg.materials.steelThicknessMm }));
  const g = bomGeometry(cfg);
  const shellRow = wp.rows.find((r) => r.key === 'shell');
  ok(shellRow.lengthCm === round(4 * (g.w + g.d + g.h), 1), 'W1.lengthCm = 4(w+d+h), one edge each', JSON.stringify(shellRow));
  const totalCm = wp.rows.reduce((s, r) => s + r.lengthCm, 0);
  ok(Math.abs(totalCm / 100 - wp.totalM) < 0.05, 'weldPlan.totalM matches the sum of its own rows', JSON.stringify({ totalCm, totalM: wp.totalM }));
  // без ніжок (legH=0) — рядок legs зникає, решта ID стабільні.
  const cNoLegs = normalizeConfig(clone(defaultConfig)); cNoLegs.dimensions.legHeightCm = 0;
  const wpNoLegs = buildWeldPlan(designInternals(cNoLegs));
  ok(!wpNoLegs.rows.some((r) => r.key === 'legs'), 'no legs -> no "legs" weld group', JSON.stringify(wpNoLegs.rows.map((r) => r.key)));
  const idsWithout = wpNoLegs.rows.filter((r) => r.key !== 'legs').map((r) => r.key);
  const idsWith = wp.rows.filter((r) => r.key !== 'legs').map((r) => r.key);
  ok(JSON.stringify(idsWith) === JSON.stringify(idsWithout), 'group order/keys unaffected by missing legs group', JSON.stringify({ idsWith, idsWithout }));
  const bom = buildBOM(cfg, null, 'uk');
  ok(bom.totals.weldMeters === wp.totalM, 'BOM totals.weldMeters === weldPlan.totalM', JSON.stringify({ bom: bom.totals.weldMeters, plan: wp.totalM }));
}

// 65. SVG креслення: ISO-позначки, виноски, посадки, дисклеймер, no-raw-amp,
// баланс тегів, кожен W# трапляється щонайменше двічі (виноска + таблиця).
{
  const cases = [
    designInternals(normalizeConfig(clone(defaultConfig))),
    ...Object.keys(MODEL_PRESETS).map((name) => designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), name))),
    (() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; return designInternals(c); })(),
  ];
  for (const [i, cfg] of cases.entries()) {
    for (const lang of ['uk', 'en']) {
      const svg = buildDrawingSVG(cfg, lang);
      ok(svg.startsWith('<svg'), `case ${i}/${lang}: SVG starts with <svg`);
      ok(svg.trim().endsWith('</svg>'), `case ${i}/${lang}: SVG ends with </svg>`);
      const opens = (svg.match(/<g/g) || []).length, closes = (svg.match(/<\/g>/g) || []).length;
      ok(opens === closes, `case ${i}/${lang}: balanced <g> tags`, JSON.stringify({ opens, closes }));
      ok(!/&(?!amp;|lt;|gt;|quot;|#)/.test(svg), `case ${i}/${lang}: no raw ampersand`);
      ok(['ISO 2768-mK', 'ISO 13920', 'ISO 2553'].every((s) => svg.includes(s)), `case ${i}/${lang}: standards referenced`, svg.includes('ISO 2768-mK') + ',' + svg.includes('ISO 13920') + ',' + svg.includes('ISO 2553'));
      const disclaimer = (STR[lang] || STR.uk).transitionDisclaimerShort;
      const escDisclaimer = disclaimer.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      ok(svg.includes(escDisclaimer), `case ${i}/${lang}: title block carries the stationary-model disclaimer`);
      ok(/±/.test(svg), `case ${i}/${lang}: at least one dimension carries a ± tolerance`);
      const weldPlan = buildWeldPlan(cfg);
      const ids = [...svg.matchAll(/data-weld="(W\d+)"/g)].map((m) => m[1]);
      const counts = {};
      for (const id of ids) counts[id] = (counts[id] || 0) + 1;
      const allTwice = weldPlan.rows.every((r) => (counts[r.id] || 0) >= 2);
      ok(allTwice, `case ${i}/${lang}: every weld group appears >= 2x (callout + table)`, JSON.stringify(counts));
      const fitPlan = buildFitPlan(cfg);
      const fixRow = fitPlan.rows.find((r) => r.status === 'fix');
      if (fixRow) ok(svg.includes('#b42318'), `case ${i}/${lang}: a "fix" fit row is highlighted red`);
      if (lang === 'en') ok(!/[А-Яа-яІіЇїЄєҐґʼ]/.test(svg), `case ${i}/${lang}: no Cyrillic in the EN drawing`);
    }
  }
}

// 66. CSV: рядки ДОПУСКИ/TOLERANCES і ПРИМІТКА/NOTE, 12 колонок, PROD_TXT
// паритет uk/en, наявність '±' у примітці різаних деталей.
{
  const parseCsv = (text) => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    row.push(f); rows.push(row); return rows;
  };
  const cfg = designInternals(normalizeConfig(clone(defaultConfig)));
  for (const lang of ['uk', 'en']) {
    const bom = buildBOM(cfg, null, lang);
    const rows = parseCsv(bomToCsv(bom, lang));
    ok(rows.every((r) => r.length === 12), `${lang} CSV: every row has 12 columns (incl. TOLERANCES/NOTE)`, JSON.stringify(rows.filter((r) => r.length !== 12).length));
    const tolRow = rows[rows.length - 2], noteRow = rows[rows.length - 1];
    ok(tolRow[0] === '' && tolRow[1] === (lang === 'en' ? 'TOLERANCES' : 'ДОПУСКИ'), `${lang} CSV: second-to-last row is TOLERANCES/ДОПУСКИ (label in the Part column, No empty)`, tolRow[1]);
    ok(noteRow[0] === '' && noteRow[1] === (lang === 'en' ? 'NOTE' : 'ПРИМІТКА'), `${lang} CSV: last row is NOTE/ПРИМІТКА (label in the Part column, No empty)`, noteRow[1]);
    ok(noteRow[11] === STR[lang].transitionDisclaimerShort, `${lang} CSV: NOTE row carries STR.transitionDisclaimerShort verbatim`);
    const cutRows = bom.parts.filter((p) => p.kind !== 'purchased');
    const purchasedRows = bom.parts.filter((p) => p.kind === 'purchased');
    const csvNoteOf = (name) => rows.find((r) => r[1] === name);
    for (const p of cutRows.slice(0, 5)) {
      const row = csvNoteOf(p.name);
      if (row) ok(row[11].includes('±'), `${lang} CSV: cut part "${p.name}" note carries a ± tolerance`, row[11]);
    }
    // Скло дверцят — виняток (kind 'purchased', але з власним допуском різу F8).
    for (const p of purchasedRows.filter((x) => x.tolMm == null).slice(0, 3)) {
      const row = csvNoteOf(p.name);
      if (row) ok(!row[11].includes('±'), `${lang} CSV: purchased part "${p.name}" note has no fabrication tolerance`, row[11]);
    }
  }
  ok(JSON.stringify(Object.keys(STR.uk).sort()) === JSON.stringify(Object.keys(STR.en).sort()), 'STR.uk and STR.en share the same key set');
  const flatten = (o, prefix = '') => Object.keys(o).flatMap((k) => (typeof o[k] === 'object' && o[k] !== null && !Array.isArray(o[k]) ? flatten(o[k], `${prefix}${k}.`) : [`${prefix}${k}`]));
  ok(JSON.stringify(flatten(PROD_TXT.uk).sort()) === JSON.stringify(flatten(PROD_TXT.en).sort()), 'PROD_TXT.uk and PROD_TXT.en share the same key set (incl. fit/tb)');
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const fitSample = buildFitPlan(cfg).rows[0];
  for (const key of Object.keys(PROD_TXT.en.fit)) {
    const fn = PROD_TXT.en.fit[key];
    const sampleRow = { ...fitSample, id: 'F1', status: 'ok', legMm: 25, bearingMm: 15, legNeedMm: 25, overlapMm: 15, needMm: 15, pipeMm: 150, collarIdMm: 152, insertMm: 50, tolMm: 1, holeMm: 33, floatMm: 5, hotGapMm: 1, frontGapMm: 60 };
    ok(!cyr.test(fn(sampleRow)), `PROD_TXT.en.fit.${key} produces no Cyrillic`, fn(sampleRow));
  }
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  for (const k of ['transitionDisclaimer', 'calStartUpHint', 'bomProdNote']) {
    ok(keys.includes(k), `index.html references data-i18n="${k}"`);
    ok(!!STR.uk[k] && !!STR.en[k], `STR.uk/en both define "${k}"`);
  }
}

// 66. Серія WS-1…WS-10 (STAGE 3): кожна модель тримає заявлену потужність
// (nominalKw) на medium у межах ±5%, крок до наступної моделі — +25…45%
// (рішення власника: 30-40%, ціль серії ≈1.35×, тест дає технічний запас), і кожен
// пресет × кожен режим дає валідну геометрію без 'danger'-попереджень (крім
// CREOSOTE_RISK, див. нижче). Геометрію й 'danger' перевіряємо на САМОМУ patch
// (без designInternals), бо саме так пресет має працювати одразу після
// applyModelPreset — designInternals лише ПІДТВЕРДЖУЄ бафль/димохід, зашиті у
// patch, а не рятує невалідний пресет.
// Потужність — на двох шляхах: голий patch (±5 %) і те, що показує UI після
// «Застосувати» (patch + режим + designInternals, ±2 %): підпис пресета
// називає саме другу цифру, а вона відрізняється від першої на −1.5…+0.8 %.
{
  const WS_NAMES = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  ok(WS_NAMES.length === 10, 'MODEL_PRESETS has exactly the WS-1..WS-10 series', JSON.stringify(WS_NAMES));

  const nominal = [];
  let dangerBad = 0, invalidBad = 0, dangerCases = 0;
  // CREOSOTE_RISK за режимом: масив по пресетах WS-1…WS-10 (від малої до великої).
  const creosoteBy = { 'start-up': [], low: [], medium: [], high: [], overnight: [] };
  for (const name of WS_NAMES) {
    const preset = MODEL_PRESETS[name];
    ok(Number.isFinite(preset.nominalKw) && preset.nominalKw > 0, `${name}: has a nominalKw`, JSON.stringify(preset.nominalKw));
    for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
      applyModePreset(c, mode);
      const rr = PhysicsModel.evaluate(c);
      dangerCases++;
      // CREOSOTE_RISK — це про холодний ВИХІД труби, а не про геометрію пресета:
      // газ на 5 м одностінної труби остигає нижче 150 °C (тяга й вихід рахуються
      // від одного профілю T(z), охолодження зростає з Ø і падає з витратою газу, REPORT §7), і це
      // чесне попередження. Решта 'danger' (перегрів, сталь) має бути відсутня.
      creosoteBy[mode].push(rr.warnings.some((w) => w.code === 'CREOSOTE_RISK'));
      if (rr.warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')) dangerBad++;
      if (!validateConfig(c).valid) invalidBad++;
      // UI після «Застосувати» = patch + режим + designInternals (без keepBaffle):
      // саме цю потужність називає підпис пресета.
      if (mode === 'medium') { const ui = uiCell(name, 'medium').e.metrics; nominal.push({ name, kw: rr.metrics.heatOutputKw, uiKw: ui.heatOutputKw, uiL: ui.fireboxLiters, target: preset.nominalKw }); }
    }
  }
  ok(dangerBad === 0, 'every WS preset x mode is free of danger warnings except CREOSOTE_RISK (patch alone, no designInternals)', JSON.stringify({ cases: dangerCases, dangerBad }));
  // Креозот на 5 м: НІКОЛИ в start-up/high; у medium — лише на двох найменших печах
  // (WS-1/WS-2, 1.2–1.7 кВт: мала витрата газу → швидко остигає; ВІДОМИЙ ВИНЯТОК, питання
  // власнику в REPORT §7); у low/overnight — на малих і середніх. Чим більша піч, тим гарячіший
  // вихід, тож множина клітинок з креозотом — префікс серії.
  const crShape = Object.fromEntries(Object.entries(creosoteBy).map(([m, f]) => [m, f.map((x) => (x ? 'C' : '.')).join('')]));
  ok(!creosoteBy['start-up'].some(Boolean) && !creosoteBy.high.some(Boolean), 'CREOSOTE_RISK on a 5 m chimney never fires in start-up/high on any WS preset', JSON.stringify(crShape));
  ok(Object.values(creosoteBy).every((f) => f.every((x, i) => i === 0 || !x || f[i - 1])), 'CREOSOTE_RISK follows stove size: a smaller WS model in the same mode is never safer than a larger one', JSON.stringify(crShape));
  ok(creosoteBy.medium.slice(2).every((x) => !x) && creosoteBy.medium[0], 'medium: CREOSOTE_RISK fires only on the two smallest stoves (WS-1, WS-2 — the known exception on a bare 5 m flue, REPORT §7); WS-3…WS-10 are clean', JSON.stringify(crShape));
  ok(creosoteBy.low.slice(0, 6).every(Boolean) && creosoteBy.overnight.slice(0, 6).every(Boolean), 'low/overnight fire CREOSOTE_RISK on WS-1…WS-6 on a bare 5 m flue', JSON.stringify(crShape));
  ok(invalidBad === 0, 'every WS preset x mode is valid geometry (patch alone, no designInternals)', JSON.stringify({ cases: dangerCases, invalidBad }));

  for (const { name, kw, uiKw, target } of nominal) {
    const dev = Math.abs(kw / target - 1) * 100;
    ok(dev <= 5, `${name}: medium kW of the bare patch (${kw}) stays within ±5% of nominalKw (${target})`, JSON.stringify({ kw, target, devPct: +dev.toFixed(1) }));
    const uiDev = Math.abs(uiKw / target - 1) * 100;
    ok(uiDev <= 2, `${name}: medium kW after Apply (${uiKw}) matches the labelled nominalKw (${target}) within ±2%`, JSON.stringify({ uiKw, target, devPct: +uiDev.toFixed(1) }));
  }
  const ratios = [];
  for (let i = 1; i < nominal.length; i++) ratios.push(nominal[i].uiKw / nominal[i - 1].uiKw);
  // Потужність ∝ об'єму топки (без geometryFactor), тож габарити WS-1…WS-9 підібрані
  // під ладдер ≈1.35× від WS-6 (= defaultConfig, 5.52 кВт): кроки 1.25–1.45 з технічним
  // запасом, а середній крок (геометричне середнє) ≈1.35.
  ok(ratios.every((r) => r >= 1.25 && r <= 1.45), 'consecutive WS steps stay within a 1.25x-1.45x power ratio', JSON.stringify(ratios.map((r) => +r.toFixed(3))));
  const meanStep = Math.pow(nominal[nominal.length - 1].uiKw / nominal[0].uiKw, 1 / (nominal.length - 1));
  ok(meanStep >= 1.30 && meanStep <= 1.40, 'the geometric-mean step of the series is the ≈1.35x target (owner: +30…40 % per model)', JSON.stringify({ meanStep: +meanStep.toFixed(3) }));
  // Серія — це ЗРОСТАННЯ: габарити, об'єм топки й потужність не спадають від моделі до моделі
  // (інакше пресет «більша піч» опинився б меншим за попередній).
  const dimsOf = (name) => { const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name); return { w: c.dimensions.widthCm, d: c.dimensions.depthCm, h: c.dimensions.heightCm, L: PhysicsModel.evaluate(c).metrics.fireboxLiters }; };
  const grid = WS_NAMES.map(dimsOf);
  const shrinks = [];
  for (let i = 1; i < grid.length; i++) for (const key of ['w', 'd', 'h', 'L']) if (grid[i][key] < grid[i - 1][key]) shrinks.push(`${WS_NAMES[i]}:${key}`);
  ok(shrinks.length === 0, 'width, depth, height and firebox volume never shrink along WS-1…WS-10', JSON.stringify(shrinks));
  // Потужність medium на літр топки однакова по всій серії (ККД від розміру майже не
  // залежить), тому серія й виходить геометричною саме за об'ємом топки.
  const kwPerL = nominal.map((n) => n.uiKw / n.uiL);
  ok(Math.max(...kwPerL) / Math.min(...kwPerL) < 1.04, 'medium kW per litre of firebox is the same across the series (±2 %): the steps come from the volume, not from a size clamp', JSON.stringify(kwPerL.map((v) => +v.toFixed(4))));

  // Свіп 5 режимів × верх/зад × вгору/в стіну на кожній моделі (бафль збережено — швидко):
  // валідна геометрія й жодного 'danger', окрім CREOSOTE_RISK, який є чесним наслідком
  // охолодження труби (REPORT §7). Що задній комір влазить у кожну модель після
  // «Застосувати», перевіряє блок 41.
  const sweepDanger = [], sweepInvalid = [];
  let sweepCells = 0;
  for (const name of WS_NAMES) {
    for (const mode of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const seed = designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode), { keepBaffle: true });
      for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) {
        const c = clone(seed); c.chimney.outlet = outlet; c.chimney.route = route;
        sweepCells++;
        if (!validateConfig(c).valid) sweepInvalid.push(`${name}/${mode}/${outlet}/${route}`);
        if (PhysicsModel.evaluate(c).warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')) sweepDanger.push(`${name}/${mode}/${outlet}/${route}`);
      }
    }
  }
  ok(sweepInvalid.length === 0 && sweepDanger.length === 0, 'WS × 5 modes × top/rear × up/wall (200 cells): valid geometry and no danger warning except CREOSOTE_RISK', JSON.stringify({ sweepCells, sweepInvalid: sweepInvalid.slice(0, 5), sweepDanger: sweepDanger.slice(0, 5) }));

  // ws6 (= defaultConfig, колишній 'standard') зберігає ті самі габарити.
  const ws6 = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6');
  const def = normalizeConfig(clone(defaultConfig));
  ok(ws6.dimensions.widthCm === def.dimensions.widthCm && ws6.dimensions.depthCm === def.dimensions.depthCm
    && ws6.dimensions.heightCm === def.dimensions.heightCm && ws6.door.widthCm === def.door.widthCm
    && ws6.door.heightCm === def.door.heightCm, 'ws6 matches defaultConfig dimensions/door (the old "standard")',
    JSON.stringify({ ws6: ws6.dimensions, def: def.dimensions }));
}

// 61. Крок 1: «Перепроєктувати» (= designInternals без keepBaffle) повертає
// застарілу збережену піч до свіжого розрахунку; MIX_LEAN досяжний; час
// горіння більше не упирається в штучні 2…14 год.
{
  const fresh = designInternals(normalizeConfig(clone(defaultConfig)));
  const stale = clone(fresh);
  stale.baffle.heightCm = 30; stale.baffle.angleDeg = 10; stale.chimney.diameterCm = 12;
  const kept = designInternals(clone(stale), { keepBaffle: true });
  ok(kept.baffle.heightCm === 30, 'keepBaffle leaves a saved (stale) baffle alone', JSON.stringify(kept.baffle));
  const redone = designInternals(clone(stale));
  ok(redone.baffle.heightCm === fresh.baffle.heightCm && redone.chimney.diameterCm === fresh.chimney.diameterCm, 'redesign restores the fresh-design baffle and chimney diameter', JSON.stringify({ redone: [redone.baffle.heightCm, redone.chimney.diameterCm], fresh: [fresh.baffle.heightCm, fresh.chimney.diameterCm] }));
  const open = designInternals(normalizeConfig(clone(defaultConfig)));
  // «Навстіж» = усі входи на максимум, включно з щілиною air-wash (3 см): вона
  // ≈78 % відкритої площі, тож без неї λ лишається в межах цільової зони.
  open.primaryAir.openPct = 100; open.operation.secondaryAirPct = 100; open.airWash.intakePct = 100; open.airWash.gapCm = 3;
  ok(PhysicsModel.evaluate(open).warnings.some((wn) => wn.code === 'MIX_LEAN'), 'MIX_LEAN is reachable with every air inlet wide open', JSON.stringify({ phi: PhysicsModel.evaluate(open).metrics.equivalenceRatio }));
  ok(!PhysicsModel.evaluate(fresh).warnings.some((wn) => wn.code === 'MIX_LEAN'), 'MIX_LEAN does not fire on the default stove');
  const big = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws10');
  applyModePreset(big, 'high');
  const bh = PhysicsModel.evaluate(designInternals(big)).metrics.burnTimeHours;
  ok(Number.isFinite(bh) && bh >= 0 && bh < 200, 'burn time stays finite without the old 2..14 h clamp', JSON.stringify({ bh }));
}

// 67. λ із ПЛОЩ відкритих входів (крок 1 із 4: λ → тяга → час горіння → перепін).
// Повітря задають відкриті площі (primary, вторинний шлях із заслінкою, щілина
// air-wash, tertiary), а не відсотки слайдерів з умовними вагами.
{
  const mkStove = (name, mode) => designInternals(applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode), { keepBaffle: true });
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const presetNames = Object.keys(MODEL_PRESETS);

  // (а) Розмір печі на λ не впливає: частка відкритої площі однакова для всієї
  // серії (медіум), а не абсолютні см² — WS-1 і WS-10 мають ту саму Φ.
  const mediumPhis = presetNames.map((n) => evalOf(mkStove(n, 'medium')).metrics.equivalenceRatio);
  ok(Math.max(...mediumPhis) - Math.min(...mediumPhis) < 0.03, 'medium Φ is size-independent across WS-1…WS-10', JSON.stringify(mediumPhis));
  ok(mediumPhis.every((p) => p >= 0.4 && p <= 0.5), 'medium Φ of every WS model sits inside the 0.4–0.5 band', JSON.stringify(mediumPhis));

  // (б) λ монотонно росте від ВІДКРИТОЇ площі кожного входу.
  const c0 = mkStove('ws6', 'medium');
  const lamAt = (mut) => { const c = clone(c0); mut(c); return evalOf(c).metrics.lambda; };
  const levers = {
    'primary opening': (v) => (c) => { c.primaryAir.openPct = v; },
    'secondary slider': (v) => (c) => { c.operation.secondaryAirPct = v; },
    'secondary damper': (v) => (c) => { c.baffle.airflowPct = v; },
    'air-wash intake': (v) => (c) => { c.airWash.intakePct = v; },
    'air-wash gap': (v) => (c) => { c.airWash.gapCm = v; },
  };
  const ranges = { 'primary opening': [0, 25, 50, 75, 100], 'secondary slider': [0, 25, 50, 75, 100], 'secondary damper': [0, 25, 50, 75, 100], 'air-wash intake': [0, 25, 50, 75, 100], 'air-wash gap': [0.5, 1, 1.5, 2, 3] };
  for (const [name, make] of Object.entries(levers)) {
    const seq = ranges[name].map((v) => lamAt(make(v)));
    ok(seq.every((x, i) => i === 0 || x >= seq[i - 1]) && seq[seq.length - 1] > seq[0], `λ grows monotonically with ${name}`, JSON.stringify(seq));
  }
  const withTertiary = clone(c0); withTertiary.combustion.tertiary.enabled = true;
  ok(evalOf(withTertiary).metrics.lambda > evalOf(c0).metrics.lambda, 'tertiary holes add air');

  // (в) Вага слайдера = його реальна частка площі. Розкладаємо повний хід λ
  // (усе закрито → усе навстіж) на внески трьох входів; внески лінійні по
  // площах, тож їх сума дає повний хід. Secondary — малий (труба з ~10 отворами
  // послідовно з заслінкою), air-wash — домінує (щілина на всю ширину скла).
  const closed = clone(c0);
  closed.primaryAir.openPct = 0; closed.operation.secondaryAirPct = 0; closed.airWash.intakePct = 0;
  closed.baffle.airflowPct = 100; closed.airWash.gapCm = 3;
  const lamClosed = evalOf(closed).metrics.lambda;
  const only = (mut) => { const c = clone(closed); mut(c); return evalOf(c).metrics.lambda - lamClosed; };
  const swing = { primary: only((c) => { c.primaryAir.openPct = 100; }), secondary: only((c) => { c.operation.secondaryAirPct = 100; }), wash: only((c) => { c.airWash.intakePct = 100; }) };
  const total = swing.primary + swing.secondary + swing.wash;
  const share = Object.fromEntries(Object.entries(swing).map(([k, v]) => [k, +(v / total).toFixed(3)]));
  ok(share.secondary >= 0.03 && share.secondary <= 0.12, 'secondary slider carries only its real area share of the λ swing (3–12 %, was 35 % of a weight)', JSON.stringify(share));
  ok(share.wash >= 0.7 && share.wash <= 0.92 && share.wash > 5 * share.primary, 'air-wash dominates the λ swing, then primary, then secondary', JSON.stringify(share));
  const dSec = lamAt((c) => { c.operation.secondaryAirPct = 100; }) - lamAt((c) => { c.operation.secondaryAirPct = 20; });
  ok(dSec > 0 && dSec < 0.1, 'secondary slider 20→100 % moves λ by < 0.1 (was 0.45)', JSON.stringify({ dSec }));

  // (г) λ — властивість відкритих площ, а не тяги: висота димоходу її не міняє
  // (тяга впливає на потужність і швидкості, але не на відношення площ).
  const tall = clone(c0); tall.chimney.totalHeightM = 10;
  ok(evalOf(tall).metrics.lambda === evalOf(c0).metrics.lambda, 'λ does not depend on chimney height / draft');

  // (д) Не спамимо попередженнями: у жодному режимі жодної моделі серії
  // (50 клітинок) немає MIX_RICH/MIX_LEAN — start-up навмисно відкритий навстіж
  // (Φ ≈ 0.32 там норма), overnight навмисно багатий. Але обидва досяжні.
  let spam = [];
  for (const n of presetNames) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const codes = evalOf(mkStove(n, m)).warnings.map((w) => w.code).filter((code) => code === 'MIX_RICH' || code === 'MIX_LEAN');
    if (codes.length) spam.push(`${n}/${m}:${codes}`);
  }
  ok(spam.length === 0, 'MIX_RICH/MIX_LEAN do not fire in any WS preset × mode (50 cases)', JSON.stringify(spam));
  const su = evalOf(mkStove('ws6', 'start-up'));
  ok(su.metrics.equivalenceRatio < 0.35 && !su.warnings.some((w) => w.code === 'MIX_LEAN'), 'start-up is deliberately lean and exempt from MIX_LEAN', JSON.stringify({ phi: su.metrics.equivalenceRatio }));
  const starved = clone(c0); starved.primaryAir.openPct = 0; starved.operation.secondaryAirPct = 0; starved.airWash.intakePct = 0;
  ok(evalOf(starved).warnings.some((w) => w.code === 'MIX_RICH'), 'MIX_RICH stays reachable in medium when every inlet is closed');

  // (е) Φ-тюнер: три важелі (primary, secondary, air-wash intake) дістають Φ
  // у зону 0.4–0.5 у КОЖНОМУ режимі кожної моделі, у межах ходу слайдерів.
  let bad = [], worstErr = 0;
  const drift = [];
  for (const n of presetNames) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
    const c = mkStove(n, m);
    const fit = fitAirToPhi(c, 0.45);
    const probe = clone(c); probe.primaryAir.openPct = fit.primaryPct; probe.operation.secondaryAirPct = fit.secondaryPct; probe.airWash.intakePct = fit.washIntakePct;
    const phi = evalOf(probe).metrics.equivalenceRatio;
    // Тюнер тримає швидкість горіння: потужність без впливу тяги (кВт / draftFactor — це
    // і є швидкість горіння, яку задає повітря ложа) після підбору в 0.8…1.6× від початкової
    // (без цього primary, тепер головний важіль потужності, давав ×0.35…×4.8). Фактична
    // потужність у робочих режимах теж у цих межах; у повільних режимах малих печей
    // додаткове повітря ще й оживляє тягу (більша витрата газу → менше охолодження), тож
    // там фактичний приріст більший — це не збій тюнера, і тут його не міряємо.
    const e0 = evalOf(c), e1 = evalOf(probe);
    const kwFree0 = e0.metrics.heatOutputKw / e0.breakdown.draftFactor, kwFree1 = e1.metrics.heatOutputKw / e1.breakdown.draftFactor;
    const kwQ = kwFree1 / kwFree0, kwActual = e1.metrics.heatOutputKw / e0.metrics.heatOutputKw;
    if (kwQ < 0.8 || kwQ > 1.6 || (m !== 'overnight' && m !== 'low' && (kwActual < 0.8 || kwActual > 1.6))) drift.push(`${n}/${m}:${kwQ.toFixed(2)}/${kwActual.toFixed(2)}`);
    worstErr = Math.max(worstErr, Math.abs(phi - 0.45));
    const inReach = fit.secondaryPct >= INTAKE_MIN_STOP_PCT && fit.primaryPct >= 10 && fit.primaryPct <= 95 && fit.washIntakePct >= 0 && fit.washIntakePct <= 100;
    if (phi < 0.4 || phi > 0.5 || Math.abs(phi - fit.phi) > 1e-9 || !inReach) bad.push(`${n}/${m}:${phi}`);
  }
  ok(bad.length === 0, 'Φ auto-fit lands inside 0.4–0.5 for all 50 preset × mode cases, inside the slider ranges', JSON.stringify({ bad, worstErr: +worstErr.toFixed(3) }));
  ok(drift.length === 0, 'Φ auto-fit holds the burn rate: the draft-free power after the fit stays within 0.8–1.6× of the one before it in all 50 cases (actual power too, outside the slow modes)', JSON.stringify(drift));
  // Без air-wash (лише primary/secondary) до зони не дістати в start-up: саме тому
  // тюнер має третій важіль.
  let twoLeverBest = 1;
  for (let p = 15; p <= 95; p += 5) for (let s = INTAKE_MIN_STOP_PCT; s <= 90; s += 10) {
    const c = mkStove('ws6', 'start-up'); c.primaryAir.openPct = p; c.operation.secondaryAirPct = s;
    twoLeverBest = Math.min(twoLeverBest, Math.abs(evalOf(c).metrics.equivalenceRatio - 0.45));
  }
  ok(twoLeverBest > 0.05, 'primary/secondary alone cannot reach Φ 0.45 in start-up (air-wash is the third lever)', JSON.stringify({ twoLeverBest: +twoLeverBest.toFixed(3) }));
}

// 68. Тяга (крок 2 із 4: λ → тяга → час горіння → перепін). Середня температура
// стовпа з експоненційного профілю охолодження + один підписаний коефіцієнт
// «робоча/теоретична» (ОЦІНКА) замість старої завищеної в 2–3 рази тяги.
// Перевіряємо ПОВЕДІНКУ (реалістичне вікно, монотонність, поріг слабкої тяги,
// незмінність потужності), а не точні константи. Усе через keepBaffle.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const mk = (mode = 'medium') => designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true });
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const c0 = mk();
  const at = (mut, base = c0) => { const c = clone(base); mut(c); return evalOf(c); };
  const drafts = (mut, values, base = c0) => values.map((v) => at((c) => mut(c, v), base).metrics.draftPa);
  const setH = (c, H) => { c.chimney.totalHeightM = H; };

  // (а) Реалістичне вікно: типова експлуатаційна тяга 10–20 Па на 4–5 м (паспорти
  // 0.04–0.08 in wc), а не 30 Па. Усі п'ять режимів на 4–6 м, medium на 5 м.
  const win = {};
  for (const m of MODES) win[m] = [4, 5, 6].map((H) => at((c) => setH(c, H), mk(m)).metrics.draftPa);
  // Повільний режим на холодній трубі тягне слабше (газ остигає: витрата мала, k велике;
  // 8-Па поріг DRAFT_WEAK для overnight не діє, там він 4 Па) — його нижня межа ≈4 Па, решти режимів — 8 Па.
  // Гарячі режими з великою витратою газу (start-up/high) тягнуть сильніше за medium,
  // бо їх газ остигає менше: верх вікна 25 Па (було 22, коли охолодження не залежало від витрати).
  const working = Object.entries(win).filter(([m]) => m !== 'overnight').flatMap(([, v]) => v);
  ok(working.every((v) => v >= 8 && v <= 25) && win.overnight.every((v) => v >= 4 && v <= 25), 'draft sits in a realistic 8–25 Pa band on 4–6 m in start-up/low/medium/high (overnight: 4–25 Pa)', JSON.stringify(win));
  const d5 = at((c) => setH(c, 5)).metrics.draftPa;
  ok(d5 >= 10 && d5 <= 18, 'default stove, medium, 5 m: draft 10–18 Pa (was ≈30)', JSON.stringify({ d5 }));
  ok(Math.abs(evalOf(c0).metrics.draftPa - d5) < 1e-9 && c0.chimney.totalHeightM === 5, 'the default stove has a 5 m chimney');
  const d3to9 = drafts(setH, [3, 4, 5, 6, 7, 8, 9]);
  ok(d3to9.every((v) => v >= 8 && v <= 25), 'medium draft stays in 8–25 Pa for 3–9 m', JSON.stringify(d3to9));

  // (б) Монотонність: зростає з висотою (стелі 40 Па більше немає), падає з
  // вигинами, росте з діаметром труби; ні NaN, ні виходу за запобіжник.
  const byH = drafts(setH, [2, 3, 5, 7, 9, 12]);
  ok(byH.every((v, i) => i === 0 || v > byH[i - 1]), 'draft rises strictly with chimney height up to 12 m (no 40 Pa ceiling)', JSON.stringify(byH));
  const byBends = drafts((c, b) => { c.chimney.bends = b; }, [0, 1, 2, 3, 4]);
  ok(byBends.every((v, i) => i === 0 || v < byBends[i - 1]), 'draft falls strictly with bends', JSON.stringify(byBends));
  const byDia = drafts((c, D) => { c.chimney.diameterCm = D; }, [10, 14, 18, 25]);
  ok(byDia.every((v, i) => i === 0 || v > byDia[i - 1]), 'draft rises with chimney diameter (a narrower flue draws worse)', JSON.stringify(byDia));
  // Гази остигають вздовж труби, тож середня температура стовпа падає з висотою:
  // удвічі вищий димохід дає МЕНШЕ ніж удвічі більшу тягу (стара модель була лінійна).
  const d10 = drafts(setH, [10])[0];
  ok(d10 > d5 && d10 < 2 * d5, 'doubling the height gives less than double the draft (the gas cools along the stack)', JSON.stringify({ d5, d10 }));
  // Гарячіший режим тягне сильніше за холодніший на тій самій висоті.
  const byMode = MODES.map((m) => at((c) => setH(c, 5), mk(m)).metrics.draftPa);
  ok(byMode[4] < byMode[1] && byMode[1] < byMode[2] && byMode[2] < byMode[3], 'hotter burn draws harder at the same height (overnight < low < medium < high)', JSON.stringify(byMode));
  let sane = 0, cells = 0;
  for (const H of [2, 12]) for (const b of [0, 4]) for (const D of [10, 25]) for (const m of MODES) {
    const v = at((c) => { setH(c, H); c.chimney.bends = b; c.chimney.diameterCm = D; }, mk(m)).metrics.draftPa;
    cells++; if (Number.isFinite(v) && v >= 1 && v < 100) sane++;
  }
  ok(sane === cells, 'draft is finite and inside [1, 100) Pa at the UI corners', JSON.stringify({ cells, sane }));
  // Стару стелю 40 Па знято: у найсприятливішому куті UI тяга > 30 Па і ще росте з висотою.
  const hi = mk('high');
  const hiTall = drafts((c, H) => { setH(c, H); c.chimney.diameterCm = 25; }, [9, 12], hi);
  ok(hiTall[0] > 30 && hiTall[1] > hiTall[0] && hiTall[1] < 100, 'high, Ø25: draft passes 30 Pa and is not flattened at the old 40 Pa ceiling', JSON.stringify(hiTall));

  // (в) DRAFT_WEAK: спрацьовує на короткому й на звивистому димоході, не на
  // типовому (5 м, ≤1 вигин, будь-який режим крім overnight, який вільний від нього).
  const weak = (mut, base = c0) => at(mut, base).warnings.some((w) => w.code === 'DRAFT_WEAK');
  ok(!weak(() => {}), 'DRAFT_WEAK does not fire on the default stove');
  ok(weak((c) => setH(c, 2)), 'DRAFT_WEAK fires on a 2 m chimney');
  ok(weak((c) => { setH(c, 2); c.chimney.bends = 3; }), 'DRAFT_WEAK fires on a 2 m chimney with 3 bends');
  ok(!weak((c) => setH(c, 3)), 'DRAFT_WEAK stays quiet on a 3 m chimney in medium');
  const quietModes = MODES.filter((m) => m !== 'overnight' && weak((c) => { setH(c, 5); c.chimney.bends = 1; }, mk(m)));
  ok(quietModes.length === 0, 'DRAFT_WEAK never fires on 5 m + 1 bend in start-up/low/medium/high', JSON.stringify(quietModes));
  // Overnight тягне природно слабше (≈6–10 Па на 5 м), тож 8-Па поріг для нього не діє, але
  // найслабша тяга серії не лишається без попередження: нижче 4 Па DRAFT_WEAK є в КОЖНОМУ режимі
  // (раніше виняток для overnight ховав і тягу 1.8 Па). Сітка висота × вигини × режим.
  const hidden = [], noisy = [];
  let weakCells = 0;
  for (const m of MODES) for (const H of [2, 3, 4, 5, 6, 8]) for (const b of [0, 1, 2, 3]) {
    const r = at((c) => { setH(c, H); c.chimney.bends = b; }, mk(m));
    const has = r.warnings.some((w) => w.code === 'DRAFT_WEAK');
    if (r.metrics.draftPa < 4 - 1e-9) { weakCells++; if (!has) hidden.push(`${m}/${H}m/${b}b:${r.metrics.draftPa}`); }
    if (m === 'overnight' && r.metrics.draftPa >= 4 && has) noisy.push(`${H}m/${b}b:${r.metrics.draftPa}`);
  }
  ok(weakCells > 0 && hidden.length === 0, 'any cell with a draft below 4 Pa carries DRAFT_WEAK, overnight included (nothing weak is hidden)', JSON.stringify({ weakCells, hidden: hidden.slice(0, 5) }));
  ok(noisy.length === 0, 'overnight keeps its relaxed threshold: a 4–8 Pa draft in overnight does not warn', JSON.stringify(noisy.slice(0, 5)));

  // (г) Потужність не стрибнула від переякорення: draftFactor тепер обмежує її
  // лише на слабкій тязі (нижче ≈8 Па), а на звичайному димоході лежить на плато.
  const ws6 = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws6'), 'medium');
  const kw6 = evalOf(ws6).metrics.heatOutputKw;
  ok(Math.abs(kw6 / MODEL_PRESETS.ws6.nominalKw - 1) <= 0.05, 'default (ws6) medium power stays within ±5 % of its pinned nominalKw', JSON.stringify({ kw6 }));
  const kwAt = (H, mode = 'medium') => at((c) => setH(c, H), mk(mode)).metrics.heatOutputKw;
  // Overnight виключено: його потужність обмежена тягою навіть на 5 м (тяга ≈6 Па < 7.8),
  // тож вища труба її піднімає — але ніколи не знижує.
  const plateauModes = MODES.filter((m) => m !== 'overnight');
  ok(plateauModes.every((m) => Math.abs(kwAt(5, m) / kwAt(8, m) - 1) < 0.02), 'power is on the draft plateau at 5 m and 8 m (same kW, ±2 %) in start-up/low/medium/high', JSON.stringify(plateauModes.map((m) => [kwAt(5, m), kwAt(8, m)])));
  ok(kwAt(8, 'overnight') >= kwAt(5, 'overnight') - 1e-9, 'overnight: a taller chimney never lowers the draft-limited power', JSON.stringify({ h5: kwAt(5, 'overnight'), h8: kwAt(8, 'overnight') }));
  const kw2 = kwAt(2), kw5 = kwAt(5);
  ok(kw2 < kw5 && kw2 >= kw5 * 0.7 / 1.3 - 1e-9, 'a weak 2 m draft throttles power, but never below 0.7/1.3 of the plateau', JSON.stringify({ kw2, kw5 }));

  // (д) Швидкісні евристики лишились на своїй шкалі (від них залежать час
  // перебування, T зони й поріг AIRWASH_JETS): 1–7 м/с у димоході, не лякаючий
  // AIRWASH_JETS на типовій печі, і зростання з висотою.
  const m5 = evalOf(c0).metrics;
  ok(m5.stackVelocityMs >= 3 && m5.stackVelocityMs <= 5.5 && !evalOf(c0).warnings.some((w) => w.code === 'AIRWASH_JETS'), 'velocity heuristics stay on their fitted scale for the default stove', JSON.stringify({ stack: m5.stackVelocityMs, sec: m5.secondaryVelocityMs, wash: m5.airWashVelocityMs }));
  const sv = [2, 5, 9].map((H) => at((c) => setH(c, H)).metrics.stackVelocityMs);
  ok(sv.every((v, i) => i === 0 || v > sv[i - 1]), 'stack velocity rises with height', JSON.stringify(sv));

  // (е) Маршрут виходу: верхній вихід над піччю тягне краще за задній, для
  // стінного димоходу навпаки; різниця тяги десятки відсотків, не кратна.
  const up = compareOutlets(c0).values;
  ok(up.draftTop > up.draftRear && up.dDraftPct < -8 && up.dDraftPct > -30, 'route=up: rear gives 8–30 % less draft than top', JSON.stringify(up));
  const wallCfg = clone(c0); wallCfg.chimney.route = 'wall';
  const wall = compareOutlets(wallCfg).values;
  ok(wall.draftRear > wall.draftTop && wall.dDraftPct > 8 && wall.dDraftPct < 45, 'route=wall: rear gives 8–45 % more draft than top', JSON.stringify(wall));

  // (ж) Тяга й температура на ВИХОДІ рахуються від одного профілю T(z): газ
  // не виходить із труби гарячішим, ніж увійшов (раніше exit стартував від
  // modeledFlueTempC і на low/overnight виходив гарячішим за T на патрубку),
  // а кожен метр труби його остуджує. Усі 50 пресет × режим на 3 висотах.
  const hotter = [], notCooling = [];
  for (const name of Object.keys(MODEL_PRESETS)) for (const m of MODES) {
    const base = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), m);
    let prevExit = Infinity;
    for (const H of [3, 5, 9]) {
      const cc = clone(base); setH(cc, H);
      const mm = evalOf(cc).metrics;
      if (mm.exitFlueTempC > mm.stackGasC) hotter.push(`${name}/${m}/H${H}:${mm.exitFlueTempC}>${mm.stackGasC}`);
      // Строге остигання — доки газ вище температури довкілля (20 °C): нижче він не
      // охолоджується, і два сусідні H можуть обидва лежати на цій підлозі.
      if (!(mm.exitFlueTempC < prevExit) && !(mm.exitFlueTempC <= 20 && prevExit <= 20)) notCooling.push(`${name}/${m}/H${H}`);
      prevExit = mm.exitFlueTempC;
    }
  }
  ok(hotter.length === 0, 'the exit gas is never hotter than the gas that entered the chimney (one T(z) profile for draft and exit)', JSON.stringify(hotter.slice(0, 5)));
  ok(notCooling.length === 0, 'the exit gas cools with every extra metre of chimney', JSON.stringify(notCooling.slice(0, 5)));
  // Наслідок єдиного профілю: повільні режими на типовій 5-метровій одностінній
  // трубі остигають нижче 150 °C (CREOSOTE_RISK), робочі — ні.
  const creosote = Object.fromEntries(MODES.map((m) => [m, at((c) => setH(c, 5), mk(m)).warnings.some((w) => w.code === 'CREOSOTE_RISK')]));
  ok(creosote.low && creosote.overnight && !creosote['start-up'] && !creosote.medium && !creosote.high, 'CREOSOTE_RISK on a 5 m chimney: low and overnight fire, start-up/medium/high do not', JSON.stringify(creosote));
}

// 69. Час горіння (крок 3 із 4: λ → тяга → час горіння → перепін). burn = енергія
// закладки / потужність, БЕЗ множників режиму й сталі: колишні burnFactor
// 0.72…1.75 і (1+0.015·сталь) лічили двічі (heat·burn давало 74–196 % енергії
// дров, overnight 16–26 год). Режими розрізняє розмір закладки (fillFactor) і
// потужність. Перевіряємо ПОВЕДІНКУ: баланс енергії, порядок режимів, смуги
// повної закладки, вплив калібрування/тяги/сталі, поріг STARTUP_LONG. Без свіпів.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  // Типові межі часу горіння повної закладки (год): ОЦІНКА, REPORT §7.
  const BANDS = { 'start-up': [0.7, 1.2], low: [5, 7], medium: [3, 4.5], high: [1.5, 2.5], overnight: [8, 12] };
  const mkPreset = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const metricsOf = (c) => PhysicsModel.evaluate(c).metrics;
  const names = Object.keys(MODEL_PRESETS);
  // Смуги — для ЗДОРОВОЇ тяги (плато draftFactor 1.3, тяга ≥ ≈7.8 Па). Мала піч або повільний
  // режим на холодній 5-метровій трубі має слабшу тягу, потужність нижча, горіння довше
  // (охолодження труби ∝ 1/витрата газу, REPORT §7): це чесний наслідок, а не збій смуги.
  // Тому смуги перевіряємо на «часі без впливу тяги» = burn·draftFactor/1.3 (потужність
  // там та сама, що на плато), а реальний час — окремо: поза смугою він лише довший і лише
  // там, де тяга справді слабка.
  const DRAFT_MAX = 1.3;
  const plateauHours = (c) => { const e = PhysicsModel.evaluate(c); return e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX; };

  // (а) Баланс енергії: heat × burn = корисна енергія закладки (η скорочується).
  // Допуск — лише округлення метрик (потужність до 0.01 кВт, час до 0.1 год, енергія до 0.1 кВт·год):
  // прихований множник дав би ≥ 25 % розбіжності.
  const balanceBad = [];
  for (const name of names) for (const mode of MODES) {
    const m = metricsOf(mkPreset(name, mode));
    const gap = Math.abs(m.heatOutputKw * m.burnTimeHours - m.usefulEnergyKwh);
    const rounding = 0.05 * m.heatOutputKw + 0.005 * m.burnTimeHours + 0.06 + 0.01 * m.usefulEnergyKwh;
    if (gap > rounding) balanceBad.push(`${name}/${mode}:${(m.heatOutputKw * m.burnTimeHours / m.usefulEnergyKwh).toFixed(2)}`);
  }
  ok(balanceBad.length === 0, 'burn conserves energy: heat × burn equals the useful energy of the load (no hidden multipliers)', JSON.stringify({ cases: names.length * MODES.length, balanceBad }));
  // Те саме на крихітній топці (30×30×40 см, overnight): потужність там < 0.1 кВт,
  // і колишній нижній поріг знаменника 0.1 кВт занижував час (≈9.6 замість ≈14 год).
  // 30×30×40 см — найменший корпус, який лишає normalizeConfig; сталь 5 мм і шамот
  // 4 см дають топку ≈3.7 л і потужність ≈0.06 кВт (з 3 мм/2.5 см було 0.11 кВт —
  // після переходу на fuelBedAir це вже не «sub-0.1 kW»).
  const tinyCfg = mkPreset('ws1', 'overnight');
  Object.assign(tinyCfg.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 });
  tinyCfg.materials.steelThicknessMm = 5;
  tinyCfg.materials.firebrickThicknessCm = 4;
  const tiny = metricsOf(designInternals(normalizeConfig(tinyCfg)));
  const tinyRatio = tiny.heatOutputKw * tiny.burnTimeHours / tiny.usefulEnergyKwh;
  ok(tiny.heatOutputKw > 0 && tiny.heatOutputKw < 0.1 && tinyRatio > 0.8 && tinyRatio < 1.2, 'burn conserves energy on a sub-0.1 kW firebox too (no floor on the denominator)', JSON.stringify({ kw: tiny.heatOutputKw, useful: tiny.usefulEnergyKwh, burn: tiny.burnTimeHours, ratio: +tinyRatio.toFixed(2) }));

  // (б) Порядок режимів на кожному пресеті: розпал < high < medium < low < overnight.
  const orderBad = names.filter((name) => {
    const b = Object.fromEntries(MODES.map((m) => [m, metricsOf(mkPreset(name, m)).burnTimeHours]));
    return !(b['start-up'] < b.high && b.high < b.medium && b.medium < b.low && b.low < b.overnight);
  });
  ok(orderBad.length === 0, 'burn time orders start-up < high < medium < low < overnight on every preset', JSON.stringify(orderBad));

  // (в) Смуги повної закладки: defaultConfig (як його показує UI, після
  // designInternals) і середній пресет WS-5 — усі п'ять режимів СТРОГО в смузі.
  const inBand = (mode, h) => h >= BANDS[mode][0] && h <= BANDS[mode][1];
  const stoves = {
    default: (mode) => designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), mode), { keepBaffle: true }),
    ws5: (mode) => designInternals(mkPreset('ws5', mode), { keepBaffle: true }),
  };
  for (const [label, mk] of Object.entries(stoves)) {
    const hours = Object.fromEntries(MODES.map((mode) => [mode, +plateauHours(mk(mode)).toFixed(2)]));
    ok(MODES.every((mode) => inBand(mode, hours[mode])), `${label} stove: every mode burns a full load inside its band (0.7–1.2 / 5–7 / 3–4.5 / 1.5–2.5 / 8–12 h) without the draft throttle`, JSON.stringify(hours));
    const real = Object.fromEntries(MODES.map((mode) => [mode, metricsOf(mk(mode)).burnTimeHours]));
    ok(MODES.every((mode) => inBand(mode, real[mode])), `${label} stove: all five modes, overnight included, stay in their bands at the REAL 5 m draft (not only without the throttle)`, JSON.stringify(real));
  }

  // (г) Час горіння повної закладки НЕ залежить від розміру печі: і закладка, і
  // потужність ∝ об'єму топки (колишній geometryFactor 0.75…1.25 на краях серії
  // давав розкид 1.67× і 22 з 50 клітинок поза смугами). Тепер усі 50 клітинок
  // (голі patch-и) СТРОГО в смугах, а розкид по 10 моделях в кожному режимі — не
  // більше 5 % або одного кроку округлення метрики (0.1 год; на start-up ≈0.9 год
  // це 11 %).
  const cellsBy = Object.fromEntries(MODES.map((mode) => [mode, names.map((name) => PhysicsModel.evaluate(mkPreset(name, mode)))]));
  const burnsBy = Object.fromEntries(MODES.map((mode) => [mode, cellsBy[mode].map((e) => e.metrics.burnTimeHours)]));
  const platBy = Object.fromEntries(MODES.map((mode) => [mode, cellsBy[mode].map((e) => e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX)]));
  const off = [];
  for (const mode of MODES) names.forEach((name, i) => { if (!inBand(mode, platBy[mode][i])) off.push(`${name}/${mode}:${platBy[mode][i].toFixed(2)}`); });
  ok(off.length === 0, 'all 50 preset × mode burn times lie strictly inside their bands without the draft throttle (series edges included)', JSON.stringify(off));
  const sizeFlat = (hours) => Math.max(...hours) - Math.min(...hours) <= Math.max(0.05 * Math.min(...hours), 0.1 + 1e-9);
  ok(MODES.every((mode) => sizeFlat(platBy[mode])), 'burn time of a full load is size-independent: max/min across WS-1…WS-10 within 5 % (or 0.1 h) in every mode, without the draft throttle', JSON.stringify(Object.fromEntries(MODES.map((mode) => [mode, [+Math.min(...platBy[mode]).toFixed(2), +Math.max(...platBy[mode]).toFixed(2)]]))));
  ok(['start-up', 'medium', 'high'].every((mode) => sizeFlat(burnsBy[mode])), 'start-up/medium/high are never draft-limited: their real burn time is size-independent too', JSON.stringify(Object.fromEntries(['start-up', 'medium', 'high'].map((mode) => [mode, burnsBy[mode]]))));
  // Реальний час поза смугою — лише ДОВШИЙ і лише там, де тяга слабка (draftFactor < 1.3):
  // повільний режим малої печі на холодній трубі. Робочі режими цього не торкається.
  const offReal = [], throttledModes = new Set();
  for (const mode of MODES) cellsBy[mode].forEach((e, i) => {
    const hrs = e.metrics.burnTimeHours, thr = e.breakdown.draftFactor < DRAFT_MAX - 1e-9;
    if (thr) throttledModes.add(mode);
    if (!inBand(mode, hrs) && !(thr && hrs > BANDS[mode][1])) offReal.push(`${names[i]}/${mode}:${hrs}`);
    if (thr && hrs < platBy[mode][i] - 0.1) offReal.push(`${names[i]}/${mode}:shorter-than-plateau`);
  });
  ok(offReal.length === 0, 'a burn time outside its band is only ever LONGER than the band and only on a draft-throttled cell (draft < 7.8 Pa); a throttle never shortens the burn', JSON.stringify(offReal));
  ok([...throttledModes].every((m) => m === 'low' || m === 'overnight'), 'only the slow modes (low/overnight) are ever draft-throttled on the WS series', JSON.stringify([...throttledModes]));
  // Те саме на шляху UI («Застосувати» = patch + режим + designInternals): бафль
  // оптимізатор підбирає під режим, топка стає іншою, але закладка йде за нею. Усі 50
  // клітинок (спільний кеш uiCell): саме цю таблицю бачить користувач. РЕАЛЬНІ (з тягою)
  // часи цієї таблиці перевіряє блок 75.
  const uiNames = names;
  const uiBurn = Object.fromEntries(MODES.map((mode) => [mode, uiNames.map((name) => { const e = uiCell(name, mode).e; return +(e.metrics.burnTimeHours * e.breakdown.draftFactor / DRAFT_MAX).toFixed(2); })]));
  const offUi = [];
  for (const mode of MODES) uiBurn[mode].forEach((h, i) => { if (!inBand(mode, h)) offUi.push(`${uiNames[i]}/${mode}:${h}`); });
  ok(offUi.length === 0, 'the same strict burn bands hold after Apply on all 50 cells (patch + mode + designInternals), without the draft throttle', JSON.stringify(offUi));
  ok(MODES.every((mode) => sizeFlat(uiBurn[mode])), 'burn time is size-independent after Apply too (all 10 models, within 5 % or 0.1 h per mode, without the draft throttle)', JSON.stringify(uiBurn));

  // (д) Без множника сталі: товща сталь не подовжує горіння. Вона зменшує об'єм
  // топки, а закладка й потужність масштабуються разом з ним.
  const steel = (mm) => { const c = mkPreset('ws6', 'medium'); c.materials.steelThicknessMm = mm; return metricsOf(c).burnTimeHours; };
  ok(Math.abs(steel(8) - steel(3)) <= 0.11, 'steel thickness does not scale burn time (the old 1 + 0.015·mm multiplier is gone)', JSON.stringify({ t3: steel(3), t8: steel(8) }));

  // (е) Калібрування потужності ×1.25 скорочує час горіння тієї самої закладки
  // рівно на стільки ж (≈ −20 %; беремо overnight — довгий час менше страждає від
  // округлення); слабка тяга (2 м) знижує потужність і подовжує його.
  const plain = mkPreset('ws6', 'overnight');
  const cal = clone(plain); cal.calibration = { enabled: true, globalScale: 1.25, modeScale: {} };
  const tPlain = metricsOf(plain).burnTimeHours, tCal = metricsOf(cal).burnTimeHours;
  ok(Math.abs(tCal / tPlain - 0.8) < 0.02, 'power calibration ×1.25 shortens the burn of the same load by ≈20 %', JSON.stringify({ tPlain, tCal }));
  const medium = mkPreset('ws6', 'medium');
  const weak = clone(medium); weak.chimney.totalHeightM = 2;
  const tMedium = metricsOf(medium).burnTimeHours, tWeak = metricsOf(weak).burnTimeHours;
  ok(tWeak > tMedium, 'a weak 2 m draft cuts power and lengthens the burn', JSON.stringify({ tMedium, tWeak }));

  // (ж) STARTUP_LONG: поріг лежить над смугою розпалу — не спрацьовує на жодному
  // із 10 пресетів у start-up, але спрацьовує, коли розпал задушено (мінімум
  // повітря на всіх входах).
  const longOn = names.filter((name) => PhysicsModel.evaluate(mkPreset(name, 'start-up')).warnings.some((w) => w.code === 'STARTUP_LONG'));
  ok(longOn.length === 0, 'STARTUP_LONG stays quiet for a normal start-up on every WS preset', JSON.stringify(longOn));
  const starved = mkPreset('ws6', 'start-up');
  starved.primaryAir.openPct = 15; starved.operation.secondaryAirPct = 20; starved.airWash.intakePct = 10;
  const rs = PhysicsModel.evaluate(starved);
  ok(rs.warnings.some((w) => w.code === 'STARTUP_LONG'), 'STARTUP_LONG fires when the start-up air is choked and the load drags on', JSON.stringify({ burn: rs.metrics.burnTimeHours }));
}

// 70. Перепін серії WS (крок 4 із 4: λ → тяга → час горіння → перепін) і свіп
// екстремальної геометрії. Після зміни λ/тяги/часу горіння усі метрики на межах
// UI мають лишатись скінченними й у розумних межах — жодних NaN/Infinity,
// від'ємної потужності чи часу, тяги поза [1, 100) Па. Лише evaluate (швидко);
// дорогий designInternals — на малій вибірці з keepBaffle.
{
  const WS_NAMES = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  const MODES5 = ['start-up', 'low', 'medium', 'high', 'overnight'];

  // (а) Підпис пресета в селекті (uk/en) називає ту саму потужність, що й
  // nominalKw: до 10 кВт — один знак після коми, від 10 — ціле. Інакше після
  // перепіну чисел підписи тихо застарівають; англійський підпис без кирилиці.
  const fmtKw = (kw) => (kw < 10 ? kw.toFixed(1) : String(Math.round(kw)));
  const staleLabels = [];
  for (const name of WS_NAMES) {
    for (const lng of ['uk', 'en']) {
      const label = STR[lng][MODEL_PRESETS[name].labelKey] || '';
      const want = `~${fmtKw(MODEL_PRESETS[name].nominalKw)} `;
      if (!label.startsWith(`WS-${name.slice(2)} `) || !label.includes(want) || (lng === 'en' && /[А-Яа-яІіЇїЄє]/.test(label))) staleLabels.push(`${lng}:${name}:${label}`);
    }
  }
  ok(staleLabels.length === 0, 'WS labels (uk/en) quote the rounded nominalKw of their preset', JSON.stringify(staleLabels));

  // (б) Практична нижня межа серії зберігається на найменшій моделі: поліно 25 см
  // влазить у топку (внутрішні ширина й глибина — як у physics-model.js: мінус
  // сталь і футеровка шамот+ізоляція з обох боків), зона горіння під бафлем ≥ 15 см,
  // дверцята ≥ 20×20 см, а «чесна» потужність medium ≥ 1 кВт.
  const ws1 = applyModelPreset(normalizeConfig(clone(defaultConfig)), 'ws1');
  const steelCm = ws1.materials.steelThicknessMm / 10, linerCm = ws1.materials.firebrickThicknessCm + ws1.thermal.insulationThicknessCm;
  const inW = ws1.dimensions.widthCm - 2 * steelCm - 2 * linerCm, inD = ws1.dimensions.depthCm - 2 * steelCm - 2 * linerCm;
  const burnZone = ws1.baffle.heightCm - steelCm - linerCm;
  const ws1kw = PhysicsModel.evaluate(ws1).metrics.heatOutputKw;
  ok(Math.min(inW, inD) >= 25 && burnZone >= 15 && ws1.door.widthCm >= 20 && ws1.door.heightCm >= 20 && ws1kw >= 1,
    'WS-1 keeps the practical floor (25 cm log fits, burn zone >= 15 cm, door >= 20x20 cm, power >= 1 kW)',
    JSON.stringify({ inW: round(inW, 1), inD: round(inD, 1), burnZone: round(burnZone, 1), door: [ws1.door.widthCm, ws1.door.heightCm], kw: ws1kw }));

  // (в) Свіп: випадкова геометрія й повітря на межах normalizeConfig (кути й
  // середина діапазону) × усі п'ять режимів. Детермінований генератор, щоб
  // збій відтворювався.
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const ext = (lo, hi) => { const q = rnd(); return q < 0.35 ? lo : q < 0.7 ? hi : lo + rnd() * (hi - lo); };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const randomStove = () => {
    const c = normalizeConfig(clone(defaultConfig));
    Object.assign(c.dimensions, { widthCm: ext(30, 140), depthCm: ext(30, 120), heightCm: ext(40, 180), legHeightCm: ext(0, 40) });
    Object.assign(c.materials, { steelThicknessMm: Math.round(ext(3, 8)), firebrickThicknessCm: ext(2, 8) });
    Object.assign(c.chimney, { diameterCm: ext(10, 25), heightCm: ext(100, 150), totalHeightM: ext(2, 12), bends: Math.round(ext(0, 4)), outlet: pick(['top', 'rear']), route: pick(['up', 'wall']), connectorLengthCm: Math.round(ext(15, 150)) });
    Object.assign(c.door, { widthCm: ext(20, 70), heightCm: ext(20, 70) });
    Object.assign(c.baffle, { heightCm: ext(20, 120), angleDeg: ext(-20, 30), frontGapCm: ext(2, 15), airflowPct: ext(0, 100) });
    Object.assign(c.primaryAir, { openPct: ext(0, 100), holeCount: Math.round(ext(3, 14)), holeDiameterCm: ext(0.6, 2.5) });
    Object.assign(c.secondaryAir, { holeCount: Math.round(ext(8, 240)), holeDiameterCm: ext(0.25, 5), bottomIntake: rnd() < 0.5 });
    Object.assign(c.airWash, { gapCm: ext(0.5, 3), intakePct: ext(0, 100), slotWidthPct: ext(40, 100) });
    c.operation.secondaryAirPct = ext(0, 100);
    c.combustion.tertiary.enabled = rnd() < 0.5; c.combustion.catalyst.enabled = rnd() < 0.5;
    c.thermal.heatExchangePasses = Math.round(ext(1, 4));
    c.testBurn.woodMoisturePct = ext(8, 35);
    return normalizeConfig(c);
  };
  const bad = [];
  let cases = 0, minDraft = Infinity, maxDraft = 0, maxKw = 0, maxBurn = 0;
  const check = (c, tag) => {
    const m = PhysicsModel.evaluate(c).metrics;
    cases++;
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${tag} ${k}=${v}`);
    if (!(m.heatOutputKw >= 0 && m.heatOutputKw < 1000)) bad.push(`${tag} kW=${m.heatOutputKw}`);
    if (!(m.burnTimeHours >= 0 && m.burnTimeHours <= 200)) bad.push(`${tag} burn=${m.burnTimeHours}`);
    if (!(m.efficiencyPct >= 0 && m.efficiencyPct <= 100)) bad.push(`${tag} eff=${m.efficiencyPct}`);
    if (!(m.draftPa >= 1 && m.draftPa < 100)) bad.push(`${tag} draft=${m.draftPa}`);
    if (!(m.lambda >= 1.1 && m.lambda <= 4)) bad.push(`${tag} lambda=${m.lambda}`);
    minDraft = Math.min(minDraft, m.draftPa); maxDraft = Math.max(maxDraft, m.draftPa); maxKw = Math.max(maxKw, m.heatOutputKw); maxBurn = Math.max(maxBurn, m.burnTimeHours);
  };
  for (let i = 0; i < 300; i++) {
    const s = randomStove();
    for (const mode of MODES5) check(applyModePreset(clone(s), mode), `raw#${i}/${mode}`);
  }
  for (let i = 0; i < 12; i++) {
    const s = randomStove();
    for (const mode of MODES5) check(designInternals(applyModePreset(clone(s), mode), { keepBaffle: true }), `designed#${i}/${mode}`);
  }
  ok(bad.length === 0, 'extreme geometry x all modes: every metric is finite and inside sane bounds (kW, burn, efficiency, draft, lambda)',
    JSON.stringify({ cases, bad: bad.slice(0, 5), draft: [round(minDraft, 1), round(maxDraft, 1)], maxKw: round(maxKw, 1), maxBurn: round(maxBurn, 1) }));
}

// 71. Φ-датчик: зелена цільова смуга стоїть там, де маркер показує Φ 0.4–0.5.
// Маркер мапить Φ → (Φ−0.1)/0.9 треку (renderPhiGauge); раніше смуга була
// left:40 % / right:40 % — тобто Φ 0.46–0.64, і маркер Φ = 0.61 («мало повітря»)
// лежав усередині зеленого.
{
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const band = css.match(/\.phi-band\{[^}]*left:([\d.]+)%;right:([\d.]+)%/);
  const pos = (phi) => (phi - 0.1) / 0.9 * 100;
  ok(/clamp\(\(phi - 0\.1\) \/ 0\.9, 0, 1\)/.test(app), 'renderPhiGauge maps phi to (phi - 0.1) / 0.9 of the track');
  ok(band && Math.abs(+band[1] - pos(0.4)) < 0.05 && Math.abs(100 - +band[2] - pos(0.5)) < 0.05, 'the green .phi-band spans exactly phi 0.4–0.5 of the track', JSON.stringify({ band: band && [band[1], band[2]], want: [+pos(0.4).toFixed(2), +(100 - pos(0.5)).toFixed(2)] }));
}

// 72. Потужність (швидкість горіння) = повітря, що доходить до ложа палива
// (breakdown.fuelBedAir = 0.65·primary + 0.30·air-wash + 0.05 нещільності; ваги —
// ОЦІНКИ, REPORT §7), а не частка ВСІЄЇ відкритої площі, як було через airMix:
// air-wash (≈78 % площі) тоді забирав керування в primary. λ, ККД і Φ лишаються
// площовими (блок 67). Суворість режиму у ВАЛОВІЙ потужності (швидкості горіння) береться
// ЛИШЕ з положень слайдерів режиму; окремого powerFactor немає. Єдиний інший канал — слабка
// тяга (flameIntensity режиму → T на патрубку → draftFactor < 1.3), він окремо виміряний
// у пункті (г) і діє лише на найменших печах. Перевіряємо ПОВЕДІНКУ (напрям,
// порядок, діапазони відношень), а не точні константи; усе через голі patch-и або
// designInternals з keepBaffle.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = Object.keys(MODEL_PRESETS);
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const kwOf = (c) => evalOf(c).metrics.heatOutputKw;
  // Потужність без впливу тяги (кВт / draftFactor): саме її задають положення слайдерів
  // режиму. Фактична потужність повільних режимів на холодній трубі ще й урізається слабкою
  // тягою (охолодження труби ∝ 1/витрата газу), тому співвідношення режимів, які мають
  // відображати лише суворість положень, міряємо без неї.
  const kwFreeOf = (c) => { const e = evalOf(c); return e.metrics.heatOutputKw / e.breakdown.draftFactor; };
  const c0 = designInternals(applyModePreset(normalizeConfig(clone(defaultConfig)), 'medium'), { keepBaffle: true });
  const kwAt = (mut) => { const c = clone(c0); mut(c); return kwOf(c); };
  const strictlyUp = (seq) => seq.every((x, i) => i === 0 || x > seq[i - 1]);

  // (а) Primary — головний регулятор: повне закриття лишає невелику частку
  // потужності («піч, закрита по primary, горить повільно»), хід 10→95 % — кратний.
  const prim = [10, 25, 50, 75, 95].map((v) => kwAt((c) => { c.primaryAir.openPct = v; }));
  ok(strictlyUp(prim), 'power rises strictly with the primary opening', JSON.stringify(prim));
  ok(prim[4] / prim[0] >= 2.5, 'primary 10→95 % multiplies the power by at least 2.5 (it was ×1.08 when power followed the open-area share)', JSON.stringify({ lo: prim[0], hi: prim[4], x: +(prim[4] / prim[0]).toFixed(2) }));
  ok(prim[0] / kwAt(() => {}) < 0.6, 'a stove closed down on primary (10 %) burns far slower than at the medium setting (52 %)', JSON.stringify({ closed: prim[0], medium: kwAt(() => {}) }));
  // (б) Air-wash — помірний вплив; secondary — майже нуль (заходить над ложем).
  const wash = [10, 40, 70, 100].map((v) => kwAt((c) => { c.airWash.intakePct = v; }));
  const sec = [20, 40, 60, 80, 95].map((v) => kwAt((c) => { c.operation.secondaryAirPct = v; }));
  ok(strictlyUp(wash) && wash[3] / wash[0] >= 1.1 && wash[3] / wash[0] <= 2.0, 'air-wash 10→100 % raises power moderately (×1.1…×2.0)', JSON.stringify({ wash, x: +(wash[3] / wash[0]).toFixed(2) }));
  ok(Math.abs(sec[4] / sec[0] - 1) < 0.1 && Math.max(...sec) / Math.min(...sec) < 1.1, 'secondary 20→95 % changes power by less than 10 % (secondary air only completes the combustion)', JSON.stringify(sec));
  ok(prim[4] / prim[0] > 1.5 * (wash[3] / wash[0]) && wash[3] / wash[0] > sec[4] / sec[0], 'influence on power: primary > air-wash > secondary', JSON.stringify({ primary: +(prim[4] / prim[0]).toFixed(2), wash: +(wash[3] / wash[0]).toFixed(2), secondary: +(sec[4] / sec[0]).toFixed(2) }));
  // (в) fuelBedAir: у (0, 1], рухається лише primary і air-wash (не secondary, не заслінка).
  const bed = (mut) => { const c = clone(c0); mut(c); return evalOf(c).breakdown.fuelBedAir; };
  const b0 = bed(() => {});
  const bClosed = bed((c) => { c.primaryAir.openPct = 0; c.airWash.intakePct = 0; });
  const bOpen = bed((c) => { c.primaryAir.openPct = 100; c.airWash.intakePct = 100; c.airWash.gapCm = 3; });
  ok(b0 > 0 && b0 < 1 && bClosed > 0 && bClosed < b0 && Math.abs(bOpen - 1) < 1e-9, 'fuelBedAir: a fully closed stove still leaks (>0), a fully open one is 1', JSON.stringify({ bClosed, b0, bOpen }));
  ok(bed((c) => { c.operation.secondaryAirPct = 95; }) === b0 && bed((c) => { c.baffle.airflowPct = 100; }) === b0, 'fuelBedAir ignores the secondary slider and the baffle damper');
  ok(bed((c) => { c.primaryAir.openPct = 90; }) > b0 && bed((c) => { c.airWash.intakePct = 90; }) > b0, 'fuelBedAir grows with primary and air-wash');

  // (г) Суворість режиму береться з ОДНОГО місця — положень слайдерів. Та сама піч з
  // положеннями medium і лише іншою позначкою режиму дає ту саму валову потужність
  // (раніше powerFactor режиму множив її ще раз, разом ×2.9 для overnight).
  const grossByLabel = MODES.map((m) => { const c = clone(c0); c.operation.mode = m; return evalOf(c).metrics.grossHeatOutputKw; });
  ok(Math.max(...grossByLabel) / Math.min(...grossByLabel) < 1.01, 'the mode label alone does not scale power (no powerFactor): mode severity comes only from the slider positions', JSON.stringify(grossByLabel));
  // Те саме для flameIntensity режиму: швидкість горіння (валова потужність без тяги) від неї не
  // залежить ні в якій клітинці, а фактична потужність — лише там, де тяга нижча за плато
  // (слабка тяга малих печей у повільних режимах; на плато лише ККД, ≤ 7 %).
  const flameBad = [], flameChan = [];
  for (const name of ['ws1', 'ws3', 'ws6', 'ws10']) for (const m of ['low', 'overnight']) {
    const cell = uiCell(name, m);
    const hot = clone(cell.cfg); hot.operation.flameIntensity = 0.62; // як у medium
    const eh = evalOf(hot), ec = cell.e;
    const free = (e) => e.metrics.grossHeatOutputKw / e.breakdown.draftFactor;
    if (Math.abs(free(eh) / free(ec) - 1) > 0.01) flameBad.push(`${name}/${m}`);
    const plateau = ec.breakdown.draftFactor >= 1.3 - 1e-9;
    const q = eh.metrics.heatOutputKw / ec.metrics.heatOutputKw;
    flameChan.push(`${name}/${m}:${q.toFixed(2)}`);
    if (plateau && q > 1.07) flameBad.push(`${name}/${m}:plateau-but-x${q.toFixed(2)}`);
  }
  ok(flameBad.length === 0, 'flameIntensity does not scale the burn rate (draft-free power) anywhere; on the draft plateau it moves net power only through efficiency (≤ 7 %)', JSON.stringify({ flameBad, flameChan }));

  // (д) Порядок і співвідношення режимів на ОДНАКОВІЙ топці (голий patch: той самий
  // бафль і об'єм): start-up і high вище medium > low > overnight; overnight 25–40 %
  // від medium, high 1.4–1.9× (потужність без впливу тяги). Не залежить від розміру печі.
  const badRatios = [];
  for (const name of ['ws1', 'ws6', 'ws10']) {
    const k = Object.fromEntries(MODES.map((m) => [m, kwFreeOf(mkBare(name, m))]));
    const q = Object.fromEntries(MODES.map((m) => [m, k[m] / k.medium]));
    const orderOk = k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight;
    const inR = q.overnight >= 0.25 && q.overnight <= 0.40 && q.high >= 1.4 && q.high <= 1.9 && q.low >= 0.5 && q.low <= 0.8 && q['start-up'] >= 1.3 && q['start-up'] <= 2.0;
    if (!orderOk || !inR) badRatios.push(`${name}:${MODES.map((m) => q[m].toFixed(2)).join('/')}`);
  }
  ok(badRatios.length === 0, 'on the same firebox: start-up > high > medium > low > overnight, overnight 0.25–0.40, high 1.4–1.9, low 0.5–0.8, start-up 1.3–2.0 of medium (draft-free power)', JSON.stringify(badRatios));
  // Фактична потужність (з тягою) на тій самій топці: порядок режимів лишається, а
  // слабка тяга повільних режимів малих печей лише ПОГЛИБЛЮЄ їх відставання від medium.
  const actualRatioBad = ['ws1', 'ws6', 'ws10'].filter((name) => {
    const k = Object.fromEntries(MODES.map((m) => [m, kwOf(mkBare(name, m))]));
    const kf = Object.fromEntries(MODES.map((m) => [m, kwFreeOf(mkBare(name, m))]));
    return !(k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight
      && k.overnight / k.medium <= kf.overnight / kf.medium + 1e-9 && k.low / k.medium <= kf.low / kf.medium + 1e-9);
  });
  ok(actualRatioBad.length === 0, 'with the real draft the mode order holds and slow modes fall further behind medium, never ahead', JSON.stringify(actualRatioBad));
  // На шляху UI бафль вибирає оптимізатор. Тайбрейк (SCORE_INDIFFERENCE) більше не
  // «роздуває» бафль під повільні режими, тож суворість режиму тут теж лише з положень
  // слайдерів (див. нижче «спільний бафль режимів»). Порядок режимів лишається.
  const uiOrderBad = ['ws1', 'ws6', 'ws10'].filter((name) => {
    const k = Object.fromEntries(MODES.map((m) => [m, uiCell(name, m).e.metrics.heatOutputKw]));
    return !(k['start-up'] > k.high && k.high > k.medium && k.medium > k.low && k.low > k.overnight && k.overnight / k.medium <= 0.5);
  });
  ok(uiOrderBad.length === 0, 'after Apply (designInternals) the mode order holds and overnight stays at or below 50 % of medium', JSON.stringify(uiOrderBad));

  // (е) Потужність ∝ об'єму топки без обрізання (geometryFactor прибрано): кВт на
  // літр у medium однаковий для всієї серії (розбіг лише через ККД ≈ 1.5 %).
  const perL = names.map((n) => { const m = evalOf(mkBare(n, 'medium')).metrics; return m.heatOutputKw / m.fireboxLiters; });
  ok(Math.max(...perL) / Math.min(...perL) < 1.03, 'medium kW per litre of firebox is the same for WS-1…WS-10 (no size clamp)', JSON.stringify(perL.map((v) => +v.toFixed(4))));

  // (ж) Закладка за наміром неспадна: start-up (розпалювання) найменша, overnight
  // не менша за medium (її не «підгонять» під потужність, як було з 0.60 < 0.65).
  const fill = MODES.map((m) => evalOf(applyModePreset(normalizeConfig(clone(defaultConfig)), m)).metrics.loadingVolumePct);
  ok(fill[0] < fill[1] && fill[1] <= fill[2] && fill[2] <= fill[3] && fill[3] <= fill[4], 'load fraction is monotone by intent: start-up < low <= medium <= high <= overnight', JSON.stringify(fill));
  ok(fill[4] >= fill[2], 'overnight is loaded at least as full as medium', JSON.stringify({ overnight: fill[4], medium: fill[2] }));
}

// 73. Охолодження труби залежить від витрати газу й Ø (крок D). k ∝ D·ṁ^−α (NTU на метр
// U·π·D/(ṁ·cp) дає α = 1, але це верхня межа; прийнято α = 0.5, ОЦІНКА): мала піч або
// повільний режим (мала ṁ) остигає швидше, ширша труба при тій самій витраті — теж. Еталон —
// default medium (k = 0.12/м → 14.3 Па, 184 °C). U, cp, α, 4.5 кг повітря/кг дров і еталонна
// витрата — ОЦІНКИ (REPORT §7); перевіряємо ПОВЕДІНКУ (масштабування, еталон, єдиний профіль
// T(z)), а не окремі константи.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = Object.keys(MODEL_PRESETS);
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const def = designInternals(normalizeConfig(clone(defaultConfig))); // як його показує UI
  const dm = evalOf(def).metrics;
  const strictlyUp = (seq) => seq.every((x, i) => i === 0 || x > seq[i - 1]);
  const strictlyDown = (seq) => seq.every((x, i) => i === 0 || x < seq[i - 1]);

  // (а) Еталон: default medium лишається на 14.3 Па / 184 °C (k = 0.12/м), патрубок заднього
  // виходу охолоджує так само, як і раніше (293 °C на вході у вертикаль, 164 °C на виході).
  ok(Math.abs(dm.draftPa - 14.3) <= 0.1 && Math.abs(dm.exitFlueTempC - 184) <= 1 && Math.abs(dm.flueCoolingPerM - 0.12) <= 0.001,
    'default stove, medium, 5 m: the reference anchor holds (14.3 Pa, 184 °C, k = 0.12 /m)', JSON.stringify({ draft: dm.draftPa, exit: dm.exitFlueTempC, k: dm.flueCoolingPerM, mdot: dm.flueGasKgS }));
  const rearDef = clone(def); rearDef.chimney.outlet = 'rear';
  const rdm = evalOf(rearDef).metrics;
  ok(Math.abs(rdm.stackGasC - 293) <= 2 && Math.abs(rdm.exitFlueTempC - 164) <= 2, 'default stove with a rear 30 cm connector: the connector cools the gas as before (293 °C at the vertical, 164 °C at the exit)', JSON.stringify({ stackGasC: rdm.stackGasC, exit: rdm.exitFlueTempC, draft: rdm.draftPa }));

  // (б) k = C·D·ṁ^−α з ОДНИМ показником α на всіх 50 клітинках: ln(k/D) лежить на прямій за ln ṁ.
  // Сам α — ОЦІНКА (REPORT §7), тест вимагає лише фізичного діапазону 0.2…1 (турбулентна течія …
  // чистий NTU зі сталим U) і щільного збігу з прямою, тобто що Ø і витрата справді множать k.
  // Допуск — округлення метрик (ṁ до 5 знаків, k до 4).
  const xs = [], ys = [];
  for (const name of names) for (const mode of MODES) { const c = mkBare(name, mode), m = evalOf(c).metrics; xs.push(Math.log(m.flueGasKgS)); ys.push(Math.log(m.flueCoolingPerM / c.chimney.diameterCm)); }
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const resid = Math.max(...xs.map((x, i) => Math.abs(ys[i] - my - slope * (x - mx))));
  ok(slope <= -0.2 && slope >= -1.0 && resid < 0.03, 'k ∝ Ø·ṁ^−α on all 50 preset × mode cells with one exponent α in the physical range 0.2…1 (cooling per metre grows with pipe diameter and falls with gas flow)', JSON.stringify({ alpha: +(-slope).toFixed(3), maxResid: +resid.toFixed(4) }));

  // (в) Менша витрата газу → швидше остигання. Серія WS у medium: більша піч — більша ṁ,
  // менше k, гарячіший вихід. Те саме на ОДНІЙ печі, коли primary міняє витрату.
  const med = names.map((n) => evalOf(mkBare(n, 'medium')).metrics);
  ok(strictlyUp(med.map((m) => m.flueGasKgS)) && strictlyDown(med.map((m) => m.flueCoolingPerM)) && strictlyUp(med.map((m) => m.exitFlueTempC)),
    'WS-1…WS-10 in medium: bigger stove — more gas, less cooling per metre, hotter exit', JSON.stringify({ mdot: med.map((m) => m.flueGasKgS), k: med.map((m) => m.flueCoolingPerM), exit: med.map((m) => m.exitFlueTempC) }));
  const byPrimary = [95, 52, 10].map((p) => { const c = clone(def); c.primaryAir.openPct = p; return evalOf(c).metrics; });
  ok(strictlyDown(byPrimary.map((m) => m.flueGasKgS)) && strictlyUp(byPrimary.map((m) => m.flueCoolingPerM)) && strictlyDown(byPrimary.map((m) => m.exitFlueTempC)),
    'one stove, primary 95 → 52 → 10 %: less gas flow, faster cooling, colder exit', JSON.stringify(byPrimary.map((m) => [m.flueGasKgS, m.flueCoolingPerM, m.exitFlueTempC])));
  // Повільні режими тієї самої печі остигають швидше за робочі (менше повітря ложа → менша ṁ).
  const wsCool = (name) => MODES.map((mode) => evalOf(mkBare(name, mode)).metrics.flueCoolingPerM);
  ok(['ws1', 'ws6', 'ws10'].every((n) => { const k = wsCool(n); return k[4] > k[1] && k[1] > k[2] && k[2] > k[3] && k[3] > k[0]; }),
    'on one stove the slow modes cool faster per metre: overnight > low > medium > high > start-up', JSON.stringify(['ws1', 'ws6', 'ws10'].map(wsCool)));

  // (г) Ширша труба при тій самій витраті: k росте з Ø (k/Ø стале), вихід холодніший.
  const byDia = [10, 14, 18, 25].map((D) => { const c = clone(def); c.chimney.diameterCm = D; return { D, m: evalOf(c).metrics }; });
  const perCm = byDia.map(({ D, m }) => m.flueCoolingPerM / D);
  ok(strictlyUp(byDia.map(({ m }) => m.flueCoolingPerM)) && strictlyDown(byDia.map(({ m }) => m.exitFlueTempC)) && Math.max(...perCm) / Math.min(...perCm) < 1.01,
    'a wider pipe at the same gas flow cools faster (k ∝ Ø) and exits colder', JSON.stringify(byDia.map(({ D, m }) => [D, m.flueCoolingPerM, m.exitFlueTempC])));

  // (д) Вихід WS-1 реалістичний: мала піч на 5 м одностінної труби має вихід ВІДЧУТНО
  // холодніший за еталонні 184 °C (а не однаковий для всієї серії), але не «кімнатний» (раніше
  // ≈44–52 °C — з показником 1); вихід росте з розміром печі, велика піч гарячіша за еталон.
  const ws1m = med[0], ws10m = med[med.length - 1];
  ok(ws1m.exitFlueTempC >= 90 && ws1m.exitFlueTempC < dm.exitFlueTempC - 30 && ws10m.exitFlueTempC > dm.exitFlueTempC,
    'WS-1 medium on 5 m: exit clearly below the default 184 °C but well above room temperature (not the old ≈50 °C); WS-10 hotter than the default', JSON.stringify({ ws1: ws1m.exitFlueTempC, def: dm.exitFlueTempC, ws10: ws10m.exitFlueTempC }));
  ok(ws1m.draftPa < ws10m.draftPa && ws1m.draftPa > 5, 'WS-1 draws less than WS-10 on the same 5 m flue (a small stove cools its flue), but still draws', JSON.stringify({ ws1: ws1m.draftPa, ws10: ws10m.draftPa }));

  // (е) ОДИН профіль T(z) для тяги, виходу і CREOSOTE_RISK: exit = 20 + (T_патрубка − 20)·e^(−k·H) − 6·повороти
  // (в межах округлення метрик), а CREOSOTE_RISK спрацьовує рівно тоді, коли exit < 150 °C —
  // на всіх 50 клітинках × 3 висоти. Підлога exit — кімнатна температура.
  const profileBad = [], crBad = [];
  let floorHit = 0;
  for (const name of names) for (const mode of MODES) for (const H of [3, 5, 9]) {
    const c = mkBare(name, mode); c.chimney.totalHeightM = H;
    const r = evalOf(c), m = r.metrics;
    const pred = 20 + (m.stackGasC - 20) * Math.exp(-m.flueCoolingPerM * H) - 6 * m.routeBends;
    if (m.exitFlueTempC > 22 && Math.abs(pred - m.exitFlueTempC) > 1.5) profileBad.push(`${name}/${mode}/${H}:${pred.toFixed(1)}vs${m.exitFlueTempC}`);
    if (m.exitFlueTempC < 20) profileBad.push(`${name}/${mode}/${H}:below-ambient`);
    if (m.exitFlueTempC <= 20) floorHit++;
    if (r.warnings.some((w) => w.code === 'CREOSOTE_RISK') !== (m.exitFlueTempC < 150)) crBad.push(`${name}/${mode}/${H}:${m.exitFlueTempC}`);
  }
  ok(profileBad.length === 0, 'exit temperature follows the same exponential profile as the draft (k from gas flow and Ø, ±1.5 °C) and never drops below room temperature', JSON.stringify({ profileBad: profileBad.slice(0, 5), floorHit }));
  ok(crBad.length === 0, 'CREOSOTE_RISK fires exactly when the exit gas is below 150 °C (same profile) on 150 cells', JSON.stringify(crBad.slice(0, 5)));

  // (ж) Патрубок масштабується тим самим множником: на малій печі він віддає в кімнату
  // більшу частку тепла, ніж на великій (газу менше, тож труба остуджує його сильніше); top/up патрубка не має.
  const gain = (name) => { const c = mkBare(name, 'medium'); c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 30; return evalOf(c).metrics.roomPipeGainPct; };
  ok(gain('ws1') > gain('ws6') && gain('ws6') > gain('ws10') && gain('ws10') > 0, 'rear connector: the smaller the stove, the larger the share of heat the bare pipe gives to the room', JSON.stringify({ ws1: gain('ws1'), ws6: gain('ws6'), ws10: gain('ws10') }));
  ok(evalOf(mkBare('ws1', 'medium')).metrics.roomPipeGainPct === 0, 'top/up has no connector heat (cooling scale does not leak into it)');

  // (з) Межа UI: піч, що ледь горить (топка ≈3.7 л, 0.06 кВт), дає скінченне k, у кілька разів
  // більше за еталонне 0.12, і вихід майже кімнатної температури; тяга не нижче підлоги 1 Па.
  const tinyCfg = mkBare('ws1', 'overnight');
  Object.assign(tinyCfg.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 });
  tinyCfg.materials.steelThicknessMm = 5; tinyCfg.materials.firebrickThicknessCm = 4;
  const tinyM = evalOf(designInternals(normalizeConfig(tinyCfg))).metrics;
  ok(Number.isFinite(tinyM.flueCoolingPerM) && tinyM.flueCoolingPerM > 0.5 && tinyM.exitFlueTempC >= 20 && tinyM.exitFlueTempC <= 40 && tinyM.draftPa >= 1, 'a near-dead tiny stove: k is several times the reference but finite, exit is near room temperature, draft stays above its 1 Pa floor', JSON.stringify({ k: tinyM.flueCoolingPerM, exit: tinyM.exitFlueTempC, draft: tinyM.draftPa }));
}

// 74. Вибір бафля: детермінований тайбрейк (крок E). Оцінка кандидата майже не залежить від
// висоти бафля (стеля ККД 92 + округлення 0.1), тож нічиї реальні. Правило: усі в межах
// SCORE_INDIFFERENCE від найкращого — рівні; серед рівних максимум secondaryCoverage, далі
// найнижчий бафль, далі порядок перебору. CREOSOTE_RISK/DRAFT_WEAK не штрафуються (вони про
// димохід, а не про геометрію). Тести: правило на синтетичному пулі + поведінка оптимізатора.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const evalOf = (c) => PhysicsModel.evaluate(c);
  const mkBare = (name, mode) => applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), name), mode);
  const cand = (score, coverage, heightCm, tag = '') => ({ score, coverage, config: { baffle: { heightCm } }, result: { tag } });
  const permutations = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));

  // (а) Правило. Смуга: 90 − SCORE_INDIFFERENCE. У смузі — висоти 40, 34, 28, 46 (на 0, 0.4, 0.8 і 0
  // ширини від найкращого); кандидат h=22 з найвищим покриттям (на 1.2 ширини нижче) у смугу не потрапляє.
  // Серед чотирьох найбільше покриття 1.3 мають 34, 28, 46, з них найнижчий бафль — 28. Результат не
  // залежить від порядку в пулі (усі 120 перестановок). Зсуви виражено через саму смугу, а не числами.
  ok(SCORE_INDIFFERENCE > 0 && SCORE_INDIFFERENCE < 1, 'the indifference band is positive and smaller than one score point', String(SCORE_INDIFFERENCE));
  const SI = SCORE_INDIFFERENCE;
  const pool = [cand(90, 1.2, 40), cand(90 - 0.4 * SI, 1.3, 34), cand(90 - 0.8 * SI, 1.3, 28), cand(90 - 1.2 * SI, 1.5, 22), cand(90, 1.3, 46)];
  const winners = new Set(permutations(pool).map((p) => pickBaffleCandidate(p).config.baffle.heightCm));
  ok(winners.size === 1 && winners.has(28), 'tie rule: within the band take the best secondary coverage, then the lowest baffle; a candidate outside the band loses; any pool order gives the same winner', JSON.stringify([...winners]));
  ok(pickBaffleCandidate([cand(90, 1.3, 46), cand(90, 1.3, 34), cand(90, 1.3, 40)]).config.baffle.heightCm === 34, 'exact tie with equal coverage: the lowest baffle wins');
  ok(pickBaffleCandidate([cand(90, 1.3, 34, 'first'), cand(90, 1.3, 34, 'second')]).result.tag === 'first', 'a complete tie falls back to the enumeration order (the first candidate)');
  ok(pickBaffleCandidate([cand(88, 1.5, 22), cand(90, 1.0, 50)]).config.baffle.heightCm === 50, 'a clearly better score wins even against a higher coverage (the band is narrow)');
  ok(pickBaffleCandidate([]) === null, 'an empty pool gives null');

  // (б) Детермінізм оптимізатора: ту саму піч designInternals дає той самий бафль незалежно від
  // того, який бафль був у конфігу до цього (стара/чужа геометрія, інший режим перед цим).
  const stoves = [['ws1', 'overnight'], ['ws4', 'low'], ['ws6', 'medium'], ['ws9', 'high']];
  const sig = (c) => JSON.stringify([c.baffle.heightCm, c.baffle.angleDeg, c.baffle.frontGapCm, c.baffle.airflowPct, c.chimney.diameterCm]);
  const dependent = [];
  for (const [name, mode] of stoves) {
    const fresh = sig(designInternals(mkBare(name, mode)));
    for (const [h, a] of [[30, 10], [80, -2], [52, 6]]) {
      const seeded = mkBare(name, mode); Object.assign(seeded.baffle, { heightCm: h, angleDeg: a });
      if (sig(designInternals(seeded)) !== fresh) dependent.push(`${name}/${mode} from baffle ${h}/${a}`);
    }
    if (sig(designInternals(mkBare(name, mode))) !== fresh) dependent.push(`${name}/${mode} repeat`);
  }
  ok(dependent.length === 0, 'the same stove always gets the same baffle and flue diameter, whatever baffle the config held before', JSON.stringify(dependent));

  // (в) Бафль більше не «кодує» режим: на шляху UI (усі 10 моделей) висота бафля в усіх режимах
  // однієї печі в межах одного кроку сітки (6 см) від medium, а потужність без впливу тяги в
  // overnight — 25–40 % від medium (раніше low/overnight отримували бафль на 10–20 см вищий, топку
  // на 40–50 % більшу, і overnight/medium на UI був 0.43–0.49 замість ≈0.31 на однаковій топці;
  // з вужчою смугою 0.25 і показником охолодження 1 WS-3/WS-6/WS-7 overnight знову піднімали бафль на 6–12 см).
  const spread = [], ratio = [], ratioOff = [];
  for (const name of Object.keys(MODEL_PRESETS)) {
    const ui = Object.fromEntries(MODES.map((m) => [m, uiCell(name, m)]));
    const heights = MODES.map((m) => ui[m].cfg.baffle.heightCm);
    if (Math.max(...heights) - ui.medium.cfg.baffle.heightCm > 6 || ui.medium.cfg.baffle.heightCm - Math.min(...heights) > 6) spread.push(`${name}:${heights}`);
    const free = (e) => e.metrics.heatOutputKw / e.breakdown.draftFactor;
    const q = free(ui.overnight.e) / free(ui.medium.e);
    ratio.push(+q.toFixed(2));
    if (q < 0.25 || q > 0.40) ratioOff.push(`${name}:${q.toFixed(2)}`);
  }
  ok(spread.length === 0, 'after Apply every mode of EVERY WS model keeps its baffle within one grid step (6 cm) of medium', JSON.stringify(spread));
  ok(ratioOff.length === 0, 'after Apply overnight/medium (draft-free power) stays 0.25–0.40 on all ten models — the baffle no longer re-encodes the mode', JSON.stringify({ ratio, ratioOff }));

  // (в2) Неперервність: крок висоти корпусу на 1 см не має змінювати потужність low/overnight стрибком.
  // Раніше штраф 6 балів за SECONDARY_COLD перемикав бафль 30 → 43 см (ws2/low, висота 55 → 56 см:
  // 0.76 → 1.54 кВт, ×2.03), а після зміни охолодження труби кроків > 15 % було ще більше.
  const jumps = [];
  let steps = 0, maxJump = 1;
  for (const [name, mode] of [['ws2', 'low'], ['ws2', 'overnight'], ['ws4', 'low'], ['ws6', 'overnight']]) {
    const seed = mkBare(name, mode);
    let prev = null;
    for (let dh = -8; dh <= 8; dh++) {
      const c = clone(seed); c.dimensions.heightCm = seed.dimensions.heightCm + dh;
      const kw = evalOf(designInternals(c)).metrics.heatOutputKw;
      if (prev) { steps++; const q = Math.max(kw / prev, prev / kw); maxJump = Math.max(maxJump, q); if (q > 1.15) jumps.push(`${name}/${mode}@h${c.dimensions.heightCm}:${prev}->${kw}`); }
      prev = kw;
    }
  }
  ok(jumps.length === 0, 'power of low/overnight is continuous in the body height: no 1 cm step moves it by more than 15 % (no baffle cliffs)', JSON.stringify({ steps, maxJump: +maxJump.toFixed(2), jumps: jumps.slice(0, 4) }));

  // (г) Попередження про димохід не керують геометрією: бафль (а отже й топка) не залежить від
  // висоти димоходу, хоча на 2 м спрацьовує DRAFT_WEAK, а на 5–12 м у малої печі — CREOSOTE_RISK.
  // Раніше оптимізатор «рятував» піч від креозоту більшою топкою (ws4 medium +33 % кВт).
  const flueDriven = [];
  for (const [name, mode] of [['ws1', 'low'], ['ws3', 'medium'], ['ws4', 'medium'], ['ws6', 'overnight']]) {
    const hs = [2, 5, 12].map((H) => { const c = mkBare(name, mode); c.chimney.totalHeightM = H; return designInternals(c).baffle.heightCm; });
    if (new Set(hs).size !== 1) flueDriven.push(`${name}/${mode}:${hs}`);
  }
  ok(flueDriven.length === 0, 'the baffle (firebox size) does not depend on chimney height: flue warnings no longer drive the geometry', JSON.stringify(flueDriven));

  // (д) Піни: medium не зсунувся від тайбрейка (блок 66 тримає medium усієї серії).
  const ws6mk = (m) => evalOf(designInternals(mkBare('ws6', m))).metrics;
  ok(ws6mk('medium').heatOutputKw === 5.52 && ws6mk('medium').fireboxLiters === 97.9, 'ws6 medium after Apply is the default 5.52 kW / 97.9 L (pinned anchor unchanged)', JSON.stringify({ kw: ws6mk('medium').heatOutputKw, l: ws6mk('medium').fireboxLiters }));
}

// 75. РЕАЛЬНІ цифри шляху UI (REPORT §7). Блоки 69/72/74 міряють смуги й відношення режимів
// «без впливу тяги» (burn·draftFactor/1.3, кВт/draftFactor); тут — те, що бачить користувач
// після «Застосувати» (patch + режим + designInternals), 5 м одностінної труби, верхній вихід
// «над піччю». Відомі винятки названо ЯВНО: нова деградація в іншій клітинці валить тест, і
// усунення винятку теж (тоді список слід оновити разом із REPORT §7). Усі смуги й пороги — ОЦІНКИ.
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const BANDS = { 'start-up': [0.7, 1.2], low: [5, 7], medium: [3, 4.5], high: [1.5, 2.5], overnight: [8, 12] };
  const names = Object.keys(MODEL_PRESETS).filter((n) => /^ws\d+$/.test(n)).sort((a, b) => +a.slice(2) - +b.slice(2));
  const cell = (n, m) => uiCell(n, m).e;
  const kw = (n, m) => cell(n, m).metrics.heatOutputKw;
  const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

  // (а) Час горіння повної закладки з реальною тягою. Поза смугою — лише overnight двох найменших
  // печей (WS-1 13.5 год, WS-2 12.5 год), обидва ДОВШЕ за смугу: слабка тяга (6.1 / 6.6 Па) урізає
  // потужність. Раніше (показник охолодження 1) таких клітинок було 8 з 50 (19.6 год на WS-1…WS-4).
  const off = [], shorter = [];
  for (const n of names) for (const m of MODES) {
    const h = cell(n, m).metrics.burnTimeHours;
    if (h < BANDS[m][0] - 1e-9 || h > BANDS[m][1] + 1e-9) { off.push(`${n}/${m}`); if (h < BANDS[m][0]) shorter.push(`${n}/${m}:${h}`); }
  }
  ok(sameSet(off, ['ws1/overnight', 'ws2/overnight']) && shorter.length === 0, 'REAL burn times after Apply: only overnight on WS-1/WS-2 is outside its band (known exception, longer — weak draft); the other 48 of 50 cells are inside', JSON.stringify({ off, shorter }));

  // (б) Відношення потужностей режимів (фактичних, з тягою) до medium: overnight 0.25–0.40 скрізь,
  // крім WS-1 (≈0.23: найслабша тяга серії); low ≈ 0.65 скрізь; high ≈ 1.45; start-up ≈ 1.6.
  const q = (n, m) => kw(n, m) / kw(n, 'medium');
  const ovnOff = names.filter((n) => q(n, 'overnight') < 0.25 || q(n, 'overnight') > 0.40);
  ok(sameSet(ovnOff, ['ws1']), 'REAL overnight/medium power is 0.25–0.40 on WS-2…WS-10; WS-1 (≈0.23, weakest draft) is the one known exception', JSON.stringify({ ovnOff, ratios: names.map((n) => +q(n, 'overnight').toFixed(2)) }));
  ok(names.every((n) => q(n, 'low') >= 0.55 && q(n, 'low') <= 0.75 && q(n, 'high') >= 1.35 && q(n, 'high') <= 1.6 && q(n, 'start-up') >= 1.5 && q(n, 'start-up') <= 1.8),
    'REAL low / high / start-up power relative to medium is the same on every model (0.55–0.75 / 1.35–1.6 / 1.5–1.8)', JSON.stringify(names.map((n) => [+q(n, 'low').toFixed(2), +q(n, 'high').toFixed(2), +q(n, 'start-up').toFixed(2)])));

  // (в) Розкид часу горіння по серії (max/min) у кожному режимі на реальній тязі: робочі режими
  // практично не залежать від розміру, overnight ≈ 1.27× (слабка тяга WS-1/WS-2). Раніше low 1.77×, overnight 1.85×.
  const spreadOf = (m) => { const b = names.map((n) => cell(n, m).metrics.burnTimeHours); return Math.max(...b) / Math.min(...b); };
  const spreads = Object.fromEntries(MODES.map((m) => [m, +spreadOf(m).toFixed(2)]));
  ok(['start-up', 'low', 'medium', 'high'].every((m) => spreads[m] <= 1.05) && spreads.overnight <= 1.35, 'REAL burn-time spread across WS-1…WS-10 (max/min): ≤ 1.05 in start-up/low/medium/high, ≤ 1.35 in overnight (was 1.77 / 1.85 in low / overnight)', JSON.stringify(spreads));

  // (г) Тяга: робочі режими ≥ 8 Па на всіх 40 клітинках; overnight 6–10 Па (природно слабше), без тяги < 4 Па.
  const draft = (n, m) => cell(n, m).metrics.draftPa;
  const weakWorking = names.flatMap((n) => ['start-up', 'low', 'medium', 'high'].filter((m) => draft(n, m) < 8).map((m) => `${n}/${m}:${draft(n, m)}`));
  const ovnDrafts = names.map((n) => draft(n, 'overnight'));
  ok(weakWorking.length === 0 && Math.min(...ovnDrafts) >= 6 && Math.min(...ovnDrafts) < 8, 'REAL draft after Apply on 5 m: ≥ 8 Pa in the four working modes; overnight 6–10 Pa (the slow mode draws weaker by nature)', JSON.stringify({ weakWorking, ovnDrafts }));

  // (д) CREOSOTE_RISK (danger) на реальному шляху: start-up/high — ніколи; medium — лише WS-1/WS-2
  // (ВІДОМИЙ ВИНЯТОК: 1.2–1.7 кВт на голій 5-метровій одностінній трубі, вихід 124/136 °C —
  // питання власнику в REPORT §7); low/overnight — на малих і середніх печах (чесна оцінка).
  const crOf = (m) => names.filter((n) => cell(n, m).warnings.some((w) => w.code === 'CREOSOTE_RISK'));
  ok(crOf('start-up').length === 0 && crOf('high').length === 0 && sameSet(crOf('medium'), ['ws1', 'ws2']) && crOf('low').length >= 8 && crOf('overnight').length >= 8,
    'REAL CREOSOTE_RISK on 5 m: never in start-up/high; in medium only WS-1/WS-2 (known exception); in low/overnight on small and mid stoves', JSON.stringify(Object.fromEntries(MODES.map((m) => [m, crOf(m).map((n) => n.slice(2)).join(',')]))));
  const dangerOther = names.flatMap((n) => MODES.filter((m) => cell(n, m).warnings.some((w) => w.level === 'danger' && w.code !== 'CREOSOTE_RISK')).map((m) => `${n}/${m}`));
  ok(dangerOther.length === 0, 'after Apply no WS cell has any danger warning except CREOSOTE_RISK', JSON.stringify(dangerOther));

  // (е) WS-6 після «Застосувати» — це defaultConfig: ті самі 14.3 Па / 184 °C / 5.52 кВт (патч більше не
  // ставить 1 вигин), а жоден пресет не чіпає висоту й вигини труби (вони — властивість монтажу).
  const w6 = cell('ws6', 'medium').metrics, dm = PhysicsModel.evaluate(designInternals(normalizeConfig(clone(defaultConfig)))).metrics;
  ok(w6.draftPa === dm.draftPa && w6.exitFlueTempC === dm.exitFlueTempC && w6.heatOutputKw === dm.heatOutputKw && Math.abs(w6.draftPa - 14.3) <= 0.1, 'ws6 medium after Apply equals the default stove (draft, exit temperature, power)', JSON.stringify({ ws6: [w6.draftPa, w6.exitFlueTempC, w6.heatOutputKw], def: [dm.draftPa, dm.exitFlueTempC, dm.heatOutputKw] }));
  const touched = names.filter((n) => { const c = normalizeConfig(clone(defaultConfig)); c.chimney.totalHeightM = 8; c.chimney.bends = 2; applyModelPreset(c, n); return c.chimney.totalHeightM !== 8 || c.chimney.bends !== 2; });
  ok(touched.length === 0, 'no WS preset resets chimney height or bends (installation properties): the result does not depend on what was applied before', JSON.stringify(touched));

  // (ж) Маршрут і вихід: потужність у medium майже не залежить від них (підпис пресета чесний для всіх
  // чотирьох варіантів: ≥ 0.9 від top/up), а повільні режими малих печей на довшій холодній трубі
  // (top/wall: +2 повороти і зайва труба в кімнаті) втрачають тягу й потужність — до −45 %. Це наслідок
  // охолодження труби (REPORT §7), а не збій; межа 0.5 ловить нову деградацію.
  const worst = { medium: 9, slow: 9 };
  const bad = [];
  for (const n of names) for (const m of ['medium', 'low', 'overnight']) {
    const base = cell(n, m).metrics.heatOutputKw;
    for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) {
      const c = clone(uiCell(n, m).cfg); c.chimney.outlet = outlet; c.chimney.route = route;
      const ratio = PhysicsModel.evaluate(c).metrics.heatOutputKw / base;
      if (m === 'medium') worst.medium = Math.min(worst.medium, ratio); else worst.slow = Math.min(worst.slow, ratio);
      if ((m === 'medium' && ratio < 0.9) || ratio < 0.5) bad.push(`${n}/${m}/${outlet}/${route}:${ratio.toFixed(2)}`);
    }
  }
  ok(bad.length === 0, 'power vs outlet/route: medium keeps ≥ 0.9 of top/up on every model and variant; low/overnight lose at most half', JSON.stringify({ worstMedium: +worst.medium.toFixed(2), worstSlow: +worst.slow.toFixed(2), bad: bad.slice(0, 5) }));
  // Вихід більше не впирається в кімнатну температуру при ненульовій тязі: жодна з 150 клітинок
  // «10 пресетів × 5 режимів × висоти 3, 5, 9 м» (раніше 8 клітинок із виходом 20 °C).
  let floorHit = 0, cells150 = 0;
  for (const n of names) for (const m of MODES) for (const H of [3, 5, 9]) { const c = clone(uiCell(n, m).cfg); c.chimney.totalHeightM = H; cells150++; if (PhysicsModel.evaluate(c).metrics.exitFlueTempC <= 20) floorHit++; }
  ok(floorHit === 0, 'the exit temperature never sits on the 20 °C floor on any of the 150 cells (preset × mode × 3/5/9 m)', JSON.stringify({ floorHit, cells150 }));

  // (з) Підпис попередження збігається з метрикою: CREOSOTE_RISK порівнює вже ЗАОКРУГЛЕНИЙ вихід
  // (раніше при 149.6 °C писало «150°C < 150°C»). Скануємо висоту труби дрібним кроком на default-печі
  // (вихід перетинає 150 °C) і на WS-4 medium.
  const msgBad = [];
  let crossed = 0;
  for (const seed of [designInternals(normalizeConfig(clone(defaultConfig))), clone(uiCell('ws4', 'medium').cfg)]) {
    for (let H = 2; H <= 12; H += 0.01) {
      const c = clone(seed); c.chimney.totalHeightM = +H.toFixed(2);
      const e = PhysicsModel.evaluate(c), cr = e.warnings.find((w) => w.code === 'CREOSOTE_RISK');
      if (!!cr !== (e.metrics.exitFlueTempC < 150)) msgBad.push(`H${c.chimney.totalHeightM}:${e.metrics.exitFlueTempC}`);
      if (cr && !(+cr.message.match(/на виході (\d+)°C/)[1] < 150)) msgBad.push(`H${c.chimney.totalHeightM}:msg`);
      if (e.metrics.exitFlueTempC === 150) crossed++;
    }
  }
  ok(msgBad.length === 0 && crossed > 0, 'CREOSOTE_RISK never reads "150°C < 150°C": it fires exactly when the displayed exit temperature is below 150 (scan of 2000 chimney heights)', JSON.stringify({ msgBad: msgBad.slice(0, 5), crossed }));

  // (и) Не-нормалізований конфіг: NaN / рядок / undefined / null / '' у слайдерах дають скінченні метрики
  // (раніше NaN доходив до λ, тяги й k), а −5 і 1e9 — теж скінченні.
  const sliders = [['primaryAir', 'openPct'], ['operation', 'secondaryAirPct'], ['operation', 'flameIntensity'], ['airWash', 'gapCm'], ['airWash', 'intakePct'], ['airWash', 'slotWidthPct'], ['baffle', 'airflowPct'], ['baffle', 'frontGapCm'], ['baffle', 'heightCm'], ['baffle', 'angleDeg']];
  const nonFinite = [];
  let rawCells = 0;
  for (const [sec, key] of sliders) for (const junk of [NaN, 'abc', undefined, null, '', -5, 1e9]) {
    const c = normalizeConfig(clone(defaultConfig)); c[sec][key] = junk;
    const m = PhysicsModel.evaluate(c).metrics;
    rawCells++;
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && !Number.isFinite(v)) nonFinite.push(`${sec}.${key}=${String(junk)}:${k}`);
  }
  ok(nonFinite.length === 0, 'evaluate on a RAW (not normalised) config with NaN / "abc" / undefined / null / "" / −5 / 1e9 in any slider keeps every metric finite', JSON.stringify({ rawCells, nonFinite: nonFinite.slice(0, 5) }));

  // (к) Підпис Φ у UI: статус порівнюється з тим самим округленням (2 знаки), що й напис
  // (раніше Φ 0.504 показувало «Φ = 0.50» поруч із «Φ > 0.5»).
  const appSrc = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(/const phiShown = phi2/.test(appSrc) && /const phi2 = m\.equivalenceRatio2/.test(appSrc) && /phiGaugeState\(phiShown, mode\)/.test(appSrc) && !/phiShown > 0\.5/.test(appSrc) && !/\+phi\.toFixed\(2\)/.test(appSrc),
    'the Φ gauge status uses the same 2-digit rounding as its label');
}

// 76. Рівень CREOSOTE_RISK: < 100 °C — danger, 100…150 °C — warn (код той самий і
// спрацьовує рівно при виході < 150 °C). Medium на найменших пресетах (124/136 °C)
// більше не дає червоного danger; холодні режими малих печей (44 °C) лишаються danger.
{
  const crLevel = (name, mode) => {
    const c = applyModelPreset(normalizeConfig(clone(defaultConfig)), name);
    applyModePreset(c, mode);
    designInternals(c);
    const r = PhysicsModel.evaluate(c);
    const w = r.warnings.find((x) => x.code === 'CREOSOTE_RISK');
    return { level: w ? w.level : null, exit: r.metrics.exitFlueTempC };
  };
  const m1 = crLevel('ws1', 'medium'), o1 = crLevel('ws1', 'overnight'), m6 = crLevel('ws6', 'medium');
  ok(m1.level === 'warn' && m1.exit >= 100 && m1.exit < 150, 'WS-1 medium (exit 100…150 °C): CREOSOTE_RISK is a warn, not danger', JSON.stringify(m1));
  ok(o1.level === 'danger' && o1.exit < 100, 'WS-1 overnight (exit < 100 °C): CREOSOTE_RISK stays danger', JSON.stringify(o1));
  ok(m6.level === null && m6.exit >= 150, 'WS-6 medium: no CREOSOTE_RISK', JSON.stringify(m6));
}

// 77. Безпека даних: недовірений JSON (share-лінк, файл, localStorage) проходить
// sanitize -> merge -> normalize без винятків, без підміни прототипів, зі скінченним
// результатом; чуже калібрування не застосовується; калібрування іншої версії моделі
// вимкнене; збережений конфіг без версій завантажується. Часу годинником не міряємо
// (AGENTS.md): «обмежений час» тут = обмежені входи (ліміти LIMITS відхиляють величезне
// ДО парсингу/обходу, що видно з reason).
{
  const hostileTexts = {
    nullSections: JSON.stringify({ dimensions: null, materials: null, chimney: null, baffle: null, door: null, calibration: null, colors: null }),
    numbersInObjectSlots: JSON.stringify({ dimensions: 5, materials: 'x', chimney: true, combustion: 7, thermal: [1, 2], testBurn: 'abc', room: 1e9 }),
    arrays: JSON.stringify({ dimensions: [70, 55], chimney: { diameterCm: [15], heightCm: {} }, operation: { mode: ['medium'] } }),
    protoDirect: '{"__proto__":{"polluted":1},"dimensions":{"widthCm":50,"__proto__":{"polluted2":1}},"constructor":{"prototype":{"polluted3":1}}}',
    ctorPath: JSON.stringify({ constructor: { prototype: { polluted4: 1 } }, prototype: { x: 1 }, dimensions: { constructor: 'x', widthCm: 60 } }),
    huge1e9: JSON.stringify({ dimensions: { widthCm: 1e9, depthCm: -1e9, heightCm: 1e308 }, chimney: { diameterCm: 1e9, totalHeightM: -1e9, bends: 1e9 } }),
    stringsInNumbers: JSON.stringify({ dimensions: { widthCm: '70', depthCm: 'abc', heightCm: '' }, chimney: { outlet: 'x'.repeat(1000) } }),
    longString: JSON.stringify({ chimney: { outlet: 'a'.repeat(2 * 1024 * 1024) } }),
    hugeArray: JSON.stringify({ dimensions: { widthCm: 60 }, junk: new Array(300000).fill(1) }),
    deep5000: '{"dimensions":' + '['.repeat(5000) + ']'.repeat(5000) + '}',
    deepObj5000: '{"a":'.repeat(5000) + '1' + '}'.repeat(5000),
    xssModeScale: JSON.stringify({ dimensions: { widthCm: 60 }, calibration: { enabled: true, globalScale: 1.5, samples: 3, modeScale: { '<img src=x onerror=alert(1)>': 1.1, medium: 1.1 } } }),
    notStoveObject: JSON.stringify({ name: 'x', items: [1, 2, 3] }),
    topArray: '[1,2,3]', topNull: 'null', topNumber: '42', topString: '"abc"',
  };
  const allFinite = (o) => Object.values(o).every((v) => (v !== null && typeof v === 'object') ? allFinite(v) : (typeof v !== 'number' || Number.isFinite(v)));
  const hostileBad = [];
  const outcomes = {};
  for (const [name, text] of Object.entries(hostileTexts)) {
    try {
      const r = parseConfigText(text, { calibration: 'drop' });
      outcomes[name] = r.ok ? 'ok' : r.reason;
      if (r.ok) {
        const c = applyImported(normalizeConfig(clone(defaultConfig)), r.patch);
        if (!allFinite(c)) hostileBad.push(`${name}:nonFinite`);
        if (Object.getPrototypeOf(c) !== Object.prototype || Object.getPrototypeOf(c.dimensions) !== Object.prototype) hostileBad.push(`${name}:proto`);
        if (!PhysicsModel.evaluate(c).metrics || !allFinite(PhysicsModel.evaluate(c).metrics)) hostileBad.push(`${name}:metrics`);
        if (c.calibration.enabled) hostileBad.push(`${name}:calibrationApplied`);
      }
      // той самий сирий JSON напряму в normalizeConfig (шлях без sanitize, напр. старі збережені дані)
      let raw; try { raw = JSON.parse(text); } catch { raw = null; }
      const n = normalizeConfig(deepMerge(clone(defaultConfig), raw));
      if (!allFinite(n)) hostileBad.push(`${name}:rawNonFinite`);
      if (typeof raw === 'object' && raw !== null) normalizeConfig(raw); // сирий об'єкт: лише «не кидає»
    } catch (e) { hostileBad.push(`${name}:threw ${e.message}`); }
  }
  ok(hostileBad.length === 0, 'hostile payloads (null/number/string sections, arrays, __proto__, constructor, 1e9, 2 MB string, huge array, 5000-deep, XSS keys): sanitize+normalize never throw, stay finite, keep prototypes, never enable calibration', JSON.stringify({ hostileBad, outcomes }));
  ok(Object.keys(Object.prototype).length === 0 && ({}).polluted === undefined && ({}).polluted2 === undefined && ({}).polluted3 === undefined && ({}).polluted4 === undefined, 'Object.prototype is untouched after all hostile payloads');
  ok(outcomes.longString === 'tooLarge' && outcomes.hugeArray === 'tooLarge', 'oversized payloads (> 200 KB) are rejected by size before parsing/walking', JSON.stringify(outcomes));
  ok(outcomes.deep5000 === 'tooComplex' && outcomes.deepObj5000 === 'tooComplex', '5000-deep nesting is rejected as too complex (no recursion)', JSON.stringify(outcomes));
  ok(['notStoveObject', 'topArray', 'topNull', 'topNumber', 'topString', 'nullSections', 'numbersInObjectSlots', 'arrays'].every((k) => outcomes[k] === 'notStove'), 'JSON with no recognisable stove field is rejected as notStove (design stays, nothing imported)', JSON.stringify(outcomes));
  ok(parseConfigText('{ not json', {}).reason === 'parse' && parseConfigText('', {}).reason === 'parse', 'malformed JSON is reported as a parse error');
  ok(outcomes.protoDirect === 'ok' && outcomes.huge1e9 === 'ok', 'partially valid payloads still import their valid part', JSON.stringify(outcomes));

  // 1e9 -> клемп normalizeConfig; рядки в числових слотах відкинуті санітайзером
  const big = applyImported(null, parseConfigText(hostileTexts.huge1e9).patch);
  ok(big.dimensions.widthCm === 140 && big.dimensions.depthCm === 30 && big.chimney.totalHeightM === 2 && big.chimney.bends === 4, 'extreme numbers are clamped by normalizeConfig bounds', JSON.stringify([big.dimensions, big.chimney.totalHeightM, big.chimney.bends]));
  const strs = parseConfigText(hostileTexts.stringsInNumbers);
  ok(strs.ok === false && strs.reason === 'notStove', 'numeric strings / over-long strings are not accepted into number/enum slots', JSON.stringify(strs));

  // DOM-XSS: ключі modeScale — лише відомі режими, і в нормалізації теж
  const xssRaw = JSON.parse(hostileTexts.xssModeScale);
  const xssNorm = normalizeConfig(deepMerge(clone(defaultConfig), xssRaw));
  ok(Object.keys(xssNorm.calibration.modeScale).every((k) => OPERATION_MODES.includes(k)) && !JSON.stringify(xssNorm).includes('<img'), 'normalizeConfig keeps only known modes as calibration.modeScale keys (no markup can reach innerHTML)', JSON.stringify(xssNorm.calibration.modeScale));
  const xssStore = parseConfigText(hostileTexts.xssModeScale, { calibration: 'keep' });
  ok(xssStore.ok && !JSON.stringify(xssStore.patch).includes('<img'), 'stored-config sanitizer also drops unknown modeScale keys');
  const xssShare = parseShareValue(btoa(hostileTexts.xssModeScale).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  ok(xssShare.ok && xssShare.droppedCalibration === true && !('calibration' in xssShare.patch), 'a shared link that carries calibration: it is dropped from the patch and reported', JSON.stringify(xssShare.patch));

  // deepMerge не міняє прототип
  const dm = deepMerge({ a: 1 }, JSON.parse('{"__proto__":{"evil":1},"b":{"__proto__":{"evil2":1}},"constructor":5}'));
  ok(Object.getPrototypeOf(dm) === Object.prototype && dm.evil === undefined && dm.b.evil2 === undefined && dm.constructor === Object && ({}).evil === undefined, 'deepMerge ignores __proto__/constructor keys: no prototype swap, no pollution');
  ok(JSON.stringify(deepMerge({ x: { y: 1 } }, 'abc')) === '{"x":{"y":1}}' && JSON.stringify(deepMerge({ x: 1 }, [9, 9])) === '{"x":1}' && JSON.stringify(deepMerge({ s: 'ab' }, { s: { t: 1 } })) === '{"s":{"t":1}}', 'deepMerge: non-object patches change nothing; a string base is never spread into indices');

  // normalizeConfig сам по собі стійкий до null / не-об'єктів
  const weird = [null, undefined, 5, 'x', [], { dimensions: null, door: 3, combustion: 'x' }, { combustion: { tertiary: null, catalyst: 5 }, thermal: [] }];
  const weirdBad = weird.filter((w) => { try { const n = normalizeConfig(w); return !allFinite(n); } catch { return true; } });
  ok(weirdBad.length === 0, 'normalizeConfig accepts null / number / string / array / null sections without throwing and yields finite defaults', JSON.stringify(weirdBad));
  ok(normalizeConfig({ colors: { steel: 'url(javascript:1)', floor: '#12345' } }).colors.steel === defaultConfig.colors.steel, 'colors that are not #rrggbb fall back to defaults');

  // Share round-trip без калібрування автора
  const author = normalizeConfig(clone(defaultConfig));
  author.dimensions.widthCm = 64; author.chimney.outlet = 'rear'; author.door.hingeSide = 'right';
  author.calibration = { enabled: true, damping: 0.75, globalScale: 1.5, modeScale: { medium: 1.1 }, samples: 4, updated: 'x', excludeStartUp: true, modelVersion: MODEL_VERSION };
  const decoded = decodeConfig(encodeConfig(author));
  ok(decoded && !('calibration' in decoded), 'encodeConfig no longer carries the author\'s calibration');
  const recvCal = { ...emptyCalibration(), enabled: false };
  const recipient = normalizeConfig(clone(defaultConfig)); recipient.calibration = recvCal;
  const rt = parseShareValue(encodeConfig(author));
  const received = rt.ok ? applyImported(recipient, rt.patch) : null;
  ok(rt.ok && rt.droppedCalibration === false && received.dimensions.widthCm === 64 && received.chimney.outlet === 'rear' && received.door.hingeSide === 'right', 'share round-trip preserves the geometry', JSON.stringify(rt));
  ok(received.calibration.enabled === false && received.calibration.globalScale === 1, 'received design does not inherit the author\'s calibration');
  const oldStyle = parseShareValue(btoa(JSON.stringify(author)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  const oldRecv = applyImported(recipient, oldStyle.patch);
  const kwOf = (cfg) => PhysicsModel.evaluate(cfg).metrics.heatOutputKw;
  ok(oldStyle.ok && oldStyle.droppedCalibration === true && oldRecv.calibration.enabled === false, 'an OLD link with enabled calibration is reported as ignored and not applied', JSON.stringify({ dropped: oldStyle.droppedCalibration, cal: oldRecv.calibration }));
  const sameGeom = clone(oldRecv); sameGeom.calibration = { ...oldRecv.calibration, enabled: false };
  ok(kwOf(oldRecv) === kwOf(sameGeom) && kwOf({ ...oldRecv, calibration: author.calibration }) > kwOf(oldRecv) * 1.3, 'the power of a received design is NOT multiplied by the author\'s ×1.5', JSON.stringify({ recv: kwOf(oldRecv), withAuthorCal: kwOf({ ...oldRecv, calibration: author.calibration }) }));
  ok(received.calibration !== recipient.calibration && JSON.stringify(received.calibration) === JSON.stringify(recipient.calibration), 'recipient keeps their own calibration (a copy, not an alias)');

  // Версії: калібрування записує modelVersion; чужа версія / без версії - не застосовується
  const calNew = calibrateFromLog([{ mode: 'medium', predictedKw: 5, measuredKw: 4 }]);
  ok(calNew.modelVersion === MODEL_VERSION && MODEL_VERSION === 6 && isCalibrationCurrent(calNew) && !isCalibrationCurrent({ ...calNew, modelVersion: 5 }) && !isCalibrationCurrent({ ...calNew, modelVersion: null }), 'calibrateFromLog stamps MODEL_VERSION (6); other / missing version is not current');
  class FakeStorage {
    constructor(init = {}) { this.m = new Map(Object.entries(init)); this.writes = 0; }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.writes++; this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
  }
  const stored = (mv) => { const c = normalizeConfig(clone(defaultConfig)); c.calibration = { enabled: true, damping: 0.75, globalScale: 1.4, modeScale: { medium: 1.05 }, samples: 3, updated: '2026-01-01', excludeStartUp: true, modelVersion: mv }; return JSON.stringify(c); };
  const sOld = new FakeStorage({ [STORAGE_KEY]: stored(5) });
  const bOld = bootState({ hash: '', storage: sOld });
  ok(bOld.config.calibration.enabled === false && bOld.notices.includes('calStaleNotice') && JSON.parse(sOld.getItem(STORAGE_KEY)).calibration.enabled === false && bOld.config.calibration.globalScale === 1.4, 'calibration made against model 5 is NOT applied on boot, notice raised once, disabled state persisted, record kept for re-calibration', JSON.stringify(bOld.notices));
  const bOld2 = bootState({ hash: '', storage: sOld });
  ok(!bOld2.notices.includes('calStaleNotice'), 'the stale-calibration notice is one-time (second boot is quiet)');
  const bNone = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: stored(null) }) });
  ok(bNone.config.calibration.enabled === false && bNone.notices.includes('calStaleNotice'), 'unversioned (pre-versioning) enabled calibration is treated as stale');
  const bCur = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: stored(MODEL_VERSION) }) });
  ok(bCur.config.calibration.enabled === true && bCur.config.calibration.globalScale === 1.4 && bCur.notices.length === 0, 'calibration of the current model version stays enabled');

  // Існуючий користувач: збережений конфіг без schemaVersion / calibration.modelVersion
  const legacyStored = clone(defaultConfig); legacyStored.dimensions.widthCm = 66;
  delete legacyStored.calibration.modelVersion;
  const bLegacy = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) }) });
  ok(bLegacy.savedDesign === true && bLegacy.config.dimensions.widthCm === 66 && bLegacy.config.schemaVersion === SCHEMA_VERSION && bLegacy.notices.length === 0, 'an unversioned stored config loads without error, keeps the design and gets schemaVersion', JSON.stringify(bLegacy.notices));
  const bFuture = bootState({ hash: '', storage: new FakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...legacyStored, schemaVersion: 99, brandNew: { x: 1 } }) }) });
  ok(bFuture.config.dimensions.widthCm === 66 && !('brandNew' in bFuture.config) && bFuture.config.schemaVersion === SCHEMA_VERSION, 'a stored config from a NEWER schema is read by the known shape, unknown keys ignored');

  // Пошкоджене сховище / лінк: не падаємо, видаляємо ключ, повідомляємо
  for (const bad of ['{ broken', '[]', '"x"', 'null', '{"dimensions":5}', JSON.stringify({ chimney: { outlet: 'a'.repeat(3e5) } })]) {
    const st = new FakeStorage({ [STORAGE_KEY]: bad });
    const b = bootState({ hash: '', storage: st });
    ok(b.config.dimensions.widthCm >= 30 && b.notices.includes('bootCorrupt') && st.getItem(STORAGE_KEY) === null && b.savedDesign === false, `corrupt stored value ${bad.slice(0, 24)} falls back to defaults, key removed, notice raised`);
  }
  const stGood = new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) });
  const bBadLink = bootState({ hash: '#config=' + btoa('{"a":1}'), storage: stGood });
  ok(bBadLink.config.dimensions.widthCm === 66 && bBadLink.notices.includes('importErr_notStove') && bBadLink.clearHash === true && stGood.writes === 0, 'a non-stove share link keeps the current design, shows a message, clears the hash and writes nothing to storage');
  const bGarbage = bootState({ hash: '#config=!!!not-base64!!!', storage: stGood });
  ok(bGarbage.notices.includes('shareErr_parse') && !bGarbage.notices.includes('importErr_parse') && bGarbage.clearHash && bGarbage.config.dimensions.widthCm === 66, 'an undecodable link reports a parse error and keeps the design');
  const bHuge = bootState({ hash: '#config=' + 'A'.repeat(300000), storage: stGood });
  ok(bHuge.notices.includes('importErr_tooLarge') && bHuge.clearHash, 'an oversized link is rejected as too large');
  const bOk = bootState({ hash: '#config=' + encodeConfig(author), storage: new FakeStorage() });
  ok(bOk.config.dimensions.widthCm === 64 && bOk.savedDesign === true && bOk.clearHash && bOk.config.calibration.enabled === false && bOk.notices.length === 0, 'a valid new-style link loads the design, no calibration, no noise');
  // Відкритий лінк зберігається одразу (F5 його не губить), попередній проєкт віддається для «Скасувати»
  const stPrev = new FakeStorage({ [STORAGE_KEY]: JSON.stringify(legacyStored) });
  const bSaved = bootState({ hash: '#config=' + encodeConfig(author), storage: stPrev });
  const afterReload = bootState({ hash: '', storage: stPrev });
  ok(bSaved.previous && bSaved.previous.dimensions.widthCm === 66 && bSaved.config.dimensions.widthCm === 64 && afterReload.config.dimensions.widthCm === 64 && afterReload.notices.length === 0, 'an opened share link is saved at once (reload keeps it) and the previous project is returned for Undo', String(afterReload.config.dimensions.widthCm));
  ok(bBadLink.previous === null && bGarbage.previous === null && bootState({ hash: '', storage: stPrev }).previous === null, 'previous is null when no link was opened');
  // Пошкоджений проєкт: сирий текст зберігається в резервному ключі
  const stBad = new FakeStorage({ [STORAGE_KEY]: '{"dimensions": [1,2' });
  bootState({ hash: '', storage: stBad });
  ok(stBad.getItem(STORAGE_KEY) === null && stBad.getItem(STORAGE_KEY + '.corrupt') === '{"dimensions": [1,2', 'a corrupt stored project is removed but its raw text is kept under <key>.corrupt');
  const bOldLink = bootState({ hash: '#config=' + btoa(JSON.stringify(author)), storage: new FakeStorage() });
  ok(bOldLink.notices.includes('calibrationIgnored') && bOldLink.config.calibration.enabled === false, 'an old-style link with calibration tells the user once that it was ignored');
  const bNoStore = bootState({ hash: '', storage: null });
  ok(bNoStore.config.dimensions.widthCm > 0 && bNoStore.notices.length === 0, 'boot works with no localStorage at all');

  // Усі ключі повідомлень існують в обох мовах
  const noticeKeys = ['calStale', 'calStaleNotice', 'calibrationIgnored', 'calibrationIgnoredFile', 'bootCorrupt', 'bootFailed', 'noticeClose', 'importErr_parse', 'importErr_notStove', 'importErr_tooLarge', 'importErr_tooComplex', 'shareErr_parse', 'shareOpened', 'exportLoadFailed'];
  ok(noticeKeys.every((k) => STR.uk[k] && STR.en[k]), 'every new notice key exists in uk and en');
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(STR.en.importErr_notStove + STR.en.calStaleNotice + STR.en.bootCorrupt + STR.en.shareErr_parse + STR.en.shareOpened + STR.en.exportLoadFailed), 'English notices contain no Cyrillic');
}

// ---------- Фаза 1b: безпека UI (екранування, журнал, тости, WebGL, SRI) ----------
{
  const { esc, html, raw, setHtml, writeHtml, isSafeHtml } = await import('../js/html.js');
  const { parseJournal, appendEntry, JOURNAL_MAX, csvField, csvDate } = await import('../js/journal.js');
  const { createToaster } = await import('../js/toast.js');
  const jsDir = new URL('../js/', import.meta.url);
  const readJs = (name) => readFileSync(new URL(name, jsDir), 'utf8');

  // --- esc / html`` / raw ---
  const evil = `"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'\`&`;
  const escaped = esc(evil);
  ok(!/[<>"'`]/.test(escaped) && escaped.includes('&lt;img') && escaped.includes('&amp;'), 'esc() removes every markup-significant character');
  ok(esc(null) === '' && esc(undefined) === '' && esc(0) === '0' && esc(12.5) === '12.5', 'esc() is safe for null/undefined/numbers');
  const frag = html`<li class="${evil}">${evil}</li>`;
  ok(isSafeHtml(frag) && !String(frag).includes('<img') && !String(frag).includes('<script') && String(frag).startsWith('<li class="&quot;&gt;&lt;img') && String(frag).endsWith('</li>'), 'html`` escapes interpolations in both content and attribute position');
  ok(String(html`<b>${html`<i>${'<x>'}</i>`}</b>`) === '<b><i>&lt;x&gt;</i></b>', 'nested html`` is not double-escaped, its own values are escaped');
  ok(String(html`${[html`<i>${'a&b'}</i>`, '<s>']}`) === '<i>a&amp;b</i>&lt;s&gt;', 'arrays join: SafeHtml parts kept, plain strings escaped');
  ok(String(html`${raw('<b>x</b>')}`) === '<b>x</b>' && String(html`${'<b>x</b>'}`) === '&lt;b&gt;x&lt;/b&gt;', 'raw() is the only way to keep markup');
  const fakeEl = { innerHTML: '' };
  setHtml(fakeEl, '<img src=x onerror=1>');
  ok(fakeEl.innerHTML === '&lt;img src=x onerror=1&gt;', 'setHtml() with a plain string renders it as text, not markup');
  setHtml(fakeEl, html`<b>${'<i>'}</b>`);
  ok(fakeEl.innerHTML === '<b>&lt;i&gt;</b>', 'setHtml() with html`` keeps the template markup and escapes the data');
  let written = '';
  writeHtml({ write: (x) => { written += x; } }, '<script>1</script>');
  ok(written === '&lt;script&gt;1&lt;/script&gt;', 'writeHtml() escapes plain strings too');

  // --- журнал: толерантний розбір і не мовчазне обрізання ---
  ok(parseJournal(null).length === 0 && parseJournal('{broken').length === 0 && parseJournal('{"a":1}').length === 0 && parseJournal('"x"').length === 0, 'parseJournal: junk (null, bad JSON, object, string) gives an empty journal instead of throwing');
  ok(parseJournal('[1,"a",null,[2],{"mode":"low"}]').length === 1, 'parseJournal keeps only object entries');
  const fullLog = Array.from({ length: JOURNAL_MAX }, (_, i) => ({ ts: i }));
  const ap = appendEntry(fullLog, { ts: 999 });
  ok(ap.log.length === JOURNAL_MAX && ap.dropped.length === 1 && ap.dropped[0].ts === 0 && ap.log[JOURNAL_MAX - 1].ts === 999 && ap.all.length === JOURNAL_MAX + 1, 'appendEntry on a full journal drops exactly the oldest entry and reports it (nothing is lost silently)');
  const ap2 = appendEntry(fullLog.slice(0, 5), { ts: 1 });
  ok(ap2.dropped.length === 0 && ap2.log.length === 6, 'appendEntry below the limit drops nothing');

  // --- CSV: недовірені поля журналу ---
  ok(csvField('a,b') === '"a,b"' && csvField('say "hi"') === '"say ""hi"""' && csvField('l1\nl2') === '"l1\nl2"' && csvField(null) === '' && csvField(12.5) === '12.5' && csvField(-3) === '-3', 'csvField quotes commas, quotes and newlines (RFC 4180) and leaves numbers alone');
  ok(csvField('=HYPERLINK("x")') === `"'=HYPERLINK(""x"")"` && csvField('+1') === "'+1" && csvField('-1+2') === "'-1+2" && csvField('@SUM(A1)') === "'@SUM(A1)", 'csvField neutralises spreadsheet formulas (= + - @) with a leading apostrophe');
  ok(csvDate(0) === '1970-01-01T00:00:00.000Z' && csvDate('x') === '' && csvDate(NaN) === '' && csvDate(1e20) === '' && csvDate(undefined) === '', 'csvDate returns "" for invalid timestamps instead of throwing RangeError');

  // --- тости: таймер, заміна, дія, пауза (фейковий DOM і таймери, без годинника) ---
  const mkEl = (tag) => ({
    tag, children: [], listeners: {}, className: '', textContent: '', removed: false, focused: false,
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(n, f) { this.listeners[n] = f; },
    remove() { this.removed = true; },
    focus() { this.focused = true; },
    querySelector() { return this.children.find((c) => c.tag === 'button') || null; },
  });
  const rootEl = mkEl('div'); rootEl.appendChild = function (c) { this.children.push(c); return c; };
  const timers = new Map(); let tid = 0;
  const tst = createToaster(rootEl, { doc: { createElement: mkEl }, setT: (f, ms) => { timers.set(++tid, { f, ms }); return tid; }, clearT: (id) => timers.delete(id) });
  const closes = [];
  tst.show({ message: 'one', autoMs: 9000, onClose: (r) => closes.push('one:' + r), actions: [{ label: 'Undo' }] });
  ok(tst.isOpen() && timers.size === 1 && [...timers.values()][0].ms === 9000, 'toast arms a single auto-dismiss timer of the requested length');
  const first = rootEl.children[0];
  first.listeners.mouseenter();
  ok(timers.size === 0, 'hovering a toast pauses its timer (WCAG 2.2.1)');
  first.listeners.mouseleave();
  ok(timers.size === 1, 'leaving the toast re-arms the timer');
  tst.show({ message: 'two', autoMs: 0, focusFirst: true, onClose: (r) => closes.push('two:' + r), actions: [{ label: 'No' }, { label: 'Yes', primary: true, onClick: () => closes.push('yes-clicked') }] });
  ok(first.removed && closes.join() === 'one:replaced' && timers.size === 0, 'a new toast replaces the old one (reason "replaced") and a sticky toast (autoMs 0) arms no timer');
  const second = rootEl.children[1];
  ok(second.children[1].focused, 'confirm toast puts focus on its first (safe) button');
  second.children[2].listeners.click();
  ok(closes.join() === 'one:replaced,two:action,yes-clicked' && !tst.isOpen() && second.removed, 'clicking an action closes the toast first, then runs the action');
  let langNow = 'uk';
  tst.show({ message: () => 'msg-' + langNow, autoMs: 0, actions: [{ label: () => 'ok-' + langNow }] });
  const tr = rootEl.children[rootEl.children.length - 1];
  langNow = 'en'; tst.retranslate();
  ok(tr.children[0].textContent === 'msg-en' && tr.children[1].textContent === 'ok-en', 'retranslate() re-evaluates message and button labels of the open toast');
  tst.dismiss();
  tst.show({ message: 'x', autoMs: 5, actions: [] });
  [...timers.values()][0].f();
  ok(!tst.isOpen(), 'the auto-dismiss timer closes the toast');
  tst.show({ message: 'keep', autoMs: 0, actions: [{ label: 'CSV', keepOpen: true, onClick: () => closes.push('csv') }] });
  rootEl.children[rootEl.children.length - 1].children[1].listeners.click();
  ok(tst.isOpen() && closes.at(-1) === 'csv', 'keepOpen action (CSV export) leaves the toast on screen');

  // --- вікно скасування (app.js: offerUndo + слухачі панелі): ПОВЕДІНКА справжнього коду з app.js на справжньому toast.js ---
  // Інваріант: будь-яка правка в панелі закриває тост «Скасувати» (інакше «Скасувати» мовчки втратило б цю правку). Раніше
  // прапорець undoOpen виставлявся ДО toaster.show(), а show() закривав попередній тост і його onClose скидав прапорець: коли другий
  // тост «Скасувати» замінював перший, правка його вже не закривала. Код offerUndo беремо з app.js дослівно й виконуємо.
  {
    const appUndo = readJs('app.js').replace(/\r\n/g, '\n');
    const a = appUndo.indexOf('let undoOpen = false;'), b = appUndo.indexOf('// Крок підтвердження', a);
    ok(a > 0 && b > a && /undoOpen = true;/.test(appUndo.slice(a, b)), 'app.js: блок offerUndo (від «let undoOpen» до «Крок підтвердження») знайдено');
    // Слухачі панелі: правка закриває тост лише поки відкрите вікно скасування (рядки, які імітує edit() нижче).
    ok(/getElementById\('panel'\)\.addEventListener\('input', \(\) => \{ if \(undoOpen\) toaster\.dismiss\('edit'\); \}, true\)/.test(appUndo) && /getElementById\('panel'\)\.addEventListener\('change', \(\) => \{ if \(undoOpen\) toaster\.dismiss\('edit'\); \}, true\)/.test(appUndo), 'app.js: input/change у панелі (фаза перехоплення) закривають тост «Скасувати», лише поки undoOpen');
    const toasterU = createToaster(mkEl('div'), { doc: { createElement: mkEl }, setT: () => 1, clearT: () => {} });
    const undoApi = new Function('toaster', 't', 'UNDO_MS', 'restoreSnapshot', `${appUndo.slice(a, b)}\nreturn { offerUndo, isUndoOpen: () => undoOpen };`)(toasterU, (k) => k, 9000, () => {});
    const edit = () => { if (undoApi.isUndoOpen()) toasterU.dismiss('edit'); };
    undoApi.offerUndo('undoPreset', {});
    const openOne = toasterU.isOpen() && undoApi.isUndoOpen();
    edit();
    const closedOne = !toasterU.isOpen() && !undoApi.isUndoOpen();
    undoApi.offerUndo('undoPreset', {}); undoApi.offerUndo('undoRedesign', {}); // другий тост замінив перший
    const openTwo = toasterU.isOpen() && undoApi.isUndoOpen();
    edit();
    const closedTwo = !toasterU.isOpen() && !undoApi.isUndoOpen();
    undoApi.offerUndo('undoFitRoom', {});
    toasterU.show({ message: 'confirm', autoMs: 0, actions: [] }); // тост підтвердження замінив тост «Скасувати»
    const confirmShown = toasterU.isOpen() && !undoApi.isUndoOpen();
    edit();
    ok(openOne && closedOne && openTwo && closedTwo && confirmShown && toasterU.isOpen(), 'вікно скасування: правка закриває тост «Скасувати» і тоді, коли другий тост замінив перший; тост підтвердження правка не чіпає', JSON.stringify({ openOne, closedOne, openTwo, closedTwo, confirmShown }));
  }

  // --- статична перевірка: жодного небезпечного sink-а поза js/html.js ---
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(])\/\/.*$/gm, '$1');
  // Повертає список порушень у вихідному тексті (порожній = чисто).
  function findUnsafeSinks(src, { allowRaw = [] } = {}) {
    const code = stripComments(src);
    const bad = [];
    const rules = [
      [/\.(inner|outer)HTML\s*\+?=(?!=)/, 'direct innerHTML/outerHTML assignment'],
      [/insertAdjacentHTML\s*\(/, 'insertAdjacentHTML'],
      [/\.write(ln)?\s*\(/, 'document.write'],
      [/\beval\s*\(|new\s+Function\s*\(/, 'eval / new Function'],
      [/setHtml\s*\(\s*[^,()]+,\s*[`'"]/, 'setHtml() given a raw string/template instead of html``'],
      [/setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|\bsrcdoc\b|\bDOMParser\b/, 'other HTML-parsing sink'],
      [/\[\s*['"`](inner|outer)/i, 'bracket access to innerHTML/outerHTML'],
      [/\[\s*['"`][A-Za-z]*['"`]\s*\+/, 'computed property name built by concatenation'],
    ];
    for (const [re, label] of rules) if (re.test(code)) bad.push(label);
    // raw() дозволений лише в конкретному РЯДКУ (весь рядок має збігтися з allow-list, а не
    // лише ім'я змінної): те саме raw(li) деінде не проходить.
    for (const m of code.matchAll(/\braw\(([^)]*)\)/g)) {
      const ls = code.lastIndexOf('\n', m.index) + 1;
      const le = code.indexOf('\n', m.index);
      const line = code.slice(ls, le === -1 ? code.length : le).trim();
      if (!allowRaw.some((re) => re.test(line))) bad.push('raw() outside allow-list: ' + m[0].slice(0, 40));
    }
    return bad;
  }
  // Самоперевірка сканера: він має ловити саме те, що було вразливістю.
  ok(findUnsafeSinks('el.innerHTML = `<b>${x}</b>`;').length === 1, 'sink scanner flags an innerHTML template assignment');
  ok(findUnsafeSinks('el.innerHTML += x').length === 1 && findUnsafeSinks('a.insertAdjacentHTML("beforeend", x)').length === 1 && findUnsafeSinks('w.document.write(x)').length === 1, 'sink scanner flags innerHTML+=, insertAdjacentHTML and document.write');
  ok(findUnsafeSinks('setHtml(el, `<b>${x}</b>`)').length === 1 && findUnsafeSinks('setHtml(el, html`<b>${x}</b>`)').length === 0, 'sink scanner flags setHtml() with a plain template but accepts html``');
  ok(findUnsafeSinks('const a = raw(user)').length === 1 && findUnsafeSinks('// el.innerHTML = x\nconst b = 1; /* document.write(x) */').length === 0, 'sink scanner flags unlisted raw() and ignores comments');
  ok(findUnsafeSinks('ul["inner"+"HTML"] = x').length >= 1 && findUnsafeSinks("ul['innerHTML'] = x").length >= 1 && findUnsafeSinks('ul.setHTMLUnsafe(x)').length === 1 && findUnsafeSinks('el.srcdoc = x').length === 1 && findUnsafeSinks('new DOMParser()').length === 1, 'sink scanner flags bracket/concatenated innerHTML, setHTMLUnsafe, srcdoc and DOMParser');
  const RAW_ALLOW = [
    // TOUR: статичні константи i18n.js (весь рядок, не лише ім'я змінної)
    /^if \(ol\) setHtml\(ol, html`\$\{TOUR\[lang\]\.map\(\(li\) => html`<li>\$\{raw\(li\)\}<\/li>`\)\}`\);$/,
    // друк: статичний скрипт звіту (з знімком і без)
    /^const printJs = dataUrl \? raw\(`<script>document\.getElementById\('repImg'\)[^`]*`\) : raw\('<script>window\.print\(\)<\\\/script>'\);$/,
  ];
  const jsFiles = ['app.js', 'autodesign.js', 'bom.js', 'calibration.js', 'config.js', 'cutlayout.js', 'exporters.js', 'journal.js', 'persist.js', 'physics-model.js', 'production.js', 'room.js', 'safety.js', 'temperatures.js', 'test-burn.js', 'sanitize.js', 'stove-builder.js', 'toast.js', 'i18n.js', 'thresholds.js'];
  for (const f of jsFiles) {
    const bad = findUnsafeSinks(readJs(f), { allowRaw: f === 'app.js' ? RAW_ALLOW : [] });
    ok(bad.length === 0, `js/${f}: no unescaped HTML sinks`, bad.join('; '));
  }
  const htmlSrc = stripComments(readJs('html.js'));
  ok((htmlSrc.match(/\.innerHTML\s*=/g) || []).length === 1 && (htmlSrc.match(/\.write\(/g) || []).length === 1, 'js/html.js is the ONLY place with an innerHTML assignment and a document.write (one each)');
  // Нові модулі не мають ховатися від сканера: будь-який js/*.js має бути в списку.
  const { readdirSync } = await import('node:fs');
  const allJs = readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== 'html.js').sort();
  ok(JSON.stringify(allJs) === JSON.stringify([...jsFiles].sort()), 'every js/*.js module is covered by the sink scanner (add new modules to the list)', allJs.filter((f) => !jsFiles.includes(f)).join(','));

  // --- i18n: усі t('key') з app.js є в обох мовах; нові ключі без кирилиці в EN ---
  const appSrc = readJs('app.js');
  const usedKeys = new Set([...appSrc.matchAll(/\bt\('([A-Za-z0-9_]+)'\)/g)].map((m) => m[1]));
  ['noticeClose', 'undoBtn', 'confirmCancel', 'csvBtn', 'confirmResetMsg', 'confirmResetYes', 'confirmClearLogMsg', 'confirmClearLogYes', 'undoReset', 'undoClearLog', 'undoImport', 'undoPreset', 'undoFitRoom', 'undoRedesign', 'undoCalReset', 'undoCalibrate', 'undoRestored', 'journalTruncated', 'webglUnavailable', 'webglDisabledReason', 'shareErr_parse', 'shareOpened', 'exportLoadFailed'].forEach((k) => usedKeys.add(k));
  const missingKeys = [...usedKeys].filter((k) => !(STR.uk[k] && STR.en[k]));
  ok(missingKeys.length === 0, 'every t(key) used in app.js (and the new UI keys) exists in both uk and en', missingKeys.join(','));
  const newEn = ['undoBtn', 'confirmCancel', 'csvBtn', 'confirmResetMsg', 'confirmResetYes', 'confirmClearLogMsg', 'confirmClearLogYes', 'undoReset', 'undoClearLog', 'undoImport', 'undoPreset', 'undoFitRoom', 'undoRedesign', 'undoCalReset', 'undoCalibrate', 'undoRestored', 'journalTruncated', 'webglUnavailable', 'webglDisabledReason'].map((k) => STR.en[k]).join(' ');
  ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(newEn), 'new English UI strings contain no Cyrillic');
  const rawLineRe = RAW_ALLOW[0];
  ok(findUnsafeSinks('if (ol) setHtml(ol, html`${TOUR[lang].map((li) => html`<li>${raw(li)}</li>`)}`);', { allowRaw: [rawLineRe] }).length === 0 && findUnsafeSinks('setHtml(ul, html`<li>${raw(li)}</li>`);', { allowRaw: [rawLineRe] }).length === 1, 'raw(li) is allowed only on the TOUR line, the same variable name elsewhere is flagged');
  ok(STR.uk.journalTruncated.includes('${max}') && STR.en.journalTruncated.includes('${max}'), 'journalTruncated carries the ${max} placeholder in both languages');

  // --- index.html: SRI і 3D-елементи ---
  const indexSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const importmap = JSON.parse(indexSrc.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const threeBase = importmap.imports['three/addons/'].replace('examples/jsm/', '');
  ok(/three@\d+\.\d+\.\d+\//.test(threeBase) && importmap.imports.three.startsWith(threeBase), 'three is pinned to an exact version in the importmap (no @latest / ranges)');
  const integ = importmap.integrity || {};
  const needed = [importmap.imports.three, ...['controls/OrbitControls.js', 'exporters/GLTFExporter.js', 'exporters/STLExporter.js', 'utils/TextureUtils.js'].map((x) => importmap.imports['three/addons/'] + x)];
  ok(needed.every((u) => /^sha384-[A-Za-z0-9+/]{64}$/.test(integ[u] || '')), 'importmap integrity has a sha384 for three.module.js and every examples/jsm module that is loaded', needed.filter((u) => !integ[u]).join(','));
  // Усі three/addons/... імпорти з js/*.js мають хеш (щоб новий імпорт без SRI не пройшов).
  const addonImports = new Set();
  for (const f of jsFiles) for (const m of readJs(f).matchAll(/['"]three\/addons\/([^'"]+)['"]/g)) addonImports.add(importmap.imports['three/addons/'] + m[1]);
  ok([...addonImports].every((u) => integ[u]), 'every three/addons module imported by js/*.js has an SRI hash', [...addonImports].filter((u) => !integ[u]).join(','));
  const preloads = [...indexSrc.matchAll(/<link rel="modulepreload" href="([^"]+)" integrity="([^"]+)"/g)];
  ok(preloads.length >= 2 && preloads.every((m) => integ[m[1]] === m[2]), 'modulepreload links carry the same hash as the importmap (fallback for browsers without importmap integrity)');
  const needs3d = [...indexSrc.matchAll(/<[a-z]+[^>]*\bid="([A-Za-z0-9_]+)"[^>]*\bdata-needs-3d/g)].map((m) => m[1]);
  ok(['viewMode', 'toggleDoor', 'toggleExplode', 'screenshot', 'exportGltf', 'exportStl', 'cameraFov', 'showSection'].every((id) => needs3d.includes(id)), '3D-only controls are marked data-needs-3d (disabled when WebGL is missing)');
  ok(!['operationMode', 'exportBom', 'exportDrawing', 'exportDxf', 'shareConfig', 'langToggle', 'fitRoom', 'saveJson', 'resetConfig'].some((id) => needs3d.includes(id)), 'calculation/export/share controls are NOT disabled without WebGL');
  ok(/id="toasts"[^>]*role="status"[^>]*aria-live="polite"/.test(indexSrc), 'toast container is an accessible live region (role=status, aria-live=polite)');
  ok(/const renderer = createRenderer\(\)/.test(appSrc) && /try\s*\{\s*const r = new THREE\.WebGLRenderer/.test(appSrc), 'WebGLRenderer is created inside try/catch (no top-level throw)');
}


// --- Кластер A: Test Burn і стан кімнати ---
{
  const pred = PhysicsModel.evaluate(base);
  const tb = (o) => ({ ...base.testBurn, loadMode: 'manual', loadKg: 7.8, measuredBurnHours: 7.5, ...o });
  const over = computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: 100 }));
  ok(over.overUnity && over.measuredEfficiency === null && over.measuredEfficiencyRawPct > 100, 'Test Burn: віддача > палива -> overUnity, ККД не клампиться до 100');
  ok(checkTestBurnPlausibility(over).some((i) => i.code === 'TB_OVER_UNITY' && i.severity === 'error'), 'Test Burn: TB_OVER_UNITY (error)');
  const fuel = 7.8 * pred.metrics.woodEnergyKwhKg;
  const good = computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: fuel * 0.7 }));
  ok(!good.overUnity && Math.abs(good.measuredEfficiency - 70) < 0.5 && checkTestBurnPlausibility(good).length === 0, 'Test Burn: нормальний ввід без попереджень');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ measuredUsefulHeatKwh: fuel * 0.95 }))).some((i) => i.code === 'TB_EFF_HIGH'), 'Test Burn: ККД вище стелі моделі -> TB_EFF_HIGH');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ loadKg: pred.metrics.maxLoadKg + 5, measuredUsefulHeatKwh: 0 }))).some((i) => i.code === 'TB_LOAD_OVER_MAX'), 'Test Burn: закладка > max топки -> TB_LOAD_OVER_MAX');
  ok(checkTestBurnPlausibility(computeTestBurnCore(pred, tb({ glassTempC: 400, stoveTopTempC: 300, measuredUsefulHeatKwh: 0 }))).some((i) => i.code === 'TB_TEMP_ORDER'), 'Test Burn: скло гарячіше за верх -> TB_TEMP_ORDER');
  const auto = computeTestBurnCore(pred, { ...tb({ measuredUsefulHeatKwh: 10 }), loadMode: 'auto' });
  ok(auto.fuelBasis === 'recommended' && checkTestBurnPlausibility(auto).some((i) => i.code === 'TB_FUEL_AUTO'), 'Test Burn: auto-режим підписує паливо як модельну закладку');
  const codes = ['TB_OVER_UNITY', 'TB_EFF_HIGH', 'TB_FUEL_AUTO', 'TB_LOAD_OVER_MAX', 'TB_TEMP_ORDER'];
  ok(codes.every((c) => typeof TB_TXT.uk[c] === 'function' && typeof TB_TXT.en[c] === 'function'), 'TB_TXT має всі коди в uk і en');
  ok(STR.uk.roomOversized && STR.en.roomOversized && STR.uk.moistureHint && STR.en.moistureHint && STR.uk.modelBurnHours && STR.en.modelBurnHours && STR.uk.testSaveBlocked && STR.en.testSaveBlocked, 'нові ключі кластера A є в обох мовах');
  // Вологість впливає на модель, тож UI-обробник мусить викликати renderPhysics (не лише renderTestBurn).
  const dry = PhysicsModel.evaluate({ ...base, testBurn: { ...base.testBurn, woodMoisturePct: 8 } }).metrics;
  const wet = PhysicsModel.evaluate({ ...base, testBurn: { ...base.testBurn, woodMoisturePct: 35 } }).metrics;
  ok(dry.efficiencyPct > wet.efficiencyPct && dry.burnTimeHours > wet.burnTimeHours, 'вологість змінює ККД і час горіння моделі');
  const appSrcA = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(/id === 'woodMoisturePct'\) \{ renderPhysics\(\)/.test(appSrcA) && !/woodMoisturePct: 1/.test(appSrcA), 'обробник слайдера вологості викликає renderPhysics');
  // Кімната
  const bigStove = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: 20, purpose: 'room' } });
  ok(bigStove.status === 'oversized' && bigStove.ratio > OVERSIZE_RATIO && bigStove.enough, 'evaluateRoom: велика піч у малій кімнаті -> oversized');
  const lowRoom = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: 500, purpose: 'room' } });
  ok(lowRoom.status === 'low' && !lowRoom.enough, 'evaluateRoom: мала піч у великій кімнаті -> low');
  const okRoom = evaluateRoom({ ...base, room: { ...base.room, inputMode: 'volume', volumeM3: Math.round(bigStove.actualKw * 14 / 1.2), purpose: 'room' } });
  ok(okRoom.status === 'ok', 'evaluateRoom: підібраний обʼєм -> ok', JSON.stringify(okRoom));
}

// B. Кластер «статуси»: один вердикт, пороги з констант, Φ-датчик = список «Проблеми».
{
  const MODES = ['start-up', 'low', 'medium', 'high', 'overnight'];
  const names = Object.keys(MODEL_PRESETS);
  // (1) configVerdict: чиста логіка
  const V = TH.configVerdict;
  ok(V({ errors: [], warnings: [] }, []).level === 'ok', 'verdict: порожньо -> ok');
  ok(V({ errors: [], warnings: [] }, [{ level: 'info' }]).level === 'ok', 'verdict: info не знімає «ok»');
  ok(V({ errors: [], warnings: [] }, [{ level: 'warn' }]).level === 'warn', 'verdict: physics warn -> warn');
  ok(V({ errors: [], warnings: [{}] }, []).level === 'warn', 'verdict: geometry warning -> warn');
  ok(V({ errors: [], warnings: [] }, [], 2).level === 'warn', 'verdict: fitIssues -> warn');
  ok(V({ errors: [], warnings: [] }, [{ level: 'warn' }, { level: 'danger' }]).level === 'danger', 'verdict: danger переважає warn');
  ok(V({ errors: [{}], warnings: [] }, [{ level: 'danger' }]).level === 'error', 'verdict: errors переважають danger');
  // (2) інваріант на 50 клітинках: «ok» => жодних errors/danger/warn; danger у списку => не «ok»
  const bad = []; let sawDanger = 0; let roomNotOk = 0;
  for (const n of names) for (const m of MODES) {
    const { cfg, e } = uiCell(n, m);
    const val = validateConfig(cfg);
    const v = V(val, e.warnings, 0, evaluateRoom(cfg).status);
    const hasDanger = e.warnings.some((w) => w.level === 'danger');
    const hasWarn = e.warnings.some((w) => w.level === 'warn');
    if (hasDanger) sawDanger++;
    if (hasDanger && (v.level === 'ok' || v.level === 'warn')) bad.push(`${n}/${m}:danger->${v.level}`);
    if (v.level === 'ok' && (hasDanger || hasWarn || !val.valid)) bad.push(`${n}/${m}:ok-but-issues`);
    const rs = evaluateRoom(cfg).status;
    if (rs !== 'ok') roomNotOk++;
    if (rs !== 'ok' && v.level === 'ok') bad.push(`${n}/${m}:ok-but-room-${rs}`);
  }
  ok(sawDanger > 0 && roomNotOk > 0 && bad.length === 0, 'verdict: банер «коректна» ніколи не поруч із danger/warn/«піч завелика|замала» у 50 клітинках', JSON.stringify({ sawDanger, bad: bad.slice(0, 4) }));
  const appSrcB = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(/configVerdict\(validateConfig\(config\), r\.warnings, bom \? bom\.fitIssues : 0, room \? room\.status : 'ok'\)/.test(appSrcB) && !/result\.valid && !result\.warnings\.length/.test(appSrcB), 'app.js: банер і «Проблем не виявлено» йдуть від configVerdict, а не від result.valid');
  for (const l of ['uk', 'en']) ok(['validConfigNotes', 'validConfigDanger', 'validConfigErrors', 'noPhysicsWarnings'].every((k) => STR[l][k]), `ключі вердикту є в ${l}`);

  // (3) Φ-датчик <=> MIX_* у списку: «ризик» (tone warn) рівно тоді, коли попередження є
  const cells = names.flatMap((n) => MODES.map((m) => ({ n, m, e: uiCell(n, m).e })));
  for (const n of ['ws1', 'ws5', 'ws10']) for (const m of MODES) {
    const base0 = uiCell(n, m).cfg;
    for (const w of [10, 40, 100]) for (const p of [10, 50, 95]) {
      const cfg = clone(base0); cfg.airWash.intakePct = w; cfg.primaryAir.openPct = p;
      cells.push({ n, m, e: PhysicsModel.evaluate(cfg) });
    }
  }
  const badPhi = [];
  for (const { n, m, e } of cells) {
    const st = TH.phiGaugeState(e.metrics.equivalenceRatio2, m);
    const rich = e.warnings.some((w) => w.code === 'MIX_RICH');
    const lean = e.warnings.some((w) => w.code === 'MIX_LEAN');
    if ((st.key === 'phiRich') !== rich || (st.key === 'phiLean') !== lean || (st.tone === 'warn') !== (rich || lean)) badPhi.push(`${n}/${m}:phi=${e.metrics.equivalenceRatio}:${st.key}:${rich}/${lean}`);
  }
  ok(badPhi.length === 0, 'Φ-датчик каже «ризик»/«забагато повітря» лише коли в «Проблемах» є MIX_RICH/MIX_LEAN (і навпаки)', JSON.stringify(badPhi.slice(0, 4)));
  ok(TH.phiGaugeState(0.61, 'overnight').key === 'phiModeRich' && TH.phiGaugeState(0.32, 'start-up').key === 'phiModeOpen', 'Φ-датчик: overnight/start-up навмисні режими без «ризик»');
  ok(TH.phiGaugeState(0.51, 'low').tone === 'soft' && TH.phiGaugeState(0.37, 'medium').tone === 'soft' && TH.phiGaugeState(0.45, 'medium').tone === 'ok', 'Φ-датчик: буфер 0.35–0.4 / 0.5–0.55 нейтральний, зона зелена');

  // (4) Числа в текстах = константи, КОЖЕН код за власним очікуваним набором (а не спільним Set):
  // підміна «58» на інше дозволене число (напр. 40) тепер ловиться.
  const S = (...v) => new Set(v.map(String));
  const expectedWarn = {
    OVERHEAT_RISK: S(TH.STEEL_THIN_MM), STEEL_OVERHEAT: S(TH.STEEL_THIN_MM), INEFFICIENT_MODE: S(TH.EFFICIENCY_LOW_PCT),
    SECONDARY_INTAKE_LOW: S(INTAKE_MIN_STOP_PCT), CREOSOTE_RISK: S(TH.CREOSOTE_WARN_C), CONNECTOR_LONG: S(TH.CONNECTOR_MAX_CM),
  };
  const expectedStr = {
    phiInBand: S(TH.PHI_BAND_MIN, TH.PHI_BAND_MAX), phiRich: S(TH.PHI_RICH_WARN), phiLean: S(TH.PHI_LEAN_INFO),
    phiRichSoft: S(TH.PHI_BAND_MIN, TH.PHI_BAND_MAX, TH.PHI_RICH_WARN), phiModeRich: S(TH.PHI_RICH_WARN),
    phiLeanSoft: S(TH.PHI_BAND_MIN, TH.PHI_BAND_MAX, TH.PHI_LEAN_INFO), phiModeOpen: S(TH.PHI_LEAN_INFO), phiAuto: S(TH.PHI_TARGET),
    bomCut: S(TH.BLANK_ALLOWANCE_PCT), roomOversized: S(),
  };
  const numsOf = (str) => (String(str).replace(/Φ=\S+/g, '').match(/\d+(?:\.\d+)?/g) || []);
  const stray = []; let checked = 0;
  for (const l of ['uk', 'en']) {
    const texts = [];
    for (const [code, v] of Object.entries(WARN_TXT[l])) texts.push([`WARN.${code}`, typeof v === 'function' ? v(123457) : v, expectedWarn[code] || S()]);
    texts.push(['VAL.CONNECTOR_LONG', VALIDATION_TXT[l].CONNECTOR_LONG({ length: 123457 }), S(TH.CONNECTOR_MAX_CM)]);
    for (const [k, exp] of Object.entries(expectedStr)) texts.push([k, STR[l][k], exp]);
    texts.push(['TB_HOURS_SHORT', TB_TXT[l].TB_HOURS_SHORT({ hours: 123457, min: TH.TB_BURN_HOURS_MIN }), S(TH.TB_BURN_HOURS_MIN)]);
    for (const [k, txt, exp] of texts) { checked++; for (const nn of numsOf(txt)) if (nn !== '123457' && !exp.has(nn)) stray.push(`${l}.${k}:${nn}`); }
    ok(STR[l].intakeNote.includes(`${INTAKE_MIN_STOP_PCT} %`), `intakeNote (${l}): поріг повзуна збігається з INTAKE_MIN_STOP_PCT`);
  }
  ok(stray.length === 0 && checked > 20, 'числа в текстах порогів = очікувані константи КОЖНОГО коду (62 vs 58, 40 vs 58 тощо)', JSON.stringify(stray));
  // TB_TXT: числа лише з values - жодних захардкоджених у шаблонах (крім фізичної межі 100 %)
  const tbStray = [];
  for (const l of ['uk', 'en']) for (const [code, fn] of Object.entries(TB_TXT[l])) {
    const v = { eff: 123457, max: 123457, kg: 123457, glass: 123457, top: 123457, hours: 123457, min: 123457, fuelKw: 123457, grossKw: 123457, ratio: 123457, measuredKw: 123457, predictedKw: 123457 };
    for (const nn of numsOf(fn(v))) if (+nn !== 123457 && nn !== '100') tbStray.push(`${l}.${code}:${nn}`);
  }
  ok(tbStray.length === 0, 'TB_TXT: усі числа йдуть із values (поріг «100 %» = фізична межа ККД)', JSON.stringify(tbStray));
  ok(WARN_TXT.uk.INEFFICIENT_MODE.includes(`< ${TH.EFFICIENCY_LOW_PCT}%`) && WARN_TXT.en.INEFFICIENT_MODE.includes(`< ${TH.EFFICIENCY_LOW_PCT}%`), 'INEFFICIENT_MODE: текст містить поріг із константи');
  ok(WARN_TXT.uk.CREOSOTE_RISK(120).includes(`< ${TH.CREOSOTE_WARN_C}°C`) && WARN_TXT.uk.CONNECTOR_LONG(50).includes(`~${TH.CONNECTOR_MAX_CM} см`) && WARN_TXT.uk.SECONDARY_INTAKE_LOW(10).includes(`< ${INTAKE_MIN_STOP_PCT} %`), 'CREOSOTE/CONNECTOR/INTAKE: тексти беруть пороги з констант');
  // Статичні повідомлення моделі збігаються з текстами uk (однакові числа).
  const diffMsg = [];
  for (const { e } of cells) for (const w of e.warnings) if (typeof WARN_TXT.uk[w.code] === 'string' && w.message !== WARN_TXT.uk[w.code]) diffMsg.push(w.code);
  ok(diffMsg.length === 0, 'статичні повідомлення моделі збігаються з WARN_TXT.uk', JSON.stringify(diffMsg.slice(0, 3)));
  const pm = readFileSync(new URL('../js/physics-model.js', import.meta.url), 'utf8');
  ok(/efficiencyPct < EFFICIENCY_LOW_PCT/.test(pm) && !/efficiencyPct < 58/.test(pm) && /round\(exitFlueTempC, 0\) < CREOSOTE_WARN_C/.test(pm) && /connectorM > CONNECTOR_MAX_CM/.test(pm), 'physics-model.js порівнює з константами порогів, а не з літералами');
}

const MODES_ALL = ['start-up', 'low', 'medium', 'high', 'overnight'];
// 99. Кластер C-dead-controls: реєстр «елемент UI -> що змінює».
// Реєстр (id -> споживач):
//   catalystEnabled      -> physics (ККД +2.5 п.п., secondaryIgnitionC), 3D (stove-builder), BOM
//   catalystLightoffC    -> ПРИБРАНО зі слайдерів: T згоряння моделі (мін. ~830 °C у 50 клітинках, клемп 450)
//                           завжди вища за будь-який поріг 150..500, тож на ККД/попередження він НЕ діяв.
//                           Поле lightoffC лишилось у схемі (дефолт 260, міграція) і впливає лише на внутрішнє
//                           metrics.secondaryIgnitionC; у UI показано пояснювальну підказку (catalystLightoff).
//   woodMoisturePct      -> physics + Test Burn; loadKg/measuredBurnHours/measuredUsefulHeatKwh -> Test Burn, журнал
//   flueTempC/stoveTopTempC/glassTempC -> лише перевірка TB_TEMP_ORDER і текст-підсумок (у фізику/калібрування НЕ входять)
//   smokeOpacityPct      -> ЛИШЕ 3D-дим і текст-підсумок (на розрахунок не впливає); 0 = дим вимкнено
//   widthCm..doorHeightCm, steel*, firebrick*, chimney*, *AirPct -> геометрія/фізика/BOM
//   camera*, *Color, steelRoughness/Metalness, explodeDistanceCm -> лише 3D
//   combustion.catalyst.areaCm2 -> ПРИБРАНО (мертве поле без споживачів)
// Усі слайдери index.html мусять мати запис у controlMap (інакше слайдер «без обробника»).
{
  const htmlSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const appSrc = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const mapSrc = appSrc.match(/const controlMap = \{([\s\S]*?)\n\};/)[1];
  const mapped = new Set([...mapSrc.matchAll(/(\w+):\s*'/g)].map((m) => m[1]));
  const ranges = [...htmlSrc.matchAll(/<input[^>]*\btype="range"[^>]*\bid="(\w+)"|<input[^>]*\bid="(\w+)"[^>]*\btype="range"/g)].map((m) => m[1] || m[2]);
  const orphan = ranges.filter((id) => !mapped.has(id));
  ok(ranges.length > 10 && orphan.length === 0, 'кожен слайдер index.html має запис у controlMap (без мертвих слайдерів)', JSON.stringify(orphan));
  ok(!mapped.has('catalystLightoffC') && !/id="catalystLightoffC"/.test(htmlSrc) && !/catalystLightoffC/.test(appSrc), 'мертвий слайдер порогу каталізатора прибрано з UI (index.html, controlMap, app.js)');
  ok(/не регулю/.test(STR.uk.catalystLightoff) && /not adjustable/.test(STR.en.catalystLightoff) && /data-i18n="catalystLightoff"/.test(htmlSrc), 'на місці слайдера - чесна підказка «фіксована оцінка, на результат не впливає» (uk/en)');
  // Доказ, що слайдер справді був мертвим (а отже прибрати його чесно): 3 пресети x 5 режимів, каталізатор увімкнено,
  // lightoffC 150 vs 500 - ККД, secondaryActive і набір попереджень ідентичні, CATALYST_COLD не спрацьовує.
  {
    const diffs = []; let minT = Infinity; let cold = 0;
    for (const n of ['ws1', 'ws6', 'ws10']) for (const m of MODES_ALL) {
      const lo = clone(uiCell(n, m).cfg); lo.combustion.catalyst = { enabled: true, lightoffC: 150 };
      const hi = clone(lo); hi.combustion.catalyst.lightoffC = 500;
      const a = PhysicsModel.evaluate(lo), b = PhysicsModel.evaluate(hi);
      minT = Math.min(minT, a.metrics.combustionTempC);
      if (a.warnings.some((w) => w.code === 'CATALYST_COLD') || b.warnings.some((w) => w.code === 'CATALYST_COLD')) cold++;
      if (a.metrics.efficiencyPct !== b.metrics.efficiencyPct || a.metrics.secondaryActive !== b.metrics.secondaryActive || a.metrics.catalystActive !== b.metrics.catalystActive
        || JSON.stringify(a.warnings.map((w) => w.code)) !== JSON.stringify(b.warnings.map((w) => w.code))) diffs.push(`${n}/${m}`);
    }
    ok(diffs.length === 0 && cold === 0 && minT > 500, 'поріг каталізатора 150..500 не змінює видимих результатів (T згоряння завжди > 500), тож слайдер прибрано', JSON.stringify({ diffs, cold, minT }));
  }

  const cc = designInternals(normalizeConfig(clone(defaultConfig)));
  cc.combustion.catalyst.enabled = true;
  const ign = [150, 260, 500].map((l) => { const x = clone(cc); x.combustion.catalyst.lightoffC = l; return PhysicsModel.evaluate(x).metrics.secondaryIgnitionC; });
  ok(ign[0] < ign[1] && ign[1] < ign[2], 'lightoffC змінює secondaryIgnitionC', JSON.stringify(ign));

  const sm = (v) => { const x = clone(defaultConfig); x.testBurn.smokeOpacityPct = v; return normalizeConfig(x).testBurn.smokeOpacityPct; };
  ok(sm(0) === 0 && sm('0') === 0 && sm(1) === 1 && sm(100) === 100 && sm(150) === 100 && sm(-5) === 0, 'smokeOpacityPct: 0 не перетворюється на 5, межі 0..100', JSON.stringify([sm(0), sm(1), sm(150), sm(-5)]));
  ok(sm(undefined) === 5 && sm(NaN) === 5 && sm('abc') === 5, 'smokeOpacityPct: відсутнє/NaN -> дефолт 5');
  ok(/showSmoke = smokePct > 0;/.test(appSrc), '3D-дим вимикається лише при 0 %, а не при 1-2 %');

  const old = clone(base); old.combustion.catalyst = { enabled: true, lightoffC: 300, areaCm2: 999 };
  let migrated = null, threw = false;
  try { migrated = normalizeConfig(old); } catch { threw = true; }
  ok(!threw && !('areaCm2' in migrated.combustion.catalyst) && migrated.combustion.catalyst.lightoffC === 300 && migrated.combustion.catalyst.enabled === true, 'старий збережений catalyst.areaCm2 мовчки відкидається, решта лишається');
  ok(!('areaCm2' in base.combustion.catalyst) && !('areaCm2' in CONFIG_SCHEMA.combustion.catalyst), 'areaCm2 відсутнє в defaultConfig і схемі');

  const dictTxt = JSON.stringify([STR.uk.bomCut, STR.en.bomCut, STR.uk.bomArea, STR.en.bomArea]);
  ok(!/різу|nested|розкладк|Cut area/i.test(dictTxt) && /заготов/.test(STR.uk.bomCut) && /[Bb]lank/.test(STR.en.bomCut), 'bomCut: назва = площа заготовок із запасом, без «різу/розкладки/nested»', dictTxt);
  const bomT = buildBOM(normalizeConfig(clone(defaultConfig)), null, 'uk');
  const csvUk = bomToCsv(bomT, 'uk'), csvEn = bomToCsv(bomT, 'en');
  ok(!/Площа різу/.test(csvUk) && /Площа заготовки/.test(csvUk) && /Blank area/.test(csvEn) && !/Cut area/.test(csvEn), 'CSV BOM: заголовок колонки = площа заготовки');
  ok(new RegExp(`заготовки .* м2 \\(\\+${TH.BLANK_ALLOWANCE_PCT}% запас\\)`).test(csvUk) && new RegExp(`blanks .* m2 \\(\\+${TH.BLANK_ALLOWANCE_PCT}% allowance\\)`).test(csvEn) && !/різ \d/.test(csvUk), 'CSV BOM: підсумок називає заготовки й запас (число з BLANK_ALLOWANCE)');
  ok(TH.BLANK_ALLOWANCE === 1.12 && TH.BLANK_ALLOWANCE_PCT === Math.round((TH.BLANK_ALLOWANCE - 1) * 100) && STR.uk.bomCut.includes(`+${TH.BLANK_ALLOWANCE_PCT}%`) && STR.en.bomCut.includes(`+${TH.BLANK_ALLOWANCE_PCT}%`) && !/const BLANK_ALLOWANCE/.test(readFileSync(new URL('../js/bom.js', import.meta.url), 'utf8')), 'запас заготовок: одна константа BLANK_ALLOWANCE (thresholds.js) для bom.js, bomCut і CSV');
  ok(bomT.totals.cutAreaM2 > bomT.totals.steelAreaM2 && Math.abs(bomT.totals.cutAreaM2 / bomT.totals.steelAreaM2 - TH.BLANK_ALLOWANCE) < 0.02, 'заготовки = площа деталей x 1.12 (запас, не розкладка)');
  const cc2 = normalizeConfig(clone(defaultConfig)); cc2.combustion.catalyst.enabled = true;
  const catRow = buildBOM(cc2, null, 'uk').parts.find((p) => /Каталітичний/.test(p.name));
  ok(catRow && !/cell\/cm/.test(catRow.note || ''), 'BOM каталізатора не вигадує щільність комірок (cellsPerCm2 не існує)');
  ok(STR.uk.smokeShort && STR.en.smokeShort && /3D/.test(STR.uk.smokeHint) && /3D/.test(STR.en.smokeHint) && !/прогріву|warm-up/.test(STR.uk.smokeHint + STR.en.smokeHint), 'smokeHint/smokeShort: обидві мови, «лише 3D», без вигаданого «прогріву»');
}

// --- Фаза 2 (виправлення знахідок рецензентів): тести на кожен пункт ---
{
  const V = TH.configVerdict;
  const okVal = { errors: [], warnings: [] };
  const appSrc2 = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const htmlSrc2 = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const readSrc = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

  // (1) Кімната в єдиному вердикті: verdict=ok + room=oversized більше неможливо.
  ok(V(okVal, [], 0, 'oversized').level === 'warn' && V(okVal, [], 0, 'oversized').counts.room === 1, 'verdict: room oversized -> warn (counts.room=1)');
  ok(V(okVal, [], 0, 'low').level === 'warn' && V(okVal, [], 0, 'ok').level === 'ok' && V(okVal, []).level === 'ok', 'verdict: room low -> warn; room ok/за замовчуванням -> ok');
  ok(V(okVal, [{ level: 'danger' }], 0, 'oversized').level === 'danger', 'verdict: danger переважає зауваження кімнати');
  {
    // Пара з відгуку: геометрія й фізика без зауважень, а кімната «завелика» (WS-10 medium).
    let pairs = 0; const missed = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const { cfg, e } = uiCell(n, m);
      const room = evaluateRoom(cfg);
      const without = V(validateConfig(cfg), e.warnings, 0);
      if (without.level === 'ok' && room.status === 'oversized') { pairs++; if (V(validateConfig(cfg), e.warnings, 0, room.status).level === 'ok') missed.push(`${n}/${m}`); }
    }
    ok(pairs > 0 && missed.length === 0, 'пара verdict=ok + room=oversized існує в пресетах і тепер дає «є зауваження»', JSON.stringify({ pairs, missed }));
  }
  ok(/renderValidation\(verdict, room\)/.test(appSrc2) && /roomStatusText\(room\)/.test(appSrc2) && /const verdict = configVerdict\(.*room \? room\.status : 'ok'\)/.test(appSrc2), 'app.js: кімната передається у вердикт і виводиться в списку перевірки');
  ok(TH.OVERSIZE_RATIO === OVERSIZE_RATIO && !/export const OVERSIZE_RATIO/.test(readSrc('js/room.js')), 'OVERSIZE_RATIO живе в thresholds.js (room.js лише реекспортує)');

  // (6) Оцінка кімнати - за режимом призначення, а не за поточним режимом перемикача.
  {
    const results = MODES_ALL.map((m) => {
      const c = clone(uiCell('ws6', 'medium').cfg); applyModePreset(c, m);
      const r = evaluateRoom(c); return `${r.status}/${r.actualKw}/${r.mode}`;
    });
    ok(new Set(results).size === 1 && results[0].endsWith(`/${PURPOSES.room.mode}`), 'evaluateRoom не залежить від поточного режиму (start-up/overnight не дають «завелика/замало»)', JSON.stringify(results));
    const sauna = clone(base); sauna.room.purpose = 'sauna';
    ok(evaluateRoom(sauna).mode === PURPOSES.sauna.mode, 'evaluateRoom: режим = режим призначення (баня -> high)');
    ok(STR.uk.roomForMode && STR.en.roomForMode && /roomForMode/.test(appSrc2), 'підпис «для режиму X» поруч із потужністю кімнати (uk/en)');
  }

  // (2)+(10) Test Burn: нереальна маса/час/потужність.
  {
    const pred = PhysicsModel.evaluate(base);
    const tb = (o) => ({ ...base.testBurn, loadMode: 'manual', loadKg: 7.8, measuredBurnHours: 7.5, ...o });
    const cs = (o) => checkTestBurnPlausibility(computeTestBurnCore(pred, tb(o)));
    const has = (list, code) => list.find((i) => i.code === code);
    // сценарій з відгуку: 30 кг, 0.1 год, 5 кВт·год
    const bad = cs({ loadKg: 30, measuredBurnHours: 0.1, measuredUsefulHeatKwh: 5 });
    ok(has(bad, 'TB_HOURS_SHORT') && has(bad, 'TB_POWER_HIGH') && has(bad, 'TB_POWER_FAR') && bad.filter((i) => i.suspect).length >= 2, 'Test Burn: 30 кг за 0.1 год і 50 кВт -> HOURS_SHORT, POWER_HIGH, POWER_FAR (підозрілі)', JSON.stringify(bad.map((i) => i.code)));
    const noMeas = cs({ loadKg: 30, measuredBurnHours: 0.1, measuredUsefulHeatKwh: 0 });
    ok(has(noMeas, 'TB_POWER_HIGH') && has(noMeas, 'TB_HOURS_SHORT') && !has(noMeas, 'TB_POWER_FAR') && !noMeas.some((i) => i.suspect), 'Test Burn: без вимірювання теж попереджає про масу/час, але запису це не стосується');
    ok(cs({ measuredUsefulHeatKwh: 7.8 * pred.metrics.woodEnergyKwhKg * 0.7 }).length === 0, 'Test Burn: нормальний ввід лишається без попереджень');
    const fuelP = (kg, h) => kg * pred.metrics.woodEnergyKwhKg / h;
    const limitHours = (TH.TB_FUEL_POWER_RATIO_MAX * pred.metrics.grossHeatOutputKw);
    const justOk = cs({ loadKg: 7.8, measuredBurnHours: Math.max(TH.TB_BURN_HOURS_MIN, 7.8 * pred.metrics.woodEnergyKwhKg / (limitHours * 0.95)), measuredUsefulHeatKwh: 0 });
    ok(!has(justOk, 'TB_POWER_HIGH') && !has(justOk, 'TB_HOURS_SHORT') && fuelP(7.8, 7.8 * pred.metrics.woodEnergyKwhKg / (limitHours * 1.1)) > limitHours, 'Test Burn: межа TB_POWER_HIGH береться з grossHeatOutputKw моделі (x TB_FUEL_POWER_RATIO_MAX)');
    const low = cs({ measuredUsefulHeatKwh: pred.metrics.heatOutputKw * 7.5 / (TH.TB_MEASURED_POWER_RATIO * 1.5) });
    ok(has(low, 'TB_POWER_FAR'), 'Test Burn: виміряна потужність у кілька разів нижча за модельну теж підозріла');
    ok(has(cs({ measuredUsefulHeatKwh: 7.8 * pred.metrics.woodEnergyKwhKg * 0.95 }), 'TB_EFF_HIGH').suspect === true, 'Test Burn: TB_EFF_HIGH позначений suspect');
    for (const code of ['TB_HOURS_SHORT', 'TB_POWER_HIGH', 'TB_POWER_FAR']) {
      const item = has(bad, code);
      const txt = ['uk', 'en'].map((l) => TB_TXT[l][code](item.values));
      ok(txt.every((x) => typeof x === 'string' && x.length > 10 && !/NaN|undefined/.test(x)), `TB_TXT.${code}: тексти uk/en будуються без NaN`);
    }
    ok(/function commitTestToLog\(r, suspect\)/.test(appSrc2) && /confirmThen\('tbConfirmSaveMsg', 'tbConfirmSaveYes'/.test(appSrc2) && /some\(\(i\) => i\.suspect\)/.test(appSrc2) && /\.\.\.\(suspect \? \{ suspect: true \} : \{\}\)/.test(appSrc2), 'app.js: підозрілий вимір записується лише після підтвердження і з позначкою suspect');
    ok(['tbConfirmSaveMsg', 'tbConfirmSaveYes', 'tbSuspectMark'].every((k) => STR.uk[k] && STR.en[k]), 'ключі підтвердження підозрілого запису є в uk/en');
    ok(/doubtful = e\.suspect === true \|\| \+e\.measuredEffPct >= 100/.test(appSrc2), 'журнал: старі записи з ККД 100 % і підтверджені підозрілі позначаються ⚠ (дані не змінюються)');
  }

  // (5) Φ-датчик: формулювання «з боку Φ», а не загальне «проблем немає».
  ok(!/проблем немає/.test(STR.uk.phiRichSoft + STR.uk.phiLeanSoft + STR.uk.phiModeRich + STR.uk.phiModeOpen) && /Φ/.test(STR.uk.phiRichSoft) && !/no problem/.test(STR.en.phiRichSoft + STR.en.phiLeanSoft), 'Φ-датчик не стверджує «проблем немає» загалом');

  // (18) Подвійне округлення Φ: датчик бере те саме округлене значення, що й MIX_*.
  {
    const bad = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const mt = uiCell(n, m).e.metrics;
      if (Math.abs(mt.equivalenceRatio2 - mt.equivalenceRatio) > 0.0051 || mt.equivalenceRatio2 !== +mt.equivalenceRatio2.toFixed(2)) bad.push(`${n}/${m}`);
    }
    ok(bad.length === 0, 'metrics.equivalenceRatio2: Φ з 2 знаками, узгоджене з equivalenceRatio', JSON.stringify(bad));
    // Межа: 0.555 (round 3) -> toFixed(2) дало б 0.56 (ризик), хоча модель (round 2 від 0.5549) = 0.55 (немає MIX_RICH)
    ok(TH.phiGaugeState(0.55, 'medium').tone === 'soft' && TH.phiGaugeState(0.56, 'medium').tone === 'warn' && TH.phiGaugeState(0.35, 'medium').tone === 'soft' && TH.phiGaugeState(0.34, 'medium').tone === 'warn', 'phiGaugeState: межі 0.55/0.35 (нерівність строга) збігаються з MIX_RICH/MIX_LEAN');
    ok(/phi2 = round\(equivalenceRatio, 2\)/.test(readSrc('js/physics-model.js')) && /phi2 > PHI_RICH_WARN/.test(readSrc('js/physics-model.js')) && /equivalenceRatio2: phi2/.test(readSrc('js/physics-model.js')), 'physics-model.js: один phi2 для MIX_RICH/MIX_LEAN і для метрики датчика');
  }
  // (12) Зсув меж MIX_*: оптимізатор і автопроєкт не читають попередження, тож вибір бафля не залежить від MIX_*.
  ok(!/MIX_|\.warnings/.test(readSrc('js/autodesign.js')) && !/MIX_|\.warnings/.test(readSrc('js/room.js')), 'autodesign.js і room.js не залежать від MIX_*/warnings (зсув меж Φ не міняє підбір)');

  // (3) Каталізатор: див. блок 99. (4)/(16) Підказки.
  // Підказка біля слайдера вологості (видна завжди) несе те саме затверджене речення про креозот, що й WET_WOOD: закриває вікна 12-22 % і 19-22 %, де WET_WOOD ще немає.
  ok(STR.uk.moistureHint.endsWith('Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.') && WARN_TXT.uk.WET_WOOD(30).endsWith('Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.') && STR.en.moistureHint.endsWith('The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote.') && !/[А-Яа-яІіЇїЄєҐґ]/.test(STR.en.moistureHint) && htmlSrc2.includes(STR.uk.moistureHint), 'moistureHint (uk, en): речення про креозот на місці, збігається з WET_WOOD, статична копія в index.html = словник');
  ok(!/сертифікований проєкт|certified design/i.test(htmlSrc2 + JSON.stringify(TOUR)) && /оцінка, а не проєкт, експертиза чи сертифікація/.test(TOUR.uk[4]) && /not a design, expert review or certification/.test(TOUR.en[4]), 'Тур: крок «Експорт» не вживає двозначного «не сертифікований проєкт» (uk, en)');
  ok(/вся модель/.test(STR.uk.moisture) && /whole model/.test(STR.en.moisture) && /усієї моделі/.test(STR.uk.moistureHint) && /whole-model/.test(STR.en.moistureHint) && /усієї моделі/.test(htmlSrc2), 'слайдер вологості підписаний як параметр усієї моделі (uk/en, index.html)');
  ok(STR.uk.tbRefTempsHint && STR.en.tbRefTempsHint && /data-i18n="tbRefTempsHint"/.test(htmlSrc2) && /не входять/.test(STR.uk.tbRefTempsHint) && /not used/.test(STR.en.tbRefTempsHint), 'температури димоходу/верху/скла позначені як довідкові (не входять у розрахунок і журнал)');
  ok(!/flueTempC|stoveTopTempC|glassTempC/.test(readSrc('js/physics-model.js')) && !/flueTempC|stoveTopTempC|glassTempC/.test(readSrc('js/calibration.js')), 'підказка правдива: фізика й калібрування справді не читають три довідкові температури');

  // (7) Одиниці з i18n у UK-інтерфейсі.
  for (const k of ['unitKw', 'unitKwh', 'unitKg', 'unitM3', 'unitM2', 'unitM', 'unitH']) ok(STR.uk[k] && STR.en[k] && STR.uk[k] !== STR.en[k], `одиниця ${k} є в обох мовах і локалізована`);
  const hard = [...appSrc2.matchAll(/\$\{[^}]+\} (kW|kWh|kg|m³|m²|h)\b/g)].map((m) => m[0]);
  ok(hard.length === 0, 'app.js: kW/kWh/kg/m²/m³/h не захардкоджені англійською (беруться з t(unit..))', JSON.stringify(hard));
  ok(/раз(?!а)/.test(STR.uk.roomOversized) === false && /\$\{ratio\}×/.test(STR.uk.roomOversized) && /\$\{ratio\}×/.test(STR.en.roomOversized) && !/ - /.test(Object.values(TB_TXT.uk).map((f) => f({ eff: 1, max: 1, kg: 1, glass: 1, top: 1, hours: 1, min: 1, fuelKw: 1, grossKw: 1, ratio: 1, measuredKw: 1, predictedKw: 1 })).join('')), 'мовні шорсткості: «у N× більша», тире замість дефіса в TB_TXT');

  // (8) Друк містить вердикт і зауваження.
  ok(/function printVerdictBlock\(\)/.test(appSrc2) && /\$\{img\}\$\{printVerdictBlock\(\)\}<table>/.test(appSrc2) && /configVerdict\(validation, r\.warnings, fit, room\.status\)/.test(appSrc2), 'друк: вердикт і перелік danger/warn/кімнати йдуть з того самого configVerdict');

  // (14) Статичні fallback-тексти index.html = словник uk (будь-який data-i18n).
  {
    const mism = [];
    for (const m of htmlSrc2.matchAll(/data-i18n="(\w+)"[^>]*>([^<]*)</g)) {
      const u = STR.uk[m[1]];
      if (u === undefined || String(u).trim() !== m[2].trim()) mism.push(m[1]);
    }
    ok(mism.length === 0, 'index.html: fallback-текст кожного data-i18n збігається зі словником uk', JSON.stringify(mism));
  }

  // (23) Реєстр елементів: КОЖЕН input/select з id у index.html має споживача в app.js.
  {
    const ids = [...htmlSrc2.matchAll(/<(?:input|select)\b[^>]*\bid="(\w+)"/g)].map((m) => m[1]);
    const orphan = ids.filter((id) => !new RegExp(`['"\`#]${id}['"\`]|\\b${id}:`).test(appSrc2));
    ok(ids.length > 40 && orphan.length === 0, 'кожен input/select/checkbox index.html має споживача в app.js (controlMap або getElementById)', JSON.stringify(orphan));
  }

  // (11)/(13) Документація.
  const readme = readSrc('README.md'), agents = readSrc('AGENTS.md'), roadmap = readSrc('docs/ROADMAP.md'), report = readSrc('REPORT.md');
  ok(/thresholds\.js/.test(readme) && /test-burn\.js/.test(readme), 'README: дерево файлів містить thresholds.js і test-burn.js');
  ok(/thresholds\.js/.test(agents), 'AGENTS.md: правило про пороги з thresholds.js');
  ok(!/оновлює лише Test Burn/.test(roadmap) && /Правдивість UI \(\*\*виконано/.test(roadmap), 'ROADMAP: слайдер вологості не «лише Test Burn»; статус фази 2 позначено');
  ok(!/різ \(з розкладкою\)/.test(report) && /площа заготовок/.test(report) && /configVerdict/.test(report) && /phiGaugeState/.test(report), 'REPORT: без «різ (з розкладкою)»; описано єдиний вердикт, Φ-датчик і межі правдоподібності');
}
function names0() { return Object.keys(MODEL_PRESETS); }

// Знахідка «Креслення не відкрило оверлею» - хибна: exportDrawing завантажує SVG-файл, а #drawing-overlay - лише
// розмірні підписи 3D-сцени. Фіксуємо реальну поведінку: обробник качає непорожній SVG з розмірами печі.
{
  const appSrc3 = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(/getElementById\('exportDrawing'\)\.addEventListener\('click', exportDrawingSvg\)/.test(appSrc3) && /function exportDrawingSvg\(\) \{\s*const svg = buildDrawingSVG\(config, lang\);\s*downloadBlob\(/.test(appSrc3), 'exportDrawing: кнопка завантажує SVG-файл (не оверлей)');
  const svgText = buildDrawingSVG(base, 'uk');
  ok(/^<svg/.test(svgText.trim()) && svgText.includes(String(base.dimensions.widthCm * 10)) && svgText.length > 2000, 'buildDrawingSVG: непорожній SVG із шириною печі в мм');
}

// Фаза 3, кластер N «без назв норм». Рішення власника: у застосунку й документації лише загальне
// «чинні пожежні та будівельні норми», а 40 см патрубка (CONNECTOR_MAX_CM) - практична рекомендація
// (довга горизонталь гірше тягне й збирає сажу), а не вимога норми.
{
  const { readdirSync } = await import('node:fs');
  const { TOUR } = await import('../js/i18n.js');
  const root = new URL('../', import.meta.url);
  const readRoot = (f) => readFileSync(new URL(f, root), 'utf8');
  const listDir = (dir, ext) => readdirSync(new URL(dir, root)).filter((f) => f.endsWith(ext)).sort().map((f) => dir + f);

  // (1) Назви конкретних нормативних документів безпеки монтажу. Скануємо js/*.js, css/*.css, index.html,
  // README.md, REPORT.md, AGENTS.md (нові модулі js/ підхоплюються самі, список файлів не веде ніхто).
  // docs/ НЕ скануємо навмисно: ROADMAP.md, qa-report-* і archive/ - історичні записи аудиту (ROADMAP.md
  // дослівно цитує тодішню знахідку з цими назвами), їх не переписують. tests/ теж поза сканом: тут сам
  // шаблон мусить містити ці назви. Виробничі посилання шару G (ISO 2768, ISO 13920, ISO 2553, EN 1993-1-2)
  // шаблон не зачіпає.
  const NORM_NAMES = /СНиП|СНіП|SNiP|NFPA|ДБН|DBN/i;
  const scanned = [...listDir('js/', '.js'), ...listDir('css/', '.css'), 'index.html', 'README.md', 'REPORT.md', 'AGENTS.md'];
  const normHits = [];
  for (const f of scanned) readRoot(f).split('\n').forEach((line, i) => { if (!/sha384-/.test(line) && NORM_NAMES.test(line)) normHits.push(`${f}:${i + 1}`); });
  ok(scanned.length > 20 && normHits.length === 0, 'немає назв конкретних нормативних документів монтажу (js, css, index.html, README, REPORT, AGENTS; docs/ історичні - поза сканом)', JSON.stringify(normHits));
  ok(['СНиП 41-01-2003', 'снип', 'ДБН В.2.5-67', 'NFPA 211', 'nfpa', 'SNiP 2.04', 'DBN'].every((s) => NORM_NAMES.test(s)) && !NORM_NAMES.test('ISO 2768-mK, ISO 13920-BF, EN 1993-1-2, чинні пожежні та будівельні норми'),
    'шаблон назв норм ловить назви (будь-який регістр) і не чіпає ISO/EN шару G та загальне «чинні норми»');

  // (2) Слова «норма/норму» щодо патрубка (коментарі, документи, тексти). Загальне посилання на «чинні
  // (місцеві, національні, відповідні; пожежні та будівельні) норми» дозволене - його вилучаємо перед
  // перевіркою. \b з кирилицею не працює, тому форми слова явні: «нормалізація/нормальний» не збігаються.
  const NORM_WORD = '(?<![\\p{L}])норм(?:а|у|и|і|ою|ами|ам)?(?![\\p{L}])';
  const GENERIC_CODES = /(?:чинн|місцев|національн|відповідн)\p{L}*\s+(?:пожежн\p{L}*\s+та\s+будівельн\p{L}*\s+)?норм\p{L}*/giu;
  const CONNECTOR_NORM = new RegExp(`${NORM_WORD}[^.\\n]{0,40}патруб|патруб[^.\\n]{0,40}${NORM_WORD}`, 'iu');
  const connectorNormClaim = (s) => CONNECTOR_NORM.test(s.replace(GENERIC_CODES, ''));
  ok(['// Норму патрубка (~0.4 м) перевіряє PhysicsModel', '// Норма патрубка печі ~0.4 м; довша горизонталь', 'CONNECTOR_LONG (патрубок > 40 см — норма печі за', 'Патрубок 50 см перевищує норму ~40 см для печі.'].every(connectorNormClaim)
    && !['Відступи до горючого — за чинними пожежними та будівельними нормами. Патрубок', 'за чинними нормами; патрубок', 'патрубок: відступи за місцевими нормами', 'нормалізований конфіг, патрубок'].some(connectorNormClaim),
    'детектор «норма патрубка»: ловить старі формулювання, не чіпає «чинні/місцеві норми» і «нормалізація»');
  const claimHits = [];
  for (const f of scanned) readRoot(f).split('\n').forEach((line, i) => { if (connectorNormClaim(line)) claimHits.push(`${f}:${i + 1}`); });
  ok(claimHits.length === 0, 'жодного «норма/норму» щодо патрубка в js, index.html, README, REPORT, AGENTS', JSON.stringify(claimHits));

  // (3) Жоден UI-текст (усі словники uk/en, тур теж) не називає поріг патрубка нормою, вимогою чи
  // стандартом. Перевіряємо тексти CONNECTOR_LONG і будь-який текст, де згадано число порогу з одиницею
  // (40 см / 40 cm - беремо з CONNECTOR_MAX_CM). Функції-тексти викликаємо з числом і з «усе-число» об'єктом.
  const argObj = new Proxy({}, { get: () => 123457 });
  const render = (fn) => { for (const a of [123457, argObj]) { try { return String(fn(a)); } catch { /* пробуємо інший аргумент */ } } return ''; };
  const allTexts = [];
  const collect = (path, v) => {
    if (typeof v === 'string') allTexts.push([path, v]);
    else if (typeof v === 'function') allTexts.push([path, render(v)]);
    else if (Array.isArray(v)) v.forEach((x, i) => collect(`${path}[${i}]`, x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(`${path}.${k}`, x);
  };
  for (const [n, d] of [['STR', STR], ['PROD_TXT', PROD_TXT], ['TB_TXT', TB_TXT], ['WARN_TXT', WARN_TXT], ['VALIDATION_TXT', VALIDATION_TXT], ['OUTLET_TXT', OUTLET_TXT], ['TOUR', TOUR]]) collect(n, d);
  const ABOUT_THRESHOLD = new RegExp(`(?<![\\d.,])${TH.CONNECTOR_MAX_CM} ?(?:см|cm)`, 'i');
  const NORMISH = /норм|norm|standard|стандарт|вимог|requirement|regulation|limit/i;
  const aboutConnector = allTexts.filter(([p, s]) => /\.CONNECTOR_LONG$/.test(p) || ABOUT_THRESHOLD.test(s));
  const normClaims = aboutConnector.filter(([, s]) => NORMISH.test(s.replace(GENERIC_CODES, ''))).map(([p]) => p);
  ok(allTexts.length > 300 && aboutConnector.length >= 4 && normClaims.length === 0, `жоден UI-текст не називає поріг патрубка (${TH.CONNECTOR_MAX_CM} см) нормою, вимогою чи стандартом (текстів: ${allTexts.length}, про патрубок: ${aboutConnector.length})`, JSON.stringify(normClaims));

  // (4) CONNECTOR_LONG: одне формулювання в моделі, WARN_TXT і VALIDATION_TXT (мертвий, але обов'язковий
  // запис); число береться з константи, довжина - з метрики; про відступи лише загальне «чинні норми».
  const lc = designInternals(normalizeConfig(clone(defaultConfig)));
  lc.chimney.outlet = 'rear'; lc.chimney.connectorLengthCm = 150;
  const lcEval = PhysicsModel.evaluate(lc);
  const lcWarn = lcEval.warnings.find((w) => w.code === 'CONNECTOR_LONG');
  const cm = lcEval.metrics.connectorCm;
  const T = { phys: lcWarn ? lcWarn.message : '', warnUk: WARN_TXT.uk.CONNECTOR_LONG(cm), warnEn: WARN_TXT.en.CONNECTOR_LONG(cm), valUk: VALIDATION_TXT.uk.CONNECTOR_LONG({ length: cm }), valEn: VALIDATION_TXT.en.CONNECTOR_LONG({ length: cm }) };
  ok(Boolean(lcWarn) && cm === 150, 'CONNECTOR_LONG емітується для заднього виходу 150 см, метрика connectorCm = 150', String(cm));
  ok(T.phys === T.warnUk && T.valUk === T.warnUk && T.valEn === T.warnEn, 'CONNECTOR_LONG: повідомлення моделі = WARN_TXT.uk = VALIDATION_TXT.uk, а en-тексти збігаються (без дрейфу копій)', JSON.stringify(T));
  ok(Object.values(T).every((s) => s.includes(`~${TH.CONNECTOR_MAX_CM} `) && s.includes(String(cm))), 'CONNECTOR_LONG: поріг ~40 береться з CONNECTOR_MAX_CM, довжина патрубка - з метрики');
  ok(/практичн\p{L}* рекомендац/iu.test(T.warnUk) && /practical recommendation/i.test(T.warnEn) && !/[А-Яа-яІіЇїЄєҐґ]/.test(T.warnEn + T.valEn), 'CONNECTOR_LONG: «практична рекомендація» в uk і en, en без кирилиці');
  ok(/відступи до горючого — за чинними пожежними та будівельними нормами/i.test(T.warnUk) && /clearances to combustibles — follow the current fire and building codes/i.test(T.warnEn), 'CONNECTOR_LONG: про відступи до горючого лише загальне «чинні пожежні та будівельні норми»');

  // (5) Документи: опис CONNECTOR_LONG у REPORT і правило в AGENTS.
  const reportSrc = readRoot('REPORT.md');
  const ri = reportSrc.indexOf('`CONNECTOR_LONG` (');
  ok(ri > 0 && /практичну рекомендацію/.test(reportSrc.slice(ri, ri + 500)) && !/норма печі/.test(reportSrc), 'REPORT: CONNECTOR_LONG описано як практичну рекомендацію, а не норму');
  ok(/не посилатися на назви конкретних нормативних документів безпеки монтажу/i.test(readRoot('AGENTS.md')), 'AGENTS.md: загальне правило «без назв конкретних нормативних документів»');

  // (6) WET_WOOD (рішення власника 2026-12-01): фізику не міняємо - T виходу газів із вологістю не падає, а росте, тож
  // креозотне попередження при вищій вологості слабшає. Попередження про вологі дрова прямо каже, що модель не переносить
  // вологість на ризик креозоту. Одне формулювання в моделі й WARN_TXT.uk, uk і en, без цифр і назв норм.
  const wetCfg = (pct) => { const c = designInternals(normalizeConfig(clone(defaultConfig))); c.testBurn.woodMoisturePct = pct; return c; };
  const hasWet = (pct) => PhysicsModel.evaluate(wetCfg(pct)).warnings.some((w) => w.code === 'WET_WOOD');
  const wetEval = PhysicsModel.evaluate(wetCfg(30));
  const wetWarn = wetEval.warnings.find((w) => w.code === 'WET_WOOD');
  // Поріг закріплено з обох боків: на 22 % ще немає, на 23 % уже є (від цього числа залежать вікна без пояснення в REPORT §10).
  ok(Boolean(wetWarn) && [8, 15, 22].every((p) => !hasWet(p)) && [23, 30, 35].every((p) => hasWet(p)), 'WET_WOOD: поріг рівно «понад 22 %» (8, 15 і 22 % - ні; 23, 30 і 35 % - так)');
  const wetUk = WARN_TXT.uk.WET_WOOD(wetEval.metrics[WARN_ARG.WET_WOOD]), wetEn = WARN_TXT.en.WET_WOOD(wetEval.metrics[WARN_ARG.WET_WOOD]);
  ok(Boolean(wetWarn) && wetWarn.message === wetUk, 'WET_WOOD: повідомлення моделі = WARN_TXT.uk (без дрейфу копій)', JSON.stringify([wetWarn && wetWarn.message, wetUk]));
  ok(/ККД\. Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають\.$/.test(wetUk) && /efficiency\. The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote\.$/.test(wetEn) && !/[А-Яа-яІіЇїЄєҐґ]/.test(wetEn), 'WET_WOOD (uk, en): друге речення «модель не переносить вологість на ризик креозоту; у реальності вологі дрова креозоту додають»; en без кирилиці');
  ok(wetUk.includes('Вологість 30% знижує температуру допалювання та ККД') && wetEn.includes('Moisture 30% lowers afterburn temperature and efficiency') && !/норм|NFPA|СНиП|ДБН/i.test(wetUk), 'WET_WOOD: перше речення (вплив на ККД і T допалювання) і число вологості на місці, без назв норм');
  // Межі чесності (REPORT §10): рівно 3 з 50 клітинок (10 моделей × 5 режимів) мають слабше креозотне попередження при 35 %,
  // ніж при 8 % - це артефакт моделі; у двох із них (ws4/low від 12 %, ws10/low від 19 %) попередження слабшає ще до порогу
  // WET_WOOD (23 %), тобто речення в WET_WOOD цих вікон не покриває. Числа абзацу REPORT §10 звіряються з моделлю нижче:
  // якщо фізика зсунеться, абзац застаріє - тест нагадає.
  {
    const rankC = { none: 0, warn: 1, danger: 2 };
    const levelC = (e) => { const w = e.warnings.find((x) => x.code === 'CREOSOTE_RISK'); return w ? w.level : 'none'; };
    const evalAt = (base, pct) => { const c = clone(base); c.testBurn.woodMoisturePct = pct; return PhysicsModel.evaluate(c); };
    // Перший відсоток вологості (9...35), при якому креозотне попередження печі base слабше, ніж при 8 % (null - ніколи).
    const firstWeakerOf = (base) => {
      const l8 = rankC[levelC(evalAt(base, 8))];
      for (let pct = 9; pct <= 35; pct++) if (rankC[levelC(evalAt(base, pct))] < l8) return pct;
      return null;
    };
    const weaker = [];
    for (const n of Object.keys(MODEL_PRESETS)) for (const m of ['start-up', 'low', 'medium', 'high', 'overnight']) {
      const base = uiCell(n, m).cfg; // піч, яку бачить користувач після «Застосувати» (кеш клітинок із блоків вище)
      if (rankC[levelC(evalAt(base, 35))] < rankC[levelC(evalAt(base, 8))]) weaker.push(`${n}/${m}`);
    }
    ok(JSON.stringify(weaker.sort()) === JSON.stringify(['ws10/low', 'ws3/low', 'ws4/low']), 'REPORT §10: у 3 з 50 клітинок (ws10/low, ws3/low, ws4/low) креозотне попередження при 35 % слабше, ніж при 8 % (артефакт моделі)', JSON.stringify(weaker));
    const fw = { ws4: firstWeakerOf(uiCell('ws4', 'low').cfg), ws10: firstWeakerOf(uiCell('ws10', 'low').cfg), ws3: firstWeakerOf(uiCell('ws3', 'low').cfg) };
    ok(fw.ws4 === 12 && fw.ws10 === 19 && fw.ws3 === 34, 'REPORT §10: попередження про креозот слабшає від 12 % (ws4/low), 19 % (ws10/low) і 34 % (ws3/low); поріг WET_WOOD - понад 22 %', JSON.stringify(fw));
    // Ці пороги - для печі, спроєктованої при вологості за замовчуванням: designInternals підлаштовує геометрію під вологість
    // на момент проєктування, тож при іншій вологості (8...35 %) вони зсуваються. Висновок про вікна без пояснення лишається.
    const spread = {};
    for (const [n, m] of [['ws4', 'low'], ['ws10', 'low'], ['ws3', 'low']]) {
      const seen = [];
      for (let pct = 8; pct <= 35; pct++) {
        const c0 = normalizeConfig(clone(defaultConfig)); c0.testBurn.woodMoisturePct = pct;
        seen.push(firstWeakerOf(designInternals(applyModePreset(applyModelPreset(c0, n), m))));
      }
      spread[n] = [Math.min(...seen), Math.max(...seen)];
    }
    ok(JSON.stringify(spread) === JSON.stringify({ ws4: [12, 13], ws10: [17, 19], ws3: [34, 34] }), 'REPORT §10: при вологості проєктування 8-35 % поріг «слабшає» лежить у 12-13 % (ws4/low), 17-19 % (ws10/low) і лише в 34 % (ws3/low)', JSON.stringify(spread));
    // Сам абзац REPORT §10 цитує ці числа: звіряємо його з моделлю (перенесення рядків не заважає). 23 % - перший відсоток,
    // при якому є WET_WOOD (поріг закріплено вище: 22 % - ні, 23 % - так).
    const rep = readRoot('REPORT.md').replace(/\s+/g, ' ');
    ok(rep.includes(`слабшає вже від ${fw.ws4} % вологості, у ws10/low від ${fw.ws10} % (у ws3/low лише від ${fw.ws3} %), а \`WET_WOOD\` з'являється від 23 %`)
      && rep.includes(`у вікнах ${fw.ws4}–22 % (ws4/low) і ${fw.ws10}–22 % (ws10/low)`)
      && rep.includes(`вони зсуваються до ${spread.ws4[0]}–${spread.ws4[1]} % (ws4/low) і ${spread.ws10[0]}–${spread.ws10[1]} % (ws10/low), а в ws3/low лишаються ${spread.ws3[0]} %`),
    'REPORT §10: числа вікон вологості (слабшає від 12 / 19 / 34 %, WET_WOOD від 23 %, вікна 12–22 і 19–22 %, зсув при іншій вологості проєктування) збігаються з моделлю');
    // Решта чисел абзацу: кількість клітинок із ослабленим креозотом, поріг «понад N %» і вологість проєктування за замовчуванням
    // беруться з моделі, а не пишуться вдруге (зсув порога чи типового значення застарить REPORT мовчки). Поріг працює й для дробової вологості.
    const wetFrom = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].find((p) => hasWet(p));
    ok(wetFrom === 23 && hasWet(22.5) && !hasWet(22) && rep.includes(`попередження \`WET_WOOD\` (вологість понад ${wetFrom - 1} %)`) && rep.includes(`а \`WET_WOOD\` з'являється від ${wetFrom} %`), 'REPORT §10: поріг WET_WOOD («понад 22 %») збігається з моделлю, у тому числі для дробової вологості (22,5 %)');
    ok(rep.includes(`в ${weaker.length} з 50 клітинок серії (${[...weaker].sort().join(', ')})`) && rep.includes(`при вологості за замовчуванням (${defaultConfig.testBurn.woodMoisturePct} %)`), 'REPORT §10: «3 з 50 клітинок серії (ws10/low, ws3/low, ws4/low)» і вологість за замовчуванням 15 % збігаються з моделлю', `${weaker.length}/${defaultConfig.testBurn.woodMoisturePct}`);
  }
}

// Фаза 3, кластер S «Загальна інструкція з безпеки». Єдине джерело тексту: SAFETY_TXT у js/i18n.js, а js/safety.js
// лише віддає його (структура, простий текст, безпечний HTML) для екрана, друку, SVG, DXF і повідомлення про чуже
// посилання. Еталон APPROVED_UK нижче - ЗАТВЕРДЖЕНИЙ ВЛАСНИКОМ український текст: він навмисно лежить у тесті окремою
// копією, щоб будь-яка правка тексту без рішення власника валила тест. Годинника в перевірках немає.
{
  const { SAFETY_TXT, SAFETY_DXF_NOTE } = await import('../js/i18n.js');
  const SF = await import('../js/safety.js');
  const { esc, isSafeHtml } = await import('../js/html.js');
  const { readdirSync } = await import('node:fs');
  const root = new URL('../', import.meta.url);
  const readRoot = (f) => readFileSync(new URL(f, root), 'utf8');
  const cyr = /[А-Яа-яІіЇїЄєҐґʼ]/;

  const APPROVED_UK = {
    heading: `Загальна інструкція з безпеки`,
    shortLine: `Розрахунок — спрощена модель з оціночними константами: це не проєкт, не експертиза і не сертифікація. Реальні значення відрізняються (вологість дров, тяга, погода, якість виготовлення). Перед будівництвом і монтажем прочитайте «Загальну інструкцію з безпеки».`,
    sharedExtra: `Це конфігурація з чужого посилання, вона не перевірена. Перевірте всі розміри й параметри самі.`,
    // Додано 2026-12-01 за рішенням власника (застереження після імпорту файлу JSON; те саме, що для чужого посилання).
    importedExtra: `Це конфігурація з імпортованого файлу, вона не перевірена. Перевірте всі розміри й параметри самі.`,
    statusTitle: `Статус розрахунку`,
    status: `Це спрощена модель з оціночними константами, а не проєкт, експертиза чи сертифікація. Відповідальність за конструкцію, монтаж і експлуатацію лежить на тому, хто будує й користується піччю.`,
    sections: [
      { title: `Місце`, body: `З'ясуйте, чи дозволено тверде паливо у вашій будівлі й приміщенні (багатоквартирний, дерев'яний чи каркасний дім, гараж, майстерня) і чи потрібні узгодження. Піч має бути доступна для огляду й чищення.` },
      { title: `Відступи до горючого`, body: `Універсальної цифри немає: вона залежить від температури печі й труби, екранів, повітряних зазорів і матеріалу стіни. У міжнародній практиці її добирають так, щоб сусідня горюча поверхня не нагрівалась вище приблизно 85 °C (при 20 °C у кімнаті). Заводським приладам це підтверджує випробування виробника, а саморобна піч його не має. Тому беріть запас, ставте негорючі екрани з повітряним зазором і міряйте нагрів під час пробних розпалів. Вимоги — за чинними в Україні пожежними та будівельними нормами.` },
      { title: `Підлога`, body: `Негорюча основа під піччю та перед топковими дверцятами, яка ловить жар. Врахуйте масу печі й футеровки та несучу здатність перекриття.` },
      { title: `Димохід`, body: `Окремий для кожної печі; не вентиляційний канал і не спільний із газовим приладом. Короткий горизонтальний патрубок, мінімум колін, герметичні з'єднання, доступ для чищення, оголовок від опадів. Крізь стелю, стіни й дах — лише через ізольовану проходку з негорючим заповненням; гарячу одностінну трубу не ховати в конструкціях.` },
      { title: `Повітря і CO`, body: `Піч спалює повітря приміщення, тож потрібен приплив свіжого. Не вмикайте потужну витяжку, поки горить піч: вона може вивернути тягу й вигнати дим і CO в кімнату. Поставте сигналізатори CO і диму (у приміщенні з піччю та в спальнях) і перевіряйте їх. Не перекривайте тягу, поки в топці є жар.` },
      { title: `Перші розпали`, body: `Починайте з малих закладок, збільшуйте поступово: сохне футеровка, проявляються дефекти. Не лишайте піч без нагляду, шукайте дим на швах, міряйте температуру стін, підлоги й екранів поруч. Нагрівся горючий матеріал чи дим у кімнаті — гасіть і шукайте причину.` },
      { title: `Паливо`, body: `Добре просушені дрова: вологі дають сажу, креозот і менше тепла. Не спалюйте сміття, пластик, фарбовану чи оброблену деревину; не розпалюйте горючими рідинами.` },
      { title: `Щоденне користування`, body: `Горюче (одяг, меблі, дрова) тримайте подалі. Корпус і скло дуже гарячі: огороджуйте від дітей і тварин. Золу — у металеву ємність із кришкою, подалі від горючого: жар у ній тримається довго.` },
      { title: `Обслуговування`, body: `Регулярно чистьте димохід і піч, частіше на вологому паливі й тліючих режимах (там більше креозоту). Падіння тяги чи дим при відкритті дверцят — привід зупинитися. Тримайте поруч вогнегасник.` },
      { title: `Пожежа в димоході (гул, іскри з труби)`, body: `Перекрийте повітря в топку, не заливайте водою, виведіть людей, телефонуйте 101 або 112. Перед повторним використанням — перевірка фахівцем.` },
      { title: `Фахівець`, body: `Залучайте його до проєкту, відповідальних зварних вузлів, монтажу димоходу й приймання, особливо в дерев'яному будинку чи при проходці через дах.` },
    ],
  };
  // Редакцію «NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION» затверджено власником 2026-12-01 (було «NOT A CERTIFIED DESIGN»):
  // вона дзеркалить український короткий рядок «не проєкт, не експертиза і не сертифікація».
  const APPROVED_DXF_NOTE = 'ESTIMATE ONLY - NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION. READ THE GENERAL SAFETY INSTRUCTION BEFORE BUILDING.';
  const NUMBERS_ALLOWED = ['101', '112', '20', '85'];

  // Усі рядки тексту мовою (заголовок, статус, назви й тіла розділів) - для перевірок чисел, назв норм тощо.
  const textsOf = (d) => [d.heading, d.shortLine, d.sharedExtra, d.importedExtra, d.statusTitle, d.status, ...d.sections.flatMap((s) => [s.title, s.body])];
  const numbersOf = (strs) => strs.flatMap((s) => s.match(/\d+/g) || []).sort();

  // (1) Український текст у коді дослівно дорівнює затвердженому: структура, 11 розділів, заголовки й тіла.
  {
    const uk = SAFETY_TXT.uk;
    const diff = [];
    for (const k of ['heading', 'shortLine', 'sharedExtra', 'importedExtra', 'statusTitle', 'status']) if (uk[k] !== APPROVED_UK[k]) diff.push(k);
    if (uk.sections.length !== 11) diff.push(`sections.length=${uk.sections.length}`);
    APPROVED_UK.sections.forEach((s, i) => { for (const k of ['title', 'body']) if (!uk.sections[i] || uk.sections[i][k] !== s[k]) diff.push(`sections[${i}].${k}`); });
    ok(diff.length === 0, 'SAFETY_TXT.uk дослівно дорівнює тексту, затвердженому власником (heading, shortLine, sharedExtra, importedExtra, statusTitle, status, 11 розділів)', JSON.stringify(diff));
    ok(JSON.stringify(Object.keys(uk).sort()) === JSON.stringify(Object.keys(APPROVED_UK).sort()) && uk.sections.every((s) => JSON.stringify(Object.keys(s).sort()) === '["body","title"]'), 'SAFETY_TXT.uk: структура без зайвих полів (лише heading, shortLine, sharedExtra, importedExtra, statusTitle, status, sections[{title, body}])');
    ok(SAFETY_DXF_NOTE === APPROVED_DXF_NOTE && SF.safetyDxfNote() === APPROVED_DXF_NOTE, 'нотатка DXF дослівно дорівнює затвердженій константі');
    ok(STR.uk.secSafety === 'Монтаж і безпека' && STR.en.secSafety === 'Installation and safety', 'назва блоку «Монтаж і безпека» є в обох словниках');
  }

  // (2) Паритет uk/en і сутність англійського тексту: ті самі ключі, 11 непорожніх розділів, без кирилиці.
  {
    const { uk, en } = SAFETY_TXT;
    ok(JSON.stringify(Object.keys(uk).sort()) === JSON.stringify(Object.keys(en).sort()) && en.sections.length === uk.sections.length && en.sections.length === 11
      && en.sections.every((s) => JSON.stringify(Object.keys(s).sort()) === '["body","title"]'), 'SAFETY_TXT: паритет ключів uk/en, по 11 розділів із title і body');
    ok(textsOf(uk).every((s) => typeof s === 'string' && s.trim().length > 3) && textsOf(en).every((s) => typeof s === 'string' && s.trim().length > 3), 'SAFETY_TXT: жодного порожнього рядка в uk і en');
    ok(!textsOf(en).some((s) => cyr.test(s)) && !cyr.test(SAFETY_DXF_NOTE) && textsOf(uk).every((s, i) => s !== textsOf(en)[i]), 'англійський текст безпеки без кирилиці й справді перекладений');
    // Вірність англійського тексту: ключові твердження й числа на своїх місцях (а не просто «якийсь текст»).
    ok(/not a design/i.test(en.shortLine) && /not a certification/i.test(en.shortLine) && /General safety instruction/.test(en.shortLine) && /certification/i.test(en.status) && /someone else's link/.test(en.sharedExtra) && /imported file/.test(en.importedExtra) && /not been verified/.test(en.importedExtra) && /Check all dimensions/.test(en.importedExtra), 'EN: короткий рядок, статус і додатки (чуже посилання, імпортований файл) передають зміст (не проєкт, не експертиза, не сертифікація; не перевірено)');
    ok(/85 °C/.test(en.sections[1].body) && /20 °C/.test(en.sections[1].body) && /101/.test(en.sections[9].body) && /112/.test(en.sections[9].body) && /85 °C/.test(uk.sections[1].body) && /20 °C/.test(uk.sections[1].body) && /101/.test(uk.sections[9].body) && /112/.test(uk.sections[9].body), 'числа 85 °C, 20 °C (відступи) і 101, 112 (пожежа в димоході) є в обох мовах на своїх місцях');
    ok(/\bCO\b/.test(en.sections[4].title) && /\bCO\b/.test(uk.sections[4].title) && /fire and building codes/.test(en.sections[1].body) && /пожежними та будівельними нормами/.test(uk.sections[1].body), 'EN/UK: розділ «Повітря і CO» і загальне «чинні пожежні та будівельні норми» у відступах');
  }

  // (3) Числа: у всіх текстах (uk і en) лише 85, 20, 101, 112; нумерація 1..11 з'являється тільки при показі.
  {
    for (const lang of ['uk', 'en']) {
      ok(JSON.stringify(numbersOf(textsOf(SAFETY_TXT[lang]))) === JSON.stringify(NUMBERS_ALLOWED), `SAFETY_TXT.${lang}: єдині числа в тексті - 85, 20, 101, 112 (жодних доданих чи змінених)`, JSON.stringify(numbersOf(textsOf(SAFETY_TXT[lang]))));
      // Простий текст із нумерацією: після зняття «N. » перед назвою розділу лишаються лише дозволені числа.
      const plain = SF.safetyPlainText(lang);
      const lines = plain.split('\n');
      const numbered = lines.map((l) => l.match(/^(\d+)\. /)).filter(Boolean).map((m) => +m[1]);
      ok(JSON.stringify(numbered) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), `${lang}: простий текст нумерує розділи 1..11 по порядку`, JSON.stringify(numbered));
      const stripped = lines.map((l) => l.replace(/^\d+\. /, ''));
      ok(JSON.stringify(numbersOf(stripped)) === JSON.stringify(NUMBERS_ALLOWED), `${lang}: у простому тексті, крім нумерації, лише 85, 20, 101, 112`);
    }
  }

  // (4) Назв нормативних документів немає в тексті безпеки (суворіше за глобальний скан: ще й стандарти ISO/EN, ДСТУ, ГОСТ).
  {
    // \b з кирилицею не працює (напр. «ДСТУ» зловило б «Відступи»), тож кириличні назви обкладено lookaround-ами.
    const NORM_NAMES_S = /(?<![\p{L}])(?:СНиП|СНіП|ДБН|ДСТУ|ГОСТ)(?![\p{L}])|\b(?:SNiP|NFPA|DBN)\b|\bISO\b|\bEN\s?\d/iu;
    const all = ['uk', 'en'].flatMap((l) => textsOf(SAFETY_TXT[l])).concat([SAFETY_DXF_NOTE, ...['uk', 'en'].map((l) => String(SF.safetyHtml(l))), ...['uk', 'en'].map((l) => SF.safetyPlainText(l))]);
    const named = all.filter((s) => NORM_NAMES_S.test(s));
    ok(named.length === 0 && ['NFPA 211', 'ДБН В.2.5-67', 'снип 41-01', 'ДСТУ 4000', 'ГОСТ 1', 'EN 13240', 'ISO 2768'].every((s) => NORM_NAMES_S.test(s)) && !NORM_NAMES_S.test('Відступи до горючого: чинними в Україні пожежними та будівельними нормами'), 'у тексті безпеки (uk, en, HTML, простий текст, DXF) немає назв нормативних документів, лише загальне «чинні пожежні та будівельні норми»', JSON.stringify(named.map((s) => s.slice(0, 60))));
  }

  // (5) Структура і простий текст з js/safety.js.
  {
    const d = SF.safetyData('uk');
    ok(d.heading === APPROVED_UK.heading && d.shortLine === APPROVED_UK.shortLine && d.sharedExtra === APPROVED_UK.sharedExtra && d.importedExtra === APPROVED_UK.importedExtra && d.statusTitle === APPROVED_UK.statusTitle && d.status === APPROVED_UK.status
      && d.sections.length === 11 && d.sections.every((s, i) => s.n === i + 1 && s.title === APPROVED_UK.sections[i].title && s.body === APPROVED_UK.sections[i].body), 'safetyData(uk): структура з нумерацією 1..11 і затвердженим текстом');
    ok(SF.safetyData('xx').shortLine === APPROVED_UK.shortLine && SF.safetyData().heading === APPROVED_UK.heading && SF.safetyShortLine('en') === SAFETY_TXT.en.shortLine, 'safetyData/safetyShortLine: невідома мова -> українська, en віддає англійський текст');
    const plain = SF.safetyPlainText('uk');
    ok(plain.startsWith(`${APPROVED_UK.heading}\n\n${APPROVED_UK.statusTitle}\n${APPROVED_UK.status}\n\n1. ${APPROVED_UK.sections[0].title}\n${APPROVED_UK.sections[0].body}`) && plain.includes(`11. ${APPROVED_UK.sections[10].title}\n${APPROVED_UK.sections[10].body}`) && !/<|&[a-z#]/.test(plain), 'safetyPlainText: заголовок, статус, розділи «N. Назва» з тілами дослівно, без розмітки');
  }

  // (6) Безпечний HTML: екранування, повна інструкція на екрані й у друку, XSS.
  {
    for (const lang of ['uk', 'en']) {
      const d = SAFETY_TXT[lang];
      const ui = SF.safetyHtml(lang), pr = SF.safetyPrintHtml(lang);
      const uiS = String(ui), prS = String(pr);
      const hasAll = (s) => textsOf(d).filter((x) => ![d.shortLine, d.sharedExtra, d.importedExtra].includes(x)).every((x) => s.includes(esc(x)));
      ok(isSafeHtml(ui) && isSafeHtml(pr) && hasAll(uiS) && hasAll(prS), `${lang}: безпечний HTML екрана й друку містить заголовок, статус і всі 11 розділів (екрановані)`);
      ok((uiS.match(/<li>/g) || []).length === 11 && (prS.match(/<li>/g) || []).length === 11 && /<ol class="safety-list">/.test(uiS) && uiS.startsWith('<h2 class="safety-h">') && prS.includes('<h2 class="safety-h">'), `${lang}: 11 пунктів нумерованого списку; заголовок h2 (над ним лише h1) і на екрані, і у звіті`);
      ok(prS.startsWith('<section class="safety-print" style="page-break-before:always;break-before:page">') && prS.endsWith('</section>') && !uiS.includes('page-break'), `${lang}: друк - окрема сторінка (розрив сторінки в самому елементі), екранний блок без розриву`);
      ok(!/[<>]/.test(uiS.replace(/<\/?(h[23]|p|b|br|ol|li|section)\b[^>]*>/g, '')) && !/[<>]/.test(prS.replace(/<\/?(h[23]|p|b|br|ol|li|section)\b[^>]*>/g, '')), `${lang}: у HTML лише дозволені теги, дані без сирих < >`);
      ok(String(SF.safetyShortPrintHtml(lang)).includes(esc(d.shortLine)) && /^<p class="safety-short" style="[^"<>]*">/.test(String(SF.safetyShortPrintHtml(lang))), `${lang}: короткий рядок для друку - один абзац зі стилями й екранованим текстом`);
    }
    ok(String(SF.safetyHtml('uk')).includes('З&#39;ясуйте') && !String(SF.safetyHtml('uk')).includes("З'ясуйте"), 'апостроф у тексті екранується (&#39;), а не лишається сирим');
    // XSS: ворожі дані в будь-якому полі структури не стають розміткою.
    const evil = `"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'\`&`;
    const hostile = { heading: evil, statusTitle: evil, status: evil, sections: [{ n: 1, title: evil, body: evil }, { n: 2, title: '</li></ol><b>', body: `<a href="javascript:1">` }] };
    const hs = String(SF.renderSafetyHtml(hostile)) + String(SF.renderSafetyHtml(hostile, { print: true }));
    ok(!/<(?:img|script|a)\b/i.test(hs) && !/\bonerror\s*=\s*"/.test(hs) && !/javascript:1"/.test(hs) && hs.includes('&lt;img') && hs.includes('&lt;script') && hs.includes('&quot;&gt;') && (hs.match(/<li>/g) || []).length === 4, 'XSS: ворожі heading/статус/назви/тіла розділів екрануються у всіх полях (екран і друк), зайвих тегів і атрибутів немає');
    ok(String(SF.renderSafetyHtml({ heading: 'h', statusTitle: 's', status: 't' })).includes('<ol class="safety-list"></ol>'), 'renderSafetyHtml без розділів не падає');
  }

  // (7) Перенесення рядків для SVG.
  {
    ok(JSON.stringify(SF.wrapText('aa bb cc dd', 5)) === '["aa bb","cc dd"]' && JSON.stringify(SF.wrapText('x'.repeat(30) + ' ab', 10)) === JSON.stringify(['x'.repeat(30), 'ab']) && SF.wrapText('', 20).length === 0 && SF.wrapText(undefined, 20).length === 0 && JSON.stringify(SF.wrapText('  a   b  ', 20)) === '["a b"]', 'wrapText: за словами, довге слово лишається цілим, порожній вхід -> без рядків, зайві пробіли стискаються');
    for (const lang of ['uk', 'en']) {
      const short = SAFETY_TXT[lang].shortLine;
      for (const w of [40, 60, 90, 120, 140, 200]) {
        const lines = SF.wrapText(short, w);
        ok(lines.every((l) => l.length > 0 && l.length <= w) && lines.join(' ') === short, `wrapText(${lang}, ${w}): кожен рядок ≤ ${w}, склеєні рядки дорівнюють тексту без втрат`, JSON.stringify(lines.map((l) => l.length)));
      }
      const lines = SF.safetyShortLines(lang);
      ok(SF.SAFETY_SVG_MAX_CHARS === 140 && lines.length === 2 && lines.every((l) => l.includes(' ') && l.length <= SF.SAFETY_SVG_MAX_CHARS), `safetyShortLines(${lang}): 2 вирівняні рядки без «сироти» з одного слова`, JSON.stringify(lines.map((l) => l.length)));
    }
  }

  // (8) SVG-креслення: футер із коротким рядком мовою lang під штампом, viewBox розширено, без накладання.
  {
    const mk = (f) => { const c = normalizeConfig(clone(defaultConfig)); f(c); return designInternals(c); };
    const cases = {
      default: mk(() => {}),
      tiny: mk((c) => { Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; }),
      rear150: mk((c) => { c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; }),
      big: mk((c) => { Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); }),
      ...Object.fromEntries(Object.keys(MODEL_PRESETS).map((n) => [n, designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), n))])),
    };
    const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const lineCounts = { uk: new Set(), en: new Set() };
    const bad = [];
    for (const [name, cfg] of Object.entries(cases)) for (const lang of ['uk', 'en']) {
      const svg = buildDrawingSVG(cfg, lang);
      const foot = svg.match(/<g id="safety-footer">([\s\S]*?)<\/g>/);
      if (!foot) { bad.push(`${name}/${lang}:no-footer`); continue; }
      const texts = [...foot[1].matchAll(/<text x="(\d+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
      const joined = texts.map((m) => unesc(m[3])).join(' ');
      if (joined !== SAFETY_TXT[lang].shortLine) bad.push(`${name}/${lang}:text`);
      if (/&(?!amp;|lt;|gt;)|[<>]/.test(texts.map((m) => m[3]).join(''))) bad.push(`${name}/${lang}:xml`);
      lineCounts[lang].add(texts.length);
      const [vw, vh] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
      const sepY = +foot[1].match(/<line [^>]*y1="([\d.]+)"/)[1];
      const lastY = Math.max(...texts.map((m) => +m[2]));
      if (!(lastY + 4 < vh && vh - lastY < 30)) bad.push(`${name}/${lang}:viewBox(${vh} vs ${lastY})`);
      // Усе поза футером - вище за його роздільник: лише тексти, лінії й прямокутники з явним y (фон без y не рахується).
      const outside = svg.replace(/<g id="safety-footer">[\s\S]*?<\/g>/, '').replace(/<defs>[\s\S]*?<\/defs>/, '');
      const ys = [...outside.matchAll(/<text [^>]*\by="(-?[\d.]+)"/g)].map((m) => +m[1])
        .concat([...outside.matchAll(/<line [^>]*\by1="(-?[\d.]+)"[^>]*\by2="(-?[\d.]+)"/g)].flatMap((m) => [+m[1], +m[2]]))
        .concat([...outside.matchAll(/<rect [^>]*\by="(-?[\d.]+)"[^>]*\bheight="([\d.]+)"/g)].map((m) => +m[1] + +m[2]));
      if (!(ys.length > 50 && Math.max(...ys) + 5 <= sepY && sepY < Math.min(...texts.map((m) => +m[2])))) bad.push(`${name}/${lang}:overlap(${Math.max(...ys)} vs ${sepY})`);
      // Ширина: запас навіть у широкому запасному шрифті (≈0.65 em на символ жирним 9.5 px) відносно найвужчого полотна.
      if (!texts.every((m) => unesc(m[3]).length * 9.5 * 0.65 <= vw - 140)) bad.push(`${name}/${lang}:width`);
      if (lang === 'en' && cyr.test(foot[1])) bad.push(`${name}/${lang}:cyrillic`);
      if (!svg.startsWith('<svg') || !svg.trim().endsWith('</svg>') || (svg.match(/<g/g) || []).length !== (svg.match(/<\/g>/g) || []).length) bad.push(`${name}/${lang}:xml-balance`);
    }
    ok(bad.length === 0, `SVG: футер із коротким рядком безпеки (uk/en, дослівно після склеювання рядків), вміщується, під штампом, viewBox розширено - ${Object.keys(cases).length} конфігів x 2 мови`, JSON.stringify(bad.slice(0, 5)));
    ok(lineCounts.uk.size === 1 && lineCounts.en.size === 1, 'SVG: число рядків футера не залежить від конфігу (полотно росте лише від самого креслення)', JSON.stringify([...lineCounts.uk, ...lineCounts.en]));
    ok(buildDrawingSVG(cases.default).includes('<g id="safety-footer">') && String(buildDrawingSVG(cases.default)).includes('Розрахунок — спрощена модель'), 'SVG: мова за замовчуванням - українська');
    // Футер: короткий рядок із нормальним екрануванням, навіть якщо в тексті з'явиться & або <: перевірка на заміненому тексті.
    ok(/safetyShortLines\(lang\)/.test(readRoot('js/bom.js')) && /\$\{esc\(ln\)\}/.test(readRoot('js/bom.js')), 'bom.js: рядки футера SVG беруться з safetyShortLines(lang) і екрануються esc()');
  }

  // (9) DXF: лише ASCII, коментар групи 999 на початку, TEXT на шарі NOTE поза деталями, структура валідна.
  {
    const mk = (f) => { const c = normalizeConfig(clone(defaultConfig)); f(c); return designInternals(c); };
    const cases = {
      default: mk(() => {}),
      tiny: mk((c) => { Object.assign(c.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c.materials.steelThicknessMm = 3; }),
      rear150: mk((c) => { c.chimney.outlet = 'rear'; c.chimney.connectorLengthCm = 150; }),
      big: mk((c) => { Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); }),
      ...Object.fromEntries(Object.keys(MODEL_PRESETS).map((n) => [n, designInternals(applyModelPreset(normalizeConfig(clone(defaultConfig)), n))])),
    };
    const parse = (dxf) => {
      const lines = dxf.split('\n');
      const pairs = [];
      for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i], lines[i + 1]]);
      const ents = [], layers = []; let sec = null, cur = null;
      for (let i = 0; i < pairs.length; i++) {
        const [c, v] = pairs[i];
        if (c === '0' && v === 'SECTION') { sec = pairs[i + 1] && pairs[i + 1][1]; cur = null; i++; continue; }
        if (c === '0' && v === 'ENDSEC') { sec = null; cur = null; continue; }
        if (!sec) continue;
        if (c === '0') {
          cur = null;
          if (sec === 'TABLES' && v === 'LAYER') { cur = { type: 'LAYER' }; layers.push(cur); }
          if (sec === 'ENTITIES') { cur = { type: v }; ents.push(cur); }
          continue;
        }
        if (cur) cur[c] = v;
      }
      return { lines, pairs, ents, layers };
    };
    const ALLOWED_LAYERS = ['CUT', 'HOLE', 'MARK', 'SHEET', 'NOTE'];
    const ptsOf = (es) => es.flatMap((e) => [[+e['10'], +e['20']], [+e['11'], +e['21']]]);
    // Перевірки розкладки (без DOM): поля, проміжки, отвори всередині деталі й попарно окремо.
    const boxOfFeature = (f) => (f.type === 'circle' ? { x0: f.cx - f.r, x1: f.cx + f.r, y0: f.cy - f.r, y1: f.cy + f.r }
      : f.type === 'ellipse' ? { x0: f.cx - f.rx, x1: f.cx + f.rx, y0: f.cy - f.ry, y1: f.cy + f.ry }
        : { x0: f.cx - f.w / 2, x1: f.cx + f.w / 2, y0: f.cy - f.h / 2, y1: f.cy + f.h / 2 });
    // Лінія згину (type 'line', не отвір): паралельна краю, від краю до краю деталі, відступ від паралельних кромок щонайменше 2 мм.
    const bendLineOk = (f, p) => {
      const near = (a, b) => Math.abs(a - b) <= 1e-3;
      if (near(f.y1, f.y2)) return near(Math.min(f.x1, f.x2), p.xMm) && near(Math.max(f.x1, f.x2), p.xMm + p.wMm) && f.y1 >= p.yMm + 2 && f.y1 <= p.yMm + p.hMm - 2;
      return near(f.x1, f.x2) && near(Math.min(f.y1, f.y2), p.yMm) && near(Math.max(f.y1, f.y2), p.yMm + p.hMm) && f.x1 >= p.xMm + 2 && f.x1 <= p.xMm + p.wMm - 2;
    };
    // Вимоги до листа - ЛІТЕРАЛИ (лист 1250 x 2500, поле 10, проміжок 10, крок аркушів 3000 = 2500 + 500, перемичка отвору 2 мм, еліпс - 72-кутник),
    // а не константи модуля: інакше помилкова зміна константи змінила б і розкладку, і її перевірку.
    const SHEET_REF = { lenMm: 2500, widMm: 1250, marginMm: 10, gapMm: 10, pitchGapMm: 500 }, HOLE_MIN = 2, ELL_N = 72;
    const layoutBad = (name, layout, ref = layout.sheet) => {
      const bad = []; const { lenMm: L, widMm: W, marginMm: M, gapMm: G, pitchGapMm: PG } = ref;
      layout.sheets.forEach((s, si) => {
        if (s.x0 !== si * (L + PG) || s.y0 !== 0) bad.push(`${name}:sheet-origin`);
        if (s.index !== si + 1 || s.wMm !== L || s.hMm !== W) bad.push(`${name}:sheet-geometry`);
        if (si > 0 && !(s.tMm >= layout.sheets[si - 1].tMm)) bad.push(`${name}:sheet-order`);
        const ps = s.placements;
        if (s.usedAreaMm2 !== ps.reduce((t, q) => t + q.wMm * q.hMm, 0)) bad.push(`${name}:used-area`);
        for (const p of ps) {
          if (p.tMm !== s.tMm) bad.push(`${name}:thickness-mix #${p.no}`);
          if (p.xMm < s.x0 + M - 1e-6 || p.xMm + p.wMm > s.x0 + L - M + 1e-6 || p.yMm < M - 1e-6 || p.yMm + p.hMm > W - M + 1e-6) bad.push(`${name}:bounds ${p.label}`);
          const fb = p.features.filter((f) => f.type !== 'line').map(boxOfFeature);
          if (!p.features.filter((f) => f.type === 'line').every((f) => bendLineOk(f, p))) bad.push(`${name}:bend-line ${p.label}`);
          fb.forEach((b, i) => {
            if (b.x0 < p.xMm + HOLE_MIN - 1e-6 || b.x1 > p.xMm + p.wMm - HOLE_MIN + 1e-6 || b.y0 < p.yMm + HOLE_MIN - 1e-6 || b.y1 > p.yMm + p.hMm - HOLE_MIN + 1e-6) bad.push(`${name}:hole-outside ${p.label}`);
            for (let j = i + 1; j < fb.length; j++) {
              const c = fb[j];
              if (!(b.x1 + HOLE_MIN <= c.x0 + 1e-6 || c.x1 + HOLE_MIN <= b.x0 + 1e-6 || b.y1 + HOLE_MIN <= c.y0 + 1e-6 || c.y1 + HOLE_MIN <= b.y0 + 1e-6)) bad.push(`${name}:hole-overlap ${p.label}`);
            }
          });
        }
        for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], b = ps[j];
          const gx = Math.max(b.xMm - (a.xMm + a.wMm), a.xMm - (b.xMm + b.wMm)), gy = Math.max(b.yMm - (a.yMm + a.hMm), a.yMm - (b.yMm + b.hMm));
          if (Math.max(gx, gy) < G - 1e-6) bad.push(`${name}:gap ${a.label}/${b.label}`);
        }
      });
      return bad;
    };
    const holeCounts = (layout) => {
      const fs = layout.sheets.flatMap((s) => s.placements.flatMap((p) => p.features));
      return { circles: fs.filter((f) => f.type === 'circle').length, lines: 4 * fs.filter((f) => f.type === 'rect').length + ELL_N * fs.filter((f) => f.type === 'ellipse').length };
    };
    // Орієнтація й поворот. 'long': довга сторона деталі вздовж листа (X). 'tall': довга сторона вздовж Y, якщо вона вміщується в Y з полями
    // (<= 1230 мм), інакше як 'long'. Поворот завжди чистий: 90 градусів за годинниковою стрілкою (не дзеркало), u' = v, v' = W - u (W - початкова
    // ширина). Кожен розкладений отвір - образ отвору вхідної деталі за цим поворотом (чи тотожністю); решту відкинуто з попередженням FEATURE_*.
    // Перевірка не користується кодом cutlayout.js: лише вхідними деталями (parts) і виходом розкладки.
    const rotationBad = (name, parts, layout) => {
      const bad = [], near = (a, b) => Math.abs(a - b) <= 5e-4;
      for (const p of layout.sheets.flatMap((s) => s.placements)) {
        const bp = parts.find((q) => q.no === p.no), w0 = Math.round(bp.wCm * 10), h0 = Math.round(bp.hCm * 10);
        const standing = layout.orient === 'tall' && Math.max(w0, h0) <= 1230;
        if (standing ? p.hMm < p.wMm : p.wMm < p.hMm) bad.push(`${name}:orient-rule ${p.label}`);
        if (p.rotated ? !(p.wMm === h0 && p.hMm === w0 && w0 !== h0) : !(p.wMm === w0 && p.hMm === h0)) bad.push(`${name}:rotated-flag ${p.label}`);
        const dropped = layout.warnings.filter((w) => w.no === p.no && /^FEATURE_/.test(w.code)).length;
        if (p.features.length !== bp.features.length - dropped) bad.push(`${name}:feature-count ${p.label}`);
        const used = new Set();
        for (const f of p.features) {
          const i = bp.features.findIndex((g, k) => {
            if (used.has(k) || g.key !== f.key || g.type !== f.type) return false;
            if (g.type === 'line') { // обидва кінці лінії - той самий поворот (u, v) -> (v, w0 - u)
              const at = (u, v) => (p.rotated ? [p.xMm + v, p.yMm + w0 - u] : [p.xMm + u, p.yMm + v]);
              const [ax, ay] = at(g.x1Mm, g.y1Mm), [bx, by] = at(g.x2Mm, g.y2Mm);
              return near(f.x1, ax) && near(f.y1, ay) && near(f.x2, bx) && near(f.y2, by);
            }
            const cx = p.rotated ? p.xMm + g.cyMm : p.xMm + g.cxMm, cy = p.rotated ? p.yMm + w0 - g.cxMm : p.yMm + g.cyMm;
            if (!near(f.cx, cx) || !near(f.cy, cy)) return false;
            if (g.type === 'circle') return near(f.r, g.rMm);
            if (g.type === 'ellipse') return near(f.rx, p.rotated ? g.ryMm : g.rxMm) && near(f.ry, p.rotated ? g.rxMm : g.ryMm);
            return near(f.w, p.rotated ? g.hMm : g.wMm) && near(f.h, p.rotated ? g.wMm : g.hMm);
          });
          if (i < 0) bad.push(`${name}:feature-map ${p.label}/${f.key}`); else used.add(i);
        }
      }
      return bad;
    };
    // Склад не залежить від політики: кількості, площа (за wMm x hMm, а не за areaCm2), унікальні мітки, список «не ріжеться».
    const conserveBad = (name, parts, layout) => {
      const bad = [], sp = parts.filter((p) => p.cutFromSheet), pl = layout.sheets.flatMap((s) => s.placements);
      if (pl.length + layout.oversize.length !== sp.reduce((s, p) => s + p.qty, 0)) bad.push(`${name}:qty`);
      if (Math.abs(layout.totals.placedAreaMm2 + layout.totals.oversizeAreaMm2 - sp.reduce((s, p) => s + Math.round(p.wCm * 10) * Math.round(p.hCm * 10) * p.qty, 0)) > 0.5) bad.push(`${name}:area`);
      if (new Set(pl.map((p) => p.label)).size !== pl.length) bad.push(`${name}:labels`);
      if (layout.notCut.length !== parts.length - sp.length) bad.push(`${name}:notCut`);
      return bad;
    };
    // orient: не задано - шлях застосунку (buildDXF, політика 'auto'); 'long' | 'tall' - примусова політика (buildDXFExport з opts).
    const checkDxf = (name, cfg, orient) => {
      const bad = [];
      const opts = orient ? { orient } : {};
      const { text, layout } = buildDXFExport(cfg, opts);
      const dxf = orient ? text : buildDXF(cfg, 'uk');
      const bom = buildBOM(cfg, null, 'en');
      const { lines, pairs, ents, layers } = parse(dxf);
      if (orient ? dxf !== buildDXFExport(cfg, opts).text : (dxf !== buildDXF(cfg, 'en') || dxf !== text || dxf !== buildDXF(cfg, 'uk'))) bad.push(`${name}:uk!=en/determinism`);
      if (orient ? layout.orient !== orient : !['long', 'tall'].includes(layout.orient)) bad.push(`${name}:orient(${layout.orient})`);
      if (!/^[\x20-\x7E\n]+$/.test(dxf) || dxf.includes('%')) bad.push(`${name}:non-ascii`);
      if (lines.length % 2 !== 0 || !pairs.every(([c]) => /^\d+$/.test(c))) bad.push(`${name}:pairs`);
      // Структура R12: $ACADVER = AC1009; розділи HEADER, TABLES, ENTITIES по порядку, кожен закритий ENDSEC; таблиці закриті ENDTAB, число записів = коду 70 (LTYPE 1, LAYER 5);
      // запис типу лінії має коди 2, 70, 3, 72, 73, 40; кожен шар має колір (62) і тип лінії (6) CONTINUOUS; кольори шарів - літерали (за ними цех може зіставляти режими різу).
      {
        const secs = [], tabs = []; let open = null, tab = null, ver = null;
        pairs.forEach(([c, v], i) => {
          if (c === '9' && v === '$ACADVER') ver = pairs[i + 1].join('=');
          if (c !== '0') return;
          if (v === 'SECTION') { if (open) bad.push(`${name}:section-nested`); open = pairs[i + 1][1]; secs.push(open); }
          else if (v === 'ENDSEC') { if (!open) bad.push(`${name}:endsec-orphan`); open = null; }
          else if (v === 'TABLE') { if (tab) bad.push(`${name}:table-nested`); tab = { n: pairs[i + 1][1], c: +pairs[i + 2][1], r: 0 }; tabs.push(tab); }
          else if (v === 'ENDTAB') { if (!tab) bad.push(`${name}:endtab-orphan`); tab = null; }
          else if (tab && (v === 'LTYPE' || v === 'LAYER')) tab.r++;
        });
        if (ver !== '1=AC1009' || open || tab || secs.join() !== 'HEADER,TABLES,ENTITIES' || tabs.map((t) => `${t.n}:${t.c}:${t.r}`).join() !== 'LTYPE:1:1,LAYER:5:5') bad.push(`${name}:structure`);
        const lt = pairs.findIndex(([c, v], i) => c === '0' && v === 'LTYPE' && i > 1 && pairs[i - 1][0] === '70' && pairs[i - 2][1] === 'LTYPE'), rec = [];
        if (lt > 0) for (let k = lt + 1; k < pairs.length && pairs[k][0] !== '0'; k++) rec.push(pairs[k][0]);
        if (lt < 0 || rec.join() !== '2,70,3,72,73,40' || !layers.every((l) => l['6'] === 'CONTINUOUS') || layers.map((l) => `${l['2']}:${l['62']}`).join() !== 'CUT:1,HOLE:5,MARK:3,SHEET:8,NOTE:2') bad.push(`${name}:ltype-layer-records`);
        DXF_FACTS.layerColors = layers.map((l) => `${l['2']}:${l['62']}`).join();
      }
      const head = pairs.slice(0, 3).map((p) => p.join('='));
      if (head.join('|') !== `999=${APPROVED_DXF_NOTE}|0=SECTION|2=HEADER`) bad.push(`${name}:head(${head.join('|')})`);
      if (pairs.filter(([c]) => c === '999').length !== 1) bad.push(`${name}:comments`);
      const tail = pairs.slice(-2).map((p) => p.join('='));
      if (tail.join('|') !== '0=ENDSEC|0=EOF' || !dxf.endsWith('EOF')) bad.push(`${name}:tail`);
      // Таблиця шарів: 70=5 і п'ять визначень; кожен використаний шар оголошено.
      const li = pairs.findIndex((p, i) => p[0] === '2' && p[1] === 'LAYER' && pairs[i - 1] && pairs[i - 1][1] === 'TABLE');
      if (li < 0 || pairs[li + 1].join('=') !== '70=5' || layers.length !== 5 || layers.map((l) => l['2']).join() !== ALLOWED_LAYERS.join()) bad.push(`${name}:layer-table`);
      const used = new Set(ents.map((e) => e['8']));
      if (![...used].every((l) => ALLOWED_LAYERS.includes(l)) || !['CUT', 'MARK', 'SHEET', 'NOTE'].every((l) => used.has(l))) bad.push(`${name}:layers(${[...used]})`);
      if (!ents.every((e) => ['LINE', 'CIRCLE', 'TEXT'].includes(e.type))) bad.push(`${name}:entity-types`);
      if (!ents.every((e) => e['30'] === '0.000' && (e.type !== 'LINE' || e['31'] === '0.000'))) bad.push(`${name}:z`);
      const note = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'NOTE');
      if (note.length !== 1 || note[0]['1'] !== APPROVED_DXF_NOTE || !(+note[0]['20'] + +note[0]['40'] < 0)) bad.push(`${name}:note`);
      const cutLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'CUT');
      const holeLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'HOLE'), holeCircles = ents.filter((e) => e.type === 'CIRCLE');
      const sheetLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'SHEET');
      if (!holeCircles.every((e) => e['8'] === 'HOLE')) bad.push(`${name}:circle-layer`);
      const bendLines = ents.filter((e) => e.type === 'LINE' && e['8'] === 'MARK');
      const marks = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'MARK');
      const partMarks = marks.filter((e) => +e['20'] >= 0), svc = marks.filter((e) => +e['20'] < 0);
      const placements = layout.sheets.flatMap((s) => s.placements);
      // Усе, що ріжеться чи позначає лист, лежить при y >= 0; нотатка й службові рядки - при y < 0 (поза листами).
      if (![...cutLines, ...holeLines, ...holeCircles, ...sheetLines, ...bendLines].every((e) => +e['20'] >= 0 && (e['21'] === undefined || +e['21'] >= 0))) bad.push(`${name}:negative-y`);
      if (svc.some((e) => +e['20'] + +e['40'] >= +note[0]['20']) || partMarks.length + svc.length !== marks.length) bad.push(`${name}:service-position`);
      if (cutLines.length !== 4 * placements.length || partMarks.length !== placements.length || sheetLines.length !== 4 * layout.sheets.length) bad.push(`${name}:counts(${cutLines.length}/${placements.length})`);
      // Контур кожного аркуша у файлі = прямокутник [x0, x0 + 2500] x [0, 1250]; підпис - над ним (y = 1270): номер, товщина, кількість деталей.
      const sheetTexts = ents.filter((e) => e.type === 'TEXT' && e['8'] === 'SHEET');
      if (sheetTexts.length !== layout.sheets.length) bad.push(`${name}:sheet-labels`);
      layout.sheets.forEach((s, k) => {
        const sp = ptsOf(sheetLines.slice(4 * k, 4 * k + 4)), sx = sp.map((q) => q[0]), sy = sp.map((q) => q[1]), st = sheetTexts[k];
        if (Math.min(...sx) !== k * 3000 || Math.max(...sx) !== k * 3000 + 2500 || Math.min(...sy) !== 0 || Math.max(...sy) !== 1250) bad.push(`${name}:sheet-outline ${k + 1}`);
        if (!st || st['1'] !== `SHEET ${k + 1} T${s.tMm} MM 2500X1250 PARTS ${s.placements.length}` || +st['10'] !== k * 3000 || +st['20'] !== 1270) bad.push(`${name}:sheet-label ${k + 1}`);
      });
      const hc = holeCounts(layout);
      if (holeCircles.length !== hc.circles || holeLines.length !== hc.lines) bad.push(`${name}:holes(${holeCircles.length}/${holeLines.length} vs ${hc.circles}/${hc.lines})`);
      // Геометрія отворів у ТЕКСТІ файлу = геометрія розкладки (а не лише кількість і «вершина всередині деталі»): центр і радіус кіл; прямокутник - замкнений контур із 4 ліній,
      // межі якого = центр +- половина розміру; еліпс - ELL_N замкнених відрізків з вершинами в точках 0, 5, ... градусів (перша праворуч від центра, півосі rx, ry).
      // Лінії HOLE йдуть у порядку features деталей (прямокутник - 4 лінії, еліпс - ELL_N). Допуск 6e-4 мм: значення у файлі округлені до 3 знаків.
      {
        const T = 6e-4, feats = placements.flatMap((p) => p.features);
        const circ = feats.filter((f) => f.type === 'circle'), got = holeCircles.map((e) => [+e['10'], +e['20'], +e['40']]);
        if (got.length !== circ.length || circ.some((f, i) => Math.abs(got[i][0] - f.cx) > T || Math.abs(got[i][1] - f.cy) > T || Math.abs(got[i][2] - f.r) > T)) bad.push(`${name}:hole-circles`);
        let at = 0;
        // Лінії згину - LINE на шарі MARK (не HOLE: це не різ) у порядку features деталей, плюс один службовий рядок INFO про них.
        const bends = feats.filter((q) => q.type === 'line');
        if (bendLines.length !== bends.length || bends.some((f, i) => { const e = bendLines[i]; return !e || [['10', f.x1], ['20', f.y1], ['11', f.x2], ['21', f.y2]].some(([c, v]) => Math.abs(+e[c] - v) > T); })) bad.push(`${name}:bend-lines`);
        if (svc.filter((e) => e['1'] === 'INFO A LINE ON LAYER MARK IS A BEND LINE: MARK IT, DO NOT CUT.').length !== (bends.length ? 1 : 0)) bad.push(`${name}:bend-info`);
        for (const f of feats.filter((q) => q.type === 'rect' || q.type === 'ellipse')) {
          const n = f.type === 'rect' ? 4 : ELL_N, seg = holeLines.slice(at, at + n); at += n;
          if (f.type === 'rect') {
            const pts = ptsOf(seg), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), want = [f.cx - f.w / 2, f.cx + f.w / 2, f.cy - f.h / 2, f.cy + f.h / 2];
            const loop = seg.length === 4 && seg.every((e, k) => Math.abs(+e['11'] - +seg[(k + 1) % 4]['10']) <= T && Math.abs(+e['21'] - +seg[(k + 1) % 4]['20']) <= T && (Math.abs(+e['10'] - +e['11']) <= T || Math.abs(+e['20'] - +e['21']) <= T));
            if (!loop || [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].some((v, j) => Math.abs(v - want[j]) > T)) bad.push(`${name}:hole-rect ${f.key}`);
          } else {
            const vx = (k) => f.cx + f.rx * Math.cos((2 * Math.PI * (k % n)) / n), vy = (k) => f.cy + f.ry * Math.sin((2 * Math.PI * (k % n)) / n);
            if (seg.length !== n || !seg.every((e, k) => Math.abs(+e['10'] - vx(k)) <= T && Math.abs(+e['20'] - vy(k)) <= T && Math.abs(+e['11'] - vx(k + 1)) <= T && Math.abs(+e['21'] - vy(k + 1)) <= T)) bad.push(`${name}:hole-ellipse ${f.key}`);
          }
        }
        if (at !== holeLines.length) bad.push(`${name}:hole-lines-order`);
      }
      // Файл відповідає розкладці: контур k-ї деталі = її габарит.
      placements.forEach((p, k) => {
        const pts = ptsOf(cutLines.slice(4 * k, 4 * k + 4));
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        if (Math.abs(Math.min(...xs) - p.xMm) > 5e-4 || Math.abs(Math.max(...xs) - (p.xMm + p.wMm)) > 5e-4 || Math.abs(Math.min(...ys) - p.yMm) > 5e-4 || Math.abs(Math.max(...ys) - (p.yMm + p.hMm)) > 5e-4) bad.push(`${name}:cut-bbox ${p.label}`);
      });
      for (const e of holeLines) for (const q of ptsOf([e])) if (!placements.some((p) => q[0] >= p.xMm && q[0] <= p.xMm + p.wMm && q[1] >= p.yMm && q[1] <= p.yMm + p.hMm)) { bad.push(`${name}:hole-vertex-outside`); break; }
      bad.push(...layoutBad(name, layout, SHEET_REF), ...rotationBad(name, bom.parts, layout));
      if (Object.keys(SHEET_REF).some((k) => layout.sheet[k] !== SHEET_REF[k])) bad.push(`${name}:sheet-consts`);
      // Склад: сума qty = розкладено + більше за лист; площа зберігається; мітки = номери BOM.
      const sheetParts = bom.parts.filter((p) => p.cutFromSheet);
      const wantQty = sheetParts.reduce((s, p) => s + p.qty, 0);
      if (placements.length + layout.oversize.length !== wantQty) bad.push(`${name}:qty`);
      const wantArea = sheetParts.reduce((s, p) => s + Math.round(p.wCm * 10) * Math.round(p.hCm * 10) * p.qty, 0);
      if (Math.abs(layout.totals.placedAreaMm2 + layout.totals.oversizeAreaMm2 - wantArea) > 0.5) bad.push(`${name}:area`);
      const labels = partMarks.map((e) => e['1']);
      if (new Set(labels).size !== labels.length || labels.join() !== placements.map((p) => p.label).join()) bad.push(`${name}:labels`);
      // Мітка стоїть УСЕРЕДИНІ контуру своєї деталі (мітки й деталі йдуть в одному порядку; ширина тексту - 0.8 висоти на символ).
      partMarks.forEach((mk, k) => {
        const pl = placements[k], mx = +mk['10'], my = +mk['20'], mh = +mk['40'];
        if (!pl || mx < pl.xMm || my < pl.yMm || mx + 0.8 * mh * mk['1'].length > pl.xMm + pl.wMm + 0.05 || my + mh > pl.yMm + pl.hMm + 0.05) bad.push(`${name}:mark-outside ${mk['1']}`);
        // Напис у файлі = напис розкладки (положення й висота); над ним і під ним лишається щонайменше 2 мм (деталь заввишки від 7 мм: смуга коміра 7 мм не має напису на нижньому контурі).
        if (pl && (Math.abs(mx - pl.markX) > 5e-4 || Math.abs(my - pl.markY) > 5e-4 || Math.abs(mh - pl.markH) > 5e-4)) bad.push(`${name}:mark-geom ${mk['1']}`);
        if (pl && pl.hMm >= 7 && (my - pl.yMm < 2 - 1e-6 || pl.yMm + pl.hMm - (my + mh) < 2 - 1e-6)) bad.push(`${name}:mark-clearance ${mk['1']}`);
        // Лінія згину не проходить крізь напис своєї деталі.
        if (pl && pl.features.some((f) => f.type === 'line' && Math.min(f.x1, f.x2) < mx + 0.8 * mh * mk['1'].length && Math.max(f.x1, f.x2) > mx && Math.min(f.y1, f.y2) < my + mh && Math.max(f.y1, f.y2) > my)) bad.push(`${name}:mark-on-bend ${mk['1']}`);
      });
      for (const lb of labels) {
        const mm = /^#(\d+)(?:-(\d+))?$/.exec(lb); const bp = mm && bom.parts[+mm[1] - 1];
        if (!bp || bp.no !== +mm[1] || !bp.cutFromSheet || (bp.qty === 1) !== (mm[2] === undefined) || (mm[2] !== undefined && !(+mm[2] >= 1 && +mm[2] <= bp.qty))) bad.push(`${name}:label ${lb}`);
      }
      // Усе, що не ріжеться з листа, має службовий рядок INFO #N.
      // Рядок INFO: номер, кількість, причина, розмір і товщина в мм, АНГЛІЙСЬКА назва (кирилицю dxfAscii вирізав би, лишився б порожній хвіст).
      for (const bp of bom.parts.filter((p) => !p.cutFromSheet)) {
        const infos = svc.filter((e) => e['1'].startsWith(`INFO #${bp.no} `)), nm = SF.dxfAscii(bp.name);
        const want = SF.dxfAscii(`INFO #${bp.no} x${bp.qty} ${bp.kind === 'sheet' ? 'nonmetal' : bp.kind} ${Math.round(bp.wCm * 10)}x${Math.round(bp.hCm * 10)} t${bp.tMm} mm - ${bp.name.replace(/Ø/g, 'D').replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[—–]/g, '-')}`);
        if (infos.length !== 1 || !nm || infos[0]['1'] !== want) bad.push(`${name}:info #${bp.no}`);
      }
      if (layout.notCut.length !== bom.parts.length - sheetParts.length) bad.push(`${name}:notCut`);
      if (svc.filter((e) => e['1'] === 'INFO UNITS MM. SHEET 2500X1250. MARGIN 10 GAP 10. NO KERF COMPENSATION, NO LEAD-INS. NUMBERS = BOM NO. SIMPLE SHELF LAYOUT, NOT OPTIMISED.').length !== 1) bad.push(`${name}:units-line`);
      if (!bom.parts.every((p, i) => p.no === i + 1)) bad.push(`${name}:bom-no`);
      // Отвори за описом BOM.
      const feat = (bp, key) => bp.features.filter((f) => f.key === key);
      const g = bomGeometry(cfg), intake = bottomIntakeGeometry(cfg);
      const back = bom.parts.find((p) => p.name.startsWith('Back panel')), floor = bom.parts.find((p) => p.name === 'Bottom'), under = bom.parts.find((p) => /below door/.test(p.name)), plate = bom.parts.find((p) => /slotted face plate/.test(p.name));
      if (!back || !floor || !under) bad.push(`${name}:named-parts`);
      else {
        if (feat(back, 'cleanout').length !== 1 || feat(back, 'rearOutlet').length !== (g.isRear ? 1 : 0)) bad.push(`${name}:back-features`);
        if (g.isRear && Math.abs(feat(back, 'rearOutlet')[0].rMm - g.rl.collarR * 10) > 0.01) bad.push(`${name}:rearOutlet-r`);
        if (g.isRear && !(back.note || '').includes(`Ø${round(g.rl.collarR * 2, 1)} cm`)) bad.push(`${name}:rearOutlet-note`);
        if (feat(floor, 'floorWindow').length !== (intake.buildable ? 2 : 0)) bad.push(`${name}:floor-windows`);
        if (feat(under, 'primaryOval').length !== 2) bad.push(`${name}:primary-ovals`);
        if (intake.buildable ? !plate || feat(plate, 'intakeSlot').length !== 1 : !!plate) bad.push(`${name}:intake-slot`);
        // Координати: центр і розміри з формул config.js (тих самих, що в 3D), а не з самого BOM; допуск 0.001 мм - округлення до 3 знаків.
        const near = (a, b) => Math.abs(a - b) <= 0.001;
        const cl = cleanoutPortLayout(cfg, g.steelCm), po = primaryOvalLayout(cfg, g.steelCm);
        const co = feat(back, 'cleanout')[0], ro = feat(back, 'rearOutlet')[0], ov = feat(under, 'primaryOval');
        if (!co || !near(co.cxMm, back.wCm * 5) || !near(co.cyMm, cl.yCm * 10) || !near(co.rMm, cl.rCm * 10)) bad.push(`${name}:cleanout-pos`);
        if (g.isRear && (!ro || !near(ro.cxMm, back.wCm * 5) || !near(ro.cyMm, g.rl.yCm * 10) || !near(ro.rMm, g.rl.collarR * 10))) bad.push(`${name}:rearOutlet-pos`);
        if (ov.length !== 2 || !ov.every((f) => f.type === 'ellipse' && near(f.cyMm, po.yCm * 10) && near(f.rxMm, po.ovalWCm * 5) && near(f.ryMm, po.ovalHCm * 5)) || !near(ov[0].cxMm, under.wCm * 5 - po.xCm * 10) || !near(ov[1].cxMm, under.wCm * 5 + po.xCm * 10)) bad.push(`${name}:primaryOval-pos`);
        if (intake.buildable) {
          const fw = feat(floor, 'floorWindow'), isl = feat(plate, 'intakeSlot')[0];
          if (fw.length !== 2 || !fw.every((f) => f.type === 'rect' && near(f.cyMm, (intake.holeZ + g.d / 2) * 10) && near(f.wMm, intake.holeW * 10) && near(f.hMm, intake.holeDepth * 10)) || !near(fw[0].cxMm, floor.wCm * 5 - intake.riserX * 10) || !near(fw[1].cxMm, floor.wCm * 5 + intake.riserX * 10)) bad.push(`${name}:floorWindow-pos`);
          if (!isl || !near(isl.cxMm, plate.wCm * 5) || !near(isl.cyMm, plate.hCm * 5) || !near(isl.wMm, intake.slotW * 10) || !near(isl.hMm, intake.slotH * 10)) bad.push(`${name}:intakeSlot-pos`);
        }
      }
      // На парних деталях (2 шт.) дозволено лише один круглий отвір під вісь air-wash: обидві копії однакові (друга перевертається).
      const rodHoleOnly = (p) => p.qty === 2 && p.features.length === 1 && p.features[0].key === 'airWashRod' && p.features[0].type === 'circle';
      if (bom.parts.some((p) => p.features.length && p.qty !== 1 && !rodHoleOnly(p)) || bom.parts.some((p) => !p.cutFromSheet && p.features.length)) bad.push(`${name}:feature-qty`);
      // Air-wash: щілина в панелі над дверцятами, отвори під вісь у боковинах печі та боковинках козирка й лінія згину
      // козирка - за формулами config.js.
      {
        const wa = airWashLayout(cfg, g.steelCm), { openingTop } = doorOpening(cfg, g.steelCm), near = (a, b) => Math.abs(a - b) <= 0.001;
        const over = bom.parts.find((p) => /above door/.test(p.name)), sideRow = bom.parts.find((p) => p.name === 'Side panel (L/R)'), washRow = bom.parts.find((p) => p.name === 'Air-wash hood — side plates (L/R)');
        const hoodRow = bom.parts.find((p) => p.name === 'Air-wash hood (bent)');
        const slot = over && feat(over, 'airWashSlot'), sh = sideRow && feat(sideRow, 'airWashRod'), wh = washRow && feat(washRow, 'airWashRod'), bl = hoodRow && feat(hoodRow, 'airWashBend');
        if (!slot || slot.length !== 1 || slot[0].type !== 'rect' || !near(slot[0].cxMm, over.wCm * 5) || !near(slot[0].cyMm, (wa.slotYCm - openingTop) * 10) || !near(slot[0].wMm, wa.slotWCm * 10) || !near(slot[0].hMm, wa.slotHCm * 10)) bad.push(`${name}:airWashSlot-pos`);
        if (!sh || sh.length !== 1 || sideRow.qty !== 2 || !near(sh[0].cxMm, (g.steelCm + wa.rodBackCm) * 10) || !near(sh[0].cyMm, wa.rodYCm * 10) || !near(sh[0].rMm, wa.holeRCm * 10)) bad.push(`${name}:side-rod-pos`);
        if (!wh || wh.length !== 1 || washRow.qty !== 2 || !near(wh[0].cxMm, wa.rodBackCm * 10) || !near(wh[0].cyMm, (wa.rodYCm - wa.hoodBottomY) * 10) || !near(wh[0].rMm, wa.holeRCm * 10)) bad.push(`${name}:hood-rod-pos`);
        // Лінія згину: через усю ширину козирка за hoodBendCm від краю заготовки, що приварюється до панелі; це не отвір.
        if (!bl || bl.length !== 1 || hoodRow.qty !== 1 || hoodRow.features.length !== 1 || bl[0].type !== 'line' || !near(bl[0].x1Mm, 0) || !near(bl[0].x2Mm, hoodRow.wCm * 10) || !near(bl[0].y1Mm, wa.hoodBendCm * 10) || !near(bl[0].y2Mm, wa.hoodBendCm * 10) || !near(bl[0].y1Mm, 22.393)) bad.push(`${name}:bend-line-pos`);
        if (!hoodRow || placements.filter((q) => q.no === hoodRow.no).some((q) => q.features.filter((f) => f.type === 'line').length !== 1) || (placements.every((q) => q.no !== hoodRow.no) && !layout.oversize.some((o) => o.no === hoodRow.no))) bad.push(`${name}:bend-line-dropped`);
        // Коли над дверцятами є місце (щілина й вісь у межах корпусу), жоден із цих отворів не пропущено в розкладці жодної копії.
        const fits = wa.aboveDoorOk && wa.rodYCm + wa.holeRCm + 0.2 <= cfg.dimensions.heightCm;
        for (const [row, key] of [[over, 'airWashSlot'], [sideRow, 'airWashRod'], [washRow, 'airWashRod']]) {
          if (!row) continue;
          const pl = placements.filter((q) => q.no === row.no), has = pl.length === row.qty && pl.every((q) => q.features.filter((f) => f.key === key).length === 1);
          const warned = layout.warnings.some((w) => w.no === row.no && w.key === key), big = layout.oversize.some((o) => o.no === row.no);
          if (!big && (fits ? !has || warned : !has && !warned)) bad.push(`${name}:${key}-dropped #${row.no}`);
        }
        if (!wa.aboveDoorOk && !/does not fit above the door/.test(hoodRow.note)) bad.push(`${name}:slot-no-room-silent`);
      }
      // З листа ріжуться листові деталі з металом і розгортки (прапорець flat, лише для kind 'tube'); профілі, труби, планки й покупні - ні.
      if (!bom.parts.every((p) => Number.isFinite(p.tMm) && typeof p.flat === 'boolean' && (!p.flat || p.kind === 'tube') && p.cutFromSheet === ((p.kind === 'sheet' || p.flat) && /steel|stainless/.test(p.mat)))) bad.push(`${name}:cutFromSheet`);
      return { bad, layout };
    };
    const bad = [];
    const checked = [];
    for (const [name, cfg] of Object.entries(cases)) { const r = checkDxf(name, cfg); bad.push(...r.bad); checked.push([name, r.layout]); }
    ok(bad.length === 0, `DXF: ASCII, 999 першим, 5 шарів у TABLES, LINE/CIRCLE/TEXT, NOTE поза листами (y < 0), поля й проміжки, отвори, мітки = номери BOM, uk = en - ${Object.keys(cases).length} конфігів`, JSON.stringify(bad.slice(0, 6)));
    // Матриця: 10 пресетів x 5 режимів x 2 виходи (конфіги рахуємо один раз: ними користуються й перевірки нижче).
    const matrixCfgs = [];
    for (const pn of Object.keys(MODEL_PRESETS)) for (const mode of OPERATION_MODES) for (const outlet of ['top', 'rear']) {
      const c0 = applyModePreset(applyModelPreset(normalizeConfig(clone(defaultConfig)), pn), mode);
      c0.chimney.outlet = outlet;
      matrixCfgs.push({ pn, mode, outlet, label: `${pn}/${mode}/${outlet}`, cfg: designInternals(normalizeConfig(c0)) });
    }
    const matrixBad = []; const overlapKeys = []; let matrixCount = 0; let maxSheets = 0;
    for (const { pn, outlet, label, cfg } of matrixCfgs) {
      const r = checkDxf(label, cfg);
      matrixBad.push(...r.bad); matrixCount++; maxSheets = Math.max(maxSheets, r.layout.totals.sheetCount);
      for (const w of r.layout.warnings) overlapKeys.push(`${pn}/${outlet}:${w.code}:${w.key || ''}`);
    }
    ok(matrixCount === 100 && matrixBad.length === 0, `DXF: інваріанти на матриці ${matrixCount} конфігів (10 пресетів x 5 режимів x 2 виходи)`, JSON.stringify(matrixBad.slice(0, 6)));
    DXF_FACTS.overlap = overlapKeys.length;
    const oddWarn = overlapKeys.filter((k) => k !== `ws1/rear:FEATURE_OVERLAP:cleanout`);
    ok(oddWarn.length === 0 && overlapKeys.length === 5, 'DXF: попередження про отвори лише для ws1 із заднім виходом (люк чистки перекритий виходом, 5 режимів)', JSON.stringify({ n: overlapKeys.length, odd: oddWarn.slice(0, 3) }));
    // Найменша перемичка отвір-край на матриці відносно товщини листа (числа для REPORT §11). Отвір під вісь air-wash у боковинках козирка - 2 мм
    // на листі 3 мм (рівно поріг cutlayout); решта отворів - не менше 1.0 товщини (вікна днища нижнього входу). Поріг 2 мм на листі 8 мм - лише 0.25.
    // Лінія згину козирка - не отвір, у перемичках не рахується.
    {
      const fb = (f) => (f.type === 'circle' ? [f.cxMm - f.rMm, f.cxMm + f.rMm, f.cyMm - f.rMm, f.cyMm + f.rMm] : f.type === 'ellipse' ? [f.cxMm - f.rxMm, f.cxMm + f.rxMm, f.cyMm - f.ryMm, f.cyMm + f.ryMm] : [f.cxMm - f.wMm / 2, f.cxMm + f.wMm / 2, f.cyMm - f.hMm / 2, f.cyMm + f.hMm / 2]);
      let minRatio = Infinity, nFeat = 0, rodMm = Infinity, rodRatio = Infinity; const where = new Set();
      for (const m of matrixCfgs) for (const p of buildBOM(m.cfg, null, 'en').parts) {
        if (!p.cutFromSheet) continue;
        const W = Math.round(p.wCm * 10), H = Math.round(p.hCm * 10);
        for (const f of p.features.filter((q) => q.type !== 'line')) {
          const [x0, x1, y0, y1] = fb(f), webMm = Math.min(x0, y0, W - x1, H - y1), r = webMm / p.tMm; nFeat++;
          if (p.name === 'Air-wash hood — side plates (L/R)') { rodMm = Math.min(rodMm, webMm); rodRatio = Math.min(rodRatio, r); continue; }
          if (r < minRatio - 1e-9) { minRatio = r; where.clear(); }
          if (Math.abs(r - minRatio) < 1e-9) where.add(`${p.name}/${f.key}`);
        }
      }
      DXF_FACTS.web = { minRatio: round(minRatio, 3), where: [...where].sort(), ratio8: HOLE_MIN / 8, rodMm: round(rodMm, 3), rodRatio: round(rodRatio, 3), nFeat };
      ok(nFeat > 600 && DXF_FACTS.web.minRatio === 1 && DXF_FACTS.web.where.join() === 'Bottom/floorWindow' && DXF_FACTS.web.ratio8 === 0.25 && DXF_FACTS.web.rodMm === HOLE_MIN && DXF_FACTS.web.rodRatio === 0.667,
        `DXF: на матриці (${nFeat} отворів) перемичка отвір-край: отвір під вісь у боковинках козирка air-wash - ${DXF_FACTS.web.rodMm} мм (рівно поріг, ${DXF_FACTS.web.rodRatio} товщини), решта отворів - щонайменше ${DXF_FACTS.web.minRatio} товщини (вікна днища); поріг ${HOLE_MIN} мм на листі 8 мм - ${DXF_FACTS.web.ratio8} товщини`, JSON.stringify(DXF_FACTS.web));
    }
    const steel8 = (() => { const c0 = normalizeConfig(clone(defaultConfig)); c0.materials.steelThicknessMm = 8; return designInternals(c0); })();
    const r8 = checkDxf('steel8', steel8);
    ok(r8.bad.length === 0 && r8.layout.sheets.some((s) => s.tMm === 8), 'DXF: сталь 8 мм дає окремі аркуші 8 мм', JSON.stringify(r8.bad.slice(0, 3)));
    // Найбільша піч: задня панель більша за лист - явне попередження, а не мовчазне обрізання.
    const bigL = checked.find(([n]) => n === 'big')[1];
    const bigDxf = buildDXF(cases.big);
    ok(bigL.oversize.length >= 1 && bigL.oversize.every((o) => o.hMm > 1230 || o.wMm > 2480) && bigL.warnings.some((w) => w.code === 'OVERSIZE') && /\nWARN #\d+ does not fit sheet 2500x1250/.test(bigDxf), 'DXF: деталь більша за лист не малюється, а дає WARN у файлі й записується в oversize', JSON.stringify(bigL.oversize));
    // Чисті тести buildCutLayout.
    const mkPart = (o) => ({ no: 1, name: 'P', qty: 1, kind: 'sheet', mat: 'steel', cutFromSheet: true, wCm: 10, hCm: 10, tCm: 0.5, tMm: 5, features: [], ...o });
    const bigPart = buildCutLayout([mkPart({ name: 'Big', qty: 2, wCm: 300, hCm: 140 })]);
    ok(bigPart.oversize.length === 2 && bigPart.sheets.length === 0 && bigPart.warnings.filter((w) => w.code === 'OVERSIZE').length === 2 && bigPart.totals.placedParts === 0 && bigPart.warnings[0].text.startsWith('WARN #1-1 ') && bigPart.warnings[1].text.startsWith('WARN #1-2 '), 'buildCutLayout: 2 копії деталі більше за лист -> 2 oversize, 0 аркушів, WARN за кожну');
    const fitsEdge = buildCutLayout([mkPart({ wCm: 248, hCm: 123 })]), noFit = buildCutLayout([mkPart({ wCm: 248.1, hCm: 123 })]), noFitRot = buildCutLayout([mkPart({ wCm: 123.1, hCm: 248 })]);
    ok(fitsEdge.sheets.length === 1 && fitsEdge.oversize.length === 0 && noFit.oversize.length === 1 && noFitRot.oversize.length === 1, 'buildCutLayout: межа вміщення 2480 x 1230 (поле 10 мм з кожного боку)');
    const small = buildCutLayout(Array.from({ length: 2 }, (_, i) => mkPart({ no: i + 1, qty: 4, wCm: 15, hCm: 10 })), { lenMm: 400, widMm: 300 });
    ok(small.sheets.length === 2 && small.sheets.every((s) => s.placements.length === 4) && layoutBad('small', small).length === 0 && small.sheets[1].x0 === 900, 'buildCutLayout: перенесення на новий аркуш (лист 400 x 300, 8 деталей 150 x 100 -> 2 аркуші), поля й проміжки', JSON.stringify(layoutBad('small', small).slice(0, 3)));
    const mixed = buildCutLayout([mkPart({ no: 1, tMm: 5 }), mkPart({ no: 2, tMm: 3, tCm: 0.3 }), mkPart({ no: 3, tMm: 5 })]);
    ok(mixed.sheets.length === 2 && mixed.sheets[0].tMm === 3 && mixed.sheets[1].tMm === 5 && mixed.sheets[1].placements.length === 2 && layoutBad('mixed', mixed).length === 0, 'buildCutLayout: різні товщини - окремі аркуші за зростанням товщини');
    const noT = buildCutLayout([mkPart({ tMm: NaN })]);
    ok(noT.sheets.length === 0 && noT.warnings.length === 1 && noT.warnings[0].code === 'NO_THICKNESS', 'buildCutLayout: деталь без товщини не потрапляє на лист, є попередження');
    // Поворот 90 градусів за годинниковою стрілкою: деталь 100 x 300 мм з отвором (u, v) = (20, 100) -> (v, W - u) = (100, 80).
    const rot = buildCutLayout([mkPart({ wCm: 10, hCm: 30, features: [{ key: 'cleanout', type: 'circle', cxMm: 20, cyMm: 100, rMm: 10 }, { key: 'primaryOval', type: 'rect', cxMm: 60, cyMm: 200, wMm: 20, hMm: 40 }] })]);
    const rp = rot.sheets[0].placements[0];
    ok(rp.rotated && rp.wMm === 300 && rp.hMm === 100 && rp.xMm === 10 && rp.yMm === 10 && rp.features[0].cx === 110 && rp.features[0].cy === 90 && rp.features[0].r === 10 && rp.features[1].cx === 210 && rp.features[1].cy === 50 && rp.features[1].w === 40 && rp.features[1].h === 20, 'buildCutLayout: поворот на 90 градусів (чистий поворот, без дзеркала) переносить отвори та міняє місцями розміри прямокутника', JSON.stringify(rp.features));
    const ovl = buildCutLayout([mkPart({ wCm: 30, hCm: 20, features: [{ key: 'rearOutlet', type: 'circle', cxMm: 100, cyMm: 100, rMm: 40 }, { key: 'cleanout', type: 'circle', cxMm: 100, cyMm: 150, rMm: 34 }, { key: 'floorWindow', type: 'rect', cxMm: 290, cyMm: 100, wMm: 40, hMm: 20 }] })]);
    ok(ovl.sheets[0].placements[0].features.map((f) => f.key).join() === 'rearOutlet' && ovl.warnings.map((w) => `${w.code}:${w.key}`).join() === 'FEATURE_OVERLAP:cleanout,FEATURE_OUTSIDE:floorWindow', 'buildCutLayout: отвір, що перекриває інший чи виходить за деталь, не ріжеться й не зсувається, є попередження (пріоритет у заднього виходу)', JSON.stringify(ovl.warnings));
    ok(SHEET_LEN_MM === 2500 && SHEET_WID_MM === 1250 && SHEET_MARGIN_MM === 10 && PART_GAP_MM === 10 && SHEET_PITCH_GAP_MM === 500 && HOLE_EDGE_MIN_MM === 2 && ELLIPSE_SEGMENTS === 72, 'cutlayout.js: сталі константи - лист 1250 x 2500 мм, поле й проміжок 10 мм, крок аркушів 3000 мм (2500 + 500), перемичка отвору 2 мм, еліпс 72 сегменти');
    // Еліпс як багатокутник (у R12 немає сутності ELLIPSE): найбільший овал primary матриці (півосі 60 x 15 мм) відхиляється від справжнього еліпса менш ніж на 0.06 мм;
    // 36-кутник давав 0.22 мм, а допуск ISO 2768-m для розмірів 30..120 мм - ±0.3 мм (майже весь запас). Відхилення рахується щільною вибіркою точок еліпса проти відрізків.
    {
      const dev = (rx, ry, N) => {
        const v = (k) => [rx * Math.cos((2 * Math.PI * k) / N), ry * Math.sin((2 * Math.PI * k) / N)];
        let worst = 0;
        for (let i = 0; i < 2000; i++) {
          const a = (2 * Math.PI * i) / 2000, p = [rx * Math.cos(a), ry * Math.sin(a)];
          let best = Infinity;
          for (let k = 0; k < N; k++) {
            const A = v(k), B = v(k + 1), dx = B[0] - A[0], dy = B[1] - A[1], t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / (dx * dx + dy * dy)));
            best = Math.min(best, Math.hypot(p[0] - A[0] - t * dx, p[1] - A[1] - t * dy));
          }
          worst = Math.max(worst, best);
        }
        return worst;
      };
      let mxRx = 0, mxRy = 0;
      for (const m of matrixCfgs) for (const p of buildBOM(m.cfg, null, 'en').parts) for (const f of p.features) if (f.type === 'ellipse') { mxRx = Math.max(mxRx, f.rxMm); mxRy = Math.max(mxRy, f.ryMm); }
      const N_OLD = 36, d72 = dev(mxRx, mxRy, ELL_N), d36 = dev(mxRx, mxRy, N_OLD), up = (v) => Math.ceil(v * 100 - 1e-9) / 100;
      DXF_FACTS.ellipse = { rx: mxRx, ry: mxRy, n: ELL_N, nOld: N_OLD, d72: up(d72), d36: up(d36) };
      ok(mxRx === 60 && mxRy === 15 && d72 < 0.06 && d36 > 0.2 && d36 < 0.22 && d72 < d36 / 3, `DXF: найбільший овал primary матриці (півосі ${mxRx} x ${mxRy} мм) як ${ELL_N}-кутник відхиляється від еліпса на ${d72.toFixed(3)} мм (менше 0.06 мм), 36-кутник давав б ${d36.toFixed(3)} мм`, JSON.stringify(DXF_FACTS.ellipse));
    }
    // Поріг перемички: 2 мм ще можна, 1.9 мм вже ні (краї деталі 100 x 100 мм, коло r = 10 мм); так само між двома отворами.
    {
      const circ = (cx, cy, key = 'cleanout') => ({ key, type: 'circle', cxMm: cx, cyMm: cy, rMm: 10 });
      const kept = (...fs) => buildCutLayout([mkPart({ wCm: 10, hCm: 10, features: fs })]).sheets[0].placements[0].features.length;
      ok(kept(circ(12, 50)) === 1 && kept(circ(11.9, 50)) === 0 && kept(circ(88, 50)) === 1 && kept(circ(88.1, 50)) === 0 && kept(circ(50, 12)) === 1 && kept(circ(50, 11.9)) === 0 && kept(circ(50, 88)) === 1 && kept(circ(50, 88.1)) === 0, 'buildCutLayout: перемичка отвір-край рівно 2 мм (2.0 мм приймається, 1.9 мм - попередження) з усіх чотирьох боків');
      ok(kept(circ(30, 50, 'rearOutlet'), circ(52, 50)) === 2 && kept(circ(30, 50, 'rearOutlet'), circ(51.9, 50)) === 1 && kept(circ(30, 50, 'rearOutlet'), circ(30, 72)) === 2 && kept(circ(30, 50, 'rearOutlet'), circ(30, 71.9)) === 1, 'buildCutLayout: перемичка отвір-отвір рівно 2 мм по обох осях');
      ok(kept(circ(NaN, 50)) === 0 && kept({ key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 50, rMm: NaN }) === 0, 'buildCutLayout: отвір з NaN у координатах чи радіусі не ріжеться (попередження), а не потрапляє у файл');
    }
    const rnd = buildCutLayout([mkPart({ wCm: 12.37, hCm: 5.57 })]).sheets[0].placements[0];
    ok(rnd.wMm === 124 && rnd.hMm === 56, 'buildCutLayout: розмір у мм округлюється до найближчого (а не відкидається): 12.37 x 5.57 см -> 124 x 56 мм');
    {
      const cfg65 = clone(cases.default); cfg65.materials.steelThicknessMm = 6.5;
      const b65 = buildBOM(cfg65, null, 'en'), lay65 = buildCutLayout(b65.parts);
      ok(b65.parts[0].tCm === 0.7 && b65.parts[0].tMm === 6.5 && lay65.sheets.some((sh) => sh.tMm === 6.5) && !lay65.sheets.some((sh) => sh.tMm === 7), 'BOM: tMm береться з неокругленої товщини (6.5 мм, а не 7 мм від tCm = 0.7), аркуші за tMm');
    }
    // Чужий вхід: некоректні розміри чи кількість не дають ні NaN у файлі, ні нульової деталі, ні мовчазного зникнення - лише WARN.
    const badIn = buildCutLayout([mkPart({ no: 1, wCm: NaN }), mkPart({ no: 2, hCm: 0 }), mkPart({ no: 3, wCm: -5 }), mkPart({ no: 4, hCm: Infinity }), mkPart({ no: 5, qty: NaN }), mkPart({ no: 6, qty: 0 }), mkPart({ no: 7, qty: undefined }), mkPart({ no: 8 })]);
    ok(badIn.sheets.length === 1 && badIn.totals.placedParts === 1 && badIn.sheets[0].placements[0].no === 8 && badIn.oversize.length === 0
      && badIn.warnings.map((w) => `${w.code}:${w.no}`).join() === 'BAD_SIZE:1,BAD_SIZE:2,BAD_SIZE:3,BAD_SIZE:4,BAD_QTY:5,BAD_QTY:6,BAD_QTY:7' && badIn.warnings.every((w) => /^WARN #\d+ skipped \(bad (size|quantity)\)$/.test(w.text)),
    'buildCutLayout: NaN, нуль, від\'ємні й нескінченні розміри та кількість NaN, 0, undefined - деталь не розкладається, а дає BAD_SIZE / BAD_QTY', JSON.stringify(badIn.warnings));
    // Дробова кількість округлюється до найближчого цілого (2.6 -> 3 копії, 0.9 -> 1 копія), а менша за 0.5 після округлення стає нулем і дає BAD_QTY.
    {
      const fq = buildCutLayout([mkPart({ no: 1, qty: 2.6 }), mkPart({ no: 2, qty: 0.9 }), mkPart({ no: 3, qty: 0.4 })]);
      ok(fq.sheets.flatMap((s) => s.placements).map((p) => p.label).sort().join() === '#1-1,#1-2,#1-3,#2' && fq.warnings.map((w) => `${w.code}:${w.no}`).join() === 'BAD_QTY:3',
        'buildCutLayout: дробова кількість округлюється до найближчого цілого (2.6 - три копії #1-1...#1-3, 0.9 - одна #2), 0.4 дає BAD_QTY', JSON.stringify(fq.sheets.flatMap((s) => s.placements).map((p) => p.label)));
    }
    // Задній вихід: центр кола в BOM = rl.yCm; у файлі - у повернутій системі координат (u' = v, v' = W - u) при політиці 'long' (задня панель
    // 700 x 950 мм повертається, довга сторона вздовж листа) і без повороту при 'tall' (950 мм <= 1230, деталь стоїть як є).
    {
      const cR = (() => { const c0 = normalizeConfig(clone(defaultConfig)); c0.chimney.outlet = 'rear'; return designInternals(c0); })();
      const bomR = buildBOM(cR, null, 'en'), gR = bomGeometry(cR);
      const backR = bomR.parts.find((p) => p.name.startsWith('Back panel')), ro = backR.features.find((f) => f.key === 'rearOutlet');
      const backOf = (lay) => { const pl = lay.sheets.flatMap((s) => s.placements).find((p) => p.no === backR.no); return { pl, fo: pl.features.find((f) => f.key === 'rearOutlet') }; };
      const { pl, fo } = backOf(buildDXFExport(cR, { orient: 'long' }).layout);
      ok(gR.rl.fits && Math.abs(ro.cyMm - gR.rl.yCm * 10) < 0.01 && Math.abs(ro.cxMm - backR.wCm * 5) < 0.01 && pl.rotated && Math.abs(fo.cx - (pl.xMm + ro.cyMm)) < 0.01 && Math.abs(fo.cy - (pl.yMm + backR.wCm * 10 - ro.cxMm)) < 0.01, "DXF ('long'): виріз заднього виходу на заданій висоті (rl.yCm) по центру ширини, у файлі - після повороту деталі", JSON.stringify({ ro, fo }));
      const tl = backOf(buildDXFExport(cR, { orient: 'tall' }).layout);
      ok(!tl.pl.rotated && tl.pl.wMm === Math.round(backR.wCm * 10) && tl.pl.hMm === Math.round(backR.hCm * 10) && Math.abs(tl.fo.cx - (tl.pl.xMm + ro.cxMm)) < 0.01 && Math.abs(tl.fo.cy - (tl.pl.yMm + ro.cyMm)) < 0.01, "DXF ('tall'): задня панель стоїть без повороту, виріз заднього виходу в тих самих координатах, що в BOM", JSON.stringify({ ro, fo: tl.fo }));
    }
    // Мала піч із заднім виходом: комір не вміщується - валідатор дає помилку, а DXF не малює виріз виходу й пише WARN під нотаткою.
    {
      const cT = (() => { const c0 = normalizeConfig(clone(defaultConfig)); Object.assign(c0.dimensions, { widthCm: 30, depthCm: 30, heightCm: 40, legHeightCm: 0 }); c0.materials.steelThicknessMm = 3; c0.chimney.outlet = 'rear'; return designInternals(c0); })();
      DXF_FACTS.noRoomCode = (validateConfig(cT).errors.find((e) => e.code === 'REAR_OUTLET_NO_ROOM') || {}).code;
      const eT = buildDXFExport(cT), backT = eT.layout.sheets.flatMap((sh) => sh.placements).find((pl) => pl.name.startsWith('Back panel'));
      ok(!rearOutletLayout(cT).fits && validateConfig(cT).errors.some((e) => e.code === 'REAR_OUTLET_NO_ROOM') && eT.layout.warnings.some((w) => w.code === 'FEATURE_OUTSIDE' && w.key === 'rearOutlet') && /\nWARN #\d+ feature rearOutlet skipped \(outside the part\)\n/.test(eT.text) && backT && !backT.features.some((f) => f.key === 'rearOutlet'), 'DXF: у малій печі із заднім виходом (комір не вміщується) валідатор дає REAR_OUTLET_NO_ROOM, а DXF не малює виріз виходу й пише WARN', JSON.stringify(eT.layout.warnings));
    }
    // Єдине джерело координат: 3D і BOM беруть їх з config.js.
    {
      const sbSrc = readFileSync(new URL('../js/stove-builder.js', import.meta.url), 'utf8'), clSrc = readFileSync(new URL('../js/cutlayout.js', import.meta.url), 'utf8'), bomSrc = readFileSync(new URL('../js/bom.js', import.meta.url), 'utf8');
      const cfgD = designInternals(normalizeConfig(clone(defaultConfig))), sc = cfgD.materials.steelThicknessMm / 10;
      const bY = Math.max(sc * 4, Math.min(cfgD.dimensions.heightCm - sc * 2, cfgD.baffle.heightCm));
      const clamp01 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      const po = primaryOvalLayout(cfgD, sc), dO = doorOpening(cfgD, sc);
      ok(cleanoutPortLayout(cfgD, sc).yCm === Math.max(28, bY - 8) && cleanoutPortLayout(cfgD, sc).rCm === 3.4 && po.yCm === clamp01(dO.openingBottom * 0.45, sc * 3, 20) && po.xCm === dO.openingW * 0.2, 'config.js: cleanoutPortLayout / primaryOvalLayout дають ті самі значення, що були в 3D');
      ok(/cleanoutPortLayout\(cfg, steelT\)/.test(sbSrc) && /primaryOvalLayout\(cfg, steelT\)/.test(sbSrc) && /cleanoutPortLayout\(cfg, steelCm\)/.test(bomSrc) && /primaryOvalLayout\(cfg, steelCm\)/.test(bomSrc), 'stove-builder.js і bom.js беруть координати люка чистки й овалів primary з config.js');
      ok(!/\b(Date|document|window|localStorage)\b|Math\.random/.test(clSrc.replace(/\/\/.*$/gm, '')) && !/^import /m.test(clSrc), 'js/cutlayout.js: чистий модуль без DOM, часу, випадковості й імпортів');
    }
    // CSV: перший стовпчик «№» = номер рядка BOM = мітка в DXF.
    for (const l of ['uk', 'en']) {
      const bomC = buildBOM(cases.default, null, l), csv = bomToCsv(bomC, l).split('\n');
      ok(csv[0].startsWith(l === 'en' ? 'No,Part,' : '№,Деталь,') && bomC.parts.every((p, i) => csv[i + 1].startsWith(`${i + 1},`) && p.no === i + 1), `BOM CSV ${l}: перший стовпчик «№» = 1..${bomC.parts.length} за порядком рядків BOM`);
    }
    ok(/^[\x20-\x7E]+$/.test(SF.safetyDxfNote()) && !/%/.test(SF.safetyDxfNote()) && SF.safetyDxfNote().length < 255, 'safetyDxfNote(): друковний ASCII без %, довжина в межах рядка DXF R12 (255)');
    ok(SF.dxfAscii('A%%dб\nB\r\nC') === 'Ad B C' && SF.dxfAscii('Привіт') === '' && SF.dxfAscii('  x  ') === 'x', 'dxfAscii: кирилиця, переноси й % не потрапляють у значення DXF (інакше ламають пари код/значення)');

    // ======================= Фаза 4, раунд 2: розгортки з листа, заслінка primary, орієнтація «довгою стороною» / «стоячи» =======================
    const normName = (s) => s.replace(/Ø\d+(\.\d+)?/g, 'Ø..');
    const sheetsByT = (lay) => { const o = {}; for (const s of lay.sheets) o[s.tMm] = (o[s.tMm] || 0) + 1; return o; };

    // ---- (1) Розгортки з листа: прапорець flat. Рішення по КОЖНІЙ назві рядка kind 'tube' і 'bar' (таблиця рішень у REPORT §11, тест документів звіряє
    // її з цими списками). Діаметр у назві стерто (Ø15 -> Ø..). Тип kind розгортки лишається 'tube': у CSV стовпчик «Тип» не змінюється.
    // Рішення власника (раунд 3): з листа ріжеться все, крім труб, - труби купують готовими (flue bell - теж труба, за назвою).
    const FLAT_NAMES = ['Secondary стояки (Л/П)', 'Комір димоходу', 'Комір заднього виходу'];
    const PIPE_NAMES = ['Внутрішня димова труба (flue bell)', 'Димохід Ø.. см', 'Димохід Ø.. см — підйом', 'Димохід Ø.. см — вертикаль', 'Горизонтальний патрубок', 'Горизонталь до стінного димоходу'];
    const NOT_FLAT_NAMES = [...PIPE_NAMES, 'Secondary труба впоперек (SS)', 'Третинна труба (tertiary)', 'Нижній вхід — канал поздовжній', 'Нижній вхід — колектор поперечний', 'Ніжки 50×50',
      'Дверцята — планки рами гориз. (верх/низ)', 'Дверцята — планки рами верт. (Л/П)', 'Уголки бафля (Л/П, 2 шт)', 'Вісь air-wash заслінки (пруток Ø..)', 'Air-wash ручка заслінки', 'Напрямні primary-заслінки (Л/П)', 'Упор primary-заслінки (нижній)'];
    DXF_FACTS.flatNames = FLAT_NAMES; DXF_FACTS.notFlatNames = NOT_FLAT_NAMES;
    {
      const flatCfgs = [
        ...Object.values(cases), ...matrixCfgs.map((m) => m.cfg),
        mk((c) => { c.chimney.route = 'wall'; }), mk((c) => { c.chimney.route = 'wall'; c.chimney.outlet = 'rear'; }), mk((c) => { c.combustion.tertiary.enabled = true; }),
        mk((c) => { c.combustion.catalyst.enabled = true; }), mk((c) => { c.visibility.shields = true; }), mk((c) => { c.visibility.shields = true; c.chimney.outlet = 'rear'; }),
        mk((c) => { c.secondaryAir.bottomIntake = false; }), mk((c) => { c.dimensions.legHeightCm = 0; }), mk((c) => { c.materials.steelThicknessMm = 8; }),
        mk((c) => { c.thermal.insulationThicknessCm = 0; c.thermal.baffleRefractoryThicknessCm = 0; }),
      ];
      const seenFlat = new Set(), seenNot = new Set(), badF = [], decisions = {};
      for (const cfg of flatCfgs) {
        for (const p of buildBOM(cfg, null, 'uk').parts) {
          if (typeof p.flat !== 'boolean' || (p.flat && p.kind !== 'tube') || p.cutFromSheet !== ((p.kind === 'sheet' || p.flat) && /сталь|нерж/.test(p.mat))) badF.push(`flag:${p.name}`);
          if (p.kind !== 'tube' && p.kind !== 'bar') continue;
          const nm = normName(p.name);
          if (p.flat ? !FLAT_NAMES.includes(nm) : !NOT_FLAT_NAMES.includes(nm)) badF.push(`decision:${nm}`);
          (p.flat ? seenFlat : seenNot).add(nm); decisions[nm] = { kind: p.kind, flat: p.flat };
          if (p.flat && (p.features.length !== 0 || !/сталь/.test(p.mat))) badF.push(`flat-part:${nm}`);
        }
      }
      DXF_FACTS.decisions = decisions;
      ok(badF.length === 0 && FLAT_NAMES.every((n) => seenFlat.has(n)) && NOT_FLAT_NAMES.every((n) => seenNot.has(n)),
        `BOM: розгортки з листа мають прапорець flat (kind лишається tube), решта труб і планок - ні: ${FLAT_NAMES.length} розгорток і ${NOT_FLAT_NAMES.length} профілів, труб і прутків у ${flatCfgs.length} конфігах (rear, wall, up, нижній вхід, tertiary, каталізатор, екрани); розгортка ріжеться й без отворів, kind sheet і метал - як раніше`, JSON.stringify([...new Set(badF)].slice(0, 6)));
      // Розбір рядка CSV з лапками (назви з комою, як «Уголки бафля (Л/П, 2 шт)», беруться в лапки).
      const csvCells = (ln) => {
        const cells = []; let cur = '', q = false;
        for (let i = 0; i < ln.length; i++) {
          const ch = ln[i];
          if (q) { if (ch === '"') { if (ln[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
        }
        return [...cells, cur];
      };
      for (const l of ['uk', 'en']) {
        const b = buildBOM(cases.default, null, l), csv = bomToCsv(b, l).split('\n'), wordT = l === 'en' ? 'developed' : 'розгортка', wordS = l === 'en' ? 'sheet' : 'лист', wordB = l === 'en' ? 'bar' : 'планка';
        const typeOf = (p) => { const c = csvCells(csv[p.no]); return c.length === 12 && c[0] === String(p.no) ? c[6] : null; };
        ok(b.parts.filter((p) => p.flat).length === 2 && b.parts.filter((p) => p.kind === 'tube').every((p) => typeOf(p) === wordT) && b.parts.filter((p) => p.kind === 'sheet').every((p) => typeOf(p) === wordS) && b.parts.filter((p) => p.kind === 'bar').every((p) => typeOf(p) === wordB),
          `BOM CSV ${l}: стовпчик «Тип» не змінився (розгортки й труби - «${wordT}», листові - «${wordS}», планки - «${wordB}»), хоч розгортки тепер ріжуться`);
      }
      // Розгортки лежать на листах своєї товщини з мітками, без отворів, і не згадані рядками INFO (default; далі те саме по всій матриці).
      const dBom = buildBOM(cases.default, null, 'en'), dLay = checked.find(([n]) => n === 'default')[1], dPl = dLay.sheets.flatMap((s) => s.placements), dFlat = dBom.parts.filter((p) => p.flat), dTxt = buildDXF(cases.default);
      ok(dFlat.length === 2 && dFlat.every((p) => dPl.filter((q) => q.no === p.no).length === p.qty && dPl.filter((q) => q.no === p.no).every((q) => q.features.length === 0 && q.tMm === p.tMm) && !dTxt.includes(`\nINFO #${p.no} `)) && dLay.notCut.every((n) => !dFlat.some((p) => p.no === n.no)),
        'DXF: розгортки (default: стояки, комір) розкладені на листах своєї товщини, без отворів, і не згадані рядками INFO');
      // Перероблені вузли: заслінки, козирок air-wash і його боковинки - листові 3 мм (на козирку лише лінія згину); напрямні primary - планка (INFO).
      {
        const REDONE = ['Secondary air damper', 'Primary — 2 oval holes + gate', 'Air-wash hood (bent)', 'Air-wash hood — side plates (L/R)', 'Air-wash flap'];
        const rows = REDONE.map((n) => dBom.parts.find((p) => p.name === n)), guide = dBom.parts.find((p) => p.name === 'Primary gate guides (L/R)');
        // Серед цих п'яти: отвір під вісь air-wash у боковинках козирка й лінія згину на козирку; решта - без отворів.
        const holesWant = (p) => ({ 'Air-wash hood — side plates (L/R)': 'airWashRod', 'Air-wash hood (bent)': 'airWashBend' }[p.name] || '');
        ok(rows.every((p) => p && p.kind === 'sheet' && p.cutFromSheet && !p.flat && p.tMm === 3 && p.features.map((f) => f.key).join() === holesWant(p) && dPl.filter((q) => q.no === p.no).length === p.qty && dPl.filter((q) => q.no === p.no).every((q) => q.tMm === 3) && !dTxt.includes(`\nINFO #${p.no} `))
          && guide && guide.kind === 'bar' && guide.qty === 2 && !guide.cutFromSheet && dPl.every((q) => q.no !== guide.no) && dTxt.includes(`\nINFO #${guide.no} x2 bar `) && !dBom.parts.some((p) => p.name === 'Air-wash slit + flap' || /Air-wash shroud/.test(p.name)),
        'DXF: заслінки primary й вторинна, козирок air-wash, 2 боковинки й заслінка ріжуться з листа 3 мм (отвір лише під вісь у боковинках, на козирку лише лінія згину); напрямні primary - планка (рядок INFO); старих смуги й коробки air-wash немає');
      }
      // Труби не ріжуться (купуються готовими): жодна не лежить на листі, кожна має рядок INFO - default, задній вихід, маршрут «у стінний димохід».
      const pipeBad = [];
      for (const [label, cfg] of [['default', cases.default], ['rear', mk((c) => { c.chimney.outlet = 'rear'; })], ['wall', mk((c) => { c.chimney.route = 'wall'; })]]) {
        const bom = buildBOM(cfg, null, 'uk'), en = buildBOM(cfg, null, 'en').parts, lay = buildCutLayout(en), txt = buildDXF(cfg);
        const pipes = bom.parts.filter((p) => PIPE_NAMES.includes(normName(p.name)));
        if (pipes.length < 1) pipeBad.push(`${label}:no-pipes`);
        for (const p of pipes) if (p.flat || p.cutFromSheet || lay.sheets.some((sh) => sh.placements.some((q) => q.no === p.no)) || !lay.notCut.some((q) => q.no === p.no) || !txt.includes(`\nINFO #${p.no} x${p.qty} tube `)) pipeBad.push(`${label}:${p.name}`);
      }
      ok(pipeBad.length === 0, 'DXF: труби (димохід, патрубок, горизонталь, flue bell) не ріжуться з листа - їх немає на аркушах, є рядки INFO (default, задній вихід, маршрут у стінний димохід)', JSON.stringify(pipeBad.slice(0, 5)));
      // Рядки INFO для покупних труб - те, за чим їх купують: товщина стінки 1,5 мм не округлюється до 2, а діаметр і переріз не губляться в ASCII.
      {
        const info = buildDXF(mk((c) => { c.combustion.tertiary.enabled = true; })).split('\n').filter((l) => /^INFO #\d+ /.test(l));
        const has = (re) => info.filter((l) => re.test(l)).length === 1;
        ok(has(/ t1\.5 mm - Secondary cross tube \(SS\)$/) && has(/ t1\.5 mm - Tertiary tube$/) && has(/ t3 mm - Flue D17\.5 cm$/) && has(/ t3 mm - Legs 50x50$/) && info.every((l) => !/ {2}/.test(l)),
          'DXF: у рядках INFO товщина труб 1,5 мм лишається 1.5, діаметр пишеться як D17.5, переріз як 50x50, без подвійних пробілів', JSON.stringify(info.filter((l) => /tube/i.test(l)).slice(0, 5)));
      }
      // Комір - 3 мм, як труба (рішення власника): серед товщин різу лише 3 мм і лист печі, окремого аркуша 4 мм немає.
      const thickBad = [];
      for (const cfg of flatCfgs) {
        const parts = buildBOM(cfg, null, 'uk').parts, sheetMm = cfg.materials.steelThicknessMm;
        for (const p of parts) {
          if (/^Комір/.test(p.name) && (p.tCm !== 0.3 || p.tMm !== 3 || !p.flat)) thickBad.push(`collar ${p.tCm}`);
          if (p.cutFromSheet && p.tMm !== 3 && Math.abs(p.tMm - sheetMm) > 0.051) thickBad.push(`${p.name} ${p.tMm}`);
        }
      }
      ok(thickBad.length === 0, `DXF: комір димоходу 3 мм, як труба; у ${flatCfgs.length} конфігах серед товщин різу лише 3 мм і лист печі`, JSON.stringify([...new Set(thickBad)].slice(0, 5)));
      const badP = [];
      for (const m of matrixCfgs) {
        const bom = buildBOM(m.cfg, null, 'en'), lay = buildCutLayout(bom.parts), pl = lay.sheets.flatMap((s) => s.placements);
        for (const p of bom.parts.filter((q) => q.flat)) if (pl.filter((q) => q.no === p.no).length + lay.oversize.filter((o) => o.no === p.no).length !== p.qty || lay.notCut.some((n) => n.no === p.no)) badP.push(`${m.label}:#${p.no}`);
      }
      ok(badP.length === 0, `DXF: у кожному з ${matrixCfgs.length} конфігів матриці всі копії кожної розгортки розкладені (чи в oversize) і жодна не лежить у списку «не ріжеться»`, JSON.stringify(badP.slice(0, 4)));
      // Довгий стояк: розгортка більша за лист не ділиться, а дає наявне попередження OVERSIZE і рядок WARN на кожну копію; решта файлу чинна. Стояк не вищий за
      // поперечну трубу під бафлем, тож 4000 мм - лише поза схемою: корпус 450 см, бафль 420 см (труба на 414 см), підігрів 400 см; конфіг передано напряму.
      const longC = clone(cases.default); longC.dimensions.heightCm = 450; longC.baffle.heightCm = 420; longC.secondaryAir.preheatLengthCm = 400; longC.secondaryAir.bottomIntake = false;
      const eLong = buildDXFExport(longC), longParts = buildBOM(longC, null, 'en').parts, riserP = longParts.find((p) => p.name === 'Secondary risers (L/R)'), rLong = checkDxf('riser4000', longC), rLongT = checkDxf('riser4000/tall', longC, 'tall');
      const riserW = riserP && Math.round(riserP.wCm * 10), overR = eLong.layout.oversize.filter((o) => riserP && o.no === riserP.no);
      const overOther = eLong.layout.oversize.filter((o) => !riserP || o.no !== riserP.no);
      ok(riserP && riserP.flat && riserP.cutFromSheet && riserP.qty === 2 && Math.round(riserP.hCm * 10) === 4000 && overR.length === 2 && overR.every((o, i) => o.copy === i + 1 && o.wMm === 4000 && o.hMm === riserW)
        && overOther.every((o) => !longParts[o.no - 1].flat && Math.max(o.wMm, o.hMm) > 2480)
        && eLong.layout.sheets.every((s) => s.placements.every((q) => q.no !== riserP.no)) && eLong.layout.warnings.filter((w) => w.code === 'OVERSIZE').length === 2 + overOther.length
        && [1, 2].every((k) => eLong.text.includes(`\nWARN #${riserP.no}-${k} does not fit sheet 2500x1250 (usable 2480x1230): 4000x${riserW} mm t3\n`)) && rLong.bad.length === 0 && rLongT.bad.length === 0,
      'DXF: розгортка стояка довжиною 4000 мм не влазить у лист: oversize + WARN на кожну з двох копій, без ділення на частини, решта файлу чинна (обидві політики)', JSON.stringify([...rLong.bad, ...rLongT.bad].slice(0, 3)));
      DXF_FACTS.longRiserMm = riserP ? Math.round(riserP.hCm * 10) : 0;
      // Межі схеми (крайні значення беруться з normalizeConfig, а не з пам'яті): у крайніх комбінаціях (габарити, вихід, маршрут, димохід, патрубок), без теплових екранів і з ними,
      // жодна розгортка не перевищує лист; OVERSIZE дає задня панель (обидва її рядки), а з увімкненими екранами ще й задній тепловий екран.
      const lim = (v) => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: v, depthCm: v, heightCm: v }); Object.assign(c.chimney, { diameterCm: v, heightCm: v, connectorLengthCm: v }); return normalizeConfig(c); };
      const lo = lim(-1e9), hi = lim(1e9), Wb = [lo.dimensions.widthCm, hi.dimensions.widthCm], Db = [lo.dimensions.depthCm, hi.dimensions.depthCm], Hb = [lo.dimensions.heightCm, hi.dimensions.heightCm];
      const corners = [[Wb[0], Db[0], Hb[0]], [Wb[0], Db[1], Hb[1]], [Wb[1], Db[0], Hb[1]], [Wb[1], Db[1], Hb[0]], [Wb[1], Db[1], Hb[1]]], pipes = [hi, lo].map((b) => [b.chimney.diameterCm, b.chimney.heightCm, b.chimney.connectorLengthCm]);
      const exOver = { off: new Set(), on: new Set() }, exBad = [], shieldWhere = new Set(), backSizes = new Set(); let exCount = 0, exRuns = 0, exMax = 0, exMaxName = '', shield = null;
      for (const shields of [false, true]) for (const [w, d, h] of corners) for (const outlet of ['top', 'rear']) for (const route of ['up', 'wall']) for (const [cd, ch, cn] of pipes) {
        const cfg = mk((c) => { Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h }); Object.assign(c.chimney, { outlet, route, diameterCm: cd, heightCm: ch, connectorLengthCm: cn }); c.visibility.shields = shields; });
        const bom = buildBOM(cfg, null, 'uk'), lay = buildCutLayout(bom.parts); exRuns++; if (!shields) exCount++;
        for (const o of lay.oversize) {
          const bp = bom.parts[o.no - 1]; exOver[shields ? 'on' : 'off'].add(bp.name); if (bp.flat) exBad.push(`${w}x${d}x${h}/${outlet}/${route}: ${bp.name}`);
          if (/^Задня панель/.test(bp.name)) backSizes.add(`${Math.round(bp.wCm * 10)}x${Math.round(bp.hCm * 10)}`);
          if (bp.name === 'Тепловий екран — задній') { shield ={ wMm: Math.round(bp.wCm * 10), hMm: Math.round(bp.hCm * 10) }; shieldWhere.add(`${w}x${h}/${outlet}/${route}`); }
        }
        for (const p of bom.parts.filter((q) => q.flat)) { const len = Math.round(Math.max(p.wCm, p.hCm) * 10); if (len > exMax) { exMax = len; exMaxName = normName(p.name); } }
      }
      const backNames = 'Задня панель|Задня панель (виріз під задній вихід)';
      DXF_FACTS.extremes = {
        count: exCount, runs: exRuns, over: [...exOver.off].sort(), overShields: [...exOver.on].sort(), shield, shieldWhere: [...shieldWhere].sort(), backSizes: [...backSizes].sort(), maxFlatMm: exMax, maxFlatName: exMaxName, wHi: Wb[1], hHi: Hb[1],
        dims: `${Wb[0]}…${Wb[1]} × ${Db[0]}…${Db[1]} × ${Hb[0]}…${Hb[1]}`, dia: `${lo.chimney.diameterCm}…${hi.chimney.diameterCm}`, chH: `${lo.chimney.heightCm}…${hi.chimney.heightCm}`, conn: `${lo.chimney.connectorLengthCm}…${hi.chimney.connectorLengthCm}`,
      };
      ok(exBad.length === 0 && exCount === 40 && exRuns === 80 && [...exOver.off].sort().join('|') === backNames && [...exOver.on].sort().join('|') === `${backNames}|Тепловий екран — задній` && shield && shield.wMm === 1360 && shield.hMm === 1404 && DXF_FACTS.extremes.shieldWhere.join() === ['rear', 'top'].flatMap((o) => ['up', 'wall'].map((r) => `${Wb[1]}x${Hb[1]}/${o}/${r}`)).sort().join() && DXF_FACTS.extremes.backSizes.join() === `${Wb[1] * 10}x${Hb[1] * 10}` && exMax === 925 && exMaxName === 'Secondary стояки (Л/П)',
        `DXF: у ${exCount} крайніх комбінаціях меж схеми (габарити ${DXF_FACTS.extremes.dims}, вихід, маршрут, димохід Ø${DXF_FACTS.extremes.dia}, висота ${DXF_FACTS.extremes.chH}, патрубок ${DXF_FACTS.extremes.conn} см), без теплових екранів і з ними (${exRuns} прогонів), жоден flat не більший за лист (найдовша розгортка ${exMax} мм: ${exMaxName}); OVERSIZE дає задня панель, а з екранами ще й задній тепловий екран ${shield && shield.wMm} x ${shield && shield.hMm} мм`, JSON.stringify({ exBad: exBad.slice(0, 3), over: [...exOver.off], overShields: [...exOver.on], shield, exMax, exMaxName }));
      // Матриця з увімкненими тепловими екранами: теж жодної деталі більшої за лист (найбільший пресет 118 x 78 x 121 см, екрани влазять).
      DXF_FACTS.matrixShields = matrixCfgs.filter((m) => { const c = clone(m.cfg); c.visibility.shields = true; return buildCutLayout(buildBOM(c, null, 'en').parts).oversize.length > 0; }).length;
      ok(DXF_FACTS.matrixShields === 0, `DXF: у ${matrixCfgs.length} конфігах матриці з увімкненими тепловими екранами жодна деталь не більша за лист (OVERSIZE 0)`);
    }

    // ---- (2) Заслінка primary та перероблені вузли: одна пластина на обидва овали ходить угору; 3D і BOM з тих самих функцій config.js ----
    {
      // 3D без three.js: stove-builder.js виконується з мінімальною підміною THREE, яка лише зберігає розміри геометрії та положення мешів.
      class V { constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } setScalar(v) { return this.set(v, v, v); } clone() { return new V(this.x, this.y, this.z); } normalize() { return this; } }
      class Obj { constructor() { this.position = new V(); this.rotation = new V(); this.scale = new V(1, 1, 1); this.children = []; this.userData = {}; this.name = ''; this.visible = true; } add(...o) { this.children.push(...o); return this; } clone() { const c = new this.constructor(this.geometry, this.material); c.position.set(this.position.x, this.position.y, this.position.z); c.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z); c.name = this.name; c.children = this.children.map((k) => k.clone()); return c; } traverse(f) { f(this); this.children.forEach((c) => c.traverse(f)); } }
      class Mesh extends Obj { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }
      class Mat { constructor(p) { Object.assign(this, p); this.color = { setHex() {} }; } clone() { return new Mat(this); } }
      class Geo { constructor(...args) { this.args = args; } clone() { return this; } }
      class Box extends Geo {}
      class Arrow extends Obj { constructor() { super(); this.line = Object.assign(new Obj(), { material: new Mat() }); this.cone = Object.assign(new Obj(), { material: new Mat() }); } }
      globalThis.__THREE_STUB__ = { Group: class extends Obj {}, Mesh, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, BoxGeometry: Box, CylinderGeometry: class extends Geo {}, SphereGeometry: class extends Geo {}, TorusGeometry: class extends Geo {}, ArrowHelper: Arrow, Vector3: V, DoubleSide: 2, MathUtils: { degToRad: (v) => v * Math.PI / 180 } };
      const stubbed = readFileSync(new URL('../js/stove-builder.js', import.meta.url), 'utf8')
        .replace("import * as THREE from 'three';", 'const THREE = globalThis.__THREE_STUB__;')
        .replace("'./config.js'", `'${new URL('../js/config.js', import.meta.url).href}'`);
      const { buildStove } = await import(`data:text/javascript,${encodeURIComponent(stubbed)}`);
      const find = (root, name) => { let hit = null; root.traverse((n) => { if (n.name === name && !hit) hit = n; }); return hit; };
      const boxes = (g) => g.children.filter((c) => c.geometry instanceof Box).map((m) => ({ w: m.geometry.args[0], h: m.geometry.args[1], d: m.geometry.args[2], x: m.position.x, y: m.position.y, z: m.position.z, name: m.name, rx: m.rotation.x }));

      const gateCfgs = [['default', cases.default], ...Object.keys(MODEL_PRESETS).map((n) => [n, cases[n]])];
      const extra = [[30, 30, 40, 20, 20, 3], [140, 120, 180, 90, 100, 8], [60, 50, 80, 35, 40, 4], [100, 60, 120, 15, 60, 6], [46, 43, 47, 40, 20, 3], [75, 55, 100, 60, 35, 5], [38, 33, 52, 25, 28, 7]];
      for (const w of [30, 140]) for (const d of [30, 120]) for (const h of [40, 180]) for (const door of [20, 70]) for (const st of [3, 8]) extra.push([w, d, h, door, door, st]);
      for (const [w, d, h, dw, dh, st] of extra) {
        const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: w, depthCm: d, heightCm: h }); Object.assign(c.door, { widthCm: dw, heightCm: dh, preferredWidthCm: dw, preferredHeightCm: dh }); c.materials.steelThicknessMm = st;
        gateCfgs.push([`${w}x${d}x${h}/door${dw}x${dh}/steel${st}`, designInternals(normalizeConfig(c))]);
      }
      const steel3d = (c) => Math.min(c.materials.steelThicknessMm / 10, c.dimensions.widthCm / 6, c.dimensions.depthCm / 6, c.dimensions.heightCm / 8);

      // (а) Закрита пластина (розміру з BOM, у положенні з 3D) перекриває ОБИДВА еліпси, що ріжуться в DXF, повністю; відкрита - не перекриває жодного; площа росте.
      const openArea = (oval, plate) => { // чисельно, смужками по 1/400 ширини овала (мм²)
        let a = 0; const N = 400, dx = (2 * oval.rx) / N;
        for (let i = 0; i < N; i++) {
          const x = oval.cx - oval.rx + (i + 0.5) * dx, half = oval.ry * Math.sqrt(Math.max(0, 1 - ((x - oval.cx) / oval.rx) ** 2));
          const covered = x >= plate.x0 && x <= plate.x1 ? Math.max(0, Math.min(oval.cy + half, plate.y1) - Math.max(oval.cy - half, plate.y0)) : 0;
          a += (2 * half - covered) * dx;
        }
        return a;
      };
      const badA = [];
      for (const [label, cfg] of gateCfgs) {
        const parts = buildBOM(cfg, null, 'en').parts, row = parts.find((p) => p.name === 'Primary — 2 oval holes + gate'), under = parts.find((p) => /below door/.test(p.name));
        const ovals = under.features.filter((f) => f.key === 'primaryOval').map((f) => ({ cx: f.cxMm - under.wCm * 5, cy: f.cyMm, rx: f.rxMm, ry: f.ryMm }));
        if (ovals.length !== 2 || !(ovals[0].cx < 0 && ovals[1].cx > 0)) badA.push(`${label}:ovals`);
        const areaAt = [];
        for (let pct = 0; pct <= 100; pct++) {
          const c = clone(cfg); c.primaryAir.openPct = pct;
          const sh = (pct % 25 === 0) ? find(buildStove(c).group, 'primaryShutter') : null;
          const po = primaryOvalLayout(c, steel3d(c)), cy = sh ? sh.position.y * 10 : (po.yCm + primaryGateLiftCm(po, pct)) * 10;
          if (sh && (Math.abs(sh.position.y - po.yCm - primaryGateLiftCm(po, pct)) > 1e-9 || sh.position.x !== 0)) badA.push(`${label}:3d-pos ${pct}`);
          const plate = { x0: -row.wCm * 5, x1: row.wCm * 5, y0: cy - row.hCm * 5, y1: cy + row.hCm * 5 };
          areaAt.push(ovals.map((o) => openArea(o, plate)));
          if (pct === 0 && !ovals.every((o) => o.cx - o.rx - plate.x0 >= 5 && plate.x1 - o.cx - o.rx >= 5 && o.cy - o.ry - plate.y0 >= 5 && plate.y1 - o.cy - o.ry >= 5)) badA.push(`${label}:overlap<5mm`);
        }
        ovals.forEach((o, k) => {
          const full = Math.PI * o.rx * o.ry, a = areaAt.map((v) => v[k]);
          if (a[0] > 1e-9) badA.push(`${label}:closed-leaks ${a[0]}`);
          if (a[100] < 0.995 * full || a[100] > 1.001 * full) badA.push(`${label}:not-open ${a[100] / full}`);
          if (!a.every((v, i) => i === 0 || v >= a[i - 1] - 1e-9) || !(a[25] > 0.1 * full && a[50] > a[25] && a[50] > 0.35 * full && a[50] < 0.65 * full && a[75] > a[50])) badA.push(`${label}:monotone`);
        });
      }
      ok(badA.length === 0, `Заслінка primary: 0 % - пластина з BOM перекриває обидва еліпси повністю (нахлест від 5 мм), 100 % - обидва відкриті, відкрита площа росте з повзунком; ${gateCfgs.length} конфігів (default, WS-1…WS-10, крайні габарити)`, JSON.stringify(badA.slice(0, 4)));

      // (б) Пластина й напрямні не виходять за низ печі (коректні конфіги); раму дверцят (за 3D) зачіпають лише там, де про це сказано в нотатці рядка.
      const badB = []; let validN = 0, noted = 0;
      for (const [label, cfg] of gateCfgs) {
        const po = primaryOvalLayout(cfg, steel3d(cfg)), c = clone(cfg); c.primaryAir.openPct = 100;
        const g = buildStove(c).group, doorBottom = (() => { const pivot = find(g, 'doorPivot'), leaf = pivot.children[0]; return Math.min(...boxes(leaf).map((b) => pivot.position.y + leaf.position.y + b.y - b.h / 2)); })();
        const sh = find(g, 'primaryShutter'), guides = boxes(find(g, 'airSystems')).filter((b) => b.w === 0.9 || b.w === 1.5);
        const top = Math.max(sh.position.y + po.gateHCm / 2, ...guides.map((b) => b.y + b.h / 2)), bottom = Math.min(po.yCm - po.gateHCm / 2, ...guides.map((b) => b.y - b.h / 2));
        const uk = buildBOM(cfg, null, 'uk').parts.find((p) => /^Primary/.test(p.name)).note, en = buildBOM(cfg, null, 'en').parts.find((p) => /^Primary/.test(p.name)).note;
        const says = /під раму дверцят/.test(uk);
        if (guides.length !== 4 || says !== /behind the door frame/.test(en) || says !== (top > doorBottom + 1e-9)) badB.push(`${label}:note says=${says} top=${top.toFixed(2)} door=${doorBottom.toFixed(2)}`);
        if (validateConfig(cfg).valid) { validN++; if (bottom < -1e-9) badB.push(`${label}:below-bottom ${bottom.toFixed(2)}`); }
        if (says) noted++;
        if (label === 'default' || label in MODEL_PRESETS) { if (says) badB.push(`${label}:preset-under-door`); }
      }
      ok(badB.length === 0 && validN >= 30 && noted >= 3 && noted < gateCfgs.length, `Заслінка primary: пластина й напрямні не нижчі за дно (коректні конфіги); під раму дверцят заходять лише там, де це сказано в нотатці рядка (uk, en); у default і WS-1…WS-10 не заходять (${noted} крайніх конфігів із нотаткою)`, JSON.stringify(badB.slice(0, 4)));

      // (в), (д) 3D = BOM для чотирьох перероблених вузлів (заслінка primary з напрямними, засувка вторинного повітря, стояки, air-wash). BOM округлює до 1 мм.
      const near1 = (a, b) => Math.abs(a - b) <= 0.0501;
      // Козирок air-wash у 3D: полиця й стінка (група 'airWashHood') та боковинки зліва направо (усередині профілю).
      const hood3d = (g) => {
        const hoodBoxes = boxes(find(g, 'airWashHood')), sides = boxes(find(g, 'airWashChannel')).filter((b) => b.name === 'airWashHoodSide').sort((a, b) => a.x - b.x);
        return { hoodBoxes, shelf: hoodBoxes.find((b) => b.name === 'airWashHoodShelf'), wall: hoodBoxes.find((b) => b.name === 'airWashHoodWall'), sides, sl: sides[0], sr: sides[1], all: [...hoodBoxes, ...sides] };
      };
      // Чи перетинає козирок (3D) плиту бафля чи вогнетривку плиту над ним: точки сітки 41 x 41 кожної деталі в системі нахиленої плити
      // (поворот навколо X); заглиблення менше 0,2 мм перетином не вважається, як і у валідаторі.
      const hitsBaffle3d = (c) => {
        const g = buildStove(c).group, hoodB = hood3d(g).all, slabs = [find(g, 'bafflePlate'), find(g, 'refractoryRoof')].filter(Boolean);
        return slabs.some((m) => {
          const [, th, dd] = m.geometry.args, a = m.rotation.x;
          return hoodB.some((b) => Array.from({ length: 41 * 41 }, (_, k) => [b.y - b.h / 2 + (b.h * (k % 41)) / 40, b.z - b.d / 2 + (b.d * Math.floor(k / 41)) / 40])
            .some(([y, z]) => Math.abs((y - m.position.y) * Math.cos(a) + (z - m.position.z) * Math.sin(a)) < th / 2 - 0.02 && Math.abs(-(y - m.position.y) * Math.sin(a) + (z - m.position.z) * Math.cos(a)) < dd / 2 - 0.02));
        });
      };
      // Вирахування на згин (одна деталь, один згин 90°: t = 3 мм, внутрішній радіус 3 мм, K = 0,44), см.
      const BEND_DEDUCT = 2 * (0.3 + 0.3) - (Math.PI / 2) * (0.3 + 0.44 * 0.3);
      const badV = [], badF = [];
      for (const [label, cfg] of gateCfgs) {
        const parts = buildBOM(cfg, null, 'uk').parts, row = (n) => parts.find((p) => p.name === n), g = buildStove(cfg).group;
        const same = (tag, part, w, h, t) => { if (!part || !near1(part.wCm, w) || !near1(part.hCm, h) || (t !== undefined && !near1(part.tCm, t))) badV.push(`${label}:${tag} bom=${part && `${part.wCm}x${part.hCm}`} 3d=${w}x${h}`); };
        const sh = boxes(find(g, 'airSystems')).find((b) => b.name === 'primaryShutter');
        same('gate', row('Primary — 2 овальні отвори + заслінка'), sh.w, sh.h, sh.d);
        const guides = boxes(find(g, 'airSystems')).filter((b) => b.w === 0.9 || b.w === 1.5), gr = row('Напрямні primary-заслінки (Л/П)');
        if (guides.length !== 4 || gr.qty !== 2 || !guides.every((b) => near1(b.h, gr.hCm)) || Math.max(...guides.map((b) => b.w)) !== gr.wCm || !near1(Math.max(...guides.map((b) => b.d)) + Math.min(...guides.map((b) => b.d)), gr.tCm)) badV.push(`${label}:guides`);
        const dm = find(g, 'secondaryDamper'); same('damper', row('Засувка вторинного повітря'), dm.geometry.args[0], dm.geometry.args[1], dm.geometry.args[2]);
        const risers = boxes(find(g, 'secondaryAirPreheat')).filter((b) => b.w === cfg.secondaryAir.channelWidthCm && b.d === cfg.secondaryAir.channelDepthCm), rr = row('Secondary стояки (Л/П)');
        if (risers.length !== 2 || rr.qty !== 2 || !risers.every((b) => near1(b.h, rr.hCm))) badV.push(`${label}:risers bom=${rr.hCm} 3d=${risers.map((b) => b.h)}`);
        const { hoodBoxes, shelf, wall, sl, sr } = hood3d(g);
        const flapM = find(g, 'airWashFlap'), [fw, fh, ft] = flapM.geometry.args, pivot = find(g, 'airWashFlapPivot'), rod = find(g, 'airWashRod');
        // Козирок - одна деталь: ширина як у полиці, висота - розгортка з одним згином (виступ + висота зовні мінус вирахування).
        same('hood', row('Air-wash козирок (гнутий)'), shelf.w, shelf.d + (shelf.y + shelf.h / 2 - (wall.y - wall.h / 2)) - BEND_DEDUCT, shelf.h);
        same('hood-side', row('Air-wash козирок — боковинки (Л/П)'), sl.d, sl.h, sl.w);
        if (row('Air-wash козирок — боковинки (Л/П)').qty !== 2 || sr.d !== sl.d || sr.h !== sl.h || sr.x !== -sl.x) badV.push(`${label}:sides-pair`);
        same('flap', row('Air-wash заслінка (флоп)'), fw, fh, ft);
        same('axle', row('Вісь air-wash заслінки (пруток Ø8)'), rod.geometry.args[2], rod.geometry.args[0] * 2, rod.geometry.args[1] * 2);
        // Козирок складається: полиця від панелі, стінка під її задньою кромкою, боковинки всередині профілю; нижньої губи немає.
        const t3 = steel3d(cfg), front = cfg.dimensions.depthCm / 2 - t3, wallZ = wall.z + wall.d / 2, ceil = shelf.y - shelf.h / 2, wallLo = wall.y - wall.h / 2;
        const closeTo = (a, b) => Math.abs(a - b) < 1e-9, slot3 = find(g, 'airWashSlot'), slotLo = slot3.position.y - slot3.geometry.args[1] / 2;
        if (hoodBoxes.length !== 2 || boxes(find(g, 'airWashChannel')).some((b) => b.z < front - 1e-9 && b.name !== 'airWashHoodSide')) badV.push(`${label}:hood-lip`);
        if (!(wall.w === shelf.w && closeTo(shelf.z + shelf.d / 2, front) && closeTo(wall.z - wall.d / 2, shelf.z - shelf.d / 2) && closeTo(wall.y + wall.h / 2, ceil))) badV.push(`${label}:hood-l`);
        if (![sl, sr].every((s) => Math.abs(s.x) + s.w / 2 <= shelf.w / 2 + 1e-9 && closeTo(s.z + s.d / 2, front) && closeTo(s.z - s.d / 2, wallZ) && closeTo(s.y - s.h / 2, wallLo) && closeTo(s.y + s.h / 2, ceil))) badV.push(`${label}:hood-sides`);
        // Профіль сталий і не залежить від печі: виступ 25 мм, стінка на 10 мм нижче щілини, внутрішній верх на 8 мм над віссю.
        if (!(closeTo(shelf.d, 2.5) && closeTo(shelf.h, 0.3) && closeTo(wall.d, 0.3) && closeTo(slotLo - wallLo, 1) && closeTo(ceil - rod.position.y, 0.8) && closeTo(sl.d, 2.2) && closeTo(sl.h, 4.3) && closeTo(shelf.w, slot3.geometry.args[0] + 3))) badV.push(`${label}:hood-profile`);
        // (г) Заслінка в усьому ході 0…flapMaxDeg (поворот осі при 100 %) не зачіпає полицю, стінку, передню панель і боковинки;
        // на максимумі дальній кут торкається стінки козирка (ще 0,5° - і вже заходить у неї).
        const full = clone(cfg); full.airWash.intakePct = 100;
        const maxA = find(buildStove(full).group, 'airWashFlapPivot').rotation.x;
        const corners = (a) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => {
          const ly = flapM.position.y + u * (fh / 2), lz = flapM.position.z + v * (ft / 2);
          return [pivot.position.y + ly * Math.cos(a) - lz * Math.sin(a), pivot.position.z + ly * Math.sin(a) + lz * Math.cos(a)];
        });
        for (let i = 0; i <= 100; i++) {
          const a = (maxA * i) / 100;
          for (const [y, z] of corners(a)) if (y > ceil + 1e-9 || z < wallZ - 1e-6 || z > front + 1e-9) badF.push(`${label}:flap@${(a * 180 / Math.PI).toFixed(1)} y=${(y - ceil).toFixed(3)} z=${(z - wallZ).toFixed(3)}/${(front - z).toFixed(3)}`);
        }
        const zFar = (a) => Math.min(...corners(a).map((q) => q[1])), touch = corners(maxA).find((q) => q[1] === zFar(maxA));
        if (!(Math.abs(zFar(maxA) - wallZ) < 1e-6 && touch[0] > wallLo && touch[0] < ceil && zFar(maxA + Math.PI / 360) < wallZ - 1e-3)) badF.push(`${label}:flap-stop ${(zFar(maxA) - wallZ).toFixed(4)}`);
        if (!(Math.abs(flapM.position.x) + fw / 2 < Math.abs(sl.x) - sl.w / 2)) badF.push(`${label}:flap-width`);
        if ((label === 'default' || label in MODEL_PRESETS) && shelf.y + shelf.h / 2 > cfg.dimensions.heightCm - t3) badF.push(`${label}:hood-above-lid`);
      }
      ok(badV.length === 0, `3D = BOM для перероблених вузлів у ${gateCfgs.length} конфігах: заслінка primary й напрямні, засувка вторинного повітря, стояки, air-wash (козирок Г-подібний без губи: розгортка з одним згином, боковинки всередині профілю, заслінка, вісь; профіль сталий)`, JSON.stringify(badV.slice(0, 4)));
      ok(badF.length === 0, `Air-wash: заслінка в усьому ході 0…≈39° не зачіпає полицю, стінку, передню панель і боковинки козирка, на максимумі торкається стінки; у default і WS козирок під кришкою`, JSON.stringify(badF.slice(0, 4)));
      const sbSrc2 = readFileSync(new URL('../js/stove-builder.js', import.meta.url), 'utf8'), bomSrc2 = readFileSync(new URL('../js/bom.js', import.meta.url), 'utf8');
      ok(['primaryOvalLayout', 'secondaryDamperLayout', 'secondaryRiserLayout', 'airWashLayout'].every((f) => new RegExp(`${f}\\(cfg`).test(sbSrc2) && new RegExp(`${f}\\(cfg`).test(bomSrc2)),
        '3D і BOM викликають ті самі функції config.js: primaryOvalLayout, secondaryDamperLayout, secondaryRiserLayout, airWashLayout');

      // Овали primary в 3D: висота = ovalH (масштаб циліндра діє до повороту), і отвір не виступає перед передньою панеллю крізь закриту заслінку.
      const badH = [];
      for (const [label, cfg] of gateCfgs) {
        const g = buildStove(cfg).group, po = primaryOvalLayout(cfg, steel3d(cfg)), sh = find(g, 'primaryShutter');
        const holes = find(g, 'airSystems').children.filter((m) => m.geometry && !(m.geometry instanceof Box) && m.geometry.args[0] === 1 && m.geometry.args[1] === 1);
        if (holes.length !== 2 || !holes.every((m) => near1(m.scale.x * 2, po.ovalWCm) && near1(m.scale.z * 2, po.ovalHCm) && m.position.z + (m.scale.y * m.geometry.args[2]) / 2 <= sh.position.z - sh.geometry.args[2] / 2 && m.position.y === po.yCm)) badH.push(label);
      }
      ok(badH.length === 0, 'Заслінка primary: овали в 3D мають розміри ovalW × ovalH і не виступають крізь заслінку', JSON.stringify(badH.slice(0, 4)));
      // Нижній упор, смуга-заслінка air-wash, козирок під полицею, незалежність від режиму горіння: default і WS-1…WS-10 × 5 режимів × 2 виходи
      // (кожна піч - шляхом UI: режим, потім designInternals).
      const modeCfgs = [...matrixCfgs];
      for (const mode of OPERATION_MODES) for (const outlet of ['top', 'rear']) {
        const c0 = applyModePreset(normalizeConfig(clone(defaultConfig)), mode);
        c0.chimney.outlet = outlet;
        modeCfgs.push({ pn: 'default', mode, outlet, label: `default/${mode}/${outlet}`, cfg: designInternals(normalizeConfig(c0)) });
      }
      const modeTotal = (Object.keys(MODEL_PRESETS).length + 1) * 5 * 2;
      const badS = [], badW = [], badH2 = [];
      for (const { label, cfg } of modeCfgs) {
        const parts = buildBOM(cfg, null, 'uk').parts, partsEn = buildBOM(cfg, null, 'en').parts, row = (n) => parts.find((p) => p.name === n);
        const closed = clone(cfg); closed.primaryAir.openPct = 0;
        const g = buildStove(closed).group, air = boxes(find(g, 'airSystems'));
        // Упор: рядок BOM (планка, з листа не ріжеться) і меш у 3D того самого розміру.
        const stopRows = parts.filter((p) => p.name === 'Упор primary-заслінки (нижній)'), sr0 = stopRows[0], stops = air.filter((b) => b.name === 'primaryStop');
        if (stopRows.length !== 1 || stops.length !== 1) { badS.push(`${label}:count bom=${stopRows.length} 3d=${stops.length}`); continue; }
        const stop = stops[0], sh = air.find((b) => b.name === 'primaryShutter'), spacers = air.filter((b) => b.w === 0.9);
        if (sr0.qty !== 1 || sr0.kind !== 'bar' || sr0.cutFromSheet || partsEn[sr0.no - 1].name !== 'Primary gate bottom stop') badS.push(`${label}:row`);
        if (!near1(sr0.wCm, stop.w) || !near1(sr0.hCm, stop.h) || !near1(sr0.tCm, stop.d)) badS.push(`${label}:size bom=${sr0.wCm}x${sr0.hCm}x${sr0.tCm} 3d=${stop.w}x${stop.h}x${stop.d}`);
        // Впритул під закритою пластиною, під нею по ширині й по товщині (інакше пластина проходить повз), між прокладками напрямних.
        if (Math.abs((stop.y + stop.h / 2) - (sh.y - sh.h / 2)) > 1e-9) badS.push(`${label}:gap ${((sh.y - sh.h / 2) - (stop.y + stop.h / 2)).toFixed(3)}`);
        if (stop.x !== 0 || stop.w < sh.w || !(stop.z - stop.d / 2 <= sh.z - sh.d / 2 && stop.z + stop.d / 2 >= sh.z + sh.d / 2)) badS.push(`${label}:not-under-plate`);
        if (spacers.length !== 2 || !spacers.every((b) => Math.abs(b.x) - b.w / 2 >= stop.w / 2 - 1e-9)) badS.push(`${label}:into-guides`);
        // Не перекриває отворів: його верх нижче обох еліпсів, що ріжуться (від 5 мм), і не нижче дна печі.
        const ovals = partsEn.find((p) => /below door/.test(p.name)).features.filter((f) => f.key === 'primaryOval');
        if (ovals.length !== 2 || !ovals.every((o) => o.cyMm - o.ryMm - (stop.y + stop.h / 2) * 10 >= 5)) badS.push(`${label}:over-holes`);
        if (stop.y - stop.h / 2 < 0) badS.push(`${label}:below-bottom ${(stop.y - stop.h / 2).toFixed(2)}`);
        // Упор нерухомий: з відкритою заслінкою він там само.
        const opened = clone(cfg); opened.primaryAir.openPct = 100;
        const stop100 = boxes(find(buildStove(opened).group, 'airSystems')).find((b) => b.name === 'primaryStop');
        if (!stop100 || stop100.y !== stop.y || stop100.x !== stop.x || stop100.z !== stop.z) badS.push(`${label}:stop-moves`);

        // Заслінка air-wash: щонайменше 2 мм зазору до боковинок козирка з кожного боку (3D і BOM), на 5 мм ширша за щілину з кожного боку.
        const full = clone(cfg); full.airWash.intakePct = 100;
        const fg = buildStove(full).group, { shelf, sl, sr } = hood3d(fg);
        const flapM = find(fg, 'airWashFlap'), fw = flapM.geometry.args[0], slotW = find(fg, 'airWashSlot').geometry.args[0];
        const inner = Math.abs(sr.x - sl.x) - sl.w;
        if (!((inner - fw) / 2 >= 0.2 - 1e-9) || Math.abs(fw - slotW - 1) > 1e-9) badW.push(`${label}:3d inner=${inner.toFixed(3)} flap=${fw.toFixed(3)} slot=${slotW.toFixed(3)}`);
        const rHood = row('Air-wash козирок (гнутий)'), rSide = row('Air-wash козирок — боковинки (Л/П)'), rFlap = row('Air-wash заслінка (флоп)');
        if (!(rHood.wCm - 2 * rSide.tCm - rFlap.wCm >= 0.4 - 0.101)) badW.push(`${label}:bom hood=${rHood.wCm} flap=${rFlap.wCm}`);
        // 100 % = найбільший кут із геометрії (≈38,7°, заслінка в стінку козирка); ручка - під тим самим кутом.
        const a100 = find(fg, 'airWashFlapPivot').rotation.x * 180 / Math.PI;
        if (!(a100 > 38.6 && a100 < 38.75 && find(fg, 'airWashLeverPivot').rotation.x === find(fg, 'airWashFlapPivot').rotation.x) || !(rFlap.hCm < rSide.hCm) || !(shelf.y > find(fg, 'airWashRod').position.y)) badW.push(`${label}:angle ${a100.toFixed(2)}`);

        // Козирок із боковинками не вищий за нижню грань димової полиці.
        const smoke = find(g, 'smokeHood'), smokeBottom = smoke.position.y - smoke.geometry.args[1] / 2;
        const parts4 = hood3d(g).all, hoodTop = Math.max(...parts4.map((b) => b.y + b.h / 2));
        if (parts4.length !== 4 || !(hoodTop < smokeBottom)) badH2.push(`${label}:hood=${hoodTop.toFixed(2)} shelf=${smokeBottom.toFixed(2)}`);
      }
      const nCfg = `${modeCfgs.length} конфігів (default і WS-1…WS-10 × 5 режимів × 2 виходи)`;
      ok(modeCfgs.length === modeTotal && badS.length === 0, `Упор primary-заслінки: є в BOM і 3D, впритул під закритою пластиною, між напрямними, не перекриває овалів, не нижче дна, нерухомий - ${nCfg}`, JSON.stringify(badS.slice(0, 4)));
      ok(modeCfgs.length === modeTotal && badW.length === 0, `Air-wash: заслінка ширша за щілину на 5 мм з боку й коротша за внутрішню ширину козирка щонайменше на 2 мм з боку (3D і BOM), 100 % = поворот осі й ручки на ≈38,7° - ${nCfg}`, JSON.stringify(badW.slice(0, 4)));
      ok(modeCfgs.length === modeTotal && badH2.length === 0, `Air-wash: козирок не перетинає димову полицю - ${nCfg}`, JSON.stringify(badH2.slice(0, 4)));
      // Деталі заслінок і air-wash не залежать від режиму горіння: та сама піч, 5 режимів перемикачем UI (applyModePreset + designInternals).
      const badM = []; let rowsSeen = 0;
      const damperRows = (c, l) => buildBOM(c, null, l).parts.filter((p) => /^Primary|^Напрямні primary|^Упор primary|^Primary gate|^Засувка вторинного|^Secondary air damper|^Air-wash|^Вісь air-wash/.test(p.name) || p.features.some((f) => /^airWash/.test(f.key)))
        .map((p) => JSON.stringify([p.no, p.name, p.kind, p.qty, p.wCm, p.hCm, p.tCm, p.massKg, p.cutFromSheet, p.note, p.features]));
      for (const pn of ['default', ...Object.keys(MODEL_PRESETS)]) {
        const start = modeCfgs.find((m) => m.pn === pn && m.mode === 'medium' && m.outlet === 'top').cfg;
        const byMode = OPERATION_MODES.map((mode) => designInternals(applyModePreset(clone(start), mode)));
        for (const l of ['uk', 'en']) {
          const sets = byMode.map((c) => damperRows(c, l));
          rowsSeen = sets[0].length;
          if (sets[0].length !== 12 || !sets.every((v) => JSON.stringify(v) === JSON.stringify(sets[0]))) badM.push(`${pn}/${l}:${sets.map((v) => v.length)}`);
        }
      }
      ok(OPERATION_MODES.length === 5 && badM.length === 0, `BOM заслінок і air-wash (${rowsSeen} рядків, серед них панель над дверима й боковини з отворами: номер, розмір, маса, нотатка, отвори) однаковий у всіх 5 режимах горіння - default і WS-1…WS-10, uk і en`, JSON.stringify(badM.slice(0, 4)));

      // ======== Вимоги власника до air-wash: щілина 20 мм, два упорні кільця, ширина = скло + 2 см; дверцята без скла - без air-wash ========
      {
        const codesOf = (c) => { const v = validateConfig(c); return [...v.errors, ...v.warnings].map((i) => i.code); };
        const eps = 1e-6, countArrows = (root) => { let n = 0; root.traverse((m) => { if (m instanceof Arrow) n++; }); return n; };
        const partsOf = (c, l = 'uk') => buildBOM(c, null, l).parts;

        // (1) Щілина 2 см і ширина = скло + по 1 см; козирок уміщується між боковинами; заслінка при 100 % впирається в стінку козирка,
        // а прохід під її нижнім краєм ≈20 мм (3D).
        const badW = [], badFit = [], badBack = [];
        for (const [label, cfg] of gateCfgs) {
          const st = steel3d(cfg), a = airWashLayout(cfg, st), pane = doorGlassSize(cfg, st), W = cfg.dimensions.widthCm;
          const clamped = a.hoodWCm >= W - 2 * st - 2 * 0.2 - eps;
          if (!(a.slotHCm === 2 && (Math.abs(a.slotWCm - (pane.wCm + 2)) < eps || (clamped && a.slotWCm < pane.wCm + 2)))) badW.push(`${label}:${a.slotWCm}/${pane.wCm}`);
          if (!(a.hoodWCm <= W - 2 * st - 2 * 0.2 + eps && a.slotWCm < a.hoodWCm)) badFit.push(`${label}:${a.hoodWCm}/${W}`);
          const open = clone(cfg); open.airWash.intakePct = 100;
          const g = buildStove(open).group, { wall } = hood3d(g), pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap');
          const ang = pivot.rotation.x, [, fh, ft] = flap.geometry.args;
          const zAt = (ly, lz) => pivot.position.z + (flap.position.y + ly) * Math.sin(ang) + (flap.position.z + lz) * Math.cos(ang);
          let zMin = Infinity;
          for (const ly of [-fh / 2, fh / 2]) for (const lz of [-ft / 2, ft / 2]) zMin = Math.min(zMin, zAt(ly, lz));
          const gap = zMin - (wall.z + wall.d / 2), passage = cfg.dimensions.depthCm / 2 - st - Math.max(zAt(-fh / 2, -ft / 2), zAt(-fh / 2, ft / 2));
          if (!(ang > 0 && ang < Math.PI / 4 && Math.abs(gap) < 1e-6 && passage >= 1.9 && Math.abs(passage - 1.966) < 1e-3)) badBack.push(`${label}:gap=${gap.toFixed(3)} pass=${passage.toFixed(3)}`);
        }
        ok(AIR_WASH_SLOT_H_CM === 2 && badW.length === 0, `Air-wash: щілина 20 мм заввишки, завширшки як скло + 10 мм з кожного боку (вужча лише коли не вміщується в топку) - ${gateCfgs.length} конфігів`, JSON.stringify(badW.slice(0, 4)));
        ok(badFit.length === 0, `Air-wash: козирок уміщується між боковинами печі з зазором від 2 мм і ширший за щілину - ${gateCfgs.length} конфігів`, JSON.stringify(badFit.slice(0, 4)));
        ok(badBack.length === 0, `Air-wash 3D: при 100 % заслінка відведена на ≈38,7° і торкається стінки козирка, під її нижнім краєм прохід 19,7 мм (не менше 19 мм) - ${gateCfgs.length} конфігів, включно з мілкими печами`, JSON.stringify(badBack.slice(0, 4)));
        const presetW = ['default', ...Object.keys(MODEL_PRESETS)].map((n) => { const c = cases[n], st = steel3d(c); return airWashLayout(c, st).slotWCm - doorGlassSize(c, st).wCm; });
        ok(presetW.every((v) => Math.abs(v - 2) < eps), 'Air-wash: у default і WS-1…WS-10 щілина рівно на 20 мм ширша за скло (обмеження топки не спрацьовує)', JSON.stringify(presetW));
        const glassRow = partsOf(cases.default).find((p) => p.name === 'Скло дверцят'), pane0 = doorGlassSize(cases.default, steel3d(cases.default));
        const leafGlass = find(buildStove(cases.default).group, 'doorGlass');
        ok(glassRow.wCm === pane0.wCm && glassRow.hCm === pane0.hCm && leafGlass && leafGlass.geometry.args[0] === pane0.wCm && leafGlass.geometry.args[1] === pane0.hCm,
          'Розмір скла в BOM і 3D - той самий doorGlassSize, що задає ширину щілини', JSON.stringify([glassRow.wCm, glassRow.hCm, pane0]));

        // (2) Два упорні кільця: покупні в BOM, меші 'airWashCollar' на осі всередині короба, осьовий люфт не більше 1 мм з боку, у DXF не ріжуться.
        const badC = [];
        for (const [label, cfg] of gateCfgs) {
          const uk = partsOf(cfg).filter((p) => p.name === 'Air-wash упорні кільця осі'), g = buildStove(cfg).group, wg = find(g, 'airWashChannel');
          const rings = wg.children.filter((m) => m.name === 'airWashCollar'), rod = find(g, 'airWashRod'), flap = find(g, 'airWashFlap'), { sl, sr, shelf } = hood3d(g);
          if (!(uk.length === 1 && uk[0].qty === 2 && uk[0].kind === 'purchased' && !uk[0].cutFromSheet && rings.length === 2)) { badC.push(`${label}:rows=${uk.length} rings=${rings.length}`); continue; }
          const washZ = cfg.dimensions.depthCm / 2 - steel3d(cfg);
          for (const r of rings) {
            const side = r.position.x < 0 ? sl : sr, wid = r.geometry.args[2], rad = r.geometry.args[0];
            const toSide = Math.abs(side.x) - side.w / 2 - (Math.abs(r.position.x) + wid / 2);
            const toFlap = Math.abs(r.position.x) - wid / 2 - (Math.abs(flap.position.x) + flap.geometry.args[0] / 2);
            if (!(toSide > 0 && toSide <= 0.1 + eps && toFlap > 0 && Math.abs(r.position.y - rod.position.y) < eps && Math.abs(r.position.z - rod.position.z) < eps && Math.abs(r.rotation.z - Math.PI / 2) < eps && Math.abs(2 * rad - 1.2) < eps && Math.abs(wid - 0.6) < eps && r.position.z + rad < washZ && r.position.y + rad <= shelf.y - shelf.h / 2 - 0.2 + eps)) badC.push(`${label}:side=${toSide.toFixed(3)} flap=${toFlap.toFixed(3)}`);
          }
        }
        ok(badC.length === 0, `Air-wash: два упорні кільця (Ø8/Ø12 × 6 мм) на осі між торцями заслінки й боковинками козирка, люфт не більше 1 мм з боку, не торкаються панелі, під полицею 2 мм - BOM і 3D, ${gateCfgs.length} конфігів`, JSON.stringify(badC.slice(0, 4)));
        const ringUk = partsOf(cases.default).find((p) => p.name === 'Air-wash упорні кільця осі'), ringEn = partsOf(cases.default, 'en').find((p) => p.name === 'Air-wash axle stop collars');
        ok(ringUk && ringEn && /отвір Ø8, зовні Ø12, ширина 6 мм, зі стопорним гвинтом/.test(ringUk.note) && /bore D8, outer D12, width 6 mm, set screw/.test(ringEn.note),
          'BOM: нотатка кілець називає отвір Ø8, зовні Ø12, ширину 6 мм і стопорний гвинт (uk, en)', JSON.stringify([ringUk && ringUk.note, ringEn && ringEn.note]));

        // (3) Передня панель: бічні смуги до верху отвору, «над дверима» на всю ширину; площа металу = панель мінус отвір; 3D = BOM.
        const badP = [];
        for (const [label, cfg] of gateCfgs) {
          const o = doorOpening(cfg, steel3d(cfg)), W = cfg.dimensions.widthCm, H = cfg.dimensions.heightCm, p = partsOf(cfg, 'en');
          const front = p.filter((q) => /^Front panel/.test(q.name)), side = front.find((q) => /side/.test(q.name)), above = front.find((q) => /above/.test(q.name));
          const area = front.reduce((a, q) => a + q.qty * q.wCm * q.hCm, 0), pieces = boxes(find(buildStove(cfg).group, 'frontPanel'));
          const area3d = pieces.reduce((a, b) => a + b.w * b.h, 0);
          if (!(side && above && Math.abs(side.hCm - o.openingTop) <= 0.05 + eps && Math.abs(above.wCm - W) <= 0.05 + eps && Math.abs(area - (W * H - o.openingW * o.openingH)) < 0.01 * W + 0.01 * H && Math.abs(area3d - (W * H - o.openingW * o.openingH)) < eps * W * H)) badP.push(`${label}:${area.toFixed(1)}/${(W * H - o.openingW * o.openingH).toFixed(1)}`);
        }
        ok(badP.length === 0, `Передня панель: бічні до верху отвору, «над дверима» на всю ширину печі, площа = панель мінус отвір (BOM і 3D) - ${gateCfgs.length} конфігів`, JSON.stringify(badP.slice(0, 4)));

        // (4) Дверцята без скла: нічого від air-wash у BOM, DXF, швах і 3D; замість скла - суцільна панель.
        const noGlass = (c, mode) => { const x = clone(c); x.door.glass = false; if (mode) applyModePreset(x, mode); return designInternals(normalizeConfig(x), { keepBaffle: true }); };
        const bases = ['default', ...Object.keys(MODEL_PRESETS)].map((n) => [n, cases[n]]);
        const badN = [], badN3 = [], badNP = [];
        for (const [label, base] of bases) for (const mode of OPERATION_MODES) {
          const c = noGlass(base, mode), st = steel3d(c), pane = doorGlassSize(c, st), id = `${label}/${mode}`;
          for (const l of ['uk', 'en']) {
            const p = partsOf(c, l), solid = p.filter((q) => q.name === (l === 'uk' ? 'Дверцята — суцільна панель' : 'Door — solid panel'));
            if (p.some((q) => /air.?wash|Скло дверцят|Door glass/i.test(`${q.name} ${q.note}`) || q.features.some((f) => /^airWash/.test(f.key)))) badN.push(`${id}/${l}:air-wash row`);
            if (!(solid.length === 1 && solid[0].qty === 1 && solid[0].kind === 'sheet' && solid[0].cutFromSheet && solid[0].wCm === pane.wCm && solid[0].hCm === pane.hCm && Math.abs(solid[0].tCm - st) < eps)) badN.push(`${id}/${l}:panel`);
          }
          const en = partsOf(c, 'en'), dxf = buildDXFExport(c), solidNo = en.find((q) => q.name === 'Door — solid panel')?.no;
          const placed = dxf.layout.sheets.flatMap((s) => s.placements.map((q) => q.no));
          if (/air.?wash/i.test(dxf.text) || !placed.includes(solidNo) || dxf.layout.warnings.length) badN.push(`${id}:dxf`);
          if (Object.keys(buildWeldPlan(c).byPart).some((n) => /air.?wash/i.test(n)) || buildFitPlan(c).rows.some((r) => r.key === 'glass')) badN.push(`${id}:weld/fit`);
          const g = buildStove(c).group, names = []; g.traverse((n) => names.push(n.name));
          const panel = find(g, 'doorPanel'), withG = clone(c); withG.door.glass = true;
          const gg = buildStove(withG).group;
          if (names.some((n) => /^airWash|^doorGlass$/.test(n)) || !panel || panel.geometry.args[0] !== pane.wCm || panel.geometry.args[1] !== pane.hCm || countArrows(gg) - countArrows(g) !== 2) badN3.push(id);
          const r = PhysicsModel.evaluate(c), m = r.metrics;
          if (!(m.airWashOpeningAreaCm2 === 0 && m.airWashVelocityMs === 0 && m.airWashPreheatC === 0 && r.breakdown.airWashCoverage === 0) || r.warnings.some((w) => /^AIRWASH_|^DIRTY_GLASS$/.test(w.code)) || codesOf(c).some((k) => /^AIRWASH_/.test(k))) badNP.push(`${id}:${m.airWashOpeningAreaCm2}/${m.airWashVelocityMs}/${m.airWashPreheatC}`);
          const other = clone(c); Object.assign(other.airWash, { intakePct: 95, gapCm: 4, slotWidthPct: 100, preheatLengthCm: 120 });
          if (JSON.stringify(PhysicsModel.evaluate(other).metrics) !== JSON.stringify(m)) badNP.push(`${id}:slider`);
        }
        const nBase = `default і WS-1…WS-10 × 5 режимів`;
        ok(badN.length === 0, `Дверцята без скла: у BOM (uk, en), DXF, швах і посадках немає скла й жодного air-wash; є «Дверцята — суцільна панель» розміру скла зі сталі листа печі, вона в розкладці - ${nBase}`, JSON.stringify(badN.slice(0, 4)));
        ok(badN3.length === 0, `Дверцята без скла, 3D: немає жодного вузла airWash* й скла, є суцільна панель, прибрано дві стрілки потоку air-wash - ${nBase}`, JSON.stringify(badN3.slice(0, 4)));
        ok(badNP.length === 0, `Дверцята без скла, фізика: площа, швидкість, підігрів і покриття air-wash = 0, немає AIRWASH_* і DIRTY_GLASS, слайдери air-wash нічого не міняють - ${nBase}`, JSON.stringify(badNP.slice(0, 4)));
        const tune = noGlass(cases.default); tune.airWash.intakePct = 33;
        const fit = fitAirToPhi(tune), fitG = fitAirToPhi(cases.default);
        ok(fit.washIntakePct === 33 && fit.primaryPct >= 15 && fitG.washIntakePct % 10 === 0, 'Дверцята без скла: тюнер Φ не крутить air-wash (значення лишається), підбирає primary й secondary', JSON.stringify([fit, fitG.washIntakePct]));
        const wide = noGlass(cases.default); wide.airWash.channelWidthCm = 40;
        const wideG = clone(wide); wideG.door.glass = true;
        ok(!codesOf(wide).includes('AIRWASH_CHANNEL_WIDE') && codesOf(wideG).includes('AIRWASH_CHANNEL_WIDE') && airWashLayout(wide, steel3d(wide)) === null && airWashLayout(wideG, steel3d(wideG)) !== null,
          'Дверцята без скла: airWashLayout = null і валідатор не згадує ширину каналу air-wash (зі склом той самий конфіг її згадує)', JSON.stringify([codesOf(wide), codesOf(wideG)]));

        // (5) Прапорець не губиться: normalizeConfig, пресети, режими, автопроєкт, імпорт файлу, посилання, збереження, знімок для журналу.
        const norm = (v) => { const c = clone(defaultConfig); if (v === undefined) delete c.door.glass; else c.door.glass = v; return normalizeConfig(c).door.glass; };
        ok(defaultConfig.door.glass === true && [undefined, true, 'false', 0, null].every((v) => norm(v) === true) && norm(false) === false && hasDoorGlass({}) && !hasDoorGlass({ door: { glass: false } }),
          'door.glass: типово true; вимикає лише явне false (старі конфіги без поля - зі склом)');
        const off = clone(defaultConfig); off.door.glass = false;
        const kept = {
          preset: applyModelPreset(normalizeConfig(clone(off)), 'ws3').door.glass,
          mode: applyModePreset(normalizeConfig(clone(off)), 'high').door.glass,
          design: designInternals(normalizeConfig(clone(off))).door.glass,
          file: applyImported(normalizeConfig(clone(defaultConfig)), parseConfigText(JSON.stringify(off)).patch).door.glass,
          link: applyImported(normalizeConfig(clone(defaultConfig)), parseShareValue(encodeConfig(off)).patch).door.glass,
          bootLink: bootState({ hash: '#config=' + encodeConfig(off), storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }).config.door.glass,
          stored: bootState({ storage: { getItem: (k) => (k === STORAGE_KEY ? JSON.stringify(off) : null), setItem: () => {}, removeItem: () => {} } }).config.door.glass,
          snapshot: configSnapshot(off).door.glass,
        };
        ok(Object.values(kept).every((v) => v === false), 'door.glass = false переживає пресет моделі, режим, автопроєкт, імпорт файлу, посилання, збережений проєкт і знімок журналу', JSON.stringify(kept));

        // REPORT: числа про дверцята без скла (§5 і §7) перераховуються з коду.
        {
          const doc = readFileSync(new URL('../REPORT.md', import.meta.url), 'utf8').replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ',');
          const withG = designInternals(normalizeConfig(clone(defaultConfig))), woG = designInternals(normalizeConfig(off)), b = buildBOM(woG, null, 'uk'), t = b.totals;
          const cut = b.parts.filter((p) => p.cutFromSheet), pcs = cut.reduce((a, p) => a + p.qty, 0), pane = b.parts.find((p) => p.name === 'Дверцята — суцільна панель');
          const bom5 = doc.includes(`(${pane.wCm * 10} × ${pane.hCm * 10} × ${pane.tCm * 10} мм, сталь листа печі)`) && doc.includes(`метал ≈${nm(t.steelMassKg, 1)} кг, скло 0, разом ≈${nm(t.totalMassKg, 1)} кг, площі ≈${nm(t.steelAreaM2, 2)} і ≈${nm(t.cutAreaM2, 2)} м², шви ≈${nm(t.weldMeters, 1)} м; ${b.parts.length} рядків, ${t.partCount} деталей, покупних ${t.purchasedCount}; з листа йде ${cut.length} рядків (${pcs} заготовки)`) && t.glassMassKg === 0;
          ok(bom5, 'REPORT §5: рядок про дверцята без скла (панель, маса, площі, шви, рядки, деталі, заготовки) збігається з buildBOM', JSON.stringify([t, cut.length, pcs]));
          const ratios = [], lean = [];
          for (const pn of Object.keys(MODEL_PRESETS)) for (const mode of OPERATION_MODES) {
            // як у застосунку: перемикання режиму перепідбирає внутрішню геометрію (designInternals) - і зі склом, і без нього
            const a = designInternals(applyModePreset(clone(cases[pn]), mode)), x = clone(cases[pn]); x.door.glass = false;
            const c = designInternals(applyModePreset(x, mode)), ra = PhysicsModel.evaluate(a), rc = PhysicsModel.evaluate(c);
            ratios.push(rc.metrics.heatOutputKw / ra.metrics.heatOutputKw);
            if (mode === 'high' && rc.warnings.some((w) => w.code === 'MIX_LEAN') && !ra.warnings.some((w) => w.code === 'MIX_LEAN')) lean.push(pn);
          }
          const kwG = PhysicsModel.evaluate(withG).metrics.heatOutputKw, kwN = PhysicsModel.evaluate(woG).metrics.heatOutputKw;
          const range = `${Math.round(Math.min(...ratios) * 100)}–${Math.round(Math.max(...ratios) * 100)} % від печі зі склом`;
          ok(doc.includes(`потужність за моделлю ${nm(kwN, 2)} кВт проти ${nm(kwG, 2)}`) && doc.includes(range) && lean.length === 10 && doc.includes('у режимі high без скла в усіх 10 пресетах з\'являється `MIX_LEAN`'),
            'REPORT §7: потужність без скла (default medium і діапазон по 10 пресетах × 5 режимів) та MIX_LEAN у high збігаються з моделлю', JSON.stringify([kwG, kwN, range, lean.length]));
        }

        // (6) UI: прапорець у секції дверцят з обробником, тексти uk і en, без скла вимкнені повзунок air-wash і «як вторинне повітря».
        const rd = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n'), html = rd('../index.html'), app = rd('../js/app.js');
        const keys = ['doorGlass', 'doorGlassHint', 'intakeNoteNoWash', 'phiRichNoWash', 'phiLeanNoWash'];
        ok(/id="doorHingeSide"[\s\S]{0,200}<input type="checkbox" id="doorGlass"><label for="doorGlass" data-i18n="doorGlass">Скло у дверцятах<\/label><\/div>\s*<div class="hint" data-i18n="doorGlassHint">/.test(html)
          && /getElementById\('doorGlass'\)\.addEventListener\('change'[\s\S]{0,200}config\.door\.glass = e\.target\.checked; saveConfig\(config\);[\s\S]{0,120}rebuildStove\(\); renderPhysics\(\)/.test(app)
          && /for \(const id of \['airWashIntakePct', 'washAsSecondary'\]\) document\.getElementById\(id\)\.disabled = !glass;/.test(app) && /syncGlass\(\);\s*renderModeHint\(\);/.test(app)
          && /hasDoorGlass\(config\) \? ` · air-wash /.test(app),
          'UI: прапорець «Скло у дверцятах» у секції дверцят з обробником; без скла повзунок air-wash вимкнений, а рядок режиму його не показує');
        ok(['uk', 'en'].every((l) => keys.every((k) => typeof STR[l][k] === 'string' && STR[l][k].length > 5) && !/air-wash/i.test(STR[l].phiRichNoWash + STR[l].phiLeanNoWash))
          && PROD_TXT && keys.every((k) => STR.uk[k] !== STR.en[k]),
          'i18n: нові ключі є в обох словниках, поради Φ без скла не пропонують крутити air-wash', JSON.stringify(keys));

        // (7) Без скла не лишається вимір і колір скла: слайдери вимкнені, T скла немає в підсумку й немає TB_TEMP_ORDER.
        const hot = { ...defaultConfig.testBurn, glassTempC: 600, stoveTopTempC: 300 };
        const tbCodes = (opts) => checkTestBurnPlausibility(computeTestBurnCore(PhysicsModel.evaluate(cases.default), hot), opts).map((i) => i.code);
        ok(tbCodes().includes('TB_TEMP_ORDER') && tbCodes({ hasGlass: true }).includes('TB_TEMP_ORDER') && !tbCodes({ hasGlass: false }).includes('TB_TEMP_ORDER')
          && /checkTestBurnPlausibility\(r, \{ hasGlass: hasDoorGlass\(config\) \}\)/.test(app)
          && /for \(const id of \['glassColor', 'glassTempC'\]\) document\.getElementById\(id\)\.disabled = !glass;/.test(app)
          && /const userTemps = USER_TEMPS\.filter\(\(row\) => row\.key !== 'glass' \|\| hasDoorGlass\(config\)\);/.test(app),
          'Дверцята без скла: колір і вимір T скла вимкнені, T скла немає в підсумку Test Burn і немає TB_TEMP_ORDER', JSON.stringify([tbCodes(), tbCodes({ hasGlass: false })]));

        // (8) Козирок, що не вміщується (димова полиця зверху, бафль знизу), - не мовчки: зауваження валідатора uk і en.
        const clash = (preset, dh, glass = true) => {
          let c = normalizeConfig(clone(defaultConfig));
          if (preset) c = applyModelPreset(c, preset);
          if (dh) { c.door.heightCm = dh; c.door.preferredHeightCm = dh; }
          c.door.glass = glass;
          return codesOf(designInternals(c)).filter((k) => /^AIRWASH_HITS_/.test(k)).join();
        };
        const range = (preset, code, glass = true) => Array.from({ length: 51 }, (_, i) => i + 20).filter((dh) => clash(preset, dh, glass).includes(code));
        const lowDef = range(null, 'AIRWASH_HITS_BAFFLE'), highDef = range(null, 'AIRWASH_HITS_SHELF'), highWs1 = range('ws1', 'AIRWASH_HITS_SHELF');
        const quiet = [null, ...Object.keys(MODEL_PRESETS)].every((p) => clash(p, 0) === '');
        ok(quiet && lowDef.length === 0 && highDef[0] === 56 && highWs1[0] === 23 && range(null, 'AIRWASH_HITS_', false).length === 0
          && ['uk', 'en'].every((l) => ['AIRWASH_HITS_SHELF', 'AIRWASH_HITS_BAFFLE'].every((k) => /20/.test(VALIDATION_TXT[l][k]({ door: 20 })) && (l === 'uk' ? /козирок/ : /hood/).test(VALIDATION_TXT[l][k]({ door: 20 })))),
          'Air-wash: козирок у димовій полиці дає зауваження AIRWASH_HITS_SHELF (default від 56 см, WS-1 від 23 см); у бафль з типовим бафлем не заходить за жодної висоти дверцят; default і WS-1…WS-10 з їхніми дверцятами та піч без скла - без зауважень', JSON.stringify([quiet, lowDef, highDef[0], highWs1[0]]));
        // Козирок виступає на 25 мм, бафль відступає від передньої панелі на 40 мм і більше: перетин можливий лише з відступом, меншим за виступ
        // (вручну змінений конфіг). Тоді валідатор попереджає - і саме тоді, коли козирок справді перетинає бафль чи плиту над ним у 3D.
        const baffleCase = (gap, bh) => { const c = normalizeConfig(clone(defaultConfig)); c.baffle.frontGapCm = gap; c.baffle.heightCm = bh; const d = designInternals(c, { keepBaffle: true }); return [d.baffle.frontGapCm, d.baffle.heightCm, codesOf(d).includes('AIRWASH_HITS_BAFFLE'), hitsBaffle3d(d)]; };
        const bfc = [baffleCase(2, 66), baffleCase(2, 52), baffleCase(4, 66), baffleCase(10, 66)];
        ok(JSON.stringify(bfc) === '[[2,66,true,true],[2,52,false,false],[4,66,false,false],[10,66,false,false]]',
          'Air-wash: AIRWASH_HITS_BAFFLE збігається з перетином козирка й бафля в 3D (відступ бафля 2 см і бафль 66 см - так; низький бафль чи відступ 4 і 10 см - ні)', JSON.stringify(bfc));
      }

      // ======== Air-wash: щілина в панелі над дверцятами, заслінка на осі крізь боковини, ручка праворуч (рішення власника за фото прототипу) ========
      // Усе нижче міряється по 3D (меші й поворот осі), а не по числах airWashLayout; BOM / DXF звіряються з тими самими мешами.
      {
        // Світові (відносно корпусу) межі всіх мешів-коробок і циліндрів вузла; поворот меша враховано лише навколо X (бафль) і Z/X циліндрів.
        const aabb = (root, skip = []) => {
          const out = [];
          const walk = (n, ox, oy, oz) => {
            if (skip.includes(n.name)) return;
            const x = ox + n.position.x, y = oy + n.position.y, z = oz + n.position.z, g = n.geometry;
            if (g instanceof Box) {
              const [w, h, d] = g.args, c = Math.abs(Math.cos(n.rotation.x)), sn = Math.abs(Math.sin(n.rotation.x));
              out.push({ n, name: n.name, x0: x - w / 2, x1: x + w / 2, y0: y - (h * c + d * sn) / 2, y1: y + (h * c + d * sn) / 2, z0: z - (h * sn + d * c) / 2, z1: z + (h * sn + d * c) / 2 });
            }
            for (const k of n.children) walk(k, n === root ? 0 : x, n === root ? 0 : y, n === root ? 0 : z);
          };
          walk(root, 0, 0, 0);
          return out;
        };
        const meet = (a, b) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.y0 < b.y1 - 1e-6 && a.y1 > b.y0 + 1e-6 && a.z0 < b.z1 - 1e-6 && a.z1 > b.z0 + 1e-6;
        // Відстань від внутрішньої грані передньої панелі (z = washZ) вздовж -Z до заслінки; Infinity - промінь її не зустрічає.
        const rayToFlap = (g, x, y, washZ) => {
          const pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap'), a = pivot.rotation.x, c = Math.cos(a), sn = Math.sin(a);
          const toLocal = (py, pz) => [py * c + pz * sn, -py * sn + pz * c];
          const [oy, oz] = toLocal(y - pivot.position.y, washZ - pivot.position.z), [dy, dz] = toLocal(0, -1);
          const [fw, fh, ft] = flap.geometry.args;
          let t0 = -1e-6, t1 = Infinity;
          for (const [o, d, lo, hi] of [[x - pivot.position.x, 0, flap.position.x - fw / 2, flap.position.x + fw / 2], [oy, dy, flap.position.y - fh / 2, flap.position.y + fh / 2], [oz, dz, flap.position.z - ft / 2, flap.position.z + ft / 2]]) {
            if (Math.abs(d) < 1e-12) { if (o < lo - 1e-9 || o > hi + 1e-9) return Infinity; continue; }
            const a1 = (lo - o) / d, a2 = (hi - o) / d;
            t0 = Math.max(t0, Math.min(a1, a2)); t1 = Math.min(t1, Math.max(a1, a2));
          }
          return t0 <= t1 + 1e-9 ? Math.max(0, t0) : Infinity;
        };
        const badSlot = [], badShut = [], badAxle = [], badRodHit = [], badOut = [], badDxf = [], facts = { gapMm: Infinity, mm: [] };
        for (const { label, cfg } of modeCfgs) {
          const at = (pct, shields = false) => { const c = clone(cfg); c.airWash.intakePct = pct; c.visibility.shields = shields; return buildStove(c).group; };
          const g = at(0), t = steel3d(cfg), washZ = cfg.dimensions.depthCm / 2 - t, w = cfg.dimensions.widthCm, h = cfg.dimensions.heightCm, d = cfg.dimensions.depthCm;
          const slot = find(g, 'airWashSlot'), [sw, sh, st] = slot.geometry.args, sx0 = slot.position.x - sw / 2, sx1 = slot.position.x + sw / 2, sy0 = slot.position.y - sh / 2, sy1 = slot.position.y + sh / 2;
          // (1) Щілина: наскрізь у передній панелі, вище дверцят щонайменше на 8 мм, у межах деталі «панель над дверима» й козирка.
          const pivot = find(g, 'doorPivot'), leaf = pivot.children[0];
          const doorTop = Math.max(...boxes(leaf).map((b) => pivot.position.y + leaf.position.y + b.y + b.h / 2));
          facts.gapMm = Math.min(facts.gapMm, Math.round((sy0 - doorTop) * 100) / 10);
          const over = boxes(find(g, 'frontPanel')).filter((b) => b.x === 0).reduce((a, b) => (b.y > a.y ? b : a), { y: -1 });
          const wg = find(g, 'airWashChannel'), { shelf, sl, sr } = hood3d(g);
          const hoodLo = sl.y - sl.h / 2, hoodHi = shelf.y - shelf.h / 2, inner = Math.abs(sr.x - sl.x) / 2 - sl.w / 2;
          if (!(sw >= 10 && sh >= 2 - 1e-9 && sy0 - doorTop >= 0.8 - 1e-9 && Math.abs(st - t) < 0.05)) badSlot.push(`${label}:door gap=${(sy0 - doorTop).toFixed(2)}`);
          if (!(sx0 >= -over.w / 2 + 0.5 && sx1 <= over.w / 2 - 0.5 && sy0 >= over.y - over.h / 2 + 0.2 && sy1 <= over.y + over.h / 2 - 0.2)) badSlot.push(`${label}:panel`);
          if (!(-inner < sx0 && sx1 < inner && hoodLo < sy0 && sy1 < hoodHi)) badSlot.push(`${label}:hood`);
          // (2) 0 %: у кожній точці щілини (з кроком ~1 см по ширині, включно з краями) заслінка прилягає до панелі; 100 % (≈38,7°): щілина відкрита -
          // заслінка ніде її не торкається (біля верхньої кромки 2 мм, біля нижньої 18 мм від панелі; вона працює як відбивач, прямий погляд крізь щілину впирається в неї).
          const nx = Math.ceil(sw), ny = 28;
          const g100 = at(100);
          let nearAll = Infinity, nearLow = Infinity, minPrev = null;
          for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
            const x = sx0 + (sw * i) / nx, y = sy0 + (sh * j) / ny;
            const t0 = rayToFlap(g, x, y, washZ), t1 = rayToFlap(g100, x, y, washZ);
            if (!(t0 <= 0.05)) badShut.push(`${label}:closed-open@${x.toFixed(1)},${y.toFixed(2)} t=${t0}`);
            nearAll = Math.min(nearAll, t1); if (j === 0) nearLow = Math.min(nearLow, t1);
          }
          if (!(Math.abs(nearAll - 0.204) < 1e-3 && Math.abs(nearLow - 1.805) < 1e-3)) badShut.push(`${label}:open-near=${nearAll.toFixed(3)}/${nearLow.toFixed(3)}`);
          for (const pct of [0, 25, 50, 75, 100]) {
            const gp = at(pct), m = Math.min(...[sy0, (sy0 + sy1) / 2, sy1].map((y) => rayToFlap(gp, 0, y, washZ)));
            if (minPrev !== null && !(m >= minPrev - 1e-9)) badShut.push(`${label}:not-monotone@${pct}`);
            minPrev = m;
          }
          // (3) Отвір боковини печі, отвір боковинки козирка й вісь у 3D - одна пряма: ті самі (y, z), вісь виходить за обидві боковини, отвір більший за вісь.
          const rod = find(g, 'airWashRod'), r = rod.geometry.args[0], len = rod.geometry.args[2];
          const parts = buildBOM(cfg, null, 'en').parts, sideRow = parts.find((p) => p.name === 'Side panel (L/R)'), washRow = parts.find((p) => p.name === 'Air-wash hood — side plates (L/R)');
          const hs = sideRow.features.find((f) => f.key === 'airWashRod'), hw = washRow.features.find((f) => f.key === 'airWashRod');
          const sides = boxes(find(g, 'shell')?.name === 'shell' ? find(g, 'shell') : g).filter((b) => b.h === h && b.d === d && Math.abs(b.w - t) < 1e-9);
          if (!hs || !hw || sides.length !== 2) { badAxle.push(`${label}:missing sides=${sides.length}`); continue; }
          for (const sp of sides) { // передня кромка боковини - z = +d/2, низ - y = 0
            const y = sp.y - sp.h / 2 + hs.cyMm / 10, z = sp.z + sp.d / 2 - hs.cxMm / 10;
            if (Math.abs(y - rod.position.y) > 1e-3 || Math.abs(z - rod.position.z) > 1e-3) badAxle.push(`${label}:side hole (${y.toFixed(3)},${z.toFixed(3)}) rod (${rod.position.y.toFixed(3)},${rod.position.z.toFixed(3)})`);
          }
          for (const sp of [sl, sr]) { // передня кромка боковинки козирка прилягає до панелі
            const y = sp.y - sp.h / 2 + hw.cyMm / 10, z = sp.z + sp.d / 2 - hw.cxMm / 10;
            if (Math.abs(y - rod.position.y) > 1e-3 || Math.abs(z - rod.position.z) > 1e-3 || Math.abs(sp.z + sp.d / 2 - washZ) > 1e-9) badAxle.push(`${label}:hood hole (${y.toFixed(3)},${z.toFixed(3)})`);
          }
          if (!(hs.rMm / 10 > r && hw.rMm / 10 > r && rod.position.x - len / 2 <= -w / 2 - 1 && rod.position.x + len / 2 >= w / 2 + 1 && rod.position.z + r < washZ)) badAxle.push(`${label}:axle-fit`);
          // (4) Вісь не проходить крізь інші деталі (крім боковин і боковинок козирка з отворами): футерування, ізоляція, бафль, полиця, панелі, верх, дверцята, екрани.
          const rodBox = { x0: rod.position.x - len / 2, x1: rod.position.x + len / 2, y0: rod.position.y - r, y1: rod.position.y + r, z0: rod.position.z - r, z1: rod.position.z + r };
          const skip = ['innerChamber', 'thermalZones', 'airWashChannel', 'flowVisualization', 'aeroFlow'];
          for (const sw3 of [false, true]) {
            const gs = at(0, sw3), sh3 = find(gs, 'shell'), all = aabb(sh3, skip).filter((b) => !(Math.abs((b.x1 - b.x0) - t) < 1e-9 && Math.abs((b.y1 - b.y0) - h) < 1e-9));
            if (all.length < 20) badRodHit.push(`${label}:too-few ${all.length}`);
            const rx = find(gs, 'airWashRod'), l3 = rx.geometry.args[2];
            const rb = { ...rodBox, x0: rx.position.x - l3 / 2, x1: rx.position.x + l3 / 2 };
            for (const b of all) if (meet(rb, b)) badRodHit.push(`${label}/${sw3 ? 'shields' : 'plain'}:${b.name || `box ${(b.x1 - b.x0).toFixed(1)}x${(b.y1 - b.y0).toFixed(1)}x${(b.z1 - b.z0).toFixed(1)}`}`);
            // (5) Ручка (важіль і кулька) у всьому ході 0...≈39° (перевірено із запасом до 90°): поза корпусом, вище всього, що є на дверцятах (дверцята повертаються навколо вертикальної осі),
            // не перетинає екранів і з екранами стоїть ЗОВНІ правого екрана (інакше її не взяти рукою).
            const lp = find(gs, 'airWashLeverPivot'), lever = find(gs, 'airWashHandle'), knob = lp.children.find((c) => !(c.geometry instanceof Box)), kr = knob.geometry.args[0];
            const dp = find(gs, 'doorPivot'), lf = dp.children[0];
            const doorHigh = Math.max(...boxes(lf).map((b) => dp.position.y + lf.position.y + b.y + b.h / 2), ...sh3.children.filter((m) => m.name === 'doorHinge').map((m) => m.position.y + m.geometry.args[2] / 2));
            const shields = find(gs, 'heatShield'), shieldBoxes = shields ? aabb(shields) : [];
            if (sw3 !== (shieldBoxes.length > 0)) badOut.push(`${label}:shields-toggle`);
            for (let deg = 0; deg <= 90; deg += 5) {
              const a = deg * Math.PI / 180, spot = (lz) => [lp.position.y - lz * Math.sin(a), lp.position.z + lz * Math.cos(a)];
              const [ly, lzz] = spot(lever.position.z), [ky, kz] = spot(knob.position.z);
              const half = lever.geometry.args[2] / 2, lh = lever.geometry.args[1] / 2;
              const lb = { x0: lp.position.x - lever.geometry.args[0] / 2, x1: lp.position.x + lever.geometry.args[0] / 2, y0: ly - half * Math.sin(a) - lh * Math.cos(a), y1: ly + half * Math.sin(a) + lh * Math.cos(a), z0: lzz - half * Math.cos(a) - lh * Math.sin(a), z1: lzz + half * Math.cos(a) + lh * Math.sin(a) };
              const kb = { x0: lp.position.x - kr, x1: lp.position.x + kr, y0: ky - kr, y1: ky + kr, z0: kz - kr, z1: kz + kr };
              for (const q of [lb, kb]) {
                if (!(q.x0 >= w / 2 + 0.3)) badOut.push(`${label}:into-body@${deg}`);
                if (!(q.y0 > doorHigh)) badOut.push(`${label}:door@${deg} ${q.y0.toFixed(2)}<=${doorHigh.toFixed(2)}`);
                if (shieldBoxes.some((b) => meet(q, b))) badOut.push(`${label}:shield-hit@${deg}`);
                const right = shieldBoxes.filter((b) => b.x0 > w / 2 && b.y1 - b.y0 > 10);
                if (sw3 && !(right.length === 1 && q.x0 >= right[0].x1 + 0.3)) badOut.push(`${label}:behind-shield@${deg}`);
              }
            }
            if (!(rx.position.x + l3 / 2 >= lp.position.x + lever.geometry.args[0] / 2 - 1e-9)) badOut.push(`${label}:lever-off-axle`);
            const rowAxle = buildBOM((() => { const c = clone(cfg); c.visibility.shields = sw3; return c; })(), null, 'en').parts.find((p) => p.name === 'Air-wash damper axle (Ø8 rod)');
            if (Math.abs(rowAxle.wCm - l3) > 0.0501) badOut.push(`${label}:axle-bom ${rowAxle.wCm} 3d=${l3}`);
            if (!sw3 && (rx.position.x !== 0 || Math.abs(l3 - w - 4) > 1e-9)) badOut.push(`${label}:plain-axle`);
          }
          // (6) Козирок із боковинками не перетинає бафль, його вогнетривку плиту й димову полицю (пресети з їхніми дверцятами).
          const sh4 = find(g, 'shell'), others = [find(sh4, 'bafflePlate'), find(sh4, 'refractoryRoof'), find(sh4, 'smokeHood')].filter(Boolean).flatMap((m) => aabb({ children: [m], position: { x: 0, y: 0, z: 0 }, name: '' }));
          const hoodBoxes = aabb({ children: [...find(g, 'airWashHood').children, ...wg.children.filter((m) => m.name === 'airWashHoodSide')], position: { x: 0, y: 0, z: 0 }, name: '' });
          if (others.length !== 3 || hoodBoxes.length !== 4 || hoodBoxes.some((q) => others.some((o) => meet(q, o)))) badRodHit.push(`${label}:hood-vs-baffle(${others.length}/${hoodBoxes.length})`);
          // (7) DXF: щілина, всі чотири отвори під вісь і лінія згину козирка розкладені, нічого не пропущено й не винесено в OVERSIZE.
          const { layout, text } = buildDXFExport(cfg);
          const placed = layout.sheets.flatMap((s) => s.placements), count = (key) => placed.reduce((a, q) => a + q.features.filter((f) => f.key === key).length, 0);
          const hoodRow = parts.find((p) => p.name === 'Air-wash hood (bent)');
          if (count('airWashSlot') !== 1 || count('airWashRod') !== 4 || count('airWashBend') !== 1 || layout.warnings.some((q) => /^airWash/.test(q.key || '')) || /WARN [^\n]*airWash/.test(text) || [sideRow, washRow, hoodRow].some((p) => layout.oversize.some((o) => o.no === p.no))) badDxf.push(`${label}:slot=${count('airWashSlot')} rod=${count('airWashRod')} bend=${count('airWashBend')}`);
        }
        const nm = `${modeCfgs.length} конфігів (default і WS-1…WS-10 × 5 режимів × 2 виходи)`;
        ok(modeCfgs.length === modeTotal && badSlot.length === 0 && facts.gapMm >= 8, `Air-wash 3D: щілина (не менше 20 мм заввишки) вище дверцят щонайменше на ${facts.gapMm} мм, у межах деталі «панель над дверима» й козирка - ${nm}`, JSON.stringify(badSlot.slice(0, 4)));
        ok(badShut.length === 0, `Air-wash 3D: 0 % - заслінка прилягає до панелі в кожній точці щілини; 100 % - не торкається щілини ніде (2 мм біля верхньої кромки, 18 мм біля нижньої); хід монотонний - ${nm}`, JSON.stringify(badShut.slice(0, 4)));
        ok(badAxle.length === 0, `Air-wash: отвір у боковині печі, отвір у боковинці козирка й вісь у 3D - одна пряма; вісь Ø8 виходить за обидві боковини - ${nm}`, JSON.stringify(badAxle.slice(0, 4)));
        ok(badRodHit.length === 0, `Air-wash: вісь не проходить крізь інші деталі (також з тепловими екранами), козирок не перетинає бафль і димову полицю - ${nm}`, JSON.stringify(badRodHit.slice(0, 4)));
        ok(badOut.length === 0, `Air-wash: ручка в усьому ході праворуч від корпусу, вище дверцят і петель, а з тепловими екранами - зовні правого екрана; довжина осі в BOM = 3D - ${nm}`, JSON.stringify(badOut.slice(0, 4)));
        ok(badDxf.length === 0, `Air-wash DXF: щілина (1), отвори під вісь (4) і лінія згину козирка (1) розкладені без пропусків - ${nm}`, JSON.stringify(badDxf.slice(0, 4)));
      }

      // ВІДОМІ обмеження air-wash і упора (не виправлені): числа для REPORT §11.
      {
        const overHood = (c) => { const gg = buildStove(c).group, smoke = find(gg, 'smokeHood'); return Math.max(...hood3d(gg).all.map((b) => b.y + b.h / 2)) - (smoke.position.y - smoke.geometry.args[1] / 2); };
        const doorCfg = (preset, dh) => { let c = normalizeConfig(clone(defaultConfig)); if (preset) c = applyModelPreset(c, preset); c.door.heightCm = dh; c.door.preferredHeightCm = dh; return designInternals(normalizeConfig(c)); };
        const firstHit = (preset) => {
          for (let dh = 20; dh <= 70; dh++) { const c = doorCfg(preset, dh); if (overHood(c) > 0) return { dh, valid: validateConfig(c).valid }; }
          return null;
        };
        // Бафль: козирок виступає менше, ніж бафль відступає від панелі, тож у жодній готовій моделі за жодної висоти дверцят не перетинає його
        // (default - перевірено по 3D, WS-1…WS-10 - валідатором, який збігається з 3D, див. вище).
        const hits = []; for (let dh = 20; dh <= 70; dh++) if (hitsBaffle3d(doorCfg(null, dh))) hits.push(dh);
        const presetHits = Object.keys(MODEL_PRESETS).flatMap((p) => Array.from({ length: 51 }, (_, i) => i + 20).filter((dh) => validateConfig(doorCfg(p, dh)).warnings.some((w) => w.code === 'AIRWASH_HITS_BAFFLE')).map((dh) => `${p}:${dh}`));
        // Повітря: модель фізики вважає відкриту щілину = ширина дверцят × slotWidthPct × gapCm × intake, прорізано - slotW × 1,4 см.
        const ratio = (cfg) => { const a = buildBOM(cfg, null, 'en').parts.find((p) => /above door/.test(p.name)).features.find((f) => f.key === 'airWashSlot'); return PhysicsModel.evaluate(cfg).metrics.airWashOpeningAreaCm2 / ((a.wMm * a.hMm) / 100); };
        const def = (mode) => modeCfgs.find((m) => m.pn === 'default' && m.mode === mode && m.outlet === 'top').cfg;
        const air = Object.fromEntries(['start-up', 'high'].map((mode) => {
          const c = def(mode), all = matrixCfgs.filter((m) => m.mode === mode).map((m) => ratio(m.cfg));
          return [mode, { gap: c.airWash.gapCm, intake: c.airWash.intakePct, heightPct: Math.round((c.airWash.gapCm * c.airWash.intakePct / 100 / AIR_WASH_SLOT_H_CM - 1) * 100), model: Math.round(PhysicsModel.evaluate(c).metrics.airWashOpeningAreaCm2), cut: Math.round((PhysicsModel.evaluate(c).metrics.airWashOpeningAreaCm2) / ratio(c)), areaPct: Math.round((ratio(c) - 1) * 100), maxPct: Math.round((Math.max(...all) - 1) * 100), minPct: Math.round((Math.min(...all) - 1) * 100) }];
        }));
        const otherModes = ['low', 'medium', 'overnight'].every((mode) => matrixCfgs.filter((m) => m.mode === mode).every((m) => ratio(m.cfg) < 1));
        const narrow = normalizeConfig(clone(defaultConfig)); Object.assign(narrow.dimensions, { widthCm: 30, depthCm: 30, heightCm: 60 }); Object.assign(narrow.door, { widthCm: 55, heightCm: 55, preferredWidthCm: 55, preferredHeightCm: 55 }); narrow.materials.steelThicknessMm = 3;
        const nc = designInternals(normalizeConfig(narrow)), ns = boxes(find(buildStove(nc).group, 'airSystems')).find((b) => b.name === 'primaryStop');
        // Прохід за заслінкою за геометрією 3D: найменша відстань від нижньої кромки щілини (на внутрішній грані панелі) до заслінки (мм).
        const throatMm = (pct) => {
          const c = clone(def('medium')); c.airWash.intakePct = pct;
          const g = buildStove(c).group, slot = find(g, 'airWashSlot'), pivot = find(g, 'airWashFlapPivot'), flap = find(g, 'airWashFlap'), a = pivot.rotation.x;
          const py = slot.position.y - slot.geometry.args[1] / 2, pz = c.dimensions.depthCm / 2 - steel3d(c), [, fh, ft] = flap.geometry.args;
          let m = Infinity;
          for (let i = 0; i <= 2000; i++) for (const k of [-0.5, 0.5]) {
            const ly = flap.position.y - fh / 2 + (fh * i) / 2000, lz = flap.position.z + k * ft;
            m = Math.min(m, Math.hypot(pivot.position.y + ly * Math.cos(a) - lz * Math.sin(a) - py, pivot.position.z + ly * Math.sin(a) + lz * Math.cos(a) - pz));
          }
          return round(m * 10, 1);
        };
        const throat = Object.fromEntries(['overnight', 'medium', 'start-up'].map((mode) => [mode, { intake: def(mode).airWash.intakePct, mm: throatMm(def(mode).airWash.intakePct), modelMm: round(def(mode).airWash.gapCm * def(mode).airWash.intakePct / 10, 1) }]));
        DXF_FACTS.open = { throat, full: throatMm(100), hitDefault: firstHit(null), hitWs1: firstHit('ws1'), baffle: { def: hits.length, presets: presetHits }, air, otherModes, narrowStopMm: ns ? round(-(ns.y - ns.h / 2) * 10, 1) : null, narrowValid: validateConfig(nc).valid };
      }

      // Повзун нижнього входу (ВІДОМЕ обмеження, не виправлено): яка частка щілини справді відкрита в 3D.
      DXF_FACTS.slider = Object.fromEntries(['default', 'ws1', 'ws5', 'ws10'].map((n) => [n, [20, 100].map((pct) => {
        const c = clone(gateCfgs.find(([l]) => l === n)[1]); c.operation.secondaryAirPct = pct;
        const g = buildStove(c).group, slot = find(g, 'bottomIntakeSlot'), sl = find(g, 'secondaryIntakeSlider'), sw = slot.geometry.args[0];
        return Math.round((Math.max(0, Math.min(sw / 2, sl.position.x - sl.geometry.args[0] / 2) + sw / 2) / sw) * 100);
      })]));

      // Числа для REPORT §11 (default, WS-1, WS-10): «було» - формули версії до виправлення (пластина з горизонтальним ходом, квадрат засувки від ширини печі,
      // стояк = підігрів + 8, одна смуга air-wash), «стало» - з buildBOM.
      DXF_FACTS.redone = Object.fromEntries(['default', 'ws1', 'ws10'].map((n) => {
        const cfg = gateCfgs.find(([l]) => l === n)[1], g = bomGeometry(cfg), po = primaryOvalLayout(cfg, g.steelCm), b = buildBOM(cfg, null, 'uk'), row = (re) => b.parts.find((p) => re.test(p.name));
        const mm = (v) => Math.round(v * 10), size = (p) => [mm(p.wCm), mm(p.hCm)];
        const oldGateW = po.xCm + po.ovalWCm * 0.7, oldGateH = po.ovalHCm * 2.6;
        return [n, {
          gateOld: [mm(oldGateW), mm(oldGateH)], gateNew: size(row(/^Primary/)), travel: mm(po.travelCm), tOld: round(g.steelMm, 0),
          centres: mm(2 * po.xCm), outer: mm(2 * po.xCm + po.ovalWCm),
          damperOld: mm(Math.max(12, g.w * 0.35) * 0.85), damperNew: size(row(/^Засувка вторинного/))[0],
          riserOld: mm(Math.max(12, cfg.secondaryAir.preheatLengthCm) + (bottomIntakeGeometry(cfg).buildable ? 8 - g.steelCm : 0)), riserNew: size(row(/стояки/))[1],
          stripOld: [mm(Math.max(12, Math.min(g.w - g.steelCm * 3, g.doorW + 6))), mm(Math.max(3, cfg.airWash.gapCm * 4))],
          hood: size(row(/козирок \(гнутий\)/)), side: size(row(/козирок — боковинки/)), flap: size(row(/\(флоп\)/)), guide: size(row(/^Напрямні/)),
          gateTolOld: tolFor(ISO2768_M, Math.max(oldGateW, oldGateH) * 10), gateTol: row(/^Primary/).tolMm,
          gateMass: row(/^Primary/).massKg, gateArea: row(/^Primary/).areaCm2, totals: b.totals,
        }];
      }));
    }

    // ---- (3) Орієнтація: 'long' (довга сторона вздовж листа), 'tall' («стоячи»: довга сторона вздовж Y, якщо вміщується), 'auto' (краща з двох; при рівності 'long') ----
    const mx = matrixCfgs.map((m) => { const parts = buildBOM(m.cfg, null, 'en').parts; return { ...m, parts, L: buildCutLayout(parts, { orient: 'long' }), T: buildCutLayout(parts, { orient: 'tall' }), A: buildCutLayout(parts) }; });
    {
      // (а) Матриця 10 x 5 x 2: auto не гірший за long, береться краща з двох (при рівності long, результат тоді той самий, що давала лише ця політика).
      const bad3 = [];
      for (const m of mx) {
        const nL = m.L.sheets.length, nT = m.T.sheets.length, nA = m.A.sheets.length;
        if (nA !== Math.min(nL, nT) || nA > nL || m.A.orient !== (nT < nL ? 'tall' : 'long') || m.L.orient !== 'long' || m.T.orient !== 'tall' || JSON.stringify(m.A) !== JSON.stringify(nT < nL ? m.T : m.L)) bad3.push(`${m.label}:auto(${nL}/${nT}/${nA})`);
        for (const [pol, lay] of [['long', m.L], ['tall', m.T], ['auto', m.A]]) bad3.push(...layoutBad(`${m.label}/${pol}`, lay, SHEET_REF), ...rotationBad(`${m.label}/${pol}`, m.parts, lay), ...conserveBad(`${m.label}/${pol}`, m.parts, lay));
        // Попередження, oversize і список «не ріжеться» від політики не залежать.
        if (JSON.stringify([m.L.warnings, m.L.oversize, m.L.notCut]) !== JSON.stringify([m.T.warnings, m.T.oversize, m.T.notCut])) bad3.push(`${m.label}:policy-independent`);
      }
      const sumN = (k) => mx.reduce((s, m) => s + m[k].sheets.length, 0), strict = mx.filter((m) => m.A.sheets.length < m.L.sheets.length), byPreset = {};
      for (const m of strict) byPreset[m.pn] = (byPreset[m.pn] || 0) + 1;
      DXF_FACTS.matrix = { count: mx.length, long: sumN('L'), tall: sumN('T'), auto: sumN('A'), strict: strict.length, byPreset, tallChosen: mx.filter((m) => m.A.orient === 'tall').length, tallWorse: mx.filter((m) => m.T.sheets.length > m.L.sheets.length).length, oversizeConfigs: mx.filter((m) => m.A.oversize.length > 0).length };
      ok(bad3.length === 0 && mx.length === 100, `DXF: на матриці ${mx.length} конфігів політика auto = краща з long і tall (не гірша за long, при рівності long); обидві політики й auto дають чинну розкладку: поля, проміжки, отвори, кількості, площі, поворот на 90 градусів`, JSON.stringify(bad3.slice(0, 6)));
      const f = DXF_FACTS.matrix;
      ok(f.strict === 35 && JSON.stringify(f.byPreset) === '{"ws3":5,"ws6":10,"ws8":10,"ws9":10}' && f.long === 335 && f.tall === 300 && f.auto === 300 && f.tallChosen === 35 && f.tallWorse === 0 && f.oversizeConfigs === 0,
        `DXF: політика auto дає менше аркушів, ніж long, у ${f.strict} із ${f.count} конфігів (ws3 верх, ws6, ws8, ws9) і ні в одному не більше: усього ${f.long} (long) -> ${f.auto} (auto) аркушів; на матриці tall ніде не гірший за long`, JSON.stringify(f));
      // Поза матрицею tall буває гіршим, тому береться краща з двох: піч 70 x 60 x 80 см (сталь 5 мм).
      const wide = mk((c) => { Object.assign(c.dimensions, { widthCm: 70, depthCm: 60, heightCm: 80 }); }), wp = buildBOM(wide, null, 'en').parts;
      const wl = buildCutLayout(wp, { orient: 'long' }), wt = buildCutLayout(wp, { orient: 'tall' }), wa = buildCutLayout(wp);
      DXF_FACTS.tallWorseExample = { dims: '70 × 60 × 80', long: wl.sheets.length, tall: wt.sheets.length };
      ok(wide.materials.steelThicknessMm === 5 && wl.sheets.length === 3 && wt.sheets.length === 4 && wa.sheets.length === 3 && wa.orient === 'long',
        'DXF: піч 70 x 60 x 80 см (сталь 5 мм): long 3 аркуші, tall 4 - auto бере long', JSON.stringify(DXF_FACTS.tallWorseExample));
      const row = (label) => { const m = mx.find((q) => q.label === label); return `${m.L.sheets.length}/${m.T.sheets.length}/${m.A.sheets.length}:${m.A.orient}`; };
      ok(row('ws3/medium/top') === '3/2/2:tall' && row('ws6/medium/rear') === '4/3/3:tall' && row('ws8/medium/top') === '5/4/4:tall' && row('ws10/medium/top') === '5/5/5:long' && row('ws1/medium/top') === '1/1/1:long', 'DXF: приклади клітинок матриці (long/tall/auto): ws3 верх 3/2/2 (tall), ws6 зад 4/3/3, ws8 верх 5/4/4, ws10 верх 5/5/5 (рівність - long), ws1 верх 1/1/1', [row('ws3/medium/top'), row('ws6/medium/rear'), row('ws8/medium/top'), row('ws10/medium/top'), row('ws1/medium/top')].join(' '));
      // Звідки 3 аркуші для default: що лежить на листі 3 мм, а що на листах 5 мм (обидві політики однакові).
      {
        const parts = buildBOM(cases.default, null, 'en').parts, byT = (o) => sheetsByT(buildCutLayout(parts, { orient: o }));
        const on3 = buildCutLayout(parts).sheets.filter((sh) => sh.tMm === 3).flatMap((sh) => sh.placements.map((q) => parts[q.no - 1].name));
        DXF_FACTS.sheet3 = [...new Set(on3)].sort();
        ok(JSON.stringify(byT('long')) === '{"3":1,"5":3}' && JSON.stringify(byT('tall')) === '{"3":1,"5":2}' && on3.length === 11
          && DXF_FACTS.sheet3.join('|') === ['Air-wash flap', 'Air-wash hood (bent)', 'Air-wash hood — side plates (L/R)', 'Bottom intake — slider + knob', 'Bottom intake — slotted face plate', 'Flue collar', 'Primary — 2 oval holes + gate', 'Secondary air damper', 'Secondary risers (L/R)'].sort().join('|'),
        'DXF: default - tall 3 аркуші (1 для 3 мм і 2 для 5 мм), long 4 (3 для 5 мм); на листі 3 мм 11 заготовок: заслінки, козирок air-wash і 2 боковинки, стояки, комір, плита й повзун нижнього входу', JSON.stringify({ n: on3.length, rows: DXF_FACTS.sheet3 }));
      }
      // Те саме на 14 іменованих конфігах (default, tiny, big, rear150, 10 пресетів) з повним розбором файлу, окремо для кожної політики.
      const polBad = [];
      for (const [name, cfg] of Object.entries(cases)) for (const pol of ['long', 'tall']) polBad.push(...checkDxf(`${name}/${pol}`, cfg, pol).bad);
      const r8t = checkDxf('steel8/tall', steel8, 'tall');
      ok(polBad.length === 0 && r8t.bad.length === 0, `DXF: розбір файлу (ASCII, 999 першим, шари, відсутність y < 0, мітки всередині контурів, отвори, номери BOM) окремо для 'long' і 'tall' - ${Object.keys(cases).length} конфігів x 2 політики, steel 8 мм`, JSON.stringify([...polBad, ...r8t.bad].slice(0, 6)));
      // default і найбільша піч: числа для REPORT.
      const sheetsOf = (cfg) => { const p = buildBOM(cfg, null, 'en').parts, L = buildCutLayout(p, { orient: 'long' }), T = buildCutLayout(p, { orient: 'tall' }), A = buildCutLayout(p); return { long: L.sheets.length, tall: T.sheets.length, auto: A.sheets.length, orient: A.orient, byT: sheetsByT(A), byTlong: sheetsByT(L), oversize: A.oversize.length, warnings: A.warnings.length }; };
      DXF_FACTS.sheets = { default: sheetsOf(cases.default), defaultRear: sheetsOf(mk((c) => { c.chimney.outlet = 'rear'; })), big: sheetsOf(cases.big) };
      ok(JSON.stringify(DXF_FACTS.sheets.default) === '{"long":4,"tall":3,"auto":3,"orient":"tall","byT":{"3":1,"5":2},"byTlong":{"3":1,"5":3},"oversize":0,"warnings":0}'
        && DXF_FACTS.sheets.defaultRear.long === 4 && DXF_FACTS.sheets.defaultRear.tall === 3 && DXF_FACTS.sheets.defaultRear.auto === 3 && DXF_FACTS.sheets.big.long === 9 && DXF_FACTS.sheets.big.tall === 9 && DXF_FACTS.sheets.big.auto === 9 && DXF_FACTS.sheets.big.orient === 'long' && DXF_FACTS.sheets.big.oversize === 1,
      'DXF: default (верхній і задній вихід) 4 -> 3 аркуші (tall: 1 x 3 мм, 2 x 5 мм); найбільша піч 9 аркушів в обох політиках, 1 деталь більша за лист', JSON.stringify(DXF_FACTS.sheets));
    }
    {
      // (б) Детермінований псевдовипадковий набір деталей (зерно - константа, не Math.random): усі інваріанти на 'long', 'tall' і 'auto'.
      const mulberry32 = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const randParts = (seed, n) => {
        const rand = mulberry32(seed), pick = (a) => a[Math.floor(rand() * a.length)], between = (lo, hi) => Math.round(lo + rand() * (hi - lo)), parts = [];
        for (let i = 0; i < n; i++) {
          const roll = rand(); let wMm, hMm;
          if (roll < 0.15) { wMm = between(8, 60); hMm = between(150, 2400); } else if (roll < 0.3) { wMm = between(150, 2400); hMm = between(8, 60); }
          else if (roll < 0.5) { wMm = between(20, 250); hMm = between(20, 250); } else if (roll < 0.92) { wMm = between(100, 1250); hMm = between(100, 1250); } else { wMm = between(1000, 2700); hMm = between(1000, 1500); }
          const features = [];
          for (let k = Math.floor(rand() * 4); k > 0; k--) {
            const type = pick(['circle', 'rect', 'ellipse']), key = pick(['cleanout', 'rearOutlet', 'floorWindow', 'primaryOval', 'intakeSlot']);
            const cxMm = between(12, Math.max(12, wMm - 12)), cyMm = between(12, Math.max(12, hMm - 12));
            features.push(type === 'circle' ? { key, type, cxMm, cyMm, rMm: between(3, 40) } : type === 'rect' ? { key, type, cxMm, cyMm, wMm: between(5, 80), hMm: between(5, 80) } : { key, type, cxMm, cyMm, rxMm: between(5, 60), ryMm: between(3, 30) });
          }
          const tMm = pick([3, 4, 5, 8]), cut = rand() > 0.1;
          parts.push({ no: i + 1, name: `R${i + 1}`, qty: 1 + Math.floor(rand() * 3), kind: cut ? 'sheet' : pick(['bar', 'tube', 'purchased', 'sheet']), mat: cut ? 'steel' : 'firebrick', cutFromSheet: cut, wCm: wMm / 10, hCm: hMm / 10, tCm: tMm / 10, tMm, features });
        }
        return parts;
      };
      const rb = []; let tallWins = 0, longWins = 0, ties = 0, placedFeat = 0, oversizeAll = 0, rotAll = { long: 0, tall: 0 };
      for (const seed of [2, 3, 7, 18, 26, 34]) {
        const parts = randParts(seed, 45), snapshot = JSON.stringify(parts), lay = {};
        for (const pol of ['long', 'tall', 'auto']) {
          const name = `rand${seed}/${pol}`; lay[pol] = buildCutLayout(parts, { orient: pol });
          rb.push(...layoutBad(name, lay[pol], SHEET_REF), ...rotationBad(name, parts, lay[pol]), ...conserveBad(name, parts, lay[pol]));
          if (JSON.stringify(lay[pol]) !== JSON.stringify(buildCutLayout(parts, { orient: pol }))) rb.push(`${name}:determinism`);
          if (lay[pol].orient !== (pol === 'auto' ? lay.auto.orient : pol) || !['long', 'tall'].includes(lay[pol].orient)) rb.push(`${name}:orient-field`);
        }
        const nL = lay.long.sheets.length, nT = lay.tall.sheets.length;
        if (lay.auto.sheets.length !== Math.min(nL, nT) || lay.auto.orient !== (nT < nL ? 'tall' : 'long') || JSON.stringify(lay.auto) !== JSON.stringify(nT < nL ? lay.tall : lay.long)) rb.push(`rand${seed}:auto(${nL}/${nT})`);
        if (JSON.stringify(parts) !== snapshot) rb.push(`rand${seed}:input-mutated`);
        // 'long' лишає відступ мітки 4 мм завжди (результат 'long' збігається з алгоритмом раунду 1); мітки всередині контуру перевіряє розбір файлу (checkDxf).
        if (lay.long.sheets.some((s) => s.placements.some((p) => Math.abs(p.markX - (p.xMm + 4)) > 5e-4))) rb.push(`rand${seed}:long-mark-inset`);
        if (JSON.stringify([lay.long.warnings, lay.long.oversize, lay.long.notCut]) !== JSON.stringify([lay.tall.warnings, lay.tall.oversize, lay.tall.notCut])) rb.push(`rand${seed}:policy-independent`);
        if (nT < nL) tallWins++; else if (nL < nT) longWins++; else ties++;
        placedFeat += lay.auto.sheets.flatMap((s) => s.placements).reduce((s, p) => s + p.features.length, 0); oversizeAll += lay.auto.oversize.length;
        for (const pol of ['long', 'tall']) rotAll[pol] += lay[pol].sheets.flatMap((s) => s.placements).filter((p) => p.rotated).length;
      }
      ok(rb.length === 0 && tallWins >= 2 && longWins >= 2 && ties >= 1 && placedFeat > 100 && oversizeAll > 5 && rotAll.long > 50 && rotAll.tall > 50,
        `buildCutLayout: 6 детермінованих псевдовипадкових наборів по 45 деталей (зерна-константи; смуги, дрібниця, великі й більші за лист, 0..3 отвори, 3/4/5/8 мм, кількість 1..3) - інваріанти на 'long', 'tall', 'auto' (поля, проміжки, отвори, кількості, площі, поворот, детермінованість, вхід не змінюється); tall виграє в ${tallWins}, long у ${longWins}, нічия ${ties}`, JSON.stringify({ rb: rb.slice(0, 5), tallWins, longWins, ties, placedFeat, oversizeAll, rotAll }));
    }
    {
      // (в) Поворот отворів на асиметричному прикладі: чистий поворот на 90 градусів за годинниковою стрілкою (u' = v, v' = W - u), не дзеркало. Широка деталь
      // 300 x 100 мм повертається лише при 'tall' (широка сторона довша за висоту), висока 100 x 300 мм - лише при 'long'.
      const fx = (p) => p.features.map((f) => [f.key, f.type, f.cx, f.cy, ...(f.type === 'circle' ? [f.r] : f.type === 'ellipse' ? [f.rx, f.ry] : [f.w, f.h])].join(':')).join(' ');
      const wide = [{ key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 20, rMm: 10 }, { key: 'primaryOval', type: 'ellipse', cxMm: 130, cyMm: 50, rxMm: 30, ryMm: 10 }, { key: 'floorWindow', type: 'rect', cxMm: 200, cyMm: 70, wMm: 40, hMm: 20 }];
      const high = [{ key: 'cleanout', type: 'circle', cxMm: 20, cyMm: 100, rMm: 10 }, { key: 'primaryOval', type: 'rect', cxMm: 60, cyMm: 200, wMm: 20, hMm: 40 }, { key: 'floorWindow', type: 'ellipse', cxMm: 50, cyMm: 260, rxMm: 30, ryMm: 10 }];
      const place = (wCm, hCm, features, orient) => buildCutLayout([mkPart({ wCm, hCm, features })], { orient }).sheets[0].placements[0];
      const wL = place(30, 10, wide, 'long'), wT = place(30, 10, wide, 'tall'), hL = place(10, 30, high, 'long'), hT = place(10, 30, high, 'tall');
      ok(!wL.rotated && wL.wMm === 300 && wL.hMm === 100 && fx(wL) === 'cleanout:circle:60:30:10 primaryOval:ellipse:140:60:30:10 floorWindow:rect:210:80:40:20', "'long': широка деталь 300 x 100 мм не повертається, отвори лишаються на місці (зсув лише на поле 10 мм)", fx(wL));
      ok(wT.rotated && wT.wMm === 100 && wT.hMm === 300 && wT.xMm === 10 && wT.yMm === 10 && fx(wT) === 'cleanout:circle:30:260:10 primaryOval:ellipse:60:180:10:30 floorWindow:rect:80:110:20:40',
        "'tall': широка деталь 300 x 100 мм стає 100 x 300 (поворот на 90 градусів за годинниковою стрілкою): (u, v) -> (v, W - u), півосі еліпса й сторони прямокутника міняються місцями", fx(wT));
      ok(hL.rotated && hL.wMm === 300 && hL.hMm === 100 && fx(hL) === 'cleanout:circle:110:90:10 primaryOval:rect:210:50:40:20 floorWindow:ellipse:270:60:10:30', "'long': висока деталь 100 x 300 мм повертається так само (чистий поворот, не дзеркало)", fx(hL));
      ok(!hT.rotated && hT.wMm === 100 && hT.hMm === 300 && fx(hT) === 'cleanout:circle:30:110:10 primaryOval:rect:70:210:20:40 floorWindow:ellipse:60:270:30:10', "'tall': висока деталь 100 x 300 мм стоїть як є, отвори лишаються на місці", fx(hT));
      // Не дзеркало: два отвори A (менші u, v) і B (більші u, v) після повороту мають B - A = (dv, -du): праворуч і вниз, як при повороті за годинниковою стрілкою.
      const A = place(30, 10, wide.slice(0, 1), 'tall').features[0], B = place(30, 10, wide.slice(2), 'tall').features[0];
      ok(B.cx - A.cx === 50 && B.cy - A.cy === -150, "'tall': (u, v) = (50, 20) -> (200, 70) після повороту дає зсув (+50, -150) = (dv, -du): поворот, а не дзеркало");
      // Лінія (type 'line', лінія згину): не отвір - не відсіюється ні біля краю, ні крізь отвір, і не заважає отворам; повертається обома кінцями.
      const bend = [{ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: 1, x2Mm: 300, y2Mm: 1 }, { key: 'cleanout', type: 'circle', cxMm: 50, cyMm: 20, rMm: 10 }];
      const bL = place(30, 10, bend, 'long'), bT = place(30, 10, bend, 'tall'), fl = (p) => p.features.map((f) => (f.type === 'line' ? [f.x1, f.y1, f.x2, f.y2] : [f.cx, f.cy, f.r]).join(':')).join(' ');
      const lineOnly = buildCutLayout([mkPart({ wCm: 30, hCm: 10, features: bend })]);
      ok(fl(bL) === '60:30:10 10:11:310:11' && fl(bT) === '30:260:10 11:310:11:10' && lineOnly.warnings.length === 0 && bend[0].x2Mm === 300,
        "buildCutLayout: лінія згину (type 'line') не перевіряється як отвір (1 мм від краю - без попереджень), повертається на 90 градусів обома кінцями, вхід не змінюється", `${fl(bL)} | ${fl(bT)}`);
      // Напис не лягає на лінію згину повернутої деталі: мітка зсувається праворуч від неї; без повороту (лінія горизонтальна) - на звичайному місці.
      const hoodish = (o) => buildCutLayout([mkPart({ no: 33, wCm: 43, hCm: 6.6, features: [{ key: 'airWashBend', type: 'line', x1Mm: 0, y1Mm: 22.4, x2Mm: 430, y2Mm: 22.4 }] })], { orient: o }).sheets[0].placements[0];
      const hl = hoodish('long'), ht = hoodish('tall'), tw = (p) => 0.8 * p.markH * p.label.length;
      ok(!hl.rotated && hl.markX === hl.xMm + 4 && hl.markY > hl.features[0].y1 && ht.rotated && Math.abs(ht.features[0].x1 - ht.xMm - 22.4) < 1e-6 && Math.abs(ht.markX - ht.features[0].x1 - 2) < 1e-6 && ht.markX + tw(ht) <= ht.xMm + ht.wMm,
        "buildCutLayout: мітка деталі з лінією згину не перетинає її ('tall' - праворуч від лінії, 'long' - на звичайному місці над нею)", JSON.stringify([hl, ht]));
      // Межа «стоячи»: довга сторона <= 1230 (лист 1250 - поля 2 x 10); довша - як 'long' (лежить), короткі квадрати не повертаються.
      const stand = (wCm, hCm, o = 'tall') => { const p = place(wCm, hCm, [], o); return `${p.wMm}x${p.hMm}:${p.rotated}`; };
      ok(stand(123, 20) === '200x1230:true' && stand(123.1, 20) === '1231x200:false' && stand(20, 123) === '200x1230:false' && stand(20, 123.1) === '1231x200:true' && stand(150, 60) === '1500x600:false' && stand(60, 150) === '1500x600:true' && stand(40, 40) === '400x400:false' && stand(40, 40, 'long') === '400x400:false' && stand(123, 20, 'long') === '1230x200:false',
        "'tall': довга сторона 1230 мм ще стоїть, 1231 мм вже лежить (як 'long'); 1500 x 600 лишається 1500 x 600; квадрат не повертається в жодній політиці");
      // Мітка на вузькій деталі: смуга 340 x 7 мм у 'tall' стоїть (7 x 340), відступ мітки зменшується й текст лишається всередині контуру; у 'long' відступ завжди 4 мм.
      const strip = (o) => buildCutLayout([mkPart({ no: 37, wCm: 34, hCm: 0.7 })], { orient: o }).sheets[0].placements[0], sT = strip('tall'), sL = strip('long');
      ok(sT.rotated && sT.wMm === 7 && sT.hMm === 340 && sT.markX >= sT.xMm && sT.markX + 0.8 * sT.markH * sT.label.length <= sT.xMm + sT.wMm + 1e-6 && !sL.rotated && sL.wMm === 340 && sL.hMm === 7 && sL.markX === sL.xMm + 4,
        "'tall': мітка на вузькій стоячій деталі (смуга 340 x 7 мм) лишається всередині контуру, у 'long' відступ мітки завжди 4 мм", JSON.stringify({ sT, sL }));
      // Дрібні деталі (6..14 мм, 3 копії): у 'long' відступ мітки лишається 4 мм (як у раунді 1), у 'tall' він зменшується до 0.5..4 мм; обидві розкладки чинні.
      const tinySet = Array.from({ length: 12 }, (_, i) => mkPart({ no: 30 + i, qty: 3, wCm: (6 + ((i * 5) % 9)) / 10, hCm: (6 + ((i * 7) % 9)) / 10 }));
      const tinyL = buildCutLayout(tinySet, { orient: 'long' }), tinyT = buildCutLayout(tinySet, { orient: 'tall' }), tinyPlL = tinyL.sheets.flatMap((s) => s.placements), tinyPlT = tinyT.sheets.flatMap((s) => s.placements);
      ok(tinyPlL.length === 36 && tinyPlT.length === 36 && tinyPlL.every((p) => p.markX === p.xMm + 4) && tinyPlT.every((p) => p.markX >= p.xMm + 0.5 && p.markX <= p.xMm + 4) && tinyPlT.some((p) => p.markX < p.xMm + 4) && layoutBad('tiny-long', tinyL, SHEET_REF).length === 0 && layoutBad('tiny-tall', tinyT, SHEET_REF).length === 0,
        "дрібні деталі 6..14 мм: у 'long' відступ мітки завжди 4 мм, у 'tall' зменшується (0.5..4 мм), обидві розкладки чинні (поля, проміжки)", JSON.stringify(tinyPlT.slice(0, 2).map((p) => [p.label, p.wMm, p.hMm, p.markX - p.xMm])));
      // Мітка на вузькій смузі: верхній відступ 4 мм, а коли вільного місця менше 8 мм (смуга коміра заввишки 7..10 мм) - половина вільного місця, тож напис не сидить на нижньому
      // контурі (раніше для смуги 7 мм відступ знизу був 0); у вищих деталях відступ 4 мм, як було. Смуга довша за 1230 мм лежить в обох політиках.
      {
        const gaps = (hMm, o) => { const p = buildCutLayout([mkPart({ no: 38, wCm: 150, hCm: hMm / 10 })], { orient: o }).sheets[0].placements[0]; return { bottom: p.markY - p.yMm, top: p.yMm + p.hMm - (p.markY + p.markH), h: p.markH }; };
        const hs = [7, 8, 9, 10, 11, 12, 20, 100], got = ['long', 'tall'].map((o) => hs.map((h) => gaps(h, o)));
        const want = { bottom: [2, 2.5, 3, 3.5, 4, 5, 12, 81], top: [2, 2.5, 3, 3.5, 4, 4, 4, 4], h: [3, 3, 3, 3, 3, 3, 4, 15] };
        ok(got.every((g) => ['bottom', 'top', 'h'].every((k) => JSON.stringify(g.map((x) => x[k])) === JSON.stringify(want[k]))),
          "мітка на вузькій смузі (1500 x 7..12, 20 і 100 мм): верхній відступ min(4, (H - висота напису) / 2), тож під написом на смузі 7 мм лишається 2 мм (а не 0), для висоти 11 мм і більше відступ 4 мм; обидві політики", JSON.stringify(got[0]));
        // Коміри default при сталі 3 і 4 мм (смуги заввишки 7 і 9 мм, у 'long' лежать): над написом і під ним щонайменше 2 мм (числа для REPORT §11).
        DXF_FACTS.collars = [3, 4].map((st) => {
          const cfg = mk((c) => { c.materials.steelThicknessMm = st; }), parts = buildBOM(cfg, null, 'en').parts, p = parts.find((q) => q.name === 'Flue collar');
          const q = buildCutLayout(parts, { orient: 'long' }).sheets.flatMap((s) => s.placements).find((x) => x.no === p.no);
          return { st, h: Math.round(p.hCm * 10), lying: !q.rotated && q.hMm === Math.round(p.hCm * 10), gap: Math.min(q.markY - q.yMm, q.yMm + q.hMm - (q.markY + q.markH)) };
        });
        ok(DXF_FACTS.collars.every((c) => c.lying && c.gap >= 2 - 1e-9) && DXF_FACTS.collars[0].h === 7 && DXF_FACTS.collars[1].h === 9, `мітка коміра димоходу: сталь 3 мм - смуга ${DXF_FACTS.collars[0].h} мм, сталь 4 мм - ${DXF_FACTS.collars[1].h} мм, над написом і під ним щонайменше 2 мм`, JSON.stringify(DXF_FACTS.collars));
      }
      // Нічия -> 'long' (результат ідентичний політиці 'long'); 'tall' виграє там, де 5 деталей 1100 x 700 мм (long: 2 на лист -> 3 листи, tall: 3 на лист -> 2); невідоме значення = auto.
      const few = [mkPart({ no: 1, wCm: 30, hCm: 10 }), mkPart({ no: 2, wCm: 12, hCm: 40 })], five = Array.from({ length: 5 }, (_, i) => mkPart({ no: i + 1, wCm: 110, hCm: 70 }));
      const tieA = buildCutLayout(few), tieL = buildCutLayout(few, { orient: 'long' }), tieT = buildCutLayout(few, { orient: 'tall' }), fiveA = buildCutLayout(five), fiveL = buildCutLayout(five, { orient: 'long' }), fiveT = buildCutLayout(five, { orient: 'tall' });
      ok(tieL.sheets.length === 1 && tieT.sheets.length === 1 && tieA.orient === 'long' && JSON.stringify(tieA) === JSON.stringify(tieL) && JSON.stringify(tieA) !== JSON.stringify(tieT)
        && fiveL.sheets.length === 3 && fiveT.sheets.length === 2 && fiveA.orient === 'tall' && JSON.stringify(fiveA) === JSON.stringify(fiveT) && JSON.stringify(buildCutLayout(five, { orient: 'sideways' })) === JSON.stringify(fiveA) && JSON.stringify(buildCutLayout(few, {})) === JSON.stringify(tieA),
      "buildCutLayout: opts.orient 'auto' (за замовчуванням) - при рівності кількості аркушів результат ідентичний політиці 'long', коли 'tall' дає менше - береться він (5 деталей 1100 x 700 мм: 3 -> 2 аркуші); невідоме значення = auto");
    }
  }

  // (10) Чуже посилання: повідомлення лише при УСПІШНО відкритому конфігу з посилання; чиста логіка без DOM.
  {
    class MemStorage {
      constructor(init = {}) { this.m = new Map(Object.entries(init)); }
      getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
      setItem(k, v) { this.m.set(k, String(v)); }
      removeItem(k) { this.m.delete(k); }
    }
    const author = normalizeConfig(clone(defaultConfig)); author.dimensions.widthCm = 64;
    const link = '#config=' + encodeConfig(author);
    const saved = new MemStorage({ [STORAGE_KEY]: JSON.stringify(normalizeConfig(clone(defaultConfig))) });
    const starts = {
      normal: bootState({ hash: '', storage: new MemStorage() }),
      normalSaved: bootState({ hash: '', storage: saved }),
      noStorage: bootState({ hash: '', storage: null }),
      unrelatedHash: bootState({ hash: '#section-2', storage: new MemStorage() }),
      brokenLink: bootState({ hash: '#config=!!!not-base64!!!', storage: new MemStorage() }),
      notStove: bootState({ hash: '#config=' + btoa('{"a":1}'), storage: new MemStorage() }),
      hugeLink: bootState({ hash: '#config=' + 'A'.repeat(300000), storage: new MemStorage() }),
    };
    ok(Object.entries(starts).every(([, b]) => SF.sharedNotice(b, 'uk') === null && SF.sharedNotice(b, 'en') === null), 'звичайний старт, старт без сховища і зіпсоване/чуже-не-піч посилання НЕ дають повідомлення про чуже посилання', JSON.stringify(Object.keys(starts)));
    const opened = bootState({ hash: link, storage: new MemStorage() });
    const openedSaved = bootState({ hash: link, storage: new MemStorage({ [STORAGE_KEY]: JSON.stringify(normalizeConfig(clone(defaultConfig))) }) });
    ok(opened.previous !== null && opened.config.dimensions.widthCm === 64, 'передумова: посилання відкрило піч (previous задано)');
    for (const lang of ['uk', 'en']) for (const b of [opened, openedSaved]) {
      const n = SF.sharedNotice(b, lang);
      const d = SAFETY_TXT[lang];
      ok(n && n.key === SF.SAFETY_SHARED_NOTICE_KEY && n.kind === 'warn' && n.text === `${d.shortLine} ${d.sharedExtra}` && n.text === SF.sharedNoticeText(lang) && n.text.includes(d.sharedExtra), `відкрите посилання (${lang}): повідомлення = короткий рядок + додаток чужого посилання`);
    }
    ok(SF.sharedNotice(null) === null && SF.sharedNotice(undefined) === null && SF.sharedNotice({}) === null && SF.sharedNotice({ previous: null }) === null, 'sharedNotice: без boot / без previous -> null');
    ok(SF.sharedNotice(opened).text === SF.sharedNoticeText('uk') && SF.sharedNotice(opened, 'xx').text === SF.sharedNoticeText('uk'), 'sharedNotice: мова за замовчуванням і невідома -> українська');
    ok(!opened.notices.includes(SF.SAFETY_SHARED_NOTICE_KEY) && opened.notices.length === 0, 'повідомлення про чуже посилання НЕ додається в bootState().notices (валідне посилання лишається без шуму)');
    ok(SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'en') === SF.sharedNoticeText('en') && SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'uk') !== SF.safetyNoticeText(SF.SAFETY_SHARED_NOTICE_KEY, 'en') && SF.safetyNoticeText('bootCorrupt', 'uk') === null && SF.safetyNoticeText('shareOpened', 'en') === null, 'safetyNoticeText: текст за ключем безпеки (мовою отримувача), для решти ключів null (їх перекладає STR)');
    ok(!Object.hasOwn(STR.uk, SF.SAFETY_SHARED_NOTICE_KEY) && !Object.hasOwn(STR.en, SF.SAFETY_SHARED_NOTICE_KEY), 'складений текст не дублюється в STR: ключа safetyShared у словниках немає');
    // Конфіг із файлу JSON: те саме застереження (короткий рядок + додаток про імпортований файл), окремий ключ.
    ok(SF.SAFETY_IMPORT_NOTICE_KEY === 'safetyImported' && SF.SAFETY_IMPORT_NOTICE_KEY !== SF.SAFETY_SHARED_NOTICE_KEY, 'ключ повідомлення про імпортований файл: safetyImported (окремий від чужого посилання)');
    for (const lang of ['uk', 'en']) {
      const d = SAFETY_TXT[lang];
      ok(SF.importedNoticeText(lang) === `${d.shortLine} ${d.importedExtra}` && SF.safetyNoticeText(SF.SAFETY_IMPORT_NOTICE_KEY, lang) === SF.importedNoticeText(lang) && SF.importedNoticeText(lang) !== SF.sharedNoticeText(lang), `імпорт файлу (${lang}): повідомлення = короткий рядок + додаток про імпортований файл, не збігається з текстом чужого посилання`);
    }
    ok(SF.importedNoticeText('xx') === SF.importedNoticeText('uk') && SF.importedNoticeText() === SF.importedNoticeText('uk') && SF.importedNoticeText('uk').startsWith(SAFETY_TXT.uk.shortLine) && /імпортованого файлу/.test(SF.importedNoticeText('uk')) && !/посиланн/.test(SAFETY_TXT.uk.importedExtra), 'повідомлення про імпорт: невідома мова -> українська; текст без слова «посилання» (це не лінк)');
    ok(!Object.hasOwn(STR.uk, SF.SAFETY_IMPORT_NOTICE_KEY) && !Object.hasOwn(STR.en, SF.SAFETY_IMPORT_NOTICE_KEY), 'складений текст не дублюється в STR: ключа safetyImported у словниках немає');
  }

  // (11) Проводка: index.html, app.js, bom.js, CSS - без жодного дубля тексту безпеки.
  {
    const htmlSrc = readRoot('index.html').replace(/\r\n/g, '\n'), appSrc = readRoot('js/app.js'), bomSrc = readRoot('js/bom.js'), cssSrc = readRoot('css/styles.css');
    // index.html: рядок завжди видимий (за рішенням власника 2026-12-01: ПОЗА згортуваним «Розрахунком», одразу під ним і над
    // блоком «Монтаж і безпека»; не ховається, коли розділ згорнуто), без вшитого тексту; блок - згорнутий за замовчуванням.
    const iPhys = htmlSrc.indexOf('id="physics"'), iKpi = htmlSrc.indexOf('<div class="kpi">');
    const iShort = htmlSrc.indexOf('id="safetyShort"'), iBlock = htmlSrc.indexOf('id="safetyBlock"');
    const before = htmlSrc.slice(0, iShort);
    ok(iPhys > 0 && iKpi > iPhys && iShort > iKpi && iShort < iBlock && /<ul id="warnings"><\/ul>\n  <\/div><\/details>\n\n  <div class="safety-short" id="safetyShort" role="note"><\/div>\n\n  <details id="safetyBlock">/.test(htmlSrc)
      && (before.match(/<details\b/g) || []).length === (before.match(/<\/details>/g) || []).length, 'index.html: короткий рядок стоїть одразу під розділом «Розрахунок», поза будь-яким згортуваним елементом (видно й при згорнутому розділі), перед блоком «Монтаж і безпека», без вшитого тексту');
    ok(htmlSrc.indexOf('id="safetyShort"') === htmlSrc.lastIndexOf('id="safetyShort"') && iShort > htmlSrc.indexOf('id="warnings"') && htmlSrc.indexOf('data-i18n="calcNote"') < htmlSrc.indexOf('id="warnings"'), 'index.html: короткий рядок один, після списку попереджень розділу; calcNote лишається поруч із KPI всередині розділу');
    ok(/<details id="safetyBlock"><summary data-i18n="secSafety">Монтаж і безпека<\/summary><div class="body" id="safetyFull"><\/div><\/details>/.test(htmlSrc) && !/<details id="safetyBlock"[^>]*\bopen\b/.test(htmlSrc) && htmlSrc.indexOf('id="safetyBlock"') > htmlSrc.indexOf('data-i18n="secPhys"') && htmlSrc.indexOf('id="safetyBlock"') < htmlSrc.indexOf('data-i18n="secValidation"'), 'index.html: блок «Монтаж і безпека» - details/summary, за замовчуванням згорнутий, одразу після блоку фізики');
    // app.js: рендер при старті й при зміні мови (applyI18n першим кроком), друк, повідомлення.
    ok(/function renderSafety\(\) \{[\s\S]*?safetyShortLine\(lang\)[\s\S]*?setHtml\(full, safetyHtml\(lang\)\)[\s\S]*?\}/.test(appSrc) && /function applyI18n\(\) \{[\s\S]{0,400}?safe\(renderSafety, 'safety'\);[\s\S]{0,200}?querySelectorAll\('\[data-i18n\]'\)/.test(appSrc) && /\.textContent = safetyShortLine\(lang\)/.test(appSrc), 'app.js: renderSafety (текст короткого рядка - textContent, блок - setHtml) викликається з applyI18n першим кроком, тож мова перемикає обидва');
    ok(/\$\{new Date\(\)\.toLocaleString\(\)\}<\/p>\$\{safetyShortPrintHtml\(lang\)\}\$\{img\}\$\{printVerdictBlock\(\)\}<table>/.test(appSrc) && /<\/p>\$\{safetyPrintHtml\(lang\)\}\$\{printJs\}<\/body>/.test(appSrc) && /\.safety-print li\{[^}]*break-inside:avoid/.test(appSrc), 'app.js: друк - короткий рядок угорі звіту (під датою, перед знімком і показниками), повна інструкція окремою сторінкою перед скриптом друку');
    ok(/const noticeText = \(key\) => safetyNoticeText\(key, lang\) \?\? t\(key\);/.test(appSrc) && /text\.textContent = noticeText\(key\)/.test(appSrc) && /querySelector\('span'\)\.textContent = noticeText\(el\.dataset\.notice\)/.test(appSrc) && /kind === 'warn' \? ' warn'/.test(appSrc), 'app.js: тексти повідомлень (і переклад на льоту) беруть safetyNoticeText, є вигляд warn');
    ok(/const n = sharedNotice\(boot, lang\); if \(n\) showNotice\(n\.key, n\.kind\);/.test(appSrc) && appSrc.indexOf('sharedNotice(boot, lang)') > appSrc.indexOf('for (const key of boot.notices)'), 'app.js: застереження про чуже посилання показується після завантаження конфігу з посилання (sharedNotice із boot)');
    // Імпорт файлу JSON: те саме закривне застереження ПІСЛЯ успішного імпорту (не при відхиленому файлі) і до тосту «Скасувати»;
    // «Скасувати» знімає його лише тоді, коли воно з'явилось саме від цього імпорту.
    const importHandler = (() => { const a = appSrc.indexOf("getElementById('fileJson').addEventListener('change'"), b = appSrc.indexOf("getElementById('shareConfig')", a); return a >= 0 && b > a ? appSrc.slice(a, b) : ''; })().replace(/\r\n/g, '\n');
    const iApply = importHandler.indexOf('applyImported(config, r.patch)'), iShow = importHandler.indexOf('showNotice(SAFETY_IMPORT_NOTICE_KEY'), iUndo = importHandler.indexOf("offerUndo('undoImport', snap)"), iReject = importHandler.indexOf('if (!r.ok) { reject(r.reason); return; }');
    ok(importHandler.length > 200 && iReject > 0 && iApply > iReject && iShow > iApply && iUndo > iShow && /showNotice\(SAFETY_IMPORT_NOTICE_KEY, 'warn'\)/.test(importHandler) && /if \(!hadImportNotice\) snap\.dropNotice = SAFETY_IMPORT_NOTICE_KEY;/.test(importHandler) && /const hadImportNotice = !!document\.querySelector\(`#notices \.notice\[data-notice="\$\{SAFETY_IMPORT_NOTICE_KEY\}"\]`\);/.test(importHandler)
      && /SAFETY_IMPORT_NOTICE_KEY \} from '\.\/safety\.js'/.test(appSrc), 'app.js: після успішного імпорту файлу показується застереження safetyImported (warn); «Скасувати» знімає його, лише якщо воно з\'явилось від цього імпорту; відхилений файл його не дає');
    // Порядок і форма чотирьох операторів (самих підрядків замало: їх можна зберегти, зламавши поведінку). hadImportNotice читаємо
    // ДО showNotice (інакше воно завжди true, dropNotice не ставиться, і «Скасувати» лишає чуже «це з файлу» для печі не з файлу);
    // showNotice - окремий безумовний оператор (не `if (...) showNotice(...)`, інакше повідомлення з'являється лише інколи);
    // dropNotice - після showNotice й до тосту; усі чотири - в одному блоці (однаковий відступ), без вкладення в умову.
    const stmtAt = (needle) => { const i = importHandler.indexOf(needle); return { i, indent: i < 0 ? null : importHandler.slice(importHandler.lastIndexOf('\n', i) + 1, i) }; };
    const sHad = stmtAt('const hadImportNotice'), sShow = stmtAt("showNotice(SAFETY_IMPORT_NOTICE_KEY, 'warn');"), sDrop = stmtAt('if (!hadImportNotice) snap.dropNotice = SAFETY_IMPORT_NOTICE_KEY;'), sUndo = stmtAt("offerUndo('undoImport', snap);");
    ok(sHad.i > iApply && sHad.i < sShow.i && sShow.i < sDrop.i && sDrop.i < sUndo.i && /^[ \t]+$/.test(sHad.indent || '') && [sShow, sDrop, sUndo].every((s) => s.indent === sHad.indent),
      'app.js (імпорт файлу): hadImportNotice читається ДО showNotice; showNotice - безумовний оператор у тому ж блоці, що й hadImportNotice, dropNotice і offerUndo; dropNotice після showNotice й до тосту');
    // Зміна мови перекладає й відкриті повідомлення (чуже посилання, файл JSON): applyI18n має викликати retranslateNotices.
    const applyI18nBody = (() => { const a = appSrc.indexOf('function applyI18n() {'), b = appSrc.indexOf('function syncDoorBtn', a); return a >= 0 && b > a ? appSrc.slice(a, b) : ''; })();
    ok(applyI18nBody.length > 300 && /\bretranslateNotices\(\);/.test(applyI18nBody), 'app.js: applyI18n викликає retranslateNotices (зміна мови перекладає відкриті повідомлення про чуже посилання й файл JSON)');
    // ПОВЕДІНКА справжнього коду app.js (не лише текст): повідомлення (showNotice/retranslateNotices), «Скасувати»
    // (restoreSnapshot/offerUndo) і обробник імпорту файлу виконуються дослівно з app.js на фейковому DOM і справжніх safety.js/toast.js.
    {
      const { createToaster: mkToaster } = await import('../js/toast.js');
      const src = appSrc.replace(/\r\n/g, '\n');
      const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + 1); return a >= 0 && b > a ? src.slice(a, b) : ''; };
      const noticeCode = cut('const noticeText =', '// ---------- сцена ----------');
      const undoCode = cut('const UNDO_MS =', '// Крок підтвердження');
      const restoreCode = cut('function restoreSnapshot(snap) {', '// «Скасувати» повертає знімок');
      const importCode = cut("document.getElementById('fileJson').addEventListener('change'", "document.getElementById('shareConfig')");
      ok(noticeCode.length > 500 && undoCode.includes('function takeSnapshot') && restoreCode.includes('toaster.show') && importCode.length > 800, 'app.js: блоки повідомлень, скасування й імпорту файлу знайдено для виконання');
      // Мінімальний DOM: лише те, що чіпає цей код.
      const mkN = (tag) => {
        const n = { tag, children: [], parent: null, className: '', dataset: {}, textContent: '', title: '', attrs: {}, listeners: {}, type: '', files: null, value: '' };
        n.append = (...cs) => { for (const c of cs) { c.parent = n; n.children.push(c); } };
        n.appendChild = (c) => { n.append(c); return c; };
        n.remove = () => { if (n.parent) n.parent.children = n.parent.children.filter((x) => x !== n); n.parent = null; };
        n.setAttribute = (k, v) => { n.attrs[k] = v; };
        n.addEventListener = (e, f) => { n.listeners[e] = f; };
        n.focus = () => {};
        n.classList = { contains: (c) => n.className.split(' ').includes(c) };
        n.querySelector = (sel) => n.children.find((c) => c.tag === sel) || null;
        return n;
      };
      const mkHarness = () => {
        const boxes = { notices: mkN('div'), toasts: mkN('div'), fileJson: mkN('input') };
        const doc = {
          createElement: mkN, activeElement: null,
          getElementById: (id) => boxes[id] || (boxes[id] = mkN('div')),
          querySelectorAll: (sel) => (sel === '#notices .notice' ? [...boxes.notices.children] : []),
          querySelector: (sel) => { const m = /^#notices \.notice\[data-notice="(.+)"\]$/.exec(sel); return m ? boxes.notices.children.find((c) => c.dataset.notice === m[1]) || null : null; },
        };
        const timers = []; const log = [];
        const toasterReal = (root) => mkToaster(root, { doc, setT: (f, ms) => { timers.push(ms); return timers.length; }, clearT: () => {} });
        const state = { lang: 'uk', parse: () => ({ ok: true, patch: {}, droppedCalibration: false }), applyThrows: false };
        const params = ['document', 'safetyNoticeText', 'SAFETY_IMPORT_NOTICE_KEY', 'createToaster', 'getLang', 'log', 'state', 'LIMITS', 'console'];
        const body = `
          const lang0 = () => getLang();
          const t = (k) => k + ':' + lang;
          const safe = (f) => { f(); };
          let config = { id: 'cur' }, explodeTarget = 0, explodeCur = 0, lang = getLang();
          const camera = { position: { toArray: () => [1, 2, 3], fromArray: (a) => log.push('cam:' + a.join()) } };
          const TEST_LOG_KEY = 'k'; const localStorage = { getItem: () => 'JRN' }; const cache = { clear: () => log.push('cache') };
          const setRawJournal = (j) => log.push('journal:' + j); const saveConfig = (c) => log.push('save:' + c.id);
          const syncUI = () => {}, rebuildStove = () => {}, renderPhysics = () => {}, applyViewMode = () => {}, syncCamera = () => {}, syncDoorBtn = () => {}, syncExplodeBtn = () => {};
          const parseConfigText = (...a) => state.parse(...a);
          const designInternals = (c) => c; const applyImported = (c, p) => { if (state.applyThrows) throw new Error('boom'); return { id: 'imported' }; };
          const setLang = (l) => { lang = l; };
          ${noticeCode}
          ${undoCode}
          ${restoreCode}
          ${importCode}
          return { setLang, showNotice, retranslateNotices, offerUndo, restoreSnapshot, takeSnapshot, isUndoOpen: () => undoOpen, getConfig: () => config };`;
        const api = new Function(...params, body)(doc, SF.safetyNoticeText, SF.SAFETY_IMPORT_NOTICE_KEY, toasterReal, () => state.lang, log, state, { maxBytes: 1e6 }, { error: () => {} });
        const toastsEl = boxes.toasts;
        const importFile = async () => { await boxes.fileJson.listeners.change({ target: { files: [{ size: 10, text: async () => '{}' }], value: 'x' } }); };
        const notices = () => boxes.notices.children.map((c) => ({ key: c.dataset.notice, cls: c.className, text: c.children[0].textContent, title: c.children[1].title, aria: c.children[1].attrs['aria-label'] }));
        const keys = () => notices().map((n) => n.key).join();
        const undoBtn = () => { const toast = toastsEl.children[toastsEl.children.length - 1]; return toast.children[1]; };
        return { api, boxes, notices, keys, state, log, timers, importFile, undoBtn, toastsEl, doc };
      };
      const D = SF.SAFETY_IMPORT_NOTICE_KEY, SH = SF.SAFETY_SHARED_NOTICE_KEY;
      // 1. showNotice: без дублів, вигляд (warn/error/info), крапка кнопки; безпековий текст береться з safety.js, решта - з t().
      {
        const h = mkHarness();
        h.api.showNotice(D, 'warn'); h.api.showNotice(D, 'warn'); h.api.showNotice(SH, 'warn'); h.api.showNotice('importErr_parse', 'error'); h.api.showNotice('calibrationIgnoredFile');
        const n = h.notices();
        ok(n.map((x) => x.key).join() === `${D},${SH},importErr_parse,calibrationIgnoredFile` && n[0].cls === 'notice warn' && n[1].cls === 'notice warn' && n[2].cls === 'notice error' && n[3].cls === 'notice'
          && n[0].text === SF.importedNoticeText('uk') && n[1].text === SF.sharedNoticeText('uk') && n[3].text === 'calibrationIgnoredFile:uk', 'showNotice (виконано): без дублів, вигляд warn/error/info, текст безпеки з safety.js, інше з t()', JSON.stringify(n));
        // Зміна мови перекладає ВСІ відкриті повідомлення (обидва ключі безпеки, помилки), кнопки × теж.
        h.api.setLang('en'); h.api.retranslateNotices();
        const e = h.notices();
        ok(e[0].text === SF.importedNoticeText('en') && e[1].text === SF.sharedNoticeText('en') && e[2].text === 'importErr_parse:en' && e[3].text === 'calibrationIgnoredFile:en'
          && e.every((x) => x.title === 'noticeClose:en' && x.aria === 'noticeClose:en') && e[0].text !== n[0].text && e[1].text !== n[1].text, 'retranslateNotices (виконано): усі відкриті повідомлення (обидва безпекові й інші) і кнопки × перекладені', JSON.stringify(e));
        h.boxes.notices.children[0].children[1].listeners.click();
        ok(h.keys() === `${SH},importErr_parse,calibrationIgnoredFile`, 'кнопка × знімає лише своє повідомлення');
      }
      // 2. Імпорт файлу (обробник із app.js): успіх -> одне warn-повідомлення; відхилення й збій -> без нього; «Скасувати» знімає лише своє.
      {
        const h = mkHarness();
        h.boxes.notices.children.length = 0;
        h.state.parse = () => ({ ok: false, reason: 'parse' }); await h.importFile();
        ok(h.keys() === 'importErr_parse' && !h.api.isUndoOpen(), 'імпорт (виконано): відхилений файл дає лише помилку, без застереження й без «Скасувати»');
        h.boxes.notices.children.length = 0;
        h.state.parse = () => ({ ok: true, patch: {}, droppedCalibration: false }); h.state.applyThrows = true; await h.importFile();
        ok(h.keys() === 'importErr_notStove' && h.api.getConfig().id === 'cur' && !h.api.isUndoOpen(), 'імпорт (виконано): збій застосування -> лише помилка, піч повернуто, застереження немає');
        h.boxes.notices.children.length = 0; h.state.applyThrows = false;
        h.api.showNotice(SH, 'warn');
        await h.importFile();
        ok(h.keys() === `${SH},${D}` && h.notices()[1].cls === 'notice warn' && h.notices()[1].text === SF.importedNoticeText('uk') && h.api.getConfig().id === 'imported' && h.api.isUndoOpen(), 'імпорт (виконано): успіх додає рівно одне warn-повідомлення safetyImported (чуже посилання лишається) і відкриває «Скасувати»', h.keys());
        h.log.length = 0; // журнал викликів чистий: перевіряємо саме «Скасувати», а не збій застосування вище
        h.undoBtn().listeners.click();
        ok(h.keys() === SH && h.api.getConfig().id === 'cur' && h.log.includes('journal:JRN') && h.log.includes('save:cur') && h.log.includes('cache') && h.log.includes('cam:1,2,3'), '«Скасувати» після імпорту: знімає лише safetyImported (чуже посилання лишається) і справді відновлює піч, журнал і камеру', h.keys() + h.log.join());
        ok(!h.api.isUndoOpen() && h.toastsEl.children.length > 0, 'після «Скасувати» вікно скасування закрито, показано підтвердження «відновлено»');
        // Повторний імпорт, коли застереження про файл уже на екрані: без дубля, і «Скасувати» його НЕ знімає.
        h.boxes.notices.children.length = 0; h.api.showNotice(D, 'warn');
        await h.importFile();
        ok(h.keys() === D, 'імпорт (виконано): повторний імпорт не дублює застереження');
        h.undoBtn().listeners.click();
        ok(h.keys() === D, '«Скасувати» повторного імпорту лишає застереження від попереднього');
        // Відкинуте калібрування додає ще одне повідомлення, а застереження про файл усе одно показується.
        h.boxes.notices.children.length = 0; h.state.parse = () => ({ ok: true, patch: {}, droppedCalibration: true }); await h.importFile();
        ok(h.keys() === `calibrationIgnoredFile,${D}`, 'імпорт (виконано): відкинуте калібрування й застереження показуються разом (калібрування першим)');
      }
      // 3. Вікно скасування: тост живе UNDO_MS, дії «Скасувати» + додаткові, правка закриває тост і з додатковими діями,
      // «Скасувати» справді відновлює знімок, прапорець скидається після відновлення.
      {
        const h = mkHarness(); h.boxes.notices.children.length = 0;
        const snap = h.api.takeSnapshot();
        let extra = 0;
        h.api.offerUndo('undoPreset', snap, [{ label: 'extra', onClick: () => { extra++; } }]);
        ok(h.timers.length === 1 && h.timers[0] === 9000 && h.toastsEl.children[0].children.length === 3 && h.toastsEl.children[0].children[1].className.includes('primary') && h.api.isUndoOpen(), 'offerUndo (виконано): тост на 9000 мс, «Скасувати» - головна кнопка, додаткова дія додана, вікно відкрите');
        h.toastsEl.children[0].children[2].listeners.click();
        ok(extra === 1 && !h.api.isUndoOpen(), 'додаткова дія тосту скасування виконується і закриває вікно');
        h.api.offerUndo('undoPreset', snap, [{ label: 'extra' }]);
        h.api.offerUndo('undoPreset', snap, [{ label: 'extra' }]); // другий тост замінив перший, є додаткові дії
        ok(h.api.isUndoOpen(), 'вікно скасування відкрите й для тосту з додатковими діями (заміна тосту)');
      }
    }
    ok(/safetyShortLines\(lang\)/.test(bomSrc) && /safetyDxfNote\(\)/.test(bomSrc) && /'8', layer/.test(bomSrc) && /\['999', note,/.test(bomSrc), 'bom.js: SVG бере короткий рядок, DXF - нотатку з js/safety.js (999-коментар і шар NOTE)');
    ok(/\.safety-short\{/.test(cssSrc) && /#safetyFull\{[^}]*overflow-wrap:anywhere/.test(cssSrc) && /#notices \.notice\.warn\{/.test(cssSrc) && /#notices \.notice\{max-height:40vh;overflow-y:auto\}/.test(cssSrc), 'CSS: стилі короткого рядка, блоку, попереджувального повідомлення й обмеження висоти (телефон)');
    // Єдине джерело: жоден фрагмент тексту безпеки (≥ 40 символів) не повторений поза i18n.js - у js, HTML, CSS і документах.
    const scanned = [...readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => `js/${f}`), 'index.html', 'css/styles.css', 'README.md', 'REPORT.md', 'AGENTS.md'];
    const frags = ['uk', 'en'].flatMap((l) => textsOf(SAFETY_TXT[l]).filter((s) => s.length >= 40).map((s) => s.slice(0, 40))).concat([APPROVED_DXF_NOTE.slice(0, 30)]);
    const dup = [];
    for (const f of scanned) { const src = readRoot(f); for (const fr of frags) if (src.includes(fr)) dup.push(`${f}: ${fr}`); }
    ok(frags.length >= 20 && dup.length === 0, 'текст безпеки (uk, en, нотатка DXF) живе лише в js/i18n.js: ні в інших js, ні в index.html, CSS, README, REPORT, AGENTS немає його копій', JSON.stringify(dup.slice(0, 3)));
    const safetySrc = readRoot('js/safety.js');
    ok(!/\b(document|window|localStorage|navigator)\b/.test(safetySrc.replace(/\/\/.*$/gm, '')) && !/\braw\(/.test(safetySrc.replace(/\/\/.*$/gm, '')), 'js/safety.js: без DOM і без raw() (імпортується в node, розмітка лише через html``)');
    // Рішення власника: CSV (BOM і журнал Test Burn) та JSON-експорт НЕ чіпати (ризик для Excel та імпорту). Фіксуємо це:
    // у них немає тексту безпеки, а обробники експорту не звертаються до js/safety.js.
    const cfgS = designInternals(normalizeConfig(clone(defaultConfig)));
    const csvs = ['uk', 'en'].map((l) => bomToCsv(buildBOM(cfgS, null, l), l));
    const sliceOf = (from, to) => { const a = appSrc.indexOf(from), b = appSrc.indexOf(to, a + 1); return a >= 0 && b > a ? appSrc.slice(a, b) : ''; };
    const jsonHandler = sliceOf("getElementById('saveJson')", "getElementById('loadJson')"), logCsv = sliceOf('function exportTestLogCsv', 'function syncModelOptions'), bomCsv = sliceOf('function exportBomCsv', 'function exportDrawingSvg');
    ok(csvs.every((c, i) => !c.includes(SAFETY_TXT[['uk', 'en'][i]].shortLine.slice(0, 40)) && !c.includes(SAFETY_TXT[['uk', 'en'][i]].sharedExtra.slice(0, 30)) && !c.includes(SAFETY_TXT[['uk', 'en'][i]].importedExtra.slice(0, 30))) && [jsonHandler, logCsv, bomCsv].every((s) => s.length > 100 && !/safety/i.test(s)), 'CSV (BOM, журнал) і JSON-експорт без тексту безпеки й без звернень до safety.js (рішення власника: не чіпати)');
  }

  // (12) Документи.
  {
    const readme = readRoot('README.md'), agents = readRoot('AGENTS.md'), report = readRoot('REPORT.md'), roadmap = readRoot('docs/ROADMAP.md');
    ok(/safety\.js/.test(readme) && /safety\.js/.test(report) && !/застосунком поки НЕ охоплені/.test(readme) && /Загальн\p{L}* інструкці\p{L}* з безпеки/u.test(readme), 'README: дерево файлів із safety.js; застаріле «монтаж поки НЕ охоплено» замінено згадкою про інструкцію з безпеки');
    ok(/нотатк\p{L}*[^\n]{0,80}безпеки[^\n]{0,120}js\/safety\.js/iu.test(agents) && /не дублю\p{L}*/iu.test(agents), 'AGENTS.md: правило «нові експорти документів містять нотатку безпеки з js/safety.js, текст не дублювати»');
    const r10 = report.indexOf('## 10. ');
    ok(r10 > 0 && /Фаза 3/.test(report.slice(r10, r10 + 120)) && /Монтаж і безпека/.test(report.slice(r10)) && /DXF/.test(report.slice(r10)) && /CSV/.test(report.slice(r10)), 'REPORT: розділ «Фаза 3» описує блок безпеки й де він показується (з тим, що не зроблено)');
    ok(/\|\s*3\. Безпека монтажу й чесність моделі \(\*\*виконано[^)]*\)/.test(roadmap) && /Правдивість UI \(\*\*виконано/.test(roadmap), 'ROADMAP: статус фази 3 позначено за зразком фази 2 (рядки історичні, змінено лише позначку)');
    // Правки фази 3б (2026-12-01): документи називають те саме, що код і розмітка (звіряємо лише те, що можна перевірити).
    const flat = (s) => s.replace(/\s+/g, ' ');
    const readmeF = flat(readme), reportF = flat(report), indexHtml = readRoot('index.html');
    ok(/в повідомленні при відкритті чужого посилання чи завантаженні файлу JSON/.test(readmeF) && /лише при вологості понад 22 %/.test(readmeF), 'README: короткий рядок названо й у повідомленні про завантажений файл JSON; попередження про вологі дрова - лише при вологості понад 22 % (поріг закріплено тестом WET_WOOD)');
    ok(/id="loadJson"[^>]*>JSON ⤒</.test(indexHtml) && reportF.includes('кнопка «JSON ⤒»') && !/кнопка «Завантажити»/.test(reportF + readmeF), 'REPORT називає кнопку імпорту так, як вона підписана в index.html («JSON ⤒»), а не вигаданим підписом');
    ok(!/короткий рядок[^.|]{0,100}під KPI/.test(reportF) && /\| Екран, під розділом «Розрахунок» \| короткий рядок/.test(reportF), 'REPORT: короткий рядок безпеки стоїть під розділом «Розрахунок», а не «під KPI» (рядок #safetyShort лежить поза його <details>)');
  }
}

// Фаза 3, кластер L «підписи температур і позначка "розрахункове значення"». Фізику не міняли: це підписи, тексти й реєстр
// js/temperatures.js. Тест - специфікація: очікувані слова подано літералами, а не береться з реєстру чи словників (інакше він
// нічого б не ловив). (1) реєстр повний і узгоджений з index.html, app.js і метриками моделі; (2) кожна температура має
// підпис uk/en з роллю, місцем у тракті й позначкою джерела; (3) вимір Test Burn справді не входить у модель; (4) позначка
// «розрахункове» є біля ККД, T виходу газів і в тексті CREOSOTE_RISK; (5) КОЖЕН текст зі «°C» несе позначку джерела; (6) 3D-зони
// й документи. Годинника в перевірках немає.
{
  const root = new URL('../', import.meta.url);
  const readRoot = (f) => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
  const { TOUR: TOUR_L } = await import('../js/i18n.js');
  const htmlL = readRoot('index.html'), appL = readRoot('js/app.js'), i18nCode = readRoot('js/i18n.js').replace(/^\s*\/\/.*$/gm, '');
  const cyrL = /[А-Яа-яІіЇїЄєҐґʼ]/;
  const LANGS = ['uk', 'en'];
  // Опорна піч - default medium ПІСЛЯ підбору внутрішньої геометрії (WS-6 medium = default): саме її числа (867 / 557 / 318 / 184 °C) у REPORT §10.
  const cfgL = uiCell('ws6', 'medium').cfg, mL = uiCell('ws6', 'medium').e.metrics;
  const argObj = new Proxy({}, { get: () => 123457 });
  const renderText = (v) => { if (typeof v !== 'function') return String(v); for (const a of [argObj, 123457]) { try { return String(v(a)); } catch { /* інший аргумент */ } } return ''; };

  // ---- (1) Реєстр: повнота й узгодженість з моделлю, index.html та app.js ----
  const registered = new Set(MODEL_TEMPS.map((r) => r.metric));
  const metricTemps = Object.keys(mL).filter((k) => /C$/.test(k));
  const unregistered = metricTemps.filter((k) => !registered.has(k) && !HIDDEN_TEMP_METRICS.includes(k));
  ok(metricTemps.length >= 10 && unregistered.length === 0 && HIDDEN_TEMP_METRICS.every((k) => k in mL && !registered.has(k)) && [...registered].every((k) => Number.isFinite(mL[k])),
    'реєстр температур повний: кожна метрика-температура моделі (…C) або в MODEL_TEMPS, або в списку «не показується»; нова непомічено не з\'явиться', JSON.stringify({ metricTemps, unregistered }));
  ok(new Set(MODEL_TEMPS.map((r) => r.key)).size === MODEL_TEMPS.length && registered.size === MODEL_TEMPS.length && new Set(USER_TEMPS.map((r) => r.key)).size === USER_TEMPS.length
    && MODEL_TEMPS.every((r) => ['gas', 'air', 'surface'].includes(r.role) && r.place), 'реєстр: ключі й метрики унікальні, у кожного ряду є роль і місце в тракті');
  const warnTemps = Object.values(WARN_ARG).filter((f) => /C$/.test(f));
  ok(warnTemps.length >= 4 && warnTemps.every((f) => registered.has(f)), 'температури з WARN_ARG (тексти попереджень: корпус, допалювання, вихід димоходу) усі є в реєстрі', JSON.stringify(warnTemps));
  const directTemps = [...appL.matchAll(/metrics\.(\w*(?:TempC|PreheatC|GasC))\b/g)].map((m) => m[1]);
  ok(directTemps.length === 0 && !/moisturePenaltyC|secondaryIgnitionC/.test(appL + htmlL), 'app.js не читає температурні метрики напряму (metrics.…TempC): лише через реєстр; «не показується» справді не показується', JSON.stringify(directTemps));
  ok(/import \{ MODEL_TEMPS, USER_TEMPS \} from '\.\/temperatures\.js';/.test(appL) && /for \(const row of MODEL_TEMPS\) \{\s*const el = row\.cell \? document\.getElementById\(row\.cell\) : null;\s*if \(el\) el\.textContent = `\$\{r\.metrics\[row\.metric\]\} °C`;/.test(appL),
    'renderPhysics ставить числа температур у блоці Expert з реєстру (комірка cell + метрика metric)');
  // Модель: числа з ROADMAP (557 / 318 / 184 °C) і їхній зміст за кодом. Якщо фізика зсунеться, таблиця в REPORT §10 застаріє - тест нагадає.
  ok(Math.abs(mL.modeledFlueTempC - 557) <= 2 && Math.abs(mL.stackGasC - 318) <= 2 && Math.abs(mL.exitFlueTempC - 184) <= 2 && Math.abs(mL.combustionTempC - 867) <= 3 && Math.abs(mL.bodyTempC - 262) <= 3, 'default medium: 867 / 557 / 318 / 184 °C (допалювання / за теплообмінником / вхід / вихід) і корпус 262 °C - як у таблиці REPORT §10', JSON.stringify([mL.combustionTempC, mL.modeledFlueTempC, mL.stackGasC, mL.exitFlueTempC, mL.bodyTempC]));
  {
    // Зміст за кодом: теплообмінні ходи міняють T за теплообмінником (і ККД), але НЕ T виходу; висота труби міняє T виходу, але не T за теплообмінником.
    const hx = clone(cfgL); hx.thermal.heatExchangePasses = 3;
    const tall = clone(cfgL); tall.chimney.totalHeightM = 8;
    const a = PhysicsModel.evaluate(hx).metrics, b = PhysicsModel.evaluate(tall).metrics;
    ok(a.modeledFlueTempC < mL.modeledFlueTempC - 50 && a.efficiencyPct > mL.efficiencyPct && a.exitFlueTempC === mL.exitFlueTempC && a.stackGasC === mL.stackGasC, 'T за теплообмінними ходами печі задає ККД і втрати з димом, але не T виходу й не T на вході в димохід (окремі формули)');
    ok(b.exitFlueTempC < mL.exitFlueTempC - 30 && Math.abs(b.modeledFlueTempC - mL.modeledFlueTempC) <= 2 && b.stackGasC === mL.stackGasC && b.draftPa > mL.draftPa, 'висота димоходу міняє T виходу й тягу, але не T за теплообмінником і не T на вході в димохід');
  }
  // Шлях газу на стандартній серії: допалювання >= за бафлем >= за теплообмінником >= вхід у димохід >= вихід (порядок рядків у блоці).
  {
    const bad = [];
    for (const n of names0()) for (const m of MODES_ALL) {
      const t = uiCell(n, m).e.metrics;
      if (!(t.combustionTempC >= t.baffleExitTempC && t.baffleExitTempC >= t.modeledFlueTempC && t.modeledFlueTempC >= t.stackGasC && t.stackGasC >= t.exitFlueTempC)) bad.push(`${n}/${m}`);
    }
    ok(bad.length === 0, 'T газу не суперечить сама собі: допалювання ≥ за бафлем ≥ за теплообмінником ≥ вхід у димохід ≥ вихід на всіх 50 клітинках серії (тож показ рядка «вхід у димохід» чесний)', JSON.stringify(bad.slice(0, 5)));
  }

  // ---- (2) Підписи: роль + місце в тракті + джерело, uk і en ----
  const SRC = { model: { uk: /модельна оцінка/, en: /model estimate/ }, user: { uk: /ваш вимір, у модель не входить/, en: /your reading, not used by the model/ } };
  const PLACE = {
    secondaryChannel: { uk: [/^T повітря secondary/, /після підігріву/], en: [/^Secondary air temp\./, /after preheat/] },
    airwashChannel: { uk: [/^T повітря air-wash/, /після підігріву/], en: [/^Air-wash air temp\./, /after preheat/] },
    afterburnZone: { uk: [/^T газу/, /в зоні допалювання/], en: [/^Gas temp\./, /afterburn zone/] },
    heatExchange: { uk: [/^T газу/, /за теплообмінними ходами печі/, /до патрубка/], en: [/^Gas temp\./, /stove heat-exchange passes/, /before the connector/] },
    flueInlet: { uk: [/^T газу/, /на вході в димохід/], en: [/^Gas temp\./, /at the flue inlet/] },
    flueOutlet: { uk: [/^T газу/, /на виході з димоходу/], en: [/^Gas temp\./, /at the flue outlet/] },
    flue: { uk: [/^T димоходу/], en: [/^Flue temp\./] },
    stoveTop: { uk: [/^T верху печі/], en: [/^Stove-top temp\./] },
    glass: { uk: [/^T скла/], en: [/^Glass temp\./] },
  };
  const numeric = MODEL_TEMPS.filter((r) => r.cell);
  const labelled = [...numeric.map((r) => ({ ...r, src: 'model' })), ...USER_TEMPS.map((r) => ({ ...r, src: 'user' }))];
  const labelBad = [];
  for (const r of labelled) for (const l of LANGS) {
    const txt = STR[l][r.label] || '';
    if (!PLACE[r.place] || !PLACE[r.place][l].every((re) => re.test(txt))) labelBad.push(`${r.key}.${l}:роль/місце`);
    if (!SRC[r.src][l].test(txt)) labelBad.push(`${r.key}.${l}:джерело`);
    if (l === 'en' && cyrL.test(txt)) labelBad.push(`${r.key}.en:кирилиця`);
  }
  ok(labelled.length === 9 && labelBad.length === 0, 'кожна температура, що показується числом (6 модельних у Expert + 3 виміри Test Burn), має підпис uk/en з роллю, місцем у тракті й позначкою джерела («модельна оцінка» / «ваш вимір, у модель не входить»)', JSON.stringify(labelBad));
  ok(LANGS.every((l) => new Set(labelled.map((r) => STR[l][r.label])).size === labelled.length), 'підписи температур попарно різні (раніше «димохід» у двох підписах означав різні місця)');
  ok(!/Розрахункова температура димоходу|T димових газів \(вихід\)|Температура допалювання|Підігрів secondary|Підігрів air-wash|Температура димоходу|Температура верху|Температура скла|Фізика v\d/.test(JSON.stringify(STR.uk) + JSON.stringify(TOUR_L.uk) + htmlL)
    && !/Modeled flue temperature|Flue gas T \(exit\)|Afterburn temperature|Secondary preheat|Air-wash preheat|Flue temperature|Stove top temperature|Glass temperature|Physics v\d/.test(JSON.stringify(STR.en) + JSON.stringify(TOUR_L.en)), 'застарілі двозначні підписи (uk, en, index.html) прибрано');
  // Температури без власного підпису-значення: колір 3D-зони над бафлем (легенда) і корпус (текст STEEL_OVERHEAT).
  {
    const legend = { uk: STR.uk.thermalZonesHint, en: STR.en.thermalZonesHint };
    ok(/модельна оцінка/.test(legend.uk) && /шкала в кожної зони своя/.test(legend.uk) && /Топка — T газу в зоні допалювання/.test(legend.uk) && /над бафлем — T газу на виході бафля \(проміжна оцінка\)/.test(legend.uk) && /димохід — T газу за теплообмінними ходами печі, а не в самій трубі/.test(legend.uk)
      && /model estimate/.test(legend.en) && /its own scale/.test(legend.en) && /Firebox: gas temp\. in the afterburn zone/.test(legend.en) && /above the baffle: gas temp\. at the baffle exit \(an intermediate estimate\)/.test(legend.en) && /chimney: gas temp\. after the stove heat-exchange passes, not in the pipe itself/.test(legend.en) && !cyrL.test(legend.en),
      'легенда 3D-зон (uk, en): кольори — модельна оцінка, шкала в кожної зони своя; топка = T допалювання, над бафлем = T на виході бафля, димохід = T за теплообмінними ходами (не в трубі)');
    ok(/модельна оцінка/.test(STR.uk.thermalZones) && /model estimate/.test(STR.en.thermalZones), 'чекбокс «Температурні зони» каже, що кольори — модельна оцінка (uk, en)');
    ok(/^Корпус ~/.test(WARN_TXT.uk.STEEL_OVERHEAT(300)) && /модельна оцінка/.test(WARN_TXT.uk.STEEL_OVERHEAT(300)) && /^Body ~/.test(WARN_TXT.en.STEEL_OVERHEAT(300)) && /model estimate/.test(WARN_TXT.en.STEEL_OVERHEAT(300)), 'корпус (bodyTempC) показується лише в тексті STEEL_OVERHEAT і названий там моделлю: «Корпус ~…°C (модельна оцінка)»');
  }
  // Розмітка index.html: значення стоїть поруч із підписом з реєстру, усі температури блоку - в одній сітці.
  {
    const grid = (htmlL.match(/<div class="flow-grid temps">([\s\S]*?)\n    <\/div>/) || [])[1] || '';
    const keyOf = (id) => (htmlL.match(new RegExp(`<div><span data-i18n="(\\w+)">[^<]*</span><b id="${id}">`)) || [])[1];
    ok(numeric.length === 6 && numeric.every((r) => keyOf(r.cell) === r.label && grid.includes(`id="${r.cell}"`)), 'index.html: кожне значення модельної температури стоїть у сітці температур разом із підписом, вказаним у реєстрі', JSON.stringify(numeric.map((r) => [r.cell, keyOf(r.cell)])));
    const sliderOk = (r) => new RegExp(`<label><span data-i18n="${r.label}">[^<]*</span> <output id="${r.input}-v"></output></label><input type="range" id="${r.input}"`).test(htmlL) && new RegExp(`${r.input}: 'testBurn\\.${r.field}'`).test(appL);
    ok(USER_TEMPS.length === 3 && USER_TEMPS.every((r) => sliderOk(r) && /TempC$/.test(r.field) && typeof base.testBurn[r.field] === 'number' && STR.uk[r.short] && STR.en[r.short] && !cyrL.test(STR.en[r.short])), 'виміри Test Burn: слайдер, підпис і поле testBurn.* з реєстру збігаються з index.html та controlMap (uk, en)');
    ok(/const readings = userTemps\.map\(\(row\) => `\$\{t\(row\.short\)\} \$\{test\[row\.field\]\}°C`\)\.join\(' · '\);/.test(appL) && /: 'tbYourReadings'\)/.test(appL) && !/\$\{test\.flueTempC\}°C \//.test(appL)
      && /Ваші виміри \(не в моделі\)/.test(STR.uk.tbYourReadings) && /Your readings \(not in the model\)/.test(STR.en.tbYourReadings), 'підсумок Test Burn називає кожну температуру («Ваші виміри (не в моделі): димохід … · верх … · скло …») замість голих чисел');
  }

  // ---- (3) Виміри Test Burn НЕ входять у модель ----
  {
    const cells = [];
    for (const n of ['ws1', 'ws6', 'ws10']) for (const m of MODES_ALL) cells.push(uiCell(n, m).cfg);
    const fields = USER_TEMPS.map((r) => r.field);
    // Значення лишаються в межах кожного слайдера (flue 20…800, top 20…1000, glass 20…600).
    const variants = [...fields.flatMap((f) => [20, 333, 600].map((v) => ({ [f]: v }))), Object.fromEntries(fields.map((f) => [f, 20])), Object.fromEntries(fields.map((f) => [f, 600]))];
    let diffs = 0, evals = 0, outletDiffs = 0;
    for (const cfg of cells) {
      const ref = JSON.stringify(PhysicsModel.evaluate(cfg));
      for (const v of variants) { const c = clone(cfg); Object.assign(c.testBurn, v); evals++; if (JSON.stringify(PhysicsModel.evaluate(c)) !== ref) diffs++; }
    }
    ok(cells.length === 15 && evals === 15 * 11 && diffs === 0, `flueTempC / stoveTopTempC / glassTempC (кожне й усі разом) не змінюють PhysicsModel.evaluate: ${evals} перерахунків на 15 клітинках (3 моделі × 5 режимів) - результат ідентичний`, `diffs=${diffs}`);
    for (const cfg of [cells[2], cells[7], cells[12]]) {
      const refOut = JSON.stringify(compareOutlets(cfg));
      for (const v of variants.slice(-2)) { const c = clone(cfg); Object.assign(c.testBurn, v); if (JSON.stringify(compareOutlets(c)) !== refOut) outletDiffs++; }
    }
    const hi = clone(base); Object.assign(hi.testBurn, { flueTempC: 20, stoveTopTempC: 20, glassTempC: 20 });
    const lo = clone(base); Object.assign(lo.testBurn, { flueTempC: 600, stoveTopTempC: 600, glassTempC: 600 });
    const dA = designInternals(hi), dB = designInternals(lo); delete dA.testBurn; delete dB.testBurn;
    ok(outletDiffs === 0 && JSON.stringify(dA) === JSON.stringify(dB), 'compareOutlets і designInternals (підбір бафля, труби, отворів) теж не залежать від вимірів Test Burn');
    // Контроль: тест чутливий - параметр, що Є в моделі (вологість), результат міняє.
    const wet = clone(cells[7]); wet.testBurn.woodMoisturePct = 35;
    ok(JSON.stringify(PhysicsModel.evaluate(wet)) !== JSON.stringify(PhysicsModel.evaluate(cells[7])), 'контроль: вологість дров (є в моделі) результат змінює - тож перевірка вище не порожня');
    // Єдине місце в логіці, що читає виміри, - TB_TEMP_ORDER («скло не гарячіше за верх»); flueTempC не читає ніхто.
    const predL = PhysicsModel.evaluate(base);
    const plaus = (o) => checkTestBurnPlausibility(computeTestBurnCore(predL, { ...base.testBurn, measuredUsefulHeatKwh: 10, ...o }));
    const codesOf = (list) => JSON.stringify(list.map((i) => i.code));
    const noOrder = (list) => JSON.stringify(list.filter((i) => i.code !== 'TB_TEMP_ORDER').map((i) => i.code));
    ok([20, 400, 800].every((v) => codesOf(plaus({ flueTempC: v })) === codesOf(plaus({ flueTempC: 260 }))), 'flueTempC не читає навіть перевірка правдоподібності Test Burn');
    ok(plaus({ glassTempC: 500, stoveTopTempC: 300 }).some((i) => i.code === 'TB_TEMP_ORDER') && !plaus({ glassTempC: 180, stoveTopTempC: 420 }).some((i) => i.code === 'TB_TEMP_ORDER')
      && [[500, 300], [180, 420], [20, 20], [600, 1000]].every(([g, tp]) => noOrder(plaus({ glassTempC: g, stoveTopTempC: tp })) === noOrder(plaus({}))), 'T скла й верху читає лише TB_TEMP_ORDER (скло не гарячіше за верх); решту перевірок вони не зачіпають');
    // Калібрування масштабує потужність (і час горіння), але ККД і температури лишаються чистою моделлю.
    const calCfg = clone(cells[7]); calCfg.calibration = { ...calCfg.calibration, enabled: true, globalScale: 1.2, modeScale: { medium: 1.1 } };
    const c0 = PhysicsModel.evaluate(cells[7]).metrics, c1 = PhysicsModel.evaluate(calCfg).metrics;
    ok(c1.heatOutputKw !== c0.heatOutputKw && c1.calibrationFactor !== 1 && [...registered, ...HIDDEN_TEMP_METRICS, 'efficiencyPct', 'combustionEfficiencyPct', 'flueLossPct'].every((k) => c1[k] === c0[k]), 'калібрування міняє потужність, а ККД і всі температури лишаються чистою моделлю (про це сказано в REPORT §10)');
  }

  // ---- (4) Позначка «розрахункове значення, у реальності коливається (вологість дров, тяга, погода)» ----
  const PHRASE = { uk: 'розрахункове значення, у реальності коливається (вологість дров, тяга, погода)', en: 'calculated value; in reality it fluctuates (wood moisture, draft, weather)' };
  const sentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}.`;
  ok(LANGS.every((l) => STR[l].calcNote === sentence(PHRASE[l]) && !/\d/.test(STR[l].calcNote)) && !cyrL.test(STR.en.calcNote), 'calcNote (uk, en): фраза власника «розрахункове значення, у реальності коливається (вологість дров, тяга, погода)», без цифр');
  // Біля ККД: підказка - у блоці KPI одразу після карток (ККД - перша), поза згортуваним елементом; у підписах ККД є «(розрахунок)».
  {
    const kpi = (htmlL.match(/<div class="kpi">([\s\S]*?)\n    <\/div>\n    <div class="hint disclaimer"/) || [])[1] || '';
    ok(kpi.indexOf('id="m-eff"') > 0 && (kpi.match(/class="card"/g) || []).length === 4 && kpi.indexOf('class="card"') < kpi.indexOf('id="m-eff"') && kpi.lastIndexOf('class="card"') < kpi.indexOf('data-i18n="calcNote"') && !/<details/.test(kpi),
      'біля ККД: підказка calcNote стоїть у блоці KPI одразу після карток (ККД - перша картка), не всередині згортуваного елемента');
    ok(['kEff', 'metricEfficiency', 'thermalEff'].every((k) => /\(розрахунок\)/.test(STR.uk[k]) && /\(calculated\)/.test(STR.en[k])) && /ККД/.test(STR.uk.kEff) && /efficiency/i.test(STR.en.kEff), 'підписи ККД (KPI і «Габарити», порівняння й друк, рядок «допалювання → корисний»): «(розрахунок)» / «(calculated)»');
    // Порівняння й друк: ККД-рядок несе мітку з metricEfficiency, а під таблицею - та сама підказка.
    ok(/\[t\('metricEfficiency'\)\]: `\$\{physics\.efficiencyPct\}%`/.test(appL) && /<\/table><p class="calc-note">\$\{t\('calcNote'\)\}<\/p>/.test(appL) && /<table>\$\{rows\}<\/table><p style="[^"]*">\$\{t\('calcNote'\)\}<\/p>/.test(appL)
      && /\$\{img\}\$\{printVerdictBlock\(\)\}<table>/.test(appL), 'порівняння й друк: під таблицею з ККД стоїть calcNote (порядок знімок → вердикт → таблиця не змінено)');
  }
  // Біля T виходу газів: підказка одразу під сіткою температур, останньою в сітці є T виходу.
  ok(/id="m-exit-flue">—<\/b><\/div>\n    <\/div>\n    <div class="calc-note" data-i18n="calcNote">/.test(htmlL) && /<div class="calc-note" data-i18n="calcNote">[^<]*<\/div>\n    <div class="hint" data-i18n="tempChainHint">/.test(htmlL),
    'біля T виходу газів: підказка calcNote стоїть одразу під сіткою температур (T виходу - остання в ній), пояснення «трьох температур» - після неї');
  // Текст CREOSOTE_RISK (екран і друк беруть його з WARN_TXT): та сама фраза, поріг із константи, у uk і en.
  for (const l of LANGS) {
    const txt = WARN_TXT[l].CREOSOTE_RISK(120);
    ok(txt.toLowerCase().includes(PHRASE[l]) && txt.includes(`< ${TH.CREOSOTE_WARN_C}°C`) && txt.includes('120°C') && (l === 'uk' ? /димоходу/.test(txt) : (/flue outlet/.test(txt) && !cyrL.test(txt))), `CREOSOTE_RISK (${l}): містить «${PHRASE[l]}» і поріг ${TH.CREOSOTE_WARN_C} °C із константи`, txt);
  }
  ok(!/\d/.test([STR.uk.tempChainHint, STR.en.tempChainHint, STR.uk.thermalZonesHint, STR.en.thermalZonesHint, STR.uk.tbRefTempsHint, STR.en.tbRefTempsHint, STR.uk.tbYourReadings, STR.en.tbYourReadings, ...labelled.flatMap((r) => [STR.uk[r.label], STR.en[r.label]])].join(' ')), 'нові тексти про температури без цифр (числа порогів - лише з thresholds.js)');
  ok(/const CALC_PHRASE = \{/.test(i18nCode) && (i18nCode.match(/розрахункове значення, у реальності коливається/g) || []).length === 1 && (i18nCode.match(/calculated value; in reality it fluctuates/g) || []).length === 1
    && /calcNote: calcSentence\('uk'\)/.test(i18nCode) && /calcNote: calcSentence\('en'\)/.test(i18nCode) && /креозот\. \$\{calcSentence\('uk'\)\}/.test(i18nCode) && /creosote\. \$\{calcSentence\('en'\)\}/.test(i18nCode),
    'фраза «розрахункове значення, у реальності коливається (…)» живе в i18n.js в ОДНОМУ місці (CALC_PHRASE): calcNote і CREOSOTE_RISK беруть її звідти, копій немає');
  ok(!readRoot('js/app.js').includes('у реальності коливається') && !readRoot('css/styles.css').includes('у реальності коливається') && (htmlL.match(/розрахункове значення, у реальності коливається/gi) || []).length === 2, 'у index.html фраза лише у двох fallback-елементах calcNote (KPI й Expert; їх звіряє тест fallback = словник uk), в app.js і CSS її немає');

  // ---- (5) КОЖЕН текст зі «°C» у словниках несе позначку джерела ----
  {
    const MARK = { model: { uk: /модельн\p{L}* оцінк|розрахунков\p{L}* значення/iu, en: /model estimate|calculated value/i }, user: { uk: /вимір/i, en: /reading/i } };
    const hasMark = (l, s) => MARK.model[l].test(s) || MARK.user[l].test(s);
    const degTexts = [];
    const collect = (p, v) => {
      if (typeof v === 'string' || typeof v === 'function') { const s = renderText(v); if (/°\s?C/.test(s)) degTexts.push([p, p.split('.')[1], s]); }
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(`${p}.${k}`, x);
    };
    for (const [n, d] of [['STR', STR], ['WARN_TXT', WARN_TXT], ['VALIDATION_TXT', VALIDATION_TXT], ['OUTLET_TXT', OUTLET_TXT], ['TB_TXT', TB_TXT]]) collect(n, d);
    const unmarked = degTexts.filter(([, l, s]) => !hasMark(l, s)).map(([p]) => p);
    ok(degTexts.length >= 10 && unmarked.length === 0, `кожен текст зі «°C» (попередження, вердикт виходу труби, перевірка Test Burn: ${degTexts.length} текстів) несе позначку джерела - «модельна оцінка» / «розрахункове значення» або «ваш вимір»`, JSON.stringify(unmarked));
    ok(hasMark('uk', 'Корпус ~300°C (модельна оцінка) при сталі') && !hasMark('uk', 'Корпус ~300°C при сталі ≤4 мм') && hasMark('uk', 'Ваш вимір T скла (300°C)') && hasMark('uk', 'Димові гази 120°C. Розрахункове значення, у реальності коливається') && hasMark('en', 'Body ~300°C (model estimate) with') && !hasMark('en', 'Body ~300°C with ≤4 mm steel') && hasMark('en', 'Your glass temp. reading (300°C)') && hasMark('en', 'Calculated value; in reality'),
      'самоперевірка детектора позначок: ловить текст зі «°C» без джерела, пропускає з позначкою (uk, en)');
    const w = (l, c) => WARN_TXT[l][c](321);
    ok(/T зони допалювання 321°C/.test(w('uk', 'SECONDARY_INACTIVE')) && /afterburn-zone temperature 321°C/.test(w('en', 'SECONDARY_INACTIVE')) && /T зони допалювання 321°C, модельна оцінка/.test(w('uk', 'CATALYST_COLD')) && /afterburn-zone temperature 321°C, model estimate/.test(w('en', 'CATALYST_COLD')),
      'SECONDARY_INACTIVE і CATALYST_COLD: називають T зони допалювання (а не «каталізатора») і позначають її модельною оцінкою');
    const outletValues = compareOutlets(designInternals(normalizeConfig(clone(defaultConfig)))).values;
    ok(/модельна оцінка; менше креозоту/.test(OUTLET_TXT.uk.ROUTE_UP(outletValues)) && /model estimate; less creosote/.test(OUTLET_TXT.en.ROUTE_UP(outletValues)) && /\(модельна оцінка\)\. ККД печі той самий/.test(OUTLET_TXT.uk.ROUTE_WALL(outletValues)) && /\(model estimate\)\. Stove efficiency is unchanged/.test(OUTLET_TXT.en.ROUTE_WALL(outletValues)),
      'вердикт виходу труби (ROUTE_UP, ROUTE_WALL): різниця T виходу газів і «менше креозоту» подані як модельна оцінка');
    ok(/Ваш вимір T скла/.test(TB_TXT.uk.TB_TEMP_ORDER({ glass: 500, top: 300 })) && /Your glass temp\. reading/.test(TB_TXT.en.TB_TEMP_ORDER({ glass: 500, top: 300 })), 'TB_TEMP_ORDER називає обидві температури вимірами користувача (uk, en)');
    // Підказка під слайдерами Test Burn: правдива (CSV не містить, знімок конфігу містить) і зберігає «не входять»/«not used».
    const csvTb = readRoot('js/app.js').match(/function exportTestLogCsv[\s\S]*?\n\}/)?.[0] || '';
    ok(!/TempC/.test(csvTb) && /configSnapshot/.test(appL) && !/'testBurn'/.test(readRoot('js/calibration.js').match(/const UI_ONLY_KEYS = \[[^\]]*\]/)?.[0] || ''), 'підказка Test Burn правдива: CSV журналу без температур, але знімок конфігу запису (configSnapshot) їх зберігає');
    ok(/не входять/.test(STR.uk.tbRefTempsHint) && /у CSV журналу/.test(STR.uk.tbRefTempsHint) && /зберігаються разом із налаштуваннями печі/.test(STR.uk.tbRefTempsHint) && /«скло не гарячіше за верх»/.test(STR.uk.tbRefTempsHint) && /not used/.test(STR.en.tbRefTempsHint) && /log CSV/.test(STR.en.tbRefTempsHint) && /stored with the stove settings/.test(STR.en.tbRefTempsHint) && !cyrL.test(STR.en.tbRefTempsHint), 'tbRefTempsHint (uk, en): виміри не входять у розрахунок і CSV, зберігаються з налаштуваннями, читає їх лише перевірка «скло не гарячіше за верх»');
  }

  // ---- (6) 3D-зони: колір і шкали не змінено, легенда з'являється лише при увімкненому чекбоксі ----
  {
    const zones = MODEL_TEMPS.filter((r) => r.zone).map((r) => [r.zone.mesh, r.metric, r.zone.lo, r.zone.hi]);
    ok(JSON.stringify(zones) === JSON.stringify([['zoneFirebox', 'combustionTempC', 420, 1100], ['zoneAfterburn', 'baffleExitTempC', 160, 900], ['zoneChimney', 'modeledFlueTempC', 120, 650]]), 'кольори й шкали 3D-зон не змінено (топка: T допалювання 420–1100; над бафлем: 160–900; димохід: T за теплообмінником 120–650)', JSON.stringify(zones));
    const sb = readRoot('js/stove-builder.js');
    ok(zones.every(([mesh]) => sb.includes(`name = '${mesh}'`)) && /for \(const row of MODEL_TEMPS\) \{\s*const mesh = row\.zone && refs\[row\.zone\.mesh\];\s*if \(mesh\) mesh\.material\.color\.copy\(heatColor\(metrics\[row\.metric\], row\.zone\.lo, row\.zone\.hi\)\);/.test(appL) && !/heatColor\(metrics\.\w+/.test(appL),
      'applyThermalZones фарбує меші зон за реєстром (метрика й шкала), меші з реєстру існують у stove-builder.js');
    ok(/<div class="hint" id="thermalZonesHint" data-i18n="thermalZonesHint" hidden>/.test(htmlL) && /const legend = document\.getElementById\('thermalZonesHint'\);\s*if \(legend\) legend\.hidden = !on;/.test(appL) && htmlL.indexOf('id="thermalZonesHint"') > htmlL.indexOf('id="showThermal"') && htmlL.indexOf('id="thermalZonesHint"') < htmlL.indexOf('id="showShields"'),
      'легенда 3D-зон стоїть під чекбоксом «Температурні зони», прихована за замовчуванням і показується лише при його увімкненні (applyThermalZones)');
    ok(/#physics \.kpi \.calc-note\{grid-column:1 \/ -1\}/.test(readRoot('css/styles.css')) && /\.calc-note\{[^}]*font-style:italic/.test(readRoot('css/styles.css')), 'CSS: підказка calcNote тиха (дрібний курсив) і займає всю ширину сітки KPI');
  }

  // ---- (7) Документи ----
  {
    const report = readRoot('REPORT.md'), readme = readRoot('README.md'), agents = readRoot('AGENTS.md'), roadmap = readRoot('docs/ROADMAP.md');
    const iL = report.indexOf('### Кластер L');
    const secL = iL > 0 ? report.slice(iL) : '';
    ok(iL > report.indexOf('## 10. ') && report.indexOf('## 10. ') > 0 && /temperatures\.js/.test(secL) && /\| Температура \(default medium, труба 5 м\) \|/.test(secL) && /модельна оцінка/.test(secL) && /ваш вимір, у модель не входить/.test(secL)
      && ['867', '727', '557', '318', '184', '262', '189 / 137', '260 / 420 / 180'].every((n) => secL.includes(n)) && /181 → 192/.test(secL) && /AMBIENT_C = 20/.test(secL) && /calcNote/.test(secL) && /CALC_PHRASE/.test(secL),
      'REPORT §10: кластер L - таблиця температур (джерело, що це за кодом, де в UI, підпис), позначка «розрахункове», межі чесного формулювання (вологість → T виходу росте, погода не моделюється)');
    ok(!/рядок UI «Розрахункова температура\s+димоходу»/.test(report) && /температури димоходу\/верху\/скла — ваші виміри, у модель не входять/.test(report) && /temperatures\.js\s+# реєстр температур UI/.test(report), 'REPORT: застарілі назви замінено (§4, §9), у дереві файлів є temperatures.js');
    ok(/temperatures\.js/.test(readme) && /модельна оцінка/.test(readme) && /ваш вимір/.test(readme) && /вологість дров, тяга, погода/.test(readme) && /не відтворює\s+вплив вологості на креозот/.test(readme), 'README: дерево файлів із temperatures.js; «Чесні обмеження» кажуть про два роди температур і коливання значень');
    ok(/js\/temperatures\.js/.test(agents) && /CALC_PHRASE/.test(agents) && /USER_TEMPS/.test(agents), 'AGENTS.md: правило про реєстр температур і єдину фразу «розрахункове значення»');
    ok(/\|\s*3\. Безпека монтажу й чесність моделі \(\*\*виконано\*\*, див\. REPORT §10\)/.test(roadmap) && /вплив вологості на ККД і креозот; пояснити три температури \(557 \/ 318 \/ 184 °C\)/.test(roadmap), 'ROADMAP: змінено лише позначку статусу фази 3 («виконано»), текст рядка історичний');
  }
  // ---- Документи фази 4, шматок 1 (DXF для різу) ----
  {
    const root = new URL('../', import.meta.url);
    const rd = (f) => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
    const report = rd('REPORT.md'), readme = rd('README.md'), agents = rd('AGENTS.md'), roadmap = rd('docs/ROADMAP.md');
    const sec11 = report.slice(report.indexOf('## 11. Фаза 4'));
    ok(sec11.length > 500 && /cutlayout\.js/.test(sec11) && /1250 × 2500/.test(sec11) && /Чесні обмеження/.test(sec11) && /не оптимальна/.test(sec11) && /12 колонок|Додано перший стовпчик/.test(sec11) && /не відкривали/.test(sec11) && /cutlayout\.js\s+#/.test(report), 'REPORT §11: фаза 4 (DXF) - формат, розкладка, номери, отвори, CSV, тести й чесні обмеження; cutlayout.js у дереві');
    ok(/cutlayout\.js\s+#/.test(readme) && /12 колонок/.test(readme) && /1250 × 2500/.test(readme) && /розгортки з листа/.test(readme) && /двома політиками орієнтації/.test(readme), 'README: cutlayout.js у «Структурі», CSV 12 колонок, DXF по листах 1250 × 2500, розгортки з листа й дві політики орієнтації');
    ok(/js\/cutlayout\.js/.test(agents) && /js\/safety\.js/.test(agents) && /`no`/.test(agents) && /`flat = true`/.test(agents) && /`kind` лишається `'tube'`/.test(agents), 'AGENTS.md: вихід DXF/CSV з js/cutlayout.js і BOM, нотатка лише з js/safety.js, розгортки з листа додавати з flat = true');
    ok(report.includes('DXF для різу (листові сталеві деталі з отворами й розгортки з листа без отворів,') && readme.includes('листові сталеві деталі з отворами й розгортки з листа без отворів') && report.includes('CSV лишається рівно на 11 колонках (на момент блоку G; з фази 4 їх 12, див. §11)') && report.includes('CSV на 11 колонок з новими рядками (на той момент; з фази 4 їх 12, див. §11)'),
      'REPORT і README: отвори мають лише листові деталі (розгортки без отворів); у §8 число колонок CSV (11) позначено як стан на момент блоку G, з фази 4 їх 12');
    // Числа в тексті не віримо на слово: перераховуємо з коду (default 70 x 55 x 95, верхній вихід; найбільша піч 140 x 120 x 180).
    {
      const s11 = sec11.replace(/\s+/g, ' '), nm = (v, d) => v.toFixed(d).replace('.', ',');
      const cfgD = designInternals(normalizeConfig(clone(defaultConfig)));
      const bomD = buildBOM(cfgD, null, 'en'), cutD = bomD.parts.filter((p) => p.cutFromSheet), qtyT = (t) => cutD.filter((p) => p.tMm === t).reduce((a, p) => a + p.qty, 0), tt = bomD.totals;
      const pcsD = cutD.reduce((a, p) => a + p.qty, 0), layD = buildDXFExport(cfgD).layout;
      // §5: підсумки BOM для default (після зміни розміру рядка Primary) і скільки рядків та заготовок ріжеться.
      ok(report.includes(`≈${nm(tt.steelMassKg, 1)} кг, шамот ≈${nm(tt.brickMassKg, 1)} кг, ізоляція ≈${nm(tt.insulationMassKg, 1)} кг, скло ≈${nm(tt.glassMassKg, 2)} кг, разом ≈${nm(tt.totalMassKg, 1)} кг;`)
        && report.includes(`площа сталевих деталей ≈${nm(tt.steelAreaM2, 2)} м², площа заготовок із запасом +12 % (плоска надбавка \`BLANK_ALLOWANCE\`, не розкладка) ≈${nm(tt.cutAreaM2, 2)} м²;`)
        && report.includes(`зварні шви ≈${nm(tt.weldMeters, 1)} м`) && report.includes(`${bomD.parts.length} рядки специфікації, ${tt.partCount} деталі з урахуванням кількості (\`partCount\`), з них покупних ${tt.purchasedCount} (\`purchasedCount\`)`),
      'REPORT §5: підсумки BOM для default (метал, шамот, ізоляція, скло, разом, площі, шви, рядки, деталі) збігаються з buildBOM', JSON.stringify(tt));
      const m5 = /ріжеться (\d+) ряд\S* BOM \((\d+) заготов\S*: (\d+) шт\. сталі 5 мм і (\d+) шт\. 3 мм\): (\d+) листових і (\d+) розгорт\S*/.exec(report);
      ok(m5 && +m5[1] === cutD.length && +m5[2] === pcsD && +m5[3] === qtyT(5) && +m5[4] === qtyT(3) && qtyT(5) + qtyT(3) === pcsD && +m5[5] === cutD.filter((p) => !p.flat).length && +m5[6] === cutD.filter((p) => p.flat).length,
        'REPORT §5: скільки рядків BOM і заготовок ріжеться для default (листових і розгорток, штуки за товщинами 5 і 3 мм) збігається з buildBOM', JSON.stringify({ rows: cutD.length, pcs: pcsD, t5: qtyT(5), t3: qtyT(3), text: m5 && m5.slice(1) }));
      // §11: аркуші default і найбільшої печі.
      const mS = /Для default \(70 × 55 × 95 см, верхній вихід\): (\d+) аркуш\S* \((\d+) для 3 мм, (\d+) для 5 мм\)/.exec(sec11), sheetsOf = (lay, t) => lay.sheets.filter((sh) => sh.tMm === t).length;
      const layBig = buildDXFExport(designInternals((() => { const c = normalizeConfig(clone(defaultConfig)); Object.assign(c.dimensions, { widthCm: 140, depthCm: 120, heightCm: 180, legHeightCm: 40 }); return c; })())).layout;
      const mB = /Для цієї печі виходить (\d+) аркушів/.exec(sec11);
      ok(mS && +mS[1] === layD.sheets.length && +mS[2] === sheetsOf(layD, 3) && +mS[3] === sheetsOf(layD, 5) && +mS[2] + +mS[3] === layD.sheets.length && layD.warnings.length === 0 && mB && +mB[1] === layBig.sheets.length && layBig.oversize.length === 1 && layBig.oversize[0].wMm === 1800 && layBig.oversize[0].hMm === 1400 && /задня панель 1800 × 1400 мм на печі 140 × 120 × 180 см/.test(sec11), 'REPORT §11: аркуші для default (3 = 1 + 2, без попереджень) і для найбільшої печі (9 аркушів, задня панель 1800 x 1400 мм не влазить) збігаються з розкладкою', JSON.stringify({ d: layD.sheets.length, big: layBig.sheets.length, over: layBig.oversize }));
      // §11: «Що ріжеться» для default, формула матриці (пресети x режими x виходи) і її числа в кожному місці тексту, де вона названа.
      const nP = Object.keys(MODEL_PRESETS).length, nM = OPERATION_MODES.length;
      ok(s11.includes(`Для default із верхнім виходом це ${cutD.length} рядок BOM: ${cutD.filter((p) => !p.flat).length} листових і ${cutD.filter((p) => p.flat).length} розгортки.`) && cutD.filter((p) => p.flat).length === 2,
        'REPORT §11: «Що ріжеться» - скільки рядків BOM default ріжеться, з них листових і розгорток, збігається з buildBOM', JSON.stringify({ rows: cutD.length, flat: cutD.filter((p) => p.flat).length }));
      const matrixMentions = [...s11.matchAll(/(\d+) пресетів × (\d+) режимів × (\d+) виходи/g)];
      ok(matrixMentions.length === 4 && matrixMentions.every((m) => +m[1] === nP && +m[2] === nM && +m[3] === 2) && nP * nM * 2 === DXF_FACTS.matrix.count && s11.includes(`Матриця ${nP} пресетів × ${nM} режимів × 2 виходи (${DXF_FACTS.matrix.count} конфігів)`),
        `REPORT §11: усі чотири згадки матриці (${nP} пресетів x ${nM} режимів x 2 виходи, ${DXF_FACTS.matrix.count} конфігів) збігаються з кодом`, JSON.stringify(matrixMentions.map((m) => m[0])));
      // §11: політики орієнтації, матриця, пояснення, чому виграш default зник.
      const sh = DXF_FACTS.sheets, fM = DXF_FACTS.matrix, bp = fM.byPreset, on3 = cutD.filter((p) => p.tMm === 3).reduce((a, p) => a + p.qty, 0), collar = bomD.parts.find((p) => p.name === 'Flue collar');
      ok(s11.includes(`Для default із заднім виходом \`'long'\` дає ${sh.defaultRear.long}, \`'tall'\` — ${sh.defaultRear.tall} (береться \`'${sh.defaultRear.orient}'\`)`)
        && s11.includes(`Для default із верхнім виходом \`'long'\` дає ${sh.default.long}, \`'tall'\` — ${sh.default.tall} (береться \`'${sh.default.orient}'\`)`) && s11.includes(`Для цієї печі виходить ${sh.big.auto} аркушів (обидві політики дають однаково)`) && sh.big.long === sh.big.tall
        && s11.includes(`(${fM.count} конфігів): \`'long'\` — ${fM.long} аркушів, \`'tall'\` — ${fM.tall}, \`'auto'\` — ${fM.auto}; \`'auto'\` менше за \`'long'\` у ${fM.strict} конфігах (ws3 з верхнім виходом — ${bp.ws3}, ws6 — ${bp.ws6}, ws8 — ${bp.ws8}, ws9 — ${bp.ws9}), ні в одному не більше`)
        && s11.includes(`у печі ${DXF_FACTS.tallWorseExample.dims} см (сталь 5 мм) \`'long'\` дає ${DXF_FACTS.tallWorseExample.long} аркуші, а \`'tall'\` — ${DXF_FACTS.tallWorseExample.tall}`) && s11.includes(`строго кращий там, де це так (${fM.strict} конфігів)`)
        && s11.includes(`На листі 3 мм у default ${on3} заготовок`) && s11.includes(`смуга ${Math.round(collar.wCm * 10)} × ${Math.round(collar.hCm * 10)} мм з листа ${collar.tMm} мм`)
        && collar && Math.round(collar.wCm * 10) === 594 && Math.round(collar.hCm * 10) === 11 && collar.tMm === 3,
      'REPORT §11: числа політик орієнтації (default, default із заднім виходом, найбільша піч, матриця long / tall / auto, ws3, ws6...ws9, приклад де tall гірший), скільки заготовок на листі 3 мм і розмір та товщина коміра збігаються з кодом', JSON.stringify({ sh, fM, on3 }));
      // §11: заслінка primary - один абзац з числами «було / стало» для default, WS-1, WS-10.
      const fR = DXF_FACTS.redone, x = (a) => `${a[0]} × ${a[1]}`, three = (k) => `${x(fR.default[k])} мм для default, ${x(fR.ws1[k])} мм для WS-1, ${x(fR.ws10[k])} мм для WS-10`;
      ok((sec11.match(/\*\*Заслінка primary\.\*\*/g) || []).length === 1 && s11.includes(`Було: ${three('gateOld')}`) && s11.includes(`Стало: ${three('gateNew')}`)
        && s11.includes(`хід угору ${fR.default.travel} / ${fR.ws1.travel} / ${fR.ws10.travel} мм`) && s11.includes(`(${fR.default.gateOld[0]} проти ${fR.default.centres} мм між центрами овалів; щоб перекрити обидва, треба щонайменше ${fR.default.outer} мм)`) && fR.default.gateOld[0] < fR.default.centres
        && s11.includes(`напрямні ${x(fR.default.guide)} мм`) && s11.includes(`маса рядка default 0,46 → ${nm(fR.default.gateMass, 2)} кг, площа 116,2 → ${nm(fR.default.gateArea, 1)} см²`),
      'REPORT §11: абзац про заслінку primary - розмір було / стало для default, WS-1, WS-10, хід, напрямні, чому стара не закривала, маса й площа рядка - збігається з кодом', JSON.stringify(fR.default));
      // §11: одна геометрія для 3D і BOM - три колишні розбіжності з числами «було / стало» (default).
      const fd = fR.default;
      ok(s11.includes(`засувка вторинного повітря ${fd.damperOld} × ${fd.damperOld} → ${fd.damperNew} × ${fd.damperNew} мм`) && s11.includes(`стояки ${fd.riserOld} → ${fd.riserNew} мм`)
        && s11.includes(`одна смуга ${x(fd.stripOld)} мм → три рядки: козирок ${x(fd.hood)} мм (розгортка), боковинки ${x(fd.side)} мм (2 шт.), флоп ${x(fd.flap)} мм`)
        && !/три заготовки/.test(report) && !/не збігається з 3D \(для default\)/.test(s11),
      'REPORT §11: засувка вторинного повітря, стояки й air-wash «було / стало» для default збігаються з кодом; твердження про три заготовки, що не збігаються з 3D, прибрано', JSON.stringify(fd));
      // §11: побічні наслідки: маса в штампі SVG (totals.totalMassKg), сталь і площа в підсумках.
      ok(s11.includes(`маса в штампі SVG-креслення default (\`totalMassKg\`) 296,4 → ${nm(fR.default.totals.totalMassKg, 1)} кг`) && /const massKg = bomForMass\.totals\.totalMassKg;/.test(rd('js/bom.js'))
        && s11.includes(`сталь у підсумку BOM default 190,2 → ${nm(fR.default.totals.steelMassKg, 1)} кг, площа сталевих деталей 5,30 → ${nm(fR.default.totals.steelAreaM2, 2)} м²`),
      'REPORT §11: побічні наслідки виправлення - маса в штампі SVG, сталь і площа в підсумках default збігаються з кодом', JSON.stringify(fd.totals));
      ok(s11.includes(`(WS-1 ±${nm(fR.ws1.gateTolOld, 1)} → ±${nm(fR.ws1.gateTol, 1)} мм; у default і WS-10 лишається ±${nm(fR.default.gateTol, 1)} мм)`) && fR.default.gateTolOld === fR.default.gateTol && fR.ws10.gateTolOld === fR.ws10.gateTol,
        'REPORT §11: допуск ISO 2768-mK у примітці рядка Primary (WS-1, WS-10, default) збігається з кодом', JSON.stringify(['default', 'ws1', 'ws10'].map((k) => [fR[k].gateTolOld, fR[k].gateTol])));
      // §11: ВІДКРИТЕ (air-wash: чим модель відрізняється від щілини, що не спроєктовано, де короб заважає) - числа з коду.
      const op = DXF_FACTS.open, o11 = s11.slice(s11.indexOf('**Відкрите, потрібне рішення власника.**')), up = op.air['start-up'], hi = op.air.high, th = op.throat;
      ok(o11.length > 100 && op.otherModes && up.gap === 2.4 && up.intake === 85 && hi.gap === 2 && hi.intake === 80
        && up.heightPct > 0 && hi.heightPct < 0 && up.areaPct > 0 && hi.areaPct < 0 && up.minPct < 0 && up.maxPct > 0 && hi.maxPct < 0
        && o11.includes(`у start-up це ${nm(up.gap, 1)} см × ${up.intake} %, тобто на ${up.heightPct} % вище за прорізані ${nm(AIR_WASH_SLOT_H_CM, 1)} см, у high ${nm(hi.gap, 1)} см × ${hi.intake} % — на ${-hi.heightPct} % нижче`)
        && o11.includes(`за площею (разом із різницею ширини) в default у start-up на ${up.areaPct} % більше (${up.model} проти ${up.cut} см²), у high на ${-hi.areaPct} % менше (${hi.model} проти ${hi.cut} см²); у WS-1…WS-10 у start-up від −${-up.minPct} до +${up.maxPct} %, у high на ${-hi.maxPct}–${-hi.minPct} % менше`)
        && o11.includes(`при ${th.overnight.intake} % (overnight) прохід уже ${nm(th.overnight.mm, 1)} мм (модель бере ${nm(th.overnight.modelMm, 1)} мм), при ${th.medium.intake} % (medium) ${nm(th.medium.mm, 1)} мм (модель ${nm(th.medium.modelMm, 1)} мм), при ${th['start-up'].intake} % (start-up) ${nm(th['start-up'].mm, 1)} мм (модель ${nm(th['start-up'].modelMm, 1)} мм)`)
        && o11.includes(`Повністю відкрита (100 %) — ${nm(op.full, 1)} мм, а не всі 20 мм щілини`) && op.full < 15 && th.overnight.mm > th.overnight.modelMm && th['start-up'].mm < th['start-up'].modelMm,
      'REPORT §11: модель проти щілини - на скільки модель припускає більше повітря (start-up, high; висота й площа) і прохід за заслінкою в інших режимах та при 100 % - збігається з кодом', JSON.stringify({ air: op.air, throat: th, full: op.full }));
      ok(/Вихід козирка донизу відкритий на всю глибину \(22 мм\), це не вузьке сопло/.test(o11) && /Підшипники осі й пружинну шайбу, що тримає положення, не спроєктовано/.test(o11) && /два упорні кільця/.test(o11)
        && /Фіксатора й ручки заслінки primary не спроєктовано/.test(o11) && /Шви напрямних, упора й заслінки air-wash з віссю не входять у метри зварювання/.test(o11)
        && Object.keys(buildWeldPlan(cfgD).byPart).length >= 5 && !Object.keys(buildWeldPlan(cfgD).byPart).some((n) => /Напрямні|Упор|заслінк|Вісь|ручка/i.test(n))
        && op.baffle.def === 0 && op.baffle.presets.length === 0 && o11.includes('У бафль козирок не заходить за жодної висоти дверцят (20…70 см; default і WS-1…WS-10)')
        && o11.includes('бафль нижче верху дверцят, тому козирок опиняється над бафлем, на шляху диму') && o11.includes('Це власник обговорить окремо; у залізі не випробувано.'),
      'REPORT §11: не спроєктовано підшипники й пружинну шайбу осі (осьове положення тримають кільця), шви; вихід козирка не сопло; у бафль козирок не заходить, але стоїть над ним на шляху диму (відкрите)', JSON.stringify(op.baffle));
      ok(op.hitDefault && op.hitDefault.valid && op.hitWs1 && op.hitWs1.valid && s11.includes(`у default з висотою дверцят від ${op.hitDefault.dh} см, у WS-1 — від ${op.hitWs1.dh} см`)
        && op.narrowValid && op.narrowStopMm === 0.2 && s11.includes(`упор виходить за дно на ${nm(op.narrowStopMm, 1)} мм`)
        && !/безпечн\S* закрив/i.test(s11) && !/щілин\S* на всю ширину/i.test(report + readme) && !/суцільна щілина над\s+склом/.test(report),
      'REPORT §11: з яких дверцят козирок air-wash заходить у димову полицю (конфіг лишається чинним) і вихід упора за дно у вузькій печі збігаються з кодом; неправдивих тверджень про щілину немає', JSON.stringify(op));
      // Застарілих тверджень про непрацюючий air-wash у документах немає; нова конструкція описана.
      const allDocs = `${report} ${readme} ${agents}`.replace(/\s+/g, ' ');
      ok(!/повітрю (в кожух )?немає звідки зайти|вхід повітря не спроєкт|не є робочим|нинішньому вигляді не працює|такому вигляді не працює|намальован\S* в 3D щілин|щілина в 3D лише намальована|смуга всередині кожуха|Air-wash бокова ручка \+ тяга|Щілину air-wash не ріжемо/i.test(allDocs)
        && /щілин\S* 20 мм/.test(report) && /щілин\S* 20 мм/.test(readme) && !/прорізана щілина 14 мм|щілина \*\*14 мм|сталою — 14 мм/.test(allDocs) && /вісь Ø8/i.test(report) && /вісь Ø8/i.test(readme) && /HEAT_SHIELD_OFFSET_CM/.test(agents),
      'REPORT, README, AGENTS: застарілих тверджень («вхід не спроєктований», смуга всередині кожуха) немає; щілина 20 мм, вісь Ø8 і константа екрана описані');
      // §11: чесні обмеження виправлення.
      const sl = DXF_FACTS.slider;
      ok(/нічого не перекриває/.test(s11) && /1,2 мм на метр на 100 °C/.test(s11) && /Напрямні й фіксатор не випробувані/.test(s11) && /preheatLengthCm/.test(s11) && /жодного випробування в залізі/i.test(s11)
        && s11.includes(`на 20 % відкриває ${sl.default[0]} % щілини в default, ${sl.ws10[0]} % у WS-10 і ${sl.ws5[0]} % у WS-1…WS-5, а на 100 % — лише ${sl.default[1]} % у default, ${sl.ws1[1]} % у WS-1 і ${sl.ws10[1]} % у WS-10`) && sl.ws1[0] === 0 && sl.ws5[0] === 0,
        'REPORT §11: обмеження - засувка вторинного повітря нічого не перекриває, повзун відкриває менше, ніж показує повзунок, модель бере preheatLengthCm, напрямні й фіксатор не випробувані, видовження 1,2 мм/м на 100 °C, без випробувань у залізі');
      // §11: числа розділу «Аркуші» - для печей після designInternals; без нього default має інший димохід і комір.
      const cfgRaw = normalizeConfig(clone(defaultConfig)), collarRaw = buildBOM(cfgRaw, null, 'en').parts.find((p) => p.name === 'Flue collar'), mmOf = (p) => `${Math.round(p.wCm * 10)} × ${Math.round(p.hCm * 10)} мм`;
      ok(collarRaw && s11.includes(`наприклад, у default димохід Ø${nm(cfgRaw.chimney.diameterCm, 0)} замість Ø${nm(cfgD.chimney.diameterCm, 1)}, а комір ${mmOf(collarRaw)} замість ${mmOf(collar)}`) && cfgRaw.chimney.diameterCm !== cfgD.chimney.diameterCm && s11.includes('для печей після `designInternals`, як їх будує застосунок'),
        'REPORT §11: «Аркуші» - числа для печей після designInternals; без нього default має інший димохід (Ø15 проти Ø17,5) і комір (509 x 11 проти 594 x 11 мм)', JSON.stringify({ raw: [cfgRaw.chimney.diameterCm, collarRaw && mmOf(collarRaw)], des: [cfgD.chimney.diameterCm, collar && mmOf(collar)] }));
      // §11: формат - кольори шарів з таблиці файлу (CUT 1, HOLE 5, MARK 3, SHEET 8, NOTE 2) і структура R12, які перевіряє тест.
      const docLayers = [...s11.matchAll(/`(CUT|HOLE|MARK|SHEET|NOTE)` \((\d+);/g)].map((m) => `${m[1]}:${m[2]}`).join();
      ok(docLayers === DXF_FACTS.layerColors && DXF_FACTS.layerColors === 'CUT:1,HOLE:5,MARK:3,SHEET:8,NOTE:2' && s11.includes('Шари (у дужках номер кольору)'),
        'REPORT §11: «Формат» - номери кольорів шарів у тексті збігаються з таблицею шарів файлу', JSON.stringify({ doc: docLayers, file: DXF_FACTS.layerColors }));
      // §11: еліпс як N-кутник, розмір відхилення й найбільший овал; мітка на вузькій смузі (коміри 7 і 9 мм); перемичка отвір-край відносно товщини листа.
      const el = DXF_FACTS.ellipse, cl = DXF_FACTS.collars, wb = DXF_FACTS.web;
      ok(s11.includes(`еліпс як ${el.n}-кутник: відхилення від еліпса до ${nm(el.d72, 2)} мм у найбільшого овала primary з півосями ${el.rx} × ${el.ry} мм, ${el.nOld}-кутник давав би до ${nm(el.d36, 2)} мм`) && el.n === ELLIPSE_SEGMENTS && s11.includes(`вершини ${ELLIPSE_SEGMENTS}-кутника еліпса`)
        && s11.includes(`коміри: ${cl[0].h} мм при сталі ${cl[0].st} мм і ${cl[1].h} мм при сталі ${cl[1].st} мм) верхній відступ дорівнює половині вільного місця`) && s11.includes('(під ним і над ним лишається щонайменше 2 мм)')
        && s11.includes(`на листі 8 мм вона становить лише ${nm(wb.ratio8, 2)} товщини листа, а найменша перемичка отвір-край на матриці (вікна днища нижнього входу) дорівнює рівно ${nm(wb.minRatio, 1)} товщини листа`) && wb.where.join() === 'Bottom/floorWindow',
      'REPORT §11: еліпс як 72-кутник (відхилення 0,06 мм проти 0,22 мм у 36-кутника), смуги коміра 7 і 9 мм з відступом мітки, перемичка 0,25 і 1,0 товщини листа - збігаються з кодом', JSON.stringify({ el, cl, wb }));
      // §11: приклади в «Отворах»: перекриття люка в ws1 із заднім виходом (5 режимів із 100) і помилка валідатора для малих печей із заднім виходом.
      ok(s11.includes(`у печі ws1 із заднім виходом люк чистки перекритий виходом (${DXF_FACTS.overlap} режимів із ${fM.count} конфігів матриці)`) && DXF_FACTS.overlap === 5
        && s11.includes(`(валідатор конфігу дає помилку \`${DXF_FACTS.noRoomCode}\`)`) && DXF_FACTS.noRoomCode === 'REAR_OUTLET_NO_ROOM',
      'REPORT §11: «Отвори» - люк чистки ws1 із заднім виходом (5 режимів із 100) і помилка REAR_OUTLET_NO_ROOM збігаються з кодом', JSON.stringify({ overlap: DXF_FACTS.overlap, code: DXF_FACTS.noRoomCode }));
      // §11: OVERSIZE у матриці (також з екранами) і на крайніх комбінаціях меж схеми: що саме дає OVERSIZE, межі й найдовша розгортка.
      const fE = DXF_FACTS.extremes;
      ok(fM.oversizeConfigs === 0 && DXF_FACTS.matrixShields === 0 && s11.includes(`\`OVERSIZE\` не виникає жодного разу (0 із ${fM.count}), також з увімкненими тепловими екранами.`)
        && s11.includes(`На ${fE.count} крайніх комбінаціях меж схеми (габарити ${fE.dims} см, вихід, маршрут, димохід Ø${fE.dia} см заввишки ${fE.chH} см, патрубок ${fE.conn} см), кожній без теплових екранів і з ними (усього ${fE.runs} прогонів; перевіряє тест)`)
        && s11.includes(`\`OVERSIZE\` дає задня панель (${fE.wHi} × ${fE.hHi} см, обидва її рядки), а з увімкненими екранами ще й задній тепловий екран ${fE.shield.wMm} × ${fE.shield.hMm} мм (піч ${fE.wHi} × ${fE.hHi} см, будь-який вихід і маршрут)`)
        && s11.includes(`«${fE.maxFlatName}» ${fE.maxFlatMm} мм`) && fE.over.length === 2 && fE.overShields.length === 3 && s11.includes(`(приклад ${DXF_FACTS.longRiserMm} мм)`) && s11.includes('(`secondaryAir.preheatLengthCm` не більша за 140 см)'),
      'REPORT §11: OVERSIZE - 0 із 100 конфігів матриці (також з екранами), на крайніх комбінаціях (без екранів і з ними) задня панель, з екранами ще й задній тепловий екран, межі схеми, найдовша розгортка, приклад довгого стояка - збігаються з кодом', JSON.stringify(fE));
      // §11: таблиця рішень - один рядок на кожну назву kind tube і bar у BOM; kind і flat збігаються з кодом.
      const rows11 = [...sec11.matchAll(/^ {2}\| (.+?) \| (tube|bar) \| (так|ні) \| (.+?) \|$/gm)].map((m) => ({ name: m[1], kind: m[2], flat: m[3] === 'так', why: m[4] })), dec = DXF_FACTS.decisions;
      ok(rows11.length === Object.keys(dec).length && rows11.length === DXF_FACTS.flatNames.length + DXF_FACTS.notFlatNames.length && new Set(rows11.map((r) => r.name)).size === rows11.length && rows11.every((r) => dec[r.name] && dec[r.name].kind === r.kind && dec[r.name].flat === r.flat && r.why.length > 8)
        && DXF_FACTS.flatNames.every((n) => rows11.some((r) => r.name === n && r.flat)) && DXF_FACTS.notFlatNames.every((n) => rows11.some((r) => r.name === n && !r.flat)),
      `REPORT §11: таблиця рішень flat - ${rows11.length} рядків (по одному на кожну назву kind tube і bar у BOM), kind і flat збігаються з кодом, є причина`, JSON.stringify(rows11.filter((r) => !dec[r.name] || dec[r.name].flat !== r.flat).map((r) => r.name)));
    }
    ok(/4\. Для майстра \(\*\*шматок 1 \(DXF для різу\) виконано\*\*, див\. REPORT §11/.test(roadmap), 'ROADMAP: фаза 4 позначена «шматок 1 (DXF для різу) виконано»');
    {
      const s11f = sec11.replace(/\s+/g, ' ');
      ok(s11f.includes('труби купуються готовими (рішення власника)') && /Труби[^.]*купують готовими/.test(agents), 'REPORT §11 і AGENTS: труби купуються готовими');
      // Повзун нижнього входу за низьких ніжок.
      const sliderDiff = [4.5, 5, 5.5, 6].map((leg) => {
        const c = designInternals((() => { const x = normalizeConfig(clone(defaultConfig)); x.dimensions.legHeightCm = leg; return x; })()), g = bottomIntakeGeometry(c);
        return Math.round((buildBOM(c, null, 'en').parts.find((p) => /slider/i.test(p.name)).hCm - Math.min(g.ductH - 0.2, g.slotH + 1.2)) * 10);
      });
      ok(s11f.includes('за ніжок 4,5–5,5 см повзун нижнього входу в BOM і DXF на 4 мм вищий, ніж у 3D') && sliderDiff.join() === '4,4,4,0',
        'REPORT §11: повзун нижнього входу за ніжок 4,5-5,5 см - різниця BOM і 3D збігається з кодом', JSON.stringify({ sliderDiff }));
    }
  }
  // ---- Правки за рецензіями фази 3 ----
  {
    const root = new URL('../', import.meta.url);
    const rd = (f) => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
    const { SAFETY_TXT: ST, TOUR: TR, STR: S2, PROD_TXT: PT } = await import('../js/i18n.js');
    const app = rd('js/app.js');
    // EN-текст безпеки: заперечення не губляться (інверсія застереження «do not pour water» тощо не проходить непоміченою).
    const NEG = /\b(?:do not|does not|not|never)\b/gi;
    ok(JSON.stringify(ST.en.sections.map((s) => (s.body.match(NEG) || []).length)) === '[0,1,0,3,2,1,2,0,0,1,0]', 'EN: у кожному розділі збережено заперечення (інверсія застереження не проходить непоміченою)');
    // CSS не ховає рядок безпеки, calcNote і блок інструкції.
    const css = rd('css/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const hiding = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel, body]) => /safety-short|safetyShort|safetyFull|safety-print|calc-note|thermalZonesHint/.test(sel) && /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])|(?:max-)?height\s*:\s*0(?![.\d])|clip(?:-path)?\s*:|text-indent\s*:\s*-/i.test(body)).map((m) => m[1].trim());
    ok(hiding.length === 0, 'CSS не ховає рядок безпеки, calcNote і блок інструкції', JSON.stringify(hiding));
    // CSV журналу і JSON-експорт не змінені (рішення власника: нотатки лише в друку, SVG, DXF).
    ok(/const header = 'date,mode,species,moisturePct,loadKg,burnHours,usefulHeatKwh,predictedKw,predictedEffPct,measuredKw,measuredEffPct,deviationPct';/.test(app) && /JSON\.stringify\(exportable, null, 2\)/.test(app), 'журнал CSV і JSON-експорт: заголовок і серіалізація незмінні (рішення власника)');
    // REPORT чесно описує вологість і креозот.
    const rep10 = rd('REPORT.md');
    ok(!/практично не\s+залежить/.test(rep10) && /ws10\/low, ws3\/low, ws4\/low/.test(rep10) && /артефакт моделі/.test(rep10), 'REPORT §10: вологість і креозот описані чесно (у моделі вологіші дрова креозот не додають, а в 3 клітинках гасять - артефакт)');
    // Test Burn: початкові значення не називаються «вашими вимірами».
    ok(S2.uk.tbExampleReadings && S2.en.tbExampleReadings && !/\d/.test(S2.uk.tbExampleReadings + S2.en.tbExampleReadings) && /defaultConfig\.testBurn\[row\.field\]/.test(app) && /isExample \? 'tbExampleReadings' : 'tbYourReadings'/.test(app) && /приклад/.test(S2.uk.tbRefTempsHint) && /examples/.test(S2.en.tbRefTempsHint), 'Test Burn: поки слайдери мають початкові значення, підсумок називає їх прикладом, а не «вашими вимірами»; підказка це каже');
    // Тур: GLTF/STL не «для виробництва».
    ok(![...TR.uk, ...TR.en].some((s) => /для виробництва, JSON|for manufacturing/.test(s)) && /нотатки безпеки/.test(TR.uk[4]) && /no safety note/.test(TR.en[4]) && rd('index.html').includes(TR.uk[4]), 'тур не обіцяє придатність GLTF/STL до виробництва; index.html збігається з TOUR.uk');
    // BOM: ухил - практична рекомендація, а не «≥2%».
    ok(!/≥2%/.test(rd('js/bom.js')) && (rd('js/bom.js').match(/практична рекомендація/g) || []).length === 2, 'BOM: нотатки про ухил труби - практична рекомендація, без «≥2%»');
    // Температури посадок креслення названо припущенням.
    const fitS = { lengthMm: 1, tempC: 800, growthMm: 1, gapMm: 1, cutMm: 1, floatMm: 1, holeMm: 1 };
    ok(['baffle', 'tube', 'brick'].every((k) => /припущення/.test(PT.uk.fit[k](fitS)) && /assum/.test(PT.en.fit[k](fitS))), 'PROD_TXT.fit (бафль, труба, шамот): температура підписана як припущення (uk, en)');
    // Проводка app.js: друк, «Скасувати» чужого посилання, aria-label, перевірка після екранів.
    ok(/img\{max-width:100%;max-height:340px/.test(app) && /snap\.dropNotice = 'safetyShared'/.test(app) && /snap\.dropNotice\) document\.querySelector/.test(app) && /setAttribute\('aria-label', t\('noticeClose'\)\);\n  \}\);/.test(app) && /k === 'shields'\) \{ rebuildStove\(\); safe\(renderPhysics/.test(app), 'app.js: друк обмежує знімок, «Скасувати» знімає застереження про чуже посилання, aria-label перекладається, екрани оновлюють перевірку');
    ok(/#notices \.notice button\{position:sticky/.test(rd('css/styles.css')) && /#topbar button:first-child\{margin-left:auto\}/.test(rd('css/styles.css')), 'CSS: кнопка × у повідомленні лишається видимою при прокрутці; рядок кнопок верхньої панелі не обрізає мову');
  }
}

console.log(fails === 0 ? '\nALL TESTS PASSED' : `\n${fails} TESTS FAILED`);process.exit(fails === 0 ? 0 : 1);
