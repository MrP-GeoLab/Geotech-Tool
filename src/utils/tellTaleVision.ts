export interface Point2D {
  x: number;
  y: number;
}

export interface TellTaleQuadCorners {
  topLeft: Point2D;
  topRight: Point2D;
  bottomRight: Point2D;
  bottomLeft: Point2D;
}

export type TellTaleSide = 'top' | 'bottom' | 'left' | 'right';

export interface TellTaleTickDetection {
  mmValue: number;
  positionPx: Point2D;
  tEdge: number; // 0..1 along edge
  contrast: number;
  interpolated: boolean;
}

export interface TellTaleEdgeScanResult {
  side: TellTaleSide;
  readingMm: number;
  localPxPerMm: number;
  ticksDetected: number;
  expectedTicks: number;
  zeroPixel: Point2D;
  redPixel: Point2D;
  redBorderPixel: Point2D;
  edgeStart: Point2D;
  edgeEnd: Point2D;
  confidence: number; // 0..1
  ticks: TellTaleTickDetection[];
}

export interface TellTaleScanAnalysis {
  ok: boolean;
  error?: string;
  imageWidth: number;
  imageHeight: number;
  corners: TellTaleQuadCorners;
  edges: Record<TellTaleSide, TellTaleEdgeScanResult>;
  meanHorizontalMm: number;
  meanVerticalMm: number;
  rotationSkewMm: number;
  verticalSkewMm: number;
  plateAngleDeg: number;
  localPxPerMmAvg: number;
  overallConfidence: number;
}

export interface TellTaleScanOptions {
  horizontalHalfSpanMm?: number; // default 25
  verticalHalfSpanMm?: number; // default 10
  tickSpacingMm?: number; // default 1.0
  manualCorners?: TellTaleQuadCorners;
}

function roundTo(val: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * f) / f;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Bilinear sample of RGB + derived metrics from full-res RGBA buffer */
function sampleRgbBilinear(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number
): [number, number, number] {
  const cx = clamp(x, 0, w - 1.001);
  const cy = clamp(y, 0, h - 1.001);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const r = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
  const g =
    rgba[i00 + 1] * w00 +
    rgba[i10 + 1] * w10 +
    rgba[i01 + 1] * w01 +
    rgba[i11 + 1] * w11;
  const b =
    rgba[i00 + 2] * w00 +
    rgba[i10 + 2] * w10 +
    rgba[i01 + 2] * w01 +
    rgba[i11 + 2] * w11;
  return [r, g, b];
}

function computeRedScoreRgb(r: number, g: number, b: number): number {
  const rg = r - g;
  const rb = r - b;
  if (rg <= 16 || rb <= 24) return 0;
  // Normalize slightly by brightness so dark shadows don't trigger as easily
  return rg + 0.45 * rb;
}

function computeLuminanceRgb(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Solve 8x8 linear system (Gaussian elimination with partial pivoting) for 2D projective homography */
function computeHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D]
): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const n = 8;
  const M = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const av = Math.abs(M[r][col]);
      if (av > maxVal) {
        maxVal = av;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return [
    M[0][n],
    M[1][n],
    M[2][n],
    M[3][n],
    M[4][n],
    M[5][n],
    M[6][n],
    M[7][n],
    1,
  ];
}

function applyHomography(H: number[], p: Point2D): Point2D {
  const denom = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(denom) < 1e-9) return { x: p.x, y: p.y };
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / denom,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / denom,
  };
}

interface Line2D {
  // Normalized line ax + by + c = 0 with a^2 + b^2 = 1
  a: number;
  b: number;
  c: number;
}

function lineFromPoints(p1: Point2D, p2: Point2D): Line2D | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const a = -dy / len;
  const b = dx / len;
  const c = -(a * p1.x + b * p1.y);
  return { a, b, c };
}

function intersectLines(l1: Line2D, l2: Line2D): Point2D | null {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-8) return null;
  return {
    x: (l1.b * l2.c - l2.b * l1.c) / det,
    y: (l2.a * l1.c - l1.a * l2.c) / det,
  };
}

function fitWeightedLine(pts: Array<{ x: number; y: number; w: number }>): Line2D | null {
  if (pts.length < 2) return null;
  let wSum = 0;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    wSum += p.w;
    mx += p.x * p.w;
    my += p.y * p.w;
  }
  if (wSum <= 0) return null;
  mx /= wSum;
  my /= wSum;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += p.w * dx * dx;
    syy += p.w * dy * dy;
    sxy += p.w * dx * dy;
  }

  // Normal direction = eigenvector of smallest eigenvalue of covariance matrix
  const trace = sxx + syy;
  const disc = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy));
  const lambdaMin = 0.5 * (trace - disc);
  let nx = sxy;
  let ny = lambdaMin - sxx;
  if (Math.hypot(nx, ny) < 1e-9) {
    nx = lambdaMin - syy;
    ny = sxy;
  }
  const nLen = Math.hypot(nx, ny);
  if (nLen < 1e-9) return null;
  nx /= nLen;
  ny /= nLen;
  return { a: nx, b: ny, c: -(nx * mx + ny * my) };
}

function fitRansacLine(
  pts: Array<{ x: number; y: number; w: number }>,
  inlierDistPx: number
): Line2D | null {
  if (pts.length < 2) return null;
  if (pts.length <= 4) return fitWeightedLine(pts);

  let bestScore = -1;
  let bestInliers: Array<{ x: number; y: number; w: number }> = [];

  // Deterministic pair sampling for repeatable results
  const step = Math.max(1, Math.floor(pts.length / 18));
  for (let i = 0; i < pts.length; i += step) {
    for (let j = i + Math.max(1, Math.floor(pts.length / 6)); j < pts.length; j += step) {
      const candidate = lineFromPoints(pts[i], pts[j]);
      if (!candidate) continue;
      let score = 0;
      const inliers: Array<{ x: number; y: number; w: number }> = [];
      for (const p of pts) {
        const d = Math.abs(candidate.a * p.x + candidate.b * p.y + candidate.c);
        if (d <= inlierDistPx) {
          score += p.w * (1 - 0.35 * (d / Math.max(inlierDistPx, 0.5)));
          inliers.push(p);
        }
      }
      if (score > bestScore && inliers.length >= 2) {
        bestScore = score;
        bestInliers = inliers;
      }
    }
  }

  if (bestInliers.length < 2) return fitWeightedLine(pts);
  const refined = fitWeightedLine(bestInliers);
  if (!refined) return fitWeightedLine(pts);

  // One IRLS pass using tightened inliers
  const tightDist = Math.max(1.0, inlierDistPx * 0.75);
  const finalInliers = pts.filter(
    (p) => Math.abs(refined.a * p.x + refined.b * p.y + refined.c) <= tightDist
  );
  return fitWeightedLine(finalInliers.length >= 3 ? finalInliers : bestInliers);
}

/** Downscale RGBA buffer using area-ish bilinear sampling */
function downscaleRgba(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  maxDim: number
): { rgba: Uint8ClampedArray; w: number; h: number; scale: number } {
  const curMax = Math.max(w, h);
  if (curMax <= maxDim) {
    return { rgba, w, h, scale: 1 };
  }
  const scale = maxDim / curMax;
  const dw = Math.max(16, Math.round(w * scale));
  const dh = Math.max(16, Math.round(h * scale));
  const out = new Uint8ClampedArray(dw * dh * 4);
  const invScale = 1 / scale;

  for (let dy = 0; dy < dh; dy++) {
    const sy = Math.min(h - 1, Math.floor((dy + 0.5) * invScale));
    for (let dx = 0; dx < dw; dx++) {
      const sx = Math.min(w - 1, Math.floor((dx + 0.5) * invScale));
      const si = (sy * w + sx) * 4;
      const di = (dy * dw + dx) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = 255;
    }
  }
  return { rgba: out, w: dw, h: dh, scale: dw / w };
}

