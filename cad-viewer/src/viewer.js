import * as THREE from '../vendor/knex-studio/vendor/three.module.js';
import { OrbitControls } from '../vendor/knex-studio/vendor/OrbitControls.js';
import { definition } from '../vendor/knex-studio/engine.js';
import { makeRenderPart } from '../vendor/knex-studio/render-part.js';
import { motorDrive, stepMotor } from '../vendor/knex-studio/motor.js';
import { motorRate } from '../vendor/knex-studio/classic-motors.js';
import { playgroundView } from '../vendor/knex-studio/playground-view.js';
import { COURSES } from '../vendor/knex-studio/playground.js';
import { gearTransmission } from '../vendor/knex-studio/gears.js';
import { partMass } from '../vendor/knex-studio/mass.js';
import { EXAMPLES as STUDIO_EXAMPLES, createExample as createStudioExample } from '../vendor/knex-studio/examples.js';
import { lineTracker79100Model, getLineTrackerCables } from './line-tracker-79100.js';
import { biped79100Model, getBipedCables } from './biped-79100.js';
import { createControlBoxMesh } from './control-box-mesh.js';
import { KinexDslRunner } from './dsl-runner.js';
import { convertFlowCadToKnexStudio } from './flow-cad-adapter.js';
import { KNEX_PARTS_CATALOG, getPartByNumber, searchParts } from './knex-parts-data.js';
import { validateSet79100Inventory } from './model-validator.js';

const PORT_NAMES = ['A', 'B', 'C', 'D'];
const PORT_CABLE_COLORS = { A: 0x22c55e, B: 0x3b82f6, C: 0xf59e0b, D: 0xec4899 };
const COLOR_LIGHT_MAP = { red: 45, orange: 55, yellow: 85, green: 65, blue: 40, violet: 30 };

const FEATURED_EXAMPLE_IDS = [
  'crown-gears',
  'compound',
  'rover',
  'powered',
  'two-speed',
  'pulley-drive',
  'worm-reduction',
  'tethered-drive',
  'vehicle',
  'swept-plane'
];

const EXAMPLES = [
  { id: 'line-tracker-79100', label: '79100 Line Tracker (PDF pp. 64–81)', customBuilder: lineTracker79100Model },
  { id: 'biped-79100', label: '79100 Bi-Ped Robot (Lesson 3)', customBuilder: biped79100Model },
  ...FEATURED_EXAMPLE_IDS
    .map((id) => STUDIO_EXAMPLES.find((ex) => ex.id === id))
    .filter(Boolean)
    .map((ex) => ({ id: ex.id, label: ex.title })),
  ...STUDIO_EXAMPLES
    .filter((ex) => !FEATURED_EXAMPLE_IDS.includes(ex.id) && ex.id !== 'spring-fan' && (ex.action === 'motors' || ex.action === 'drive'))
    .map((ex) => ({ id: ex.id, label: ex.title }))
];

const DSL_PRESETS = [
  {
    name: 'Gearbox Sweep',
    code: `# Programmable Control Box (KinexBasic DSL)
display line 1 "Crown / Gear Test"
output 1 green

repeat 2:
    display line 2 "Forward 80%"
    motor A forward 80
    wait 2.5
    display line 2 "Reverse 60%"
    motor A reverse 60
    wait 2.0

stop all
output 1 off
display line 2 "Done!"`
  },
  {
    name: 'Sensor Obstacle Stop',
    code: `# Drag Distance (2) < 120 to trigger stop!
display line 1 "Ultrasonic Guard"
output 1 green
motor A forward 75

while distance(2) > 120 max 30:
    display line 2 "Clear: cruising"
    wait 0.1

stop all
output 1 red
display line 2 "Obstacle < 120mm"`
  },
  {
    name: 'Button Toggle Motor',
    code: `# Click Button (1) to pulse Motor A
display line 1 "Press Button (1)"
output 1 yellow

repeat 4:
    if button(1) == 1:
        display line 2 "Button ON -> Run"
        motor A forward 90
    else:
        display line 2 "Button OFF -> Idle"
        stop motor A
    wait 0.5

stop all
output 1 off`
  },
  {
    name: 'Twin-Motor Rover Drive',
    code: `# Switch Mode -> Drive (Circuit) first!
display line 1 "Rover Autonomous"
output 1 green

drive forward 60 cm at 80
turn right 90 deg at 60
drive forward 40 cm at 80

stop all
output 1 off
display line 2 "Parked"`
  },
  {
    name: 'Autonomous Wall Avoider',
    code: `# Load Twin-Motor Rover + Mode -> Drive (Circuit)
display line 1 "Wall Avoider"
output 0 green

repeat 3:
    display line 2 "Cruising..."
    motors A forward 80 and B forward 80
    while distance(2) > 300 max 20:
        wait 0.2
    display line 2 "Wall! Turning"
    output 1 red
    turn right 90 deg at 65
    output 1 off

stop all
output 0 off
display line 2 "Patrol Done"`
  }
];

const el = {
  canvas: document.getElementById('viewport'),
  hud: document.getElementById('hud'),
  dropOverlay: document.getElementById('dropOverlay'),
  exampleSelect: document.getElementById('exampleSelect'),
  modeSelect: document.getElementById('modeSelect'),
  followBtn: document.getElementById('followBtn'),
  fileInput: document.getElementById('fileInput'),
  resetBtn: document.getElementById('resetBtn'),
  lcdScreen: document.getElementById('lcdScreen'),
  led1: document.getElementById('led1'),
  led2: document.getElementById('led2'),
  selectedPartBar: document.getElementById('selectedPartBar'),
  portList: document.getElementById('portList'),
  sensorBtn1: document.getElementById('sensorBtn1'),
  sensorBtn1Val: document.getElementById('sensorBtn1Val'),
  sensorDist2: document.getElementById('sensorDist2'),
  sensorDist2Val: document.getElementById('sensorDist2Val'),
  sensorColor3: document.getElementById('sensorColor3'),
  sensorLight3Val: document.getElementById('sensorLight3Val'),
  presetSelect: document.getElementById('presetSelect'),
  dslEditor: document.getElementById('dslEditor'),
  lintStatus: document.getElementById('lintStatus'),
  runBtn: document.getElementById('runBtn'),
  stopBtn: document.getElementById('stopBtn'),
  consoleLog: document.getElementById('consoleLog'),
  partsCatalogBtn: document.getElementById('partsCatalogBtn'),
  partsModal: document.getElementById('partsModal'),
  closePartsModal: document.getElementById('closePartsModal'),
  tabModelBom: document.getElementById('tabModelBom'),
  tabFullCatalog: document.getElementById('tabFullCatalog'),
  modelBomView: document.getElementById('modelBomView'),
  fullCatalogView: document.getElementById('fullCatalogView'),
  bomSummaryBar: document.getElementById('bomSummaryBar'),
  bomSearchInput: document.getElementById('bomSearchInput'),
  exportBomCsvBtn: document.getElementById('exportBomCsvBtn'),
  bomTableBody: document.getElementById('bomTableBody'),
  catalogSearchInput: document.getElementById('catalogSearchInput'),
  catalogGroupFilters: document.getElementById('catalogGroupFilters'),
  catalogTableBody: document.getElementById('catalogTableBody'),
  catalogCountBadge: document.getElementById('catalogCountBadge'),
  themeModeBtn: document.getElementById('themeModeBtn'),
  houseSelectorBar: document.getElementById('houseSelectorBar')
};

