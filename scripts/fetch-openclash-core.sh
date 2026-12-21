#!/usr/bin/env bash
# fetch-openclash-core.sh — 下载并校验 Mihomo Meta（arm64）核心
#
# 用法:
#   scripts/fetch-openclash-core.sh [版本] [输出路径]
# 默认:
#   v1.19.35 -> files/etc/openclash/core/clash_meta
#
# 版本与 SHA-256 固定，保证构建可复现；升级版本时同时更新 case 中的校验和。
set -euo pipefail

VERSION="${1:-v1.19.35}"
OUT="${2:-files/etc/openclash/core/clash_meta}"
CACHE_DIR="${MIHOMO_CACHE_DIR:-.cache/mihomo}"

case "$VERSION" in
  v1.19.35)
    SHA256="c905e5b269be631c0b0335ea23e26693d168f01ffc6bedcd818f6e7fa86fcf94"
    ;;
  *)
    if [ -n "${MIHOMO_SHA256:-}" ]; then
      SHA256="$MIHOMO_SHA256"
    else
      echo "错误：未知的 Mihomo 版本 $VERSION；请设置 MIHOMO_SHA256 或更新脚本中的校验和" >&2
      exit 1
    fi
    ;;
esac

FILE="mihomo-linux-arm64-${VERSION}.gz"
URL="https://github.com/MetaCubeX/mihomo/releases/download/${VERSION}/${FILE}"
CACHED="$CACHE_DIR/$FILE"

mkdir -p "$CACHE_DIR"
if [ ! -f "$CACHED" ] || ! echo "$SHA256  $CACHED" | sha256sum -c --status -; then
  echo "下载 $URL"
  curl -fL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$CACHED.tmp" "$URL"
  mv "$CACHED.tmp" "$CACHED"
fi
echo "$SHA256  $CACHED" | sha256sum -c -

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
gzip -dc "$CACHED" > "$TMP"

if command -v readelf >/dev/null 2>&1; then
  LC_ALL=C readelf -h "$TMP" | grep -q 'Machine:.*AArch64' || {
    echo "错误：核心不是 AArch64 ELF" >&2
    exit 1
  }
elif command -v file >/dev/null 2>&1; then
  file "$TMP" | grep -q 'ARM aarch64' || {
    echo "错误：核心不是 ARM aarch64" >&2
    exit 1
  }
else
  echo "警告：缺少 readelf/file，跳过架构检查" >&2
fi

mkdir -p "$(dirname "$OUT")"
install -m 0755 "$TMP" "$OUT"
echo "已安装 Mihomo $VERSION -> $OUT"
