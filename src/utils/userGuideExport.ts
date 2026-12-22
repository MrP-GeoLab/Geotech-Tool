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
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { APP_REVISION, APP_VERSION } from '../constants/version';
import { SECTION_GUIDES, SectionGuideSpec } from '../constants/sectionGuides';
import { ExportResult, saveOrShareFile } from './fileExport';

const APP_LOGO_PATH = '/assets/aistudio/Logo2_6e3aa37c.jpg';

interface ResolvedLogo {
  dataUrl: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

const GETTING_STARTED_TOPICS: Array<{
  title: string;
  body: string;
  bullets: string[];
}> = [
  {
    title: '1.1 Projects, Boreholes & Workspace Navigation',
    body: 'All field data is structured inside Projects. Open Menu & Projects from the top-left Menu button to create, rename, or switch projects, choose default measurement units (m or ft), and navigate between engineering modules.',
    bullets: [
      'Each Project stores its own Boreholes (MagEx, VWP, IPX), Tell-Tale Crack Meters, Manual Monitoring datasets (Levelling, 3D Surveys, Tunnel Monitoring), DCP to CBR tests, and Shift Reports.',
      'Use Menu & Projects -> Show / Hide Tabs to hide modules your team does not use on site for a cleaner sidebar.',
      'Every workspace section includes a Guide button in its header opening interactive help, formulas, and these downloadable manuals.',
    ],
  },
  {
    title: '1.2 Offline-First Operation (Android APK, PWA & Desktop)',
    body: 'Geotechnical Installation Tool is engineered to run 100% offline in tunnels, shafts, and remote sites without requiring an account or mobile signal.',
    bullets: [
      'Primary storage is local on-device storage (localStorage for workspace projects and IndexedDB for archived PDF/Word/Excel exports in Saved Reports).',
      'Optional Firebase Cloud Backup & Sync (under Backup & Sync) lets you sign in with Google when signal is available to back up projects or merge across devices.',
      'If Auto-backup is enabled while working offline, changes queue silently on-device and upload automatically once internet connectivity returns.',
      'Portable .json backups remain available anytime for offline file transfer between phones, tablets, and desktops.',
    ],
  },
  {
    title: '1.3 Exporting Reports, Drawings & Data',
    body: 'Every calculation and field module exports client-ready deliverables directly from the device without needing an internet server.',
    bullets: [
      'Supported export formats include PDF engineering reports, editable Word (.docx) documents, multi-sheet Excel (.xlsx) workbooks, high-resolution PNG schematics/graphs, and portable JSON backups.',
      'Before saving, the filename dialog lets you customize the output name; every export is automatically archived inside Saved Reports for offline viewing and re-sharing.',
      'On Android APK builds, files save natively to Downloads/Geotechnical Installation Tool and open the Android Share sheet; on Windows desktop, native Save dialogs appear with matching Excel/PDF/Word/CSV/PNG/JSON filters.',
      'Voice Notes and Photo Capture automatically request Android permissions; if ever denied, use the in-app Open Android App Permissions shortcut to re-enable access.',
    ],
  },
];

async function resolveAppLogo(): Promise<ResolvedLogo | null> {
  if (typeof document === 'undefined') return null;
  try {
    const res = await fetch(APP_LOGO_PATH);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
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
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/png');
          const base64 = dataUrl.split(',')[1] || '';
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) {
            bytes[i] = bin.charCodeAt(i);
          }
          resolve({
            dataUrl,
            bytes,
            width: canvas.width,
            height: canvas.height,
          });
        };
        img.onerror = () => resolve(null);
        img.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

/**
 * Converts rich Unicode symbols to clean WinAnsi/ASCII equivalents for jsPDF built-in Helvetica/Courier fonts.
 */
function sanitizePdfText(input: string): string {
  return input
    .replace(/\u2014/g, ' - ')
    .replace(/\u2013/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2022/g, '-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u0394/g, 'Delta ')
    .replace(/\u221A/g, 'sqrt')
    .replace(/\u2248/g, '~=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2212/g, '-')
    .replace(/\u00B0/g, ' deg ')
    .replace(/\u00B2/g, '^2')
    .replace(/\u00B3/g, '^3')
    .replace(/\u00B9/g, '^1')
    .replace(/\u2070/g, '0')
    .replace(/\u2074/g, '4')
    .replace(/\u2075/g, '5')
    .replace(/\u2076/g, '6')
    .replace(/\u2077/g, '7')
    .replace(/\u2078/g, '8')
    .replace(/\u2079/g, '9')
    .replace(/\u2080/g, '0')
    .replace(/\u2081/g, '1')
    .replace(/\u2082/g, '2')
    .replace(/\u2083/g, '3')
    .replace(/\u2084/g, '4')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\n\r\t]/g, '');
}

function getFormattedManualDate(): string {
  return new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getDateTag(): string {
  return new Date().toISOString().slice(0, 10);
}

// ============================================================================
// PDF USER GUIDE GENERATOR (jsPDF)
// ============================================================================

export async function exportUserGuideToPdf(
  focusedTopicId?: SectionGuideSpec['id']
): Promise<ExportResult> {
  const logo = await resolveAppLogo();
  const guidesToExport = focusedTopicId
    ? SECTION_GUIDES.filter((g) => g.id === focusedTopicId)
    : SECTION_GUIDES;
  const isFullManual = !focusedTopicId;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth(); // 210
  const pageH = pdf.internal.pageSize.getHeight(); // 297
  const marginX = 16;
  const contentW = pageW - marginX * 2; // 178
  const topY = 20;
  const bottomLimit = pageH - 18;
  let y = topY;

  const manualDate = getFormattedManualDate();

  const drawPageChrome = (pageNum: number, totalPages: number) => {
    pdf.setPage(pageNum);
    if (pageNum === 1 && isFullManual) {
      // Cover page has dedicated footer
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.3);
      pdf.line(marginX, pageH - 14, pageW - marginX, pageH - 14);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        sanitizePdfText(
          `Geotechnical Installation Tool v${APP_VERSION} (Rev ${APP_REVISION}) | Complete User Guide`
        ),
        marginX,
        pageH - 9.5
      );
      pdf.text(`Page ${pageNum} of ${totalPages}`, pageW - marginX, pageH - 9.5, {
        align: 'right',
      });
      return;
    }

    // Running Header
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, 13, pageW - marginX, 13);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text('GEOTECHNICAL INSTALLATION TOOL - USER GUIDE', marginX, 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 116, 139);
    pdf.text(`v${APP_VERSION} (Rev ${APP_REVISION})`, pageW - marginX, 10, {
      align: 'right',
    });

