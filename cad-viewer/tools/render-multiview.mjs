import fs from 'node:fs';
import path from 'node:path';
import { lineTracker79100Model } from '../src/line-tracker-79100.js';
import { stryder6Model } from '../src/stryder-6-79100.js';
import { biped79100Model } from '../src/biped-79100.js';
import { parseModel, exportModel, definition, V, Q } from '../vendor/knex-studio/engine.js';

const VIEWS = [
  { name: 'Top (X→, Z↓)', project: ([x, _y, z]) => [x, z] },
  { name: 'Side (X→, Y↑)', project: ([x, y, _z]) => [x, -y] },
  { name: 'Front (Z→, Y↑)', project: ([_x, y, z]) => [z, -y] },
  {
    name: 'Isometric',
    project: ([x, y, z]) => [
      (x - z) * 0.7071,
      (x + z) * 0.4082 - y * 0.8165,
    ],
  },
];

function partColor(part) {
  const t = part.type;
  if (t.includes('yellow')) return '#eab308';
  if (t.includes('red') || t === 's-button-79100') return '#ef4444';
  if (t.includes('blue')) return '#2563eb';
  if (t.includes('orange')) return '#f97316';
  if (t.includes('white')) return '#e2e8f0';
  if (t.includes('silver') || t.includes('gray')) return '#94a3b8';
  if (t === 't-racing50') return '#1e293b';
  if (t === 'p-control-box-79100') return '#111827';
  if (t === 'm-robotics-79100') return '#0f766e';
  if (t.startsWith('s-')) return '#7c3aed';
  if (t === 'w-skid-dish') return '#38bdf8';
  return '#64748b';
}

function rodEndpoints(part) {
  const half = definition(part).length / 2;
  const q = Q(part.quat);
  const c = V(part.pos);
  return [
    V([-half, 0, 0]).applyQuaternion(q).add(c).toArray(),
    V([half, 0, 0]).applyQuaternion(q).add(c).toArray(),
  ];
}

export function renderMultiviewSvg(model) {
  const panelW = 460;
  const panelH = 380;
  const pad = 28;
  const svgW = panelW * 2;
  const svgH = panelH * 2;

  const panels = VIEWS.map((view, idx) => {
    const ox = (idx % 2) * panelW;
    const oy = Math.floor(idx / 2) * panelH;

    const pts = [];
    for (const p of model.parts) {
      const d = definition(p);
      if (d.group === 'rods') {
        for (const ep of rodEndpoints(p)) pts.push(view.project(ep));
      } else {
        pts.push(view.project(p.pos));
      }
    }

    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [u, v] of pts) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const spanU = Math.max(40, maxU - minU + 80);
    const spanV = Math.max(40, maxV - minV + 80);
    const scale = Math.min((panelW - pad * 2) / spanU, (panelH - pad * 2 - 20) / spanV);
    const cx = ox + panelW / 2 - ((minU + maxU) / 2) * scale;
    const cy = oy + panelH / 2 + 10 - ((minV + maxV) / 2) * scale;
    const mapPt = (pt) => {
      const [u, v] = view.project(pt);
      return [cx + u * scale, cy + v * scale];
    };

    const shapes = [];
    // Ground line for Side & Front views
    if (view.name.startsWith('Side') || view.name.startsWith('Front')) {
      const [, gy] = mapPt([0, 12, 0]);
      shapes.push(`<line x1="${ox + 10}" y1="${gy.toFixed(1)}" x2="${ox + panelW - 10}" y2="${gy.toFixed(1)}" stroke="#22c55e" stroke-dasharray="4 4" stroke-width="1"/>`);
    }

    for (const p of model.parts) {
      const d = definition(p);
      const col = partColor(p);
      if (d.group === 'rods') {
        const [a, b] = rodEndpoints(p).map(mapPt);
        shapes.push(`<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${col}" stroke-width="${Math.max(2.5, 6 * scale).toFixed(1)}" stroke-linecap="round"/>`);
      } else if (d.tire) {
        const [px, py] = mapPt(p.pos);
        const r = Math.max(4, (d.outerRadius || 30) * scale);
        if (view.name.startsWith('Side')) {
          shapes.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${Math.max(3, 8 * scale).toFixed(1)}"/>`);
        } else {
          shapes.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(r * 0.55).toFixed(1)}" fill="${col}" fill-opacity="0.7" stroke="#0f172a" stroke-width="1"/>`);
        }
      } else if (p.type === 'p-control-box-79100' || p.type === 'm-robotics-79100') {
        const [px, py] = mapPt(p.pos);
        const r = p.type === 'p-control-box-79100' ? Math.max(8, 22 * scale) : Math.max(6, 14 * scale);
        shapes.push(`<rect x="${(px - r).toFixed(1)}" y="${(py - r * 0.7).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 1.4).toFixed(1)}" rx="3" fill="${col}" fill-opacity="0.85" stroke="#f8fafc" stroke-width="1"/>`);
      } else {
        const [px, py] = mapPt(p.pos);
        const r = p.type.startsWith('s-') || p.type === 'w-skid-dish' ? Math.max(4, 9 * scale) : Math.max(2.5, 5 * scale);
        shapes.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" stroke="#334155" stroke-width="0.8"/>`);
      }
    }

    return `<g>
  <rect x="${ox + 4}" y="${oy + 4}" width="${panelW - 8}" height="${panelH - 8}" rx="8" fill="#0f172a" stroke="#334155"/>
  <text x="${ox + 16}" y="${oy + 24}" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="bold">${view.name}</text>
  ${shapes.join('\n  ')}
</g>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="background:#020617">
${panels.join('\n')}
</svg>`;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('render-multiview.mjs')) {
  const arg = process.argv[2];
  if (arg === '--all') {
    const models = [
      ['line-tracker-79100-multiview.svg', lineTracker79100Model()],
      ['stryder-6-79100-multiview.svg', stryder6Model()],
      ['biped-79100-multiview.svg', biped79100Model()],
    ];
    for (const [filename, rawModel] of models) {
      const parsed = parseModel(exportModel(rawModel));
      const outPath = path.resolve('cad-viewer/snapshots', filename);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, renderMultiviewSvg(parsed), 'utf8');
      console.log(`Wrote ${outPath} (${parsed.parts.length} parts)`);
    }
  } else {
    const inputPath = arg;
    const model = inputPath
      ? parseModel(fs.readFileSync(inputPath, 'utf8'))
      : parseModel(exportModel(lineTracker79100Model()));
    const outPath = process.argv[3] || path.resolve('cad-viewer/snapshots/line-tracker-79100-multiview.svg');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, renderMultiviewSvg(model), 'utf8');
    console.log(`Wrote ${outPath} (${model.parts.length} parts)`);
  }
}
