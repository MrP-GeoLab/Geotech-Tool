import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header as DocxHeader,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { APP_VERSION } from '../constants/version';
import {
  GroupedPositionTableSpec,
  ProjectReportDraft,
  ReportChartSpec,
  ReportLocationPlanSpec,
  ReportSectionDraft,
  TellTaleCrosshairGaugeSpec,
} from '../types/projectReport';
import { formatCadenceLabel } from './projectReportEngine';
import { ExportResult, saveOrShareFile } from './fileExport';

const DEFAULT_LOGO_PATH = '/assets/aistudio/Logo2_6e3aa37c.jpg';
const TEAL_HEX = '009EA3';
const TEAL_CSS = '#009EA3';
const TEAL_RGB: [number, number, number] = [0, 158, 163];

interface ResolvedLogo {
  dataUrl: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  isDefault: boolean;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function resolveReportLogo(
  draft: ProjectReportDraft
): Promise<ResolvedLogo | null> {
  if (typeof document === 'undefined') return null;
  const custom = draft.cover.customLogoDataUrl?.trim();
  const isDefault = !custom && draft.cover.useDefaultLogo;
  const src = custom ? custom : draft.cover.useDefaultLogo ? DEFAULT_LOGO_PATH : '';
  if (!src) return null;

  try {
    let loadUrl = src;
    let revokeLater = false;
    if (!src.startsWith('data:')) {
      const res = await fetch(src);
      if (!res.ok) return null;
      const blob = await res.blob();
      loadUrl = URL.createObjectURL(blob);
      revokeLater = true;
    }

    try {
      return await new Promise<ResolvedLogo | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, img.naturalWidth);
          canvas.height = Math.max(1, img.naturalHeight);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.fillStyle = isDefault ? TEAL_CSS : '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/png');
          const bytes = dataUrlToUint8Array(dataUrl);
          if (!bytes) {
            resolve(null);
            return;
          }
          resolve({
            dataUrl,
            bytes,
            width: canvas.width,
            height: canvas.height,
            isDefault,
          });
        };
        img.onerror = () => resolve(null);
        img.src = loadUrl;
      });
    } finally {
      if (revokeLater) URL.revokeObjectURL(loadUrl);
    }
  } catch {
    return null;
  }
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof document === 'undefined' || !src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates the wide UnEarthed Geotechnical teal banner (matching PDF 1 & PDF 2 Page 1 and header badges).
 */
