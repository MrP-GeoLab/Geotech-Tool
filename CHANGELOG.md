# Geotechnical Installation Tool — Revision & Change Log

This file records every feature, configuration update, and bug fix implemented in the **Geotechnical Installation Tool** (formerly MagEx Tool / MagEx Readings).

---

## Revision 24 — `v1.24` · 3D Surveys Georeferenced Sketch Background, Position Monitoring Matrix & Multi-Set Lateral / Perpendicular Toggles (`2026-12-12`)
- **Georeferenced Sketch Background & 2-Point Map Aligner in 3D Surveys (`src/components/Survey3dMapAndSketches.tsx`, `src/components/BackgroundMapAlignerModal.tsx`, `src/types/extensometer.ts`)**:
  - Updated app version to **`1.24`** (`Revision 24`) and Windows/Android installer version to **`1.24.0`**.
  - Added georeferenced **Sketch Background Overlay** support directly beneath Easting/Northing monitoring points, Total Station setups (`▲`), sight lines, and wall reference lines on the 3D **Point & Setup Map**.
  - Integrated the interactive **2-Point Map Aligner** so uploaded drawings or photos (`PNG`, `JPG`, `WebP`, `SVG`, or Page-1 `PDF`) can be aligned by tapping coordinates or snapping directly to uploaded prisms/setups and matching points on the sketch, plus opacity control, **Boost CAD** contrast toggle, and fit-to-sketch zoom.
- **Excel-Style 3D Position Monitoring Matrix (`Average Base readings + Last 3 Sets`) Across UI, PDF & Excel (`src/components/Survey3dView.tsx`, `src/utils/schematicExport.ts`, `src/utils/excel.ts`)**:
  - Replaced the single-epoch displacement readout with a multi-tier **3D Position Monitoring** matrix displaying **Average Base readings** (`Easting`, `Northing`, `Level`) alongside up to the **last 3 survey sets**, each grouped into **Target Readings**, **Diff to base (mm)** (`dE`, `dN`, `dElev`), and **Diff to previous (mm)** (automatically omitted on the first set after Base).
  - Exported the matching multi-tier table into an A4 Landscape **`3D Position Monitoring`** section in the **PDF Report** and a formatted **`3D Position Monitoring`** worksheet (with merged multi-row headers) in **Excel (.xlsx)** exports.
- **Independent Coordinates, Lateral & Perpendicular Toggles Applied Across All Sets (`src/components/Survey3dView.tsx`, `src/utils/schematicExport.ts`, `src/utils/excel.ts`)**:
  - Added independent **`Show / Hide Coordinates`**, **`Lateral Movement: ON / OFF`**, and **`Perpendicular: ON / OFF`** buttons above the 3D Monitoring table (keeping dedicated **`(i)`** formula info buttons beside each toggle and column header).
  - Turning on **Lateral Movement** or **Perpendicular** now dynamically inserts **`Lat`** and/or **`Perp`** (`mm`) columns inside **`Diff to base (mm)`** for **all displayed survey sets** (not just the latest set) across the on-screen table, Landscape PDF report, and Excel workbook.
- **No-Reading Reason Notes, Formatted Excel Matrix with Company Logo & Customizable PDF Report (`src/components/Survey3dCheckPanel.tsx`, `src/components/Survey3dView.tsx`, `src/utils/excel.ts`, `src/utils/schematicExport.ts`)**:
  - Added **No-Reading Reason Notes** (e.g. `Prism obstructed`, `Scaffold / hoardings`, `Access restricted`, or custom text) in **Quality Check / Entry**, Excel epoch imports, and inline click-to-edit cells on the **3D Position Monitoring** table, rendered across merged coordinate cells in the UI, Excel, and PDF reports instead of missing coordinates.
  - Added a dedicated **`Export Table (.xlsx)`** button and upgraded the **`3D Position Monitoring`** worksheet (via `ExcelJS`) with 3-tier merged centered headers, crisp dark cell borders, `0.000` formatting, amber missing-note spans, and the embedded **Company Logo** in the top-right corner.
  - Added an interactive **PDF Report Section Chooser** modal allowing users to pick exactly which sections (Summary Metadata, Map/Sketch, Displacement Graphs per axis, Displacements Summary, Formulas Reference, Landscape 3D Position Monitoring Matrix + Coordinate/Lat/Perp options, and Chronological History) are included when exporting PDF reports.

---

## Revision 23 — `v1.23` · 3D Surveys Lateral & Perpendicular Movement, Wall Lines, Per-Structure Graphs & Formula Info (`2026-12-10`)
- **Lateral Movement & Bearing (`src/utils/survey3dUtils.ts`, `src/components/Survey3dView.tsx`, `src/components/Survey3dCheckPanel.tsx`, `src/components/Survey3dMapAndSketches.tsx`)**:
  - Updated app version to **`1.23`** (`Revision 23`) and Windows/Android installer version to **`1.23.0`**.
  - Added horizontal **Lateral Movement** (`L = √(ΔE² + ΔN²)` in `mm`) and compass bearing (`0°–360°`) vs Baseline and Previous across the 3D Monitoring table, Field Quality Check, Map & Sketches (`Lateral Vectors` toggle with scaled displacement arrows and Selected Prism Inspector readout), Excel exports, and PDF report.
- **Structure / Wall Reference Lines & Perpendicular Movement with User-Defined `+` / `−` Sign Conventions (`src/types/extensometer.ts`, `src/utils/survey3dUtils.ts`, `src/components/Survey3dMapAndSketches.tsx`, `src/utils/storage.ts`, `src/App.tsx`)**:
  - Added **Structure / Wall Reference Lines** drawn via 2-point map picking (snapping to prisms or free Easting/Northing coordinates) or manual `Start E/N` and `End E/N` coordinate entry, with custom line Name, Colour, Set assignments (`assignedSetNames`), and individual Prism overrides (`assignedPointIds`).
  - Added **User-Defined `+` and `−` Sign Conventions** (`positiveLabel`, `negativeLabel`) and a **`Flip +/−`** normal direction button, rendered live on the map with a solid `+` normal arrow, dashed `−` stub, and sign labels.
  - Computes signed **Perpendicular Movement** (`ΔE·nE + ΔN·nN`) vs Baseline and Previous across the 3D Monitoring table, Quality Check, Map Inspector, Excel workbooks, and PDF report.
