export type GuideTopicId =
  | 'sensor_register'
  | 'materials'
  | 'vwp'
  | 'installation'
  | 'readings'
  | 'ipx'
  | 'inclinometers'
  | 'strain_gauges'
  | 'crack_meters'
  | 'levelling'
  | 'surveys_3d'
  | 'tunnel_monitoring'
  | 'dcp_cbr'
  | 'shift_report'
  | 'project_reports'
  | 'reports'
  | 'backup'
  | 'changelog';

export interface GuideOptionItem {
  name: string;
  details: string;
}

export interface GuideSubTopic {
  id: string;
  label: string;
  summary: string;
  steps: string[];
  options: GuideOptionItem[];
  tips?: string[];
}

export interface SectionGuideSpec {
  id: GuideTopicId;
  title: string;
  category: string;
  overview: string;
  workflow: string[];
  options: GuideOptionItem[];
  formulasOrRules?: string[];
  tips: string[];
  subTopics?: GuideSubTopic[];
}

export const SECTION_GUIDES: SectionGuideSpec[] = [
  {
    id: 'vwp',
    title: 'VWP Installation',
    category: 'Borehole Installation',
    overview:
      'Design, log, and verify Vibrating Wire Piezometer (VWP) borehole installations. Manages calibration certificates, sand/bentonite vs. fully grouted zones, initial Hz/Digits base readings, wireless telemetry serials, grout mix calculations, and site diaries.',
    workflow: [
      'Select or create a VWP borehole from Menu & Projects (or load the sample VWP records to explore a completed borehole).',
      'Choose Depth (mBGL / ftBGL) or Elevation (mAOD) input mode, then enter Borehole Depth, Ground Level, TOC above GL, and coordinates.',
      'Add one or more VWP sensors, import each manufacturer Calibration PDF (optional) or enter Linear Factor, Zero Digits, and Cal Temp manually.',
      'Record Air Base, Bucket Base (at zero head), and Installed readings in Hz or Digits — the tool auto-converts Hz ↔ Digits and computes Head (mH₂O) and thermistor °C.',
      'Switch to Grout Calculator and Site Diary tabs for batch mix quantities and chronological field logs, then export Excel or full Report PDF.',
    ],
    options: [
      {
        name: 'Depth (mBGL) vs Elevation (mAOD)',
        details:
          'Switch between below-ground-level depths and reduced levels. When Ground Level (mAOD) is entered, both depth and elevation update together across sensors and strata.',
      },
      {
        name: 'Fully Grouted vs Sand Filter + Bentonite Seals',
        details:
          'Fully Grouted seals sensors directly in bentonite-cement grout. Sand Filter lets you specify From/To filter pack depths plus optional upper and lower bentonite seals.',
      },
      {
        name: 'Import Calibration PDF',
        details:
          'Parses manufacturer calibration certificates to prefill Serial Number, Model, Linear Factor (kPa/Digit & mH₂O/Digit), Zero Digits, and Calibration Temperature.',
      },
      {
        name: 'Air / Bucket / Installed Readings',
        details:
          'Enter either Hz or Linear Digits; the paired value updates via Digits = Hz² / 1000. Choose Bucket or Air as the reference zero to calculate installed water head.',
      },
      {
        name: 'Node, Channel & Gateway Serials',
        details:
          'Tracks wireless datalogger node serial, channel number (e.g. CH1, CH2), and gateway serial ID per sensor across schematics, Excel, and PDF reports.',
      },
      {
        name: 'Export Excel & Report PDF',
        details:
          'Exports an engineering installation sheet including the scaled borehole schematic SVG, sensor calibration table, elevations, grout summary, and site photos.',
      },
    ],
    formulasOrRules: [
      'Digits = Hz² / 1000  and  Hz = √(Digits × 1000)',
      '1 kPa ≈ 0.101972 mH₂O (freshwater density 1000 kg/m³)',
      'Water Head (mH₂O) = (ZeroRef − InstalledDigits) × LinearFactor_mH2O',
    ],
    tips: [
      'Always take Bucket Base readings after saturating the ceramic filter tip and letting temperature stabilize in water.',
      'Check the SVG schematic after editing seals to verify sand and bentonite intervals do not overlap.',
    ],
    subTopics: [
      {
        id: 'schematic',
        label: 'Design & Schematic',
        summary:
          'Configure borehole geometry, multi-level VWP tip depths, filter zones, calibration factors, base readings, strata layers, and photos with a live zoomable schematic.',
        steps: [
          'Set Installation Date & Time, Borehole Depth, Ground Level (mAOD), and TOC Stick-up.',
          'Pick Coordinates format (E/N, Lat/Lon, or what3words).',
          'Add sensors (VWP-01, VWP-02...) and set Fully Grouted or Sand Pack intervals.',
          'Enter calibration factors and Air / Bucket / Installed readings, then adjust Schematic Text Scale or Zoom as needed.',
        ],
        options: [
          {
            name: 'Schematic Zoom & Text Scale',
            details:
              'Pinch-zoom or use +/- controls to inspect tight sensor clusters, and adjust text scale if adjacent labels sit close together.',
          },
          {
            name: 'Strata Layers, 3D Strata View & Photos',
            details:
              'Log geological strata intervals with lithology colors, open 3D Strata View to inspect an interactive cutaway soil block with VWP tips, sand filters, and bentonite seals (Cutaway / Section / X-Ray / Solid modes, Explode slider, PNG export), and attach compressed site photos.',
          },
        ],
      },
      {
        id: 'grout',
        label: 'Grout Calculator',
        summary:
          'Calculates theoretical borehole annulus volume, grout mix liters, total batches, and water/cement/bentonite bag counts based on borehole diameter and tubing/casing OD.',
        steps: [
          'Verify Borehole Diameter (mm) and Piezometer/Tremie OD (mm).',
          'Set grout mix ratio (water, cement kg, bentonite kg per batch) and wastage factor (%).',
          'Log actual batches mixed on site to compare theoretical vs. placed grout volume.',
        ],
        options: [
          {
            name: 'Wastage Allowance (%)',
            details:
              'Adds expected overbreak, void filling, and tremie line loss to the theoretical cylinder volume.',
          },
          {
            name: 'Actual Batches Tracker',
            details:
              'Records exact bags of cement/bentonite and water liters used on shift, automatically included in the full PDF report.',
          },
        ],
      },
      {
        id: 'diary',
        label: 'Site Diary',
        summary:
          'Chronological drilling, flushing, tremie grouting, and commissioning diary attached specifically to this VWP borehole.',
        steps: [
          'Tap Add Diary Entry to log date/time, crew/author, depth reached, and field notes.',
          'Attach progress photos or calibration checks directly to entries for the final as-built PDF.',
        ],
        options: [
          {
            name: 'Date-Sorted Log',
            details:
              'Entries stay permanently attached to the borehole and export inside the multi-page Report PDF.',
          },
        ],
      },
    ],
  },
  {
    id: 'installation',
    title: 'MagEx Installation',
    category: 'Borehole Installation',
    overview:
      'Design and document Magnetic Extensometer (MagEx) borehole installations. Links directly to MagEx Readings so your installation depths act as Baseline (#1) when dated prior to monitoring surveys.',
    workflow: [
      'Select or add a MagEx borehole in Menu & Projects and set Installation Date & Time (must precede monitoring readings to serve as Baseline #1).',
      'Pick a Planning Mode: Depths (mBGL), Distance from Base, or Spacing Between Points.',
      'Enter Borehole Depth, Ground Level (mAOD), TOC Stick-up, Casing Bottom Depth, Section Length, Datum, and Spider Magnets (M01, M02...).',
      'Optionally dictate measurements using Voice Input, add geological strata and site photos, and review the live scaled borehole schematic.',
      'Save Installation, calculate grout bags under Grout Calculator, log site notes in Site Diary, and export PNG/PDF as-built reports.',
    ],
    options: [
      {
        name: 'Planning Modes (Depths / From Base / Spacing)',
        details:
          'Depths enters mBGL directly from ground/TOC; From Base measures height above Casing Bottom (ideal for bottom-up assembly); Spacing enters gap between consecutive magnets.',
      },
      {
        name: 'TOC Above GL (Stick-up)',
        details:
          'Accounts for access tube height above ground level so tape readings referenced to Top of Casing align cleanly with mBGL and mAOD elevations.',
      },
      {
        name: 'Casing Coupling Section Length',
        details:
          'Standard access pipe length (e.g. 3.0 m) drawn as joint ticks on the schematic so field engineers avoid placing spider magnets right across pipe couplings.',
      },
      {
        name: 'Voice Input',
        details:
          'Hands-free dictation for borehole geometry, datum, and magnet depths (works best in Chrome/Edge or offline command box).',
      },
      {
        name: 'Baseline (#1) Linking',
        details:
          'Saving an installation automatically populates a synthetic Baseline (#1) record in MagEx Readings when its timestamp is earlier than all monitoring surveys.',
      },
    ],
    tips: [
      'Avoid placing spider magnets within ±0.15 m of a coupling joint; check the schematic coupling markers before assembly.',
      'Set TOC Stick-up accurately — if casing is trimmed later, MagEx Readings automatically compensates using Casing Bottom & Datum changes.',
    ],
    subTopics: [
      {
        id: 'schematic',
        label: 'Design & Schematic',
        summary:
          'Interactive borehole geometry planner with coupling joint checks, spider magnet spacing math, strata profile, voice input, and PDF/PNG schematic export.',
        steps: [
          'Choose Planning Mode (Depths, From Base, or Spacing Between Points).',
          'Set Casing Bottom, Datum, and add/reorder Spider Magnets (M01 bottom-most upward).',
          'Add strata intervals and photos, then click Save Installation.',
        ],
        options: [
          {
            name: 'Save Installation',
            details:
              'Persists design data and syncs Baseline (#1) to MagEx Readings.',
          },
          {
            name: '3D Strata View & Report Exports',
            details:
              'Open 3D Strata View in the Geological Strata Log to inspect your logged strata layers, telescopic casing, datum ring, and spider magnets inside an interactive 3D cutaway block with PNG export. Report PDF generates a multi-page as-built deliverable with elevation table, grout summary, diary, and photos.',
          },
        ],
      },
      {
        id: 'grout',
        label: 'Grout Calculator',
        summary:
          'Sizes bentonite-cement grout batches for the annulus between borehole wall and MagEx telescopic/access casing.',
        steps: [
          'Set borehole diameter and outer casing diameter.',
          'Adjust mix proportions and wastage %, then log actual mixed batches.',
        ],
        options: [
          {
            name: 'Telescopic / Rigid Pipe OD',
            details:
              'Subtracts outer casing volume from borehole cylinder volume to avoid over-grouting.',
          },
        ],
      },
      {
        id: 'diary',
        label: 'Site Diary',
        summary:
          'Field diary entries for drilling progress, spider release checks, tremie grouting, and headworks completion.',
        steps: [
          'Record timestamped site notes, magnet spring verification checks, and photos.',
        ],
        options: [
          {
            name: 'Linked to Report PDF',
            details:
              'All diary entries automatically print inside the MagEx Installation Report PDF.',
          },
        ],
      },
    ],
  },
  {
    id: 'readings',
    title: 'MagEx Readings',
    category: 'Borehole Monitoring',
    overview:
      'Log, import, inspect, and plot periodic probe readings for MagEx boreholes. Automatically corrects for Top-of-Casing (TOC) trimming or datum shifts and computes Δ vs Previous and Δ vs Baseline movement.',
    workflow: [
      'Select a MagEx borehole from Menu & Projects (or use Import Excel to load multi-tab workbooks).',
      'Click New Reading (Manual or Voice Log) in Readings Log to enter Casing Depth, Datum, and M01..Mnn probe depths.',
      'Review automatic offset compensation and movement deltas in mm, in, m, or ft inside the Readings Log table.',
      'Inspect vertical borehole stretch/compression in Depth Profile, plot time-series curves in Graphs, and export to Excel, PNG, or PDF.',
    ],
    options: [
      {
        name: 'Readings Log · View Modes',
        details:
          'Switch between Combined (reading + Δ Prev + Δ Base), Values Only, Δ vs Prev, and Δ vs Base, plus toggle Δ units (mm/in vs m/ft).',
      },
      {
        name: 'Manual vs Voice Log',
        details:
          'Manual offers fast numeric keypad entry; Voice Log lets a solo operator call out readings ("datum 23.05, magnet 1 17.02") with spoken audio confirmation.',
      },
      {
        name: 'Auto Datum / Casing Offset Compensation',
        details:
          'If TOC is cut down or extends, comparing Datum / Casing Depth against baseline automatically applies an offset correction so true ground settlement is preserved.',
      },
      {
        name: 'Export Excel',
        details:
          'Exports a formatted Excel workbook containing raw readings, corrected depths, Δ vs Prev, Δ vs Base, and survey metadata.',
      },
    ],
    formulasOrRules: [
      'Adjusted Depth = Measured Depth + Cumulative TOC Offset',
      'Δ vs Base = Adjusted Depth (Current) − Adjusted Depth (Baseline #1)',
      'Positive Δ indicates downward movement / settlement (increased depth from stable datum); negative Δ indicates heave.',
    ],
    tips: [
      'Excel-imported boreholes stay separate from manually created MagEx Installation boreholes unless explicitly named identically.',
      'Swipe left/right (on touch devices outside charts/tables) or use the 4 top tabs to switch quickly between Log, Depth Profile, Graphs, and Import.',
    ],
    subTopics: [
      {
        id: 'readings',
        label: 'Readings Log',
        summary:
          'Chronological survey table with Baseline tagging, offset tracking, directional movement arrows, and inline edit/delete controls.',
        steps: [
          'Click Manual or Voice Log to start a new survey session.',
          'Toggle Combined / Values / Δ vs Prev / Δ vs Base and mm vs m/ft units as needed.',
        ],
        options: [
          {
            name: 'Combined vs Split Tables',
            details:
              'Combined shows raw probe depth alongside movement deltas in each cell; Δ-only views focus purely on settlement/heave.',
          },
        ],
      },
      {
        id: 'profile',
        label: 'Depth Profile',
        summary:
          'Interactive vertical borehole profile showing casing, datum, and each magnet depth alongside displacement bars for any chosen survey.',
        steps: [
          'Select any survey epoch from the selector to compare it against Previous or Baseline.',
          'Toggle Range Mode between Surface..Base and Focus on Magnets to zoom into the instrumented zone.',
        ],
        options: [
          {
            name: 'Compare: Prev vs Base',
            details:
              'Switches displacement callouts between incremental change since the prior survey and cumulative movement since Baseline #1.',
          },
          {
            name: 'Range: Surface vs Focus',
            details:
              'Surface anchors 0.0 m at ground/TOC; Focus crops tightly around the installed magnet depths.',
          },
        ],
      },
      {
        id: 'graphs',
        label: 'Graphs',
        summary:
          'Time-series displacement and raw depth charts per magnet with custom colors/markers, equal-spaced vs true-time X axis, and PDF/PNG export.',
        steps: [
          'Select metric: Δ vs Baseline, Δ vs Previous, or Raw Depth.',
          'Switch X-Axis Scale between Equal Spacing (survey-by-survey) and True Time Scale.',
          'Toggle individual magnet/datum series on or off and export Graph PNG or full MagEx Graph PDF.',
        ],
        options: [
          {
            name: 'Equal vs Time X-Axis',
            details:
              'Equal places every survey evenly; Time spaces surveys proportionally by timestamp.',
          },
        ],
      },
      {
        id: 'import',
        label: 'Import Excel',
        summary:
          'Imports single or multi-worksheet MagEx Excel workbooks, auto-detecting row-based vs column-based survey layouts.',
        steps: [
          'Download the Sample Excel Template if preparing new data, or drop any existing MagEx workbook.',
          'Review detected sheets, verify orientation (Rows as Surveys vs Columns as Surveys), and confirm target project/borehole names.',
          'Click Import All Selected Sheets or Import Single Sheet.',
        ],
        options: [
          {
            name: 'Orientation Switch',
            details:
              'Flip manually between Rows = Dates and Columns = Dates if your spreadsheet uses a custom layout.',
          },
        ],
      },
    ],
  },
  {
    id: 'ipx',
    title: 'IPX Installation',
    category: 'Borehole Installation',
    overview:
      'Dedicated field check tool for recording Top and Bottom buzzer probe detections of each magnet ring during or immediately after installation, verifying ring orientation and spider leg deployment.',
    workflow: [
      'Select a MagEx/IPX borehole from Menu & Projects.',
      'Highlight Casing Depth, Datum Top/Bottom, or each Magnet Top/Bottom target.',
      'Enter values via touch fields, hands-free Start Voice Input, or the quick text command bar (e.g. "m1 top 16.95 bottom 17.05").',
      'Watch automatic Center calculation and the > 500 mm Spread Alert check — any magnet wider than 500 mm flags possible double-magnet or unlatched legs.',
      'Tap Finish Sketch and export PNG or PDF spacing sketches.',
    ],
    options: [
      {
        name: 'Auto-Advancing Target Cursor',
        details:
          'After entering Top, focus automatically jumps to Bottom and then to the next magnet so field dictation flows hands-free.',
      },
      {
        name: 'Audio On / Off (Speech Readback)',
        details:
          'Reads back recorded depths aloud so a single operator holding the dip-meter probe can verify numbers without looking at the screen.',
      },
      {
        name: '> 500 mm Spread Alert',
        details:
          'Automatically highlights any datum or magnet where |Bottom − Top| exceeds 500 mm, indicating potential probe drift or misplaced ring.',
      },
    ],
    formulasOrRules: [
      'Ring Center = (Top + Bottom) / 2',
      'Ring Spread (mm) = |Bottom − Top| × 1000 (for meters) or × 304.8 (for feet)',
    ],
    tips: [
      'Record both rising (bottom) and lowering (top) reed-switch trigger depths consistently using the same tape reference edge.',
    ],
  },
  {
    id: 'crack_meters',
    title: 'Crack Meters (Tell-Tale)',
    category: 'Structural Monitoring',
    overview:
      'Digital Avongard-style Tell-Tale crack gauge log with a sub-pixel optical photo scanner. Capture or upload a gauge photo to detect 1 mm grid ticks and red crosshair offset to 0.01 mm precision.',
    workflow: [
      'Create a Tell-Tale gauge (Ref No, Location, Horizontal ±25 mm / Vertical ±10 mm plate range).',
      'Capture a photo with Camera or Upload Photo (or test with the built-in Sample Tell-Tale Image).',
      'Drag the 4 blue corner handles onto the outer clear/white grid border corners to correct camera perspective.',
      'Inspect detected Top/Bottom/Left/Right readings in Overlay, Scale Layer, or Red Crosshair Layer previews, adjust manually if obscured by glare, and click Save Reading.',
      'Review movement vs Baseline and export Excel or PDF Crack Meter Report.',
    ],
    options: [
      {
        name: 'Optical Photo Scanner & 4-Corner Quad',
        details:
          'Unwarps perspective tilt using the 4 draggable corner handles and samples Top/Bottom (horizontal X) and Left/Right (vertical Y) edges independently.',
      },
      {
        name: 'Layer Previews (Overlay / Scale / Red)',
        details:
          'Overlay draws detected ticks and crosshair intersections on the photo; Scale Layer and Red Layer isolate dark scale ink vs red cursor lines to diagnose lighting glare.',
      },
      {
        name: 'Horiz ±Range & Vert ±Range',
        details:
          'Configures plate scale dimensions (default Avongard Standard ±25 mm horizontal, ±10 mm vertical, 1 mm tick spacing).',
      },
      {
        name: 'Export Excel & PDF Report',
        details:
          'Exports full reading history, baseline deltas, movement trend chart, and annotated latest photo.',
      },
    ],
    tips: [
      'Shoot straight-on in even diffused light; avoid harsh flash glare on the clear acrylic top plate.',
      'Place the 4 quad corners right on the outermost black scale border corners for best sub-pixel tick spacing.',
    ],
  },
  {
    id: 'levelling',
    title: 'Manual Monitoring · Levelling',
    category: 'Manual Monitoring',
    overview:
      'Precise 1D vertical settlement and heave monitoring tool. Combines 3D contour terrain/ground deformation visualization, multi-epoch level logs, site map overlay alignment, Amber/Red trigger alerts, and engineering PDF/Excel exports.',
    workflow: [
      'Switch or create a project directly from the Levelling Project Bar, or load Sample Levelling Data.',
      'Upload Point Coordinates (.xlsx with Point ID, E, N, Z, Set) and Upload Levels (.xlsx single or multi-date matrix), or add points manually.',
      'Pick your Baseline Survey epoch, configure Reference Lines (walls/tunnels/roads), and set Amber/Red settlement triggers under Maps & Triggers.',
      'Inspect settlement contours and point markers in 3D Contour View, review trends in Graphs, log field runs with Survey Run, and export Excel / Snapshot PNG / PDF Report.',
    ],
    options: [
      {
        name: 'Upload Coordinates & Upload Levels',
        details:
          'Coordinates define Easting, Northing, initial RL, and Point Set; Levels import one or multiple dated survey columns and match points automatically.',
      },
      {
        name: 'Survey Run (Field Mode)',
        details:
          'Guided on-site entry panel for entering new reduced levels point-by-point with live settlement delta previews against Baseline.',
      },
      {
        name: '3D Heatmap Mesh & Exaggeration',
        details:
          'Renders interpolated settlement contour surfaces across point coordinates with adjustable vertical exaggeration and point/set visibility filters.',
      },
      {
        name: 'Background Plan Aligner',
        details:
          'Import CAD/PNG site maps + World Files (.pgw/.tfw) or interactively calibrate 2 control points to lock background drawings onto Easting/Northing space.',
      },
    ],
    tips: [
      'Use Point Sets (e.g. Track, Wall, Ground Grid) to toggle groups cleanly in 3D Contour View and Graphs.',
      'Use Move Data inside the project bar if you accidentally imported levelling sheets under the wrong project.',
    ],
    subTopics: [
      {
        id: 'view3d',
        label: '3D Contour View',
        summary:
          'Interactive Three.js 3D site model showing surveyed points, reference lines, aligned CAD/satellite background maps, and trigger-colored settlement heatmap mesh.',
        steps: [
          'Pick the active Survey Epoch and Baseline.',
          'Orbit/pan/zoom the 3D scene; toggle Heatmap Mesh, Labels, Background Map, and Point Sets.',
          'Click any point marker to inspect exact E/N/RL and settlement in mm, or capture a Snapshot PNG.',
        ],
        options: [
          {
            name: 'Heatmap & Deformation Scale',
            details:
              'Adjust vertical exaggeration to make millimeter settlement bowls clearly visible across large site footprints.',
          },
          {
            name: 'Set & Survey Visibility Filters',
            details:
              'Hide individual Point Sets or points without deleting survey history.',
          },
        ],
      },
      {
        id: 'graphs',
        label: 'Graphs',
        summary:
          'Settlement vs time charts grouped by Point Set, overlaid with dashed Amber and Red trigger threshold lines.',
        steps: [
          'Filter by Point Set or search specific Point IDs.',
          'Choose Δ vs Baseline (mm) or Reduced Level (m) and export chart PNGs.',
        ],
        options: [
          {
            name: 'Trigger Threshold Overlays',
            details:
              'Automatically draws configured Amber/Red settlement limits on every time-series plot.',
          },
        ],
      },
      {
        id: 'data',
        label: 'Points & Data',
        summary:
          'Full matrix of surveyed points, coordinates, reduced levels per epoch, baseline Δ, and manual add/edit/delete forms.',
        steps: [
          'Select Baseline Survey via radio/dropdown.',
          'Add Reference Lines (polylines connecting structural walls/rails) or edit individual point coordinates/notes.',
        ],
        options: [
          {
            name: 'Missing/Skipped Epoch Cells',
            details:
              'Blank cells stay cleanly excluded from deltas without distorting average settlement.',
          },
        ],
      },
      {
        id: 'map_triggers',
        label: 'Maps & Triggers',
        summary:
          'Upload and georeference site plans (.png/.jpg/.pdf + world file or 2-point alignment) and define Green / Amber / Red settlement alerts.',
        steps: [
          'Upload a Background Map and enter Min/Max E & N or run the 2-Point Interactive Aligner.',
          'Set Amber and Red mm thresholds (symmetric or ±heave/settlement) used across 3D colors, tables, and PDFs.',
        ],
        options: [
          {
            name: 'Multi-Map Manager',
            details:
              'Store multiple CAD plans per project, adjust opacity/contrast boost, and switch active map with one click.',
          },
        ],
      },
    ],
  },
  {
    id: 'surveys_3d',
    title: 'Manual Monitoring · 3D Surveys',
    category: 'Manual Monitoring',
    overview:
      'Total station 3D prism monitoring (ΔE, ΔN, ΔZ, 3D vector, Lateral, and Wall-Perpendicular movement). Organizes prisms by Total Station Setup, computes perpendicular wall deflection from Structure Lines, and exports Position Matrices & multi-section PDF Reports.',
    workflow: [
      'Select or create a project in the 3D Surveys bar, or load Sample 3D Survey Data.',
      'Upload Points (.xlsx) and Import Survey Sets (.xlsx) — or define Station Setups (STN-01, STN-02), Prisms, and Structure Lines manually.',
      'Inspect 3D displacement arrows and station rays in 3D Vector Map, verify field repeatability in 3D Check, and review E/N/Z/Lateral charts in Graphs.',
      'Use Data & Setup to set Baseline Epoch, record missing-prism reasons ("Obstructed", "Missing"), adjust triggers, and export Recent/All Excel or custom PDF Reports.',
    ],
    options: [
      {
        name: 'Structure Lines & Perpendicular (⊥) Deflection',
        details:
          'Draw reference wall/excavation lines and assign prisms to compute signed movement perpendicular toward/away from the excavation.',
      },
      {
        name: 'Lateral Movement (mm)',
        details:
          'Projects horizontal √(ΔE² + ΔN²) displacement relative to station/wall orientation so transverse sway separates from settlement (ΔZ).',
      },
      {
        name: 'Missing-Reading Preset Notes',
        details:
          'Tag blank prism slots with standard reasons (e.g. Obstructed by Plant, Prism Missing, Fog/Dust) shown directly in Position Tables and PDFs.',
      },
      {
        name: 'Formula Reference (?)',
        details:
          'Built-in mathematical reference modal inside 3D Surveys showing exact ΔE, ΔN, ΔZ, 3D Vector, Lateral, and Wall Perpendicular equations.',
      },
    ],
    formulasOrRules: [
      'ΔE = E_curr − E_base,  ΔN = N_curr − N_base,  ΔZ = RL_curr − RL_base',
      '3D Vector = √(ΔE² + ΔN² + ΔZ²)',
      'Horizontal Displacement = √(ΔE² + ΔN²)',
    ],
    tips: [
      'Assign each prism to its Total Station Setup (STN-01, STN-02) to color-code prisms and sightlines cleanly in the 3D Vector Map.',
      'Use Export Recent (.xlsx) for quick daily transmittals and Export All (.xlsx) for complete multi-epoch audit workbooks.',
    ],
    subTopics: [
      {
        id: 'map_sketches',
        label: '3D Vector Map',
        summary:
          'Interactive 3D total-station vector viewer showing station cones, sight rays, amplified displacement arrows, structure wall lines, and sketch tabs.',
        steps: [
          'Pick Active Epoch and Vector Exaggeration multiplier.',
          'Filter by Station Setup or Prism Set; click any prism for exact ΔE, ΔN, ΔZ, 3D Vector, and Perpendicular mm.',
        ],
        options: [
          {
            name: 'Sketch Pages',
            details:
              'Save multiple custom camera viewpoints or filtered subsets as named Sketches included in PDF Reports.',
          },
        ],
      },
      {
        id: 'check',
        label: '3D Check',
        summary:
          'Side-by-side field verification check comparing the latest epoch against Previous or Baseline with rapid pass/flag tolerances.',
        steps: [
          'Compare active survey deltas against tolerances to spot prism ID typos or backsight busts immediately.',
        ],
        options: [
          {
            name: 'Delta Tolerance Highlight',
            details:
              'Flags sudden spikes against your configured Amber/Red trigger limits.',
          },
        ],
      },
      {
        id: 'graphs',
        label: 'Graphs',
        summary:
          'Multi-axis time-series plots for Easting (ΔE), Northing (ΔN), Elevation (ΔZ), Lateral, and Perpendicular Wall movement.',
        steps: [
          'Choose axis (ΔE, ΔN, ΔZ, 3D, Lateral, Perpendicular) and filter by Prism Set or Setup.',
        ],
        options: [
          {
            name: 'PDF Graph Selection',
            details:
              'Choose which axes print inside the customizable PDF Report chooser.',
          },
        ],
      },
      {
        id: 'data',
        label: 'Data & Setup',
        summary:
          'Manage Station Setups, Structure Wall Lines, Prism Point Sets, Amber/Red triggers, Baseline selection, and the Position Matrix table.',
        steps: [
          'Add/edit Setups & Structure Lines, set Baseline Epoch, and toggle coordinate / lateral / perpendicular columns in the matrix.',
        ],
        options: [
          {
            name: 'Show Coordinates / Lateral / Perpendicular Columns',
            details:
              'Controls both screen table columns and what gets exported into Excel Position Tables.',
          },
        ],
      },
    ],
  },
  {
    id: 'tunnel_monitoring',
    title: 'Manual Monitoring · Tunnel Monitoring',
    category: 'Manual Monitoring',
    overview:
      'Complete underground bore, platform, and convergence monitoring workspace. Plots 3D tunnels anchored to F & G track reference rails, interactive 2D plans, cross-section sketches with prisms and tiltmeters, convergence chords, custom tunnel headers, and Amber/Red alerts.',
    workflow: [
      'Select or create a project in the top Project Bar, then Load Northern Line Sample or Upload Excel survey data (and download Template if needed).',
      'Point IDs formatted with chainage and -A..-G suffixes (e.g. N2RP104-A..G) auto-assign to each bore/section; tiltmeters are linked alongside their adjacent prism.',
      'Use Tunnel Visibility Filter (All Tunnels vs single bore e.g. Northbound only) to isolate one tunnel across 3D, 2D, Cross-Sections, Graphs, and PDF/Excel exports.',
      'Open Cross-Section & Slots to customize Tunnel vs Platform Left/Right profiles, edit tunnel headers, place or reassign prisms & tiltmeters, define Convergence Chords, and adjust orientation (A Left vs Right).',
      'Review movement trends in Graphs, configure company logo and Amber/Red triggers in Data & Alerts, and export Excel or PDF Monitoring Reports.',
    ],
    options: [
      {
        name: 'Single-Tunnel Isolation Filter',
        details:
          'Switch between All Tunnels or a single bore (e.g. Northbound only). Completely turns off hidden bores in the 3D scene, 2D plan, lists, and PDF/Excel exports.',
      },
      {
        name: 'F & G Track Reference Centerline',
        details:
          '3D bore geometry anchors to track prisms F and G (green reference centerline and rails), keeping rings aligned to actual track geometry.',
      },
      {
        name: '2D Plan Modes (Aligned Strip vs True 2D E/N + Flip L ↔ R)',
        details:
          'Plots sections in true physical Easting/Northing order along the bore (matching the 3D plan), showing tall green lines for Full sections and shorter rail-tie icons for Track-only (F/G) sections.',
      },
      {
        name: 'Cross-Section Auto-Slot (-A..-G) & Manual Place',
        details:
          'Automatically maps -A..-G prisms around tunnel/platform arches, or lets you manually click on the profile to place Prism and Tiltmeter icons and assign from grouped lists (with Hide Already Assigned filter).',
      },
      {
        name: 'Convergence Chords & Tiltmeters',
        details:
          'Calculates horizontal (ΔX), vertical (ΔZ), and 3D chord closure across paired prisms (e.g. B↔D, C↔E), and shows/hides Prisms, Tiltmeters, or Both without label collisions.',
      },
    ],
    tips: [
      'Click any ring in the 3D Tunnel Model or any section bar in the 2D Tunnel Plan to jump directly to its cross-section sketch.',
      'For manual sections without coordinates or -A..-G names, toggle A on Left vs A on Right inside Cross-Section & Slots to match your heading direction.',
    ],
    subTopics: [
      {
        id: 'overview_3d_2d',
        label: '3D & 2D Plan',
        summary:
          'Interactive 3D multi-bore tunnel model (anchored to F–G rails) paired with a clickable 2D Tunnel Plan showing all Full (green) and Track-only F/G (short rail icon) sections.',
        steps: [
          'Pick Active Epoch and Tunnel Visibility Filter (All or single bore).',
          'Orbit/pan the 3D view; switch 2D Plan between Aligned Strip and True 2D Plan (E/N) or click Flip L ↔ R to match site chainage direction.',
          'Click any section in 3D or 2D to inspect its cross-section deltas and convergence.',
        ],
        options: [
          {
            name: 'Full Section vs Track-Only (F/G)',
            details:
              'Sections with lining prisms A–E render as full 3D rings and tall green 2D lines; sections containing only track prisms F & G render as sleeper ties and shorter sky-blue track icons.',
          },
          {
            name: 'Aligned Strip vs True 2D Plan (E/N)',
            details:
              'Aligned Strip spaces every section evenly in true spatial bore order with zero overlap; True 2D Plan (E/N) preserves exact geographic Easting/Northing plan coordinates.',
          },
        ],
      },
      {
        id: 'cross_section',
        label: 'Cross-Section & Slots',
        summary:
          'Detailed section sketch showing editable Tunnel Header, profile shape (Tunnel / Platform Left / Platform Right), A↔G direction, Prism & Tiltmeter icons colored by alert status, and Convergence Chords.',
        steps: [
          'Select a Section and confirm Profile Type (Running Tunnel, Platform Left, or Platform Right) and Prism Direction (A on Left vs A on Right).',
          'Use Filter: Prisms + Tiltmeters / Prisms Only / Tiltmeters Only to declutter busy arches.',
          'To manually assign slots: click + Place Prism or + Place Tiltmeter, click on the sketch, then click the placed icon to pick an instrument from the tunnel-grouped list.',
          'Add or review Convergence Chords to track B↔D / C↔E horizontal and vertical closure.',
        ],
        options: [
          {
            name: 'Hide Already Assigned Toggle',
            details:
              'Hides prisms or tiltmeters already placed on a slot so you only pick unassigned site instruments.',
          },
          {
            name: 'Editable Tunnel Header',
            details:
              'Sets a persistent banner title (e.g. "Northern Line — Northbound") printed on every sketch, graph, and PDF page for that tunnel.',
          },
        ],
      },
      {
        id: 'graphs',
        label: 'Graphs',
        summary:
          'Time-series plots for Convergence Chords, Prism X/Y/Z/3D displacements, and Tiltmeter arcsec/mm readings per tunnel.',
        steps: [
          'Select Tunnel Bore, Metric (Convergence / Prism XYZ / Tiltmeter), and Axis.',
          'Review breach trends against configured Amber/Red trigger lines.',
        ],
        options: [
          {
            name: 'Metric Switcher',
            details:
              'Switches cleanly between chord convergence closure, individual prism 3D coordinates, and tiltmeter rotation channels.',
          },
        ],
      },
      {
        id: 'data_alerts',
        label: 'Data & Alerts',
        summary:
          'Configure Baseline Epoch, Amber & Red warning thresholds, upload Company Logo for reports, add manual instruments/tunnels, and inspect raw survey epoch data.',
        steps: [
          'Set Baseline Epoch and enter Amber / Red trigger thresholds (mm for prisms/convergence, arcsec or mm/m for tiltmeters).',
          'Upload a custom Company Logo before exporting PDF Reports or Excel Workbooks.',
        ],
        options: [
          {
            name: 'Alert Color Coding',
            details:
              'Green = Nominal, Amber = Trigger Exceeded, Red = Action Limit Exceeded — reflected live on 3D rings, 2D icons, and cross-section prism/tiltmeter markers.',
          },
        ],
      },
    ],
  },
  {
    id: 'dcp_cbr',
    title: 'DCP to CBR Converter',
    category: 'Ground Testing',
    overview:
      'Translates Dynamic Cone Penetrometer (DCP) cumulative blow and depth logs into estimated California Bearing Ratio (CBR %) and Resilient Modulus (MPa) using verified TRL, ASTM D6951, and CSIR empirical equations, with automatic layer breakpoint detection and Company Logo exports to PDF, Word (.docx), and Excel (.xlsx).',
    workflow: [
      'Create a New DCP Test or Load Demo Profile (or download the Excel Template and Import Excel measurements).',
      'Use the Quick Single-Reading Calculator anytime for instant field DN (mm/blow) → CBR % checks.',
      'Select the geotechnical correlation formula (TRL Road Note 31, ASTM D6951 General/CL/CH, Kleyn 1975, or TMH6 1983).',
      'Enter or edit Cumulative Blows & Penetration Depth (mm) rows — the software computes interval DN, CBR %, Modulus MPa, and automatically detects pavement/subgrade layer breakpoints.',
      'Inspect the two side-by-side charts (Cumulative Blows vs Depth & Stepped CBR vs Depth), upload your Company Logo, and export to PDF, Word (.docx), or Excel (.xlsx).',
    ],
    options: [
      {
        name: 'Correlation Formula Selector',
        details:
          'Choose TRL Road Note 31 (default UK DCP), ASTM D6951 General Soils, ASTM D6951 CL Clay (<10% CBR), ASTM D6951 CH Heavy Clay, Kleyn (1975) CSIR, or Kleyn & van Heerden (1983) TMH6.',
      },
      {
        name: 'Quick Single-Reading Calculator',
        details:
          'Enter ΔDepth (mm) and Blows for an immediate spot DN (mm/blow), CBR %, and estimated Resilient Modulus without altering saved test logs.',
      },
      {
        name: 'Auto Breakpoint Layer Detection',
        details:
          'Detects sharp slope bends on the Cumulative Blows vs Depth curve (CUSUM / UK DCP style) to automatically segment stiff crusts, base/subbase courses, and soft subgrade pockets.',
      },
      {
        name: 'Side-by-Side Charts + Log CBR Toggle',
        details:
          'Hover any interval or depth point on Cumulative Blows vs Depth and Stepped CBR vs Depth to inspect exact values; toggle Log scale to inspect soft low-CBR layers cleanly.',
      },
      {
        name: 'Company Logo & Multi-Format Export',
        details:
          'Upload a custom company logo displayed in the header of PDF, editable Word (.docx), and Excel (.xlsx) engineering reports.',
      },
    ],
    formulasOrRules: [
      'TRL Road Note 31: log₁₀(CBR) = 2.48 − 1.057 × log₁₀(DN)',
      'ASTM D6951 General: CBR = 292 / DN¹·¹²',
      'ASTM CL Clay: CBR = 1 / (0.017019 × DN)²  |  CH Clay: CBR = 1 / (0.002871 × DN)',
      'Kleyn & van Heerden TMH6: CBR = 410 / DN¹·²⁷  (values capped at 100% CBR)',
    ],
    tips: [
      'Always log the 0-blow zeroing seating depth before counting hammer drops so top-layer thickness and breakpoints stay true.',
      'Check the Lookup Chart panel for a printable DN (mm/blow) ↔ CBR (%) reference table calibrated to your chosen formula.',
    ],
  },
  {
    id: 'shift_report',
    title: 'Shift Report',
    category: 'Field Documentation',
    overview:
      'Complete daily engineering Shift Report builder with auto-calculated shift hours, multi-select work types, task log, 5-point mandatory SHEQ checklist, compressed site photos, digital signature pad, and one-click PDF or editable Word (.docx) export.',
    workflow: [
      'Fill in Job Number, Site Name, Date, Start/Finish times (Total Hours auto-calculates, including overnight shifts), and Supervisor/Crew.',
      'Select Work Types (Inspection, Installation, Monitoring Survey, GI, etc.) and log Tasks & Quantities/Observations.',
      'Complete all 5 SHEQ Questions (pre-shift briefing, housekeeping, quality, H&S, environmental near misses).',
      'Attach Camera or Gallery photos, capture a Digital Signature on the pad, and click Save Shift Report (automatically stores in Saved Reports too).',
      'Export directly to Shift Report PDF or editable Word (.docx), or use Move Report to transfer a draft to another project.',
    ],
    options: [
      {
        name: 'Auto Shift Hours (Incl. Overnight)',
        details:
          'Computes hours worked automatically from Start and Finish times even when finishing past midnight.',
      },
      {
        name: 'Duplicate / New / Move Report',
        details:
          'Duplicate yesterday’s shift report to carry over crew and site metadata, or Move Report cleanly to another project.',
      },
      {
        name: 'Export Word (.docx) & PDF',
        details:
          'Generates branded PDF and editable Word documents with crew tables, SHEQ answers, signature image, and compressed photo appendix.',
      },
    ],
    tips: [
      'Every saved or exported Shift Report is also archived automatically under Saved Reports for offline retrieval.',
    ],
  },
  {
    id: 'project_reports',
    title: 'Project Report Builder',
    category: 'Reporting & Archive',
    overview:
      'Generates complete, deliverable engineering reports (Weekly, Monthly, or Post-Survey) directly from your active project data — including a custom Front Cover, dynamic List of Contents, auto-generated Executive Summary, KPI strip, data tables, high-resolution charts, site photos, conclusions, and sign-off block.',
    workflow: [
      'Choose Report Type (Weekly, Monthly, or After Survey) and configure Cover Metadata, reporting period, approval names, and company logo.',
      'Select which populated instrumentation modules to include — the Executive Summary and Contents update automatically from your selection.',
      'Open 2. Review & Amend Data to edit the Executive Summary, Key Findings, Recommendations, section narratives, or individual table cells/rows before finalizing.',
      'Open 3. Preview & Export to inspect the cover, table of contents, and rendered charts, then download as PDF (with automatic page numbers) or editable Word (.docx).',
    ],
    options: [
      {
        name: 'Weekly / Monthly / Post-Survey Modes',
        details:
          'Automatically sets report title framing, reference numbering, and suggested date window based on the latest logged survey.',
      },
      {
        name: 'Dynamic Executive Summary',
        details:
          'Synthesizes scope, alert counts, warning counts, and peak movement summaries strictly from your currently selected modules. Fully editable before export.',
      },
      {
        name: 'Inline Data & Row Amendments',
        details:
          'Review every generated data table, correct labels or values inline, or uncheck individual rows to omit them without altering raw field logs.',
      },
      {
        name: 'Deliverable PDF & Word (.docx)',
        details:
          'Produces print-ready PDF deliverables (with exact two-pass Contents page numbers) and editable Word documents completely offline, automatically archived in Saved Reports.',
      },
    ],
    tips: [
      'Use Sync Live Data anytime after logging new readings or editing boreholes to pull fresh measurements into the report builder.',
      'Uncheck any optional section component (e.g. Site Photos or Sign-Off) on Step 1 for concise single-survey verification sheets.',
    ],
  },
  {
    id: 'reports',
    title: 'Saved Reports',
    category: 'Reporting & Archive',
    overview:
      'Offline browser archive (stored locally in IndexedDB) capturing every Shift Report, VWP Report, MagEx Report, Schematic, Graph, Excel workbook, and JSON backup you generate.',
    workflow: [
      'Browse all stored exports or filter by category (Shift Reports, VWP Reports, MagEx Reports, Schematics, Graphs, Excel, Backups).',
      'Use the search box to filter instantly by filename, project name, or borehole ID.',
      'Click Preview on PDFs or PNG images to inspect full-screen inside the app, or Download/Share to send files off the device.',
    ],
    options: [
      {
        name: 'Category Filter & Search',
        details:
          'Narrows archived deliverables by report type, project, or borehole.',
      },
      {
        name: 'In-App Preview & Delete',
        details:
          'View PDFs/PNGs offline without external apps and manage local IndexedDB storage size.',
      },
    ],
    tips: [
      'Files stay inside your device browser even with zero signal underground; export periodic backups if clearing browser site data.',
    ],
  },
  {
    id: 'backup',
    title: 'Backup & Sync',
    category: 'Reporting & Archive',
    overview:
      'Offline-first backup hub combining private Firebase Cloud Sync with portable .json device transfers, single-project Excel exports, and PWA installation. All projects save locally first so Android and web continue running 100% offline underground.',
    workflow: [
      'Sign in with Google inside Firebase Cloud Backup & Sync to back up all projects (or just the active project) to your private Firestore account.',
      'Enable Auto-backup when online to automatically queue offline field changes and sync them cleanly once signal returns.',
      'On another phone, tablet, or desktop, sign in with the same Google account and click Restore & Merge All (or restore an individual project) to combine cloud data with local work.',
      'Use Export All Data (.json) anytime for an offline file snapshot or air-gapped device transfer.',
    ],
    options: [
      {
        name: 'Firebase Cloud Sync (Offline-First)',
        details:
          'Splits each project cleanly by engineering module under your private Google account. Works seamlessly alongside offline localStorage—never blocks app startup or field logging when signal is unavailable.',
      },
      {
        name: 'Auto-Backup When Online',
        details:
          'Debounces changes and automatically uploads pending offline edits once internet connectivity returns.',
      },
      {
        name: 'Merge vs Replace Restore / Import',
        details:
          'Merge keeps existing local projects/boreholes and adds missing records from cloud or .json; Replace mirrors the cloud backup or file exactly.',
      },
      {
        name: 'Export Active Project (.json), Excel & Offline PWA',
        details:
          'Exports either the entire workspace or just the active project (.json), plus MagEx readings to Excel. On Android APK builds, files save natively to Downloads/Geotechnical Installation Tool and open the native Share sheet; on Windows desktop, native Save dialogs appear with matching file filters.',
      },
      {
        name: 'Android Microphone & Camera Permissions',
        details:
          'If Android denies microphone or camera access for Voice Notes or Photo Capture, use the in-app Open Android App Permissions button to jump directly to Android App Settings and re-enable access.',
      },
    ],
    tips: [
      'If a module contains very large embedded photos/maps exceeding Firestore document limits, the cloud backup safely skips only oversized media while keeping full photos intact on your device.',
      'Offline .json export always includes 100% of photos and drawings for full local archiving.',
    ],
  },
  {
    id: 'changelog',
    title: 'Changelog',
    category: 'App Information',
    overview:
      'Complete chronological release log listing new engineering modules, calculation refinements, export upgrades, and bug fixes across revisions.',
    workflow: [
      'Check the latest revision number at the top to confirm which features and fixes are running in your workspace.',
      'Open Menu & Projects → Show / Hide Tabs to hide unused modules from your sidebar tree for a cleaner field layout.',
    ],
    options: [
      {
        name: 'Added / Changed / Fixed Lists',
        details:
          'Summarizes every revision’s additions and fixes in plain engineering language.',
      },
    ],
    tips: [
      'On desktop or Android app builds, use the Header Updates button to check for newer releases.',
    ],
  },
  {
    id: 'inclinometers',
    title: 'Inclinometers (Installation, Manual Probe & IPI)',
    category: 'Borehole Monitoring',
    overview:
      'Complete vertical inclinometer lifecycle workspace covering casing installation, geotechnical bentonite-cement grout calculations (Mikkelsen / RST / Geokon presets), groove azimuth compass alignment, manual traversing probe CSV uploads with A0/A180 & B0/B180 checksum QA, bottom-up cumulative lateral displacement profiles, and In-Place Inclinometer (IPI) automation strings.',
    workflow: [
      'Add an inclinometer borehole (or click Load Sample Inclinometer to inspect BH-INC-01 with 3 manual surveys and a 7-sensor IPI string).',
      'Under Installation & Grout, record borehole depth, casing OD (70 mm or 85 mm), coupling type (Flush Quick-Connect / Snap-Lock / Riveted), base fixity socket length, A+ groove compass azimuth, geological strata, grout mix batch log, site diary, and photos.',
      'Under Manual Probe & CSV, upload raw probe CSV files (RST Digital, Geokon GK-604D, Digitilt DataMate, or Sisgeo) or download the built-in template CSV. Designate the baseline survey and review Checksum QA flags.',
      'Inspect Cumulative ΔA / ΔB displacement, Incremental Shear Zone, Checksum QA, and Compass-Rotated Polar Vector Plan charts.',
      'Under IPI Automation, configure the sensor chain (depth, gauge length, serial, wireless Node Serial & Channel Number, Gateway), record tilt epochs, and export full PDF or Word (.docx) reports.',
    ],
    options: [
      {
        name: 'Geotechnical Grout Presets (Mikkelsen / RST / Geokon)',
        details:
          'One-click verified water:cement:bentonite ratios for Stiff/Medium Soils (2.5:1:0.30, ~350 kPa), Soft/Compressible Clays (5.5:1:0.45, ~30–50 kPa), and Rock/Diaphragm Wall Sockets (1.8:1:0.15). Always mix water + cement first before slowly adding bentonite.',
      },
      {
        name: 'A+/B+ Groove Compass Alignment',
        details:
          'Set the A+ groove compass azimuth (0–359°); B+ is automatically oriented 90° clockwise. Both the borehole schematic rosette and the Polar Vector Plan rotate to true North.',
      },
      {
        name: 'Manual Probe CSV Auto-Parser & Checksum QA',
        details:
          'Auto-detects Depth, A0, A180, B0, and B180 columns across major probe formats, validates face-error checksums (A0+A180, B0+B180), and flags readings exceeding tolerance.',
      },
      {
        name: 'IPI Automation Chain & Node/Channel Tracking',
        details:
          'Supports bottom-up (fixed base) or top-down (fixed head) cumulative integration for MEMS/VW IPI chains, recording each sensor’s Node Serial Number, Channel Number, and Gateway ID.',
      },
    ],
    formulasOrRules: [
      'Bias-corrected difference: ΔA_raw = (A0 − A180) / 2   and   Checksum = A0 + A180',
      'Incremental displacement (mm): δ_i = L · sin(θ_i) · 1000  (or Δ_raw / K_probe · L · 1000 for raw counts)',
      'Cumulative displacement (bottom-up from fixed toe): C_k = Σ_{i=bottom}^{k} δ_i',
      'Resultant lateral displacement: R = √(ΔA² + ΔB²)  at true bearing Az = (Az_A+ + atan2(ΔB, ΔA)) mod 360°',
    ],
    tips: [
      'Socket the casing at least 2.0–3.0 m into competent stable ground below the deepest expected slip surface so bottom-up integration has a true zero-displacement reference.',
      'Always fill casing with clean water during tremie grouting to counteract uplift buoyancy and prevent casing collapse.',
    ],
    subTopics: [
      {
        id: 'installation',
        label: 'Installation & Grout',
        summary:
          'Record casing geometry, 70/85 mm ABS/Al specs, A+ groove compass bearing, verified grout mixes, chronological site diary, and installation photographs.',
        steps: [
          'Enter Borehole Depth, Casing Bottom Depth, Base Fixity Socket, and A+ Groove Azimuth.',
          'Select a verified grout preset in the Grout Calculator and log each pumped batch in the Site Diary.',
          'Capture casing alignment, tremie grouting, and protective lockable cap photos.',
        ],
        options: [
          {
            name: 'Live Borehole Schematic, Zoom, 3D Strata View & Rosette',
            details:
              'Zoom the schematic independently with readable, non-overlapping text scaling, inspect grooved casing, coupling joints, base fixity socket, IPI overlay, and compass groove orientation, or open 3D Strata View for an interactive cutaway geological block with PNG export. Reports automatically include casing sections and grout materials used.',
          },
        ],
      },
      {
        id: 'manual_surveys',
        label: 'Manual Probe & CSV',
        summary:
          'Upload two-pass (0° / 180°) traversing inclinometer probe CSV surveys, run checksum QA, compare against baseline, and inspect displacement charts.',
        steps: [
          'Click Upload Probe CSV (or Load Sample CSV) and confirm reading unit type (Raw Counts, sin θ, Degrees, or mm/m).',
          'Set the baseline survey and review Checksum QA flags before accepting the survey.',
          'Switch between Cumulative ΔA/ΔB, Incremental Shear Zone, Checksum QA, and Polar Vector charts.',
        ],
        options: [
          {
            name: 'Probe Unit Conversion',
            details:
              'Supports Metric 20,000 / 25,000 raw counts, sin(θ), degrees, and mm/m formats with customizable probe wheelbase L (default 0.5 m).',
          },
        ],
      },
      {
        id: 'ipi_automation',
        label: 'IPI Automation',
        summary:
          'Design and monitor automated In-Place Inclinometer sensor chains with Node Serial, Channel Number, Gateway, and tilt epoch profiles.',
        steps: [
          'Enable IPI Automation and enter Gateway Serial Number, manufacturer, and reference fixity (Bottom-Up or Top-Down).',
          'Add each IPI sensor with depth, gauge rod length, serial number, Node Serial Number, and Channel Number.',
          'Log tilt epochs (in degrees or mm/m) to compute real-time cumulative profiles and resultant vectors.',
        ],
        options: [
          {
            name: 'Bottom-Up vs Top-Down Fixity',
            details:
              'Select Bottom-Up when the deepest sensor sits in stable ground, or Top-Down when referenced to a surveyed top collar prism.',
          },
        ],
      },
    ],
  },
  {
    id: 'strain_gauges',
    title: 'Strain Gauges (All 7 Types, Schematics & Readings)',
    category: 'Structural Monitoring',
    overview:
      'Comprehensive geotechnical and structural strain gauge workspace supporting all 7 field sensor types — Arc-Weldable VW, Spot-Weldable VW, Concrete Embedment VW, Sister Bar / Rebar VW, Surface-Mount Bolted VW, Electrical Resistance Foil (Quarter/Half/Full Wheatstone Bridge), and Fiber Optic (FBG) — with dynamic per-type technical drawings, QA checklists, thermal correction, stress computation, site photos, and custom drawing uploads.',
    workflow: [
      'Click Add Strain Gauge and select from the 7 verified strain gauge types (or click Load Sample Gauges to explore an Arc-Weldable prop gauge and a Sister Bar diaphragm wall gauge).',
      'Fill in structural element, orientation, substrate material (auto-populates thermal expansion α_substrate and Young’s Modulus E), gauge length, calibration factors (G, B), zero baseline, and wireless Node Serial / Channel / Gateway.',
      'Complete the verified type-specific Installation QA Checklist and review the live Technical Installation Schematic.',
      'Log readings under Readings & Microstrain (auto-syncs Hz ↔ Digits for VW, converts mV/V for Foil, or Δλ nm for FBG) to inspect Load Microstrain, Thermal Correction, Stress (MPa), and trend charts.',
      'Attach installation site photographs and project CAD/PDF structural drawings, then export full PDF or Word (.docx) installation and monitoring reports.',
    ],
    options: [
      {
        name: 'All 7 Verified Strain Gauge Types',
        details:
          'Covers Arc-Weldable VW (Geokon 4000 / RST VWSG-A), Spot-Weldable VW (4150), Embedment Concrete VW (4200), Sister Bar / Rebar VW (4911), Surface-Mount Bolted VW, Foil Resistance (120Ω/350Ω Wheatstone Bridge), and Fiber Optic FBG (1550 nm Bragg grating).',
      },
      {
        name: 'Dynamic Per-Type Engineering Schematics',
        details:
          'Automatically draws the exact cross-section installation detail for the chosen gauge type (fillet welds, staggered spot welds, concrete rebar cage, 40d sister bar laps, epoxy studs, 3-layer moisture seal + Wheatstone bridge, or FBG optical bend radius) with a live title block.',
      },
      {
        name: 'Thermal Expansion Mismatch Correction',
        details:
          'Applies ΔT × (α_gauge − α_substrate) automatically so load-induced strain is cleanly separated from differential thermal expansion (critical for steel VW gauges embedded in concrete).',
      },
      {
        name: 'Site Photos & Custom CAD/PDF Drawings',
        details:
          'Capture installation photos directly with the camera or attach PNG/JPG/SVG/PDF structural drawings that embed straight into the PDF report.',
      },
    ],
    formulasOrRules: [
      'Vibrating Wire: Digits R = f² / 1000;   Apparent με = (R₁ − R₀) × G × B',
      'Foil Wheatstone Bridge: με = (4000 / GF)·(mV/V) [Quarter], (2000 / GF) [Half], (1000 / GF) [Full]',
      'Fiber Optic FBG: με = (λ₁ − λ₀) × 1000 / sensitivity_(pm/με)   (typically ~1.2 pm/με at 1550 nm)',
      'Thermal Correction: Load με = Apparent με + (T₁ − T₀) × (α_gauge − α_substrate)',
      'Elastic Stress: σ (MPa) = E (GPa) × Load με × 10⁻³   (+ Tension / − Compression)',
    ],
    tips: [
      'Never arc-weld mounting blocks with the live vibrating wire gauge installed — use the dummy spacer bar and let steel cool to ambient first.',
      'Install strain gauges in opposing pairs (top/bottom flange or opposite rebar faces) to resolve axial thrust vs bending moment.',
    ],
  },
  {
    id: 'sensor_register',
    title: 'Installed Sensors Register',
    category: 'Workspace Overview',
    overview:
      'Centralized master register of every installed instrument across all projects — VWP piezometers, inclinometers, IPI tilt sensors, strain gauges, MagEx/IPX extensometers, and Tell-Tale crack meters — showing serial numbers, paired node/channel IDs, depth, install date, and latest readings.',
    workflow: [
      'Use the Search box or Instrument Type, Project, Location, and Readings filters to narrow down the register.',
      'Click any sensor row or mobile card to switch directly to that project, open the matching instrument tab, and focus the exact sensor or borehole.',
      'Use Export CSV to download the currently filtered sensor list for site schedules or client handovers.',
    ],
    options: [
      {
        name: 'Table & Card Views + Multi-Filter Chips',
        details:
          'Switch between full multi-column Table view and mobile-friendly Card view. Filter simultaneously by Instrument Type, Project, Location/Structure, Reading status, and free-text search (matches ID, S/N, Node/Channel, Gateway, and notes).',
      },
      {
        name: 'Click-to-Open Deep Navigation',
        details:
          'Clicking any sensor automatically switches to its project and navigates straight to the matching borehole, inclinometer, strain gauge, VWP card, or crack meter.',
      },
      {
        name: 'Filtered CSV Export',
        details:
          'Exports exactly the rows currently shown in the register with full serial number, node/channel, depth, installation date, and latest reading columns (supported on Web, Windows, and Android).',
      },
    ],
    tips: [
      'Use the Current Project Only toggle in the header when you want to audit just the active site without losing the cross-project view.',
      'Sort by Latest Reading to quickly check which instruments were monitored most recently and which still need baseline readings.',
    ],
  },
  {
    id: 'materials',
    title: 'Materials & Suppliers Finder',
    category: 'Procurement & Consumables',
    overview:
      'Search verified industrial distributors and specialist geotechnical suppliers for logger batteries (e.g. Saft LS14500, LSH20, LS33600), inclinometer ABS casing, bentonite pellets, tremie pipe, enclosures, and instrumentation cable — comparing live web prices, availability, and direct supplier pages in one place.',
    workflow: [
      'Choose your buying region (UK £, EU €, US $, or Global) and tap a Common Site Material preset or type any product name or part number.',
      'Compare returned verified distributors and geotechnical specialists by listed price, unit/pack size, and stock status — filter by supplier type, toggle Table/Card view, or sort by lowest price.',
      'In standalone Windows/Android apps or offline mode, direct verified supplier search buttons (RS Components, Farnell/Newark, Mouser, DigiKey, Google Shopping) launch straight in your browser.',
      'Open the Reorder List tab to adjust quantities, mark items Ordered, copy the formatted order list, or export a CSV for purchasing.',
    ],
    options: [
      {
        name: 'Quick Site Presets & Recent Searches',
        details:
          'One-tap buttons for frequently replaced geotechnical consumables such as Saft 3.6V lithium cells, 70mm ABS inclinometer casing, bentonite pellets, tremie pipe, and IP67 enclosures.',
      },
      {
        name: 'Verified Web Sources & Direct Supplier Links',
        details:
          'Displays live web sources retrieved on the hosted web app, and provides direct distributor search links whenever running offline or inside standalone Windows/Android installers.',
      },
      {
        name: 'Site Reorder List & CSV Export',
        details:
          'Saves items locally per project with quantities, SKU/part numbers, estimated cost, and supplier links — ready to copy into an email/PO or export to CSV via native Windows/Android save flows.',
      },
    ],
    tips: [
      'Include exact part numbers (e.g. "Saft LS14500 CNA" for axial leads vs standard button top) to get the closest price and stock matches.',
      'Specialist geotechnical items like inclinometer casing or vibrating wire cable are often quote-only — use the direct supplier link to request a project quote.',
    ],
  },
];

export function getGuideSpec(id: GuideTopicId): SectionGuideSpec {
  return (
    SECTION_GUIDES.find((g) => g.id === id) ?? SECTION_GUIDES[0]
  );
}
