// woodstove2 app: сцена + UI + креслення SVG + тур + експорт
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defaultConfig, saveConfig, normalizeConfig, applyModePreset, applyModelPreset, validateConfig, rearOutletLayout, encodeConfig, getByPath, setByPath, hasDoorGlass, OPERATION_PRESETS, MODEL_PRESETS } from './config.js';
import { PhysicsModel, compareOutlets, fitAirToPhi, MODEL_VERSION } from './physics-model.js';
import { bootState } from './persist.js';
import { parseConfigText, applyImported, LIMITS } from './sanitize.js';
import { buildStove, disposeGroup } from './stove-builder.js';
import { exportGLTF, exportSTL } from './exporters.js';
import { buildBOM, bomToCsv, buildDrawingSVG, buildDXF } from './bom.js';
import { calibrateFromLog, isCalibrationCurrent, evaluateCalibration, detectJournalDesync, refreshLogPredictions, emptyCalibration, mergeCalibration, configSnapshot } from './calibration.js';
import { designInternals } from './autodesign.js';
import { PURPOSES, requiredPowerKw, roomVolume, sizeStoveForPower, evaluateRoom } from './room.js';
import { computeTestBurnCore, checkTestBurnPlausibility } from './test-burn.js';
import { configVerdict, phiGaugeState, PHI_TARGET } from './thresholds.js';
import { STR, TB_TXT, WARN_TXT, WARN_ARG, VALIDATION_TXT, OUTLET_TXT, TOUR, getLang, setLang } from './i18n.js';
import { html, raw, setHtml, writeHtml } from './html.js';
import { JOURNAL_KEY, JOURNAL_MAX, parseJournal, appendEntry, csvField, csvDate } from './journal.js';
import { createToaster } from './toast.js';
import { safetyShortLine, safetyHtml, safetyPrintHtml, safetyShortPrintHtml, safetyNoticeText, sharedNotice, SAFETY_IMPORT_NOTICE_KEY } from './safety.js';
import { MODEL_TEMPS, USER_TEMPS } from './temperatures.js';

let lang = getLang();
const t = (k) => (STR[lang] && STR[lang][k]) || STR.uk[k] || k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Ізолює будь-який крок ініціалізації/рендеру: помилка в одній панелі не повинна
// зривати побудову 3D-сцени (інцидент: один ReferenceError ховав піч повністю).
const safe = (fn, label = '') => { try { return fn(); } catch (e) { console.error('step failed' + (label ? ' [' + label + ']' : '') + ':', e); } };

// Старт: збережений конфіг / share-лінк -> санітизація -> міграція -> designInternals.
// Усе в try-catch (persist.js): збій дає типову піч і повідомлення, а не порожню панель.
// Збережена або поділена піч авторитетна: бафль НЕ перепідбираємо (інакше F5 мовчки
// давав іншу піч, ніж у сесії).
const boot = bootState({ hash: location.hash });
let config = boot.config;
// Прибираємо #config з адреси завжди (і після помилки): інакше він перекриватиме
// подальші правки та «Скинути» після F5.
if (boot.clearHash) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ } }
const cache = new Map(); // кеш матеріалів
const COMPARE_KEY = 'woodstove2CompareV1';

// Неблокуючі повідомлення (#notices). Текст береться за ключем і перекладається
// при зміні мови (data-notice), тож uk/en завжди актуальні. Ключі безпеки (js/safety.js) мають складений
// текст, якого немає в STR (інакше короткий рядок дублювався б): його віддає safetyNoticeText().
const noticeText = (key) => safetyNoticeText(key, lang) ?? t(key);
function showNotice(key, kind = 'info') {
  const box = document.getElementById('notices');
  if (!box) return;
  if ([...box.children].some((n) => n.dataset.notice === key)) return; // без дублів
  const el = document.createElement('div');
  el.className = 'notice' + (kind === 'error' ? ' error' : kind === 'warn' ? ' warn' : '');
  el.dataset.notice = key;
  const text = document.createElement('span'); text.textContent = noticeText(key);
  const close = document.createElement('button'); close.type = 'button'; close.className = 'ghost';
  close.textContent = '×'; close.title = t('noticeClose'); close.setAttribute('aria-label', t('noticeClose'));
  close.addEventListener('click', () => el.remove());
  el.append(text, close);
  box.appendChild(el);
}
const noticeKind = (key) => (key.startsWith('importErr_') || key.startsWith('shareErr_') || key === 'bootFailed' ? 'error' : 'info');
function retranslateNotices() {
  document.querySelectorAll('#notices .notice').forEach((el) => {
    el.querySelector('span').textContent = noticeText(el.dataset.notice);
    const b = el.querySelector('button');
    b.title = t('noticeClose'); b.setAttribute('aria-label', t('noticeClose'));
  });
}

// ---------- сцена ----------
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1115);
const camera = new THREE.PerspectiveCamera(config.camera.fov, innerWidth / innerHeight, 0.5, 4000);
camera.position.set(190, 170, 220);
// WebGL може бути недоступним (вимкнене апаратне прискорення, старий пристрій, віддалений
// стіл, політика браузера): конструктор тоді кидає виняток. Раніше це валило весь модуль -
// порожня сторінка, хоча фізика, BOM і калькулятор приміщення WebGL не потребують.
// Тепер renderer = null, а все 3D-залежне вимикається (див. HAS_3D нижче).
function createRenderer() {
  try {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(innerWidth, innerHeight);
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(r.domElement);
    return r;
  } catch (e) { console.warn('WebGL unavailable, 3D disabled:', e && e.message); return null; }
}
const renderer = createRenderer();
const HAS_3D = renderer !== null;

let controls = null;
if (HAS_3D) {
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 80; controls.maxDistance = 800;
}
// Без WebGL на місці полотна - зрозуміле повідомлення, а 3D-елементи керування
// (позначені data-needs-3d) вимикаються з поясненням. Викликається і при зміні мови.
function applyNo3dState() {
  if (HAS_3D) return;
  let msg = document.getElementById('no-webgl');
  if (!msg) {
    msg = document.createElement('div'); msg.id = 'no-webgl'; msg.setAttribute('role', 'alert');
    container.appendChild(msg);
  }
  msg.textContent = t('webglUnavailable');
  document.querySelectorAll('[data-needs-3d]').forEach((el) => {
    el.disabled = true; el.setAttribute('aria-disabled', 'true'); el.title = t('webglDisabledReason');
  });
}

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(150, 230, 130); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -250; key.shadow.camera.right = 250;
key.shadow.camera.top = 300; key.shadow.camera.bottom = -100;
scene.add(key);
const rim = new THREE.DirectionalLight(0x88aaff, 0.5); rim.position.set(-140, 120, -160); scene.add(rim);
// P1: підсвітка для розрізу — світить із камери, щоб «фальш-кришки» зрізу
// (onBeforeCompile у applySection) не тонули в чорному ambient 0.55 на фоні
// 0x0f1115 (виміряно на скрінах дослідження internals-3d).
const sectionFill = new THREE.PointLight(0xfff1e0, 0.9, 0, 0);
camera.add(sectionFill); scene.add(camera);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400),
  new THREE.MeshStandardMaterial({ color: config.colors.floor, roughness: 0.92 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(1200, 120, 0x3a4150, 0x232833); grid.position.y = 0.05; scene.add(grid);
const axes = new THREE.AxesHelper(80); scene.add(axes);

// ---------- стан анімацій ----------
let stove = null, refs = {};
let doorCur = 0, doorTarget = 0;
let explodeCur = config.explode.enabled ? 1 : 0, explodeTarget = explodeCur;
const doorOpenAngle = () => (config.door.hingeSide === 'right' ? 1 : -1) * THREE.MathUtils.degToRad(config.door.openAngleDeg);

function rebuildStove() {
  if (!HAS_3D) return; // без WebGL сцену не будуємо (фізика/BOM від неї не залежать)
  if (stove) { scene.remove(stove); disposeGroup(stove); }
  const built = buildStove(config, cache);
  stove = built.group; refs = built.refs;
  scene.add(stove);
  doorTarget = config.door.isOpen ? doorOpenAngle() : 0;
  doorCur = doorTarget; refs.doorPivot.rotation.y = doorCur;
  floor.material.color.set(config.colors.floor);
  applyVisibility(); applySection(); applyGrid(); applyExplode(1); syncCamera(false);
  applyThermalZones(PhysicsModel.evaluate(config).metrics);
}
let rebuildTimer = 0;
const scheduleRebuild = () => { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuildStove, 120); };

function applyVisibility() {
  if (!refs.firebrick) return;
  refs.firebrick.visible = config.visibility.firebrick;
  refs.baffle.visible = config.visibility.baffle;
  if (refs.refractoryRoof) refs.refractoryRoof.visible = config.visibility.baffle;
  refs.airSystems.visible = config.visibility.airChannels;
  refs.chimney.visible = refs.collar.visible = config.visibility.chimney;
  if (refs.flow) refs.flow.visible = config.flow.visible;
}
const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
// P1: фальш-кришки розрізу. Замість порожнистих зрізаних боксів (просто
// clippingPlanes на FrontSide) непрозорі матеріали при розрізі стають
// DoubleSide + shadowSide BackSide (без цього — shadow acne на шамоті,
// перевірено скріном у дослідженні) і отримують один патч onBeforeCompile,
// що фарбує «зворотні» грані суцільним світлим кольором — тоді видно
// перетин стінки/полиці/труби, а не дірку. Прозорі й MeshBasicMaterial
// (скло, innerChamber, зони, дим, стрілки потоків) пропускаємо: інакше
// напівпрозора зона innerChamber заливається кольором зрізу.
function patchSectionCap(m) {
  if (m.userData.sectionCapPatched) return;
  m.userData.sectionCapPatched = true;
  const prevCompile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer_) => {
    if (prevCompile) prevCompile(shader, renderer_);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) gl_FragColor = vec4(mix(diffuse, vec3(1.0), 0.35) * 0.85, 1.0);\n#endif',
    );
  };
  m.customProgramCacheKey = () => 'section-cap';
}
function applySection() {
  const on = config.visibility.section;
  const planes = on ? [sectionPlane] : [];
  sectionFill.visible = on;
  if (!stove) return;
  stove.traverse((n) => {
    const mats = Array.isArray(n.material) ? n.material : (n.material ? [n.material] : []);
    for (const m of mats) {
      m.clippingPlanes = planes; m.clipShadows = true;
      const capable = !m.transparent && m.type !== 'MeshBasicMaterial';
      if (capable) {
        patchSectionCap(m);
        m.side = on ? THREE.DoubleSide : THREE.FrontSide;
        m.shadowSide = on ? THREE.BackSide : null;
      }
      m.needsUpdate = true;
    }
  });
}
function applyGrid() {
  const show = config.visibility.grid !== false;
  grid.visible = show; axes.visible = show;
}
function heatColor(t, lo, hi) {
  const k = THREE.MathUtils.clamp((t - lo) / Math.max(1, hi - lo), 0, 1);
  return new THREE.Color().setHSL((1 - k) * 0.62, 0.9, 0.5); // синій → червоний
}
function applyThermalZones(metrics = null) {
  const on = config.visibility.thermal;
  if (refs.thermalZones) refs.thermalZones.visible = on;
  // Легенда зон (текст) видна лише при увімкненому чекбоксі: кольори — модельна оцінка, у кожної зони своя шкала.
  const legend = document.getElementById('thermalZonesHint');
  if (legend) legend.hidden = !on;
  if (!on || !metrics) return;
  // Яка температура фарбує яку зону й у якій шкалі — у реєстрі температур (js/temperatures.js, поле zone); значення
  // метрик і межі шкал ті самі, що були тут літералами (420–1100, 160–900, 120–650): колір не змінився.
  for (const row of MODEL_TEMPS) {
    const mesh = row.zone && refs[row.zone.mesh];
    if (mesh) mesh.material.color.copy(heatColor(metrics[row.metric], row.zone.lo, row.zone.hi));
  }
}
function applyExplode(snap = 0) {
  if (snap) explodeCur = explodeTarget;
  const dist = config.explode.distanceCm;
  // Задній вихід від'єднується НАЗАД і трохи вгору — уздовж власної осі
  // патрубка, а не вертикально крізь суцільну кришку.
  const rear = config.chimney.outlet === 'rear';
  const flueOff = rear ? [0, dist * 0.4, -dist * 1.2] : [0, dist * 1.2, 0];
  const map = {
    chimney: flueOff, collar: flueOff,
    doorPivot: [0, 0, dist * 0.9], firebrick: [-dist * 0.4, 0, 0],
    baffle: [dist * 0.35, dist * 0.2, 0], airSystems: [0, 0, dist * 0.65], chamber: [0, 0, -dist * 0.35],
  };
  for (const [k, v] of Object.entries(map)) {
    const n = refs[k]; if (!n?.userData.basePosition) continue;
    n.position.set(n.userData.basePosition.x + v[0] * explodeCur, n.userData.basePosition.y + v[1] * explodeCur, n.userData.basePosition.z + v[2] * explodeCur);
  }
}

