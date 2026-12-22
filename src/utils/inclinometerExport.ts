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
import { InclinometerBorehole, Project } from '../types/extensometer';
import { computeGroutSummary, formatDateTimeShort } from './calculations';
import {
  computeIpiProfile,
  computeSingleSurveyProfile,
  evaluateInclinometerAlert,
  formatCompassCardinal,
  getEffectiveInclinometerAlerts,
  getEnabledInclinometerAlerts,
  getGrooveBearings,
  INCLINOMETER_COUPLING_LABELS,
  isManualSurveyVisible,
  sortManualSurveysChronologically,
} from './inclinometerUtils';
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
    clone.removeAttribute('style');
    const vb = svgEl.viewBox.baseVal;
    const w = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 760;
    const h = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 640;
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

export async function exportInclinometerReportPdf(
  project: Project,
  borehole: InclinometerBorehole,
  schematicSvg: SVGSVGElement | null,
  chartSvg?: SVGSVGElement | null
): Promise<ExportResult> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 18;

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
    asciiSafe(`INCLINOMETER RECORD & MONITORING REPORT - ${borehole.name}`),
    margin,
    11
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    asciiSafe(
      `Project: ${project.name}${project.client ? ` | Client: ${project.client}` : ''} | Generated: ${new Date().toLocaleDateString('en-GB')}`
    ),
    margin,
    18
  );

  y = 32;
  doc.setTextColor(15, 23, 42);

  // Section 1: Installation Summary
  const inst = borehole.installation;
  const bearings = getGrooveBearings(inst.grooveAzimuthADeg);
  const grout = computeGroutSummary(inst, project.unit);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Installation Geometry & Groove Orientation', margin, y);
  y += 5;

  const metaRows: Array<[string, string, string, string]> = [
    [
      'Borehole ID',
      borehole.name,
      'Install Date',
      inst.installationDate ? formatDateTimeShort(inst.installationDate) : '-',
    ],
    [
      'Borehole Depth',
      `${inst.boreholeDepth?.toFixed(2) ?? '-'} ${project.unit}`,
      'Casing Base',
      `${inst.casingBottomDepth?.toFixed(2) ?? '-'} ${project.unit}`,
    ],
    [
      'Ground Level',
      inst.groundLevelMaod !== null ? `${inst.groundLevelMaod.toFixed(2)} ${project.unit}AOD` : '-',
      'TOC Stick-up',
      `+${(inst.tocAboveGl ?? 0).toFixed(2)} ${project.unit}`,
    ],
    [
      'Casing Spec',
      `${inst.casingOuterDiameterMm} mm OD ${inst.casingMaterial}`,
      'Coupling',
      INCLINOMETER_COUPLING_LABELS[inst.couplingType],
    ],
    [
      'A+ Azimuth',
      `${bearings.aPlus.toFixed(0)} deg (${formatCompassCardinal(bearings.aPlus)})`,
      'B+ Azimuth',
      `${bearings.bPlus.toFixed(0)} deg (${formatCompassCardinal(bearings.bPlus)})`,
    ],
    [
      'Grout Design',
      `${grout.designVolumeL.toFixed(1)} L (${grout.estimatedMixesCeil} mixes)`,
      'Actual Pumped',
      `${grout.totalGroutPumpedL.toFixed(1)} L (${grout.totalMixesDone} mixes)`,
    ],
  ];

  doc.setFontSize(8.5);
  for (const [k1, v1, k2, v2] of metaRows) {
    ensureSpace(7);
    doc.setFillColor(248, 250, 252);
    doc.rect(margin, y, pageW - margin * 2, 6.2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, pageW - margin * 2, 6.2, 'S');
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k1), margin + 2, y + 4.2);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v1).slice(0, 34), margin + 32, y + 4.2);
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k2), margin + 94, y + 4.2);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v2).slice(0, 34), margin + 124, y + 4.2);
    y += 6.2;
  }

  // Section 1B: Casings & Materials Used
  const casingBottomVal = inst.casingBottomDepth ?? inst.boreholeDepth ?? 0;
  const tocVal = Math.max(0, inst.tocAboveGl ?? 0);
  const totalInstalledCasingLen = Math.max(0, casingBottomVal + tocVal);
  const secLen = Math.max(0.5, inst.sectionLength || 3.0);
  const designCasingSections =
    totalInstalledCasingLen > 0
      ? Math.ceil(totalInstalledCasingLen / secLen)
      : 0;
  const couplingsCount = Math.max(0, designCasingSections - 1);
  const groutMix = inst.groutMix;
  const cemBagKg = groutMix?.cementBagWeightKg ?? 25;
  const bentBagKg = groutMix?.bentoniteBagWeightKg ?? 25;
  const mixRatioStr = `${(groutMix?.waterRatio ?? 2.5).toFixed(1)} : ${groutMix?.cementRatio ?? 1} : ${(groutMix?.bentoniteRatio ?? 0.3).toFixed(2)} (W:C:B)`;

  y += 6;
  ensureSpace(58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1B. Casings & Materials Used', margin, y);
  y += 5;

  // Installed Casing & Hardware summary rows
  const casingMetaRows: Array<[string, string, string, string]> = [
    [
      'Casing Sections',
      `${designCasingSections} pcs x ${secLen.toFixed(1)} ${project.unit} (${totalInstalledCasingLen.toFixed(2)} ${project.unit})`,
      'Couplings / Caps',
      `${couplingsCount} couplings, 1 bottom + 1 top cap`,
    ],
    [
      'Casing Spec',
      `${inst.casingOuterDiameterMm}/${inst.casingInnerDiameterMm ?? '-'} mm ${inst.casingMaterial}`,
      'Grout Mix Ratio',
      mixRatioStr,
    ],
    ...(borehole.ipiConfig.enabled
      ? [
          [
            'IPI Sensors Used',
            `${borehole.ipiConfig.sensors.length} tilt sensors`,
            'IPI Node / Ch',
            `${borehole.ipiConfig.nodeSerialNumber || '-'} / ${borehole.ipiConfig.nodeChannelNumber || '-'}`,
          ] as [string, string, string, string],
        ]
      : []),
  ];

  doc.setFontSize(8.3);
  for (const [k1, v1, k2, v2] of casingMetaRows) {
    ensureSpace(6.5);
    doc.setFillColor(248, 250, 252);
    doc.rect(margin, y, pageW - margin * 2, 6.0, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, pageW - margin * 2, 6.0, 'S');
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k1), margin + 2, y + 4.0);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v1).slice(0, 36), margin + 32, y + 4.0);
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(k2), margin + 94, y + 4.0);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(v2).slice(0, 36), margin + 124, y + 4.0);
    y += 6.0;
  }

  // Site Diary Logged Casings Used (if recorded in Site Diary)
  if (grout.casingUsageTotals.length > 0) {
    y += 4;
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Site Diary Logged Casings Used', margin, y);
    y += 3.5;

    doc.setFontSize(8);
    doc.setFillColor(30, 41, 59);
    doc.setTextColor(255, 255, 255);
    doc.rect(margin, y, pageW - margin * 2, 6, 'F');
    doc.text('Casing Dimension / Type', margin + 2, y + 4.1);
    doc.text('Sections Used', margin + 92, y + 4.1);
    doc.text(`Avg Sec Len (${project.unit})`, margin + 124, y + 4.1);
    doc.text(`Total Length (${project.unit})`, margin + 154, y + 4.1);
    y += 6;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    for (const c of grout.casingUsageTotals) {
      ensureSpace(6);
      const avgLen = c.totalSections > 0 ? c.totalLength / c.totalSections : 0;
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, pageW - margin * 2, 5.8, 'S');
      doc.text(asciiSafe(c.dimension).slice(0, 46), margin + 2, y + 4.0);
      doc.text(`${c.totalSections} pcs`, margin + 92, y + 4.0);
      doc.text(avgLen > 0 ? avgLen.toFixed(2) : '-', margin + 124, y + 4.0);
      doc.text(c.totalLength.toFixed(2), margin + 154, y + 4.0);
      y += 5.8;
    }

    ensureSpace(6.5);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, pageW - margin * 2, 6, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, pageW - margin * 2, 6, 'S');
    doc.setFont('helvetica', 'bold');
    doc.text('Total Logged Casings', margin + 2, y + 4.1);
    doc.text(`${grout.totalCasingSections} pcs`, margin + 92, y + 4.1);
    doc.text('-', margin + 124, y + 4.1);
    doc.text(`${grout.totalCasingLength.toFixed(2)} ${project.unit}`, margin + 154, y + 4.1);
    y += 6;
  }

  // Grout & Backfill Materials Comparison Table
  y += 4;
  ensureSpace(44);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Grout & Backfill Materials (Design Estimate vs Actual Pumped)', margin, y);
  y += 3.5;

  const materialRows: Array<[string, string, string]> = [
    [
      'Grout Volume',
      `${grout.designVolumeL.toFixed(1)} L`,
      grout.totalGroutPumpedL > 0 ? `${grout.totalGroutPumpedL.toFixed(1)} L` : 'Not logged in diary',
    ],
    [
      'Grout Mixes / Batches',
      `${grout.estimatedMixesCeil} mixes (${grout.estimatedMixesExact.toFixed(2)} exact)`,
      grout.totalMixesDone > 0 ? `${grout.totalMixesDone} mixes` : '0 mixes logged',
    ],
    [
      `Cement (${cemBagKg} kg/bag)`,
      `${grout.estimatedCementKg.toFixed(1)} kg (${grout.estimatedCementBagsCeil} bags)`,
      grout.totalMixesDone > 0
        ? `${grout.totalCementKg.toFixed(1)} kg (${grout.totalCementBagsExact.toFixed(1)} exact / ${grout.totalCementBagsCeil} bags)`
        : 'Not logged',
    ],
    [
      `Bentonite (${bentBagKg} kg/bag)`,
      `${grout.estimatedBentoniteKg.toFixed(1)} kg (${grout.estimatedBentoniteBagsCeil} bags)`,
      grout.totalMixesDone > 0
        ? `${grout.totalBentoniteKg.toFixed(1)} kg (${grout.totalBentoniteBagsExact.toFixed(1)} exact / ${grout.totalBentoniteBagsCeil} bags)`
        : 'Not logged',
    ],
    [
      'Mixing Water',
      `${grout.estimatedWaterL.toFixed(1)} L`,
      grout.totalMixesDone > 0 ? `${grout.totalWaterL.toFixed(1)} L` : 'Not logged',
    ],
  ];

  doc.setFontSize(8);
  doc.setFillColor(30, 41, 59);
  doc.setTextColor(255, 255, 255);
  doc.rect(margin, y, pageW - margin * 2, 6, 'F');
  doc.text('Material / Quantity', margin + 2, y + 4.1);
  doc.text('Design Estimate', margin + 62, y + 4.1);
  doc.text('Actual Used / Pumped', margin + 118, y + 4.1);
  y += 6;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  for (const [label, est, act] of materialRows) {
    ensureSpace(6);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, pageW - margin * 2, 5.8, 'S');
    doc.setFont('helvetica', 'bold');
    doc.text(asciiSafe(label), margin + 2, y + 4.0);
    doc.setFont('helvetica', 'normal');
    doc.text(asciiSafe(est).slice(0, 34), margin + 62, y + 4.0);
    doc.text(asciiSafe(act).slice(0, 40), margin + 118, y + 4.0);
    y += 5.8;
  }

  // Embed Schematic SVG if provided
  const schemImg = await svgElementToPngDataUrl(schematicSvg, 2);
  if (schemImg) {
    y += 5;
    const imgW = pageW - margin * 2;
    const imgH = (schemImg.height / schemImg.width) * imgW;
    ensureSpace(Math.min(imgH, 145));
    doc.addImage(schemImg.dataUrl, 'PNG', margin, y, imgW, Math.min(imgH, 145));
    y += Math.min(imgH, 145) + 6;
  }

  // Section 2: Manual Surveys Summary (respecting on/off visibility and custom alerts)
  const sortedSurveys = sortManualSurveysChronologically(borehole.manualSurveys);
  const visibleSurveys = sortedSurveys.filter(isManualSurveyVisible);
  const hiddenCount = sortedSurveys.length - visibleSurveys.length;
  const customAlerts = getEffectiveInclinometerAlerts(borehole);
  const enabledAlerts = getEnabledInclinometerAlerts(customAlerts);

  if (sortedSurveys.length > 0) {
    ensureSpace(30);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('2. Manual Probe Monitoring Summary', margin, y);
    y += 5;

    if (enabledAlerts.length > 0 || hiddenCount > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      const alertText =
        enabledAlerts.length > 0
          ? `Alerts: ${enabledAlerts.map((a) => `${a.label} (${a.thresholdMm} mm)`).join(' | ')}`
          : 'Alerts: None';
      const visText =
        hiddenCount > 0
          ? ` | Showing ${visibleSurveys.length} of ${sortedSurveys.length} sets (${hiddenCount} turned off)`
          : '';
      doc.text(asciiSafe(`${alertText}${visText}`), margin, y + 2);
      y += 5;
      doc.setTextColor(15, 23, 42);
    } else {
      y += 1.5;
    }

    const baseline =
      sortedSurveys.find((s) => s.id === borehole.baselineSurveyId) ??
      sortedSurveys[0];

    doc.setFontSize(7.9);
    doc.setFillColor(15, 23, 42);
    doc.setTextColor(255, 255, 255);
    doc.rect(margin, y, pageW - margin * 2, 6.5, 'F');
    doc.text('Survey', margin + 2, y + 4.4);
    doc.text('Date', margin + 44, y + 4.4);
    doc.text('Max |dA|', margin + 76, y + 4.4);
    doc.text('Max |dB|', margin + 96, y + 4.4);
    doc.text('Max Resultant', margin + 116, y + 4.4);
    doc.text('Status', margin + 148, y + 4.4);
    doc.text('QA', margin + 172, y + 4.4);
    y += 6.5;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    for (const s of visibleSurveys) {
      ensureSpace(6.5);
      const prof = computeSingleSurveyProfile(
        s,
        s.id === baseline.id ? null : baseline,
        inst.grooveAzimuthADeg
      );
      const breached = evaluateInclinometerAlert(
        prof.maxResultantDeltaMm,
        customAlerts
      );
      doc.rect(margin, y, pageW - margin * 2, 6, 'S');
      doc.text(asciiSafe(s.label).slice(0, 22), margin + 2, y + 4.2);
      doc.text(asciiSafe(formatDateTimeShort(s.timestamp)), margin + 44, y + 4.2);
      doc.text(`${prof.maxAbsCumDeltaAMm.toFixed(2)} mm`, margin + 76, y + 4.2);
      doc.text(`${prof.maxAbsCumDeltaBMm.toFixed(2)} mm`, margin + 96, y + 4.2);
      doc.text(
        `${prof.maxResultantDeltaMm.toFixed(2)} mm${prof.maxResultantDepthM !== null ? ` @ ${prof.maxResultantDepthM.toFixed(1)}${project.unit}` : ''}`,
        margin + 116,
        y + 4.2
      );
      doc.text(
        asciiSafe(breached ? breached.label : s.id === baseline.id ? 'Base' : 'OK').slice(0, 12),
        margin + 148,
        y + 4.2
      );
      doc.text(String(prof.flaggedChecksumCount), margin + 173, y + 4.2);
      y += 6;
    }

    const chartImg = await svgElementToPngDataUrl(chartSvg ?? null, 2);
    if (chartImg) {
      y += 5;
      const cw = pageW - margin * 2;
      const ch = (chartImg.height / chartImg.width) * cw;
      ensureSpace(Math.min(ch, 115));
      doc.addImage(chartImg.dataUrl, 'PNG', margin, y, cw, Math.min(ch, 115));
      y += Math.min(ch, 115) + 6;
    }
  }

  // Section 3: IPI Automation Summary
  if (borehole.ipiConfig.enabled && borehole.ipiConfig.sensors.length > 0) {
    ensureSpace(32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('3. In-Place Inclinometer (IPI) Automation String', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    const ipi = borehole.ipiConfig;
    doc.text(
      asciiSafe(
        `System: ${ipi.manufacturer || ipi.systemType} | Protocol: ${ipi.busProtocol || '-'} | Fixity: ${ipi.referenceFixity} | Sensors: ${ipi.sensors.length}`
      ),
      margin,
      y + 3
    );
    y += 4.5;
    doc.text(
      asciiSafe(
        `Node S/N: ${ipi.nodeSerialNumber || '-'} | Ch: ${ipi.nodeChannelNumber || '-'} | GW: ${ipi.gatewaySerialNumber || '-'} | Logger: ${ipi.loggerSerialNumber || '-'}`
      ),
      margin,
      y + 3
    );
    y += 4.5;
    const nodeMetaParts = [
      ipi.nodeModel ? `Model: ${ipi.nodeModel}` : '',
      ipi.nodeLocation ? `Location: ${ipi.nodeLocation}` : '',
      ipi.nodePowerType ? `Power: ${ipi.nodePowerType}` : '',
      ipi.samplingIntervalMin ? `Interval: ${ipi.samplingIntervalMin} min` : '',
      ipi.nodeAntennaSignal ? `Signal: ${ipi.nodeAntennaSignal}` : '',
      ipi.suspensionDepthM !== null && ipi.suspensionDepthM !== undefined
        ? `Susp.: ${ipi.suspensionDepthM} ${project.unit}`
        : '',
    ].filter(Boolean);
    if (nodeMetaParts.length > 0) {
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text(asciiSafe(nodeMetaParts.join(' | ')).slice(0, 125), margin, y + 3);
      y += 4.5;
      doc.setTextColor(15, 23, 42);
    }
    if (ipi.nodeNotes) {
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text(asciiSafe(`Node Notes: ${ipi.nodeNotes}`).slice(0, 125), margin, y + 3);
      y += 4.5;
      doc.setTextColor(15, 23, 42);
    }
    y += 3;

    const latestEpoch =
      borehole.ipiConfig.epochs[borehole.ipiConfig.epochs.length - 1] ?? null;
    const ipiRes = computeIpiProfile(borehole.ipiConfig, latestEpoch);

    doc.setFillColor(15, 23, 42);
    doc.setTextColor(255, 255, 255);
    doc.rect(margin, y, pageW - margin * 2, 6.2, 'F');
    doc.text('Sensor', margin + 2, y + 4.2);
    doc.text('Depth', margin + 32, y + 4.2);
    doc.text('L', margin + 48, y + 4.2);
    doc.text('Node / Ch', margin + 62, y + 4.2);
    doc.text('Cum dA', margin + 108, y + 4.2);
    doc.text('Cum dB', margin + 132, y + 4.2);
    doc.text('Resultant', margin + 156, y + 4.2);
    y += 6.2;

    doc.setTextColor(15, 23, 42);
    for (const pt of ipiRes.points) {
      ensureSpace(6);
      doc.rect(margin, y, pageW - margin * 2, 5.8, 'S');
      doc.text(asciiSafe(pt.sensor.label).slice(0, 15), margin + 2, y + 4);
      doc.text(`${pt.sensor.depthM.toFixed(1)}${project.unit}`, margin + 32, y + 4);
      doc.text(`${pt.sensor.gaugeLengthM.toFixed(1)}`, margin + 48, y + 4);
      doc.text(
        asciiSafe(`${pt.sensor.nodeSerialNumber || '-'} / ${pt.sensor.nodeChannelNumber || '-'}`).slice(0, 22),
        margin + 62,
        y + 4
      );
      doc.text(`${pt.cumDeltaAMm.toFixed(2)} mm`, margin + 108, y + 4);
      doc.text(`${pt.cumDeltaBMm.toFixed(2)} mm`, margin + 132, y + 4);
      doc.text(`${pt.resultantMm.toFixed(2)} mm`, margin + 156, y + 4);
      y += 5.8;
    }
  }

  // Section 4: Site Photos
  if (inst.photos.length > 0) {
    doc.addPage();
    y = 18;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('4. Installation Site Photographs', margin, y);
    y += 7;
    const photoW = (pageW - margin * 2 - 6) / 2;
    const photoH = 58;
    inst.photos.forEach((ph, idx) => {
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
        // Skip invalid photo data URL
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        asciiSafe(ph.caption || `Photo ${idx + 1}`).slice(0, 48),
        px,
        y + photoH + 4
      );
    });
  }

  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const safeName = borehole.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}_Inclinometer_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
    'application/pdf',
    { category: 'inclinometer_report', projectId: project.id, projectName: project.name, boreholeName: borehole.name }
  );
}