- **Per-Structure Graphs, Editable Title/Axis Labels & Top-Right Company Logo (`src/components/Survey3dGraphsView.tsx`, `src/utils/schematicExport.ts`)**:
  - Added `Lateral` and `Perpendicular` axes alongside `Easting`, `Northing`, and `Elevation`, plus `E, N & Elev` and `All 5 Axes` presets.
  - Added **`Combined Graph` vs `By Structure`** grouping and per-structure filters so each monitored wall/area generates dedicated, report-ready E, N, and Elevation (plus Lateral/Perpendicular) charts.
  - Added editable **Graph Title** (supporting `{structure}`, `{axis}`, and `{project}` placeholders), **Vertical (Y) Axis Text**, **Horizontal (X) Axis Text**, and a toggleable **Company Logo** positioned in the top-right corner of on-screen SVGs, downloaded PNGs, and PDF report charts.
- **Formula Verification `(i)` Info Buttons & Export Coverage (`src/components/Survey3dFormulaModal.tsx`, `src/utils/excel.ts`, `src/utils/schematicExport.ts`)**:
  - Added clickable `(i)` info buttons directly beside the **Lateral** and **Perp** column headers in both the 3D Monitoring table and Quality Check table, opening a verification modal with exact equations, active wall unit normal vectors `(nE, nN)`, `+` / `−` meanings, and a **Copy Formulas for Client** action.
  - Updated **3D Surveys Excel Export** (`Overview & Setups`, `Displacements Summary`, `Lateral (mm)`, and `Perpendicular (mm)` sheets) and **PDF Report** (including grouped-by-structure charts, `Lat Base` / `Perp Base` table columns, and formula verification notes), plus improved pinch-zoom and responsive Point ID legibility on 3D Map & Sketches.

---

## Revision 22 — `v1.22` · Manual Monitoring 3D Surveys & Live Field Levelling Survey Run (`2026-12-07`)
- **Manual Monitoring → 3D Surveys (`src/components/Survey3dView.tsx`, `src/components/Survey3dMapAndSketches.tsx`, `src/components/Survey3dGraphsView.tsx`, `src/components/Survey3dCheckPanel.tsx`, `src/utils/survey3dUtils.ts`)**:
  - Added complete 3D prism & Total Station monitoring module stored per project alongside Levelling, including an interactive 2-setup / 9-prism sample job and **Move to Project** (Merge or Replace).
  - Added true Easting/Northing coordinate plan + multi-sketch switcher (PNG, JPG, WebP, SVG, or Page-1 PDF), 1-tap Setup-to-Prism assignment, 3-axis displacement graphs (`E`, `N`, `Elevation`), Prefix-to-Dot field quality check, and Excel/PDF exports.
- **Live Field Survey Run Mode (`src/components/LevellingView.tsx`, `src/components/LevellingSurveyRunPanel.tsx`)**:
  - Replaced the static manual levelling survey form with an interactive point-by-point **Field Survey Run** checklist and live `Δ vs Baseline` / `Δ vs Previous` validation.

---

## Revision 21 — `v1.21` · Levelling Project Tools, High-Contrast Maps, Tab Settings & Android GitHub Updates (`2026-12-06`)
- **Workspace Tab Visibility, Project Tools & Android GitHub Updater (`src/components/Sidebar.tsx`, `src/components/AndroidUpdateModal.tsx`, `.github/workflows/build-android.yml`)**:
  - Added **Show / Hide Tabs** workspace settings, **Move Levelling Data to Another Project**, direct project creation/switching, and Android APK automated GitHub Releases builds + in-app updater.
- **High-Contrast Background Maps, 2-Point Photo Aligner & Filtered PDF Reports (`src/components/Levelling3DViewer.tsx`, `src/utils/schematicExport.ts`)**:
  - Added multiple saved background layers, **Boost CAD Line Contrast**, interactive **2-Point CAD → Photo Aligner**, and embedded displacement graphs + chronological history matrix in Levelling PDF reports.

---

## Revision 20 — `v1.20` · Manual Monitoring → Levelling (3D Site Sketch, Ground Surface & Trigger Heatmap) (`2026-12-05`)
- **Manual Monitoring → Levelling Workspace (`src/components/LevellingView.tsx`, `src/utils/levellingUtils.ts`, `src/types/extensometer.ts`)**:
  - Updated app version to **`1.20`** (`Revision 20`) and desktop installer version to **`1.20.0`**.
  - Added a new **Manual Monitoring** section in the left-hand menu with its first sub-module **Levelling** stored per project (`project.levellingData`) across local storage, JSON backups, and desktop updates.
  - Added Excel/CSV **Coordinates Upload** (`Point ID`, `Set`, `Easting`, `Northing`, optional `Initial Level`) plus downloadable coordinates & levels templates, manual point/survey entry, and an ID-matched **Levels Upload** preview modal (supporting single-level sheets, long date-stamped logs, and wide multi-date columns).
- **3D Interactive Site Sketch & Ground Movement Surface (`src/components/Levelling3DViewer.tsx`)**:
  - Added a Three.js 3D viewport showing levelling markers in Easting/Northing coordinates with orbit rotation, zoom/pan, camera presets (`Iso`, `Top Plan`, `South`, `East`), zero-datum reference grid, and an epoch timeline slider.
  - Added **Background Map / Site Photo Upload** (`PNG`, `JPG`, `WebP`, `SVG`, and Page-1 `PDF`) with optional ESRI World File (`.pgw` / `.jgw` / `.wld`) or manual Easting/Northing corner alignment, opacity control, and resolution/format guidance.
  - Added an **Interpolated 3D Ground Deformation Surface** (IDW mesh constrained inside the point perimeter with adjustable `×25–×750` vertical exaggeration and optional wireframe) and **Toggleable Heatmap** with user-configurable trigger thresholds and custom colours.
- **Displacement Graphs & Exports (`src/components/LevellingGraphsView.tsx`, `src/utils/excel.ts`, `src/utils/schematicExport.ts`)**:
  - Added MagEx-style time-series displacement curves (`Δ vs Baseline (mm)`, `Δ vs Previous (mm)`, `Reduced Level (m)`) with Equal-Steps / Time-Scale X axis, horizontal trigger reference lines, and toggles for entire **Sets** or **Individual Points**.
  - Added **Export PNG** (3D site/ground snapshot & graph PNG), **Export Excel (.xlsx)** (overview, points & displacements, level matrix, displacement matrix), and **Export PDF Report** (with embedded 3D presentation image, trigger legend, and displacements table).

