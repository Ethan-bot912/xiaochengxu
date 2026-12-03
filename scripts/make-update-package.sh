#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUTPUT="${1:-$HOME/Desktop/晓橙序-更新包-$(date +%Y%m%d).zip}"
if [[ "$OUTPUT" != /* ]]; then
  OUTPUT="$PWD/$OUTPUT"
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/xiaochengxu-package.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

(
  cd "$ROOT/web"
  bun run typecheck && bun run build && rsync -a --delete client/dist/ ../ios/Resources/WebDist/
)

PACKAGE="$STAGE/package"
PAYLOAD="$PACKAGE/ios-payload"
PROJECT="Xiaochengxu.xcodeproj"
SCRIPT="晓程序更新.command"
mkdir -p "$PAYLOAD/Resources"
cp -R "$ROOT/ios/Sources" "$ROOT/ios/Assets.xcassets" "$ROOT/ios/Info.plist" "$PAYLOAD/"
cp -R "$ROOT/ios/Resources/WebDist" "$PAYLOAD/Resources/"
rsync -a --exclude xcuserdata "$ROOT/ios/$PROJECT" "$PAYLOAD/"
sed -i '' -E '/^[[:space:]]*(DEVELOPMENT_TEAM|DevelopmentTeam)[[:space:]]*=/d' "$PAYLOAD/$PROJECT/project.pbxproj"

cp "$ROOT/scripts/$SCRIPT" "$PACKAGE/$SCRIPT"
chmod +x "$PACKAGE/$SCRIPT"
if xattr -p com.apple.quarantine "$PACKAGE/$SCRIPT" >/dev/null 2>&1; then
  xattr -d com.apple.quarantine "$PACKAGE/$SCRIPT"
fi

printf '%s\n' \
  '1. 升级前在手机 App 的安全中心点「导出备份包(.zip)」，把备份存到微信或网盘。' \
  '2. 在 Mac 解压更新包，双击「晓程序更新.command」。若被拦截，右键点「打开」；仍打不开就到「系统设置 → 隐私与安全性」点「仍要打开」。' \
  '3. 用数据线连上 iPhone，解锁并点「信任这台电脑」。脚本会把文件放进「桌面 / 晓橙序安装」。' \
  '4. 第一次用自己的签名安装时，在 Xcode 左侧点蓝色 Xiaochengxu → TARGETS → Xiaochengxu → Signing & Capabilities。开启 Automatically manage signing，选自己的 Apple ID Team，设置唯一的 Bundle Identifier 并记好。选顶部的真机 iPhone，按 ⌘+R。' \
  '5. 以后用同一个 Team 和包名覆盖安装，千万别删旧 App。每 7 天续期时，双击「桌面 / 晓橙序安装」里的「晓程序更新.command」即可。' \
  '只有第一次从别人的签名换成自己的 Apple ID 时，才需要先备份、确认备份包已保存，再卸载旧版。装好后在安全中心点「从备份还原」选刚导出的 .zip。' \
  '' \
  '如果不会操作，或遇到 Xcode 报错、找不到真机，可以打开 Mac 上的 Codex，让它帮你检查桌面上的安装目录。复制下面这段话发给它就行。' \
  '帮我检查桌面上的「晓橙序安装」，配合「晓程序更新.command」或 Xcode 把果小橙更新/重签到我插着数据线的 iPhone 上（千万别卸载手机里原来的 App），遇到签名或信任弹窗也一步步告诉我怎么点。' \
  > "$PACKAGE/安装前必看.txt"

(
  cd "$PACKAGE"
  LC_ALL=en_US.UTF-8 /usr/bin/tar --format zip --no-mac-metadata -cf "$STAGE/update.zip" ios-payload "$SCRIPT" 安装前必看.txt
)
mv -f "$STAGE/update.zip" "$OUTPUT"
printf '更新包已生成 %s（%s）\n' "$OUTPUT" "$(du -h "$OUTPUT" | awk '{print $1}')"
