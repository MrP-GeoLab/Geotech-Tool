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
import { ShiftReport, ShiftWorkType } from '../types/extensometer';
import { ExportResult, saveOrShareFile } from './fileExport';

function formatShiftDate(isoDate: string): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return isoDate;
}

const CELL_BORDER = {
  style: BorderStyle.SINGLE,
  size: 6,
  color: '475569',
} as const;

const TABLE_BORDERS = {
  top: CELL_BORDER,
  bottom: CELL_BORDER,
  left: CELL_BORDER,
  right: CELL_BORDER,
  insideHorizontal: CELL_BORDER,
  insideVertical: CELL_BORDER,
};

const CELL_MARGINS = {
  top: 70,
  bottom: 70,
  left: 110,
  right: 110,
};

function multilineParagraphs(
  text: string,
  options?: {
    bold?: boolean;
    italics?: boolean;
    size?: number;
    color?: string;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  }
): Paragraph[] {
  const lines = (text ?? '').split(/\r?\n/);
  if (lines.length === 0) {
    return [new Paragraph({ text: '', alignment: options?.alignment })];
  }
  return lines.map(
    (line) =>
      new Paragraph({
        alignment: options?.alignment,
        spacing: { before: 15, after: 15 },
        children: [
          new TextRun({
            text: line,
            bold: options?.bold,
            italics: options?.italics,
            size: options?.size ?? 18, // 9pt
            color: options?.color ?? '0F172A',
            font: 'Calibri',
          }),
        ],
      })
  );
}

