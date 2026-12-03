#!/bin/zsh
set -eo pipefail

BUILD_DIR=""
finish() {
  local result=$?
  if [[ -n "$BUILD_DIR" ]]; then
    rm -rf "$BUILD_DIR"
  fi
  if [[ "$result" -ne 0 ]]; then
    printf '\n操作中断了，请查看上面的报错。请保留手机上的旧 App。\n'
  fi
  printf '\n按回车关闭。\n'
  IFS= read -r _ || true
  exit "$result"
}
trap finish EXIT

INSTALL_DIR="$HOME/Desktop/晓橙序安装"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT="$INSTALL_DIR/Xiaochengxu.xcodeproj"
PROJECT_FILE="$PROJECT/project.pbxproj"
PAYLOAD="$SCRIPT_DIR/ios-payload"
SCRIPT="晓程序更新.command"
GUIDE="安装前必看.txt"

open_xcode() {
  printf '\n在 Xcode 顶部选中你连着线的 iPhone 真机，然后按 ⌘+R 覆盖安装。\n'
  if ! open "$PROJECT"; then
    printf '打开失败。请确认已安装 Xcode，再到「桌面 / 晓橙序安装」手动打开 Xiaochengxu.xcodeproj。\n'
    exit 1
  fi
}

printf '晓橙序安装和续期\n安装位置是「桌面 / 晓橙序安装」。请保留手机上的旧 App。\n'

if [[ -d "$PAYLOAD" ]]; then
  printf '\n第 1 步 · 检查更新包并同步文件。\n'
  if [[ ! -d "$PAYLOAD/Sources" || ! -d "$PAYLOAD/Resources/WebDist" ||
        ! -d "$PAYLOAD/Assets.xcassets" || ! -f "$PAYLOAD/Info.plist" ||
        ! -f "$PAYLOAD/Xiaochengxu.xcodeproj/project.pbxproj" ||
        ! -f "$SCRIPT_DIR/$SCRIPT" || ! -f "$SCRIPT_DIR/$GUIDE" ]]; then
    printf '更新包文件不齐，请重新解压完整压缩包，再打开里面的脚本。\n'
    exit 1
  fi

  mkdir -p "$INSTALL_DIR/Resources"
  for folder in Sources Resources/WebDist Assets.xcassets; do
    rsync -a --checksum --delete-after "$PAYLOAD/$folder/" "$INSTALL_DIR/$folder/"
  done
  cp "$PAYLOAD/Info.plist" "$SCRIPT_DIR/$GUIDE" "$INSTALL_DIR/"
  install -m 755 "$SCRIPT_DIR/$SCRIPT" "$INSTALL_DIR/$SCRIPT"

  if [[ -f "$PROJECT_FILE" ]]; then
    printf '已保留你原有的 Apple ID 签名和包名设置！\n'
  else
    cp -R "$PAYLOAD/Xiaochengxu.xcodeproj" "$INSTALL_DIR/"
    printf '首次安装文件已放好。\n'
  fi
elif [[ ! -f "$PROJECT_FILE" ]]; then
  printf '桌面没有安装好的工程。请先解压更新包，再打开解压文件夹里的「晓程序更新.command」。\n'
  exit 1
else
  printf '\n第 1 步 · 找到了桌面上的 Xcode 工程，准备续期。\n'
fi

if ! grep -Eq '^[[:space:]]*DEVELOPMENT_TEAM[[:space:]]*=[[:space:]]*"?[[:alnum:]]+"?[[:space:]]*;' "$PROJECT_FILE"; then
  printf '\n第 2 步 · 首次安装请先在 Xcode 里设好签名。\n'
  printf '%s\n' \
    '1. 左侧点蓝色 Xiaochengxu，再在 TARGETS 选 Xiaochengxu → Signing & Capabilities。' \
    '2. 勾选 Automatically manage signing，在 Team 选择你自己的 Apple ID。' \
    '3. 把 Bundle Identifier 改成你自己的唯一包名，例如 com.chengname.xiaochengxu，记好以后继续用。' \
    '4. 用数据线连上 iPhone，解锁并点「信任这台电脑」。'
  open_xcode
  exit 0
