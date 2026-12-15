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

## 2. Build & Sync with `APP_URL`

Set `APP_URL` to your live HTTPS URL, build the frontend, sync Capacitor, and generate Android icons from `frontend/assets/`:

```bash
# macOS / Linux
export APP_URL=https://your-service.onrender.com
npm run build
npx cap sync android
npm run cap:icons

# Windows PowerShell
$env:APP_URL="https://your-service.onrender.com"
npm run build
npx cap sync android
npm run cap:icons
```

> `androidScheme` is `'https'` and `cleartext` is `false` in `frontend/capacitor.config.ts`, so `APP_URL` **must** use `https://`.
> If you need to change the package identifier (`com.anvesh.app`), update `appId` in `frontend/capacitor.config.ts` **before** publishing your first release.

## 3. Open in Android Studio

```bash
npm run cap:open
```

Wait for Gradle sync to complete.

## 4. Generate a Signed App Bundle (`.aab`)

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
