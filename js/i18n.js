import { BLANK_ALLOWANCE_PCT, EFFICIENCY_LOW_PCT, CREOSOTE_WARN_C, CONNECTOR_MAX_CM, STEEL_THIN_MM, PHI_BAND_MIN, PHI_BAND_MAX, PHI_RICH_WARN, PHI_LEAN_INFO, PHI_TARGET } from './thresholds.js';
import { INTAKE_MIN_STOP_PCT } from './config.js';

// Формула «розрахункове значення, у реальності коливається (вологість дров, тяга, погода)» — ЄДИНЕ джерело всіх позначок
// «розрахунок» (фаза 3, кластер L): підказка calcNote (під KPI поруч із ККД, під температурами в блоці Expert, під
// таблицею порівняння й друку) і текст CREOSOTE_RISK беруть її звідси. Без цифр (числа в текстах — лише з порогів).
// Вологість у моделі є, але T виходу газів із нею навіть росте (REPORT §10): тому текст каже лише «у реальності коливається»
// і не обіцяє, що модель відтворює вплив вологості, тяги чи погоди на креозот.
const CALC_PHRASE = {
  uk: 'розрахункове значення, у реальності коливається (вологість дров, тяга, погода)',
  en: 'calculated value; in reality it fluctuates (wood moisture, draft, weather)',
};
// Те саме реченням: з великої літери й крапкою (окремий рядок підказки; у текстах попереджень — друге речення).
const calcSentence = (lang) => `${CALC_PHRASE[lang].charAt(0).toUpperCase()}${CALC_PHRASE[lang].slice(1)}.`;

// UA/EN словник для живця. За замовчуванням 'uk', ?lang=en примусово вмикає EN.
export const LANG_KEY = 'woodstove2Lang';
export function getLang() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'uk') return q;
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'uk';
  } catch { return 'uk'; }
}
export function setLang(l) {
  try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ }
}

