# Windows Desktop Software & Auto-Update Guide

This folder wraps the shared **Geotechnical Installation Tool** web app in a standalone Windows `.exe` application using **Electron**, **`electron-builder`**, and **`electron-updater`**.

Because it lives in `/desktop`, it stays completely separate from Capacitor Android builds and the AI Studio web preview.

---

## 1. Test or Build Locally on Your Windows PC

From your project root folder (e.g. `E:\Dokumenty\Praca\UnEarthed\App\geopulse-extensometer`):

```powershell
npm install
npm run build
cd desktop
npm install
npm run build:win
```

When finished, your standalone installer `.exe` (plus `latest.yml` for updates) will be created in:
`release-windows\Geotechnical Installation Tool Setup 1.19.0.exe`

To preview the desktop window locally without creating an installer:
```powershell
cd desktop
npm start
```

---

## 2. Enable Automated In-App Updates (Free via GitHub Releases)

1. Create a **GitHub** repository (for example, `geopulse-extensometer` — **Public** repositories give unlimited free GitHub Actions minutes and require no login tokens inside the installed app to download updates).
2. In `desktop/electron-builder.yml`, replace `YOUR_GITHUB_USERNAME` and `repo` with your GitHub username and repository name (or let the GitHub Actions workflow fill it in automatically).
3. Push your project to GitHub, then either:
   - Push a version tag like `v1.19.0` (and later `v1.20.0`, `v1.21.0`, etc.):
     ```powershell
     git tag v1.19.0
     git push origin v1.19.0
     ```
   - **Or** open the **Actions** tab on GitHub → **Build & Publish Windows Installer** → **Run workflow**.
4. GitHub automatically builds the Windows `.exe` installer + `latest.yml` and attaches them to a **GitHub Release**.
5. Any user running the installed Windows software can click **Updates** in the top header (or **Help → Check for Updates...**), or wait for the automatic startup check, download the update inside the app, and click **Restart & Install**—with all projects, boreholes, and Saved Reports preserved!

---

## Version Number Rule for Auto-Updates
Always use **3-part SemVer** in `desktop/package.json` (`1.19.0`, `1.20.0`, `1.20.1`, etc.) and increase it with each release so `electron-updater` detects the newer build.