// Populate dropdowns
EXAMPLES.forEach((ex, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = ex.label;
  if (i === 0) opt.selected = true;
  el.exampleSelect.appendChild(opt);
});

DSL_PRESETS.forEach((p, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = p.name;
  el.presetSelect.appendChild(opt);
});
const DSL_STORAGE_KEY = 'knex-cad-viewer-dsl-v1';
try {
  const savedDsl = localStorage.getItem(DSL_STORAGE_KEY);
  el.dslEditor.value = savedDsl || DSL_PRESETS[0].code;
} catch {
  el.dslEditor.value = DSL_PRESETS[0].code;
}

// Material Design 3 + Material Design 3 Theme Management
const THEME_STORAGE_KEY = 'knexflow.theme';
const HOUSE_STORAGE_KEY = 'knexflow.house';

let currentTheme = 'dark';
let currentHouse = 'blue';
let activeHouse = 'blue';

try {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  if (savedTheme === 'light' || savedTheme === 'dark') {
    currentTheme = savedTheme;
  }
} catch {
  // localStorage blocked or unavailable
}

try {
  const savedHouse = localStorage.getItem(HOUSE_STORAGE_KEY);
  if (savedHouse && ['wis', 'red', 'green', 'blue', 'yellow'].includes(savedHouse)) {
    currentHouse = savedHouse;
    activeHouse = savedHouse;
  }
} catch {
  // localStorage blocked or unavailable
}

// Three.js scene setup
const renderer = new THREE.WebGLRenderer({
  canvas: el.canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(currentTheme === 'light' ? 0xf4f6fb : 0x101620);

const camera = new THREE.PerspectiveCamera(45, 1, 1, 8000);
camera.position.set(220, 210, 290);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.addEventListener('change', () => {
  requestRender();
});

// Lights
scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9));
const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
dirLight.position.set(260, 420, 240);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
dirLight.shadow.camera.near = 20;
dirLight.shadow.camera.far = 1500;
const d = 420;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

const grid = new THREE.GridHelper(1200, 30, 0x334155, 0x1e293b);
scene.add(grid);

const modelGroup = new THREE.Group();
const cableGroup = new THREE.Group();
scene.add(modelGroup, cableGroup);

const controlBox = createControlBoxMesh();
scene.add(controlBox.mesh);

// Ultrasonic sensor beam visual for Drive Mode
const sonarBeamGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 24, 0),
  new THREE.Vector3(200, 24, 0)
]);
const sonarBeamMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75 });
const sonarBeam = new THREE.Line(sonarBeamGeo, sonarBeamMat);
sonarBeam.visible = false;
scene.add(sonarBeam);

// State
let rawModelSnapshot = null;
let activeModel = null;
let currentMode = 'bench';
let driveView = null;
let driveFollow = true;
let selectedPartId = null;
let needsRender = true;
let lastTime = performance.now();
let lastDistMm = -1;
const _followTarget = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
let dynamicParts = [];
const partMeshMap = new Map();

function requestRender() {
  needsRender = true;
}

function applyTheme(theme) {
  currentTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = currentTheme;
  if (el.themeModeBtn) {
    el.themeModeBtn.textContent = currentTheme === 'light' ? 'Dark Theme' : 'Light Theme';
    el.themeModeBtn.title = currentTheme === 'light'
      ? 'Switch to Material Dark Theme'
      : 'Switch to Material Light Theme';
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, currentTheme);
  } catch {
    // localStorage blocked or unavailable
  }
  if (scene) {
    scene.background = new THREE.Color(currentTheme === 'light' ? 0xf4f6fb : 0x101620);
    requestRender();
  }
}

function applyHouse(house) {
  const validHouses = ['wis', 'red', 'green', 'blue', 'yellow'];
  currentHouse = validHouses.includes(house) ? house : 'red';
  activeHouse = currentHouse;
  document.body.dataset.house = currentHouse;
  if (el.houseSelectorBar) {
    el.houseSelectorBar.querySelectorAll('.house-chip').forEach((chip) => {
      const match = chip.dataset.houseColor === currentHouse;
      chip.classList.toggle('active', match);
      chip.setAttribute('aria-pressed', match ? 'true' : 'false');
    });
  }
  try {
    localStorage.setItem(HOUSE_STORAGE_KEY, currentHouse);
  } catch {
    // localStorage blocked or unavailable
  }
}

if (el.themeModeBtn) {
  el.themeModeBtn.addEventListener('click', () => {
    applyTheme(currentTheme === 'light' ? 'dark' : 'light');
  });
}

if (el.houseSelectorBar) {
  el.houseSelectorBar.addEventListener('click', (e) => {
    const chip = e.target.closest('.house-chip');
    if (!chip || !chip.dataset.houseColor) return;
    applyHouse(chip.dataset.houseColor);
  });
}

applyTheme(currentTheme);
applyHouse(currentHouse);
const portBindings = new Map(); // 'A'..'D' -> binding
const portRowCache = new Map(); // 'A'..'D' -> { nameEl, subEl }
const lcdLines = ['', ''];
const activeKeys = new Set();
const sensors = { button1: 0, distance2: 350, color3: 'green', light3: 65 };

function log(msg, level = 'info') {
  const line = document.createElement('div');
  if (level === 'err') line.className = 'err';
  if (level === 'ok') line.className = 'ok';
  line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  el.consoleLog.appendChild(line);
  el.consoleLog.scrollTop = el.consoleLog.scrollHeight;
}