export const STR = {
  uk: {
    title: 'Woodstove 2',
    subtitle: '1 од. = 1 см · внутрішня геометрія підбирається автоматично під макс. ККД · мінімум 30 см',
    tourBtn: 'Тур', tourTitle: 'Тур по Woodstove 2', tourClose: 'Зрозуміло',
    secMode: 'Режим роботи / вид', lblMode: 'Режим', lblView: 'Вид',
    showFirebrick: 'Шамот', showBaffle: 'Бафль', showAirChannels: 'Повітряні канали', showChimney: 'Димохід', sectionView: 'Переріз (розріз)', showGrid: 'Сітка / осі', thermalZones: 'Температурні зони (кольори — модельна оцінка)',
    // Легенда 3D-зон: показується лише при увімкненому чекбоксі. Кольори й шкали не змінювались: це текст, а не поведінка.
    thermalZonesHint: 'Колір зон — модельна оцінка, не вимір; шкала в кожної зони своя, тож однаковий колір не означає однакову температуру. Топка — T газу в зоні допалювання; над бафлем — T газу на виході бафля (проміжна оцінка); димохід — T газу за теплообмінними ходами печі, а не в самій трубі.',
     secDims: 'Габарити', w: 'Ширина', d: 'Глибина', hBody: 'Висота корпусу', legs: 'Ніжки',
     bodyH: 'H корпусу', legsH: 'Ніжки', totalH: 'H загальна',
    secMat: 'Матеріали / кольори (Issue #2)', steel: 'Сталь', brickT: 'Шамот',
    steelColor: 'Колір сталі', brickColor: 'Колір шамоту', glass: 'Скло', floor: 'Підлога',
    handleColor: 'Колір ручки дверцят',
    steelRough: 'Roughness сталі', steelMetal: 'Metalness сталі',
    secChimney: 'Димохід / дверцята',
    secCombustion: 'Димохід / горіння', flueHeight: 'Висота димоходу (повна)', flueBends: 'Вигинів димоходу',
    flueOutlet: 'Вихід труби', outletTop: 'Верхній (прямий підйом)', outletRear: 'Задній (коліно / трійник)',
    flueRoute: 'Куди йде димохід', routeUp: 'Над піччю (через стелю)', routeWall: 'У стінний димохід позаду',
    connectorLength: 'Горизонтальний патрубок', outletRecommended: 'Рекомендовано',
    roomPipeGain: 'Тепло патрубка в кімнату',
    washAsSecondary: 'Air-wash як вторинне повітря', tertiaryEnabled: 'Третинне повітря (tertiary)', tertiaryHoles: 'Отворів tertiary', catalystEnabled: 'Каталізатор (honeycomb)', catalystLightoff: 'Поріг займання каталізатора — фіксована оцінка (не регулюється): температура зони горіння в моделі завжди вища за нього, тож на результат він не впливає',
    secStatus: 'Вторинне горіння', secActive: 'активне', secInactive: 'не активне', equivRatio: 'Надлишок повітря Φ', exitFlueTemp: 'T газу на виході з димоходу — модельна оцінка', tertiaryAreaLbl: 'Площа tertiary',
    bottomIntake: 'Нижній вхід secondary (повзун спереду)',
    intakeAreaLbl: 'Нижній вхід: відкрито / повна', intakePathLbl: 'Secondary: шлях (послідовно)',
    intakeNote: `Повзун нижнього входу = слайдер «Secondary повітря». Відсоток повзуна — це ПОЛОЖЕННЯ, а не частка витрати: щілина й отвори стоять послідовно (опір ∝ 1/A²). λ рахується з ВІДНОСНОЇ відкритості входів (частка площі від повністю відкритої цієї ж печі), а не з абсолютного балансу повітря. Частки відкритої площі primary / secondary / air-wash: для WS-6 у medium ≈ 13 / 8 / 79 %, на інших печах і режимах вони інші (по серії 8–16 / 2–36 / 55–86 %). Φ (λ) рухає в основному air-wash, а secondary майже не рухає λ. Потужність (швидкість горіння) задає повітря до ложа палива: головний важіль — primary (10→95 % ≈ ×3.7 на WS-6 у medium), air-wash діє помірно (≈ ×1.3), secondary на потужність майже не впливає; тож «Авто в зону» крутить переважно air-wash і тримає швидкість горіння — крім режиму «на ніч»: він задуманий багатим (Φ ≈ 0.6), і щоб потрапити в зону 0.4–0.5, його потужність зростає приблизно в 1.5–1.7 раза (оцінка моделі з підібраними вагами, не вимір). Механічний упор на печі — ${INTAKE_MIN_STOP_PCT} %.`,
    doorW: 'Ширина дверцят', doorH: 'Висота дверцят',
     secPhys: 'Розрахунок (модельна оцінка)', kEff: 'Корисний ККД (розрахунок)', kKw: 'Потужність', kBurn: 'Горіння', kDraft: 'Тяга / топка',
    // Підказка «розрахункове значення, у реальності коливається (…)»: одна на екран, друк і порівняння (джерело — CALC_PHRASE).
    calcNote: calcSentence('uk'),
    noIssues: 'Застосунок не виявив проблем (це не гарантія безпеки).',
    secCam: 'Камера', fov: 'FOV', dist: 'Дистанція', focusY: 'Фокус Y',
    openDoor: 'Відкрити дверця', closeDoor: 'Закрити дверця', explode: 'Explode', assemble: 'Зібрати', reset: 'Скинути',
    unitCm: 'см', unitMm: 'мм', unitH: 'год', unitPa: 'Па', unitL: 'л', unitKw: 'кВт', unitKwh: 'кВт·год', unitKg: 'кг', unitM3: 'м³', unitM2: 'м²', unitM: 'м',
    secProduct: 'Модель / проєкт', presetLabel: 'Готова модель', applyPreset: 'Застосувати',
    redesign: 'Перепроєктувати', redesignTip: 'Заново підібрати бафль, отвори й діаметр труби під поточні габарити. Збережена піч за замовчуванням лишає свою геометрію, тож після оновлень фізики натисніть це.',
    presetWs1: 'WS-1 · ~1.2 кВт', presetWs2: 'WS-2 · ~1.7 кВт', presetWs3: 'WS-3 · ~2.2 кВт', presetWs4: 'WS-4 · ~3.0 кВт', presetWs5: 'WS-5 · ~4.1 кВт',
    presetWs6: 'WS-6 · ~5.5 кВт', presetWs7: 'WS-7 · ~7.5 кВт', presetWs8: 'WS-8 · ~10 кВт', presetWs9: 'WS-9 · ~14 кВт', presetWs10: 'WS-10 · ~18 кВт',
    share: 'Поділитися', copied: 'Посилання скопійовано', compare: 'Порівняння', saveCompare: 'Запамʼятати для порівняння',
    clearCompare: 'Очистити порівняння', screenshot: 'Знімок', printPdf: 'Друк / PDF',
    secSafety: 'Монтаж і безпека',
    secValidation: 'Перевірка конфігурації', validConfig: 'Конфігурація пройшла перевірки застосунку (це не гарантія безпеки)',
    validConfigNotes: 'Помилок немає, але є зауваження — див. нижче та «Проблеми».', validConfigDanger: 'Є критичні проблеми — див. «Проблеми».', validConfigErrors: 'Конфігурація має помилки — див. нижче.', noPhysicsWarnings: 'Фізичних попереджень немає (див. перевірку конфігурації).',
    compareTitle: 'Порівняння конфігурацій', compareSaved: 'Запамʼятана', compareCurrent: 'Поточна', compareNone: 'Спочатку запамʼятайте конфігурацію.',
    metricPower: 'Потужність', metricEfficiency: 'ККД (розрахунок)', metricBurn: 'Горіння', metricDraft: 'Тяга', metricWidth: 'Ширина', metricDepth: 'Глибина', metricHeight: 'Висота',
    secFlow: 'Expert: потоки й температури (модельна оцінка)', flowVisible: 'Показувати потоки', flowAnimated: 'Анімувати потоки', flowAero: 'Аеродинаміка (рух повітря)',
     secTest: 'Test Burn / тестове горіння', moisture: 'Вологість дров (вся модель)', load: 'Маса закладки', measuredBurn: 'Фактичне горіння', usefulHeat: 'Виміряне корисне тепло',
     woodSpecies: 'Порода дров', spBirch: 'Береза', spOak: 'Дуб', spPine: 'Сосна', spSpruce: 'Ялина', spAlder: 'Вільха',
    // Три виміри Test Burn: підпис каже, чий це вимір і що в модель він НЕ входить (реєстр: js/temperatures.js, USER_TEMPS).
    flueTemp: 'T димоходу — ваш вимір, у модель не входить', stoveTemp: 'T верху печі — ваш вимір, у модель не входить', glassTemp: 'T скла — ваш вимір, у модель не входить',
    tbYourReadings: 'Ваші виміри (не в моделі)', tbExampleReadings: 'Початкові значення (приклад, не ваші виміри)', tbShortFlue: 'димохід', tbShortTop: 'верх', tbShortGlass: 'скло',
    smokeOpacity: 'Видимість диму (3D)', smokeShort: 'дим',
     saveTest: 'Зберегти тест', modelBurnHours: 'модельний час горіння', moistureHint: 'Вологість дров — параметр усієї моделі, не лише Test Burn: вона змінює ККД, потужність, температуру допалювання, час горіння і попередження в усіх показниках. Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.', testSaveBlocked: 'Тест не збережено: віддача перевищує енергію палива - перевірте ввід.', predicted: 'Прогноз', measured: 'Виміряно', error: 'Відхилення від моделі', fuelInput: 'Хімічна потужність палива', needUsefulHeat: 'Введіть корисне тепло для незалежного вимірювання',
     exportCsv: 'Журнал CSV ⤓', clearLog: 'Очистити журнал', noTestsYet: 'Журнал тестів порожній.',
     exportBom: 'BOM CSV ⤓', exportDrawing: 'Креслення SVG ⤓', exportDxf: 'Розгортка DXF ⤓',
     bomSteel: 'Сталь', bomArea: 'Площа деталей (метал)', bomBrick: 'Шамот', bomTotal: 'Загальна маса',
     bomInsulation: 'Ізоляція',
     bomCut: `Площа заготовок (+${BLANK_ALLOWANCE_PCT}% запас)`, bomWeld: 'Зварні шви', bomPurchased: 'Покупних деталей', bomEstimate: 'оцінка',
     autoTitle: 'Внутрішні параметри підібрані автоматично',
     autoBaffle: 'Бафль', autoChimney: 'Труба', autoInsulation: 'Ізоляція', autoSecondary: 'Secondary',
     secPurpose: 'Призначення печі', purpose: 'Призначення', purposeSauna: 'Сауна / баня', purposeRoom: 'Кімната / будинок', purposeWorkshop: 'Гараж / майстерня',
     inputMode: 'Спосіб розрахунку', modeVolume: 'Обʼєм (м³)', modeArea: 'Площа × стеля', volume: 'Обʼєм приміщення', area: 'Площа', ceiling: 'Висота стель',
     roomVolume: 'Обʼєм', roomNeed: 'Потрібно', roomActual: 'Зараз', roomEnough: 'достатньо', roomNotEnough: 'замало', roomOversized: 'завелика: потужність у ${ratio}× більша за потрібну, піч доведеться душити (нижчий ККД, дим, креозот) — розгляньте меншу піч або більшу кімнату', roomForMode: 'для режиму',
     fitRoom: 'Підібрати під приміщення', roomHint: 'Оцінка для середньої смуги України. Значення — орієнтир, не сертифікація.', showShields: 'Теплові екрани',
     calibrateModel: 'Калібрувати з журналу', resetCalibration: 'Скинути калібрування',
     calibrationNeedsLog: 'Немає тестів для калібрування — додайте виміри в журнал.',
     calibrationSaved: 'Калібрування збережено, але вимкнено.',
     calStale: '⚠ Калібрування зроблене для іншої версії моделі й не застосовується. Натисніть «Калібрувати з журналу», щоб відкалібрувати заново.',
     calStaleNotice: 'Збережене калібрування зроблене для іншої версії моделі й вимкнене. Натисніть «Калібрувати з журналу», щоб відкалібрувати заново.',
     calibrationIgnored: 'Ігноровано калібрування з посилання: воно не застосовується автоматично. Ваше власне калібрування не змінено.',
     bootCorrupt: 'Збережений проєкт був пошкоджений і видалений; завантажено типову піч. Сирий текст збережено в локальному сховищі (ключ woodstove2ConfigV1.corrupt).',
     shareErr_parse: 'Посилання пошкоджене або неповне. Попросіть автора надіслати його ще раз. Ваш проєкт не змінено.',
     shareOpened: 'Відкрито піч із посилання і збережено як поточний проєкт.',
     exportLoadFailed: 'Не вдалося завантажити модуль експорту (немає мережі або CDN недоступний). Спробуйте ще раз.',
     bootFailed: 'Не вдалося відновити збережений проєкт; завантажено типову піч.',
     importErr_parse: 'Не вдалося завантажити: це не коректний JSON. Поточний проєкт не змінено.',
     importErr_notStove: 'Не вдалося завантажити: у даних немає параметрів печі Woodstove. Поточний проєкт не змінено.',
     importErr_tooLarge: 'Не вдалося завантажити: даних забагато (ліміт 200 КБ). Поточний проєкт не змінено.',
     importErr_tooComplex: 'Не вдалося завантажити: занадто складна структура даних. Поточний проєкт не змінено.',
     calibrationIgnoredFile: 'Ігноровано калібрування з файлу: воно не застосовується автоматично. Ваше власне калібрування не змінено.',
     noticeClose: 'Закрити',
     undoBtn: 'Скасувати', confirmCancel: 'Ні, лишити', tbConfirmSaveMsg: 'Вимір виглядає неправдоподібно (див. попередження Test Burn). Усе одно записати в журнал? Такий запис може збити калібрування.', tbConfirmSaveYes: 'Так, записати', tbSuspectMark: 'підозрілий вимір', csvBtn: 'Експорт CSV',
     confirmResetMsg: 'Скинути піч до типових значень? Поточні налаштування (разом із калібруванням) буде втрачено; журнал тестів не зачіпається.',
     confirmResetYes: 'Так, скинути',
     confirmClearLogMsg: 'Очистити журнал тестів? Усі записи буде видалено.',
     confirmClearLogYes: 'Так, очистити',
     undoReset: 'Піч скинуто до типових значень.',
     undoClearLog: 'Журнал тестів очищено.',
     undoImport: 'Проєкт замінено даними з файлу.',
     undoPreset: 'Модель застосовано: поточні розміри замінено.',
     undoFitRoom: 'Піч підібрано під приміщення: розміри змінено.',
     undoRedesign: 'Внутрішню геометрію перепроєктовано.',
     undoCalReset: 'Калібрування скинуто.',
     undoCalibrate: 'Калібрування перераховано з журналу.',
     undoRestored: 'Відновлено попередній стан.',
     journalTruncated: 'Журнал зберігає лише останні ${max} записів: найстаріший запис видалено. Скасуйте збереження або експортуйте повний журнал у CSV.',
     webglUnavailable: '3D недоступне: цей браузер або пристрій не надає WebGL. Розрахунки, специфікація (BOM), креслення, калькулятор приміщення й експорти (CSV, SVG, DXF, JSON, поділитися) працюють.',
     webglDisabledReason: 'Недоступно без WebGL (3D вимкнено).',
     calibrationApplied: 'Калібрування активне',
     calibrationSamples: 'тестів', calibrationGlobal: 'Глобальний масштаб',
     calibrationDev: 'Відхилення', calibrationMax: 'макс. абс.', calibrationMean: 'середнє абс.',
     calDesync: '⚠ Журнал розсинхронізовано: ${count} запис(ів) збережено за старою моделлю. Калібрування перераховує їхні прогнози за поточною; збережений масштаб міг застаріти — натисніть «Калібрувати з журналу» ще раз.',
     calClamped: 'затиснуто', calClampedNote: 'Деякі режими досягли межі ±20 %:',
     calExcludeStartUp: 'Не калібрувати start-up (перехідний процес)',
     secPhiTuner: 'Φ-тюнер (надлишок повітря)',
     phiPrimary: 'Primary повітря (%)', phiSecondary: 'Secondary повітря (%)', phiWash: 'Air-wash притік (%)',
     phiAuto: `Авто в зону (Φ≈${PHI_TARGET})`,
     phiInBand: `✓ Φ у цільовій зоні ${PHI_BAND_MIN}–${PHI_BAND_MAX}`,
     // Φ = 1/λ: високе Φ — БАГАТА суміш, тобто повітря МАЛО (rich).
     // Низьке Φ — бідна суміш, повітря забагато (lean). Тексти були переставлені.
     phiRich: `↑ Φ > ${PHI_RICH_WARN} — мало повітря (ризик CO та диму). Збільш air-wash (потужність зміниться помірно); primary підніме й потужність.`,
     phiRichSoft: `Φ трохи вище цільової зони (${PHI_BAND_MIN}–${PHI_BAND_MAX}), але нижче порога попередження ${PHI_RICH_WARN}: з боку Φ попереджень немає.`,
     phiModeRich: `Φ > ${PHI_RICH_WARN}: режим «на ніч» навмисно багатий (повільне горіння) — це очікувано, попередження немає.`,
     phiLeanSoft: `Φ трохи нижче цільової зони (${PHI_BAND_MIN}–${PHI_BAND_MAX}), але вище порога ${PHI_LEAN_INFO}: з боку Φ попереджень немає.`,
     phiModeOpen: `Φ < ${PHI_LEAN_INFO}: розпал навмисно відкриває всі входи навстіж — це очікувано, попередження немає.`,
     phiLean: `↓ Φ < ${PHI_LEAN_INFO} — забагато повітря (димлення малоймовірне, але зона охолоджується). Зменш air-wash (потужність зміниться помірно); primary знизить і потужність.`,
    // Температури блоку Expert: роль + місце в тракті + джерело («модельна оцінка»). Реєстр: js/temperatures.js (MODEL_TEMPS).
    // Перші два — T ПОВІТРЯ після підігріву в каналі (абсолютна, а не приріст); решта — T ГАЗУ в різних точках його шляху.
    secondaryArea: 'Площа secondary', secondaryVelocity: 'Швидкість secondary', secondaryPreheat: 'T повітря secondary після підігріву — модельна оцінка',
     airwashArea: 'Площа air-wash', airwashVelocity: 'Швидкість air-wash', airwashPreheat: 'T повітря air-wash після підігріву — модельна оцінка',
     combustionTemp: 'T газу в зоні допалювання — модельна оцінка', flueModelTemp: 'T газу за теплообмінними ходами печі (до патрубка) — модельна оцінка', stackGas: 'T газу на вході в димохід — модельна оцінка',
     gasResidence: 'Час газів у каналі', flueLoss: 'Втрати через димохід', thermalEff: 'ККД допалювання → корисний ККД (розрахунок)',
     tempChainHint: 'Температури газу — модельні оцінки для різних точок його шляху, а не один виміряний профіль: їх обчислюють окремо, тож між сусідніми значеннями може бути стрибок. T допалювання й T за теплообмінними ходами задають ККД і «Втрати через димохід», T на вході в димохід — тягу, T на виході — ризик креозоту. Ваші виміри (Test Burn) у модель не входять.',
    doorHinge: 'Петля дверцят', hingeLeft: 'Ліва сторона', hingeRight: 'Права сторона',
    loadAuto: 'Авто від топки', loadManual: 'Ручне значення', recommendedLoad: 'Рекомендована закладка', maxLoad: 'Максимальна закладка',
    tbRefTempsHint: 'Три температури вище — ваші власні виміри для довідки: у розрахунок моделі й у CSV журналу вони не входять (лише зберігаються разом із налаштуваннями печі). Використовується тільки перевірка «скло не гарячіше за верх». Початкові значення слайдерів — лише приклад: введіть власні виміри. Модельні температури — окремо, у блоці «Expert».', smokeHint: 'Лише 3D-візуалізація: видимість диму в моделі (0% — дим вимкнено, 100% — густий). На розрахунок не впливає, це не лабораторний PM/CO вимір.',
    transitionDisclaimer: 'Модель стаціонарна: рахує лише усталений режим горіння, без часової осі. Розпал і прогрів, дозавантаження та догоряння вугілля не моделюються — у цих фазах фактичні ККД, потужність, температури й димність інші. Режим «start-up» — той самий усталений розрахунок з іншими заслінками, а не модель прогріву.',
    transitionDisclaimerShort: 'Стаціонарна модель: розпал і догоряння вугілля не моделюються; ККД і потужність — оцінка, не CFD і не сертифікація.',
    calStartUpHint: 'Start-up — перехідний процес: модель його не описує, тому за замовчуванням його записи не входять у калібрування.',
    bomProdNote: 'Креслення SVG: допуски ISO 2768-mK / ISO 13920-BF, шви ISO 2553, теплові зазори (EN 1993-1-2). Розміри вільних деталей у BOM — уже з зазорами.',
    bomFitIssues: '⚠ Посадок, що потребують виправлення: ${count} (див. креслення SVG).',
  },
  en: {
    title: 'Woodstove 2',
    subtitle: '1 unit = 1 cm · internals auto-designed for max efficiency · minimum 30 cm',
    tourBtn: 'Tour', tourTitle: 'Woodstove 2 tour', tourClose: 'Got it',
    secMode: 'Operation mode / view', lblMode: 'Mode', lblView: 'View',
    showFirebrick: 'Firebrick', showBaffle: 'Baffle', showAirChannels: 'Air channels', showChimney: 'Chimney', sectionView: 'Cross-section', showGrid: 'Grid / axes', thermalZones: 'Thermal zones (colors are a model estimate)',
    thermalZonesHint: 'Zone colors are a model estimate, not a measurement; each zone has its own scale, so the same color does not mean the same temperature. Firebox: gas temp. in the afterburn zone; above the baffle: gas temp. at the baffle exit (an intermediate estimate); chimney: gas temp. after the stove heat-exchange passes, not in the pipe itself.',
     secDims: 'Dimensions', w: 'Width', d: 'Depth', hBody: 'Body height', legs: 'Legs',
     bodyH: 'Body H', legsH: 'Legs', totalH: 'Overall H',
    secMat: 'Materials / colors (Issue #2)', steel: 'Steel', brickT: 'Firebrick',
    steelColor: 'Steel color', brickColor: 'Brick color', glass: 'Glass', floor: 'Floor',
    handleColor: 'Door handle color',
    steelRough: 'Steel roughness', steelMetal: 'Steel metalness',
    secChimney: 'Chimney / door',
    secCombustion: 'Chimney / combustion', flueHeight: 'Flue height (total)', flueBends: 'Flue bends',
    flueOutlet: 'Flue outlet', outletTop: 'Top (straight rise)', outletRear: 'Rear (elbow / tee)',
    flueRoute: 'Chimney route', routeUp: 'Above the stove (through ceiling)', routeWall: 'Into a wall chimney behind',
    connectorLength: 'Horizontal connector', outletRecommended: 'Recommended',
    roomPipeGain: 'Connector heat to room',
    washAsSecondary: 'Air-wash as secondary air', tertiaryEnabled: 'Tertiary air', tertiaryHoles: 'Tertiary holes', catalystEnabled: 'Catalyst (honeycomb)', catalystLightoff: 'Catalyst light-off threshold is a fixed estimate (not adjustable): the model combustion-zone temperature is always above it, so it does not change the result',
    secStatus: 'Secondary combustion', secActive: 'active', secInactive: 'inactive', equivRatio: 'Excess air Φ', exitFlueTemp: 'Gas temp. at the flue outlet — model estimate', tertiaryAreaLbl: 'Tertiary area',
    bottomIntake: 'Bottom secondary intake (front slider)',
    intakeAreaLbl: 'Bottom intake: open / full', intakePathLbl: 'Secondary: path (in series)',
    intakeNote: `The bottom-intake slider is the "Secondary air" slider. Its percentage is a POSITION, not a share of the flow: slot and holes sit in series (resistance ∝ 1/A²). λ is computed from the RELATIVE opening of the inlets (their area as a share of the same stove with everything fully open), not from an absolute air balance. Shares of the open area, primary / secondary / air-wash: ≈ 13 / 8 / 79 % for WS-6 in medium; other stoves and modes differ (8–16 / 2–36 / 55–86 % across the series). Φ (λ) is moved mainly by air-wash, and the secondary slider barely moves λ. Power (burn rate) is set by the air reaching the fuel bed: primary is the main lever (10→95 % ≈ ×3.7 on WS-6 in medium), air-wash acts moderately (≈ ×1.3), the secondary slider hardly changes power; so "Auto into band" turns mostly air-wash and holds the burn rate — except in the overnight mode: it is designed rich (Φ ≈ 0.6), and to reach the ${PHI_BAND_MIN}–${PHI_BAND_MAX} band its power rises by roughly 1.5–1.7× (a model estimate with fitted weights, not a measurement). Fit a ${INTAKE_MIN_STOP_PCT} % mechanical stop on the stove.`,
    doorW: 'Door width', doorH: 'Door height',
     secPhys: 'Calculation (model estimate)', kEff: 'Useful efficiency (calculated)', kKw: 'Output', kBurn: 'Burn time', kDraft: 'Draft / firebox',
    calcNote: calcSentence('en'),
    noIssues: 'The app found no issues (this is not a safety guarantee).',
    secCam: 'Camera', fov: 'FOV', dist: 'Distance', focusY: 'Focus Y',
    openDoor: 'Open door', closeDoor: 'Close door', explode: 'Explode', assemble: 'Assemble', reset: 'Reset',
    unitCm: 'cm', unitMm: 'mm', unitH: 'h', unitPa: 'Pa', unitL: 'L', unitKw: 'kW', unitKwh: 'kWh', unitKg: 'kg', unitM3: 'm³', unitM2: 'm²', unitM: 'm',
    secProduct: 'Model / project', presetLabel: 'Ready-made model', applyPreset: 'Apply',
    redesign: 'Redesign', redesignTip: 'Re-fit the baffle, holes and chimney diameter to the current size. A saved stove keeps its geometry by default, so press this after physics updates.',
    presetWs1: 'WS-1 · ~1.2 kW', presetWs2: 'WS-2 · ~1.7 kW', presetWs3: 'WS-3 · ~2.2 kW', presetWs4: 'WS-4 · ~3.0 kW', presetWs5: 'WS-5 · ~4.1 kW',
    presetWs6: 'WS-6 · ~5.5 kW', presetWs7: 'WS-7 · ~7.5 kW', presetWs8: 'WS-8 · ~10 kW', presetWs9: 'WS-9 · ~14 kW', presetWs10: 'WS-10 · ~18 kW',
    share: 'Share', copied: 'Link copied', compare: 'Compare', saveCompare: 'Save for comparison',
    clearCompare: 'Clear comparison', screenshot: 'Screenshot', printPdf: 'Print / PDF',
    secSafety: 'Installation and safety',
    secValidation: 'Configuration check', validConfig: 'Configuration passed the app checks (not a safety guarantee)',
    validConfigNotes: 'No errors, but there are notes - see below and "Issues".', validConfigDanger: 'There are critical problems - see "Issues".', validConfigErrors: 'The configuration has errors - see below.', noPhysicsWarnings: 'No physics warnings (see the configuration check).',
    compareTitle: 'Configuration comparison', compareSaved: 'Saved', compareCurrent: 'Current', compareNone: 'Save a configuration first.',
    metricPower: 'Output', metricEfficiency: 'Efficiency (calculated)', metricBurn: 'Burn time', metricDraft: 'Draft', metricWidth: 'Width', metricDepth: 'Depth', metricHeight: 'Height',
    secFlow: 'Expert: airflow and temperatures (model estimate)', flowVisible: 'Show flow paths', flowAnimated: 'Animate flow', flowAero: 'Aerodynamics (air motion)',
     secTest: 'Test Burn', moisture: 'Wood moisture (whole model)', load: 'Fuel load', measuredBurn: 'Measured burn', usefulHeat: 'Measured useful heat',
     woodSpecies: 'Wood species', spBirch: 'Birch', spOak: 'Oak', spPine: 'Pine', spSpruce: 'Spruce', spAlder: 'Alder',
    flueTemp: 'Flue temp. — your reading, not used by the model', stoveTemp: 'Stove-top temp. — your reading, not used by the model', glassTemp: 'Glass temp. — your reading, not used by the model',
    tbYourReadings: 'Your readings (not in the model)', tbExampleReadings: 'Default values (an example, not your readings)', tbShortFlue: 'flue', tbShortTop: 'top', tbShortGlass: 'glass',
    smokeOpacity: 'Smoke visibility (3D)', smokeShort: 'smoke',
     saveTest: 'Save test', modelBurnHours: 'model burn time', moistureHint: 'Wood moisture is a whole-model parameter, not only for Test Burn: it changes efficiency, output, afterburn temperature, burn time and warnings in all readouts. The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote.', testSaveBlocked: 'Test not saved: output exceeds fuel energy - check the input.', predicted: 'Predicted', measured: 'Measured', error: 'Model deviation', fuelInput: 'Fuel input power', needUsefulHeat: 'Enter useful heat for an independent measurement',
     exportCsv: 'Log CSV ⤓', clearLog: 'Clear log', noTestsYet: 'Test log is empty.',
     exportBom: 'BOM CSV ⤓', exportDrawing: 'Drawing SVG ⤓', exportDxf: 'Cut DXF ⤓',
     bomSteel: 'Steel', bomArea: 'Part area (metal)', bomBrick: 'Firebrick', bomTotal: 'Total mass',
     bomInsulation: 'Insulation',
     bomCut: `Blank area (+${BLANK_ALLOWANCE_PCT}% allowance)`, bomWeld: 'Weld length', bomPurchased: 'Purchased parts', bomEstimate: 'estimate',
     autoTitle: 'Internal parameters are auto-selected',
     autoBaffle: 'Baffle', autoChimney: 'Flue', autoInsulation: 'Insulation', autoSecondary: 'Secondary',
     secPurpose: 'Stove purpose', purpose: 'Purpose', purposeSauna: 'Sauna', purposeRoom: 'Room / house', purposeWorkshop: 'Garage / workshop',
     inputMode: 'Sizing method', modeVolume: 'Volume (m³)', modeArea: 'Area × ceiling', volume: 'Room volume', area: 'Area', ceiling: 'Ceiling height',
     roomVolume: 'Volume', roomNeed: 'Required', roomActual: 'Current', roomEnough: 'sufficient', roomNotEnough: 'not enough', roomOversized: 'oversized: output is ${ratio}× the requirement, the stove would have to be throttled (lower efficiency, smoke, creosote) — consider a smaller stove or a larger room', roomForMode: 'for mode',
     fitRoom: 'Size to room', roomHint: 'Estimate for central Ukraine. Values are guidance, not certification.', showShields: 'Heat shields',
     calibrateModel: 'Calibrate from log', resetCalibration: 'Reset calibration',
     calibrationNeedsLog: 'No tests to calibrate — add measurements to the log.',
     calibrationSaved: 'Calibration saved but disabled.',
     calStale: '⚠ The calibration was made for a different model version and is not applied. Press "Calibrate from log" to recalibrate.',
     calStaleNotice: 'The saved calibration was made for a different model version and is disabled. Press "Calibrate from log" to recalibrate.',
     calibrationIgnored: 'Calibration from the link was ignored: it is never applied automatically. Your own calibration is unchanged.',
     bootCorrupt: 'The saved project was damaged and removed; the default stove was loaded. The raw text was kept in local storage (key woodstove2ConfigV1.corrupt).',
     shareErr_parse: 'The link is damaged or incomplete. Ask the author to send it again. Your project is unchanged.',
     shareOpened: 'Opened the stove from the link and saved it as your current project.',
     exportLoadFailed: 'Could not load the export module (offline or the CDN is unreachable). Try again.',
     bootFailed: 'Could not restore the saved project; the default stove was loaded.',
     importErr_parse: 'Could not load: this is not valid JSON. The current project is unchanged.',
     importErr_notStove: 'Could not load: the data has no Woodstove parameters. The current project is unchanged.',
     importErr_tooLarge: 'Could not load: too much data (limit 200 KB). The current project is unchanged.',
     importErr_tooComplex: 'Could not load: the data structure is too complex. The current project is unchanged.',
     calibrationIgnoredFile: 'Calibration from the file was ignored: it is never applied automatically. Your own calibration is unchanged.',
     noticeClose: 'Close',
     undoBtn: 'Undo', confirmCancel: 'No, keep it', tbConfirmSaveMsg: 'This measurement looks implausible (see the Test Burn warnings). Log it anyway? Such an entry can skew calibration.', tbConfirmSaveYes: 'Yes, log it', tbSuspectMark: 'suspect measurement', csvBtn: 'Export CSV',
     confirmResetMsg: 'Reset the stove to defaults? Current settings (including calibration) will be lost; the test log is not touched.',
     confirmResetYes: 'Yes, reset',
     confirmClearLogMsg: 'Clear the test log? All entries will be deleted.',
     confirmClearLogYes: 'Yes, clear',
     undoReset: 'Stove reset to defaults.',
     undoClearLog: 'Test log cleared.',
     undoImport: 'Project replaced with the data from the file.',
     undoPreset: 'Model applied: current dimensions were replaced.',
     undoFitRoom: 'Stove fitted to the room: dimensions changed.',
     undoRedesign: 'Internal geometry redesigned.',
     undoCalReset: 'Calibration reset.',
     undoCalibrate: 'Calibration recomputed from the log.',
     undoRestored: 'Previous state restored.',
     journalTruncated: 'The log keeps only the last ${max} entries: the oldest entry was removed. Undo the save or export the full log to CSV.',
     webglUnavailable: '3D is unavailable: this browser or device does not provide WebGL. Calculations, the bill of materials (BOM), drawings, the room calculator and exports (CSV, SVG, DXF, JSON, share) still work.',
     webglDisabledReason: 'Unavailable without WebGL (3D is off).',
     calibrationApplied: 'Calibration active',
     calibrationSamples: 'tests', calibrationGlobal: 'Global scale',
     calibrationDev: 'Deviation', calibrationMax: 'max abs.', calibrationMean: 'mean abs.',
     calDesync: '⚠ Journal desynced: ${count} entries were saved with an older model. Calibration recomputes their predictions with the current model; the stored scale may be stale — press "Calibrate from log" again.',
     calClamped: 'clamped', calClampedNote: 'Some modes hit the ±20% clamp:',
     calExcludeStartUp: 'Exclude start-up from calibration (transition process)',
     secPhiTuner: 'Φ tuner (excess air)',
     phiPrimary: 'Primary air (%)', phiSecondary: 'Secondary air (%)', phiWash: 'Air-wash intake (%)',
     phiAuto: `Auto into band (Φ≈${PHI_TARGET})`,
     phiInBand: `✓ Φ in target band ${PHI_BAND_MIN}–${PHI_BAND_MAX}`,
     phiRich: `↑ Φ > ${PHI_RICH_WARN} — too little air (CO and smoke risk). Increase air-wash (power changes only moderately); primary raises the power too.`,
     phiRichSoft: `Φ is slightly above the target band (${PHI_BAND_MIN}–${PHI_BAND_MAX}) but below the ${PHI_RICH_WARN} warning threshold: no Φ warnings.`,
     phiModeRich: `Φ > ${PHI_RICH_WARN}: the overnight mode is deliberately rich (slow burn) — expected, no warning.`,
     phiLeanSoft: `Φ is slightly below the target band (${PHI_BAND_MIN}–${PHI_BAND_MAX}) but above the ${PHI_LEAN_INFO} threshold: no Φ warnings.`,
     phiModeOpen: `Φ < ${PHI_LEAN_INFO}: start-up deliberately opens every inlet wide — expected, no warning.`,
     phiLean: `↓ Φ < ${PHI_LEAN_INFO} — too much air (low CO risk, but combustion zone cools). Reduce air-wash (power changes only moderately); primary lowers the power too.`,
    // Expert temperatures: role + place in the gas path + source ("model estimate"). Registry: js/temperatures.js (MODEL_TEMPS).
    secondaryArea: 'Secondary area', secondaryVelocity: 'Secondary velocity', secondaryPreheat: 'Secondary air temp. after preheat — model estimate',
     airwashArea: 'Air-wash area', airwashVelocity: 'Air-wash velocity', airwashPreheat: 'Air-wash air temp. after preheat — model estimate',
     combustionTemp: 'Gas temp. in the afterburn zone — model estimate', flueModelTemp: 'Gas temp. after the stove heat-exchange passes (before the connector) — model estimate', stackGas: 'Gas temp. at the flue inlet — model estimate',
     gasResidence: 'Gas residence time', flueLoss: 'Flue loss', thermalEff: 'Afterburn efficiency → useful efficiency (calculated)',
     tempChainHint: 'Gas temperatures are model estimates for different points along the gas path, not one measured profile: they are computed separately, so there can be a jump between neighboring values. The afterburn and heat-exchange temperatures set efficiency and flue heat loss, the flue-inlet temperature sets draft, the flue-outlet temperature sets creosote risk. Your readings (Test Burn) are not used by the model.',
    doorHinge: 'Door hinge side', hingeLeft: 'Left side', hingeRight: 'Right side',
    loadAuto: 'Auto from firebox', loadManual: 'Manual value', recommendedLoad: 'Recommended load', maxLoad: 'Maximum load',
    tbRefTempsHint: 'The three temperatures above are your own readings, for reference: they are not used in the model calculation or in the log CSV (they are only stored with the stove settings). The only check that uses them is that the glass is not hotter than the top. The initial slider values are only examples: enter your own readings. Model temperatures are separate, in the "Expert" block.', smokeHint: '3D visual only: how visible the smoke is in the model (0% — smoke off, 100% — dense). Does not affect the calculation; not a laboratory PM/CO measurement.',
    transitionDisclaimer: "Steady-state model: it computes only the settled burn phase, with no time axis. Kindling and warm-up, reloading and the charcoal burn-down are not modelled; in those phases real efficiency, output, temperatures and smoke differ. The 'start-up' mode is the same steady-state calculation with different air settings, not a warm-up model.",
    transitionDisclaimerShort: 'Steady-state model: kindling and charcoal burn-down are not modelled; efficiency and output are estimates, not CFD or certification.',
    calStartUpHint: 'Start-up is a transient phase the model does not describe, so its log entries are excluded from calibration by default.',
    bomProdNote: 'SVG drawing: tolerances ISO 2768-mK / ISO 13920-BF, ISO 2553 weld symbols, thermal gaps (EN 1993-1-2). Loose-part sizes in the BOM already include the gaps.',
    bomFitIssues: '⚠ Fits that need a fix: ${count} (see the SVG drawing).',
  },
};

