import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { Project, DcpTestRecord } from '../types/extensometer';
import {
  DcpAnalysisResult,
  buildDcpLookupTable,
  computeDcpAnalysis,
} from './dcpUtils';
import { ExportResult, saveOrShareFile } from './fileExport';

const DEFAULT_LOGO_PATH = '/assets/aistudio/image_59022db4.png';

interface ResolvedLogoAsset {
  dataUrl: string;
  base64: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

async function resolveDcpLogoAsset(
  test: DcpTestRecord
): Promise<ResolvedLogoAsset | null> {
  const custom = test.companyLogoDataUrl?.trim();
  const src = custom
    ? custom
    : test.useDefaultLogo !== false
    ? DEFAULT_LOGO_PATH
    : '';
  if (!src || typeof document === 'undefined') return null;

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
      return await new Promise<ResolvedLogoAsset | null>((resolve) => {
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
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/png');
          const base64 = dataUrl.split(',')[1] || '';
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          resolve({
            dataUrl,
            base64,
            bytes,
            width: canvas.width,
            height: canvas.height,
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

export function renderDcpPlotsSideBySidePng(
  test: DcpTestRecord,
  analysis: DcpAnalysisResult,
  useLogCbrScale = false
): string | null {
  if (typeof document === 'undefined' || analysis.sortedReadings.length < 2) {
    return null;
  }

  const W = 1480;
  const H = 680;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, W - 16, H - 16);

  const minDepth = analysis.sortedReadings[0]?.depthMm ?? 0;
  const maxDepthRaw = analysis.sortedReadings[analysis.sortedReadings.length - 1]?.depthMm ?? 800;
  const maxDepth = Math.max(minDepth + 100, Math.ceil(maxDepthRaw / 100) * 100);
  const maxBlowsRaw = Math.max(
    10,
    ...analysis.sortedReadings.map((r) => r.cumulativeBlows)
  );
  const maxBlows = Math.ceil(maxBlowsRaw / 10) * 10;

  const plotTop = 82;
  const plotBottom = H - 56;
  const plotH = plotBottom - plotTop;

  const leftPanelX = 86;
  const leftPanelW = 580;
  const rightPanelX = 810;
  const rightPanelW = 610;

  const depthToY = (d: number) =>
    plotTop + ((d - minDepth) / Math.max(1, maxDepth - minDepth)) * plotH;

  const blowsToX = (b: number) =>
    leftPanelX + (b / Math.max(1, maxBlows)) * leftPanelW;

  const maxCbrPlot = 100;
  const cbrToX = (cbr: number) => {
    const safe = Math.max(0.5, Math.min(maxCbrPlot, cbr));
    if (useLogCbrScale) {
      const minLog = Math.log10(1);
      const maxLog = Math.log10(100);
      const valLog = Math.log10(Math.max(1, safe));
      return (
        rightPanelX + ((valLog - minLog) / (maxLog - minLog)) * rightPanelW
      );
    }
    return rightPanelX + (safe / maxCbrPlot) * rightPanelW;
  };

  // Header titles for the two panels
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    '1. Cumulative Blows vs. Depth (Slope = Soil Strength)',
    leftPanelX + leftPanelW / 2,
    40
  );
  ctx.fillText(
    `2. Estimated CBR (%) vs. Depth (${analysis.formula.shortName})`,
    rightPanelX + rightPanelW / 2,
    40
  );

  ctx.fillStyle = '#64748B';
  ctx.font = '13px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    'Sharp bends mark WinDCP/UK DCP layer breakpoints',
    leftPanelX + leftPanelW / 2,
    62
  );
  ctx.fillText(
    `Stepped profile · Target CBR = ${test.targetCbrPct}% (soft pockets highlighted)`,
    rightPanelX + rightPanelW / 2,
    62
  );

  // Draw Depth Gridlines across both panels
  const depthStep = maxDepth > 1200 ? 200 : 100;
  for (let d = Math.ceil(minDepth / depthStep) * depthStep; d <= maxDepth; d += depthStep) {
    const y = depthToY(d);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftPanelX, y);
    ctx.lineTo(leftPanelX + leftPanelW, y);
    ctx.moveTo(rightPanelX, y);
    ctx.lineTo(rightPanelX + rightPanelW, y);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '13px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${d}`, leftPanelX - 10, y);
    ctx.fillText(`${d}`, rightPanelX - 10, y);
  }

  // Y-axis title (rotated)
  for (const px of [24, rightPanelX - 62]) {
    ctx.save();
    ctx.translate(px, plotTop + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Depth Below Surface (mm)', 0, 0);
    ctx.restore();
  }

  // Soft-pocket & layer background bands in Right Chart (CBR vs Depth)
  for (const layer of analysis.layers) {
    const y1 = depthToY(layer.fromDepthMm);
    const y2 = depthToY(layer.toDepthMm);
    if (layer.isSoftPocket) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
      ctx.fillRect(rightPanelX, y1, rightPanelW, y2 - y1);
    }
  }

  // Left panel X-gridlines (Blows)
  const blowStep = maxBlows <= 40 ? 5 : maxBlows <= 100 ? 10 : 20;
  for (let b = 0; b <= maxBlows; b += blowStep) {
    const x = blowsToX(b);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, plotTop);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '13px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${b}`, x, plotBottom + 8);
  }
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Cumulative Blows (N)', leftPanelX + leftPanelW / 2, H - 24);

  // Right panel X-gridlines (CBR %)
  const cbrTicks = useLogCbrScale
    ? [1, 2, 5, 10, 20, 50, 100]
    : [0, 10, 20, 30, 40, 50, 60, 80, 100];
  for (const c of cbrTicks) {
    const x = cbrToX(c);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, plotTop);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '13px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${c}%`, x, plotBottom + 8);
  }
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    useLogCbrScale ? 'Estimated CBR (%) — Log Scale' : 'Estimated CBR (%)',
    rightPanelX + rightPanelW / 2,
    H - 24
  );

  // Target CBR vertical threshold line on Right Chart
  if (test.targetCbrPct > 0) {
    const tx = cbrToX(test.targetCbrPct);
    ctx.save();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(tx, plotTop);
    ctx.lineTo(tx, plotBottom);
    ctx.stroke();
    ctx.fillStyle = '#DC2626';
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`Target ${test.targetCbrPct}%`, tx + 5, plotTop + 6);
    ctx.restore();
  }

  // Layer Breakpoint horizontal dashed lines across BOTH panels
  for (const bpDepth of analysis.breakpointDepthsMm) {
    const y = depthToY(bpDepth);
    ctx.save();
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(leftPanelX, y);
    ctx.lineTo(leftPanelX + leftPanelW, y);
    ctx.moveTo(rightPanelX, y);
    ctx.lineTo(rightPanelX + rightPanelW, y);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#B45309';
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Boundary ${bpDepth} mm`, leftPanelX + leftPanelW - 6, y - 3);
  }

  // Plot 1: Cumulative Blows vs Depth line + points
  ctx.strokeStyle = '#0284C7';
  ctx.lineWidth = 3;
  ctx.beginPath();
  analysis.sortedReadings.forEach((r, idx) => {
    const x = blowsToX(r.cumulativeBlows);
    const y = depthToY(r.depthMm);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  for (const r of analysis.sortedReadings) {
    const x = blowsToX(r.cumulativeBlows);
    const y = depthToY(r.depthMm);
    const isBreakpoint = analysis.breakpointDepthsMm.some(
      (bp) => Math.abs(bp - r.depthMm) < 1.5
    );
    ctx.fillStyle = isBreakpoint ? '#D97706' : '#0284C7';
    ctx.beginPath();
    ctx.arc(x, y, isBreakpoint ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (isBreakpoint) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // Layer slope annotations on Left Chart
  for (const layer of analysis.layers) {
    const yMid = depthToY((layer.fromDepthMm + layer.toDepthMm) / 2);
    const xMid = blowsToX((layer.startBlows + layer.endBlows) / 2);
    ctx.fillStyle = layer.isSoftPocket ? '#B91C1C' : '#0F172A';
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const tag = `L${layer.layerNumber}: ${layer.cbrPct}% CBR (${layer.meanDnMmPerBlow} mm/bl)${
      layer.isSoftPocket ? ' [Soft Pocket]' : ''
    }`;
    const labelX = Math.min(leftPanelX + leftPanelW - 210, xMid + 10);
    ctx.fillText(tag, Math.max(leftPanelX + 6, labelX), yMid);
  }

  // Plot 2: Stepped CBR vs Depth bars & outline
  for (const iv of analysis.intervals) {
    const y1 = depthToY(iv.fromDepthMm);
    const y2 = depthToY(iv.toDepthMm);
    const xRight = cbrToX(iv.cbrPct);
    const barW = Math.max(2, xRight - rightPanelX);
    ctx.fillStyle =
      iv.cbrPct < test.targetCbrPct
        ? 'rgba(239, 68, 68, 0.25)'
        : 'rgba(13, 148, 136, 0.20)';
    ctx.fillRect(rightPanelX, y1, barW, Math.max(1, y2 - y1));
  }

  if (analysis.intervals.length > 0) {
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    analysis.intervals.forEach((iv, idx) => {
      const y1 = depthToY(iv.fromDepthMm);
      const y2 = depthToY(iv.toDepthMm);
      const x = cbrToX(iv.cbrPct);
      if (idx === 0) {
        ctx.moveTo(rightPanelX, y1);
      }
      ctx.lineTo(x, y1);
      ctx.lineTo(x, y2);
    });
    ctx.stroke();
  }

  // Draw crisp plot borders
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(leftPanelX, plotTop, leftPanelW, plotH);
  ctx.strokeRect(rightPanelX, plotTop, rightPanelW, plotH);

  return canvas.toDataURL('image/png');
}

export async function exportDcpReportToExcel(
  project: Project,
  test: DcpTestRecord,
  useLogCbrScale = false
): Promise<ExportResult> {
  const analysis = computeDcpAnalysis(test);
  const logo = await resolveDcpLogoAsset(test);
  const plotUrl = renderDcpPlotsSideBySidePng(test, analysis, useLogCbrScale);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Geotechnical Installation Tool';
  wb.created = new Date();

  const ws = wb.addWorksheet('DCP to CBR Report', {
    pageSetup: {
      orientation: 'portrait',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  ws.getRow(1).height = 28;
  ws.getRow(2).height = 20;
  ws.getCell(1, 1).value = 'Dynamic Cone Penetrometer (DCP) to CBR Report';
  ws.getCell(1, 1).font = {
    name: 'Calibri',
    size: 16,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  ws.getCell(2, 1).value = `${project.name} · ${test.testId}${
    test.location ? ` (${test.location})` : ''
  }`;
  ws.getCell(2, 1).font = {
    name: 'Calibri',
    size: 11,
    color: { argb: 'FF475569' },
  };

  if (logo) {
    const imgId = wb.addImage({ base64: logo.base64, extension: 'png' });
    const hPx = 46;
    const wPx = Math.min(180, Math.round(hPx * (logo.width / Math.max(1, logo.height))));
    ws.addImage(imgId, {
      tl: { col: 5.5, row: 0.1 },
      ext: { width: wPx, height: hPx },
    });
  }

  let r = 4;
  const metaRows: Array<[string, string | number, string, string | number]> = [
    ['Test ID', test.testId, 'Test Date', test.testDate],
    ['Location / Chainage', `${test.location || '-'} ${test.chainage || ''}`.trim(), 'Operator', test.operator || '-'],
    ['Surface / Soil Type', test.surfaceType || '-', 'Hammer / Cone', `${test.hammerMassKg} kg · ${test.coneAngleDeg}° cone`],
    ['Correlation Formula', analysis.formula.name, 'Equation', analysis.formula.equationText],
    ['Target Design CBR (%)', test.targetCbrPct, 'Weighted Mean CBR (%)', analysis.weightedMeanCbrPct ?? '-'],
    ['Total Depth (mm)', analysis.totalDepthMm, 'DSN800 (Blows to 800mm)', analysis.dsn800Blows ?? 'N/A (<800mm)'],
  ];

  const thinBorder: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF94A3B8' } };
  for (const [k1, v1, k2, v2] of metaRows) {
    ws.getCell(r, 1).value = k1;
    ws.getCell(r, 1).font = { bold: true, size: 10 };
    ws.getCell(r, 2).value = v1;
    ws.mergeCells(r, 2, r, 4);
    ws.getCell(r, 5).value = k2;
    ws.getCell(r, 5).font = { bold: true, size: 10 };
    ws.getCell(r, 6).value = v2;
    ws.mergeCells(r, 6, r, 8);
    for (let c = 1; c <= 8; c++) {
      ws.getCell(r, c).border = {
        top: thinBorder,
        bottom: thinBorder,
        left: thinBorder,
        right: thinBorder,
      };
    }
    r += 1;
  }

  r += 1;
  ws.getCell(r, 1).value = 'Detected Pavement / Soil Layers (WinDCP Breakpoints)';
  ws.getCell(r, 1).font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  r += 1;

  const layerHeaders = [
    'Layer',
    'From (mm)',
    'To (mm)',
    'Thickness (mm)',
    'Blows',
    'Mean DN (mm/blow)',
    'Layer CBR (%)',
    'Strength & Flag',
  ];
  layerHeaders.forEach((h, i) => {
    const cell = ws.getCell(r, i + 1);
    cell.value = h;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  r += 1;

  for (const lay of analysis.layers) {
    const vals = [
      `L${lay.layerNumber}`,
      lay.fromDepthMm,
      lay.toDepthMm,
      lay.thicknessMm,
      lay.blowsCount,
      lay.meanDnMmPerBlow,
      lay.cbrPct,
      lay.isSoftPocket
        ? `${lay.strengthLabel} — SOFT POCKET`
        : lay.isBelowTarget
        ? `${lay.strengthLabel} (< Target)`
        : lay.strengthLabel,
    ];
    vals.forEach((v, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.value = v;
      cell.alignment = { horizontal: i === 7 ? 'left' : 'center', vertical: 'middle' };
      cell.border = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
      if (lay.isSoftPocket) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      }
    });
    r += 1;
  }

  if (plotUrl) {
    r += 1;
    const plotBase64 = plotUrl.split(',')[1] || '';
    const plotImgId = wb.addImage({ base64: plotBase64, extension: 'png' });
    ws.addImage(plotImgId, {
      tl: { col: 0, row: r - 1 },
      ext: { width: 780, height: 358 },
    });
    r += 20;
  } else {
    r += 1;
  }

  ws.getCell(r, 1).value = 'Blow-by-Blow Penetration & CBR Intervals';
  ws.getCell(r, 1).font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  r += 1;

  const ivHeaders = [
    'Interval #',
    'Cum. Blows',
    'From (mm)',
    'To (mm)',
    'ΔDepth (mm)',
    'DN (mm/blow)',
    'Est. CBR (%)',
    'Mr (MPa) / Class',
  ];
  ivHeaders.forEach((h, i) => {
    const cell = ws.getCell(r, i + 1);
    cell.value = h;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  r += 1;

  for (const iv of analysis.intervals) {
    const vals = [
      iv.index,
      iv.endBlows,
      iv.fromDepthMm,
      iv.toDepthMm,
      iv.deltaDepthMm,
      iv.dnMmPerBlow,
      iv.cbrPct,
      `${iv.modulusMpa} MPa · ${iv.strengthLabel}`,
    ];
    vals.forEach((v, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.value = v;
      cell.alignment = { horizontal: i === 7 ? 'left' : 'center', vertical: 'middle' };
      cell.border = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
    });
    r += 1;
  }

  ws.columns = [
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
    { width: 18 },
    { width: 16 },
    { width: 28 },
  ];

  // Sheet 2: Lookup Reference Table
  const wsLookup = wb.addWorksheet('DN to CBR Lookup Table');
  wsLookup.addRow([`Reference Lookup Table — ${analysis.formula.name}`]);
  wsLookup.addRow([`Formula: ${analysis.formula.equationText}`]);
  wsLookup.addRow(['DN (mm/blow)', 'Blows / 100mm', 'Est. CBR (%)', 'Est. Modulus Mr (MPa)', 'Classification']);
  for (const row of buildDcpLookupTable(test.formulaId)) {
    wsLookup.addRow([row.dn, row.blowsPer100mm, row.cbr, row.modulusMpa, row.strength]);
  }
  wsLookup.columns = [{ width: 16 }, { width: 16 }, { width: 16 }, { width: 22 }, { width: 24 }];
  wsLookup.getRow(1).font = { bold: true, size: 12 };
  wsLookup.getRow(3).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  const safeName = `${project.name}-${test.testId}-DCP_Report`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');
  return saveOrShareFile(
    new Uint8Array(buf),
    `${safeName}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    {
      category: 'excel',
      projectId: project.id,
      projectName: project.name,
      boreholeName: test.testId,
    }
  );
}