function updateLcdUI(status = dslRunner.running ? 'RUN' : 'READY') {
  el.lcdScreen.textContent = `${lcdLines[0] || ''}\n${lcdLines[1] || ''}`;
  controlBox.renderLcd(lcdLines, status);
  for (const obj of partMeshMap.values()) {
    obj.userData?.renderLcd?.(lcdLines, status);
  }
  const driveVehicle = driveView?.root?.children?.[1];
  if (driveVehicle) {
    for (const child of driveVehicle.children) {
      child.userData?.renderLcd?.(lcdLines, status);
    }
  }
  requestRender();
}

function setOutputLedUI(idx, color) {
  const dot = idx === 1 ? el.led1 : el.led2;
  const colorMap = { off: '#334155', notset: '#334155', red: '#ef4444', green: '#22c55e', yellow: '#facc15' };
  if (dot) dot.style.background = colorMap[String(color).toLowerCase()] || '#334155';
  controlBox.setOutputLed(idx, color);
  requestRender();
}

function updatePortSpeedUI(port) {
  const b = portBindings.get(port);
  const cached = portRowCache.get(port);
  if (!b || !cached) return;
  cached.nameEl.textContent = `${b.type} (${b.speed === 0 ? 'IDLE' : `${b.speed}%`})`;
  requestRender();
}

const dslRunner = new KinexDslRunner({
  setMotor(port, speed) {
    const key = String(port || '').toUpperCase();
    const binding = portBindings.get(key);
    if (!binding) return;
    binding.speed = Number(speed) || 0;
    controlBox.setPortState(key, binding.speed);
    updatePortSpeedUI(key);
  },
  stopAllMotors() {
    for (const [key, binding] of portBindings.entries()) {
      binding.speed = 0;
      controlBox.setPortState(key, 0);
      updatePortSpeedUI(key);
    }
  },
  setDisplayLine(lineIdx, text) {
    const i = Math.max(0, Math.min(1, Number(lineIdx) || 0));
    lcdLines[i] = String(text ?? '');
    updateLcdUI();
  },
  clearDisplay() {
    lcdLines[0] = '';
    lcdLines[1] = '';
    updateLcdUI();
  },
  setOutputLed(idx, color) {
    setOutputLedUI(Number(idx), color);
  },
  getSensor(port, kind) {
    const p = Number(port) || 1;
    const k = String(kind || '').toLowerCase();
    if (k === 'button' || p === 4 || p === 1) return sensors.button1;
    if (k === 'distance' || (p === 2 && k === 'distance')) return sensors.distance2;
    if (k === 'color' || p === 2 || p === 3) return sensors.color3;
    if (k.startsWith('light') || p === 2 || p === 3) return sensors.light3;
    return 0;
  },
  getPose() {
    if (!driveView) return null;
    return {
      x: driveView.state.x,
      z: driveView.state.z,
      yaw: driveView.state.yaw,
      distance: driveView.state.distance
    };
  },
  log
});

function resizeRenderer() {
  const wrap = el.canvas.parentElement;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (w <= 0 || h <= 0) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  requestRender();
}
window.addEventListener('resize', resizeRenderer);
resizeRenderer();

function hasOnboardControlBox(model) {
  return Boolean(model?.parts?.some((p) => p.type === 'p-control-box-79100'));
}

function createConnectorBoot(pos, dir) {
  const bootGeo = new THREE.BoxGeometry(4.2, 4.2, 7.5);
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.5 });
  const mesh = new THREE.Mesh(bootGeo, bootMat);
  mesh.position.copy(pos);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  return mesh;
}

function rebuildCables(mode = currentMode, driveState = null) {
  while (cableGroup.children.length > 0) {
    const c = cableGroup.children[0];
    c.geometry?.dispose();
    c.material?.dispose();
    cableGroup.remove(c);
  }
  if (!activeModel) return;

  const isOnboard = hasOnboardControlBox(activeModel);

  // If the model has an onboard control box, hide the floor bench box
  controlBox.mesh.visible = !isOnboard && mode === 'bench';

  if (isOnboard) {
    const groundY = mode === 'drive' && driveState ? driveState.groundY : 0;
    const center = mode === 'drive' && driveState ? driveState.center : [0, 0, 0];
    const cableDefs = activeModel.name === '79100 Bi-Ped Robot'
      ? getBipedCables(groundY, center)
      : getLineTrackerCables(groundY, center);

    cableDefs.forEach((cdef) => {
      const vPoints = cdef.points.map((p) => new THREE.Vector3(...p));
      const curve = new THREE.CatmullRomCurve3(vPoints);
      const geo = new THREE.TubeGeometry(curve, 32, cdef.radius || 1.5, 8, false);
      const mat = new THREE.MeshStandardMaterial({
        color: cdef.color || 0xd92b2b,
        roughness: 0.45,
        metalness: 0.05
      });
      const tube = new THREE.Mesh(geo, mat);
      cableGroup.add(tube);

      // Add strain-relief connector boots at both ends
      const dirStart = vPoints[1].clone().sub(vPoints[0]);
      const dirEnd = vPoints[vPoints.length - 1].clone().sub(vPoints[vPoints.length - 2]);
      cableGroup.add(createConnectorBoot(vPoints[0], dirStart));
      cableGroup.add(createConnectorBoot(vPoints[vPoints.length - 1], dirEnd));
    });

    cableGroup.visible = true;
    if (mode === 'bench') {
      cableGroup.position.set(0, 0, 0);
      cableGroup.quaternion.identity();
    }
    return;
  }

  // Generic bench model without onboard control box (connect to floor controlBox.mesh)
  if (mode !== 'bench') {
    cableGroup.visible = false;
    return;
  }

  PORT_NAMES.forEach((port, idx) => {
    const b = portBindings.get(port);
    if (!b) return;
    const motorPart = activeModel.parts.find((p) => p.id === b.motorId);
    if (!motorPart) return;

    const socketLocal = new THREE.Vector3(-33 + idx * 22, 18, 42);
    const start = socketLocal.applyMatrix4(controlBox.mesh.matrixWorld);
    const end = new THREE.Vector3(...motorPart.pos);
    const mid1 = new THREE.Vector3(start.x, Math.max(12, start.y - 10), start.z + 25);
    const mid2 = new THREE.Vector3((start.x + end.x) * 0.5, Math.min(start.y, end.y) * 0.5 + 8, (start.z + end.z) * 0.5 + 25);

    const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
    const geo = new THREE.TubeGeometry(curve, 24, 1.5, 8, false);
    const mat = new THREE.MeshStandardMaterial({
      color: PORT_CABLE_COLORS[port] || 0x94a3b8,
      roughness: 0.6
    });
    const tube = new THREE.Mesh(geo, mat);
    cableGroup.add(tube);
  });
  cableGroup.visible = true;
}