// Тексти виробничого шару (блок G): назви груп швів, посадки, технічні
// вимоги і штамп для js/production.js / js/bom.js (buildDrawingSVG). Набір
// ключів в uk і en однаковий (тест 36).
export const PROD_TXT = {
  uk: {
    weldsTitle: 'Зварні шви (ISO 2553)', fitsTitle: 'Посадки та теплові зазори', notesTitle: 'Технічні вимоги',
    weld: {
      shell: 'Оболонка корпусу', seams: 'Стики смуг фасаду/верху', collar: 'Комір димоходу',
      bell: 'Внутрішня труба (flue bell)', tubeSeam: 'Поздовжній шов труби', legs: 'Ніжки',
      doorFrame: 'Рама дверцят', hinges: 'Петлі', rails: 'Уголки бафля', gasPath: 'Газоходи',
      airDucts: 'Повітряні канали', cleanout: 'Люк чистки',
    },
    fit: {
      baffle: (r) => `Бафль: заготовка ${r.lengthMm} мм, прийнята T ${r.tempC} °C (припущення) → подовження ${r.growthMm} мм, зазор ${r.gapMm} мм/бік, різ ${r.cutMm} мм.`,
      rail: (r) => `Уголок опори: полиця ${r.legMm} мм, опора з протилежного боку ${r.bearingMm} мм${r.status === 'fix' ? ` — потрібно ≥${r.legNeedMm} мм` : ''}.`,
      baffleRear: (r) => `Бафль (глибина, передній упор): заготовка ${r.lengthMm} мм → різ ${r.cutMm} мм, задній зазор ${r.gapMm} мм (гарячий ${r.hotGapMm} мм), передній прохід ${r.frontGapMm} мм.`,
      board: (r) => `Refractory плита над бафлем: зазор ${r.gapMm} мм/бік, різ ${r.cutMm} мм.`,
      tube: (r) => `Труба secondary (нерж.): заготовка ${r.lengthMm} мм, прийнята T ${r.tempC} °C (припущення) → осьовий хід ${r.floatMm} мм, отвір Ø${r.holeMm} мм.`,
      tertiary: (r) => `Труба tertiary (нерж.): заготовка ${r.lengthMm} мм → осьовий хід ${r.floatMm} мм, отвір Ø${r.holeMm} мм.`,
      brick: (r) => `Шамот: заготовка ${r.lengthMm} мм, прийнята T ${r.tempC} °C (припущення) → зазор ${r.gapMm} мм/бік.`,
      glass: (r) => `Скло дверцят: зазор ${r.gapMm} мм/бік, допуск різу ±${r.tolMm} мм.`,
      door: (r) => `Дверцята: перекриття отвору ${r.overlapMm} мм${r.status === 'fix' ? ` — потрібно ≥${r.needMm} мм` : ` (≥${r.needMm} мм)`}.`,
      flue: (r) => `Комір ↔ труба: Ø${r.pipeMm} мм у комір Ø${r.collarIdMm} мм, глибина посадки ≥${r.insertMm} мм.`,
    },
    notes: [
      'Допуски лінійних розмірів деталей — ISO 2768-mK, якщо не вказано інше.',
      'Допуски зварних вузлів (габарити корпусу) — ISO 13920-BF.',
      'Різ листа/труби — ISO 9013; кромки під зварювання зачистити від окалини.',
      'Кутові шви — процес 135 (MAG), катет за ISO 2553, якість ISO 5817-C.',
      'Зазори вільних деталей (бафль, плита, труба secondary, шамот, скло) розраховані на розпал: гаряча деталь у холодному корпусі, EN 1993-1-2.',
      'Стаціонарна модель: розпал і догоряння вугілля не моделюються; ККД і потужність — оцінка, не CFD і не сертифікація.',
    ],
    tb: { title: 'Woodstove 2 — виробниче креслення', mass: 'Маса (оцінка)', steel: 'Сталь', scale: 'не в масштабі', date: 'Дата' },
    unitM: 'м', total: 'Разом швів', tolUnit: 'мм', csvTolLabel: 'ДОПУСКИ', csvNoteLabel: 'ПРИМІТКА',
    csvTolerances: "ISO 2768-mK (деталі), ISO 13920-BF (зварні вузли), ISO 9013 (різ); шви ISO 2553, процес 135, ISO 5817-C; зазори вільних деталей уже враховані в розмірах",
  },
  en: {
    weldsTitle: 'Welds (ISO 2553)', fitsTitle: 'Fits and thermal gaps', notesTitle: 'Technical requirements',
    weld: {
      shell: 'Body shell', seams: 'Front/top strip seams', collar: 'Flue collar',
      bell: 'Internal flue bell', tubeSeam: 'Tube longitudinal seam', legs: 'Legs',
      doorFrame: 'Door frame', hinges: 'Hinges', rails: 'Baffle rails', gasPath: 'Gas paths',
      airDucts: 'Air ducts', cleanout: 'Cleaning port',
    },
    fit: {
      baffle: (r) => `Baffle: blank ${r.lengthMm} mm, assumed temp. ${r.tempC} C (assumption) -> growth ${r.growthMm} mm, gap ${r.gapMm} mm/side, cut ${r.cutMm} mm.`,
      rail: (r) => `Support angle: leg ${r.legMm} mm, opposite-side bearing ${r.bearingMm} mm${r.status === 'fix' ? ` - needs >=${r.legNeedMm} mm` : ''}.`,
      baffleRear: (r) => `Baffle (depth, front stop): blank ${r.lengthMm} mm -> cut ${r.cutMm} mm, rear gap ${r.gapMm} mm (hot ${r.hotGapMm} mm), front pass ${r.frontGapMm} mm.`,
      board: (r) => `Refractory board above baffle: gap ${r.gapMm} mm/side, cut ${r.cutMm} mm.`,
      tube: (r) => `Secondary tube (stainless): blank ${r.lengthMm} mm, assumed temp. ${r.tempC} C (assumption) -> axial float ${r.floatMm} mm, hole D${r.holeMm} mm.`,
      tertiary: (r) => `Tertiary tube (stainless): blank ${r.lengthMm} mm -> axial float ${r.floatMm} mm, hole D${r.holeMm} mm.`,
      brick: (r) => `Firebrick: blank ${r.lengthMm} mm, assumed temp. ${r.tempC} C (assumption) -> gap ${r.gapMm} mm/side.`,
      glass: (r) => `Door glass: gap ${r.gapMm} mm/side, cut tolerance +/-${r.tolMm} mm.`,
      door: (r) => `Door: opening overlap ${r.overlapMm} mm${r.status === 'fix' ? ` - needs >=${r.needMm} mm` : ` (>=${r.needMm} mm)`}.`,
      flue: (r) => `Collar <-> pipe: D${r.pipeMm} mm into collar D${r.collarIdMm} mm, insertion depth >=${r.insertMm} mm.`,
    },
    notes: [
      'Linear tolerances for parts - ISO 2768-mK unless stated otherwise.',
      'Welded-assembly tolerances (body overall size) - ISO 13920-BF.',
      'Sheet/tube cutting - ISO 9013; deburr and clean weld edges of mill scale.',
      'Fillet welds - process 135 (MAG), leg size per ISO 2553, quality ISO 5817-C.',
      'Loose-part gaps (baffle, board, secondary tube, firebrick, glass) are sized for kindling: a hot part in a cold body, EN 1993-1-2.',
      'Steady-state model: kindling and charcoal burn-down are not modelled; efficiency and output are estimates, not CFD or certification.',
    ],
    tb: { title: 'Woodstove 2 - production drawing', mass: 'Mass (estimate)', steel: 'Steel', scale: 'not to scale', date: 'Date' },
    unitM: 'm', total: 'Total weld', tolUnit: 'mm', csvTolLabel: 'TOLERANCES', csvNoteLabel: 'NOTE',
    csvTolerances: 'ISO 2768-mK (parts), ISO 13920-BF (welded assemblies), ISO 9013 (cutting); welds ISO 2553, process 135, ISO 5817-C; loose-part gaps already included in sizes',
  },
};

