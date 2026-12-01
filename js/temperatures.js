// Реєстр температур, які показує інтерфейс (фаза 3, кластер L). Модуль без DOM: його читають app.js і тести.
//
// Навіщо. В інтерфейсі є кілька РІЗНИХ температур з різним походженням, а слово «димохід» у двох підписах означало
// різні місця. Тут кожна температура має джерело, роль (газ / повітря / поверхня), місце в тракті й ключ підпису
// (STR у js/i18n.js). Підпис = роль + місце + джерело: «модельна оцінка» або «ваш вимір, у модель не входить».
//
// Два джерела:
//  - MODEL_TEMPS: модельна оцінка — число з PhysicsModel.evaluate().metrics. Це стаціонарна оцінка, а не вимір.
//    Показується числом у блоці «Expert» (cell), кольором 3D-зони (zone) і/або всередині тексту попередження
//    (тоді ряд знаходять за WARN_ARG у i18n.js, а власного підпису ряд не має).
//  - USER_TEMPS: ваш вимір з Test Burn (config.testBurn.*TempC). У PhysicsModel.evaluate вони НЕ входять (тест: зміна
//    цих полів лишає результат ідентичним); читає їх лише перевірка TB_TEMP_ORDER («скло не гарячіше за верх»).
//
// Правило (AGENTS.md): нова температура в інтерфейсі спершу вноситься сюди й отримує підпис у обох мовах. Тест
// звіряє реєстр з index.html, app.js, словниками й метриками моделі, тож нереєстрована температура його ламає.
//
// Шлях газу в моделі (рядки ідуть за ним): допалювання → за теплообмінними ходами печі → вхід у димохід → вихід із
// димоходу. Це ОКРЕМІ оцінки (кожна має власну формулу), а не один профіль: на стандартній серії вони не
// суперечать одна одній (спадають), але між сусідніми може бути великий розрив (REPORT §4).

// metric  — поле PhysicsModel.evaluate().metrics;
// label   — ключ STR із підписом (null: окремого підпису немає, температура названа лише в тексті попередження);
// cell    — id елемента-значення в index.html (Expert); null — числом не показується;
// zone    — 3D-зона, яку цією температурою фарбує applyThermalZones: меш, нижня й верхня межа шкали кольору (°C).
//           Шкали в зон РІЗНІ, тож однаковий колір у різних зонах — не однакова температура (див. thermalZonesHint);
// role    — що саме міряє оцінка: 'gas' | 'air' | 'surface'; place — де саме (опорне слово для тесту підписів).
export const MODEL_TEMPS = [
  { key: 'secondaryPreheat', metric: 'secondaryPreheatC', label: 'secondaryPreheat', cell: 'm-secondary-preheat', role: 'air', place: 'secondaryChannel' },
  { key: 'airwashPreheat', metric: 'airWashPreheatC', label: 'airwashPreheat', cell: 'm-airwash-preheat', role: 'air', place: 'airwashChannel' },
  // T газу в зоні вторинного горіння: з неї ККД допалювання й поріг запалювання (secondaryActive).
  { key: 'afterburn', metric: 'combustionTempC', label: 'combustionTemp', cell: 'm-combustion-temp', zone: { mesh: 'zoneFirebox', lo: 420, hi: 1100 }, role: 'gas', place: 'afterburnZone' },
  // Лише колір 3D-зони над бафлем: проміжна оцінка між двома сусідніми (число в інтерфейсі не показується).
  { key: 'baffleExit', metric: 'baffleExitTempC', label: 'thermalZonesHint', cell: null, zone: { mesh: 'zoneAfterburn', lo: 160, hi: 900 }, role: 'gas', place: 'baffleExit' },
  // T газу за теплообмінними ходами ВСЕРЕДИНІ печі (до патрубка): з неї втрати тепла з димом і ККД. НЕ T у трубі.
  { key: 'afterHeatExchange', metric: 'modeledFlueTempC', label: 'flueModelTemp', cell: 'm-flue-temp', zone: { mesh: 'zoneChimney', lo: 120, hi: 650 }, role: 'gas', place: 'heatExchange' },
  // T газу на вході у вертикальний димохід (після патрубка, якщо він є): з неї тяга й T виходу.
  { key: 'flueInlet', metric: 'stackGasC', label: 'stackGas', cell: 'm-stack-gas', zone: null, role: 'gas', place: 'flueInlet' },
  // T газу на виході з димоходу (оголовок): з неї CREOSOTE_RISK і порівняння виходів труби.
  { key: 'flueOutlet', metric: 'exitFlueTempC', label: 'exitFlueTemp', cell: 'm-exit-flue', zone: null, role: 'gas', place: 'flueOutlet' },
  // T поверхні корпусу: лише в тексті STEEL_OVERHEAT.
  { key: 'body', metric: 'bodyTempC', label: null, cell: null, zone: null, role: 'surface', place: 'body' },
];

// field — поле config.testBurn; input — id слайдера в index.html; label — ключ підпису; short — короткий ключ для підсумку.
export const USER_TEMPS = [
  { key: 'flue', field: 'flueTempC', input: 'flueTempC', label: 'flueTemp', short: 'tbShortFlue', place: 'flue' },
  { key: 'stoveTop', field: 'stoveTopTempC', input: 'stoveTopTempC', label: 'stoveTemp', short: 'tbShortTop', place: 'stoveTop' },
  { key: 'glass', field: 'glassTempC', input: 'glassTempC', label: 'glassTemp', short: 'tbShortGlass', place: 'glass' },
];

// Метрики моделі, що виглядають як температури, але в інтерфейсі НЕ показуються (ні числом, ні кольором, ні в тексті):
// штраф вологості (°C знижки T допалювання) і внутрішній поріг запалювання. Тест вимагає, щоб кожна метрика-температура
// була або в MODEL_TEMPS, або тут, тож нова температура не з'явиться непоміченою.
export const HIDDEN_TEMP_METRICS = ['moisturePenaltyC', 'secondaryIgnitionC'];