function syncMeshesFromModel() {
  if (!activeModel) return;
  for (const p of dynamicParts) {
    const obj = partMeshMap.get(p.id);
    if (!obj) continue;
    obj.position.set(p.pos[0], p.pos[1], p.pos[2]);
    obj.quaternion.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  }
}

function makeBinding(portName, motorPart, ctrl, model) {
  let driveInfo = { ready: false, reason: 'No drive check' };
  try {
    driveInfo = motorDrive(model, motorPart.id);
  } catch (err) {
    driveInfo = { ready: false, reason: err.message };
  }
  return {
    port: portName,
    motorId: motorPart.id,
    type: motorPart.type,
    ready: Boolean(driveInfo.ready),
    reason: driveInfo.reason || 'Ready',
    keyForward: ctrl?.forward || null,
    keyReverse: ctrl?.reverse || null,
    speed: 0
  };
}

function buildPortBindings(model) {
  portBindings.clear();
  const motors = (model.parts || []).filter((p) => definition(p)?.motor);
  const controllers = Array.isArray(model.controller) ? model.controller : [];

  const assignedIds = new Set();
  for (const ctrl of controllers) {
    const m = motors.find((p) => p.id === ctrl.motorId && !assignedIds.has(p.id));
    if (!m) continue;
    const preferred = ctrl.port || (ctrl.channel === 'left' ? 'D' : ctrl.channel === 'right' ? 'A' : null);
    const freePort = preferred && !portBindings.has(preferred)
      ? preferred
      : PORT_NAMES.find((pn) => !portBindings.has(pn));
    if (freePort) {
      portBindings.set(freePort, makeBinding(freePort, m, ctrl, model));
      assignedIds.add(m.id);
      controlBox.setPortState(freePort, 0);
    }
  }

  for (const m of motors) {
    if (assignedIds.has(m.id)) continue;
    const freePort = PORT_NAMES.find((pn) => !portBindings.has(pn));
    if (freePort) {
      portBindings.set(freePort, makeBinding(freePort, m, null, model));
      assignedIds.add(m.id);
      controlBox.setPortState(freePort, 0);
    }
  }

  renderPortList();
  controlBox.mesh.updateMatrixWorld(true);
  rebuildCables();
}

function reassignMotorPort(motorId, targetPort) {
  if (!activeModel) return;
  const motorPart = activeModel.parts.find((p) => p.id === motorId);
  if (!motorPart) return;

  let oldPort = null;
  let oldBinding = null;
  for (const [p, b] of portBindings.entries()) {
    if (b.motorId === motorId) {
      oldPort = p;
      oldBinding = b;
      break;
    }
  }
  const displaced = portBindings.get(targetPort);
  if (oldPort === targetPort) return;

  if (oldPort) portBindings.delete(oldPort);
  if (displaced && oldPort) {
    displaced.port = oldPort;
    portBindings.set(oldPort, displaced);
  }
  const nextBinding = oldBinding || makeBinding(targetPort, motorPart, null, activeModel);
  nextBinding.port = targetPort;
  portBindings.set(targetPort, nextBinding);

  renderPortList();
  rebuildCables();
  log(`Assigned ${motorPart.type} (${motorId}) -> Port ${targetPort}`, 'ok');
}

function renderPortList() {
  el.portList.innerHTML = '';
  portRowCache.clear();
  if (portBindings.size === 0) {
    const empty = document.createElement('div');
    empty.className = 'port-sub';
    empty.textContent = 'No motors found in this model.';
    el.portList.appendChild(empty);
    return;
  }

  for (const port of PORT_NAMES) {
    const b = portBindings.get(port);
    if (!b) continue;

    const row = document.createElement('div');
    row.className = 'port-row';

    const badge = document.createElement('div');
    badge.className = 'port-badge';
    badge.style.background = `#${(PORT_CABLE_COLORS[port] || 0x233771).toString(16).padStart(6, '0')}`;
    badge.textContent = port;

    const meta = document.createElement('div');
    meta.className = 'port-meta';
    const name = document.createElement('div');
    name.className = 'port-name';
    name.textContent = `${b.type} (${b.speed === 0 ? 'IDLE' : `${b.speed}%`})`;

    const sub = document.createElement('div');
    sub.className = `port-sub${b.ready ? '' : ' warn'}`;
    const keys = b.keyForward && b.keyReverse ? ` · Keys: ${b.keyForward}/${b.keyReverse}` : '';
    sub.textContent = b.ready ? `Mechanical drive OK${keys}` : b.reason;

    meta.append(name, sub);

    const ctrls = document.createElement('div');
    ctrls.className = 'port-controls';

    const btnRev = document.createElement('button');
    btnRev.className = 'btn btn-sm';
    btnRev.textContent = '◀';
    btnRev.onclick = () => {
      b.speed = b.speed < 0 ? 0 : -75;
      controlBox.setPortState(port, b.speed);
      updatePortSpeedUI(port);
    };

    const btnStop = document.createElement('button');
    btnStop.className = 'btn btn-sm';
    btnStop.textContent = '■';
    btnStop.onclick = () => {
      b.speed = 0;
      controlBox.setPortState(port, 0);
      updatePortSpeedUI(port);
    };

    const btnFwd = document.createElement('button');
    btnFwd.className = 'btn btn-sm';
    btnFwd.textContent = '▶';
    btnFwd.onclick = () => {
      b.speed = b.speed > 0 ? 0 : 75;
      controlBox.setPortState(port, b.speed);
      updatePortSpeedUI(port);
    };

    if (b.type === 'm-two-speed') {
      const motorPart = activeModel?.parts?.find((p) => p.id === b.motorId);
      const btnGear = document.createElement('button');
      btnGear.className = 'btn btn-sm';
      const isFast = motorPart?.motorSpeed === 'fast';
      btnGear.textContent = isFast ? 'Fast' : 'Slow';
      btnGear.title = 'Toggle Two-Speed Motor (48 / 240 RPM)';
      btnGear.onclick = () => {
        if (motorPart) {
          motorPart.motorSpeed = motorPart.motorSpeed === 'fast' ? 'slow' : 'fast';
          btnGear.textContent = motorPart.motorSpeed === 'fast' ? 'Fast' : 'Slow';
        }
      };
      ctrls.append(btnGear);
    }

    ctrls.append(btnRev, btnStop, btnFwd);
    row.append(badge, meta, ctrls);
    el.portList.appendChild(row);
    portRowCache.set(port, { nameEl: name, subEl: sub });
  }
}

function exitDriveMode() {
  if (driveView) {
    driveView.dispose();
    driveView = null;
  }
  sonarBeam.visible = false;
  el.followBtn.hidden = true;
  modelGroup.visible = true;
  grid.visible = true;
  cableGroup.position.set(0, 0, 0);
  cableGroup.quaternion.identity();
  rebuildCables('bench');
}