// ---------- камера / види ----------
function syncCamera(reposition = true) {
  if (!controls) return;
  camera.fov = config.camera.fov; camera.updateProjectionMatrix();
  const ty = THREE.MathUtils.clamp(config.camera.targetY, config.dimensions.legHeightCm + 10, config.dimensions.legHeightCm + config.dimensions.heightCm);
  controls.target.set(0, ty, 0);
  if (reposition) {
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1) dir.set(1, 0.7, 1);
    dir.normalize().multiplyScalar(config.camera.distance);
    camera.position.copy(controls.target.clone().add(dir));
  }
  controls.update();
}
const DRAW_DEFS = {
  'drawing-front': { pos: [0, 75, 380], up: [0, 1, 0], dims: ['W', 'H'] },
  'drawing-side': { pos: [380, 75, 0], up: [0, 1, 0], dims: ['D', 'H'] },
  'drawing-top': { pos: [0, 460, 0.01], up: [0, 0, -1], dims: ['W', 'D'] },
};
function applyViewMode() {
  const overlay = document.getElementById('drawing-overlay');
  const m = config.viewMode;
  document.getElementById('viewMode').value = m;
  // Без WebGL видові режими (вони спираються на камеру/контроли) не працюють; збережений
  // viewMode не чіпаємо, щоб він повернувся на пристрої з WebGL.
  if (!HAS_3D) { overlay.style.display = 'none'; return; }
  if (m === '3d') { overlay.style.display = 'none'; controls.enabled = true; camera.up.set(0, 1, 0); syncCamera(true); applyGrid(); return; }
  const def = DRAW_DEFS[m]; if (!def) return;
  controls.enabled = false;
  // Сітка/осі — орієнтир для 3D-виду; на технічному кресленні вони не мають
  // сенсу і, гірше, дають діагональ через увесь кадр поверх виносок. Ховаємо
  // незалежно від чекбокса «Сітка/осі» (config.visibility.grid) і повертаємо
  // applyGrid() при поверненні в 3D — вище.
  grid.visible = false; axes.visible = false;
  camera.position.set(...def.pos); camera.up.set(...def.up);
  controls.target.set(0, config.dimensions.legHeightCm + config.dimensions.heightCm * 0.5, 0);
  camera.lookAt(controls.target);
  // updateProjectionMatrix() оновлює лише проєкцію; project() у renderOverlaySVG
  // читає ще й СВІТОВУ матрицю (position/lookAt), яка інакше лишається
  // застарілою на один кадр — виноски малювались з NaN-координатами одразу
  // після зміни пресета/габаритів у режимі креслення.
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  overlay.style.display = 'block'; renderOverlaySVG();
}
function project(v3) {
  const v = v3.clone().project(camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
}
function renderOverlaySVG() {
  const { widthCm: W, depthCm: D, heightCm: H, legHeightCm: L } = config.dimensions;
  const u = t('unitCm');
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  const dims = [];
  if (config.viewMode === 'drawing-front') {
    dims.push({ t: `W: ${W} ${u}`, a: new THREE.Vector3(-W / 2, L + 4, D / 2 + 3), b: new THREE.Vector3(W / 2, L + 4, D / 2 + 3) });
    dims.push({ t: `${t('bodyH')}: ${H} ${u}`, a: new THREE.Vector3(W / 2 + 7, L, D / 2 + 3), b: new THREE.Vector3(W / 2 + 7, L + H, D / 2 + 3) });
    if (L > 0) {
      dims.push({ t: `${t('legsH')}: ${L} ${u}`, a: new THREE.Vector3(-W / 2 - 7, 0, D / 2 + 3), b: new THREE.Vector3(-W / 2 - 7, L, D / 2 + 3) });
      dims.push({ t: `${t('totalH')}: ${H + L} ${u}`, a: new THREE.Vector3(W / 2 + 22, 0, D / 2 + 3), b: new THREE.Vector3(W / 2 + 22, L + H, D / 2 + 3) });
    }
  } else if (config.viewMode === 'drawing-side') {
    dims.push({ t: `D: ${D} ${u}`, a: new THREE.Vector3(W / 2 + 3, L + 4, -D / 2), b: new THREE.Vector3(W / 2 + 3, L + 4, D / 2) });
    dims.push({ t: `${t('bodyH')}: ${H} ${u}`, a: new THREE.Vector3(W / 2 + 3, L, D / 2 + 8), b: new THREE.Vector3(W / 2 + 3, L + H, D / 2 + 8) });
    if (L > 0) {
      dims.push({ t: `${t('legsH')}: ${L} ${u}`, a: new THREE.Vector3(W / 2 + 3, 0, -D / 2 - 7), b: new THREE.Vector3(W / 2 + 3, L, -D / 2 - 7) });
      dims.push({ t: `${t('totalH')}: ${H + L} ${u}`, a: new THREE.Vector3(W / 2 + 18, 0, D / 2 + 8), b: new THREE.Vector3(W / 2 + 18, L + H, D / 2 + 8) });
    }
  } else {
    const y = L + H + 4;
    dims.push({ t: `W: ${W} ${u}`, a: new THREE.Vector3(-W / 2, y, D / 2 + 5), b: new THREE.Vector3(W / 2, y, D / 2 + 5) });
    dims.push({ t: `D: ${D} ${u}`, a: new THREE.Vector3(W / 2 + 5, y, -D / 2), b: new THREE.Vector3(W / 2 + 5, y, D / 2) });
  }
  for (const dm of dims) {
    const a = project(dm.a), b = project(dm.b);
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
    line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
    line.setAttribute('stroke', '#e8ebf1'); line.setAttribute('stroke-width', '2');
    svg.appendChild(line);
    for (const p of [a, b]) {
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); c.setAttribute('r', '4'); c.setAttribute('fill', '#4f8cff');
      svg.appendChild(c);
    }
    const tx = (a.x + b.x) / 2, ty = (a.y + b.y) / 2 - 14;
    // Підпис будуємо через DOM (textContent), а не розміткою: dm.t містить переклад і числа.
    const label = document.createElementNS(svgNS, 'g');
    const rect = document.createElementNS(svgNS, 'rect');
    for (const [k, v] of Object.entries({ x: tx - 52, y: ty - 12, width: 104, height: 24, rx: 6, fill: 'rgba(10,13,18,.9)', stroke: '#4f8cff' })) rect.setAttribute(k, v);
    const text = document.createElementNS(svgNS, 'text');
    for (const [k, v] of Object.entries({ x: tx, y: ty + 5, 'text-anchor': 'middle', 'font-size': 12, fill: '#fff' })) text.setAttribute(k, v);
    text.textContent = dm.t;
    label.append(rect, text);
    svg.appendChild(label);
  }
  const ov = document.getElementById('drawing-overlay');
  ov.replaceChildren(svg);
}

// ---------- фізика ----------
function renderPhysics() {
  const r = PhysicsModel.evaluate(config);
  const kwU = lang === 'en' ? 'kW' : 'кВт';
  document.getElementById('m-eff').textContent = `${r.metrics.efficiencyPct}%`;
  document.getElementById('m-kw').textContent = `${r.metrics.heatOutputKw} ${kwU}`;
  document.getElementById('m-burn').textContent = `${r.metrics.burnTimeHours} ${t('unitH')}`;
  document.getElementById('m-draft').textContent = `${r.metrics.draftPa} ${t('unitPa')} · ${r.metrics.fireboxLiters} ${t('unitL')}`;
  document.getElementById('m-secondary-area').textContent = `${r.metrics.secondaryOpeningAreaCm2} cm²`;
  document.getElementById('m-secondary-velocity').textContent = `${r.metrics.secondaryVelocityMs} m/s`;
  // Дверцята без скла: air-wash немає, тож замість нулів його клітинки показують прочерк.
  const washCells = hasDoorGlass(config);
  document.getElementById('m-airwash-area').textContent = washCells ? `${r.metrics.airWashOpeningAreaCm2} cm²` : '—';
  document.getElementById('m-airwash-velocity').textContent = washCells ? `${r.metrics.airWashVelocityMs} m/s` : '—';
  // Усі модельні температури блоку Expert (T повітря після підігріву, допалювання, за теплообмінником, вхід і вихід
  // димоходу) ставляться з реєстру js/temperatures.js: підпис, джерело й місце в тракті живуть там, а не по рядках.
  for (const row of MODEL_TEMPS) {
    const el = row.cell ? document.getElementById(row.cell) : null;
    if (el) el.textContent = `${r.metrics[row.metric]} °C`;
  }
  if (!washCells) document.getElementById('m-airwash-preheat').textContent = '—';
  document.getElementById('m-residence').textContent = `${r.metrics.gasResidenceSeconds} s`;
  document.getElementById('m-flue-loss').textContent = `${r.metrics.flueLossPct}%`;
  document.getElementById('m-thermal-eff').textContent = `${r.metrics.combustionEfficiencyPct}% → ${r.metrics.efficiencyPct}%`;
  document.getElementById('m-secondary-active').textContent = r.metrics.secondaryActive ? t('secActive') : t('secInactive');
  document.getElementById('m-equiv-ratio').textContent = `${r.metrics.equivalenceRatio} (λ${r.metrics.lambda})`;
  document.getElementById('m-tertiary-area').textContent = `${r.metrics.tertiaryAreaCm2} cm²`;
  // Нижній вхід secondary: «відкрито / повна» і послідовна площа шляху.
  // Прочерк — коли каналу фізично немає (низькі ніжки або опція вимкнена).
  safe(() => {
    const el = document.getElementById('m-intake-area');
    if (el) el.textContent = r.metrics.secondaryIntakeFullCm2 > 0 ? `${r.metrics.secondaryIntakeOpenCm2} / ${r.metrics.secondaryIntakeFullCm2} cm²` : '—';
    const pathEl = document.getElementById('m-intake-path');
    if (pathEl) pathEl.textContent = `${r.metrics.secondaryPathAreaCm2} cm²`;
  }, 'intakeMetrics');
  const roomPipeEl = document.getElementById('m-room-pipe');
  if (roomPipeEl) roomPipeEl.textContent = `${r.metrics.roomPipeGainPct}% (Σ ${r.metrics.efficiencyWithPipePct}%)`;
  const ul = document.getElementById('warnings'); ul.replaceChildren();
  // Єдиний вердикт (thresholds.js): геометрія + фізичні danger/warn + посадки BOM.
  // Банер «коректна» і «Проблем не виявлено» залежать від ОДНОГО level.
  let bom = null;
  safe(() => { bom = buildBOM(config, r, lang); }, 'bom');
  // Кімната входить у вердикт: «піч завелика/замала» не сумісна з банером «коректна».
  let room = null;
  safe(() => { room = evaluateRoom(config); }, 'room');
  const verdict = configVerdict(validateConfig(config), r.warnings, bom ? bom.fitIssues : 0, room ? room.status : 'ok');
  if (!r.warnings.length) {
    const li = document.createElement('li');
    li.textContent = t(verdict.level === 'ok' ? 'noIssues' : 'noPhysicsWarnings');
    ul.appendChild(li);
  }
  for (const wmsg of r.warnings) {
    const li = document.createElement('li'); li.className = wmsg.level;
    li.textContent = `[${wmsg.code}] ${warnText(wmsg.code, wmsg.message, r.metrics)}`;
    ul.appendChild(li);
  }
  // Захист: падіння одного рендер-кроку (напр., друкарська помилка в новій панелі)
  // не має приховувати всю піч. Кожен крок — ізольований.
  safe(() => renderValidation(verdict, room));
  safe(renderOutletVerdict);
  safe(() => renderTestBurn());
  safe(renderTestLog);
  safe(() => renderBomSummary(r, bom));
  safe(renderCalibrationSummary);
  safe(() => renderAutoSummary(r));
  safe(() => renderRoomSummary(room));
  safe(() => applyThermalZones(r.metrics));
}

