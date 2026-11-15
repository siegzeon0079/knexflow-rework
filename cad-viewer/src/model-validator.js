import { V, Q, definition, ports, borePorts, component } from '../vendor/knex-studio/engine.js';

function pointToSegmentDistance(p, a, b) {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  if (lenSq < 1e-9) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / lenSq));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

function rodEndpoints(rod) {
  const d = definition(rod);
  const half = d.length / 2;
  const q = Q(rod.quat);
  const c = V(rod.pos);
  return [
    V([-half, 0, 0]).applyQuaternion(q).add(c),
    V([half, 0, 0]).applyQuaternion(q).add(c),
  ];
}

/**
 * Verifies that every link in a knex-studio model is geometrically coincident
 * in world space (catching links that pass schema validation while floating).
 */
export function checkLinkCoincidence(model, toleranceMm = 1.5) {
  const byId = new Map(model.parts.map((p) => [p.id, p]));
  const issues = [];

  for (const l of model.links) {
    const a = byId.get(l.a);
    const b = byId.get(l.b);
    if (!a || !b) continue;
    const da = definition(a);
    const db = definition(b);

    if (l.mode === 'end') {
      const pa = ports(a).find((x) => x.key === l.ap);
      const pb = ports(b).find((x) => x.key === l.bp);
      if (!pa || !pb) continue;
      const dist = V(pa.pos).distanceTo(V(pb.pos));
      if (dist > toleranceMm) {
        issues.push({ link: l, distance: dist, message: `end link ${a.id}.${l.ap} <-> ${b.id}.${l.bp} off by ${dist.toFixed(2)}mm` });
      }
    } else if (l.mode === 'through') {
      const rod = da.group === 'rods' ? a : b;
      const other = da.group === 'rods' ? b : a;
      const otherKey = da.group === 'rods' ? l.bp : l.ap;
      const bore = borePorts(other).find((x) => x.key === otherKey);
      if (!bore) continue;
      const [r0, r1] = rodEndpoints(rod);
      const dist = pointToSegmentDistance(V(bore.pos), r0, r1);
      if (dist > toleranceMm) {
        issues.push({ link: l, distance: dist, message: `through link ${rod.id} <-> ${other.id}.${otherKey} off shaft by ${dist.toFixed(2)}mm` });
      }
    } else if (l.mode === 'side') {
      const rod = da.group === 'rods' ? a : b;
      const conn = da.group === 'rods' ? b : a;
      const [r0, r1] = rodEndpoints(rod);
      const dist = pointToSegmentDistance(V(conn.pos), r0, r1);
      // Side snap places connector center ~12.5-15.5mm from rod centerline
      if (dist > 16 + toleranceMm) {
        issues.push({ link: l, distance: dist, message: `side link ${rod.id} <-> ${conn.id} too far from shaft (${dist.toFixed(2)}mm)` });
      }
    } else if (l.mode === 'tire' || l.mode === 'keyed') {
      const dist = V(a.pos).distanceTo(V(b.pos));
      // h-narrow50-gray seats t-racing50 at a 5mm axial offset from hub center
      const maxDist = l.mode === 'tire' ? 5.5 + toleranceMm : 12;
      if (dist > maxDist) {
        issues.push({ link: l, distance: dist, message: `${l.mode} link ${a.id} <-> ${b.id} separated by ${dist.toFixed(2)}mm` });
      }
    }
  }

  return issues;
}

/**
 * Checks tire-vs-rail clearance, ground clearance, and +/-Z drivetrain symmetry.
 */
