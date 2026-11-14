import * as THREE from '../vendor/knex-studio/vendor/three.module.js';

const OUTPUT_COLORS = {
  off: 0x1e293b,
  notset: 0x1e293b,
  red: 0xef4444,
  green: 0x22c55e,
  yellow: 0xfacc15
};

/**
 * Builds a procedural 3D K'NEX Programmable Control Box mesh with:
 * - 4 motor port sockets (A, B, C, D) + status LEDs
 * - 2 programmable output LEDs (1, 2)
 * - Live canvas-backed LCD screen updated by KinexBasic `display line` commands
 */
export function createControlBoxMesh() {
  const root = new THREE.Group();
  root.name = 'knex-control-box';

  // Main blue/slate enclosure (scaled in mm to match knex-studio world units)
  const bodyGeo = new THREE.BoxGeometry(110, 34, 78);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x23478a,
    roughness: 0.45,
    metalness: 0.1
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 17;
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // Top dark bezel
  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(98, 3, 66),
    new THREE.MeshStandardMaterial({ color: 0x182230, roughness: 0.6 })
  );
  bezel.position.set(0, 34.5, 0);
  bezel.castShadow = true;
  root.add(bezel);

  // LCD canvas texture
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const lcdTexture = new THREE.CanvasTexture(canvas);
  lcdTexture.colorSpace = THREE.SRGBColorSpace;

  const lcdMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(66, 26),
    new THREE.MeshBasicMaterial({ map: lcdTexture })
  );
  lcdMesh.rotation.x = -Math.PI / 2;
  lcdMesh.position.set(0, 36.2, -10);
  root.add(lcdMesh);

  // Motor port sockets A-D along the front edge
  const portLeds = {};
  const ports = ['A', 'B', 'C', 'D'];
  ports.forEach((port, idx) => {
    const x = -33 + idx * 22;
    const socket = new THREE.Mesh(
      new THREE.BoxGeometry(14, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 })
    );
    socket.position.set(x, 18, 40);
    root.add(socket);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      roughness: 0.3
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 12), ledMat);
    led.position.set(x, 36.2, 24);
    root.add(led);
    portLeds[port] = ledMat;
  });

  // Output LEDs 1 & 2
  const outputLeds = {};
  [1, 2].forEach((idx) => {
    const x = idx === 1 ? -14 : 14;
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x000000,
      roughness: 0.25
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 12), ledMat);
    led.position.set(x, 36.2, 12);
    root.add(led);
    outputLeds[idx] = ledMat;
  });

  function renderLcd(lines = ['', ''], status = 'READY') {
    ctx.fillStyle = '#133a27';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`KNEX FLOW BOX · ${status}`, 12, 22);

    ctx.fillStyle = '#d1fae5';
    ctx.font = '16px monospace';
    ctx.fillText((lines[0] || '').slice(0, 22), 12, 50);
    ctx.fillText((lines[1] || '').slice(0, 22), 12, 76);
    lcdTexture.needsUpdate = true;
  }

  function setPortState(port, speed) {
    const mat = portLeds[port];
    if (!mat) return;
    if (!speed) {
      mat.color.setHex(0x334155);
      mat.emissive.setHex(0x000000);
    } else if (speed > 0) {
      mat.color.setHex(0x22c55e);
      mat.emissive.setHex(0x16a34a);
    } else {
      mat.color.setHex(0xf59e0b);
      mat.emissive.setHex(0xd97706);
    }
  }

  function setOutputLed(index, colorName) {
    const mat = outputLeds[index];
    if (!mat) return;
    const hex = OUTPUT_COLORS[(colorName || 'off').toLowerCase()] ?? OUTPUT_COLORS.off;
    mat.color.setHex(hex);
    mat.emissive.setHex(hex === OUTPUT_COLORS.off ? 0x000000 : hex);
  }

  renderLcd(['Load a .knex.json', 'Run KinexBasic DSL'], 'IDLE');

  return {
    mesh: root,
    renderLcd,
    setPortState,
    setOutputLed
  };
}