// Живий вердикт «який вихід кращий саме тут». Клас 'ok' — обраний вихід і є
// переможцем, 'warn' — користувач обрав інший (що дозволено: це проєкт, а не
// заборона). Числа беремо з compareOutlets, щоб панель і фізика не розходились.
function renderOutletVerdict() {
  const target = document.getElementById('outletVerdict');
  if (!target) return;
  const { winner, code, values } = compareOutlets(config);
  const dict = OUTLET_TXT[lang] || OUTLET_TXT.uk;
  const explain = dict[code] || OUTLET_TXT.uk[code];
  const winnerLabel = t(winner === 'rear' ? 'outletRear' : 'outletTop');
  target.className = winner === config.chimney.outlet ? 'hint ok' : 'hint warn';
  target.textContent = `${t('outletRecommended')}: ${winnerLabel} — ${typeof explain === 'function' ? explain(values) : code}`;
}

function validationText(item) {
  const entry = VALIDATION_TXT[lang]?.[item.code] || VALIDATION_TXT.uk[item.code];
  return typeof entry === 'function' ? entry(item.values || {}) : item.code;
}

function renderValidation(verdict, room = null) {
  const list = document.getElementById('validationList');
  if (!list) return;
  const result = validateConfig(config);
  list.replaceChildren();
  // Банер — лише з verdict.level: «коректна» тільки при 'ok'.
  const banner = {
    ok: ['ok', '✓', 'validConfig'], warn: ['warning', '!', 'validConfigNotes'],
    danger: ['error', '✕', 'validConfigDanger'], error: ['error', '✕', 'validConfigErrors'],
  }[verdict.level];
  const bli = document.createElement('li'); bli.className = banner[0]; bli.textContent = `${banner[1]} ${t(banner[2])}`;
  list.appendChild(bli);
  if (verdict.level === 'ok') return;
  result.errors.forEach((item) => {
    const li = document.createElement('li'); li.className = 'error';
    li.textContent = `✕ ${validationText(item)}`; list.appendChild(li);
  });
  result.warnings.forEach((item) => {
    const li = document.createElement('li'); li.className = 'warning';
    li.textContent = `! ${validationText(item)}`; list.appendChild(li);
  });
  if (room && (room.status === 'oversized' || room.status === 'low')) {
    const li = document.createElement('li'); li.className = 'warning';
    li.textContent = `! ${t('secPurpose')}: ${roomStatusText(room)}`; list.appendChild(li);
  }
}

// Підсумок оцінки кімнати одним реченням (спільний для блоку кімнати, валідації й друку).
function roomStatusText(r) {
  if (r.status === 'low') return t('roomNotEnough');
  if (r.status === 'oversized') return t('roomOversized').replace('${ratio}', r.ratio);
  return t('roomEnough');
}

function computeTestBurn() {
  return computeTestBurnCore(PhysicsModel.evaluate(config), config.testBurn);
}

function renderTestBurn() {
  const target = document.getElementById('testBurnResult');
  if (!target || !config.testBurn) return;
  const r = computeTestBurn();
  const { predicted, test, loadKg } = r;
  const loadInput = document.getElementById('loadKg');
  const loadOutput = document.getElementById('loadKg-v');
  if (loadInput) { loadInput.value = loadKg; loadInput.disabled = test.loadMode === 'auto'; }
  if (loadOutput) loadOutput.textContent = `${loadKg} ${t('unitKg')}`;
  const recommendation = document.getElementById('loadRecommendation');
  if (recommendation) recommendation.textContent = `${t('recommendedLoad')}: ${predicted.metrics.recommendedLoadKg} ${t('unitKg')} · ${t('maxLoad')}: ${predicted.metrics.maxLoadKg} ${t('unitKg')}`;
  // Три температури — ВАШІ виміри (у модель не входять): кожна з назвою, а не голі числа (раніше «260°C / 420°C / 180°C»).
  // Дим — не вимір, а 3D-налаштування, тому відокремлений крапкою з комою й позначений (3D).
  // Дверцята без скла: T скла в підсумок не входить.
  const userTemps = USER_TEMPS.filter((row) => row.key !== 'glass' || hasDoorGlass(config));
  const readings = userTemps.map((row) => `${t(row.short)} ${test[row.field]}°C`).join(' · ');
  // Слайдери мають початкові значення; доки їх не змінили, це приклад, а не «ваші виміри».
  const isExample = userTemps.every((row) => test[row.field] === defaultConfig.testBurn[row.field]);
  const tempSummary = `${t(isExample ? 'tbExampleReadings' : 'tbYourReadings')}: ${readings}; ${t('smokeShort')} (3D) ${test.smokeOpacityPct}%`;
  if (!r.hasMeasurement) {
    setHtml(target, html`<div><b>${t('predicted')}:</b> ${predicted.metrics.heatOutputKw} ${t('unitKw')} · ${predicted.metrics.efficiencyPct}% (${t('modelBurnHours')} ${predicted.metrics.burnTimeHours} ${t('unitH')})</div>
      <div><b>${t('fuelInput')}:</b> ${r.fuelInputPowerKw.toFixed(2)} ${t('unitKw')} · ${r.fuelEnergyKwh.toFixed(1)} ${t('unitKwh')}</div>
      <div class="sub">${t('needUsefulHeat')} · ${tempSummary}</div>${plausibilityList(r)}`);
    return;
  }
  const statusClass = Math.abs(r.errorPct) <= 15 ? '' : 'bad';
  setHtml(target, html`<div><b>${t('predicted')}:</b> ${predicted.metrics.heatOutputKw} ${t('unitKw')} · ${predicted.metrics.efficiencyPct}% (${t('modelBurnHours')} ${predicted.metrics.burnTimeHours} ${t('unitH')})</div>
    <div><b>${t('measured')}:</b> ${r.measuredPower.toFixed(2)} ${t('unitKw')} · ${r.measuredEfficiency == null ? '—' : r.measuredEfficiency.toFixed(1) + '%'}</div>
    <div>${tempSummary}</div>
    <div class="${statusClass}"><b>${t('error')}:</b> ${r.errorPct >= 0 ? '+' : ''}${r.errorPct.toFixed(1)}%</div>${plausibilityList(r)}`);
}

function plausibilityList(r) {
  const items = checkTestBurnPlausibility(r, { hasGlass: hasDoorGlass(config) });
  if (!items.length) return '';
  const dict = TB_TXT[getLang()] || TB_TXT.uk;
  return html`<ul class="tb-warn">${items.map((i) => html`<li class="${i.severity}">${dict[i.code](i.values)}</li>`)}</ul>`;
}

const TEST_LOG_KEY = JOURNAL_KEY;
function getTestLog() {
  try { return parseJournal(localStorage.getItem(TEST_LOG_KEY)); } catch { return []; }
}
function setRawJournal(raw) {
  try { if (raw === null || raw === undefined) localStorage.removeItem(TEST_LOG_KEY); else localStorage.setItem(TEST_LOG_KEY, raw); } catch { /* ignore */ }
}