export function checkModelClearanceAndGround(model, groundY) {
  const issues = [];
  if (model.parts.length > 0) {
    const comp = component(model, model.parts[0].id);
    if (comp.size !== model.parts.length) {
      const disconnected = model.parts.filter((p) => !comp.has(p.id)).map((p) => `${p.id}(${p.type})`);
      issues.push(`Disconnected parts (${disconnected.length}): ${disconnected.slice(0, 6).join(', ')}`);
    }
  }
  const rods = model.parts.filter((p) => definition(p).group === 'rods');
  const linkedTo = new Map();
  for (const l of model.links) {
    if (!linkedTo.has(l.a)) linkedTo.set(l.a, new Set());
    if (!linkedTo.has(l.b)) linkedTo.set(l.b, new Set());
    linkedTo.get(l.a).add(l.b);
    linkedTo.get(l.b).add(l.a);
  }

  // 1. Tires must touch groundY and clear all chassis rods
  const tires = model.parts.filter((p) => definition(p).tire);
  for (const tire of tires) {
    const td = definition(tire);
    const radius = td.outerRadius || 30;
    const halfW = (td.width || 14) / 2;
    const bottomY = tire.pos[1] - radius;
    if (Math.abs(bottomY - groundY) > 1.0) {
      issues.push(`Tire ${tire.id} bottom Y=${bottomY.toFixed(2)} does not match groundY=${groundY}`);
    }
    for (const rod of rods) {
      if (linkedTo.get(tire.id)?.has(rod.id)) continue;
      // Ignore the axle rod passing through this tire's parent hub
      const hubIds = [...(linkedTo.get(tire.id) || [])];
      if (hubIds.some((hid) => linkedTo.get(hid)?.has(rod.id))) continue;
      // Ignore the axle passing through the hub/tire
      const [r0, r1] = rodEndpoints(rod);
      const radialDist = pointToSegmentDistance(V(tire.pos), r0, r1);
      // Quick Z-band check for lateral clearance vs side rails
      const minRodZ = Math.min(r0.z, r1.z);
      const maxRodZ = Math.max(r0.z, r1.z);
      const zOverlap = tire.pos[2] + halfW > minRodZ - 3.2 && tire.pos[2] - halfW < maxRodZ + 3.2;
      if (zOverlap && radialDist < radius + 3.2) {
        issues.push(`Tire ${tire.id} clips rod ${rod.id} (radialDist=${radialDist.toFixed(2)}mm)`);
      }
    }
  }

  // 2. Non-tire parts must not sink below groundY
  for (const p of model.parts) {
    const d = definition(p);
    if (d.tire) continue;
    if (p.pos[1] < groundY + 4) {
      issues.push(`Part ${p.id} (${p.type}) is too close to / below groundY (Y=${p.pos[1].toFixed(2)})`);
    }
  }

  // 3. Left/Right (+/-Z) symmetry for paired drivetrain parts when present
  for (const type of ['m-robotics-79100', 'h-narrow50-gray', 't-racing50', 'r-orange-fluted']) {
    const ps = model.parts.filter((p) => p.type === type);
    if (ps.length === 0) continue;
    if (ps.length % 2 !== 0) {
      issues.push(`Expected even count of symmetric type ${type}, found ${ps.length}`);
      continue;
    }
    if (ps.length === 2) {
      const [a, b] = ps;
      if (Math.abs(a.pos[0] - b.pos[0]) > 0.5 || Math.abs(a.pos[1] - b.pos[1]) > 0.5 || Math.abs(a.pos[2] + b.pos[2]) > 0.5) {
        issues.push(`Asymmetric ${type} pair: ${JSON.stringify(a.pos)} vs ${JSON.stringify(b.pos)}`);
      }
    }
  }

  return issues;
}

/**
 * Closed-world piece budgets for K'NEX Education Robotics Building System (Set 79484 / 79100).
 */
export const SET_79100_INVENTORY_BUDGET = [
  { key: 'control-box', label: 'Robotics Control Box', partNumber: '791001', types: ['p-control-box-79100'], max: 1 },
  { key: 'motors', label: 'Robotics Control Motor', partNumber: '92845', types: ['m-robotics-79100'], max: 4 },
  { key: 'distance-sensor', label: 'Ultrasonic Distance Sensor', partNumber: '791004', types: ['s-distance-79100'], max: 1 },
  { key: 'color-sensor', label: 'Color/Light Sensor', partNumber: '791002', types: ['s-color-79100'], max: 1 },
  { key: 'button-sensor', label: 'Push Button Sensor', partNumber: '791003', types: ['s-button-79100'], max: 1 },
  { key: 'led-module', label: 'Tri-Color LED Module', partNumber: '791005', types: ['s-led-79100'], max: 2 },
  { key: 'micro-rod-16', label: '16mm Black Micro-Rod', partNumber: '90960', types: ['r-90960', 'r-rigid-black', 'r-green'], max: 128 },
  { key: 'rod-86-dgray', label: '86mm Dark Gray Rod', partNumber: '909532D', types: ['r-909532d'], max: 35 },
  { key: 'rod-190-black', label: '190mm Black Rod', partNumber: '90955', types: ['r-gray', 'r-91955'], max: 1 },
  { key: 'axle-86-orange', label: '86mm Orange Fluted Axle', partNumber: '91282D', types: ['r-orange-fluted'], max: 4 },
  { key: 'gear-82t', label: 'Large 82T Gear (Red/Black)', partNumber: '90985', types: ['g-red82', 'g-black82', 'g-yellow82'], max: 6 },
  { key: 'gear-14t-blue', label: 'Blue 14T Gear', partNumber: '91317', types: ['g-blue14', 'g-dark-blue14'], max: 2 },
  { key: 'skid-dish', label: 'Parabolic Skid Dish', partNumber: '21841', types: ['w-skid-dish'], max: 2 },
  { key: 'racing-tire', label: '60mm Racing Tire', partNumber: '91160', types: ['t-racing50'], max: 4 },
  { key: 'narrow-hub', label: 'Narrow 50mm Wheel Hub', partNumber: '91254', types: ['h-narrow50-gray'], max: 4 },
];

