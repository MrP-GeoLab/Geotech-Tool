import { jsPDF } from 'jspdf';
import {
  CompressedPhoto,
  ReadingUnit,
  ShiftReport,
  ShiftWorkType,
  SiteDiaryEntry,
  StrataLayer,
  TellTaleCrackMeter,
  TellTaleReading,
  LevellingProjectData,
  ProjectSurvey3dData,
} from '../types/extensometer';
import {
  formatDateTimeShort,
  GroutSummary,
  resolveDiaryEntryMaterials,
  roundPrecision,
} from './calculations';
import {
  computeSurveyDisplacements,
  evaluateDisplacementColor,
  getEffectiveBaselineSurvey,
  getPointLevelFromSurvey,
  sortSurveysChronologically,
} from './levellingUtils';
import {
  computeLateralMovementMm,
  computePointPerpendicularMm,
  computeStructureLineVectors,
  computeSurvey3dDisplacements,
  getEffectiveBaselineSurvey3d,
  getPointCoordFromEpoch,
  getPointMissingNoteFromEpoch,
  resolvePointStructureLine,
  sortSurvey3dEpochsChronologically,
} from './survey3dUtils';
import { ExportResult, saveOrShareFile } from './fileExport';

/**
 * jsPDF's built-in Helvetica font only supports Windows-1252 / Latin-1 glyphs.
 * Replace Unicode arrows/dashes with crisp ASCII equivalents before measuring
 * or drawing text so label widths and alignment never corrupt or overlap.
 */
function toPdfSafeText(input: string): string {
  return input
    .replace(/\u2192|→/g, '->')
    .replace(/\u2194|↔/g, '<->')
    .replace(/\u2191|↑/g, '+')
    .replace(/\u00b7|·/g, '|')
    .replace(/[\u2013\u2014–—]/g, '-')
    .replace(/\u00b1|±/g, '+/-')
    .replace(/[^\x20-\xFF]/g, ' ');
}

function inlineComputedSvgStyles(source: SVGSVGElement, clone: SVGSVGElement) {
  const origEls = Array.from(source.querySelectorAll('*'));
  const cloneEls = Array.from(clone.querySelectorAll('*'));

  for (let i = 0; i < origEls.length && i < cloneEls.length; i++) {
    const origEl = origEls[i];
    const cloneEl = cloneEls[i];
    const cs = window.getComputedStyle(origEl);
    const tag = origEl.tagName.toLowerCase();

    if (tag === 'text' || tag === 'tspan') {
      if (!cloneEl.getAttribute('fill') && cs.fill) {
        cloneEl.setAttribute('fill', cs.fill);
      }
      if (!cloneEl.getAttribute('font-size') && cs.fontSize) {
        cloneEl.setAttribute('font-size', cs.fontSize);
      }
      if (!cloneEl.getAttribute('font-weight') && cs.fontWeight) {
        cloneEl.setAttribute('font-weight', cs.fontWeight);
      }
      if (!cloneEl.getAttribute('font-family') && cs.fontFamily) {
        cloneEl.setAttribute('font-family', cs.fontFamily);
      }
      if (cs.paintOrder && cs.paintOrder !== 'normal') {
        (cloneEl as SVGElement).style.paintOrder = cs.paintOrder;
      }
      if (cs.stroke && cs.stroke !== 'none') {
        cloneEl.setAttribute('stroke', cs.stroke);
        cloneEl.setAttribute('stroke-width', cs.strokeWidth);
      }
    } else {
      if (!cloneEl.getAttribute('fill') && cs.fill) {
        cloneEl.setAttribute('fill', cs.fill);
      }
      if (!cloneEl.getAttribute('stroke') && cs.stroke && cs.stroke !== 'none') {
        cloneEl.setAttribute('stroke', cs.stroke);
      }
    }
  }
}

function serializeSvgToCanvas(
  svgElement: SVGSVGElement,
  scale = 2
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const clone = svgElement.cloneNode(true) as SVGSVGElement;
    inlineComputedSvgStyles(svgElement, clone);

    const viewBoxAttr = clone.getAttribute('viewBox');
    let vbWidth = 960;
    let vbHeight = 560;
    if (viewBoxAttr) {
      const parts = viewBoxAttr.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        vbWidth = parts[2];
        vbHeight = parts[3];
      }
    }

    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(vbWidth));
    clone.setAttribute('height', String(vbHeight));

    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.textContent = `
      text { font-family: Arial, Helvetica, sans-serif; }
      .font-mono { font-family: "Courier New", Consolas, monospace; }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    const svgXml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([svgXml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not rasterize schematic SVG.'));
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vbWidth * scale);
      canvas.height = Math.round(vbHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not initialize export canvas.'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, vbWidth, vbHeight);
      resolve(canvas);
    };
    img.src = url;
  });
}

export async function exportSvgAsPng(
  svgElement: SVGSVGElement,
  filename: string
): Promise<ExportResult> {
  try {
    const canvas = await serializeSvgToCanvas(svgElement, 2);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/png')
    );
    if (!blob) {
      return { ok: false, message: 'Failed to encode PNG image.' };
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return saveOrShareFile(bytes, filename, 'image/png', {
      category: filename.toLowerCase().includes('graph') ? 'graph' : 'schematic',
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'PNG export failed.',
    };
  }
}

export async function exportSchematicAsPdf(params: {
  svgElement: SVGSVGElement;
  title: string;
  subtitle?: string;
  metadataPairs?: Array<[string, string]>;
  rightColumnMetadata?: Array<[string, string]>;
  filename: string;
}): Promise<ExportResult> {
  try {
    const canvas = await serializeSvgToCanvas(params.svgElement, 2);
    const imgData = canvas.toDataURL('image/png');

    const orientation = canvas.width > canvas.height * 1.15 ? 'landscape' : 'portrait';
    const doc = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    const safeTitle = toPdfSafeText(params.title);
    const titleLines = doc.splitTextToSize(safeTitle, contentW);
    doc.text(titleLines, margin, 15);
    let y = 15 + titleLines.length * 5.2;

    if (params.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      const safeSub = toPdfSafeText(params.subtitle);
      const subLines = doc.splitTextToSize(safeSub, contentW);
      doc.text(subLines, margin, y);
      y += subLines.length * 4.2 + 2.5;
    }

    const leftPairs = params.metadataPairs || [];
    const rightPairs = params.rightColumnMetadata || [];
    const allPairs = [...leftPairs, ...rightPairs];

    if (allPairs.length > 0) {
      doc.setFontSize(8.5);
      const lineH = 4.4;

      // Check longest label width to ensure labels and values never crowd each other
      doc.setFont('helvetica', 'bold');
      const maxLabelW = Math.max(
        ...allPairs.map(([lbl]) => doc.getTextWidth(`${toPdfSafeText(lbl)}:`))
      );

      const useTwoCols = contentW >= 180 && maxLabelW <= 42;
      const colGap = 8;

      const drawMetadataItem = (
        item: [string, string],
        rx: number,
        ry: number,
        colW: number,
        valueOffset: number
      ): number => {
        const label = `${toPdfSafeText(item[0])}:`;
        const val = toPdfSafeText(item[1] || '-');

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(51, 65, 85);
        const labelLines = doc.splitTextToSize(label, valueOffset - 2);
        doc.text(labelLines, rx, ry);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const valMaxW = Math.max(colW - valueOffset, 24);
        const wrappedVal = doc.splitTextToSize(val, valMaxW);
        doc.text(wrappedVal, rx + valueOffset, ry);

        return Math.max(lineH, labelLines.length * lineH, wrappedVal.length * lineH);
      };

      if (rightPairs.length > 0) {
        if (useTwoCols) {
          const colW = (contentW - colGap) / 2;
          const valueOffset = Math.min(maxLabelW + 3, colW * 0.55);

          let leftY = y;
          for (const item of leftPairs) {
            leftY += drawMetadataItem(item, margin, leftY, colW, valueOffset) + 1.4;
          }

          let rightY = y;
          for (const item of rightPairs) {
            rightY +=
              drawMetadataItem(item, margin + colW + colGap, rightY, colW, valueOffset) +
              1.4;
          }

          y = Math.max(leftY, rightY) + 2;
        } else {
          const valueOffset = Math.min(maxLabelW + 3, contentW * 0.55);
          for (const item of allPairs) {
            y += drawMetadataItem(item, margin, y, contentW, valueOffset) + 1.4;
          }
          y += 2;
        }
      } else {
        const colCount = useTwoCols ? 2 : 1;
        const colW = (contentW - colGap * (colCount - 1)) / colCount;
        const valueOffset = Math.min(maxLabelW + 3, colW * 0.55);

        for (let i = 0; i < leftPairs.length; i += colCount) {
          let rowHeight = lineH;
          for (let c = 0; c < colCount; c++) {
            const item = leftPairs[i + c];
            if (!item) continue;
            const rx = margin + c * (colW + colGap);
            rowHeight = Math.max(
              rowHeight,
              drawMetadataItem(item, rx, y, colW, valueOffset)
            );
          }
          y += rowHeight + 1.4;
        }
        y += 2;
      }
    }

    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageW - margin, y);
    y += 4;

    const availW = contentW;
    const availH = pageH - y - margin;
    const imgAspect = canvas.width / Math.max(canvas.height, 1);

    let drawW = availW;
    let drawH = drawW / imgAspect;
    if (drawH > availH) {
      drawH = availH;
      drawW = drawH * imgAspect;
    }

    const drawX = margin + (availW - drawW) / 2;
    doc.addImage(imgData, 'PNG', drawX, y, drawW, drawH);

    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, params.filename, 'application/pdf', {
      category: 'schematic',
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'PDF export failed.',
    };
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [203, 213, 225];
}

function drawStrataLogSection(opts: {
  doc: jsPDF;
  strata?: StrataLayer[];
  unit: ReadingUnit;
  groundLevelMaod?: number | null;
  sectionTitle: string;
  margin: number;
  contentW: number;
  footerLimit: number;
  getY: () => number;
  setY: (nextY: number) => void;
  drawSectionHeading: (title: string, minContentMm?: number) => void;
}) {
  const {
    doc,
    strata,
    unit,
    groundLevelMaod,
    sectionTitle,
    margin,
    contentW,
    footerLimit,
    getY,
    setY,
    drawSectionHeading,
  } = opts;
  const rows = [...(strata ?? [])].sort((a, b) => a.fromDepth - b.fromDepth);
  if (rows.length === 0) return;

  drawSectionHeading(sectionTitle, 22);

  const bglHdr = unit === 'm' ? 'mBGL' : 'ftBGL';
  const elevHdr = unit === 'm' ? 'mAOD' : 'ftAOD';
  const hasGl =
    groundLevelMaod !== null &&
    groundLevelMaod !== undefined &&
    Number.isFinite(groundLevelMaod);

  const cols = hasGl
    ? [
        { label: 'Swatch', w: 12, align: 'left' as const },
        { label: `From (${bglHdr})`, w: 20, align: 'right' as const },
        { label: `To (${bglHdr})`, w: 20, align: 'right' as const },
        { label: `Thick (${unit})`, w: 20, align: 'right' as const },
        { label: `Elev (${elevHdr})`, w: 34, align: 'right' as const },
        { label: 'Geological Description', w: contentW - 106, align: 'left' as const },
      ]
    : [
        { label: 'Swatch', w: 12, align: 'left' as const },
        { label: `From (${bglHdr})`, w: 22, align: 'right' as const },
        { label: `To (${bglHdr})`, w: 22, align: 'right' as const },
        { label: `Thick (${unit})`, w: 22, align: 'right' as const },
        { label: 'Geological Description', w: contentW - 78, align: 'left' as const },
      ];

  const drawStrataHeader = () => {
    let curY = getY();
    doc.setFillColor(226, 232, 240);
    doc.rect(margin, curY, contentW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    let cx = margin;
    for (const col of cols) {
      const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
      doc.text(toPdfSafeText(col.label), tx, curY + 4.5, { align: col.align });
      cx += col.w;
    }
    curY += 7;
    setY(curY);
  };

  drawStrataHeader();

  rows.forEach((st, idx) => {
    const descCol = cols[cols.length - 1];
    const safeDesc = toPdfSafeText((st.description || '').trim() || '-');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const descLines = doc.splitTextToSize(safeDesc, descCol.w - 3);
    const rowH = Math.max(6, descLines.length * 3.8 + 2.2);

    if (getY() + rowH > footerLimit) {
      doc.addPage('a4', 'portrait');
      setY(14);
      drawStrataHeader();
    }

    const rowY = getY();
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, rowY - 0.5, contentW, rowH, 'F');
    }

    // Color swatch
    const [r, g, b] = hexToRgb(st.color || '#CBD5E1');
    doc.setFillColor(r, g, b);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin + 2.5, rowY + 1, 7, 3.6, 'FD');

    const thickness = Math.max(0, st.toDepth - st.fromDepth);
    const vals: string[] = hasGl
      ? [
          '',
          st.fromDepth.toFixed(2),
          st.toDepth.toFixed(2),
          thickness.toFixed(2),
          `${(groundLevelMaod! - st.fromDepth).toFixed(2)} -> ${(groundLevelMaod! - st.toDepth).toFixed(2)}`,
        ]
      : [
          '',
          st.fromDepth.toFixed(2),
          st.toDepth.toFixed(2),
          thickness.toFixed(2),
        ];

    let cx = margin;
    vals.forEach((val, cIdx) => {
      const col = cols[cIdx];
      if (cIdx > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
        doc.text(toPdfSafeText(val), tx, rowY + 3.6, { align: col.align });
      }
      cx += col.w;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(descLines, cx + 1.5, rowY + 3.6);

    setY(rowY + rowH);
  });

  setY(getY() + 4);
}

export interface InstallationReportElevationRow {
  point: string;
  bgl: string;
  maod: string;
  fromToc: string;
  fromBase: string;
  spacing: string;
  section: string;
}

export interface ExportInstallationReportParams {
  svgElement: SVGSVGElement | null;
  projectName: string;
  client?: string;
  boreholeName: string;
  location?: string;
  installationDate?: string;
  unit: ReadingUnit;
  planningModeLabel: string;
  leftMetadata: Array<[string, string]>;
  rightMetadata: Array<[string, string]>;
  notes?: string;
  strata?: StrataLayer[];
  groundLevelMaod?: number | null;
  elevationRows: InstallationReportElevationRow[];
  groutSummary: GroutSummary;
  siteDiary: SiteDiaryEntry[];
  photos: CompressedPhoto[];
  filename: string;
}

export async function exportInstallationReportPdf(
  params: ExportInstallationReportParams
): Promise<ExportResult> {
  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 14;
    let y = 14;

    const addFooterToAllPages = () => {
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 11, pageW - margin, pageH - 11);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(
            `Geotechnical Installation Tool | ${params.projectName} | ${params.boreholeName}`
          ),
          margin,
          pageH - 7
        );
        doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 7, {
          align: 'right',
        });
      }
    };

    const ensureSpace = (neededMm: number) => {
      if (y + neededMm > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
    };

    const drawSectionHeading = (title: string, minContentMm = 18) => {
      ensureSpace(12 + minContentMm);
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(toPdfSafeText(title), margin + 2.5, y + 4.9);
      y += 9.5;
    };

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 16, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(255, 255, 255);
    doc.text(
      toPdfSafeText(`MagEx Borehole Installation Report - ${params.boreholeName}`),
      margin + 4,
      y + 6.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subParts = [
      `Project: ${params.projectName}`,
      params.client ? `Client: ${params.client}` : '',
      params.location ? `Location: ${params.location}` : '',
      `Generated: ${formatDateTimeShort(new Date().toISOString())}`,
    ].filter(Boolean);
    doc.text(toPdfSafeText(subParts.join(' | ')), margin + 4, y + 12.2);
    y += 20;

    // 1. Borehole Geometry & Coordinates
    drawSectionHeading('1. Borehole Details & Coordinates');
    const leftPairs = params.leftMetadata;
    const rightPairs = params.rightMetadata;
    const colGap = 6;
    const colW = (contentW - colGap) / 2;

    const drawPairList = (
      items: Array<[string, string]>,
      rx: number,
      startY: number
    ): number => {
      let curY = startY;
      doc.setFontSize(8.5);
      for (const [k, v] of items) {
        const lbl = `${toPdfSafeText(k)}:`;
        const val = toPdfSafeText(v || '-');
        const labelOffset = 34;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        const lLines = doc.splitTextToSize(lbl, labelOffset - 2);
        doc.text(lLines, rx, curY);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const vLines = doc.splitTextToSize(val, Math.max(colW - labelOffset, 20));
        doc.text(vLines, rx + labelOffset, curY);

        curY += Math.max(lLines.length, vLines.length) * 4.2 + 1.2;
      }
      return curY;
    };

    const yL = drawPairList(leftPairs, margin, y);
    const yR = drawPairList(rightPairs, margin + colW + colGap, y);
    y = Math.max(yL, yR) + 1.5;

    if (params.installationDate || params.planningModeLabel) {
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      const line = [
        params.installationDate
          ? `Installation Date: ${formatDateTimeShort(params.installationDate)}`
          : '',
        `Mode: ${params.planningModeLabel}`,
      ]
        .filter(Boolean)
        .join(' | ');
      doc.text(toPdfSafeText(line), margin, y);
      y += 5;
    }

    if (params.notes?.trim()) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Installation Notes:', margin, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const nLines = doc.splitTextToSize(toPdfSafeText(params.notes), contentW);
      doc.text(nLines, margin, y);
      y += nLines.length * 4 + 2;
    }

    y += 2;

    // 1B. Geological Strata Log
    drawStrataLogSection({
      doc,
      strata: params.strata,
      unit: params.unit,
      groundLevelMaod: params.groundLevelMaod,
      sectionTitle: `1B. Geological Strata Log (${params.unit})`,
      margin,
      contentW,
      footerLimit,
      getY: () => y,
      setY: (nextY) => {
        y = nextY;
      },
      drawSectionHeading,
    });

    // 2. Calculated Elevations Table
    drawSectionHeading(
      `2. Calculated Elevations & Casing Sections (${params.unit}, Bottom-Up)`,
      20
    );
    const bglHdr = params.unit === 'm' ? 'mBGL' : 'ftBGL';
    const maodHdr = params.unit === 'm' ? 'mAOD' : 'ftAOD';
    const elevCols = [
      { label: 'Point', w: 40, align: 'left' as const },
      { label: bglHdr, w: 22, align: 'right' as const },
      { label: maodHdr, w: 24, align: 'right' as const },
      { label: 'From TOC', w: 24, align: 'right' as const },
      { label: 'From Base', w: 24, align: 'right' as const },
      { label: 'Spacing', w: 34, align: 'right' as const },
      { label: 'Sec.', w: 18, align: 'right' as const },
    ];

    const drawElevHeader = () => {
      doc.setFillColor(226, 232, 240);
      doc.rect(margin, y, contentW, 6.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(30, 41, 59);
      let cx = margin;
      for (const col of elevCols) {
        const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
        doc.text(toPdfSafeText(col.label), tx, y + 4.5, { align: col.align });
        cx += col.w;
      }
      y += 7;
    };

    drawElevHeader();
    doc.setFontSize(8);
    params.elevationRows.forEach((row, idx) => {
      if (y + 6 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
        drawElevHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y - 0.5, contentW, 5.5, 'F');
      }
      const vals = [
        row.point,
        row.bgl,
        row.maod,
        row.fromToc,
        row.fromBase,
        row.spacing,
        row.section,
      ];
      let cx = margin;
      vals.forEach((val, cIdx) => {
        const col = elevCols[cIdx];
        doc.setFont('helvetica', cIdx === 0 ? 'bold' : 'normal');
        doc.setTextColor(15, 23, 42);
        const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
        doc.text(toPdfSafeText(val), tx, y + 3.6, { align: col.align });
        cx += col.w;
      });
      y += 5.5;
    });
    y += 4;

    // 3. Grout Mix Design & Actual Materials Used
    const gs = params.groutSummary;
    const se = gs.startEstimate;
    // Reserve space for heading + mix design + Start Estimate vs Actual materials table so heading never splits from its body
    drawSectionHeading('3. Grout Mix Design & Materials Consumed', 78);

    const groutDesignLeft: Array<[string, string]> = [
      [
        'Borehole / Casing Dia',
        `${se.boreholeDiameterMm ?? '-'} mm / ${
          se.casingOuterDiameterMm ?? '-'
        } mm`,
      ],
      [
        'Grouted Depth',
        se.openPocketLengthM > 0.005
          ? `${se.groutedLengthM.toFixed(2)} m (${se.casedLengthM.toFixed(2)} m cased + ${se.openPocketLengthM.toFixed(2)} m open)`
          : `${se.groutedLengthM.toFixed(2)} m`,
      ],
      [
        'Start Vol (Neat / +Waste)',
        `${se.neatVolumeL.toFixed(1)} L / ${se.designVolumeL.toFixed(1)} L (+${
          se.wastagePercent
        }%)`,
      ],
      [
        'Start Ratio (W : C : B)',
        `${se.waterRatio} : ${se.cementRatio} : ${se.bentoniteRatio} (by wt)`,
      ],
    ];

    const groutDesignRight: Array<[string, string]> = [
      [
        'Bag Weights (Cem / Bent)',
        `${se.cementBagWeightKg} kg / ${se.bentoniteBagWeightKg} kg`,
      ],
      [
        'Start Batch Recipe',
        `${se.cementBagsPerMix} bag(s) cem (${se.cementPerMixKg} kg) + ${se.bentonitePerMixKg} kg bent + ${se.waterPerMixL} L water`,
      ],
      [
        'Start Yield / Density',
        `${se.yieldPerMixL.toFixed(1)} L / mix (${se.slurryDensityKgPerL.toFixed(3)} kg/L)`,
      ],
    ];

    const gyL = drawPairList(groutDesignLeft, margin, y);
    const gyR = drawPairList(groutDesignRight, margin + colW + colGap, y);
    y = Math.max(gyL, gyR) + 2;

    if (
      gs.hasLockedStartEstimate &&
      (Math.abs(se.designVolumeL - gs.designVolumeL) > 0.5 ||
        Math.abs(se.estimatedCementKg - gs.estimatedCementKg) > 0.5 ||
        Math.abs(se.yieldPerMixL - gs.yieldPerMixL) > 0.1)
    ) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      const noteLine = toPdfSafeText(
        `Comparison uses the locked Start Estimate (${se.waterRatio}:${se.cementRatio}:${se.bentoniteRatio}, ${se.designVolumeL.toFixed(1)} L); active calculator batch (${gs.yieldPerMixL.toFixed(1)} L/mix) differs.`
      );
      const lines = doc.splitTextToSize(noteLine, contentW);
      doc.text(lines, margin, y + 2.5);
      y += lines.length * 3.5 + 1.5;
    }

    // Start Estimate vs Actual Materials Comparison Table (including total kg for cement, bentonite & water)
    {
      const gCols = [
        { label: 'Material / Metric', w: 40, align: 'left' as const },
        { label: 'Start Estimate (Design)', w: 52, align: 'left' as const },
        { label: 'Actual Used (Diary)', w: 54, align: 'left' as const },
        { label: 'Diff (Actual - Start)', w: contentW - 146, align: 'left' as const },
      ];
      const drawGroutCompHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 6.2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of gCols) {
          doc.text(toPdfSafeText(col.label), cx + 1.5, y + 4.3);
          cx += col.w;
        }
        y += 6.5;
      };

      const diffMix = gs.totalMixesDone - se.estimatedMixesExact;
      const diffVolDesign = gs.totalGroutPumpedL - se.designVolumeL;
      const diffCemKg = gs.totalCementKg - se.estimatedCementKg;
      const diffBentKg = gs.totalBentoniteKg - se.estimatedBentoniteKg;
      const diffWaterL = gs.totalWaterL - se.estimatedWaterL;
      const fmtSigned = (n: number, dec = 1) => `${n >= 0 ? '+' : ''}${n.toFixed(dec)}`;

      const compRows: Array<[string, string, string, string]> = [
        [
          'Batches / Mixes',
          `${se.estimatedMixesExact.toFixed(1)} exact (${se.estimatedMixesCeil} whole)`,
          `${gs.totalMixesDone} mix${gs.totalMixesDone === 1 ? '' : 'es'}`,
          `${fmtSigned(diffMix, 1)} mixes`,
        ],
        [
          'Grout Volume',
          `${se.designVolumeL.toFixed(1)} L (Neat: ${se.neatVolumeL.toFixed(1)} L)`,
          `${gs.totalGroutPumpedL.toFixed(1)} L`,
          `${fmtSigned(diffVolDesign, 1)} L vs design (${fmtSigned(gs.volumeDiffVsNeatL, 1)} L vs neat)`,
        ],
        [
          'Cement (kg / bags)',
          `${se.estimatedCementKg.toFixed(1)} kg (${se.estimatedCementBagsExact.toFixed(1)} / ${se.estimatedCementBagsCeil} whole)`,
          `${gs.totalCementKg.toFixed(1)} kg (${gs.totalCementBagsExact.toFixed(2)} / ${gs.totalCementBagsCeil} whole)`,
          `${fmtSigned(diffCemKg, 1)} kg`,
        ],
        [
          'Bentonite (kg / bags)',
          `${se.estimatedBentoniteKg.toFixed(1)} kg (${se.estimatedBentoniteBagsExact.toFixed(1)} / ${se.estimatedBentoniteBagsCeil} whole)`,
          `${gs.totalBentoniteKg.toFixed(1)} kg (${gs.totalBentoniteBagsExact.toFixed(2)} / ${gs.totalBentoniteBagsCeil} whole)`,
          `${fmtSigned(diffBentKg, 1)} kg`,
        ],
        [
          'Water (L / kg)',
          `${se.estimatedWaterL.toFixed(1)} L (${se.estimatedWaterL.toFixed(1)} kg)`,
          `${gs.totalWaterL.toFixed(1)} L (${gs.totalWaterL.toFixed(1)} kg)`,
          `${fmtSigned(diffWaterL, 1)} L (${fmtSigned(diffWaterL, 1)} kg)`,
        ],
      ];

      drawGroutCompHeader();
      doc.setFontSize(7.8);
      compRows.forEach((rowVals, idx) => {
        const wrappedCells = rowVals.map((val, cIdx) =>
          doc.splitTextToSize(toPdfSafeText(val), gCols[cIdx].w - 3)
        );
        const maxLines = Math.max(...wrappedCells.map((l) => l.length), 1);
        const rowH = maxLines * 3.8 + 2.2;
        if (y + rowH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawGroutCompHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, rowH, 'F');
        }
        let cx = margin;
        wrappedCells.forEach((lines, cIdx) => {
          doc.setFont('helvetica', cIdx === 0 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
          doc.text(lines, cx + 1.5, y + 3.4);
          cx += gCols[cIdx].w;
        });
        y += rowH;
      });
      y += 3.5;
    }

    // 4. Site Diary Log & Casings Used
    drawSectionHeading(
      gs.casingUsageTotals.length > 0
        ? `4. Site Diary Log & Casings Used (${params.siteDiary.length} entries)`
        : `4. Site Diary Log (${params.siteDiary.length} entries)`,
      params.siteDiary.length > 0 ? 22 : 10
    );

    if (gs.casingUsageTotals.length > 0) {
      const cCols = [
        { label: 'Casing Dimension', w: 94, align: 'left' as const },
        { label: 'Sections Used', w: 42, align: 'right' as const },
        { label: `Total Length (${params.unit})`, w: contentW - 136, align: 'right' as const },
      ];
      ensureSpace(14 + gs.casingUsageTotals.length * 6);
      doc.setFillColor(224, 231, 255);
      doc.rect(margin, y, contentW, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(30, 27, 75);
      let cx = margin;
      for (const col of cCols) {
        const tx = col.align === 'right' ? cx + col.w - 2 : cx + 2;
        doc.text(toPdfSafeText(col.label), tx, y + 4.3, { align: col.align });
        cx += col.w;
      }
      y += 6.5;

      doc.setFontSize(7.8);
      gs.casingUsageTotals.forEach((ct, idx) => {
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, 5.5, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(toPdfSafeText(ct.dimension), margin + 2, y + 3.5);
        doc.text(String(ct.totalSections), margin + cCols[0].w + cCols[1].w - 2, y + 3.5, {
          align: 'right',
        });
        doc.text(
          `${ct.totalLength.toFixed(2)} ${params.unit}`,
          margin + contentW - 2,
          y + 3.5,
          { align: 'right' }
        );
        y += 5.5;
      });

      // Total row
      doc.setFillColor(238, 242, 255);
      doc.rect(margin, y - 0.5, contentW, 5.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 27, 75);
      doc.text('Total Casings Used', margin + 2, y + 3.7);
      doc.text(
        String(gs.totalCasingSections),
        margin + cCols[0].w + cCols[1].w - 2,
        y + 3.7,
        { align: 'right' }
      );
      doc.text(
        `${gs.totalCasingLength.toFixed(2)} ${params.unit}`,
        margin + contentW - 2,
        y + 3.7,
        { align: 'right' }
      );
      y += 8.5;
    }

    if (params.siteDiary.length === 0) {
      ensureSpace(8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No site diary entries recorded for this installation.', margin, y + 3);
      y += 9;
    } else {
      const diaryCols = [
        { label: 'Date & Time', w: 34, align: 'left' as const },
        { label: 'By', w: 24, align: 'left' as const },
        { label: 'Stage', w: 28, align: 'left' as const },
        { label: 'Mixes', w: 16, align: 'right' as const },
        { label: 'Field Notes, Casings & Materials', w: contentW - 102, align: 'left' as const },
      ];

      const drawDiaryHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of diaryCols) {
          const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
          doc.text(col.label, tx, y + 4.5, { align: col.align });
          cx += col.w;
        }
        y += 7;
      };

      drawDiaryHeader();
      doc.setFontSize(8);
      const sortedDiary = [...params.siteDiary].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      sortedDiary.forEach((entry, idx) => {
        const dtStr = toPdfSafeText(formatDateTimeShort(entry.timestamp));
        const byStr = toPdfSafeText(entry.author || '-');
        const stgStr = toPdfSafeText(entry.stage || '-');
        const mixStr = String(entry.mixesCount ?? 0);
        let rawNote = entry.notes || '-';
        const resolvedMat = resolveDiaryEntryMaterials(entry, {
          waterL: gs.waterPerMixL,
          cementKg: gs.cementPerMixKg,
          bentoniteKg: gs.bentonitePerMixKg,
          volumeL: gs.yieldPerMixL,
        });
        const hasEntryMaterials =
          entry.mixesCount > 0 ||
          resolvedMat.volumeL > 0 ||
          resolvedMat.cementKg > 0 ||
          resolvedMat.bentoniteKg > 0 ||
          resolvedMat.waterL > 0;
        if (hasEntryMaterials && !/kg\s*cem(?:ent)?/i.test(rawNote)) {
          const bVol = resolvedMat.volumeL.toFixed(1);
          const bCem = resolvedMat.cementKg.toFixed(1);
          const bBent = resolvedMat.bentoniteKg.toFixed(2);
          const bWat = resolvedMat.waterL.toFixed(1);
          rawNote = `${rawNote} [${bVol} L: ${bCem} kg cem, ${bBent} kg bent, ${bWat} L water]`;
        }
        if (entry.casingUsage && !/casing used:/i.test(rawNote) && !/\[casing:/i.test(rawNote)) {
          const cu = entry.casingUsage;
          const parts = [
            cu.dimension || 'Casing',
            cu.sectionsCount !== null ? `${cu.sectionsCount} sec` : '',
            cu.sectionLength !== null ? `x ${cu.sectionLength.toFixed(2)} ${params.unit}` : '',
            cu.sectionsCount !== null && cu.sectionLength !== null
              ? `= ${(cu.sectionsCount * cu.sectionLength).toFixed(2)} ${params.unit}`
              : '',
          ]
            .filter(Boolean)
            .join(' ');
          rawNote = `${rawNote} [Casing: ${parts}]`;
        }
        const noteStr = toPdfSafeText(rawNote);

        const noteLines = doc.splitTextToSize(noteStr, diaryCols[4].w - 3);
        const dtLines = doc.splitTextToSize(dtStr, diaryCols[0].w - 2);
        const byLines = doc.splitTextToSize(byStr, diaryCols[1].w - 2);
        const stgLines = doc.splitTextToSize(stgStr, diaryCols[2].w - 2);
        const rowLines = Math.max(
          noteLines.length,
          dtLines.length,
          byLines.length,
          stgLines.length,
          1
        );
        const rowH = rowLines * 4 + 2.5;

        if (y + rowH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawDiaryHeader();
        }

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, rowH, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        let cx = margin;
        doc.text(dtLines, cx + 1.5, y + 3.5);
        cx += diaryCols[0].w;
        doc.text(byLines, cx + 1.5, y + 3.5);
        cx += diaryCols[1].w;
        doc.text(stgLines, cx + 1.5, y + 3.5);
        cx += diaryCols[2].w;
        doc.setFont('helvetica', 'bold');
        doc.text(mixStr, cx + diaryCols[3].w - 1.5, y + 3.5, { align: 'right' });
        cx += diaryCols[3].w;
        doc.setFont('helvetica', 'normal');
        doc.text(noteLines, cx + 1.5, y + 3.5);

        y += rowH;
      });
    }

    // 5. Schematic Page
    if (params.svgElement) {
      const canvas = await serializeSvgToCanvas(params.svgElement, 2);
      const imgData = canvas.toDataURL('image/png');
      doc.addPage('a4', 'portrait');
      y = 14;
      drawSectionHeading('5. Installation & Casing Section Schematic');
      const availW = contentW;
      const availH = footerLimit - y - 2;
      const aspect = canvas.width / Math.max(canvas.height, 1);
      let drawW = availW;
      let drawH = drawW / aspect;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * aspect;
      }
      const drawX = margin + (availW - drawW) / 2;
      doc.addImage(imgData, 'PNG', drawX, y, drawW, drawH);
    }

    // 6. Site Photos Pages
    if (params.photos.length > 0) {
      doc.addPage('a4', 'portrait');
      y = 14;
      drawSectionHeading(`6. Installation Site Photos (${params.photos.length})`);
      const cardGap = 6;
      const cardW = (contentW - cardGap) / 2;
      const imgH = 58;
      const cardH = imgH + 14;

      for (let i = 0; i < params.photos.length; i += 2) {
        if (y + cardH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        for (let c = 0; c < 2; c++) {
          const ph = params.photos[i + c];
          if (!ph) continue;
          const cx = margin + c * (cardW + cardGap);
          doc.setDrawColor(203, 213, 225);
          doc.rect(cx, y, cardW, cardH);

          const imgFmt = ph.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          try {
            doc.addImage(ph.dataUrl, imgFmt, cx + 2, y + 2, cardW - 4, imgH);
          } catch {
            // Skip unreadable image format safely
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(15, 23, 42);
          const cap = toPdfSafeText(ph.caption || `Photo #${i + c + 1}`);
          doc.text(cap.slice(0, 48), cx + 2.5, y + imgH + 6.5);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(100, 116, 139);
          doc.text(
            toPdfSafeText(formatDateTimeShort(ph.takenAt)),
            cx + 2.5,
            y + imgH + 10.8
          );
        }
        y += cardH + 5;
      }
    }

    addFooterToAllPages();
    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, params.filename, 'application/pdf', {
      category: 'magex_report',
      projectName: params.projectName,
      boreholeName: params.boreholeName,
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Installation Report PDF export failed.',
    };
  }
}

