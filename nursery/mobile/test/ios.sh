#!/usr/bin/env bash
# نفس التطبيق على iPhone وهمي قدام سيرفر تجربة، وصورة لكل شاشة
set -euo pipefail
(cd .. && DEMO=1 PORT=3111 DB_FILE=/tmp/nursery-test.db exec node --no-warnings server.js) & SRV=$!
node test/ios-door.mjs > door.txt & DOOR=$!
trap 'kill $SRV $DOOR; cp door.txt shots/ || true' EXIT
mkdir -p shots; APP=build/Build/Products/Debug-iphonesimulator/App.app
UDID=$(xcrun simctl list devices available -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print([x['udid'] for k in sorted(d) if 'iOS' in k for x in d[k] if x['name'].startswith('iPhone')][-1])")
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b
plutil -replace NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$APP/Info.plist"
show() { # اسم الصورة، ومسار البداية
  python3 - "$APP/capacitor.config.json" "$2" <<'PY'
import json, sys
p, start = sys.argv[1:]; c = json.load(open(p)); c['server'].update(url='http://localhost:3112', cleartext=True); c['server']['appStartPath'] = start; json.dump(c, open(p, 'w'))
PY
  xcrun simctl terminate "$UDID" co.digitell.nursery 2>/dev/null || true
  xcrun simctl install "$UDID" "$APP"; xcrun simctl launch "$UDID" co.digitell.nursery; sleep "${3:-14}"
  xcrun simctl io "$UDID" screenshot "shots/$1.png"
}
show 1-login "/" 30
show 2-parent-day "/__as?role=parent&go=day"
show 3-games "/__as?role=parent&go=play"
show 4-teacher "/__as?role=teacher&go=room"
show 5-manager "/__as?role=manager&go=fees"
cat door.txt; test "$(grep -c SEEN door.txt)" -ge 5; grep -q '"Haptics"' door.txt