// ---------- підтвердження та скасування ----------
// Тости (js/toast.js): підтвердження небезпечної дії і 9-секундне «Скасувати», що відновлює
// знімок ЦІЛКОМ - конфіг, журнал, камеру й анімаційний стан (explode). Знімок один і живе в
// памʼяті: нова дія замінює попередній.
const UNDO_MS = 9000;
const toaster = createToaster(document.getElementById('toasts'));
function takeSnapshot() {
  let journal = null;
  try { journal = localStorage.getItem(TEST_LOG_KEY); } catch { /* ignore */ }
  return { config: structuredClone(config), journal, explodeTarget, cam: camera.position.toArray() };
}
function restoreSnapshot(snap) {
  if (snap.dropNotice) document.querySelector(`#notices .notice[data-notice="${snap.dropNotice}"]`)?.remove();
  config = snap.config;
  setRawJournal(snap.journal);
  explodeTarget = snap.explodeTarget; explodeCur = explodeTarget;
  camera.position.fromArray(snap.cam);
  saveConfig(config); cache.clear();
  safe(syncUI, 'undo.syncUI'); safe(rebuildStove, 'undo.rebuild'); safe(renderPhysics, 'undo.physics');
  safe(applyViewMode, 'undo.view'); safe(() => syncCamera(false), 'undo.camera');
  safe(syncDoorBtn); safe(syncExplodeBtn);
  toaster.show({ message: () => t('undoRestored'), autoMs: 3500 });
}
// «Скасувати» повертає знімок на момент дії, тож пізніші правки загубились би мовчки.
// Тому будь-яка наступна правка в панелі (input/change у фазі перехоплення, ще ДО обробника
// нової дії) закриває вікно скасування: що видно на екрані, те й можна повернути.
let undoOpen = false;
function offerUndo(msgKey, snap, extraActions = []) {
  toaster.show({
    message: () => t(msgKey), autoMs: UNDO_MS,
    onClose: () => { undoOpen = false; },
    actions: [{ label: () => t('undoBtn'), primary: true, onClick: () => restoreSnapshot(snap) }, ...extraActions],
  });
  // Прапорець - ПІСЛЯ show(): show() першим кроком закриває попередній тост, а його onClose скидає undoOpen. Виставлений
  // раніше, прапорець губився б, коли другий тост «Скасувати» замінює перший, і правка вже не закривала б вікно скасування.
  undoOpen = true;
}
// Крок підтвердження: тост без таймера з двома кнопками. Фокус - на безпечній «Ні».
function confirmThen(msgKey, yesKey, action) {
  const opener = document.activeElement; // після закриття тосту фокус вертається на кнопку-ініціатор
  const back = () => { if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus(); };
  toaster.show({
    message: () => t(msgKey), kind: 'warn', autoMs: 0, focusFirst: true,
    onClose: (reason) => { if (reason !== 'replaced') back(); },
    actions: [
      { label: () => t('confirmCancel') },
      { label: () => t(yesKey), primary: true, onClick: action },
    ],
  });
}
// Дія, що змінює проєкт: знімок до, виконати, показати «Скасувати».
function withUndo(msgKey, action) {
  const snap = takeSnapshot();
  action();
  offerUndo(msgKey, snap);
}
function renderTestLog() {
  const ul = document.getElementById('testLog');
  if (!ul) return;
  const log = getTestLog();
  // Записи журналу - недовірені дані (localStorage), усе йде через html`` (екранування).
  const rows = log.slice(-8).reverse().map((e) => {
    const dev = e.deviationPct >= 0 ? '+' : '';
    // Підозрілі записи (підтверджені користувачем або старі з ККД, заклампованим до 100 %) - з позначкою; дані не змінюємо.
    const doubtful = e.suspect === true || +e.measuredEffPct >= 100;
    const mark = doubtful ? html`<span class="bad" title="${t('tbSuspectMark')}">⚠ </span>` : '';
    return html`<li>${mark}<b>${new Date(e.ts).toLocaleDateString()}</b> · ${e.mode} · ${e.species} · ${e.moisturePct}%<br>
      ${t('predicted')}: ${e.predictedKw} ${t('unitKw')} → ${t('measured')}: ${e.measuredKw} ${t('unitKw')} <span class="${Math.abs(e.deviationPct) <= 15 ? '' : 'bad'}">(${dev}${e.deviationPct}%)</span></li>`;
  });
  setHtml(ul, rows.length ? html`${rows}` : html`<li class="sub">${t('noTestsYet')}</li>`);
}
function calibrateModel() {
  const log = getTestLog();
  // Прогнози записів — за ПОТОЧНОЮ моделлю (збережені застаріли після оновлення фізики).
  const cal = calibrateFromLog(refreshLogPredictions(log), { excludeStartUp: !!config.calibration.excludeStartUp });
  if (!cal) { renderCalibrationSummary(); return false; }
  config.calibration = normalizeConfig({ ...config, calibration: mergeCalibration(cal, config.calibration) }).calibration;
  saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
  return true;
}

function saveTestToLog() {
  const r = computeTestBurn();
  if (!r.hasMeasurement) { renderTestBurn(); return; }
  if (r.overUnity) { renderTestBurn(); toaster.show({ message: () => t('testSaveBlocked'), kind: 'warn', autoMs: 8000 }); return; }
  // Підозрілий вимір (ККД вище стелі, нереальна витрата/час/потужність) - лише з підтвердженням:
  // інакше такий запис тихо тягне калібрування.
  const suspect = checkTestBurnPlausibility(r).some((i) => i.suspect);
  if (suspect) { confirmThen('tbConfirmSaveMsg', 'tbConfirmSaveYes', () => commitTestToLog(r, true)); return; }
  commitTestToLog(r, false);
}

function commitTestToLog(r, suspect) {
  const snap = takeSnapshot(); // до запису: «Скасувати» повертає журнал як був
  const uncal = PhysicsModel.evaluate({ ...config, calibration: { ...config.calibration, enabled: false } }).metrics.heatOutputKw;
  const entry = {
    ts: Date.now(), mode: r.predicted.mode, species: config.testBurn.woodSpecies,
    moisturePct: config.testBurn.woodMoisturePct, loadKg: r.loadKg, burnHours: config.testBurn.measuredBurnHours,
    usefulHeatKwh: r.measuredHeatKwh, predictedKw: +uncal.toFixed(2),
    predictedEffPct: r.predicted.metrics.efficiencyPct, measuredKw: +r.measuredPower.toFixed(2),
    measuredEffPct: +r.measuredEfficiency.toFixed(1), deviationPct: +r.errorPct.toFixed(1),
    config: configSnapshot(config), modelVersion: MODEL_VERSION,
    ...(suspect ? { suspect: true } : {}),
  };
  const { log, dropped, all } = appendEntry(getTestLog(), entry, JOURNAL_MAX);
  try { localStorage.setItem(TEST_LOG_KEY, JSON.stringify(log)); } catch { /* ignore */ }
  renderTestLog();
  // Обрізання журналу не мовчазне: кажемо, скільки відкинуто, і даємо вивантажити повний CSV
  // (до обрізання) або скасувати збереження.
  if (dropped.length) {
    toaster.show({
      message: () => t('journalTruncated').replace('${max}', JOURNAL_MAX), kind: 'warn', autoMs: 14000,
      actions: [
        { label: () => t('undoBtn'), primary: true, onClick: () => restoreSnapshot(snap) },
        { label: () => t('csvBtn'), keepOpen: true, onClick: () => exportTestLogCsv(all) },
      ],
    });
  }
}
function renderCalibrationSummary() {
  const target = document.getElementById('calibrationResult');
  if (!target) return;
  const cal = config.calibration || {};
  const log = getTestLog();
  const stats = evaluateCalibration(refreshLogPredictions(log), cal);
  const sync = detectJournalDesync(log);
  const clamped = Object.entries(cal.modeScale || {})
    .filter(([, v]) => v <= 0.8001 || v >= 1.1999)
    .map(([m]) => m);
  if (!cal.enabled || !stats) {
    const staleNote = cal.samples > 0 && !isCalibrationCurrent(cal) ? html` · <span class="bad">${t('calStale')}</span>` : '';
    const desyncPart = sync.count ? html` · <span class="bad">${t('calDesync').replace('${count}', sync.count)}</span>` : '';
    setHtml(target, cal.samples > 0
      ? html`<span class="sub">${t('calibrationSaved')} (${cal.samples})</span>${staleNote}${desyncPart}`
      : html`<span class="sub">${t('calibrationNeedsLog')}</span>`);
    return;
  }
  const modeRows = Object.entries(cal.modeScale || {})
    .filter(([, v]) => Math.abs(v - 1) > 0.001)
    .map(([m, v]) => `${m} ×${v}${clamped.includes(m) ? ` (${t('calClamped')})` : ''}`).join(' · ');
  const clampedNote = clamped.length ? html`<br><span class="sub">${t('calClampedNote')} ${clamped.join(', ')}</span>` : '';
  const desyncNote = sync.count ? html`<br><span class="bad">${t('calDesync').replace('${count}', sync.count)}</span>` : '';
  const excl = config.calibration.excludeStartUp ? html` (${t('calExcludeStartUp')})` : '';
  setHtml(target, html`<b>${t('calibrationApplied')}</b> · ${stats.samples} ${t('calibrationSamples')}${excl}<br>
    ${t('calibrationGlobal')}: ×${cal.globalScale}${modeRows ? ' · ' + modeRows : ''}${clampedNote}<br>
    ${t('calibrationDev')}: ${stats.beforeMaxAbsPct}% → <b>${stats.afterMaxAbsPct}%</b> ${t('calibrationMax')} · ${stats.beforeMeanAbsPct}% → <b>${stats.afterMeanAbsPct}%</b> ${t('calibrationMean')}${desyncNote}`);
}

function resetCalibration() {
  // Калібрування відновлюється з журналу, тож без підтвердження, але зі «Скасувати».
  withUndo('undoCalReset', () => {
    config.calibration = mergeCalibration(emptyCalibration(), config.calibration);
    saveConfig(config);
    renderPhysics();
  });
}

