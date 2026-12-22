import jsPDF from 'jspdf';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { Project, StrainGaugeRecord } from '../types/extensometer';
import { formatDateTimeShort } from './calculations';
import {
  computeStrainReading,
  sortStrainReadingsChronologically,
  STRAIN_GAUGE_CATALOG,
  STRAIN_ORIENTATION_LABELS,
  STRAIN_SUBSTRATE_SPECS,
} from './strainGaugeUtils';
import { ExportResult, saveOrShareFile } from './fileExport';

function asciiSafe(text: string): string {
  return (text || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00B0/g, ' deg')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u0394/g, 'd')
    .replace(/\u03BC/g, 'u')
    .replace(/\u03BB/g, 'lambda')
    .replace(/\u03B1/g, 'alpha')
    .replace(/\u03A9/g, 'Ohm')
    .replace(/\u00D8/g, 'Dia ')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

async function svgElementToPngDataUrl(
  svgEl: SVGSVGElement | null,
  scale = 2
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!svgEl) return null;
  try {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    const vb = svgEl.viewBox.baseVal;
    const w = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 760;
    const h = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 440;
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    const serialized = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([serialized], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(svgBlob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    URL.revokeObjectURL(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: w,
      height: h,
    };
  } catch {
    return null;
  }
}

export async function exportStrainGaugeReportPdf(
  project: Project,
  gauge: StrainGaugeRecord,
  schematicSvg: SVGSVGElement | null,
  chartSvg?: SVGSVGElement | null
): Promise<ExportResult> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 18;

  const spec = STRAIN_GAUGE_CATALOG[gauge.gaugeType];
  const subSpec = STRAIN_SUBSTRATE_SPECS[gauge.substrateMaterial];

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 18;
    }
  };

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    asciiSafe(`STRAIN GAUGE INSTALLATION & MONITORING RECORD - ${gauge.gaugeId}`),
    margin,
    11
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    asciiSafe(
      `Project: ${project.name}${project.client ? ` | Client: ${project.client}` : ''} | Type: ${spec.shortLabel} | ${new Date().toLocaleDateString('en-GB')}`
    ),
    margin,
    18
  );

  y = 31;
  doc.setTextColor(15, 23, 42);

  // 1. Specification & Telemetry Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Strain Gauge Specification, Calibration & Telemetry', margin, y);
  y += 5;

  const metaRows: Array<[string, string, string, string]> = [
    ['Gauge ID', gauge.gaugeId, 'Gauge Type', spec.label],
    [
      'Manufacturer / Model',
      `${gauge.manufacturer || '-'} ${gauge.model || ''}`.trim(),
      'Serial Number',
      gauge.serialNumber || '-',
    ],
    [
      'Structural Element',
      gauge.structuralElement || '-',
      'Orientation',
      STRAIN_ORIENTATION_LABELS[gauge.orientation],
    ],
    [
      'Location / Chainage',
      gauge.location || '-',
      'Install Date',
      gauge.installationDate ? formatDateTimeShort(gauge.installationDate) : '-',
    ],
    [
      'Substrate Material',
      subSpec.label,
      'Gauge Length',
      `${gauge.gaugeLengthMm} mm`,
    ],
    [
      'Gauge / Batch Factor',
      `G=${gauge.gaugeFactor} | B=${gauge.batchFactor}`,
      'Thermal Coeff',
      `alpha_g=${gauge.thermalCoeffGauge} | alpha_s=${gauge.thermalCoeffSubstrate} ppm/C`,
    ],
    [
      'Youngs Modulus E',
      gauge.youngsModulusGpa !== null ? `${gauge.youngsModulusGpa} GPa` : '-',
      'Zero Baseline',
      spec.sensingPrinciple === 'Vibrating Wire'
        ? `${gauge.zeroFrequencyHz ?? '-'} Hz (${gauge.zeroDigits ?? '-'} D) @ ${gauge.zeroTempC ?? '-'} C`
        : gauge.gaugeType === 'fiber_optic_fbg'
          ? `${gauge.zeroWavelengthNm ?? '-'} nm @ ${gauge.zeroTempC ?? '-'} C`
          : `${gauge.bridgeConfig ?? 'quarter'} (${gauge.resistanceOhms ?? 120} Ohm) @ ${gauge.zeroTempC ?? '-'} C`,
    ],
    [
      'Node Serial / Channel',
      `${gauge.nodeSerialNumber || '-'} / ${gauge.nodeChannelNumber || '-'}`,
      'Gateway Serial',
      gauge.gatewaySerialNumber || '-',
    ],
  ];

  doc.setFontSize(8.2);
  for (const [k1, v1, k2, v2] of metaRows) {
    ensureSpace(6.5);
    doc.setFillColor(248, 250, 252);
    doc.rect(margin, y, pageW - margin * 2, 6, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, pageW - margin * 2, 6, 'S');
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k1), margin + 2, y + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v1).slice(0, 32), margin + 35, y + 4.1);
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k2), margin + 95, y + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v2).slice(0, 34), margin + 126, y + 4.1);
    y += 6;
  }

  // 2. Installation QA Checklist
  y += 5;
  ensureSpace(28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. Verified Installation QA Checklist', margin, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  for (const item of spec.checklistItems) {
    ensureSpace(5.2);
    const done = Boolean(gauge.installationChecklist?.[item.key]);
    doc.text(asciiSafe(`[${done ? 'X' : ' '}] ${item.label}`), margin + 2, y + 3.5);
    y += 5;
  }

  // 3. Technical Installation Schematic
  const schemImg = await svgElementToPngDataUrl(schematicSvg, 2);
  if (schemImg) {
    y += 4;
    const imgW = pageW - margin * 2;
    const imgH = Math.min((schemImg.height / schemImg.width) * imgW, 110);
    ensureSpace(imgH + 10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('3. Technical Installation Schematic', margin, y);
    y += 4;
    doc.addImage(schemImg.dataUrl, 'PNG', margin, y, imgW, imgH);
    y += imgH + 6;
  }

  // 4. Readings Log & Chart
  const sorted = sortStrainReadingsChronologically(gauge.readings);
  if (sorted.length > 0) {
    ensureSpace(32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('4. Strain & Stress Monitoring Readings', margin, y);
    y += 5;

    doc.setFillColor(15, 23, 42);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.rect(margin, y, pageW - margin * 2, 6, 'F');
    doc.text('Timestamp', margin + 2, y + 4);
    doc.text('Raw Reading', margin + 36, y + 4);
    doc.text('App ue', margin + 68, y + 4);
    doc.text('Therm Corr', margin + 90, y + 4);
    doc.text('Load ue', margin + 114, y + 4);
    doc.text('Stress MPa', margin + 136, y + 4);
    doc.text('Temp C', margin + 162, y + 4);
    y += 6;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    for (const r of sorted) {
      ensureSpace(6);
      const c = computeStrainReading(gauge, r);
      const rawText =
        spec.sensingPrinciple === 'Vibrating Wire'
          ? `${r.rawFrequencyHz ?? '-'} Hz`
          : gauge.gaugeType === 'foil_resistance'
            ? `${r.rawBridgeMvPerV ?? '-'} mV/V`
            : `${r.rawWavelengthNm ?? '-'} nm`;
      doc.rect(margin, y, pageW - margin * 2, 5.8, 'S');
      doc.text(asciiSafe(formatDateTimeShort(r.timestamp)).slice(0, 18), margin + 2, y + 4);
      doc.text(asciiSafe(rawText).slice(0, 16), margin + 36, y + 4);
      doc.text(c.apparentMicrostrain !== null ? c.apparentMicrostrain.toFixed(1) : '-', margin + 68, y + 4);
      doc.text(c.thermalCorrectionMicrostrain.toFixed(1), margin + 90, y + 4);
      doc.text(c.loadMicrostrain !== null ? c.loadMicrostrain.toFixed(1) : '-', margin + 114, y + 4);
      doc.text(c.stressMpa !== null ? c.stressMpa.toFixed(2) : '-', margin + 136, y + 4);
      doc.text(r.temperatureC !== null && r.temperatureC !== undefined ? r.temperatureC.toFixed(1) : '-', margin + 162, y + 4);
      y += 5.8;
    }

    const chartImg = await svgElementToPngDataUrl(chartSvg ?? null, 2);
    if (chartImg) {
      y += 5;
      const cw = pageW - margin * 2;
      const ch = Math.min((chartImg.height / chartImg.width) * cw, 95);
      ensureSpace(ch + 4);
      doc.addImage(chartImg.dataUrl, 'PNG', margin, y, cw, ch);
      y += ch + 6;
    }
  }

  // 5. Site Photos
  if (gauge.photos.length > 0) {
    doc.addPage();
    y = 18;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('5. Installation Site Photographs', margin, y);
    y += 7;
    const photoW = (pageW - margin * 2 - 6) / 2;
    const photoH = 58;
    gauge.photos.forEach((ph, idx) => {
      const col = idx % 2;
      if (col === 0 && idx > 0) y += photoH + 12;
      if (y + photoH + 10 > pageH - 14) {
        doc.addPage();
        y = 18;
      }
      const px = margin + col * (photoW + 6);
      try {
        doc.addImage(ph.dataUrl, 'JPEG', px, y, photoW, photoH);
      } catch {
        // Ignore non-JPEG / invalid image
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(asciiSafe(ph.caption || `Photo ${idx + 1}`).slice(0, 48), px, y + photoH + 4);
    });
  }

  // 6. Custom Uploaded Technical Drawings
  if (gauge.drawings.length > 0) {
    doc.addPage();
    y = 18;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('6. Attached Technical Drawings & Sketches', margin, y);
    y += 7;
    for (const dwg of gauge.drawings) {
      ensureSpace(105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(asciiSafe(dwg.title || 'Technical Drawing'), margin, y);
      y += 4;
      try {
        doc.addImage(dwg.dataUrl, 'PNG', margin, y, pageW - margin * 2, 86);
        y += 90;
      } catch {
        try {
          doc.addImage(dwg.dataUrl, 'JPEG', margin, y, pageW - margin * 2, 86);
          y += 90;
        } catch {
          y += 6;
        }
      }
      if (dwg.notes) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text(asciiSafe(dwg.notes).slice(0, 110), margin, y);
        y += 7;
      }
    }
  }

  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const safeName = gauge.gaugeId.replace(/[^a-zA-Z0-9_-]+/g, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}_Strain_Gauge_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
    'application/pdf',
    { category: 'strain_gauge_report', projectId: project.id, projectName: project.name, boreholeName: gauge.gaugeId }
  );
}

export async function exportStrainGaugeReportDocx(
  project: Project,
  gauge: StrainGaugeRecord
): Promise<ExportResult> {
  const spec = STRAIN_GAUGE_CATALOG[gauge.gaugeType];
  const subSpec = STRAIN_SUBSTRATE_SPECS[gauge.substrateMaterial];
  const sorted = sortStrainReadingsChronologically(gauge.readings);

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
  };

  const makeRow = (cells: string[], bold = false) =>
    new TableRow({
      children: cells.map(
        (text) =>
          new TableCell({
            borders: cellBorder,
            children: [
              new Paragraph({
                children: [new TextRun({ text, bold, size: 18 })],
              }),
            ],
          })
      ),
    });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: `Strain Gauge Installation & Monitoring Record — ${gauge.gaugeId}`,
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.LEFT,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Project: ${project.name}${project.client ? ` | Client: ${project.client}` : ''} | Type: ${spec.label} | Generated: ${new Date().toLocaleDateString('en-GB')}`,
          size: 20,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({ text: '' }),
    new Paragraph({
      text: '1. Gauge Specification, Calibration & Telemetry',
      heading: HeadingLevel.HEADING_2,
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        makeRow(['Parameter', 'Value', 'Parameter', 'Value'], true),
        makeRow(['Gauge ID', gauge.gaugeId, 'Sensing Type', spec.label]),
        makeRow([
          'Manufacturer / Model',
          `${gauge.manufacturer} ${gauge.model}`.trim() || '-',
          'Serial Number',
          gauge.serialNumber || '-',
        ]),
        makeRow([
          'Structural Element',
          gauge.structuralElement || '-',
          'Orientation',
          STRAIN_ORIENTATION_LABELS[gauge.orientation],
        ]),
        makeRow([
          'Substrate Material',
          subSpec.label,
          'Gauge Length',
          `${gauge.gaugeLengthMm} mm`,
        ]),
        makeRow([
          'Calibration G / B',
          `G=${gauge.gaugeFactor} / B=${gauge.batchFactor}`,
          'Thermal Coeff (ppm/°C)',
          `αg=${gauge.thermalCoeffGauge} / αs=${gauge.thermalCoeffSubstrate}`,
        ]),
        makeRow([
          'Node Serial / Channel',
          `${gauge.nodeSerialNumber || '-'} / ${gauge.nodeChannelNumber || '-'}`,
          'Gateway Serial',
          gauge.gatewaySerialNumber || '-',
        ]),
      ],
    }),
    new Paragraph({ text: '' }),
    new Paragraph({
      text: '2. Installation QA Checklist',
      heading: HeadingLevel.HEADING_2,
    }),
    ...spec.checklistItems.map(
      (item) =>
        new Paragraph({
          children: [
            new TextRun({
              text: `${gauge.installationChecklist?.[item.key] ? '☑' : '☐'}  ${item.label}`,
              size: 20,
            }),
          ],
        })
    ),
    new Paragraph({ text: '' }),
  ];

  if (sorted.length > 0) {
    children.push(
      new Paragraph({
        text: '3. Strain & Stress Readings Log',
        heading: HeadingLevel.HEADING_2,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeRow(
            ['Timestamp', 'Operator', 'Apparent (με)', 'Thermal Corr (με)', 'Load Strain (με)', 'Stress (MPa)', 'Temp (°C)'],
            true
          ),
          ...sorted.map((r) => {
            const c = computeStrainReading(gauge, r);
            return makeRow([
              formatDateTimeShort(r.timestamp),
              r.operator || '-',
              c.apparentMicrostrain !== null ? c.apparentMicrostrain.toFixed(1) : '-',
              c.thermalCorrectionMicrostrain.toFixed(1),
              c.loadMicrostrain !== null ? c.loadMicrostrain.toFixed(1) : '-',
              c.stressMpa !== null ? c.stressMpa.toFixed(2) : '-',
              r.temperatureC !== null && r.temperatureC !== undefined ? r.temperatureC.toFixed(1) : '-',
            ]);
          }),
        ],
      })
    );
  }

  const wordDoc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(wordDoc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const safeName = gauge.gaugeId.replace(/[^a-zA-Z0-9_-]+/g, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}_Strain_Gauge_Report_${new Date().toISOString().slice(0, 10)}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { category: 'strain_gauge_report', projectId: project.id, projectName: project.name, boreholeName: gauge.gaugeId }
  );
}