---

## Revision 19 — `v1.19` · VWP Installation Types & Crack Meters (Tell Tale Cracks Scanner) (`2026-12-05`)
- **VWP Installation Type Selection (`src/types/extensometer.ts`, `src/utils/calculations.ts`, `src/components/VwpInstallationView.tsx`)**:
  - Updated app version to **`1.19`** (`Revision 19`).
  - Added per-sensor **Installation Type** selector in **VWP Installation**:
    - **Fully Grouted**: direct grouted-in sensor without Filter Sand or Bentonite Pellet seal layers.
    - **Sand Filter**: enables **Filter Sand** interval (`From`/`To` in `mBGL`/`ftBGL` or `Top`/`Bottom` in `mAOD`/`ftAOD`) plus optional **Bentonite Pellet Seal — Above Sand** and **Bentonite Pellet Seal — Below Sand** toggles with dedicated `From`/`To` (`Top`/`Bottom`) inputs.
  - Wired all Bentonite Pellet Above/Below zones into **`mBGL ↔ mAOD`** mode switching and **Ground Level** updates with automatic `From`/`To` normalization and live equivalent depth/elevation readouts.
  - Preserved full backward compatibility for existing pre-`v1.19` VWP boreholes (automatically inferring **Sand Filter** when filter sand intervals are present, or **Fully Grouted** when none are set).
- **VWP Borehole Schematic, PDF Report & Excel Export (`src/components/VwpInstallationView.tsx`, `src/utils/schematicExport.ts`, `src/utils/excel.ts`)**:
  - Rendered **Bentonite Pellet** seal layers on the **VWP Borehole Installation Schematic** in a distinct **violet (`#C4B5FD` / `#6D28D9`)** fill with pellet texture, clearly separated from cement-bentonite grout (`#E2E8F0`) and yellow Filter Sand (`#FDE68A`), accompanied by a compact bottom **Legend** and callout zone summaries.
  - Updated **VWP Installation Report PDF** (Section 2) and **VWP Excel Export** (`Piezometers` sheet) to include each sensor's Installation Type, Filter Sand range, and Bentonite Pellet Above/Below depth and elevation intervals.
- **Crack Meters → Tell Tale Cracks Automated Photo Reader (`src/utils/tellTaleVision.ts`, `src/components/CrackMetersView.tsx`, `src/utils/excel.ts`, `src/utils/schematicExport.ts`)**:
  - Added a new **Crack Meters** section in the sidebar with its first sub-tool **Tell Tale Cracks** (project-scoped gauge management, camera capture, full-resolution photo upload, and built-in sample TT2 test photo).
  - Implemented a dual-layer sub-pixel optical inspection engine:
    - **Layer 1 (Calibrated 1 mm Scale & Local Zeros)**: applies 2D projective homography and sub-pixel weighted stroke centroids across tilted or angled photos to isolate the white plate's `1 mm` scale marks and detect local zeros (`0 mm`) and local `px/mm` spacing independently on **Top, Bottom, Left, and Right** edges.
    - **Layer 2 (Red Crosshair Lines)**: isolates the orthogonal red crosshair lines across each border and interpolates crossings against the local `1 mm` ticks to **`0.01 mm`** precision.
  - Added interactive **Detected Overlays** (draggable `TL / TR / BR / BL` corner handles), separate **Layer 1** & **Layer 2** previews, 4 zoomed edge inspection loupes with `±0.01 mm` fine-tune / manual override, Mean X / Mean Y / Rotational Skew trend chart, chronological history table with baseline tracking, **Export Excel (.xlsx)**, and **Export PDF** inspection report.
- **Sidebar Navigation Layout (`src/components/Sidebar.tsx`)**:
  - Moved the **Project & Borehole** selector section to the top of the **Menu & Projects** drawer above **Workspace Mode** for faster project/borehole switching.
  - Added a fold/unfold toggle on the **Boreholes** list header (`ChevronDown` / `ChevronRight`) with a compact selected-borehole summary bar when folded.
- **Windows Desktop Software & Automated Updates (`desktop/`, `.github/workflows/build-windows.yml`, `src/utils/desktopBridge.ts`, `src/components/DesktopUpdateModal.tsx`, `src/utils/fileExport.ts`)**:
  - Added a standalone Electron Windows desktop wrapper (`/desktop`) with offline `app://localhost` asset serving (preserving `localStorage` and IndexedDB Saved Reports across updates), native Windows **Save As** dialogs for all exports, and a dedicated Windows NSIS `.exe` installer configuration (`electron-builder`).
  - Integrated **`electron-updater`** with an in-app **Updates** header button and **Windows Software Updates** dialog (`Check for Updates`, `Download Update` progress bar, and one-click `Restart & Install`) plus a GitHub Actions workflow to build and publish `.exe` + `latest.yml` releases automatically.

---

## Revision 18 — `v1.18` · VWP Excel Export, Manual Top-up Mode, Saved Reports Archive (IndexedDB) & Exact Grout Usage (`2026-11-28`)
- **VWP Installation Excel Export — All Values (`src/utils/excel.ts`, `src/components/VwpInstallationView.tsx`)**:
  - Added **`Export Excel`** in **VWP Installation** (plus VWP sheet support in **Export Active Project Excel**) generating a complete `.xlsx` workbook (`VWP Overview`, `Piezometers`, `Grout & Diary`) with all borehole metadata, coordinates, bottom-up elevations & spacings, strata layers, photo records, every piezometer's calibration factors (`K` kPa/digit, mH₂O/digit, Cert Zero `0 PSI/kPa`, Cert Temp, PDF filename), Air/Bucket/Installed Digits, Frequency (Hz), Thermistor (`Ω` / `°C`), Node/Gateway serials, delta digits, calculated pressure head (`mH₂O` & `kPa`), grout design & Manual Top-up values, casings used, and Site Diary entries.