function exportTestLogCsv(fullLog = null) {
  const log = Array.isArray(fullLog) ? fullLog : getTestLog();
  if (!log.length) return;
  const header = 'date,mode,species,moisturePct,loadKg,burnHours,usefulHeatKwh,predictedKw,predictedEffPct,measuredKw,measuredEffPct,deviationPct';
  const rows = log.map((e) => [csvDate(e.ts), e.mode, e.species, e.moisturePct, e.loadKg, e.burnHours, e.usefulHeatKwh, e.predictedKw, e.predictedEffPct, e.measuredKw, e.measuredEffPct, e.deviationPct].map(csvField).join(','));
  const blob = new Blob([header + '\n' + rows.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `woodstove-test-log-${Date.now()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function syncModelOptions() {
  const select = document.getElementById('modelPreset');
  if (!select) return;
  const selected = select.value || 'ws6';
  setHtml(select, html`${Object.entries(MODEL_PRESETS).map(([id, preset]) => html`<option value="${id}">${t(preset.labelKey)}</option>`)}`);
  select.value = MODEL_PRESETS[selected] ? selected : 'ws6';
}

function getSavedCompare() {
  try {
    const raw = localStorage.getItem(COMPARE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function getCompareMetrics(cfg) {
  const physics = PhysicsModel.evaluate(cfg).metrics;
  return {
    [t('metricPower')]: `${physics.heatOutputKw} ${lang === 'en' ? 'kW' : 'кВт'}`,
    [t('metricEfficiency')]: `${physics.efficiencyPct}%`,
    [t('metricBurn')]: `${physics.burnTimeHours} ${t('unitH')}`,
    [t('metricDraft')]: `${physics.draftPa} ${t('unitPa')}`,
    [t('flueOutlet')]: t(cfg?.chimney?.outlet === 'rear' ? 'outletRear' : 'outletTop'),
    [t('metricWidth')]: `${cfg.dimensions.widthCm} ${t('unitCm')}`,
    [t('metricDepth')]: `${cfg.dimensions.depthCm} ${t('unitCm')}`,
    [t('metricHeight')]: `${cfg.dimensions.heightCm} ${t('unitCm')}`,
  };
}

function renderCompare() {
  const target = document.getElementById('compareContent');
  const saved = getSavedCompare();
  if (!saved) { setHtml(target, html`<p class="sub">${t('compareNone')}</p>`); return; }
  const before = getCompareMetrics(saved);
  const current = getCompareMetrics(config);
  // Збережене порівняння - недовірені дані (localStorage), тож значення екрануються.
  const rows = Object.keys(current).map((key) => html`<tr><td>${key}</td><td>${before[key]}</td><td>${current[key]}</td></tr>`);
  // Під таблицею — та сама підказка «розрахункове значення», що біля ККД на екрані (calcNote, одне джерело в i18n.js).
  setHtml(target, html`<table class="compare-table"><thead><tr><th></th><th>${t('compareSaved')}</th><th>${t('compareCurrent')}</th></tr></thead><tbody>${rows}</tbody></table><p class="calc-note">${t('calcNote')}</p>`);
}

function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function exportBomCsv() {
  const bom = buildBOM(config, null, lang);
  const csv = bomToCsv(bom, lang);
  downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), `woodstove-bom-${Date.now()}.csv`);
}

function exportDrawingSvg() {
  const svg = buildDrawingSVG(config, lang);
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `woodstove-drawing-${Date.now()}.svg`);
}

function exportDxf() {
  const dxf = buildDXF(config, lang);
  downloadBlob(new Blob([dxf], { type: 'application/dxf' }), `woodstove-cut-${Date.now()}.dxf`);
}

function updateRoomRows() {
  const mode = config.room.inputMode;
  const v = document.getElementById('volumeRow'); if (v) v.style.display = mode === 'volume' ? '' : 'none';
  const a = document.getElementById('areaRow'); if (a) a.style.display = mode === 'area' ? '' : 'none';
  const c = document.getElementById('ceilingRow'); if (c) c.style.display = mode === 'area' ? '' : 'none';
}

function renderPhiGauge(m, mode = config.operation.mode) {
  const marker = document.getElementById('phiMarker');
  const label = document.getElementById('phiLabel');
  const status = document.getElementById('phiStatus');
  if (!marker || !label || !status) return;
  const phi = m.equivalenceRatio;
  // Те саме округлення до 2 знаків, що й у MIX_RICH/MIX_LEAN (модель віддає готове значення).
  const phi2 = m.equivalenceRatio2;
  // Мапа Φ → позиція 0–100% на шкалі: Φ=0.1 → 0, Φ=1.0 → 100%.
  const left = clamp((phi - 0.1) / 0.9, 0, 1) * 100;
  marker.style.left = `${left}%`;
  // Статус порівнюємо з тим самим округленням (2 знаки), що й підпис: інакше Φ 0.504
  // показувало б «Φ = 0.50» поруч із «Φ > 0.5 — мало повітря».
  const phiShown = phi2;
  // Стан узгоджено з MIX_RICH/MIX_LEAN у «Проблемах» (phiGaugeState, thresholds.js):
  // «ризик» лише там, де є попередження; буфер і навмисні режими — нейтрально.
  const st = phiGaugeState(phiShown, mode);
  marker.style.background = st.tone === 'ok' ? '#22c55e' : st.tone === 'soft' ? '#eab308' : '#f97316';
  label.textContent = `Φ = ${phiShown.toFixed(2)}`;
  const phiSpan = document.createElement('span');
  if (st.tone === 'ok') phiSpan.style.color = '#86efac';
  // Тексти «мало / забагато повітря» радять крутити air-wash; без скла його немає - окремий варіант.
  phiSpan.textContent = t(!hasDoorGlass(config) && (st.key === 'phiRich' || st.key === 'phiLean') ? `${st.key}NoWash` : st.key);
  status.replaceChildren(phiSpan);
}

function autoPhi() {
  // Поєднання primary/secondary/air-wash intake, що дає Φ найближче до 0.45
  // (λ із площ: air-wash — третій важіль, див. fitAirToPhi у physics-model.js).
  const best = fitAirToPhi(config, PHI_TARGET);
  if (best) {
    config.primaryAir.openPct = best.primaryPct;
    config.operation.secondaryAirPct = best.secondaryPct;
    config.airWash.intakePct = best.washIntakePct;
    saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
  }
}

function renderRoomSummary(prepared = null) {
  const target = document.getElementById('roomResult');
  if (!target) return;
  const r = prepared || evaluateRoom(config);
  setHtml(target, html`${t('roomVolume')}: <b>${r.volume} ${t('unitM3')}</b> · ${t('roomNeed')}: <b>${r.targetKw} ${t('unitKw')}</b> · ${t('roomActual')}: <b>${r.actualKw} ${t('unitKw')}</b> (${t('roomForMode')} ${r.mode}) <span class="${r.status === 'low' ? 'bad' : r.status === 'oversized' ? 'warn' : 'ok'}">${roomStatusText(r)}</span>`);
}

function fitRoomToStove() {
  // Спочатку ставимо режим, що відповідає призначенню, і лише потім підбираємо габарити,
  // інакше підбір рахується для старого режиму і фактична потужність не збігається.
  const purpose = PURPOSES[config.room.purpose] || PURPOSES.room;
  applyModePreset(config, purpose.mode);
  designInternals(config);
  const volume = roomVolume(config.room);
  const target = requiredPowerKw(config.room.purpose, volume);
  const best = sizeStoveForPower(target, config);
  if (best) config = best.config;
  saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
}

function renderAutoSummary(r = null) {  const target = document.getElementById('autoSummary');
  if (!target) return;
  const m = (r || PhysicsModel.evaluate(config)).metrics;
  setHtml(target, html`<b>${t('autoTitle')}</b> · ${t('kEff')} <b>${m.efficiencyPct}%</b> · ${t('autoBaffle')} <b>${config.baffle.heightCm} ${t('unitCm')}</b> · ${t('autoChimney')} <b>Ø${config.chimney.diameterCm} ${t('unitCm')} × ${config.chimney.heightCm} ${t('unitCm')}</b> · ${t('autoInsulation')} <b>${config.thermal.insulationThicknessCm} ${t('unitCm')}</b> · ${t('autoSecondary')} <b>${config.secondaryAir.holeCount}×Ø${config.secondaryAir.holeDiameterCm}</b>`);
  renderPhiGauge(m, (r || PhysicsModel.evaluate(config)).mode);
}

function renderBomSummary(physicsResult = null, prebuilt = null) {  const target = document.getElementById('bomSummary');
  if (!target) return;
  const bom = prebuilt || buildBOM(config, physicsResult, lang);
  const fitNote = bom.fitIssues > 0 ? html`<br><span class="bad">${t('bomFitIssues').replace('${count}', bom.fitIssues)}</span>` : '';
  setHtml(target, html`${t('bomSteel')}: <b>${bom.totals.steelMassKg} ${t('unitKg')}</b> · ${t('bomArea')}: <b>${bom.totals.steelAreaM2} ${t('unitM2')}</b> · ${t('bomBrick')}: <b>${bom.totals.brickMassKg} ${t('unitKg')}</b> · ${t('bomInsulation')}: <b>${bom.totals.insulationMassKg} ${t('unitKg')}</b> · ${t('bomTotal')}: <b>${bom.totals.totalMassKg} ${t('unitKg')}</b><br>
    ${t('bomCut')}: <b>${bom.totals.cutAreaM2} ${t('unitM2')}</b> · ${t('bomWeld')}: <b>${bom.totals.weldMeters} ${t('unitM')}</b> · ${t('bomPurchased')}: <b>${bom.totals.purchasedCount}</b> · <span class="est">${t('bomEstimate')}</span>${fitNote}`);
}

function shareConfig() {
  const url = new URL(location.href);
  url.hash = `config=${encodeConfig(config)}`;
  const copied = navigator.clipboard?.writeText(url.href);
  if (copied) copied.then(() => {
    const button = document.getElementById('shareConfig');
    button.textContent = t('copied'); setTimeout(() => { button.textContent = t('share'); }, 1600);
  }).catch(() => window.prompt(t('share'), url.href));
  else window.prompt(t('share'), url.href);
}

function downloadScreenshot() {
  if (!HAS_3D) return;
  try {
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `woodstove-${Date.now()}.png`;
    link.href = dataUrl; link.click();
  } catch(e) { console.error('Screenshot failed:', e); }
}

// Вердикт і перелік зауважень для друку: документ не має мовчати про те, що видно на екрані
// (danger/warn фізики, геометрія, посадки BOM, стан кімнати) - рахується тим самим configVerdict.
function printVerdictBlock() {
  const r = PhysicsModel.evaluate(config);
  const validation = validateConfig(config);
  let fit = 0;
  safe(() => { fit = buildBOM(config, r, lang).fitIssues; }, 'bomPrint');
  const room = evaluateRoom(config);
  const verdict = configVerdict(validation, r.warnings, fit, room.status);
  const key = { ok: 'validConfig', warn: 'validConfigNotes', danger: 'validConfigDanger', error: 'validConfigErrors' }[verdict.level];
  const items = [
    ...validation.errors.map((i) => `✕ ${validationText(i)}`),
    ...validation.warnings.map((i) => `! ${validationText(i)}`),
    ...r.warnings.filter((w) => w.level !== 'info').map((w) => `${w.level === 'danger' ? '✕' : '!'} [${w.code}] ${warnText(w.code, w.message, r.metrics)}`),
    ...(fit > 0 ? [`! ${t('bomFitIssues').replace('${count}', fit)}`] : []),
    ...(room.status === 'ok' ? [] : [`! ${t('secPurpose')}: ${roomStatusText(room)}`]),
  ];
  return html`<h2 style="font-size:16px;margin:16px 0 6px">${t('secValidation')}: ${verdict.level === 'ok' ? '✓ ' : ''}${t(key)}</h2><ul style="font-size:13px;margin:0 0 8px">${items.map((x) => html`<li>${x}</li>`)}</ul>`;
}

function printReport() {
  try {
    // Без WebGL друкуємо таблицю показників без знімка сцени.
    const dataUrl = HAS_3D ? renderer.domElement.toDataURL('image/png') : '';
    const report = window.open('', '_blank');
    if (!report) return;
    try { report.opener = null; } catch { /* ignore */ }
    const metrics = getCompareMetrics(config);
    const rows = Object.entries(metrics).map(([key, value]) => html`<tr><td>${key}</td><td>${value}</td></tr>`);
    // Безпека (js/safety.js): короткий рядок «оцінка, не сертифікація» - угорі звіту, під датою; повна інструкція -
    // окремою сторінкою після звіту (розрив сторінки в самому елементі) і до скрипта друку, щоб потрапити в документ.
    // Статичний <script> і <style> - константи з коду (raw); усе динамічне екранується в html``.
    const img = dataUrl ? html`<img id="repImg" src="${dataUrl}">` : '';
    const printJs = dataUrl ? raw(`<script>document.getElementById('repImg').onload=function(){window.print()}<\/script>`) : raw('<script>window.print()<\/script>');
    writeHtml(report.document, html`<!doctype html><html lang="${lang}"><head><title>${t('title')}</title><style>body{font:14px Arial;color:#172033;padding:24px}h1{font-size:22px}img{max-width:100%;max-height:340px;background:#101318;border-radius:10px}table{border-collapse:collapse;margin-top:14px}td{border-bottom:1px solid #ddd;padding:7px 14px 7px 0}.safety-print h2{font-size:18px;margin:0 0 10px}.safety-print p,.safety-print ol{font-size:13px;line-height:1.45;max-width:760px}.safety-print p{margin:0 0 12px}.safety-print ol{padding-left:22px}.safety-print li{margin:0 0 8px;break-inside:avoid;page-break-inside:avoid}</style></head><body><h1>🔥 Woodstove 2</h1><p>${new Date().toLocaleString()}</p>${safetyShortPrintHtml(lang)}${img}${printVerdictBlock()}<table>${rows}</table><p style="font-size:11px;color:#555;font-style:italic;margin:6px 0 0">${t('calcNote')}</p><p style="font-size:12px;color:#8a4b00;max-width:760px">${t('transitionDisclaimer')}</p><p style="font-size:12px;color:#555">${t('bomProdNote')}</p>${safetyPrintHtml(lang)}${printJs}</body></html>`);
    report.document.close();
  } catch(e) { console.error('Print report failed:', e); alert(lang === 'en' ? 'Print failed' : 'Друк не вдався'); }
}

function buildExportModel() {
  // P1: Object3D.clone НЕ клонує матеріали — клон ділить ті самі інстанси з
  // живою сценою. Якщо розріз увімкнено, DOUBLE_SIDED і його onBeforeCompile
  // потраплять у GLTF/STL. Тимчасово вимикаємо розріз (FrontSide) ПЕРЕД
  // clone і повертаємо назад одразу після — оригінальні матеріали сцени від
  // цього лише на мить міняють side, глядач цього не бачить (синхронний код).
  const wasSection = config.visibility.section;
  if (wasSection) { config.visibility.section = false; applySection(); }
  const model = stove.clone(true);
  if (wasSection) { config.visibility.section = true; applySection(); }
  const strip = (root) => {
    for (const child of root.children.slice()) {
      if (['flowVisualization', 'aeroFlow', 'innerChamber', 'doorSeal', 'thermalZones', 'smoke'].includes(child.name)) root.remove(child);
      else strip(child);
    }
  };
  strip(model);
  return model;
}

// ---------- UI прив'язка ----------
const controlMap = {
  widthCm: 'dimensions.widthCm', depthCm: 'dimensions.depthCm', heightCm: 'dimensions.heightCm', legHeightCm: 'dimensions.legHeightCm',
  steelThicknessMm: 'materials.steelThicknessMm', firebrickThicknessCm: 'materials.firebrickThicknessCm',
  doorWidthCm: 'door.widthCm', doorHeightCm: 'door.heightCm',
  explodeDistanceCm: 'explode.distanceCm',
  cameraFov: 'camera.fov', cameraDistance: 'camera.distance', cameraTargetYCm: 'camera.targetY',
  steelColor: 'colors.steel', brickColor: 'colors.brick', glassColor: 'colors.glass', floorColor: 'colors.floor',
  handleColor: 'colors.handle',
  steelRoughness: 'colors.steelRoughness', steelMetalness: 'colors.steelMetalness',
  woodMoisturePct: 'testBurn.woodMoisturePct', loadKg: 'testBurn.loadKg', measuredBurnHours: 'testBurn.measuredBurnHours', measuredUsefulHeatKwh: 'testBurn.measuredUsefulHeatKwh',
  flueTempC: 'testBurn.flueTempC', stoveTopTempC: 'testBurn.stoveTopTempC', glassTempC: 'testBurn.glassTempC', smokeOpacityPct: 'testBurn.smokeOpacityPct',
  volumeM3: 'room.volumeM3', areaM2: 'room.areaM2', ceilingM: 'room.ceilingM',
  chimneyTotalHeightM: 'chimney.totalHeightM', chimneyBends: 'chimney.bends', tertiaryHoleCount: 'combustion.tertiary.holeCount',
  chimneyConnectorLengthCm: 'chimney.connectorLengthCm',
  excludeStartUp: 'calibration.excludeStartUp',
  primaryAirOpenPct: 'primaryAir.openPct', operationSecondaryAirPct: 'operation.secondaryAirPct',
  airWashIntakePct: 'airWash.intakePct',
};
// Зміна цих полів запускає перепроєктування внутрішньої геометрії.
// Поля димоходу (висота, вигини, патрубок, вихід, маршрут) сюди НЕ входять
// НАВМИСНО: збережена піч завантажується з keepBaffle, тож перепроєктування
// в сесії зробило б F5 знову іншим від сесії (той самий клас розбіжності, що
// закріплює тест 34). Бафль перепідбирається лише на зміну габаритів,
// матеріалів, дверцят, режиму й пресета — і тоді оптимізатор уже враховує
// задній комір (physics-model.js:optimizeConfig).
const DESIGN_IDS = { widthCm: 1, depthCm: 1, heightCm: 1, legHeightCm: 1, steelThicknessMm: 1, firebrickThicknessCm: 1, doorWidthCm: 1, doorHeightCm: 1 };
function fmt(id, v) {
  if (String(id).includes('Pct') || id === 'baffleAirflowPct' || id === 'airWashIntakePct') return `${v}%`;
  if (id === 'loadKg') return `${v} ${t('unitKg')}`;
  if (id === 'measuredBurnHours') return `${v} ${t('unitH')}`;
  if (id === 'measuredUsefulHeatKwh') return `${v} ${t('unitKwh')}`;
  if (id === 'primaryAirOpenPct') return `${v} %`;
  if (id === 'operationSecondaryAirPct') return `${v} %`;
  if (id === 'volumeM3') return `${v} ${t('unitM3')}`;
  if (id === 'areaM2') return `${v} ${t('unitM2')}`;
  if (id === 'ceilingM') return `${v} ${t('unitM')}`;
  if (id === 'chimneyTotalHeightM') return `${v} ${t('unitM')}`;
  if (id === 'chimneyConnectorLengthCm') return `${v} ${t('unitCm')}`;
  if (id === 'chimneyBends' || id === 'tertiaryHoleCount') return `${v}`;
  if (id === 'heatExchangePasses') return `${v}`;
  if (/TempC$/.test(id)) return `${v} °C`;
  if (id === 'steelThicknessMm') return `${v} ${t('unitMm')}`;
  if (/Deg|Fov/i.test(id)) return `${v}°`;
  if (id === 'steelRoughness' || id === 'steelMetalness') return `${(+v).toFixed(2)}`;
  if (/Color/i.test(id)) return `${v}`;
  return `${v} ${t('unitCm')}`;
}
// Аргумент параметризованого тексту береться з таблиці WARN_ARG (i18n.js), а
// не з ланцюжка if-ів із «здогадкою» в кінці: саме та здогадка підставляла
// тягу в будь-який новий код. Якщо мапи немає — показуємо готове українське
// повідомлення з моделі, а не число не з того поля.
function warnText(code, fallback, m) {
  const dict = WARN_TXT[lang] || WARN_TXT.uk;
  const entry = dict[code];
  if (typeof entry === 'function') {
    const field = WARN_ARG[code];
    return field && m[field] !== undefined ? entry(m[field]) : fallback;
  }
  return entry || fallback;
}
// Безпека (js/safety.js): короткий рядок одразу під розділом «Розрахунок» (поза його <details>, тож видимий завжди,
// навіть коли розділ згорнуто) і повна інструкція в згорнутому блоці «Монтаж і безпека». Обидва - мовою інтерфейсу.
// Тексту немає ні в index.html, ні тут: лише в SAFETY_TXT (i18n.js).
function renderSafety() {
  const short = document.getElementById('safetyShort');
  if (short) short.textContent = safetyShortLine(lang);
  const full = document.getElementById('safetyFull');
  if (full) setHtml(full, safetyHtml(lang));
}
function applyI18n() {
  document.documentElement.lang = lang === 'en' ? 'en' : 'uk';
  document.title = t('title');
  // Першим кроком: збій будь-якого з наступних не має лишити екран без застереження.
  safe(renderSafety, 'safety');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (STR[lang][k] && el.id !== 'toggleDoor') el.textContent = STR[lang][k];
  });
  document.getElementById('langToggle').textContent = lang === 'en' ? 'UA' : 'EN';
  document.getElementById('redesignInternals').title = t('redesignTip');
  document.getElementById('exportGltf').title = lang === 'en' ? 'Export scene as glTF' : 'Експорт сцени в glTF';
  document.getElementById('exportStl').title = lang === 'en' ? 'Export scene as STL' : 'Експорт сцени в STL';
  const ol = document.getElementById('tourList');
  // TOUR - статичні константи з i18n.js із <b>; єдине місце, де raw() виправданий.
  if (ol) setHtml(ol, html`${TOUR[lang].map((li) => html`<li>${raw(li)}</li>`)}`);
  syncModelOptions(); syncDoorBtn(); syncExplodeBtn(); syncUI(); renderPhysics(); retranslateNotices();
  applyNo3dState();
}
function syncDoorBtn() {
  document.getElementById('toggleDoor').textContent = config.door.isOpen ? t('closeDoor') : t('openDoor');
}
function syncExplodeBtn() {
  document.getElementById('toggleExplode').textContent = config.explode.enabled ? t('assemble') : t('explode');
}
function syncUI() {
  for (const [id, path] of Object.entries(controlMap)) {
    const el = document.getElementById(id); if (!el) continue;
    const v = getByPath(config, path); el.value = v;
    const o = document.getElementById(`${id}-v`); if (o) o.textContent = fmt(id, v);
  }
  document.getElementById('operationMode').value = config.operation.mode;
  document.getElementById('viewMode').value = config.viewMode;
  document.getElementById('doorHingeSide').value = config.door.hingeSide;
  document.getElementById('loadMode').value = config.testBurn.loadMode;
  document.getElementById('woodSpecies').value = config.testBurn.woodSpecies;
  document.getElementById('roomPurpose').value = config.room.purpose;
  document.getElementById('roomInputMode').value = config.room.inputMode;
  const outletSel = document.getElementById('chimneyOutlet'); if (outletSel) outletSel.value = config.chimney.outlet;
  const routeSel = document.getElementById('chimneyRoute'); if (routeSel) routeSel.value = config.chimney.route;
  // Патрубок має сенс лише там, де є горизонталь: верхній вихід прямо вгору
  // її не має взагалі.
  const connRow = document.getElementById('connectorRow');
  if (connRow) connRow.style.display = (config.chimney.outlet === 'top' && config.chimney.route === 'up') ? 'none' : '';
  updateRoomRows();
  for (const [id, k] of Object.entries({ showFirebrick: 'firebrick', showBaffle: 'baffle', showAirChannels: 'airChannels', showChimney: 'chimney', showSection: 'section', showGrid: 'grid', showThermal: 'thermal', showShields: 'shields' })) {
    const el = document.getElementById(id); if (el) el.checked = config.visibility[k] !== false;
  }
  document.getElementById('showFlow').checked = config.flow.visible;
  document.getElementById('animateFlow').checked = config.flow.animated;
  document.getElementById('aeroFlow').checked = config.flow.aero;
  document.getElementById('washAsSecondary').checked = config.combustion.washAsSecondary;
  document.getElementById('tertiaryEnabled').checked = config.combustion.tertiary.enabled;
  const bottomIntakeEl = document.getElementById('bottomIntake');
  if (bottomIntakeEl) bottomIntakeEl.checked = config.secondaryAir.bottomIntake !== false;
  document.getElementById('catalystEnabled').checked = config.combustion.catalyst.enabled;
  const calExcl = document.getElementById('excludeStartUp'); if (calExcl) calExcl.checked = config.calibration.excludeStartUp;
  syncGlass();
  renderModeHint();
}
// Дверцята без скла: air-wash не робиться, тож його притік і «як вторинне повітря» вимкнені, а підказка Φ-тюнера - без нього.
function syncGlass() {
  const glass = hasDoorGlass(config);
  document.getElementById('doorGlass').checked = glass;
  for (const id of ['airWashIntakePct', 'washAsSecondary']) document.getElementById(id).disabled = !glass;
  // Колір скла й вимір T скла без скла нічого не змінюють - теж вимкнені.
  for (const id of ['glassColor', 'glassTempC']) document.getElementById(id).disabled = !glass;
  const note = document.getElementById('intakeNote');
  if (note) { note.dataset.i18n = glass ? 'intakeNote' : 'intakeNoteNoWash'; note.textContent = t(note.dataset.i18n); }
}
// Рядок режиму під перемикачем: усі три важелі Φ. Air-wash — головний (≈78 % відкритої
// площі входів), тож без нього рядок вводив в оману; оновлюється й під час руху
// слайдерів Φ-тюнера, а не лише в syncUI. Дверцята без скла: air-wash немає, його не показуємо.
function renderModeHint() {
  const el = document.getElementById('modeHint'); if (!el) return;
  el.textContent = `${config.operation.mode} · primary ${Math.round(config.primaryAir.openPct)}% · secondary ${Math.round(config.operation.secondaryAirPct)}%${hasDoorGlass(config) ? ` · air-wash ${Math.round(config.airWash.intakePct)}%` : ''}`;
}
// Динамічний імпорт експортера може впасти (немає мережі, CDN, SRI не збігся): кажемо про це.
function exportFailed(e) { console.error('export failed:', e); showNotice('exportLoadFailed', 'error'); }

