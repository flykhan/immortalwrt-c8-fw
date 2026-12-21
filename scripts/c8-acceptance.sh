#!/bin/sh
# c8-acceptance.sh — 在 C8（WT9104 / C8-668GL）本机运行的只读验收脚本
#
# 用法：
#   ssh root@192.168.66.1 'sh -s' < scripts/c8-acceptance.sh
#   ssh root@192.168.66.1 'sh /tmp/c8-acceptance.sh'
#
# 只做查询：不写 uci、不启停服务、不修改防火墙/GPIO。需要 OpenClash 已启用并运行
# 时才会检查 TPROXY 规则；未启用时给出 WARN 并跳过透明代理项。
# 退出码：0 = 无 FAIL（允许 WARN），1 = 至少一项 FAIL。

set -u

PASS=0
WARN=0
FAIL=0

ok()   { PASS=$((PASS + 1)); printf '  [PASS] %s\n' "$*"; }
warn() { WARN=$((WARN + 1)); printf '  [WARN] %s\n' "$*"; }
fail() { FAIL=$((FAIL + 1)); printf '  [FAIL] %s\n' "$*"; }
section() { printf '\n===== %s =====\n' "$*"; }
has_cmd() { command -v "$1" >/dev/null 2>&1; }
read_file() { [ -r "$1" ] && cat "$1" 2>/dev/null || true; }

section "系统"
echo "hostname: $(cat /proc/sys/kernel/hostname 2>/dev/null || echo '?')"
uname -a
read_file /etc/openwrt_release
echo "uptime: $(read_file /proc/uptime)"
echo "board:  $(read_file /tmp/sysinfo/board_name)"
if [ "$(read_file /tmp/sysinfo/board_name)" = "nradio,c8-668gl" ]; then
  ok "board_name=nradio,c8-668gl"
else
  warn "board_name 不是 nradio,c8-668gl（可能不是目标机型）"
fi

section "内核能力（TUN / nft_tproxy）"
if has_cmd zcat && [ -r /proc/config.gz ]; then
  for sym in CONFIG_TUN CONFIG_NFT_TPROXY CONFIG_NF_TPROXY_IPV4; do
    line=$(zcat /proc/config.gz 2>/dev/null | grep -m1 "^$sym=" || true)
    case "$line" in
      "$sym=y"|"$sym=m") ok "内核配置 $line" ;;
      *) fail "内核配置缺少 $sym（或未开启）" ;;
    esac
  done
fi
for mod in tun nft_tproxy nf_tproxy_ipv4; do
  if grep -q "^${mod} " /proc/modules 2>/dev/null || [ -d "/sys/module/$mod" ]; then
    ok "模块已加载：$mod"
  elif find "/lib/modules/$(uname -r)" -maxdepth 4 -name "${mod}.ko*" 2>/dev/null | grep -q .; then
    warn "模块文件存在但当前未加载：$mod"
  else
    fail "找不到模块：$mod"
  fi
done

section "OpenClash / UDP 透明代理"
oc_enable=$(uci -q get openclash.config.enable 2>/dev/null || echo 0)
oc_udp=$(uci -q get openclash.config.enable_udp_proxy 2>/dev/null || echo '?')
oc_quic=$(uci -q get openclash.config.disable_udp_quic 2>/dev/null || echo '?')
oc_mode=$(uci -q get openclash.config.en_mode 2>/dev/null || echo '?')
oc_opmode=$(uci -q get openclash.config.operation_mode 2>/dev/null || echo '?')
oc_core=$(uci -q get openclash.config.core_type 2>/dev/null || echo '?')
echo "uci: enable=$oc_enable enable_udp_proxy=$oc_udp disable_udp_quic=$oc_quic en_mode=$oc_mode operation_mode=$oc_opmode core_type=$oc_core"

CORE=/etc/openclash/core/clash_meta
if [ -x "$CORE" ]; then
  ok "OpenClash 核心可执行：$CORE"
  ver=$("$CORE" -v 2>/dev/null | head -1 || true)
  [ -n "$ver" ] && echo "  core: $ver"
else
  fail "OpenClash 核心不可执行：$CORE"
fi