/** Find coarse quad corners of the calibrated grid on the downscaled working image */
function detectCoarseGridCorners(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  horizHalfMm: number,
  vertHalfMm: number
): TellTaleQuadCorners | null {
  const { rgba, w, h, scale } = downscaleRgba(srcRgba, srcW, srcH, 920);
  const nPx = w * h;

  const lum = new Float32Array(nPx);
  const whiteMask = new Uint8Array(nPx);
  const redRaw = new Float32Array(nPx);

  for (let i = 0; i < nPx; i++) {
    const off = i * 4;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = l;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const sat = maxC - minC;
    if (l > 118 && sat < Math.max(40, l * 0.24)) {
      whiteMask[i] = 1;
    }
    redRaw[i] = computeRedScoreRgb(r, g, b);
  }

  // Local white background map (block grid 24px smoothed)
  const blockSize = 24;
  const bw = Math.ceil(w / blockSize);
  const bh = Math.ceil(h / blockSize);
  const blockWhite = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let sum = 0;
      let cnt = 0;
      const y0 = by * blockSize;
      const x0 = bx * blockSize;
      const y1 = Math.min(h, y0 + blockSize);
      const x1 = Math.min(w, x0 + blockSize);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = y * w + x;
          if (whiteMask[idx]) {
            sum += lum[idx];
            cnt++;
          }
        }
      }
      blockWhite[by * bw + bx] = cnt > 0 ? sum / cnt : 0;
    }
  }

  // Fill empty blocks via nearest neighbor passes
  for (let pass = 0; pass < 4; pass++) {
    const copy = new Float32Array(blockWhite);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        if (copy[by * bw + bx] > 0) continue;
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ny = by + dy;
            const nx = bx + dx;
            if (ny >= 0 && ny < bh && nx >= 0 && nx < bw) {
              const v = copy[ny * bw + nx];
              if (v > 0) {
                sum += v;
                cnt++;
              }
            }
          }
        }
        if (cnt > 0) blockWhite[by * bw + bx] = sum / cnt;
      }
    }
  }

  // A pixel belongs to the interior of the white gauge plate if opposite sides across it
  // (horizontal or vertical within +/- 5 px) contain bright neutral white plate pixels.
  // This cleanly rejects brick edges around washers and outer frame borders!
  const plateInterior = new Uint8Array(nPx);
  const bOffMax = Math.max(4, Math.round(5 * (w / 920)));
  for (let y = bOffMax; y < h - bOffMax; y++) {
    for (let x = bOffMax; x < w - bOffMax; x++) {
      const idx = y * w + x;
      if (whiteMask[idx]) {
        plateInterior[idx] = 1;
        continue;
      }
      let hLeft = false;
      let hRight = false;
      let vTop = false;
      let vBot = false;
      for (let d = 2; d <= bOffMax; d++) {
        if (whiteMask[idx - d]) hLeft = true;
        if (whiteMask[idx + d]) hRight = true;
        if (whiteMask[(y - d) * w + x]) vTop = true;
        if (whiteMask[(y + d) * w + x]) vBot = true;
      }
      if ((hLeft && hRight) || (vTop && vBot)) {
        plateInterior[idx] = 1;
      }
    }
  }

  // Extract masked red crosshair points and dark grid points inside plateInterior
  const redPoints: Array<{ x: number; y: number; s: number }> = [];
  const darkScore = new Float32Array(nPx);

  for (let y = 0; y < h; y++) {
    const by = Math.min(bh - 1, Math.floor(y / blockSize));
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!plateInterior[idx]) continue;
      const bx = Math.min(bw - 1, Math.floor(x / blockSize));
      const bgW = blockWhite[by * bw + bx] || 200;
      const rs = redRaw[idx];
      if (rs > 26 && !whiteMask[idx]) {
        redPoints.push({ x, y, s: rs });
      }
      const dark = Math.max(0, bgW - lum[idx]);
      if (dark > 24 && rs < 24) {
        darkScore[idx] = dark;
      }
    }
  }

  if (redPoints.length < 18) return null;

  // Sweep angles -45..+45 deg to find orthogonal red crosshair angle & intersection
  const diag = Math.ceil(Math.hypot(w, h));
  const halfDiag = Math.ceil(diag / 2) + 10;
  const histLen = halfDiag * 2;
  const cxImg = w / 2;
  const cyImg = h / 2;

  const evalAngle = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const histU = new Float32Array(histLen);
    const histV = new Float32Array(histLen);

    for (const p of redPoints) {
      const dx = p.x - cxImg;
      const dy = p.y - cyImg;
      const u = Math.round(dx * c + dy * s) + halfDiag;
      const v = Math.round(-dx * s + dy * c) + halfDiag;
      if (u >= 0 && u < histLen) histU[u] += p.s;
      if (v >= 0 && v < histLen) histV[v] += p.s;
    }

    let bestUIdx = 0;
    let bestUSum = 0;
    for (let i = 1; i < histLen - 1; i++) {
      const val = histU[i - 1] + histU[i] + histU[i + 1];
      if (val > bestUSum) {
        bestUSum = val;
        bestUIdx = i;
      }
    }

    let bestVIdx = 0;
    let bestVSum = 0;
    for (let i = 1; i < histLen - 1; i++) {
      const val = histV[i - 1] + histV[i] + histV[i + 1];
      if (val > bestVSum) {
        bestVSum = val;
        bestVIdx = i;
      }
    }

    return {
      score: bestUSum + bestVSum,
      uCenter: bestUIdx - halfDiag,
      vCenter: bestVIdx - halfDiag,
    };
  };

  let bestDeg = 0;
  let bestRes = evalAngle(0);
  for (let deg = -45; deg <= 45; deg += 0.5) {
    const res = evalAngle(deg);
    if (res.score > bestRes.score) {
      bestRes = res;
      bestDeg = deg;
    }
  }

  for (let deg = bestDeg - 1.2; deg <= bestDeg + 1.2; deg += 0.08) {
    const res = evalAngle(deg);
    if (res.score > bestRes.score) {
      bestRes = res;
      bestDeg = deg;
    }
  }

  let rad = (bestDeg * Math.PI) / 180;
  let ux = Math.cos(rad);
  let uy = Math.sin(rad);
  let vx = -Math.sin(rad);
  let vy = Math.cos(rad);

  const crossX = cxImg + bestRes.uCenter * ux + bestRes.vCenter * vx;
  const crossY = cyImg + bestRes.uCenter * uy + bestRes.vCenter * vy;

  // Determine which axis is the wider horizontal (-25..+25) axis vs vertical (+10..-10) axis
  // by measuring extent of red crosshair & white interior around crossX, crossY
  const traceRedSpan = (axX: number, axY: number): number => {
    let minD = 0;
    let maxD = 0;
    for (const p of redPoints) {
      const dx = p.x - crossX;
      const dy = p.y - crossY;
      const along = dx * axX + dy * axY;
      const perp = Math.abs(-dx * axY + dy * axX);
      if (perp <= 4) {
        if (along < minD) minD = along;
        if (along > maxD) maxD = along;
      }
    }
    return maxD - minD;
  };

  const spanAlongU = traceRedSpan(ux, uy);
  const spanAlongV = traceRedSpan(vx, vy);
  // Note: the vertical red line runs top-to-bottom (~height), horizontal red line runs left-to-right (~width)
  // Wait: if spanAlongU > spanAlongV * 1.15, then U is horizontal width; otherwise swap axes
  if (spanAlongV > spanAlongU * 1.15) {
    rad += Math.PI / 2;
    ux = Math.cos(rad);
    uy = Math.sin(rad);
    vx = -Math.sin(rad);
    vy = Math.cos(rad);
  }

  // Ensure U points roughly left->right (or keep consistent right-handed frame with V pointing down)
  if (ux < -0.5) {
    rad += Math.PI;
    ux = Math.cos(rad);
    uy = Math.sin(rad);
    vx = -Math.sin(rad);
    vy = Math.cos(rad);
  }

  // Project darkScore across the entire white plate interior along V to detect horizontal grid lines cleanly
  // regardless of where the red crosshair or side text box sits.
  const maxSearchV = Math.round(Math.max(w, h) * 0.45);
  const maxSearchU = Math.round(Math.max(w, h) * 0.52);

  const vBins = new Float32Array(maxSearchV * 2 + 1);
  const vCounts = new Float32Array(maxSearchV * 2 + 1);

  for (let dv = -maxSearchV; dv <= maxSearchV; dv++) {
    let rowDark = 0;
    let rowHit = 0;
    for (let du = -maxSearchU; du <= maxSearchU; du += 2) {
      const px = Math.round(crossX + du * ux + dv * vx);
      const py = Math.round(crossY + du * uy + dv * vy);
      if (px >= 0 && px < w && py >= 0 && py < h) {
        const idx = py * w + px;
        if (plateInterior[idx]) {
          const ds = darkScore[idx];
          if (ds > 0) {
            rowDark += ds;
            rowHit += 1;
          }
        }
      }
    }
    vBins[dv + maxSearchV] = rowDark;
    vCounts[dv + maxSearchV] = rowHit;
  }

  // Find candidate horizontal grid lines (continuous black lines across white plate)
  const maxVCount = Math.max(...Array.from(vCounts), 1);
  const minLineCoverage = Math.max(18, maxVCount * 0.34);

  interface Peak1D {
    pos: number;
    score: number;
    cov: number;
  }
  const hLines: Peak1D[] = [];
  for (let i = 2; i < vBins.length - 2; i++) {
    if (
      vCounts[i] >= minLineCoverage &&
      vBins[i] >= vBins[i - 1] &&
      vBins[i] >= vBins[i + 1] &&
      vBins[i] >= vBins[i - 2] &&
      vBins[i] >= vBins[i + 2]
    ) {
      hLines.push({ pos: i - maxSearchV, score: vBins[i], cov: vCounts[i] });
    }
  }

  const mergedHLines: Peak1D[] = [];
  for (const p of hLines) {
    const prev = mergedHLines[mergedHLines.length - 1];
    if (prev && Math.abs(p.pos - prev.pos) <= 5) {
      if (p.score > prev.score) mergedHLines[mergedHLines.length - 1] = p;
    } else {
      mergedHLines.push(p);
    }
  }

  if (mergedHLines.length < 2) return null;

  const estAspect = horizHalfMm / Math.max(1, vertHalfMm); // 2.5 for Avongard standard
  const numMajorVerticalSteps = Math.max(4, Math.round((horizHalfMm * 2) / 5));

  // Helper: count 1mm tick modulation (black/white transitions) in the outer wings
  // [0.05..0.34] and [0.66..0.95] of [leftDu, rightDu] so the central 10x10 fine grid never interferes!
  const measureOuterWingHorizontalTicks = (
    dvLo: number,
    dvHi: number,
    leftDu: number,
    rightDu: number
  ): number => {
    const spanU = rightDu - leftDu;
    const wings: Array<[number, number]> = [
      [Math.round(leftDu + spanU * 0.05), Math.round(leftDu + spanU * 0.34)],
      [Math.round(rightDu - spanU * 0.34), Math.round(rightDu - spanU * 0.05)],
    ];
    const a = Math.round(Math.min(dvLo, dvHi));
    const b = Math.round(Math.max(dvLo, dvHi));
    if (b < a) return 0;

    let totalTransitions = 0;
    let rows = 0;
    for (let dv = a; dv <= b; dv++) {
      let rowTrans = 0;
      for (const [uA, uB] of wings) {
        let prevOn = false;
        for (let du = uA; du <= uB; du++) {
          const px = Math.round(crossX + du * ux + dv * vx);
          const py = Math.round(crossY + du * uy + dv * vy);
          let on = false;
          if (px >= 0 && px < w && py >= 0 && py < h) {
            const idx = py * w + px;
            if (plateInterior[idx] && darkScore[idx] > 20) on = true;
          }
          if (on !== prevOn) rowTrans++;
          prevOn = on;
        }
      }
      totalTransitions += rowTrans;
      rows++;
    }
    return rows > 0 ? totalTransitions / rows : 0;
  };

  // Helper: find best Left/Right borders for a candidate [topDv, botDv] height span
  const findBestVerticalPairForH = (topDv: number, botDv: number) => {
    const spanH = botDv - topDv;
    const estW = spanH * estAspect;
    const uBins = new Float32Array(maxSearchU * 2 + 1);
    const uCounts = new Float32Array(maxSearchU * 2 + 1);
    const vLo = Math.round(topDv + 2);
    const vHi = Math.round(botDv - 2);
    const vSamples = Math.max(1, Math.floor((vHi - vLo) / 2));

    for (let du = -maxSearchU; du <= maxSearchU; du++) {
      let colDark = 0;
      let colHit = 0;
      for (let dv = vLo; dv <= vHi; dv += 2) {
        const px = Math.round(crossX + du * ux + dv * vx);
        const py = Math.round(crossY + du * uy + dv * vy);
        if (px >= 0 && px < w && py >= 0 && py < h) {
          const idx = py * w + px;
          if (!plateInterior[idx]) continue;
          const ds = darkScore[idx];
          if (ds > 0) {
            colDark += ds;
            colHit += 1;
          }
        }
      }
      uBins[du + maxSearchU] = colDark;
      uCounts[du + maxSearchU] = colHit;
    }

    const minVCov = Math.max(vSamples * 0.42, 5);
    const vLinesRaw: Peak1D[] = [];
    for (let i = 2; i < uBins.length - 2; i++) {
      if (
        uCounts[i] >= minVCov &&
        uBins[i] >= uBins[i - 1] &&
        uBins[i] >= uBins[i + 1] &&
        uBins[i] >= uBins[i - 2] &&
        uBins[i] >= uBins[i + 2]
      ) {
        vLinesRaw.push({ pos: i - maxSearchU, score: uBins[i], cov: uCounts[i] });
      }
    }

    const mergedVLines: Peak1D[] = [];
    for (const p of vLinesRaw) {
      const prev = mergedVLines[mergedVLines.length - 1];
      if (prev && Math.abs(p.pos - prev.pos) <= 4) {
        if (p.score > prev.score) mergedVLines[mergedVLines.length - 1] = p;
      } else {
        mergedVLines.push(p);
      }
    }

    if (mergedVLines.length < 2) return null;

    // Count horizontal 1mm tick crossings just INSIDE a vertical border along upper & lower wings
    // (excludes central -5..+5 1mm fine grid and rejects interior -20/+20 5mm lines which have 0 ticks)
    const measureVerticalBorderTicks = (duCenter: number, inwardSign: 1 | -1): number => {
      const spanV = botDv - topDv;
      const vWings: Array<[number, number]> = [
        [Math.round(topDv + spanV * 0.06), Math.round(topDv + spanV * 0.3)],
        [Math.round(botDv - spanV * 0.3), Math.round(botDv - spanV * 0.06)],
      ];
      const d1 = Math.max(2, Math.round(estW * 0.01));
      const d2 = Math.max(3, Math.round(estW * 0.025));
      let totalTrans = 0;
      let cols = 0;
      for (let d = d1; d <= d2; d++) {
        const du = Math.round(duCenter + inwardSign * d);
        let colTrans = 0;
        for (const [vA, vB] of vWings) {
          let prevOn = false;
          for (let dv = vA; dv <= vB; dv++) {
            const px = Math.round(crossX + du * ux + dv * vx);
            const py = Math.round(crossY + du * uy + dv * vy);
            let on = false;
            if (px >= 0 && px < w && py >= 0 && py < h) {
              const idx = py * w + px;
              if (plateInterior[idx] && darkScore[idx] > 20) on = true;
            }
            if (on !== prevOn) colTrans++;
            prevOn = on;
          }
        }
        totalTrans += colTrans;
        cols++;
      }
      return cols > 0 ? totalTrans / cols : 0;
    };

    let bestScore = -1e9;
    let bestLeft = mergedVLines[0].pos;
    let bestRight = mergedVLines[mergedVLines.length - 1].pos;
    let bestLattice = 0;

    for (let i = 0; i < mergedVLines.length; i++) {
      for (let j = i + 1; j < mergedVLines.length; j++) {
        const spanU = mergedVLines[j].pos - mergedVLines[i].pos;
        if (spanU < estW * 0.65 || spanU > estW * 1.45) continue;

        const ratioErr = Math.abs(spanU - estW) / estW;
        const step5 = spanU / numMajorVerticalSteps;
        let latticeMatches = 0;
        for (let m = 1; m < numMajorVerticalSteps; m++) {
          const expPos = mergedVLines[i].pos + m * step5;
          const found = mergedVLines.some(
            (vl) => Math.abs(vl.pos - expPos) <= Math.max(3, step5 * 0.24)
          );
          if (found) latticeMatches++;
        }

        const leftInTicks = measureVerticalBorderTicks(mergedVLines[i].pos, 1);
        const rightInTicks = measureVerticalBorderTicks(mergedVLines[j].pos, -1);
        const leftOutTicks = measureVerticalBorderTicks(mergedVLines[i].pos, -1);
        const rightOutTicks = measureVerticalBorderTicks(mergedVLines[j].pos, 1);
        const sideTickScore =
          Math.min(25, leftInTicks) * 8 +
          Math.min(25, rightInTicks) * 8 -
          Math.min(20, leftOutTicks) * 4 -
          Math.min(20, rightOutTicks) * 4;

        const covNorm =
          (mergedVLines[i].cov + mergedVLines[j].cov) / Math.max(1, vSamples * 2);
        const score =
          latticeMatches * 100 + sideTickScore + covNorm * 90 - ratioErr * 180;
        if (score > bestScore) {
          bestScore = score;
          bestLeft = mergedVLines[i].pos;
          bestRight = mergedVLines[j].pos;
          bestLattice = latticeMatches;
        }
      }
    }

    if (bestScore <= -1e8) return null;
    return { leftDu: bestLeft, rightDu: bestRight, vScore: bestScore, vLattice: bestLattice };
  };

  // Jointly evaluate candidate (topDv, botDv) horizontal border pairs
  let bestJointScore = -1e9;
  let bestTopDv = mergedHLines[0].pos;
  let bestBotDv = mergedHLines[mergedHLines.length - 1].pos;
  let bestLeftDu = -maxSearchU * 0.4;
  let bestRightDu = maxSearchU * 0.4;
  let foundJointMatch = false;

  for (let i = 0; i < mergedHLines.length; i++) {
    for (let j = i + 1; j < mergedHLines.length; j++) {
      const span = mergedHLines[j].pos - mergedHLines[i].pos;
      if (span < 36 || span * estAspect > w * 0.94) continue;

      // Count 5-line horizontal lattice matches (+5, 0, -5 mm)
      const tol = Math.max(4, span * 0.085);
      let hLatticeMatches = 0;
      for (const frac of [0.25, 0.5, 0.75]) {
        const expPos = mergedHLines[i].pos + span * frac;
        if (mergedHLines.some((hl) => Math.abs(hl.pos - expPos) <= tol)) {
          hLatticeMatches++;
        }
      }
      if (hLatticeMatches < 2) continue;

      const vRes = findBestVerticalPairForH(mergedHLines[i].pos, mergedHLines[j].pos);
      if (!vRes) continue;

      // Measure 1mm tick transitions in the OUTER WINGS inside vs outside Top & Bottom borders
      const topInTicks = measureOuterWingHorizontalTicks(
        mergedHLines[i].pos + Math.max(2, span * 0.03),
        mergedHLines[i].pos + Math.max(4, span * 0.11),
        vRes.leftDu,
        vRes.rightDu
      );
      const botInTicks = measureOuterWingHorizontalTicks(
        mergedHLines[j].pos - Math.max(4, span * 0.11),
        mergedHLines[j].pos - Math.max(2, span * 0.03),
        vRes.leftDu,
        vRes.rightDu
      );
      const topOutTicks = measureOuterWingHorizontalTicks(
        mergedHLines[i].pos - Math.max(6, span * 0.13),
        mergedHLines[i].pos - Math.max(2, span * 0.03),
        vRes.leftDu,
        vRes.rightDu
      );
      const botOutTicks = measureOuterWingHorizontalTicks(
        mergedHLines[j].pos + Math.max(2, span * 0.03),
        mergedHLines[j].pos + Math.max(6, span * 0.13),
        vRes.leftDu,
        vRes.rightDu
      );

      // True Top & Bottom borders have high 1mm tick modulation ONLY on the inside wings!
      const wingTickScore =
        Math.min(50, topInTicks) * 5 +
        Math.min(50, botInTicks) * 5 -
        Math.min(35, topOutTicks) * 3 -
        Math.min(35, botOutTicks) * 3;

      const hCovBonus =
        ((mergedHLines[i].cov + mergedHLines[j].cov) / maxVCount) * 60;

      const jointScore =
        hLatticeMatches * 140 + vRes.vScore * 0.55 + wingTickScore + hCovBonus;

      if (jointScore > bestJointScore) {
        bestJointScore = jointScore;
        bestTopDv = mergedHLines[i].pos;
        bestBotDv = mergedHLines[j].pos;
        bestLeftDu = vRes.leftDu;
        bestRightDu = vRes.rightDu;
        foundJointMatch = true;
      }
    }
  }

  if (!foundJointMatch) return null;

  const toOrig = (du: number, dv: number): Point2D => ({
    x: (crossX + du * ux + dv * vx) / scale,
    y: (crossY + du * uy + dv * vy) / scale,
  });

  return {
    topLeft: toOrig(bestLeftDu, bestTopDv),
    topRight: toOrig(bestRightDu, bestTopDv),
    bottomRight: toOrig(bestRightDu, bestBotDv),
    bottomLeft: toOrig(bestLeftDu, bestBotDv),
  };
}

