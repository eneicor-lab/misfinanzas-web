#!/usr/bin/env bash
set -euo pipefail
mkdir -p artifacts
rm -f "$RUNNER_TEMP/native-backend-ready" "$RUNNER_TEMP/native-backend-stop"
export MF_NATIVE_PROOF=1 MF_COMMIT_MESSAGE=native-state-proof
bash tests/database/run-operations-276.sh > artifacts/native-isolated-backend.log 2>&1 &
backend=$!
trap 'touch "$RUNNER_TEMP/native-backend-stop"; kill "$backend" 2>/dev/null || true' EXIT
for i in $(seq 1 120); do
 if test -f "$RUNNER_TEMP/native-backend-ready"; then break;fi
 if ! kill -0 "$backend" 2>/dev/null; then tail -n 50 artifacts/native-isolated-backend.log;exit 1;fi
 sleep 1
done
test -f "$RUNNER_TEMP/native-backend-ready"
python tools/qa-integrated-android-i.py
test_apk=$(find android/app/build/outputs/apk/androidTest -type f -name '*.apk' -print -quit)
test -n "$test_apk"
adb install -t -r "$test_apk"
node tests/native-notification-real-276.cjs
# The instrumentation package is privileged test material, never a distributed deliverable.
adb uninstall co.misfinanzas.dev.test
rm -f "$test_apk"