// Попередження правдоподібності Test Burn (чисті тексти; параметри - values з checkTestBurnPlausibility).
export const TB_TXT = {
  uk: {
    TB_OVER_UNITY: ({ eff }) => `Віддача більша за енергію палива (${eff.toFixed(0)} % > 100 %) — неможливо. Перевірте масу закладки, вологість і виміряне тепло. ККД не показано, у журнал не пишеться.`,
    TB_EFF_HIGH: ({ eff, max }) => `ККД ${eff.toFixed(0)} % вищий за стелю моделі (${max} %) — для дров-печі малоймовірно, перевірте ввід.`,
    TB_FUEL_AUTO: ({ kg }) => `Паливо — модельна закладка ${kg} кг, а не фактично спалена маса. Для точного ККД перейдіть на ручну масу.`,
    TB_LOAD_OVER_MAX: ({ kg, max }) => `Закладка ${kg} кг більша за максимум топки (${max} кг).`,
    TB_TEMP_ORDER: ({ glass, top }) => `Ваш вимір T скла (${glass}°C) вищий за T верху печі (${top}°C) — перевірте виміри.`,
    TB_HOURS_SHORT: ({ hours, min }) => `Час горіння ${hours} год коротший за ${min} год — закладку так швидко не спалити, перевірте тривалість.`,
    TB_POWER_HIGH: ({ fuelKw, grossKw, ratio, kg, hours }) => `Закладка ${kg} кг за ${hours} год — це ${fuelKw.toFixed(0)} кВт палива, у ${ratio.toFixed(1)}× більше за модельну потужність топки (${grossKw} кВт): нереальна витрата дров.`,
    TB_POWER_FAR: ({ measuredKw, predictedKw, ratio }) => `Виміряна потужність ${measuredKw.toFixed(1)} кВт далека від модельної ${predictedKw} кВт (у ${ratio.toFixed(1)}×) — перевірте виміри.`,
  },
  en: {
    TB_OVER_UNITY: ({ eff }) => `Output exceeds fuel energy (${eff.toFixed(0)} % > 100 %) — impossible. Check load mass, moisture and measured heat. Efficiency is not shown and the test is not logged.`,
    TB_EFF_HIGH: ({ eff, max }) => `Efficiency ${eff.toFixed(0)} % is above the model ceiling (${max} %) — unlikely for a wood stove, check the input.`,
    TB_FUEL_AUTO: ({ kg }) => `Fuel is the model load ${kg} kg, not the mass actually burned. Switch to manual mass for an accurate efficiency.`,
    TB_LOAD_OVER_MAX: ({ kg, max }) => `Load ${kg} kg exceeds the firebox maximum (${max} kg).`,
    TB_TEMP_ORDER: ({ glass, top }) => `Your glass temp. reading (${glass}°C) is above your stove-top reading (${top}°C) — check the readings.`,
    TB_HOURS_SHORT: ({ hours, min }) => `Burn time ${hours} h is shorter than ${min} h — a load cannot burn that fast, check the duration.`,
    TB_POWER_HIGH: ({ fuelKw, grossKw, ratio, kg, hours }) => `Load ${kg} kg in ${hours} h means ${fuelKw.toFixed(0)} kW of fuel, ${ratio.toFixed(1)}× the model firebox power (${grossKw} kW): unrealistic wood consumption.`,
    TB_POWER_FAR: ({ measuredKw, predictedKw, ratio }) => `Measured power ${measuredKw.toFixed(1)} kW is far from the model ${predictedKw} kW (${ratio.toFixed(1)}×) — check the readings.`,
  },
};

