# Building the Anvesh Windows Desktop App

This guide covers building the Anvesh Electron desktop wrapper for Windows (`.exe` NSIS installer).

## Prerequisites

- **Node.js** (18+) and **npm**
- **Windows** (or Wine when cross-building from macOS/Linux)
- `desktop/build/icon.ico` present

## 1. Install Packages

From `desktop/`:

```bash
npm install
```

## 2. Configure `APP_URL`

Set `APP_URL` in your environment (or set `appUrl` in `desktop/config.json` when packaging for a fixed production URL). If neither is set, the app defaults to `http://localhost:3000`.

```powershell
# Windows PowerShell
$env:APP_URL="https://your-service.onrender.com"
```

## 3. Build the Windows Installer

From `desktop/`:

```bash
npm run dist
```

The NSIS installer is written to `desktop/dist/`.

## SmartScreen Warning (Unsigned Installer)

Because the generated `.exe` installer is not code-signed with an Authenticode certificate, Windows Defender SmartScreen will show an **"Windows protected your PC" / "Unknown publisher"** warning on first launch. Click **More info → Run anyway** to proceed, or sign the binary with a valid code-signing certificate before distributing externally.