function raycastCourseDistance(state, courseName, maxMm = 1500) {
  const dx = Math.cos(state.yaw);
  const dz = -Math.sin(state.yaw);
  const ox = state.x;
  const oz = state.z;
  let minT = maxMm;

  const testSlab = (minX, maxX, minZ, maxZ) => {
    let tmin = 0;
    let tmax = minT;
    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) return;
    } else {
      let t1 = (minX - ox) / dx;
      let t2 = (maxX - ox) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return;
    }
    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) return;
    } else {
      let t1 = (minZ - oz) / dz;
      let t2 = (maxZ - oz) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return;
    }
    if (tmin >= 0 && tmin < minT) minT = tmin;
  };

  // Arena outer walls (±1500 x, ±1100 z)
  if (dx > 1e-8) minT = Math.min(minT, (1500 - ox) / dx);
  else if (dx < -1e-8) minT = Math.min(minT, (-1500 - ox) / dx);
  if (dz > 1e-8) minT = Math.min(minT, (1100 - oz) / dz);
  else if (dz < -1e-8) minT = Math.min(minT, (-1100 - oz) / dz);

  for (const o of COURSES[courseName]?.obstacles || []) {
    testSlab(o.x - o.w / 2, o.x + o.w / 2, o.z - o.h / 2, o.z + o.h / 2);
  }
  return Math.max(10, Math.round(minT));
}

function enterDriveMode(course) {
  exitDriveMode();
  if (!activeModel) return;
  try {
    driveView = playgroundView(scene, activeModel, course);
    el.followBtn.hidden = false;
    modelGroup.visible = false;
    grid.visible = false;
    controlBox.mesh.visible = false;

    rebuildCables('drive', driveView.state);
    if (hasOnboardControlBox(activeModel)) {
      cableGroup.position.set(driveView.state.x, 0, driveView.state.z);
      cableGroup.quaternion.setFromAxisAngle(_yAxis, driveView.state.yaw);
      cableGroup.visible = true;
    } else {
      cableGroup.visible = false;
    }

    controls.target.set(driveView.state.x, 20, driveView.state.z);
    camera.position.set(driveView.state.x - 240, 180, driveView.state.z + 240);
    controls.update();
    requestRender();
    log(`Entered 3D Drive Mode (${course}). Use Ports A/B or DSL!`, 'ok');
  } catch (err) {
    log(`Drive Mode unavailable: ${err.message}`, 'err');
    el.modeSelect.value = 'bench';
    currentMode = 'bench';
    exitDriveMode();
  }
}

function loadModelData(rawJson) {
  dslRunner.stop();
  exitDriveMode();
  currentMode = 'bench';
  el.modeSelect.value = 'bench';

  const jsonData = rawJson?.generator === "K'NEX Flow CAD Subsystem"
    ? convertFlowCadToKnexStudio(rawJson)
    : rawJson;

  if (jsonData?.format !== 'knex-studio') {
    throw new Error(`Unsupported format "${jsonData?.format || 'unknown'}".`);
  }

  rawModelSnapshot = JSON.parse(JSON.stringify(jsonData));
  activeModel = JSON.parse(JSON.stringify(jsonData));

  while (modelGroup.children.length > 0) {
    const child = modelGroup.children[0];
    child.traverse((o) => {
      if (o.isMesh && o.userData?._clonedMat && o.material) {
        o.material.dispose();
      }
    });
    modelGroup.remove(child);
  }
  partMeshMap.clear();
  dynamicParts = [];
  selectedPartId = null;
  el.selectedPartBar.classList.remove('active');

  let builtCount = 0;
  let totalMassG = 0;
  for (const p of activeModel.parts || []) {
    const def = definition(p);
    if (!def) {
      log(`Skipped unknown part type "${p.type}"`, 'warn');
      continue;
    }
    totalMassG += partMass(p, def);
    const obj = makeRenderPart(p.type, p);
    obj.position.set(p.pos[0], p.pos[1], p.pos[2]);
    obj.quaternion.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
    obj.userData.partId = p.id;
    const isTinyExtra = def.group === 'extras';
    obj.traverse((child) => {
      if (child.isMesh) {
        child.userData.partId = p.id;
        if (isTinyExtra) child.castShadow = false;
      }
    });
    if (p.grounded) {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    } else {
      dynamicParts.push(p);
    }
    modelGroup.add(obj);
    partMeshMap.set(p.id, obj);
    builtCount++;
  }

  const box = new THREE.Box3().setFromObject(modelGroup);
function renderHudSummary(hudEl, modelName, builtCount, linkCount, totalMassG) {
  hudEl.textContent = '';
  const titleEl = document.createElement('strong');
  titleEl.textContent = modelName || 'Untitled';
  hudEl.appendChild(titleEl);
  hudEl.appendChild(
    document.createTextNode(
      ` · ${builtCount} parts · ${linkCount} links · ${totalMassG.toFixed(1)} g`
    )
  );
}

  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const radius = Math.max(size.length() * 0.5, 80);

    controlBox.mesh.position.set(box.max.x + 95, 0, center.z);
    controls.target.copy(center);
    camera.position.set(center.x + radius * 1.45, center.y + radius * 0.95, center.z + radius * 1.65);
    controls.update();
  } else {
    controlBox.mesh.position.set(120, 0, 0);
  }

  buildPortBindings(activeModel);
  renderHudSummary(el.hud, activeModel.name, builtCount, (activeModel.links || []).length, totalMassG);
  lcdLines[0] = (activeModel.name || 'Model').slice(0, 20);
  lcdLines[1] = `${portBindings.size} motor(s) mapped`;
  updateLcdUI('READY');
  renderer.shadowMap.needsUpdate = true;
  requestRender();
  log(`Loaded "${activeModel.name || 'Untitled'}" (${builtCount} parts).`, 'ok');

  if (hasOnboardControlBox(activeModel)) {
    const inv = validateSet79100Inventory(activeModel);
    if (inv.valid) {
      log(`Set 79100 / 79484 Inventory Check: PASS (${inv.totalParts} parts within budget).`, 'ok');
    } else {
      for (const issue of inv.issues) {
        log(`Inventory Warning: ${issue}`, 'err');
      }
    }
  }
}

function loadExample(indexOrPath) {
  try {
    const ex = EXAMPLES[Number(indexOrPath)];
    if (ex && ex.id) {
      const data = ex.customBuilder ? ex.customBuilder() : createStudioExample(ex.id);
      data.format = data.format || 'knex-studio';
      data.version = data.version || 1;
      loadModelData(data);
      return;
    }
  } catch (err) {
    log(`Failed to load example: ${err.message}`, 'err');
  }
}