/** Refine a single grid border line at full resolution across N perpendicular slices */
function refineBorderLineFullRes(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  pStart: Point2D,
  pEnd: Point2D,
  inwardNormal: Point2D,
  estPxPerMm: number
): Line2D | null {
  const edgeDx = pEnd.x - pStart.x;
  const edgeDy = pEnd.y - pStart.y;
  const edgeLen = Math.hypot(edgeDx, edgeDy);
  if (edgeLen < 20) return null;
  const tx = edgeDx / edgeLen;
  const ty = edgeDy / edgeLen;

  const numSlices = 48;
  const searchRadius = clamp(estPxPerMm * 0.65, 5, 22);
  const stepN = 0.5;

  const candidatePts: Array<{ x: number; y: number; w: number }> = [];

  for (let sIdx = 2; sIdx < numSlices - 2; sIdx++) {
    const frac = sIdx / (numSlices - 1);
    const bx = pStart.x + edgeDx * frac;
    const by = pStart.y + edgeDy * frac;

    // Local white reference from outside border and deeper inside white plate
    const outSample = sampleRgbBilinear(
      rgba,
      w,
      h,
      bx - inwardNormal.x * Math.max(4, estPxPerMm * 0.35),
      by - inwardNormal.y * Math.max(4, estPxPerMm * 0.35)
    );
    const inSample = sampleRgbBilinear(
      rgba,
      w,
      h,
      bx + inwardNormal.x * Math.max(6, estPxPerMm * 0.55),
      by + inwardNormal.y * Math.max(6, estPxPerMm * 0.55)
    );
    const whiteRef = Math.max(
      140,
      computeLuminanceRgb(...outSample),
      computeLuminanceRgb(...inSample)
    );

    const offsets: number[] = [];
    const vals: number[] = [];
    let sliceMaxRed = 0;

    for (let dn = -searchRadius; dn <= searchRadius; dn += stepN) {
      const sx = bx + inwardNormal.x * dn;
      const sy = by + inwardNormal.y * dn;
      // Average 3 tiny tangential steps to reduce grain/water-droplet noise
      let darkSum = 0;
      for (let dt = -1; dt <= 1; dt++) {
        const [r, g, b] = sampleRgbBilinear(rgba, w, h, sx + tx * dt, sy + ty * dt);
        const rs = computeRedScoreRgb(r, g, b);
        if (rs > sliceMaxRed) sliceMaxRed = rs;
        const l = computeLuminanceRgb(r, g, b);
        const d = Math.max(0, whiteRef - l) * (rs > 28 ? 0.15 : 1);
        darkSum += d;
      }
      offsets.push(dn);
      vals.push(darkSum / 3);
    }

    // Skip slice if right on top of the red crosshair
    if (sliceMaxRed > 45) continue;

    let maxIdx = 0;
    let maxVal = -1;
    for (let k = 1; k < vals.length - 1; k++) {
      if (vals[k] > maxVal) {
        maxVal = vals[k];
        maxIdx = k;
      }
    }
    if (maxVal < 30) continue;

    // Sub-pixel parabolic refinement
    const yL = vals[maxIdx - 1];
    const yC = vals[maxIdx];
    const yR = vals[maxIdx + 1];
    const denom = yL - 2 * yC + yR;
    let subOffset = 0;
    if (Math.abs(denom) > 1e-6) {
      subOffset = clamp((0.5 * (yL - yR)) / denom, -0.75, 0.75);
    }
    const bestDn = offsets[maxIdx] + subOffset * stepN;
    candidatePts.push({
      x: bx + inwardNormal.x * bestDn,
      y: by + inwardNormal.y * bestDn,
      w: maxVal,
    });
  }

  return fitRansacLine(candidatePts, Math.max(1.5, estPxPerMm * 0.12));
}

