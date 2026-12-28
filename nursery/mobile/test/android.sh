#!/usr/bin/env bash
# سيرفر تجربة ببيانات وهمية، وبعدها التطبيق على الموبايل الوهمي
set -euo pipefail
(cd .. && DEMO=1 PORT=3111 DB_FILE=/tmp/nursery-test.db exec node --no-warnings server.js) & SRV=$!
trap 'kill $SRV; mkdir -p shots; adb logcat -d -t 1500 > shots/log.txt || true' EXIT
for _ in $(seq 30); do curl -sf http://127.0.0.1:3111/api/public > /dev/null && break; sleep 1; done
adb install -g -r test.apk
node test/android.mjs