function setPartHighlight(partId) {
  if (selectedPartId && partMeshMap.has(selectedPartId)) {
    partMeshMap.get(selectedPartId).traverse((o) => {
      if (o.isMesh && o.material?.emissive) o.material.emissive.setHex(0x000000);
    });
  }
  selectedPartId = partId;
  if (selectedPartId && partMeshMap.has(selectedPartId)) {
    partMeshMap.get(selectedPartId).traverse((o) => {
      if (o.isMesh && o.material) {
        if (!o.userData._clonedMat) {
          o.material = o.material.clone();
          o.userData._clonedMat = true;
        }
        if (o.material.emissive) o.material.emissive.setHex(0x1d4ed8);
      }
    });
  }
  requestRender();
}

function describeGearRatio(model, partObj) {
  try {
    let shaftId = partObj.id;
    const def = definition(partObj);
    if (def?.motor) {
      const d = motorDrive(model, partObj.id);
      if (!d.ready) return '';
      shaftId = d.shaftId;
    }
    const stages = gearTransmission(model, shaftId);
    if (!stages || stages.length <= 1) return '';
    const ratios = stages
      .filter((s) => Number.isFinite(s.ratio) && s.ratio !== 1)
      .map((s) => `${s.ratio > 0 ? '' : '-'}${Math.abs(s.ratio).toFixed(2)}x`);
    return ratios.length ? ` · Train: ${ratios.join(' → ')}` : '';
  } catch {
    return '';
  }
}

// Raycast click-to-inspect & assign port
const raycaster = new THREE.Raycaster();
let pointerDownPos = null;
el.canvas.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});
el.canvas.addEventListener('pointerup', (e) => {
  if (!pointerDownPos || currentMode !== 'bench') return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 5) return;

  const rect = el.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(modelGroup.children, true);
  if (!hits.length) {
    setPartHighlight(null);
    el.selectedPartBar.classList.remove('active');
    return;
  }

  const partId = hits[0].object.userData.partId;
  const partObj = activeModel?.parts?.find((p) => p.id === partId);
  if (!partObj) return;

  setPartHighlight(partId);
  const isMotor = Boolean(definition(partObj)?.motor);
  const gearInfo = describeGearRatio(activeModel, partObj);
  el.selectedPartBar.innerHTML = '';
  const def = definition(partObj);
  const catPart = getPartByNumber(def?.partNumber) || getPartByNumber(partObj.type);
  const swatchColor = catPart?.hexColor || def?.color || '#64748b';
  const displayName = catPart?.name || def?.name || partObj.type;
  const pnText = catPart?.partNumber || def?.partNumber || '';

  const pillContent = document.createElement('div');
  pillContent.style.display = 'flex';
  pillContent.style.alignItems = 'center';
  pillContent.style.gap = '6px';
  pillContent.style.overflow = 'hidden';

  const dot = document.createElement('span');
  dot.className = 'swatch-dot';
  dot.style.background = swatchColor;
  pillContent.appendChild(dot);

  const label = document.createElement('span');
  label.style.textOverflow = 'ellipsis';
  label.style.overflow = 'hidden';
  label.style.whiteSpace = 'nowrap';
  label.textContent = pnText ? `#${pnText} ${displayName}${gearInfo}` : `${displayName}${gearInfo}`;
  pillContent.appendChild(label);
  el.selectedPartBar.appendChild(pillContent);

  if (isMotor) {
    const sel = document.createElement('select');
    sel.className = 'btn-sm';
    PORT_NAMES.forEach((pn) => {
      const opt = document.createElement('option');
      opt.value = pn;
      opt.textContent = `Port ${pn}`;
      if (portBindings.get(pn)?.motorId === partId) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.onchange = () => reassignMotorPort(partId, sel.value);
    el.selectedPartBar.appendChild(sel);
  }
  el.selectedPartBar.classList.add('active');
});

// Lint DSL on edit
function updateLintStatus() {
  const parser = window.KnexTextProgramming;
  if (!parser) return;
  try {
    parser.parse(el.dslEditor.value);
    const warnings = typeof parser.lintCode === 'function' ? parser.lintCode(el.dslEditor.value) : [];
    if (warnings && warnings.length > 0) {
      el.lintStatus.className = 'lint-status warn';
      el.lintStatus.textContent = `Lint: ${warnings[0].message || warnings[0]}`;
    } else {
      el.lintStatus.className = 'lint-status ok';
      el.lintStatus.textContent = 'Syntax: OK';
    }
  } catch (err) {
    el.lintStatus.className = 'lint-status warn';
    el.lintStatus.textContent = `Syntax: ${err.message}`;
  }
}
el.dslEditor.addEventListener('input', () => {
  try {
    localStorage.setItem(DSL_STORAGE_KEY, el.dslEditor.value);
  } catch {}
  updateLintStatus();
});

// Virtual Sensor UI events
el.sensorBtn1.addEventListener('click', () => {
  sensors.button1 = sensors.button1 ? 0 : 1;
  el.sensorBtn1.textContent = sensors.button1 ? 'Pressed (1)' : 'Released (0)';
  el.sensorBtn1Val.textContent = String(sensors.button1);
});
el.sensorDist2.addEventListener('input', (e) => {
  sensors.distance2 = Number(e.target.value);
  el.sensorDist2Val.textContent = String(sensors.distance2);
});
el.sensorColor3.addEventListener('change', (e) => {
  sensors.color3 = e.target.value;
  sensors.light3 = COLOR_LIGHT_MAP[sensors.color3] ?? 50;
  el.sensorLight3Val.textContent = `${sensors.light3}%`;
});

// Topbar & DSL events
el.exampleSelect.addEventListener('change', (e) => loadExample(e.target.value));
el.modeSelect.addEventListener('change', (e) => {
  currentMode = e.target.value;
  if (currentMode === 'bench') {
    exitDriveMode();
    rebuildCables();
    if (rawModelSnapshot) loadModelData(rawModelSnapshot);
  } else {
    enterDriveMode(currentMode);
  }
});

el.followBtn.addEventListener('click', () => {
  driveFollow = !driveFollow;
  el.followBtn.textContent = `Follow: ${driveFollow ? 'ON' : 'OFF'}`;
});

el.presetSelect.addEventListener('change', (e) => {
  const preset = DSL_PRESETS[Number(e.target.value)];
  if (preset) {
    el.dslEditor.value = preset.code;
    try {
      localStorage.setItem(DSL_STORAGE_KEY, el.dslEditor.value);
    } catch {}
    updateLintStatus();
  }
});

el.fileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    loadModelData(JSON.parse(await file.text()));
  } catch (err) {
    log(`Invalid JSON: ${err.message}`, 'err');
  }
});

