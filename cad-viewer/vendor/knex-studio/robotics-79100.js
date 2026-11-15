import * as T from './vendor/three.module.js';

const SPAN_WHITE = 37.5 * Math.SQRT2;
const SPAN_YELLOW = 37.5 * Math.SQRT2 ** 3;

export const ROBOTICS_79100_PARTS = [
  {
    id: 'm-robotics-79100',
    name: 'K\'NEX Robotics Control Motor',
    partNumber: '92845',
    group: 'motors',
    color: '#1e2227',
    motor: true,
    noFaceMount: true,
    robotics79100: true,
    thickness: 32,
    bodyDims: [82, 42, 32],
    massCenter: [-26, 0, 0],
    massG: 90,
    slots: [],
    bores: [
      { key: 'hole', kind: 'hole', pos: [0, 0, 0], dir: [0, 0, 1], thickness: 32 },
      { key: 'mount0', kind: 'hole', pos: [-SPAN_WHITE, 0, 0], dir: [0, 0, 1], thickness: 32 },
    ],
  },
  {
    id: 'r-orange-fluted',
    name: 'K\'NEX Fluted Drive Rod 86mm Orange',
    partNumber: '91282D',
    group: 'rods',
    color: '#f58325',
    colorName: 'Orange fluted',
    nominal: 86,
    stockIndex: 3,
    noSide: false,
    rodVariant: true,
    length: SPAN_YELLOW - 20.2,
    massG: 3.1,
    slots: [],
  },
  {
    id: 'p-control-box-79100',
    name: 'K\'NEX Robotics Control Box',
    partNumber: '791001',
    group: 'computer',
    color: '#1b1f24',
    robotics79100: true,
    thickness: 36,
    bodyDims: [102, 36, 98],
    massG: 260,
    slots: [],
    bores: [
      { key: 'railLeft', kind: 'hole', pos: [-SPAN_YELLOW / 2, 0, 0], dir: [0, 0, 1], thickness: 76 },
      { key: 'railRight', kind: 'hole', pos: [SPAN_YELLOW / 2, 0, 0], dir: [0, 0, 1], thickness: 76 },
    ],
  },
  {
    id: 's-color-79100',
    name: 'K\'NEX Robotics Color/Light Sensor',
    partNumber: '791002',
    group: 'computer',
    color: '#1e2227',
    robotics79100: true,
    thickness: 22,
    massG: 24,
    slots: [],
    bores: [{ key: 'hole', kind: 'hole', pos: [0, 12, 0], dir: [0, 0, 1], thickness: 18 }],
  },
  {
    id: 's-button-79100',
    name: 'K\'NEX Robotics Push Button Sensor',
    partNumber: '791003',
    group: 'computer',
    color: '#1e2227',
    robotics79100: true,
    thickness: 22,
    massG: 22,
    slots: [],
    bores: [{ key: 'hole', kind: 'hole', pos: [0, 12, 0], dir: [0, 0, 1], thickness: 18 }],
  },
  {
    id: 's-distance-79100',
    name: 'K\'NEX Robotics Distance Sensor',
    partNumber: '791004',
    group: 'computer',
    color: '#1e2227',
    robotics79100: true,
    thickness: 24,
    massG: 28,
    slots: [],
    bores: [{ key: 'hole', kind: 'hole', pos: [0, 0, 0], dir: [0, 0, 1], thickness: 20 }],
  },
  {
    id: 's-led-79100',
    name: 'K\'NEX Robotics Tri-Color LED Module',
    partNumber: '791005',
    group: 'computer',
    color: '#1e2227',
    robotics79100: true,
    thickness: 20,
    massG: 18,
    slots: [],
    bores: [{ key: 'hole', kind: 'hole', pos: [0, 10, 0], dir: [0, 0, 1], thickness: 18 }],
  },
  {
    id: 'w-skid-dish',
    name: 'K\'NEX Skid Plate / Parabolic Dish Black',
    partNumber: '21841',
    group: 'extras',
    color: '#1e2227',
    robotics79100: true,
    endCap: true,
    noBore: true,
    thickness: 14,
    massG: 8,
    slots: [],
  },
];

