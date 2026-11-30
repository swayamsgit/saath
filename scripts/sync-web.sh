#!/bin/sh
# Copy the web UI into the Android and iOS bundles. Run before building either app.
set -e
cd "$(dirname "$0")/.."
rm -rf android/app/src/main/assets/public && cp -r public android/app/src/main/assets/public
rm -rf ios/Saath/web && cp -r public ios/Saath/web && rm -f ios/Saath/web/selftest.js
echo "web UI synced into android/ and ios/"