- **Manual Top-up Grout Calculator (MagEx & VWP) (`src/types/extensometer.ts`, `src/utils/calculations.ts`, `src/components/MagExGroutDiaryPanel.tsx`, `src/utils/schematicExport.ts`)**:
  - Updated app version to **`1.18`** (`Revision 18`).
  - Added a standalone **Manual Top-up** tab on the right of both **MagEx Installation** and **VWP Installation** Grout Calculators (`By Mix Ratio (Bags)` · `By Amounts / Mix` · `Manual Top-up`): pick an independent top-up mix ratio (`Water : Cement : Bentonite` preset or custom parts), optionally enter the **Remaining Depth to Top Up (`m`/`ft`)** to compute exact top-up volume and required Water/Cement/Bentonite (with a **"Match Batch to Top-Up"** shortcut), and select whichever material you are measuring (**Water (L)**, **Cement (kg)**, or **Bentonite (kg)**) to calculate the other two materials, batch yield, and slurry density without affecting the other calculator tabs or Site Diary / PDF totals. Shows a dedicated **Theoretical Borehole Estimate (Manual Top-up)** card whenever remaining depth and all required inputs are provided, and hides it when remaining depth is missing.
  - Improved small-batch decimal display precision (`2` decimal places for small `kg` and `L` quantities) across the Grout Calculator, Site Diary log entries, and MagEx/VWP Report PDF Batch Recipe lines, and clarified **Theoretical Borehole Estimate** & **Manual Top-up** batch strips to show `(incl. +X% waste)` alongside the `L neat` water value when overbreak/wastage is above `0%`.