function mat(color, opts = {}) {
  return new T.MeshStandardMaterial({ color, roughness: opts.roughness ?? 0.38, metalness: opts.metalness ?? 0.05, ...opts });
}

function addMesh(group, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new T.Mesh(geo, material);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function makeCanvasTexture(w, h, drawFn) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, w, h);
  const tex = new T.CanvasTexture(canvas);
  if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, canvas, ctx };
}

function drawControlBoxLcd(ctx, w, h, lines = ['', ''], status = 'READY') {
  ctx.fillStyle = '#8fa868';
  ctx.fillRect(0, 0, w, h);

  // Subtle LCD pixel matrix grid
  ctx.strokeStyle = 'rgba(22, 38, 14, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = '#1c2b14';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#9bb574';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('K\'NEX 79100', 14, 31);
  ctx.textAlign = 'right';
  ctx.fillText(String(status || 'READY').slice(0, 8), w - 14, 31);
  ctx.textAlign = 'left';

  // 4-line active readout
  ctx.fillStyle = '#182610';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(String(lines[0] || '79100 Line Tracker').slice(0, 20), 16, 94);
  ctx.fillText(String(lines[1] || 'READY').slice(0, 20), 16, 138);

  // Divider & footer port summary
  ctx.fillStyle = 'rgba(24, 38, 16, 0.25)';
  ctx.fillRect(14, 162, w - 28, 2);
  ctx.fillStyle = '#1c2b14';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('MTR: D,A      SNS: 2,4', 16, 202);
  ctx.font = '20px monospace';
  ctx.fillText('BATT: 9.0V    MODE: RUN', 16, 236);
}

