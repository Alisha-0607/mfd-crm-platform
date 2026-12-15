import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor configuration for the Anvesh Android wrapper.
 *
 * Icons & Splash Screen:
 * Reuse the existing violet PWA icon assets in `public/icons/`:
 * - `public/icons/icon-512.png` (standard launcher / splash artwork)
 * - `public/icons/icon-512-maskable.png` (adaptive icon foreground)
 * Generate Android mipmap & splash resources via `@capacitor/assets` or
 * Android Studio Image Asset Studio before building a release AAB.
 * See `../docs/ANDROID.md` for full build and signing instructions.
 */
const config: CapacitorConfig = {
  // Editable before the first Google Play release (must remain fixed once published).
  appId: 'com.anvesh.app',
  appName: 'Anvesh',
  webDir: 'out',
  server: {
    url: process.env.APP_URL,
    androidScheme: 'https',
    cleartext: false,
  },
};

export default config;