export async function exportInclinometerReportDocx(
  project: Project,
  borehole: InclinometerBorehole
): Promise<ExportResult> {
  const inst = borehole.installation;
  const bearings = getGrooveBearings(inst.grooveAzimuthADeg);
  const grout = computeGroutSummary(inst, project.unit);
  const sortedSurveys = sortManualSurveysChronologically(borehole.manualSurveys);
  const baseline =
    sortedSurveys.find((s) => s.id === borehole.baselineSurveyId) ??
    sortedSurveys[0] ??
    null;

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
      text: `Inclinometer Record & Monitoring Report — ${borehole.name}`,
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.LEFT,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Project: ${project.name}${project.client ? ` | Client: ${project.client}` : ''} | Date: ${new Date().toLocaleDateString('en-GB')}`,
          size: 20,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({ text: '' }),
    new Paragraph({
      text: '1. Installation Specification & Grout Record',
      heading: HeadingLevel.HEADING_2,
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        makeRow(['Parameter', 'Value', 'Parameter', 'Value'], true),
        makeRow([
          'Borehole Depth',
          `${inst.boreholeDepth?.toFixed(2) ?? '-'} ${project.unit}`,
          'Casing Base',
          `${inst.casingBottomDepth?.toFixed(2) ?? '-'} ${project.unit}`,
        ]),
        makeRow([
          'Casing OD / Material',
          `${inst.casingOuterDiameterMm} mm ${inst.casingMaterial}`,
          'Coupling Type',
          INCLINOMETER_COUPLING_LABELS[inst.couplingType],
        ]),
        makeRow([
          'A+ Groove Azimuth',
          `${bearings.aPlus.toFixed(0)}° (${formatCompassCardinal(bearings.aPlus)})`,
          'B+ Groove Azimuth',
          `${bearings.bPlus.toFixed(0)}° (${formatCompassCardinal(bearings.bPlus)})`,
        ]),
        makeRow([
          'Theoretical Grout Vol',
          `${grout.designVolumeL.toFixed(1)} L (${grout.estimatedMixesCeil} mixes)`,
          'Actual Grout Pumped',
          `${grout.totalGroutPumpedL.toFixed(1)} L (${grout.totalMixesDone} mixes)`,
        ]),
      ],
    }),
    new Paragraph({ text: '' }),
  ];

  // Section 1B: Casings & Materials Used (DOCX)
  const casingBottomVal = inst.casingBottomDepth ?? inst.boreholeDepth ?? 0;
  const tocVal = Math.max(0, inst.tocAboveGl ?? 0);
  const totalInstalledCasingLen = Math.max(0, casingBottomVal + tocVal);
  const secLen = Math.max(0.5, inst.sectionLength || 3.0);
  const designCasingSections =
    totalInstalledCasingLen > 0
      ? Math.ceil(totalInstalledCasingLen / secLen)
      : 0;
  const couplingsCount = Math.max(0, designCasingSections - 1);
  const groutMix = inst.groutMix;
  const cemBagKg = groutMix?.cementBagWeightKg ?? 25;
  const bentBagKg = groutMix?.bentoniteBagWeightKg ?? 25;

  children.push(
    new Paragraph({
      text: '1B. Casings & Materials Used',
      heading: HeadingLevel.HEADING_2,
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        makeRow(['Casing & Hardware Item', 'Quantity / Specification'], true),
        makeRow([
          'Installed Casing Sections (Calculated)',
          `${designCasingSections} pcs × ${secLen.toFixed(1)} ${project.unit} (Total ${totalInstalledCasingLen.toFixed(2)} ${project.unit})`,
        ]),
        makeRow([
          'Casing Specification',
          `${inst.casingOuterDiameterMm} mm OD / ${inst.casingInnerDiameterMm ?? '-'} mm ID ${inst.casingMaterial} (${INCLINOMETER_COUPLING_LABELS[inst.couplingType]})`,
        ]),
        makeRow([
          'Couplings & End Caps',
          `${couplingsCount} couplings, 1 bottom end cap, 1 top lockable cap`,
        ]),
        ...(borehole.ipiConfig.enabled
          ? [
              makeRow([
                'IPI Automation Hardware',
                `${borehole.ipiConfig.sensors.length} IPI tilt sensors · Node ${borehole.ipiConfig.nodeSerialNumber || '-'} (${borehole.ipiConfig.nodeChannelNumber || '-'}) · Gateway ${borehole.ipiConfig.gatewaySerialNumber || '-'}`,
              ]),
            ]
          : []),
      ],
    }),
    new Paragraph({ text: '' })
  );

  if (grout.casingUsageTotals.length > 0) {
    children.push(
      new Paragraph({
        text: 'Site Diary Logged Casings Used',
        heading: HeadingLevel.HEADING_3,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeRow(
            ['Casing Dimension / Type', 'Sections Used', `Avg Sec Len (${project.unit})`, `Total Length (${project.unit})`],
            true
          ),
          ...grout.casingUsageTotals.map((c) => {
            const avgLen = c.totalSections > 0 ? c.totalLength / c.totalSections : 0;
            return makeRow([
              c.dimension,
              `${c.totalSections} pcs`,
              avgLen > 0 ? avgLen.toFixed(2) : '—',
              c.totalLength.toFixed(2),
            ]);
          }),
          makeRow(
            [
              'Total Logged Casings',
              `${grout.totalCasingSections} pcs`,
              '—',
              `${grout.totalCasingLength.toFixed(2)} ${project.unit}`,
            ],
            true
          ),
        ],
      }),
      new Paragraph({ text: '' })
    );
  }

  children.push(
    new Paragraph({
      text: 'Grout & Backfill Materials (Design Estimate vs Actual Pumped)',
      heading: HeadingLevel.HEADING_3,
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        makeRow(['Material / Quantity', 'Design Estimate', 'Actual Used / Pumped'], true),
        makeRow([
          'Mix Ratio (W : C : B)',
          `${(groutMix?.waterRatio ?? 2.5).toFixed(1)} : ${groutMix?.cementRatio ?? 1} : ${(groutMix?.bentoniteRatio ?? 0.3).toFixed(2)}`,
          `BH Dia: ${groutMix?.boreholeDiameterMm ?? 110} mm`,
        ]),
        makeRow([
          'Grout Volume',
          `${grout.designVolumeL.toFixed(1)} L`,
          grout.totalGroutPumpedL > 0 ? `${grout.totalGroutPumpedL.toFixed(1)} L` : 'Not logged in diary',
        ]),
        makeRow([
          'Grout Batches / Mixes',
          `${grout.estimatedMixesCeil} mixes (${grout.estimatedMixesExact.toFixed(2)} exact)`,
          grout.totalMixesDone > 0 ? `${grout.totalMixesDone} mixes` : '0 mixes logged',
        ]),
        makeRow([
          `Cement (${cemBagKg} kg/bag)`,
          `${grout.estimatedCementKg.toFixed(1)} kg (${grout.estimatedCementBagsCeil} bags)`,
          grout.totalMixesDone > 0
            ? `${grout.totalCementKg.toFixed(1)} kg (${grout.totalCementBagsExact.toFixed(1)} exact / ${grout.totalCementBagsCeil} bags)`
            : 'Not logged',
        ]),
        makeRow([
          `Bentonite (${bentBagKg} kg/bag)`,
          `${grout.estimatedBentoniteKg.toFixed(1)} kg (${grout.estimatedBentoniteBagsCeil} bags)`,
          grout.totalMixesDone > 0
            ? `${grout.totalBentoniteKg.toFixed(1)} kg (${grout.totalBentoniteBagsExact.toFixed(1)} exact / ${grout.totalBentoniteBagsCeil} bags)`
            : 'Not logged',
        ]),
        makeRow([
          'Mixing Water',
          `${grout.estimatedWaterL.toFixed(1)} L`,
          grout.totalMixesDone > 0 ? `${grout.totalWaterL.toFixed(1)} L` : 'Not logged',
        ]),
      ],
    }),
    new Paragraph({ text: '' })
  );

  const visibleSurveys = sortedSurveys.filter(isManualSurveyVisible);
  const hiddenCount = sortedSurveys.length - visibleSurveys.length;
  const customAlerts = getEffectiveInclinometerAlerts(borehole);
  const enabledAlerts = getEnabledInclinometerAlerts(customAlerts);

  if (sortedSurveys.length > 0) {
    children.push(
      new Paragraph({
        text: '2. Manual Probe Survey Summary',
        heading: HeadingLevel.HEADING_2,
      }),
      ...(enabledAlerts.length > 0 || hiddenCount > 0
        ? [
            new Paragraph({
              children: [
                new TextRun({
                  text: [
                    enabledAlerts.length > 0
                      ? `Alerts: ${enabledAlerts.map((a) => `${a.label} (${a.thresholdMm} mm)`).join(' | ')}`
                      : '',
                    hiddenCount > 0
                      ? `Showing ${visibleSurveys.length} of ${sortedSurveys.length} sets (${hiddenCount} turned off)`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' — '),
                  size: 18,
                  color: '475569',
                }),
              ],
            }),
          ]
        : []),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeRow(
            ['Survey', 'Timestamp', 'Max |ΔA| (mm)', 'Max |ΔB| (mm)', 'Max Resultant (mm)', 'Status', 'QA Flags'],
            true
          ),
          ...visibleSurveys.map((s) => {
            const p = computeSingleSurveyProfile(
              s,
              baseline && s.id !== baseline.id ? baseline : null,
              inst.grooveAzimuthADeg
            );
            const breached = evaluateInclinometerAlert(
              p.maxResultantDeltaMm,
              customAlerts
            );
            return makeRow([
              s.label,
              formatDateTimeShort(s.timestamp),
              p.maxAbsCumDeltaAMm.toFixed(2),
              p.maxAbsCumDeltaBMm.toFixed(2),
              p.maxResultantDeltaMm.toFixed(2),
              breached ? breached.label : baseline && s.id === baseline.id ? 'Base' : 'Normal',
              String(p.flaggedChecksumCount),
            ]);
          }),
        ],
      }),
      new Paragraph({ text: '' })
    );
  }

  if (borehole.ipiConfig.enabled && borehole.ipiConfig.sensors.length > 0) {
    const latestEp =
      borehole.ipiConfig.epochs[borehole.ipiConfig.epochs.length - 1] ?? null;
    const ipi = computeIpiProfile(borehole.ipiConfig, latestEp);
    const ipiCfg = borehole.ipiConfig;
    children.push(
      new Paragraph({
        text: '3. In-Place Inclinometer (IPI) Automation String',
        heading: HeadingLevel.HEADING_2,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeRow(['Node & Telemetry Parameter', 'Value', 'Parameter', 'Value'], true),
          makeRow([
            'Node Serial Number',
            ipiCfg.nodeSerialNumber || '-',
            'Channel Number',
            ipiCfg.nodeChannelNumber || '-',
          ]),
          makeRow([
            'Node Model / Type',
            ipiCfg.nodeModel || '-',
            'Protocol',
            ipiCfg.busProtocol || '-',
          ]),
          makeRow([
            'Gateway Serial Number',
            ipiCfg.gatewaySerialNumber || '-',
            'Logger Serial Number',
            ipiCfg.loggerSerialNumber || '-',
          ]),
          makeRow([
            'Node Location / Enclosure',
            ipiCfg.nodeLocation || '-',
            'Power / Battery Supply',
            ipiCfg.nodePowerType || '-',
          ]),
          makeRow([
            'Sampling Interval',
            ipiCfg.samplingIntervalMin ? `${ipiCfg.samplingIntervalMin} min` : '-',
            'Antenna / Signal',
            ipiCfg.nodeAntennaSignal || '-',
          ]),
          makeRow([
            'Suspension Depth',
            ipiCfg.suspensionDepthM !== null && ipiCfg.suspensionDepthM !== undefined
              ? `${ipiCfg.suspensionDepthM} ${project.unit}`
              : '-',
            'Node Installed Date',
            ipiCfg.nodeInstalledDate ? formatDateTimeShort(ipiCfg.nodeInstalledDate) : '-',
          ]),
        ],
      }),
      ...(ipiCfg.nodeNotes
        ? [
            new Paragraph({
              children: [
                new TextRun({ text: 'Node Notes: ', bold: true, size: 18 }),
                new TextRun({ text: ipiCfg.nodeNotes, size: 18 }),
              ],
            }),
          ]
        : []),
      new Paragraph({ text: '' }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeRow(
            ['Sensor', 'Serial', 'Depth', 'Gauge L', 'Node Serial', 'Channel', 'Cum ΔA (mm)', 'Cum ΔB (mm)', 'Resultant (mm)'],
            true
          ),
          ...ipi.points.map((pt) =>
            makeRow([
              pt.sensor.label,
              pt.sensor.sensorSerialNumber || '-',
              `${pt.sensor.depthM.toFixed(1)} ${project.unit}`,
              `${pt.sensor.gaugeLengthM.toFixed(1)} ${project.unit}`,
              pt.sensor.nodeSerialNumber || '-',
              pt.sensor.nodeChannelNumber || '-',
              pt.cumDeltaAMm.toFixed(2),
              pt.cumDeltaBMm.toFixed(2),
              pt.resultantMm.toFixed(2),
            ])
          ),
        ],
      })
    );
  }

  const wordDoc = new Document({
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(wordDoc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const safeName = borehole.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}_Inclinometer_Report_${new Date().toISOString().slice(0, 10)}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { category: 'inclinometer_report', projectId: project.id, projectName: project.name, boreholeName: borehole.name }
  );
}
