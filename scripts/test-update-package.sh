#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_DIR="$(mktemp -d "${TMPDIR:-/tmp}/xiaochengxu-package-test.XXXXXX")"
trap 'rm -rf "$TEST_DIR"' EXIT
SCRIPT="晓程序更新.command"
GUIDE="安装前必看.txt"
PROJECT="Xiaochengxu.xcodeproj"
ARCHIVE="$TEST_DIR/update.zip"
EXTRACTED="$TEST_DIR/解压出来的更新包"
FAKE_HOME="$TEST_DIR/测试用户"
INSTALL="$FAKE_HOME/Desktop/晓橙序安装"

bash -n "$ROOT/scripts/make-update-package.sh"
zsh -n "$ROOT/scripts/$SCRIPT"
"$ROOT/scripts/make-update-package.sh" "$ARCHIVE"
unzip -tq "$ARCHIVE"
unzip -l "$ARCHIVE" > "$TEST_DIR/contents"
tail -n 2 "$TEST_DIR/contents"
for entry in "ios-payload/$PROJECT/project.pbxproj" ios-payload/Sources/ ios-payload/Resources/WebDist/index.html \
  ios-payload/Assets.xcassets/ ios-payload/Info.plist; do
  grep -Fq " $entry" "$TEST_DIR/contents"
done
unzip -q "$ARCHIVE" -d "$EXTRACTED"
[[ -x "$EXTRACTED/$SCRIPT" ]]
if grep -Eq '^[[:space:]]*(DEVELOPMENT_TEAM|DevelopmentTeam)[[:space:]]*=' "$EXTRACTED/ios-payload/$PROJECT/project.pbxproj"; then
  printf '更新包带有原工程的签名团队。\n' >&2
  exit 1
fi
grep -Fq '复制下面这段话发给它就行' "$EXTRACTED/$GUIDE"

mkdir -p "$TEST_DIR/bin"
printf '%s\n' \
  '#!/bin/bash' \
  'set -eu' \
  'case "${0##*/}" in' \
  '  open) printf "%s\n" "$1" > "$OPEN_LOG" ;;' \
  '  xcodebuild)' \
  '    [[ " $* " == *" -destination id=00008120-0000000000000001 "* ]]' \
  '    [[ " $* " == *" -allowProvisioningUpdates "* ]]' \
  '    printf "%s\n" "$@" > "$BUILD_LOG"' \
  '    [[ "${MOCK_BUILD_FAIL:-0}" != 1 ]] ;;' \
  '  xcrun)' \
  '    case "$1 $2 $3" in' \
  '      "devicectl list devices") cp "$DEVICES_JSON" "${@: -1}" ;;' \
  '      "xctrace list devices") cat "$XCTRACE_DEVICES" >&2 ;;' \
  '      "devicectl device install")' \
  '        [[ "$4 $5 $6" == "app --device 11111111-1111-1111-1111-111111111111" ]]' \
  '        [[ "$7" == */Debug-iphoneos/Xiaochengxu.app ]]' \
  '        printf "%s\n" "$@" > "$INSTALL_LOG" ;;' \
  '      *) exit 2 ;;' \
  '    esac ;;' \
  'esac' > "$TEST_DIR/bin/open"
cp "$TEST_DIR/bin/open" "$TEST_DIR/bin/xcodebuild"
cp "$TEST_DIR/bin/open" "$TEST_DIR/bin/xcrun"
chmod +x "$TEST_DIR/bin/"*

export OPEN_LOG="$TEST_DIR/open.log" BUILD_LOG="$TEST_DIR/build.log" INSTALL_LOG="$TEST_DIR/install.log"
export DEVICES_JSON="$TEST_DIR/devices.json" XCTRACE_DEVICES="$TEST_DIR/xctrace.txt"
run_updater() {
  local script_path="$1"
  local input="$2"
  printf '%b' "$input" | env HOME="$FAKE_HOME" PATH="$TEST_DIR/bin:$PATH" "$script_path"
}

run_updater "$EXTRACTED/$SCRIPT" '\n'
[[ "$(cat "$OPEN_LOG")" == "$INSTALL/$PROJECT" ]]
diff -rq "$EXTRACTED/ios-payload/$PROJECT" "$INSTALL/$PROJECT"
[[ -x "$INSTALL/$SCRIPT" ]]

