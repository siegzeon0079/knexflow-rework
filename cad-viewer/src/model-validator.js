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