if [ "$oc_enable" = "1" ]; then
  ok "OpenClash 已启用"
  if ps w 2>/dev/null | grep -qE '[/]etc/openclash/clash( |$)|[c]lash_meta'; then
    ok "OpenClash 核心进程运行中"
  else
    fail "OpenClash 已启用但未见核心进程"
  fi
  if [ "$oc_udp" = "1" ]; then
    ok "enable_udp_proxy=1"
  else
    fail "enable_udp_proxy=$oc_udp（应为 1）"
  fi
  if [ "$oc_quic" = "1" ]; then
    ok "disable_udp_quic=1"
  else
    warn "disable_udp_quic=$oc_quic（当前策略建议为 1，QUIC 回退 TCP）"
  fi

  if has_cmd nft; then
    tproxy_count=$(nft list ruleset 2>/dev/null | grep -c 'tproxy to' || true)
    [ -n "$tproxy_count" ] || tproxy_count=0
    if [ "$tproxy_count" -gt 0 ]; then
      ok "nftables 中存在 tproxy 规则（$tproxy_count 条）"
      nft list ruleset 2>/dev/null | grep -m3 'tproxy to' | sed 's/^/  /'
    else
      fail "nftables 中没有 tproxy 规则（检查 OpenClash 日志与 enable_udp_proxy）"
    fi
    if nft list ruleset 2>/dev/null | grep -q 'openclash'; then
      ok "nftables 中存在 openclash 链"
    else
      fail "nftables 中没有 openclash 链"
    fi
  else
    warn "设备上没有 nft 命令，无法检查 tproxy 规则"
  fi

  LOG=/tmp/openclash.log
  if [ -r "$LOG" ]; then
    if grep -q 'Start Successful' "$LOG"; then
      ok "OpenClash 日志有 Start Successful"
    else
      warn "OpenClash 日志未见 Start Successful（可能仍在启动）"
    fi
    if grep -qiE 'module not found|nft_tproxy.*not found|missing.*tproxy' "$LOG"; then
      fail "OpenClash 日志出现模块缺失错误"
      grep -iE 'module not found|nft_tproxy.*not found|missing.*tproxy' "$LOG" | tail -5 | sed 's/^/  /'
    else
      ok "OpenClash 日志无 tproxy 模块缺失"
    fi
    echo "  --- 日志尾部 ---"
    tail -n 8 "$LOG" 2>/dev/null | sed 's/^/  /'
  else
    warn "未找到 $LOG"
  fi

  if has_cmd curl; then
    oc_auth=$(uci -q get openclash.config.dashboard_password 2>/dev/null || true)
    if [ -n "$oc_auth" ]; then
      api=$(curl -sS --max-time 3 -H "Authorization: Bearer $oc_auth" \
            http://127.0.0.1:9090/version 2>/dev/null || true)
    else
      api=$(curl -sS --max-time 3 http://127.0.0.1:9090/version 2>/dev/null || true)
    fi
    case "$api" in
      *'"version"'*) ok "Mihomo API /version 可访问：$api" ;;
      *) warn "Mihomo API /version 未返回版本（端口/认证可能不同）" ;;
    esac
  fi

  if [ "$oc_mode" = "fake-ip" ] || [ "$oc_opmode" = "fake-ip" ]; then
    if has_cmd nslookup; then
      g=$(nslookup www.google.com 127.0.0.1 2>/dev/null | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | tail -1 || true)
      w=$(nslookup weixin.qq.com 127.0.0.1 2>/dev/null | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | tail -1 || true)
      case "$g" in
        198.18.*|198.19.*) ok "fake-ip 生效：www.google.com -> $g" ;;
        "") warn "无法解析 www.google.com（检查 dnsmasq / OpenClash DNS）" ;;
        *) warn "www.google.com 未返回 fake-ip：$g" ;;
      esac
      case "$w" in
        198.18.*|198.19.*) fail "微信域名被解析为 fake-ip：$w" ;;
        "") warn "无法解析 weixin.qq.com" ;;
        *) ok "微信域名返回真实 IP：$w" ;;
      esac
    fi
  fi
else
  warn "OpenClash 未启用（enable=$oc_enable），跳过透明代理/进程检查；恢复个人配置后重跑"
fi

