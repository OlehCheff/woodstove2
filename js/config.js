// woodstove2 — централізований конфіг, міграція, валідація
export const STORAGE_KEY = 'woodstove2ConfigV1';
export const LEGACY_KEYS = ['woodstove1ConfigV2', 'woodstove1Config'];

// fillFactor — частка МАКСИМАЛЬНОЇ закладки (liters·0.12·0.9), яку рекомендує режим.
// ОЦІНКА, а не вимір: за наміром (неспадний патерн) — start-up це розпалювання
// (≈0.3 від максимальної), low/medium/high — звичайна закладка ≈0.65, overnight —
// повніша (0.70: на ніч топку набивають щільніше, ніж на день). Значення підібрані
// так, щоб час горіння ПОВНОЇ закладки (burn = energy/power, без множників режиму,
// потужність — з положень слайдерів режиму через fuelBedAir, physics-model.js)
// вкладався в типові межі: start-up 0.7–1.2 год, high 1.5–2.5, medium 3–4.5,
// low 5–7, overnight 8–12 (на плато тяги burn ≈ 2.6·fillFactor/fuelBedAir). Смуги —
// для здорової тяги: на слабкій (мала піч або повільний режим на холодній трубі,
// охолодження труби ∝ 1/витрата газу) потужність нижча, а горіння довше — REPORT §7.
// Раніше overnight (0.60) був МЕНШИМ за medium — артефакт подвійного кодування
// суворості режиму (слайдери + powerFactor), тепер його нема; див. REPORT §7.
export const OPERATION_PRESETS = {
  'start-up':  { primaryAirOpenPct: 95, secondaryAirPct: 85, airWashGapCm: 2.4, airWashIntakePct: 85, baffleAirflowPct: 75, flameIntensity: 1.0,  flameColor: 0xffb347, fillFactor: 0.30 },
  'low':       { primaryAirOpenPct: 28, secondaryAirPct: 35, airWashGapCm: 1.2, airWashIntakePct: 55, baffleAirflowPct: 35, flameIntensity: 0.35, flameColor: 0xff8844, fillFactor: 0.65 },
  'medium':    { primaryAirOpenPct: 52, secondaryAirPct: 55, airWashGapCm: 1.4, airWashIntakePct: 60, baffleAirflowPct: 55, flameIntensity: 0.62, flameColor: 0xffa04d, fillFactor: 0.65 },
  'high':      { primaryAirOpenPct: 82, secondaryAirPct: 78, airWashGapCm: 2.0, airWashIntakePct: 80, baffleAirflowPct: 70, flameIntensity: 0.88, flameColor: 0xffc261, fillFactor: 0.65 },
  'overnight': { primaryAirOpenPct: 15, secondaryAirPct: 24, airWashGapCm: 0.8, airWashIntakePct: 30, baffleAirflowPct: 25, flameIntensity: 0.22, flameColor: 0xff6a33, fillFactor: 0.70 },
};

