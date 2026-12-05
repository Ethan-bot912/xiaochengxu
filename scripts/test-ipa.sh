#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_DIR="$(mktemp -d "${TMPDIR:-/tmp}/xiaochengxu-ipa-test.XXXXXX")"
trap 'rm -rf "$TEST_DIR"' EXIT

IPA="$TEST_DIR/晓橙序.ipa"
bash -n "$ROOT/scripts/make-ipa.sh"
"$ROOT/scripts/make-ipa.sh" "$IPA"
unzip -tq "$IPA"
unzip -l "$IPA" > "$TEST_DIR/contents"

for entry in \
  "Payload/Xiaochengxu.app/Info.plist" \
  "Payload/Xiaochengxu.app/Xiaochengxu" \
  "Payload/Xiaochengxu.app/WebDist/index.html"; do
  grep -Fq "$entry" "$TEST_DIR/contents"
done

if grep -Eqi "\.db$|_CodeSignature|embedded\.mobileprovision|userdata" "$TEST_DIR/contents"; then
  printf 'IPA 中夹带了不应存在的签名或数据文件。\n' >&2
  exit 1
fi

printf 'IPA 打包结构、无签名状态和纯净度校验全部通过。\n'