el.resetBtn.addEventListener('click', () => {
  if (!rawModelSnapshot) return;
  const savedMode = currentMode;
  loadModelData(rawModelSnapshot);
  if (savedMode !== 'bench') {
    currentMode = savedMode;
    el.modeSelect.value = savedMode;
    enterDriveMode(savedMode);
  }
});

el.runBtn.addEventListener('click', async () => {
  try {
    updateLcdUI('RUN');
    await dslRunner.run(el.dslEditor.value);
    updateLcdUI('READY');
  } catch (err) {
    log(err.message, 'err');
    updateLcdUI('ERR');
  }
});

el.stopBtn.addEventListener('click', () => {
  dslRunner.stop();
  updateLcdUI('STOP');
});

// Drag & Drop
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropOverlay.classList.add('active');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) el.dropOverlay.classList.remove('active');
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  el.dropOverlay.classList.remove('active');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  try {
    loadModelData(JSON.parse(await file.text()));
  } catch (err) {
    log(`Drop failed: ${err.message}`, 'err');
  }
});

// Keyboard teleop
window.addEventListener('keydown', (e) => {
  if (document.activeElement === el.dslEditor) return;
  if (activeKeys.has(e.code)) return;
  activeKeys.add(e.code);
  for (const [port, b] of portBindings.entries()) {
    if (b.keyForward === e.code) {
      b.speed = 80;
      controlBox.setPortState(port, b.speed);
      renderPortList();
    } else if (b.keyReverse === e.code) {
      b.speed = -80;
      controlBox.setPortState(port, b.speed);
      renderPortList();
    }
  }
});

window.addEventListener('keyup', (e) => {
  activeKeys.delete(e.code);
  for (const [port, b] of portBindings.entries()) {
    if (b.keyForward === e.code || b.keyReverse === e.code) {
      b.speed = 0;
      controlBox.setPortState(port, 0);
      renderPortList();
    }
  }
});

// Animation & Kinematics Loop
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (driveView) {
    const commands = new Map();
    for (const [, b] of portBindings.entries()) {
      commands.set(b.motorId, (b.speed || 0) / 100);
    }
    driveView.step(dt, commands, { rpm: 80, brake: false });
    if (driveFollow) {
      _followTarget.set(driveView.state.x, 20, driveView.state.z);
      controls.target.lerp(_followTarget, 0.12);
    }
    if (cableGroup.visible && hasOnboardControlBox(activeModel)) {
      cableGroup.position.set(driveView.state.x, 0, driveView.state.z);
      cableGroup.quaternion.setFromAxisAngle(_yAxis, driveView.state.yaw);
    }

    const distMm = raycastCourseDistance(driveView.state, driveView.state.course, 1500);
    if (distMm !== lastDistMm) {
      lastDistMm = distMm;
      sensors.distance2 = distMm;
      el.sensorDist2.value = String(distMm);
      el.sensorDist2Val.textContent = String(distMm);
    }

    const bx = driveView.state.x;
    const bz = driveView.state.z;
    const ex = bx + Math.cos(driveView.state.yaw) * distMm;
    const ez = bz - Math.sin(driveView.state.yaw) * distMm;
    const posAttr = sonarBeam.geometry.attributes.position;
    posAttr.setXYZ(0, bx, 26, bz);
    posAttr.setXYZ(1, ex, 26, ez);
    posAttr.needsUpdate = true;
    sonarBeam.visible = true;

    if (driveView.state.blocked && sensors.button1 === 0) {
      sensors.button1 = 1;
      el.sensorBtn1.textContent = 'Bumper Hit (1)';
      el.sensorBtn1Val.textContent = '1';
    }
    renderer.shadowMap.needsUpdate = true;
    needsRender = true;
  } else if (activeModel) {
    let moved = false;
    for (const [port, b] of portBindings.entries()) {
      if (!b.speed || !b.ready) continue;
      const motorPart = activeModel.parts.find((p) => p.id === b.motorId);
      const baseRpm = motorPart ? motorRate(motorPart, 35) : 35;
      const rpm = Math.max(1, Math.min(240, (Math.abs(b.speed) / 100) * Math.max(baseRpm, 35)));
      const direction = b.speed >= 0 ? 1 : -1;
      try {
        stepMotor(activeModel, b.motorId, dt, { rpm, direction });
        moved = true;
      } catch (err) {
        b.speed = 0;
        b.ready = false;
        b.reason = err.message;
        controlBox.setPortState(port, 0);
        updatePortSpeedUI(port);
        log(`Motor ${port} halted: ${err.message}`, 'err');
      }
    }
    if (moved) {
      syncMeshesFromModel();
      renderer.shadowMap.needsUpdate = true;
      needsRender = true;
    }
  }

  if (controls.update()) {
    needsRender = true;
  }
  if (needsRender) {
    renderer.render(scene, camera);
    needsRender = false;
  }
}

// Parts Catalog & Bill of Materials (BOM) Explorer
let activeCatalogGroup = '';

function openPartsModal(initialTab = 'bom') {
  if (!el.partsModal) return;
  el.partsModal.hidden = false;
  if (initialTab === 'bom') {
    switchPartsTab('bom');
    renderModelBom(el.bomSearchInput?.value || '');
  } else {
    switchPartsTab('catalog');
    renderCatalogBrowser(el.catalogSearchInput?.value || '', activeCatalogGroup);
  }
}

function closePartsModal() {
  if (el.partsModal) el.partsModal.hidden = true;
}

function switchPartsTab(tab) {
  if (!el.tabModelBom) return;
  if (tab === 'bom') {
    el.tabModelBom.classList.add('active');
    el.tabFullCatalog.classList.remove('active');
    el.modelBomView.classList.add('active');
    el.fullCatalogView.classList.remove('active');
  } else {
    el.tabModelBom.classList.remove('active');
    el.tabFullCatalog.classList.add('active');
    el.modelBomView.classList.remove('active');
    el.fullCatalogView.classList.add('active');
  }
}

