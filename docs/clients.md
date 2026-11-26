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
3. The application runs as a standalone window with custom theme colors (`#1E1512` ink and `#FBF4DC` cream background).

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
`desktop/dist/Anvesh Setup 1.0.0.exe` (Standalone Windows installer).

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

## 5. Homepage Component Architecture

The public-facing homepage (`/`) is a React component tree under `frontend/src/components/landing/`. It replaced the former static landing page in Phase 4 of the homepage rebuild.

### Component Files

| File | Purpose |
|------|---------|
| `src/components/landing/Landing.tsx` | Root `"use client"` component; imports all section components, runs Supabase session check, and passes scroll refs down |
| `src/components/landing/Nav.tsx` | Floating pill navbar — sticky `top: 16px`, `min(1100px, 92vw)` width, paper 80% + `backdrop-filter` blur, Anton logo + poppy dot, PRODUCT / AGENTS / API / CONTACT anchors, outlined SIGN IN + poppy TRY THE DEMO |
| `src/components/landing/Hero.tsx` | 100vh section — mono badge, 3D cube verb flipper (Reconcile / Remember / Reply / Build), Pinyon Script "while you advise." in poppy, subline, CTA pills, scroll hint |
| `src/components/landing/Objects3D.tsx` | 10 glossy CSS-only 3D objects on an S-curve (4 gold coins, 1 tangerine % coin, 2 rings, 2 cerulean cubes, 1 gem polygon), 3 depth layers, 8° pointer tilt, 20 CSS sparkles |
| `src/components/landing/Takeover.tsx` | Pinned 300vh dark reveal — `clip-path` circle expanding into `--night`, 3 sliding faded cream words, tilted glass card with live SVG chart and Anton count-up figure |
| `src/components/landing/Steps.tsx` | Pinned 300vh on peach — 160° gradient panel (#5C1118 → #D7261E → #F28C28), tilted glass card swapping per step, Anton IMPORT / REVIEW / ADVISE list |
| `src/components/landing/AgentCube.tsx` | Dual synced 3D boxes (perspective 1600px, preserve-3d) — left text face + right visual face per agent, auto-advance 4s, keyboard / swipe / wheel-snap controls |
| `src/components/landing/Finale.tsx` | Radial wine → night bg, central coin, 6 radiating objects with SVG lines, poppy CTA pill |
| `src/components/landing/Footer.tsx` | 6px top edge (tangerine → poppy → wine), four link columns (Product / Agents / API / Legal), mono footnote |
| `src/components/landing/useScrollProgress.ts` | Scroll engine hook (see §5.1 below) |
| `src/components/landing/landing.module.css` | All homepage CSS — tokens, layout, 3D transforms, animations, responsive |

**Entry point:** `frontend/src/app/page.tsx` is a Next.js **server component** that sets `<Metadata>` and renders `<Landing/>`. A signed-in Supabase session triggers `router.replace("/dashboard")` after first paint without blocking render.

### 5.1 Scroll Engine (`--p`)

A single **passive** scroll event listener, throttled by `requestAnimationFrame`, writes the CSS custom property `--p` (a float from `0` to `1`) directly onto each pinned section's DOM node. This gives every animated element in that section a live progress value via CSS `calc()` and `@property` without any React state updates per frame, keeping GPU compositing smooth at 60 fps.

```
scroll event → rAF gate → section.getBoundingClientRect()
  → p = clamp((viewportTop - sectionTop) / sectionHeight, 0, 1)
  → section.style.setProperty('--p', p.toFixed(4))
```

Animations pause when `document.hidden === true` (tab not visible). `prefers-reduced-motion` falls back to static layouts with no motion.

### 5.2 Renaming Notes

| Old | New | Reason |
|-----|-----|--------|
| Former static landing | `src/app/page.tsx` → `<Landing/>` | Converted to React component tree |
| `src/components/landing/DarkTakeover.tsx` | `Takeover.tsx` | Renamed during full rewrite |

### 5.3 Nav API Anchor Behaviour

The **API** nav link routes to `/developers` when the user is signed in, and to `/login` when not signed in (resolved at click time in `Nav.tsx`).

---

## 5. Renaming the Application

The product branding can be changed with one-line edits:
1. **App Name & Tagline**:
   Edit `frontend/src/config/brand.ts`:
   ```typescript
   export const APP_NAME = "Anvesh";
   export const TAGLINE = "AI-Native Wealth & Enterprise Support Hub";
   ```
2. **Landing Page**:
   The landing page is now a Next.js component at `frontend/src/components/landing/Landing.tsx` powered by `frontend/src/config/brand.ts`. Renaming `APP_NAME` in `brand.ts` automatically updates the landing page, navigation, and page metadata. There are no static HTML files to edit.
3. **Desktop App**:
   Edit `productName` in `desktop/package.json`:
   ```json
   "productName": "Anvesh"
   ```

---

## 6. Design System

The application uses an **Editorial Warmth & Precision** design system featuring bold uppercase display typography, script accents, floating pill navigation, paper cards with hairline borders, and page-specific hue accents.

### Palette Table
| Token | Light Theme | Dark Theme | Purpose |
| :--- | :--- | :--- | :--- |
| **Page Background (`--bg`)** | `#FBF4DC` | `#14100F` | Main application background |
| **Paper (`--paper`)** | `#FFFBEF` | `#1E1816` | Cards, modals, base containers |
| **Sand (`--sand`)** | `#F1E6C8` | `#2A211E` | Secondary cards, subtle backgrounds, table headers |
| **Ink (Text Primary)** | `#1E1512` | `#FBF4DC` | Headings, primary text, dark buttons/borders |
| **Muted (Text Secondary)** | `#6B5E55` | `rgba(251, 244, 220, 0.62)` | Subtitles, labels, timestamps |
| **Hairline Border (`--line`)** | `rgba(30, 21, 18, 0.12)` | `rgba(251, 244, 220, 0.12)` | 1px hairline borders |
| **Poppy (`--poppy`)** | `#D7261E` | `#D7261E` | Sole primary CTA button color, active indicator dot/underline |
| **Tangerine (`--tangerine`)** | `#F28C28` | `#F28C28` | Dashboard accent, warm highlights |
| **Gold (`--gold`)** | `#E8B923` | `#E8B923` | Opportunities accent, alert chips |
| **Cerulean (`--cerulean`)** | `#A5BCD6` | `#A5BCD6` | Search accent, info badges, secondary charts |
| **Teal (`--teal`)** | `#1F7A87` | `#1F7A87` | Clients & Agent Activity accent |
| **Sage (`--sage`)** | `#8FA05A` | `#8FA05A` | Import & WhatsApp accent, success badges |
| **Pink (`--pink`)** | `#F29CC0` | `#F29CC0` | Review queue accent |
| **Peach (`--peach`)** | `#F8D9BC` | `#F8D9BC` | Soft tinted backgrounds |
| **Yellow (`--yellow`)** | `#F5EFC6` | `rgba(245, 239, 198, 0.15)` | Pending status badges, warning chips |
| **Wine (`--wine`)** | `#5C1118` | `#5C1118` | Commissions accent, destructive actions, night panel |
| **Night (`--night`)** | `#0F1A30` | `#0F1A30` | Night band containers, command center & AI builder hero |

### Typography
- **Display Font (`--font-display`)**: Anton (`@fontsource/anton`), UPPERCASE, tight line-height 0.95; used for H1 headings, big stat values, and logo mark.
- **Script Font (`--font-script`)**: Pinyon Script (`@fontsource/pinyon-script`); one accented word per hero rendered in poppy.
- **Body Font (`--font-body`)**: Archivo (`@fontsource-variable/archivo`); all body text, descriptions, table contents, and inputs.
- **Mono Font (`--font-mono`)**: Space Mono (`@fontsource/space-mono`); captions, timestamps, code snippets, and badge tags like `[ VERIFIED · ID ]`.
- **Navigation & Labels**: Archivo 600, 13px, uppercase, tracking 0.1em (`tracking-[0.1em] text-[13px] font-semibold uppercase`).

### Accent Map (`data-hue`)
Pages define `data-hue` on their top-level container, dynamically scoping `--accent`:
- `/dashboard`: `tangerine`
- `/clients`, `/agent-activity`: `teal`
- `/import`, `/whatsapp`: `sage`
- `/review`: `pink`
- `/opportunities`: `gold`
- `/commissions`: `wine`
- `/search`: `cerulean`
- `/command-center`, `/ai-builder`: `night`
- `/developers`: `night`
- `/settings`: `teal`

### Where Tokens Live
1. **CSS Variables**: `frontend/src/app/globals.css` defines `:root` (light) and `.dark` variables.
2. **Tailwind Config**: `frontend/tailwind.config.ts` maps semantic utilities (`bg-paper`, `text-ink`, `border-line`, `bg-poppy`, etc.) to CSS variables and token values.
3. **Brand Constants**: `frontend/src/config/brand.ts` exports `APP_NAME`, `TAGLINE`, `DEMO_URL`, `API_DOCS_URL`, and `BRAND_COLORS`.

### How to Change Palette, Fonts, and Accent Map
- **To Change Palette Colors**:
  1. Update CSS custom properties in `frontend/src/app/globals.css` under `:root` and `.dark`.
  2. Update corresponding tokens in `frontend/tailwind.config.ts` if adding new names.
  3. Re-run `node scripts/generate-icons.js` in `frontend/` to regenerate PWA icons with the new primary color.
- **To Change Fonts**:
  1. Install new self-hosted font packages via npm in `frontend/package.json`.
  2. Import them at the top of `frontend/src/app/globals.css`.
  3. Update `fontFamily` tokens (`display`, `script`, `body`, `mono`) in `frontend/tailwind.config.ts`.
- **To Change Page Accent Map**:
  1. Change the `data-hue="<color>"` attribute on the top-level page wrapper `<div>` in `frontend/src/app/<route>/page.tsx`.
  2. The CSS variable `--accent` and Tailwind classes referencing `var(--accent)` will automatically update to that hue.

### Theme Toggle
Theme management is handled by `ThemeProvider` in `frontend/src/components/layout/ThemeContext.tsx`. It toggles the `.dark` class on the `<html>` root element and persists the choice in `localStorage` under the `theme` key. The floating navbar (`TopNavbar.tsx`) includes a one-click Sun/Moon toggle button.
