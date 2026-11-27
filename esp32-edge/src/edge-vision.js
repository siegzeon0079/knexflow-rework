/**
 * K'NEX Flow — Edge Vision Algorithms & Visual Servoing Controller
 * Supports:
 *   1. Fast integer RGB/RGBA color-blob centroid detection
 *   2. 3-band downward optical line centroid detection
 *   3. Generic fiducial / region bounding-box selection ({ x, y, width, height, label, confidence })
 */

import { buildMotorReport, formatBridgeTxLine, normalizeMotorInvert } from './knex-hid-packets.js';

export function rgb565ToRgba(rgb565Array, width, height) {
  const total = width * height;
  const rgba = new Uint8ClampedArray(total * 4);
  for (let i = 0; i < total; i++) {
    const p = rgb565Array[i];
    const r = ((p >> 11) & 0x1F) * 255 / 31;
    const g = ((p >> 5) & 0x3F) * 255 / 63;
    const b = (p & 0x1F) * 255 / 31;
    const o = i * 4;
    rgba[o] = r | 0;
    rgba[o + 1] = g | 0;
    rgba[o + 2] = b | 0;
    rgba[o + 3] = 255;
  }
  return rgba;
}

export function rgbaToRgb565(rgbaArray, width, height) {
  const total = width * height;
  const out = new Uint16Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r5 = (rgbaArray[o] >> 3) & 0x1F;
    const g6 = (rgbaArray[o + 1] >> 2) & 0x3F;
    const b5 = (rgbaArray[o + 2] >> 3) & 0x1F;
    out[i] = (r5 << 11) | (g6 << 5) | b5;
  }
  return out;
}

/**
 * Select the highest-priority generic fiducial/region DetectionBox and normalize coordinates.
 */
export function selectBestDetectionBox(
  boxes = [],
  { targetLabel = '', minConfidence = 0.5, frameWidth = 320, frameHeight = 240 } = {}
) {
  const labelFilter = String(targetLabel || '').trim().toLowerCase();
  const frameArea = Math.max(1, frameWidth * frameHeight);
  let best = null;
  let bestScore = -1;

  for (const box of boxes || []) {
    const confidence = Number(box.confidence ?? box.value ?? 0);
    if (!Number.isFinite(confidence) || confidence < minConfidence) continue;
    const label = String(box.label || '').trim();
    if (labelFilter && label.toLowerCase() !== labelFilter) continue;

    const area = Math.max(1, Number(box.width || 0) * Number(box.height || 0));
    const score = confidence * 1000 + area / frameArea;
    if (score > bestScore) {
      bestScore = score;
      best = {
        x: Number(box.x || 0),
        y: Number(box.y || 0),
        width: Number(box.width || 0),
        height: Number(box.height || 0),
        label,
        confidence,
      };
    }
  }

  if (!best) {
    return {
      detected: false,
      label: null,
      confidence: 0,
      cx: 0,
      cy: 0,
      cxNorm: 0,
      cyNorm: 0,
      areaRatio: 0,
      bbox: null,
      neopixelColor: [0, 0, 0],
    };
  }

  const cx = best.x + best.width / 2;
  const cy = best.y + best.height / 2;
  const areaRatio = (best.width * best.height) / frameArea;
  return {
    detected: true,
    label: best.label,
    confidence: best.confidence,
    cx,
    cy,
    cxNorm: (cx / frameWidth) * 2 - 1,
    cyNorm: (cy / frameHeight) * 2 - 1,
    areaRatio,
    bbox: {
      minX: best.x,
      minY: best.y,
      maxX: best.x + best.width,
      maxY: best.y + best.height,
    },
    neopixelColor: [255, 255, 255],
  };
}

function matchesColor(r, g, b, targetColor) {
  switch (targetColor) {
    case 'red':
      return r > 130 && r - g > 45 && r - b > 45;
    case 'green':
      return g > 110 && g - r > 35 && g - b > 35;
    case 'blue':
      return b > 120 && b - r > 40 && b - g > 30;
    case 'yellow':
      return r > 140 && g > 140 && b < 95 && Math.abs(r - g) < 55;
    case 'orange':
      return r > 155 && g > 70 && g < 165 && b < 80 && r - g > 30;
    default:
      return false;
  }
}

/**
 * Estimate gray-world white-balance gains and luma lift over a strided RGBA sample.
 */