export interface VwpReportElevationRow {
  point: string;
  bgl: string;
  maod: string;
  fromToc: string;
  fromBase: string;
  spacing: string;
}

export interface VwpReportSensorRow {
  label: string;
  installationTypeLabel?: string;
  tipDepth: string;
  filterSandRange?: string;
  bentoniteAboveRange?: string;
  bentoniteBelowRange?: string;
  serialNumber: string;
  model: string;
  kFactorKpa: string;
  kFactorMh2o: string;
  certZeroDigits?: string;
  airVsCertDiff?: string;
  airReading: string;
  bucketReading: string;
  installedReading: string;
  refBaseLabel: string;
  headMh2o: string;
  equivKpa: string;
  nodeSerial: string;
  nodeChannel?: string;
  gatewaySerial: string;
  notes?: string;
}

export interface ExportVwpReportParams {
  svgElement: SVGSVGElement | null;
  projectName: string;
  client?: string;
  boreholeName: string;
  location?: string;
  installationDate?: string;
  unit: ReadingUnit;
  leftMetadata: Array<[string, string]>;
  rightMetadata: Array<[string, string]>;
  notes?: string;
  strata?: StrataLayer[];
  groundLevelMaod?: number | null;
  elevationRows?: VwpReportElevationRow[];
  sensorRows: VwpReportSensorRow[];
  groutSummary: GroutSummary;
  siteDiary: SiteDiaryEntry[];
  photos: CompressedPhoto[];
  filename: string;
}

