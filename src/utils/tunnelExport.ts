import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  Project,
  TunnelMonitoringProjectData,
} from '../types/extensometer';
import { formatDateTimeShort } from './calculations';
import { ExportResult, saveOrShareFile } from './fileExport';
import { computeTunnelMonitoringState } from './tunnelUtils';

const DEFAULT_LOGO_PATH = '/assets/aistudio/image_59022db4.png';

async function resolveTunnelLogoAsset(
  data: TunnelMonitoringProjectData
): Promise<{ dataUrl: string; base64: string; width: number; height: number } | null> {
  const custom = data.customLogoDataUrl?.trim();
  const src = custom
    ? custom
    : data.useCustomLogo !== false
    ? DEFAULT_LOGO_PATH
    : '';
  if (!src || typeof document === 'undefined') return null;
  try {
    let url = src;
    let revoke = false;
    if (!src.startsWith('data:')) {
      const res = await fetch(src);
      if (!res.ok) return null;
      const blob = await res.blob();
      url = URL.createObjectURL(blob);
      revoke = true;
    }
    try {
      return await new Promise((resolve) => {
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
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/png');
          resolve({
            dataUrl,
            base64: dataUrl.split(',')[1] || '',
            width: canvas.width,
            height: canvas.height,
          });
        };
        img.onerror = () => resolve(null);
        img.src = url;
      });
    } finally {
      if (revoke) URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export async function exportTunnelMonitoringToExcel(
  project: Project,
  data: TunnelMonitoringProjectData,
  selectedEpochId: string
): Promise<ExportResult> {
  const computed = computeTunnelMonitoringState(data, selectedEpochId);
  const logo = await resolveTunnelLogoAsset(data);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Geotechnical Installation Tool';

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  // Sheet 1: Convergence & Cant Summary
  const wsConv = wb.addWorksheet('Convergence & Cant');
  wsConv.views = [{ state: 'frozen', ySplit: 4 }];
  wsConv.mergeCells('A1:G1');
  wsConv.getCell('A1').value = `${project.name} — Tunnel Convergence & Cant Summary`;
  wsConv.getCell('A1').font = { name: 'Segoe UI', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  wsConv.getCell('A2').value = `Baseline: ${
    computed.baselineEpoch
      ? computed.baselineEpoch.label || formatDateTimeShort(computed.baselineEpoch.timestamp)
      : 'Initial'
  }   |   Current Epoch: ${
    computed.selectedEpoch
      ? computed.selectedEpoch.label || formatDateTimeShort(computed.selectedEpoch.timestamp)
      : '—'
  }`;
  wsConv.getCell('A2').font = { name: 'Segoe UI', size: 10, color: { argb: 'FF475569' } };
  wsConv.getRow(1).height = 28;

  if (logo?.base64) {
    const imgId = wb.addImage({ base64: logo.base64, extension: 'png' });
    const aspect = logo.width / Math.max(1, logo.height);
    wsConv.addImage(imgId, {
      tl: { col: 5.3, row: 0.15 },
      ext: { width: Math.min(130, Math.round(44 * aspect)), height: 44 },
    });
  }

  const convHeaders = [
    'Tunnel Header',
    'Section Code',
    'Profile Type',
    'Chord / Cant ID',
    'From → To',
    'Mode',
    'Convergence Δ (mm)',
    'Status',
  ];
  const hdrRow = wsConv.getRow(4);
  hdrRow.values = convHeaders;
  hdrRow.eachCell((cell) => {
    cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  });

  let rIdx = 5;
  for (const ss of computed.sectionStates) {
    const tHeader = ss.tunnel?.headerTitle || ss.tunnel?.name || 'Tunnel';
    for (const c of ss.chordDeltas) {
      const row = wsConv.getRow(rIdx++);
      row.values = [
        tHeader,
        ss.section.sectionCode,
        ss.section.profileType,
        c.chord.label,
        `${c.fromPointId} → ${c.toPointId}`,
        c.chord.mode,
        c.deltaMm ?? '—',
        c.alert.label,
      ];
      row.eachCell((cell) => {
        cell.border = thinBorder;
        cell.font = { name: 'Segoe UI', size: 10 };
      });
    }
  }
  wsConv.columns = [
    { width: 28 },
    { width: 14 },
    { width: 15 },
    { width: 22 },
    { width: 24 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
  ];

  // Sheet 2: Instruments & Displacements
  const wsInst = wb.addWorksheet('Prisms & Tiltmeters');
  wsInst.views = [{ state: 'frozen', ySplit: 2 }];
  const instHeaders = [
    'Point ID',
    'Type',
    'Tunnel Header',
    'Section',
    'ΔX (mm)',
    'ΔY (mm)',
    'ΔZ (mm)',
    '3D Disp (mm)',
    'ΔTilt A (mm/m)',
    'ΔTilt B (mm/m)',
    'Alert Status',
    'Notes',
  ];
  const iHdr = wsInst.getRow(2);
  iHdr.values = instHeaders;
  iHdr.eachCell((cell) => {
    cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0369A1' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  });

  let ir = 3;
  for (const inst of data.instruments) {
    const st = computed.instrumentStatusById.get(inst.id);
    const tube = data.tunnels.find((t) => t.id === inst.tunnelId);
    const sec = data.sections.find((s) => s.id === inst.sectionId);
    const row = wsInst.getRow(ir++);
    row.values = [
      inst.pointId,
      inst.instrumentType,
      tube?.headerTitle || tube?.name || '—',
      sec?.sectionCode || '—',
      st?.dxMm ?? '—',
      st?.dyMm ?? '—',
      st?.dzMm ?? '—',
      st?.disp3dMm ?? st?.tiltEquivMm ?? '—',
      st?.dTiltAMmPerM ?? '—',
      st?.dTiltBMmPerM ?? '—',
      st?.alert.label ?? 'Nominal',
      st?.missingNote || inst.notes || '',
    ];
    row.eachCell((cell) => {
      cell.border = thinBorder;
      cell.font = { name: 'Segoe UI', size: 10 };
    });
  }
  wsInst.columns = [
    { width: 16 },
    { width: 12 },
    { width: 26 },
    { width: 14 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 13 },
    { width: 14 },
    { width: 14 },
    { width: 18 },
    { width: 22 },
  ];

  const buf = await wb.xlsx.writeBuffer();
  const safeName = project.name.replace(/[^a-z0-9-_]+/gi, '_');
  return saveOrShareFile(
    new Uint8Array(buf as ArrayBuffer),
    `${safeName}_Tunnel_Monitoring.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    { category: 'excel', projectId: project.id, projectName: project.name }
  );
}

export async function exportTunnelMonitoringPdfReport(params: {
  project: Project;
  data: TunnelMonitoringProjectData;
  selectedEpochId: string;
  view3dPng: string | null;
  sectionSketchPngs: Array<{
    sectionCode: string;
    tunnelHeader: string;
    chainageLabel: string;
    pngDataUrl: string;
  }>;
}): Promise<ExportResult> {
  const { project, data, selectedEpochId, view3dPng, sectionSketchPngs } = params;
  const computed = computeTunnelMonitoringState(data, selectedEpochId);
  const logo = await resolveTunnelLogoAsset(data);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 16;

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${project.name} — Tunnel Monitoring Report`, margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const epLabel = computed.selectedEpoch
    ? computed.selectedEpoch.label || formatDateTimeShort(computed.selectedEpoch.timestamp)
    : '—';
  const bLabel = computed.baselineEpoch
    ? computed.baselineEpoch.label || formatDateTimeShort(computed.baselineEpoch.timestamp)
    : 'Initial';
  doc.text(
    `Current Survey: ${epLabel}   |   Baseline: ${bLabel}   |   Sections: ${data.sections.length}`,
    margin,
    18
  );

  if (logo?.dataUrl) {
    const hMm = 14;
    const wMm = Math.min(34, hMm * (logo.width / Math.max(1, logo.height)));
    doc.addImage(logo.dataUrl, 'PNG', pageW - margin - wMm, 5, wMm, hMm);
  }

  y = 32;

  if (view3dPng) {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('1. 3D Tunnel Overview', margin, y);
    y += 4;
    const imgH = 82;
    doc.addImage(view3dPng, 'PNG', margin, y, contentW, imgH);
    y += imgH + 8;
  }

  // Convergence table
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Section Convergence & Track Cant Summary', margin, y);
  y += 5;

  const colW = [42, 24, 42, 24, 24, 26];
  const headers = ['Tunnel', 'Section', 'Chord / Cant', 'Δ (mm)', 'Mode', 'Alert'];
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentW, 6.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8);
  let cx = margin + 2;
  headers.forEach((h, i) => {
    doc.text(h, cx, y + 4.3);
    cx += colW[i];
  });
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  for (const ss of computed.sectionStates) {
    const tName = ss.tunnel?.headerTitle || ss.tunnel?.name || 'Tunnel';
    for (const c of ss.chordDeltas) {
      if (y > 272) {
        doc.addPage();
        y = 16;
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 5.8, 'S');
      doc.setTextColor(15, 23, 42);
      const vals = [
        tName.slice(0, 24),
        ss.section.sectionCode,
        c.chord.label.slice(0, 24),
        c.deltaMm !== null ? c.deltaMm.toFixed(2) : '—',
        c.chord.mode,
        c.alert.label,
      ];
      let vx = margin + 2;
      vals.forEach((v, i) => {
        doc.text(v, vx, y + 4);
        vx += colW[i];
      });
      y += 5.8;
    }
  }

  // Embed cross-section sketches (2 per page or 1 large per page)
  for (const sk of sectionSketchPngs) {
    doc.addPage();
    doc.setTextColor(15, 41, 107);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`${sk.tunnelHeader} — ${sk.sectionCode} (${sk.chainageLabel})`, margin, 16);
    if (logo?.dataUrl) {
      const hMm = 12;
      const wMm = Math.min(30, hMm * (logo.width / Math.max(1, logo.height)));
      doc.addImage(logo.dataUrl, 'PNG', pageW - margin - wMm, 6, wMm, hMm);
    }
    const sketchH = contentW * 0.76;
    doc.addImage(sk.pngDataUrl, 'PNG', margin, 22, contentW, sketchH);
  }

  const bytes = new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
  const safeName = project.name.replace(/[^a-z0-9-_]+/gi, '_');
  return saveOrShareFile(
    bytes,
    `${safeName}_Tunnel_Report.pdf`,
    'application/pdf',
    { category: 'schematic', projectId: project.id, projectName: project.name }
  );
}
