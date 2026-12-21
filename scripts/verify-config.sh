#!/usr/bin/env bash
# verify-config.sh — 编译前检查 .config 中 OpenClash / TUN / TPROXY 关键项
set -euo pipefail

CFG="${1:-.config}"
[ -f "$CFG" ] || { echo "错误：找不到配置文件 $CFG" >&2; exit 1; }

missing=0
need() {
  local sym="$1"
  if grep -qx "$sym" "$CFG"; then
    echo "  OK   $sym"
  else
    echo "  MISS $sym" >&2
    missing=1
  fi
}

need 'CONFIG_TARGET_PROFILE="DEVICE_nradio_c8-668gl"'
for p in \
  luci-app-openclash \
  kmod-tun \
  kmod-nft-tproxy \
  kmod-nf-tproxy \
  kmod-inet-diag \
  kmod-nft-core \
  ruby \
  ruby-yaml \
  ip-full \
  unzip \
  dnsmasq-full \
  dnsmasq_full_nftset \
  bash \
  curl \
  ca-bundle \
  luci-compat \
  luci-app-nradio-slot \
  kmod-wireguard \
  wireguard-tools \
  luci-proto-wireguard \
  mmc-utils \
  smartmontools \
  smartmontools-drivedb \
  collectd-mod-thermal \
  collectd-mod-df \
  collectd-mod-conntrack \
  vnstat2 \
  vnstati2 \
  luci-app-vnstat2 \
  luci-i18n-vnstat2-zh-cn \
  kmod-nft-socket \
  kmod-tcp-bbr \
  kmod-sched; do
  need "CONFIG_PACKAGE_${p}=y"
done

if [ "$missing" -ne 0 ]; then
  echo "::error::.config 缺少关键配置项，拒绝进入耗时编译" >&2
  exit 1
fi
echo "关键配置检查通过"