export function calibrateAmbientWhiteBalance(
  rgba,
  width,
  height,
  { stride = 4, targetLuma = 40 } = {}
) {
  const step = Math.max(1, Math.floor(stride));
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let samples = 0;

  for (let y = 0; y < height; y += step) {
    const rowBase = y * width * 4;
    for (let x = 0; x < width; x += step) {
      const idx = rowBase + x * 4;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumB += rgba[idx + 2];
      samples++;
    }
  }

  if (samples === 0) {
    return { gainR: 1, gainG: 1, gainB: 1, meanLuma: 0 };
  }

  const meanR = sumR / samples;
  const meanG = sumG / samples;
  const meanB = sumB / samples;
  const meanGray = (meanR + meanG + meanB) / 3;
  const meanLuma = (meanR * 77 + meanG * 150 + meanB * 29) / 256;

  if (meanGray < 1) {
    return { gainR: 1, gainG: 1, gainB: 1, meanLuma: 0 };
  }

  const lumaLift =
    meanLuma > 0 && meanLuma < targetLuma
      ? Math.min(1.5, Math.max(1.0, targetLuma / Math.max(12, meanLuma)))
      : 1.0;
  const clampGain = (g) => Math.max(0.6, Math.min(1.8, Number(g.toFixed(4))));

  return {
    gainR: clampGain((meanGray / Math.max(1, meanR)) * lumaLift),
    gainG: clampGain((meanGray / Math.max(1, meanG)) * lumaLift),
    gainB: clampGain((meanGray / Math.max(1, meanB)) * lumaLift),
    meanLuma: Number(meanLuma.toFixed(2)),
  };
}

/**
 * Apply ambient white-balance RGB gains to an RGBA pixel buffer (clamped 0..255, alpha preserved).
 */
export function applyAmbientWhiteBalance(rgba, ambientTare, out = null) {
  const dst = out && out.length >= rgba.length ? out : new Uint8ClampedArray(rgba.length);
  if (!ambientTare) {
    dst.set(rgba);
    return dst;
  }
  const gainR = ambientTare.gainR ?? 1;
  const gainG = ambientTare.gainG ?? 1;
  const gainB = ambientTare.gainB ?? 1;
  for (let i = 0; i < rgba.length; i += 4) {
    dst[i] = Math.min(255, Math.max(0, Math.round(rgba[i] * gainR)));
    dst[i + 1] = Math.min(255, Math.max(0, Math.round(rgba[i + 1] * gainG)));
    dst[i + 2] = Math.min(255, Math.max(0, Math.round(rgba[i + 2] * gainB)));
    dst[i + 3] = rgba[i + 3];
  }
  return dst;
}

/**
 * Pure integer color-blob centroid detector over RGBA frames.
 */