function refineCornersFullRes(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  coarse: TellTaleQuadCorners,
  horizHalfMm: number,
  vertHalfMm: number
): TellTaleQuadCorners {
  const estPxPerMm =
    (dist(coarse.topLeft, coarse.topRight) / (horizHalfMm * 2) +
      dist(coarse.bottomLeft, coarse.bottomRight) / (horizHalfMm * 2) +
      dist(coarse.topLeft, coarse.bottomLeft) / (vertHalfMm * 2) +
      dist(coarse.topRight, coarse.bottomRight) / (vertHalfMm * 2)) /
    4;

  const inwardFromEdge = (a: Point2D, b: Point2D, interiorRef: Point2D): Point2D => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if ((interiorRef.x - mx) * nx + (interiorRef.y - my) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { x: nx, y: ny };
  };

  const center: Point2D = {
    x:
      (coarse.topLeft.x +
        coarse.topRight.x +
        coarse.bottomRight.x +
        coarse.bottomLeft.x) /
      4,
    y:
      (coarse.topLeft.y +
        coarse.topRight.y +
        coarse.bottomRight.y +
        coarse.bottomLeft.y) /
      4,
  };

  const topL =
    refineBorderLineFullRes(
      rgba,
      w,
      h,
      coarse.topLeft,
      coarse.topRight,
      inwardFromEdge(coarse.topLeft, coarse.topRight, center),
      estPxPerMm
    ) ?? lineFromPoints(coarse.topLeft, coarse.topRight)!;

  const botL =
    refineBorderLineFullRes(
      rgba,
      w,
      h,
      coarse.bottomLeft,
      coarse.bottomRight,
      inwardFromEdge(coarse.bottomLeft, coarse.bottomRight, center),
      estPxPerMm
    ) ?? lineFromPoints(coarse.bottomLeft, coarse.bottomRight)!;

  const leftL =
    refineBorderLineFullRes(
      rgba,
      w,
      h,
      coarse.topLeft,
      coarse.bottomLeft,
      inwardFromEdge(coarse.topLeft, coarse.bottomLeft, center),
      estPxPerMm
    ) ?? lineFromPoints(coarse.topLeft, coarse.bottomLeft)!;

  const rightL =
    refineBorderLineFullRes(
      rgba,
      w,
      h,
      coarse.topRight,
      coarse.bottomRight,
      inwardFromEdge(coarse.topRight, coarse.bottomRight, center),
      estPxPerMm
    ) ?? lineFromPoints(coarse.topRight, coarse.bottomRight)!;

  return {
    topLeft: intersectLines(topL, leftL) ?? coarse.topLeft,
    topRight: intersectLines(topL, rightL) ?? coarse.topRight,
    bottomRight: intersectLines(botL, rightL) ?? coarse.bottomRight,
    bottomLeft: intersectLines(botL, leftL) ?? coarse.bottomLeft,
  };
}