export const WARN_TXT = {
  uk: {
    SMOKE_RISK: 'Ризик димлення: замало первинного і вторинного повітря.',
    OVERHEAT_RISK: `Перегрів: висока потужність при сталі ≤${STEEL_THIN_MM} мм.`,
    INEFFICIENT_MODE: `Неефективний режим: ККД < ${EFFICIENCY_LOW_PCT}%.`,
    DIRTY_GLASS: 'Закопчення скла: вузький air-wash при сильному полум’ї.',
    DRAFT_WEAK: (pa) => `Слабка тяга (${pa} Па): збільшіть висоту/Ø димоходу або інтенсивність.`,
    BAFFLE_GAP: 'Великий передній зазор бафля — гази йдуть повз догорання.',
    STARTUP_LONG: 'Start-up з довгим горінням — перевірте подачу повітря.',
    SECONDARY_RESTRICTED: 'Замала площа secondary-отворів для обʼєму топки.',
    SECONDARY_COLD: 'Secondary air недостатньо підігрівається перед догоранням.',
    SECONDARY_INTAKE_LOW: (pct) => `Повзун нижнього входу secondary ${pct} % < ${INTAKE_MIN_STOP_PCT} %: вторинне горіння задихається (дим, креозот). На печі поставте механічний упор ${INTAKE_MIN_STOP_PCT} %.`,
    AIRWASH_JETS: 'Air-wash може працювати струменями: розширте slot або зменште intake.',
    AIRWASH_LOW: 'Недостатнє покриття скла повітряною завісою.',
    // Тексти з температурою несуть позначку джерела: це модельна оцінка (кластер L; тест звіряє всі тексти з «°C»).
    STEEL_OVERHEAT: (c) => `Корпус ~${c}°C (модельна оцінка) при сталі ≤${STEEL_THIN_MM} мм: збільшіть ізоляцію або товщину сталі.`,
    // Друге речення: модель не переносить вологість на ризик креозоту (T виходу газів із вологістю не падає; рішення власника
    // не змінювати фізику), тож попередження прямо каже, що в реальності це не так. Без цифр; той самий текст — у physics-model.js.
    WET_WOOD: (m) => `Вологість ${m}% знижує температуру допалювання та ККД. Модель не переносить вологість на ризик креозоту: у реальності вологі дрова креозоту додають.`,
    SECONDARY_INACTIVE: (c) => `Вторинне горіння не запалюється: T зони допалювання ${c}°C нижча за поріг запалювання (модельна оцінка).`,
    MIX_RICH: (p) => `Замало повітря (Φ=${p}): дим і CO. Додайте вторинне/третинне повітря.`,
    MIX_LEAN: (p) => `Багато повітря (Φ=${p}): зона охолоджується, зайві втрати.`,
    // Друге речення — та сама позначка «розрахункове значення, у реальності коливається (…)», що біля ККД і T виходу.
    CREOSOTE_RISK: (c) => `Димові гази на виході з димоходу ${c}°C < ${CREOSOTE_WARN_C}°C: конденсат і креозот. ${calcSentence('uk')}`,
    CATALYST_COLD: (c) => `Каталізатор не прогрітий (T зони допалювання ${c}°C, модельна оцінка): байпас відкрито.`,
    CONNECTOR_LONG: (cm) => `Горизонтальний патрубок ${cm} см довший за практичну рекомендацію ~${CONNECTOR_MAX_CM} см: гірша тяга, більше сажі. Відступи до горючого — за чинними пожежними та будівельними нормами.`,
  },
  en: {
    SMOKE_RISK: 'Smoke risk: too little primary and secondary air.',
    OVERHEAT_RISK: `Overheat: high output with ≤${STEEL_THIN_MM} mm steel.`,
    INEFFICIENT_MODE: `Inefficient mode: efficiency < ${EFFICIENCY_LOW_PCT}%.`,
    DIRTY_GLASS: 'Sooty glass: narrow air-wash with strong flame.',
    DRAFT_WEAK: (pa) => `Weak draft (${pa} Pa): increase stack height/Ø or intensity.`,
    BAFFLE_GAP: 'Large baffle front gap — gases bypass afterburning.',
    STARTUP_LONG: 'Start-up with long burn — check air supply.',
    SECONDARY_RESTRICTED: 'Secondary opening area is too small for the firebox volume.',
    SECONDARY_COLD: 'Secondary air is not preheated enough before afterburning.',
    SECONDARY_INTAKE_LOW: (pct) => `Bottom secondary intake at ${pct} % < ${INTAKE_MIN_STOP_PCT} %: the secondary burn starves (smoke, creosote). Fit a ${INTAKE_MIN_STOP_PCT} % mechanical stop.`,
    AIRWASH_JETS: 'Air-wash may jet: widen the slot or reduce intake.',
    AIRWASH_LOW: 'Air-wash coverage across the glass is too low.',
    STEEL_OVERHEAT: (c) => `Body ~${c}°C (model estimate) with ≤${STEEL_THIN_MM} mm steel: increase insulation or steel thickness.`,
    WET_WOOD: (m) => `Moisture ${m}% lowers afterburn temperature and efficiency. The model does not factor moisture into creosote risk: in reality, wet wood produces more creosote.`,
    SECONDARY_INACTIVE: (c) => `Secondary combustion does not ignite: afterburn-zone temperature ${c}°C is below the ignition threshold (model estimate).`,
    MIX_RICH: (p) => `Too little air (Φ=${p}): smoke and CO. Add secondary/tertiary air.`,
    MIX_LEAN: (p) => `Too much air (Φ=${p}): zone cools, extra losses.`,
    CREOSOTE_RISK: (c) => `Gas at the flue outlet ${c}°C < ${CREOSOTE_WARN_C}°C: condensation and creosote. ${calcSentence('en')}`,
    CATALYST_COLD: (c) => `Catalyst not at light-off (afterburn-zone temperature ${c}°C, model estimate): bypass open.`,
    CONNECTOR_LONG: (cm) => `Horizontal connector ${cm} cm is longer than the practical recommendation of ~${CONNECTOR_MAX_CM} cm: weaker draft, more soot. Clearances to combustibles — follow the current fire and building codes.`,
  },
};