export function detectColorBlob(
  rgba,
  width,
  height,
  { targetColor = 'red', minPixels = 24, roiYStart = 0, roiYEnd = height, ambientTare = null } = {}
) {
  const color = String(targetColor).toLowerCase();
  const y0 = Math.max(0, Math.floor(roiYStart));
  const y1 = Math.min(height, Math.ceil(roiYEnd));
  const gainR = ambientTare ? (ambientTare.gainR ?? 1) : 1;
  const gainG = ambientTare ? (ambientTare.gainG ?? 1) : 1;
  const gainB = ambientTare ? (ambientTare.gainB ?? 1) : 1;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = y0; y < y1; y++) {
    const rowBase = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowBase + x * 4;
      let r = rgba[idx];
      let g = rgba[idx + 1];
      let b = rgba[idx + 2];
      if (ambientTare) {
        r = Math.min(255, Math.max(0, Math.round(r * gainR)));
        g = Math.min(255, Math.max(0, Math.round(g * gainG)));
        b = Math.min(255, Math.max(0, Math.round(b * gainB)));
      }
      if (matchesColor(r, g, b, color)) {
        sumX += x;
        sumY += y;
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (count < minPixels) {
    return {
      detected: false,
      color,
      pixelCount: count,
      areaRatio: count / Math.max(1, width * (y1 - y0)),
      cx: 0,
      cy: 0,
      cxNorm: 0,
      cyNorm: 0,
      bbox: null,
    };
  }

  const cx = sumX / count;
  const cy = sumY / count;
  return {
    detected: true,
    color,
    pixelCount: count,
    areaRatio: count / Math.max(1, width * (y1 - y0)),
    cx,
    cy,
    cxNorm: (cx / width) * 2 - 1,
    cyNorm: (cy / height) * 2 - 1,
    bbox: { minX, minY, maxX, maxY },
  };
}

/**
 * 3-band horizontal scanline centroid detector for floor track following.
 */
export function detectLineCentroid(
  rgba,
  width,
  height,
  { darkLine = true, lumaThreshold = 90 } = {}
) {
  const bandSpecs = [
    { name: 'far', yStart: Math.floor(height * 0.55), yEnd: Math.floor(height * 0.65), weight: 0.25 },
    { name: 'mid', yStart: Math.floor(height * 0.70), yEnd: Math.floor(height * 0.80), weight: 0.35 },
    { name: 'near', yStart: Math.floor(height * 0.85), yEnd: Math.floor(height * 0.95), weight: 0.40 },
  ];

  const bands = [];
  let weightedSum = 0;
  let weightTotal = 0;

  for (const spec of bandSpecs) {
    let lumaSum = 0;
    let minLuma = 255;
    let maxLuma = 0;
    let bandPixels = 0;
    for (let y = spec.yStart; y < spec.yEnd; y++) {
      const rowBase = y * width * 4;
      for (let x = 0; x < width; x++) {
        const idx = rowBase + x * 4;
        const luma = (rgba[idx] * 77 + rgba[idx + 1] * 150 + rgba[idx + 2] * 29) >> 8;
        lumaSum += luma;
        if (luma < minLuma) minLuma = luma;
        if (luma > maxLuma) maxLuma = luma;
        bandPixels++;
      }
    }

    let sumX = 0;
    let count = 0;
    if (bandPixels > 0 && (maxLuma - minLuma) >= 25) {
      const meanLuma = lumaSum / bandPixels;
      const effThreshold = darkLine
        ? Math.min(lumaThreshold, Math.floor((meanLuma * 68) / 100))
        : Math.max(lumaThreshold, Math.ceil((meanLuma * 132) / 100));
      for (let y = spec.yStart; y < spec.yEnd; y++) {
        const rowBase = y * width * 4;
        for (let x = 0; x < width; x++) {
          const idx = rowBase + x * 4;
          const luma = (rgba[idx] * 77 + rgba[idx + 1] * 150 + rgba[idx + 2] * 29) >> 8;
          const hit = darkLine ? luma <= effThreshold : luma >= effThreshold;
          if (hit) {
            sumX += x;
            count++;
          }
        }
      }
    }

    const detected = bandPixels > 0 && count >= 6 && (count * 100) <= (bandPixels * 60);
    const cxNorm = detected ? (sumX / count / width) * 2 - 1 : 0;
    bands.push({
      name: spec.name,
      yStart: spec.yStart,
      yEnd: spec.yEnd,
      detected,
      cxNorm,
      pixelCount: count,
    });
    if (detected) {
      weightedSum += cxNorm * spec.weight;
      weightTotal += spec.weight;
    }
  }

  const detected = weightTotal > 0;
  const offsetNorm = detected ? weightedSum / weightTotal : 0;
  const farBand = bands[0];
  const nearBand = bands[2];
  const headingDelta = farBand.detected && nearBand.detected ? farBand.cxNorm - nearBand.cxNorm : 0;

  return {
    detected,
    offsetNorm,
    headingDelta,
    bands,
  };
}

function clampSpeed(v) {
  return Math.max(-100, Math.min(100, Math.round(v)));
}

/**
 * Convert a vision observation (generic bbox, color blob, or 3-band line) into differential K'NEX motor reports.
 */
export function computeVisionDriveCommand(visionResult, config = {}) {
  const {
    mode = 'blob',
    leftPort = 'A',
    rightPort = 'D',
    baseSpeed = 38,
    kpTurn = 32,
    kdTurn = 12,
    deadband = 0.08,
    stopAreaRatio = 0.18,
    searchSpinSpeed = 0,
    behavior = 'chase',
    invertMotors = null,
  } = config;

  const isTurret = mode !== 'line' && String(behavior || 'chase').toLowerCase() === 'turret';

  let leftSpeed = 0;
  let rightSpeed = 0;
  let action = 'IDLE_NO_TARGET';
  let neopixelRgb = [0, 0, 0];

  if (!visionResult || !visionResult.detected) {
    if (searchSpinSpeed > 0) {
      leftSpeed = clampSpeed(searchSpinSpeed);
      rightSpeed = clampSpeed(-searchSpinSpeed);
      action = 'SEARCH_SPIN';
    }
  } else if (!isTurret && mode !== 'line' && Number(visionResult.areaRatio || 0) >= stopAreaRatio) {
    leftSpeed = 0;
    rightSpeed = 0;
    action = 'TARGET_REACHED_HOLD';
    neopixelRgb = [255, 255, 255];
  } else {
    const rawError = mode === 'line' ? Number(visionResult.offsetNorm || 0) : Number(visionResult.cxNorm || 0);
    const error = Math.abs(rawError) < deadband ? 0 : rawError;
    const dTerm = mode === 'line' ? Number(visionResult.headingDelta || 0) * kdTurn : 0;
    const steer = error * kpTurn + dTerm;
    const effectiveBase = isTurret ? 0 : baseSpeed;
    leftSpeed = clampSpeed(effectiveBase + steer);
    rightSpeed = clampSpeed(effectiveBase - steer);
    action = isTurret
      ? (error === 0 ? 'TURRET_LOCKED' : steer > 0 ? 'TURRET_RIGHT' : 'TURRET_LEFT')
      : (error === 0 ? 'TRACK_STRAIGHT' : steer > 0 ? 'TRACK_RIGHT' : 'TRACK_LEFT');
    neopixelRgb = [255, 255, 255];
  }

  const inv = invertMotors ? normalizeMotorInvert(invertMotors) : null;
  if (inv) {
    if (inv[leftPort] && leftSpeed !== 0) leftSpeed = -leftSpeed;
    if (inv[rightPort] && rightSpeed !== 0) rightSpeed = -rightSpeed;
  }
  if (leftSpeed === 0) leftSpeed = 0;
  if (rightSpeed === 0) rightSpeed = 0;

  const motors = { A: 0, B: 0, C: 0, D: 0 };
  motors[leftPort] = leftSpeed;
  motors[rightPort] = rightSpeed;
  const hidReport = buildMotorReport(motors);

  return {
    leftSpeed,
    rightSpeed,
    action,
    neopixelRgb,
    motors,
    hidReport,
    txLine: formatBridgeTxLine(hidReport),
  };
}

/**
 * Render deterministic synthetic scenes (target marker or floor track) for offline workbench & unit tests.
 */
export function renderSyntheticScene(
  rgba,
  width,
  height,
  {
    sceneType = 'target',
    targetColor = 'red',
    targetXNorm = 0,
    targetYNorm = 0,
    radiusPx = 22,
    lineOffsetNorm = 0,
    lineCurve = 0,
  } = {}
) {
  // Subtle WIS deep-navy studio floor background
  for (let y = 0; y < height; y++) {
    const rGrad = 18 + ((y * 18) / Math.max(1, height)) | 0;
    const gGrad = 24 + ((y * 18) / Math.max(1, height)) | 0;
    const bGrad = 31 + ((y * 18) / Math.max(1, height)) | 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = rGrad;
      rgba[i + 1] = gGrad;
      rgba[i + 2] = bGrad;
      rgba[i + 3] = 255;
    }
  }

  if (sceneType === 'line') {
    // Bright mat with dark tape line across lower 55% of frame
    const matY = Math.floor(height * 0.45);
    for (let y = matY; y < height; y++) {
      const t = (y - matY) / Math.max(1, height - matY);
      const centerNorm = lineOffsetNorm + (1 - t) * lineCurve;
      const lineCx = ((centerNorm + 1) * 0.5) * width;
      const halfWidth = Math.max(4, Math.round(width * 0.04));
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const onTape = Math.abs(x - lineCx) <= halfWidth;
        const v = onTape ? 22 : 228;
        rgba[i] = v;
        rgba[i + 1] = v;
        rgba[i + 2] = onTape ? 28 : 224;
      }
    }
    return [];
  }

  const palette = {
    red: [228, 30, 38],     // Amikoób Crimson
    green: [22, 184, 98],   // Lì Tā Zhǔ Yì Emerald
    blue: [10, 108, 236],   // Rêveurs Sapphire
    yellow: [247, 198, 49], // Isibindi Gold
    orange: [244, 128, 28],
  };
  const [cr, cg, cb] = palette[targetColor] || palette.red;
  const cx = Math.round(((targetXNorm + 1) * 0.5) * width);
  const cy = Math.round(((targetYNorm + 1) * 0.5) * height);
  const r2 = radiusPx * radiusPx;

  const y0 = Math.max(0, cy - radiusPx);
  const y1 = Math.min(height - 1, cy + radiusPx);
  const x0 = Math.max(0, cx - radiusPx);
  const x1 = Math.min(width - 1, cx + radiusPx);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        const i = (y * width + x) * 4;
        rgba[i] = cr;
        rgba[i + 1] = cg;
        rgba[i + 2] = cb;
      }
    }
  }

  return [
    {
      x: x0,
      y: y0,
      width: Math.max(1, x1 - x0 + 1),
      height: Math.max(1, y1 - y0 + 1),
      label: targetColor,
      confidence: 0.94,
    },
  ];
}
