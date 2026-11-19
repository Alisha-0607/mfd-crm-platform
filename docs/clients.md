# Client Platforms Guide: Web App, PWA, Desktop & Landing Page

This document provides setup, operational, and customization instructions for the MFD CRM client platforms built in Stage 9.

---

## 1. Running the Web Application

The frontend is built with Next.js (App Router, TypeScript) and Tailwind CSS with static export (`output: 'export'`), making it compatible with Render Static Sites, Vercel, AWS S3/CloudFront, and Electron packaging.

### Development Mode
```cmd
cd frontend
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Static Export
```cmd
cd frontend
npm run build
```
The optimized static build is emitted to `frontend/out/`.

---

## 2. Progressive Web App (PWA) Installation

The web application is fully PWA-compliant with offline shell caching:
- **Manifest**: Located at `frontend/public/manifest.webmanifest`
- **Service Worker**: Located at `frontend/public/sw.js` (registered in production, caches only shell and assets, strictly bypassing API calls and tokens).
- **Icons**: 192px and 512px standard and maskable icons in `frontend/public/icons/`.

### How to Install:
1. Open the application in Chrome, Edge, or mobile Safari/Chrome.
2. Click the **Install** icon in the address bar (or select "Add to Home Screen" on mobile).
3. The application runs as a standalone window with custom theme colors (`#190019` ink and `#FBE4D8` cream).

---

## 3. Desktop Application (Electron)

The desktop distribution packages the Next.js static export using Electron, with strict isolation (`contextIsolation: true`, `nodeIntegration: false`, external link protection).

### Development Running
```cmd
cd desktop
npm start
```

### Building the Windows NSIS Installer
```cmd
cd desktop
npm run build
```
Output:
`desktop/dist/MFD CRM Platform Setup 1.0.0.exe` (Standalone Windows installer).

---

## 4. Environment Variables

The frontend strictly enforces credential isolation. It never contains the Supabase secret/service key or backend API keys. Only public variables are supported.

### Configuration (`frontend/.env.local`):
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```
Template with blank values is preserved at `frontend/.env.example`.

---

## 5. Renaming the Application

The product branding can be changed with one-line edits:
1. **App Name & Tagline**:
   Edit `frontend/src/config/brand.ts`:
   ```typescript
   export const APP_NAME = "Your App Name";
   export const TAGLINE = "The AI-Native Workspace for Modern Mutual Fund Distributors";
   ```
2. **Landing Page**:
   Edit constants at top of `frontend/public/landing.html`:
   ```javascript
   const APP_NAME = "Your App Name";
   ```
3. **Desktop App**:
   Edit `productName` in `desktop/package.json`:
   ```json
   "productName": "Your App Name"
   ```