export async function exportDcpReportToPdf(
  project: Project,
  test: DcpTestRecord,
  useLogCbrScale = false
): Promise<ExportResult> {
  const analysis = computeDcpAnalysis(test);
  const logo = await resolveDcpLogoAsset(test);
  const plotUrl = renderDcpPlotsSideBySidePng(test, analysis, useLogCbrScale);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 12;

  // Header bar + top-right Company Logo
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentW, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text('DCP to CBR Geotechnical Investigation Report', margin + 4, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${project.name}${test.companyName ? ` | ${test.companyName}` : ''} | Test: ${test.testId}`,
    margin + 4,
    y + 14.5
  );

  if (logo) {
    const logoH = 14;
    const logoW = Math.min(44, logoH * (logo.width / Math.max(1, logo.height)));
    const lx = margin + contentW - logoW - 3;
    const ly = y + 3;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(lx - 1.5, ly - 0.8, logoW + 3, logoH + 1.6, 1, 1, 'F');
    doc.addImage(logo.dataUrl, 'PNG', lx, ly, logoW, logoH);
  }
  y += 24;

  // Metadata + Formula verification box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentW, 28, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Location:', margin + 3, y + 5.5);
  doc.text('Test Date:', margin + 3, y + 11);
  doc.text('Equipment:', margin + 3, y + 16.5);
  doc.text('Formula:', margin + 3, y + 22);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(`${test.location || '-'} ${test.chainage || ''}`.trim().slice(0, 48), margin + 22, y + 5.5);
  doc.text(`${test.testDate}${test.operator ? ` (${test.operator})` : ''}`, margin + 22, y + 11);
  doc.text(`${test.hammerMassKg} kg hammer · ${test.coneAngleDeg}° cone · Seating ${test.seatingDepthMm} mm`, margin + 22, y + 16.5);
  doc.text(`${analysis.formula.shortName}: ${analysis.formula.equationText}`.slice(0, 96), margin + 22, y + 22);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Max Depth:', margin + contentW * 0.58, y + 5.5);
  doc.text('Mean CBR:', margin + contentW * 0.58, y + 11);
  doc.text('Min Layer CBR:', margin + contentW * 0.58, y + 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(`${analysis.totalDepthMm} mm (${analysis.totalBlows} blows)`, margin + contentW * 0.58 + 24, y + 5.5);
  doc.text(`${analysis.weightedMeanCbrPct ?? '-'}% (DSN800: ${analysis.dsn800Blows ?? 'N/A'})`, margin + contentW * 0.58 + 24, y + 11);
  doc.text(
    `${analysis.minIntervalCbrPct ?? '-'}% min interval | Target: ${test.targetCbrPct}%`,
    margin + contentW * 0.58 + 24,
    y + 16.5
  );
  y += 33;

  // Embedded Side-by-Side Charts
  if (plotUrl) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('1. Penetration Curve (Breakpoints) & Estimated CBR Depth Profile', margin, y);
    y += 3;
    const drawH = contentW * (680 / 1480);
    doc.addImage(plotUrl, 'PNG', margin, y, contentW, drawH);
    y += drawH + 6;
  }

  // Layers Table
  if (analysis.layers.length > 0) {
    if (y + 30 > pageH - 16) {
      doc.addPage();
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('2. Interpreted Pavement / Soil Layers', margin, y);
    y += 3.5;

    const cols = [
      { label: 'Layer', w: 14 },
      { label: 'Depth (mm)', w: 28 },
      { label: 'Thick (mm)', w: 22 },
      { label: 'Blows', w: 16 },
      { label: 'DN (mm/bl)', w: 24 },
      { label: 'CBR (%)', w: 20 },
      { label: 'Mr (MPa)', w: 20 },
      { label: 'Strength / Flag', w: contentW - 144 },
    ];
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    let cx = margin;
    for (const c of cols) {
      doc.text(c.label, cx + 2, y + 4.4);
      cx += c.w;
    }
    y += 6.5;

    for (const lay of analysis.layers) {
      if (y + 6 > pageH - 16) {
        doc.addPage();
        y = 14;
      }
      doc.setFillColor(lay.isSoftPocket ? 254 : 255, lay.isSoftPocket ? 226 : 255, lay.isSoftPocket ? 226 : 255);
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, contentW, 6, 'FD');
      doc.setFont('helvetica', lay.isSoftPocket ? 'bold' : 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(lay.isSoftPocket ? 185 : 15, lay.isSoftPocket ? 28 : 23, lay.isSoftPocket ? 28 : 42);
      const vals = [
        `L${lay.layerNumber}`,
        `${lay.fromDepthMm} - ${lay.toDepthMm}`,
        String(lay.thicknessMm),
        String(lay.blowsCount),
        lay.meanDnMmPerBlow.toFixed(2),
        `${lay.cbrPct.toFixed(1)}%`,
        String(lay.modulusMpa),
        lay.isSoftPocket ? `${lay.strengthLabel} [SOFT POCKET]` : lay.strengthLabel,
      ];
      let vx = margin;
      vals.forEach((v, i) => {
        doc.text(v, vx + 2, y + 4.1);
        vx += cols[i].w;
      });
      y += 6;
    }
    y += 6;
  }

  // Interval log
  if (analysis.intervals.length > 0) {
    if (y + 24 > pageH - 16) {
      doc.addPage();
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('3. Dynamic Cone Penetration Interval Log', margin, y);
    y += 3.5;

    const iCols = [
      { label: '#', w: 10 },
      { label: 'Blows', w: 18 },
      { label: 'Depth (mm)', w: 28 },
      { label: 'dDepth', w: 18 },
      { label: 'DN (mm/bl)', w: 22 },
      { label: 'CBR (%)', w: 20 },
      { label: 'Mr (MPa)', w: 20 },
      { label: 'Soil Strength & Notes', w: contentW - 136 },
    ];
    const drawIvHdr = () => {
      doc.setFillColor(15, 23, 42);
      doc.rect(margin, y, contentW, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      let cx = margin;
      for (const c of iCols) {
        doc.text(c.label, cx + 2, y + 4.3);
        cx += c.w;
      }
      y += 6.2;
    };
    drawIvHdr();

    analysis.intervals.forEach((iv, idx) => {
      if (y + 5.6 > pageH - 14) {
        doc.addPage();
        y = 14;
        drawIvHdr();
      }
      doc.setFillColor(idx % 2 === 1 ? 248 : 255, idx % 2 === 1 ? 250 : 255, idx % 2 === 1 ? 252 : 255);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 5.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(15, 23, 42);
      const vals = [
        String(iv.index),
        String(iv.endBlows),
        `${iv.fromDepthMm}-${iv.toDepthMm}`,
        String(iv.deltaDepthMm),
        iv.dnMmPerBlow.toFixed(2),
        `${iv.cbrPct.toFixed(1)}%`,
        String(iv.modulusMpa),
        `${iv.strengthLabel}${iv.notes ? ` · ${iv.notes}` : ''}`.slice(0, 38),
      ];
      let vx = margin;
      vals.forEach((v, i) => {
        doc.text(v, vx + 2, y + 3.9);
        vx += iCols[i].w;
      });
      y += 5.5;
    });
  }

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Geotechnical Installation Tool | DCP to CBR Report (${project.name})`,
      margin,
      pageH - 6
    );
    doc.text(`Page ${p} of ${total}`, pageW - margin, pageH - 6, { align: 'right' });
  }

  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const safeName = `${project.name}-${test.testId}-DCP_Report`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');
  return saveOrShareFile(bytes, `${safeName}.pdf`, 'application/pdf', {
    category: 'other',
    projectId: project.id,
    projectName: project.name,
    boreholeName: test.testId,
  });
}