function bindUI() {
  for (const [id, path] of Object.entries(controlMap)) {
    const el = document.getElementById(id); if (!el) continue;
    el.addEventListener('input', () => {
      let v = el.type === 'color' ? el.value : parseFloat(el.value);
      if (el.type === 'range' && (id === 'steelRoughness' || id === 'steelMetalness')) v = parseFloat(el.value);
      setByPath(config, path, v);
      // Ручний рух слайдера дверцят — навмисний вибір: запам'ятовуємо його
      // окремо від widthCm/heightCm, щоб autodesign.js міг повернутися до
      // нього пізніше, навіть якщо зараз доводиться тимчасово обрізати.
      if (id === 'doorWidthCm') config.door.preferredWidthCm = v;
      if (id === 'doorHeightCm') config.door.preferredHeightCm = v;
      normalizeConfig(config); saveConfig(config);
      const o = document.getElementById(`${id}-v`); if (o) o.textContent = fmt(id, getByPath(config, path));
      if (id === 'primaryAirOpenPct' || id === 'operationSecondaryAirPct' || id === 'airWashIntakePct') renderModeHint();
      if (['showFirebrick', 'showBaffle'].includes(id)) { applyVisibility(); return; }
      if (id.startsWith('steel') || id.endsWith('Color') || id === 'brickColor' || id === 'glassColor' || id === 'floorColor' || id === 'steelRoughness' || id === 'steelMetalness') {
        cache.clear(); // кольори/матеріали — скинути кеш
      }
      if (id === 'doorOpenAngleDeg' && config.door.isOpen) doorTarget = doorOpenAngle();
      if (id === 'explodeDistanceCm') { applyExplode(1); renderPhysics(); return; }
      if (id.startsWith('camera')) { syncCamera(id !== 'cameraTargetYCm'); renderPhysics(); return; }
      // Вологість входить у модель (ККД, T допалювання, час горіння, WET_WOOD) - перераховуємо все.
      if (id === 'woodMoisturePct') { renderPhysics(); return; }
      if (id in { loadKg: 1, measuredBurnHours: 1, measuredUsefulHeatKwh: 1, flueTempC: 1, stoveTopTempC: 1, glassTempC: 1, smokeOpacityPct: 1 }) {
        renderTestBurn(); return;
      }
      // Зберігаємо ПІСЛЯ перепроєктування: інакше в localStorage лягав новий
      // розмір із бафлем під попереднє значення слайдера (сесія ≠ F5).
      if (DESIGN_IDS[id]) { designInternals(config); saveConfig(config); syncUI(); }
      scheduleRebuild(); renderPhysics();
      if (config.viewMode !== '3d') renderOverlaySVG();
    });
  }
  document.getElementById('operationMode').addEventListener('change', (e) => {
    applyModePreset(config, e.target.value);
    // Бафль підбирається оптимізатором під поточний режим (designInternals),
    // так само як при завантаженні сторінки / переході за посиланням. Без
    // цього виклику перемикання режиму в сесії й перезавантаження тієї самої
    // печі давали різні цифри (F5 наздоганяв перерахунок, зміна режиму — ні).
    designInternals(config);
    saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics();
  });
  document.getElementById('viewMode').addEventListener('change', (e) => {
    config.viewMode = e.target.value; normalizeConfig(config); saveConfig(config); applyViewMode();
  });
  // Вихід і маршрут міняють ГЕОМЕТРІЮ (комір, патрубок, трійник) і тягу, тож
  // потрібні і перебудова 3D, і перерахунок фізики, і креслення. Бафль при
  // цьому НЕ перепідбирається — див. коментар до DESIGN_IDS.
  for (const [id, path] of Object.entries({ chimneyOutlet: 'outlet', chimneyRoute: 'route' })) {
    const el = document.getElementById(id); if (!el) continue;
    el.addEventListener('change', (e) => {
      config.chimney[path] = e.target.value;
      normalizeConfig(config);
      // Задній комір не влазить над поточним бафлем (підібраним під верхній
      // вихід) — перепідбираємо бафль: оптимізатор віддає перевагу кандидатам,
      // де комір фізично влазить. Якщо таких немає, лишиться REAR_OUTLET_NO_ROOM.
      if (config.chimney.outlet === 'rear' && !rearOutletLayout(config).fits) designInternals(config);
      saveConfig(config); syncUI();
      rebuildStove(); renderPhysics();
      if (config.viewMode !== '3d') renderOverlaySVG();
    });
  }
  document.getElementById('doorHingeSide').addEventListener('change', (e) => {
    config.door.hingeSide = e.target.value === 'right' ? 'right' : 'left';
    normalizeConfig(config); saveConfig(config); rebuildStove();
  });
  // «Застосувати» замінює габарити й внутрішню геометрію пресетом: без підтвердження
  // (дію явно обрано), але зі «Скасувати» на 9 с.
  document.getElementById('applyPreset').addEventListener('click', () => withUndo('undoPreset', () => {
    const presetName = document.getElementById('modelPreset').value;
    config = applyModelPreset(config, presetName);
    applyModePreset(config, config.operation.mode);
    designInternals(config);
    saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
  }));
  // Збережена піч завантажується з keepBaffle (геометрія авторитетна), тож після
  // оновлення фізики бафль/отвори/Ø труби лишаються старими. Ця кнопка —
  // явне повне перепроєктування під поточні габарити (той самий шлях, що в
  // першого запуску): один клік, жодних прихованих змін під час перетягування.
  document.getElementById('redesignInternals').addEventListener('click', () => withUndo('undoRedesign', () => {
    designInternals(config);
    saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
  }));
  document.getElementById('loadMode').addEventListener('change', (e) => {
    config.testBurn.loadMode = e.target.value === 'manual' ? 'manual' : 'auto';
    saveConfig(config); syncUI(); renderTestBurn();
  });
  document.getElementById('woodSpecies').addEventListener('change', (e) => {
    config.testBurn.woodSpecies = e.target.value;
    saveConfig(config); renderPhysics();
  });
  for (const [id, k] of Object.entries({ showFirebrick: 'firebrick', showBaffle: 'baffle', showAirChannels: 'airChannels', showChimney: 'chimney', showSection: 'section', showGrid: 'grid', showThermal: 'thermal', showShields: 'shields' })) {
    document.getElementById(id).addEventListener('change', (e) => {
      config.visibility[k] = e.target.checked; saveConfig(config);
      if (k === 'section') applySection();
      else if (k === 'grid') applyGrid();
      else if (k === 'thermal') applyThermalZones(PhysicsModel.evaluate(config).metrics);
      else if (k === 'shields') { rebuildStove(); safe(renderPhysics, 'shields.physics'); }
      else applyVisibility();
    });
  }
  document.getElementById('roomPurpose').addEventListener('change', (e) => {
    config.room.purpose = e.target.value; saveConfig(config); renderRoomSummary();
  });
  document.getElementById('roomInputMode').addEventListener('change', (e) => {
    config.room.inputMode = e.target.value === 'area' ? 'area' : 'volume';
    normalizeConfig(config); saveConfig(config); updateRoomRows(); renderRoomSummary();
  });
  document.getElementById('fitRoom').addEventListener('click', () => withUndo('undoFitRoom', fitRoomToStove));
  document.getElementById('showFlow').addEventListener('change', (e) => {
    config.flow.visible = e.target.checked; saveConfig(config); applyVisibility();
  });
  document.getElementById('animateFlow').addEventListener('change', (e) => {
    config.flow.animated = e.target.checked; saveConfig(config);
  });
  document.getElementById('aeroFlow').addEventListener('change', (e) => {
    config.flow.aero = e.target.checked; saveConfig(config);
  });
  // Скло в дверцятах: без нього зникають щілина, козирок, заслінка, вісь і отвори air-wash, тож 3D і фізику перебудовуємо.
  document.getElementById('doorGlass').addEventListener('change', (e) => {
    config.door.glass = e.target.checked; saveConfig(config);
    syncUI(); cache.clear(); rebuildStove(); renderPhysics();
    if (config.viewMode !== '3d') renderOverlaySVG();
  });
  document.getElementById('washAsSecondary').addEventListener('change', (e) => {
    config.combustion.washAsSecondary = e.target.checked; saveConfig(config); renderPhysics();
  });
  // Нижній вхід secondary: деталь конструктивна, тож 3D перебудовуємо повністю
  // (ніжки, стояки й отвори в днищі залежать від наявності каналу).
  document.getElementById('bottomIntake').addEventListener('change', (e) => {
    config.secondaryAir.bottomIntake = e.target.checked; saveConfig(config);
    cache.clear(); rebuildStove(); renderPhysics();
  });
  document.getElementById('tertiaryEnabled').addEventListener('change', (e) => {
    config.combustion.tertiary.enabled = e.target.checked; saveConfig(config);
    cache.clear(); rebuildStove(); renderPhysics();
  });
  document.getElementById('catalystEnabled').addEventListener('change', (e) => {
    config.combustion.catalyst.enabled = e.target.checked; saveConfig(config);
    cache.clear(); rebuildStove(); renderPhysics();
  });
  document.getElementById('excludeStartUp').addEventListener('change', (e) => {
    config.calibration.excludeStartUp = e.target.checked; saveConfig(config);
    calibrateModel();
  });
  document.getElementById('phiAuto').addEventListener('click', autoPhi);
  document.getElementById('toggleDoor').addEventListener('click', () => {
    config.door.isOpen = !config.door.isOpen; saveConfig(config);
    doorTarget = config.door.isOpen ? doorOpenAngle() : 0;
    syncDoorBtn();
  });
  document.getElementById('toggleExplode').addEventListener('click', () => {
    config.explode.enabled = !config.explode.enabled; saveConfig(config);
    explodeTarget = config.explode.enabled ? 1 : 0;
    syncExplodeBtn();
  });
  // «Скинути» знищує весь поточний проєкт (і калібрування в ньому): спершу підтвердження,
  // потім 9 с на «Скасувати» (знімок конфігу + журналу в памʼяті).
  document.getElementById('resetConfig').addEventListener('click', () => confirmThen('confirmResetMsg', 'confirmResetYes', () => withUndo('undoReset', () => {
    localStorage.removeItem('woodstove2ConfigV1');
    config = designInternals(normalizeConfig(structuredClone(defaultConfig)));
    // Explode й камера — стан анімації поза config, «Скинути» мав його
    // ігнорувати: піч лишалась розібраною, а перший клік по Explode після
    // цього нічого не робив (explodeTarget уже дорівнював 1).
    explodeTarget = config.explode.enabled ? 1 : 0; explodeCur = explodeTarget;
    camera.position.set(190, 170, 220);
    cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
    syncCamera(true); syncDoorBtn(); syncExplodeBtn();
  })));
  document.getElementById('saveJson').addEventListener('click', () => {
    // Без калібрування: імпорт його однаково відкидає (воно особисте, див. sanitize.js), тож файл
    // не обіцяє більше, ніж відновить. Калібрування відновлюється з журналу.
    const { calibration: _cal, ...exportable } = config;
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `woodstove-${Date.now()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  document.getElementById('loadJson').addEventListener('click', () => document.getElementById('fileJson').click());
  document.getElementById('fileJson').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    e.target.value = '';
    // Невалідний/завеликий/чужий файл НЕ замінює поточну піч і нічого не пише в localStorage.
    const reject = (reason) => showNotice(`importErr_${reason}`, 'error');
    if (f.size > LIMITS.maxBytes) { reject('tooLarge'); return; }
    let text;
    try { text = await f.text(); } catch { reject('parse'); return; }
    const r = parseConfigText(text, { calibration: 'drop' });
    if (!r.ok) { reject(r.reason); return; }
    const snap = takeSnapshot(); // імпорт замінює поточний проєкт: даємо «Скасувати»
    try {
      // Файл, збережений користувачем, - теж готова геометрія: бафль лишаємо.
      // Калібрування з файлу відкинуто, власне калібрування користувача лишається.
      config = designInternals(applyImported(config, r.patch), { keepBaffle: true });
      saveConfig(config); cache.clear(); syncUI(); rebuildStove(); renderPhysics(); applyViewMode();
      if (r.droppedCalibration) showNotice('calibrationIgnoredFile');
      // Конфіг із чужого файлу так само не перевірений, як із чужого посилання: те саме закривне застереження (js/safety.js).
      // Воно подієве: лишається до закриття ×, а також після «Скинути» й пресета (після F5 зникає: піч із файлу
      // лишається збереженою, а повідомлення - ні; чи знімати його раніше - рішення власника, REPORT §10). «Скасувати» повертає попередню піч і знімає повідомлення лише тоді, коли воно з'явилось саме
      // від цього імпорту (від попереднього воно лишається). Тому hadImportNotice читаємо ДО showNotice: інакше воно
      // завжди було б «уже показане» й «Скасувати» його не знімало б.
      const hadImportNotice = !!document.querySelector(`#notices .notice[data-notice="${SAFETY_IMPORT_NOTICE_KEY}"]`);
      showNotice(SAFETY_IMPORT_NOTICE_KEY, 'warn');
      if (!hadImportNotice) snap.dropNotice = SAFETY_IMPORT_NOTICE_KEY;
      offerUndo('undoImport', snap);
    } catch (err) { console.error('import failed', err); config = snap.config; saveConfig(config); reject('notStove'); }
  });
  document.getElementById('shareConfig').addEventListener('click', shareConfig);
  document.getElementById('screenshot').addEventListener('click', downloadScreenshot);
  document.getElementById('printPdf').addEventListener('click', printReport);
  document.getElementById('saveCompare').addEventListener('click', () => {
    try { localStorage.setItem(COMPARE_KEY, JSON.stringify(config)); } catch { /* ignore */ }
    renderCompare();
  });
  document.getElementById('openCompare').addEventListener('click', () => {
    renderCompare(); document.getElementById('compareModal').style.display = 'flex';
  });
  document.getElementById('closeCompare').addEventListener('click', () => { document.getElementById('compareModal').style.display = 'none'; });
  document.getElementById('compareModal').addEventListener('click', (e) => {
    if (e.target.id === 'compareModal') e.target.style.display = 'none';
  });
  document.getElementById('clearCompare').addEventListener('click', () => {
    localStorage.removeItem(COMPARE_KEY); renderCompare();
  });
  document.getElementById('saveTestBurn').addEventListener('click', () => {
    saveConfig(config); saveTestToLog(); renderTestBurn();
  });
  document.getElementById('exportTestCsv').addEventListener('click', exportTestLogCsv);
  document.getElementById('calibrateModel').addEventListener('click', () => {
    const snap = takeSnapshot();
    if (calibrateModel()) offerUndo('undoCalibrate', snap);
  });
  document.getElementById('resetCalibration').addEventListener('click', resetCalibration);
  // Очищення журналу незворотне без знімка: підтвердження + «Скасувати» (повертає сирий журнал).
  document.getElementById('clearTestLog').addEventListener('click', () => {
    if (!getTestLog().length) return;
    confirmThen('confirmClearLogMsg', 'confirmClearLogYes', () => withUndo('undoClearLog', () => {
      localStorage.removeItem(TEST_LOG_KEY); renderTestLog(); renderCalibrationSummary();
    }));
  });
  document.getElementById('langToggle').addEventListener('click', () => {
    lang = lang === 'en' ? 'uk' : 'en'; setLang(lang); applyI18n(); toaster.retranslate();
    if (config.viewMode !== '3d') renderOverlaySVG();
  });
  document.getElementById('exportGltf').addEventListener('click', () => { if (stove) exportGLTF(buildExportModel()).catch(exportFailed); });
  document.getElementById('exportStl').addEventListener('click', () => { if (stove) exportSTL(buildExportModel()).catch(exportFailed); });
  document.getElementById('exportBom').addEventListener('click', exportBomCsv);
  document.getElementById('exportDrawing').addEventListener('click', exportDrawingSvg);
  document.getElementById('exportDxf').addEventListener('click', exportDxf);
  document.getElementById('showTour').addEventListener('click', () => { document.getElementById('tour').style.display = 'flex'; });
  document.getElementById('closeTour').addEventListener('click', () => { document.getElementById('tour').style.display = 'none'; });
  document.getElementById('tour').addEventListener('click', (e) => { if (e.target.id === 'tour') e.target.style.display = 'none'; });
}

