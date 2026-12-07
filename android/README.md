# CardVault for Android (sideload)

A thin Kotlin shell around the CardVault web app. The Vite build is bundled into the APK as assets and served
through `WebViewAssetLoader` at `https://appassets.androidplatform.net/`, so the app opens offline. Card data
(YGOPRODeck) and sync (api.github.com) still use the network. Prices use a same-origin snapshot (`tcgcsv-prices.json`) of tcgcsv Unlimited and 1st Edition market prices, not a live tcgcsv.com call (that host has no CORS). Personal use, no ads, no sign-in, only the
`INTERNET` permission.

- Package `com.cardvault.app`, minSdk 26, targetSdk 36, version 1.0.2 (versionCode 3).
- DOM storage on: the collection lives in IndexedDB/localStorage inside the app. It is separate from the browser
  copy of the site, so move data across with a JSON backup or GitHub Sync.
- Hardware Back walks the hash router, then leaves the app.
- File import and Restore use the system file picker. Backup/CSV exports are saved to Downloads.
- `window.confirm()` is shown as a native dialog. Links to other sites open in the browser.
- The web bundle is built with `npm run build:android` (Vite target chrome83, so older Android System WebViews
  can parse it). No web source files are changed for the app.

## Build

```
# repo root: npm install once, then
android/build-apk.sh        # builds dist-android, then the signed release APK -> artifacts/CardVault-<version>.apk
```

Needs JDK 17, the Android SDK (`sdk.dir` in `android/local.properties`) and a keystore. Point
`cardvault.keystoreProps` in `android/local.properties` at a properties file (see `keystore.properties.example`).
No keys or passwords are in the repo (`*.jks`, `keystore.properties`, `local.properties` are git-ignored).
`assembleDebug` builds a side-by-side `com.cardvault.app.debug` with WebView devtools enabled (chrome://inspect).