PROJECT_FILE="$INSTALL/$PROJECT/project.pbxproj"
awk '
  /CODE_SIGN_STYLE = Automatic;/ { print "\t\t\t\tDEVELOPMENT_TEAM = CHENG12345;" }
  /PRODUCT_BUNDLE_IDENTIFIER = / { sub(/= .*;/, "= com.cheng.app;") }
  { print }
' "$PROJECT_FILE" > "$TEST_DIR/custom.pbxproj"
cp "$TEST_DIR/custom.pbxproj" "$PROJECT_FILE"
printf '%s\n' stale > "$INSTALL/Sources/obsolete.swift"
printf '%s\n' stale > "$INSTALL/Resources/WebDist/assets/obsolete.js"
printf '%s\n' stale > "$INSTALL/Assets.xcassets/obsolete.txt"
printf '%s\n' stale >> "$INSTALL/Resources/WebDist/index.html"
printf '%s\n' stale >> "$INSTALL/Info.plist"
printf '%s\n' stale >> "$INSTALL/$GUIDE"
printf '%s\n' stale >> "$INSTALL/$SCRIPT"
printf '%s\n' 'keep' > "$INSTALL/$PROJECT/local-setting"

run_updater "$EXTRACTED/$SCRIPT" 'x\n\n'
grep -Fq 'DEVELOPMENT_TEAM = CHENG12345;' "$PROJECT_FILE"
grep -Fq 'PRODUCT_BUNDLE_IDENTIFIER = com.cheng.app;' "$PROJECT_FILE"
cmp "$TEST_DIR/custom.pbxproj" "$PROJECT_FILE"
[[ "$(cat "$INSTALL/$PROJECT/local-setting")" == keep ]]
for folder in Sources Resources/WebDist Assets.xcassets; do
  diff -rq "$EXTRACTED/ios-payload/$folder" "$INSTALL/$folder"
done
cmp "$EXTRACTED/ios-payload/Info.plist" "$INSTALL/Info.plist"
cmp "$EXTRACTED/$SCRIPT" "$INSTALL/$SCRIPT"
cmp "$EXTRACTED/$GUIDE" "$INSTALL/$GUIDE"
printf '首次安装和重复更新检查通过。现有工程逐字节保留。\n'

printf '%s\n' \
  '{"result":{"devices":[' \
  '{"identifier":"11111111-1111-1111-1111-111111111111","properties":{"hardware":{"platform":"iOS","deviceType":"iPhone","reality":"physical","udid":"00008120-0000000000000001"},"connection":{"pairingState":"paired","transportType":"wired"}}},' \
  '{"identifier":"22222222-2222-2222-2222-222222222222","hardwareProperties":{"platform":"iOS","deviceType":"iPhone","reality":"physical","udid":"00008120-0000000000000002"},"connectionProperties":{"pairingState":"paired","transportType":"wired"}}' \
  ']}}' > "$DEVICES_JSON"
printf '%s\n' '== Devices ==' '小橙的 iPhone (18.4) (00008120-0000000000000001)' \
  '== Devices Offline ==' '另一台 iPhone (18.4) (00008120-0000000000000002)' \
  '== Simulators ==' 'iPhone Simulator (18.4) (22222222-2222-2222-2222-222222222222)' > "$XCTRACE_DEVICES"
run_updater "$INSTALL/$SCRIPT" '\n\n'
[[ -s "$BUILD_LOG" && -s "$INSTALL_LOG" ]]
printf '直接续期检查通过。编译和安装各用了正确的设备 ID。\n'

rm "$OPEN_LOG" "$INSTALL_LOG"
if MOCK_BUILD_FAIL=1 run_updater "$INSTALL/$SCRIPT" '\n\n'; then
  printf '模拟签名失败时，脚本应显示失败并打开 Xcode。\n' >&2
  exit 1
fi
[[ "$(cat "$OPEN_LOG")" == "$INSTALL/$PROJECT" && ! -e "$INSTALL_LOG" ]]
printf '签名失败时打开 Xcode 的检查通过。\n'
