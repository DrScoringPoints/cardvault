#!/usr/bin/env bash
# Builds the web bundle and the signed release APK, then copies it to ../artifacts/CardVault-<version>.apk
# Needs: node/npm, JDK 17 (JAVA_HOME), Android SDK (sdk.dir in local.properties), and a keystore
# (keystore.properties here, or cardvault.keystoreProps in local.properties). No keys live in the repo.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd .. && pwd)
(cd "$ROOT" && npm run build:android)
./gradlew --no-daemon :app:assembleRelease
VER=$(sed -n 's/.*versionName = "\(.*\)".*/\1/p' app/build.gradle.kts | head -1)
mkdir -p "$ROOT/artifacts"
OUT="$ROOT/artifacts/CardVault-$VER.apk"
cp app/build/outputs/apk/release/app-release.apk "$OUT"
( cd "$ROOT/artifacts" && sha256sum "CardVault-$VER.apk" | tee "CardVault-$VER.apk.sha256" )