async function renderBrandBannerToPng(
  logo: ResolvedLogo | null,
  companyLabel = 'UNEARTHED',
  subLabel = 'GEOTECHNICAL',
  compact = false
): Promise<{ dataUrl: string; bytes: Uint8Array; width: number; height: number } | null> {
  if (typeof document === 'undefined') return null;
  const W = compact ? 520 : 1400;
  const H = compact ? 150 : 380;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (logo && !logo.isDefault) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    const img = await loadImageElement(logo.dataUrl);
    if (img) {
      const scale = Math.min((W - 24) / img.width, (H - 16) / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
  } else {
    ctx.fillStyle = TEAL_CSS;
    ctx.fillRect(0, 0, W, H);

    const iconH = compact ? 124 : 316;
    const iconW = logo ? (logo.width / Math.max(1, logo.height)) * iconH : iconH * 0.78;
    const startX = compact ? 22 : 56;
    const iconY = (H - iconH) / 2;

    if (logo) {
      const img = await loadImageElement(logo.dataUrl);
      if (img) {
        ctx.drawImage(img, startX, iconY, iconW, iconH);
      }
    }

    const textX = startX + iconW + (compact ? 18 : 54);
    ctx.fillStyle = '#0A0A0A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 ${compact ? 58 : 156}px "Arial Black", "Segoe UI", Arial, sans-serif`;
    ctx.fillText(companyLabel, textX, compact ? 84 : 218);

    ctx.font = `700 ${compact ? 22 : 58}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(subLabel, textX + (compact ? 2 : 6), compact ? 118 : 302);
  }

  const dataUrl = canvas.toDataURL('image/png');
  const bytes = dataUrlToUint8Array(dataUrl);
  if (!bytes) return null;
  return { dataUrl, bytes, width: W, height: H };
}

function sanitizePdfText(input: string): string {
  return String(input ?? '')
    .replace(/\u2014/g, ' - ')
    .replace(/\u2013/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2022/g, '-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2192/g, '->')
    .replace(/\u0394/g, 'Delta ')
    .replace(/\u2212/g, '-')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00B0/g, ' deg')
    .replace(/\u00B2/g, '^2')
    .replace(/\u2082/g, '2')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\n\r\t]/g, '');
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Renders a crisp high-DPI chart PNG matching the UnEarthed template aesthetic
 * (centered title, optional top-right teal badge, solid line+dot series, angled dates, horizontal legend).
 */
export function renderReportChartToPng(
  chart: ReportChartSpec,
  options?: { unearthedStyle?: boolean; compactBadgeDataUrl?: string | null }
): string | null {
  if (typeof document === 'undefined' || chart.xLabels.length === 0) {
    return null;
  }

  const allValues: number[] = [];
  for (const s of chart.series) {
    for (const v of s.values) {
      if (v !== null && Number.isFinite(v)) allValues.push(v);
    }
  }
  if (chart.referenceValue !== undefined && Number.isFinite(chart.referenceValue)) {
    allValues.push(chart.referenceValue);
  }
  if (chart.zeroLine) allValues.push(0);
  if (allValues.length === 0) return null;

  let minV = Math.min(...allValues);
  let maxV = Math.max(...allValues);
  if (Math.abs(maxV - minV) < 1e-6) {
    minV -= 2;
    maxV += 2;
  } else {
    const pad = (maxV - minV) * 0.16;
    minV = minV >= 0 && chart.type === 'bar' && !chart.zeroLine ? 0 : minV - pad;
    maxV += pad;
  }

  const unearthed = options?.unearthedStyle ?? true;
  const W = 1360;
  const H = unearthed ? 680 : 560;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Header
  if (unearthed) {
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    if (chart.siteTitle && !chart.title.toLowerCase().includes(chart.siteTitle.toLowerCase())) {
      ctx.fillText(chart.siteTitle, W / 2, 42);
      ctx.fillText(chart.title, W / 2, 74);
    } else {
      ctx.fillText(chart.title, W / 2, 54);
    }
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(chart.title, 78, 38);
    ctx.fillStyle = '#64748B';
    ctx.font = '14px "Segoe UI", Arial, sans-serif';
    ctx.fillText(chart.subtitle, 78, 60);
  }

  const plotL = 96;
  const plotR = W - 44;
  const plotT = unearthed ? 104 : 92;
  const plotB = unearthed ? H - 180 : H - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;

  const yToPx = (val: number) =>
    plotB - ((val - minV) / Math.max(1e-6, maxV - minV)) * plotH;

  // Grid & Y labels
  const gridSteps = 6;
  ctx.font = '15px "Segoe UI", Arial, sans-serif';
  for (let i = 0; i <= gridSteps; i += 1) {
    const val = minV + ((maxV - minV) * i) / gridSteps;
    const py = yToPx(val);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(plotL, py);
    ctx.lineTo(plotR, py);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    const labelStr =
      Math.abs(maxV - minV) >= 20
        ? val.toFixed(0)
        : Math.abs(maxV - minV) >= 4
          ? val.toFixed(1)
          : val.toFixed(2);
    ctx.fillText(labelStr, plotL - 12, py + 5);
  }

  // Zero line highlight
  if (minV <= 0 && maxV >= 0) {
    const zy = yToPx(0);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(plotL, zy);
    ctx.lineTo(plotR, zy);
    ctx.stroke();
  }

  // Reference threshold line
  if (chart.referenceValue !== undefined && Number.isFinite(chart.referenceValue)) {
    const ry = yToPx(chart.referenceValue);
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(plotL, ry);
    ctx.lineTo(plotR, ry);
    ctx.stroke();
    ctx.restore();
    if (chart.referenceLabel) {
      ctx.fillStyle = '#B91C1C';
      ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(chart.referenceLabel, plotR - 6, ry - 6);
    }
  }

  // Data series
  const count = chart.xLabels.length;
  if (chart.type === 'bar') {
    const groupW = plotW / Math.max(1, count);
    const seriesCount = Math.max(1, chart.series.length);
    const usableW = Math.min(groupW * 0.72, 66 * seriesCount);
    const barW = Math.max(8, usableW / seriesCount - 3);
    const baseLineY = minV <= 0 && maxV >= 0 ? yToPx(0) : plotB;

    for (let i = 0; i < count; i += 1) {
      const groupCenter = plotL + groupW * i + groupW / 2;
      const startX = groupCenter - (barW * seriesCount + (seriesCount - 1) * 3) / 2;
      chart.series.forEach((s, sIdx) => {
        const val = s.values[i];
        if (val === null || !Number.isFinite(val)) return;
        const py = yToPx(val);
        ctx.fillStyle = s.color;
        ctx.fillRect(
          startX + sIdx * (barW + 3),
          Math.min(py, baseLineY),
          barW,
          Math.max(2, Math.abs(baseLineY - py))
        );
      });
    }
  } else {
    const stepX = count > 1 ? plotW / (count - 1) : 0;
    chart.series.forEach((s) => {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = unearthed ? 3.8 : 2.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < count; i += 1) {
        const val = s.values[i];
        if (val === null || !Number.isFinite(val)) {
          started = false;
          continue;
        }
        const px = count > 1 ? plotL + stepX * i : plotL + plotW / 2;
        const py = yToPx(val);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();

      ctx.fillStyle = s.color;
      for (let i = 0; i < count; i += 1) {
        const val = s.values[i];
        if (val === null || !Number.isFinite(val)) continue;
        const px = count > 1 ? plotL + stepX * i : plotL + plotW / 2;
        const py = yToPx(val);
        ctx.beginPath();
        ctx.arc(px, py, unearthed ? 6 : 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // X Axis labels (angled when dense or unearthed template)
  const labelStride = count > 16 ? Math.ceil(count / 16) : 1;
  ctx.fillStyle = '#334155';
  ctx.font = '14px "Segoe UI", Arial, sans-serif';
  const rotateLabels = unearthed && count >= 5;
  for (let i = 0; i < count; i += labelStride) {
    const px =
      chart.type === 'bar'
        ? plotL + (plotW / count) * i + plotW / count / 2
        : count > 1
          ? plotL + (plotW / (count - 1)) * i
          : plotL + plotW / 2;
    const rawLbl = chart.xLabels[i] || '';
    const trimmed = rawLbl.length > 14 ? `${rawLbl.slice(0, 12)}..` : rawLbl;

    if (rotateLabels) {
      ctx.save();
      ctx.translate(px, plotB + 12);
      ctx.rotate(-Math.PI / 4);
      ctx.textAlign = 'right';
      ctx.fillText(trimmed, 0, 5);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(trimmed, px, plotB + 26);
    }
  }

  if (unearthed) {
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Date', plotL + plotW / 2, plotB + (rotateLabels ? 96 : 58));
  }

  // Y Axis label
  ctx.save();
  ctx.translate(28, plotT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(chart.yLabel, 0, 0);
  ctx.restore();

  // Horizontal Legend Row with line+dot swatch (matching PDF 1 & PDF 2)
  const legendTopY = unearthed ? H - 56 : H - 24;
  if (unearthed && chart.legendTitle) {
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(chart.legendTitle, plotL, legendTopY - 24);
  }

  const perRow = Math.max(1, Math.min(chart.series.length, unearthed ? 8 : 6));
  const rowItemW = plotW / perRow;
  ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';

  chart.series.slice(0, 16).forEach((s, idx) => {
    const r = Math.floor(idx / perRow);
    const c = idx % perRow;
    const lx = plotL + c * rowItemW;
    const ly = legendTopY + r * 24;
    if (ly > H - 10) return;

    ctx.strokeStyle = s.color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(lx, ly - 5);
    ctx.lineTo(lx + 26, ly - 5);
    ctx.stroke();

    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(lx + 13, ly - 5, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1E293B';
    ctx.fillText(s.label.slice(0, 14), lx + 32, ly);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Generates a high-resolution CAD-style Location Plan PNG (matching PDF 1 pp. 9-11 & PDF 2 p. 4).
 */
export async function renderLocationPlanToPng(
  plan: ReportLocationPlanSpec,
  badgeDataUrl?: string | null
): Promise<string | null> {
  if (typeof document === 'undefined' || plan.points.length === 0) return null;

  const W = 1600;
  const H = 960;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, W - 8, H - 8);

  // Underlined Title
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  const titleY = 58;
  ctx.fillText(plan.title, W / 2, titleY);
  const titleW = ctx.measureText(plan.title).width;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - titleW / 2, titleY + 6);
  ctx.lineTo(W / 2 + titleW / 2, titleY + 6);
  ctx.stroke();

  // Top-right badge
  if (badgeDataUrl) {
    const bImg = await loadImageElement(badgeDataUrl);
    if (bImg) {
      const bh = 68;
      const bw = (bImg.width / Math.max(1, bImg.height)) * bh;
      ctx.drawImage(bImg, W - bw - 22, 18, bw, bh);
    }
  }

  // Compute world bounds
  const xs = plan.points.map((p) => p.x);
  const ys = plan.points.map((p) => p.y);
  for (const ln of plan.lines) {
    xs.push(ln.x1, ln.x2);
    ys.push(ln.y1, ln.y2);
  }
  if (plan.backgroundBounds) {
    xs.push(plan.backgroundBounds.minE, plan.backgroundBounds.maxE);
    ys.push(plan.backgroundBounds.minN, plan.backgroundBounds.maxN);
  }
  let minX = Math.min(...xs);
  let maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  minX -= spanX * 0.14;
  maxX += spanX * 0.14;
  minY -= spanY * 0.14;
  maxY += spanY * 0.14;

  const areaL = 220;
  const areaR = W - 90;
  const areaT = 110;
  const areaB = H - 70;
  const areaW = areaR - areaL;
  const areaH = areaB - areaT;
  const scale = Math.min(areaW / (maxX - minX), areaH / (maxY - minY));
  const offX = areaL + (areaW - (maxX - minX) * scale) / 2;
  const offY = areaT + (areaH - (maxY - minY) * scale) / 2;

  const toPx = (x: number, y: number): [number, number] => [
    offX + (x - minX) * scale,
    areaB - (y - minY) * scale - (areaH - (maxY - minY) * scale) / 2,
  ];

  // Optional georeferenced background sketch
  if (plan.backgroundDataUrl && plan.backgroundBounds) {
    const bgImg = await loadImageElement(plan.backgroundDataUrl);
    if (bgImg) {
      const [bx1, by1] = toPx(plan.backgroundBounds.minE, plan.backgroundBounds.maxN);
      const [bx2, by2] = toPx(plan.backgroundBounds.maxE, plan.backgroundBounds.minN);
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(bgImg, bx1, by1, Math.max(1, bx2 - bx1), Math.max(1, by2 - by1));
      ctx.restore();
    }
  } else {
    // Subtle CAD grid
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1;
    for (let gx = areaL; gx <= areaR; gx += 80) {
      ctx.beginPath();
      ctx.moveTo(gx, areaT);
      ctx.lineTo(gx, areaB);
      ctx.stroke();
    }
    for (let gy = areaT; gy <= areaB; gy += 80) {
      ctx.beginPath();
      ctx.moveTo(areaL, gy);
      ctx.lineTo(areaR, gy);
      ctx.stroke();
    }
  }

  // Structure lines (green walls matching PDF 1)
  for (const ln of plan.lines) {
    const [x1, y1] = toPx(ln.x1, ln.y1);
    const [x2, y2] = toPx(ln.x2, ln.y2);
    ctx.strokeStyle = ln.color || '#16A34A';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Points (circle-cross survey markers matching PDF 2 p.4 + destroyed/obstructed callouts)
  for (const pt of plan.points) {
    const [px, py] = toPx(pt.x, pt.y);
    const isDestroyed = pt.kind === 'destroyed';
    const isObstructed = pt.kind === 'obstructed';
    const isTellTale = pt.kind === 'telltale';

    if (isTellTale) {
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const col = isDestroyed ? '#DC2626' : isObstructed ? '#D97706' : '#15803D';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crosshairs through circle
      ctx.beginPath();
      ctx.moveTo(px - 11, py - 11);
      ctx.lineTo(px + 11, py + 11);
      ctx.moveTo(px + 11, py - 11);
      ctx.lineTo(px - 11, py + 11);
      ctx.stroke();
    }

    ctx.fillStyle = isDestroyed ? '#DC2626' : '#0F172A';
    ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(pt.label, px + 14, py - 6);
    if (isDestroyed) {
      ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
      ctx.fillText('Destroyed', px + 14, py + 14);
    } else if (isObstructed) {
      ctx.fillStyle = '#B45309';
      ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
      ctx.fillText('Obstructed', px + 14, py + 14);
    }
  }

  // Tall North Arrow on left
  const nx = 92;
  const nyTop = 100;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(nx, nyTop + 170);
  ctx.lineTo(nx, nyTop);
  ctx.lineTo(nx - 22, nyTop + 150);
  ctx.lineTo(nx, nyTop + 150);
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, nyTop + 215);

  // Compact Legend
  const legX = 32;
  let legY = H - 150;
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText('Legend', legX, legY);
  legY += 28;

  const drawLegSymbol = (color: string, text: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(legX + 9, legY - 5, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(legX + 1, legY - 13);
    ctx.lineTo(legX + 17, legY + 3);
    ctx.moveTo(legX + 17, legY - 13);
    ctx.lineTo(legX + 1, legY + 3);
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = '14px "Segoe UI", Arial, sans-serif';
    ctx.fillText(text, legX + 28, legY);
    legY += 26;
  };
  drawLegSymbol('#15803D', 'Monitoring point');
  if (plan.points.some((p) => p.kind === 'destroyed')) {
    drawLegSymbol('#DC2626', 'Destroyed');
  }
  if (plan.points.some((p) => p.kind === 'obstructed')) {
    drawLegSymbol('#D97706', 'Obstructed');
  }
  if (plan.points.some((p) => p.kind === 'telltale')) {
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.arc(legX + 9, legY - 5, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = '14px "Segoe UI", Arial, sans-serif';
    ctx.fillText('Tell-tale position', legX + 28, legY);
  }

  return canvas.toDataURL('image/png');
}

/**
 * Renders one Tell-Tale Crack Gauge row (thumbnail + side-by-side Date/Temp boxes + crosshair '+' diagrams)
 * matching PDF 2 page 11.
 */
export async function renderTellTaleCrosshairRowToPng(
  gauge: TellTaleCrosshairGaugeSpec
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const W = 1560;
  const H = 310;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Heading
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 22px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(gauge.displayTitle, 16, 32);

  // Left Thumbnail Photo
  const thumbX = 16;
  const thumbY = 48;
  const thumbW = 360;
  const thumbH = 240;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
  ctx.strokeRect(thumbX, thumbY, thumbW, thumbH);

  const imgSrc = gauge.thumbnailPhotoDataUrl || gauge.baselinePhotoDataUrl;
  if (imgSrc) {
    const img = await loadImageElement(imgSrc);
    if (img) {
      const scale = Math.min(thumbW / img.width, thumbH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, thumbX + (thumbW - dw) / 2, thumbY + (thumbH - dh) / 2, dw, dh);
    }
  } else {
    ctx.fillStyle = '#64748B';
    ctx.font = '16px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No gauge photo attached', thumbX + thumbW / 2, thumbY + thumbH / 2);
  }

  // Right Side: Side-by-side epoch crosshair blocks
  const epochs = gauge.epochs.slice(0, 4);
  const startX = 430;
  const colW = 240;
  const gap = 36;

  epochs.forEach((ep, idx) => {
    const bx = startX + idx * (colW + gap);
    // Epoch label
    ctx.fillStyle = '#0F172A';
    ctx.font = '16px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ep.label, bx + colW / 2, 54);

    // Date / Temp 2-row mini table
    const tY = 64;
    const rowH = 30;
    const kW = 84;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, tY, colW, rowH * 2);
    ctx.beginPath();
    ctx.moveTo(bx, tY + rowH);
    ctx.lineTo(bx + colW, tY + rowH);
    ctx.moveTo(bx + kW, tY);
    ctx.lineTo(bx + kW, tY + rowH * 2);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '15px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Date', bx + kW / 2, tY + 20);
    ctx.fillText(ep.dateText || '—', bx + kW + (colW - kW) / 2, tY + 20);
    ctx.fillText('Temp:', bx + kW / 2, tY + rowH + 20);
    ctx.fillText(ep.tempText || '—', bx + kW + (colW - kW) / 2, tY + rowH + 20);

    // Crosshair '+' diagram
    const cx = bx + colW / 2;
    const cy = 220;
    const hArm = 104;
    const vArm = 62;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - hArm, cy);
    ctx.lineTo(cx + hArm, cy);
    ctx.moveTo(cx, cy - vArm);
    ctx.lineTo(cx, cy + vArm);
    ctx.stroke();

    // 4 quadrant/axis readings
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
    // Top (above center-left, matching PDF 2)
    ctx.textAlign = 'right';
    ctx.fillText(ep.topMm || '0', cx - 10, cy - vArm + 22);
    // Bottom
    ctx.fillText(ep.bottomMm || '0', cx - 10, cy + vArm - 4);
    // Left
    ctx.textAlign = 'left';
    ctx.fillText(ep.leftMm || '0', cx - hArm + 2, cy - 10);
    // Right
    ctx.textAlign = 'right';
    ctx.fillText(ep.rightMm || '0', cx + hArm - 2, cy - 10);
  });

  return canvas.toDataURL('image/png');
}

function getSafeFilenameStem(draft: ProjectReportDraft): string {
  const proj = draft.projectName
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const cad = draft.cover.cadence;
  const rev = draft.cover.revision.replace(/[^a-zA-Z0-9]+/g, '') || '00';
  const dateTag = draft.cover.issueDate || new Date().toISOString().slice(0, 10);
  return `${proj || 'Project'}_${cad}_Report_${rev}_${dateTag}`;
}

function buildTocEntries(
  draft: ProjectReportDraft
): Array<{ num: string; title: string; key: string }> {
  const entries: Array<{ num: string; title: string; key: string }> = [];
  let idx = 1;
  if (draft.flags.includeSurveySchedule && draft.scheduleRows.some((r) => r.included)) {
    entries.push({ num: String(idx), title: 'Survey Schedule and Notes', key: 'sched' });
    idx += 1;
  }
  if (draft.flags.includeExecutiveSummary) {
    entries.push({ num: String(idx), title: 'Executive Summary', key: 'exec' });
    idx += 1;
  }
  const activeSections = draft.sections.filter((s) => s.included);
  for (const sec of activeSections) {
    entries.push({ num: String(idx), title: sec.title, key: sec.key });
    idx += 1;
  }
  if (draft.flags.includeRecommendations && draft.recommendations.length > 0) {
    entries.push({ num: String(idx), title: 'Conclusions & Recommendations', key: 'rec' });
    idx += 1;
  }
  if (draft.flags.includeSignOff) {
    entries.push({ num: String(idx), title: 'Document Control & Sign-Off', key: 'sign' });
  }
  return entries;
}

/**
 * Draws the compact top-right UnEarthed company/site/job block + logo thumbnail on interior PDF pages.
 */
function drawUnearthedRunningHeader(
  pdf: jsPDF,
  draft: ProjectReportDraft,
  badgeDataUrl: string | null,
  pageW: number,
  marginX: number,
  extraSubtitle?: string
) {
  const badgeW = 28;
  const badgeH = 8.2;
  const bx = pageW - marginX - badgeW;
  const by = 6.5;

  if (badgeDataUrl) {
    pdf.addImage(badgeDataUrl, 'PNG', bx, by, badgeW, badgeH);
  } else {
    pdf.setFillColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
    pdf.rect(bx, by, badgeW, badgeH, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text('UNEARTHED', bx + badgeW / 2, by + 5.2, { align: 'center' });
  }

  const tx = bx - 2.5;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.2);
  pdf.setTextColor(15, 23, 42);
  pdf.text(sanitizePdfText(draft.cover.companyName || 'UnEarthed Geotechnical Associates Ltd'), tx, 8.6, { align: 'right' });
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6);
  pdf.setTextColor(51, 65, 85);
  pdf.text(sanitizePdfText(draft.cover.siteLocation || draft.projectName), tx, 11.4, { align: 'right' });
  const jobLine = extraSubtitle
    ? `Job No.${draft.cover.jobNumber || '-'}  |  ${extraSubtitle}`
    : `Job No.${draft.cover.jobNumber || '-'}`;
  pdf.text(sanitizePdfText(jobLine), tx, 14.2, { align: 'right' });
}

/**
 * Draws the multi-row grouped 3D Position Monitoring spreadsheet table on an A4 Landscape PDF page.
 */
function renderGroupedPositionTablePdf(
  pdf: jsPDF,
  spec: GroupedPositionTableSpec,
  draft: ProjectReportDraft,
  badgeDataUrl: string | null,
  startNewPage: (orientation: 'portrait' | 'landscape') => void,
  pageWRef: () => number,
  pageHRef: () => number
) {
  startNewPage('landscape');
  const pageW = pageWRef();
  const pageH = pageHRef();
  const marginX = 10;
  const usableW = pageW - marginX * 2;
  const bottomLimit = pageH - 12;

  const activeGroups = spec.groups.filter(
    (g) => g.included && g.rows.some((r) => r.included)
  );
  if (activeGroups.length === 0) return;

  // Calculate exact total columns & widths
  const epochs = spec.epochs;
  const showDesc = spec.includeDescriptionColumn;
  const baseCols = 3; // E, N, L
  const idCols = showDesc ? 2 : 1;
  const epochColCounts = epochs.map((ep) => (ep.showDiffToPrev ? 9 : 6));
  const totalCols = idCols + baseCols + epochColCounts.reduce((a, b) => a + b, 0);

  // Relative weights so coords get slightly more room than integer mm deltas
  const weights: number[] = [];
  weights.push(showDesc ? 1.3 : 1.65); // Point ID
  if (showDesc) weights.push(2.15); // Description
  weights.push(1.45, 1.45, 1.25); // Base E, N, Level
  epochs.forEach((ep) => {
    weights.push(1.45, 1.45, 1.2); // Target E, N, Level
    weights.push(0.72, 0.72, 0.78); // dE, dN, dElev (base)
    if (ep.showDiffToPrev) {
      weights.push(0.72, 0.72, 0.78); // dE, dN, dElev (prev)
    }
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const colWidths = weights.map((w) => (w / totalWeight) * usableW);
  const colX: number[] = [];
  let accX = marginX;
  for (const w of colWidths) {
    colX.push(accX);
    accX += w;
  }

  const drawPageTitleAndHeader = (): number => {
    drawUnearthedRunningHeader(pdf, draft, badgeDataUrl, pageW, marginX, 'Settlement Monitoring');

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(51, 65, 85);
    pdf.text(sanitizePdfText(spec.accuracyNote), marginX, 11);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(sanitizePdfText(spec.title), marginX, 18.5);

    let y = 21;
    const h1 = 4.6;
    const h2 = 4.2;
    const h3 = 4.2;
    const totalHdrH = h1 + h2 + h3;

    pdf.setDrawColor(15, 23, 42);
    pdf.setLineWidth(0.28);

    // Outer header frame
    pdf.setFillColor(255, 255, 255);
    pdf.rect(marginX, y, usableW, totalHdrH, 'FD');

    const drawSpanBox = (
      startCol: number,
      spanCols: number,
      boxY: number,
      boxH: number,
      label: string,
      bold = true,
      fill?: [number, number, number]
    ) => {
      const bx = colX[startCol];
      const bw = colWidths.slice(startCol, startCol + spanCols).reduce((a, b) => a + b, 0);
      if (fill) {
        pdf.setFillColor(fill[0], fill[1], fill[2]);
        pdf.rect(bx, boxY, bw, boxH, 'FD');
      } else {
        pdf.rect(bx, boxY, bw, boxH, 'S');
      }
      pdf.setFont('helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(totalCols > 24 ? 5.1 : 5.9);
      pdf.setTextColor(15, 23, 42);
      pdf.text(sanitizePdfText(label), bx + bw / 2, boxY + boxH * 0.68, { align: 'center' });
    };

    // Row 1 & 2 left ID cells
    drawSpanBox(0, 1, y, h1 + h2, showDesc ? 'Monitoring Point ID' : '', true);
    if (showDesc) {
      drawSpanBox(1, 1, y, h1 + h2, 'Description', true);
    }
    drawSpanBox(idCols, baseCols, y, h1, 'Average Base readings', true, [241, 245, 249]);
    drawSpanBox(idCols, baseCols, y + h1, h2, spec.baselineLabel, true);

    // Row 1 & 2 Epoch spans
    let cursor = idCols + baseCols;
    epochs.forEach((ep, eIdx) => {
      const cCount = epochColCounts[eIdx];
      drawSpanBox(cursor, 3, y, h1, 'Target Readings', true, [248, 250, 252]);
      drawSpanBox(cursor + 3, 3, y, h1, 'Diff to base (mm)', true, [241, 245, 249]);
      if (ep.showDiffToPrev) {
        drawSpanBox(cursor + 6, 3, y, h1, 'Diff to previous (mm)', true, [248, 250, 252]);
      }
      drawSpanBox(cursor, cCount, y + h1, h2, ep.dateText, true);
      cursor += cCount;
    });

    // Row 3 Column sub-headers
    const subLabels: string[] = [showDesc ? '' : 'Point'];
    if (showDesc) subLabels.push('');
    subLabels.push('Easting', 'Northing', 'Level');
    epochs.forEach((ep) => {
      subLabels.push('Easting', 'Northing', 'Level', 'dE', 'dN', 'dElev');
      if (ep.showDiffToPrev) subLabels.push('dE', 'dN', 'dElev');
    });

    for (let c = 0; c < totalCols; c += 1) {
      if (showDesc && c < 2) {
        pdf.rect(colX[c], y + h1 + h2, colWidths[c], h3, 'S');
      } else {
        drawSpanBox(c, 1, y + h1 + h2, h3, subLabels[c], true);
      }
    }

    return y + totalHdrH;
  };

  let y = drawPageTitleAndHeader();
  const rowH = totalCols > 24 ? 4.3 : 4.8;
  const fontSz = totalCols > 24 ? 4.7 : 5.5;

  for (const grp of activeGroups) {
    const incRows = grp.rows.filter((r) => r.included);
    if (incRows.length === 0) continue;

    // Group banner row (only when multi-group or titled explicitly)
    if (activeGroups.length > 1 || !showDesc) {
      if (y + rowH * 2 > bottomLimit) {
        startNewPage('landscape');
        y = drawPageTitleAndHeader();
      }
      pdf.setFillColor(241, 245, 249);
      pdf.setDrawColor(15, 23, 42);
      pdf.setLineWidth(0.2);
      pdf.rect(marginX, y, usableW, rowH + 0.4, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(fontSz + 0.6);
      pdf.setTextColor(15, 23, 42);
      pdf.text(sanitizePdfText(grp.title), marginX + 1.5, y + rowH - 0.8);
      y += rowH + 0.4;
    }

    for (const row of incRows) {
      if (y + rowH > bottomLimit) {
        startNewPage('landscape');
        y = drawPageTitleAndHeader();
      }

      pdf.setDrawColor(15, 23, 42);
      pdf.setLineWidth(0.18);

      const drawCellText = (colIdx: number, text: string, bold = false, align: 'center' | 'left' = 'center', fill?: [number, number, number]) => {
        if (fill) {
          pdf.setFillColor(fill[0], fill[1], fill[2]);
          pdf.rect(colX[colIdx], y, colWidths[colIdx], rowH, 'FD');
        } else {
          pdf.rect(colX[colIdx], y, colWidths[colIdx], rowH, 'S');
        }
        pdf.setFont('helvetica', bold ? 'bold' : 'normal');
        pdf.setFontSize(fontSz);
        pdf.setTextColor(15, 23, 42);
        const safe = sanitizePdfText(text);
        if (align === 'left') {
          pdf.text(safe.slice(0, 26), colX[colIdx] + 1, y + rowH * 0.68);
        } else {
          pdf.text(safe, colX[colIdx] + colWidths[colIdx] / 2, y + rowH * 0.68, { align: 'center' });
        }
      };

      const rowBg: [number, number, number] | undefined =
        row.status === 'alert'
          ? [254, 242, 242]
          : row.status === 'warning'
            ? [255, 251, 235]
            : undefined;

      drawCellText(0, row.pointId, true, 'center', rowBg);
      if (showDesc) {
        drawCellText(1, row.description, false, 'left', rowBg);
      }
      drawCellText(idCols, row.baseEasting, false, 'center', rowBg);
      drawCellText(idCols + 1, row.baseNorthing, false, 'center', rowBg);
      drawCellText(idCols + 2, row.baseLevel, false, 'center', rowBg);

      let cursor = idCols + baseCols;
      epochs.forEach((ep, eIdx) => {
        const cCount = epochColCounts[eIdx];
        const cell = row.epochs.find((ec) => ec.epochId === ep.id);
        if (!cell || cell.statusText) {
          const spanW = colWidths.slice(cursor, cursor + cCount).reduce((a, b) => a + b, 0);
          pdf.setFillColor(255, 255, 255);
          pdf.rect(colX[cursor], y, spanW, rowH, 'FD');
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(Math.max(4.3, fontSz - 0.5));
          pdf.setTextColor(71, 85, 105);
          pdf.text(
            sanitizePdfText(cell?.statusText || '—').slice(0, 36),
            colX[cursor] + spanW / 2,
            y + rowH * 0.68,
            { align: 'center' }
          );
        } else {
          drawCellText(cursor, cell.easting, false, 'center', rowBg);
          drawCellText(cursor + 1, cell.northing, false, 'center', rowBg);
          drawCellText(cursor + 2, cell.level, false, 'center', rowBg);
          drawCellText(cursor + 3, cell.dEBase, true, 'center', rowBg);
          drawCellText(cursor + 4, cell.dNBase, true, 'center', rowBg);
          drawCellText(cursor + 5, cell.dElevBase, true, 'center', rowBg);
          if (ep.showDiffToPrev) {
            drawCellText(cursor + 6, cell.dEPrev, false, 'center', rowBg);
            drawCellText(cursor + 7, cell.dNPrev, false, 'center', rowBg);
            drawCellText(cursor + 8, cell.dElevPrev, false, 'center', rowBg);
          }
        }
        cursor += cCount;
      });

      y += rowH;
    }
  }
}

// ============================================================================
// DELIVERABLE PDF GENERATOR (BOTH MANUAL SURVEY TEMPLATE & STANDARD MODE)
// ============================================================================

export async function exportProjectReportToPdf(
  draft: ProjectReportDraft
): Promise<ExportResult> {
  const logo = await resolveReportLogo(draft);
  const fullBanner = await renderBrandBannerToPng(logo, 'UNEARTHED', 'GEOTECHNICAL', false);
  const compactBadge = await renderBrandBannerToPng(logo, 'UNEARTHED', 'GEOTECHNICAL', true);
  const activeSections = draft.sections.filter((s) => s.included);
  const isManualTemplate = draft.cover.templateStyle === 'manual_survey';

  // Pre-render async Location Plan & Tell-Tale crosshair row PNGs once
  const planPngMap = new Map<string, string>();
  const crosshairPngMap = new Map<string, string>();
  for (const sec of activeSections) {
    if (draft.flags.includeLocationPlans && sec.locationPlans) {
      for (const plan of sec.locationPlans) {
        if (!plan.included) continue;
        const png = await renderLocationPlanToPng(plan, compactBadge?.dataUrl ?? null);
        if (png) planPngMap.set(plan.id, png);
      }
    }
    if (sec.tellTaleCrosshairGauges) {
      for (const g of sec.tellTaleCrosshairGauges) {
        if (!g.included) continue;
        const png = await renderTellTaleCrosshairRowToPng(g);
        if (png) crosshairPngMap.set(g.id, png);
      }
    }
  }

  const renderPdfPass = (
    knownPageMap: Map<string, number> | null
  ): { pdf: jsPDF; pageMap: Map<string, number> } => {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageMap = new Map<string, number>();
    let hasStarted = false;
    let curOrientation: 'portrait' | 'landscape' = 'portrait';

    const getW = () => pdf.internal.pageSize.getWidth();
    const getH = () => pdf.internal.pageSize.getHeight();
    const marginX = 16;
    let y = 24;

    const startPage = (orientation: 'portrait' | 'landscape' = 'portrait') => {
      if (!hasStarted) {
        if (orientation === 'landscape') {
          pdf.deletePage(1);
          pdf.addPage('a4', 'landscape');
        }
      } else {
        pdf.addPage('a4', orientation);
      }
      hasStarted = true;
      curOrientation = orientation;
      y = isManualTemplate ? 24 : 20;
    };

    const ensureSpace = (needed: number) => {
      if (y + needed > getH() - 16) {
        startPage(curOrientation);
      }
    };

    const writeWrapped = (
      raw: string,
      x: number,
      maxW: number,
      fontSize: number,
      lineH: number,
      style: 'normal' | 'bold' = 'normal',
      color: [number, number, number] = [30, 41, 59]
    ) => {
      pdf.setFont('helvetica', style);
      pdf.setFontSize(fontSize);
      pdf.setTextColor(color[0], color[1], color[2]);
      const lines = pdf.splitTextToSize(sanitizePdfText(raw), maxW) as string[];
      for (const ln of lines) {
        ensureSpace(lineH + 1);
        pdf.text(ln, x, y);
        y += lineH;
      }
    };

    // ---- 1. FRONT COVER ----
    if (draft.flags.includeFrontCover) {
      startPage('portrait');
      const pageW = getW();
      const contentW = pageW - marginX * 2;

      if (isManualTemplate) {
        // Large centered teal brand banner matching PDF 1 & PDF 2 Page 1
        if (fullBanner) {
          const bw = 158;
          const bh = (bw * fullBanner.height) / fullBanner.width;
          pdf.addImage(fullBanner.dataUrl, 'PNG', (pageW - bw) / 2, 46, bw, bh);
        }

        // Teal text stack (Client, Site, Report Title)
        let cy = 114;
        const leftX = 24;
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
        if (draft.cover.clientName) {
          pdf.setFontSize(13.5);
          pdf.text(sanitizePdfText(draft.cover.clientName), leftX, cy);
          cy += 11;
        }
        pdf.setFontSize(15);
        pdf.text(sanitizePdfText(draft.cover.siteLocation || draft.projectName), leftX, cy);
        cy += 13;
        pdf.setFontSize(14.5);
        const titleLines = pdf.splitTextToSize(sanitizePdfText(draft.cover.title), contentW - 14) as string[];
        for (const tl of titleLines) {
          pdf.text(tl, leftX, cy);
          cy += 7.5;
        }

        // Document Reference Number
        cy += 8;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(15, 23, 42);
        pdf.text(
          sanitizePdfText(`Document Reference Number : ${draft.cover.reportRef || '—'}`),
          leftX,
          cy
        );
        cy += 7;
        pdf.text('Document History:', leftX, cy);
        cy += 4;

        // Bordered Document History table (Revision | Date | Prepared by | Status)
        const histCols = [22, 26, 40, 42];
        const histW = histCols.reduce((a, b) => a + b, 0);
        const hdrH = 6.5;
        pdf.setDrawColor(15, 23, 42);
        pdf.setLineWidth(0.3);
        const headers = ['Revision', 'Date', 'Prepared by', 'Status'];
        let hx = leftX;
        headers.forEach((h, i) => {
          pdf.rect(hx, cy, histCols[i], hdrH, 'S');
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9);
          pdf.setTextColor(15, 23, 42);
          pdf.text(h, hx + histCols[i] / 2, cy + 4.5, { align: 'center' });
          hx += histCols[i];
        });
        cy += hdrH;

        const histRows =
          draft.cover.documentHistory.length > 0
            ? draft.cover.documentHistory
            : [
                {
                  id: 'fallback',
                  revision: draft.cover.revision,
                  date: draft.cover.issueDate,
                  preparedBy: draft.cover.preparedBy || '—',
                  status: draft.cover.documentStatus || 'Issued',
                },
              ];

        for (const hr of histRows) {
          const rh = draft.cover.preparedBySignatureDataUrl ? 18 : 13;
          let rx = leftX;
          histCols.forEach((cw) => {
            pdf.rect(rx, cy, cw, rh, 'S');
            rx += cw;
          });
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9);
          pdf.setTextColor(15, 23, 42);
          pdf.text(sanitizePdfText(hr.revision), leftX + histCols[0] / 2, cy + 5.2, { align: 'center' });
          pdf.text(sanitizePdfText(hr.date), leftX + histCols[0] + histCols[1] / 2, cy + 5.2, { align: 'center' });
          pdf.text(
            sanitizePdfText(hr.preparedBy || '—'),
            leftX + histCols[0] + histCols[1] + histCols[2] / 2,
            cy + 5.2,
            { align: 'center' }
          );
          if (draft.cover.preparedBySignatureDataUrl) {
            try {
              const fmt = draft.cover.preparedBySignatureDataUrl.includes('png') ? 'PNG' : 'JPEG';
              pdf.addImage(
                draft.cover.preparedBySignatureDataUrl,
                fmt,
                leftX + histCols[0] + histCols[1] + 9,
                cy + 6.8,
                22,
                9
              );
            } catch {
              // ignore bad signature image
            }
          }
          const stLines = pdf.splitTextToSize(sanitizePdfText(hr.status || ''), histCols[3] - 4) as string[];
          stLines.slice(0, 3).forEach((sln, sIdx) => {
            pdf.text(
              sln,
              leftX + histCols[0] + histCols[1] + histCols[2] + histCols[3] / 2,
              cy + 5.2 + sIdx * 4.2,
              { align: 'center' }
            );
          });
          cy += rh;
        }
        void histW;
      } else {
        // Standard Dark-Slate Hero Cover
        pdf.setFillColor(15, 23, 42);
        pdf.rect(0, 0, pageW, 92, 'F');
        pdf.setFillColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
        pdf.rect(0, 92, pageW, 3.5, 'F');

        if (logo) {
          pdf.setFillColor(255, 255, 255);
          pdf.roundedRect(marginX, 18, 28, 28, 3, 3, 'F');
          pdf.addImage(logo.dataUrl, 'PNG', marginX + 2, 20, 24, 24);
        }

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        pdf.setTextColor(186, 230, 253);
        pdf.text(
          sanitizePdfText(formatCadenceLabel(draft.cover.cadence).toUpperCase()),
          marginX,
          logo ? 57 : 32
        );
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(22);
        pdf.setTextColor(255, 255, 255);
        const titleLines = pdf.splitTextToSize(sanitizePdfText(draft.cover.title), contentW) as string[];
        let ty = logo ? 67 : 44;
        for (const tl of titleLines.slice(0, 2)) {
          pdf.text(tl, marginX, ty);
          ty += 9;
        }
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(11.5);
        pdf.setTextColor(203, 213, 225);
        pdf.text(sanitizePdfText(draft.cover.subtitle || ''), marginX, ty + 2);

        y = 114;
        pdf.setFillColor(248, 250, 252);
        pdf.setDrawColor(203, 213, 225);
        pdf.roundedRect(marginX, y, contentW, 66, 2, 2, 'FD');

        const metaRows: Array<[string, string]> = [
          ['Project / Contract', draft.cover.contractName || draft.projectName],
          ['Client', draft.cover.clientName || '—'],
          ['Report Reference', draft.cover.reportRef || '—'],
          ['Revision & Issue Date', `${draft.cover.revision}  |  ${draft.cover.issueDate}`],
          [
            'Reporting Period',
            draft.cover.periodFrom && draft.cover.periodTo
              ? `${draft.cover.periodFrom} to ${draft.cover.periodTo}`
              : draft.cover.issueDate,
          ],
          ['Included Chapters', `${activeSections.length} instrumentation / documentation module(s)`],
        ];
        let my = y + 10;
        for (const [k, v] of metaRows) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9.5);
          pdf.setTextColor(71, 85, 105);
          pdf.text(k, marginX + 6, my);
          pdf.setFont('helvetica', 'normal');
          pdf.setTextColor(15, 23, 42);
          pdf.text(sanitizePdfText(v), marginX + 58, my);
          pdf.setDrawColor(226, 232, 240);
          pdf.line(marginX + 6, my + 3, marginX + contentW - 6, my + 3);
          my += 9.5;
        }
        pdf.setFontSize(8.5);
        pdf.setTextColor(100, 116, 139);
        pdf.text(`Generated by Geotechnical Installation Tool v${APP_VERSION}`, marginX, getH() - 18);
      }
    }

    // ---- 2. TABLE OF CONTENTS (Optional) ----
    const tocEntries = buildTocEntries(draft);
    if (draft.flags.includeTableOfContents && tocEntries.length > 0) {
      startPage('portrait');
      if (isManualTemplate) {
        drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, getW(), marginX);
      }
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(15);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Contents', marginX, y);
      y += 3;
      pdf.setDrawColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
      pdf.setLineWidth(0.7);
      pdf.line(marginX, y, marginX + 26, y);
      y += 8;

      for (const entry of tocEntries) {
        ensureSpace(9);
        const pNo = knownPageMap?.get(entry.key);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
        pdf.text(`${entry.num}.`, marginX, y);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(15, 23, 42);
        pdf.text(sanitizePdfText(entry.title), marginX + 9, y);
        if (pNo !== undefined) {
          pdf.setFont('helvetica', 'bold');
          pdf.setTextColor(71, 85, 105);
          pdf.text(String(pNo), getW() - marginX, y, { align: 'right' });
        }
        pdf.setDrawColor(226, 232, 240);
        pdf.setLineWidth(0.2);
        pdf.line(marginX, y + 2.5, getW() - marginX, y + 2.5);
        y += 8;
      }
    }

    // ---- 3. SURVEY SCHEDULE AND NOTES (Portrait — matching PDF 1 & PDF 2 Page 2) ----
    const activeSched = draft.scheduleRows.filter((r) => r.included);
    if (draft.flags.includeSurveySchedule && activeSched.length > 0) {
      startPage('portrait');
      pageMap.set('sched', pdf.getNumberOfPages());
      const pageW = getW();
      const contentW = pageW - marginX * 2;
      drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pageW, marginX);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Survey Schedule and Notes', marginX, 24);
      y = 32;

      const sCols = [26, 78, 42, contentW - 146];
      const sHeaders = ['Date', 'Survey', 'Weather', 'Surveyor(s)'];
      pdf.setDrawColor(15, 23, 42);
      pdf.setLineWidth(0.35);
      let sx = marginX;
      sHeaders.forEach((h, i) => {
        pdf.rect(sx, y, sCols[i], 6.2, 'S');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.8);
        pdf.text(h, sx + sCols[i] / 2, y + 4.3, { align: 'center' });
        sx += sCols[i];
      });
      y += 6.2;

      for (const row of activeSched) {
        const rh = 5.6;
        if (y + rh > getH() - 24) {
          startPage('portrait');
          drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pageW, marginX);
          y = 28;
        }
        let cx = marginX;
        const vals = [row.date, row.survey, row.weather, row.surveyor];
        vals.forEach((v, i) => {
          pdf.setDrawColor(15, 23, 42);
          pdf.setLineWidth(0.22);
          pdf.rect(cx, y, sCols[i], rh, 'S');
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8.2);
          pdf.setTextColor(15, 23, 42);
          const safe = sanitizePdfText(v).slice(0, i === 1 ? 48 : 26);
          if (i === 1) {
            pdf.text(safe, cx + 1.8, y + 3.9);
          } else {
            pdf.text(safe, cx + sCols[i] / 2, y + 3.9, { align: 'center' });
          }
          cx += sCols[i];
        });
        y += rh;
      }

      if (draft.cover.scheduleNotes.length > 0) {
        y += 7;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.8);
        pdf.setTextColor(15, 23, 42);
        pdf.text('Notes:', marginX, y);
        draft.cover.scheduleNotes.forEach((n, idx) => {
          pdf.text(sanitizePdfText(n), marginX + 26, y + idx * 5.2);
        });
        y += draft.cover.scheduleNotes.length * 5.2 + 4;
      }
    }

    // ---- 4. EXECUTIVE SUMMARY (Portrait — matching PDF 1 & PDF 2 Page 3) ----
    if (draft.flags.includeExecutiveSummary) {
      startPage('portrait');
      pageMap.set('exec', pdf.getNumberOfPages());
      const pageW = getW();
      const contentW = pageW - marginX * 2;

      if (isManualTemplate) {
        drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pageW, marginX);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(13);
        pdf.setTextColor(15, 23, 42);
        pdf.text('Executive Summary', pageW / 2, 22, { align: 'center' });
        y = 30;

        // Instrumentation Installed bullets
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text('Instrumentation Installed', marginX, y);
        y += 5.5;
        for (const bullet of draft.cover.instrumentationInstalledNotes) {
          if (!bullet.trim()) continue;
          writeWrapped(`- ${bullet}`, marginX, contentW, 8.6, 4.4, 'normal', [30, 41, 59]);
          y += 0.6;
        }
        y += 4;

        // Summary of Results heading
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(sanitizePdfText(draft.cover.summarySetHeading || 'Summary of Results'), marginX, y);
        y += 6.5;

        // Color-coded Green / Amber / Red Trigger Limit block
        if (draft.flags.includeTriggerLimits) {
          const triggers: Array<[string, string, [number, number, number]]> = [
            ['Green Trigger Limit', draft.cover.triggerLimits.green, [101, 163, 13]],
            ['Amber Trigger Limit', draft.cover.triggerLimits.amber, [217, 119, 6]],
            ['Red Trigger Limit', draft.cover.triggerLimits.red, [220, 38, 38]],
          ];
          for (const [label, val, col] of triggers) {
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8.6);
            pdf.setTextColor(col[0], col[1], col[2]);
            pdf.text(label, marginX + 34, y, { align: 'right' });
            pdf.setFont('helvetica', 'normal');
            pdf.setTextColor(30, 41, 59);
            pdf.text(sanitizePdfText(val || 'To be confirmed by the client'), marginX + 44, y);
            y += 4.6;
          }
          y += 5;
        }

        // Per-group summary blocks
        if (draft.groupSummaries.length > 0) {
          for (const gs of draft.groupSummaries) {
            ensureSpace(16);
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8.8);
            pdf.setTextColor(15, 23, 42);
            pdf.text(sanitizePdfText(gs.heading), marginX, y);
            y += 4.4;
            for (const line of gs.text.split('\n')) {
              if (!line.trim()) continue;
              writeWrapped(line, marginX, contentW, 8.5, 4.3, 'normal', [30, 41, 59]);
            }
            y += 3.5;
          }
        } else if (draft.executiveSummary.trim()) {
          writeWrapped(draft.executiveSummary, marginX, contentW, 8.8, 4.5, 'normal', [30, 41, 59]);
          y += 4;
        }

        // Instrumentation Equipment Specs block
        if (draft.flags.includeEquipmentSpecs && draft.cover.equipmentSpecs.length > 0) {
          y += 4;
          ensureSpace(24);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9.5);
          pdf.setTextColor(15, 23, 42);
          pdf.text('Instrumentation:', marginX, y);
          y += 6;
          for (const eq of draft.cover.equipmentSpecs) {
            ensureSpace(16);
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8.6);
            pdf.setTextColor(15, 23, 42);
            pdf.text(sanitizePdfText(eq.instrument), marginX, y);
            pdf.setFont('helvetica', 'normal');
            pdf.text(sanitizePdfText(eq.model), marginX + 36, y);
            y += 4.5;
            for (const sl of eq.specs.split('\n')) {
              if (!sl.trim()) continue;
              writeWrapped(sl, marginX + 36, contentW - 36, 8.2, 4.2, 'normal', [51, 65, 85]);
            }
            y += 3.5;
          }
        }
      } else {
        // Standard Executive Summary
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(15);
        pdf.setTextColor(15, 23, 42);
        pdf.text('1. Executive Summary', marginX, y);
        y += 3;
        pdf.setDrawColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
        pdf.setLineWidth(0.6);
        pdf.line(marginX, y, pageW - marginX, y);
        y += 7;

        if (draft.flags.includeKpiSummary && draft.kpis.length > 0) {
          const kw = contentW / draft.kpis.length - 2.25;
          draft.kpis.forEach((kpi, idx) => {
            const kx = marginX + idx * (kw + 3);
            const bg: [number, number, number] =
              kpi.status === 'alert' ? [254, 242, 242] : kpi.status === 'warning' ? [255, 251, 235] : [248, 250, 252];
            pdf.setFillColor(bg[0], bg[1], bg[2]);
            pdf.setDrawColor(203, 213, 225);
            pdf.roundedRect(kx, y, kw, 20, 1.5, 1.5, 'FD');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.5);
            pdf.setTextColor(71, 85, 105);
            pdf.text(sanitizePdfText(kpi.label), kx + 3.5, y + 6);
            pdf.setFontSize(14);
            pdf.setTextColor(15, 23, 42);
            pdf.text(sanitizePdfText(kpi.value), kx + 3.5, y + 13);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7);
            pdf.setTextColor(100, 116, 139);
            pdf.text(sanitizePdfText(kpi.context), kx + 3.5, y + 17.5);
          });
          y += 28;
        }
        writeWrapped(draft.executiveSummary, marginX, contentW, 10, 5.2, 'normal', [30, 41, 59]);
        y += 5;
        if (draft.keyFindings.length > 0) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(11);
          pdf.text('Key Instrumentation Findings', marginX, y);
          y += 5.5;
          for (const f of draft.keyFindings) {
            writeWrapped(`- ${f}`, marginX + 2, contentW - 2, 9.5, 4.8, 'normal', [51, 65, 85]);
            y += 1;
          }
        }
      }
    }

    // ---- 5. MODULE CHAPTERS ----
    let chapterIdx = draft.flags.includeExecutiveSummary ? 2 : 1;
    for (const sec of activeSections) {
      // Special Manual Template Rendering for 3D Prism Surveys
      if (isManualTemplate && sec.key === 'surveys_3d') {
        pageMap.set(sec.key, pdf.getNumberOfPages() + 1);

        // Grouped 3D Position Monitoring Table (Landscape)
        if (draft.flags.includeDataTables && sec.includeTables && sec.groupedPositionTable) {
          renderGroupedPositionTablePdf(
            pdf,
            sec.groupedPositionTable,
            draft,
            compactBadge?.dataUrl ?? null,
            startPage,
            getW,
            getH
          );
        }

        // Charts: 'stacked' (2 per portrait page) vs 'landscape' (1 per landscape page)
        if (draft.flags.includeGraphs && sec.includeGraphs && sec.charts.length > 0) {
          const stacked = sec.charts.filter((c) => c.layoutHint === 'stacked');
          const landscape = sec.charts.filter((c) => c.layoutHint !== 'stacked');

          for (let i = 0; i < stacked.length; i += 2) {
            startPage('portrait');
            const pW = getW();
            drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pW, marginX);
            const cW = pW - marginX * 2;
            const cH = (cW * 680) / 1360;
            const c1 = renderReportChartToPng(stacked[i], { unearthedStyle: true });
            if (c1) pdf.addImage(c1, 'PNG', marginX, 28, cW, cH);
            if (stacked[i + 1]) {
              const c2 = renderReportChartToPng(stacked[i + 1], { unearthedStyle: true });
              if (c2) pdf.addImage(c2, 'PNG', marginX, 28 + cH + 14, cW, cH);
            }
          }

          for (const ch of landscape) {
            startPage('landscape');
            const pW = getW();
            const pH = getH();
            drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pW, marginX);
            const cW = pW - 36;
            const cH = Math.min(pH - 42, (cW * 680) / 1360);
            const drawW = (cH * 1360) / 680;
            const png = renderReportChartToPng(ch, { unearthedStyle: true });
            if (png) pdf.addImage(png, 'PNG', (pW - drawW) / 2, 24, drawW, cH);
          }
        }

        // Location Plans (Landscape, 1 per page)
        if (draft.flags.includeLocationPlans && sec.locationPlans) {
          for (const plan of sec.locationPlans) {
            if (!plan.included) continue;
            const png = planPngMap.get(plan.id);
            if (!png) continue;
            startPage('landscape');
            const pW = getW();
            const pH = getH();
            const imgW = pW - 14;
            const imgH = (imgW * 960) / 1600;
            const fitH = Math.min(imgH, pH - 18);
            const fitW = (fitH * 1600) / 960;
            pdf.addImage(png, 'PNG', (pW - fitW) / 2, (pH - fitH) / 2, fitW, fitH);
          }
        }
        continue;
      }

      // Special Manual Template Rendering for Tell-Tale Crack Gauges
      if (isManualTemplate && sec.key === 'crack_meters') {
        pageMap.set(sec.key, pdf.getNumberOfPages() + 1);

        // Baseline Images (Portrait, 2 stacked per page — matching PDF 2 pp. 9-10)
        const basePhotos = sec.photos.filter((p) => p.kind === 'baseline');
        if (draft.flags.includeBaselineImages && basePhotos.length > 0) {
          for (let i = 0; i < basePhotos.length; i += 2) {
            startPage('portrait');
            const pW = getW();
            const imgMaxW = pW - 44;
            const imgMaxH = 104;
            [basePhotos[i], basePhotos[i + 1]].forEach((ph, slot) => {
              if (!ph) return;
              const slotTop = slot === 0 ? 22 : 148;
              pdf.setFont('helvetica', 'bold');
              pdf.setFontSize(11);
              pdf.setTextColor(15, 23, 42);
              pdf.text(sanitizePdfText(ph.caption), pW / 2, slotTop, { align: 'center' });
              try {
                const fmt = ph.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
                pdf.addImage(ph.dataUrl, fmt, (pW - imgMaxW) / 2, slotTop + 6, imgMaxW, imgMaxH, undefined, 'FAST');
              } catch {
                // skip unsupported photo
              }
            });
          }
        }

        // Crosshair Monitoring Sheet (Landscape — matching PDF 2 p. 11)
        const gauges = (sec.tellTaleCrosshairGauges ?? []).filter((g) => g.included);
        if (gauges.length > 0) {
          const perPage = 3;
          for (let i = 0; i < gauges.length; i += perPage) {
            startPage('landscape');
            const pW = getW();
            drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pW, marginX);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(6.5);
            pdf.setTextColor(51, 65, 85);
            pdf.text(
              sanitizePdfText(draft.cover.crackAccuracyNote || 'Absolute accuracy of horizontal and vertical readings: ±1mm'),
              14,
              12
            );
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(11);
            pdf.setTextColor(15, 23, 42);
            pdf.text('Tell-Tale Crack Gauge Monitoring', 14, 21);

            const chunk = gauges.slice(i, i + perPage);
            let gy = 28;
            const rowW = pW - 28;
            const rowH = (rowW * 310) / 1560;
            for (const g of chunk) {
              const png = crosshairPngMap.get(g.id);
              if (png) pdf.addImage(png, 'PNG', 14, gy, rowW, rowH);
              gy += rowH + 6;
            }
          }
        }
        continue;
      }

      // Standard / Multi-Module Chapter (MagEx, VWP, IPX, Levelling, Tunnel, DCP, Shift Reports)
      startPage('portrait');
      pageMap.set(sec.key, pdf.getNumberOfPages());
      const pageW = getW();
      const contentW = pageW - marginX * 2;
      if (isManualTemplate) {
        drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pageW, marginX);
      }

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.setTextColor(15, 23, 42);
      pdf.text(sanitizePdfText(`${chapterIdx}. ${sec.title}`), marginX, y);
      chapterIdx += 1;
      y += 2.5;
      pdf.setDrawColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
      pdf.setLineWidth(0.6);
      pdf.line(marginX, y, pageW - marginX, y);
      y += 5.5;

      if (sec.narrative.trim()) {
        writeWrapped(sec.narrative, marginX, contentW, 9.5, 4.8, 'normal', [30, 41, 59]);
        y += 4;
      }

      if (draft.flags.includeDataTables && sec.includeTables) {
        for (const tbl of sec.tables) {
          const rows = tbl.rows.filter((r) => r.included);
          if (rows.length === 0) continue;
          ensureSpace(18);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9.8);
          pdf.setTextColor(15, 23, 42);
          pdf.text(sanitizePdfText(tbl.title), marginX, y);
          y += 3.5;

          const colCount = tbl.columns.length;
          const colW = contentW / colCount;
          const drawHdr = () => {
            pdf.setFillColor(15, 23, 42);
            pdf.rect(marginX, y, contentW, 6.5, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.4);
            pdf.setTextColor(255, 255, 255);
            tbl.columns.forEach((col, cIdx) => {
              const align = tbl.alignments?.[cIdx] ?? 'left';
              const tx =
                align === 'right'
                  ? marginX + (cIdx + 1) * colW - 2
                  : align === 'center'
                    ? marginX + cIdx * colW + colW / 2
                    : marginX + cIdx * colW + 2;
              pdf.text(sanitizePdfText(col), tx, y + 4.4, { align });
            });
            y += 6.5;
          };
          drawHdr();

          rows.forEach((row, rIdx) => {
            const rh = 6;
            if (y + rh > getH() - 16) {
              startPage('portrait');
              drawHdr();
            }
            if (row.status === 'alert') {
              pdf.setFillColor(254, 242, 242);
              pdf.rect(marginX, y, contentW, rh, 'F');
            } else if (row.status === 'warning') {
              pdf.setFillColor(255, 251, 235);
              pdf.rect(marginX, y, contentW, rh, 'F');
            } else if (rIdx % 2 === 1) {
              pdf.setFillColor(248, 250, 252);
              pdf.rect(marginX, y, contentW, rh, 'F');
            }
            pdf.setDrawColor(226, 232, 240);
            pdf.setLineWidth(0.2);
            pdf.line(marginX, y + rh, marginX + contentW, y + rh);
            pdf.setFontSize(7.4);
            row.cells.forEach((cell, cIdx) => {
              const align = tbl.alignments?.[cIdx] ?? 'left';
              const tx =
                align === 'right'
                  ? marginX + (cIdx + 1) * colW - 2
                  : align === 'center'
                    ? marginX + cIdx * colW + colW / 2
                    : marginX + cIdx * colW + 2;
              pdf.setTextColor(30, 41, 59);
              pdf.setFont('helvetica', 'normal');
              const str = sanitizePdfText(cell);
              const maxChars = Math.max(8, Math.floor(colW / 1.7));
              pdf.text(str.length > maxChars ? `${str.slice(0, maxChars - 2)}..` : str, tx, y + 4.2, { align });
            });
            y += rh;
          });
          y += 5;
        }
      }

      if (draft.flags.includeGraphs && sec.includeGraphs) {
        for (const ch of sec.charts) {
          const png = renderReportChartToPng(ch, { unearthedStyle: isManualTemplate });
          if (!png) continue;
          const aspect = isManualTemplate ? 680 / 1360 : 560 / 1280;
          const imgH = contentW * aspect;
          ensureSpace(imgH + 6);
          pdf.addImage(png, 'PNG', marginX, y, contentW, imgH);
          y += imgH + 6;
        }
      }

      if (draft.flags.includeLocationPlans && sec.locationPlans) {
        for (const plan of sec.locationPlans) {
          if (!plan.included) continue;
          const png = planPngMap.get(plan.id);
          if (!png) continue;
          startPage('landscape');
          const pW = getW();
          const pH = getH();
          const fitH = Math.min(((pW - 14) * 960) / 1600, pH - 18);
          const fitW = (fitH * 1600) / 960;
          pdf.addImage(png, 'PNG', (pW - fitW) / 2, (pH - fitH) / 2, fitW, fitH);
        }
      }

      if (draft.flags.includeSitePhotos && sec.photos.length > 0) {
        ensureSpace(58);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.text('Site Photographs', marginX, y);
        y += 4;
        const pW = contentW / 2 - 2;
        const pH = 48;
        for (let i = 0; i < sec.photos.length; i += 2) {
          ensureSpace(pH + 10);
          for (let j = 0; j < 2; j += 1) {
            const photo = sec.photos[i + j];
            if (!photo) continue;
            const px = marginX + j * (pW + 4);
            try {
              const fmt = photo.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
              pdf.addImage(photo.dataUrl, fmt, px, y, pW, pH, undefined, 'FAST');
            } catch {
              // skip unsupported image
            }
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.5);
            pdf.setTextColor(71, 85, 105);
            pdf.text(sanitizePdfText(photo.caption.slice(0, 56)), px, y + pH + 3.8);
          }
          y += pH + 8;
        }
      }
    }

    // ---- 6. RECOMMENDATIONS (Optional) ----
    if (draft.flags.includeRecommendations && draft.recommendations.length > 0) {
      startPage('portrait');
      pageMap.set('rec', pdf.getNumberOfPages());
      const pageW = getW();
      const contentW = pageW - marginX * 2;
      if (isManualTemplate) {
        drawUnearthedRunningHeader(pdf, draft, compactBadge?.dataUrl ?? null, pageW, marginX);
      }
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.setTextColor(15, 23, 42);
      pdf.text(`${chapterIdx}. Conclusions & Recommendations`, marginX, y);
      chapterIdx += 1;
      y += 3;
      pdf.setDrawColor(TEAL_RGB[0], TEAL_RGB[1], TEAL_RGB[2]);
      pdf.setLineWidth(0.6);
      pdf.line(marginX, y, pageW - marginX, y);
      y += 8;
      draft.recommendations.forEach((rec, idx) => {
        writeWrapped(`${idx + 1}. ${rec}`, marginX, contentW, 9.8, 5, 'normal', [30, 41, 59]);
        y += 2;
      });
    }

    // ---- 7. SIGN-OFF (Optional) ----
    if (draft.flags.includeSignOff) {
      if (y > getH() - 65 || getW() > getH()) startPage('portrait');
      else y += 10;
      pageMap.set('sign', pdf.getNumberOfPages());
      const contentW = getW() - marginX * 2;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13);
      pdf.setTextColor(15, 23, 42);
      pdf.text(`${chapterIdx}. Document Control & Sign-Off`, marginX, y);
      y += 5;

      const signCols = [50, 55, 38, contentW - 143];
      pdf.setFillColor(15, 23, 42);
      pdf.rect(marginX, y, contentW, 7, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(255, 255, 255);
      let cx = marginX;
      ['Role', 'Name', 'Date', 'Signature'].forEach((h, i) => {
        pdf.text(h, cx + 3, y + 4.8);
        cx += signCols[i];
      });
      y += 7;
      [
        ['Prepared By', draft.cover.preparedBy || '—', draft.cover.issueDate],
        ['Checked By', draft.cover.checkedBy || '—', ''],
        ['Approved By', draft.cover.approvedBy || '—', ''],
      ].forEach(([role, name, dt]) => {
        pdf.setDrawColor(203, 213, 225);
        pdf.rect(marginX, y, contentW, 11, 'S');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(role, marginX + 3, y + 7);
        pdf.setFont('helvetica', 'normal');
        pdf.text(sanitizePdfText(name), marginX + signCols[0] + 3, y + 7);
        pdf.text(dt, marginX + signCols[0] + signCols[1] + 3, y + 7);
        y += 11;
      });
    }

    // Subtle footer page numbers (for Standard mode on all non-cover pages)
    if (!isManualTemplate) {
      const total = pdf.getNumberOfPages();
      for (let p = 1; p <= total; p += 1) {
        pdf.setPage(p);
        if (p === 1 && draft.flags.includeFrontCover) continue;
        const pW = pdf.internal.pageSize.getWidth();
        const pH = pdf.internal.pageSize.getHeight();
        pdf.setDrawColor(226, 232, 240);
        pdf.line(marginX, pH - 12, pW - marginX, pH - 12);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.8);
        pdf.setTextColor(100, 116, 139);
        pdf.text(sanitizePdfText(draft.cover.clientName || draft.projectName), marginX, pH - 7.5);
        pdf.text(`Page ${p} of ${total}`, pW - marginX, pH - 7.5, { align: 'right' });
      }
    }

    return { pdf, pageMap };
  };

  void drawRoundedRectPath;

  const firstPass = renderPdfPass(null);
  const finalPass = renderPdfPass(firstPass.pageMap);
  const bytes = new Uint8Array(finalPass.pdf.output('arraybuffer'));
  const filename = `${getSafeFilenameStem(draft)}.pdf`;

  return saveOrShareFile(bytes, filename, 'application/pdf', {
    category: 'other',
    projectId: draft.projectId,
    projectName: draft.projectName,
  });
}

// ============================================================================
// DELIVERABLE WORD (.DOCX) GENERATOR (MULTI-SECTION PORTRAIT + LANDSCAPE)
// ============================================================================

const DOCX_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: '334155',
};

const DOCX_CELL_BORDERS = {
  top: DOCX_BORDER,
  bottom: DOCX_BORDER,
  left: DOCX_BORDER,
  right: DOCX_BORDER,
};

function makeDocxHeaderCell(text: string, widthPct: number, bgHex = '0F172A', textColor = 'FFFFFF', size = 16): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: bgHex },
    verticalAlign: VerticalAlign.CENTER,
    borders: DOCX_CELL_BORDERS,
    margins: { top: 55, bottom: 55, left: 60, right: 60 },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text, bold: true, size, color: textColor, font: 'Calibri' })],
      }),
    ],
  });
}

function makeDocxDataCell(
  text: string,
  widthPct: number,
  align: 'left' | 'right' | 'center' = 'left',
  bgHex?: string,
  bold = false,
  color = '0F172A',
  size = 16,
  columnSpan?: number
): TableCell {
  return new TableCell({
    width: columnSpan ? undefined : { size: widthPct, type: WidthType.PERCENTAGE },
    columnSpan,
    shading: bgHex ? { type: ShadingType.CLEAR, color: 'auto', fill: bgHex } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    borders: DOCX_CELL_BORDERS,
    margins: { top: 45, bottom: 45, left: 55, right: 55 },
    children: [
      new Paragraph({
        alignment:
          align === 'right'
            ? AlignmentType.RIGHT
            : align === 'center'
              ? AlignmentType.CENTER
              : AlignmentType.LEFT,
        children: [new TextRun({ text, bold, size, color, font: 'Calibri' })],
      }),
    ],
  });
}

function buildDocxGroupedPositionTable(spec: GroupedPositionTableSpec): Table {
  const showDesc = spec.includeDescriptionColumn;
  const epochs = spec.epochs;
  const epochColCounts = epochs.map((ep) => (ep.showDiffToPrev ? 9 : 6));
  const totalCols = (showDesc ? 2 : 1) + 3 + epochColCounts.reduce((a, b) => a + b, 0);
  const pct = Math.max(2, Math.floor(100 / totalCols));

  const row1Cells: TableCell[] = [
    new TableCell({
      columnSpan: showDesc ? 2 : 1,
      borders: DOCX_CELL_BORDERS,
      verticalAlign: VerticalAlign.CENTER,
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: showDesc ? 'Monitoring Point' : '', bold: true, size: 12, font: 'Calibri' })] })],
    }),
    new TableCell({
      columnSpan: 3,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
      borders: DOCX_CELL_BORDERS,
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Average Base readings', bold: true, size: 12, font: 'Calibri' })] })],
    }),
  ];
  epochs.forEach((ep) => {
    row1Cells.push(
      new TableCell({
        columnSpan: 3,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
        borders: DOCX_CELL_BORDERS,
        children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Target Readings', bold: true, size: 12, font: 'Calibri' })] })],
      }),
      new TableCell({
        columnSpan: 3,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
        borders: DOCX_CELL_BORDERS,
        children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Diff to base (mm)', bold: true, size: 12, font: 'Calibri' })] })],
      })
    );
    if (ep.showDiffToPrev) {
      row1Cells.push(
        new TableCell({
          columnSpan: 3,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
          borders: DOCX_CELL_BORDERS,
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Diff to previous (mm)', bold: true, size: 12, font: 'Calibri' })] })],
        })
      );
    }
  });

  const row2Cells: TableCell[] = [
    new TableCell({
      columnSpan: showDesc ? 2 : 1,
      borders: DOCX_CELL_BORDERS,
      children: [new Paragraph({ children: [] })],
    }),
    new TableCell({
      columnSpan: 3,
      borders: DOCX_CELL_BORDERS,
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: spec.baselineLabel, bold: true, size: 11, font: 'Calibri' })] })],
    }),
  ];
  epochs.forEach((ep, i) => {
    row2Cells.push(
      new TableCell({
        columnSpan: epochColCounts[i],
        borders: DOCX_CELL_BORDERS,
        children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: ep.dateText, bold: true, size: 11, font: 'Calibri' })] })],
      })
    );
  });

  const row3Labels: string[] = showDesc ? ['ID', 'Description'] : ['Point'];
  row3Labels.push('Easting', 'Northing', 'Level');
  epochs.forEach((ep) => {
    row3Labels.push('Easting', 'Northing', 'Level', 'dE', 'dN', 'dElev');
    if (ep.showDiffToPrev) row3Labels.push('dE', 'dN', 'dElev');
  });

  const tableRows: TableRow[] = [
    new TableRow({ tableHeader: true, children: row1Cells }),
    new TableRow({ tableHeader: true, children: row2Cells }),
    new TableRow({
      tableHeader: true,
      children: row3Labels.map((lbl) => makeDocxDataCell(lbl, pct, 'center', 'FFFFFF', true, '0F172A', 11)),
    }),
  ];

  const activeGroups = spec.groups.filter((g) => g.included && g.rows.some((r) => r.included));
  for (const grp of activeGroups) {
    if (activeGroups.length > 1 || !showDesc) {
      tableRows.push(
        new TableRow({
          children: [
            makeDocxDataCell(grp.title, 100, 'left', 'F1F5F9', true, '0F172A', 12, totalCols),
          ],
        })
      );
    }
    for (const r of grp.rows.filter((x) => x.included)) {
      const cells: TableCell[] = [makeDocxDataCell(r.pointId, pct, 'center', undefined, true, '0F172A', 11)];
      if (showDesc) cells.push(makeDocxDataCell(r.description, pct, 'left', undefined, false, '0F172A', 11));
      cells.push(
        makeDocxDataCell(r.baseEasting, pct, 'center', undefined, false, '0F172A', 11),
        makeDocxDataCell(r.baseNorthing, pct, 'center', undefined, false, '0F172A', 11),
        makeDocxDataCell(r.baseLevel, pct, 'center', undefined, false, '0F172A', 11)
      );
      epochs.forEach((ep, eIdx) => {
        const ec = r.epochs.find((x) => x.epochId === ep.id);
        if (!ec || ec.statusText) {
          cells.push(
            makeDocxDataCell(ec?.statusText || '—', pct, 'center', undefined, true, '475569', 10, epochColCounts[eIdx])
          );
        } else {
          cells.push(
            makeDocxDataCell(ec.easting, pct, 'center', undefined, false, '0F172A', 11),
            makeDocxDataCell(ec.northing, pct, 'center', undefined, false, '0F172A', 11),
            makeDocxDataCell(ec.level, pct, 'center', undefined, false, '0F172A', 11),
            makeDocxDataCell(ec.dEBase, pct, 'center', undefined, true, '0F172A', 11),
            makeDocxDataCell(ec.dNBase, pct, 'center', undefined, true, '0F172A', 11),
            makeDocxDataCell(ec.dElevBase, pct, 'center', undefined, true, '0F172A', 11)
          );
          if (ep.showDiffToPrev) {
            cells.push(
              makeDocxDataCell(ec.dEPrev, pct, 'center', undefined, false, '0F172A', 11),
              makeDocxDataCell(ec.dNPrev, pct, 'center', undefined, false, '0F172A', 11),
              makeDocxDataCell(ec.dElevPrev, pct, 'center', undefined, false, '0F172A', 11)
            );
          }
        }
      });
      tableRows.push(new TableRow({ children: cells }));
    }
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows,
  });
}

export async function exportProjectReportToDocx(
  draft: ProjectReportDraft
): Promise<ExportResult> {
  const logo = await resolveReportLogo(draft);
  const fullBanner = await renderBrandBannerToPng(logo, 'UNEARTHED', 'GEOTECHNICAL', false);
  const compactBadge = await renderBrandBannerToPng(logo, 'UNEARTHED', 'GEOTECHNICAL', true);
  const activeSections: ReportSectionDraft[] = draft.sections.filter((s) => s.included);
  const isManualTemplate = draft.cover.templateStyle === 'manual_survey';

  const makeHeader = () =>
    new DocxHeader({
      children: [
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [
            new TextRun({
              text: `${draft.cover.companyName || 'UnEarthed Geotechnical Associates Ltd'}  |  ${
                draft.cover.siteLocation || draft.projectName
              }  |  Job No.${draft.cover.jobNumber || '-'}`,
              size: 14,
              color: '475569',
              font: 'Calibri',
            }),
          ],
        }),
      ],
    });

  const makeFooter = () =>
    new Footer({
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: `${draft.cover.clientName || draft.projectName}  ·  Page `,
              size: 14,
              color: '64748B',
              font: 'Calibri',
            }),
            new TextRun({ children: [PageNumber.CURRENT], size: 14, color: '64748B', font: 'Calibri' }),
            new TextRun({ text: ' of ', size: 14, color: '64748B', font: 'Calibri' }),
            new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: '64748B', font: 'Calibri' }),
          ],
        }),
      ],
    });

  type DocSectionDef = {
    orientation: (typeof PageOrientation)[keyof typeof PageOrientation];
    children: Array<Paragraph | Table>;
  };
  const docSections: DocSectionDef[] = [];

  // ---- PORTRAIT FRONT MATTER ----
  const frontChildren: Array<Paragraph | Table> = [];
  let hasFront = false;
  const frontBreak = () => {
    if (hasFront) frontChildren.push(new Paragraph({ children: [new PageBreak()] }));
    hasFront = true;
  };

  if (draft.flags.includeFrontCover) {
    hasFront = true;
    if (isManualTemplate && fullBanner) {
      frontChildren.push(
        new Paragraph({ spacing: { before: 1200, after: 600 }, alignment: AlignmentType.CENTER, children: [new ImageRun({ data: fullBanner.bytes, transformation: { width: 520, height: 141 }, type: 'png' })] }),
        new Paragraph({ spacing: { after: 180 }, children: [new TextRun({ text: draft.cover.clientName || '', bold: true, size: 28, color: TEAL_HEX, font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: draft.cover.siteLocation || draft.projectName, bold: true, size: 32, color: TEAL_HEX, font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 380 }, children: [new TextRun({ text: draft.cover.title, bold: true, size: 30, color: TEAL_HEX, font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: `Document Reference Number : ${draft.cover.reportRef}`, bold: true, size: 21, color: '0F172A', font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: 'Document History:', bold: true, size: 21, color: '0F172A', font: 'Calibri' })] }),
        new Table({
          width: { size: 90, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                makeDocxHeaderCell('Revision', 16, 'FFFFFF', '0F172A', 18),
                makeDocxHeaderCell('Date', 20, 'FFFFFF', '0F172A', 18),
                makeDocxHeaderCell('Prepared by', 30, 'FFFFFF', '0F172A', 18),
                makeDocxHeaderCell('Status', 34, 'FFFFFF', '0F172A', 18),
              ],
            }),
            ...(draft.cover.documentHistory.length > 0
              ? draft.cover.documentHistory
              : [{ id: 'h0', revision: draft.cover.revision, date: draft.cover.issueDate, preparedBy: draft.cover.preparedBy || '—', status: draft.cover.documentStatus }]
            ).map(
              (h) =>
                new TableRow({
                  children: [
                    makeDocxDataCell(h.revision, 16, 'center', undefined, false, '0F172A', 18),
                    makeDocxDataCell(h.date, 20, 'center', undefined, false, '0F172A', 18),
                    makeDocxDataCell(h.preparedBy, 30, 'center', undefined, false, '0F172A', 18),
                    makeDocxDataCell(h.status, 34, 'center', undefined, false, '0F172A', 18),
                  ],
                })
            ),
          ],
        })
      );
    } else {
      if (logo) {
        frontChildren.push(new Paragraph({ spacing: { after: 200 }, children: [new ImageRun({ data: logo.bytes, transformation: { width: 84, height: 84 }, type: 'png' })] }));
      }
      frontChildren.push(
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: formatCadenceLabel(draft.cover.cadence).toUpperCase(), bold: true, size: 20, color: TEAL_HEX, font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: draft.cover.title, bold: true, size: 46, color: '0F172A', font: 'Calibri' })] }),
        new Paragraph({ spacing: { after: 260 }, children: [new TextRun({ text: draft.cover.subtitle, size: 24, color: '475569', font: 'Calibri' })] })
      );
    }
  }

  // Survey Schedule & Notes
  const activeSched = draft.scheduleRows.filter((r) => r.included);
  if (draft.flags.includeSurveySchedule && activeSched.length > 0) {
    frontBreak();
    frontChildren.push(
      new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 180 }, children: [new TextRun({ text: 'Survey Schedule and Notes', bold: true, size: 28, color: '0F172A', font: 'Calibri' })] }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeDocxHeaderCell('Date', 16, 'FFFFFF', '0F172A', 18),
              makeDocxHeaderCell('Survey', 42, 'FFFFFF', '0F172A', 18),
              makeDocxHeaderCell('Weather', 24, 'FFFFFF', '0F172A', 18),
              makeDocxHeaderCell('Surveyor(s)', 18, 'FFFFFF', '0F172A', 18),
            ],
          }),
          ...activeSched.map(
            (r) =>
              new TableRow({
                children: [
                  makeDocxDataCell(r.date, 16, 'center', undefined, false, '0F172A', 17),
                  makeDocxDataCell(r.survey, 42, 'left', undefined, false, '0F172A', 17),
                  makeDocxDataCell(r.weather, 24, 'center', undefined, false, '0F172A', 17),
                  makeDocxDataCell(r.surveyor, 18, 'center', undefined, false, '0F172A', 17),
                ],
              })
          ),
        ],
      }),
      new Paragraph({ spacing: { before: 180, after: 60 }, children: [new TextRun({ text: 'Notes:', bold: true, size: 19, font: 'Calibri' })] }),
      ...draft.cover.scheduleNotes.map(
        (n) => new Paragraph({ indent: { left: 420 }, spacing: { after: 40 }, children: [new TextRun({ text: n, size: 18, font: 'Calibri' })] })
      )
    );
  }

  // Executive Summary
  if (draft.flags.includeExecutiveSummary) {
    frontBreak();
    frontChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: isManualTemplate ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 160 },
        children: [new TextRun({ text: 'Executive Summary', bold: true, size: 28, color: '0F172A', font: 'Calibri' })],
      })
    );

    if (isManualTemplate) {
      frontChildren.push(
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: 'Instrumentation Installed', bold: true, size: 21, font: 'Calibri' })] }),
        ...draft.cover.instrumentationInstalledNotes.map(
          (b) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [new TextRun({ text: b, size: 18, font: 'Calibri' })] })
        ),
        new Paragraph({ spacing: { before: 180, after: 100 }, children: [new TextRun({ text: draft.cover.summarySetHeading || 'Summary of Results', bold: true, size: 21, font: 'Calibri' })] })
      );

      if (draft.flags.includeTriggerLimits) {
        frontChildren.push(
          new Table({
            width: { size: 75, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({ children: [makeDocxDataCell('Green Trigger Limit', 38, 'right', undefined, true, '65A30D', 17), makeDocxDataCell(draft.cover.triggerLimits.green, 62, 'left', undefined, false, '0F172A', 17)] }),
              new TableRow({ children: [makeDocxDataCell('Amber Trigger Limit', 38, 'right', undefined, true, 'D97706', 17), makeDocxDataCell(draft.cover.triggerLimits.amber, 62, 'left', undefined, false, '0F172A', 17)] }),
              new TableRow({ children: [makeDocxDataCell('Red Trigger Limit', 38, 'right', undefined, true, 'DC2626', 17), makeDocxDataCell(draft.cover.triggerLimits.red, 62, 'left', undefined, false, '0F172A', 17)] }),
            ],
          }),
          new Paragraph({ spacing: { after: 120 }, children: [] })
        );
      }

      if (draft.groupSummaries.length > 0) {
        for (const gs of draft.groupSummaries) {
          frontChildren.push(
            new Paragraph({ spacing: { before: 120, after: 40 }, children: [new TextRun({ text: gs.heading, bold: true, size: 19, font: 'Calibri' })] }),
            ...gs.text.split('\n').map(
              (ln) => new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: ln, size: 18, font: 'Calibri' })] })
            )
          );
        }
      } else {
        frontChildren.push(new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: draft.executiveSummary, size: 19, font: 'Calibri' })] }));
      }

      if (draft.flags.includeEquipmentSpecs && draft.cover.equipmentSpecs.length > 0) {
        frontChildren.push(
          new Paragraph({ spacing: { before: 200, after: 80 }, children: [new TextRun({ text: 'Instrumentation:', bold: true, size: 21, font: 'Calibri' })] })
        );
        for (const eq of draft.cover.equipmentSpecs) {
          frontChildren.push(
            new Paragraph({ spacing: { after: 30 }, children: [new TextRun({ text: `${eq.instrument}  `, bold: true, size: 18, font: 'Calibri' }), new TextRun({ text: eq.model, size: 18, font: 'Calibri' })] }),
            ...eq.specs.split('\n').map(
              (ln) => new Paragraph({ indent: { left: 420 }, spacing: { after: 20 }, children: [new TextRun({ text: ln, size: 17, color: '334155', font: 'Calibri' })] })
            )
          );
        }
      }
    } else {
      frontChildren.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: draft.executiveSummary, size: 20, font: 'Calibri' })] }));
      draft.keyFindings.forEach((f) => {
        frontChildren.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 50 }, children: [new TextRun({ text: f, size: 19, font: 'Calibri' })] }));
      });
    }
  }

  if (frontChildren.length > 0) {
    docSections.push({ orientation: PageOrientation.PORTRAIT, children: frontChildren });
  }

  // ---- MODULE CHAPTERS (Mixed Portrait & Landscape sections) ----
  for (const sec of activeSections) {
    if (isManualTemplate && sec.key === 'surveys_3d') {
      if (draft.flags.includeDataTables && sec.includeTables && sec.groupedPositionTable) {
        docSections.push({
          orientation: PageOrientation.LANDSCAPE,
          children: [
            new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: sec.groupedPositionTable.accuracyNote, size: 15, color: '475569', font: 'Calibri' })] }),
            new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 100 }, children: [new TextRun({ text: sec.groupedPositionTable.title, bold: true, size: 24, color: '0F172A', font: 'Calibri' })] }),
            buildDocxGroupedPositionTable(sec.groupedPositionTable),
          ],
        });
      }

      if (draft.flags.includeGraphs && sec.includeGraphs && sec.charts.length > 0) {
        const stacked = sec.charts.filter((c) => c.layoutHint === 'stacked');
        const landscape = sec.charts.filter((c) => c.layoutHint !== 'stacked');

        for (let i = 0; i < stacked.length; i += 2) {
          const chChildren: Array<Paragraph | Table> = [];
          [stacked[i], stacked[i + 1]].forEach((ch) => {
            if (!ch) return;
            const png = renderReportChartToPng(ch, { unearthedStyle: true });
            const b = png ? dataUrlToUint8Array(png) : null;
            if (b) {
              chChildren.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 220 }, children: [new ImageRun({ data: b, transformation: { width: 580, height: 290 }, type: 'png' })] }));
            }
          });
          if (chChildren.length > 0) docSections.push({ orientation: PageOrientation.PORTRAIT, children: chChildren });
        }

        for (const ch of landscape) {
          const png = renderReportChartToPng(ch, { unearthedStyle: true });
          const b = png ? dataUrlToUint8Array(png) : null;
          if (b) {
            docSections.push({
              orientation: PageOrientation.LANDSCAPE,
              children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ data: b, transformation: { width: 820, height: 410 }, type: 'png' })] })],
            });
          }
        }
      }

      if (draft.flags.includeLocationPlans && sec.locationPlans) {
        for (const plan of sec.locationPlans) {
          if (!plan.included) continue;
          const png = await renderLocationPlanToPng(plan, compactBadge?.dataUrl ?? null);
          const b = png ? dataUrlToUint8Array(png) : null;
          if (b) {
            docSections.push({
              orientation: PageOrientation.LANDSCAPE,
              children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ data: b, transformation: { width: 860, height: 516 }, type: 'png' })] })],
            });
          }
        }
      }
      continue;
    }

    if (isManualTemplate && sec.key === 'crack_meters') {
      const basePhotos = sec.photos.filter((p) => p.kind === 'baseline');
      if (draft.flags.includeBaselineImages && basePhotos.length > 0) {
        for (let i = 0; i < basePhotos.length; i += 2) {
          const pKids: Array<Paragraph | Table> = [];
          [basePhotos[i], basePhotos[i + 1]].forEach((ph) => {
            if (!ph) return;
            const b = dataUrlToUint8Array(ph.dataUrl);
            if (!b) return;
            pKids.push(
              new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 80 }, children: [new TextRun({ text: ph.caption, bold: true, size: 22, font: 'Calibri' })] }),
              new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 180 }, children: [new ImageRun({ data: b, transformation: { width: 470, height: 310 }, type: ph.dataUrl.includes('png') ? 'png' : 'jpg' })] })
            );
          });
          if (pKids.length > 0) docSections.push({ orientation: PageOrientation.PORTRAIT, children: pKids });
        }
      }

      const gauges = (sec.tellTaleCrosshairGauges ?? []).filter((g) => g.included);
      if (gauges.length > 0) {
        const gKids: Array<Paragraph | Table> = [
          new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: draft.cover.crackAccuracyNote, size: 15, color: '475569', font: 'Calibri' })] }),
          new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 140 }, children: [new TextRun({ text: 'Tell-Tale Crack Gauge Monitoring', bold: true, size: 24, color: '0F172A', font: 'Calibri' })] }),
        ];
        for (const g of gauges) {
          const png = await renderTellTaleCrosshairRowToPng(g);
          const b = png ? dataUrlToUint8Array(png) : null;
          if (b) {
            gKids.push(new Paragraph({ spacing: { after: 120 }, children: [new ImageRun({ data: b, transformation: { width: 880, height: 175 }, type: 'png' })] }));
          }
        }
        docSections.push({ orientation: PageOrientation.LANDSCAPE, children: gKids });
      }
      continue;
    }

    // Standard module chapter
    const sKids: Array<Paragraph | Table> = [
      new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 80 }, children: [new TextRun({ text: sec.title, bold: true, size: 28, color: '0F172A', font: 'Calibri' })] }),
      new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: sec.narrative, size: 19, color: '1E293B', font: 'Calibri' })] }),
    ];

    if (draft.flags.includeDataTables && sec.includeTables) {
      for (const tbl of sec.tables) {
        const inc = tbl.rows.filter((r) => r.included);
        if (inc.length === 0) continue;
        const pct = Math.floor(100 / tbl.columns.length);
        sKids.push(
          new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 100, after: 60 }, children: [new TextRun({ text: tbl.title, bold: true, size: 21, font: 'Calibri' })] }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({ tableHeader: true, children: tbl.columns.map((c) => makeDocxHeaderCell(c, pct)) }),
              ...inc.map(
                (r, rIdx) =>
                  new TableRow({
                    children: r.cells.map((cell, cIdx) =>
                      makeDocxDataCell(
                        cell,
                        pct,
                        tbl.alignments?.[cIdx] ?? 'left',
                        r.status === 'alert' ? 'FEF2F2' : r.status === 'warning' ? 'FFFBEB' : rIdx % 2 === 1 ? 'F8FAFC' : undefined,
                        false,
                        '1E293B',
                        16
                      )
                    ),
                  })
              ),
            ],
          }),
          new Paragraph({ spacing: { after: 100 }, children: [] })
        );
      }
    }

    if (draft.flags.includeGraphs && sec.includeGraphs) {
      for (const ch of sec.charts) {
        const png = renderReportChartToPng(ch, { unearthedStyle: isManualTemplate });
        const b = png ? dataUrlToUint8Array(png) : null;
        if (b) {
          sKids.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 140 }, children: [new ImageRun({ data: b, transformation: { width: 580, height: isManualTemplate ? 290 : 254 }, type: 'png' })] }));
        }
      }
    }

    docSections.push({ orientation: PageOrientation.PORTRAIT, children: sKids });
  }

  // Build final document
  const doc = new Document({
    creator: draft.cover.preparedBy || draft.cover.companyName || 'Geotechnical Installation Tool',
    title: draft.cover.title,
    sections: docSections.map((ds) => ({
      properties: {
        page: {
          size: { orientation: ds.orientation },
          margin: {
            top: ds.orientation === PageOrientation.LANDSCAPE ? 560 : 720,
            bottom: ds.orientation === PageOrientation.LANDSCAPE ? 520 : 720,
            left: ds.orientation === PageOrientation.LANDSCAPE ? 520 : 780,
            right: ds.orientation === PageOrientation.LANDSCAPE ? 520 : 780,
          },
        },
      },
      headers: { default: makeHeader() },
      footers: { default: makeFooter() },
      children: ds.children,
    })),
  });

  const blob = await Packer.toBlob(doc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const filename = `${getSafeFilenameStem(draft)}.docx`;

  return saveOrShareFile(
    bytes,
    filename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    {
      category: 'other',
      projectId: draft.projectId,
      projectName: draft.projectName,
    }
  );
}