// Серія WS-1…WS-10 — градація готових моделей за ПОТУЖНІСТЮ в режимі medium
// (після designInternals), а не за «розміром на око», як у старих
// compact/standard/wide/workshop. Ціль серії — геометрична драбина ≈1.35× від WS-6
// (рішення власника: +30…40 % на модель; тест тримає кожен крок у 1.25–1.45×):
// 1.24 / 1.67 / 2.24 / 3.05 / 4.06 / 5.52 / 7.51 / 10.0 / 13.6 / 18.4 кВт.
// WS-6 навмисно дорівнює defaultConfig (габарити/матеріали/дверцята нижче — ті самі
// числа, що й у defaultConfig): це те, чим раніше був пресет 'standard'; його 5.52 кВт
// лишились незмінними крізь усі кроки фізики v5 (POWER_KW_PER_L переякорено саме під них).
// nominalKw — потужність medium ТАК, ЯК ЇЇ ПОКАЗУЄ UI після «Застосувати»
// (applyModelPreset + applyModePreset + designInternals), бо саме цю цифру
// називає підпис пресета; тест 66 тримає її в ±2 %. Сам patch (без
// designInternals) дає на −1.5…+0.8 % інше число (λ залежить від площі
// secondary-отворів, а designInternals перераховує їх за об'ємом топки): його
// тест тримає в ±5 %.
// Як підібрано габарити (перепін після кроків «повітря ложа», охолодження труби й
// тайбрейка бафля): потужність medium ∝ об'єму топки (physics-model.js:
// POWER_KW_PER_L · fuelBedAir, без обрізання за розміром; ≈0.056 кВт/л), тож цільові
// об'єми топки — 21.8 / 29.3 / 39.5 / 53.8 / 71.9 / 97.9 / 133.5 / 178.5 / 243.6 / 328.7 л.
// Для кожної моделі (крім WS-6) ширина × глибина × висота взяті з тих, що дають цей
// об'єм і лежать найближче до плавної кривої «габарит від об'єму» старої серії, з
// найменшими другими різницями вздовж серії; матеріали й ніжки — як були, дверцята
// зберігають колишню частку фасаду. Додаткові умови відбору: задній комір влазить,
// у medium немає SECONDARY_COLD, дверцята ≥ 22×22 см. Малі моделі (WS-1…WS-5) мають
// відносно WS-6 більші габарити, ніж дало б чисте масштабування, бо стінки (сталь +
// шамот + ізоляція ≈ 6 см з кожного боку) не масштабуються.
// Нижню межу серії (WS-1) задають ПРАКТИЧНІ межі, а не ККД (він від розміру
// печі майже не залежить, ~76-77 % на medium для будь-якого кроку серії):
// поліно 25 см має влізти в топку (внутрішні 34×31 см), дверцята ≥ 20×20 см,
// зона горіння під бафлем ≥ 15 см, «чесна» (без колишньої штучної підлоги
// 1.5 кВт) потужність ≥ ~1 кВт. WS-1 ≈1.2 кВт уже біля цієї межі: нижчий корпус не
// лишає місця під задній комір і дає SECONDARY_COLD (короткий підігрів secondary).
// Верх серії (WS-10) — 18.4 кВт при топці 329 л, майже та сама межа, що й була (18.7).
// Бафль/димохід у кожному patch — готовий результат designInternals для цієї
// геометрії (як і в старих пресетах), щоб applyModelPreset САМ ПО СОБІ (без
// наступного виклику designInternals) давав валідну піч. Усі ці габарити й
// nominalKw — ОЦІНКА моделі (власник не надавав виміряної потужності пресетів).
export const MODEL_PRESETS = {
  ws1: {
    labelKey: 'presetWs1', nominalKw: 1.24,
    patch: {
      dimensions: { widthCm: 46, depthCm: 43, heightCm: 47, legHeightCm: 18 },
      materials: { steelThicknessMm: 3, firebrickThicknessCm: 2.5 },
      chimney: { diameterCm: 14.5, heightCm: 105 },
      door: { widthCm: 22, heightCm: 22 },
      baffle: { heightCm: 26, angleDeg: 2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws2: {
    labelKey: 'presetWs2', nominalKw: 1.67,
    patch: {
      dimensions: { widthCm: 49, depthCm: 44, heightCm: 55, legHeightCm: 17 },
      materials: { steelThicknessMm: 3, firebrickThicknessCm: 2.5 },
      chimney: { diameterCm: 15, heightCm: 110 },
      door: { widthCm: 24, heightCm: 24 },
      baffle: { heightCm: 30, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws3: {
    labelKey: 'presetWs3', nominalKw: 2.24,
    patch: {
      dimensions: { widthCm: 53, depthCm: 46, heightCm: 65, legHeightCm: 17 },
      materials: { steelThicknessMm: 4, firebrickThicknessCm: 3 },
      chimney: { diameterCm: 15, heightCm: 115 },
      door: { widthCm: 28, heightCm: 28 },
      baffle: { heightCm: 36, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws4: {
    labelKey: 'presetWs4', nominalKw: 3.05,
    patch: {
      dimensions: { widthCm: 57, depthCm: 48, heightCm: 75, legHeightCm: 16 },
      materials: { steelThicknessMm: 4, firebrickThicknessCm: 3 },
      chimney: { diameterCm: 16, heightCm: 120 },
      door: { widthCm: 32, heightCm: 30 },
      baffle: { heightCm: 41, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws5: {
    labelKey: 'presetWs5', nominalKw: 4.06,
    patch: {
      dimensions: { widthCm: 63, depthCm: 52, heightCm: 87, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      chimney: { diameterCm: 16.5, heightCm: 125 },
      door: { widthCm: 37, heightCm: 36 },
      baffle: { heightCm: 48, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  // = defaultConfig (колишній 'standard'): ті самі габарити/матеріали/дверцята.
  ws6: {
    labelKey: 'presetWs6', nominalKw: 5.52,
    patch: {
      dimensions: { widthCm: 70, depthCm: 55, heightCm: 95, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      // Висота труби над дахом і вигини (totalHeightM, bends) — властивість МОНТАЖУ, а не
      // печі: жоден пресет їх не задає (раніше лише ws6 ставив 1 вигин, і пресет давав різну
      // піч залежно від того, що застосовували перед ним). Тому ws6 = defaultConfig і тут.
      chimney: { diameterCm: 17.5, heightCm: 130 },
      combustion: {
        washAsSecondary: true,
        tertiary: { enabled: false, holeCount: 8, holeDiameterCm: 0.5 },
        catalyst: { enabled: false, lightoffC: 260 },
      },
      door: { widthCm: 42, heightCm: 38 },
      baffle: { heightCm: 52, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws7: {
    labelKey: 'presetWs7', nominalKw: 7.51,
    patch: {
      dimensions: { widthCm: 79, depthCm: 58, heightCm: 102, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      chimney: { diameterCm: 19, heightCm: 130 },
      door: { widthCm: 46, heightCm: 41 },
      baffle: { heightCm: 56, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws8: {
    labelKey: 'presetWs8', nominalKw: 10.02,
    patch: {
      dimensions: { widthCm: 90, depthCm: 64, heightCm: 110, legHeightCm: 14 },
      materials: { steelThicknessMm: 6, firebrickThicknessCm: 5 },
      chimney: { diameterCm: 20, heightCm: 135 },
      door: { widthCm: 51, heightCm: 44 },
      baffle: { heightCm: 61, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws9: {
    labelKey: 'presetWs9', nominalKw: 13.64,
    patch: {
      dimensions: { widthCm: 102, depthCm: 70, heightCm: 115, legHeightCm: 14 },
      materials: { steelThicknessMm: 6, firebrickThicknessCm: 5 },
      chimney: { diameterCm: 21, heightCm: 140 },
      door: { widthCm: 56, heightCm: 47 },
      baffle: { heightCm: 63, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
  ws10: {
    labelKey: 'presetWs10', nominalKw: 18.37,
    patch: {
      dimensions: { widthCm: 118, depthCm: 78, heightCm: 121, legHeightCm: 13 },
      materials: { steelThicknessMm: 8, firebrickThicknessCm: 6 },
      chimney: { diameterCm: 20.5, heightCm: 140 },
      door: { widthCm: 63, heightCm: 50 },
      baffle: { heightCm: 67, angleDeg: -2, frontGapCm: 4, airflowPct: 45 },
      operation: { mode: 'medium' },
    },
  },
};

export const defaultConfig = {
  dimensions: { widthCm: 70, depthCm: 55, heightCm: 95, legHeightCm: 15 },
  materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
  // outlet/route/connectorLengthCm — див. rearOutletLayout нижче й
  // OUTLET_TURNS у physics-model.js. Значення за замовчуванням дорівнює
  // переможцю compareOutlets на цій самій печі (закріплено тестом 40):
  // маршрут «над піччю» → верхній вихід без зайвих поворотів.
  chimney: { diameterCm: 15, heightCm: 120, outlet: 'top', route: 'up', connectorLengthCm: 30 },
  baffle: { heightCm: 58, angleDeg: 6, frontGapCm: 6, airflowPct: 55 },
  primaryAir: { holeCount: 8, holeDiameterCm: 1.2, holeSpacingCm: 4, openPct: 52 },
  // holeCount/holeDiameterCm — підібрані під топку ЦІЄЇ Ж печі тим самим
  // правилом, що й autodesign (sizeSecondaryHoles): 46×Ø5 мм ≈ 9.0 см².
  // Було 10×Ø7 мм, а autodesign ставив 15×Ø3 мм ≈ 1.06 см² — 2.7 % площі всіх
  // входів повітря (див. SECONDARY_AREA_PER_LITER_CM2 нижче).
  // bottomIntake — нижній вхід secondary (канал під днищем + повзун спереду);
  // manifoldHeightCm — висота профілю цього каналу.
  secondaryAir: {
    holeCount: 46, holeDiameterCm: 0.5, holeSpacingCm: 2.4,
    channelWidthCm: 5, channelDepthCm: 4, preheatLengthCm: 55, manifoldHeightCm: 4,
    bottomIntake: true,
  },
  airWash: {
    gapCm: 1.4, intakePct: 60, slotWidthPct: 94,
    channelWidthCm: 4, channelDepthCm: 4, preheatLengthCm: 45,
  },
  flow: { visible: false, animated: true, aero: false },
  visibility: { firebrick: true, baffle: true, airChannels: true, chimney: true, section: false, grid: true, thermal: false, shields: false },
  explode: { enabled: false, distanceCm: 18 },
  operation: { mode: 'medium', secondaryAirPct: 55, flameIntensity: 0.62 },
  thermal: {
    insulationThicknessCm: 3,
    baffleRefractoryThicknessCm: 3,
    targetCombustionTempC: 850,
    heatExchangePasses: 2,
  },
  testBurn: {
    loadMode: 'auto', woodSpecies: 'birch', woodMoisturePct: 15, loadKg: 8, measuredBurnHours: 7.5,
    measuredUsefulHeatKwh: 0, flueTempC: 260, stoveTopTempC: 420, glassTempC: 180, smokeOpacityPct: 5,
  },
  viewMode: '3d',
  // preferredWidthCm/preferredHeightCm — останній НАВМИСНО обраний розмір
  // дверцят (слайдер або пресет). Автопроєктування (autodesign.js) обрізає
  // widthCm/heightCm лише коли фасад замалий, і завжди рахує від preferred,
  // а не від уже обрізаного значення — інакше зменшена й потім знову
  // збільшена піч лишалась із крихітними дверцятами назавжди.
  // glass: false - дверцята без скла (суцільна сталева панель), тоді air-wash не робиться взагалі (hasDoorGlass).
  door: { widthCm: 42, heightCm: 38, preferredWidthCm: 42, preferredHeightCm: 38, frameThicknessCm: 3, glassInsetCm: 2, glass: true, openAngleDeg: 70, hingeSide: 'left', isOpen: false },
  camera: { fov: 50, distance: 270, targetY: 60 },
  calibration: { enabled: false, damping: 0.75, globalScale: 1, modeScale: {}, samples: 0, updated: null, excludeStartUp: true, modelVersion: null },
  room: { purpose: 'room', inputMode: 'volume', volumeM3: 60, areaM2: 30, ceilingM: 2.7 },
  colors: {
    steel: '#3a3d43', steelRoughness: 0.34, steelMetalness: 0.78,
    brick: '#cdbf9e', glass: '#8ca7be', floor: '#1c1e22',
    flameCore: '#ffa04d', handle: '#d6d6d6',
  },
};

// Версія формату збереженого/експортованого конфігу. 1 = без поля (усе, що було до
// цієї версії); 2 = додано schemaVersion і calibration.modelVersion. Завантажувач
// (persist.js) читає й старі, і невідомі форми: усе, чого нема в схемі, відкидається.
export const SCHEMA_VERSION = 2;

// Усі режими роботи — єдине джерело (калібрування, санітизація modeScale).
export const OPERATION_MODES = Object.keys(OPERATION_PRESETS);

// Допустимі значення рядкових полів (шлях -> набір). normalizeConfig і sanitize.js
// беруть їх звідси, щоб списки не розходились.
export const CONFIG_ENUMS = {
  'chimney.outlet': ['top', 'rear'],
  'chimney.route': ['up', 'wall'],
  'door.hingeSide': ['left', 'right'],
  'operation.mode': OPERATION_MODES,
  'testBurn.loadMode': ['auto', 'manual'],
  'testBurn.woodSpecies': ['birch', 'oak', 'pine', 'spruce', 'alder'],
  viewMode: ['3d', 'drawing-front', 'drawing-side', 'drawing-top'],
  'room.purpose': ['sauna', 'room', 'workshop'],
  'room.inputMode': ['volume', 'area'],
};
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

// Повна форма конфігу: defaultConfig + поля, які створює normalizeConfig, але яких
// нема в defaultConfig (combustion, chimney.totalHeightM/bends). Типи беруться з
// прикладних значень. Це «білий список» для sanitize.js.
export const CONFIG_SCHEMA = {
  ...defaultConfig,
  chimney: { ...defaultConfig.chimney, totalHeightM: 5, bends: 0 },
  combustion: {
    washAsSecondary: true,
    tertiary: { enabled: false, holeCount: 8, holeDiameterCm: 0.5 },
    catalyst: { enabled: false, lightoffC: 260 },
  },
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Ключі, якими JSON ззовні може підмінити прототип. Ніколи не копіюємо.
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Глибина злиття обмежена: легітимний конфіг має <=4 рівні, а патч ззовні недовірений.
export function deepMerge(base, patch, depth = 0) {
  const out = Array.isArray(base) ? [...base] : { ...(isObj(base) ? base : {}) };
  // Патч не-об'єкт (число, рядок, масив, null) нічого не змінює: Object.keys("abc")
  // раніше розсипав рядок на ключі 0,1,2.
  if (!isObj(patch) || depth > 32) return out;
  for (const k of Object.keys(patch)) {
    if (FORBIDDEN_KEYS.has(k)) continue; // out['__proto__'] = ... міняло прототип результату
    const v = patch[k];
    if (isObj(v)) out[k] = deepMerge(base?.[k], v, depth + 1);
    else out[k] = v;
  }
  return out;
}

export function getByPath(obj, path) { return path.split('.').reduce((a, p) => a?.[p], obj); }
export function setByPath(obj, path, value) {
  const keys = path.split('.'); const last = keys.pop();
  const t = keys.reduce((a, p) => (a[p] ??= {}), obj); t[last] = value;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// `+x ?? d` і `x == null ? d : +x` обидва пропускають NaN: якщо x — рядок
// на кшталт "abc" (пошкоджений share-лінк, вручну відредагований JSON),
// `+"abc"` дає NaN, а `??`/`== null` перевіряють лише null/undefined, не
// NaN. safeNum ловить це явно й повертає безпечне значення за замовчуванням.
const safeNum = (v, def) => { const n = +v; return Number.isFinite(n) ? n : def; };
const PI_C = Math.PI;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

// Гарантує, що кожна секція зі схеми - звичайний об'єкт. `cfg.x ??= {}` не рятує,
// коли x = null/число/рядок/масив (з share-лінка чи JSON): тоді `cfg.x.y` кидало
// TypeError, і ініціалізація падала мовчки. Реальна причина - довіра до форми входу.
function ensureShape(target, schema) {
  for (const key of Object.keys(schema)) {
    if (!isObj(schema[key])) continue;
    if (!isObj(target[key])) target[key] = {};
    ensureShape(target[key], schema[key]);
  }
}

export function normalizeConfig(cfg) {
  if (!isObj(cfg)) cfg = {};
  ensureShape(cfg, CONFIG_SCHEMA);
  cfg.schemaVersion = SCHEMA_VERSION;
  cfg.dimensions.widthCm = clamp(+cfg.dimensions.widthCm || 70, 30, 140);
  cfg.dimensions.depthCm = clamp(+cfg.dimensions.depthCm || 55, 30, 120);
  cfg.dimensions.heightCm = clamp(+cfg.dimensions.heightCm || 95, 40, 180);
  cfg.dimensions.legHeightCm = clamp(+cfg.dimensions.legHeightCm || 0, 0, 40);

  // міграція зі старого формату (см → мм)
  if (cfg.materials.steelThicknessMm == null && cfg.materials.steelThicknessCm != null) {
    cfg.materials.steelThicknessMm = cfg.materials.steelThicknessCm * 10;
  }
  cfg.materials.steelThicknessMm = clamp(Math.round(+cfg.materials.steelThicknessMm || 5), 3, 8);
  cfg.materials.firebrickThicknessCm = clamp(+cfg.materials.firebrickThicknessCm || 4, 2, 8);

  cfg.chimney.diameterCm = clamp(+cfg.chimney.diameterCm || 15, 10, 25);
  cfg.chimney.heightCm = clamp(+cfg.chimney.heightCm || 120, 100, 150);
  cfg.chimney.totalHeightM = clamp(+cfg.chimney.totalHeightM || 5, 2, 12);
  cfg.chimney.bends = clamp(Math.round(+cfg.chimney.bends || 0), 0, 4);
  // Вихід труби: 'top' (крізь кришку) або 'rear' (комір у задній панелі).
  // Маршрут: 'up' (вертикаль над піччю крізь стелю) або 'wall' (у стінний
  // димохід позаду). Будь-яке інше/пошкоджене значення — безпечний дефолт.
  cfg.chimney.outlet = CONFIG_ENUMS['chimney.outlet'].includes(cfg.chimney.outlet) ? cfg.chimney.outlet : 'top';
  cfg.chimney.route = CONFIG_ENUMS['chimney.route'].includes(cfg.chimney.route) ? cfg.chimney.route : 'up';
  // Горизонтальний одностінний патрубок від печі до вертикалі. 15–150 см —
  // фізичні межі UI; практична рекомендація — ≤ CONNECTOR_MAX_CM (thresholds.js,
  // 40 см): довша горизонталь гірше тягне й збирає сажу. Тому довший патрубок
  // дає попередження CONNECTOR_LONG, а не мовчазний клемп. Це НЕ вимога норми.
  cfg.chimney.connectorLengthCm = clamp(Math.round(safeNum(cfg.chimney.connectorLengthCm, 30)), 15, 150);

  cfg.combustion ??= {};
  cfg.combustion.washAsSecondary = cfg.combustion.washAsSecondary !== false;
  cfg.combustion.tertiary ??= {};
  cfg.combustion.tertiary.enabled = Boolean(cfg.combustion.tertiary.enabled);
  cfg.combustion.tertiary.holeCount = clamp(Math.round(+cfg.combustion.tertiary.holeCount || 8), 2, 30);
  cfg.combustion.tertiary.holeDiameterCm = clamp(+cfg.combustion.tertiary.holeDiameterCm || 0.5, 0.2, 1.5);
  cfg.combustion.catalyst ??= {};
  cfg.combustion.catalyst.enabled = Boolean(cfg.combustion.catalyst.enabled);
  cfg.combustion.catalyst.lightoffC = clamp(+cfg.combustion.catalyst.lightoffC || 260, 150, 500);
  // Міграція: поле areaCm2 було мертвим (жодного споживача) і прибране зі схеми;
  // старі збережені/імпортовані значення мовчки відкидаємо, без помилки.
  delete cfg.combustion.catalyst.areaCm2;

  cfg.baffle.heightCm = clamp(+cfg.baffle.heightCm || 58, 20, 120);
  cfg.baffle.angleDeg = clamp(+cfg.baffle.angleDeg || 0, -20, 30);
  cfg.baffle.frontGapCm = clamp(+cfg.baffle.frontGapCm || 6, 2, 15);
  cfg.baffle.airflowPct = clamp(safeNum(cfg.baffle.airflowPct, 55), 0, 100);

  cfg.primaryAir.holeCount = clamp(Math.round(+cfg.primaryAir.holeCount || 8), 3, 14);
  cfg.primaryAir.holeDiameterCm = clamp(+cfg.primaryAir.holeDiameterCm || 1.2, 0.6, 2.5);
  cfg.primaryAir.holeSpacingCm = clamp(+cfg.primaryAir.holeSpacingCm || 4, 2, 8);
  cfg.primaryAir.openPct = clamp(safeNum(cfg.primaryAir.openPct, 52), 0, 100);

  // Стеля 60 отворів була штучною: під топку 370 л (workshop) чесно потрібно
  // ~30 см², тобто 154×Ø5 мм у два ряди. 240 — це межа від дурниці, а не
  // «робочий діапазон» (крок і кількість рядів рахує secondaryHolePattern).
  cfg.secondaryAir.holeCount = clamp(Math.round(+cfg.secondaryAir.holeCount || 10), 8, 240);
  cfg.secondaryAir.holeDiameterCm = clamp(+cfg.secondaryAir.holeDiameterCm || 0.7, 0.25, 5);
  cfg.secondaryAir.holeSpacingCm = clamp(+cfg.secondaryAir.holeSpacingCm || 2.4, 0.6, 6);
  cfg.secondaryAir.channelWidthCm = clamp(+cfg.secondaryAir.channelWidthCm || 5, 2, 12);
  cfg.secondaryAir.channelDepthCm = clamp(+cfg.secondaryAir.channelDepthCm || 4, 2, 10);
  cfg.secondaryAir.preheatLengthCm = clamp(+cfg.secondaryAir.preheatLengthCm || 55, 15, 140);
  cfg.secondaryAir.manifoldHeightCm = clamp(+cfg.secondaryAir.manifoldHeightCm || 4, 2, 10);
  // Нижній вхід secondary (канал під днищем): типово увімкнений, вимикається
  // лише явним false — пошкоджений конфіг не має мовчки лишати піч без нього.
  cfg.secondaryAir.bottomIntake = cfg.secondaryAir.bottomIntake !== false;

  cfg.airWash.gapCm = clamp(+cfg.airWash.gapCm || 1.4, 0.5, 3);
  cfg.airWash.intakePct = clamp(safeNum(cfg.airWash.intakePct, 60), 0, 100);
  cfg.airWash.slotWidthPct = clamp(+cfg.airWash.slotWidthPct || 94, 40, 100);
  cfg.airWash.channelWidthCm = clamp(+cfg.airWash.channelWidthCm || 4, 2, 10);
  cfg.airWash.channelDepthCm = clamp(+cfg.airWash.channelDepthCm || 4, 2, 10);
  cfg.airWash.preheatLengthCm = clamp(+cfg.airWash.preheatLengthCm || 45, 15, 120);

  cfg.flow.visible = Boolean(cfg.flow.visible);
  cfg.flow.animated = cfg.flow.animated !== false;
  cfg.flow.aero = Boolean(cfg.flow.aero);

  for (const k of ['firebrick', 'baffle', 'airChannels', 'chimney', 'section', 'grid', 'thermal', 'shields']) cfg.visibility[k] = Boolean(cfg.visibility[k]);
  cfg.explode.enabled = Boolean(cfg.explode.enabled);
  cfg.explode.distanceCm = clamp(+cfg.explode.distanceCm || 18, 5, 40);

  if (typeof cfg.operation.mode !== 'string' || !Object.hasOwn(OPERATION_PRESETS, cfg.operation.mode)) cfg.operation.mode = 'medium';
  if (!CONFIG_ENUMS.viewMode.includes(cfg.viewMode)) cfg.viewMode = '3d';
  cfg.operation.secondaryAirPct = clamp(safeNum(cfg.operation.secondaryAirPct, 55), 0, 100);
  cfg.operation.flameIntensity = clamp(safeNum(cfg.operation.flameIntensity, 0.62), 0, 1);

  cfg.thermal ??= {};
  cfg.thermal.insulationThicknessCm = clamp(safeNum(cfg.thermal.insulationThicknessCm, 3), 0, 8);
  cfg.thermal.baffleRefractoryThicknessCm = clamp(safeNum(cfg.thermal.baffleRefractoryThicknessCm, 3), 0, 8);
  cfg.thermal.targetCombustionTempC = clamp(+cfg.thermal.targetCombustionTempC || 850, 600, 1100);
  cfg.thermal.heatExchangePasses = clamp(Math.round(+cfg.thermal.heatExchangePasses || 2), 1, 4);

  // дверцята не більші за фасад
  cfg.door.widthCm = clamp(+cfg.door.widthCm || 42, 20, 70);
  cfg.door.heightCm = clamp(+cfg.door.heightCm || 38, 20, 70);
  cfg.door.preferredWidthCm = clamp(+cfg.door.preferredWidthCm || cfg.door.widthCm, 20, 70);
  cfg.door.preferredHeightCm = clamp(+cfg.door.preferredHeightCm || cfg.door.heightCm, 20, 70);
  cfg.door.frameThicknessCm = clamp(+cfg.door.frameThicknessCm || 3, 1, 6);
  cfg.door.glassInsetCm = clamp(+cfg.door.glassInsetCm || 2, 0.5, 6);
  // Скло типово є; вимикає лише явне false - пошкоджений конфіг не має мовчки прибрати скло й air-wash.
  cfg.door.glass = cfg.door.glass !== false;
  cfg.door.openAngleDeg = clamp(+cfg.door.openAngleDeg || 70, 30, 120);
  cfg.door.hingeSide = cfg.door.hingeSide === 'right' ? 'right' : 'left';
  cfg.door.isOpen = Boolean(cfg.door.isOpen);

  cfg.camera.fov = clamp(+cfg.camera.fov || 50, 35, 85);  cfg.camera.distance = clamp(+cfg.camera.distance || 270, 140, 500);
  cfg.camera.targetY = clamp(+cfg.camera.targetY || 60, 20, 180);
  cfg.testBurn.loadMode = cfg.testBurn.loadMode === 'manual' ? 'manual' : 'auto';
  cfg.testBurn.woodSpecies = CONFIG_ENUMS['testBurn.woodSpecies'].includes(cfg.testBurn.woodSpecies) ? cfg.testBurn.woodSpecies : 'birch';
  cfg.testBurn.woodMoisturePct = clamp(+cfg.testBurn.woodMoisturePct || 15, 8, 35);
  cfg.testBurn.loadKg = clamp(+cfg.testBurn.loadKg || 8, 1, 30);
  cfg.testBurn.measuredBurnHours = clamp(+cfg.testBurn.measuredBurnHours || 7.5, 0.1, 30);
  cfg.testBurn.measuredUsefulHeatKwh = clamp(+cfg.testBurn.measuredUsefulHeatKwh || 0, 0, 100);
  cfg.testBurn.flueTempC = clamp(+cfg.testBurn.flueTempC || 260, 20, 800);
  cfg.testBurn.stoveTopTempC = clamp(+cfg.testBurn.stoveTopTempC || 420, 20, 1000);
  cfg.testBurn.glassTempC = clamp(+cfg.testBurn.glassTempC || 180, 20, 600);
  // safeNum, а не `|| 5`: 0 % — коректне значення («дим вимкнено»), а не «не задано».
  cfg.testBurn.smokeOpacityPct = clamp(safeNum(cfg.testBurn.smokeOpacityPct, 5), 0, 100);

  cfg.calibration ??= {};
  cfg.calibration.enabled = Boolean(cfg.calibration.enabled);
  cfg.calibration.damping = clamp(safeNum(cfg.calibration.damping, 0.75), 0, 1);
  cfg.calibration.globalScale = clamp(+cfg.calibration.globalScale || 1, 0.5, 2);
  // modeScale: лише відомі режими й скінченні числа в межах +-20 % (як у calibrateFromLog).
  // Довільні ключі потрапляли в innerHTML панелі калібрування (DOM-XSS через share-лінк).
  const rawModeScale = isObj(cfg.calibration.modeScale) ? cfg.calibration.modeScale : {};
  cfg.calibration.modeScale = {};
  for (const m of OPERATION_MODES) {
    const v = rawModeScale[m];
    if (Object.hasOwn(rawModeScale, m) && typeof v === 'number' && Number.isFinite(v)) cfg.calibration.modeScale[m] = clamp(v, 0.8, 1.2);
  }
  cfg.calibration.samples = clamp(Math.round(+cfg.calibration.samples || 0), 0, 100000);
  // Версія моделі, проти якої зроблено калібрування (null = невідомо: до версіювання).
  const calModel = Math.round(+cfg.calibration.modelVersion);
  cfg.calibration.modelVersion = calModel >= 1 && calModel <= 1e6 ? calModel : null;
  cfg.calibration.updated = typeof cfg.calibration.updated === 'string' && cfg.calibration.updated.length <= 40 ? cfg.calibration.updated : null;
  cfg.calibration.excludeStartUp = cfg.calibration.excludeStartUp !== false;
  // Кольори йдуть у THREE.Color/CSS: лише #rrggbb, інше - значення за замовчуванням.
  for (const [k, def] of Object.entries(defaultConfig.colors)) {
    if (typeof def === 'string') cfg.colors[k] = typeof cfg.colors[k] === 'string' && COLOR_RE.test(cfg.colors[k]) ? cfg.colors[k] : def;
    else cfg.colors[k] = clamp(safeNum(cfg.colors[k], def), 0, 1);
  }
  cfg.room.purpose = CONFIG_ENUMS['room.purpose'].includes(cfg.room.purpose) ? cfg.room.purpose : 'room';
  cfg.room.inputMode = cfg.room.inputMode === 'area' ? 'area' : 'volume';
  cfg.room.volumeM3 = clamp(+cfg.room.volumeM3 || 60, 3, 1000);
  cfg.room.areaM2 = clamp(+cfg.room.areaM2 || 30, 2, 500);
  cfg.room.ceilingM = clamp(+cfg.room.ceilingM || 2.7, 2, 5);
  return cfg;
}

// Дверцята ПЕРЕКРИВАЮТЬ отвір на DOOR_OVERLAP_CM з кожного боку — інакше
// ущільнювальному шнуру нема до чого притискатись. Раніше було навпаки:
// openingW = doorW + 0.8, тобто отвір на 4 мм БІЛЬШИЙ за дверцята з кожного
// боку — стулка провалювалась усередину, а шнур по периметру отвору не
// затискався взагалі. Єдине джерело для 3D (stove-builder.js) і BOM (bom.js):
// обидва мають будувати той самий отвір.
export const DOOR_OVERLAP_CM = 1.5;

// steelCm передає викликач: у 3D товщина листа додатково обмежена габаритами.
export function doorOpening(cfg, steelCm) {
  const w = +cfg.dimensions.widthCm;
  const h = +cfg.dimensions.heightCm;
  const doorW = Math.max(20, Math.min(+cfg.door.widthCm, w - steelCm * 4));
  const doorH = Math.max(20, Math.min(+cfg.door.heightCm, h - steelCm * 4));
  const openingW = clamp(doorW - DOOR_OVERLAP_CM * 2, 10, Math.max(10, w - steelCm * 2));
  const openingH = clamp(doorH - DOOR_OVERLAP_CM * 2, 10, Math.max(10, h - steelCm * 2));
  const openingBottom = Math.max(steelCm, h * 0.48 - openingH / 2);
  const openingTop = Math.min(h - steelCm, openingBottom + openingH);
  const sideW = Math.max(steelCm, (w - openingW) / 2);
  return { doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW };
}

// Чи є в дверцятах скло. Без скла air-wash не потрібен і не робиться: ні щілини, ні козирка, заслінки, осі, кілець,
// ручки й отворів (BOM, 3D, DXF, шви), а у фізиці його площа дорівнює нулю.
export const hasDoorGlass = (cfg) => cfg?.door?.glass !== false;

// Розмір скла дверцят (без скла - суцільної панелі на його місці), см. Єдине джерело для BOM, 3D і ширини щілини air-wash.
export function doorGlassSize(cfg, steelCm) {
  const { doorW, doorH } = doorOpening(cfg, steelCm);
  const inset = +cfg.door.glassInsetCm;
  return { wCm: Math.max(1, doorW - inset * 2), hCm: Math.max(1, doorH - inset * 2) };
}

// Кутник опори бафля — рівнобокий профіль, а НЕ смужка завтовшки з лист.
// Полиця (leg) мусить дати опору ≥ 2×тепловий зазір + 10 мм (buildFitPlan/F2
// у production.js), інакше бафль провалюється при нагріві. L25×25×3 — типовий
// ряд для топок до ~120 см; на найбільших печах (140×120×180 і подібні) беремо
// L30×30×3, бо тепловий зазор там більший. Єдине джерело для 3D
// (stove-builder.js) і BOM (bom.js), щоб полиця в 3D і опора в кресленні збігались.
export function baffleAngleSizeCm(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const big = w >= 120 || d >= 100 || h >= 150;
  return { legCm: big ? 3 : 2.5, tCm: 0.3 };
}

// Геометрія ЗАДНЬОГО виходу — єдине джерело для 3D (stove-builder.js), BOM і
// креслення (bom.js), валідатора (validateConfig) та оптимізатора
// (physics-model.js:optimizeConfig). Комір мусить стояти ВИЩЕ поверненого
// бафля разом із refractory-плитою над ним і нижче кришки; якщо ці дві умови
// несумісні — fits === false, і задній вихід фізично неможливий (на корпусі
// 40 см — завжди, на 50 см — приблизно в половині випадків).
// Одиниці — сантиметри, початок координат — низ корпусу (без ніжок).
export function rearOutletLayout(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const steelMm = +cfg?.materials?.steelThicknessMm || 5;
  // Та сама формула товщини листа, що й у stove-builder.js: на малій печі
  // лист «підрізається» габаритами, інакше 8 мм у корпусі 30 см — це стіна.
  const steelT = Math.min(steelMm / 10, w / 6, d / 6, h / 8);
  const refrT = clamp(safeNum(cfg?.thermal?.baffleRefractoryThicknessCm, 3), 0, 8);
  const chimR = (+cfg?.chimney?.diameterCm || 15) / 2;
  const collarR = chimR * 1.08;
  const innerD = Math.max(10, d - steelT * 2);
  const gap = Math.min(+cfg?.baffle?.frontGapCm || 6, innerD * 0.45);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, +cfg?.baffle?.heightCm || 58));
  // Повернутий бафль піднімає свій ЗАДНІЙ край — саме він і заважає коміру.
  const tilt = Math.max(0, Math.sin((+cfg?.baffle?.angleDeg || 0) * Math.PI / 180)) * Math.max(8, innerD - gap) / 2;
  const minY = baffleY + tilt + steelT / 2 + refrT + collarR + 1;
  const yCm = Math.max(minY, h - steelT - collarR - 2);
  const connectorCm = clamp(Math.round(safeNum(cfg?.chimney?.connectorLengthCm, 30)), 15, 150);
  const teeH = chimR * 2.6;
  return {
    yCm, chimR, collarR, steelT, connectorCm, teeH,
    zBack: -d / 2,
    teeZ: -d / 2 - connectorCm,
    fits: yCm + collarR <= h - steelT,
  };
}

// ---------------------------------------------------------------------------
// SECONDARY: отвори поперечної труби під бафлем
// ---------------------------------------------------------------------------
// Площа вторинних отворів масштабується від ОБСЯГУ ТОПКИ: від нього ж залежить
// швидкість горіння, а отже й витрата повітря. 0.082 см²/л дає на Standard
// (топка ≈98 л) 8.0 см² — середина оцінки 6–10 см², яку дає баланс повітря:
// ≈2 кг/год дров × 6 кг повітря/кг × λ 2.2 ≈ 26 кг/год ≈ 22 м³/год, з них
// ~20 % крізь трубу secondary при ~1.6 м/с у отворі (решта — primary і
// air-wash, який у моделі теж рахується як вторинне повітря).
// Старе правило (1 % обсягу, стеля 4 см²) давало 15×Ø3 мм = 1.06 см², тобто
// 2.7 % площі ВСІХ входів повітря. Через це повзун secondary у Φ-тюнері рухав
// у моделі λ 2.01→2.46 — залізо з такими отворами цього дати не могло.
export const SECONDARY_AREA_PER_LITER_CM2 = 0.082;
// Свердла, якими це реально свердлять. Беремо НАЙМЕНШЕ, яким потрібна
// кількість отворів ще влазить в один ряд: багато дрібних струменів
// перемішують газ краще за кілька великих.
export const SECONDARY_DRILLS_CM = [0.3, 0.4, 0.5];
// Перемичка між отворами ≥ 1.2×Ø (крок ≥ 2.2×Ø): інакше труба Ø32×1.5 рветься
// по ряду отворів. Понад два ряди не робимо — це вже не труба, а решето.
const HOLE_PITCH_FACTOR = 2.2;
const MAX_HOLE_ROWS = 2;

// Довжина поперечної труби — та сама формула, що в 3D (stove-builder.js),
// щоб BOM, 3D і підбір отворів рахували один і той самий ряд.
export function secondaryTubeLengthCm(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const steelT = Math.min((+cfg?.materials?.steelThicknessMm || 5) / 10, w / 6, d / 6, h / 8);
  return clamp(Math.max(10, w - steelT * 2) * 0.9, 16, 120);
}

// Підбір отворів під топку: найменше свердло, яким потрібна площа ще влазить
// в один ряд; якщо не влазить і найбільшим — два ряди.
export function sizeSecondaryHoles(fireboxLiters, tubeLenCm) {
  const target = clamp(safeNum(fireboxLiters, 40) * SECONDARY_AREA_PER_LITER_CM2, 0.8, 60);
  const len = clamp(safeNum(tubeLenCm, 60), 16, 120);
  const last = SECONDARY_DRILLS_CM[SECONDARY_DRILLS_CM.length - 1];
  let pick = { holeCount: 8, holeDiameterCm: last };
  for (const dia of SECONDARY_DRILLS_CM) {
    const perRow = Math.max(4, Math.floor(len / (dia * HOLE_PITCH_FACTOR)));
    const count = Math.max(8, Math.round(target / (PI_C * (dia / 2) ** 2)));
    pick = { holeCount: Math.min(count, perRow * MAX_HOLE_ROWS), holeDiameterCm: dia };
    if (count <= perRow || dia === last) break;
  }
  return pick;
}

// Розкладка отворів для 3D і BOM (скільки рядів, який крок).
export function secondaryHolePattern(cfg) {
  const diaCm = clamp(safeNum(cfg?.secondaryAir?.holeDiameterCm, 0.4), 0.25, 5);
  const count = clamp(Math.round(safeNum(cfg?.secondaryAir?.holeCount, 10)), 8, 240);
  const tubeLenCm = secondaryTubeLengthCm(cfg);
  const perRowMax = Math.max(4, Math.floor(tubeLenCm / (diaCm * HOLE_PITCH_FACTOR)));
  const rows = Math.min(MAX_HOLE_ROWS, Math.max(1, Math.ceil(count / perRowMax)));
  const perRow = Math.ceil(count / rows);
  return {
    count, diaCm, rows, perRow, tubeLenCm,
    pitchCm: tubeLenCm / Math.max(1, perRow),
    areaCm2: PI_C * (diaCm / 2) ** 2 * count,
  };
}

// ---------------------------------------------------------------------------
// НИЖНІЙ ВХІД SECONDARY — канал під днищем (варіант «канал», не лоток)
// ---------------------------------------------------------------------------
// Ніжки лишаються привареними до 5-мм ДНИЩА: канал проходить МІЖ ними, а не
// під ними. Суцільний лоток на весь слід печі відкинуто свідомо — ніжка,
// приварена до 2-мм листа лотка, дає під ~780 Н (маса печі /4) згинні
// ~170–290 МПа в листі, тобто межу текучості S235 ще до нагріву й динаміки.
// Канал: поздовжній профіль по осі печі від передньої щілини назад +
// поперечний колектор уздовж задньої кромки, з якого повітря йде крізь два
// отвори в днищі в наявні стояки і далі в наявну поперечну трубу під бафлем.
// ПІДІГРІВ у каналі (оцінка +20…90 °C) НЕ моделюється: нових коефіцієнтів
// для нього немає, а на стелі combustionEff = 92 він лише підняв би втрати
// в трубі. Див. REPORT §7.
export const LEG_SIZE_CM = 5;   // профільна труба 50×50 (stove-builder + BOM)
export const LEG_INSET_CM = 6;  // центр ніжки від краю корпусу
// Механічний упор повзуна: нижче 20 % вторинне горіння задихається.
export const INTAKE_MIN_STOP_PCT = 20;
// Щілина = сталий множник від площі отворів. Мінімальної ширини НЕМАЄ
// навмисно: у попередній специфікації поріг 1.5 см давав співвідношення
// щілина/отвори 3.0 на compact і 1.5 на workshop, тобто однакові відсотки
// повзуна означали різне на різних печах. При 1.5× щілина коштує ~17 % витрати
// на повністю відкритому повзуні (послідовні опори ∝ 1/A²).
export const INTAKE_SLOT_RATIO = 1.5;

const rectOf = (cx, cz, sx, sz) => ({ x0: cx - sx / 2, x1: cx + sx / 2, z0: cz - sz / 2, z1: cz + sz / 2 });
const rectsOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const rectInside = (outer, inner, tol = 0.01) =>
  inner.x0 >= outer.x0 - tol && inner.x1 <= outer.x1 + tol && inner.z0 >= outer.z0 - tol && inner.z1 <= outer.z1 + tol;

// Слід ніжок у плані (початок координат — центр печі, як у stove-builder).
export function legFootprints(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  if (!(+cfg?.dimensions?.legHeightCm > 0)) return [];
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) =>
    rectOf(sx * (w / 2 - LEG_INSET_CM), sz * (d / 2 - LEG_INSET_CM), LEG_SIZE_CM, LEG_SIZE_CM));
}

// Люк чистки в задній панелі: центр по висоті й радіуси отвору та кришки (см).
// Єдине джерело для 3D (stove-builder.js) і розкладки DXF (bom.js). steelCm
// передає викликач (у 3D лист додатково обмежений габаритами).
export function cleanoutPortLayout(cfg, steelCm) {
  const h = +cfg.dimensions.heightCm;
  const baffleY = Math.max(steelCm * 4, Math.min(h - steelCm * 2, +cfg.baffle.heightCm));
  return { yCm: Math.max(28, baffleY - 8), rCm: 3.4, capRCm: 4.1 };
}

// Два овальні отвори primary в передній панелі під дверима (см): висота центра
// від низу панелі, розміри овала, зсув від осі, а також розмір ковзної заслінки
// над ними (gateWCm x gateHCm). Єдине джерело для 3D, BOM і DXF: рядок BOM
// «Primary — 2 овальні отвори + заслінка» має розмір саме цієї заслінки.
//
// Заслінка - ОДНА пластина на обидва овали, 3 мм, рухається ВГОРУ. Вужча пластина з горизонтальним ходом не могла
// закрити два отвори разом (щонайменше половина припливу завжди лишалась відкритою). Відкривання вгору обрано
// навмисно: якщо фіксатор ослабне, вага опускає пластину на НИЖНІЙ УПОР (положення «закрито»), а не розганяє піч.
// Без упора пластина випала б із напрямних і відкрила отвори, тому упор - обовʼязкова деталь.
export const PRIMARY_GATE_OVERLAP_CM = 0.6; // нахлест пластини на край отвору з кожного боку
export const AIR_PLATE_T_CM = 0.3;          // товщина повітряних заслінок і козирка air-wash
export const PRIMARY_GUIDE_TAIL_CM = 0.5;   // виступ напрямних нижче закритої пластини
export const PRIMARY_STOP_H_CM = 1.0;       // нижній упор: висота смуги
export const PRIMARY_STOP_T_CM = 0.4;       // нижній упор: товщина (як прокладка напрямних)
export const AIR_WASH_SLOT_H_CM = 2.0;      // висота вхідної щілини над дверцятами (рішення власника: 2 см досить навіть для великого скла)
export const AIR_WASH_SLOT_SIDE_CM = 1.0;   // щілина ширша за скло на стільки з кожного боку
export const AIR_WASH_HOOD_SIDE_CM = 1.5;   // козирок ширший за щілину на стільки з кожного боку (боковинки - всередині профілю по краях)
export const AIR_WASH_WALL_GAP_CM = 0.2;    // найменший зазор між краєм козирка й боковиною печі
export const AIR_WASH_HOOD_OUT_CM = 2.5;    // виступ козирка від внутрішньої грані передньої панелі, зовні (рішення власника)
export const AIR_WASH_HOOD_DROP_CM = 1.0;   // стінка козирка закінчується на стільки нижче нижнього краю щілини
export const AIR_WASH_HOOD_RISE_CM = 0.8;   // внутрішня грань полиці козирка над центром осі (над кільцями Ø12 лишається 2 мм)
export const AIR_WASH_BEND_R_CM = 0.3;      // внутрішній радіус згину козирка (для розгортки)
export const AIR_WASH_BEND_K = 0.44;        // коефіцієнт нейтральної лінії (K) при згині; перевірити під свій листогиб
export const AIR_WASH_RIB_H_CM = 0.5;       // ребро жорсткості довгої заслінки (лише в нотатці BOM): найбільша висота
export const AIR_WASH_COLLAR_W_CM = 0.6;    // упорне кільце на осі (покупне, зі стопорним гвинтом): ширина
export const AIR_WASH_COLLAR_OD_CM = 1.2;   // зовнішній діаметр; отвір = AIR_WASH_ROD_D_CM
export const AIR_WASH_COLLAR_PLAY_CM = 0.05; // осьовий люфт між кільцем і боковинкою козирка (з кожного боку)
export const AIR_WASH_ROD_D_CM = 0.8;       // вісь заслінки air-wash (пруток)
export const AIR_WASH_ROD_BACK_CM = 0.7;    // вісь за внутрішньою гранню передньої панелі
export const HEAT_SHIELD_OFFSET_CM = 3.2;   // тепловий екран: відстань від стінки печі до середини листа

export function primaryOvalLayout(cfg, steelCm) {
  const { openingW, openingBottom } = doorOpening(cfg, steelCm);
  const yCm = clamp(openingBottom * 0.45, steelCm * 3, 20);
  const ovalWCm = clamp(openingW * 0.26, 4, 12);
  const ovalHCm = clamp(yCm * 0.5, 1.6, 3.0);
  const xCm = openingW * 0.2;
  const overlapCm = PRIMARY_GATE_OVERLAP_CM;
  return {
    yCm, ovalWCm, ovalHCm, xCm, openingW, openingBottom, overlapCm,
    gateWCm: 2 * xCm + ovalWCm + 2 * overlapCm, gateHCm: ovalHCm + 2 * overlapCm, gateTCm: AIR_PLATE_T_CM,
    travelCm: ovalHCm + overlapCm,
    // Нижній упор під закритою пластиною, між прокладками напрямних.
    stopWCm: 2 * xCm + ovalWCm + 2 * overlapCm + 0.2, stopHCm: PRIMARY_STOP_H_CM, stopTCm: PRIMARY_STOP_T_CM,
    stopYCm: yCm - (ovalHCm + 2 * overlapCm) / 2 - PRIMARY_STOP_H_CM / 2,
    // Напрямні: від 5 мм нижче закритої пластини до верхнього краю відкритої (вище не виступають: там рама дверцят).
    guideHCm: (ovalHCm + 2 * overlapCm) + (ovalHCm + overlapCm) + PRIMARY_GUIDE_TAIL_CM,
    guideYCm: yCm + (ovalHCm + overlapCm - PRIMARY_GUIDE_TAIL_CM) / 2,
  };
}

// Підйом заслінки над положенням «закрито»: 0 % - лежить на отворах із нахлестом; інакше нахлест вибрано і
// відкрита ВИСОТА отвору дорівнює openPct від його висоти (площа еліпса при цьому близька до того самого відсотка).
export function primaryGateLiftCm(layout, openPct) {
  const pct = clamp(safeNum(openPct, 0), 0, 100);
  return pct > 0 ? layout.overlapCm + layout.ovalHCm * (pct / 100) : 0;
}

// Заслінка вторинного повітря перед трубою: розмір деталі той самий у 3D і в BOM.
export function secondaryDamperLayout(cfg) {
  const chW = safeNum(cfg?.secondaryAir?.channelWidthCm, 5);
  const tubeR = clamp(chW * 0.14, 0.8, 1.5);
  const housingCm = clamp(tubeR * 3.2, 3, 6);
  return { tubeR, housingCm, flapCm: housingCm * 0.85, tCm: AIR_PLATE_T_CM };
}

// Задні підігрівальні стояки: довжина короба та сама у 3D і в BOM. Стояк не може бути вищим за поперечну трубу
// під бафлем, тому preheatLengthCm тут лише верхня межа.
export function secondaryRiserLayout(cfg) {
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, h = +cfg.dimensions.heightCm;
  const steelT = Math.min(cfg.materials.steelThicknessMm / 10, w / 6, d / 6, h / 8);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, cfg.baffle.heightCm));
  const secTubeY = Math.max(18, baffleY - clamp(baffleY * 0.12, 3, 6));
  const riserH = Math.max(10, Math.min(cfg.secondaryAir.preheatLengthCm, secTubeY - 8));
  // З нижнім входом стояк стоїть на днищі (над отвором, крізь який його годує канал), без нього - висить на 8 см.
  const y0 = bottomIntakeGeometry(cfg).buildable ? steelT : 8;
  return { secTubeY, riserH, y0, lenCm: 8 + riserH - y0 };
}

// Висота димової полиці - одна формула для 3D, BOM і перевірки, що козирок air-wash під нею вміщується.
export function smokeHoodY(cfg, steelCm) {
  const h = +cfg.dimensions.heightCm;
  const baffleY = Math.max(steelCm * 4, Math.min(h - steelCm * 2, cfg.baffle.heightCm));
  return Math.min(h - steelCm * 2, Math.max(baffleY + steelCm * 6, h * 0.82));
}

// Air-wash: довга щілина в передній панелі над дверцятами; за нею всередині топки поворотна заслінка, приварена верхнім
// краєм до осі (вісь проходить крізь боковинки козирка й обидві боковини печі, ручка праворуч). Над заслінкою - козирок
// (рішення власника): одна гнута Г-подібна деталь - горизонтальна полиця від панелі вглиб топки й стінка вниз, що
// закінчується на AIR_WASH_HOOD_DROP_CM нижче щілини; нижньої губи немає. Боковинки з отвором під вісь - усередині
// профілю. Закрита заслінка звисає й перекриває щілину; поворот осі відводить її назад, доки дальній кут не впреться
// в стінку козирка (окремого упора немає): це flapMaxDeg, тобто 100 % повзунка. Між торцями заслінки й боковинками на
// осі стоять два упорні кільця. Щілина ширша за скло (AIR_WASH_SLOT_SIDE_CM з боку), а коли козирок не вміщується між
// боковинами печі, щілину обрізано. airWash.slotWidthPct на деталі НЕ впливає (лишився тільки в розрахунку фізики).
// Переріз козирка, щілини й заслінки сталий: не залежить ні від режиму горіння, ні від розміру печі. Дверцята без скла: null.
export function airWashLayout(cfg, steelCm) {
  if (!hasDoorGlass(cfg)) return null;
  const w = +cfg.dimensions.widthCm, h = +cfg.dimensions.heightCm, d = +cfg.dimensions.depthCm;
  const { openingTop } = doorOpening(cfg, steelCm);
  // Щілина мусить бути вище дверцят (вони перекривають отвір на DOOR_OVERLAP_CM) із запасом 8 мм.
  const fitW = w - steelCm * 2 - AIR_WASH_WALL_GAP_CM * 2 - AIR_WASH_HOOD_SIDE_CM * 2; // найширша щілина, з якою козирок входить у топку
  const slotWCm = Math.min(doorGlassSize(cfg, steelCm).wCm + AIR_WASH_SLOT_SIDE_CM * 2, fitW);
  const slotHCm = AIR_WASH_SLOT_H_CM;
  const slotBottomY = openingTop + DOOR_OVERLAP_CM + 0.8;
  const slotYCm = slotBottomY + slotHCm / 2;
  const rodDCm = AIR_WASH_ROD_D_CM, rodBackCm = AIR_WASH_ROD_BACK_CM;
  const rodYCm = slotBottomY + slotHCm + 0.5;
  const flapHCm = rodYCm - (slotBottomY - 0.4);              // перекриває щілину на 4 мм знизу
  const wallTCm = AIR_PLATE_T_CM;
  // Козирок у перерізі збоку, відлік від внутрішньої грані панелі: полиця виступає на hoodOutCm, стінка стоїть на її кінці.
  const hoodOutCm = AIR_WASH_HOOD_OUT_CM;
  const hoodInnerDCm = hoodOutCm - wallTCm;                  // до внутрішньої грані стінки
  const hoodBottomY = slotBottomY - AIR_WASH_HOOD_DROP_CM;
  const hoodInnerTopY = rodYCm + AIR_WASH_HOOD_RISE_CM;      // нижня грань полиці
  const hoodTopY = hoodInnerTopY + wallTCm;
  // Заслінка стоїть перед віссю (z від rodD/2 до rodD/2 + wallT у бік панелі), тож найдалі вглиб топки сягає її нижній
  // край з боку топки: rodBack + flapH·sin(a) - (rodD/2)·cos(a). Найбільший кут - коли це дорівнює глибині до стінки.
  const flapNearCm = rodDCm / 2;
  const maxRad = Math.atan2(flapNearCm, flapHCm) + Math.asin((hoodInnerDCm - rodBackCm) / Math.hypot(flapHCm, flapNearCm));
  // Ребро жорсткості заввишки AIR_WASH_RIB_H_CM на грані з боку топки не заважає найбільшому куту, лише коли воно
  // не нижче за ribFromEdgeCm від нижнього краю заслінки.
  const ribReachCm = (hoodInnerDCm - rodBackCm + (flapNearCm - AIR_WASH_RIB_H_CM) * Math.cos(maxRad)) / Math.sin(maxRad);
  // Розгортка: одна деталь з одним згином 90° (внутрішній радіус AIR_WASH_BEND_R_CM, нейтральна лінія K = AIR_WASH_BEND_K).
  const setbackCm = AIR_WASH_BEND_R_CM + wallTCm;                                      // зовнішнє відступання (tan 45° = 1)
  const bendArcCm = (Math.PI / 2) * (AIR_WASH_BEND_R_CM + AIR_WASH_BEND_K * wallTCm);  // довжина нейтральної лінії в згині
  const hoodWCm = slotWCm + AIR_WASH_HOOD_SIDE_CM * 2;
  const handleXCm = w / 2 + (cfg.visibility?.shields ? HEAT_SHIELD_OFFSET_CM + 1.8 : 1.6);
  return {
    wallTCm,
    hoodWCm,                                   // ширина козирка (полиці й стінки)
    hoodOutCm, hoodInnerDCm, hoodBottomY, hoodInnerTopY, hoodTopY,
    hoodFlatCm: hoodOutCm + (hoodTopY - hoodBottomY) - (2 * setbackCm - bendArcCm), // розгортка (висота заготовки)
    hoodBendCm: hoodOutCm - setbackCm + bendArcCm / 2,                              // лінія згину від краю біля панелі
    sideWCm: hoodInnerDCm, sideHCm: hoodInnerTopY - hoodBottomY,                    // боковинки всередині профілю
    slotWCm, slotHCm, slotYCm, slotBottomY,
    rodYCm, rodDCm, rodBackCm, holeRCm: rodDCm / 2 + 0.1,
    // Ручка на правому кінці осі. З тепловими екранами вісь подовжено, щоб ручка стояла ЗОВНІ правого екрана:
    // інакше вона затиснута між боковиною й екраном. Лівий кінець виступає на 2 см.
    handleXCm, rodLenCm: w / 2 + 2 + handleXCm + 0.4, rodCenterXCm: (handleXCm + 0.4 - (w / 2 + 2)) / 2,
    flapWCm: slotWCm + 1, flapHCm,                             // перекриває щілину на 5 мм з боків і 4 мм знизу
    flapMaxDeg: maxRad * 180 / Math.PI,                        // кут заслінки при 100 %: дальній кут торкається стінки
    ribFromEdgeCm: flapHCm - ribReachCm,
    // Упорні кільця: біля боковинок козирка (люфт AIR_WASH_COLLAR_PLAY_CM), x - центр правого кільця.
    collarXCm: hoodWCm / 2 - wallTCm - AIR_WASH_COLLAR_PLAY_CM - AIR_WASH_COLLAR_W_CM / 2,
    collarWCm: AIR_WASH_COLLAR_W_CM, collarODCm: AIR_WASH_COLLAR_OD_CM, collarPlayCm: AIR_WASH_COLLAR_PLAY_CM,
    // false - над дверцятами замало місця: козирок заходить у димову полицю (дотик, перетин до 0,2 мм, - як із бафлем).
    underShelf: hoodTopY <= smokeHoodY(cfg, steelCm) - steelCm / 2 + 0.02,
    aboveDoorOk: h - slotBottomY - slotHCm >= 1,
    // false - з низькими дверцятами козирок опускається на бафль або плиту над ним.
    clearOfBaffle: !hoodHitsBaffle(cfg, steelCm, hoodBottomY, hoodTopY, d / 2 - steelCm - hoodOutCm),
  };
}

// Чи перетинає козирок air-wash (від yBottom до yTop, від zBack до передньої панелі) бафль або вогнетривку плиту над ним.
// Переріз збоку: козирок із боковинками - прямокутник, бафль і плита - нахилені смуги тих самих розмірів і положень,
// що в stove-builder.js. Дотик (перетин до 0,2 мм) колізією не вважається.
function hoodHitsBaffle(cfg, steelCm, yBottom, yTop, zBack) {
  const h = +cfg.dimensions.heightCm, d = +cfg.dimensions.depthCm;
  const innerD = Math.max(10, d - steelCm * 2);
  const gap = Math.min(+cfg.baffle.frontGapCm, innerD * 0.45);
  const halfL = Math.max(8, innerD - gap) / 2;
  const baffleY = Math.max(steelCm * 4, Math.min(h - steelCm * 2, cfg.baffle.heightCm));
  const refr = cfg.thermal?.baffleRefractoryThicknessCm;
  const refrT = clamp(refr == null ? 3 : +refr, 0, 8);
  const a = (+cfg.baffle.angleDeg || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const box = [[yBottom, zBack], [yBottom, d / 2 - steelCm], [yTop, zBack], [yTop, d / 2 - steelCm]];
  const axes = [[1, 0], [0, 1], [c, s], [-s, c]];
  const span = (pts, [ay, az]) => { const p = pts.map(([y, z]) => y * ay + z * az); return [Math.min(...p), Math.max(...p)]; };
  const strips = [[baffleY, steelCm]];
  if (refrT > 0) strips.push([baffleY + steelCm / 2 + refrT / 2, refrT]);
  return strips.some(([cy, t]) => {
    const strip = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([i, j]) => [cy + i * (t / 2) * c - j * halfL * s, -gap / 2 + i * (t / 2) * s + j * halfL * c]);
    return axes.every((axis) => { const [a0, a1] = span(box, axis), [b0, b1] = span(strip, axis); return Math.min(a1, b1) - Math.max(a0, b0) > 0.02; });
  });
}

// Єдине джерело геометрії нижнього входу для 3D, BOM, фізики й валідатора.
export function bottomIntakeGeometry(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const legH = Math.max(0, safeNum(cfg?.dimensions?.legHeightCm, 0));
  const steelT = Math.min((+cfg?.materials?.steelThicknessMm || 5) / 10, w / 6, d / 6, h / 8);
  const chW = clamp(safeNum(cfg?.secondaryAir?.channelWidthCm, 5), 2, 12);
  const chD = clamp(safeNum(cfg?.secondaryAir?.channelDepthCm, 4), 2, 10);
  const manifoldH = clamp(safeNum(cfg?.secondaryAir?.manifoldHeightCm, 4), 2, 10);
  const enabled = cfg?.secondaryAir?.bottomIntake !== false;
  const holesCm2 = secondaryHolePattern(cfg).areaCm2;
  const targetSlotCm2 = holesCm2 * INTAKE_SLOT_RATIO;

  // Глибину поперечного колектора задає НІЖКА: він мусить пройти позаду неї.
  // 6 − 2.5 − 0.5 = 3.0 см вільної смуги вздовж задньої кромки.
  const ductD = Math.max(1, LEG_INSET_CM - LEG_SIZE_CM / 2 - 0.5);
  // Під днищем лишаємо ≥2 см просвіту до підлоги (тепловий зазор, чистка).
  const maxDuctH = Math.min(8, legH - 2);
  const buildable = enabled && maxDuctH >= 2.5 && ductD > steelT + 0.5 && w > 24;
  // Два плеча колектора мають разом пропустити щілину, тож висота профілю
  // рахується від потрібної площі, а не береться «на око».
  const ductH = buildable ? clamp(Math.max(manifoldH, targetSlotCm2 / (2 * ductD)), 2.5, maxDuctH) : 0;
  const slotH = buildable ? clamp(ductH - 1, 0.8, 2.5) : 0;
  const maxDuctW = Math.max(3, w - (LEG_INSET_CM + LEG_SIZE_CM / 2) * 2 - 1);
  const wantW = buildable ? Math.max(targetSlotCm2 / slotH + 2, targetSlotCm2 * 1.2 / ductH) : 0;
  const ductW = buildable ? clamp(wantW, 4, maxDuctW) : 0;
  // Щілина не ширша за передній торець каналу (по 1 см на борт).
  const slotW = buildable ? Math.max(0.5, Math.min(targetSlotCm2 / slotH, ductW - 2)) : 0;
  const slotAreaCm2 = buildable ? slotW * slotH : 0;
  const armAreaCm2 = buildable ? 2 * ductD * ductH : 0;
  const ductAreaCm2 = buildable ? ductW * ductH : 0;

  const innerW = Math.max(10, w - steelT * 2);
  const innerD = Math.max(10, d - steelT * 2);
  const riserX = Math.max(2, innerW / 2 - chW / 2 - 1);
  const riserZ = -innerD / 2 + chD / 2;
  // Отвір у днищі під стояком — перетин сліду стояка й сліду колектора.
  // Саме тому колектор тиснеться до задньої кромки: слід ніжки починається
  // на 3.5 см від неї, а отвір закінчується на 3.0 см.
  const holeDepth = Math.max(0, ductD - steelT);
  const holeZ = -d / 2 + (steelT + ductD) / 2;
  const holeW = Math.max(1, chW - 1);
  const armHalfW = riserX + chW / 2;
  // Вузьке місце шляху. Враховуємо ВСІ перерізи: щілину, канал, колектор,
  // два вікна в днищі під стояками і самі стояки. Якщо найвужчий менший за
  // отвори труби — потік задає канал, а не отвори, і «повзун керує вторинним
  // повітрям» перестає бути правдою.
  const windowsCm2 = buildable ? 2 * holeW * holeDepth : 0;
  const risersCm2 = buildable ? 2 * chW * chD : 0;
  const fixedPathCm2 = buildable ? Math.min(armAreaCm2, ductAreaCm2, windowsCm2, risersCm2) : 0;
  const minPathCm2 = buildable ? Math.min(slotAreaCm2, fixedPathCm2) : 0;

  return {
    enabled, buildable,
    ductW: round1(ductW), ductH: round1(ductH), ductD: round1(ductD),
    ductLenCm: round1(buildable ? d - ductD : 0),
    armSpanCm: round1(buildable ? armHalfW * 2 : 0),
    slotW: round1(slotW), slotH: round1(slotH),
    slotAreaCm2: round2(slotAreaCm2), targetSlotCm2: round2(targetSlotCm2),
    holesCm2: round2(holesCm2),
    armAreaCm2: round2(armAreaCm2), ductAreaCm2: round2(ductAreaCm2), windowsCm2: round2(windowsCm2), risersCm2: round2(risersCm2),
    fixedPathCm2: round2(fixedPathCm2), minPathCm2: round2(minPathCm2),
    choked: buildable && minPathCm2 + 0.01 < holesCm2,
    groundClearCm: round1(Math.max(0, legH - ductH)),
    riserX, riserZ, holeW, holeDepth, holeZ, armHalfW, steelT,
  };
}

// Перевірка колізій у плані: канал проти ніжок, отвори в днищі проти ніжок,
// отвори всередині слідів стояка й колектора. Порожній масив — усе чисто.
// Ніжки НЕ рухаємо (вони тримають піч) — рухається канал.
export function bottomIntakeCollisions(cfg) {
  const g = bottomIntakeGeometry(cfg);
  if (!g.buildable) return [];
  const d = +cfg?.dimensions?.depthCm || 55;
  const issues = [];
  const duct = { x0: -g.ductW / 2, x1: g.ductW / 2, z0: -d / 2 + g.ductD, z1: d / 2 };
  const arm = { x0: -g.armHalfW, x1: g.armHalfW, z0: -d / 2, z1: -d / 2 + g.ductD };
  const holes = [-g.riserX, g.riserX].map((x) => rectOf(x, g.holeZ, g.holeW, g.holeDepth));
  const risers = [-g.riserX, g.riserX].map((x) => rectOf(x, g.riserZ,
    clamp(safeNum(cfg?.secondaryAir?.channelWidthCm, 5), 2, 12),
    clamp(safeNum(cfg?.secondaryAir?.channelDepthCm, 4), 2, 10)));
  for (const [i, leg] of legFootprints(cfg).entries()) {
    if (rectsOverlap(duct, leg)) issues.push(`duct×leg${i}`);
    if (rectsOverlap(arm, leg)) issues.push(`arm×leg${i}`);
    for (const [j, hole] of holes.entries()) if (rectsOverlap(hole, leg)) issues.push(`hole${j}×leg${i}`);
  }
  for (const [j, hole] of holes.entries()) {
    if (!rectInside(arm, hole)) issues.push(`hole${j}⊄arm`);
    if (!rectInside(risers[j], hole)) issues.push(`hole${j}⊄riser`);
    if (hole.z1 - hole.z0 < 0.8 || hole.x1 - hole.x0 < 0.8) issues.push(`hole${j}_tiny`);
  }
  return issues;
}

export function saveConfig(cfg) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
}

export function applyModelPreset(cfg, presetName) {
  const preset = MODEL_PRESETS[presetName];
  if (!preset) return cfg;
  const merged = deepMerge(cfg, preset.patch);
  // Готова модель обирає дверцята так само навмисно, як і ручний слайдер —
  // цей розмір стає новим "бажаним" (див. door.preferredWidthCm/HeightCm).
  if (preset.patch.door) {
    merged.door.preferredWidthCm = merged.door.widthCm;
    merged.door.preferredHeightCm = merged.door.heightCm;
  }
  return normalizeConfig(merged);
}

export function validateConfig(cfg) {
  const errors = [];
  const warnings = [];
  const steelCm = cfg.materials.steelThicknessMm / 10;
  const usableW = cfg.dimensions.widthCm - steelCm * 4;
  const usableH = cfg.dimensions.heightCm - steelCm * 4;
  const doorW = cfg.door.widthCm;
  const doorH = cfg.door.heightCm;
  const primarySpan = (cfg.primaryAir.holeCount - 1) * cfg.primaryAir.holeSpacingCm;

  if (doorW > usableW) errors.push({ code: 'DOOR_TOO_WIDE', values: { doorW, usableW } });
  if (doorH > usableH) errors.push({ code: 'DOOR_TOO_HIGH', values: { doorH, usableH } });
  if (cfg.baffle.heightCm >= cfg.dimensions.heightCm - steelCm * 3) {
    errors.push({ code: 'BAFFLE_TOO_HIGH', values: { height: cfg.baffle.heightCm } });
  }
  if (primarySpan + cfg.primaryAir.holeDiameterCm > usableW) {
    errors.push({ code: 'PRIMARY_OUTSIDE', values: { span: primarySpan } });
  }
  if (cfg.baffle.frontGapCm >= cfg.dimensions.depthCm * 0.45) {
    warnings.push({ code: 'BAFFLE_GAP_LARGE', values: { gap: cfg.baffle.frontGapCm } });
  }
  // Двостороння перевірка димоходу: замала труба (ризик CO/димлення) і завелика (креозот).
  const thermalFlue = cfg.thermal || {};
  const insFlue = thermalFlue.insulationThicknessCm == null ? 3 : +thermalFlue.insulationThicknessCm;
  const linerFlue = cfg.materials.firebrickThicknessCm + insFlue;
  const fbW = Math.max(10, cfg.dimensions.widthCm - steelCm * 2 - linerFlue * 2);
  const fbD = Math.max(10, cfg.dimensions.depthCm - steelCm * 2 - linerFlue * 2);
  const fbH = Math.max(10, Math.min(cfg.baffle.heightCm, cfg.dimensions.heightCm) - steelCm - linerFlue);
  const flueLiters = (fbW * fbD * fbH) / 1000;
  const flueDiaCm = cfg.chimney.diameterCm + steelCm; // внутрішній Ø (труба + стінка)
  const flueMinCm = Math.max(10, Math.min(18, 11 + flueLiters * 0.03));
  const flueMaxCm = Math.max(14, Math.min(25, 17 + flueLiters * 0.05));
  if (flueDiaCm < flueMinCm) {
    warnings.push({ code: 'CHIMNEY_NARROW', values: { diameter: cfg.chimney.diameterCm, min: +flueMinCm.toFixed(1) } });
  }
  if (flueDiaCm > flueMaxCm) {
    warnings.push({ code: 'CHIMNEY_LARGE', values: { diameter: cfg.chimney.diameterCm, max: +flueMaxCm.toFixed(1) } });
  }
  if (cfg.materials.firebrickThicknessCm > Math.min(cfg.dimensions.widthCm, cfg.dimensions.depthCm) / 8) {
    warnings.push({ code: 'LINING_THICK', values: { thickness: cfg.materials.firebrickThicknessCm } });
  }

  // Колізій-перевірки шарів на крайніх значеннях.
  const thermal = cfg.thermal || {};
  const insT = thermal.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm;
  const refrT = thermal.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm;
  const linerCm = cfg.materials.firebrickThicknessCm + insT;
  const innerW = cfg.dimensions.widthCm - steelCm * 2 - linerCm * 2;
  const innerD = cfg.dimensions.depthCm - steelCm * 2 - linerCm * 2;
  if (innerW < 8 || innerD < 8) {
    errors.push({ code: 'LINER_OVERFILL', values: { innerW: +innerW.toFixed(1), innerD: +innerD.toFixed(1) } });
  }
  if (cfg.baffle.heightCm + refrT >= cfg.dimensions.heightCm - steelCm * 2) {
    errors.push({ code: 'BAFFLE_REFRACTORY_HIGH', values: { height: cfg.baffle.heightCm, refractory: refrT } });
  }
  if (cfg.secondaryAir.channelWidthCm * 2 + 6 > innerW) {
    warnings.push({ code: 'SECONDARY_CHANNEL_WIDE', values: { width: cfg.secondaryAir.channelWidthCm, innerW: +innerW.toFixed(1) } });
  }
  if (hasDoorGlass(cfg) && cfg.airWash.channelWidthCm * 2 + cfg.door.widthCm > Math.max(innerW, 10) + 4) {
    warnings.push({ code: 'AIRWASH_CHANNEL_WIDE', values: { width: cfg.airWash.channelWidthCm, door: cfg.door.widthCm } });
  }
  // Козирок air-wash фізично не вміщується: піч із такими дверцятами в залізі не скласти. Дверцята без скла: козирка немає.
  const wash = airWashLayout(cfg, steelCm);
  if (wash && !wash.underShelf) warnings.push({ code: 'AIRWASH_HITS_SHELF', values: { door: cfg.door.heightCm } });
  if (wash && !wash.clearOfBaffle) warnings.push({ code: 'AIRWASH_HITS_BAFFLE', values: { door: cfg.door.heightCm } });
  const hoodDepth = (cfg.dimensions.depthCm / 2 - steelCm) - (cfg.chimney.diameterCm / 2 * 1.08) - 1.5 - (-cfg.dimensions.depthCm * 0.2);
  if (hoodDepth < 5) warnings.push({ code: 'GAS_HOOD_TIGHT', values: { depth: +hoodDepth.toFixed(1) } });

  // Нижній вхід secondary. Це ПОПЕРЕДЖЕННЯ, а не помилка: піч без каналу
  // лишається валідною (secondary живиться, як і раніше, з-під днища), просто
  // повзуна на фасаді не буде.
  const intake = bottomIntakeGeometry(cfg);
  if (intake.enabled && !intake.buildable) {
    warnings.push({ code: 'BOTTOM_INTAKE_NO_ROOM', values: { legs: cfg.dimensions.legHeightCm, need: 4.5 } });
  }
  // Канал вужчий за самі отвори: витрату задає канал, а не повзун.
  if (intake.buildable && intake.choked) {
    warnings.push({ code: 'BOTTOM_INTAKE_CHOKED', values: { area: intake.minPathCm2, need: intake.holesCm2 } });
  }

  // Задній вихід: комір мусить фізично влізти між бафлем і кришкою.
  // Помилка (а не мовчазна підміна на 'top'), щоб користувач бачив причину.
  const rear = rearOutletLayout(cfg);
  if (cfg.chimney.outlet === 'rear' && !rear.fits) {
    errors.push({ code: 'REAR_OUTLET_NO_ROOM', values: { height: cfg.dimensions.heightCm, need: +(rear.yCm + rear.collarR + steelCm).toFixed(1) } });
  }
  // Довжину патрубка відносно практичної рекомендації (~0.4 м) перевіряє PhysicsModel
  // (попередження CONNECTOR_LONG); тут його НЕ дублюємо — інакше панель показувала
  // те саме двічі.
  // Задній тепловий екран доводиться обрізати під комір — у цьому місці
  // одностінна труба лишається без екрана, тож потрібен відступ від стіни.
  if (cfg.chimney.outlet === 'rear' && cfg.visibility && cfg.visibility.shields) {
    warnings.push({ code: 'REAR_SHIELD_CUT', values: { y: +rear.yCm.toFixed(1) } });
  }
  return { valid: errors.length === 0, errors, warnings };
}

// Посилання НЕ несе калібрування автора: воно множило потужність одержувача без
// його відома. Калібрування - властивість журналу конкретної людини, а не печі.
export function encodeConfig(cfg) {
  const { calibration: _calibration, ...shareable } = cfg || {};
  const bytes = new TextEncoder().encode(JSON.stringify(shareable));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// base64url -> текст JSON. Кидає на некоректному вході (викликач ловить).
export function decodeConfigText(value) {
  const v = String(value);
  const binary = atob(v.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - v.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function decodeConfig(value) {
  try { return JSON.parse(decodeConfigText(value)); } catch { return null; }
}

export function applyModePreset(cfg, modeName) {
  const p = OPERATION_PRESETS[modeName] || OPERATION_PRESETS.medium;
  cfg.operation.mode = OPERATION_PRESETS[modeName] ? modeName : 'medium';
  cfg.primaryAir.openPct = p.primaryAirOpenPct;
  cfg.operation.secondaryAirPct = p.secondaryAirPct;
  cfg.airWash.gapCm = p.airWashGapCm;
  cfg.airWash.intakePct = p.airWashIntakePct;
  cfg.baffle.airflowPct = p.baffleAirflowPct;
  cfg.operation.flameIntensity = p.flameIntensity;
  return normalizeConfig(cfg);
}