export async function exportVwpInstallationReportPdf(
  params: ExportVwpReportParams
): Promise<ExportResult> {
  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 14;
    let y = 14;

    const addFooterToAllPages = () => {
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 11, pageW - margin, pageH - 11);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(
            `Geotechnical Installation Tool | VWP Installation | ${params.projectName} | ${params.boreholeName}`
          ),
          margin,
          pageH - 7
        );
        doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 7, {
          align: 'right',
        });
      }
    };

    const ensureSpace = (neededMm: number) => {
      if (y + neededMm > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
    };

    const drawSectionHeading = (title: string, minContentMm = 18) => {
      ensureSpace(12 + minContentMm);
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(toPdfSafeText(title), margin + 2.5, y + 4.9);
      y += 9.5;
    };

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 16, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(255, 255, 255);
    doc.text(
      toPdfSafeText(`VWP Borehole Installation Report - ${params.boreholeName}`),
      margin + 4,
      y + 6.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subParts = [
      `Project: ${params.projectName}`,
      params.client ? `Client: ${params.client}` : '',
      params.location ? `Location: ${params.location}` : '',
      `Generated: ${formatDateTimeShort(new Date().toISOString())}`,
    ].filter(Boolean);
    doc.text(toPdfSafeText(subParts.join(' | ')), margin + 4, y + 12.2);
    y += 20;

    // 1. Borehole Details & Coordinates
    drawSectionHeading('1. Borehole Details & Coordinates');
    const colGap = 6;
    const colW = (contentW - colGap) / 2;

    const drawPairList = (
      items: Array<[string, string]>,
      rx: number,
      startY: number
    ): number => {
      let curY = startY;
      doc.setFontSize(8.5);
      for (const [k, v] of items) {
        const lbl = `${toPdfSafeText(k)}:`;
        const val = toPdfSafeText(v || '-');
        const labelOffset = 36;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        const lLines = doc.splitTextToSize(lbl, labelOffset - 2);
        doc.text(lLines, rx, curY);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const vLines = doc.splitTextToSize(val, Math.max(colW - labelOffset, 20));
        doc.text(vLines, rx + labelOffset, curY);

        curY += Math.max(lLines.length, vLines.length) * 4.2 + 1.2;
      }
      return curY;
    };

    const yL = drawPairList(params.leftMetadata, margin, y);
    const yR = drawPairList(params.rightMetadata, margin + colW + colGap, y);
    y = Math.max(yL, yR) + 1.5;

    if (params.installationDate) {
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(
        toPdfSafeText(
          `Installation Date: ${formatDateTimeShort(params.installationDate)}`
        ),
        margin,
        y
      );
      y += 5;
    }

    if (params.notes?.trim()) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Installation Notes:', margin, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const nLines = doc.splitTextToSize(toPdfSafeText(params.notes), contentW);
      doc.text(nLines, margin, y);
      y += nLines.length * 4 + 2;
    }
    y += 2;

    // 1B. Piezometer Elevations & Bottom-Up Spacings Table
    if (params.elevationRows && params.elevationRows.length > 0) {
      drawSectionHeading(
        `1B. Piezometer Elevations & Spacings (${params.unit}, Bottom-Up)`,
        20
      );
      const bglHdr = params.unit === 'm' ? 'mBGL' : 'ftBGL';
      const maodHdr = params.unit === 'm' ? 'mAOD' : 'ftAOD';
      const elevCols = [
        { label: 'Point', w: 44, align: 'left' as const },
        { label: bglHdr, w: 24, align: 'right' as const },
        { label: maodHdr, w: 26, align: 'right' as const },
        { label: 'From TOC', w: 26, align: 'right' as const },
        { label: 'From Base', w: 26, align: 'right' as const },
        { label: 'Spacing', w: 40, align: 'right' as const },
      ];

      const drawVwpElevHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of elevCols) {
          const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
          doc.text(toPdfSafeText(col.label), tx, y + 4.5, { align: col.align });
          cx += col.w;
        }
        y += 7;
      };

      drawVwpElevHeader();
      doc.setFontSize(8);
      params.elevationRows.forEach((row, idx) => {
        if (y + 6 > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawVwpElevHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, 5.5, 'F');
        }
        const vals = [
          row.point,
          row.bgl,
          row.maod,
          row.fromToc,
          row.fromBase,
          row.spacing,
        ];
        let cx = margin;
        vals.forEach((val, cIdx) => {
          const col = elevCols[cIdx];
          doc.setFont('helvetica', cIdx === 0 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
          const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
          doc.text(toPdfSafeText(val), tx, y + 3.6, { align: col.align });
          cx += col.w;
        });
        y += 5.5;
      });
      y += 4;
    }

    // 1C. Geological Strata Log
    drawStrataLogSection({
      doc,
      strata: params.strata,
      unit: params.unit,
      groundLevelMaod: params.groundLevelMaod,
      sectionTitle: `1C. Geological Strata Log (${params.unit})`,
      margin,
      contentW,
      footerLimit,
      getY: () => y,
      setY: (nextY) => {
        y = nextY;
      },
      drawSectionHeading,
    });

    // 2. VWP Calibration, Telemetry & Readings
    drawSectionHeading(
      `2. Vibrating Wire Piezometers (${params.sensorRows.length})`,
      params.sensorRows.length > 0 ? 48 : 10
    );
    if (params.sensorRows.length === 0) {
      ensureSpace(8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No piezometers configured for this borehole.', margin, y + 3);
      y += 9;
    } else {
      for (const s of params.sensorRows) {
        const hasExtraZones = Boolean(
          s.filterSandRange || s.bentoniteAboveRange || s.bentoniteBelowRange
        );
        ensureSpace(hasExtraZones ? 62 : 52);
        doc.setDrawColor(203, 213, 225);
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 7, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        const typeTag = s.installationTypeLabel ? ` | ${s.installationTypeLabel}` : '';
        doc.text(
          toPdfSafeText(
            `${s.label}${typeTag} | Tip Depth: ${s.tipDepth} | S/N: ${s.serialNumber}`
          ),
          margin + 2.5,
          y + 4.8
        );
        y += 9.5;

        const leftSensorPairs: Array<[string, string]> = [
          ['Install Type', s.installationTypeLabel || 'Fully Grouted'],
          ['Model / Type', s.model || '-'],
          ['K (kPa/digit)', s.kFactorKpa || '-'],
          ['Linear (mH2O/dig)', s.kFactorMh2o || '-'],
          ['Cert Zero (0 PSI/kPa)', s.certZeroDigits || '-'],
          ['Node S/N', s.nodeSerial || '-'],
          ['Channel No.', s.nodeChannel || '-'],
          ['Gateway S/N', s.gatewaySerial || '-'],
        ];
        const rightSensorPairs: Array<[string, string]> = [
          ...(s.filterSandRange
            ? [['Filter Sand', s.filterSandRange] as [string, string]]
            : []),
          ...(s.bentoniteAboveRange
            ? [['Bentonite (Above)', s.bentoniteAboveRange] as [string, string]]
            : []),
          ...(s.bentoniteBelowRange
            ? [['Bentonite (Below)', s.bentoniteBelowRange] as [string, string]]
            : []),
          [
            'Air Base',
            s.airVsCertDiff
              ? `${s.airReading || '-'} (${s.airVsCertDiff})`
              : s.airReading || '-',
          ],
          ['Bucket Base', s.bucketReading || '-'],
          ['Installed Reading', s.installedReading || '-'],
          [`Calc Head (${s.refBaseLabel})`, s.headMh2o || '-'],
          ['Equiv. Pressure', s.equivKpa || '-'],
        ];
        const syL = drawPairList(leftSensorPairs, margin + 2, y);
        const syR = drawPairList(rightSensorPairs, margin + colW + colGap, y);
        y = Math.max(syL, syR) + 1;

        if (s.notes?.trim()) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8);
          doc.setTextColor(71, 85, 105);
          const snLines = doc.splitTextToSize(toPdfSafeText(`Notes: ${s.notes}`), contentW - 4);
          doc.text(snLines, margin + 2, y);
          y += snLines.length * 3.8 + 1.5;
        }
        y += 2;
      }
    }

    // 3. Grout Mix Design & Actual Materials Used
    const gs = params.groutSummary;
    const se = gs.startEstimate;
    drawSectionHeading('3. Grout Mix Design & Materials Consumed', 78);

    const groutDesignLeft: Array<[string, string]> = [
      [
        'Borehole / Tremie Dia',
        `${se.boreholeDiameterMm ?? '-'} mm / ${
          se.casingOuterDiameterMm ?? '-'
        } mm`,
      ],
      [
        'Grouted Depth',
        se.openPocketLengthM > 0.005
          ? `${se.groutedLengthM.toFixed(2)} m (${se.casedLengthM.toFixed(2)} m cased + ${se.openPocketLengthM.toFixed(2)} m open)`
          : `${se.groutedLengthM.toFixed(2)} m`,
      ],
      [
        'Start Vol (Neat / +Waste)',
        `${se.neatVolumeL.toFixed(1)} L / ${se.designVolumeL.toFixed(1)} L (+${
          se.wastagePercent
        }%)`,
      ],
      [
        'Start Ratio (W : C : B)',
        `${se.waterRatio} : ${se.cementRatio} : ${se.bentoniteRatio} (by wt)`,
      ],
    ];

    const groutDesignRight: Array<[string, string]> = [
      [
        'Bag Weights (Cem / Bent)',
        `${se.cementBagWeightKg} kg / ${se.bentoniteBagWeightKg} kg`,
      ],
      [
        'Start Batch Recipe',
        `${se.cementBagsPerMix} bag(s) cem (${se.cementPerMixKg} kg) + ${se.bentonitePerMixKg} kg bent + ${se.waterPerMixL} L water`,
      ],
      [
        'Start Yield / Density',
        `${se.yieldPerMixL.toFixed(1)} L / mix (${se.slurryDensityKgPerL.toFixed(3)} kg/L)`,
      ],
    ];

    const gyL = drawPairList(groutDesignLeft, margin, y);
    const gyR = drawPairList(groutDesignRight, margin + colW + colGap, y);
    y = Math.max(gyL, gyR) + 2;

    if (
      gs.hasLockedStartEstimate &&
      (Math.abs(se.designVolumeL - gs.designVolumeL) > 0.5 ||
        Math.abs(se.estimatedCementKg - gs.estimatedCementKg) > 0.5 ||
        Math.abs(se.yieldPerMixL - gs.yieldPerMixL) > 0.1)
    ) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      const noteLine = toPdfSafeText(
        `Comparison uses the locked Start Estimate (${se.waterRatio}:${se.cementRatio}:${se.bentoniteRatio}, ${se.designVolumeL.toFixed(1)} L); active calculator batch (${gs.yieldPerMixL.toFixed(1)} L/mix) differs.`
      );
      const lines = doc.splitTextToSize(noteLine, contentW);
      doc.text(lines, margin, y + 2.5);
      y += lines.length * 3.5 + 1.5;
    }

    // Start Estimate vs Actual Materials Comparison Table (including total kg for cement, bentonite & water)
    {
      const gCols = [
        { label: 'Material / Metric', w: 40, align: 'left' as const },
        { label: 'Start Estimate (Design)', w: 52, align: 'left' as const },
        { label: 'Actual Used (Diary)', w: 54, align: 'left' as const },
        { label: 'Diff (Actual - Start)', w: contentW - 146, align: 'left' as const },
      ];
      const drawGroutCompHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 6.2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of gCols) {
          doc.text(toPdfSafeText(col.label), cx + 1.5, y + 4.3);
          cx += col.w;
        }
        y += 6.5;
      };

      const diffMix = gs.totalMixesDone - se.estimatedMixesExact;
      const diffVolDesign = gs.totalGroutPumpedL - se.designVolumeL;
      const diffCemKg = gs.totalCementKg - se.estimatedCementKg;
      const diffBentKg = gs.totalBentoniteKg - se.estimatedBentoniteKg;
      const diffWaterL = gs.totalWaterL - se.estimatedWaterL;
      const fmtSigned = (n: number, dec = 1) => `${n >= 0 ? '+' : ''}${n.toFixed(dec)}`;

      const compRows: Array<[string, string, string, string]> = [
        [
          'Batches / Mixes',
          `${se.estimatedMixesExact.toFixed(1)} exact (${se.estimatedMixesCeil} whole)`,
          `${gs.totalMixesDone} mix${gs.totalMixesDone === 1 ? '' : 'es'}`,
          `${fmtSigned(diffMix, 1)} mixes`,
        ],
        [
          'Grout Volume',
          `${se.designVolumeL.toFixed(1)} L (Neat: ${se.neatVolumeL.toFixed(1)} L)`,
          `${gs.totalGroutPumpedL.toFixed(1)} L`,
          `${fmtSigned(diffVolDesign, 1)} L vs design (${fmtSigned(gs.volumeDiffVsNeatL, 1)} L vs neat)`,
        ],
        [
          'Cement (kg / bags)',
          `${se.estimatedCementKg.toFixed(1)} kg (${se.estimatedCementBagsExact.toFixed(1)} / ${se.estimatedCementBagsCeil} whole)`,
          `${gs.totalCementKg.toFixed(1)} kg (${gs.totalCementBagsExact.toFixed(2)} / ${gs.totalCementBagsCeil} whole)`,
          `${fmtSigned(diffCemKg, 1)} kg`,
        ],
        [
          'Bentonite (kg / bags)',
          `${se.estimatedBentoniteKg.toFixed(1)} kg (${se.estimatedBentoniteBagsExact.toFixed(1)} / ${se.estimatedBentoniteBagsCeil} whole)`,
          `${gs.totalBentoniteKg.toFixed(1)} kg (${gs.totalBentoniteBagsExact.toFixed(2)} / ${gs.totalBentoniteBagsCeil} whole)`,
          `${fmtSigned(diffBentKg, 1)} kg`,
        ],
        [
          'Water (L / kg)',
          `${se.estimatedWaterL.toFixed(1)} L (${se.estimatedWaterL.toFixed(1)} kg)`,
          `${gs.totalWaterL.toFixed(1)} L (${gs.totalWaterL.toFixed(1)} kg)`,
          `${fmtSigned(diffWaterL, 1)} L (${fmtSigned(diffWaterL, 1)} kg)`,
        ],
      ];

      drawGroutCompHeader();
      doc.setFontSize(7.8);
      compRows.forEach((rowVals, idx) => {
        const wrappedCells = rowVals.map((val, cIdx) =>
          doc.splitTextToSize(toPdfSafeText(val), gCols[cIdx].w - 3)
        );
        const maxLines = Math.max(...wrappedCells.map((l) => l.length), 1);
        const rowH = maxLines * 3.8 + 2.2;
        if (y + rowH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawGroutCompHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, rowH, 'F');
        }
        let cx = margin;
        wrappedCells.forEach((lines, cIdx) => {
          doc.setFont('helvetica', cIdx === 0 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
          doc.text(lines, cx + 1.5, y + 3.4);
          cx += gCols[cIdx].w;
        });
        y += rowH;
      });
      y += 3.5;
    }

    // 4. Site Diary Log & Casings Used
    drawSectionHeading(
      gs.casingUsageTotals.length > 0
        ? `4. Site Diary Log & Casings Used (${params.siteDiary.length} entries)`
        : `4. Site Diary Log (${params.siteDiary.length} entries)`,
      params.siteDiary.length > 0 ? 22 : 10
    );

    if (gs.casingUsageTotals.length > 0) {
      const cCols = [
        { label: 'Casing Dimension', w: 94, align: 'left' as const },
        { label: 'Sections Used', w: 42, align: 'right' as const },
        { label: `Total Length (${params.unit})`, w: contentW - 136, align: 'right' as const },
      ];
      ensureSpace(14 + gs.casingUsageTotals.length * 6);
      doc.setFillColor(224, 231, 255);
      doc.rect(margin, y, contentW, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(30, 27, 75);
      let cx = margin;
      for (const col of cCols) {
        const tx = col.align === 'right' ? cx + col.w - 2 : cx + 2;
        doc.text(toPdfSafeText(col.label), tx, y + 4.3, { align: col.align });
        cx += col.w;
      }
      y += 6.5;

      doc.setFontSize(7.8);
      gs.casingUsageTotals.forEach((ct, idx) => {
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, 5.5, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(toPdfSafeText(ct.dimension), margin + 2, y + 3.5);
        doc.text(String(ct.totalSections), margin + cCols[0].w + cCols[1].w - 2, y + 3.5, {
          align: 'right',
        });
        doc.text(
          `${ct.totalLength.toFixed(2)} ${params.unit}`,
          margin + contentW - 2,
          y + 3.5,
          { align: 'right' }
        );
        y += 5.5;
      });

      // Total row
      doc.setFillColor(238, 242, 255);
      doc.rect(margin, y - 0.5, contentW, 5.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 27, 75);
      doc.text('Total Casings Used', margin + 2, y + 3.7);
      doc.text(
        String(gs.totalCasingSections),
        margin + cCols[0].w + cCols[1].w - 2,
        y + 3.7,
        { align: 'right' }
      );
      doc.text(
        `${gs.totalCasingLength.toFixed(2)} ${params.unit}`,
        margin + contentW - 2,
        y + 3.7,
        { align: 'right' }
      );
      y += 8.5;
    }

    if (params.siteDiary.length === 0) {
      ensureSpace(8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No site diary entries recorded for this installation.', margin, y + 3);
      y += 9;
    } else {
      const diaryCols = [
        { label: 'Date & Time', w: 34, align: 'left' as const },
        { label: 'By', w: 24, align: 'left' as const },
        { label: 'Stage', w: 28, align: 'left' as const },
        { label: 'Mixes', w: 16, align: 'right' as const },
        { label: 'Field Notes, Casings & Materials', w: contentW - 102, align: 'left' as const },
      ];

      const drawDiaryHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of diaryCols) {
          const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
          doc.text(col.label, tx, y + 4.5, { align: col.align });
          cx += col.w;
        }
        y += 7;
      };

      drawDiaryHeader();
      doc.setFontSize(8);
      const sortedDiary = [...params.siteDiary].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      sortedDiary.forEach((entry, idx) => {
        const dtStr = toPdfSafeText(formatDateTimeShort(entry.timestamp));
        const byStr = toPdfSafeText(entry.author || '-');
        const stgStr = toPdfSafeText(entry.stage || '-');
        const mixStr = String(entry.mixesCount ?? 0);
        let rawNote = entry.notes || '-';
        const resolvedMat = resolveDiaryEntryMaterials(entry, {
          waterL: gs.waterPerMixL,
          cementKg: gs.cementPerMixKg,
          bentoniteKg: gs.bentonitePerMixKg,
          volumeL: gs.yieldPerMixL,
        });
        const hasEntryMaterials =
          entry.mixesCount > 0 ||
          resolvedMat.volumeL > 0 ||
          resolvedMat.cementKg > 0 ||
          resolvedMat.bentoniteKg > 0 ||
          resolvedMat.waterL > 0;
        if (hasEntryMaterials && !/kg\s*cem(?:ent)?/i.test(rawNote)) {
          const bVol = resolvedMat.volumeL.toFixed(1);
          const bCem = resolvedMat.cementKg.toFixed(1);
          const bBent = resolvedMat.bentoniteKg.toFixed(2);
          const bWat = resolvedMat.waterL.toFixed(1);
          rawNote = `${rawNote} [${bVol} L: ${bCem} kg cem, ${bBent} kg bent, ${bWat} L water]`;
        }
        if (entry.casingUsage && !/casing used:/i.test(rawNote) && !/\[casing:/i.test(rawNote)) {
          const cu = entry.casingUsage;
          const parts = [
            cu.dimension || 'Casing',
            cu.sectionsCount !== null ? `${cu.sectionsCount} sec` : '',
            cu.sectionLength !== null ? `x ${cu.sectionLength.toFixed(2)} ${params.unit}` : '',
            cu.sectionsCount !== null && cu.sectionLength !== null
              ? `= ${(cu.sectionsCount * cu.sectionLength).toFixed(2)} ${params.unit}`
              : '',
          ]
            .filter(Boolean)
            .join(' ');
          rawNote = `${rawNote} [Casing: ${parts}]`;
        }
        const noteStr = toPdfSafeText(rawNote);

        const noteLines = doc.splitTextToSize(noteStr, diaryCols[4].w - 3);
        const dtLines = doc.splitTextToSize(dtStr, diaryCols[0].w - 2);
        const byLines = doc.splitTextToSize(byStr, diaryCols[1].w - 2);
        const stgLines = doc.splitTextToSize(stgStr, diaryCols[2].w - 2);
        const rowLines = Math.max(
          noteLines.length,
          dtLines.length,
          byLines.length,
          stgLines.length,
          1
        );
        const rowH = rowLines * 4 + 2.5;

        if (y + rowH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawDiaryHeader();
        }

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, rowH, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        let cx = margin;
        doc.text(dtLines, cx + 1.5, y + 3.5);
        cx += diaryCols[0].w;
        doc.text(byLines, cx + 1.5, y + 3.5);
        cx += diaryCols[1].w;
        doc.text(stgLines, cx + 1.5, y + 3.5);
        cx += diaryCols[2].w;
        doc.setFont('helvetica', 'bold');
        doc.text(mixStr, cx + diaryCols[3].w - 1.5, y + 3.5, { align: 'right' });
        cx += diaryCols[3].w;
        doc.setFont('helvetica', 'normal');
        doc.text(noteLines, cx + 1.5, y + 3.5);

        y += rowH;
      });
    }

    // 5. Schematic Page
    if (params.svgElement) {
      const canvas = await serializeSvgToCanvas(params.svgElement, 2);
      const imgData = canvas.toDataURL('image/png');
      doc.addPage('a4', 'portrait');
      y = 14;
      drawSectionHeading('5. VWP Borehole Installation Schematic');
      const availW = contentW;
      const availH = footerLimit - y - 2;
      const aspect = canvas.width / Math.max(canvas.height, 1);
      let drawW = availW;
      let drawH = drawW / aspect;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * aspect;
      }
      const drawX = margin + (availW - drawW) / 2;
      doc.addImage(imgData, 'PNG', drawX, y, drawW, drawH);
    }

    // 6. Site Photos
    if (params.photos.length > 0) {
      doc.addPage('a4', 'portrait');
      y = 14;
      drawSectionHeading(`6. Installation Site Photos (${params.photos.length})`);
      const cardGap = 6;
      const cardW = (contentW - cardGap) / 2;
      const imgH = 58;
      const cardH = imgH + 14;

      for (let i = 0; i < params.photos.length; i += 2) {
        if (y + cardH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        for (let c = 0; c < 2; c++) {
          const ph = params.photos[i + c];
          if (!ph) continue;
          const cx = margin + c * (cardW + cardGap);
          doc.setDrawColor(203, 213, 225);
          doc.rect(cx, y, cardW, cardH);

          const imgFmt = ph.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          try {
            doc.addImage(ph.dataUrl, imgFmt, cx + 2, y + 2, cardW - 4, imgH);
          } catch {
            // Skip unreadable image safely
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(15, 23, 42);
          const cap = toPdfSafeText(ph.caption || `Photo #${i + c + 1}`);
          doc.text(cap.slice(0, 48), cx + 2.5, y + imgH + 6.5);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(100, 116, 139);
          doc.text(
            toPdfSafeText(formatDateTimeShort(ph.takenAt)),
            cx + 2.5,
            y + imgH + 10.8
          );
        }
        y += cardH + 5;
      }
    }

    addFooterToAllPages();
    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, params.filename, 'application/pdf', {
      category: 'vwp_report',
      projectName: params.projectName,
      boreholeName: params.boreholeName,
    });
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : 'VWP Installation Report PDF export failed.',
    };
  }
}

export interface MagExGraphSummaryRow {
  magnet: string;
  firstVal: string;
  latestVal: string;
  minVal: string;
  maxVal: string;
  spreadVal: string;
}

export interface ExportMagExGraphPdfParams {
  svgElement: SVGSVGElement;
  projectName: string;
  client?: string;
  boreholeName: string;
  location?: string;
  metricTitle: string;
  leftMetadata: Array<[string, string]>;
  rightMetadata: Array<[string, string]>;
  summaryRows: MagExGraphSummaryRow[];
  filename: string;
}

export async function exportMagExGraphPdf(
  params: ExportMagExGraphPdfParams
): Promise<ExportResult> {
  try {
    const canvas = await serializeSvgToCanvas(params.svgElement, 3);
    const imgData = canvas.toDataURL('image/png');

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 13;
    let y = 12;

    const addFooterToAllPages = () => {
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(
            `Geotechnical Installation Tool | MagEx Readings Graph | ${params.projectName} | ${params.boreholeName}`
          ),
          margin,
          pageH - 6
        );
        doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 6, {
          align: 'right',
        });
      }
    };

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 15, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(
      toPdfSafeText(`${params.boreholeName} - Multi-Magnet Displacement Graph`),
      margin + 4,
      y + 6.2
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subParts = [
      `Project: ${params.projectName}`,
      params.client ? `Client: ${params.client}` : '',
      params.location ? `Location: ${params.location}` : '',
      params.metricTitle,
      `Generated: ${formatDateTimeShort(new Date().toISOString())}`,
    ].filter(Boolean);
    doc.text(toPdfSafeText(subParts.join(' | ')), margin + 4, y + 11.6);
    y += 18;

    // 2-Column Metadata Bar
    const colGap = 10;
    const colW = (contentW - colGap) / 2;
    const drawPairList = (
      items: Array<[string, string]>,
      rx: number,
      startY: number
    ): number => {
      let curY = startY;
      doc.setFontSize(8.5);
      for (const [k, v] of items) {
        const lbl = `${toPdfSafeText(k)}:`;
        const val = toPdfSafeText(v || '-');
        const labelOffset = 34;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        const lLines = doc.splitTextToSize(lbl, labelOffset - 2);
        doc.text(lLines, rx, curY);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const vLines = doc.splitTextToSize(val, Math.max(colW - labelOffset, 24));
        doc.text(vLines, rx + labelOffset, curY);

        curY += Math.max(lLines.length, vLines.length) * 4 + 1;
      }
      return curY;
    };

    const yL = drawPairList(params.leftMetadata, margin, y);
    const yR = drawPairList(params.rightMetadata, margin + colW + colGap, y);
    y = Math.max(yL, yR) + 1.5;

    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageW - margin, y);
    y += 3.5;

    // Graph Image on Page 1
    const availW = contentW;
    const availH = footerLimit - y - 2;
    const imgAspect = canvas.width / Math.max(canvas.height, 1);

    let drawW = availW;
    let drawH = drawW / imgAspect;
    if (drawH > availH) {
      drawH = availH;
      drawW = drawH * imgAspect;
    }
    const drawX = margin + (availW - drawW) / 2;
    doc.addImage(imgData, 'PNG', drawX, y, drawW, drawH);

    // Summary Table on Page 2 (clean spacing, zero crowding)
    if (params.summaryRows.length > 0) {
      doc.addPage('a4', 'landscape');
      y = 14;

      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y, contentW, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(`Visible Magnets Summary - ${params.metricTitle}`),
        margin + 3,
        y + 5.1
      );
      y += 10;

      const cols = [
        { label: 'Magnet', w: 52, align: 'left' as const },
        { label: 'First Visible', w: 44, align: 'right' as const },
        { label: 'Latest Visible', w: 44, align: 'right' as const },
        { label: 'Min', w: 44, align: 'right' as const },
        { label: 'Max', w: 44, align: 'right' as const },
        { label: 'Spread (Max - Min)', w: contentW - 228, align: 'right' as const },
      ];

      const drawTableHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        let cx = margin;
        for (const col of cols) {
          const tx = col.align === 'right' ? cx + col.w - 2 : cx + 2;
          doc.text(toPdfSafeText(col.label), tx, y + 4.8, { align: col.align });
          cx += col.w;
        }
        y += 7.5;
      };

      drawTableHeader();
      doc.setFontSize(8.5);

      params.summaryRows.forEach((row, idx) => {
        if (y + 6.5 > footerLimit) {
          doc.addPage('a4', 'landscape');
          y = 14;
          drawTableHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.5, contentW, 6, 'F');
        }

        const cells = [
          row.magnet,
          row.firstVal,
          row.latestVal,
          row.minVal,
          row.maxVal,
          row.spreadVal,
        ];
        let cx = margin;
        cells.forEach((val, cIdx) => {
          const col = cols[cIdx];
          doc.setFont('helvetica', cIdx === 0 || cIdx === 2 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
          const tx = col.align === 'right' ? cx + col.w - 2 : cx + 2;
          doc.text(toPdfSafeText(val), tx, y + 4, { align: col.align });
          cx += col.w;
        });
        y += 6;
      });
    }

    addFooterToAllPages();
    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, params.filename, 'application/pdf', {
      category: 'graph',
      projectName: params.projectName,
      boreholeName: params.boreholeName,
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Graph PDF export failed.',
    };
  }
}

function getImageNaturalSize(
  dataUrl: string
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function formatShiftDateForPdf(isoDate: string): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return isoDate;
}

