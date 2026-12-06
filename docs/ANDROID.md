# Building a Signed Android App Bundle (AAB)

This guide covers wrapping the Anvesh web app with Capacitor and producing a signed `.aab` in Android Studio for Google Play.

## Prerequisites

- **Node.js** (18+) and **npm**
- **Android Studio** (with Android SDK, SDK Platform-Tools, and JDK 17+)
- **Live Render URL** for the deployed web app (`APP_URL`, HTTPS)

## 1. Install Dependencies & Initialize Android Project

From `frontend/`:

```bash
npm install
npx cap add android
```

> `npx cap add android` creates the `frontend/android/` native project (only needed once).

## 2. Configure Icons & Splash Screen

Reuse the existing violet PWA icons located in `frontend/public/icons/`:

- `public/icons/icon-512.png` — base app icon and splash screen emblem
- `public/icons/icon-512-maskable.png` — adaptive icon foreground

To generate all Android density buckets (`mipmap-*` and `drawable-*`) automatically:

1. Copy `frontend/public/icons/icon-512.png` to `frontend/assets/icon.png` (and optionally `icon-512-maskable.png` to `frontend/assets/icon-foreground.png`, plus a `splash.png` centered on your brand background).
2. Run:
   ```bash
   npx @capacitor/assets generate --android
   ```
   Alternatively, right-click `app/res` in Android Studio → **New → Image Asset** and select `frontend/public/icons/icon-512.png`.

## 3. Sync Configuration with Live `APP_URL`

Set `APP_URL` to your live HTTPS Render URL and sync Capacitor:

```bash
# macOS / Linux
APP_URL=https://your-service.onrender.com npm run cap:sync

# Windows PowerShell
$env:APP_URL="https://your-service.onrender.com"; npm run cap:sync
```

> `cleartext` is set to `false` in `frontend/capacitor.config.ts`, so `APP_URL` **must** use `https://`.
> If you need to change the package identifier (`com.anvesh.app`), update `appId` in `frontend/capacitor.config.ts` **before** publishing your first release.

## 4. Open in Android Studio

```bash
npm run cap:open
```

Wait for Gradle sync to complete.

## 5. Generate a Signed App Bundle (`.aab`)

1. In Android Studio, select **Build → Generate Signed Bundle / APK…**.
2. Choose **Android App Bundle** and click **Next**.
3. Under **Key store path**:
   - Click **Create new…** (for a first release) or **Choose existing…**.
   - Store the `.jks` / `.keystore` file **outside** the repository (or ensure it matches `*.jks` / `*.keystore` in `.gitignore`).
   - Fill in the **Key store password**, **Key alias**, and **Key password**, then click **Next**.
4. Select the **release** build variant and click **Create**.
5. Android Studio outputs the signed bundle at:
   `frontend/android/app/release/app-release.aab`

## Security Reminders

- **Never commit** `*.jks`, `*.keystore`, `local.properties`, or keystore passwords to git.
- Back up your upload keystore and passwords in a secure password manager; losing them prevents updating the app on Google Play.
