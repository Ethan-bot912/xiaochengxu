#!/bin/bash
set -euo pipefail
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUTPUT="${1:-$HOME/Desktop/晓橙序-$(date +%Y%m%d).ipa}"
if [[ "$OUTPUT" != /* ]]; then
  OUTPUT="$PWD/$OUTPUT"
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/xiaochengxu-ipa.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

(
  cd "$ROOT/web"
  bun run typecheck && bun run build && rsync -a --delete client/dist/ ../ios/Resources/WebDist/
)

# 拷贝无签名的工程副本再构建 Release，避免修改仓库里的本机 TEAM 配置或夹带用户数据。
PROJECT_COPY="$STAGE/ios"
mkdir -p "$PROJECT_COPY/Resources"
cp -R "$ROOT/ios/Sources" "$ROOT/ios/Assets.xcassets" "$ROOT/ios/Info.plist" "$PROJECT_COPY/"
cp -R "$ROOT/ios/Resources/WebDist" "$PROJECT_COPY/Resources/"
rsync -a --exclude xcuserdata "$ROOT/ios/Xiaochengxu.xcodeproj" "$PROJECT_COPY/"
sed -i '' -E '/^[[:space:]]*(DEVELOPMENT_TEAM|DevelopmentTeam)[[:space:]]*=/d' "$PROJECT_COPY/Xiaochengxu.xcodeproj/project.pbxproj"

xcodebuild \
  -project "$PROJECT_COPY/Xiaochengxu.xcodeproj" \
  -scheme Xiaochengxu \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$STAGE/derived" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  build

APP_PATH="$STAGE/derived/Build/Products/Release-iphoneos/Xiaochengxu.app"
if [[ ! -d "$APP_PATH" ]]; then
  printf '未找到编译产物：%s\n' "$APP_PATH" >&2
  exit 1
fi

PAYLOAD="$STAGE/ipa/Payload"
mkdir -p "$PAYLOAD"
cp -R "$APP_PATH" "$PAYLOAD/Xiaochengxu.app"
rm -rf "$PAYLOAD/Xiaochengxu.app/_CodeSignature"

(
  cd "$STAGE/ipa"
  LC_ALL=en_US.UTF-8 /usr/bin/zip -qry "$STAGE/out.ipa" Payload
)

mkdir -p "$(dirname "$OUTPUT")"
mv -f "$STAGE/out.ipa" "$OUTPUT"
printf 'IPA 安装包已生成 %s（%s）\n' "$OUTPUT" "$(du -h "$OUTPUT" | awk '{print $1}')"