    // Running Footer
    pdf.setDrawColor(226, 232, 240);
    pdf.line(marginX, pageH - 13, pageW - marginX, pageH - 13);
    pdf.setFontSize(8);
    pdf.text(`Generated ${manualDate}`, marginX, pageH - 8.5);
    pdf.text(`Page ${pageNum} of ${totalPages}`, pageW - marginX, pageH - 8.5, {
      align: 'right',
    });
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      pdf.addPage();
      y = topY;
    }
  };

  const writeWrappedText = (
    rawText: string,
    x: number,
    maxW: number,
    fontSize: number,
    lineHeight: number,
    style: 'normal' | 'bold' | 'italic' = 'normal',
    color: [number, number, number] = [51, 65, 85],
    fontFamily: 'helvetica' | 'courier' = 'helvetica'
  ) => {
    pdf.setFont(fontFamily, style);
    pdf.setFontSize(fontSize);
    pdf.setTextColor(color[0], color[1], color[2]);
    const lines = pdf.splitTextToSize(sanitizePdfText(rawText), maxW) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      pdf.text(line, x, y);
      y += lineHeight;
    }
  };

  // ---- COVER PAGE (Full Manual) ----
  if (isFullManual) {
    // Top navy accent band
    pdf.setFillColor(15, 23, 42);
    pdf.rect(0, 0, pageW, 66, 'F');
    pdf.setFillColor(2, 132, 199);
    pdf.rect(0, 66, pageW, 3, 'F');

    if (logo) {
      const boxSize = 24;
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(marginX, 18, boxSize + 4, boxSize + 4, 3, 3, 'F');
      pdf.addImage(logo.dataUrl, 'PNG', marginX + 2, 20, boxSize, boxSize);
    }

    const titleX = logo ? marginX + 35 : marginX;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(22);
    pdf.setTextColor(255, 255, 255);
    pdf.text('Geotechnical Installation Tool', titleX, 29);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(13);
    pdf.setTextColor(186, 230, 253);
    pdf.text('Complete User Guide & Field Operations Manual', titleX, 38);

    pdf.setFontSize(9.5);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `Version ${APP_VERSION} (Revision ${APP_REVISION})  |  Updated ${manualDate}`,
      titleX,
      48
    );

    y = 84;
    writeWrappedText(
      'This manual explains how to configure projects, capture field data, run calculations, generate engineering deliverables, and manage offline & cloud backups across Web, Offline PWA, Windows Desktop, and Android APK installations.',
      marginX,
      contentW,
      10.5,
      5.5,
      'normal',
      [30, 41, 59]
    );

    y += 5;

    // Quick Capabilities Summary Box
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(marginX, y, contentW, 34, 2, 2, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Core Platform Highlights', marginX + 5, y + 7);

    const highlights = [
      '- 100% Offline-First Field Operation: All projects save locally first on Android, PWA, and Desktop.',
      '- Optional Firebase Cloud Sync: Sign in with Google when online to back up, auto-sync, or merge across devices.',
      '- Built-In Engineering Deliverables: Export PDF reports, Word (.docx), Excel (.xlsx), PNG drawings, and JSON backups.',
      '- Complete Field Suite: VWP, MagEx, IPX, Tell-Tale Crack Meters, Levelling, 3D Surveys, Tunnel Monitoring, DCP to CBR & Shift Reports.',
    ];
    let hy = y + 13.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.8);
    pdf.setTextColor(51, 65, 85);
    for (const h of highlights) {
      pdf.text(sanitizePdfText(h), marginX + 5, hy);
      hy += 5;
    }

    y += 42;

    // Contents Overview Table
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Workspace Modules Covered in This Manual', marginX, y);
    y += 5;

    // Table header
    const col1W = 14;
    const col2W = 54;
    const col3W = 42;
    const col4W = contentW - col1W - col2W - col3W;

    pdf.setFillColor(15, 23, 42);
    pdf.rect(marginX, y, contentW, 7.5, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(255, 255, 255);
    pdf.text('Ch.', marginX + 2.5, y + 5);
    pdf.text('Module / Section', marginX + col1W + 2, y + 5);
    pdf.text('Category', marginX + col1W + col2W + 2, y + 5);
    pdf.text('Primary Function', marginX + col1W + col2W + col3W + 2, y + 5);
    y += 7.5;

    const tocRows: Array<[string, string, string, string]> = [
      [
        'Ch. 1',
        'Getting Started & Offline Sync',
        'Workspace',
        'Projects, offline storage, cloud sync & exports',
      ],
      ...SECTION_GUIDES.map((g, idx): [string, string, string, string] => [
        `Ch. ${idx + 2}`,
        g.title,
        g.category,
        g.overview.split('.')[0] + '.',
      ]),
    ];

    for (let i = 0; i < tocRows.length; i += 1) {
      const [ch, title, cat, desc] = tocRows[i];
      const descLines = pdf.splitTextToSize(
        sanitizePdfText(desc),
        col4W - 4
      ) as string[];
      const rowH = Math.max(6.8, descLines.length * 3.8 + 2.5);
      ensureSpace(rowH + 1);

      if (i % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(marginX, y, contentW, rowH, 'F');
      }
      pdf.setDrawColor(226, 232, 240);
      pdf.setLineWidth(0.2);
      pdf.line(marginX, y + rowH, marginX + contentW, y + rowH);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(2, 132, 199);
      pdf.text(ch, marginX + 2.5, y + 4.5);

      pdf.setTextColor(15, 23, 42);
      pdf.text(sanitizePdfText(title), marginX + col1W + 2, y + 4.5);

      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(71, 85, 105);
      pdf.text(sanitizePdfText(cat), marginX + col1W + col2W + 2, y + 4.5);

      pdf.setFontSize(7.6);
      let dy = y + 4.3;
      for (const dl of descLines) {
        pdf.text(dl, marginX + col1W + col2W + col3W + 2, dy);
        dy += 3.6;
      }
      y += rowH;
    }

    // ---- CHAPTER 1: GETTING STARTED ----
    pdf.addPage();
    y = topY;

    pdf.setFillColor(2, 132, 199);
    pdf.rect(marginX, y, 4, 11, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Chapter 1: Getting Started & Offline Architecture', marginX + 7, y + 5.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text('Core Workspace Concepts  |  Offline Android/PWA Storage  |  Exports', marginX + 7, y + 10);
    y += 16;

    for (const topic of GETTING_STARTED_TOPICS) {
      ensureSpace(24);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(15, 23, 42);
      pdf.text(sanitizePdfText(topic.title), marginX, y);
      y += 5.5;

      writeWrappedText(topic.body, marginX, contentW, 9.5, 4.8, 'normal', [51, 65, 85]);
      y += 2;

      for (const bullet of topic.bullets) {
        writeWrappedText(`- ${bullet}`, marginX + 4, contentW - 4, 9.2, 4.6, 'normal', [30, 41, 59]);
        y += 1.2;
      }
      y += 4;
    }
  }

  // ---- MODULE CHAPTERS ----
  guidesToExport.forEach((guide, idx) => {
    if (isFullManual || idx > 0) {
      pdf.addPage();
      y = topY;
    }

    const chapterPrefix = isFullManual ? `Chapter ${idx + 2}: ` : '';

    // Chapter Header Banner
    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(marginX, y, contentW, 15, 2, 2, 'FD');
    pdf.setFillColor(2, 132, 199);
    pdf.rect(marginX, y, 3.5, 15, 'F');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(sanitizePdfText(`${chapterPrefix}${guide.title}`), marginX + 7, y + 6.5);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(
      sanitizePdfText(`Category: ${guide.category}  |  Tool Reference & Field Workflow`),
      marginX + 7,
      y + 12
    );
    y += 20;

    // Overview
    writeWrappedText(guide.overview, marginX, contentW, 9.8, 5, 'normal', [30, 41, 59]);
    y += 4;

    // Step-by-Step Workflow
    ensureSpace(14);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text('How the Tool Works (Step-by-Step)', marginX, y);
    y += 2;
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, y, pageW - marginX, y);
    y += 4.5;

    guide.workflow.forEach((step, sIdx) => {
      writeWrappedText(
        `${sIdx + 1}. ${step}`,
        marginX + 2,
        contentW - 2,
        9.3,
        4.6,
        'normal',
        [51, 65, 85]
      );
      y += 1.2;
    });
    y += 3.5;

    // Key Options & Controls Table
    if (guide.options.length > 0) {
      ensureSpace(18);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Options & Controls Explained', marginX, y);
      y += 4;

      const optColW = 54;
      const detColW = contentW - optColW;

      pdf.setFillColor(15, 23, 42);
      pdf.rect(marginX, y, contentW, 7, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(255, 255, 255);
      pdf.text('Option / Control', marginX + 2.5, y + 4.8);
      pdf.text('Description & Engineering Purpose', marginX + optColW + 2.5, y + 4.8);
      y += 7;

      guide.options.forEach((opt, oIdx) => {
        const nameLines = pdf.splitTextToSize(
          sanitizePdfText(opt.name),
          optColW - 5
        ) as string[];
        const detLines = pdf.splitTextToSize(
          sanitizePdfText(opt.details),
          detColW - 5
        ) as string[];
        const lineCount = Math.max(nameLines.length, detLines.length);
        const rowH = Math.max(7.5, lineCount * 4.2 + 3);

        ensureSpace(rowH + 1);
        if (oIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252);
          pdf.rect(marginX, y, contentW, rowH, 'F');
        }
        pdf.setDrawColor(226, 232, 240);
        pdf.setLineWidth(0.2);
        pdf.rect(marginX, y, contentW, rowH, 'S');
        pdf.line(marginX + optColW, y, marginX + optColW, y + rowH);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        let ny = y + 4.6;
        for (const nl of nameLines) {
          pdf.text(nl, marginX + 2.5, ny);
          ny += 4.2;
        }

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.5);
        pdf.setTextColor(51, 65, 85);
        let dy = y + 4.6;
        for (const dl of detLines) {
          pdf.text(dl, marginX + optColW + 2.5, dy);
          dy += 4.2;
        }
        y += rowH;
      });
      y += 5;
    }

    // Sub-Tabs / Views (when present)
    if (guide.subTopics && guide.subTopics.length > 0) {
      ensureSpace(16);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Sub-Tabs & Specialized Views', marginX, y);
      y += 2;
      pdf.setDrawColor(226, 232, 240);
      pdf.line(marginX, y, pageW - marginX, y);
      y += 4.5;

      for (const sub of guide.subTopics) {
        ensureSpace(18);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.8);
        pdf.setTextColor(2, 132, 199);
        pdf.text(sanitizePdfText(`View: ${sub.label}`), marginX, y);
        y += 4.5;

        writeWrappedText(sub.summary, marginX + 2, contentW - 2, 9, 4.4, 'normal', [51, 65, 85]);
        y += 1;

        sub.steps.forEach((step, stIdx) => {
          writeWrappedText(
            `${stIdx + 1}. ${step}`,
            marginX + 5,
            contentW - 5,
            8.7,
            4.2,
            'normal',
            [71, 85, 105]
          );
          y += 0.8;
        });

        for (const subOpt of sub.options) {
          writeWrappedText(
            `- ${subOpt.name}: ${subOpt.details}`,
            marginX + 5,
            contentW - 5,
            8.6,
            4.2,
            'normal',
            [51, 65, 85]
          );
          y += 0.8;
        }
        y += 3;
      }
    }

    // Formulas & Engineering Rules
    if (guide.formulasOrRules && guide.formulasOrRules.length > 0) {
      const wrappedFormulaLines: string[] = [];
      pdf.setFont('courier', 'normal');
      pdf.setFontSize(8.5);
      for (const f of guide.formulasOrRules) {
        const split = pdf.splitTextToSize(
          sanitizePdfText(f),
          contentW - 10
        ) as string[];
        wrappedFormulaLines.push(...split);
      }
      const boxH = wrappedFormulaLines.length * 4.5 + 10;
      ensureSpace(boxH + 4);

      pdf.setFillColor(15, 23, 42);
      pdf.roundedRect(marginX, y, contentW, boxH, 2, 2, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(125, 211, 252);
      pdf.text('Formulas & Engineering Rules', marginX + 4, y + 5.5);

      pdf.setFont('courier', 'normal');
      pdf.setFontSize(8.4);
      pdf.setTextColor(241, 245, 249);
      let fy = y + 10.5;
      for (const fl of wrappedFormulaLines) {
        pdf.text(fl, marginX + 4, fy);
        fy += 4.5;
      }
      y += boxH + 5;
    }

    // Practical Field Tips
    if (guide.tips.length > 0) {
      const wrappedTips: string[] = [];
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.8);
      for (const tip of guide.tips) {
        const split = pdf.splitTextToSize(
          sanitizePdfText(`- ${tip}`),
          contentW - 10
        ) as string[];
        wrappedTips.push(...split);
      }
      const tipBoxH = wrappedTips.length * 4.4 + 10;
      ensureSpace(tipBoxH + 4);

      pdf.setFillColor(255, 251, 235);
      pdf.setDrawColor(253, 230, 138);
      pdf.roundedRect(marginX, y, contentW, tipBoxH, 2, 2, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(146, 64, 14);
      pdf.text('Practical Field Tips', marginX + 4, y + 5.5);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.8);
      pdf.setTextColor(120, 53, 15);
      let ty = y + 10.5;
      for (const tl of wrappedTips) {
        pdf.text(tl, marginX + 4, ty);
        ty += 4.4;
      }
      y += tipBoxH + 5;
    }
  });

  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    drawPageChrome(p, totalPages);
  }

  const arrayBuffer = pdf.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  const suffix = focusedTopicId ? `_${focusedTopicId}` : '';
  const filename = `Geotechnical_Installation_Tool_User_Guide${suffix}_v${APP_VERSION}_${getDateTag()}.pdf`;

  return saveOrShareFile(bytes, filename, 'application/pdf', {
    category: 'other',
  });
}