fi

printf '\n第 2 步 · 用数据线连上 iPhone，解锁后点「信任这台电脑」。\n'
printf '准备好后按回车继续，或输入 x 直接打开 Xcode 手动点运行。\n'
IFS= read -r answer
if [[ "$answer" == x || "$answer" == X ]]; then
  open_xcode
  exit 0
fi

printf '\n第 3 步 · 查找已连接的 iPhone 真机。\n'
BUILD_DIR="$(mktemp -d "${TMPDIR:-/tmp}/xiaochengxu-build.XXXXXX")"
if ! xcrun devicectl list devices --timeout 15 -q -j "$BUILD_DIR/devices.json"; then
  printf 'Xcode 命令行工具查询设备失败。请在 Xcode 里选你的 iPhone 手动安装。\n'
  open_xcode
  exit 1
fi

# devicectl list 会列出历史配对过的有线设备，再逐台用 device info 探测当前是否真的连通。
if ! candidates="$(/usr/bin/osascript -l JavaScript -e '
  ObjC.import("Foundation");
  function readFile(path) {
    return ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null));
  }
  function run(argv) {
    const devices = JSON.parse(readFile(argv[0])).result.devices;
    const iphones = devices.filter(device => {
      const hardware = device.properties?.hardware ?? device.hardwareProperties;
      const connection = device.properties?.connection ?? device.connectionProperties;
      return hardware?.platform === "iOS" && hardware.deviceType === "iPhone" &&
        hardware.reality === "physical" && connection?.pairingState === "paired" &&
        connection.transportType === "wired" && hardware.udid && device.identifier;
    });
    return iphones.map(device => {
      const hardware = device.properties?.hardware ?? device.hardwareProperties;
      return hardware.udid + " " + device.identifier;
    }).join("\n");
  }
' "$BUILD_DIR/devices.json")"; then
  printf '无法读取 Xcode 的设备列表，请在 Xcode 里手动选设备。\n'
  open_xcode
  exit 1
fi

online_devices=()
for line in ${(f)candidates}; do
  IFS=' ' read -r cand_udid cand_id <<< "$line"
  if [[ -n "$cand_udid" && -n "$cand_id" ]] &&
     xcrun devicectl device info details --device "$cand_id" --timeout 6 >/dev/null 2>&1; then
    online_devices+=("$cand_udid $cand_id")
  fi
done

if (( ${#online_devices[@]} == 0 )); then
  printf '没找到已连接并信任这台 Mac 的 iPhone。请确认数据线、解锁状态和「信任」提示。\n'
  open_xcode
  exit 1
elif (( ${#online_devices[@]} > 1 )); then
  printf '发现多台 iPhone，请在 Xcode 里选你要装的那台。\n'
  open_xcode
  exit 1
fi
IFS=' ' read -r build_udid install_id <<< "${online_devices[1]}"

printf '\n第 4 步 · 用原有签名编译，请等 Xcode 完成。\n'
if ! xcodebuild -project "$PROJECT" -scheme Xiaochengxu -configuration Debug \
    -destination "id=$build_udid" -destination-timeout 20 -derivedDataPath "$BUILD_DIR/build" \
    -allowProvisioningUpdates -allowProvisioningDeviceRegistration build; then
  printf '编译或签名失败，请查看上面的报错，并在 Xcode 检查 Apple ID 和 Team。\n'
  open_xcode
  exit 1
fi

printf '\n第 5 步 · 正在覆盖安装到 iPhone。\n'
APP="$BUILD_DIR/build/Build/Products/Debug-iphoneos/Xiaochengxu.app"
if ! xcrun devicectl device install app --device "$install_id" "$APP"; then
  printf '覆盖安装失败，请查看上面的报错，并在 Xcode 尝试手动运行。\n'
  open_xcode
  exit 1
fi
printf '装好了，从 iPhone 桌面点原来的晓橙序图标就能打开。\n'