function renderModelBom(filterText = '') {
  if (!el.bomTableBody || !activeModel || !activeModel.parts) return;
  const q = filterText.trim().toLowerCase();

  const countsByType = new Map();
  for (const p of activeModel.parts) {
    countsByType.set(p.type, (countsByType.get(p.type) || 0) + 1);
  }

  const bomRows = [];
  let totalParts = 0;
  let totalMass = 0;
  const groupCounts = {};

  for (const [type, count] of countsByType.entries()) {
    const samplePart = activeModel.parts.find((p) => p.type === type);
    const def = definition(samplePart);
    const catPart = getPartByNumber(def?.partNumber) || getPartByNumber(type);
    const pn = catPart?.partNumber || def?.partNumber || type;
    const name = catPart?.name || def?.name || type;
    const color = catPart?.hexColor || def?.color || '#64748b';
    const category = catPart?.category || def?.group || 'extras';
    const group = catPart?.group || def?.group || 'extras';
    const unitMass = partMass(samplePart) || def?.massG || 0;
    const subtotalMass = unitMass * count;

    totalParts += count;
    totalMass += subtotalMass;
    groupCounts[group] = (groupCounts[group] || 0) + count;

    if (q) {
      const match = pn.toLowerCase().includes(q) || name.toLowerCase().includes(q) || category.toLowerCase().includes(q);
      if (!match) continue;
    }

    bomRows.push({ type, pn, name, color, category, group, count, unitMass, subtotalMass });
  }

  bomRows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  if (el.bomSummaryBar) {
    el.bomSummaryBar.innerHTML = `
      <span class="bom-stat-pill">Total Parts: <strong>${totalParts}</strong></span>
      <span class="bom-stat-pill">Unique Parts: <strong>${countsByType.size}</strong></span>
      <span class="bom-stat-pill">Total Mass: <strong>${totalMass.toFixed(1)} g</strong></span>
      ${Object.entries(groupCounts)
        .map(([grp, cnt]) => `<span class="bom-stat-pill">${grp}: <strong>${cnt}</strong></span>`)
        .join('')}
    `;
  }

  el.bomTableBody.innerHTML = '';
  if (bomRows.length === 0) {
    el.bomTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--muted);">No matching parts found in this model.</td></tr>`;
    return;
  }

  for (const r of bomRows) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="swatch-dot" style="background:${r.color};"></span></td>
      <td><span class="part-pn-badge">${r.pn}</span></td>
      <td>${r.name}</td>
      <td style="color:var(--muted);">${r.category}</td>
      <td style="text-align:right; font-weight:700;">${r.count}</td>
      <td style="text-align:right; color:var(--muted);">${r.unitMass > 0 ? r.unitMass.toFixed(1) + ' g' : '—'}</td>
      <td style="text-align:right; font-weight:600;">${r.subtotalMass > 0 ? r.subtotalMass.toFixed(1) + ' g' : '—'}</td>
    `;
    el.bomTableBody.appendChild(tr);
  }
}

function renderCatalogBrowser(query = '', group = activeCatalogGroup) {
  if (!el.catalogTableBody) return;
  const results = searchParts(query, group || null);

  el.catalogTableBody.innerHTML = '';
  const displayLimit = 150;
  const slice = results.slice(0, displayLimit);

  if (slice.length === 0) {
    el.catalogTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:16px; color:var(--muted);">No parts matched your query.</td></tr>`;
    return;
  }

  for (const p of slice) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="swatch-dot" style="background:${p.hexColor};"></span></td>
      <td><span class="part-pn-badge">${p.partNumber || '—'}</span></td>
      <td>${p.colorName}</td>
      <td style="font-weight:600;">${p.name}</td>
      <td style="color:var(--muted);">${p.category}</td>
      <td style="color:var(--muted); font-family:var(--mono);">${p.baseMold || '—'}</td>
    `;
    el.catalogTableBody.appendChild(tr);
  }

  if (results.length > displayLimit) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="6" style="text-align:center; padding:10px; color:var(--muted); font-style:italic;">Showing first ${displayLimit} of ${results.length} parts. Refine search query or select a category above.</td>`;
    el.catalogTableBody.appendChild(tr);
  }
}

function exportBomCsv() {
  if (!activeModel || !activeModel.parts) return;
  const countsByType = new Map();
  for (const p of activeModel.parts) {
    countsByType.set(p.type, (countsByType.get(p.type) || 0) + 1);
  }
  const lines = ['Part Number,Name,Category,Group,Quantity,Unit Mass (g),Subtotal Mass (g)'];
  for (const [type, count] of countsByType.entries()) {
    const samplePart = activeModel.parts.find((p) => p.type === type);
    const def = definition(samplePart);
    const catPart = getPartByNumber(def?.partNumber) || getPartByNumber(type);
    const pn = catPart?.partNumber || def?.partNumber || type;
    const name = (catPart?.name || def?.name || type).replace(/"/g, '""');
    const category = catPart?.category || def?.group || 'extras';
    const group = catPart?.group || def?.group || 'extras';
    const unitMass = partMass(samplePart) || def?.massG || 0;
    const subtotalMass = unitMass * count;
    lines.push(`"${pn}","${name}","${category}","${group}",${count},${unitMass.toFixed(2)},${subtotalMass.toFixed(2)}`);
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(activeModel.name || 'knex-model').toLowerCase().replace(/\s+/g, '-')}-bom.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

if (el.partsCatalogBtn) {
  el.partsCatalogBtn.addEventListener('click', () => openPartsModal('bom'));
}
if (el.closePartsModal) {
  el.closePartsModal.addEventListener('click', closePartsModal);
}
if (el.partsModal) {
  el.partsModal.addEventListener('click', (e) => {
    if (e.target === el.partsModal) closePartsModal();
  });
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && el.partsModal && !el.partsModal.hidden) {
    closePartsModal();
  }
});

if (el.tabModelBom) el.tabModelBom.addEventListener('click', () => switchPartsTab('bom'));
if (el.tabFullCatalog) {
  el.tabFullCatalog.addEventListener('click', () => {
    switchPartsTab('catalog');
    renderCatalogBrowser(el.catalogSearchInput?.value || '', activeCatalogGroup);
  });
}

if (el.bomSearchInput) {
  el.bomSearchInput.addEventListener('input', (e) => renderModelBom(e.target.value));
}
if (el.exportBomCsvBtn) {
  el.exportBomCsvBtn.addEventListener('click', exportBomCsv);
}
if (el.catalogSearchInput) {
  el.catalogSearchInput.addEventListener('input', (e) => renderCatalogBrowser(e.target.value, activeCatalogGroup));
}
if (el.catalogGroupFilters) {
  el.catalogGroupFilters.addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    el.catalogGroupFilters.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    activeCatalogGroup = pill.dataset.group || '';
    renderCatalogBrowser(el.catalogSearchInput?.value || '', activeCatalogGroup);
  });
}

requestAnimationFrame(animate);
updateLintStatus();
loadExample(0);