// ============================================================================
// WORD (.DOCX) USER GUIDE GENERATOR (docx)
// ============================================================================

const BORDER_LIGHT = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'CBD5E1',
};

const CELL_BORDERS = {
  top: BORDER_LIGHT,
  bottom: BORDER_LIGHT,
  left: BORDER_LIGHT,
  right: BORDER_LIGHT,
};

function makeTableHeaderCell(text: string, widthPct: number): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
    verticalAlign: VerticalAlign.CENTER,
    borders: CELL_BORDERS,
    margins: { top: 100, bottom: 100, left: 120, right: 120 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold: true,
            size: 19,
            color: 'FFFFFF',
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function makeTableBodyCell(
  text: string,
  widthPct: number,
  options?: { bold?: boolean; shaded?: boolean; color?: string }
): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: options?.shaded
      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' }
      : undefined,
    verticalAlign: VerticalAlign.TOP,
    borders: CELL_BORDERS,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold: options?.bold ?? false,
            size: 18,
            color: options?.color ?? '334155',
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

export async function exportUserGuideToDocx(
  focusedTopicId?: SectionGuideSpec['id']
): Promise<ExportResult> {
  const logo = await resolveAppLogo();
  const guidesToExport = focusedTopicId
    ? SECTION_GUIDES.filter((g) => g.id === focusedTopicId)
    : SECTION_GUIDES;
  const isFullManual = !focusedTopicId;
  const manualDate = getFormattedManualDate();

  const children: Array<Paragraph | Table> = [];

  // ---- COVER / HEADER SECTION ----
  if (logo) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new ImageRun({
            data: logo.bytes,
            transformation: { width: 72, height: 72 },
            type: 'png',
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'Geotechnical Installation Tool',
          bold: true,
          size: 44,
          color: '0F172A',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: isFullManual
            ? 'Complete User Guide & Field Operations Manual'
            : `${guidesToExport[0]?.title || 'Section'} — User Guide & Options Reference`,
          bold: true,
          size: 28,
          color: '0284C7',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `Version ${APP_VERSION} (Revision ${APP_REVISION})  ·  Generated ${manualDate}  ·  Web, Offline PWA, Windows Desktop & Android APK`,
          size: 20,
          color: '64748B',
          font: 'Calibri',
        }),
      ],
    })
  );

  if (isFullManual) {
    children.push(
      new Paragraph({
        spacing: { after: 220 },
        children: [
          new TextRun({
            text: 'This field manual explains how to set up projects, record borehole installations and monitoring readings, run ground testing calculations, export client-ready reports, and keep your workspace safely backed up offline and in Firebase Cloud.',
            size: 21,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 120, after: 120 },
        children: [
          new TextRun({
            text: 'Workspace Modules Summary',
            bold: true,
            size: 26,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeTableHeaderCell('Chapter', 12),
              makeTableHeaderCell('Section / Module', 28),
              makeTableHeaderCell('Category', 22),
              makeTableHeaderCell('Primary Purpose', 38),
            ],
          }),
          new TableRow({
            children: [
              makeTableBodyCell('Ch. 1', 12, { bold: true, color: '0284C7' }),
              makeTableBodyCell('Getting Started & Offline Sync', 28, { bold: true, color: '0F172A' }),
              makeTableBodyCell('Workspace', 22),
              makeTableBodyCell('Projects, offline Android/PWA storage, Firebase sync & exports.', 38),
            ],
          }),
          ...SECTION_GUIDES.map(
            (g, i) =>
              new TableRow({
                children: [
                  makeTableBodyCell(`Ch. ${i + 2}`, 12, {
                    bold: true,
                    shaded: i % 2 === 0,
                    color: '0284C7',
                  }),
                  makeTableBodyCell(g.title, 28, {
                    bold: true,
                    shaded: i % 2 === 0,
                    color: '0F172A',
                  }),
                  makeTableBodyCell(g.category, 22, { shaded: i % 2 === 0 }),
                  makeTableBodyCell(g.overview.split('.')[0] + '.', 38, {
                    shaded: i % 2 === 0,
                  }),
                ],
              })
          ),
        ],
      }),
      new Paragraph({ children: [new PageBreak()] })
    );

    // ---- CHAPTER 1: GETTING STARTED ----
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 80, after: 160 },
        children: [
          new TextRun({
            text: 'Chapter 1: Getting Started & Offline Architecture',
            bold: true,
            size: 32,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      })
    );

    for (const topic of GETTING_STARTED_TOPICS) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: topic.title,
              bold: true,
              size: 24,
              color: '0284C7',
              font: 'Calibri',
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text: topic.body,
              size: 20,
              color: '334155',
              font: 'Calibri',
            }),
          ],
        })
      );

      for (const bullet of topic.bullets) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 70 },
            children: [
              new TextRun({
                text: bullet,
                size: 20,
                color: '1E293B',
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }
  }

  // ---- MODULE CHAPTERS ----
  guidesToExport.forEach((guide, idx) => {
    if (isFullManual || idx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const chapterPrefix = isFullManual ? `Chapter ${idx + 2}: ` : '';

    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 60, after: 60 },
        children: [
          new TextRun({
            text: `${chapterPrefix}${guide.title}`,
            bold: true,
            size: 32,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 140 },
        children: [
          new TextRun({
            text: `Category: ${guide.category}`,
            italics: true,
            size: 19,
            color: '0284C7',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 180 },
        children: [
          new TextRun({
            text: guide.overview,
            size: 20,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 140, after: 80 },
        children: [
          new TextRun({
            text: 'How the Tool Works (Step-by-Step)',
            bold: true,
            size: 24,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      })
    );

    guide.workflow.forEach((step, sIdx) => {
      children.push(
        new Paragraph({
          spacing: { after: 75 },
          indent: { left: 260 },
          children: [
            new TextRun({
              text: `${sIdx + 1}. `,
              bold: true,
              size: 20,
              color: '0284C7',
              font: 'Calibri',
            }),
            new TextRun({
              text: step,
              size: 20,
              color: '334155',
              font: 'Calibri',
            }),
          ],
        })
      );
    });

    if (guide.options.length > 0) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 100 },
          children: [
            new TextRun({
              text: 'Options & Controls Explained',
              bold: true,
              size: 24,
              color: '0F172A',
              font: 'Calibri',
            }),
          ],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                makeTableHeaderCell('Option / Control', 32),
                makeTableHeaderCell('Description & Engineering Purpose', 68),
              ],
            }),
            ...guide.options.map(
              (opt, oIdx) =>
                new TableRow({
                  children: [
                    makeTableBodyCell(opt.name, 32, {
                      bold: true,
                      shaded: oIdx % 2 === 1,
                      color: '0F172A',
                    }),
                    makeTableBodyCell(opt.details, 68, {
                      shaded: oIdx % 2 === 1,
                    }),
                  ],
                })
            ),
          ],
        })
      );
    }

    if (guide.subTopics && guide.subTopics.length > 0) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 80 },
          children: [
            new TextRun({
              text: 'Sub-Tabs & Specialized Views',
              bold: true,
              size: 24,
              color: '0F172A',
              font: 'Calibri',
            }),
          ],
        })
      );

      for (const sub of guide.subTopics) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 60 },
            children: [
              new TextRun({
                text: sub.label,
                bold: true,
                size: 22,
                color: '0284C7',
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: sub.summary,
                size: 20,
                color: '334155',
                font: 'Calibri',
              }),
            ],
          })
        );

        sub.steps.forEach((step, stIdx) => {
          children.push(
            new Paragraph({
              spacing: { after: 55 },
              indent: { left: 320 },
              children: [
                new TextRun({
                  text: `${stIdx + 1}. `,
                  bold: true,
                  size: 19,
                  color: '0F172A',
                  font: 'Calibri',
                }),
                new TextRun({
                  text: step,
                  size: 19,
                  color: '475569',
                  font: 'Calibri',
                }),
              ],
            })
          );
        });

        for (const subOpt of sub.options) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 55 },
              children: [
                new TextRun({
                  text: `${subOpt.name}: `,
                  bold: true,
                  size: 19,
                  color: '0F172A',
                  font: 'Calibri',
                }),
                new TextRun({
                  text: subOpt.details,
                  size: 19,
                  color: '334155',
                  font: 'Calibri',
                }),
              ],
            })
          );
        }
      }
    }

    if (guide.formulasOrRules && guide.formulasOrRules.length > 0) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: 'Formulas & Engineering Rules',
              bold: true,
              size: 24,
              color: '0F172A',
              font: 'Calibri',
            }),
          ],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  shading: {
                    type: ShadingType.CLEAR,
                    color: 'auto',
                    fill: '0F172A',
                  },
                  borders: CELL_BORDERS,
                  margins: { top: 120, bottom: 120, left: 160, right: 160 },
                  children: guide.formulasOrRules.map(
                    (line) =>
                      new Paragraph({
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: line,
                            size: 19,
                            color: 'F1F5F9',
                            font: 'Consolas',
                          }),
                        ],
                      })
                  ),
                }),
              ],
            }),
          ],
        })
      );
    }

    if (guide.tips.length > 0) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: 'Practical Field Tips',
              bold: true,
              size: 24,
              color: '92400E',
              font: 'Calibri',
            }),
          ],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  shading: {
                    type: ShadingType.CLEAR,
                    color: 'auto',
                    fill: 'FFFBEB',
                  },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'FCD34D' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'FCD34D' },
                    left: { style: BorderStyle.SINGLE, size: 18, color: 'D97706' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'FCD34D' },
                  },
                  margins: { top: 110, bottom: 110, left: 150, right: 150 },
                  children: guide.tips.map(
                    (tip) =>
                      new Paragraph({
                        bullet: { level: 0 },
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: tip,
                            size: 19,
                            color: '78350F',
                            font: 'Calibri',
                          }),
                        ],
                      })
                  ),
                }),
              ],
            }),
          ],
        })
      );
    }
  });

  const doc = new Document({
    creator: 'Geotechnical Installation Tool',
    title: `Geotechnical Installation Tool User Guide v${APP_VERSION}`,
    description:
      'Complete field manual covering all geotechnical installation, monitoring, testing, reporting, and backup modules.',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              bottom: 1080,
              left: 1080,
              right: 1080,
            },
          },
        },
        headers: {
          default: new DocxHeader({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `Geotechnical Installation Tool  ·  User Guide v${APP_VERSION} (Rev ${APP_REVISION})`,
                    size: 17,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `Geotechnical Installation Tool User Guide  ·  Generated ${manualDate}  ·  Page `,
                    size: 17,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 17,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: ' of ',
                    size: 17,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 17,
                    color: '64748B',
                    font: 'Calibri',
                  }),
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
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const suffix = focusedTopicId ? `_${focusedTopicId}` : '';
  const filename = `Geotechnical_Installation_Tool_User_Guide${suffix}_v${APP_VERSION}_${getDateTag()}.docx`;

  return saveOrShareFile(
    bytes,
    filename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { category: 'other' }
  );
}