function labelValueParagraph(
  label: string,
  value: string,
  size = 18
): Paragraph[] {
  const valLines = (value ?? '').split(/\r?\n/);
  const firstParagraph = new Paragraph({
    spacing: { before: 15, after: 15 },
    children: [
      new TextRun({
        text: `${label} `,
        bold: true,
        size,
        color: '0F172A',
        font: 'Calibri',
      }),
      new TextRun({
        text: valLines[0] ?? '',
        size,
        color: '0F172A',
        font: 'Calibri',
      }),
    ],
  });
  const extra = valLines.slice(1).map(
    (line) =>
      new Paragraph({
        spacing: { before: 15, after: 15 },
        children: [
          new TextRun({
            text: line,
            size,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      })
  );
  return [firstParagraph, ...extra];
}

async function fetchImageAsPngBytes(
  url: string
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const dims = await new Promise<{
        bytes: Uint8Array;
        width: number;
        height: number;
      } | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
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
          canvas.toBlob(async (pngBlob) => {
            if (!pngBlob) {
              resolve(null);
              return;
            }
            resolve({
              bytes: new Uint8Array(await pngBlob.arrayBuffer()),
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          }, 'image/png');
        };
        img.onerror = () => resolve(null);
        img.src = objUrl;
      });
      return dims;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

async function dataUrlToImageInfo(dataUrl: string): Promise<{
  bytes: Uint8Array;
  type: 'png' | 'jpg';
  width: number;
  height: number;
} | null> {
  try {
    const dims = await new Promise<{ width: number; height: number } | null>(
      (resolve) => {
        const img = new Image();
        img.onload = () =>
          resolve(
            img.naturalWidth > 0 && img.naturalHeight > 0
              ? { width: img.naturalWidth, height: img.naturalHeight }
              : null
          );
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      }
    );
    if (!dims) return null;

    const match = dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
    if (match && (match[1].toLowerCase() === 'png' || match[1].toLowerCase().startsWith('jp'))) {
      const binStr = atob(match[2]);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      return {
        bytes,
        type: match[1].toLowerCase() === 'png' ? 'png' : 'jpg',
        width: dims.width,
        height: dims.height,
      };
    }

    // Re-encode other formats to PNG
    const converted = await fetchImageAsPngBytes(dataUrl);
    if (!converted) return null;
    return {
      bytes: converted.bytes,
      type: 'png',
      width: converted.width,
      height: converted.height,
    };
  } catch {
    return null;
  }
}

function fitDimensions(
  natW: number,
  natH: number,
  maxW: number,
  maxH: number
): { width: number; height: number } {
  const scale = Math.min(maxW / Math.max(natW, 1), maxH / Math.max(natH, 1));
  return {
    width: Math.max(10, Math.round(natW * scale)),
    height: Math.max(10, Math.round(natH * scale)),
  };
}

export async function exportShiftReportDocx(
  report: ShiftReport,
  filename: string
): Promise<ExportResult> {
  try {
    const logo = await fetchImageAsPngBytes('/assets/aistudio/image_59022db4.png');

    // Usable A4 width with 0.5in margins = ~7.27in = ~10470 DXA (twips)
    const TOTAL_W = 10440;

    // 1. Top Title + Logo Header Table
    const logoSize = logo ? fitDimensions(logo.width, logo.height, 150, 42) : null;
    const headerTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 7100, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: 'Shift Report',
                      bold: true,
                      size: 26, // 13pt
                      color: '0F172A',
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: TOTAL_W - 7100, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children:
                    logo && logoSize
                      ? [
                          new ImageRun({
                            type: 'png',
                            data: logo.bytes,
                            transformation: logoSize,
                          }),
                        ]
                      : [
                          new TextRun({
                            text: 'UNEARTHED GEOTECHNICAL',
                            bold: true,
                            size: 20,
                            color: '0D9488',
                            font: 'Calibri',
                          }),
                        ],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    // 2. Job / Site / Times / Work Type / Operatives Table
    const LEFT_COL_W = 6300;
    const RIGHT_COL_W = TOTAL_W - LEFT_COL_W;

    const detailsTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: LEFT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph('Job Number:', report.jobNumber || ''),
            }),
            new TableCell({
              width: { size: RIGHT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph('Date:', formatShiftDate(report.date)),
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              width: { size: LEFT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...labelValueParagraph('Site Name:', report.siteName || ''),
                ...labelValueParagraph(
                  'Client and Contact:',
                  report.clientAndContact || ''
                ),
              ],
            }),
            new TableCell({
              width: { size: RIGHT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs('Site Supervisor Names:', { bold: true }),
                ...multilineParagraphs(report.siteSupervisorNames || ''),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              width: { size: LEFT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph(
                'Site Conditions:',
                report.siteConditions || ''
              ),
            }),
            new TableCell({
              width: { size: RIGHT_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph('Weather:', report.weather || ''),
            }),
          ],
        }),
      ],
    });

    const TIME_COLS = [1320, 2300, 1320, 2400, 1340, TOTAL_W - 8680];
    const makeTimeRow = (
      l1: string,
      v1: string,
      l2: string,
      v2: string,
      tot: string
    ) =>
      new TableRow({
        children: [
          { txt: l1, bold: true },
          { txt: v1, bold: false },
          { txt: l2, bold: true },
          { txt: v2, bold: false },
          { txt: 'Total Hours', bold: true },
          { txt: tot, bold: false },
        ].map(
          (cell, idx) =>
            new TableCell({
              width: { size: TIME_COLS[idx], type: WidthType.DXA },
              margins: CELL_MARGINS,
              verticalAlign: VerticalAlign.CENTER,
              children: multilineParagraphs(cell.txt || '', { bold: cell.bold }),
            })
        ),
      });

    const timesTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        makeTimeRow(
          'Shift Start',
          report.shiftStartTime,
          'Shift End',
          report.shiftEndTime,
          report.shiftTotalHours
        ),
        makeTimeRow(
          'Work Start',
          report.workStartTime,
          'Work End',
          report.workEndTime,
          report.workTotalHours
        ),
      ],
    });

    // Work Type (X) Grid
    const WT_LBL_W = 1320;
    const WT_CELL_W = Math.floor((TOTAL_W - WT_LBL_W) / 4);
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

    const workTypeTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        ...workTypeGrid.map(
          (rowItems, rIdx) =>
            new TableRow({
              children: [
                ...(rIdx === 0
                  ? [
                      new TableCell({
                        rowSpan: 2,
                        width: { size: WT_LBL_W, type: WidthType.DXA },
                        verticalAlign: VerticalAlign.CENTER,
                        margins: CELL_MARGINS,
                        children: [
                          ...multilineParagraphs('Work Type\n(X)', { bold: true }),
                        ],
                      }),
                    ]
                  : []),
                ...rowItems.map(
                  (item, cIdx) =>
                    new TableCell({
                      width: {
                        size:
                          cIdx === 3
                            ? TOTAL_W - WT_LBL_W - WT_CELL_W * 3
                            : WT_CELL_W,
                        type: WidthType.DXA,
                      },
                      verticalAlign: VerticalAlign.CENTER,
                      margins: CELL_MARGINS,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.CENTER,
                          spacing: { before: 15, after: 15 },
                          children: [
                            new TextRun({
                              text: item.label,
                              bold: true,
                              size: 16,
                              color: '0F172A',
                              font: 'Calibri',
                            }),
                          ],
                        }),
                        new Paragraph({
                          alignment: AlignmentType.CENTER,
                          spacing: { before: 15, after: 15 },
                          children: [
                            new TextRun({
                              text: selectedSet.has(item.id) ? 'X' : '—',
                              bold: selectedSet.has(item.id),
                              size: 18,
                              color: selectedSet.has(item.id) ? '0F172A' : '94A3B8',
                              font: 'Calibri',
                            }),
                          ],
                        }),
                      ],
                    })
                ),
              ],
            })
        ),
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 5,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph(
                'Operative Names:',
                report.operativeNames || ''
              ),
            }),
          ],
        }),
      ],
    });

    // 3. Tasks Table
    const tasksList = [...report.tasks];
    while (tasksList.length < 3) {
      tasksList.push({
        id: `blank-${tasksList.length}`,
        from: '',
        to: '',
        description: '',
      });
    }
    const TASK_COLS = [1100, 1100, TOTAL_W - 2200];

    const tasksTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 3,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
              children: multilineParagraphs('Tasks:', { bold: true }),
            }),
          ],
        }),
        new TableRow({
          tableHeader: true,
          children: ['From', 'To', 'Description'].map(
            (hdr, idx) =>
              new TableCell({
                width: { size: TASK_COLS[idx], type: WidthType.DXA },
                margins: CELL_MARGINS,
                shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
                children: multilineParagraphs(hdr, {
                  bold: true,
                  alignment: AlignmentType.CENTER,
                }),
              })
          ),
        }),
        ...tasksList.map(
          (t) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: TASK_COLS[0], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(t.from || '', {
                    alignment: AlignmentType.CENTER,
                  }),
                }),
                new TableCell({
                  width: { size: TASK_COLS[1], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(t.to || '', {
                    alignment: AlignmentType.CENTER,
                  }),
                }),
                new TableCell({
                  width: { size: TASK_COLS[2], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(t.description || ''),
                }),
              ],
            })
        ),
      ],
    });

    // 4. Delays, Equipment & Instructions Table
    const delaysEquipTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 2,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs(
                  'Delays/Frustrated Access/Standing Time, etc.:',
                  { bold: true }
                ),
                ...multilineParagraphs(report.delaysStandingTime || 'No'),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              width: { size: 5200, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph(
                'Do you have all equipment for the next shift? *',
                report.allEquipmentForNextShift
                  ? report.allEquipmentForNextShift.toUpperCase()
                  : ''
              ),
            }),
            new TableCell({
              width: { size: TOTAL_W - 5200, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: labelValueParagraph(
                'If "No" what else do you need?',
                report.equipmentNeededNextShift || ''
              ),
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 2,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs('Equipment Used List:', { bold: true }),
                ...multilineParagraphs(report.equipmentUsedList || ''),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 2,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs('Instructions Received/Given:', { bold: true }),
                ...multilineParagraphs(report.instructionsReceivedGiven || ''),
              ],
            }),
          ],
        }),
      ],
    });

    // 5. Agency Staff Numbers Table
    const staffFields: Array<[string, string]> = [
      ['TS', report.agencyStaff.ts],
      ['TFL', report.agencyStaff.tfl],
      ['COSS', report.agencyStaff.coss],
      ['T002', report.agencyStaff.t002],
      ['Labour', report.agencyStaff.labour],
      ['PWT-EH', report.agencyStaff.pwtEh],
      ['Other', report.agencyStaff.other],
    ];
    const STAFF_COL_W = Math.floor(TOTAL_W / 14);
    const agencyTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 14,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
              children: multilineParagraphs('Agency Staff Numbers', { bold: true }),
            }),
          ],
        }),
        new TableRow({
          children: staffFields.flatMap(([lbl, val], idx) => [
            new TableCell({
              width: { size: STAFF_COL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: multilineParagraphs(lbl, { bold: true, size: 16 }),
            }),
            new TableCell({
              width: {
                size:
                  idx === staffFields.length - 1
                    ? TOTAL_W - STAFF_COL_W * 13
                    : STAFF_COL_W,
                type: WidthType.DXA,
              },
              margins: CELL_MARGINS,
              children: multilineParagraphs(val || '', {
                alignment: AlignmentType.CENTER,
                size: 16,
              }),
            }),
          ]),
        }),
      ],
    });

    // 6. Quantities installed during shift
    const pairCount = Math.max(2, Math.ceil(report.installedQuantities.length / 2));
    const Q_COLS = [3570, 1650, 3570, TOTAL_W - 8790];
    const quantitiesRows: TableRow[] = [
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 4,
            width: { size: TOTAL_W, type: WidthType.DXA },
            margins: CELL_MARGINS,
            shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
            children: multilineParagraphs(
              'Quantities installed during shift. Note completed Items only (list serial numbers above in "Tasks" or include on a separate sheet).',
              { bold: true, size: 16 }
            ),
          }),
        ],
      }),
      new TableRow({
        children: ['Item', 'Quantities', 'Item', 'Quantities'].map(
          (hdr, idx) =>
            new TableCell({
              width: { size: Q_COLS[idx], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
              children: multilineParagraphs(hdr, { bold: true, size: 16 }),
            })
        ),
      }),
    ];

    for (let r = 0; r < pairCount; r++) {
      const leftItem = report.installedQuantities[r * 2];
      const rightItem = report.installedQuantities[r * 2 + 1];
      quantitiesRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: Q_COLS[0], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: multilineParagraphs(leftItem?.item || '', { size: 16 }),
            }),
            new TableCell({
              width: { size: Q_COLS[1], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: multilineParagraphs(leftItem?.quantity || '', { size: 16 }),
            }),
            new TableCell({
              width: { size: Q_COLS[2], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: multilineParagraphs(rightItem?.item || '', { size: 16 }),
            }),
            new TableCell({
              width: { size: Q_COLS[3], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: multilineParagraphs(rightItem?.quantity || '', { size: 16 }),
            }),
          ],
        })
      );
    }

    const quantitiesTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: quantitiesRows,
    });

    // 7. SHEQ Check List & Sign-off
    const S_COLS = [620, 7360, 820, 820, TOTAL_W - 9620];
    const sheqRows: Array<{
      num: string;
      question: string;
      answer: ShiftReport['sheq']['q1Briefing'];
    }> = [
      {
        num: '1',
        question:
          'Have all personnel received a Pre-Shift Briefing and signed the register? *',
        answer: report.sheq.q1Briefing,
      },
      {
        num: '2',
        question:
          'Have the relevant work areas been left tidy and fit for purpose? *',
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

    const sheqTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: ['Item', 'SHEQ Check List', 'Yes', 'No', 'N/A'].map(
            (lbl, idx) =>
              new TableCell({
                width: { size: S_COLS[idx], type: WidthType.DXA },
                margins: CELL_MARGINS,
                shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
                children: multilineParagraphs(lbl, {
                  bold: true,
                  alignment: AlignmentType.CENTER,
                }),
              })
          ),
        }),
        ...sheqRows.map(
          (row) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: S_COLS[0], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(row.num, {
                    alignment: AlignmentType.CENTER,
                  }),
                }),
                new TableCell({
                  width: { size: S_COLS[1], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(row.question),
                }),
                new TableCell({
                  width: { size: S_COLS[2], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(row.answer === 'yes' ? '✓' : '', {
                    bold: true,
                    alignment: AlignmentType.CENTER,
                  }),
                }),
                new TableCell({
                  width: { size: S_COLS[3], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(row.answer === 'no' ? '✓' : '', {
                    bold: true,
                    alignment: AlignmentType.CENTER,
                  }),
                }),
                new TableCell({
                  width: { size: S_COLS[4], type: WidthType.DXA },
                  margins: CELL_MARGINS,
                  children: multilineParagraphs(row.answer === 'na' ? '✓' : '', {
                    bold: true,
                    alignment: AlignmentType.CENTER,
                  }),
                }),
              ],
            })
        ),
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 5,
              width: { size: TOTAL_W, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs(
                  'Details of any issues/observations/near miss identified above',
                  { bold: true }
                ),
                ...multilineParagraphs(report.sheq.details || ''),
              ],
            }),
          ],
        }),
      ],
    });

    // Sign-off row
    const sigImg = report.signatureImageDataUrl
      ? await dataUrlToImageInfo(report.signatureImageDataUrl)
      : null;
    const sigFit = sigImg ? fitDimensions(sigImg.width, sigImg.height, 140, 48) : null;

    const signChildren: Paragraph[] = [
      ...multilineParagraphs('Sign:', { bold: true }),
    ];
    if (sigImg && sigFit) {
      signChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 20, after: 20 },
          children: [
            new ImageRun({
              type: sigImg.type,
              data: sigImg.bytes,
              transformation: sigFit,
            }),
          ],
        })
      );
    }
    if (report.sign?.trim() || !sigImg) {
      signChildren.push(
        ...multilineParagraphs(report.sign || '', { italics: Boolean(report.sign) })
      );
    }

    const SIGN_COLS = [3700, 3400, TOTAL_W - 7100];
    const signTable = new Table({
      width: { size: TOTAL_W, type: WidthType.DXA },
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: SIGN_COLS[0], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs('Completed by:', { bold: true }),
                ...multilineParagraphs(report.completedBy || ''),
              ],
            }),
            new TableCell({
              width: { size: SIGN_COLS[1], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: signChildren,
            }),
            new TableCell({
              width: { size: SIGN_COLS[2], type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...multilineParagraphs('Date:', { bold: true }),
                ...multilineParagraphs(
                  formatShiftDate(report.signDate || report.date)
                ),
              ],
            }),
          ],
        }),
      ],
    });

    // 8. Picture Records Table (2 per row)
    const PHOTO_COL_W = Math.floor(TOTAL_W / 2);
    const photoChildren: Array<Paragraph | Table> = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: 'Picture records',
            bold: true,
            size: 20,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
    ];

    if (report.photos.length === 0) {
      photoChildren.push(
        new Table({
          width: { size: TOTAL_W, type: WidthType.DXA },
          borders: TABLE_BORDERS,
          rows: [
            new TableRow({
              children: [0, 1].map(
                (i) =>
                  new TableCell({
                    width: {
                      size: i === 1 ? TOTAL_W - PHOTO_COL_W : PHOTO_COL_W,
                      type: WidthType.DXA,
                    },
                    margins: CELL_MARGINS,
                    children: multilineParagraphs('No photo attached', {
                      alignment: AlignmentType.CENTER,
                      color: '94A3B8',
                      italics: true,
                    }),
                  })
              ),
            }),
          ],
        })
      );
    } else {
      const photoRows: TableRow[] = [];
      for (let i = 0; i < report.photos.length; i += 2) {
        const pair = [report.photos[i], report.photos[i + 1]];
        const cells = await Promise.all(
          pair.map(async (ph, cIdx) => {
            const cellW = cIdx === 1 ? TOTAL_W - PHOTO_COL_W : PHOTO_COL_W;
            if (!ph) {
              return new TableCell({
                width: { size: cellW, type: WidthType.DXA },
                margins: CELL_MARGINS,
                children: [new Paragraph({ text: '' })],
              });
            }
            const imgInfo = await dataUrlToImageInfo(ph.dataUrl);
            const fit = imgInfo
              ? fitDimensions(imgInfo.width, imgInfo.height, 290, 210)
              : null;
            return new TableCell({
              width: { size: cellW, type: WidthType.DXA },
              margins: CELL_MARGINS,
              children: [
                ...(imgInfo && fit
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: 40, after: 60 },
                        children: [
                          new ImageRun({
                            type: imgInfo.type,
                            data: imgInfo.bytes,
                            transformation: fit,
                          }),
                        ],
                      }),
                    ]
                  : []),
                ...multilineParagraphs(
                  ph.caption?.trim() || `Photo ${i + cIdx + 1}`,
                  { alignment: AlignmentType.CENTER, size: 17 }
                ),
              ],
            });
          })
        );
        photoRows.push(new TableRow({ children: cells }));
      }
      photoChildren.push(
        new Table({
          width: { size: TOTAL_W, type: WidthType.DXA },
          borders: TABLE_BORDERS,
          rows: photoRows,
        })
      );
    }

    const spacer = () =>
      new Paragraph({
        spacing: { before: 0, after: 80 },
        children: [],
      });

    const siteLabel = report.siteName || report.jobNumber || 'Field Shift';
    const doc = new Document({
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: 680,
                bottom: 680,
                left: 720,
                right: 720,
              },
            },
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: `Geotechnical Installation Tool | Shift Report | ${siteLabel} | Page `,
                      size: 15,
                      color: '64748B',
                      font: 'Calibri',
                    }),
                    new TextRun({
                      children: [PageNumber.CURRENT],
                      size: 15,
                      color: '64748B',
                      font: 'Calibri',
                    }),
                    new TextRun({
                      text: ' of ',
                      size: 15,
                      color: '64748B',
                      font: 'Calibri',
                    }),
                    new TextRun({
                      children: [PageNumber.TOTAL_PAGES],
                      size: 15,
                      color: '64748B',
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
          },
          children: [
            headerTable,
            spacer(),
            detailsTable,
            timesTable,
            workTypeTable,
            tasksTable,
            delaysEquipTable,
            agencyTable,
            quantitiesTable,
            spacer(),
            sheqTable,
            signTable,
            ...photoChildren,
          ],
        },
      ],
    });

    const bytes = await Packer.pack(doc, 'uint8array');
    return saveOrShareFile(
      bytes,
      filename,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      {
        category: 'shift_report',
        projectName: report.siteName || undefined,
      }
    );
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : 'Shift Report Word export failed.',
    };
  }
}
