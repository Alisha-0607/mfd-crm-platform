### Steps to Run Frontend

> **Stack:** Next.js 15 · React 19 · Tailwind CSS 3 · TypeScript · static export (`output: 'export'`)

#### 1. Prerequisites
- Node.js **18+** (check with `node -v`)
- npm **9+** (check with `npm -v`)

#### 2. Install dependencies
```cmd
cd c:\Users\alish\Downloads\mfd-crm-platform\frontend
npm install
```

#### 3. Development server (hot-reload)
```cmd
npm run dev
```
Opens at **[http://localhost:3000](http://localhost:3000)**. Changes to `src/` are reflected instantly without a full reload.

#### 4. Production build (static export)
```cmd
npm run build
```
Next.js compiles and statically exports all 19 routes to **`frontend/out/`** (configured via `output: 'export'` in `next.config.js`). This is the folder you deploy to any static host (Nginx, S3, Vercel, etc.).

#### 5. Preview the production build locally
```cmd
npx serve out
```
Serves the `out/` folder at **[http://localhost:3000](http://localhost:3000)** (or the next available port). Use this to verify the exported build before deploying.

#### 6. Run tests
```cmd
npm run test
```
Runs the Vitest test suite (config: `vitest.config.mts`).