// Яке саме поле метрик підставляти в кожен ПАРАМЕТРИЗОВАНИЙ текст WARN_TXT.
// Раніше app.js мав ланцюжок if-ів із «здогадкою» entry(m.draftPa) у кінці:
// новий код із функцією (CONNECTOR_LONG) мовчки отримував тягу й показував
// «патрубок 21 см …» замість 150 см. Тепер відповідність перевіряє тест.
export const WARN_ARG = {
  DRAFT_WEAK: 'draftPa',
  SECONDARY_INTAKE_LOW: 'secondaryAirPct',
  STEEL_OVERHEAT: 'bodyTempC',
  WET_WOOD: 'moisturePct',
  SECONDARY_INACTIVE: 'combustionTempC',
  CATALYST_COLD: 'combustionTempC',
  MIX_RICH: 'equivalenceRatio',
  MIX_LEAN: 'equivalenceRatio',
  CREOSOTE_RISK: 'exitFlueTempC',
  CONNECTOR_LONG: 'connectorCm',
};

export const VALIDATION_TXT = {
  uk: {
    DOOR_TOO_WIDE: (v) => `Дверцята ${v.doorW} см > доступні ${v.usableW.toFixed(1)} см.`,
    DOOR_TOO_HIGH: (v) => `Дверцята ${v.doorH} см > доступні ${v.usableH.toFixed(1)} см.`,
    BAFFLE_TOO_HIGH: (v) => `Висота бафля ${v.height} см конфліктує з верхньою кришкою.`,
    PRIMARY_OUTSIDE: (v) => `Розкладка primary має проліт ${v.span.toFixed(1)} см і виходить за панель.`,
    BAFFLE_GAP_LARGE: (v) => `Зазор бафля ${v.gap} см завеликий.`,
    CHIMNEY_NARROW: (v) => `Труба ${v.diameter} см замала (треба ≥${v.min} см): ризик зворотного ходу диму та CO.`,
    CHIMNEY_LARGE: (v) => `Труба ${v.diameter} см завелика (треба ≤${v.max} см): гази охолонуть, конденсат і креозот.`,
    LINING_THICK: (v) => `Шамот ${v.thickness} см суттєво зменшує топку.`,
    LINER_OVERFILL: (v) => `Ізоляція + шамот не залишають топки: внутрішні ${v.innerW}×${v.innerD} см (потрібно ≥8 см).`,
    BAFFLE_REFRACTORY_HIGH: (v) => `Бафль ${v.height} см + refractory ${v.refractory} см не влазять під кришку.`,
    SECONDARY_CHANNEL_WIDE: (v) => `Secondary канал ${v.width} см заширокий для топки ${v.innerW} см.`,
    AIRWASH_CHANNEL_WIDE: (v) => `Air-wash канал ${v.width} см + дверцята ${v.door} см не влазять у фасад.`,
    GAS_HOOD_TIGHT: (v) => `Димова полиця завузька (${v.depth} см) — гази не встигають пройти канал.`,
    REAR_OUTLET_NO_ROOM: (v) => `Задній вихід не вміщується: корпус ${v.height} см замалий між бафлем і кришкою (треба ≥${v.need} см). Лишіть верхній вихід.`,
    CONNECTOR_LONG: (v) => `Горизонтальний патрубок ${v.length} см довший за практичну рекомендацію ~${CONNECTOR_MAX_CM} см: гірша тяга, більше сажі. Відступи до горючого — за чинними пожежними та будівельними нормами.`,
    REAR_SHIELD_CUT: (v) => `Задній екран обрізано під комір на висоті ${v.y} см — тут одностінна труба без екрана, витримайте відступ до стіни.`,
    BOTTOM_INTAKE_NO_ROOM: (v) => `Нижній вхід secondary: ніжки ${v.legs} см — під днищем немає місця для каналу (потрібно ≥${v.need} см просвіту). Підніміть ніжки або вимкніть опцію.`,
    BOTTOM_INTAKE_CHOKED: (v) => `Нижній вхід secondary: вузьке місце каналу ${v.area} см² менше за отвори ${v.need} см² — витрату задає канал, а не повзун. Підніміть ніжки (вищий профіль) або зменшіть отвори.`,
  },
  en: {
    DOOR_TOO_WIDE: (v) => `Door ${v.doorW} cm > available ${v.usableW.toFixed(1)} cm.`,
    DOOR_TOO_HIGH: (v) => `Door ${v.doorH} cm > available ${v.usableH.toFixed(1)} cm.`,
    BAFFLE_TOO_HIGH: (v) => `Baffle height ${v.height} cm conflicts with the top cover.`,
    PRIMARY_OUTSIDE: (v) => `Primary layout span ${v.span.toFixed(1)} cm exceeds the panel.`,
    BAFFLE_GAP_LARGE: (v) => `Baffle gap ${v.gap} cm is too large.`,
    CHIMNEY_NARROW: (v) => `Flue ${v.diameter} cm is too small (need ≥${v.min} cm): backdraft and CO risk.`,
    CHIMNEY_LARGE: (v) => `Flue ${v.diameter} cm is too large (need ≤${v.max} cm): gases cool, condensation and creosote.`,
    LINING_THICK: (v) => `Firebrick ${v.thickness} cm significantly reduces the firebox.`,
    LINER_OVERFILL: (v) => `Insulation + firebrick leave no firebox: inner ${v.innerW}×${v.innerD} cm (need ≥8 cm).`,
    BAFFLE_REFRACTORY_HIGH: (v) => `Baffle ${v.height} cm + refractory ${v.refractory} cm do not fit under the top.`,
    SECONDARY_CHANNEL_WIDE: (v) => `Secondary channel ${v.width} cm is too wide for firebox ${v.innerW} cm.`,
    AIRWASH_CHANNEL_WIDE: (v) => `Air-wash channel ${v.width} cm + door ${v.door} cm do not fit the front.`,
    GAS_HOOD_TIGHT: (v) => `Smoke hood is too tight (${v.depth} cm) — gases cannot pass the channel.`,
    REAR_OUTLET_NO_ROOM: (v) => `Rear outlet does not fit: ${v.height} cm body is too low between baffle and top (need ≥${v.need} cm). Keep the top outlet.`,
    CONNECTOR_LONG: (v) => `Horizontal connector ${v.length} cm is longer than the practical recommendation of ~${CONNECTOR_MAX_CM} cm: weaker draft, more soot. Clearances to combustibles — follow the current fire and building codes.`,
    REAR_SHIELD_CUT: (v) => `Rear heat shield is cut around the collar at ${v.y} cm — the single-wall pipe is unshielded there, keep clearance to the wall.`,
    BOTTOM_INTAKE_NO_ROOM: (v) => `Bottom secondary intake: ${v.legs} cm legs leave no room for the duct under the bottom (need ≥${v.need} cm of clearance). Raise the legs or turn the option off.`,
    BOTTOM_INTAKE_CHOKED: (v) => `Bottom secondary intake: the narrowest channel section ${v.area} cm² is smaller than the holes ${v.need} cm² — the duct, not the slider, sets the flow. Raise the legs (taller profile) or reduce the holes.`,
  },
};

