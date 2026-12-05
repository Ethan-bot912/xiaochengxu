#!/bin/zsh
set -eo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
finish() {
  local result=$?
  if [[ "$result" -ne 0 ]]; then
    printf '\n打包失败，请查看上面的报错信息。\n'
  fi
  printf '\n按回车关闭。\n'
  IFS= read -r _ || true
  exit "$result"
}
trap finish EXIT

"$ROOT/scripts/make-ipa.sh"
printf '把桌面刚生成的 .ipa 发给对方，用 Sideloadly 拖入覆盖安装即可。\n'