// ---------- цикл ----------
const clock = new THREE.Clock();
function animate() {
  if (!HAS_3D) return;
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  doorCur += (doorTarget - doorCur) * 0.12;
  if (refs.doorPivot) refs.doorPivot.rotation.y = doorCur;
  explodeCur += (explodeTarget - explodeCur) * 0.1;
  applyExplode();
  // полум'я
  if (refs.flame) {
    const base = config.operation.flameIntensity;
    const pulse = (Math.sin(t * (4 + base * 5)) + 1) * 0.5;
    const inten = Math.max(0.05, base * (0.75 + pulse * 0.5));
    const preset = OPERATION_PRESETS[config.operation.mode];
    refs.flame.visible = inten > 0.04;
    refs.flame.scale.y = 0.65 + inten * 1.1;
    refs.core.material.color.setHex(preset.flameColor);
    refs.core.material.opacity = 0.25 + inten * 0.45;
    refs.outer.material.opacity = 0.12 + inten * 0.28;
    refs.sparks.forEach((s, i) => { s.position.y = 1 + ((t * (2 + i * 0.4) + i) % 7); });
  }
  if (refs.flow?.visible && config.flow.animated) {
    const pulse = 0.58 + (Math.sin(t * 5) + 1) * 0.12;
    refs.flowArrows.forEach((arrow, i) => {
      arrow.line.material.opacity = pulse + (i % 2) * 0.08;
      arrow.cone.material.opacity = Math.min(1, pulse + 0.2);
    });
  }
  if (refs.aeroParticles) {
    const aeroOn = config.flow.aero && config.flow.visible;
    const aeroSpeed = 0.004 + config.operation.flameIntensity * 0.008;
    refs.aeroParticles.forEach((dot, i) => {
      dot.visible = aeroOn;
      if (!aeroOn) return;
      dot.userData.t += aeroSpeed * (1 + (i % 2) * 0.25);
      if (dot.userData.t > 1) dot.userData.t -= 1;
      const pts = dot.userData.path.pts;
      const seg = dot.userData.t * (pts.length - 1);
      const idx = Math.min(pts.length - 2, Math.floor(seg));
      const f = seg - idx;
      dot.position.lerpVectors(pts[idx], pts[idx + 1], f);
    });
  }
  if (refs.smokeParticles) {
    const smokePct = (config.testBurn?.smokeOpacityPct ?? 5) / 100;
    const showSmoke = smokePct > 0;
    refs.smoke.visible = showSmoke;
    if (showSmoke) {
      const speed = 0.004 + config.operation.flameIntensity * 0.01;
      refs.smokeParticles.forEach((p) => {
        p.userData.t += speed;
        if (p.userData.t > 1) p.userData.t -= 1;
        const k = p.userData.t;
        p.position.y = p.userData.y0 + k * (p.userData.y1 - p.userData.y0);
        p.position.x = p.userData.x0 + Math.sin(t * 2 + p.userData.phase) * 1.2 * k;
        p.scale.setScalar(0.6 + k * 1.4);
      });
      if (refs.smokeParticles[0]) refs.smokeParticles[0].material.opacity = 0.06 + smokePct * 0.35;
    }
  }
  controls.update();
  renderer.render(scene, camera);
  if (config.viewMode !== '3d' && (t * 10 | 0) % 10 === 0) renderOverlaySVG();
}