section "有线网口（lan1-lan4）"
ip -br link show 2>/dev/null | grep -E '^(lan[1-4]|br-lan|eth[0-9])' || true
for n in lan1 lan2 lan3 lan4; do
  if [ ! -e "/sys/class/net/$n" ]; then
    fail "$n 不存在"
    continue
  fi
  carrier=$(read_file "/sys/class/net/$n/carrier")
  oper=$(read_file "/sys/class/net/$n/operstate")
  speed=$(read_file "/sys/class/net/$n/speed")
  rx=$(read_file "/sys/class/net/$n/statistics/rx_packets")
  tx=$(read_file "/sys/class/net/$n/statistics/tx_packets")
  rxerr=$(read_file "/sys/class/net/$n/statistics/rx_errors")
  echo "  $n: oper=$oper carrier=$carrier speed=$speed rx_pkts=$rx tx_pkts=$tx rx_err=$rxerr"
  if [ "$carrier" = "1" ]; then
    ok "$n 链路已连接（speed=${speed:-?} Mb/s）"
  else
    warn "$n 未接网线或未协商（carrier=${carrier:-?}）"
  fi
  if [ -e "/sys/class/net/br-lan/brif/$n" ]; then
    ok "$n 已加入 br-lan"
  else
    fail "$n 未加入 br-lan"
  fi
done

if [ -s /tmp/dhcp.leases ]; then
  ok "存在 DHCP 租约"
  echo "  --- /tmp/dhcp.leases ---"
  sed 's/^/  /' /tmp/dhcp.leases
else
  warn "无 DHCP 租约（可能尚未有 LAN 客户端连接）"
fi

section "无线 / 5G STA"
if has_cmd iw; then
  iw dev 2>/dev/null | awk '/Interface/{print "  iface: " $2} /type/{print "    type: " $2}'
else
  warn "设备上没有 iw 命令"
fi
for w in phy0-ap0 phy1-ap0; do
  if [ -e "/sys/class/net/$w" ]; then
    ok "AP 接口存在：$w"
  else
    warn "未找到 AP 接口：$w（名称可能因无线配置而异）"
  fi
done
if [ -e /sys/class/net/phy1-sta0 ] && has_cmd iw; then
  sta_link=$(iw dev phy1-sta0 link 2>/dev/null | head -5 || true)
  echo "  --- phy1-sta0 link ---"
  printf '%s\n' "$sta_link" | sed 's/^/  /'
  case "$sta_link" in
    *"Connected to"*) ok "5G STA 已连接" ;;
    *) warn "5G STA 未连接" ;;
  esac
fi

section "5G 模块 / IPv6"
if has_cmd mt5700-status; then
  if has_cmd timeout; then
    modem_out=$(timeout 8 mt5700-status 2>&1); modem_rc=$?
  else
    modem_out=$(mt5700-status 2>&1); modem_rc=$?
  fi
  printf '%s\n' "$modem_out" | head -n 35 | sed 's/^/  /'
  if [ "$modem_rc" -eq 0 ]; then
    ok "mt5700-status 查询成功"
  else
    warn "mt5700-status 失败或超时（rc=$modem_rc）"
  fi
else
  warn "设备上没有 mt5700-status"
fi

v6=$(ip -6 addr show dev br-lan scope global 2>/dev/null | grep -c 'inet6' || true)
[ -n "$v6" ] || v6=0
if [ "$v6" -gt 0 ]; then
  ok "br-lan 有全局 IPv6 地址（$v6 个）"
else
  warn "br-lan 没有全局 IPv6 地址（IPv6 中继可能未生效）"
fi

section "资源 / 日志"
echo "load: $(read_file /proc/loadavg)"
if has_cmd free; then
  free 2>/dev/null | head -3 | sed 's/^/  /'
else
  grep -E '^(MemTotal|MemAvailable|MemFree):' /proc/meminfo 2>/dev/null | sed 's/^/  /'
fi
df -h /tmp /overlay 2>/dev/null | sed 's/^/  /'
dmesg_errors=$(dmesg 2>/dev/null | grep -iE 'out of memory|oom-kill|kernel panic|BUG:|Call trace|mt7530.*(error|fail)|gpy.*(error|fail)' | tail -n 15 || true)
if [ -n "$dmesg_errors" ]; then
  echo "  --- dmesg 关键字 ---"
  printf '%s\n' "$dmesg_errors" | sed 's/^/  /'
  warn "dmesg 命中错误关键字（人工确认是否相关）"
else
  ok "dmesg 未命中 OOM/panic/驱动错误关键字"
fi

section "汇总"
echo "PASS=$PASS  WARN=$WARN  FAIL=$FAIL"
if [ "$FAIL" -gt 0 ]; then
  echo "验收未通过：请处理上面的 FAIL 项后重跑。"
  exit 1
fi
echo "验收通过（WARN 项请人工确认）。"
exit 0
