// Побудова печі: чиста функція (THREE, cfg) → { group, refs }. Без глобалів.
import * as THREE from 'three';
import { doorOpening, rearOutletLayout, cleanoutPortLayout, primaryOvalLayout, bottomIntakeGeometry, secondaryHolePattern, baffleAngleSizeCm, primaryGateLiftCm, secondaryDamperLayout, secondaryRiserLayout, airWashLayout, hasDoorGlass, doorGlassSize, smokeHoodY, LEG_SIZE_CM, LEG_INSET_CM, HEAT_SHIELD_OFFSET_CM } from './config.js';

function mat(cache, key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
function plate(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function disposeGroup(root) {
  root.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.userData.ownedMaterial && n.material?.dispose) n.material.dispose();
  });
}

export function buildStove(cfg, cache = new Map()) {
  const group = new THREE.Group();
  group.name = 'stove';

  const w = cfg.dimensions.widthCm, d = cfg.dimensions.depthCm;
  const h = cfg.dimensions.heightCm, legH = cfg.dimensions.legHeightCm;
  const steelT = Math.min(cfg.materials.steelThicknessMm / 10, w / 6, d / 6, h / 8);
  const brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const thermal = cfg.thermal || {};
  const insulationT = Math.min(Math.max(thermal.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm, 0), 8);
  const refractoryT = Math.min(Math.max(thermal.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm, 0), 8);

  const steel = mat(cache, `steel|${cfg.colors.steel}|${cfg.colors.steelRoughness}|${cfg.colors.steelMetalness}`,
    () => new THREE.MeshStandardMaterial({ color: cfg.colors.steel, roughness: cfg.colors.steelRoughness, metalness: cfg.colors.steelMetalness }));
  const brickM = mat(cache, `brick|${cfg.colors.brick}`,
    () => new THREE.MeshStandardMaterial({ color: cfg.colors.brick, roughness: 0.95, metalness: 0.04 }));
  const thermalM = mat(cache, `thermal|${insulationT}|${refractoryT}`,
    () => new THREE.MeshStandardMaterial({ color: 0x8f8172, roughness: 0.98, metalness: 0.02 }));
  const darkM = mat(cache, 'dark', () => new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.45, metalness: 0.6 }));
  const ductM = mat(cache, 'duct', () => new THREE.MeshStandardMaterial({ color: 0x616872, roughness: 0.4, metalness: 0.58 }));
  // P6: внутрішня сталь (бафль, кутники, полиця, стояки) — окалина, не рама
  // дверцят; нержавійка — для вторинної/третинної труб. Схемні кольори
  // (зелений/блакитний) лишаються тільки на зовнішніх ручках і стрілках потоків.
  const innerSteelM = mat(cache, 'inner-steel', () => new THREE.MeshStandardMaterial({ color: 0x5b554d, roughness: 0.72, metalness: 0.45 }));
  const stainlessM = mat(cache, 'stainless', () => new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.28, metalness: 0.9 }));
  const handleM = mat(cache, `handle|${cfg.colors.handle}`, () => new THREE.MeshStandardMaterial({ color: cfg.colors.handle, metalness: 0.85, roughness: 0.25 }));
  const primaryAirM = mat(cache, 'primary-air', () => new THREE.MeshStandardMaterial({ color: 0x4f8cff, roughness: 0.35, metalness: 0.45 }));
  const airWashM = mat(cache, 'air-wash', () => new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.45 }));
  const secondaryAirM = mat(cache, 'secondary-air', () => new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.45, metalness: 0.4 }));
  const holeM = mat(cache, 'hole', () => new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95 }));
  const gasketM = mat(cache, 'gasket', () => new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9, metalness: 0.1 }));
  const glassM = mat(cache, `glass|${cfg.colors.glass}`,
    () => new THREE.MeshStandardMaterial({ color: cfg.colors.glass, transparent: true, opacity: 0.42, roughness: 0.06, metalness: 0.15 }));

  const shell = new THREE.Group(); shell.name = 'shell'; shell.position.y = legH;

  // Вихід труби: 'top' — комір у кришці, 'rear' — комір у задній панелі.
  // Маршрут 'wall' у верхнього виходу додає підйом + коліно + горизонталь
  // назад до стінного димоходу (ті самі 2 повороти, що й у фізиці).
  const outlet = cfg.chimney?.outlet === 'rear' ? 'rear' : 'top';
  const route = cfg.chimney?.route === 'wall' ? 'wall' : 'up';
  const rl = rearOutletLayout(cfg);

  // дно / боки / зад — перед відкритий під дверцята
  const bottom = plate(w, steelT, d, steel); bottom.position.y = steelT / 2; shell.add(bottom);
  const left = plate(steelT, h, d, steel); left.position.set(-w / 2 + steelT / 2, h / 2, 0); shell.add(left);
  const right = plate(steelT, h, d, steel); right.position.set(w / 2 - steelT / 2, h / 2, 0); shell.add(right);
  const backZ = -d / 2 + steelT / 2;
  if (outlet === 'rear') {
    // Чотири панелі навколо круглого отвору — той самий прийом, що й на верху
    // (без boolean-вирізів і без z-fight). Отвір закриває круглий фланець.
    const yc = rl.yCm, cR = rl.collarR;
    const mkBack = (pw, ph, px2, py) => { const p = plate(Math.max(1, pw), Math.max(1, ph), steelT, steel); p.position.set(px2, py, backZ); shell.add(p); };
    mkBack(w, Math.max(1, yc - cR), 0, Math.max(1, yc - cR) / 2);
    mkBack(w, Math.max(1, h - yc - cR), 0, h - Math.max(1, h - yc - cR) / 2);
    mkBack(Math.max(1, w / 2 - cR), cR * 2, -(cR + Math.max(1, w / 2 - cR) / 2), yc);
    mkBack(Math.max(1, w / 2 - cR), cR * 2, +(cR + Math.max(1, w / 2 - cR) / 2), yc);
    const backFlange = new THREE.Mesh(new THREE.CylinderGeometry(cR * 1.02, cR * 1.02, steelT * 1.6, 28), darkM);
    backFlange.rotation.x = Math.PI / 2;
    backFlange.position.set(0, yc, backZ); backFlange.name = 'rearFlange'; shell.add(backFlange);
    const cs = cR * 0.34;
    for (const [cx, cy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const fill = plate(cs, cs, steelT, darkM);
      fill.position.set(cx * (cR - cs * 0.5), yc + cy * (cR - cs * 0.5), backZ);
      shell.add(fill);
    }
  } else {
    const back = plate(w, h, steelT, steel); back.position.set(0, h / 2, backZ); shell.add(back);
  }

  // Передня стінка з вирізом під дверцята. Чотири панелі замість boolean/shape
  // роблять отвір стабільним для WebGL і дають окремі деталі для STL/GLTF.
  // Отвір рахує config.js:doorOpening — та сама формула, що й у BOM:
  // дверцята перекривають отвір на 1.5 см з кожного боку (під ущільнювач).
  const { doorW: doorWc, doorH: doorHc, openingW, openingH, openingBottom, openingTop, sideW } = doorOpening(cfg, steelT);
  const frontPanel = new THREE.Group(); frontPanel.name = 'frontPanel';
  const frontZ = d / 2 - steelT / 2;
  const addFrontPiece = (pw, ph, px, py) => {
    const piece = plate(pw, ph, steelT, steel);
    piece.position.set(px, py, 0);
    frontPanel.add(piece);
  };
  // Бічні смуги - лише до верху отвору, панель «над дверима» - на всю ширину печі (щілина air-wash ширша за отвір).
  addFrontPiece(sideW, openingTop, -w / 2 + sideW / 2, openingTop / 2);
  addFrontPiece(sideW, openingTop, w / 2 - sideW / 2, openingTop / 2);
  addFrontPiece(openingW, openingBottom, 0, openingBottom / 2);
  addFrontPiece(w, h - openingTop, 0, openingTop + (h - openingTop) / 2);
  frontPanel.position.z = frontZ;
  shell.add(frontPanel);
  const seal = new THREE.Group(); seal.name = 'doorSeal';
  const sealT = 0.8, sealW = 1.2;
  const sealOuterH = openingH + sealW * 2;
  const addSeal = (pw, ph, px, py) => { const piece = plate(pw, ph, sealT, gasketM); piece.position.set(px, py, d / 2 + steelT * 0.5); seal.add(piece); };
  addSeal(sealW, sealOuterH, -openingW / 2 - sealW / 2, openingBottom + openingH / 2);
  addSeal(sealW, sealOuterH, openingW / 2 + sealW / 2, openingBottom + openingH / 2);
  addSeal(openingW, sealW, 0, openingBottom - sealW / 2);
  addSeal(openingW, sealW, 0, openingTop + sealW / 2);
  shell.add(seal);

  // верх з вирізом під димохід: 4 планки навколо коміра (щільне з'єднання, без z-fight)
  const chimR = cfg.chimney.diameterCm / 2;
  const chimZ = -d * 0.2;
  const collarR = chimR * 1.08;
  const topY = h - steelT / 2;
  // Вісь і низ ВЕРТИКАЛЬНОЇ ділянки труби — спільні для геометрії, стрілок
  // потоку, диму й теплової зони димоходу. Верх труби (topAbs) однаковий для
  // всіх виходів і маршрутів, щоб порівняння варіантів було чесним.
  const chimneyBaseY = topY;
  const topAbs = chimneyBaseY + cfg.chimney.heightCm;
  const wallRiseCm = Math.min(cfg.chimney.heightCm * 0.5, 40);
  const flueRiserZ = outlet === 'rear' ? rl.teeZ : (route === 'wall' ? -d / 2 - rl.connectorCm : chimZ);
  const flueRiserY0 = outlet === 'rear' ? rl.yCm + rl.teeH / 2 : (route === 'wall' ? chimneyBaseY + wallRiseCm : chimneyBaseY);
  const mkTop = (pw, pd, px, pz) => { const p = plate(pw, steelT, pd, steel); p.position.set(px, topY, pz); shell.add(p); };
  if (outlet === 'rear') {
    // Задній вихід звільняє кришку: суцільний лист = варильна поверхня.
    mkTop(w, d, 0, 0);
  } else {
    mkTop(w, (d / 2 - chimZ) - collarR - steelT, 0, d / 2 - ((d / 2 - chimZ) - collarR - steelT) / 2 - steelT / 2); // передня смуга — фактично над дверцятами
    mkTop(w, Math.max(1, (chimZ + d / 2) - collarR), 0, -d / 2 + Math.max(1, (chimZ + d / 2) - collarR) / 2); // задня смуга
    const midDepth = Math.max(1, collarR * 2);
    const midZ = chimZ;
    mkTop(Math.max(1, w / 2 - collarR), midDepth, -(collarR + (w / 2 - collarR) / 2), midZ); // ліва
    mkTop(Math.max(1, w / 2 - collarR), midDepth, +(collarR + (w / 2 - collarR) / 2), midZ); // права
    // Круглий фланець + кутові заглушки: ховають квадратний отвір під круглу трубу.
    const topFlange = new THREE.Mesh(new THREE.CylinderGeometry(collarR * 1.02, collarR * 1.02, steelT * 1.6, 28), darkM);
    topFlange.position.set(0, topY, chimZ); topFlange.name = 'topFlange'; shell.add(topFlange);
    const cornerSize = collarR * 0.34;
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const fill = plate(cornerSize, steelT, cornerSize, darkM);
      fill.position.set(cx * (collarR - cornerSize * 0.5), topY, chimZ + cz * (collarR - cornerSize * 0.5));
      shell.add(fill);
    }
  }

  // Бафль перекриває всю топку до реального переднього проходу для газів.
  // Front gap працює вздовж Z, а не зменшує ширину пластини.
  const innerW = Math.max(10, w - steelT * 2);
  const innerD = Math.max(10, d - steelT * 2);
  const baffleGap = Math.min(cfg.baffle.frontGapCm, innerD * 0.45);
  const baffleDepth = Math.max(8, innerD - baffleGap);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, cfg.baffle.heightCm));
  // Два однакові уголки на боках — на них вставляються дефлектори (як у відео).
  // Профіль — L25×25×3 (L30×30×3 на найбільших печах, config.js:baffleAngleSizeCm),
  // а не смужка завтовшки з лист: полиця мусить дати опору під тепловий зазор
  // бафля (виробничий шар G, production.js: F2), інакше бафль провалюється.
  const angleLen = clamp(innerD * 0.5, 6, 24);
  const angleLipH = clamp(baffleY * 0.05, 2.5, 5);
  const angleZ = -baffleGap / 2;
  const { legCm: angleLegCm, tCm: angleTCm } = baffleAngleSizeCm(cfg);
  const baffleAngles = new THREE.Group(); baffleAngles.name = 'baffleAngles';
  for (const s of [-1, 1]) {
    const ax = s * (innerW / 2 - angleLegCm / 2);
    // Полиця тримає бафль ЗНИЗУ: верх полиці = низ плити бафля (baffleY − steelT/2),
    // а не центр бафля — інакше плита занурювалась у кутник на steelT/2
    // (виміряний перетин 4–8 мм з дослідження internals-3d).
    const shelf = plate(angleLegCm, angleTCm, angleLen, innerSteelM);
    shelf.position.set(ax, baffleY - steelT / 2 - angleTCm / 2, angleZ); baffleAngles.add(shelf);
    const lip = plate(angleTCm, angleLipH, angleLen, innerSteelM);
    lip.position.set(s * (innerW / 2 - angleTCm / 2), baffleY - steelT / 2 + angleLipH / 2 - angleTCm, angleZ); baffleAngles.add(lip);
  }
  shell.add(baffleAngles);
  // Основний дефлектор лежить на уголках (знімний), кут — углиб. Реалістична
  // окалина сталі (P6) замість чорної рами дверцят.
  const baffle = plate(innerW, steelT, baffleDepth, innerSteelM);
  baffle.position.set(0, baffleY, angleZ);
  baffle.rotation.x = THREE.MathUtils.degToRad(cfg.baffle.angleDeg);
  baffle.name = 'bafflePlate'; shell.add(baffle);
  // Передній дефлектор прибрано (рішення власника): у поточній геометрії він
  // на 100% похований у refractory-плиті бафля, стоїть не над переднім
  // проходом газів, а над самим бафлем, і фізика його не використовує —
  // фактично дублює smokeHood/rearBaffleWall нижче, тому не переконливий ні
  // як окрема деталь у 3D, ні як рядок BOM (де його й не було).

  const airSystems = new THREE.Group(); airSystems.name = 'airSystems';

  // ---- PRIMARY: два овальні отвори в передній плиті ПІД дверцятами + одна заслінка на обидва, ходить угору (синя) ----
  const gate = primaryOvalLayout(cfg, steelT);
  const { yCm: primaryY, ovalWCm: ovalW, ovalHCm: ovalH, xCm: ovalX, gateWCm: gateW, gateHCm: gateH, gateTCm: gateT, guideHCm: guideH, guideYCm: guideY } = gate;
  for (const ox of [-ovalX, ovalX]) {
    // отвір - у товщині передньої плити, не виступає перед нею: інакше «просвічував» би крізь заслінку
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, steelT + 0.02, 16), holeM);
    // масштаб застосовується до повороту: x - ширина, y - вісь циліндра (товщина), z - після повороту висота овала
    hole.scale.set(ovalW / 2, 1, ovalH / 2);
    hole.rotation.x = Math.PI / 2;
    hole.position.set(ox, primaryY, d / 2 - steelT / 2);
    airSystems.add(hole);
  }
  const gateY = primaryY + primaryGateLiftCm(gate, cfg.primaryAir.openPct);
  const shutter = plate(gateW, gateH, gateT, ductM);
  shutter.position.set(0, gateY, d / 2 + 0.02 + gateT / 2);
  shutter.name = 'primaryShutter'; airSystems.add(shutter);
  // напрямні по боках: прокладка 4 мм поруч із пластиною + накладка 3 мм поверх її краю
  for (const s of [-1, 1]) {
    const spacer = plate(0.9, guideH, 0.4, ductM);
    spacer.position.set(s * (gateW / 2 + 0.55), guideY, d / 2 + 0.2); airSystems.add(spacer);
    const cover = plate(1.5, guideH, 0.3, ductM);
    cover.position.set(s * (gateW / 2 + 0.25), guideY, d / 2 + 0.55); airSystems.add(cover);
  }
  // нижній упор: тримає пластину в положенні «закрито», без нього вона випала б із напрямних
  const gateStop = plate(gate.stopWCm, gate.stopHCm, gate.stopTCm, ductM);
  gateStop.position.set(0, gate.stopYCm, d / 2 + gate.stopTCm / 2);
  gateStop.name = 'primaryStop'; airSystems.add(gateStop);
  const primaryRod = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2, 10), ductM);
  primaryRod.rotation.x = Math.PI / 2;
  primaryRod.position.set(0, gateY, d / 2 + gateT + 1);
  airSystems.add(primaryRod);
  const knobR2 = clamp(h * 0.028, 0.9, 1.6);
  const primaryHandle = new THREE.Mesh(new THREE.SphereGeometry(knobR2, 14, 14), primaryAirM);
  primaryHandle.position.set(0, gateY, d / 2 + gateT + 2 + knobR2 * 0.5);
  primaryHandle.name = 'primaryHandle'; airSystems.add(primaryHandle);

  // ---- SECONDARY: два задні підігрівальні стояки + поперечна SS-труба з отворами під бафлем ----
  const secondary = new THREE.Group(); secondary.name = 'secondaryAirPreheat';
  const intake = bottomIntakeGeometry(cfg);
  const riserGeom = secondaryRiserLayout(cfg);
  const { secTubeY, riserH, y0: riserY0, lenCm: riserLen } = riserGeom;
  const secTubeZ = -innerD * 0.08;
  const riserZ = -innerD / 2 + cfg.secondaryAir.channelDepthCm / 2;
  const riserX = Math.max(2, innerW / 2 - cfg.secondaryAir.channelWidthCm / 2 - 1);
  for (const x of [-riserX, riserX]) {
    const riser = plate(cfg.secondaryAir.channelWidthCm, riserLen, cfg.secondaryAir.channelDepthCm, innerSteelM);
    riser.position.set(x, riserY0 + riserLen / 2, riserZ); secondary.add(riser);
    const stubH = Math.max(2, secTubeZ === riserZ ? 2 : secTubeY - (8 + riserH));
    const stub = plate(cfg.secondaryAir.channelWidthCm * 0.8, stubH, cfg.secondaryAir.channelDepthCm * 0.8, innerSteelM);
    stub.position.set(x, 8 + riserH + stubH / 2, riserZ + (secTubeZ - riserZ) * 0.4);
    secondary.add(stub);
  }
  // Отвори в ДНИЩІ під стояками: перетин сліду стояка й сліду поперечного
  // колектора каналу. Їх позицію рахує config.js разом із перевіркою, що вони
  // не потрапляють на ніжку (bottomIntakeCollisions).
  if (intake.buildable) {
    for (const x of [-intake.riserX, intake.riserX]) {
      const floorHole = plate(intake.holeW, steelT * 1.4, intake.holeDepth, holeM);
      floorHole.position.set(x, steelT / 2, intake.holeZ);
      secondary.add(floorHole);
    }
  }
  const pattern = secondaryHolePattern(cfg);
  const tubeLen = pattern.tubeLenCm;
  const tubeR = clamp(cfg.secondaryAir.channelWidthCm * 0.14, 0.8, 1.5);
  const secTube = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, tubeLen, 16), stainlessM);
  secTube.rotation.z = Math.PI / 2;
  secTube.position.set(0, secTubeY, secTubeZ); secTube.name = 'secondaryTube'; secondary.add(secTube);
  // Засувка вторинного повітря (колишній baffleReg): фізика (physics-model.js,
  // secondaryOpeningAreaCm2 = ...·baffleFlow/100) масштабує саме площу
  // вторинних отворів труби airflowPct'ом, тож заслінку ставимо в housing
  // ПЕРЕД трубою — вона реально там, де діє параметр, а не під бафлем без опори.
  const damperOpen = clamp(cfg.baffle.airflowPct / 100, 0.05, 1);
  const damper = secondaryDamperLayout(cfg);
  const damperHousing = plate(damper.housingCm, damper.housingCm, 0.5, innerSteelM);
  damperHousing.position.set(0, secTubeY, secTubeZ - tubeR * 2.4); secondary.add(damperHousing);
  const secondaryDamper = plate(damper.flapCm, damper.flapCm, damper.tCm, innerSteelM);
  secondaryDamper.rotation.x = -(Math.PI / 2) * (1 - damperOpen);
  secondaryDamper.position.set(0, secTubeY, secTubeZ - tubeR * 2.4);
  secondaryDamper.name = 'secondaryDamper'; secondary.add(secondaryDamper);
  // Отвори — один або два ряди (велика піч чесно потребує понад сотню Ø5 мм,
  // у рядок вони не влазять: перемичка мусить лишатись ≥1.2×Ø).
  const holeDia = Math.max(0.3, cfg.secondaryAir.holeDiameterCm);
  const hStep = tubeLen / pattern.perRow;
  const hx0 = -((pattern.perRow - 1) * hStep) / 2;
  for (let row = 0; row < pattern.rows; row++) {
    const inRow = Math.min(pattern.perRow, pattern.count - row * pattern.perRow);
    for (let i = 0; i < inRow; i++) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(holeDia / 2, holeDia / 2, tubeR * 3, 8), holeM);
      p.position.set(hx0 + i * hStep, secTubeY - tubeR * 0.6, secTubeZ + (row === 0 ? 0 : tubeR * 0.7));
      secondary.add(p);
    }
  }
  airSystems.add(secondary);

  // ---- НИЖНІЙ ВХІД SECONDARY: канал під днищем + щілина з повзуном спереду ----
  // Канал проходить МІЖ ніжками (вони лишаються на 5-мм днищі), поздовжній
  // профіль по осі печі + поперечний колектор уздовж задньої кромки.
  const bottomIntake = new THREE.Group(); bottomIntake.name = 'bottomIntake';
  const intakeY = -intake.ductH / 2;
  if (intake.buildable) {
    const duct = plate(intake.ductW, intake.ductH, intake.ductLenCm, ductM);
    duct.position.set(0, intakeY, d / 2 - intake.ductLenCm / 2);
    duct.name = 'bottomIntakeDuct'; bottomIntake.add(duct);
    const collector = plate(intake.armSpanCm, intake.ductH, intake.ductD, ductM);
    collector.position.set(0, intakeY, -d / 2 + intake.ductD / 2);
    collector.name = 'bottomIntakeCollector'; bottomIntake.add(collector);
    // Передня плита з щілиною + повзун із зеленою ручкою (той самий колір, що
    // й уся система secondary). Хід повзуна = ширина щілини: 0 % — закрито.
    const facePlate = plate(intake.ductW + 1.2, intake.ductH + 0.6, 0.3, darkM);
    facePlate.position.set(0, intakeY, d / 2 + 0.15); bottomIntake.add(facePlate);
    const slot = plate(intake.slotW, intake.slotH, 0.4, holeM);
    slot.position.set(0, intakeY, d / 2 + 0.3); slot.name = 'bottomIntakeSlot'; bottomIntake.add(slot);
    const sliderOpen = clamp((cfg.operation?.secondaryAirPct ?? 55) / 100, 0, 1);
    const slider = plate(intake.slotW + 1.6, Math.min(intake.ductH - 0.2, intake.slotH + 1.2), 0.3, ductM);
    slider.position.set(intake.slotW * sliderOpen, intakeY, d / 2 + 0.6);
    slider.name = 'secondaryIntakeSlider'; bottomIntake.add(slider);
    const knobR = clamp(h * 0.02, 0.7, 1.2);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(knobR, 12, 12), secondaryAirM);
    knob.position.set(slider.position.x, intakeY, d / 2 + 0.8 + knobR);
    knob.name = 'secondaryIntakeHandle'; bottomIntake.add(knob);
  }
  // Канал — конструктивна частина корпусу (йде в STL і не роз'їжджається при
  // explode), тому живе в shell, а не в airSystems.
  shell.add(bottomIntake);

  // ---- TERTIARY: дрібні отвори у верхній задній зоні (фінальне догорання CO) ----
  const tert = cfg.combustion?.tertiary || {};
  const tertiary = new THREE.Group(); tertiary.name = 'tertiaryAir';
  if (tert.enabled) {
    const tCount = clamp(Math.round(tert.holeCount || 8), 2, 30);
    const tDia = Math.max(0.3, +tert.holeDiameterCm || 0.5);
    const tBarY = Math.min(h - steelT * 3, baffleY + steelT * 4);
    const tBarZ = -innerD * 0.3;
    const tLen = clamp(innerW * 0.8, 14, 110);
    const tBar = new THREE.Mesh(new THREE.CylinderGeometry(tDia * 0.9, tDia * 0.9, tLen, 12), stainlessM);
    tBar.rotation.z = Math.PI / 2; tBar.position.set(0, tBarY, tBarZ); tertiary.add(tBar);
    const tStep = tLen / tCount, tx0 = -((tCount - 1) * tStep) / 2;
    for (let i = 0; i < tCount; i++) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(tDia / 2, tDia / 2, tDia * 3, 8), holeM);
      p.position.set(tx0 + i * tStep, tBarY - tDia * 0.5, tBarZ); tertiary.add(p);
    }
  }
  tertiary.visible = Boolean(tert.enabled); airSystems.add(tertiary);

  // ---- AIR-WASH: щілина в панелі над дверцятами + козирок + заслінка на осі крізь боковини + ручка праворуч ----
  // Дверцята без скла: wash = null, групи air-wash немає взагалі.
  const wash = airWashLayout(cfg, steelT);
  if (wash) {
    const airWash = new THREE.Group(); airWash.name = 'airWashChannel';
    const { wallTCm: washT, hoodWCm, hoodOutCm, hoodBottomY, hoodInnerTopY, sideWCm, sideHCm, slotWCm, slotHCm, slotYCm, rodYCm, rodDCm, rodBackCm, rodLenCm, rodCenterXCm, handleXCm, flapWCm, flapHCm, flapMaxDeg } = wash;
    const washZ = d / 2 - steelT; // внутрішня грань передньої панелі
    // козирок: одна гнута деталь - полиця від панелі вглиб топки й стінка вниз (без нижньої губи); боковинки з отвором
    // під вісь - усередині профілю. Реалістична сталь (P6): козирок видно крізь скло дверцят, схемний колір лишається
    // лише на зовнішній ручці нижче.
    const hood = new THREE.Group(); hood.name = 'airWashHood';
    const shelf = plate(hoodWCm, washT, hoodOutCm, innerSteelM);
    shelf.position.set(0, hoodInnerTopY + washT / 2, washZ - hoodOutCm / 2); shelf.name = 'airWashHoodShelf'; hood.add(shelf);
    const wall = plate(hoodWCm, hoodInnerTopY - hoodBottomY, washT, innerSteelM);
    wall.position.set(0, (hoodInnerTopY + hoodBottomY) / 2, washZ - hoodOutCm + washT / 2); wall.name = 'airWashHoodWall'; hood.add(wall);
    airWash.add(hood);
    for (const s of [-1, 1]) {
      const side = plate(washT, sideHCm, sideWCm, innerSteelM);
      side.position.set(s * (hoodWCm - washT) / 2, hoodBottomY + sideHCm / 2, washZ - sideWCm / 2); side.name = 'airWashHoodSide'; airWash.add(side);
    }
    // вхідна щілина в передній панелі над дверцятами
    const slot = plate(slotWCm, slotHCm, steelT + 0.02, holeM);
    slot.position.set(0, slotYCm, d / 2 - steelT / 2); slot.name = 'airWashSlot'; airWash.add(slot);
    // світлий кант по краю щілини: на чорному корпусі її інакше не видно
    for (const k of [-1, 1]) {
      const edgeH = plate(slotWCm + 0.4, 0.2, 0.1, stainlessM);
      edgeH.position.set(0, slotYCm + k * (slotHCm / 2 + 0.1), d / 2 + 0.05); airWash.add(edgeH);
      const edgeV = plate(0.2, slotHCm, 0.1, stainlessM);
      edgeV.position.set(k * (slotWCm / 2 + 0.1), slotYCm, d / 2 + 0.05); airWash.add(edgeV);
    }
    // вісь крізь боковинки козирка й боковини печі; на ній приварена заслінка: звисає - щілина закрита, поворот відводить
    // назад, доки не впреться в стінку козирка (flapMaxDeg - це 100 % повзунка)
    const rodZ = washZ - rodBackCm;
    const awRod = new THREE.Mesh(new THREE.CylinderGeometry(rodDCm / 2, rodDCm / 2, rodLenCm, 12), ductM);
    awRod.rotation.z = Math.PI / 2;
    awRod.position.set(rodCenterXCm, rodYCm, rodZ); awRod.name = 'airWashRod'; airWash.add(awRod);
    // два упорні кільця зі стопорним гвинтом між торцями заслінки й боковинками козирка: вісь не ковзає вбік
    for (const s of [-1, 1]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(wash.collarODCm / 2, wash.collarODCm / 2, wash.collarWCm, 16), stainlessM);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(s * wash.collarXCm, rodYCm, rodZ); collar.name = 'airWashCollar'; airWash.add(collar);
    }
    const flapAngle = clamp(cfg.airWash.intakePct / 100, 0, 1) * flapMaxDeg * (Math.PI / 180);
    const flapPivot = new THREE.Group(); flapPivot.name = 'airWashFlapPivot';
    flapPivot.position.set(0, rodYCm, rodZ); flapPivot.rotation.x = flapAngle; airWash.add(flapPivot);
    const flap = plate(flapWCm, flapHCm, washT, innerSteelM);
    flap.position.set(0, -flapHCm / 2, rodDCm / 2 + washT / 2);
    flap.name = 'airWashFlap'; flapPivot.add(flap);
    // ручка на правому кінці осі: важіль назад, тож його вага притискає заслінку до щілини
    const leverPivot = new THREE.Group();
    leverPivot.name = 'airWashLeverPivot';
    leverPivot.position.set(handleXCm, rodYCm, rodZ); leverPivot.rotation.x = flapAngle; airWash.add(leverPivot);
    const awLever = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 5), airWashM);
    awLever.position.set(0, 0, -2.5); awLever.name = 'airWashHandle'; leverPivot.add(awLever);
    const awKnob = new THREE.Mesh(new THREE.SphereGeometry(clamp(h * 0.02, 0.7, 1.2), 12, 12), airWashM);
    awKnob.position.set(0, 0, -5); leverPivot.add(awKnob);
    airSystems.add(airWash);
  }
  shell.add(airSystems);

  // Реальні конструктивні газові канали (частина корпусу, потрапляють у STL):
  // димова полиця, задня перепускна стінка і люк чистки на задній панелі.
  // Бічні напрямні верхнього ходу прибрано (рішення власника): вони стояли
  // за 2.5 мм від бічних стінок — невидимий дубль, який нічого не додавав
  // ні в 3D, ні у фізиці; синхронно прибрано з BOM (bom.js).
  const gasChannels = new THREE.Group(); gasChannels.name = 'gasChannels';
  const hoodY = smokeHoodY(cfg, steelT);
  const hoodDepth = Math.max(8, (d / 2 - steelT) - (chimZ + collarR) - 1.5);
  const smokeHood = plate(innerW, steelT, hoodDepth, innerSteelM);
  smokeHood.position.set(0, hoodY, d / 2 - hoodDepth / 2 - steelT);
  smokeHood.name = 'smokeHood'; gasChannels.add(smokeHood);
  const rearHgt = Math.max(6, (hoodY - baffleY) * 0.55);
  const rearBaffleWall = plate(innerW, rearHgt, steelT, innerSteelM);
  rearBaffleWall.position.set(0, hoodY - rearHgt / 2, chimZ + collarR + steelT);
  gasChannels.add(rearBaffleWall);
  const cleanY = cleanoutPortLayout(cfg, steelT).yCm;
  const cleanPort = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 1.6, 20), holeM);
  cleanPort.rotation.x = Math.PI / 2; cleanPort.position.set(0, cleanY, -d / 2 - 0.3);
  gasChannels.add(cleanPort);
  const cleanPortCap = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 0.9, 20), darkM);
  cleanPortCap.rotation.x = Math.PI / 2; cleanPortCap.position.set(0, cleanY, -d / 2 - 1.5);
  gasChannels.add(cleanPortCap);
  shell.add(gasChannels);

  // Схема потоків: стрілки напрямку + шляхи для анімації повітря (аеродинаміка).
  const flow = new THREE.Group(); flow.name = 'flowVisualization';
  const flowArrows = [];
  const addFlow = (origin, direction, length, color) => {
    const arrow = new THREE.ArrowHelper(direction.normalize(), origin, length, color, Math.min(3, length * 0.2), Math.min(1.2, length * 0.08));
    arrow.line.material.transparent = true; arrow.cone.material.transparent = true;
    arrow.line.material.opacity = 0.85; arrow.cone.material.opacity = 0.95;
    arrow.line.userData.ownedMaterial = true; arrow.cone.userData.ownedMaterial = true;
    flow.add(arrow); flowArrows.push(arrow);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // PRIMARY (синій): отвори під дверцятами → вгору в топку
  addFlow(V(0, primaryY, d / 2 + 4), V(0, 0, -1), Math.max(6, d * 0.2), 0x4f8cff);
  addFlow(V(0, primaryY + 1, d * 0.1), V(0, 1, 0), Math.max(6, baffleY * 0.35), 0x4f8cff);
  // SECONDARY (зелений): щілина спереду → канал під днищем → стояки вгору →
  // поперечна труба → отвори вниз
  if (intake.buildable) {
    addFlow(V(0, intakeY, d / 2 + 6), V(0, 0, -1), Math.max(8, d * 0.5), 0x22c55e);
  }
  addFlow(V(-riserX, riserY0 + 1, riserZ), V(0, 1, 0), Math.max(8, riserH * 0.8), 0x22c55e);
  addFlow(V(riserX, riserY0 + 1, riserZ), V(0, 1, 0), Math.max(8, riserH * 0.8), 0x22c55e);
  addFlow(V(-tubeLen * 0.4, secTubeY + tubeR, secTubeZ), V(1, 0, 0), tubeLen * 0.8, 0x22c55e);
  addFlow(V(0, secTubeY - tubeR, secTubeZ), V(0, -1, 0), Math.max(4, (secTubeY - primaryY) * 0.3), 0xf97316);
  // AIR-WASH (блакитний): щілина → вниз по склу → під дрова
  if (wash) {
    addFlow(V(0, wash.hoodBottomY - 2, d / 2 + 3), V(0, -1, 0), Math.max(10, doorHc * 0.7), 0x38bdf8);
    addFlow(V(0, primaryY + 2, d / 2 + 1), V(0, 0, -1), Math.max(8, d * 0.3), 0x38bdf8);
  }
  // ГАРЯЧІ ГАЗИ: вгору над бафлем → назад → в димохід
  addFlow(V(0, baffleY - 8, 0), V(0, 1, 0), Math.max(8, baffleY - 8), 0xef4444);
  addFlow(V(0, baffleY + 4, d / 2 - baffleGap * 0.4), V(0, 0, -1), Math.max(10, d * 0.42), 0xef7d32);
  if (outlet === 'rear') {
    // Остання ділянка йде НАЗАД крізь комір, а не вгору крізь суцільну кришку.
    addFlow(V(0, rl.yCm, -d / 2 + innerD * 0.15), V(0, 0, -1), Math.max(10, rl.connectorCm + d * 0.15), 0xef4444);
  } else {
    addFlow(V(0, baffleY + 5, chimZ), V(0, 1, 0), Math.max(10, h - baffleY - 8), 0xef4444);
  }
  flow.visible = cfg.flow.visible; shell.add(flow);

  // Шляхи для анімації повітря (аеродинаміка). Кожен — полілінія точок.
  const flowPaths = [
    { color: 0x4f8cff, pts: [V(0, primaryY, d / 2 + 5), V(0, primaryY, d * 0.1), V(0, (primaryY + baffleY) / 2, d * 0.05)] },
    ...(wash ? [{ color: 0x38bdf8, pts: [V(0, wash.hoodBottomY + 2, d / 2 - 1), V(0, wash.hoodBottomY, d / 2 + 0.5), V(0, primaryY + 2, d / 2 + 1), V(0, primaryY + 3, d * 0.15)] }] : []),
    // Шлях secondary починається на фасаді внизу — там, де повзун, — і лише
    // потім іде каналом назад до стояків. Без каналу починається на стояку.
    { color: 0x22c55e, pts: [...(intake.buildable ? [V(0, intakeY, d / 2 + 5), V(-intake.riserX, intakeY, riserZ)] : []), V(-riserX, riserY0 + 1, riserZ), V(-riserX, secTubeY - 1, riserZ), V(0, secTubeY, secTubeZ), V(0, secTubeY - 3, secTubeZ)] },
    { color: 0x22c55e, pts: [...(intake.buildable ? [V(0, intakeY, d / 2 + 5), V(intake.riserX, intakeY, riserZ)] : []), V(riserX, riserY0 + 1, riserZ), V(riserX, secTubeY - 1, riserZ), V(0, secTubeY, secTubeZ), V(0, secTubeY - 3, secTubeZ)] },
    outlet === 'rear'
      ? { color: 0xef7d32, pts: [V(0, baffleY - 6, d / 2 - baffleGap * 0.5), V(0, baffleY + 4, d / 2 - baffleGap * 0.5), V(0, rl.yCm, -d / 2 + steelT + 3), V(0, rl.yCm, rl.teeZ), V(0, flueRiserY0 + 12, rl.teeZ)] }
      : { color: 0xef7d32, pts: [V(0, baffleY - 6, d / 2 - baffleGap * 0.5), V(0, baffleY + 4, d / 2 - baffleGap * 0.5), V(0, baffleY + 5, chimZ), V(0, h + 8, chimZ)] },
  ];
  // Окрема іменована група — щоб стрілки/крапки потоків надійно вирізались
  // з GLTF/STL-експорту (buildExportModel у app.js фільтрує за назвою вузла).
  const aeroFlow = new THREE.Group(); aeroFlow.name = 'aeroFlow'; shell.add(aeroFlow);
  const aeroParticles = [];
  const aeroMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  for (const path of flowPaths) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8), aeroMat.clone());
    dot.material.color.setHex(path.color);
    dot.visible = false; dot.userData = { path, t: Math.random() };
    aeroFlow.add(dot); aeroParticles.push(dot);
  }

  // камера + полум'я
  const chamber = new THREE.Group(); chamber.name = 'innerChamber';
  const chamberBox = new THREE.Mesh(new THREE.BoxGeometry(Math.max(10, w - steelT * 2), Math.max(10, h - steelT * 2), Math.max(10, d - steelT * 2)),
    new THREE.MeshStandardMaterial({ color: 0x222222, transparent: true, opacity: 0.07, roughness: 1, depthWrite: false }));
  chamberBox.position.set(0, h / 2, 0); chamber.add(chamberBox);
  // P8: полум'я й дрова сидять на поду (верх дна шамоту), а не нижче нього.
  // hearthTop рахуємо тут же тим самим виразом, що й у linerTopY/bBottom нижче
  // (steelT + insulationT + brickT); порядок оголошень у файлі лишає brickT/
  // insulationT вже відомими на цьому кроці.
  const hearthTop = steelT + insulationT + brickT;
  const flame = new THREE.Group(); flame.name = 'flameGroup'; flame.position.set(0, hearthTop + 6, d * 0.05);
  const core = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 20),
    new THREE.MeshStandardMaterial({ color: cfg.colors.flameCore, emissive: 0xff5a26, emissiveIntensity: 0.7, transparent: true, opacity: 0.55 }));
  core.position.y = 0;
  const outer = new THREE.Mesh(new THREE.SphereGeometry(6.6, 20, 20),
    new THREE.MeshStandardMaterial({ color: 0xff5a26, emissive: 0xff3a12, emissiveIntensity: 0.45, transparent: true, opacity: 0.28 }));
  outer.position.y = 1.4;
  flame.add(core, outer);
  const sparks = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xffc87a, emissive: 0xff7a2b, transparent: true, opacity: 0.35 }));
    s.position.set((i - 2.5) * 1.1, i * 0.8, (i % 2 ? -1 : 1) * 1.1); sparks.push(s); flame.add(s);
  }
  chamber.add(flame);
  // P8: дрова + жар на поду — дешева, суто візуальна деталь (у STL/GLTF не
  // йде: innerChamber виключено в buildExportModel, app.js). Три поліна:
  // два на поду, одне зверху навхрест, плюс плаский жар під ними.
  const logs = new THREE.Group(); logs.name = 'logsGroup';
  const logM = new THREE.MeshStandardMaterial({ color: 0x3a2415, roughness: 0.9, metalness: 0 });
  const emberM = new THREE.MeshStandardMaterial({ color: 0x2a0a00, emissive: 0x5a1600, emissiveIntensity: 0.8, roughness: 0.85 });
  const logR = clamp(innerW * 0.05, 3, 6);
  const logLen = Math.min(2 * (w / 2 - steelT - insulationT - brickT) * 0.8, 33);
  const ember = plate(logLen * 0.9, 0.6, logR * 2.4, emberM);
  ember.position.set(0, hearthTop + 0.3, d * 0.02); logs.add(ember);
  const logGeom = new THREE.CylinderGeometry(logR, logR, logLen, 12);
  const logA = new THREE.Mesh(logGeom, logM);
  logA.rotation.z = Math.PI / 2; logA.rotation.y = 0.25;
  logA.position.set(-logR * 0.6, hearthTop + logR, d * 0.04); logs.add(logA);
  const logB = new THREE.Mesh(logGeom, logM);
  logB.rotation.z = Math.PI / 2; logB.rotation.y = -0.25;
  logB.position.set(logR * 0.6, hearthTop + logR, d * 0.0); logs.add(logB);
  const logC = new THREE.Mesh(logGeom.clone(), logM);
  logC.scale.setScalar(0.85);
  logC.rotation.z = Math.PI / 2; logC.rotation.y = 0.6;
  logC.position.set(0, hearthTop + logR * 2.5, d * 0.02); logs.add(logC);
  chamber.add(logs);
  shell.add(chamber);

  // Ізоляція між сталлю та шамотом + refractory roof над бафлем.
  const firebrick = new THREE.Group(); firebrick.name = 'firebrickLining';
  const cw = Math.max(10, w - steelT * 2), ch2 = Math.max(10, h - steelT * 2), cd = Math.max(10, d - steelT * 2);
  const linerInnerD = Math.max(10, cd - insulationT * 2);
  const linerInnerW = Math.max(10, cw - insulationT * 2);
  // Футерування піднімається лише до полиці кутника бафля (baffleY − 1.5·steelT
  // — саме там її фактичний низ, див. baffleAngles вище), вище починається
  // зона допалювання. Раніше межа збігалась із центром кутника й футерування
  // на steelT/2 заходило в його полицю.
  const linerTopY = Math.max(steelT + insulationT + brickT + 8, Math.min(ch2 - insulationT, baffleY - steelT * 1.5));
  const brickHeight = Math.max(10, linerTopY - steelT - insulationT - brickT);
  const insHeight = Math.max(12, linerTopY - steelT);
  const brickBottomY = steelT + insulationT + brickT + brickHeight / 2;
  const bBottom = plate(linerInnerW, brickT, linerInnerD, brickM); bBottom.position.set(0, steelT + insulationT + brickT / 2, 0); firebrick.add(bBottom);
  // Передній бортик на дні (щоб паливо/зола не висипались), як у відео.
  const bLip = plate(linerInnerW, brickT, brickT, brickM);
  bLip.position.set(0, steelT + insulationT + brickT + brickT / 2, linerInnerD / 2 - brickT / 2);
  bLip.name = 'firebrickLip'; firebrick.add(bLip);
  const bL = plate(brickT, brickHeight, linerInnerD, brickM); bL.position.set(-cw / 2 + insulationT + brickT / 2, brickBottomY, 0); firebrick.add(bL);
  const bR = plate(brickT, brickHeight, linerInnerD, brickM); bR.position.set(cw / 2 - insulationT - brickT / 2, brickBottomY, 0); firebrick.add(bR);
  const bB = plate(linerInnerW, brickHeight, brickT, brickM); bB.position.set(0, brickBottomY, -cd / 2 + insulationT + brickT / 2); firebrick.add(bB);
  if (insulationT > 0) {
    const iBottom = plate(cw, insulationT, cd, thermalM); iBottom.position.set(0, steelT + insulationT / 2, 0); firebrick.add(iBottom);
    const iL = plate(insulationT, insHeight, cd, thermalM); iL.position.set(-cw / 2 + insulationT / 2, steelT + insHeight / 2, 0); firebrick.add(iL);
    const iR = plate(insulationT, insHeight, cd, thermalM); iR.position.set(cw / 2 - insulationT / 2, steelT + insHeight / 2, 0); firebrick.add(iR);
    const iB = plate(cw, insHeight, insulationT, thermalM); iB.position.set(0, steelT + insHeight / 2, -cd / 2 + insulationT / 2); firebrick.add(iB);
  }
  let refractoryRoof = null;
  if (refractoryT > 0) {
    refractoryRoof = plate(innerW, refractoryT, baffleDepth, thermalM);
    refractoryRoof.position.set(0, baffleY + steelT / 2 + refractoryT / 2, -baffleGap / 2);
    refractoryRoof.rotation.x = THREE.MathUtils.degToRad(cfg.baffle.angleDeg);
    refractoryRoof.name = 'refractoryRoof'; firebrick.add(refractoryRoof);
  }
  shell.add(firebrick);

  // Теплові екрани — опційні (безпека/розподіл тепла, не ККД).
  let heatShield = null;
  if (cfg.visibility && cfg.visibility.shields) {
    heatShield = new THREE.Group(); heatShield.name = 'heatShield';
    const shieldOff = HEAT_SHIELD_OFFSET_CM;
    const shieldH = Math.min(h - 4, h * 0.78);
    const shieldY = 2 + shieldH / 2;
    // Задній екран обрізаємо під комір: без цього він перетинав патрубок у
    // 942/1800 печей. Бічні екрани лишаються на повну висоту.
    const backShieldH = outlet === 'rear' ? Math.max(6, Math.min(shieldH, rl.yCm - rl.collarR - 6)) : shieldH;
    const backShield = plate(w - 4, backShieldH, 0.3, darkM);
    backShield.position.set(0, 2 + backShieldH / 2, -d / 2 - shieldOff);
    heatShield.add(backShield);
    for (const sx of [-1, 1]) {
      const sideShield = plate(0.3, shieldH, d - 4, darkM);
      sideShield.position.set(sx * (w / 2 + shieldOff), shieldY, 0);
      heatShield.add(sideShield);
    }
    for (const [px, pz] of [[-w / 4, -d / 2], [w / 4, -d / 2], [-w / 2, -d / 4], [-w / 2, d / 4], [w / 2, -d / 4], [w / 2, d / 4]]) {
      const isSide = Math.abs(px) > w / 3;
      const standoff = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, shieldOff, 10), darkM);
      if (isSide) standoff.rotation.z = Math.PI / 2;
      else standoff.rotation.x = Math.PI / 2;
      standoff.position.set(px + (isSide ? Math.sign(px) * shieldOff / 2 : 0), 6, pz + (isSide ? 0 : -shieldOff / 2));
      heatShield.add(standoff);
    }
    shell.add(heatShield);
  }

  // дверцята: рама з 4 планок + скло (без скла - суцільна сталева панель) + ручка, pivot зліва
  const frameT = cfg.door.frameThicknessCm;
  const hingeSign = cfg.door.hingeSide === 'right' ? 1 : -1;
  const doorPivot = new THREE.Group(); doorPivot.name = 'doorPivot';
  doorPivot.position.set(hingeSign * doorWc / 2, h * 0.48, d / 2 + frameT / 2 + 0.05);
  const leaf = new THREE.Group(); leaf.position.set(-hingeSign * doorWc / 2, 0, 0);
  const fh = (bw, bh, x, y) => { const m = plate(bw, bh, frameT, darkM); m.position.set(x, y, 0); leaf.add(m); };
  fh(doorWc, frameT, 0, doorHc / 2 - frameT / 2); fh(doorWc, frameT, 0, -doorHc / 2 + frameT / 2);
  fh(frameT, doorHc - frameT * 2, -doorWc / 2 + frameT / 2, 0); fh(frameT, doorHc - frameT * 2, doorWc / 2 - frameT / 2, 0);
  const pane = doorGlassSize(cfg, steelT);
  const withGlass = hasDoorGlass(cfg);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(pane.wCm, pane.hCm, withGlass ? 0.7 : steelT), withGlass ? glassM : steel);
  glass.position.z = frameT / 2 + 0.3; glass.name = withGlass ? 'doorGlass' : 'doorPanel'; leaf.add(glass);
  const handleMat = handleM;
  // Пружинна ручка-спіраль: вал + витки + наконечник.
  const springHandle = new THREE.Group(); springHandle.name = 'springHandle';
  const shaftLen = Math.max(9, doorWc * 0.34);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, shaftLen, 14), handleMat);
  shaft.rotation.z = Math.PI / 2; springHandle.add(shaft);
  const coilLoops = 5;
  for (let i = 0; i < coilLoops; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.3, 8, 16), handleMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = shaftLen / 2 - 0.7 - i * (shaftLen * 0.11);
    springHandle.add(ring);
  }
  const knob = new THREE.Mesh(new THREE.SphereGeometry(1.15, 14, 14), handleMat);
  knob.position.x = shaftLen / 2 + 0.5; springHandle.add(knob);
  // Ручка кріпиться до вільної вертикальної планки рамки (не «на склі»).
  const freeEdgeX = -hingeSign * (doorWc / 2 - frameT / 2);
  const handleMount = plate(frameT + 0.4, frameT + 1.6, 1.0, darkM);
  handleMount.position.set(freeEdgeX, 0, frameT / 2 + 0.5); leaf.add(handleMount);
  springHandle.position.set(freeEdgeX, 0, frameT / 2 + 0.95);
  leaf.add(springHandle);
  // Засувка: планка + кронштейн + ролик біля фасаду.
  const latchX = -hingeSign * (doorWc / 2 - 1.4);
  const latchBar = new THREE.Mesh(new THREE.BoxGeometry(0.9, Math.min(7, doorHc * 0.22), 0.9), darkM);
  latchBar.position.set(latchX, 0, frameT / 2 + 0.3); leaf.add(latchBar);
  const latchBracket = plate(1.4, Math.min(7, doorHc * 0.22), 0.6, darkM);
  latchBracket.position.set(latchX, 0, frameT / 2 + 0.7); leaf.add(latchBracket);
  const latchRoller = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 5.2, 12), handleMat);
  latchRoller.rotation.x = Math.PI / 2; latchRoller.position.set(latchX, 0, frameT / 2 + 1.0); leaf.add(latchRoller);
  doorPivot.add(leaf); shell.add(doorPivot);
  // Зачіп ставимо впритул до ущільнювача (doorSeal, центр d/2+steelT*0.5,
  // товщина sealT=0.8), а не на довільній відстані від нього — інакше він
  // "висить" у повітрі окремо від корпусу й дверцят (0.6-1.25 см зазору).
  const catchThickness = 1.6;
  const catchPlate = plate(catchThickness, Math.min(9, doorHc * 0.3), catchThickness, darkM);
  catchPlate.position.set(-hingeSign * (openingW / 2 - 0.9), openingBottom + openingH / 2, d / 2 + steelT * 0.5 + sealT / 2 + catchThickness / 2);
  catchPlate.name = 'doorCatch'; shell.add(catchPlate);
  for (const y of [-doorHc * 0.32, doorHc * 0.32]) {
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 6, 16), darkM);
    hinge.position.set(hingeSign * doorWc / 2, h * 0.48 + y, d / 2 + frameT + 0.4);
    hinge.name = 'doorHinge'; shell.add(hinge);
  }

  // ---- ДИМОХІД + КОМІР ----
  // Завжди Group: у заднього виходу й у маршруті «у стінний димохід» труба
  // складається з кількох ділянок, а app.js керує нею як одним вузлом
  // (видимість, explode). Абсолютна висота верху труби однакова для всіх
  // варіантів — так порівняння виходів чесне (та сама вертикаль).
  const chimney = new THREE.Group(); chimney.name = 'chimney';
  const collar = new THREE.Group(); collar.name = 'flueCollar';
  const addPipe = (len, y, z, r = chimR, axis = 'y') => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(1, len), 32), steel);
    if (axis === 'z') p.rotation.x = Math.PI / 2;
    p.position.set(0, y, z); p.castShadow = true; chimney.add(p);
    return p;
  };
  if (outlet === 'rear') {
    // горизонтальний патрубок від задньої панелі до трійника
    addPipe(rl.connectorCm, rl.yCm, -d / 2 - rl.connectorCm / 2, chimR, 'z');
    // трійник + заглушка ревізії знизу (звідси вимітають горизонталь)
    const tee = new THREE.Mesh(new THREE.CylinderGeometry(chimR * 1.04, chimR * 1.04, rl.teeH, 28), steel);
    tee.position.set(0, rl.yCm, rl.teeZ); tee.name = 'flueTee'; chimney.add(tee);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(chimR * 1.1, chimR * 1.1, 1.6, 24), darkM);
    cap.position.set(0, rl.yCm - rl.teeH / 2 - 0.8, rl.teeZ); cap.name = 'cleanoutCap'; chimney.add(cap);
    addPipe(topAbs - flueRiserY0, flueRiserY0 + (topAbs - flueRiserY0) / 2, flueRiserZ);
    const rearCollar = new THREE.Mesh(new THREE.CylinderGeometry(collarR, collarR * 1.06, steelT * 2.2, 28), darkM);
    rearCollar.rotation.x = Math.PI / 2;
    rearCollar.position.set(0, rl.yCm, -d / 2 - steelT * 0.35); collar.add(rearCollar);
  } else if (route === 'wall') {
    // Верхній вихід у стінний димохід: підйом над кришкою → коліно назад →
    // горизонталь над піччю → коліно вгору. Саме ці 2 повороти й зайву трубу
    // в кімнаті рахує фізика (OUTLET_TURNS.wall.top = 2).
    addPipe(wallRiseCm, chimneyBaseY + wallRiseCm / 2, chimZ);
    const runLen = Math.abs(chimZ - flueRiserZ);
    addPipe(runLen, flueRiserY0, (chimZ + flueRiserZ) / 2, chimR, 'z');
    addPipe(Math.max(10, topAbs - flueRiserY0), flueRiserY0 + Math.max(10, topAbs - flueRiserY0) / 2, flueRiserZ);
    const topCollar = new THREE.Mesh(new THREE.CylinderGeometry(collarR, collarR * 1.06, steelT * 2.2, 28), darkM);
    topCollar.position.set(0, h + steelT * 0.35, chimZ); collar.add(topCollar);
  } else {
    addPipe(cfg.chimney.heightCm, chimneyBaseY + cfg.chimney.heightCm / 2, chimZ);
    const topCollar = new THREE.Mesh(new THREE.CylinderGeometry(collarR, collarR * 1.06, steelT * 2.2, 28), darkM);
    topCollar.position.set(0, h + steelT * 0.35, chimZ); collar.add(topCollar);
  }
  shell.add(chimney); shell.add(collar);
  // Внутрішня димова труба від зони над бафлем до кришки: закриває комірний
  // отвір у КРИШЦІ. У заднього виходу кришка суцільна — деталі не існує.
  const flueBellBottom = Math.min(h - steelT * 2, Math.max(baffleY + steelT * 4, h * 0.55));
  const flueBellH = Math.max(6, (h - steelT) - flueBellBottom);
  if (outlet !== 'rear') {
    const flueBell = new THREE.Mesh(new THREE.CylinderGeometry(chimR * 1.06, chimR * 1.06, flueBellH, 28), ductM);
    flueBell.position.set(0, flueBellBottom + flueBellH / 2, chimZ);
    flueBell.name = 'flueBell'; gasChannels.add(flueBell);
    const flueBellBase = new THREE.Mesh(new THREE.CylinderGeometry(chimR * 1.3, chimR * 1.16, 2.2, 28), darkM);
    flueBellBase.position.set(0, flueBellBottom - 0.4, chimZ);
    gasChannels.add(flueBellBase);
  }
  // Каталітичний стільник (опція) — у потоці газів перед димоходом.
  const cat = cfg.combustion?.catalyst || {};
  let catalyst = null;
  if (cat.enabled) {
    catalyst = new THREE.Group(); catalyst.name = 'catalyst';
    const cr = chimR * 0.92;
    if (outlet === 'rear') {
      // У заднього виходу стільник стоїть ВЕРТИКАЛЬНО, впритул до коміра.
      const catZ = -d / 2 + steelT + 2.5;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, 2.2, 24), darkM);
      disc.rotation.x = Math.PI / 2; disc.position.set(0, rl.yCm, catZ); catalyst.add(disc);
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.4, cr * 0.8 - i * cr * 0.24), 0.22, 6, 20), ductM);
        ring.position.set(0, rl.yCm, catZ + 1.4); catalyst.add(ring);
      }
    } else {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, 2.2, 24), darkM);
      disc.position.set(0, flueBellBottom - 2.2, chimZ); catalyst.add(disc);
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.4, cr * 0.8 - i * cr * 0.24), 0.22, 6, 20), ductM);
        ring.rotation.x = Math.PI / 2; ring.position.set(0, flueBellBottom - 1.0, chimZ); catalyst.add(ring);
      }
    }
    shell.add(catalyst);
  }

  // Ніжки. Стоять на повну висоту просвіту й приварені до 5-мм ДНИЩА —
  // нижній повітряний канал проходить між ними, а не під ними (розміри й
  // відступ спільні з config.js, звідти ж перевірка колізій з каналом).
  if (legH > 0) {
    const legG = plate(LEG_SIZE_CM, legH, LEG_SIZE_CM, darkM);
    for (const [lx, lz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const leg = legG.clone();
      leg.position.set(lx * (w / 2 - LEG_INSET_CM), legH / 2, lz * (d / 2 - LEG_INSET_CM));
      group.add(leg);
    }
  }

  // Теплові зони — окремий напівпрозорий шар; колір задає PhysicsModel (app.js, temperatures.js).
  const thermalZones = new THREE.Group(); thermalZones.name = 'thermalZones';
  const zoneMat = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const zoneFirebox = new THREE.Mesh(new THREE.BoxGeometry(Math.max(10, innerW * 0.9), Math.max(8, baffleY - steelT * 2), Math.max(10, innerD * 0.85)), zoneMat());
  zoneFirebox.position.set(0, steelT + (baffleY - steelT) / 2, 0);
  zoneFirebox.name = 'zoneFirebox'; thermalZones.add(zoneFirebox);
  const hoodTop = Math.min(h - steelT * 2, Math.max(baffleY + steelT * 6, h * 0.82));
  const zoneAfterburn = new THREE.Mesh(new THREE.BoxGeometry(Math.max(10, innerW * 0.9), Math.max(6, hoodTop - baffleY), Math.max(10, innerD * 0.8)), zoneMat());
  zoneAfterburn.position.set(0, baffleY + (hoodTop - baffleY) / 2, -baffleGap * 0.2);
  zoneAfterburn.name = 'zoneAfterburn'; thermalZones.add(zoneAfterburn);
  const zoneChimneyH = Math.max(6, topAbs - flueRiserY0);
  const zoneChimney = new THREE.Mesh(new THREE.CylinderGeometry(chimR * 1.06, chimR * 1.06, zoneChimneyH, 20, 1, true), zoneMat());
  zoneChimney.position.set(0, flueRiserY0 + zoneChimneyH / 2, flueRiserZ);
  zoneChimney.name = 'zoneChimney'; thermalZones.add(zoneChimney);
  thermalZones.visible = false; shell.add(thermalZones);

  // Дим у димоході: частинки, анімуються в app.js.
  const smoke = new THREE.Group(); smoke.name = 'smoke';
  const smokeParticles = [];
  const smokeMat = mat(cache, 'smoke', () => new THREE.MeshBasicMaterial({ color: 0x9aa3b2, transparent: true, opacity: 0.22, depthWrite: false }));
  // Дим виходить з ВЕРТИКАЛЬНОЇ ділянки: у заднього виходу це вісь трійника,
  // а не кришка (інакше дим «просочувався» крізь суцільну варильну поверхню).
  const smokeY0 = flueRiserY0;
  const smokeY1 = topAbs;
  for (let i = 0; i < 12; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1.5 + (i % 3) * 0.5, 8, 8), smokeMat);
    puff.userData.t = i / 12;
    puff.userData.x0 = ((i % 3) - 1) * chimR * 0.4;
    puff.userData.phase = i * 0.7;
    puff.userData.y0 = smokeY0; puff.userData.y1 = smokeY1;
    puff.position.set(puff.userData.x0, smokeY0, flueRiserZ);
    smoke.add(puff); smokeParticles.push(puff);
  }
  smoke.visible = false; shell.add(smoke);

  group.add(shell);
  const refs = { shell, chimney, collar, doorPivot, frontPanel, firebrick, refractoryRoof, baffle, baffleAngles, airSystems, bottomIntake, tertiary, catalyst, gasChannels, chamber, flame, core, outer, sparks, shutter, flow, flowArrows, heatShield, thermalZones, zoneFirebox, zoneAfterburn, zoneChimney, smoke, smokeParticles, flowPaths, aeroParticles };
  for (const n of [chimney, collar, doorPivot, frontPanel, firebrick, baffle, airSystems, gasChannels, chamber, flow]) {
    if (n) n.userData.basePosition = n.position.clone();
  }
  return { group, refs };
}
