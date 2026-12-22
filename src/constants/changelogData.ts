export interface ChangelogEntry {
  revision: number;
  version: string;
  date: string;
  title: string;
  added?: string[];
  changed?: string[];
  fixed?: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    revision: 26,
    version: '1.26',
    date: '2026-12-22',
    title: 'Inclinometers, Strain Gauges, 3D Strata Cutaway, Sensor Register, Materials Finder & Android/Windows Parity',
    added: [
      'Inclinometers Section (3 Integrated Sub-Views): full geotechnical inclinometer workflow stored per project with starter sample borehole data, backed up to JSON and Firebase Cloud Sync.',
      'Inclinometer Installation, Grout Calculator & Site Diary: configure 70 mm or 85 mm grooved ABS casing (Quick-Lock, Snap-Seal, or Telescopic), borehole depth, GL (mAOD), TOC stick-up, base fixity socket, interactive A+/A- & B+/B- groove azimuth compass rosette, geological strata, isolated zoomable borehole schematic SVG (scaling text cleanly without overlap), cement-bentonite grout calculator with verified soil-stiffness presets & mixing sequence guide, casing & materials usage summary in reports, site diary, site photos, and PDF/Word (.docx) installation reports.',
      'Manual Inclinometer Probe & CSV Upload: upload biaxial probe CSV files (RST Digital MEMS, Geokon GK-604D, Slope Indicator Digitilt, Sisgeo — auto-detecting Depth, A0, A180, B0, B180 headers, gauge length, and probe scale factor), download a sample CSV template, verify QA/QC Checksums (A0 + A180, B0 + B180), compute bias-corrected incremental & bottom-up cumulative displacement (A-axis, B-axis, Resultant, Change vs Baseline), inspect interactive A/B Cumulative, Incremental, Checksum QA & Polar Trajectory charts, and export PDF/CSV/Word reports.',
      'IPI Automation (In-Place Inclinometers): configure fixed strings of linked biaxial MEMS/VW tilt sensors inside grooved casing with Sensor Serial, Depth, Gauge Length, Wireless Node Serial Number + Channel Number, Gateway Serial Number, RS-485 bus address, baseline/zero tilt readings, temperature, alert thresholds, multi-epoch cumulative IPI profile charts, and interactive IPI chain schematic.',
      'Strain Gauges Section (All 7 Geotechnical & Structural Types): Arc-Weldable VW, Spot-Weldable VW, Embedment Concrete VW, Sister Bar / Rebar VW, Surface-Mount Bolted/Clamp-On VW, Foil Electrical Resistance (Quarter/Half/Full Wheatstone Bridge), and Fiber Optic (FBG) strain gauges.',
      'Verified Strain Gauge Engineering Math, Installation Drawings & Photos: interactive SVG technical installation cross-section schematic tailored to each gauge type, verified surface-prep & mounting checklist, Vibrating Wire microstrain & thermal expansion correction calculator with optional Young’s Modulus stress estimate (MPa), Node Serial Number + Channel Number & Gateway tracking, live monitoring trend chart, site photo gallery, custom drawing/PDF upload, and PDF/Word (.docx) report export.',
      '3D Geological Strata Cutaway Block Viewer (VWP, MagEx & Inclinometer): click "3D Strata View" inside any borehole Geological Strata Log to inspect a procedural 3D cross-section block textured by actual logged lithology and depths, complete with multi-part casing, couplings, TOC headworks, grout/filter zones, bentonite seals, spider magnets/datum rings, VWP tips, IPI tilt sensors, Cutaway / Section / X-Ray / Solid modes, Explode slider, Labels toggle, camera presets, and cross-platform PNG export.',
      'Installed Sensors Register (Table & Card Views): centralized register listing every installed instrument across all projects with S/N, Node/Channel, Gateway, depth, install date, and latest reading. Includes multi-filters, deep click-to-open navigation to the exact project/sensor, Table vs Card view switcher, and filtered CSV export.',
      'Materials & Suppliers Finder: search verified industrial and geotechnical distributors for logger batteries (e.g. Saft LS14500, LSH20, LS33600), inclinometer casing, bentonite pellets, tremie pipe, and enclosures; manage a local per-project Reorder List with CSV export. Automatically offers direct verified supplier search links in standalone Windows/Android or offline modes.',
      'Export Active Project (.json) in Backup & Sync, plus permanent Android build guards (scripts/check-android-deps.mjs, scripts/configure-android.mjs, and scripts/verify-android-apk.mjs).',
      'Project Report Builder & User Guide Integration: Inclinometers, Strain Gauges, 3D Strata Cutaway, Installed Sensors, and Materials & Suppliers are fully documented in the in-app Guide and downloadable PDF/Word User Guides.',
    ],
    changed: [
      'Moved Installed Sensors and Materials & Suppliers to the bottom of the navigation tree right before Backup & Sync and Changelog (matching Workspace Tab Settings and User Guide order).',
      'Removed duplicate Guide buttons in sections where a Section Guide button already displayed identical guidance.',
      'Aligned Windows desktop packaging (v1.26.0) with CSV save-dialog filters, external link browser guards, and media permission checks.',
      'Created a full backup snapshot of Revision 25 (v1.25) prior to upgrading to Revision 26 (v1.26).',
      'Extended Firebase Cloud Sync module schema and Firestore security rules to include Inclinometers and Strain Gauges modules while remaining 100% offline-first.',
    ],
    fixed: [
      'Android APK Microphone & Voice Notes Permission: added native Android RECORD_AUDIO runtime permission handling (NativeVoicePlugin.java), Android 11+ SpeechRecognizer <queries>, and "Open Android App Permissions" + "Retry Microphone" buttons across MagEx Reading Entry, MagEx Installation, IPX Installation, and Camera Capture.',
      'Android Continuous Voice Recognition (Android Error 11): hardened NativeVoicePlugin.java to detach and destroy each SpeechRecognizer instance immediately after an utterance, pass calling-package metadata, apply a clean restart cooldown, and automatically recover from ERROR_SERVER_DISCONNECTED (code 11), ERROR_TOO_MANY_REQUESTS (code 10), and transient recognizer busy/client errors without dropping continuous voice command sessions.',
      'Borehole Tree Navigation & Workspace State Sync: clicking or creating a borehole in the sidebar while viewing Tell Tale / Crack Meters, Inclinometers, Strain Gauges, Manual Monitoring, DCP-CBR, Reports, Installed Sensors, Materials, Backup, Changelog, or Import Excel now switches straight to that borehole’s matching workspace; also cleared stale Installed Sensors focus targets, fixed VWP sidebar badges outside the VWP tab, synced Excel Import & Sensor Register project filters on project switch/delete, and isolated Reading Entry table confirmation state per borehole.',
      '3D Geological Strata Cutaway View (Real Input Only): removed fabricated default soil/clay/bedrock preview layers when a borehole has no logged strata or unlogged depth intervals; the 3D viewer and PNG export now strictly display actual entered strata alongside real borehole casing, grout zones, and sensors, rendering any unlogged interval as a clean neutral drafting block.',
      'Android APK Excel, Project File & Backup Exports: bundled official Capacitor 9 plugins (@capacitor/core, @capacitor/filesystem, @capacitor/share, @capacitor/browser) with native MediaStore Downloads saving and Share sheet (NativeFileExportPlugin.java), routed all CSV/JSON/Excel/PDF/Word/PNG exports through the unified exporter, broadened Android-safe file picker accept filters, and added automated CI APK verification.',
      'GitHub Actions CI & Packaging: aligned Android APK and Windows desktop workflows to Node.js 24 for Capacitor 9 & Firebase SDK compatibility, resolved Cloud Run deployment stability, and added direct verified supplier search links when offline or standalone.',
    ],
  },
  {
    revision: 25,
    version: '1.25',
    date: '2026-12-13',
    title: 'DCP-to-CBR Geotechnical Converter & Manual Monitoring — Tunnel Monitoring (3D/2D, Cross-Sections, Prisms & Tiltmeters)',
    added: [
      'DCP to CBR Converter Workspace Tab (Tree Module): converts Dynamic Cone Penetrometer field Blows vs. Depth logs into estimated CBR (%) using verified empirical formulas (TRL Road Note 31, USACE/ASTM D6951, ASTM CL/CH Clays, Kleyn 1975 CSIR, and Kleyn & van Heerden 1983 TMH6), Powell/TRL Resilient Modulus (Mr = 17.6·CBR^0.64 MPa), DSN800, weighted mean CBR, quick single-reading calculator, and DN-to-CBR lookup table.',
      'Side-by-Side Interactive DCP Plots & Automatic Layer Detection: Cumulative Blows vs. Depth graph with WinDCP/UK DCP piecewise linear slope-change breakpoint detection (plus manual boundary pinning) beside a stepped Estimated CBR (%) vs. Depth profile highlighting soft pockets beneath stiff crusts.',
      'DCP Multi-Format Reports with Company Logo: export formatted engineering reports to Excel (.xlsx), PDF (.pdf), and Word (.docx) with custom uploadable or default Company Logo top-right and embedded side-by-side high-DPI charts.',
      'Manual Monitoring -> Tunnel Monitoring: interactive Three.js 3D Tunnel Viewer (ribbed cast-iron lining rings, trackbeds, twin rails, Left/Right station platform decks, and clickable monitoring sections) paired with a synchronized 2D clickable Plan view.',
      'Auto-Recognition (-A to -G) & Editable Cross-Section Profiles: automatically detects chainage + -A..-G prism IDs (and tiltmeters), places them onto Running Tunnel, Platform Left, or Platform Right cross-section schematics, computes horizontal/3D convergence chords and Track Cant (CA), colors icons/boxes by Alert thresholds, and prints editable Tunnel Headers + Company Logo across all sketches and convergence graphs.',
      'Dual Prism & Tiltmeter Support + Filtered Icon Pickers: distinct circular Prism vs. rectangular MEMS Tiltmeter icons placed without overlapping labels, Both / Prisms Only / Tiltmeters Only visibility toggle, manual drag/click placement, and dedicated filtered assignment pickers (Prisms Only or Tiltmeters Only grouped by tunnel with "Hide already assigned" toggle).',
    ],
    changed: [
      'Updated app version to 1.25 (Revision 25) and Windows/Android installer version to 1.25.0.',
    ],
  },
  {
    revision: 24,
    version: '1.24',
    date: '2026-12-12',
    title: '3D Surveys Georeferenced Sketch Background, Position Monitoring Matrix & Multi-Set Lateral / Perpendicular Toggles',
    added: [
      'Georeferenced Sketch Background & 2-Point Map Aligner (3D Surveys): display uploaded sketches directly beneath Easting/Northing prisms, Total Station setups, sight lines, and wall lines on the Point & Setup Map, aligned via the interactive 2-Point Aligner (tap coordinates or snap to uploaded prisms/setups and sketch points) with opacity, Boost CAD contrast, and Fit Sketch controls.',
      '3D Position Monitoring Matrix (Base + Last 3 Sets): upgraded the 3D Monitoring table, A4 Landscape PDF Report section, and formatted Excel ("3D Position Monitoring" sheet with merged headers, borders, and top-right Company Logo) to display Average Base readings plus up to the last 3 survey sets with Target Readings, Diff to base (mm), Diff to previous (mm), and a dedicated Export Table (.xlsx) button.',
      'Independent Display Toggles Across All Visible Sets: added Show / Hide Coordinates, Lateral Movement: ON / OFF, and Perpendicular: ON / OFF toggles (alongside dedicated (i) formula buttons). When Lateral or Perpendicular is enabled, Lat and Perp columns now appear under Diff to base (mm) for EVERY displayed survey set in the UI table, PDF report, and Excel export.',
      'No-Reading Reason Notes (Instead of Missing Coordinates): record presets like "Prism obstructed" or custom reasons during Field Quality Check / Entry, Excel epoch imports, or directly by clicking missing cells in the 3D Position Monitoring table; notes display cleanly across merged coordinate cells in the UI, Excel workbook, and PDF report.',
      'Customizable PDF Report Section Chooser: clicking PDF Report opens a section picker to choose Summary Metadata, Map/Sketch, Displacement Graphs (per axis), Displacements Summary, Formula Reference, Landscape 3D Position Monitoring Matrix (with Coordinate/Lat/Perp toggles), and Chronological Survey Dates History.',
    ],
    changed: [
      'Automatically omits redundant Diff to previous (mm) columns on the first target set immediately following Average Base readings.',
      'Updated app version to 1.24 (Revision 24) and Windows/Android installer version to 1.24.0.',
    ],
  },
  {
    revision: 23,
    version: '1.23',
    date: '2026-12-10',
    title: '3D Surveys Lateral & Perpendicular Movement, Wall Lines, Per-Structure Graphs & Formula Verification',
    added: [
      'Lateral Movement & Bearing (3D Surveys): automatically calculates horizontal resultant movement L = sqrt(dE^2 + dN^2) in mm and compass bearing across the 3D Monitoring table, Field Quality Check, Map & Sketches (toggleable scaled horizontal arrows + inspector readout), Excel workbooks, and PDF reports.',
      'Structure / Wall Reference Lines & Perpendicular Movement: draw wall lines directly on the 3D map with 2-point picking (snapping to prisms or free coordinates) or enter Start/End Easting & Northing coordinates, assign entire prism Sets or individual Prisms, flip the normal direction, and define custom "+" and "-" sign convention meanings (rendered live on the map with solid "+" and dashed "-" normal indicators). Computes signed Perpendicular Movement (dE·nE + dN·nN) vs Baseline and Previous across tables, Quality Check, Map Inspector, Excel exports, and PDF reports.',
      'Per-Structure Displacement Graphs (E, N, Elevation, Lateral & Perpendicular): switch between Combined Graph and Grouped by Structure (with per-wall/area filters and quick "E, N & Elev" or "All 5 Axes" presets) to generate monitoring-report-ready separate E, N, and Elevation graphs for each retaining wall or area.',
      'Editable Graph Titles, Axis Labels & Top-Right Company Logo: customize Graph Title (supporting {structure}, {axis}, and {project} placeholders), Vertical (Y) Axis Text, Horizontal (X) Axis Text, and toggle the Company Logo in the top-right corner across on-screen SVG charts, PNG downloads, and PDF reports.',
      'Formula Verification (i) Info Buttons: added clickable info buttons directly beside the Lateral and Perpendicular table headers in both the 3D Monitoring table and Quality Check table to display the exact equations, unit normal vectors, active wall "+"/"-" sign conventions, and a one-click Copy Formulas for Client button.',
    ],
    changed: [
      'Upgraded 3D Surveys Map & Sketches pinch-zoom and responsive Point ID sizing so prism IDs remain crisp and legible when zooming in on dense monitoring arrays.',
      'Extended 3D Surveys Excel exports (Overview & Setups, Displacements Summary, Lateral (mm), and Perpendicular (mm) sheets) and PDF report tables/charts with Lateral, Perpendicular, and per-structure chart support.',
      'Updated app version to 1.23 (Revision 23) and Windows/Android installer version to 1.23.0.',
    ],
  },
  {
    revision: 22,
    version: '1.22',
    date: '2026-12-07',
    title: 'Manual Monitoring 3D Surveys & Live Field Levelling Survey Run',
    added: [
      'Manual Monitoring -> 3D Surveys Section: complete 3D prism & Total Station monitoring module stored per project alongside Levelling, including an interactive 2-setup / 9-prism example job and Move to Project (Merge or Replace) if created in the wrong project.',
      'Point & Setup Coordinate Map + Multi-Sketch Switcher: upload and flip between multiple previous survey sketches (PNG, JPG, WebP, SVG, or Page-1 PDF, no alignment required), or view the true Easting/Northing coordinate plan with toggles for Point IDs, Setup IDs, and Sight Lines plus 1-tap Setup-to-Prism assignment.',
      '3-Axis Displacement Graphs (E, N & Elevation): inspect Easting (E), Northing (N), and Elevation (Z) movement across survey epochs (Δ Base mm, Δ Prev mm, or Coordinate m) with Set, Point, and Survey Set toggles, trigger lines, zoom, and PNG export.',
      'Prefix-to-Dot Field Quality Check & Total Station Entry: pre-fills every coordinate cell up to the decimal dot (e.g. "532402.") so surveyors only type the last 3–4 digits (with full editing, ±1 m rollover helper, wrong-point detection, and instant ΔE / ΔN / ΔElev vs Base and Previous in mm).',
      '3D Surveys Excel Import/Export & PDF Report: import prism points (including Setup columns) and multi-date/wide survey sets from Excel, export either Recent Survey or All Surveys to Excel, and generate PDF reports with map snapshot, E/N/Elevation graphs, and Base/Survey dates at column tops.',
      'Live Field Survey Run Mode (Manual Monitoring -> Levelling): enter level readings point-by-point while walking the survey run, launched directly from the 3D Site & Ground toolbar or Survey Epochs list (including a "Continue" action on saved runs), with instant Δ vs Baseline & Δ vs Previous feedback and wrong-point matching.',
    ],
    changed: [
      'Replaced the old static manual levelling survey form with the interactive Field Survey Run card and mobile/tablet Run Checklist.',
      'Updated app version to 1.22 (Revision 22) and Windows/Android installer version to 1.22.0.',
    ],
  },
  {
    revision: 21,
    version: '1.21',
    date: '2026-12-06',
    title: 'Levelling Project Tools, High-Contrast Maps, Tab Settings & Android GitHub Updates',
    added: [
      'Workspace Tree Tab Settings: added a "Show / Hide Tabs" button inside the Menu drawer (under Workspace Mode) so engineers can toggle unneeded modules on or off without removing any saved data.',
      'Android GitHub App Updates: added automatic startup checks and a top-bar "Updates" dialog in the Capacitor Android app to check GitHub Releases, configure the repository, and download new .apk builds directly — paired with a new GitHub Actions Android APK workflow (.github/workflows/build-android.yml).',
      'Move Levelling Data to Another Project: added a "Move to Project" control in the Levelling Project Bar (with Merge or Replace options if the target project already contains points) while keeping MagEx, VWP, and Shift Report records untouched.',
      'Direct Levelling Project Bar & Site Reference Lines: create new projects, switch between saved levelling projects, clear levelling data without affecting MagEx/VWP boreholes, remove unused projects, and draw site reference lines (retaining walls, tunnel axes) plus connected set polylines directly on the sketch.',
      'Background Map Preview & Explicit Accept Flow: staged thumbnail preview with freely editable Min/Max Easting & Northing inputs, World File (.pgw/.jgw/.wld) support, "Fit to Points Extent", and clear "Accept & Show on 3D Sketch" / "Accept (Stay Here)" confirmation buttons.',
      'Background Map Contrast & Visibility Controls: added a "Boost CAD Line Contrast" option to darken thin AutoCAD/PDF linework, raised default drawing opacity to 100%, added a quick "BG Map" toggle and a "Ground Opacity" slider so background plans stay clear beneath the 3D heatmap surface.',
      'Multiple Saved Background Layers & 3D Switcher: store more than one background layer per levelling project (for example a crisp CAD Site Plan plus a Google Maps aerial photo), give each layer a name, and flip between "No BG" or any saved layer directly from the 3D Site & Ground toolbar.',
      'Interactive 2-Point CAD / Survey Grid → Photo Aligner: align Google Maps screenshots or unscaled aerial photos onto the project Easting/Northing grid by clicking 2 matching points (A & B) on the CAD drawing (or snapping to survey points/lines) and on the photo — automatically calculating shift, uniform scale (0% stretch), and rotation.',
      'Displacement Graphs & Multi-Date History in Levelling PDF Reports: PDF exports now automatically embed high-DPI Displacement vs Baseline (mm) and Incremental vs Previous Survey (mm) graphs (complete with trigger threshold lines and point legends), show the Base Reading date and Survey Set dates at the top of each table column, and add a chronological Survey Dates & Settlement History matrix.',
    ],
    changed: [
      'Renamed "Manual Readings" to "MagEx Readings" across the header, sidebar tree, MagEx installation notes, and graph PDF exports to keep MagEx borehole readings clearly distinct from Manual Monitoring -> Levelling.',
      'Default Levelling Viewport Orientation: opening or loading a levelling site now defaults to Top Plan view (with 3D Iso, Front, Side, and mouse orbit still available anytime).',
      'Phone & Tablet Levelling Layout: placed the 3D Site & Ground header bar above the map and the collapsible View & Layer Controls bar cleanly below the map so controls never overlap the 3D site sketch, and updated Levelling tabs and buttons to wrap cleanly across phone and tablet screens.',
      'High-Visibility 3D Map Rendering: replaced lit tone-mapped background shading with crisp unlit rendering, removed the grey datum haze plate over uploaded maps, and scaled WebGL camera clipping and scene fog to wide coordinate extents.',
      'Filtered PDF Reports to Visible Graph Sets & Points: the Levelling PDF Report now exports strictly the Sets, individual Points, and Survey Epochs currently toggled on in the Displacement Graphs and 3D view.',
      'Updated app version to 1.21 (Revision 21) and Windows desktop installer version to 1.21.0.',
    ],
  },
  {
    revision: 20,
    version: '1.20',
    date: '2026-12-05',
    title: 'Manual Monitoring — 3D Levelling, Background Plans, Trigger Heatmap & Ground Deformation',
    added: [
      'Manual Monitoring -> Levelling Section: added a new sidebar section stored per project, complete with an interactive 18-point sample grid across 4 survey epochs and downloadable Excel templates.',
      '3D Coordinate Site Sketch & Ground Change Surface: plot levelling points in true Easting/Northing coordinates with 3D orbit rotation, Top/Iso/Side camera presets, vertical exaggeration control, zero-datum grid, and an interpolated 3D ground deformation mesh.',
      'Background Map / Photo Alignment: upload PNG, JPG, WebP, SVG, or Page-1 PDF site drawings alongside optional ESRI World Files (.pgw/.jgw/.wld) or Min/Max Easting/Northing bounds with opacity control.',
      'Excel ID-Matched Level Uploads: import coordinates first, then upload subsequent Point ID + Level spreadsheets (single-date, date-stamped, or multi-date columns) with a matched/unmatched ID preview before importing.',
      'Displacement Graphs with Set & Point Toggles: plot Δ vs Baseline (mm), Δ vs Previous (mm), or Reduced Level (m) with dashed trigger reference lines and one-tap Set or individual Point visibility toggles.',
      'Configurable Heatmap Triggers & Exports: define custom movement thresholds (mm) and colours, and export high-resolution 3D Ground/Heatmap PNGs, Graph PNGs, multi-sheet Excel workbooks, or PDF monitoring reports.',
    ],
    changed: [
      'Updated app version to 1.20 (Revision 20) and Windows desktop installer version to 1.20.0.',
    ],
  },
  {
    revision: 19,
    version: '1.19',
    date: '2026-12-05',
    title: 'VWP Installation Types & Crack Meters (Tell Tale Cracks Optical Scanner)',
    added: [
      'Per-Sensor VWP Installation Type Toggle: choose between "Fully Grouted" (no filter sand or bentonite pellet seals) and "Sand Filter" (Filter Sand pocket plus optional Bentonite Pellet Seal layers above and/or below the sand) directly on each piezometer card.',
      'Bentonite Pellet Above & Below Sand Inputs: add an optional Bentonite Pellet seal layer above the Filter Sand, below the Filter Sand, or both, with From/To (mBGL/ftBGL) and Top/Bottom (mAOD/ftAOD) depth inputs that automatically stay synced when switching depth modes or updating Ground Level.',
      'Distinct Bentonite Pellet Schematic Color & Legend: Bentonite Pellet seal layers render in a distinct violet colour (#C4B5FD with #6D28D9 border and pellet dots) alongside yellow Filter Sand (#FDE68A) and grey Grout (#E2E8F0), complete with a bottom schematic legend and callout summaries across screen view, PNG, Schematic PDF, and Report PDF exports.',
      'VWP Report PDF & Excel Export Coverage: Section 2 of the VWP Report PDF and the Piezometers sheet of the VWP Excel workbook now include each sensor\'s Installation Type, Filter Sand interval, and Bentonite Pellet Above/Below depth & elevation columns.',
      'Crack Meters -> Tell Tale Cracks Automated Photo Scanner: upload, capture via camera, or test with the built-in TT2 sample photo to isolate Layer 1 (1 mm black grid ticks and 4 independent local zeros) and Layer 2 (red crosshair lines) using projective homography and sub-pixel centroiding — measuring Top, Bottom, Left, and Right edges independently to 0.01 mm precision even on angled photos.',
      'Interactive Tell-Tale Inspection, History & Exports: view isolated Layer 1 & Layer 2 images, inspect 4 zoomed edge loupes, drag TL/TR/BR/BL grid corners or fine-tune +/- 0.01 mm if needed, plot Mean X / Mean Y trend charts, set baselines, and export Tell-Tale workbooks (.xlsx) or PDF inspection reports.',
      'Windows Desktop Edition & Automated Updates: added an Electron desktop wrapper (/desktop) with offline app:// storage persistence, native Windows Save As file dialogs, an in-app Check/Download/Install Updates dialog, and a GitHub Actions workflow for building Windows .exe installers.',
    ],
    changed: [
      'Updated app version to 1.19 (Revision 19).',
      'Moved the Project & Borehole selector to the top of the Menu & Projects sidebar above Workspace Mode, and added a fold/unfold toggle on the Boreholes list.',
      'Existing saved VWP boreholes automatically default to Sand Filter when filter sand depths exist or Fully Grouted when no filter sand is configured.',
    ],
  },
  {
    revision: 18,
    version: '1.18',
    date: '2026-11-28',
    title: 'VWP Excel Export, Manual Top-up Mode, Saved Reports Archive & Exact Grout Usage',
    added: [
      'VWP Installation Excel Export (All Values): added an "Export Excel" button in VWP Installation (and included VWP boreholes in Active Project Excel export) producing a multi-sheet .xlsx workbook (VWP Overview, Piezometers, Grout & Diary) with all borehole metadata, coordinates, bottom-up elevations & spacings, strata layers, photo records, every sensor\'s calibration factors, cert zero vs air difference, Node/Gateway serials, Air/Bucket/Installed Digits, Hz, Ohms/°C, calculated pressure head (mH2O & kPa), grout mix/manual top-up totals, casings used, and site diary entries.',
      'Manual Top-up Grout Mode (MagEx & VWP): added a standalone "Manual Top-up" tab on the right alongside "By Mix Ratio (Bags)" and "By Amounts / Mix". Choose a top-up mix ratio (preset or custom), optionally enter the Remaining Depth to Top Up (m/ft) to calculate exact top-up annular volume and required Water, Cement, and Bentonite (with a one-tap "Match Batch to Top-Up" button), and/or measure any target material — Water (L), Cement (kg), or Bentonite (kg) — to scale the remaining ingredients without affecting the other calculator tabs or Site Diary logs; displays a dedicated Theoretical Borehole Estimate once remaining depth and mix inputs are entered.',
      'Saved Reports Archive (Offline IndexedDB) & Save Shift Report: added an explicit "Save Shift Report" button in both the top and bottom toolbars of Shift Report (saving the editable report to the project and storing/updating its PDF copy offline in IndexedDB without prompting to share), alongside automatic offline archiving under Menu -> Saved Reports for every exported Shift Report (PDF/Word), Installation Report, Schematic, Graph, Excel workbook, and JSON backup with search, category filters, in-app PDF/PNG preview, re-save/share, and delete controls.',
      'Move Shift Reports Between Projects: added a "Move to Project" button in Shift Report so any report created under the wrong project can be moved cleanly to another project.',
      'Legacy Diary Source Badges & Reversible Recalculation: pre-update Site Diary cards now display "From Note" or "Active Recipe" source badges, smooth-scroll to the Edit form, and include a "Recalculate Legacy Auto-Notes" action with a persistent "Revert to Original Notes" undo button in case of accidental clicks.',
      'Site Diary "Now" quick-sync button next to Date & Time so you can snap back to the current clock time at any point after manually adjusting a diary timestamp.',
    ],
    changed: [
      'Updated app version to 1.18 (Revision 18).',
      'Moved "Backup & Sync" from the Manual Readings submenu to the main Workspace Mode tree in the left-hand menu.',
      'Improved small-batch decimal precision (2 decimal places for small kg/L quantities) across the Grout Calculator, Single Batch Recipe, Site Diary entry logs, and MagEx/VWP Report PDFs.',
      'Clarified Theoretical Borehole Estimate and Manual Top-up batch summary strips to explicitly indicate "(incl. +X% waste)" alongside the "L neat" water figure whenever overbreak/wastage is above 0%.',
    ],
    fixed: [
      'Fixed Installation Reports, Site Diary totals, and VWP Excel exports recalculating all batches from the last edited mix proportion — each diary entry now snapshots its exact logged water, cement, bentonite, and volume across Main, Top-up, and Custom entries, while reports compare Actual Used strictly against the locked Start Estimate baseline rather than subsequent top-up edits.',
      'Fixed pre-update diary entries appearing stuck on stale note numbers: expanded legacy note parsing (decimal commas, water-only notes, space-separated label-first values, W:/C:/B: shorthand, standalone L values alongside cement/bentonite, 0-mix batch notes, and multi-batch summation), auto-refreshed stale auto-generated batch note text when editing entries, and added reversible legacy auto-note recalculation.',
      'Fixed Android tablet file saving by requesting storage permissions when supported, falling back to app-scoped External/Data storage when Android Scoped Storage restricts public Documents writes, and sharing exported files via the Capacitor Share files array.',
      'Fixed Site Diary entry timestamps reusing the stale timestamp from the previous note or when the panel first opened — untouched new entries now continuously track the live current date & time and stamp accurately at the moment you click "Add Diary Entry".',
    ],
  },
  {
    revision: 17,
    version: '1.17',
    date: '2026-11-26',
    title: 'VWP Zero Cert Digits, Diary Casing Tracking, Schematic Text & Custom Export Names',
    added: [
      'VWP Calibration Cert 0 PSI / 0 kPa Avg. Digits: enter manually or extract automatically from PDF calibration certificates (Avg. column at 0 PSI / 0 kPa), compare live against Air Base readings in the UI, and include both Cert Zero and Air vs Cert difference in the VWP Report PDF.',
      'Site Diary Casing Tracking (MagEx & VWP): log casings used directly in Site Diary entries by specifying casing dimension (e.g. 42mm or 19mm sacrificial), section length, and number of sections used across separate entries (automatically defaulting mixes to 0 when logging casing-only entries), with grouped totals in the Diary summary, Shift Report "Pull from Site Diary", and both MagEx and VWP Report PDFs.',
      'Shift Report Editable Word (.docx) Export: export the complete Shift Report (logo, header table, work types, tasks, equipment, staff, quantities, SHEQ checklist, signature image, and 2-column photo records) as a .docx file ready to edit in Microsoft Word.',
      'Geological Strata Log in Report PDFs (MagEx & VWP): both full installation PDF reports now include a complete Geological Strata Log table with From/To depths, layer thickness, mAOD/ftAOD elevation range, color swatch, and full multiline wrapped geological descriptions.',
      'Adjustable Schematic Text Size (MagEx & VWP): added a Text Size control (80%–160%, default 120%) directly on both installation schematics with dynamic column spacing and anti-collision gaps so larger labels remain crisp without overlapping.',
      'Custom File Naming for All Exports: every export across the app (PDF reports, schematics, Shift Report PDF/Word, Graphs, PNG images, Excel workbooks, and JSON backups) now opens a Name Export File dialog so you can name or rename the file before saving or sharing.',
    ],
    changed: [
      'Updated app version to 1.17 (Revision 17).',
      'Updated VWP Calculated Water Pressure Head formula from (Bucket Base Readings - Installed Readings) to (Installed Readings - Base Readings) x Linear mH2O Factor, and removed the Tip / Piezometric Level box from the head summary.',
      'Grout Calculator now shows estimated cement and bentonite quantities in kg directly beneath the estimated bag counts, plus theoretical water volume in L.',
      'MagEx & VWP Report PDFs Section 3 now present a side-by-side Estimated (Design) vs Actual Used (Diary) comparison table including total kg, bags, grout volume (L), and water in L (kg).',
      'Both "+1 Mix Now" and "Add Diary Entry" now record exact kg of cement, kg of bentonite, and L of water inside each grouting entry (shown in the Site Diary log and PDF report instead of generic batch counts).',
      'Shift Report Operative Names, Task Description, and Photo Description fields — plus MagEx & VWP Strata Soil/Rock Descriptions — now auto-expand vertically across multiple lines when pressing Enter (and wrap across multiple lines in schematics, PDF, and Word exports).',
      'MagEx & VWP Schematic Drawings now display full wrapped multiline strata descriptions clipped cleanly within each layer box instead of truncating to a single short line.',
    ],
    fixed: [
      'Fixed PDF report pagination so section headings (such as "3. Grout Mix Design & Materials Consumed") automatically move to the next page with their table/content instead of remaining orphaned at the bottom of a page.',
    ],
  },
  {
    revision: 16,
    version: '1.16',
    date: '2026-11-24',
    title: 'VWP mAOD & Bottom-Up Spacings, Shift Report Signatures & Input Fixes',
    added: [
      'VWP Elevation Input Mode (mBGL / mAOD): enter borehole base, piezometer tip elevations, filter sand zones, and strata directly in mAOD (including negative elevations) with automatic conversion to mBGL when Ground Level is set.',
      'VWP Bottom-Up Spacings: shows distances from Bottom of Casing to the deepest piezometer and upward between piezometers in a Calculated Elevations & Piezometer Spacings table, sensor summaries, schematic dimension brackets, and the VWP Report PDF.',
      'Shift Report real signature support: upload a signature photo or handwrite a signature directly on screen and embed it in the exported Shift Report PDF.',
    ],
    changed: [
      'Updated app version to 1.16 (Revision 16) and reordered the left-hand tree: VWP Installation, MagEx Installation, Manual Readings, IPX Installation, Shift Report, Changelog.',
      'Updated Shift Report with the new company logo and automatic copy of each task row\'s "To" time into the next row\'s "From" time.',
      'Shortened the mobile top-bar title to "Geotech Tool" so it no longer overlaps the "+ New Reading" button.',
    ],
    fixed: [
      'Fixed Grout Calculator and VWP numeric inputs snapping back to "0" while deleting, so values can be cleared and retyped smoothly.',
      'Fixed VWP schematic yellow Filter Sand rectangle appearing below the casing when Filter Sand bounds are omitted or near the borehole base.',
    ],
  },
  {
    revision: 15,
    version: '1.15',
    date: '2026-11-23',
    title: 'Geotechnical Installation Tool Rename, MagEx Graphs & VWP Refinements',
    added: [
      'New "Shift Report" section in the left-hand tree implementing the daily Shift Report template: easy form entry for job/shift hours, Work Types, Tasks (including pulling entries from Site Diary), Delays, Equipment, Agency Staff, Quantities, SHEQ Checklist, site photos with descriptions, and PDF export.',
      'New "Graphs" tab under Manual Readings (MagEx boreholes): plots all magnets on one zoomable chart (100%–800% slider & pinch-zoom) with Δ vs Baseline (#1), Δ vs Previous, and Depth modes, Equal Steps / Time Scale X-axis, Magnets Visible and Dates Visible filters, interactive point inspection, and clear PDF/PNG export.',
      'Added Ohms (Ω) / °C unit selector for VWP Thermistor Temperature with automatic Steinhart-Hart conversion to °C.',
    ],
    changed: [
      'Renamed app from "MagEx Tool" to "Geotechnical Installation Tool" (v1.15, Revision 15) across the header, exports, and installed app metadata while keeping saved local data intact.',
      'Made Manual Readings, voice logging, and Excel import/export strictly available for MagEx boreholes only (separating VWP boreholes under VWP Installation).',
      'Renamed VWP base reading to "Bucket Base Readings", updated water pressure head calculation to (Bucket Base Readings - Installed Readings) x Linear mH2O factor, corrected kPa-to-mH2O linear factor conversion to x 0.101972, and removed Surface Casing Depth from VWP Installation.',
    ],
    fixed: [
      'Fixed VWP reading inputs with decimal commas and stale state updates so Calculated Water Pressure Head updates live and indicates missing inputs.',
    ],
  },
  {
    revision: 14,
    version: '1.14',
    date: '2026-11-23',
    title: 'VWP Installation, PDF Calibration Extractor & Tree-Only Navigation',
    added: [
      'New "VWP Installation" section in the left-hand tree with expandable "Design & Schematic", "Grout Calculator", and "Site Diary" sub-views.',
      'Vibrating Wire Piezometer (VWP) details per sensor: upload a PDF calibration certificate (offline client-side extraction) or enter values manually for Serial Number, Linear Factor (K) in kPa/digit, and Linear Factor in mH2O/digit — automatically converting scientific inputs like "-1.03095E-1" into full decimal digits ("-0.103095").',
      'Air Base Reading, Bucket Base Reading, and Installed Reading inputs with automatic bidirectional Frequency (Hz) <-> Digits conversion (Digits = Hz^2 x 10^-3) and live Calculated Water Pressure Head in mH2O using (Bucket Base Readings - Installed Readings) x Linear mH2O factor.',
      'Node Serial Number and Gateway Serial Number fields on each piezometer installation reading, plus interactive VWP Borehole Schematic (PNG/PDF export), Grout Mix Calculator, Site Diary, and full multi-page VWP Report PDF.',
      'Pre-populated sample VWP installation records (BH-PZ-01 and BH-PZ-02) plus a 1-click "Load Sample VWP Installation Records" option for existing workspaces.',
    ],
    changed: [
      'Updated app version to 1.14 (Revision 14).',
      'Removed the redundant "Installation | Readings | IPX Check" tabs from the main app window so module navigation stays cleanly in the left-hand tree.',
    ],
  },
  {
    revision: 13,
    version: '1.13',
    date: '2026-11-20',
    title: 'Grout Mix Calculator, Site Diary & Full Installation Report PDF',
    added: [
      'Grout Mix Calculator inside MagEx Installation: switch between "By Mix Ratio" (custom Water : Cement : Bentonite weight ratios & geotechnical presets) and "By Amounts / Mix" (enter Water L, Cement kg, and Bentonite kg per batch to calculate the weight ratio automatically), alongside borehole & casing diameters, wastage %, and bag weights.',
      'Per-Borehole Site Diary inside MagEx Installation: log timestamped field stages, author notes, and mixes done (including a quick "+1 Mix Now" rig button) while automatically summing total grout pumped (L) vs theoretical volume and total cement & bentonite used (both kg and exact/whole bags).',
      'Full End-of-Installation PDF Report export ("Report PDF"): generates a multi-page A4 report combining borehole geometry & coordinates, bottom-up Calculated Elevations, Grout Mix Design & Materials Consumed, the Site Diary Log, high-resolution Installation Schematic SVG, and attached Site Photos.',
    ],
    changed: [
      'Updated app version to 1.13 (Revision 13).',
      'Added expandable "Design & Schematic", "Grout Calculator", and "Site Diary" tree items under MagEx Installation in the left-hand menu (synced with the in-page sub-tabs) while keeping the schematic mounted for instant Report PDF generation from any view.',
    ],
  },
  {
    revision: 12,
    version: '1.12',
    date: '2026-11-20',
    title: 'Depth Profile Default Casing (Datum + 0.5m), Excel Parser & Installation Separation',
    added: [
      'Depth Profile now defaults Bottom of Casing to Datum + 0.5 m (or unit equivalent) when casing depth is omitted in an imported Excel file, and uses the specified casing depth whenever present.',
      'MagEx Installation magnet configurations now automatically link into Manual Readings (displaying configured depth summary and pre-populating magnet labels for the first survey).',
      'Added Installation Date & Time to MagEx Installation: validates against existing readings for the borehole ID (showing an error if on/after existing readings) and treats an earlier installation date as Baseline (#1) in Manual Readings and Depth Profile.',
    ],
    changed: [
      'Updated app version to 1.12 (Revision 12).',
      'Kept Excel-imported boreholes separate from the MagEx Installation tab until installation details are explicitly added; entering an existing borehole ID in MagEx Installation now links directly to that borehole instead of creating a duplicate.',
      'Ordered the MagEx Installation Calculated Elevations table from the bottom upward (Bottom of Casing → Datum → M01, M02… → Ground Level → TOC), showing only the spacings/columns relevant to the chosen placement mode by default with a "Chosen Mode / Show All" toggle.',
      'Linked all three MagEx Installation placement modes (Depth below GL, Distance from Casing Base, and Between Points) so editing measurements in any mode automatically recalculates the other two modes.',
    ],
    fixed: [
      'Fixed Excel auto-detection for "Dates as Rows" workbooks with Project/Borehole header rows, European dot dates (DD.MM.YYYY), Excel serial dates, unit-suffixed numbers, and negative below-GL depth values (automatically ignores the negative sign on import).',
      'Fixed Depth Profile showing an empty graph, missing displacement bars, or a 1 m casing bottom after switching to or importing a borehole.',
      'Eliminated overlapping Casing Depth / Casing Bottom labels and updated Depth Profile to always draw the casing extending above Ground Level for clarity even when stick-up height is unspecified.',
      'Removed the redundant Open Menu & Projects button from the MagEx Installation add-borehole card and fixed blank Ground Level / zero stick-up display in Calculated Elevations.',
      'Added automatic PWA Service Worker update checks and one-time reload on update so published Share link updates appear for returning users.',
    ],
  },
  {
    revision: 11,
    version: '1.11',
    date: '2026-11-20',
    title: 'Multi-Tab Excel Import, Auto Project Matching & Per-Tab Borehole Creation',
    added: [
      'Multi-Tab Workbook Import ("All Tabs"): uploading an Excel workbook with multiple borehole tabs automatically treats each tab as a new borehole and imports all selected tabs in one click.',
    ],
    changed: [
      'Updated app version to 1.11 (Revision 11).',
      'Excel importer now reads Project, Borehole, Location, Unit, and Summary metadata headers at the top of each sheet, automatically matching an existing project by name or creating a new project when a different project name is specified.',
    ],
    fixed: [
      'Fixed Excel import defaulting to the currently active borehole instead of creating a new borehole or matching/creating the sheet’s Project.',
      'Skipped duplicate "(Adj incl. Ext/Red)" rows when re-importing exported spreadsheets.',
    ],
  },
  {
    revision: 10,
    version: '1.10',
    date: '2026-11-19',
    title: 'Mobile Field Layout, Larger Typography & IPX Voice Top/Bottom Fix',
    changed: [
      'Updated app version to 1.10 (Revision 10) and added the small "v1.10" label directly below MagEx Tool in the top bar.',
      'Converted navigation to a mobile slide-over Menu drawer plus a clean top workspace switcher (Installation / Readings / IPX Check) and sub-view tabs so mobile screens start directly on your work.',
      'Increased body typography, input sizes (16px mobile inputs), and touch targets (42px–48px buttons) across all modules for easy outdoor phone operation.',
      'Aligned IPX Installation voice controls with MagEx Readings (Start Voice Input / Stop Listening, Audio On/Off spoken feedback, live Hearing transcript, Skip Casing button, and full commands: "go back", "skip", "next", "clear", "add magnet", "stop readings").',
    ],
    fixed: [
      'Fixed IPX Installation voice parser so "datum bottom", "bottom", "top", "bottom 4.65", and "M01 bottom 18.20" accurately route into the spoken Top or Bottom field even with speech punctuation or Android speech variants, without needing separate Top/Bottom toggle buttons.',
    ],
  },
  {
    revision: 9,
    version: '1.09',
    date: '2026-11-19',
    title: 'Collapsible App Tree, Extensions/Reductions, MagEx & IPX Installation',
    added: [
      'Collapsible left-hand App Tree (show/hide to save screen space) with sections: Project & Borehole, MagEx Installation, Manual Readings, IPX Installation, and Changelog.',
      'Casing Extension (+) / Reduction (-) tracking per survey: shows both raw measured values and adjusted values (including extension/reduction), highlights changed columns, and keeps displacement deltas accurate.',
      'Survey Comments with quick condition tags (e.g. damaged casing, wet conditions) stored per survey.',
      'MagEx Installation tab: manual & voice entry for borehole details, strata layers, Ground Level (mAOD), TOC stick-up, split coordinates (E/N, Lat/Lon, or Both in separate boxes exported to Picture/PDF), What3Words, mBGL/mAOD table, 3 placement modes (Depth below GL, Distance from Casing Base, or Sequential Spacing Base→Datum→M01) with live mode-specific schematic dimension rails, PNG/PDF export, live Camera Capture modal, and compressed photo records.',
      'IPX Installation tab: manual & voice Top/Bottom entry for Datum and magnets, auto-center calculation, >500 mm spread error highlight, zoomable distance sketch (casing bottom → datum → M01...), and PNG/PDF export.',
      'Simplified in-app Changelog tab.',
    ],
    changed: [
      'Renamed app from "MagEx Readings" to "MagEx Tool" across the UI, exports, and installed app metadata (keeping local storage data intact).',
      'Updated app version to 1.09 (Revision 9) and kept database normalization backward-compatible so updates preserve existing data.',
      'Removed redundant top navigation tabs from the header so only the active left-hand App Tree selection is shown.',
      'Linked Depth Profile to MagEx Installation data so the PVC casing visibly extends above Ground Level when TOC stick-up is set.',
    ],
    fixed: [
      'Moved the green Ground Level label cleanly to the left side of the MagEx schematic so it no longer overlaps the casing.',
      'Fixed Depth Profile displacement graph so negative bars and labels extend clearly to the left of 0 Δ and positive bars and labels extend to the right across both Δ vs Previous and Δ vs Baseline modes.',
      'Inlined SVG typography styles, standardized export fonts, normalized Unicode arrows for PDF Helvetica, and dynamically wrapped/single-columned PDF metadata so MagEx and IPX PNG/PDF exports render cleanly with zero overlapping text.',
    ],
  },
  {
    revision: 8,
    version: '1.08',
    date: '2026-11-18',
    title: 'Depth Profile Pinch-Zoom Isolation & Versioning',
    changed: [
      'Set app version number to 1.08 matching Revision 8 and displayed it in the header and Backup & Sync panel.',
    ],
    fixed: [
      'Isolated two-finger pinch-to-zoom to the Depth Profile graph (anchored around finger midpoint) so the app window no longer zooms.',
      'Guarded horizontal tab swipe against multi-finger pinch gestures.',
    ],
  },
  {
    revision: 7,
    version: '1.07',
    date: '2026-11-18',
    title: 'Depth Profile Swipe Fix',
    fixed: [
      'Fixed accidental tab switching while panning or inspecting inside the Depth Profile SVG chart.',
    ],
  },
  {
    revision: 6,
    version: '1.06',
    date: '2026-11-18',
    title: 'Zoomable Depth Profile & Swipe Navigation',
    added: [
      'Adjustable Depth Profile zoom (100%–800% via +/- buttons, slider, pinch, and Ctrl/Cmd+wheel) plus From 0 m / Focus Magnets range toggle.',
      'Anti-overlap label spacing with leader lines for closely spaced magnets.',
      'Left/right swipe navigation across tabs.',
    ],
  },
  {
    revision: 5,
    version: '1.05',
    date: '2026-11-18',
    title: 'Voice Stop & Save Commands',
    added: [
      'Voice commands "stop", "stop readings", "finish readings", and "end readings" to stop microphone input and save the borehole survey.',
    ],
  },
  {
    revision: 4,
    version: '1.04',
    date: '2026-11-18',
    title: 'Android APK File Export Support',
    fixed: [
      'Fixed Excel (.xlsx) and JSON backup exports inside Android APKs using native Capacitor Filesystem + Share.',
    ],
  },
  {
    revision: 3,
    version: '1.03',
    date: '2026-11-17',
    title: 'Android Runtime Microphone Permission Flow',
    fixed: [
      'Requested microphone permission cleanly before starting SpeechRecognition on Android WebView and clarified mic error messages.',
    ],
  },
  {
    revision: 2,
    version: '1.02',
    date: '2026-11-17',
    title: 'PWA Offline Installability',
    added: [
      'Offline service worker caching, install banners, and generated PNG/maskable app icons.',
    ],
  },
  {
    revision: 1,
    version: '1.01',
    date: '2026-11-17',
    title: 'Branding, Logo & Borehole Sequence',
    changed: [
      'Renamed app to MagEx Readings with custom logo and updated reading input sequence to: 1. Casing Depth (optional) → 2. Datum → 3. M01, M02...',
    ],
  },
  {
    revision: 0,
    version: '1.00',
    date: '2026-11-17',
    title: 'Initial Application Build',
    added: [
      'Project & borehole local storage, manual & voice reading logger, Δ Prev / Δ Base table, SVG depth profile, Excel import/export, and JSON backup/merge.',
    ],
  },
];
