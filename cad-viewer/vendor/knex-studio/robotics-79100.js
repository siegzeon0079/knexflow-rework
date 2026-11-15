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
    // Front rounded drive housing around [0,0,0]
    addMesh(g, new T.CylinderGeometry(17, 17, 32, 20), black, 0, 0, 0, Math.PI / 2, 0, 0);
    // Red "+" drive socket rings on both faces
    for (const sz of [-16.2, 16.2]) {
      addMesh(g, new T.RingGeometry(4.2, 8.5, 20), red, 0, 0, sz, sz < 0 ? Math.PI : 0, 0, 0);
    }
    // Rear mounting boss around [-SPAN_WHITE, 0, 0]
    addMesh(g, new T.CylinderGeometry(9, 9, 32, 16), black, -SPAN_WHITE, 0, 0, Math.PI / 2, 0, 0);
    addMesh(g, new T.BoxGeometry(16, 18, 30), dark, -SPAN_WHITE + 6, 0, 0);
    // Cooling ribs on top
    for (let i = 0; i < 4; i++) {
      addMesh(g, new T.BoxGeometry(4, 3, 28), dark, -14 - i * 8, 17.5, 0);
    }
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
    // Lime/yellow LCD bezel + dark screen on top (+Y)
    addMesh(g, new T.BoxGeometry(58, 3, 38), lime, 0, 18.5, -18);
    addMesh(g, new T.BoxGeometry(48, 3.5, 28), mat('#9ab078', { roughness: 0.4 }), 0, 18.7, -18);
    // Red keypad buttons
    addMesh(g, new T.CylinderGeometry(16, 16, 2.5, 18), dark, 0, 18.5, 22);
    addMesh(g, new T.BoxGeometry(10, 3, 10), red, 0, 19.2, 22);
    for (const [bx, bz] of [[0, 10], [0, 34], [-12, 22], [12, 22]]) {
      addMesh(g, new T.BoxGeometry(7, 3, 7), red, bx, 19.2, bz);
    }
    return g;
  }

  if (d.id === 's-color-79100' || d.id === 's-button-79100' || d.id === 's-led-79100') {
    addMesh(g, new T.CylinderGeometry(11, 11, 26, 18), black, 0, 0, 0);
    // Side mounting boss at y = 12
    addMesh(g, new T.BoxGeometry(14, 10, 18), dark, 0, 12, 0);
    if (d.id === 's-color-79100') {
      addMesh(g, new T.CylinderGeometry(8, 8, 3, 16), greenLens, 0, -13.5, 0);
    } else if (d.id === 's-button-79100') {
      addMesh(g, new T.CylinderGeometry(6.5, 6.5, 7, 16), red, 0, -15, 0);
    } else {
      addMesh(g, new T.SphereGeometry(6.5, 16, 12), red, 0, -13, 0);
    }
    return g;
  }

  if (d.id === 's-distance-79100') {
    addMesh(g, new T.BoxGeometry(42, 24, 20), black, 0, 0, 0);
    for (const sx of [-11, 11]) {
      addMesh(g, new T.CylinderGeometry(7, 7, 4, 16), red, sx, 0, 11, Math.PI / 2, 0, 0);
      addMesh(g, new T.CylinderGeometry(5, 5, 4.5, 16), dark, sx, 0, 11.2, Math.PI / 2, 0, 0);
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