// Пояснення вибору виходу труби (compareOutlets). Тексти НАВМИСНО не
// перебільшують: різниця тяги заднього виходу складається з охолодження
// патрубка (фізика) і модельного штрафу за коліно (умовність — реальний
// трійник коштує 0.03–0.16 Па). ККД ПЕЧІ від місця виходу не залежить:
// його задає внутрішній шлях газів (бафль, полиця, перепускна стінка).
export const OUTLET_TXT = {
  uk: {
    ROUTE_UP: (v) => `Труба йде вгору над піччю, тож верхній вихід не потребує жодного повороту. ККД печі однаковий (Δ ${v.dEff} п.п.): його задає внутрішній шлях газів, а не місце виходу. Верхній: тяга ${v.draftTop} Па проти ${v.draftRear} Па, газ на виході з димоходу тепліший на ${-v.dExitC} °C (модельна оцінка; менше креозоту), сажа падає назад у топку. Задній дав би +${v.pipeGainPct} п.п. тепла в кімнату завдяки ${v.pipeCm} см одностінного патрубка — ціною тяги й чистки горизонталі. Увага: більшу частину цієї різниці тяги дає модельний штраф за поворот; фізично трійник коштує лише десяті частки Па, реальна втрата — охолодження патрубка (≈5 % тяги на 30 см).`,
    ROUTE_WALL: (v) => `Димохід у стіні позаду: верхній вихід сам додає ${v.turnsTop} повороти й зайву трубу над піччю, задній — ${v.turnsRear} (без урахування слайдера «Вигинів»). Тому задній дає ${v.draftRear} Па проти ${v.draftTop} Па і на ${v.dExitC} °C тепліший газ на виході з димоходу (модельна оцінка). ККД печі той самий (Δ ${v.dEff} п.п.); верхній натомість віддав би на ${-v.pipeGainPct} п.п. більше тепла в кімнату трубою. Увага: більшу частину цієї різниці тяги дає модельний штраф за поворот; фізично трійник коштує лише десяті частки Па, реальна втрата — охолодження патрубка (≈5 % тяги на 30 см).`,
    REAR_NO_ROOM: () => 'Між бафлем і кришкою немає місця під задній комір — доступний лише верхній вихід.',
  },
  en: {
    ROUTE_UP: (v) => `The chimney runs straight up above the stove, so the top outlet needs no turn at all. Stove efficiency is the same (Δ ${v.dEff} pp): it is set by the internal gas path, not by where the gas leaves. Top: draft ${v.draftTop} Pa vs ${v.draftRear} Pa, gas at the flue outlet ${-v.dExitC} °C hotter (model estimate; less creosote), soot falls back into the firebox. The rear outlet would add +${v.pipeGainPct} pp of heat to the room from ${v.pipeCm} cm of single-wall connector — at the cost of draft and sweeping a horizontal run. Note: most of this draft gap is the model's per-turn penalty; physically a tee costs only tenths of a Pa, the real loss is connector cooling (≈5 % of draft at 30 cm).`,
    ROUTE_WALL: (v) => `With a wall chimney behind, the top outlet itself adds ${v.turnsTop} turns plus extra pipe above the stove, the rear one ${v.turnsRear} (not counting the "Bends" slider). So the rear gives ${v.draftRear} Pa vs ${v.draftTop} Pa and gas at the flue outlet ${v.dExitC} °C hotter (model estimate). Stove efficiency is unchanged (Δ ${v.dEff} pp); the top outlet would instead release ${-v.pipeGainPct} pp more heat into the room through its pipe. Note: most of this draft gap is the model's per-turn penalty; physically a tee costs only tenths of a Pa, the real loss is connector cooling (≈5 % of draft at 30 cm).`,
    REAR_NO_ROOM: () => 'No room for the rear collar between baffle and top — only the top outlet is available.',
  },
};