export async function exportDcpReportToDocx(
  project: Project,
  test: DcpTestRecord,
  useLogCbrScale = false
): Promise<ExportResult> {
  const analysis = computeDcpAnalysis(test);
  const logo = await resolveDcpLogoAsset(test);
  const plotUrl = renderDcpPlotsSideBySidePng(test, analysis, useLogCbrScale);

  const cellBorder = { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' } as const;
  const borders = {
    top: cellBorder,
    bottom: cellBorder,
    left: cellBorder,
    right: cellBorder,
    insideHorizontal: cellBorder,
    insideVertical: cellBorder,
  };

  const headerRightChildren: Paragraph[] = logo
    ? [
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [
            new ImageRun({
              type: 'png',
              data: logo.bytes,
              transformation: {
                height: 44,
                width: Math.min(165, Math.round(44 * (logo.width / Math.max(1, logo.height)))),
              },
            }),
          ],
        }),
      ]
    : [
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [
            new TextRun({
              text: test.companyName || project.client || 'Geotechnical Report',
              bold: true,
              size: 20,
              color: '334155',
            }),
          ],
        }),
      ];

  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 68, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
            children: [
              new Paragraph({
                spacing: { before: 40, after: 20 },
                children: [
                  new TextRun({
                    text: 'DCP to CBR Geotechnical Investigation Report',
                    bold: true,
                    size: 28,
                    color: 'FFFFFF',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 10, after: 40 },
                children: [
                  new TextRun({
                    text: `${project.name} · ${test.testId} · ${test.testDate}`,
                    size: 18,
                    color: 'CBD5E1',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 32, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
            children: headerRightChildren,
          }),
        ],
      }),
    ],
  });

  const metaTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows: [
      ['Test ID', test.testId, 'Test Date', test.testDate],
      ['Location / Chainage', `${test.location || '-'} ${test.chainage || ''}`.trim(), 'Operator', test.operator || '-'],
      ['Hammer / Cone', `${test.hammerMassKg} kg · ${test.coneAngleDeg}° cone`, 'Weighted Mean CBR', `${analysis.weightedMeanCbrPct ?? '-'}%`],
      ['Correlation Equation', analysis.formula.equationText, 'DSN800 (Blows to 800mm)', String(analysis.dsn800Blows ?? 'N/A (<800mm)')],
    ].map(
      ([k1, v1, k2, v2]) =>
        new TableRow({
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
              children: [new Paragraph({ children: [new TextRun({ text: k1, bold: true, size: 18 })] })],
            }),
            new TableCell({
              children: [new Paragraph({ children: [new TextRun({ text: v1, size: 18 })] })],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
              children: [new Paragraph({ children: [new TextRun({ text: k2, bold: true, size: 18 })] })],
            }),
            new TableCell({
              children: [new Paragraph({ children: [new TextRun({ text: v2, size: 18 })] })],
            }),
          ],
        })
    ),
  });

  const layerRows: TableRow[] = [
    new TableRow({
      children: ['Layer', 'Depth (mm)', 'Thick (mm)', 'Blows', 'DN (mm/bl)', 'CBR (%)', 'Mr (MPa)', 'Classification'].map(
        (h) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1E293B' },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: h, bold: true, size: 17, color: 'FFFFFF' })],
              }),
            ],
          })
      ),
    }),
    ...analysis.layers.map(
      (l) =>
        new TableRow({
          children: [
            `L${l.layerNumber}`,
            `${l.fromDepthMm}–${l.toDepthMm}`,
            String(l.thicknessMm),
            String(l.blowsCount),
            l.meanDnMmPerBlow.toFixed(2),
            `${l.cbrPct.toFixed(1)}%`,
            String(l.modulusMpa),
            l.isSoftPocket ? `${l.strengthLabel} (SOFT POCKET)` : l.strengthLabel,
          ].map(
            (val) =>
              new TableCell({
                shading: l.isSoftPocket
                  ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FEE2E2' }
                  : undefined,
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: val,
                        size: 17,
                        bold: l.isSoftPocket,
                        color: l.isSoftPocket ? '991B1B' : '0F172A',
                      }),
                    ],
                  }),
                ],
              })
          ),
        })
    ),
  ];

  const intervalRows: TableRow[] = [
    new TableRow({
      children: ['#', 'Blows', 'Depth (mm)', 'dDepth', 'DN (mm/bl)', 'CBR (%)', 'Mr (MPa)', 'Strength'].map(
        (h) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: h, bold: true, size: 17, color: 'FFFFFF' })],
              }),
            ],
          })
      ),
    }),
    ...analysis.intervals.map(
      (iv) =>
        new TableRow({
          children: [
            String(iv.index),
            String(iv.endBlows),
            `${iv.fromDepthMm}–${iv.toDepthMm}`,
            String(iv.deltaDepthMm),
            iv.dnMmPerBlow.toFixed(2),
            `${iv.cbrPct.toFixed(1)}%`,
            String(iv.modulusMpa),
            iv.strengthLabel,
          ].map(
            (val) =>
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: val, size: 17 })] })],
              })
          ),
        })
    ),
  ];

  const children: Array<Paragraph | Table> = [
    headerTable,
    new Paragraph({ text: '', spacing: { after: 120 } }),
    metaTable,
  ];

  if (plotUrl) {
    const plotBase64 = plotUrl.split(',')[1] || '';
    const bin = atob(plotBase64);
    const pBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) pBytes[i] = bin.charCodeAt(i);

    children.push(
      new Paragraph({
        spacing: { before: 180, after: 80 },
        children: [
          new TextRun({
            text: '1. Penetration Curve (Breakpoints) & Estimated CBR Profile',
            bold: true,
            size: 22,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: 'png',
            data: pBytes,
            transformation: { width: 620, height: 285 },
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { before: 180, after: 80 },
      children: [
        new TextRun({ text: '2. Interpreted Pavement / Soil Layers', bold: true, size: 22 }),
      ],
    }),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders, rows: layerRows }),
    new Paragraph({
      spacing: { before: 180, after: 80 },
      children: [
        new TextRun({ text: '3. Dynamic Cone Penetration Interval Log', bold: true, size: 22 }),
      ],
    }),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders, rows: intervalRows })
  );

  const doc = new Document({
    sections: [
      {
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `${project.name} · DCP to CBR Report · Page `, size: 16, color: '64748B' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '64748B' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const safeName = `${project.name}-${test.testId}-DCP_Report`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    {
      category: 'other',
      projectId: project.id,
      projectName: project.name,
      boreholeName: test.testId,
    }
  );
}
