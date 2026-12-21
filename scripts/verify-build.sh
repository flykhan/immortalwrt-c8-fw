#!/usr/bin/env bash
# verify-build.sh — 编译后确认 TUN / nft_tproxy / OpenClash 核心真的进入固件
set -euo pipefail

OPENWRT="${1:-openwrt}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fail() {
  echo "::error::$*" >&2
  exit 1
}

[ -f "$OPENWRT/.config" ] || fail "找不到 $OPENWRT/.config"
"$SCRIPT_DIR/verify-config.sh" "$OPENWRT/.config"

ROOT="$(find "$OPENWRT/build_dir" -maxdepth 2 -type d -name 'root-mediatek' 2>/dev/null | head -n1 || true)"
[ -n "$ROOT" ] || fail "找不到 root-mediatek 构建根目录"
KCFG="$(find "$OPENWRT/build_dir" -path '*/linux-mediatek_filogic/linux-*/.config' -type f 2>/dev/null | head -n1 || true)"
[ -n "$KCFG" ] || fail "找不到最终内核 .config"

echo "rootfs: $ROOT"
echo "kernel: $KCFG"

grep -qE '^CONFIG_TUN=[my]$' "$KCFG" || fail "内核配置缺少 CONFIG_TUN"
grep -qE '^CONFIG_NFT_TPROXY=[my]$' "$KCFG" || fail "内核配置缺少 CONFIG_NFT_TPROXY"
grep -qE '^CONFIG_NF_TPROXY_IPV4=[my]$' "$KCFG" || fail "内核配置缺少 CONFIG_NF_TPROXY_IPV4"

if grep -qE '^CONFIG_TUN=m$' "$KCFG"; then
  find "$ROOT" -name 'tun.ko*' -print -quit | grep -q . || fail "rootfs 缺少 tun.ko"
fi
if grep -qE '^CONFIG_NFT_TPROXY=m$' "$KCFG"; then
  find "$ROOT" -name 'nft_tproxy.ko*' -print -quit | grep -q . || fail "rootfs 缺少 nft_tproxy.ko"
fi

CORE="$ROOT/etc/openclash/core/clash_meta"
[ -x "$CORE" ] || fail "rootfs 缺少可执行的 $CORE"
LC_ALL=C readelf -h "$CORE" | grep -q 'Machine:.*AArch64' || fail "clash_meta 不是 AArch64 ELF"
[ -x "$ROOT/etc/init.d/openclash" ] || fail "rootfs 缺少 /etc/init.d/openclash"
[ -f "$ROOT/etc/config/openclash" ] || fail "rootfs 缺少 /etc/config/openclash"
grep -q "option enable_udp_proxy '1'" "$ROOT/etc/config/openclash" || \
  fail "OpenClash 默认配置未开启 enable_udp_proxy"

APK_REPOS="$ROOT/etc/apk/repositories.d/distfeeds.list"
[ -f "$APK_REPOS" ] || fail "rootfs 缺少默认 APK 源配置 $APK_REPOS"
grep -q 'mirrors.ustc.edu.cn/immortalwrt/releases/25.12.2' "$APK_REPOS" || \
  fail "默认 APK 源未指向 USTC 镜像"
! grep -q '/video/packages.adb' "$APK_REPOS" || \
  fail "默认 APK 源仍包含会 404 的 video feed"
[ -f "$ROOT/etc/apk/repositories.d/zz-official.list" ] || \
  fail "rootfs 缺少官方 APK fallback 列表 zz-official.list"

echo "构建能力检查通过：TUN / nft_tproxy / OpenClash Meta 核心 / 默认 USTC APK 源均已在固件内"