/** Measure one edge independently: local 1mm scale marks, local zero, and sub-pixel red crosshair intersection */
function measureTellTaleEdge(params: {
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
  side: TellTaleSide;
  H: number[];
  horizHalfMm: number;
  vertHalfMm: number;
  halfSpanMm: number;
  tickSpacingMm: number;
  edgeStart: Point2D;
  edgeEnd: Point2D;
  inwardNormal: Point2D;
}): TellTaleEdgeScanResult {
  const {
    rgba,
    w,
    h,
    side,
    H,
    horizHalfMm,
    vertHalfMm,
    halfSpanMm,
    tickSpacingMm,
    edgeStart,
    edgeEnd,
    inwardNormal,
  } = params;

  const isHorizontalEdge = side === 'top' || side === 'bottom';
  const totalSteps = Math.round((halfSpanMm * 2) / tickSpacingMm);
  const expectedTicks = totalSteps + 1;
  const edgeLenPx = dist(edgeStart, edgeEnd);
  const approxPxPerMm = edgeLenPx / Math.max(1, halfSpanMm * 2);

  // Map millimeter coordinate along this edge via Homography H (handles perspective foreshortening!)
  const mmToBorderPixel = (mmVal: number): Point2D => {
    if (side === 'top') return applyHomography(H, { x: mmVal, y: vertHalfMm });
    if (side === 'bottom') return applyHomography(H, { x: mmVal, y: -vertHalfMm });
    if (side === 'left') return applyHomography(H, { x: -horizHalfMm, y: mmVal });
    return applyHomography(H, { x: horizHalfMm, y: mmVal });
  };

  const edgeDirX = (edgeEnd.x - edgeStart.x) / Math.max(1e-6, edgeLenPx);
  const edgeDirY = (edgeEnd.y - edgeStart.y) / Math.max(1e-6, edgeLenPx);

  const projectOntoEdge = (p: Point2D): number =>
    (p.x - edgeStart.x) * edgeDirX + (p.y - edgeStart.y) * edgeDirY;

  // Step 1: Extract Red Crosshair crossing along this edge across multiple perpendicular offsets
  // Sampling both slightly outside (-1.4mm .. -0.35mm) and across tick strip (+0.25mm .. +1.6mm)
  const sliceOffsetsMm = [-1.3, -1.0, -0.7, -0.45, 0.35, 0.6, 0.9, 1.25, 1.6];
  const sampleStepPx = 0.25;
  const numSamples = Math.floor(edgeLenPx / sampleStepPx) + 1;

  // First find coarse red peak across the central tick strip + outside strip
  const coarseRedProj = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    const s = i * sampleStepPx;
    const bx = edgeStart.x + edgeDirX * s;
    const by = edgeStart.y + edgeDirY * s;
    let sumR = 0;
    for (const dMm of sliceOffsetsMm) {
      const dPx = dMm * approxPxPerMm;
      const [r, g, b] = sampleRgbBilinear(
        rgba,
        w,
        h,
        bx + inwardNormal.x * dPx,
        by + inwardNormal.y * dPx
      );
      sumR += computeRedScoreRgb(r, g, b);
    }
    coarseRedProj[i] = sumR / sliceOffsetsMm.length;
  }

  let redPeakIdx = 0;
  let redPeakVal = -1;
  for (let i = 2; i < numSamples - 2; i++) {
    if (coarseRedProj[i] > redPeakVal) {
      redPeakVal = coarseRedProj[i];
      redPeakIdx = i;
    }
  }
  const coarseRedS = redPeakIdx * sampleStepPx;

  // Fit sub-pixel red crosshair line near coarseRedS across fine perpendicular slices
  const redHalfWinPx = clamp(approxPxPerMm * 1.1, 10, 40);
  const redFitPts: Array<{ dPx: number; sPx: number; w: number }> = [];
  const fineSliceDepthsMm = [
    -1.6, -1.35, -1.1, -0.85, -0.6, -0.4, 0.28, 0.45, 0.62, 0.8, 1.0, 1.25, 1.5,
  ];

  for (const dMm of fineSliceDepthsMm) {
    const dPx = dMm * approxPxPerMm;
    const sMin = Math.max(0, Math.floor((coarseRedS - redHalfWinPx) / sampleStepPx));
    const sMax = Math.min(
      numSamples - 1,
      Math.ceil((coarseRedS + redHalfWinPx) / sampleStepPx)
    );
    const localVals: number[] = [];
    let localMax = 0;
    let localMaxIdx = 0;
    for (let si = sMin; si <= sMax; si++) {
      const s = si * sampleStepPx;
      const px = edgeStart.x + edgeDirX * s + inwardNormal.x * dPx;
      const py = edgeStart.y + edgeDirY * s + inwardNormal.y * dPx;
      const [r, g, b] = sampleRgbBilinear(rgba, w, h, px, py);
      const rs = computeRedScoreRgb(r, g, b);
      localVals.push(rs);
      if (rs > localMax) {
        localMax = rs;
        localMaxIdx = localVals.length - 1;
      }
    }
    if (localMax < 25 || localMaxIdx <= 1 || localMaxIdx >= localVals.length - 2) {
      continue;
    }

    // Weighted centroid around peak above 45% of localMax
    const thresh = localMax * 0.45;
    let wSum = 0;
    let sWeighted = 0;
    for (let k = Math.max(0, localMaxIdx - 12); k <= Math.min(localVals.length - 1, localMaxIdx + 12); k++) {
      const v = localVals[k];
      if (v >= thresh) {
        const s = (sMin + k) * sampleStepPx;
        wSum += v;
        sWeighted += s * v;
      }
    }
    if (wSum > 0) {
      redFitPts.push({ dPx, sPx: sWeighted / wSum, w: localMax });
    }
  }

  // Robust line s(dPx) = intercept + slope * dPx via RANSAC-like median residual filtering
  const tickStripCenterDepthPx = 0.52 * approxPxPerMm;
  let redSAtTickStrip = coarseRedS;
  let redSAtBorder = coarseRedS;

  if (redFitPts.length >= 3) {
    // Fit s = a + b * dPx using WLS then reject outliers > 1.5 px
    const fitLineSD = (pts: typeof redFitPts) => {
      let sw = 0;
      let sd = 0;
      let ss = 0;
      for (const p of pts) {
        sw += p.w;
        sd += p.w * p.dPx;
        ss += p.w * p.sPx;
      }
      const md = sd / sw;
      const ms = ss / sw;
      let num = 0;
      let den = 0;
      for (const p of pts) {
        num += p.w * (p.dPx - md) * (p.sPx - ms);
        den += p.w * (p.dPx - md) * (p.dPx - md);
      }
      const slope = den > 1e-6 ? clamp(num / den, -0.35, 0.35) : 0;
      const intercept = ms - slope * md;
      return { intercept, slope };
    };

    const initial = fitLineSD(redFitPts);
    const inliers = redFitPts.filter(
      (p) => Math.abs(p.sPx - (initial.intercept + initial.slope * p.dPx)) <= Math.max(1.2, approxPxPerMm * 0.08)
    );
    const final = fitLineSD(inliers.length >= 2 ? inliers : redFitPts);
    redSAtBorder = final.intercept;
    redSAtTickStrip = final.intercept + final.slope * tickStripCenterDepthPx;
  }

  // Step 2: Extract Layer 1 — 1mm Scale Marks Profile inside the tick band [0.22mm .. 0.82mm inward]
  const tickBandDepthsMm = [0.25, 0.42, 0.58, 0.75];
  const tickSignal = new Float32Array(numSamples);

  // Estimate clean white baseline along the tick band (sliding max / high percentile via 2mm chunks)
  const rawDark = new Float32Array(numSamples);
  const rawRed = new Float32Array(numSamples);
  const rawLum = new Float32Array(numSamples);

  for (let i = 0; i < numSamples; i++) {
    const s = i * sampleStepPx;
    const bx = edgeStart.x + edgeDirX * s;
    const by = edgeStart.y + edgeDirY * s;
    let sumL = 0;
    let sumR = 0;
    for (const dMm of tickBandDepthsMm) {
      const dPx = dMm * approxPxPerMm;
      const [r, g, b] = sampleRgbBilinear(
        rgba,
        w,
        h,
        bx + inwardNormal.x * dPx,
        by + inwardNormal.y * dPx
      );
      sumL += computeLuminanceRgb(r, g, b);
      sumR += computeRedScoreRgb(r, g, b);
    }
    rawLum[i] = sumL / tickBandDepthsMm.length;
    rawRed[i] = sumR / tickBandDepthsMm.length;
  }

  const localWinIdx = Math.max(4, Math.round((approxPxPerMm * 1.4) / sampleStepPx));
  for (let i = 0; i < numSamples; i++) {
    let maxW = 150;
    const lo = Math.max(0, i - localWinIdx);
    const hi = Math.min(numSamples - 1, i + localWinIdx);
    for (let j = lo; j <= hi; j += 2) {
      if (rawLum[j] > maxW && rawRed[j] < 24) maxW = rawLum[j];
    }
    const darkness = Math.max(0, maxW - rawLum[i]);
    // Suppress red crosshair pixels so red line never becomes a fake black 1mm tick!
    rawDark[i] = rawRed[i] > 26 ? 0 : darkness;
    tickSignal[i] = rawDark[i];
  }

  // Step 3: Locate every 1mm tick using homography-predicted centers + sub-pixel parabolic peak search
  const tickMmValues: number[] = [];
  for (let step = 0; step <= totalSteps; step++) {
    const mm = isHorizontalEdge
      ? -halfSpanMm + step * tickSpacingMm
      : halfSpanMm - step * tickSpacingMm;
    tickMmValues.push(roundTo(mm, 3));
  }

  interface RawTick {
    mm: number;
    expectedS: number;
    foundS: number | null;
    contrast: number;
  }

  const searchHalfPx = approxPxPerMm * tickSpacingMm * 0.36;
  const redMaskRadiusPx = Math.max(2.5, approxPxPerMm * 0.28);

  const rawTicks: RawTick[] = tickMmValues.map((mm) => {
    const pBorder = mmToBorderPixel(mm);
    const expectedS = projectOntoEdge({
      x: pBorder.x + inwardNormal.x * tickStripCenterDepthPx,
      y: pBorder.y + inwardNormal.y * tickStripCenterDepthPx,
    });

    // Do not try to detect a black tick if the red line covers this exact location
    if (Math.abs(expectedS - redSAtTickStrip) <= redMaskRadiusPx) {
      return { mm, expectedS, foundS: null, contrast: 0 };
    }

    const i0 = Math.max(1, Math.floor((expectedS - searchHalfPx) / sampleStepPx));
    const i1 = Math.min(
      numSamples - 2,
      Math.ceil((expectedS + searchHalfPx) / sampleStepPx)
    );
    let bestI = -1;
    let bestV = 0;
    for (let i = i0; i <= i1; i++) {
      if (tickSignal[i] > bestV) {
        bestV = tickSignal[i];
        bestI = i;
      }
    }

    if (bestI <= 0 || bestV < 24) {
      return { mm, expectedS, foundS: null, contrast: 0 };
    }

    // Sub-pixel weighted centroid across the tick stroke width (>45% of peak contrast)
    // Avoids flat-top plateau bias when 1mm strokes span 4-7 px in high-resolution photos.
    const halfStrokeIdx = Math.max(3, Math.round((approxPxPerMm * 0.28) / sampleStepPx));
    const cLo = Math.max(0, bestI - halfStrokeIdx);
    const cHi = Math.min(numSamples - 1, bestI + halfStrokeIdx);
    const strokeThresh = bestV * 0.45;
    let wSum = 0;
    let sWeighted = 0;
    for (let k = cLo; k <= cHi; k++) {
      const val = tickSignal[k];
      if (val >= strokeThresh) {
        const s = k * sampleStepPx;
        wSum += val;
        sWeighted += s * val;
      }
    }
    const foundS = wSum > 0 ? sWeighted / wSum : bestI * sampleStepPx;
    return { mm, expectedS, foundS, contrast: bestV };
  });

  // Step 4: Fill any occluded/missed ticks cleanly by local linear interpolation from adjacent detected ticks
  // (plus check residuals against expectedS so spurious noise spikes are rejected)
  const detectedTicks = rawTicks.filter((t) => t.foundS !== null);
  let medianShift = 0;
  if (detectedTicks.length >= 3) {
    const diffs = detectedTicks
      .map((t) => t.foundS! - t.expectedS)
      .sort((a, b) => a - b);
    medianShift = diffs[Math.floor(diffs.length / 2)];
  }

  const maxResidualPx = Math.max(2.0, approxPxPerMm * 0.25);
  const cleanTicks = rawTicks.map((t) => {
    if (
      t.foundS !== null &&
      Math.abs(t.foundS - (t.expectedS + medianShift)) <= maxResidualPx
    ) {
      return { ...t, validS: t.foundS, interpolated: false };
    }
    return { ...t, validS: null as number | null, interpolated: true };
  });

  // Fit local linear interpolation for any null validS (such as tick obscured by red line)
  const resolvedTicks: TellTaleTickDetection[] = cleanTicks.map((t, idx) => {
    let sVal = t.validS;
    if (sVal === null) {
      // Collect up to 4 nearest clean ticks on left and right
      const neighbors: Array<{ mm: number; s: number }> = [];
      for (let k = Math.max(0, idx - 5); k <= Math.min(cleanTicks.length - 1, idx + 5); k++) {
        if (cleanTicks[k].validS !== null) {
          neighbors.push({ mm: cleanTicks[k].mm, s: cleanTicks[k].validS! });
        }
      }
      if (neighbors.length >= 2) {
        let mMm = 0;
        let mS = 0;
        for (const nb of neighbors) {
          mMm += nb.mm;
          mS += nb.s;
        }
        mMm /= neighbors.length;
        mS /= neighbors.length;
        let num = 0;
        let den = 0;
        for (const nb of neighbors) {
          num += (nb.mm - mMm) * (nb.s - mS);
          den += (nb.mm - mMm) * (nb.mm - mMm);
        }
        const slope = den > 1e-6 ? num / den : 0;
        sVal = mS + slope * (t.mm - mMm);
      } else {
        sVal = t.expectedS + medianShift;
      }
    }
    return {
      mmValue: t.mm,
      tEdge: sVal / Math.max(1, edgeLenPx),
      positionPx: {
        x: edgeStart.x + edgeDirX * sVal + inwardNormal.x * tickStripCenterDepthPx,
        y: edgeStart.y + edgeDirY * sVal + inwardNormal.y * tickStripCenterDepthPx,
      },
      contrast: t.contrast,
      interpolated: t.interpolated,
    };
  });

  // Step 5: Compute reading in mm from local bracketing 1mm ticks & local zero!
  const tickSList = resolvedTicks.map((rt) => rt.tEdge * edgeLenPx);
  let bracketIdx = 0;
  for (let i = 0; i < tickSList.length - 1; i++) {
    if (redSAtTickStrip >= tickSList[i] && redSAtTickStrip <= tickSList[i + 1]) {
      bracketIdx = i;
      break;
    }
    if (i === tickSList.length - 2 && redSAtTickStrip > tickSList[i + 1]) {
      bracketIdx = i;
    }
  }

  const s0 = tickSList[bracketIdx];
  const s1 = tickSList[bracketIdx + 1];
  const mm0 = resolvedTicks[bracketIdx].mmValue;
  const mm1 = resolvedTicks[bracketIdx + 1].mmValue;
  const gapPx = Math.max(1e-3, s1 - s0);
  const frac = (redSAtTickStrip - s0) / gapPx;
  const readingMm = roundTo(mm0 + frac * (mm1 - mm0), 2);

  // Compute smooth local px/mm across clean ticks within +/- 3mm of the bracket
  const localNbrs: Array<{ mm: number; s: number }> = [];
  for (
    let k = Math.max(0, bracketIdx - 3);
    k <= Math.min(resolvedTicks.length - 1, bracketIdx + 4);
    k++
  ) {
    if (!resolvedTicks[k].interpolated) {
      localNbrs.push({ mm: resolvedTicks[k].mmValue, s: tickSList[k] });
    }
  }
  let localPxPerMmRaw = gapPx / Math.max(0.1, Math.abs(mm1 - mm0));
  if (localNbrs.length >= 3) {
    let mMm = 0;
    let mS = 0;
    for (const nb of localNbrs) {
      mMm += nb.mm;
      mS += nb.s;
    }
    mMm /= localNbrs.length;
    mS /= localNbrs.length;
    let num = 0;
    let den = 0;
    for (const nb of localNbrs) {
      num += (nb.mm - mMm) * (nb.s - mS);
      den += (nb.mm - mMm) * (nb.mm - mMm);
    }
    if (den > 1e-6) {
      localPxPerMmRaw = Math.abs(num / den);
    }
  }
  const localPxPerMm = roundTo(localPxPerMmRaw, 2);

  const zeroTick =
    resolvedTicks.find((rt) => Math.abs(rt.mmValue) < 1e-3) ??
    resolvedTicks[Math.floor(resolvedTicks.length / 2)];

  const ticksMatchedCount = resolvedTicks.filter((rt) => !rt.interpolated).length;
  const tickRatio = ticksMatchedCount / Math.max(1, expectedTicks);
  const redStrength = clamp(redPeakVal / 95, 0, 1);
  const confidence = roundTo(clamp(0.65 * tickRatio + 0.35 * redStrength, 0, 1), 2);

  return {
    side,
    readingMm,
    localPxPerMm,
    ticksDetected: ticksMatchedCount,
    expectedTicks,
    zeroPixel: zeroTick.positionPx,
    redPixel: {
      x:
        edgeStart.x +
        edgeDirX * redSAtTickStrip +
        inwardNormal.x * tickStripCenterDepthPx,
      y:
        edgeStart.y +
        edgeDirY * redSAtTickStrip +
        inwardNormal.y * tickStripCenterDepthPx,
    },
    redBorderPixel: {
      x: edgeStart.x + edgeDirX * redSAtBorder,
      y: edgeStart.y + edgeDirY * redSAtBorder,
    },
    edgeStart,
    edgeEnd,
    confidence,
    ticks: resolvedTicks,
  };
}