const ROBOTICS_ROD_SPECS = {
  'r-90960': { lengthMm: 16, spanMm: 37.5, color: 'black', canonicalType: 'r-90960' },
  'r-rigid-black': { lengthMm: 16, spanMm: 37.5, color: 'black', canonicalType: 'r-90960' },
  'r-green': { lengthMm: 16, spanMm: 37.5, color: 'green', canonicalType: 'r-90960' },
  'r-white': { lengthMm: 32, spanMm: 37.5 * Math.SQRT2, color: 'white', canonicalType: 'r-white' },
  'r-blue': { lengthMm: 54, spanMm: 75.0, color: 'blue', canonicalType: 'r-blue' },
  'r-909532d': { lengthMm: 86, spanMm: 37.5 * Math.SQRT2 ** 3, color: 'dark-gray', canonicalType: 'r-909532d' },
  'r-yellow': { lengthMm: 86, spanMm: 37.5 * Math.SQRT2 ** 3, color: 'yellow', canonicalType: 'r-909532d' },
  'r-orange-fluted': { lengthMm: 86, spanMm: 37.5 * Math.SQRT2 ** 3, color: 'orange', canonicalType: 'r-orange-fluted' },
  'r-red': { lengthMm: 128, spanMm: 150.0, color: 'red', canonicalType: 'r-red' },
};

/**
 * Resolves rod length & canonical robotics part type (ensuring black rods in Set 79100
 * are treated as 16mm micro-rods and dark-gray rods as 86mm yellow-length equivalents).
 */
export function resolveRoboticsRodSpec(partType) {
  return ROBOTICS_ROD_SPECS[partType] || null;
}

/**
 * Validates a model against the closed-world piece inventory of Set 79484 / 79100.
 */
export function validateSet79100Inventory(model) {
  const counts = new Map();
  for (const p of model?.parts || []) {
    counts.set(p.type, (counts.get(p.type) || 0) + 1);
  }

  const issues = [];
  const summary = [];

  for (const entry of SET_79100_INVENTORY_BUDGET) {
    let used = 0;
    for (const t of entry.types) {
      used += counts.get(t) || 0;
    }
    const exceeded = used > entry.max;
    if (exceeded) {
      issues.push(
        `Set 79100 budget exceeded for ${entry.label} (${entry.partNumber}): used ${used}, max ${entry.max}`
      );
    }
    summary.push({
      key: entry.key,
      label: entry.label,
      partNumber: entry.partNumber,
      used,
      max: entry.max,
      remaining: Math.max(0, entry.max - used),
      exceeded,
    });
  }

  // Flag non-79100 legacy motors (e.g. classic 12V/spring/battery motors) if mixed in
  const forbiddenMotors = (model?.parts || []).filter(
    (p) => definition(p)?.motor && p.type !== 'm-robotics-79100'
  );
  if (forbiddenMotors.length > 0) {
    issues.push(
      `Unsupported non-79100 motor(s) in robotics inventory: ${forbiddenMotors.map((m) => m.type).join(', ')}`
    );
  }

  return {
    valid: issues.length === 0,
    issues,
    summary,
    totalParts: (model?.parts || []).length,
  };
}