addEventListener('resize', () => {
  if (!HAS_3D) return;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (config.viewMode !== '3d') renderOverlaySVG();
});

// ---------- старт ----------
safe(bindUI, 'bindUI'); safe(applyI18n, 'applyI18n');
for (const key of boot.notices) safe(() => showNotice(key, noticeKind(key)), 'notice');
// Поділена піч відкрита і збережена одразу; попередній проєкт повертається «Скасувати».
if (boot.previous) safe(() => {
  const snap = takeSnapshot(); snap.config = boot.previous;
  // «Скасувати» повертає власну піч, тож застереження про чуже посилання знімається разом із цим.
  snap.dropNotice = 'safetyShared';
  offerUndo('shareOpened', snap);
}, 'shareOpened');
// Конфіг із чужого посилання не перевірений: окреме повідомлення, що лишається до закриття (тост «Скасувати» зникає
// за 9 с або після першої правки). Звичайний старт і зіпсоване посилання повідомлення не дають (js/safety.js).
safe(() => { const n = sharedNotice(boot, lang); if (n) showNotice(n.key, n.kind); }, 'safetyShared');
safe(() => document.getElementById('panel').addEventListener('input', () => { if (undoOpen) toaster.dismiss('edit'); }, true), 'undoGuard');
safe(() => document.getElementById('panel').addEventListener('change', () => { if (undoOpen) toaster.dismiss('edit'); }, true), 'undoGuard');
safe(rebuildStove, 'rebuildStove'); safe(applyViewMode, 'applyViewMode');
animate();