- **Save Shift Report & Offline Saved Reports Archive (`src/utils/reportsDb.ts`, `src/utils/fileExport.ts`, `src/components/ShiftReportView.tsx`, `src/components/SavedReportsView.tsx`, `src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Added explicit **`Save Shift Report`** buttons in both the top and bottom toolbars of **Shift Report**, saving the editable report into the project's Shift Reports list and archiving/updating a PDF copy directly in the offline **Saved Reports Archive** without triggering a download or share dialog.
  - Added a persistent **IndexedDB Saved Reports Archive** (`Menu → Saved Reports`, also linked from **Shift Report**) that automatically stores every saved Shift Report and exported PDF/Word/Schematic/Graph/Excel/JSON file offline on the device.
  - Supports instant search, category filter chips, in-app `PDF`/`PNG` preview, re-saving/sharing without duplicating archive entries, and individual or bulk deletion.
- **Move Shift Reports Between Projects & Main-Tree Backup (`src/components/ShiftReportView.tsx`, `src/components/Sidebar.tsx`, `src/App.tsx`, `src/components/Header.tsx`)**:
  - Added a **`Move to Project`** control in **Shift Report** to transfer any Shift Report created under the wrong project directly into another project.
  - Moved **Backup & Sync** from the **Manual Readings** sub-menu onto the main **Workspace Mode** tree in the sidebar.
- **Android Tablet Storage Export Fix (`src/utils/fileExport.ts`)**:
  - Added runtime Capacitor storage permission checks/requests (`checkPermissions` / `requestPermissions`), automatic fallback to `Directory.External` / `Directory.Data` when Android Scoped Storage blocks `Directory.Documents`, and proper `files: [uri]` attachments in Capacitor Share.
- **Exact Per-Entry Grout Usage, Start Estimate Baseline & Legacy Diary Recalculation (`src/types/extensometer.ts`, `src/utils/calculations.ts`, `src/components/MagExGroutDiaryPanel.tsx`, `src/utils/schematicExport.ts`, `src/utils/excel.ts`)**:
  - Fixed a bug where Site Diary totals, Report PDFs, and VWP Excel exports multiplied total mixes by the last edited calculator recipe. Each diary entry now snapshots its exact logged water, cement, bentonite, and grout volume (supporting **Main**, **Top-up**, and **Custom** entry amounts).
  - Auto-captures and locks a `startEstimate` baseline on the first grouting diary entry (with Lock / Update / Unlock baseline controls in the Grout Calculator) so reports compare Actual Used strictly against the initial Start Estimate rather than subsequent top-up calculations or mid-pour edits.
  - Expanded legacy diary note parsing (decimal commas, water-only notes, label-first / space-separated pairs, `W:/C:/B:` shorthand, standalone `L` alongside cement/bentonite, `0`-mix cement/bentonite notes, and multi-batch summation), added **`From Note`** / **`Active Recipe`** source badges on pre-update diary cards, automatically refreshes stale auto-generated batch note text when editing an entry, and added a reversible **Recalculate Legacy Auto-Notes** action with an instant **Revert to Original Notes** option in the Site Diary log.
- **Site Diary Live Timestamp Fix (`src/components/MagExGroutDiaryPanel.tsx`)**:
  - Fixed a bug where new Site Diary notes kept the stale timestamp from the previous entry or initial screen load instead of updating to the current date and time. Untouched new entries now track the live clock and automatically record the current date & time when **Add Diary Entry** is submitted, with a **"Now"** button to reset back to current time after any manual date edit.

---

## Revision 17 — `v1.17` · VWP Zero Cert Digits, Diary Casing Tracking, Schematic Text & Custom Export Names (`2026-11-26`)
- **VWP Calibration Zero Digits & Head Formula (`src/utils/vwpCalibrationPdf.ts`, `src/utils/calculations.ts`, `src/components/VwpInstallationView.tsx`, `src/utils/schematicExport.ts`)**:
  - Updated app version to **`1.17`** (`Revision 17`).
  - Added **Cert. Zero Reading — Avg. @ 0 PSI / 0 kPa (Digits)** manual input and PDF extractor parsing from the `Avg.` column on the `0 PSI` / `0 kPa` calibration table row, showing live difference vs Air Base reading and printing both in the VWP Report PDF.
  - Updated **Calculated Water Pressure Head (`mH₂O`)** formula to **`(Installed Readings − Base Readings) × Linear mH₂O Factor`** (`src/utils/calculations.ts` and VWP Installation UI) and removed the **Tip / Piezometric Level** card from the head summary strip.
- **Grout Calculations, Entry Breakdowns & PDF Comparison (`src/utils/calculations.ts`, `src/components/MagExGroutDiaryPanel.tsx`, `src/utils/schematicExport.ts`)**:
  - Displayed estimated cement and bentonite weights in **kg** directly beneath estimated bag counts in the Grout Calculator.
  - Updated **`+1 Mix Now`** and **`Add Diary Entry`** notes to state exact cement (`kg`), bentonite (`kg`), and water (`L`) per entry, and ensured legacy entries render material quantities in the PDF diary log.
  - Upgraded Report PDF Section 3 (`Grout Mix Design & Materials Consumed`) to a side-by-side **Estimated (Design) vs Actual Used (Diary)** comparison table including total `kg` for cement, bentonite, and `L (kg)` for water.
  - Fixed PDF section pagination so headings move with their content block when space at the bottom of a page is insufficient.
- **Site Diary Casing Tracking (`src/components/MagExGroutDiaryPanel.tsx`, `src/components/ShiftReportView.tsx`, `src/utils/calculations.ts`, `src/utils/schematicExport.ts`)**:
  - Added optional **Casing Used in This Entry** fields (**Casing Dimension**, **Section Length**, and **Sections Used**) to both **MagEx Installation** and **VWP Installation** Site Diaries so different casing types (e.g., `42mm` and `19mm sacrificial`) can be logged as separate entries (automatically defaulting mixes to `0` when logging casing-only entries).
  - Automatically aggregates total sections and length grouped by dimension in the Diary summary strip, passes casing details into Shift Report **Pull from Site Diary**, and includes a **Casings Used Summary** table plus per-entry casing details in both MagEx and VWP Report PDFs.
- **Shift Report Word Export & Multiline Descriptions (`src/utils/shiftReportDocx.ts`, `src/components/ShiftReportView.tsx`, `src/components/AutoResizeTextarea.tsx`)**:
  - Added **Export Word (.docx)** alongside **Export Shift Report PDF** for editing the Shift Report in Microsoft Word.
  - Converted Operative Names, Task Description, and Photo Description inputs into auto-expanding multiline fields that wrap onto new lines when pressing `Enter` in both PDF and Word exports.
- **Schematic Readability, Multiline Strata & Strata PDF Log (`src/components/MagExInstallationView.tsx`, `src/components/VwpInstallationView.tsx`, `src/utils/calculations.ts`, `src/utils/schematicExport.ts`)**:
  - Converted Strata **Soil / Rock Description** inputs in both **MagEx Installation** and **VWP Installation** to auto-expanding multiline fields (`Enter` adds a new line).
  - Updated both schematic SVGs to wrap full detailed multiline strata descriptions cleanly inside each stratum layer box (with `<clipPath>` overflow protection) instead of single-line truncation.
  - Increased default schematic text size (`120%`) and added a user-adjustable **Text Size** control (`80%`–`160%`, saved locally) with dynamic column spacing and anti-collision gaps so labels never overlap horizontally or vertically.
  - Added a **Geological Strata Log** table (swatch, From/To depth, thickness, optional mAOD/ftAOD elevation range, and full wrapped multiline descriptions) to both MagEx and VWP Report PDFs.
- **Custom File Naming for All Exports (`src/components/ExportFilenameModal.tsx`, `src/utils/fileExport.ts`, `src/App.tsx`)**:
  - Added a **Name Export File** modal across every export in the application (`PDF`, `Word .docx`, `PNG`, `Excel .xlsx`, and `JSON` backups) so users can customize the filename (with file extension preserved automatically) before saving or sharing.

---

## Revision 16 — `v1.16` · VWP mAOD & Bottom-Up Spacings, Shift Report Signatures & Input Fixes (`2026-11-24`)
- **Added**: VWP Elevation Input Mode (`mBGL` / `mAOD`), VWP Bottom-Up Spacings table & schematic brackets, and Shift Report handwritten/photo signatures embedded into Shift Report PDFs.
- **Changed**: Reordered left-hand tree (`VWP Installation`, `MagEx Installation`, `Manual Readings`, `IPX Installation`, `Shift Report`, `Changelog`), updated company logo & auto-copying task `"To"` -> next `"From"` time, shortened mobile title to `"Geotech Tool"`.
- **Fixed**: Grout Calculator and VWP numeric inputs snapping back to `"0"` while deleting, and VWP schematic yellow Filter Sand rectangle rendering below casing.

---

## Revision 15 — `v1.15` · Geotechnical Installation Tool Rename, MagEx Graphs & VWP Refinements (`2026-11-23`)
- **Added**: Daily Shift Report module, multi-magnet zoomable Displacement Graphs tab under Manual Readings, and Ohms (`Ω`) / `°C` Steinhart-Hart thermistor selector for VWP.
- **Changed**: Renamed app to **Geotechnical Installation Tool**, separated MagEx Manual Readings/Excel from VWP boreholes, renamed Bucket Base Readings and updated linear `kPa`-to-`mH2O` conversion (`x 0.101972`).

---

## Revision 14 — `v1.14` · VWP Installation, PDF Calibration Extractor & Tree-Only Navigation (`2026-11-23`)
- **Added**: **VWP Installation** module (`Design & Schematic`, `Grout Calculator`, `Site Diary`), offline PDF calibration certificate extractor, bidirectional `Hz <-> Digits` conversion, Node/Gateway serial numbers, and starter VWP sample boreholes (`BH-PZ-01`, `BH-PZ-02`).

---

## Revision 13 — `v1.13` · Grout Mix Calculator, Site Diary & End-of-Installation PDF Report (`2026-11-20`)
- **Grout Mix Calculator (`src/components/MagExGroutDiaryPanel.tsx`, `src/utils/calculations.ts`)**:
  - Updated app version to **`1.13`** (`Revision 13`).
  - Added customizable borehole diameter (`mm`), casing outer diameter (`mm`), overbreak/wastage (`%`), **cement & bentonite bag weights (`kg`)**, and two synced mix input modes: **By Mix Ratio** (`Water : Cement : Bentonite` weight ratio with presets) and **By Amounts / Mix** (type **Water L**, **Cement kg**, and **Bentonite kg** per mix to automatically calculate the weight ratio).
  - Auto-links grouted borehole length from Casing Bottom Depth / Borehole Depth and computes single-batch yield (`L`), slurry density (`kg/L`), neat & design annular volume, and estimated cement/bentonite bags.
- **Per-Borehole Site Diary & Material Totals (`src/components/MagExGroutDiaryPanel.tsx`, `src/components/MagExInstallationView.tsx`, `src/utils/storage.ts`)**:
  - Added a timestamped Site Diary per installation with stage chips, author, field notes, mix count stepper, edit/delete actions, and a quick **`+1 Mix Now`** field button.
  - Automatically calculates cumulative totals used on that borehole: **Total Mixes Done**, **Total Grout Pumped (`L`) vs Neat Volume**, **Total Cement Used (`kg` + exact & whole bags)**, **Total Bentonite Used (`kg` + exact & whole bags)**, and **Total Water (`L`)**.
- **Left-Hand Tree Navigation (`src/components/Sidebar.tsx`, `src/App.tsx`)**:
  - Added expandable **Design & Schematic**, **Grout Calculator**, and **Site Diary** tree items under **MagEx Installation** in the left-hand Menu drawer (matching Manual Readings and synced with the top sub-tabs).
- **Full Installation Report PDF Export (`src/utils/schematicExport.ts`, `src/components/MagExInstallationView.tsx`)**:
  - Added **`Report PDF`** export compiling a multi-page A4 report: Borehole Details & Coordinates, Bottom-Up Calculated Elevations, Grout Mix Design & Materials Consumed, Site Diary Log table, high-resolution Installation Schematic SVG, and Site Photos.

---

## Revision 12 — `v1.12` · Depth Profile Casing Default (Datum + 0.5m), Excel Parser & Installation Separation (`2026-11-20`)
- **Depth Profile Casing Bottom & Survey Selection (`src/components/DepthProfileView.tsx`, `src/utils/excel.ts`, `src/components/ExcelImportView.tsx`)**:
  - Updated app version to **`1.12`** (`Revision 12`).
  - When an imported Excel file specifies a casing bottom / borehole depth (or a casing depth survey row >= datum), **Depth Profile** plots that specified casing depth; when casing depth is omitted, it now defaults Bottom of Casing to **`Datum + 0.5 m`** (or `1.640 ft` in feet) instead of falling back to `1 m`.
  - Automatically resets to the latest survey (`#N`) whenever switching boreholes or importing new surveys so displacement bars are immediately visible, and displays a clear baseline note for single-survey boreholes.
  - Eliminated overlapping `Casing Depth` / `Casing Bottom` labels and updated Depth Profile to draw the PVC casing extending visibly above Ground Level even when stick-up height is unspecified.
- **PWA Update Delivery (`src/main.tsx`, `vite.config.ts`)**:
  - Added automatic Service Worker update checks on launch/focus and clean one-time reload on `controllerchange` so published Share link updates take effect for returning users.
- **Excel Parser Reliability (`src/utils/excel.ts`)**:
  - Fixed `"Dates as Rows"` auto-detection when top rows contain `Project` / `Borehole` / `Location` headers, and added support for European dot dates (`DD.MM.YYYY`), Excel serial date numbers, numeric values with trailing units (`"24.50 m"`), and negative below-GL depth values (automatically strips the negative sign on import).
- **Separate Excel Imports from MagEx Installation, Same-ID Linking & Installation Date Baseline (`src/App.tsx`, `src/components/MagExInstallationView.tsx`, `src/components/Sidebar.tsx`, `src/components/ReadingEntryPanel.tsx`, `src/components/ReadingsTable.tsx`, `src/utils/calculations.ts`)**:
  - Excel-imported boreholes remain hidden from **MagEx Installation** by default so placeholder schematics cannot be mistaken for field installations or risk deleting imported Manual Readings.
  - Adding a borehole in **MagEx Installation** with the same name/ID as an existing imported borehole now links directly to that borehole (preserving its readings and pre-filling installation geometry from its first reading) instead of creating a duplicate.
  - Added **Installation Date & Time** to **MagEx Installation**: blocks with an error if set on or after an existing reading, and treats the installation as **Baseline (`#1`)** whenever set before the first existing reading in the database.
  - Ordered **Calculated Elevations & Casing Sections** from the bottom upward (**Bottom of Casing → Datum → M01, M02… → Ground Level → TOC**), displays only the spacings/columns for the chosen placement mode by default (e.g. **Spacing** in **Between Points** mode, **From Base** in **Distance from Casing Base** mode) with a **Chosen Mode / Show All** toggle, corrected blank Ground Level / zero stick-up formatting, and removed the redundant `Open Menu & Projects` button from the empty-state installation form.
  - Linked all three placement modes (**Depth below GL**, **Distance from Casing Base**, and **Between Points**): editing Datum, magnets, or Casing Bottom Depth in any mode automatically recalculates the values for the other two modes.

---

## Revision 11 — `v1.11` · Multi-Tab Excel Import & Auto Project Matching (`2026-11-20`)
- **Multi-Tab Project Workbook Import (`src/components/ExcelImportView.tsx`, `src/utils/excel.ts`, `src/App.tsx`)**:
  - Updated app version to **`1.11`** (`Revision 11`).
  - Multi-tab `.xlsx` workbooks now default automatically to **All Tabs** mode, creating a **new borehole** for each readable tab (`Borehole` header or tab name) rather than importing into the currently active borehole.
  - Reads the `Project`, `Borehole`, `Location`, `Unit`, and `Summary` metadata rows at the top of each sheet: matches an existing project by name (case-insensitive) or creates a new project automatically when the spreadsheet specifies a different project name.
  - Single-sheet imports also auto-match or prefill `+ Create New Project` and default to `+ Create New Borehole` using the sheet's headers.
  - Filtered out `(Adj incl. Ext/Red)` summary rows when re-importing exported workbooks.

---

## Revision 10 — `v1.10` · Mobile Field Layout, Larger Typography & IPX Voice Top/Bottom Fix (`2026-11-19`)
- **Version & Header Branding (`src/constants/version.ts`, `package.json`, `src/components/Header.tsx`)**:
  - Updated app version to **`1.10`** (`Revision 10`) and added the small version text (`v1.10`) directly below **MagEx Tool** in the header across mobile and desktop screens.
- **Mobile Field Readability & Slide-Over Navigation (`src/index.css`, `src/App.tsx`, `src/components/Header.tsx`, `src/components/Sidebar.tsx`, all views)**:
  - Converted the sidebar into a full-height mobile slide-over drawer (`Menu` button + backdrop) so phone screens land directly on the active borehole workspace rather than stacked tree menus.
  - Added a straightforward top context & mode switcher bar (`Installation` | `Readings` | `IPX Check` plus `Readings Log` | `Depth Profile` | `Import Excel` | `Backup & Sync`), enlarged base typography, set `16px` mobile inputs to prevent browser zoom, and sized buttons/controls to `42px–48px` tap targets.
- **IPX Voice Targeting & MagEx Readings Parity (`src/components/IpxInstallationView.tsx`, `src/utils/voiceParser.ts`)**:
  - Fixed the voice parser so punctuation, filler words, and Android Speech-to-Text variants (e.g. `"datum bottom"`, `"bottom of datum"`, `"top 4.55"`, `"bottom 4.65"`, `"M01 bottom 18.20"`) always target the spoken **Top** or **Bottom** field directly without needing extra Top/Bottom UI toggle buttons.
  - Added full MagEx Readings voice parity in IPX Installation: `Audio On / Audio Off` TTS spoken confirmations, live `Hearing:` interim speech preview, `Skip` Casing button, and complete commands (`"go back"`, `"skip"`, `"skip casing"`, `"skip datum"`, `"next"`, `"clear"`, `"add magnet"`, and `"stop readings"` / `"save"`).

---

## Revision 9 — `v1.09` · Collapsible App Tree, Casing Extensions/Reductions, MagEx & IPX Installation (`2026-11-19`)
- **App Rename & Collapsible Left-Hand App Tree (`src/components/Sidebar.tsx`, `src/components/Header.tsx`, `vite.config.ts`, `index.html`)**:
  - Renamed the application from **MagEx Readings** to **MagEx Tool** across the UI, Excel/backup exports, and PWA install manifest (`name` / `short_name` / iOS home-screen title), while preserving the existing localStorage key (`magex_readings_db_v1`) so existing field data upgrades seamlessly.
  - Added Show/Hide toggle to maximize screen space when logging in the field, with 5 structured modules: `Project & Borehole`, `MagEx Installation`, `Manual Readings`, `IPX Installation`, and `Changelog`.
  - Removed redundant top navigation tabs from the header so it displays only the active tab chosen from the left-hand App Tree.
- **Borehole Casing Extension / Reduction & Survey Comments (`src/components/ReadingEntryPanel.tsx`, `src/components/ReadingsTable.tsx`, `src/components/DepthProfileView.tsx`, `src/utils/calculations.ts`, `src/utils/excel.ts`)**:
  - Added per-survey Extension (`+`) or Reduction (`-`) inputs; displays both raw field values and offset-adjusted values (removing cumulative extension/reduction), computes deltas from adjusted values, highlights adjusted survey columns, and stores/displays Survey Comments with quick condition tags.
  - Updated **Depth Profile** to take `TOC Stick-up above GL` and `Ground Level (mAOD)` from MagEx Installation, draw the casing visibly sticking up above the Ground Level line, and render shaded negative-left / positive-right displacement zones with negative values anchored to the left of `0 Δ` and positive values anchored to the right across both `Δ vs Previous` and `Δ vs Baseline`.
- **MagEx Installation Module (`src/components/MagExInstallationView.tsx`, `src/components/CameraCaptureModal.tsx`, `src/utils/photoCompression.ts`)**:
  - Added manual and voice input for borehole name, depth, Ground Level (`mAOD`), TOC stick-up, casing bottom, pipe section lengths, split coordinates selector (**E / N**, **Lat / Lon**, or **Both** in separate boxes, included selectively in Picture & PDF exports), What3Words location, geological strata layers, and 3 magnet placement modes: **Depth below GL**, **Distance from Casing Base**, and **Spacing Between Points (Base → Datum → M01 → ...)**.
  - Displays combined `mBGL` & `mAOD` elevations, adjustable-zoom schematic (`100%`–`800%`) that dynamically adapts its dimension rails and callouts to the selected placement mode (`Depth below GL`, `Distance upward from Base`, or `Between Points` spacing brackets), with green `GL` text moved cleanly to the left-hand side away from the casing.
  - Added live **Camera Capture Modal** requesting explicit `getUserMedia` camera permission (with device camera/gallery fallback) and client-side JPEG compression (`<=1024px`) stored per borehole.
- **IPX Installation & Clean PNG/PDF Exports (`src/components/IpxInstallationView.tsx`, `src/utils/schematicExport.ts`)**:
  - Added manual and voice entry for casing depth, Datum (`Top`/`Bottom`), and magnets (`Top`/`Bottom`), auto-calculating centers `(Top + Bottom) / 2` and flagging any Top–Bottom difference exceeding `500 mm`.
  - Generates an adjustable-zoom installation sketch showing sequential distances from Bottom of Casing → Datum Center → M01 Center → etc.
  - Fixed PNG and PDF exports across both MagEx and IPX modules by normalizing Unicode symbols (`→` → `->`) before `jsPDF` width calculation, switching wide metadata pairs cleanly to single-column wrapping, widening the SVG summary box (`x = 590`), and standardizing SVG export fonts so text never overlaps.
- **Simplified In-App Changelog & Safe Data Upgrades (`src/components/ChangelogView.tsx`, `src/constants/changelogData.ts`, `src/utils/storage.ts`)**:
  - Added a simplified Revision 0–9 changelog tab inside the app and ensured backward-compatible database normalization (`v1.09`) so updating the PWA or installing a new Android APK over an existing installation preserves all local data.

---

## Revision 8 — `v1.08` · Depth Profile Pinch-Zoom Isolation (`2026-11-18`)
- **App Version Numbering (`package.json`, `src/constants/version.ts`, `src/components/Header.tsx`, `src/components/BackupSyncView.tsx`)**:
  - Set app version to **`1.08`** (matching Revision `8`) in `package.json` and displayed `v1.08` in the header and Backup & Sync workspace panel.
- **Fixed whole-app window zooming when pinching the Depth Profile graph (`src/components/DepthProfileView.tsx`, `src/index.css`, `index.html`)**:
  - Replaced React passive touch handlers with native `{ passive: false }` `touchstart`, `touchmove`, `wheel`, and `gesture*` listeners on the chart viewport so two-finger pinch calls `e.preventDefault()` and scales only the Depth Profile diagram (`100%`–`800%`).
  - Added `touch-action: pan-x pan-y` on `html, body` (`src/index.css`) and the chart viewport container, plus `maximum-scale=1.0, user-scalable=no` in `index.html`, preventing Android WebView from zooming the outer app shell while keeping single-finger panning intact.
  - Added pinch-midpoint scroll anchoring (`useLayoutEffect`) so zooming keeps your fingers centered on the target magnet depth, and cleared tab-swipe tracking in `src/App.tsx` whenever a second finger touches the screen.

---

## Revision 7 — Depth Profile Swipe Fix (`2026-11-18`)
- **Fixed accidental tab switching while panning/viewing Depth Profile graph**:
  - Updated `isTouchInsideHorizontalScroller` in `src/App.tsx` to inspect `Element` ancestors (fixing `SVGElement` touches inside `<svg>` charts that previously bypassed `HTMLElement` checks).
  - Raised the horizontal swipe threshold (`dx >= 95px` and `|dx| >= 2 * |dy|`).
  - Added `data-no-swipe="true"` to the scrollable chart viewport in `src/components/DepthProfileView.tsx`.

---

## Revision 6 — Zoomable Depth Profile & Swipe Navigation (`2026-11-18`)
- **Adjustable Depth Profile Zoom & Anti-Overlap Layout (`src/components/DepthProfileView.tsx`)**:
  - Added Zoom In (`+`), Zoom Out (`-`), Zoom Slider (`100%`–`800%`), Reset button, two-finger pinch-to-zoom, and `Ctrl/Cmd + wheel` zoom.
  - Added `From 0 m` vs `Focus Magnets` vertical depth axis range toggle.
  - Implemented automatic anti-overlap vertical label spacing (`19px` minimum row clearance) with angled leader lines connecting to exact physical depths on the borehole casing.
- **Swipe Left / Right Tab Switching (`src/App.tsx`)**:
  - Added horizontal touch swipe navigation across `Readings Log` ↔ `Depth Profile` ↔ `Import Excel` ↔ `Backup & Sync`.

---

## Revision 5 — Voice `"stop"` / `"stop readings"` Command (`2026-11-18`)
- **Finish & Save Voice Commands (`src/utils/voiceParser.ts`, `src/components/ReadingEntryPanel.tsx`)**:
  - Added `"stop"`, `"stop reading"`, `"stop readings"`, `"finish reading"`, `"finish readings"`, `"end reading"`, and `"end readings"` voice commands to stop microphone capture, speak `"Readings saved"`, and save the borehole survey.
  - Updated the inline voice command hint bar to show `"stop readings" / "save"`.

---

## Revision 4 — Android APK File Export Support (`2026-11-18`)
- **Cross-Platform Export Helper (`src/utils/fileExport.ts`)**:
  - Fixed silent `blob:` download failures inside Capacitor Android WebView APKs.
  - Routed Excel exports (`src/utils/excel.ts`) and JSON backup exports (`src/utils/storage.ts`) through `saveOrShareFile`:
    - **Web / Chrome PWA**: standard browser file download.
    - **Capacitor Android APK**: writes files via `@capacitor/filesystem` (to `Cache` and attempts a copy in `Documents/MagEx Readings/`) and opens Android's native Share / Save dialog via `@capacitor/share`, with `navigator.share` fallback.
  - Added export confirmation / status feedback toasts in `src/App.tsx` and `src/components/BackupSyncView.tsx`.

---

## Revision 3 — Android Runtime Microphone Permission Flow (`2026-11-17`)
- **Microphone Permission Warmup (`src/components/ReadingEntryPanel.tsx`)**:
  - Updated `startListening` to request `navigator.mediaDevices.getUserMedia({ audio: true })` first (and immediately release the stream tracks) so Capacitor Android WebView displays the OS runtime microphone permission dialog.
  - Separated `not-allowed` vs `service-not-allowed` error messages for clearer troubleshooting.
  - Documented required `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `<queries>` entries for `android/app/src/main/AndroidManifest.xml`.

---

## Revision 2 — PWA Offline Installability (`2026-11-17`)
- **Progressive Web App Integration**:
  - Installed and configured `vite-plugin-pwa` in `vite.config.ts` (`registerType: 'autoUpdate'`, Workbox offline precaching, Google Fonts runtime caching, `devOptions.enabled: true`).
  - Generated PNG app icons from `/public/assets/aistudio/Logo2_6e3aa37c.jpg`: `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png` (safe-zone padded with `#01ABAA`), and `public/apple-touch-icon.png`.
  - Added `vite-plugin-pwa/client` types in `tsconfig.json`, registered the service worker in `src/main.tsx`, and added mobile/Apple PWA meta tags in `index.html`.
  - Created `src/hooks/usePWAInstall.ts` and `src/components/PWAInstallPanel.tsx` (`PWAInstallBanner`, `PWAInstallCard`, `OfflineBanner`) and mounted them in `src/App.tsx` and `src/components/BackupSyncView.tsx`.

---

## Revision 1 — Branding, Logo & Borehole Input Sequence Update (`2026-11-17`)
- **Name & Logo**:
  - Renamed the application to **MagEx Readings** across `index.html`, `src/components/Header.tsx`, `src/utils/excel.ts`, and `src/components/BackupSyncView.tsx`.
  - Embedded user logo `/assets/aistudio/Logo2_6e3aa37c.jpg` in the top navigation bar and page icon.
- **Project-to-Borehole Hierarchy**:
  - Clarified project grouping in `src/components/Sidebar.tsx` (`Boreholes in [Project Name]`).
- **Reading Sequence (`1. Casing Depth (optional)` → `2. Datum` → `3. M01, M02...`)**:
  - Added `datum: number | null` to `ReadingSession` (`src/types/extensometer.ts`).
  - Updated starter survey, local storage normalization (`magex_readings_db_v1`), and default magnet naming (`M01`, `M02`, `M03`) in `src/utils/storage.ts` and `src/utils/calculations.ts`.
  - Added `"datum <value>"` and `"M01 <value>"` / `"M02 <value>"` support to `src/utils/voiceParser.ts`.
  - Updated `src/components/ReadingEntryPanel.tsx`, `src/components/ReadingsTable.tsx`, `src/components/DepthProfileView.tsx`, `src/utils/excel.ts`, and `src/components/ExcelImportView.tsx` to display and parse `Casing Depth`, `Datum`, and `M01, M02...` in sequence.

---

## Revision 0 — Initial Application Build (`2026-11-17`)
- **Core Extensometer Logger & Persistence**:
  - Created project & borehole management (`src/components/Sidebar.tsx`) with `localStorage` persistence (`src/utils/storage.ts`).
  - Built sequential manual & Web Speech API voice reading entry (`src/components/ReadingEntryPanel.tsx`, `src/utils/voiceParser.ts`) with optional audio readback and text command fallback.
  - Implemented reading edit/delete controls and incremental (`Δ Prev`) / cumulative (`Δ Base`) comparison matrix (`src/components/ReadingsTable.tsx`, `src/utils/calculations.ts`).
- **Visualization, Excel I/O & Cross-Device Backup**:
  - Built initial SVG borehole depth & displacement schematic (`src/components/DepthProfileView.tsx`).
  - Implemented `.xlsx` export, sample template download, and flexible multi-orientation `.xlsx`/`.xls`/`.csv` importer (`src/utils/excel.ts`, `src/components/ExcelImportView.tsx`).
  - Implemented portable `.json` export/import with Merge and Replace modes (`src/components/BackupSyncView.tsx`).