export const TOUR = {
  uk: [
    '<b>Бафль</b> — подовжує шлях газів, піднімає догорання. Контролюй висоту/кут/зазор.',
    '<b>Air-wash</b> — щілина над склом + приток. Вузька щілина + сильний вогонь = кіптява.',
    '<b>Режими</b> — пресет повітря і полум\'я. Розрахунок (модельна оцінка) враховує площі каналів і підігрів.',
    '<b>Креслення</b> — front/side/top з SVG-розмірами. Камера фіксується.',
    '<b>Експорт</b> - GLTF/STL: 3D-модель для перегляду й обміну (у файлі немає нотатки безпеки); для виробництва - креслення SVG, DXF і BOM (оцінка, а не проєкт, експертиза чи сертифікація); JSON - для обміну конфігом.',
  ],
  en: [
    '<b>Baffle</b> — lengthens gas path, boosts afterburning. Tune height/angle/gap.',
    '<b>Air-wash</b> — slot above glass + intake. Narrow slot + strong fire = soot.',
    '<b>Modes</b> — air & flame presets. The calculation (a model estimate) accounts for opening areas and preheat.',
    '<b>Drawings</b> — front/side/top with SVG dimensions. Camera is locked.',
    '<b>Export</b> - GLTF/STL: a 3D model for viewing and sharing (the file carries no safety note); for fabrication use the SVG drawing, DXF and BOM (an estimate, not a design, expert review or certification); JSON for sharing configs.',
  ],
};

// «Загальна інструкція з безпеки» (фаза 3, кластер S) — ЄДИНЕ джерело тексту для всіх точок рішення: екран (короткий
// рядок під розділом «Розрахунок», поза його <details>, і блок «Монтаж і безпека»), друк, SVG-креслення, DXF, повідомлення
// про чуже посилання й про конфіг із файлу JSON. Словами цього блоку не користується ніхто напряму: js/safety.js
// віддає його як структуру, простий текст або безпечний HTML.
// Український текст ЗАТВЕРДЖЕНО ВЛАСНИКОМ і подано дослівно (тест порівнює його з еталоном): без змін і доповнень.
// Єдині числа в тексті: 85 °C, 20 °C, 101, 112 (нумерація 1..11 додається при показі). Назв нормативних документів
// тут немає: лише загальне «чинні пожежні та будівельні норми». Англійський переклад — той самий зміст, без
// доданих і змінених чисел.
// Структура: heading; shortLine (короткий рядок, завжди видимий); sharedExtra (додається до короткого рядка, коли
// відкрито конфіг із чужого посилання); importedExtra (так само, коли конфіг завантажено з файлу JSON);
// statusTitle + status (вступний абзац повної інструкції); sections[11]. Речення importedExtra затверджено власником
// 2026-12-01 (uk); en — переклад за зразком sharedExtra.
export const SAFETY_TXT = {
  uk: {
    heading: `Загальна інструкція з безпеки`,
    shortLine: `Розрахунок — спрощена модель з оціночними константами: це не проєкт, не експертиза і не сертифікація. Реальні значення відрізняються (вологість дров, тяга, погода, якість виготовлення). Перед будівництвом і монтажем прочитайте «Загальну інструкцію з безпеки».`,
    sharedExtra: `Це конфігурація з чужого посилання, вона не перевірена. Перевірте всі розміри й параметри самі.`,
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
  },
  en: {
    heading: `General safety instruction`,
    shortLine: `The calculation is a simplified model with estimated constants: it is not a design, not an expert review and not a certification. Real values differ (wood moisture, draft, weather, build quality). Before construction and installation, read the "General safety instruction".`,
    sharedExtra: `This is a configuration from someone else's link and it has not been verified. Check all dimensions and parameters yourself.`,
    importedExtra: `This is a configuration from an imported file and it has not been verified. Check all dimensions and parameters yourself.`,
    statusTitle: `About this calculation`,
    status: `This is a simplified model with estimated constants, not a design, expert review or certification. Responsibility for the construction, installation and operation of the stove lies with whoever builds and uses it.`,
    sections: [
      { title: `Location`, body: `Find out whether solid fuel is permitted in your building and room (an apartment building, a wooden or timber-frame house, a garage, a workshop) and whether approvals are needed. The stove must be accessible for inspection and cleaning.` },
      { title: `Clearances to combustibles`, body: `There is no universal figure: it depends on the temperature of the stove and the pipe, on shields, air gaps and the wall material. In international practice it is chosen so that the neighboring combustible surface does not get hotter than about 85 °C (at a room temperature of 20 °C). For factory-made appliances this is confirmed by the manufacturer's testing, while a homemade stove has no such testing. So add a safety margin, install non-combustible shields with an air gap, and measure the heating during trial burns. The requirements are set by the fire and building codes currently in force in Ukraine.` },
      { title: `Floor`, body: `A non-combustible base under the stove and in front of the firebox door, to catch embers. Take into account the weight of the stove and its lining and the load-bearing capacity of the floor structure.` },
      { title: `Chimney`, body: `A separate chimney for each stove; not a ventilation duct and not shared with a gas appliance. A short horizontal connector, as few bends as possible, gas-tight joints, access for cleaning, a cap that keeps out rain and snow. Through a ceiling, walls and a roof — only through an insulated pass-through with non-combustible filling; do not hide a hot single-wall pipe inside building structures.` },
      { title: `Air and CO`, body: `The stove burns room air, so a supply of fresh air is needed. Do not switch on a powerful exhaust fan while the stove is burning: it can reverse the draft and push smoke and CO into the room. Install CO and smoke alarms (in the room with the stove and in the bedrooms) and check them. Do not cut off the chimney draft while there are still embers in the firebox.` },
      { title: `First burns`, body: `Start with small loads and increase them gradually: the lining dries out and defects show up. Do not leave the stove unattended, look for smoke at the seams, and measure the temperature of the nearby walls, floor and shields. If any combustible material gets hot or there is smoke in the room — put the fire out and find the cause.` },
      { title: `Fuel`, body: `Well-dried firewood: wet wood produces soot, creosote and less heat. Do not burn trash, plastic, painted or treated wood; do not light the fire with flammable liquids.` },
      { title: `Daily use`, body: `Keep combustibles (clothing, furniture, firewood) away. The body and the glass get very hot: put a guard around the stove to keep children and animals away. Put ash in a metal container with a lid, away from combustibles: the embers in it stay hot for a long time.` },
      { title: `Maintenance`, body: `Clean the chimney and the stove regularly, more often with wet fuel and when running the stove in a smoldering mode (more creosote forms in these conditions). A drop in draft, or smoke when the door is opened is a reason to stop. Keep a fire extinguisher nearby.` },
      { title: `Chimney fire (roaring noise, sparks from the pipe)`, body: `Shut off the air to the firebox, do not pour water on it, get everyone out, call 101 or 112. Before using the stove again, have it inspected by a qualified specialist.` },
      { title: `Qualified specialist`, body: `Involve a qualified specialist in the design, the critical welded joints, the chimney installation and the acceptance inspection, especially in a wooden house or where the chimney passes through the roof.` },
    ],
  },
};

// Нотатка для DXF (затверджено власником; редакцію «NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION» затверджено 2026-12-01:
// вона дзеркалить український короткий рядок «не проєкт, не експертиза і не сертифікація»). ЛИШЕ ASCII й однакова для
// обох мов: R12 не знає UTF-8, у файлі немає кодової сторінки, тож кирилиця в DXF перетворилась би на «кракозябри».
// Без `%` і переносів рядка (див. safety.js).
export const SAFETY_DXF_NOTE = 'ESTIMATE ONLY - NOT A DESIGN, EXPERT REVIEW OR CERTIFICATION. READ THE GENERAL SAFETY INSTRUCTION BEFORE BUILDING.';