export function robotics79100Geometry(d) {
  const g = new T.Group();
  const black = mat('#1e2227', { roughness: 0.42 });
  const dark = mat('#121518', { roughness: 0.55 });
  const red = mat('#d92b2b', { roughness: 0.32 });
  const lime = mat('#c7d94a', { roughness: 0.35 });
  const greenLens = mat('#34d399', { roughness: 0.2, emissive: 0x064e3b, emissiveIntensity: 0.35 });

  if (d.id === 'm-robotics-79100') {
    // Main motor body centered from drive hub [0,0,0] toward rear mount [-53.03,0,0]
    addMesh(g, new T.BoxGeometry(64, 34, 31), black, -24, 0, 0);
    // Side housing structural ribs
    for (const rx of [-14, -24, -34, -44]) {
      addMesh(g, new T.BoxGeometry(3.2, 30, 32.4), dark, rx, 0, 0);
    }
    // Front rounded drive housing around [0,0,0]
    addMesh(g, new T.CylinderGeometry(17, 17, 32, 24), black, 0, 0, 0, Math.PI / 2, 0, 0);
    // Red "+" keyed axle output hubs on both faces
    for (const sz of [-16.25, 16.25]) {
      addMesh(g, new T.RingGeometry(4.4, 9.2, 24), red, 0, 0, sz, sz < 0 ? Math.PI : 0, 0, 0);
      addMesh(g, new T.CircleGeometry(4.4, 16), dark, 0, 0, sz * 0.995, sz < 0 ? Math.PI : 0, 0, 0);
      // Keyed "+" cross-flute splines
      addMesh(g, new T.BoxGeometry(11.5, 2.6, 0.8), red, 0, 0, sz * 0.998);
      addMesh(g, new T.BoxGeometry(2.6, 11.5, 0.8), red, 0, 0, sz * 0.998);
    }
    // Rear mounting boss around [-SPAN_WHITE, 0, 0]
    addMesh(g, new T.CylinderGeometry(9.5, 9.5, 32.5, 18), black, -SPAN_WHITE, 0, 0, Math.PI / 2, 0, 0);
    addMesh(g, new T.BoxGeometry(16, 18, 30.5), dark, -SPAN_WHITE + 6, 0, 0);
    // Top cooling ribs & molded RJ cable socket boss
    for (let i = 0; i < 4; i++) {
      addMesh(g, new T.BoxGeometry(4, 3.2, 28), dark, -14 - i * 8, 17.5, 0);
    }
    addMesh(g, new T.BoxGeometry(12, 5, 12), dark, -12, 18.2, 0);
    return g;
  }

  if (d.id === 'p-control-box-79100') {
    // Main enclosure
    addMesh(g, new T.BoxGeometry(96, 36, 98), black, 0, 0, 0);
    // Side rod-clip rails at x = ±SPAN_YELLOW / 2
    for (const sx of [-SPAN_YELLOW / 2, SPAN_YELLOW / 2]) {
      addMesh(g, new T.CylinderGeometry(5.5, 5.5, 76, 12), dark, sx, 0, 0, Math.PI / 2, 0, 0);
      addMesh(g, new T.BoxGeometry(8, 10, 14), black, sx * 0.94, 0, -24);
      addMesh(g, new T.BoxGeometry(8, 10, 14), black, sx * 0.94, 0, 24);
    }

    // High-DPI Top Decal (silk-screened port labels A-D, 1-6, and bezel markings)
    const topDecal = makeCanvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#1b1f24';
      ctx.fillRect(0, 0, w, h);

      // Subtle molded perimeter seam
      ctx.strokeStyle = '#2d333b';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);

      // Brand header
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText("K'NEX ROBOTICS", w / 2, 38);

      // Motor Output silk-screen labels along front edge (z = +49 -> bottom of canvas)
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 26px monospace';
      const motorLabels = [
        { label: 'D', x: 96 },
        { label: 'C', x: 202 },
        { label: 'B', x: 310 },
        { label: 'A', x: 416 },
      ];
      for (const ml of motorLabels) {
        ctx.fillText(ml.label, ml.x, h - 20);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(ml.x - 10, h - 12, 20, 4);
        ctx.fillStyle = '#facc15';
      }

      // Sensor Input silk-screen labels along right edge (x = +48 -> right side of canvas)
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'right';
      const sensorLabels = ['1', '2', '3', '4', '5', '6'];
      sensorLabels.forEach((sl, idx) => {
        const sy = h - 76 - idx * 66;
        ctx.fillText(sl, w - 18, sy);
        ctx.fillRect(w - 12, sy - 10, 5, 12);
      });
    });

    if (topDecal) {
      addMesh(
        g,
        new T.PlaneGeometry(94, 96),
        new T.MeshStandardMaterial({ map: topDecal.tex, roughness: 0.42 }),
        0, 18.08, 0, -Math.PI / 2, 0, 0
      );
    }

    // Lime/yellow LCD bezel + high-DPI live 4-line LCD screen on top (+Y)
    addMesh(g, new T.BoxGeometry(58, 3, 38), lime, 0, 18.5, -18);
    const lcdRes = makeCanvasTexture(512, 256, (ctx, w, h) => drawControlBoxLcd(ctx, w, h));
    if (lcdRes) {
      const lcdMat = new T.MeshStandardMaterial({ map: lcdRes.tex, roughness: 0.32 });
      addMesh(g, new T.PlaneGeometry(48, 28), lcdMat, 0, 20.12, -18, -Math.PI / 2, 0, 0);
      g.userData.renderLcd = (lines, status) => {
        drawControlBoxLcd(lcdRes.ctx, lcdRes.canvas.width, lcdRes.canvas.height, lines, status);
        lcdRes.tex.needsUpdate = true;
      };
    } else {
      addMesh(g, new T.BoxGeometry(48, 3.5, 28), mat('#9ab078', { roughness: 0.4 }), 0, 18.7, -18);
    }

    // Red 5-button directional D-pad
    addMesh(g, new T.CylinderGeometry(16, 16, 2.5, 24), dark, 0, 18.5, 22);
    addMesh(g, new T.BoxGeometry(10, 3, 10), red, 0, 19.2, 22);
    for (const [bx, bz] of [[0, 10], [0, 34], [-12, 22], [12, 22]]) {
      addMesh(g, new T.BoxGeometry(7, 3, 7), red, bx, 19.2, bz);
    }

    // Front face Motor Output RJ sockets (D, C, B, A)
    const frontDecal = makeCanvasTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#181c22';
      ctx.fillRect(0, 0, w, h);
      const ports = [
        { label: 'D', x: 96 },
        { label: 'C', x: 202 },
        { label: 'B', x: 310 },
        { label: 'A', x: 416 },
      ];
      for (const p of ports) {
        ctx.fillStyle = '#090b0e';
        ctx.fillRect(p.x - 24, 42, 48, 56);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(p.x - 24, 42, 48, 56);
        // Gold RJ pins
        ctx.fillStyle = '#eab308';
        for (let i = -2; i <= 2; i++) {
          ctx.fillRect(p.x + i * 7 - 2, 46, 3, 16);
        }
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 26px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.label, p.x, 30);
      }
    });
    if (frontDecal) {
      addMesh(
        g,
        new T.PlaneGeometry(92, 28),
        new T.MeshStandardMaterial({ map: frontDecal.tex, roughness: 0.5 }),
        0, 0, 49.08
      );
    }

    // Right side face Sensor Input RJ sockets (1..6)
    const sideDecal = makeCanvasTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#181c22';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const sx = 54 + i * 80;
        ctx.fillStyle = '#090b0e';
        ctx.fillRect(sx - 20, 44, 40, 52);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - 20, 44, 40, 52);
        ctx.fillStyle = '#eab308';
        for (let k = -2; k <= 2; k++) {
          ctx.fillRect(sx + k * 6 - 1.5, 48, 2.5, 14);
        }
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), sx, 30);
      }
    });
    if (sideDecal) {
      addMesh(
        g,
        new T.PlaneGeometry(94, 28),
        new T.MeshStandardMaterial({ map: sideDecal.tex, roughness: 0.5 }),
        48.08, 0, 0, 0, Math.PI / 2, 0
      );
    }

    return g;
  }

  if (d.id === 's-color-79100' || d.id === 's-button-79100' || d.id === 's-led-79100') {
    addMesh(g, new T.CylinderGeometry(11, 11, 26, 20), black, 0, 0, 0);
    // Side mounting boss at y = 12 + RJ socket collar
    addMesh(g, new T.BoxGeometry(14, 10, 18), dark, 0, 12, 0);
    addMesh(g, new T.CylinderGeometry(11.4, 11.4, 3, 20), dark, 0, 10, 0);
    if (d.id === 's-color-79100') {
      addMesh(g, new T.CylinderGeometry(8.5, 8.5, 3, 18), dark, 0, -13.2, 0);
      addMesh(g, new T.CylinderGeometry(6.5, 6.5, 3.4, 18), greenLens, 0, -13.5, 0);
    } else if (d.id === 's-button-79100') {
      addMesh(g, new T.CylinderGeometry(7.2, 7.2, 3, 18), dark, 0, -13.2, 0);
      addMesh(g, new T.CylinderGeometry(5.8, 5.8, 7, 18), red, 0, -15.5, 0);
    } else {
      addMesh(g, new T.SphereGeometry(6.5, 16, 12), red, 0, -13, 0);
    }
    return g;
  }

  if (d.id === 's-distance-79100') {
    addMesh(g, new T.BoxGeometry(42, 24, 20), black, 0, 0, 0);
    for (const sx of [-11, 11]) {
      addMesh(g, new T.CylinderGeometry(7.2, 7.2, 4, 18), red, sx, 0, 11, Math.PI / 2, 0, 0);
      addMesh(g, new T.CylinderGeometry(5.2, 5.2, 4.5, 18), dark, sx, 0, 11.2, Math.PI / 2, 0, 0);
      addMesh(g, new T.CylinderGeometry(2.5, 2.5, 4.8, 12), mat('#64748b', { metalness: 0.4 }), sx, 0, 11.3, Math.PI / 2, 0, 0);
    }
    return g;
  }

  if (d.id === 'w-skid-dish') {
    // Parabolic dish: rod enters from -Z at [0,0,0], rounded bottom extends toward +Z
    const dish = new T.SphereGeometry(16, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48);
    addMesh(g, dish, black, 0, 0, 2, Math.PI / 2, 0, 0);
    addMesh(g, new T.CylinderGeometry(4.5, 4.5, 8, 12), dark, 0, 0, 4, Math.PI / 2, 0, 0);
    return g;
  }

  return g;
}
