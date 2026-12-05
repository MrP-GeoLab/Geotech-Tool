# Future Development Notes & Roadmap

Saved planning notes for upcoming modules and desktop packaging (to revisit after updating the Android app from **V1.18** to **V1.19**).

---

## 1. Windows Desktop Software + Automated Updates (Shared Codebase)

- **Goal:** Package this same React + TypeScript + Vite codebase into a standalone Windows desktop installer (`.exe` / `.msi`, running outside the browser) while continuing Android development from the same repository.
- **Recommended Approaches:**
  1. **Electron + `electron-builder` + `electron-updater`** (most mature auto-update flow; direct Windows file-system save/open dialogs).
  2. **Tauri + `tauri-plugin-updater`** (smaller ~10 MB installer using Windows WebView2; requires Rust + VS Build Tools for building).
- **Automated Updates:**
  - Host releases on **GitHub Releases** (free) or a static web server (`latest.yml` + installer binary).
  - App checks on launch or via a **Check for Updates** action, downloads updates in the background, and restarts to apply without manual re-installation.
  - Use **GitHub Actions** to compile the Windows `.exe` and publish update manifests automatically on release tags.

---

## 2. Tunnel Monitoring Module (Tiltmeters, 3D/Top View & Ring Convergence)

- **Core Concept:**
  - Upload tunnel section coordinates + tiltmeter coordinates (ring sensors + 1–2 track sensors) and time-series readings.
  - Plot monitored sections and sensor locations in **Top Plan View** and an interactive **3D Tunnel View** (Three.js rotation, zoom, date slider, threshold color-coding).
  - Click any section to open the **Ring Cross-Section Layout**, showing individual tiltmeter movements (vectors + exaggerated deformed profile) and **convergence** across ring & track chords in `mm`.

### Proposed Data Import Structure (3 Sheets in `.xlsx` or 3 `.csv` Files)

#### Sheet 1: `Sections` (Tunnel Alignment & Ring Geometry)
| Column | Example | Notes |
| :--- | :--- | :--- |
| `Section_ID` | `R-1240` | Unique ID linking sensors to this section |
| `Chainage_m` | `1240.50` | Station / chainage along tunnel |
| `Center_E` | `531420.12` | Tunnel centre Easting (m) |
| `Center_N` | `180945.67` | Tunnel centre Northing (m) |
| `Center_RL` | `-18.40` | Axis Elevation / Reduced Level (m) |
| `Radius_m` (or `Diameter_m`) | `3.60` | Internal ring radius for cross-section rendering |
| `Bearing_deg` *(optional)* | `045.0` | Tunnel azimuth (auto-computed from adjacent sections if blank) |

#### Sheet 2: `Sensors` (Tiltmeter & Track Positions)
| Column | Example | Notes |
| :--- | :--- | :--- |
| `Sensor_ID` | `R1240-T1` | Unique ID matching `Readings` |
| `Section_ID` | `R-1240` | Links to `Sections` |
| `Location_Type` | `Ring` / `Track` | Distinguishes ring sensors from track/slab sensors |
| `Position_Label` | `Crown` / `L-Axis` / `L-Rail` | Display label on schematics |
| `Clock_or_Angle_deg` | `0`, `90`, `270` | Ring angle/clock position (or lateral offset for Track) |
| `Easting`, `Northing`, `RL` *(optional)* | `...` | Surveyed 3D coords (derived from `Center + Angle + Radius` if blank) |
| `Gauge_Length_m` *(optional)* | `1.50` | Segment/beam length to integrate tilt (`mm/m`) into displacement (`mm`) |
| `Positive_Direction` | `Inward` / `Clockwise` / `Up_Chainage` | Sign convention matching physical mounting |
| `Amber_Limit` / `Red_Limit` | `2.0` / `5.0` | Thresholds for status color-coding |

#### Sheet 3: `Readings` (Time-Series Measurements)
- **Long format:** `Timestamp | Sensor_ID | Tilt_A_mm_m | Tilt_B_mm_m | Temp_C`
- **Wide format (raw datalogger export):** `Timestamp | <Sensor1>_A | <Sensor1>_B | <Sensor2>_A | <Sensor2>_B | ...`
- Support unit selection on import (`mm/m`, `degrees`, `arcsec`), downloadable Excel template, column-mapping UI, and selectable Baseline/Zero timestamp.

#### Optional Sheet 4: `Convergence` (Direct Chord / Prism Measurements)
- `Timestamp | Section_ID | From_Point | To_Point | Delta_mm` — displays measured chord convergence directly alongside tilt-derived movements.