/**
 * Full-resolution pixel/sub-pixel Tell-Tale crack gauge analyzer.
 * Pure Uint8ClampedArray implementation — runs both in browser Canvas and Node/TSX verification.
 */
export function analyzeTellTaleImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: TellTaleScanOptions = {}
): TellTaleScanAnalysis {
  const horizHalfMm = options.horizontalHalfSpanMm ?? 25;
  const vertHalfMm = options.verticalHalfSpanMm ?? 10;
  const tickSpacingMm = options.tickSpacingMm ?? 1.0;

  let corners: TellTaleQuadCorners | null = options.manualCorners ?? null;

  if (!corners) {
    const coarse = detectCoarseGridCorners(
      rgba,
      width,
      height,
      horizHalfMm,
      vertHalfMm
    );
    if (!coarse) {
      return {
        ok: false,
        error:
          'Could not automatically isolate the Tell-Tale millimeter grid and red crosshair. Ensure the white calibrated grid and red lines are clearly visible, or adjust the 4 grid corners manually.',
        imageWidth: width,
        imageHeight: height,
        corners: {
          topLeft: { x: width * 0.32, y: height * 0.25 },
          topRight: { x: width * 0.65, y: height * 0.25 },
          bottomRight: { x: width * 0.65, y: height * 0.72 },
          bottomLeft: { x: width * 0.32, y: height * 0.72 },
        },
        edges: {} as Record<TellTaleSide, TellTaleEdgeScanResult>,
        meanHorizontalMm: 0,
        meanVerticalMm: 0,
        rotationSkewMm: 0,
        verticalSkewMm: 0,
        plateAngleDeg: 0,
        localPxPerMmAvg: 0,
        overallConfidence: 0,
      };
    }

    corners = refineCornersFullRes(
      rgba,
      width,
      height,
      coarse,
      horizHalfMm,
      vertHalfMm
    );
  }

  // Build exact 2D Homography mapping ideal millimeter plate corners <-> detected image quad corners
  const H = computeHomography(
    [
      { x: -horizHalfMm, y: vertHalfMm },
      { x: horizHalfMm, y: vertHalfMm },
      { x: horizHalfMm, y: -vertHalfMm },
      { x: -horizHalfMm, y: -vertHalfMm },
    ],
    [
      corners.topLeft,
      corners.topRight,
      corners.bottomRight,
      corners.bottomLeft,
    ]
  );

  if (!H) {
    return {
      ok: false,
      error: 'Grid corner geometry is degenerate. Please adjust the 4 grid corners.',
      imageWidth: width,
      imageHeight: height,
      corners,
      edges: {} as Record<TellTaleSide, TellTaleEdgeScanResult>,
      meanHorizontalMm: 0,
      meanVerticalMm: 0,
      rotationSkewMm: 0,
      verticalSkewMm: 0,
      plateAngleDeg: 0,
      localPxPerMmAvg: 0,
      overallConfidence: 0,
    };
  }

  const gridCenter: Point2D = {
    x:
      (corners.topLeft.x +
        corners.topRight.x +
        corners.bottomRight.x +
        corners.bottomLeft.x) /
      4,
    y:
      (corners.topLeft.y +
        corners.topRight.y +
        corners.bottomRight.y +
        corners.bottomLeft.y) /
      4,
  };

  const getInwardNormal = (a: Point2D, b: Point2D): Point2D => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if ((gridCenter.x - mx) * nx + (gridCenter.y - my) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { x: nx, y: ny };
  };

  const topEdge = measureTellTaleEdge({
    rgba,
    w: width,
    h: height,
    side: 'top',
    H,
    horizHalfMm,
    vertHalfMm,
    halfSpanMm: horizHalfMm,
    tickSpacingMm,
    edgeStart: corners.topLeft,
    edgeEnd: corners.topRight,
    inwardNormal: getInwardNormal(corners.topLeft, corners.topRight),
  });

  const bottomEdge = measureTellTaleEdge({
    rgba,
    w: width,
    h: height,
    side: 'bottom',
    H,
    horizHalfMm,
    vertHalfMm,
    halfSpanMm: horizHalfMm,
    tickSpacingMm,
    edgeStart: corners.bottomLeft,
    edgeEnd: corners.bottomRight,
    inwardNormal: getInwardNormal(corners.bottomLeft, corners.bottomRight),
  });

  const leftEdge = measureTellTaleEdge({
    rgba,
    w: width,
    h: height,
    side: 'left',
    H,
    horizHalfMm,
    vertHalfMm,
    halfSpanMm: vertHalfMm,
    tickSpacingMm,
    edgeStart: corners.topLeft,
    edgeEnd: corners.bottomLeft,
    inwardNormal: getInwardNormal(corners.topLeft, corners.bottomLeft),
  });

  const rightEdge = measureTellTaleEdge({
    rgba,
    w: width,
    h: height,
    side: 'right',
    H,
    horizHalfMm,
    vertHalfMm,
    halfSpanMm: vertHalfMm,
    tickSpacingMm,
    edgeStart: corners.topRight,
    edgeEnd: corners.bottomRight,
    inwardNormal: getInwardNormal(corners.topRight, corners.bottomRight),
  });

  const meanHorizontalMm = roundTo((topEdge.readingMm + bottomEdge.readingMm) / 2, 2);
  const meanVerticalMm = roundTo((leftEdge.readingMm + rightEdge.readingMm) / 2, 2);
  const rotationSkewMm = roundTo(Math.abs(topEdge.readingMm - bottomEdge.readingMm), 2);
  const verticalSkewMm = roundTo(Math.abs(leftEdge.readingMm - rightEdge.readingMm), 2);

  const topAngleDeg =
    (Math.atan2(
      corners.topRight.y - corners.topLeft.y,
      corners.topRight.x - corners.topLeft.x
    ) *
      180) /
    Math.PI;

  const localPxPerMmAvg = roundTo(
    (topEdge.localPxPerMm +
      bottomEdge.localPxPerMm +
      leftEdge.localPxPerMm +
      rightEdge.localPxPerMm) /
      4,
    2
  );

  const overallConfidence = roundTo(
    (topEdge.confidence +
      bottomEdge.confidence +
      leftEdge.confidence +
      rightEdge.confidence) /
      4,
    2
  );

  return {
    ok: true,
    imageWidth: width,
    imageHeight: height,
    corners,
    edges: {
      top: topEdge,
      bottom: bottomEdge,
      left: leftEdge,
      right: rightEdge,
    },
    meanHorizontalMm,
    meanVerticalMm,
    rotationSkewMm,
    verticalSkewMm,
    plateAngleDeg: roundTo(topAngleDeg, 2),
    localPxPerMmAvg,
    overallConfidence,
  };
}

