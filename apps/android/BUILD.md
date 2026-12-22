# Siwu Connect Android app (Trusted Web Activity)

This folder is the Android wrapper that opens https://siwuconnect.com full-screen. It was generated with
@bubblewrap/core 1.24.1 (package `com.siwuconnect.app`). App content comes from the website, so most updates
need no new app version — only change this when the icon, name or Android settings change.

## Build a new version
1. Raise `versionCode` (by 1) and `versionName` in `app/build.gradle` (and `appVersionCode`/`appVersion` in `twa-manifest.json`).
2. Needs JDK 17+ and the Android SDK (platform 36, build-tools 36): `echo "sdk.dir=/path/to/android-sdk" > local.properties`
3. `./gradlew bundleRelease assembleRelease`
4. Sign with the founder's private **upload key** (never committed):
   - AAB: `jarsigner -keystore upload.keystore -sigalg SHA256withRSA -digestalg SHA-256 app/build/outputs/bundle/release/app-release.aab upload`
   - APK: `zipalign -p 4` then `apksigner sign --ks upload.keystore --ks-key-alias upload`

## Built by GitHub (no computer needed)
`.github/workflows/android.yml` builds and signs the Play bundle whenever `apps/android` changes. The upload key
lives only in the repository's GitHub Actions secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
optional `ANDROID_KEY_PASSWORD` / `ANDROID_KEY_ALIAS`, default alias `upload`). The signed
`siwu-connect-<version>-code<N>.aab` is in the run's **Artifacts** (kept 30 days); upload it in Play Console.

## Full-screen check
`/.well-known/assetlinks.json` (apps/site, `ANDROID_CERT_SHA256`) must list the upload key fingerprint (for the
direct-download APK) and the Play **App signing key** fingerprint (for installs from Google Play).