async function loadImageAsWhiteBackedPngDataUrl(
  url: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        resolve(null);
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function buildShiftReportPdfBytes(
  report: ShiftReport
): Promise<Uint8Array> {
  const shiftLogo = await loadImageAsWhiteBackedPngDataUrl(
    '/assets/aistudio/image_59022db4.png'
  );

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth(); // 210
    const pageH = doc.internal.pageSize.getHeight(); // 297
    const margin = 10;
    const contentW = pageW - margin * 2; // 190
    const footerLimit = pageH - 12;

    const drawCheckmark = (cx: number, cy: number) => {
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.5);
      doc.line(cx - 1.5, cy + 0.1, cx - 0.3, cy + 1.3);
      doc.line(cx - 0.3, cy + 1.3, cx + 1.8, cy - 1.4);
      doc.setLineWidth(0.25);
    };

    const drawShiftHeader = (): number => {
      const hy = 9;
      const hh = 15;
      const rightBoxW = 58;
      const leftBoxW = contentW - rightBoxW;

      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.25);
      doc.rect(margin, hy, leftBoxW, hh);
      doc.rect(margin + leftBoxW, hy, rightBoxW, hh);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Shift Report', margin + leftBoxW / 2, hy + 9.2, { align: 'center' });

      if (shiftLogo) {
        const padX = 2.5;
        const padY = 1.6;
        const maxW = rightBoxW - padX * 2;
        const maxH = hh - padY * 2;
        const scale = Math.min(maxW / shiftLogo.width, maxH / shiftLogo.height);
        const drawW = shiftLogo.width * scale;
        const drawH = shiftLogo.height * scale;
        const imgX = margin + leftBoxW + (rightBoxW - drawW) / 2;
        const imgY = hy + (hh - drawH) / 2;
        doc.addImage(shiftLogo.dataUrl, 'PNG', imgX, imgY, drawW, drawH);
      } else {
        // Fallback vector emblem if logo asset fails to load
        const bx = margin + leftBoxW + 4;
        const by = hy + 2;
        doc.setFillColor(13, 148, 136);
        doc.circle(bx + 5.2, by + 6.5, 4.3, 'F');
        doc.setDrawColor(13, 148, 136);
        doc.setLineWidth(0.6);
        doc.line(bx + 5.2, by + 0.8, bx + 1.1, by + 6.5);
        doc.line(bx + 5.2, by + 0.8, bx + 9.3, by + 6.5);
        doc.line(bx + 5.2, by + 0.8, bx + 5.2, by + 11.2);
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.45);
        doc.line(bx + 5.2, by + 2.6, bx + 5.2, by + 9.6);
        doc.setLineWidth(0.25);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(13, 148, 136);
        doc.text('UNEARTHED', bx + 11.5, by + 6.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.text('GEOTECHNICAL', bx + 11.5, by + 10.2);
      }

      return hy + hh + 3.5;
    };

    const addFooterToAllPages = () => {
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 9, pageW - margin, pageH - 9);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        const siteLabel = report.siteName || report.jobNumber || 'Field Shift';
        doc.text(
          toPdfSafeText(`Geotechnical Installation Tool | Shift Report | ${siteLabel}`),
          margin,
          pageH - 5
        );
        doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 5, {
          align: 'right',
        });
      }
    };

    const ensurePageSpace = (curY: number, neededMm: number): number => {
      if (curY + neededMm > footerLimit) {
        doc.addPage('a4', 'portrait');
        return drawShiftHeader();
      }
      return curY;
    };

    // ================= PAGE 1 =================
    let y = drawShiftHeader();
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.25);

    const leftColW = 114;
    const rightColW = contentW - leftColW;

    // Row 1: Job Number | Date
    {
      const jobLines = doc.splitTextToSize(
        toPdfSafeText(report.jobNumber || ''),
        leftColW - 28
      );
      const dateText = toPdfSafeText(formatShiftDateForPdf(report.date));
      const rowH = Math.max(8, jobLines.length * 4 + 3.5);
      doc.rect(margin, y, leftColW, rowH);
      doc.rect(margin + leftColW, y, rightColW, rowH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Job Number:', margin + 2, y + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.text(jobLines, margin + 24, y + 5.2);

      doc.setFont('helvetica', 'bold');
      doc.text('Date:', margin + leftColW + 2, y + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.text(dateText, margin + leftColW + 13, y + 5.2);
      y += rowH;
    }

    // Row 2: Site Name & Client/Contact | Site Supervisor Names
    {
      const siteLines = doc.splitTextToSize(
        toPdfSafeText(report.siteName || ''),
        leftColW - 22
      );
      const clientLines = doc.splitTextToSize(
        toPdfSafeText(report.clientAndContact || ''),
        leftColW - 35
      );
      const supLines = doc.splitTextToSize(
        toPdfSafeText(report.siteSupervisorNames || ''),
        rightColW - 4
      );
      const leftH =
        4.5 + Math.max(siteLines.length, 1) * 4 + 2 + Math.max(clientLines.length, 1) * 4 + 3;
      const rightH = 6.5 + Math.max(supLines.length, 1) * 4 + 3;
      const rowH = Math.max(15, leftH, rightH);

      doc.rect(margin, y, leftColW, rowH);
      doc.rect(margin + leftColW, y, rightColW, rowH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Site Name:', margin + 2, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.text(siteLines, margin + 21, y + 5);

      const clientY = y + 5 + Math.max(siteLines.length, 1) * 4 + 1.5;
      doc.setFont('helvetica', 'bold');
      doc.text('Client and Contact:', margin + 2, clientY);
      doc.setFont('helvetica', 'normal');
      doc.text(clientLines, margin + 33, clientY);

      doc.setFont('helvetica', 'bold');
      doc.text('Site Supervisor Names:', margin + leftColW + 2, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.text(supLines, margin + leftColW + 2, y + 10);

      y += rowH;
    }

    // Row 3: Site Conditions | Weather
    {
      const scLines = doc.splitTextToSize(
        toPdfSafeText(report.siteConditions || ''),
        leftColW - 28
      );
      const wLines = doc.splitTextToSize(
        toPdfSafeText(report.weather || ''),
        rightColW - 20
      );
      const rowH = Math.max(9.5, Math.max(scLines.length, wLines.length) * 4 + 4);
      doc.rect(margin, y, leftColW, rowH);
      doc.rect(margin + leftColW, y, rightColW, rowH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Site Conditions:', margin + 2, y + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(scLines, margin + 27, y + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.text('Weather:', margin + leftColW + 2, y + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(wLines, margin + leftColW + 17, y + 5.5);
      y += rowH;
    }

    // Row 4 & 5: Shift Times & Work Times
    const timeColWidths = [24, 42, 24, 44, 24, 32]; // sum = 190
    const drawTimeRow = (
      startLbl: string,
      startVal: string,
      endLbl: string,
      endVal: string,
      totVal: string
    ) => {
      const rowH = 8.5;
      let cx = margin;
      const cells: Array<{ text: string; bold: boolean }> = [
        { text: startLbl, bold: true },
        { text: startVal, bold: false },
        { text: endLbl, bold: true },
        { text: endVal, bold: false },
        { text: 'Total Hours', bold: true },
        { text: totVal, bold: false },
      ];
      cells.forEach((cell, idx) => {
        const w = timeColWidths[idx];
        doc.rect(cx, y, w, rowH);
        doc.setFont('helvetica', cell.bold ? 'bold' : 'normal');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text(toPdfSafeText(cell.text || ''), cx + 2, y + 5.5);
        cx += w;
      });
      y += rowH;
    };

    drawTimeRow(
      'Shift Start',
      report.shiftStartTime,
      'Shift End',
      report.shiftEndTime,
      report.shiftTotalHours
    );
    drawTimeRow(
      'Work Start',
      report.workStartTime,
      'Work End',
      report.workEndTime,
      report.workTotalHours
    );

    // Row 6: Work Type (X) 2x4 Grid
    {
      const wtLabelW = 24;
      const wtCellW = (contentW - wtLabelW) / 4; // 41.5mm each
      const wtRowH = 11.5;
      const totalWtH = wtRowH * 2;
      doc.rect(margin, y, wtLabelW, totalWtH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Work Type', margin + 2, y + 6);
      doc.text('(X)', margin + 2, y + 10.5);

      const workTypeGrid: Array<Array<{ id: ShiftWorkType; label: string }>> = [
        [
          { id: 'inspection', label: 'Inspection' },
          { id: 'installation', label: 'Installation' },
          { id: 'maintenance', label: 'Maintenance/Remedial' },
          { id: 'monitoring', label: 'Monitoring Survey' },
        ],
        [
          { id: 'ground_investigations', label: 'Ground Investigations' },
          { id: 'geophysical', label: 'Geophysical Survey' },
          { id: 'utilities_drainage', label: 'Utilities / Drainage Survey' },
          { id: 'topographical', label: 'Topographical Survey / Setting Out' },
        ],
      ];

      const selectedSet = new Set(report.workTypes);
      workTypeGrid.forEach((rowItems, rIdx) => {
        rowItems.forEach((item, cIdx) => {
          const cx = margin + wtLabelW + cIdx * wtCellW;
          const cy = y + rIdx * wtRowH;
          doc.rect(cx, cy, wtCellW, wtRowH);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.5);
          doc.setTextColor(15, 23, 42);
          const lblLines = doc.splitTextToSize(item.label, wtCellW - 3);
          doc.text(lblLines.slice(0, 2), cx + wtCellW / 2, cy + 3.8, {
            align: 'center',
          });

          if (selectedSet.has(item.id)) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(15, 23, 42);
            doc.text('X', cx + wtCellW / 2, cy + 10.2, { align: 'center' });
          } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(203, 213, 225);
            doc.text('X', cx + wtCellW / 2, cy + 10.2, { align: 'center' });
          }
        });
      });
      doc.setTextColor(15, 23, 42);
      y += totalWtH;
    }

    // Row 7: Operative Names
    {
      const opLines = doc.splitTextToSize(
        toPdfSafeText(report.operativeNames || ''),
        contentW - 34
      );
      const rowH = Math.max(9.5, opLines.length * 4 + 4);
      doc.rect(margin, y, contentW, rowH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Operative Names:', margin + 2, y + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(opLines, margin + 32, y + 5.5);
      y += rowH;
    }

    // Row 8: Tasks Table
    {
      const tasksToRender = [...report.tasks];
      while (tasksToRender.length < 3) {
        tasksToRender.push({ id: `blank-${tasksToRender.length}`, from: '', to: '', description: '' });
      }
      const taskPad = 2.5;
      const taskColW = [18, 18, contentW - taskPad * 2 - 36]; // inside padded container
      const innerW = contentW - taskPad * 2;

      // Header row of Tasks block
      const drawTasksBlockHeader = () => {
        doc.rect(margin, y, contentW, 13);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text('Tasks:', margin + 2, y + 4.8);
        const hy = y + 6.5;
        doc.setFillColor(248, 250, 252);
        doc.rect(margin + taskPad, hy, taskColW[0], 6, 'FD');
        doc.rect(margin + taskPad + taskColW[0], hy, taskColW[1], 6, 'FD');
        doc.rect(margin + taskPad + taskColW[0] + taskColW[1], hy, taskColW[2], 6, 'FD');
        doc.setFontSize(8);
        doc.text('From', margin + taskPad + taskColW[0] / 2, hy + 4.2, { align: 'center' });
        doc.text('To', margin + taskPad + taskColW[0] + taskColW[1] / 2, hy + 4.2, { align: 'center' });
        doc.text(
          'Description',
          margin + taskPad + taskColW[0] + taskColW[1] + taskColW[2] / 2,
          hy + 4.2,
          { align: 'center' }
        );
        y += 12.5;
      };

      y = ensurePageSpace(y, 24);
      drawTasksBlockHeader();

      for (const t of tasksToRender) {
        const descLines = doc.splitTextToSize(
          toPdfSafeText(t.description || ''),
          taskColW[2] - 4
        );
        const rH = Math.max(6.2, descLines.length * 3.8 + 2.4);
        if (y + rH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = drawShiftHeader();
          drawTasksBlockHeader();
        }
        // Outer side borders + inner task cell borders
        doc.line(margin, y, margin, y + rH);
        doc.line(margin + contentW, y, margin + contentW, y + rH);
        doc.rect(margin + taskPad, y, taskColW[0], rH);
        doc.rect(margin + taskPad + taskColW[0], y, taskColW[1], rH);
        doc.rect(margin + taskPad + taskColW[0] + taskColW[1], y, taskColW[2], rH);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(toPdfSafeText(t.from || ''), margin + taskPad + taskColW[0] / 2, y + 4.2, {
          align: 'center',
        });
        doc.text(
          toPdfSafeText(t.to || ''),
          margin + taskPad + taskColW[0] + taskColW[1] / 2,
          y + 4.2,
          { align: 'center' }
        );
        doc.text(descLines, margin + taskPad + taskColW[0] + taskColW[1] + 2, y + 4.2);
        y += rH;
      }
      // Small bottom margin inside Tasks outer box
      doc.line(margin, y, margin, y + 2.5);
      doc.line(margin + contentW, y, margin + contentW, y + 2.5);
      doc.line(margin, y + 2.5, margin + contentW, y + 2.5);
      y += 2.5;
      void innerW;
    }

    // Row 9: Delays / Frustrated Access / Standing Time
    {
      const dLines = doc.splitTextToSize(
        toPdfSafeText(report.delaysStandingTime || 'No'),
        contentW - 4
      );
      const rowH = Math.max(12.5, 6.5 + dLines.length * 3.8 + 2.5);
      y = ensurePageSpace(y, rowH);
      doc.rect(margin, y, contentW, rowH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Delays/Frustrated Access/Standing Time, etc.:', margin + 2, y + 4.8);
      doc.setFont('helvetica', 'normal');
      doc.text(dLines, margin + 2, y + 9.5);
      y += rowH;
    }

    // Row 10: Equipment for next shift? YES / NO + If No
    {
      const needLines = doc.splitTextToSize(
        toPdfSafeText(report.equipmentNeededNextShift || ''),
        contentW - 48
      );
      const rowH = Math.max(15.5, 11.5 + needLines.length * 3.8 + 2);
      y = ensurePageSpace(y, rowH);
      doc.rect(margin, y, contentW, rowH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Do you have all equipment for the next shift? *', margin + 2, y + 5.2);

      // YES / NO mini table matching template
      const bx = margin + 92;
      const by = y + 2.2;
      const col1 = 16;
      const col2 = 14;
      doc.rect(bx, by, col1, 4.5);
      doc.rect(bx + col1, by, col2, 4.5);
      doc.rect(bx, by + 4.5, col1, 4.5);
      doc.rect(bx + col1, by + 4.5, col2, 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('YES', bx + col1 / 2, by + 3.3, { align: 'center' });
      doc.text('NO', bx + col1 / 2, by + 7.8, { align: 'center' });

      if (report.allEquipmentForNextShift === 'yes') {
        doc.setTextColor(15, 23, 42);
        doc.text('X', bx + col1 + col2 / 2, by + 3.4, { align: 'center' });
      } else if (report.allEquipmentForNextShift === 'no') {
        doc.setTextColor(15, 23, 42);
        doc.text('X', bx + col1 + col2 / 2, by + 7.9, { align: 'center' });
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text('If "No" what else do you need?', margin + 2, y + 10.5);
      if (needLines.length > 0 && report.equipmentNeededNextShift.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.text(needLines, margin + 46, y + 10.5);
      }
      y += rowH;
    }

    // Row 11: Equipment Used List
    {
      const eqLines = doc.splitTextToSize(
        toPdfSafeText(report.equipmentUsedList || ''),
        contentW - 4
      );
      const rowH = Math.max(12, 6.5 + eqLines.length * 3.8 + 2);
      y = ensurePageSpace(y, rowH);
      doc.rect(margin, y, contentW, rowH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Equipment Used List:', margin + 2, y + 4.8);
      if (report.equipmentUsedList.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.text(eqLines, margin + 2, y + 9.2);
      }
      y += rowH;
    }

    // Row 12: Instructions Received/Given
    {
      const insLines = doc.splitTextToSize(
        toPdfSafeText(report.instructionsReceivedGiven || ''),
        contentW - 4
      );
      const rowH = Math.max(12, 6.5 + insLines.length * 3.8 + 2);
      y = ensurePageSpace(y, rowH);
      doc.rect(margin, y, contentW, rowH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Instructions Received/Given:', margin + 2, y + 4.8);
      if (report.instructionsReceivedGiven.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.text(insLines, margin + 2, y + 9.2);
      }
      y += rowH;
    }

    // Row 13: Agency Staff Numbers (7-pair grid)
    {
      const blockH = 12.5;
      y = ensurePageSpace(y, blockH);
      doc.rect(margin, y, contentW, 5.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Agency Staff Numbers', margin + 2, y + 4);
      y += 5.5;

      const staffPairs: Array<[string, string, number, number]> = [
        ['TS', report.agencyStaff.ts, 12, 13],
        ['TFL', report.agencyStaff.tfl, 13, 13],
        ['COSS', report.agencyStaff.coss, 15, 13],
        ['T002', report.agencyStaff.t002, 15, 13],
        ['Labour', report.agencyStaff.labour, 16, 14],
        ['PWT-EH', report.agencyStaff.pwtEh, 17, 13],
        ['Other', report.agencyStaff.other, 14, 15],
      ]; // total widths: 25+26+28+28+30+30+29 = 196? Wait: let's sum cleanly to 190!
      const widthsAdjusted: Array<[string, string, number, number]> = [
        ['TS', report.agencyStaff.ts, 11, 13],
        ['TFL', report.agencyStaff.tfl, 12, 13],
        ['COSS', report.agencyStaff.coss, 14, 13],
        ['T002', report.agencyStaff.t002, 14, 13],
        ['Labour', report.agencyStaff.labour, 15, 14],
        ['PWT-EH', report.agencyStaff.pwtEh, 17, 13],
        ['Other', report.agencyStaff.other, 14, 14],
      ]; // 24+25+27+27+29+30+28 = 190mm exact!
      void staffPairs;

      let sx = margin;
      doc.setFontSize(8);
      for (const [lbl, val, lw, vw] of widthsAdjusted) {
        doc.rect(sx, y, lw, 7);
        doc.rect(sx + lw, y, vw, 7);
        doc.setFont('helvetica', 'bold');
        doc.text(lbl, sx + 1.5, y + 4.8);
        doc.setFont('helvetica', 'normal');
        doc.text(toPdfSafeText(val || ''), sx + lw + vw / 2, y + 4.8, {
          align: 'center',
        });
        sx += lw + vw;
      }
      y += 7;
    }

    // Row 14: Quantities installed during shift
    {
      const pairCount = Math.max(2, Math.ceil(report.installedQuantities.length / 2));
      const qColW = [65, 30, 65, 30]; // 190mm exact

      const drawQuantitiesHeader = () => {
        doc.rect(margin, y, contentW, 8.5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        const hLines = doc.splitTextToSize(
          'Quantities installed during shift. Note completed Items only (list serial numbers above in "Tasks" or include on a separate sheet).',
          contentW - 4
        );
        doc.text(hLines, margin + 2, y + 3.6);
        y += 8.5;

        let qx = margin;
        ['Item', 'Quantities', 'Item', 'Quantities'].forEach((hdr, i) => {
          doc.rect(qx, y, qColW[i], 6);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.text(hdr, qx + 2, y + 4.2);
          qx += qColW[i];
        });
        y += 6;
      };

      y = ensurePageSpace(y, 24);
      drawQuantitiesHeader();

      for (let r = 0; r < pairCount; r++) {
        const leftItem = report.installedQuantities[r * 2];
        const rightItem = report.installedQuantities[r * 2 + 1];

        const lNameLines = doc.splitTextToSize(
          toPdfSafeText(leftItem?.item || ''),
          qColW[0] - 4
        );
        const lQtyLines = doc.splitTextToSize(
          toPdfSafeText(leftItem?.quantity || ''),
          qColW[1] - 4
        );
        const rNameLines = doc.splitTextToSize(
          toPdfSafeText(rightItem?.item || ''),
          qColW[2] - 4
        );
        const rQtyLines = doc.splitTextToSize(
          toPdfSafeText(rightItem?.quantity || ''),
          qColW[3] - 4
        );
        const maxLines = Math.max(
          lNameLines.length,
          lQtyLines.length,
          rNameLines.length,
          rQtyLines.length,
          1
        );
        const rH = Math.max(6, maxLines * 3.8 + 2.2);

        if (y + rH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = drawShiftHeader();
          drawQuantitiesHeader();
        }

        let qx = margin;
        doc.rect(qx, y, qColW[0], rH);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(lNameLines, qx + 2, y + 4.2);
        qx += qColW[0];

        doc.rect(qx, y, qColW[1], rH);
        doc.text(lQtyLines, qx + 2, y + 4.2);
        qx += qColW[1];

        doc.rect(qx, y, qColW[2], rH);
        doc.text(rNameLines, qx + 2, y + 4.2);
        qx += qColW[2];

        doc.rect(qx, y, qColW[3], rH);
        doc.text(rQtyLines, qx + 2, y + 4.2);

        y += rH;
      }
    }

    // ================= PAGE 2 =================
    doc.addPage('a4', 'portrait');
    y = drawShiftHeader();

    // SHEQ Check List Table
    {
      const sCols = [11, 134, 15, 15, 15]; // sum = 190mm
      const hdrH = 7;
      let sx = margin;
      ['Item', 'SHEQ Check List', 'Yes', 'No', 'N/A'].forEach((lbl, idx) => {
        doc.rect(sx, y, sCols[idx], hdrH);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(lbl, sx + sCols[idx] / 2, y + 4.8, { align: 'center' });
        sx += sCols[idx];
      });
      y += hdrH;

      const sheqRows: Array<{ num: string; question: string; answer: ShiftReport['sheq']['q1Briefing'] }> = [
        {
          num: '1',
          question: 'Have all personnel received a Pre-Shift Briefing and signed the register? *',
          answer: report.sheq.q1Briefing,
        },
        {
          num: '2',
          question: 'Have the relevant work areas been left tidy and fit for purpose? *',
          answer: report.sheq.q2Tidy,
        },
        {
          num: '3',
          question: 'Quality issues/observations? *',
          answer: report.sheq.q3QualityIssues,
        },
        {
          num: '4',
          question: 'Health & Safety issues/observations/near miss? *',
          answer: report.sheq.q4HealthSafetyIssues,
        },
        {
          num: '5',
          question: 'Environmental issues/observations/near miss? *',
          answer: report.sheq.q5EnvironmentalIssues,
        },
      ];

      sheqRows.forEach((row) => {
        const qH = 6.5;
        let rx = margin;
        doc.rect(rx, y, sCols[0], qH);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text(row.num, rx + sCols[0] / 2, y + 4.5, { align: 'center' });
        rx += sCols[0];

        doc.rect(rx, y, sCols[1], qH);
        doc.text(row.question, rx + 2, y + 4.5);
        rx += sCols[1];

        doc.rect(rx, y, sCols[2], qH);
        if (row.answer === 'yes') drawCheckmark(rx + sCols[2] / 2, y + qH / 2);
        rx += sCols[2];

        doc.rect(rx, y, sCols[3], qH);
        if (row.answer === 'no') drawCheckmark(rx + sCols[3] / 2, y + qH / 2);
        rx += sCols[3];

        doc.rect(rx, y, sCols[4], qH);
        if (row.answer === 'na') drawCheckmark(rx + sCols[4] / 2, y + qH / 2);

        y += qH;
      });

      // Details of any issues + Completed by / Sign / Date container
      const detLines = doc.splitTextToSize(
        toPdfSafeText(report.sheq.details || ''),
        contentW - 6
      );
      const detH = Math.max(12, 6 + detLines.length * 3.8 + 2);
      const hasSigImage = Boolean(report.signatureImageDataUrl);
      const signBoxH = hasSigImage ? 18 : 14;
      const boxTotalH = detH + signBoxH + 4;

      doc.rect(margin, y, contentW, boxTotalH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(
        'Details of any issues/observations/near miss identified above',
        margin + 2,
        y + 4.8
      );
      if (report.sheq.details.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.text(detLines, margin + 2, y + 9.4);
      }

      const signY = y + detH + 1;
      const signPad = 2.5;
      const signCols = [68, 52, contentW - signPad * 2 - 120];
      let sxPos = margin + signPad;

      doc.rect(sxPos, signY, signCols[0], signBoxH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Completed by:', sxPos + 2, signY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.text(
        doc.splitTextToSize(toPdfSafeText(report.completedBy || ''), signCols[0] - 4),
        sxPos + 2,
        signY + 9.5
      );
      sxPos += signCols[0];

      doc.rect(sxPos, signY, signCols[1], signBoxH);
      doc.setFont('helvetica', 'bold');
      doc.text('Sign:', sxPos + 2, signY + 4.5);
      if (report.signatureImageDataUrl) {
        const hasTypedSign = Boolean(report.sign && report.sign.trim());
        const sigTop = signY + 5.2;
        const sigBottom = hasTypedSign ? signY + signBoxH - 4.3 : signY + signBoxH - 1.4;
        const availW = signCols[1] - 4;
        const availH = Math.max(4, sigBottom - sigTop);
        const natSize = await getImageNaturalSize(report.signatureImageDataUrl);
        const sigFmt = report.signatureImageDataUrl.startsWith('data:image/png')
          ? 'PNG'
          : 'JPEG';
        let drawW = availW;
        let drawH = availH;
        if (natSize) {
          const aspect = natSize.width / natSize.height;
          if (availW / availH > aspect) {
            drawH = availH;
            drawW = drawH * aspect;
          } else {
            drawW = availW;
            drawH = drawW / aspect;
          }
        }
        const dx = sxPos + 2 + (availW - drawW) / 2;
        const dy = sigTop + (availH - drawH) / 2;
        try {
          doc.addImage(report.signatureImageDataUrl, sigFmt, dx, dy, drawW, drawH);
        } catch {
          // Ignore unreadable signature image safely
        }
        if (hasTypedSign) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(71, 85, 105);
          doc.text(
            toPdfSafeText(report.sign.trim()),
            sxPos + signCols[1] / 2,
            signY + signBoxH - 1.5,
            { align: 'center', maxWidth: signCols[1] - 4 }
          );
          doc.setTextColor(15, 23, 42);
        }
      } else {
        doc.setFont('helvetica', 'normal');
        doc.text(
          doc.splitTextToSize(toPdfSafeText(report.sign || ''), signCols[1] - 4),
          sxPos + 2,
          signY + 9.5
        );
      }
      sxPos += signCols[1];

      doc.rect(sxPos, signY, signCols[2], signBoxH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Date:', sxPos + 2, signY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.text(
        toPdfSafeText(formatShiftDateForPdf(report.signDate || report.date)),
        sxPos + 2,
        signY + 9.5
      );

      y += boxTotalH + 6;
    }

    // Picture records
    const drawPictureRecordsHeading = (cont = false) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(cont ? 'Picture records (continued)' : 'Picture records', pageW / 2, y, {
        align: 'center',
      });
      y += 4;
    };

    drawPictureRecordsHeading(false);

    const cardW = contentW / 2; // 95mm each, touching center line matching template
    const imgBoxPad = 4.5;
    const defaultImgAreaH = 104;
    const captionAreaH = 14;

    if (report.photos.length === 0) {
      const cardH = defaultImgAreaH + captionAreaH;
      for (let c = 0; c < 2; c++) {
        const cx = margin + c * cardW;
        doc.setDrawColor(51, 65, 85);
        doc.rect(cx, y, cardW, defaultImgAreaH);
        doc.setFillColor(232, 240, 250);
        doc.rect(
          cx + imgBoxPad,
          y + imgBoxPad,
          cardW - imgBoxPad * 2,
          defaultImgAreaH - imgBoxPad * 2,
          'F'
        );
        doc.rect(cx, y + defaultImgAreaH, cardW, captionAreaH);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(148, 163, 184);
        doc.text('No photo attached', cx + cardW / 2, y + defaultImgAreaH + 8.2, {
          align: 'center',
        });
      }
      void cardH;
    } else {
      for (let i = 0; i < report.photos.length; i += 2) {
        const leftPhoto = report.photos[i];
        const rightPhoto = report.photos[i + 1];

        const leftCapLines = doc.splitTextToSize(
          toPdfSafeText(leftPhoto.caption?.trim() || `Photo ${i + 1}`),
          cardW - 6
        );
        const rightCapLines = rightPhoto
          ? doc.splitTextToSize(
              toPdfSafeText(rightPhoto.caption?.trim() || `Photo ${i + 2}`),
              cardW - 6
            )
          : [];

        const capH = Math.max(
          13,
          Math.max(leftCapLines.length, rightCapLines.length) * 4 + 5
        );
        const availOnPage = footerLimit - y - capH;
        const imgAreaH =
          i === 0 ? Math.min(defaultImgAreaH, Math.max(75, availOnPage)) : 96;

        if (y + imgAreaH + capH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = drawShiftHeader();
          drawPictureRecordsHeading(true);
        }

        const pair: Array<{ photo?: CompressedPhoto; capLines: string[]; colIdx: number }> = [
          { photo: leftPhoto, capLines: leftCapLines, colIdx: 0 },
          { photo: rightPhoto, capLines: rightCapLines, colIdx: 1 },
        ];

        for (const slot of pair) {
          const cx = margin + slot.colIdx * cardW;
          doc.setDrawColor(51, 65, 85);
          doc.rect(cx, y, cardW, imgAreaH);
          doc.rect(cx, y + imgAreaH, cardW, capH);

          const innerW = cardW - imgBoxPad * 2;
          const innerH = imgAreaH - imgBoxPad * 2;

          if (slot.photo) {
            doc.setFillColor(248, 250, 252);
            doc.rect(cx + imgBoxPad, y + imgBoxPad, innerW, innerH, 'F');
            const natSize = await getImageNaturalSize(slot.photo.dataUrl);
            const imgFmt = slot.photo.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';

            let drawW = innerW;
            let drawH = innerH;
            if (natSize) {
              const aspect = natSize.width / natSize.height;
              if (innerW / innerH > aspect) {
                drawH = innerH;
                drawW = drawH * aspect;
              } else {
                drawW = innerW;
                drawH = drawW / aspect;
              }
            }
            const dx = cx + imgBoxPad + (innerW - drawW) / 2;
            const dy = y + imgBoxPad + (innerH - drawH) / 2;
            try {
              doc.addImage(slot.photo.dataUrl, imgFmt, dx, dy, drawW, drawH);
            } catch {
              // Skip unreadable image safely
            }

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(15, 23, 42);
            doc.text(slot.capLines, cx + cardW / 2, y + imgAreaH + 5.8, {
              align: 'center',
            });
          } else {
            doc.setFillColor(241, 245, 249);
            doc.rect(cx + imgBoxPad, y + imgBoxPad, innerW, innerH, 'F');
          }
        }

        y += imgAreaH + capH + 4;
      }
    }

    addFooterToAllPages();
    return new Uint8Array(doc.output('arraybuffer'));
}

export async function exportShiftReportPdf(
  report: ShiftReport,
  filename: string
): Promise<ExportResult> {
  try {
    const pdfBytes = await buildShiftReportPdfBytes(report);
    return saveOrShareFile(pdfBytes, filename, 'application/pdf', {
      category: 'shift_report',
      projectName: report.siteName || undefined,
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Shift Report PDF export failed.',
    };
  }
}

export async function exportTellTaleReportPdf(params: {
  projectName: string;
  client?: string;
  gauge: TellTaleCrackMeter;
  annotatedPreviewDataUrl?: string | null;
  latestReading?: TellTaleReading | null;
  filename: string;
}): Promise<ExportResult> {
  try {
    const { projectName, client, gauge, annotatedPreviewDataUrl, filename } = params;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 14;
    let y = 14;

    const addFooterToAllPages = () => {
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(`Geotechnical Installation Tool | Tell-Tale Crack Meter: ${gauge.refNo}`),
          margin,
          pageH - 6
        );
        doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 6, {
          align: 'right',
        });
      }
    };

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(toPdfSafeText('Tell-Tale Crack Meter Inspection Report'), margin + 4, y + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      toPdfSafeText(`Gauge: ${gauge.refNo} | Project: ${projectName}${client ? ` (${client})` : ''}`),
      margin + 4,
      y + 13.5
    );
    y += 23;

    // Metadata strip
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentW, 14, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text('Location:', margin + 3, y + 5.2);
    doc.text('Model / Grid:', margin + 3, y + 10.6);
    doc.text('Tick Scale:', margin + contentW * 0.56, y + 5.2);
    doc.text('Saved Scans:', margin + contentW * 0.56, y + 10.6);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(toPdfSafeText(gauge.location || '-'), margin + 22, y + 5.2);
    doc.text(
      toPdfSafeText(
        gauge.modelName ||
          `Avongard (+/-${gauge.horizontalHalfSpanMm}mm H, +/-${gauge.verticalHalfSpanMm}mm V)`
      ),
      margin + 25,
      y + 10.6
    );
    doc.text(`${gauge.tickSpacingMm.toFixed(2)} mm`, margin + contentW * 0.56 + 22, y + 5.2);
    doc.text(String(gauge.readings.length), margin + contentW * 0.56 + 24, y + 10.6);
    y += 19;

    const sorted = [...gauge.readings].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    const baseline =
      sorted.find((r) => r.id === gauge.baselineReadingId) ?? sorted[0] ?? null;
    const latest = params.latestReading ?? sorted[sorted.length - 1] ?? null;

    const fmtMm = (v: number | null | undefined) =>
      v !== null && v !== undefined && Number.isFinite(v)
        ? `${v >= 0 ? '+' : ''}${v.toFixed(2)} mm`
        : '-';

    // 4-Edge Inspection Summary Boxes (Latest or Active Scan)
    if (latest) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(`1. Latest Inspection Reading (${formatDateTimeShort(latest.timestamp)})`),
        margin,
        y
      );
      y += 4;

      const boxGap = 3;
      const boxW = (contentW - boxGap * 3) / 4;
      const cards = [
        { label: 'Top (Horiz X)', val: fmtMm(latest.topMm) },
        { label: 'Bottom (Horiz X)', val: fmtMm(latest.bottomMm) },
        { label: 'Left (Vert Y)', val: fmtMm(latest.leftMm) },
        { label: 'Right (Vert Y)', val: fmtMm(latest.rightMm) },
      ];
      cards.forEach((c, idx) => {
        const bx = margin + idx * (boxW + boxGap);
        doc.setFillColor(240, 249, 255);
        doc.setDrawColor(186, 230, 253);
        doc.rect(bx, y, boxW, 13.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(3, 105, 161);
        doc.text(toPdfSafeText(c.label), bx + 2.5, y + 4.8);
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(toPdfSafeText(c.val), bx + 2.5, y + 10.8);
      });
      y += 17;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(51, 65, 85);
      doc.text(
        toPdfSafeText(
          `Mean X Opening: ${fmtMm(latest.meanHorizontalMm)}   |   Mean Y Shear: ${fmtMm(
            latest.meanVerticalMm
          )}   |   Rotational Skew |Top-Bot|: ${
            latest.rotationSkewMm !== null ? `${latest.rotationSkewMm.toFixed(2)} mm` : '-'
          }`
        ),
        margin,
        y
      );
      y += 6;
    }

    // Annotated Scan Photo
    const photoUrl = annotatedPreviewDataUrl || latest?.photoDataUrl || null;
    if (photoUrl) {
      const nat = await getImageNaturalSize(photoUrl);
      const maxImgH = 74;
      let drawW = contentW;
      let drawH = nat ? drawW / (nat.width / Math.max(1, nat.height)) : 56;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        if (nat) drawW = drawH * (nat.width / Math.max(1, nat.height));
      }
      if (y + drawH + 10 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      const dx = margin + (contentW - drawW) / 2;
      doc.setDrawColor(203, 213, 225);
      doc.rect(dx - 0.5, y - 0.5, drawW + 1, drawH + 1);
      const fmt = photoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      try {
        doc.addImage(photoUrl, fmt, dx, y, drawW, drawH);
      } catch {
        // ignore invalid image
      }
      y += drawH + 8;
    }

    // Readings History Table
    if (y + 20 > footerLimit) {
      doc.addPage('a4', 'portrait');
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(toPdfSafeText(`2. Chronological Readings Log (${sorted.length})`), margin, y);
    y += 4.5;

    const cols = [
      { label: 'Date & Time', w: 30, align: 'left' as const },
      { label: 'Top', w: 16, align: 'right' as const },
      { label: 'Bottom', w: 16, align: 'right' as const },
      { label: 'Left', w: 16, align: 'right' as const },
      { label: 'Right', w: 16, align: 'right' as const },
      { label: 'Mean X', w: 17, align: 'right' as const },
      { label: 'Mean Y', w: 17, align: 'right' as const },
      { label: 'dX Base', w: 16, align: 'right' as const },
      { label: 'dY Base', w: 16, align: 'right' as const },
      { label: 'Mode', w: contentW - 160, align: 'left' as const },
    ];

    const drawHeader = () => {
      doc.setFillColor(226, 232, 240);
      doc.rect(margin, y, contentW, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(30, 41, 59);
      let cx = margin;
      for (const col of cols) {
        const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
        doc.text(col.label, tx, y + 4.3, { align: col.align });
        cx += col.w;
      }
      y += 6.5;
    };

    drawHeader();

    const shortNum = (v: number | null) =>
      v !== null && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(2)}` : '-';

    sorted.forEach((r, idx) => {
      if (y + 6.5 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
        drawHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y - 0.3, contentW, 5.8, 'F');
      }
      const dxB =
        baseline && baseline.meanHorizontalMm !== null && r.meanHorizontalMm !== null
          ? r.meanHorizontalMm - baseline.meanHorizontalMm
          : null;
      const dyB =
        baseline && baseline.meanVerticalMm !== null && r.meanVerticalMm !== null
          ? r.meanVerticalMm - baseline.meanVerticalMm
          : null;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(15, 23, 42);
      const vals = [
        toPdfSafeText(formatDateTimeShort(r.timestamp)),
        shortNum(r.topMm),
        shortNum(r.bottomMm),
        shortNum(r.leftMm),
        shortNum(r.rightMm),
        shortNum(r.meanHorizontalMm),
        shortNum(r.meanVerticalMm),
        shortNum(dxB),
        shortNum(dyB),
        r.scanMode,
      ];
      let cx = margin;
      cols.forEach((col, cIdx) => {
        const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
        doc.text(vals[cIdx], tx, y + 3.8, { align: col.align });
        cx += col.w;
      });
      y += 5.8;
    });

    addFooterToAllPages();
    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, filename, 'application/pdf', {
      category: 'other',
      projectName,
      boreholeName: gauge.refNo,
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Tell-Tale Report PDF export failed.',
    };
  }
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function exportLevellingSnapshotPng(params: {
  dataUrl: string;
  projectId: string;
  projectName: string;
  surveyLabel?: string;
}): Promise<ExportResult> {
  try {
    const bytes = dataUrlToUint8Array(params.dataUrl);
    const dateTag = new Date().toISOString().slice(0, 10);
    const labelPart = params.surveyLabel ? `-${params.surveyLabel}` : '';
    const safeName = `${params.projectName}-Levelling-3D${labelPart}-${dateTag}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_+/g, '_');
    return saveOrShareFile(bytes, `${safeName}.png`, 'image/png', {
      category: 'schematic',
      projectId: params.projectId,
      projectName: params.projectName,
      boreholeName: 'Levelling',
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Levelling 3D PNG export failed.',
    };
  }
}

const LEVELLING_CHART_COLORS = [
  '#0284C7',
  '#D97706',
  '#059669',
  '#DC2626',
  '#7C3AED',
  '#0891B2',
  '#DB2777',
  '#334155',
  '#4F46E5',
  '#0D9488',
  '#EA580C',
  '#65A30D',
] as const;

type ChartMarkerShape = 'circle' | 'square' | 'triangleUp' | 'diamond' | 'triangleDown' | 'cross';

const LEVELLING_CHART_SHAPES: ChartMarkerShape[] = [
  'circle',
  'square',
  'triangleUp',
  'diamond',
  'triangleDown',
  'cross',
];

function drawCanvasMarker(
  ctx: CanvasRenderingContext2D,
  shape: ChartMarkerShape,
  cx: number,
  cy: number,
  r: number,
  color: string
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;

  switch (shape) {
    case 'square':
      ctx.beginPath();
      ctx.rect(cx - r, cy - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'triangleUp':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 1.25);
      ctx.lineTo(cx - r * 1.15, cy + r * 0.95);
      ctx.lineTo(cx + r * 1.15, cy + r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'triangleDown':
      ctx.beginPath();
      ctx.moveTo(cx - r * 1.15, cy - r * 0.95);
      ctx.lineTo(cx + r * 1.15, cy - r * 0.95);
      ctx.lineTo(cx, cy + r * 1.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'diamond':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 1.25);
      ctx.lineTo(cx + r * 1.25, cy);
      ctx.lineTo(cx, cy + r * 1.25);
      ctx.lineTo(cx - r * 1.25, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'cross':
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.95, cy - r * 0.95);
      ctx.lineTo(cx + r * 0.95, cy + r * 0.95);
      ctx.moveTo(cx + r * 0.95, cy - r * 0.95);
      ctx.lineTo(cx - r * 0.95, cy + r * 0.95);
      ctx.stroke();
      break;
    case 'circle':
    default:
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function formatLevellingHeaderDate(iso: string | undefined, includeTime = false): string {
  if (!iso) return 'Initial';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  if (includeTime) {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function renderLevellingDisplacementGraphDataUrl(
  levelling: LevellingProjectData,
  mode: 'delta_base' | 'delta_prev',
  hiddenPointIds?: Set<string>,
  hiddenSurveyIds?: Set<string>
): string | null {
  if (typeof document === 'undefined') return null;
  const allSurveys = sortSurveysChronologically(levelling.surveys);
  const sortedSurveys = hiddenSurveyIds
    ? allSurveys.filter((s) => !hiddenSurveyIds.has(s.id))
    : allSurveys;
  if (sortedSurveys.length === 0 || levelling.points.length === 0) return null;

  const plottedPoints = levelling.points.filter((p) => !hiddenPointIds?.has(p.id));
  if (plottedPoints.length === 0) return null;
  const baselineSurvey = getEffectiveBaselineSurvey(levelling);

  const series = plottedPoints.map((pt, idx) => {
    const color = LEVELLING_CHART_COLORS[idx % LEVELLING_CHART_COLORS.length];
    const shape = LEVELLING_CHART_SHAPES[idx % LEVELLING_CHART_SHAPES.length];
    const values = sortedSurveys.map((survey, sIdx) => {
      const levelM = getPointLevelFromSurvey(survey, pt);
      if (mode === 'delta_base') {
        const baseM = getPointLevelFromSurvey(baselineSurvey, pt) ?? pt.initialLevelM;
        return levelM !== null && baseM !== null
          ? roundPrecision((levelM - baseM) * 1000, 2)
          : null;
      }
      const prevSurvey = sIdx > 0 ? sortedSurveys[sIdx - 1] : null;
      const prevM = getPointLevelFromSurvey(prevSurvey, pt);
      return levelM !== null && prevM !== null
        ? roundPrecision((levelM - prevM) * 1000, 2)
        : null;
    });
    return { point: pt, color, shape, values };
  });

  const allVals: number[] = [];
  for (const s of series) {
    for (const v of s.values) {
      if (v !== null && Number.isFinite(v)) allVals.push(v);
    }
  }
  if (allVals.length === 0) return null;

  const nonZeroTriggers = [...levelling.heatmap.triggers]
    .filter((t) => t.thresholdMm > 0)
    .sort((a, b) => a.thresholdMm - b.thresholdMm);

  const hasPositiveMovement = allVals.some((v) => v > 0.5);
  for (const t of nonZeroTriggers) {
    allVals.push(-t.thresholdMm);
    if (hasPositiveMovement) allVals.push(t.thresholdMm);
  }
  allVals.push(0);

  let yMin = Math.min(...allVals);
  let yMax = Math.max(...allVals);
  const rawSpan = Math.max(2, yMax - yMin);
  yMin -= rawSpan * 0.12;
  yMax += rawSpan * 0.12;

  const legendCols = Math.min(6, Math.max(3, Math.ceil(series.length / 4)));
  const legendRows = Math.ceil(series.length / legendCols);
  const legendH = Math.max(46, legendRows * 28 + 26);

  const width = 1520;
  const plotAreaHeight = 470;
  const height = 74 + plotAreaHeight + 68 + legendH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const margin = { top: 68, right: 150, bottom: 72 + legendH, left: 96 };
  const plotW = width - margin.left - margin.right;
  const plotH = plotAreaHeight;

  // Title header bar inside chart
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 22px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    mode === 'delta_base'
      ? 'Displacement vs Baseline (mm)'
      : 'Incremental Displacement vs Previous Survey (mm)',
    margin.left,
    26
  );

  ctx.fillStyle = '#64748b';
  ctx.font = '500 15px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `${series.length} point${series.length === 1 ? '' : 's'} across ${sortedSurveys.length} survey epoch${
      sortedSurveys.length === 1 ? '' : 's'
    }`,
    margin.left,
    48
  );

  // Plot frame background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(margin.left, margin.top, plotW, plotH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin.left, margin.top, plotW, plotH);

  const yToPx = (val: number) =>
    margin.top + ((yMax - val) / Math.max(1e-9, yMax - yMin)) * plotH;

  const xPositions = sortedSurveys.map((_, idx) =>
    sortedSurveys.length <= 1
      ? margin.left + plotW * 0.5
      : margin.left + (idx / (sortedSurveys.length - 1)) * plotW
  );

  // Horizontal grid + Y labels
  const yTickCount = 6;
  const yStep = (yMax - yMin) / yTickCount;
  ctx.font = '500 15px Consolas, monospace';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTickCount; i++) {
    const val = yMin + yStep * i;
    const py = yToPx(val);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margin.left, py);
    ctx.lineTo(margin.left + plotW, py);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    ctx.fillText(`${val >= 0 ? '+' : ''}${val.toFixed(1)}`, margin.left - 12, py);
  }

  // Y-axis title
  ctx.save();
  ctx.translate(28, margin.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#334155';
  ctx.font = '700 16px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(mode === 'delta_base' ? 'dBase (mm)' : 'dPrev (mm)', 0, 0);
  ctx.restore();

  // Zero datum line
  if (yMin <= 0 && yMax >= 0) {
    const py0 = yToPx(0);
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(margin.left, py0);
    ctx.lineTo(margin.left + plotW, py0);
    ctx.stroke();
    ctx.restore();
  }

  // Trigger threshold lines
  for (const trig of nonZeroTriggers) {
    const drawTrigLine = (valMm: number, labelTxt: string) => {
      if (valMm < yMin || valMm > yMax) return;
      const py = yToPx(valMm);
      ctx.save();
      ctx.strokeStyle = trig.color;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(margin.left, py);
      ctx.lineTo(margin.left + plotW, py);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = trig.color;
      ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTxt, margin.left + plotW + 10, py);
    };
    drawTrigLine(-trig.thresholdMm, `${trig.label} (-${trig.thresholdMm}mm)`);
    if (hasPositiveMovement) {
      drawTrigLine(trig.thresholdMm, `${trig.label} (+${trig.thresholdMm}mm)`);
    }
  }

  // Vertical X grid & epoch date labels
  const maxXLabels = 10;
  const labelStep = Math.max(1, Math.ceil(sortedSurveys.length / maxXLabels));
  sortedSurveys.forEach((sv, idx) => {
    const px = xPositions[idx];
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, margin.top);
    ctx.lineTo(px, margin.top + plotH);
    ctx.stroke();

    if (idx % labelStep === 0 || idx === sortedSurveys.length - 1) {
      ctx.fillStyle = '#334155';
      ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const d = new Date(sv.timestamp);
      const dateStr = Number.isNaN(d.getTime())
        ? sv.timestamp.slice(0, 10)
        : d.toLocaleDateString(undefined, {
            year: '2-digit',
            month: 'short',
            day: 'numeric',
          });
      ctx.fillText(dateStr, px, margin.top + plotH + 10);
      if (sv.label) {
        ctx.fillStyle = '#64748b';
        ctx.font = '500 11.5px "Segoe UI", Arial, sans-serif';
        ctx.fillText(sv.label.slice(0, 16), px, margin.top + plotH + 28);
      }
    }
  });

  // Plot lines and markers per Point ID
  for (const s of series) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let started = false;
    s.values.forEach((v, idx) => {
      if (v === null) {
        started = false;
        return;
      }
      const px = xPositions[idx];
      const py = yToPx(v);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.stroke();
    ctx.restore();

    s.values.forEach((v, idx) => {
      if (v === null) return;
      drawCanvasMarker(ctx, s.shape, xPositions[idx], yToPx(v), 5.5, s.color);
    });
  }

  // Bottom Legend Box
  const legTop = margin.top + plotH + 54;
  const colW = plotW / legendCols;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.fillRect(margin.left, legTop, plotW, legendH - 8);
  ctx.strokeRect(margin.left, legTop, plotW, legendH - 8);

  series.forEach((s, idx) => {
    const col = idx % legendCols;
    const row = Math.floor(idx / legendCols);
    const lx = margin.left + col * colW + 14;
    const ly = legTop + 20 + row * 28;

    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 24, ly);
    ctx.stroke();
    drawCanvasMarker(ctx, s.shape, lx + 12, ly, 4.5, s.color);

    const lastVal = [...s.values].reverse().find((v) => v !== null) ?? null;
    const lastTxt =
      lastVal !== null
        ? ` (${lastVal >= 0 ? '+' : ''}${lastVal.toFixed(1)}mm)`
        : '';

    ctx.fillStyle = '#0f172a';
    ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${s.point.pointId}${lastTxt}`, lx + 30, ly);
  });

  return canvas.toDataURL('image/png');
}

export async function exportLevellingReportPdf(params: {
  projectId: string;
  projectName: string;
  client?: string;
  levelling: LevellingProjectData;
  selectedSurveyId?: string;
  snapshotDataUrl?: string | null;
  hiddenPointIds?: Set<string>;
  hiddenSurveyIds?: Set<string>;
}): Promise<ExportResult> {
  try {
    const {
      projectId,
      projectName,
      client,
      levelling,
      selectedSurveyId,
      snapshotDataUrl,
      hiddenPointIds,
      hiddenSurveyIds,
    } = params;
    const computed = computeSurveyDisplacements(levelling, selectedSurveyId);
    const { sortedSurveys, targetSurvey, baselineSurvey, rows } = computed;

    const visibleRows = hiddenPointIds
      ? rows.filter((r) => !hiddenPointIds.has(r.point.id))
      : rows;
    const visibleSurveys = hiddenSurveyIds
      ? sortedSurveys.filter((s) => !hiddenSurveyIds.has(s.id))
      : sortedSurveys;

    const hasDupDay = (() => {
      const seen = new Set<string>();
      for (const s of sortedSurveys) {
        const d = new Date(s.timestamp);
        if (Number.isNaN(d.getTime())) continue;
        const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        if (seen.has(k)) return true;
        seen.add(k);
      }
      return false;
    })();

    const visibleSetNames = Array.from(
      new Set(visibleRows.map((r) => r.point.setName || 'Default Set'))
    );
    const baseDateShort = formatLevellingHeaderDate(baselineSurvey?.timestamp, hasDupDay);
    const targetDateShort = formatLevellingHeaderDate(targetSurvey?.timestamp, hasDupDay);
    const targetIdx = targetSurvey
      ? sortedSurveys.findIndex((s) => s.id === targetSurvey.id)
      : -1;
    const prevSurvey = targetIdx > 0 ? sortedSurveys[targetIdx - 1] : null;
    const prevDateShort = prevSurvey
      ? formatLevellingHeaderDate(prevSurvey.timestamp, hasDupDay)
      : '-';

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 14;
    let y = 14;
    let secNum = 1;

    const addFooter = () => {
      const total = doc.getNumberOfPages();
      for (let p = 1; p <= total; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(`Geotechnical Installation Tool | Manual Monitoring — Levelling (${projectName})`),
          margin,
          pageH - 6
        );
        doc.text(`Page ${p} of ${total}`, pageW - margin, pageH - 6, { align: 'right' });
      }
    };

    // Title Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(toPdfSafeText('Manual Monitoring — Levelling Deformation Report'), margin + 4, y + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      toPdfSafeText(`Project: ${projectName}${client ? ` (${client})` : ''}`),
      margin + 4,
      y + 13.5
    );
    y += 22;

    // Metadata box (includes visible sets & baseline/survey dates)
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentW, 21, 'FD');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text('Survey Epoch:', margin + 3, y + 5.5);
    doc.text('Base Date:', margin + 3, y + 11.2);
    doc.text('Included Sets:', margin + 3, y + 16.9);
    doc.text('Visible Pts / Epochs:', margin + contentW * 0.56, y + 5.5);
    doc.text('3D Ground Exagg.:', margin + contentW * 0.56, y + 11.2);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(
      toPdfSafeText(
        targetSurvey
          ? `${formatDateTimeShort(targetSurvey.timestamp)}${
              targetSurvey.label ? ` (${targetSurvey.label})` : ''
            }`
          : 'Initial Coordinates Only'
      ),
      margin + 27,
      y + 5.5
    );
    doc.text(
      toPdfSafeText(
        baselineSurvey
          ? `${formatDateTimeShort(baselineSurvey.timestamp)}${
              baselineSurvey.label ? ` (${baselineSurvey.label})` : ''
            }`
          : 'Initial Point Level'
      ),
      margin + 27,
      y + 11.2
    );
    doc.text(
      toPdfSafeText(
        visibleSetNames.length > 0
          ? visibleSetNames.join(', ').slice(0, 88)
          : 'None visible'
      ),
      margin + 27,
      y + 16.9
    );
    doc.text(
      `${visibleRows.length}/${levelling.points.length} pts | ${visibleSurveys.length}/${sortedSurveys.length} surveys`,
      margin + contentW * 0.56 + 31,
      y + 5.5
    );
    doc.text(
      `${levelling.verticalExaggeration}x (${levelling.show3dSurface ? '3D Surface On' : 'Points Only'})`,
      margin + contentW * 0.56 + 31,
      y + 11.2
    );
    y += 25;

    // 3D Ground Presentation & Heatmap Snapshot
    if (snapshotDataUrl) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(`${secNum}. 3D Site Layout & Ground Movement Presentation`, margin, y);
      secNum += 1;
      y += 3.5;

      const nat = await getImageNaturalSize(snapshotDataUrl);
      const maxH = 88;
      let drawW = contentW;
      let drawH = nat ? drawW / (nat.width / Math.max(1, nat.height)) : 62;
      if (drawH > maxH) {
        drawH = maxH;
        if (nat) drawW = drawH * (nat.width / Math.max(1, nat.height));
      }
      const dx = margin + (contentW - drawW) / 2;
      doc.setDrawColor(203, 213, 225);
      doc.rect(dx - 0.5, y - 0.5, drawW + 1, drawH + 1);
      try {
        doc.addImage(snapshotDataUrl, 'PNG', dx, y, drawW, drawH);
      } catch {
        // ignore invalid snapshot
      }
      y += drawH + 7;
    }

    // Trigger thresholds strip
    if (levelling.heatmap.triggers.length > 0) {
      if (y + 16 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text('Heatmap Trigger Thresholds:', margin, y);
      y += 4;
      let tx = margin;
      for (const trig of [...levelling.heatmap.triggers].sort((a, b) => a.thresholdMm - b.thresholdMm)) {
        const cleanHex = trig.color.replace('#', '');
        const r = Number.parseInt(cleanHex.slice(0, 2), 16) || 100;
        const g = Number.parseInt(cleanHex.slice(2, 4), 16) || 116;
        const b = Number.parseInt(cleanHex.slice(4, 6), 16) || 139;
        doc.setFillColor(r, g, b);
        doc.rect(tx, y - 2.8, 3.5, 3.5, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        const lbl = toPdfSafeText(`${trig.label} (>= ${trig.thresholdMm} mm)`);
        doc.text(lbl, tx + 5, y);
        tx += doc.getTextWidth(lbl) + 12;
        if (tx > pageW - margin - 25) {
          tx = margin;
          y += 5;
        }
      }
      y += 7;
    }

    // Levelling Displacement Graphs Section (filtered to visible sets/points & epochs)
    const deltaBaseGraphUrl = renderLevellingDisplacementGraphDataUrl(
      levelling,
      'delta_base',
      hiddenPointIds,
      hiddenSurveyIds
    );
    const deltaPrevGraphUrl =
      visibleSurveys.length >= 2
        ? renderLevellingDisplacementGraphDataUrl(
            levelling,
            'delta_prev',
            hiddenPointIds,
            hiddenSurveyIds
          )
        : null;

    if (deltaBaseGraphUrl || deltaPrevGraphUrl) {
      const embedGraph = async (graphUrl: string, heading?: string) => {
        const nat = await getImageNaturalSize(graphUrl);
        const maxH = 98;
        let drawW = contentW;
        let drawH = nat ? drawW / (nat.width / Math.max(1, nat.height)) : 74;
        if (drawH > maxH) {
          drawH = maxH;
          if (nat) drawW = drawH * (nat.width / Math.max(1, nat.height));
        }
        const neededH = drawH + (heading ? 10 : 6);
        if (y + neededH > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        if (heading) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(15, 23, 42);
          doc.text(toPdfSafeText(heading), margin, y);
          y += 4;
        }
        const dx = margin + (contentW - drawW) / 2;
        doc.setDrawColor(203, 213, 225);
        doc.rect(dx - 0.5, y - 0.5, drawW + 1, drawH + 1);
        doc.addImage(graphUrl, 'PNG', dx, y, drawW, drawH);
        y += drawH + 6;
      };

      const graphHeading = `${secNum}. Levelling Displacement Graphs`;
      secNum += 1;
      if (deltaBaseGraphUrl) {
        await embedGraph(deltaBaseGraphUrl, graphHeading);
      }
      if (deltaPrevGraphUrl) {
        await embedGraph(
          deltaPrevGraphUrl,
          deltaBaseGraphUrl ? undefined : graphHeading
        );
      }
    }

    // Points & Displacements Table (filtered to sets/points visible on the graph, with dates at top of columns)
    if (y + 24 > footerLimit) {
      doc.addPage('a4', 'portrait');
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(
      toPdfSafeText(
        `${secNum}. Levelling Points & Displacements (${visibleRows.length} visible)`
      ),
      margin,
      y
    );
    secNum += 1;
    y += 4;

    if (visibleRows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No points/sets are currently visible on the graph.', margin, y + 4);
      y += 10;
    } else {
      const cols = [
        { label: 'Point ID', sub: '', w: 20, align: 'left' as const },
        { label: 'Set', sub: '', w: 28, align: 'left' as const },
        { label: 'Easting', sub: '(m)', w: 20, align: 'right' as const },
        { label: 'Northing', sub: '(m)', w: 20, align: 'right' as const },
        { label: 'Base (m)', sub: baseDateShort, w: 20, align: 'right' as const },
        { label: 'Level (m)', sub: targetDateShort, w: 20, align: 'right' as const },
        { label: 'dBase (mm)', sub: `vs ${baseDateShort}`, w: 20, align: 'right' as const },
        {
          label: 'dPrev (mm)',
          sub: prevSurvey ? `vs ${prevDateShort}` : '-',
          w: 20,
          align: 'right' as const,
        },
        { label: 'Status', sub: '', w: contentW - 168, align: 'left' as const },
      ];

      const drawHeader = () => {
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, contentW, 9.6, 'F');
        let cx = margin;
        for (const c of cols) {
          const px = c.align === 'right' ? cx + c.w - 1.5 : cx + 1.5;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.1);
          doc.setTextColor(30, 41, 59);
          doc.text(toPdfSafeText(c.label), px, y + (c.sub ? 4.0 : 5.8), {
            align: c.align,
          });
          if (c.sub) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.setTextColor(71, 85, 105);
            doc.text(toPdfSafeText(c.sub.slice(0, 14)), px, y + 7.9, {
              align: c.align,
            });
          }
          cx += c.w;
        }
        y += 9.9;
      };

      drawHeader();

      const fmtDelta = (v: number | null) =>
        v !== null && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}` : '-';

      visibleRows.forEach((r, idx) => {
        if (y + 6.5 > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
          drawHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y - 0.3, contentW, 5.8, 'F');
        }
        const evalColor = evaluateDisplacementColor(r.deltaBaseMm, levelling.heatmap);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(15, 23, 42);
        const vals = [
          toPdfSafeText(r.point.pointId.slice(0, 12)),
          toPdfSafeText((r.point.setName || '').slice(0, 18)),
          r.point.easting.toFixed(2),
          r.point.northing.toFixed(2),
          r.baselineLevelM !== null ? r.baselineLevelM.toFixed(4) : '-',
          r.currentLevelM !== null ? r.currentLevelM.toFixed(4) : '-',
          fmtDelta(r.deltaBaseMm),
          fmtDelta(r.deltaPrevMm),
          toPdfSafeText(evalColor.triggerLabel),
        ];
        let cx = margin;
        cols.forEach((c, cIdx) => {
          const px = c.align === 'right' ? cx + c.w - 1.5 : cx + 1.5;
          doc.text(vals[cIdx], px, y + 3.8, { align: c.align });
          cx += c.w;
        });
        y += 5.8;
      });
      y += 5;
    }

    // Multi-Survey Reading Dates Matrix (shows Base Date & every visible Survey Set Date at column tops)
    if (visibleRows.length > 0 && visibleSurveys.length > 0) {
      const surveyChunks: typeof visibleSurveys[] = [];
      const maxColsPerChunk = 6;
      for (let i = 0; i < visibleSurveys.length; i += maxColsPerChunk) {
        surveyChunks.push(visibleSurveys.slice(i, i + maxColsPerChunk));
      }

      if (y + 24 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(
          `${secNum}. Survey Dates & Settlement History (mm vs Base)`
        ),
        margin,
        y
      );
      y += 4;

      for (const chunk of surveyChunks) {
        if (y + 22 > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        const fixedW = 63; // Point ID (20) + Set (24) + Base (19)
        const dynColW = (contentW - fixedW) / Math.max(1, chunk.length);
        const hCols = [
          { label: 'Point ID', sub: '', w: 20, align: 'left' as const },
          { label: 'Set', sub: '', w: 24, align: 'left' as const },
          { label: 'Base (m)', sub: baseDateShort, w: 19, align: 'right' as const },
          ...chunk.map((sv) => ({
            label: formatLevellingHeaderDate(sv.timestamp, hasDupDay),
            sub:
              baselineSurvey?.id === sv.id
                ? 'Baseline'
                : sv.label
                ? `${sv.label.slice(0, 10)}`
                : 'dBase mm',
            w: dynColW,
            align: 'right' as const,
            survey: sv,
          })),
        ];

        const drawHistHeader = () => {
          doc.setFillColor(226, 232, 240);
          doc.rect(margin, y, contentW, 9.6, 'F');
          let cx = margin;
          for (const c of hCols) {
            const px = c.align === 'right' ? cx + c.w - 1.5 : cx + 1.5;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.9);
            doc.setTextColor(30, 41, 59);
            doc.text(toPdfSafeText(c.label), px, y + (c.sub ? 4.0 : 5.8), {
              align: c.align,
            });
            if (c.sub) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(6.0);
              doc.setTextColor(71, 85, 105);
              doc.text(toPdfSafeText(c.sub), px, y + 7.9, { align: c.align });
            }
            cx += c.w;
          }
          y += 9.9;
        };

        drawHistHeader();

        visibleRows.forEach((r, idx) => {
          if (y + 6.2 > footerLimit) {
            doc.addPage('a4', 'portrait');
            y = 14;
            drawHistHeader();
          }
          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(margin, y - 0.3, contentW, 5.6, 'F');
          }
          const baseM =
            getPointLevelFromSurvey(baselineSurvey, r.point) ?? r.point.initialLevelM;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.1);
          doc.setTextColor(15, 23, 42);

          let cx = margin;
          doc.text(toPdfSafeText(r.point.pointId.slice(0, 12)), cx + 1.5, y + 3.7);
          cx += 20;
          doc.text(
            toPdfSafeText((r.point.setName || '').slice(0, 15)),
            cx + 1.5,
            y + 3.7
          );
          cx += 24;
          doc.text(
            baseM !== null ? baseM.toFixed(4) : '-',
            cx + 19 - 1.5,
            y + 3.7,
            { align: 'right' }
          );
          cx += 19;

          for (const sv of chunk) {
            const lvl = getPointLevelFromSurvey(sv, r.point);
            let txt = '-';
            if (lvl !== null && baseM !== null) {
              const mm = roundPrecision((lvl - baseM) * 1000, 1);
              txt = `${mm >= 0 ? '+' : ''}${mm.toFixed(1)}`;
            } else if (lvl !== null) {
              txt = `${lvl.toFixed(3)}m`;
            }
            doc.text(txt, cx + dynColW - 1.5, y + 3.7, { align: 'right' });
            cx += dynColW;
          }
          y += 5.6;
        });

        y += 4;
      }
    }

    addFooter();

    const dateTag = new Date().toISOString().slice(0, 10);
    const safeName = `${projectName}-Levelling-Report-${dateTag}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_+/g, '_');

    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, `${safeName}.pdf`, 'application/pdf', {
      category: 'other',
      projectId,
      projectName,
      boreholeName: 'Levelling',
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Levelling Report PDF export failed.',
    };
  }
}

export type Survey3dGraphAxis =
  | 'easting'
  | 'northing'
  | 'elevation'
  | 'lateral'
  | 'perpendicular';

function renderSurvey3dDisplacementGraphDataUrl(
  survey3d: ProjectSurvey3dData,
  axis: Survey3dGraphAxis,
  mode: 'delta_base' | 'delta_prev' = 'delta_base',
  hiddenPointIds?: Set<string>,
  hiddenSurveyIds?: Set<string>,
  options?: {
    structureName?: string;
    onlyPointIds?: Set<string>;
    customTitle?: string;
    xAxisLabel?: string;
    yAxisLabel?: string;
    logoImg?: HTMLImageElement | null;
  }
): string | null {
  if (typeof document === 'undefined') return null;
  const allSurveys = sortSurvey3dEpochsChronologically(survey3d.surveys);
  const sortedSurveys = hiddenSurveyIds
    ? allSurveys.filter((s) => !hiddenSurveyIds.has(s.id))
    : allSurveys;
  if (sortedSurveys.length === 0 || survey3d.points.length === 0) return null;

  const plottedPoints = survey3d.points.filter(
    (p) =>
      !hiddenPointIds?.has(p.id) &&
      (!options?.onlyPointIds || options.onlyPointIds.has(p.id))
  );
  if (plottedPoints.length === 0) return null;
  const baselineSurvey = getEffectiveBaselineSurvey3d(survey3d);
  const structureLines = survey3d.structureLines ?? [];

  const getCoordVal = (
    c: { easting: number; northing: number; elevation: number } | null,
    pt: ProjectSurvey3dData['points'][number],
    usePtFallback: boolean
  ): { easting: number; northing: number; elevation: number } | null => {
    if (c) return c;
    if (!usePtFallback) return null;
    if (
      pt.baseEasting !== null &&
      pt.baseNorthing !== null &&
      pt.baseElevation !== null
    ) {
      return {
        easting: pt.baseEasting,
        northing: pt.baseNorthing,
        elevation: pt.baseElevation,
      };
    }
    return null;
  };

  const series = plottedPoints.map((pt, idx) => {
    const color = LEVELLING_CHART_COLORS[idx % LEVELLING_CHART_COLORS.length];
    const shape = LEVELLING_CHART_SHAPES[idx % LEVELLING_CHART_SHAPES.length];
    const assignedLine = resolvePointStructureLine(pt, structureLines);
    const values = sortedSurveys.map((survey, sIdx) => {
      const curCoord = getCoordVal(getPointCoordFromEpoch(survey, pt), pt, false);
      const refSurvey =
        mode === 'delta_base'
          ? baselineSurvey
          : sIdx > 0
          ? sortedSurveys[sIdx - 1]
          : null;
      const refCoord = getCoordVal(
        getPointCoordFromEpoch(refSurvey, pt),
        pt,
        mode === 'delta_base'
      );
      if (!curCoord || !refCoord) return null;

      const dE = (curCoord.easting - refCoord.easting) * 1000;
      const dN = (curCoord.northing - refCoord.northing) * 1000;
      const dZ = (curCoord.elevation - refCoord.elevation) * 1000;

      if (axis === 'easting') return roundPrecision(dE, 2);
      if (axis === 'northing') return roundPrecision(dN, 2);
      if (axis === 'elevation') return roundPrecision(dZ, 2);
      if (axis === 'lateral') return computeLateralMovementMm(dE, dN).lateralMm;
      return computePointPerpendicularMm(dE, dN, assignedLine).perpMm;
    });
    return { point: pt, color, shape, values };
  });

  const allVals: number[] = [];
  for (const s of series) {
    for (const v of s.values) {
      if (v !== null && Number.isFinite(v)) allVals.push(v);
    }
  }
  if (allVals.length === 0) return null;

  const nonZeroTriggers = [...survey3d.triggers]
    .filter((t) => t.thresholdMm > 0)
    .sort((a, b) => a.thresholdMm - b.thresholdMm);

  const hasPositive = allVals.some((v) => v > 0.5);
  for (const t of nonZeroTriggers) {
    if (axis !== 'lateral') allVals.push(-t.thresholdMm);
    if (hasPositive || axis === 'lateral') allVals.push(t.thresholdMm);
  }
  allVals.push(0);

  let yMin = axis === 'lateral' ? 0 : Math.min(...allVals);
  let yMax = Math.max(...allVals);
  const rawSpan = Math.max(2, yMax - yMin);
  if (axis !== 'lateral') yMin -= rawSpan * 0.12;
  yMax += rawSpan * 0.12;

  const legendCols = Math.min(6, Math.max(3, Math.ceil(series.length / 4)));
  const legendRows = Math.ceil(series.length / legendCols);
  const legendH = Math.max(46, legendRows * 28 + 26);

  const width = 1520;
  const plotAreaHeight = 420;
  const height = 78 + plotAreaHeight + 74 + legendH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const margin = { top: 72, right: 156, bottom: 78 + legendH, left: 96 };
  const plotW = width - margin.left - margin.right;
  const plotH = plotAreaHeight;

  const axisLabel =
    axis === 'easting'
      ? 'Easting Movement (E)'
      : axis === 'northing'
      ? 'Northing Movement (N)'
      : axis === 'elevation'
      ? 'Elevation Movement (Z)'
      : axis === 'lateral'
      ? 'Lateral Movement'
      : 'Perpendicular Movement';

  const structName = options?.structureName || 'All Structures';
  const defaultTitle =
    options?.structureName && options.structureName !== 'All Structures'
      ? `${options.structureName} — ${axisLabel}`
      : axisLabel;
  const resolvedTitle = options?.customTitle?.trim()
    ? options.customTitle
        .trim()
        .replace(/\{structure\}/gi, structName)
        .replace(/\{axis\}/gi, axisLabel)
    : defaultTitle;

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 22px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(resolvedTitle, margin.left, 26);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 15px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `${
      mode === 'delta_base' ? 'Displacement vs Baseline (mm)' : 'Displacement vs Previous (mm)'
    } | ${series.length} point${series.length === 1 ? '' : 's'} across ${
      sortedSurveys.length
    } epoch${sortedSurveys.length === 1 ? '' : 's'}`,
    margin.left,
    49
  );

  // Company Logo top-right inside graph header
  if (options?.logoImg) {
    const logoBoxW = 190;
    const logoBoxH = 52;
    const scale = Math.min(
      logoBoxW / Math.max(1, options.logoImg.naturalWidth),
      logoBoxH / Math.max(1, options.logoImg.naturalHeight)
    );
    const lw = options.logoImg.naturalWidth * scale;
    const lh = options.logoImg.naturalHeight * scale;
    ctx.drawImage(options.logoImg, width - margin.right + 120 - lw, 10, lw, lh);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(margin.left, margin.top, plotW, plotH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin.left, margin.top, plotW, plotH);

  const yToPx = (val: number) =>
    margin.top + ((yMax - val) / Math.max(1e-9, yMax - yMin)) * plotH;

  const xPositions = sortedSurveys.map((_, idx) =>
    sortedSurveys.length <= 1
      ? margin.left + plotW * 0.5
      : margin.left + (idx / (sortedSurveys.length - 1)) * plotW
  );

  const yTickCount = 6;
  const yStep = (yMax - yMin) / yTickCount;
  ctx.font = '500 15px Consolas, monospace';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTickCount; i++) {
    const val = yMin + yStep * i;
    const py = yToPx(val);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margin.left, py);
    ctx.lineTo(margin.left + plotW, py);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    ctx.fillText(
      axis === 'lateral'
        ? val.toFixed(1)
        : `${val >= 0 ? '+' : ''}${val.toFixed(1)}`,
      margin.left - 12,
      py
    );
  }

  const resolvedYLabel = options?.yAxisLabel?.trim()
    ? options.yAxisLabel
        .trim()
        .replace(/\{axis\}/gi, axisLabel)
        .replace(/\{unit\}/gi, 'mm')
    : `${axisLabel} (mm)`;

  ctx.save();
  ctx.translate(28, margin.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#334155';
  ctx.font = '700 16px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(resolvedYLabel, 0, 0);
  ctx.restore();

  if (yMin <= 0 && yMax >= 0) {
    const py0 = yToPx(0);
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(margin.left, py0);
    ctx.lineTo(margin.left + plotW, py0);
    ctx.stroke();
    ctx.restore();
  }

  for (const trig of nonZeroTriggers) {
    const drawTrigLine = (valMm: number, labelTxt: string) => {
      if (valMm < yMin || valMm > yMax) return;
      const py = yToPx(valMm);
      ctx.save();
      ctx.strokeStyle = trig.color;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(margin.left, py);
      ctx.lineTo(margin.left + plotW, py);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = trig.color;
      ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTxt, margin.left + plotW + 10, py);
    };
    if (axis !== 'lateral') {
      drawTrigLine(-trig.thresholdMm, `${trig.label} (-${trig.thresholdMm}mm)`);
    }
    if (hasPositive || axis === 'lateral') {
      drawTrigLine(
        trig.thresholdMm,
        `${trig.label} (${axis === 'lateral' ? '' : '+'}${trig.thresholdMm}mm)`
      );
    }
  }

  const maxXLabels = 10;
  const labelStep = Math.max(1, Math.ceil(sortedSurveys.length / maxXLabels));
  sortedSurveys.forEach((sv, idx) => {
    const px = xPositions[idx];
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, margin.top);
    ctx.lineTo(px, margin.top + plotH);
    ctx.stroke();

    if (idx % labelStep === 0 || idx === sortedSurveys.length - 1) {
      ctx.fillStyle = '#334155';
      ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const d = new Date(sv.timestamp);
      const dateStr = Number.isNaN(d.getTime())
        ? sv.timestamp.slice(0, 10)
        : d.toLocaleDateString(undefined, {
            year: '2-digit',
            month: 'short',
            day: 'numeric',
          });
      ctx.fillText(dateStr, px, margin.top + plotH + 10);
      if (sv.label) {
        ctx.fillStyle = '#64748b';
        ctx.font = '500 11.5px "Segoe UI", Arial, sans-serif';
        ctx.fillText(sv.label.slice(0, 16), px, margin.top + plotH + 28);
      }
    }
  });

  // Editable Horizontal (X) Axis Label
  const resolvedXLabel = options?.xAxisLabel?.trim() || 'Monitoring Date';
  ctx.fillStyle = '#334155';
  ctx.font = '700 14px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(resolvedXLabel, margin.left + plotW / 2, margin.top + plotH + 44);

  for (const s of series) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let started = false;
    s.values.forEach((v, idx) => {
      if (v === null) {
        started = false;
        return;
      }
      const px = xPositions[idx];
      const py = yToPx(v);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.stroke();
    ctx.restore();

    s.values.forEach((v, idx) => {
      if (v === null) return;
      drawCanvasMarker(ctx, s.shape, xPositions[idx], yToPx(v), 5.5, s.color);
    });
  }

  const legTop = margin.top + plotH + 66;
  const colW = plotW / legendCols;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.fillRect(margin.left, legTop, plotW, legendH - 8);
  ctx.strokeRect(margin.left, legTop, plotW, legendH - 8);

  series.forEach((s, idx) => {
    const col = idx % legendCols;
    const row = Math.floor(idx / legendCols);
    const lx = margin.left + col * colW + 14;
    const ly = legTop + 20 + row * 28;

    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 24, ly);
    ctx.stroke();
    drawCanvasMarker(ctx, s.shape, lx + 12, ly, 4.5, s.color);

    const lastVal = [...s.values].reverse().find((v) => v !== null) ?? null;
    const lastTxt =
      lastVal !== null
        ? ` (${axis === 'lateral' || lastVal < 0 ? '' : '+'}${lastVal.toFixed(1)}mm)`
        : '';

    ctx.fillStyle = '#0f172a';
    ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${s.point.pointId}${lastTxt}`, lx + 30, ly);
  });

  return canvas.toDataURL('image/png');
}

export interface Survey3dPdfReportSections {
  includeMetadataSummary?: boolean;
  includeMapSnapshot?: boolean;
  includeGraphs?: boolean;
  graphAxes?: Survey3dGraphAxis[];
  includeDisplacementsSummary?: boolean;
  includeFormulasReference?: boolean;
  includePositionMonitoringTable?: boolean;
  includePositionTableCoords?: boolean;
  includePositionTableLateral?: boolean;
  includePositionTablePerp?: boolean;
  includeChronologicalHistory?: boolean;
}

export async function exportSurvey3dReportPdf(params: {
  projectId: string;
  projectName: string;
  client?: string;
  survey3d: ProjectSurvey3dData;
  selectedSurveyId?: string;
  mapSnapshotDataUrl?: string | null;
  hiddenPointIds?: Set<string>;
  hiddenSurveyIds?: Set<string>;
  includeTableCoords?: boolean;
  includeTableLateral?: boolean;
  includeTablePerp?: boolean;
  sections?: Survey3dPdfReportSections;
}): Promise<ExportResult> {
  try {
    const {
      projectId,
      projectName,
      client,
      survey3d,
      selectedSurveyId,
      mapSnapshotDataUrl,
      hiddenPointIds,
      hiddenSurveyIds,
      includeTableCoords: topTableCoords = true,
      includeTableLateral: topTableLateral = false,
      includeTablePerp: topTablePerp = false,
      sections,
    } = params;

    const structureLines = survey3d.structureLines ?? [];

    const includeMetadataSummary = sections?.includeMetadataSummary ?? true;
    const includeMapSnapshot = sections?.includeMapSnapshot ?? true;
    const includeGraphs = sections?.includeGraphs ?? true;
    const selectedGraphAxes: Survey3dGraphAxis[] = sections?.graphAxes ?? [
      'easting',
      'northing',
      'elevation',
      'lateral',
      ...(structureLines.length > 0 ? (['perpendicular'] as const) : []),
    ];
    const includeDisplacementsSummary = sections?.includeDisplacementsSummary ?? true;
    const includeFormulasReference = sections?.includeFormulasReference ?? true;
    const includePositionMonitoringTable =
      sections?.includePositionMonitoringTable ?? true;
    const includeTableCoords =
      sections?.includePositionTableCoords ?? topTableCoords;
    const includeTableLateral =
      sections?.includePositionTableLateral ?? topTableLateral;
    const includeTablePerp =
      sections?.includePositionTablePerp ?? topTablePerp;
    const includeChronologicalHistory = sections?.includeChronologicalHistory ?? true;

    const computed = computeSurvey3dDisplacements(survey3d, selectedSurveyId);
    const { sortedSurveys, targetSurvey, baselineSurvey, previousSurvey, rows } = computed;

    const visibleRows = hiddenPointIds
      ? rows.filter((r) => !hiddenPointIds.has(r.point.id))
      : rows;
    const visibleSurveys = hiddenSurveyIds
      ? sortedSurveys.filter((s) => !hiddenSurveyIds.has(s.id))
      : sortedSurveys;

    const hasDupDay = (() => {
      const seen = new Set<string>();
      for (const s of sortedSurveys) {
        const d = new Date(s.timestamp);
        if (Number.isNaN(d.getTime())) continue;
        const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        if (seen.has(k)) return true;
        seen.add(k);
      }
      return false;
    })();

    const visibleSetNames = Array.from(
      new Set(visibleRows.map((r) => r.point.setName || 'Prism Group'))
    );
    const baseDateShort = formatLevellingHeaderDate(baselineSurvey?.timestamp, hasDupDay);
    const targetDateShort = formatLevellingHeaderDate(targetSurvey?.timestamp, hasDupDay);
    const prevDateShort = previousSurvey
      ? formatLevellingHeaderDate(previousSurvey.timestamp, hasDupDay)
      : '-';

    const hasPortraitContent =
      includeMetadataSummary ||
      (includeMapSnapshot && Boolean(mapSnapshotDataUrl)) ||
      (includeGraphs && selectedGraphAxes.length > 0) ||
      includeDisplacementsSummary ||
      includeFormulasReference ||
      includeChronologicalHistory;

    const landscapeOnly = !hasPortraitContent && includePositionMonitoringTable;

    const doc = new jsPDF({
      orientation: landscapeOnly ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = landscapeOnly ? 8 : 12;
    const contentW = pageW - margin * 2;
    const footerLimit = pageH - 14;
    let y = 14;
    let secNum = 1;

    const addFooter = () => {
      const total = doc.getNumberOfPages();
      for (let p = 1; p <= total; p++) {
        doc.setPage(p);
        const pW = doc.internal.pageSize.getWidth();
        const pH = doc.internal.pageSize.getHeight();
        const fMargin = pW > pH ? 8 : 12;
        doc.setDrawColor(226, 232, 240);
        doc.line(fMargin, pH - 10, pW - fMargin, pH - 10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(`Geotechnical Installation Tool | Manual Monitoring - 3D Surveys (${projectName})`),
          fMargin,
          pH - 6
        );
        doc.text(`Page ${p} of ${total}`, pW - fMargin, pH - 6, { align: 'right' });
      }
    };

    // Title Banner (on Page 1)
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(toPdfSafeText('Manual Monitoring - 3D Surveys Deformation Report'), margin + 4, y + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      toPdfSafeText(`Project: ${projectName}${client ? ` (${client})` : ''}`),
      margin + 4,
      y + 13.5
    );
    y += 22;

    // Metadata box
    if (includeMetadataSummary) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 21, 'FD');
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(51, 65, 85);
      doc.text('Survey Epoch:', margin + 3, y + 5.5);
      doc.text('Base Date:', margin + 3, y + 11.2);
      doc.text('Included Sets:', margin + 3, y + 16.9);
      doc.text('Visible Pts / Epochs:', margin + contentW * 0.56, y + 5.5);
      doc.text('Setup Stations:', margin + contentW * 0.56, y + 11.2);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(
          targetSurvey
            ? `${formatDateTimeShort(targetSurvey.timestamp)}${
                targetSurvey.label ? ` (${targetSurvey.label})` : ''
              }`
            : 'Base Coordinates Only'
        ),
        margin + 27,
        y + 5.5
      );
      doc.text(
        toPdfSafeText(
          baselineSurvey
            ? `${formatDateTimeShort(baselineSurvey.timestamp)}${
                baselineSurvey.label ? ` (${baselineSurvey.label})` : ''
              }`
            : 'Base Point Coordinates'
        ),
        margin + 27,
        y + 11.2
      );
      doc.text(
        toPdfSafeText(
          visibleSetNames.length > 0
            ? visibleSetNames.join(', ').slice(0, 88)
            : 'None visible'
        ),
        margin + 27,
        y + 16.9
      );
      doc.text(
        `${visibleRows.length}/${survey3d.points.length} pts | ${visibleSurveys.length}/${sortedSurveys.length} surveys`,
        margin + contentW * 0.56 + 31,
        y + 5.5
      );
      doc.text(
        toPdfSafeText(
          survey3d.setups.length > 0
            ? survey3d.setups.map((s) => s.name).join(', ').slice(0, 32)
            : 'None configured'
        ),
        margin + contentW * 0.56 + 31,
        y + 11.2
      );
      y += 25;
    }

    // Map / Sketch Snapshot
    if (includeMapSnapshot && mapSnapshotDataUrl) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(`${secNum}. Prism Network & Setups Plan`, margin, y);
      secNum += 1;
      y += 3.5;

      const nat = await getImageNaturalSize(mapSnapshotDataUrl);
      const maxH = 85;
      let drawW = contentW;
      let drawH = nat ? drawW / (nat.width / Math.max(1, nat.height)) : 60;
      if (drawH > maxH) {
        drawH = maxH;
        if (nat) drawW = drawH * (nat.width / Math.max(1, nat.height));
      }
      const dx = margin + (contentW - drawW) / 2;
      doc.setDrawColor(203, 213, 225);
      doc.rect(dx - 0.5, y - 0.5, drawW + 1, drawH + 1);
      try {
        doc.addImage(mapSnapshotDataUrl, 'PNG', dx, y, drawW, drawH);
      } catch {
        // ignore invalid snapshot
      }
      y += drawH + 7;
    }

    // Load logo image for embedded graph header if enabled
    let graphLogoImg: HTMLImageElement | null = null;
    if (
      includeGraphs &&
      selectedGraphAxes.length > 0 &&
      (survey3d.graphSettings?.showLogo ?? true) &&
      typeof Image !== 'undefined'
    ) {
      const loadedLogo = await loadImageAsWhiteBackedPngDataUrl(
        '/assets/aistudio/image_59022db4.png'
      );
      if (loadedLogo) {
        graphLogoImg = await new Promise<HTMLImageElement | null>((resolve) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = loadedLogo.dataUrl;
        });
      }
    }

    // Graphs: filtered by user axis selection, grouped by structure if configured
    const allAxisDefs: Array<{ axis: Survey3dGraphAxis; label: string }> = [
      { axis: 'easting', label: 'Easting Movement (E)' },
      { axis: 'northing', label: 'Northing Movement (N)' },
      { axis: 'elevation', label: 'Elevation Movement (Z)' },
      { axis: 'lateral', label: 'Lateral Movement' },
      { axis: 'perpendicular', label: 'Perpendicular to Wall' },
    ];
    const baseAxes = includeGraphs
      ? allAxisDefs.filter(
          (a) =>
            selectedGraphAxes.includes(a.axis) &&
            (a.axis !== 'perpendicular' || structureLines.length > 0)
        )
      : [];

    if (baseAxes.length > 0) {
      const groupsForPdf: Array<{ name: string; pointIds?: Set<string> }> = (() => {
        if (!survey3d.graphSettings?.groupByStructure) {
          return [{ name: 'All Structures' }];
        }
        const map = new Map<string, Set<string>>();
        for (const r of visibleRows) {
          const wall = resolvePointStructureLine(r.point, structureLines);
          const gName = wall?.name || r.point.setName || 'Prism Group';
          if (!map.has(gName)) map.set(gName, new Set());
          map.get(gName)!.add(r.point.id);
        }
        const arr = Array.from(map.entries()).map(([name, pointIds]) => ({
          name,
          pointIds,
        }));
        return arr.length > 0 ? arr : [{ name: 'All Structures' }];
      })();

      for (const grp of groupsForPdf) {
        const renderedGraphs = baseAxes
          .map((g) => ({
            ...g,
            url: renderSurvey3dDisplacementGraphDataUrl(
              survey3d,
              g.axis,
              'delta_base',
              hiddenPointIds,
              hiddenSurveyIds,
              {
                structureName: grp.name,
                onlyPointIds: grp.pointIds,
                customTitle: survey3d.graphSettings?.customTitle,
                xAxisLabel: survey3d.graphSettings?.xAxisLabel,
                yAxisLabel: survey3d.graphSettings?.yAxisLabel,
                logoImg: graphLogoImg,
              }
            ),
          }))
          .filter((g) => Boolean(g.url));

        if (renderedGraphs.length > 0) {
          const heading =
            groupsForPdf.length > 1 || survey3d.graphSettings?.groupByStructure
              ? `${secNum}. ${grp.name} — Displacement Graphs`
              : `${secNum}. 3D Displacement Graphs`;
          secNum += 1;
          for (let idx = 0; idx < renderedGraphs.length; idx++) {
            const g = renderedGraphs[idx];
            if (!g.url) continue;
            const nat = await getImageNaturalSize(g.url);
            const maxH = 82;
            let drawW = contentW;
            let drawH = nat ? drawW / (nat.width / Math.max(1, nat.height)) : 65;
            if (drawH > maxH) {
              drawH = maxH;
              if (nat) drawW = drawH * (nat.width / Math.max(1, nat.height));
            }
            const neededH = drawH + (idx === 0 ? 11 : 6);
            if (y + neededH > footerLimit) {
              doc.addPage('a4', 'portrait');
              y = 14;
            }
            if (idx === 0) {
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(10);
              doc.setTextColor(15, 23, 42);
              doc.text(toPdfSafeText(heading), margin, y);
              y += 4.5;
            }
            const dx = margin + (contentW - drawW) / 2;
            doc.setDrawColor(203, 213, 225);
            doc.rect(dx - 0.5, y - 0.5, drawW + 1, drawH + 1);
            doc.addImage(g.url, 'PNG', dx, y, drawW, drawH);
            y += drawH + 6;
          }
        }
      }
    }

    // Active vs Base / Previous Displacements Table (including Lateral & Perpendicular)
    if (includeDisplacementsSummary) {
      if (y + 24 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(
          `${secNum}. 3D Prism Displacements (${visibleRows.length} visible | Survey: ${targetDateShort})`
        ),
        margin,
        y
      );
      secNum += 1;
      y += 4;

      if (visibleRows.length > 0) {
        const cols = [
          { label: 'Point ID', sub: '', w: 17, align: 'left' as const },
          { label: 'Set', sub: '', w: 20, align: 'left' as const },
          { label: 'dE Base', sub: `vs ${baseDateShort}`, w: 17, align: 'right' as const },
          { label: 'dN Base', sub: `vs ${baseDateShort}`, w: 17, align: 'right' as const },
          { label: 'dZ Base', sub: `vs ${baseDateShort}`, w: 17, align: 'right' as const },
          { label: 'Lat Base', sub: 'sqrt(dE2+dN2)', w: 17, align: 'right' as const },
          { label: 'Perp Base', sub: 'to Wall', w: 18, align: 'right' as const },
          { label: 'dE Prev', sub: previousSurvey ? `vs ${prevDateShort}` : '-', w: 14, align: 'right' as const },
          { label: 'dN Prev', sub: previousSurvey ? `vs ${prevDateShort}` : '-', w: 14, align: 'right' as const },
          { label: 'dZ Prev', sub: previousSurvey ? `vs ${prevDateShort}` : '-', w: 14, align: 'right' as const },
          { label: 'Status / Note', sub: '', w: contentW - 165, align: 'left' as const },
        ];

        const drawHeader = () => {
          doc.setFillColor(226, 232, 240);
          doc.rect(margin, y, contentW, 9.6, 'F');
          let cx = margin;
          for (const c of cols) {
            const px = c.align === 'right' ? cx + c.w - 1.0 : cx + 1.0;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.6);
            doc.setTextColor(30, 41, 59);
            doc.text(toPdfSafeText(c.label), px, y + (c.sub ? 4.0 : 5.8), {
              align: c.align,
            });
            if (c.sub) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(5.5);
              doc.setTextColor(71, 85, 105);
              doc.text(toPdfSafeText(c.sub.slice(0, 14)), px, y + 7.9, {
                align: c.align,
              });
            }
            cx += c.w;
          }
          y += 9.9;
        };

        drawHeader();
        const fmtMm = (v: number | null) =>
          v !== null && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}` : '-';

        visibleRows.forEach((r, idx) => {
          if (y + 6.5 > footerLimit) {
            doc.addPage('a4', 'portrait');
            y = 14;
            drawHeader();
          }
          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(margin, y - 0.3, contentW, 5.8, 'F');
          }
          const missingNote =
            !r.current && targetSurvey
              ? getPointMissingNoteFromEpoch(targetSurvey, r.point)
              : null;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.9);
          doc.setTextColor(15, 23, 42);
          const vals = [
            toPdfSafeText(r.point.pointId.slice(0, 10)),
            toPdfSafeText((r.point.setName || '').slice(0, 12)),
            fmtMm(r.deltaBaseEastingMm),
            fmtMm(r.deltaBaseNorthingMm),
            fmtMm(r.deltaBaseElevMm),
            r.deltaBaseLateralMm !== null ? r.deltaBaseLateralMm.toFixed(1) : '-',
            fmtMm(r.deltaBasePerpMm),
            fmtMm(r.deltaPrevEastingMm),
            fmtMm(r.deltaPrevNorthingMm),
            fmtMm(r.deltaPrevElevMm),
            toPdfSafeText(
              (missingNote ? missingNote : r.triggerLabel).slice(0, 16)
            ),
          ];
          let cx = margin;
          cols.forEach((c, cIdx) => {
            const px = c.align === 'right' ? cx + c.w - 1.0 : cx + 1.0;
            doc.text(vals[cIdx], px, y + 3.8, { align: c.align });
            cx += c.w;
          });
          y += 5.8;
        });
        y += 4;
      }
    }

    // Formula & Structure Sign Convention Reference Note for client verification
    if (includeFormulasReference && visibleRows.length > 0) {
      if (y + 18 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        toPdfSafeText(
          'Formulas: Lateral L = sqrt(dE^2 + dN^2) mm | Perpendicular d_perp = dE*nE + dN*nN mm along unit normal n = (nE, nN) of assigned wall line.'
        ),
        margin,
        y + 3
      );
      y += 5;
      for (const ln of structureLines) {
        if (y + 5 > footerLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        const vec = computeStructureLineVectors(ln);
        doc.text(
          toPdfSafeText(
            `Wall "${ln.name}": (${ln.startE.toFixed(2)}, ${ln.startN.toFixed(2)}) -> (${ln.endE.toFixed(2)}, ${ln.endN.toFixed(2)})` +
              (vec ? ` | n=(${vec.normalE.toFixed(3)}, ${vec.normalN.toFixed(3)})` : '') +
              ` | (+) ${ln.positiveLabel || '+ Normal'} | (-) ${ln.negativeLabel || '- Normal'}`
          ),
          margin,
          y + 3
        );
        y += 4.2;
      }
      y += 3;
    }

    // 3D Position Monitoring Table (Average Base Readings + Last 3 Sets) on A4 Landscape
    if (includePositionMonitoringTable && visibleRows.length > 0) {
      const timelineSurveys = (() => {
        if (!targetSurvey) return visibleSurveys;
        const tIdx = visibleSurveys.findIndex((s) => s.id === targetSurvey.id);
        return tIdx >= 0 ? visibleSurveys.slice(0, tIdx + 1) : visibleSurveys;
      })();
      const nonBaseRecent3 = timelineSurveys
        .filter((s) => s.id !== baselineSurvey?.id)
        .slice(-3);

      const fmtDotDatePdf = (ts: string | undefined, includeTime = false): string => {
        if (!ts) return '-';
        const d = new Date(ts);
        if (Number.isNaN(d.getTime())) return ts;
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yyyy = d.getFullYear();
        if (!includeTime) return `${dd}.${mm}.${yyyy}`;
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
      };

      const fmtDiffCell = (v: number | null): string => {
        if (v === null || !Number.isFinite(v)) return '-';
        if (Math.abs(v - Math.round(v)) < 0.05) {
          const r = Math.round(v);
          return r === 0 ? '0' : String(r);
        }
        return v.toFixed(1);
      };

      const targetSetDefs = nonBaseRecent3.map((ep) => {
        const idxInTimeline = timelineSurveys.findIndex((s) => s.id === ep.id);
        const prevEp =
          idxInTimeline > 0
            ? timelineSurveys[idxInTimeline - 1]
            : baselineSurvey && baselineSurvey.id !== ep.id
            ? baselineSurvey
            : null;
        const showPrev = Boolean(prevEp && prevEp.id !== baselineSurvey?.id);
        return {
          epoch: ep,
          prevEpoch: prevEp,
          showPrev,
          dateLabel: fmtDotDatePdf(ep.timestamp, hasDupDay),
        };
      });

      if (!landscapeOnly) {
        doc.addPage('a4', 'landscape');
        y = 13;
      }
      const lMargin = 8;
      const lPageW = doc.internal.pageSize.getWidth();
      const lPageH = doc.internal.pageSize.getHeight();
      const lContentW = lPageW - lMargin * 2;
      const lFooterLimit = lPageH - 14;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text(
        toPdfSafeText(`${secNum}. 3D Position Monitoring`),
        lMargin,
        y
      );
      secNum += 1;
      y += 4.2;

      type MatrixColDef = {
        subLabel: string;
        kind: 'id' | 'desc' | 'coord' | 'diff' | 'latperp';
        weight: number;
        w: number;
      };

      const rawCols: Omit<MatrixColDef, 'w'>[] = [
        { subLabel: 'Monitoring Point ID', kind: 'id', weight: 2.2 },
        { subLabel: 'Description', kind: 'desc', weight: 3.4 },
      ];

      if (includeTableCoords) {
        rawCols.push(
          { subLabel: 'Easting (m)', kind: 'coord', weight: 2.05 },
          { subLabel: 'Northing (m)', kind: 'coord', weight: 2.05 },
          { subLabel: 'Level (m)', kind: 'coord', weight: 2.05 }
        );
      }

      const baseDiffCnt =
        3 + (includeTableLateral ? 1 : 0) + (includeTablePerp ? 1 : 0);

      for (const ts of targetSetDefs) {
        if (includeTableCoords) {
          rawCols.push(
            { subLabel: 'Easting', kind: 'coord', weight: 2.05 },
            { subLabel: 'Northing', kind: 'coord', weight: 2.05 },
            { subLabel: 'Level', kind: 'coord', weight: 2.05 }
          );
        }
        rawCols.push(
          { subLabel: 'dE', kind: 'diff', weight: 1.25 },
          { subLabel: 'dN', kind: 'diff', weight: 1.25 },
          { subLabel: 'dElev', kind: 'diff', weight: 1.25 }
        );
        if (includeTableLateral) {
          rawCols.push({ subLabel: 'Lat', kind: 'latperp', weight: 1.25 });
        }
        if (includeTablePerp) {
          rawCols.push({ subLabel: 'Perp', kind: 'latperp', weight: 1.25 });
        }
        if (ts.showPrev) {
          rawCols.push(
            { subLabel: 'dE', kind: 'diff', weight: 1.25 },
            { subLabel: 'dN', kind: 'diff', weight: 1.25 },
            { subLabel: 'dElev', kind: 'diff', weight: 1.25 }
          );
        }
      }

      const totalWeight = rawCols.reduce((acc, c) => acc + c.weight, 0);
      const lCols: MatrixColDef[] = rawCols.map((c) => ({
        ...c,
        w: (c.weight / totalWeight) * lContentW,
      }));
      const totalColsCount = lCols.length;
      const cellFontSize =
        totalColsCount > 33 ? 4.3 : totalColsCount > 27 ? 4.8 : totalColsCount > 21 ? 5.4 : 6.1;
      const headerFontSize =
        totalColsCount > 33 ? 4.2 : totalColsCount > 27 ? 4.7 : totalColsCount > 21 ? 5.3 : 5.9;

      const tier1H = 4.6;
      const tier2H = 4.4;
      const tier3H = 5.4;
      const totalHeaderH = tier1H + tier2H + tier3H;

      const drawLandscapeHeader = () => {
        doc.setLineWidth(0.2);
        doc.setDrawColor(51, 65, 85);

        let cx = lMargin;
        for (let i = 0; i < 2; i++) {
          const col = lCols[i];
          doc.setFillColor(241, 245, 249);
          doc.rect(cx, y, col.w, totalHeaderH, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(headerFontSize);
          doc.setTextColor(15, 23, 42);
          const lines = doc.splitTextToSize(toPdfSafeText(col.subLabel), col.w - 1.5);
          const lineStep = headerFontSize * 0.42;
          const startTy =
            y + totalHeaderH / 2 - ((lines.length - 1) * lineStep) / 2 + 0.8;
          lines.forEach((ln: string, li: number) => {
            doc.text(ln, cx + col.w / 2, startTy + li * lineStep, {
              align: 'center',
            });
          });
          cx += col.w;
        }

        let colCursor = 2;

        if (includeTableCoords) {
          const baseW =
            lCols[colCursor].w + lCols[colCursor + 1].w + lCols[colCursor + 2].w;
          doc.setFillColor(248, 250, 252);
          doc.rect(cx, y, baseW, tier1H, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(headerFontSize);
          doc.text('Average Base readings', cx + baseW / 2, y + 3.1, {
            align: 'center',
          });

          doc.setFillColor(255, 255, 255);
          doc.rect(cx, y + tier1H, baseW, tier2H, 'FD');
          doc.text(
            toPdfSafeText(
              baselineSurvey
                ? fmtDotDatePdf(baselineSurvey.timestamp, hasDupDay)
                : 'Base Coords'
            ),
            cx + baseW / 2,
            y + tier1H + 3.0,
            { align: 'center' }
          );

          let subCx = cx;
          for (let i = 0; i < 3; i++) {
            const c = lCols[colCursor + i];
            doc.setFillColor(248, 250, 252);
            doc.rect(subCx, y + tier1H + tier2H, c.w, tier3H, 'FD');
            doc.text(
              toPdfSafeText(c.subLabel),
              subCx + c.w / 2,
              y + tier1H + tier2H + 3.6,
              { align: 'center' }
            );
            subCx += c.w;
          }
          cx += baseW;
          colCursor += 3;
        }

        for (const ts of targetSetDefs) {
          const coordCnt = includeTableCoords ? 3 : 0;
          const prevCnt = ts.showPrev ? 3 : 0;
          const setColsCount = coordCnt + baseDiffCnt + prevCnt;

          const targetW = includeTableCoords
            ? lCols[colCursor].w +
              lCols[colCursor + 1].w +
              lCols[colCursor + 2].w
            : 0;
          let baseDiffW = 0;
          for (let k = 0; k < baseDiffCnt; k++) {
            baseDiffW += lCols[colCursor + coordCnt + k].w;
          }
          const prevDiffW = ts.showPrev
            ? lCols[colCursor + coordCnt + baseDiffCnt].w +
              lCols[colCursor + coordCnt + baseDiffCnt + 1].w +
              lCols[colCursor + coordCnt + baseDiffCnt + 2].w
            : 0;
          const fullSetW = targetW + baseDiffW + prevDiffW;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(headerFontSize);
          if (includeTableCoords) {
            doc.setFillColor(248, 250, 252);
            doc.rect(cx, y, targetW, tier1H, 'FD');
            doc.text('Target Readings', cx + targetW / 2, y + 3.1, {
              align: 'center',
            });
          }

          doc.setFillColor(248, 250, 252);
          doc.rect(cx + targetW, y, baseDiffW, tier1H, 'FD');
          doc.text('Diff to base (mm)', cx + targetW + baseDiffW / 2, y + 3.1, {
            align: 'center',
          });

          if (ts.showPrev) {
            doc.setFillColor(248, 250, 252);
            doc.rect(cx + targetW + baseDiffW, y, prevDiffW, tier1H, 'FD');
            doc.text(
              'Diff to previous (mm)',
              cx + targetW + baseDiffW + prevDiffW / 2,
              y + 3.1,
              { align: 'center' }
            );
          }

          doc.setFillColor(255, 255, 255);
          doc.rect(cx, y + tier1H, fullSetW, tier2H, 'FD');
          doc.text(
            toPdfSafeText(ts.dateLabel),
            cx + fullSetW / 2,
            y + tier1H + 3.0,
            { align: 'center' }
          );

          let scx = cx;
          for (let k = 0; k < setColsCount; k++) {
            const c = lCols[colCursor + k];
            doc.setFillColor(248, 250, 252);
            doc.rect(scx, y + tier1H + tier2H, c.w, tier3H, 'FD');
            doc.text(
              toPdfSafeText(c.subLabel),
              scx + c.w / 2,
              y + tier1H + tier2H + 3.6,
              { align: 'center' }
            );
            scx += c.w;
          }

          cx += fullSetW;
          colCursor += setColsCount;
        }

        y += totalHeaderH;
      };

      drawLandscapeHeader();

      const rowH = 5.0;
      visibleRows.forEach((r, pIdx) => {
        if (y + rowH > lFooterLimit) {
          doc.addPage('a4', 'landscape');
          y = 13;
          drawLandscapeHeader();
        }

        const baseCoord = getPointCoordFromEpoch(baselineSurvey, r.point);
        const baseE = baseCoord?.easting ?? r.point.baseEasting ?? null;
        const baseN = baseCoord?.northing ?? r.point.baseNorthing ?? null;
        const baseZ = baseCoord?.elevation ?? r.point.baseElevation ?? null;
        const baseMissingNote =
          baseE === null || baseN === null || baseZ === null
            ? getPointMissingNoteFromEpoch(baselineSurvey, r.point)
            : null;
        const descStr =
          (r.point.notes || '').trim() ||
          (r.point.setName || '').trim() ||
          '-';
        const wallLine = resolvePointStructureLine(r.point, structureLines);

        const cellSpans: Array<{ text: string; colSpan: number; isNote?: boolean }> = [
          { text: toPdfSafeText(r.point.pointId.slice(0, 10)), colSpan: 1 },
          { text: toPdfSafeText(descStr.slice(0, 16)), colSpan: 1 },
        ];

        if (includeTableCoords) {
          if (baseMissingNote && (baseE === null || baseN === null || baseZ === null)) {
            cellSpans.push({
              text: toPdfSafeText(baseMissingNote.slice(0, 24)),
              colSpan: 3,
              isNote: true,
            });
          } else {
            cellSpans.push(
              { text: baseE !== null ? baseE.toFixed(3) : '-', colSpan: 1 },
              { text: baseN !== null ? baseN.toFixed(3) : '-', colSpan: 1 },
              { text: baseZ !== null ? baseZ.toFixed(3) : '-', colSpan: 1 }
            );
          }
        }

        for (const ts of targetSetDefs) {
          const cur = getPointCoordFromEpoch(ts.epoch, r.point);
          const curE = cur?.easting ?? null;
          const curN = cur?.northing ?? null;
          const curZ = cur?.elevation ?? null;
          const curMissing =
            curE === null || curN === null || curZ === null
              ? getPointMissingNoteFromEpoch(ts.epoch, r.point)
              : null;

          const dEB =
            curE !== null && baseE !== null
              ? roundPrecision((curE - baseE) * 1000, 1)
              : null;
          const dNB =
            curN !== null && baseN !== null
              ? roundPrecision((curN - baseN) * 1000, 1)
              : null;
          const dZB =
            curZ !== null && baseZ !== null
              ? roundPrecision((curZ - baseZ) * 1000, 1)
              : null;

          if (includeTableCoords) {
            if (curMissing && (curE === null || curN === null || curZ === null)) {
              cellSpans.push({
                text: toPdfSafeText(curMissing.slice(0, 24)),
                colSpan: 3,
                isNote: true,
              });
            } else {
              cellSpans.push(
                { text: curE !== null ? curE.toFixed(3) : '-', colSpan: 1 },
                { text: curN !== null ? curN.toFixed(3) : '-', colSpan: 1 },
                { text: curZ !== null ? curZ.toFixed(3) : '-', colSpan: 1 }
              );
            }
          }

          if (!includeTableCoords && curMissing && (curE === null || curN === null || curZ === null)) {
            cellSpans.push({
              text: toPdfSafeText(curMissing.slice(0, 24)),
              colSpan: baseDiffCnt,
              isNote: true,
            });
          } else {
            cellSpans.push(
              { text: fmtDiffCell(dEB), colSpan: 1 },
              { text: fmtDiffCell(dNB), colSpan: 1 },
              { text: fmtDiffCell(dZB), colSpan: 1 }
            );
            if (includeTableLateral) {
              const latB = computeLateralMovementMm(dEB, dNB).lateralMm;
              cellSpans.push({
                text: latB !== null ? latB.toFixed(1) : '-',
                colSpan: 1,
              });
            }
            if (includeTablePerp) {
              const perpB = wallLine
                ? computePointPerpendicularMm(dEB, dNB, wallLine).perpMm
                : null;
              cellSpans.push({
                text: perpB !== null ? fmtDiffCell(perpB) : '-',
                colSpan: 1,
              });
            }
          }

          if (ts.showPrev && ts.prevEpoch) {
            const prevCoord = getPointCoordFromEpoch(ts.prevEpoch, r.point);
            const pE = prevCoord?.easting ?? r.point.baseEasting ?? null;
            const pN = prevCoord?.northing ?? r.point.baseNorthing ?? null;
            const pZ = prevCoord?.elevation ?? r.point.baseElevation ?? null;
            const dEP =
              curE !== null && pE !== null
                ? roundPrecision((curE - pE) * 1000, 1)
                : null;
            const dNP =
              curN !== null && pN !== null
                ? roundPrecision((curN - pN) * 1000, 1)
                : null;
            const dZP =
              curZ !== null && pZ !== null
                ? roundPrecision((curZ - pZ) * 1000, 1)
                : null;
            cellSpans.push(
              { text: fmtDiffCell(dEP), colSpan: 1 },
              { text: fmtDiffCell(dNP), colSpan: 1 },
              { text: fmtDiffCell(dZP), colSpan: 1 }
            );
          }
        }

        let cx = lMargin;
        let colIdx = 0;
        doc.setLineWidth(0.15);
        doc.setDrawColor(148, 163, 184);

        cellSpans.forEach((span, sIdx) => {
          let wSum = 0;
          for (let k = 0; k < span.colSpan; k++) {
            wSum += lCols[colIdx + k]?.w ?? 0;
          }
          if (span.isNote) {
            doc.setFillColor(255, 251, 235);
            doc.rect(cx, y, wSum, rowH, 'FD');
            doc.setFont('helvetica', 'italic');
            doc.setTextColor(146, 64, 14);
          } else {
            if (pIdx % 2 === 1) {
              doc.setFillColor(248, 250, 252);
              doc.rect(cx, y, wSum, rowH, 'FD');
            } else {
              doc.rect(cx, y, wSum, rowH, 'S');
            }
            doc.setFont('helvetica', sIdx === 0 ? 'bold' : 'normal');
            doc.setTextColor(15, 23, 42);
          }
          doc.setFontSize(cellFontSize);
          doc.text(span.text, cx + wSum / 2, y + 3.4, {
            align: 'center',
          });
          cx += wSum;
          colIdx += span.colSpan;
        });

        y += rowH;
      });
    }

    // Chronological Survey Dates Matrix per Axis (Easting, Northing, Elevation) with dates at column tops
    if (includeChronologicalHistory && visibleRows.length > 0 && visibleSurveys.length > 0) {
      if (includePositionMonitoringTable) {
        doc.addPage('a4', 'portrait');
        y = 14;
      } else if (y + 28 > footerLimit) {
        doc.addPage('a4', 'portrait');
        y = 14;
      }
      const pContentW = doc.internal.pageSize.getWidth() - 24;
      const pMargin = 12;
      const pFooterLimit = doc.internal.pageSize.getHeight() - 14;

      const surveyChunks: typeof visibleSurveys[] = [];
      const maxColsPerChunk = 6;
      for (let i = 0; i < visibleSurveys.length; i += maxColsPerChunk) {
        surveyChunks.push(visibleSurveys.slice(i, i + maxColsPerChunk));
      }

      const axes: Array<{ key: 'easting' | 'northing' | 'elevation'; title: string }> = [
        { key: 'easting', title: 'Easting History (dE mm vs Base)' },
        { key: 'northing', title: 'Northing History (dN mm vs Base)' },
        { key: 'elevation', title: 'Elevation History (dZ mm vs Base)' },
      ];

      for (const ax of axes) {
        if (y + 24 > pFooterLimit) {
          doc.addPage('a4', 'portrait');
          y = 14;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        doc.text(toPdfSafeText(`${secNum}. Survey Dates & ${ax.title}`), pMargin, y);
        secNum += 1;
        y += 4;

        for (const chunk of surveyChunks) {
          if (y + 20 > pFooterLimit) {
            doc.addPage('a4', 'portrait');
            y = 14;
          }
          const fixedW = 54; // Point ID (20) + Set (34)
          const dynColW = (pContentW - fixedW) / Math.max(1, chunk.length);
          const hCols = [
            { label: 'Point ID', sub: '', w: 20, align: 'left' as const },
            { label: 'Set', sub: '', w: 34, align: 'left' as const },
            ...chunk.map((sv) => ({
              label: formatLevellingHeaderDate(sv.timestamp, hasDupDay),
              sub:
                baselineSurvey?.id === sv.id
                  ? 'Baseline'
                  : sv.label
                  ? sv.label.slice(0, 12)
                  : 'mm',
              w: dynColW,
              align: 'right' as const,
            })),
          ];

          const drawAxHeader = () => {
            doc.setFillColor(226, 232, 240);
            doc.rect(pMargin, y, pContentW, 9.6, 'F');
            let cx = pMargin;
            for (const c of hCols) {
              const px = c.align === 'right' ? cx + c.w - 1.2 : cx + 1.2;
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(6.8);
              doc.setTextColor(30, 41, 59);
              doc.text(toPdfSafeText(c.label), px, y + (c.sub ? 4.0 : 5.8), {
                align: c.align,
              });
              if (c.sub) {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(5.9);
                doc.setTextColor(71, 85, 105);
                doc.text(toPdfSafeText(c.sub), px, y + 7.9, { align: c.align });
              }
              cx += c.w;
            }
            y += 9.9;
          };

          drawAxHeader();

          visibleRows.forEach((r, idx) => {
            if (y + 6.0 > pFooterLimit) {
              doc.addPage('a4', 'portrait');
              y = 14;
              drawAxHeader();
            }
            if (idx % 2 === 1) {
              doc.setFillColor(248, 250, 252);
              doc.rect(pMargin, y - 0.3, pContentW, 5.5, 'F');
            }
            const baseCoord = getPointCoordFromEpoch(baselineSurvey, r.point);
            const baseVal =
              baseCoord?.[ax.key] ??
              (ax.key === 'easting'
                ? r.point.baseEasting
                : ax.key === 'northing'
                ? r.point.baseNorthing
                : r.point.baseElevation);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.0);
            doc.setTextColor(15, 23, 42);
            let cx = pMargin;
            doc.text(toPdfSafeText(r.point.pointId.slice(0, 12)), cx + 1.2, y + 3.6);
            cx += 20;
            doc.text(
              toPdfSafeText((r.point.setName || '').slice(0, 22)),
              cx + 1.2,
              y + 3.6
            );
            cx += 34;

            for (const sv of chunk) {
              const coord = getPointCoordFromEpoch(sv, r.point);
              const val = coord?.[ax.key] ?? null;
              let txt = '-';
              if (val !== null && baseVal !== null) {
                const mm = roundPrecision((val - baseVal) * 1000, 1);
                txt = `${mm >= 0 ? '+' : ''}${mm.toFixed(1)}`;
              } else if (!coord) {
                const miss = getPointMissingNoteFromEpoch(sv, r.point);
                if (miss) txt = toPdfSafeText(miss.slice(0, 10));
              }
              doc.text(txt, cx + dynColW - 1.2, y + 3.6, { align: 'right' });
              cx += dynColW;
            }
            y += 5.5;
          });
          y += 4;
        }
      }
    }

    addFooter();

    const dateTag = new Date().toISOString().slice(0, 10);
    const safeName = `${projectName}-3D_Surveys-Report-${dateTag}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_+/g, '_');

    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    return saveOrShareFile(pdfBytes, `${safeName}.pdf`, 'application/pdf', {
      category: 'other',
      projectId,
      projectName,
      boreholeName: '3D Surveys',
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '3D Surveys Report PDF export failed.',
    };
  }
}