/** Browser helper: builds visual extraction canvases for Layer 1 (Black Scale) and Layer 2 (Red Lines) inside the ROI */
export function buildTellTaleLayerPreviews(
  sourceCanvas: HTMLCanvasElement,
  analysis: TellTaleScanAnalysis
): {
  layer1ScaleDataUrl: string;
  layer2RedDataUrl: string;
} | null {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return null;

  const { corners, imageWidth: w, imageHeight: h } = analysis;
  const xs = [
    corners.topLeft.x,
    corners.topRight.x,
    corners.bottomRight.x,
    corners.bottomLeft.x,
  ];
  const ys = [
    corners.topLeft.y,
    corners.topRight.y,
    corners.bottomRight.y,
    corners.bottomLeft.y,
  ];
  const pad = Math.max(24, Math.round((analysis.localPxPerMmAvg || 18) * 3.5));
  const minX = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const minY = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const maxX = Math.min(w, Math.ceil(Math.max(...xs)) + pad);
  const maxY = Math.min(h, Math.ceil(Math.max(...ys)) + pad);
  const cw = Math.max(1, maxX - minX);
  const ch = Math.max(1, maxY - minY);

  const imgData = ctx.getImageData(minX, minY, cw, ch);
  const d = imgData.data;

  const c1 = document.createElement('canvas');
  c1.width = cw;
  c1.height = ch;
  const ctx1 = c1.getContext('2d');

  const c2 = document.createElement('canvas');
  c2.width = cw;
  c2.height = ch;
  const ctx2 = c2.getContext('2d');
  if (!ctx1 || !ctx2) return null;

  const out1 = ctx1.createImageData(cw, ch);
  const out2 = ctx2.createImageData(cw, ch);

  for (let i = 0; i < cw * ch; i++) {
    const off = i * 4;
    const r = d[off];
    const g = d[off + 1];
    const b = d[off + 2];
    const rs = computeRedScoreRgb(r, g, b);
    const l = computeLuminanceRgb(r, g, b);

    // Layer 1: Black scale isolation (bright background stays clean white, non-red dark ink highlighted dark slate/blue)
    if (rs > 24) {
      out1.data[off] = 248;
      out1.data[off + 1] = 250;
      out1.data[off + 2] = 252;
      out1.data[off + 3] = 255;
    } else {
      const darkness = clamp((200 - l) * 1.45, 0, 255);
      const val = Math.round(255 - darkness);
      out1.data[off] = val;
      out1.data[off + 1] = val;
      out1.data[off + 2] = Math.min(255, val + 14);
      out1.data[off + 3] = 255;
    }

    // Layer 2: Red lines isolation (dim grayscale context + bright pure red extracted layer)
    if (rs > 20) {
      const strength = clamp(rs * 2.2, 60, 255);
      out2.data[off] = 225;
      out2.data[off + 1] = Math.round(255 - strength * 0.85);
      out2.data[off + 2] = Math.round(255 - strength * 0.88);
      out2.data[off + 3] = 255;
    } else {
      const pale = Math.round(230 + (l / 255) * 25);
      out2.data[off] = pale;
      out2.data[off + 1] = pale;
      out2.data[off + 2] = pale;
      out2.data[off + 3] = 255;
    }
  }

  ctx1.putImageData(out1, 0, 0);
  ctx2.putImageData(out2, 0, 0);

  return {
    layer1ScaleDataUrl: c1.toDataURL('image/png'),
    layer2RedDataUrl: c2.toDataURL('image/png'),
  };
}
