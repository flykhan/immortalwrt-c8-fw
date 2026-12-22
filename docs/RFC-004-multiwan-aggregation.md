# RFC-004：有线 + 5G + 可选 wisp 多线（mwan3）实施规划

- 状态：**规划中 / 待实施**（本文件为实施与评审基线，不代表已修改运行配置）
- 日期：2026-12-22
- 适用固件线：
  - 当前私有 Mwrt 实验线：ImmortalWrt 25.12 + Linux 6.12.118 + `mt_wifi 7.6.7.3` + `mtkhnat`，当前基线 Release `mwrt-6.12.118-20261222-1230`
  - 公开 `c8-fw` 线：同机型 DTS/内核补丁与默认配置可复用本规划的接口与包清单
- 关联文档：
  - 硬件与网络基线：`docs/refs/device-baseline.md`
  - LED/风扇与内核补丁：`docs/RFC-002-led-fan-packaging.md`、`patches/kernel-6.12/`
  - Mesh（另一条线，暂缓）：`docs/mesh-components-notes.md`

## 1. 背景与当前事实

### 1.1 硬件拓扑（已核实）

- 外露 RJ45 **共 4 个**：`lan1/lan2/lan3`（3×1G，MT7531 内置 PHY）+ `lan4`（2.5G，MT7531 port5 + GPY211C@5，硬件上为 **WAN/LAN 复用口**，上游 DTS 标为 `lan4`）。
- `eth1`（SoC gmac1 + GPY211C@0x15）是**板内连接到 5G 模组的数据链路，不是外露 RJ45 网口**；原厂 NROS WT9104 配置也把 `eth1` 作为 5G 模组数据面，`port5`（即 lan4）作为有线 WAN。
- `eth2` 是 5G 模组 USB `cdc_ncm` 备用网卡，当前自开机未使用；不要因为新内核枚举成 `eth2` 就把 5G 数据面改到 USB。
- 5G 模组当前还是 USB 枚举 + `AT^TDCFG` Mode 3（IP 直通）；需要先完成驻网/附着（`CEREG` 已注册、`CGATT=1`、`CGPADDR` 非空）后 `eth1` 才能拿到 DHCP/上层地址。
- 无线：`ra0`/`rax0` 为 AP，`apclix0` 为 STA（`wisp` 上行）与 AP 共用 5G 射频；`wisp` 做第三线会抢占 AP 空口。

### 1.2 当前网络/代理/HNAT 事实

| 项 | 当前状态 |
|---|---|
| 默认上行 | `apclix0`（`wisp` Wi-Fi STA，LAN 侧通过它上网） |
| 有线 WAN | `eth1` 当前在 `network.wan`/`wan6` 中且 `disabled=1`；`lan4` 仍桥接在 `br-lan` |
| 5G 模组 | USB 正常，未驻网（`CEREG 2,2` / `CGATT 0`），`eth1` DOWN |
| LAN | `br-lan` = `lan1 lan2 lan3 lan4` + `ra0` + `rax0`；管理机当前很可能接在 `lan4`（其收发计数明显高于 lan3） |
| OpenClash | fake-ip + TProxy；`PROXY_FWMARK=0x162`、table `354`、规则 pref `32765`；Mihomo UID 0 / GID 65534；DNS 7874 |
| OpenClash DNS | dnsmasq `noresolv=1`、`server=127.0.0.1#7874`；dnsmasq→Mihomo fake-ip |
| adblock-fast | 已内置（1.2.4），开机自动启用 Hagezi Pro + Adguard CNAME，屏蔽约 36 万域名；DNS 层，与 mwan3 无直接冲突 |
| HNAT | `turboacc.config.fastpath=mediatek_hnat`，`/sys/kernel/debug/hnat/hook_toggle=enabled`；`hnat wan=eth1`，外部接口含 `ra0/rax0/apclix0` |
| flow offloading | `firewall.@defaults[0].flow_offloading=0`、`flow_offloading_hw=0` |
| fullcone | `firewall.@defaults[0].fullcone=1`（`fullcone6=0`） |
| IPv6 | 无 GUA；`wan`/`wan6` disabled；LAN relay 配置存在但无主上行 |
| SQM | `enabled=0` |
| mwan3 相关包 | **未安装**：无 mwan3/ipset/ip6tables/iptables-mod-conntrack-extra；内核无 `ip_set`/`xt_set`/`xt_connmark` |
| 关键冲突 | mwan3 默认 `mmx_mask=0x3F00`，`0x162 & 0x3F00 = 0x100` 与 OpenClash mark 重叠；mwan3 `pref 2000+id` 早于 OpenClash `32765` |

## 2. 目标与非目标

### 目标

1. **主备（Failover）**：有线优先、5G 备用（可选 wisp 第三备份），断线自动切换、恢复自动切回，兼顾 OpenClash 正常使用。
2. **带宽叠加（按连接加权）**：有线 + 5G（+ 可选 wisp）同 metric、不同 weight，把多连接/多终端流量按权重分摊。
3. **分流**：按 LAN 终端 IP、协议/端口、目的 IP/ipset 指定出口；MAC 分流作为可选增强。
4. **可回滚/低风险**：默认不启用 mwan3，保留 A/B 槽、现有 OpenClash 与 3 个 LAN 口；每个阶段可单独退回到单线上行。
5. **可验证**：每一阶段有明确命令、验收指标与失败回滚步骤。

### 非目标

- **不承诺单条 TCP/单线程带宽叠加**：mwan3 是 per-connection 选路，单流始终只走一条线。
- **不替换 OpenClash**：保持 OpenClash fake-ip/TProxy/订阅体系；mwan3 负责底层 WAN 选择。
- **不做 IPv6 多线**：第一阶段仅 IPv4；IPv6 只允许单主 WAN（或不启用），避免 odhcpd relay 多 master 冲突。
- **不实现 802.11s/DAWN/EasyMesh**：Mesh 是另一条公开 mt76 固件线的事，见 `docs/mesh-components-notes.md`。
- **不默认修改现有单线配置**：mwan3 能力先编入但不启用，用户明确选择模式后再切换。

## 3. 推荐架构

### 3.1 数据路径（推荐：OpenClash 在前、mwan3 在后）

```
LAN 客户端
  ├─ TCP/53/fake-ip UDP → OpenClash（redirect 7892 / TPROXY 7895）本地终结
  │     └─ Mihomo 外连 socket（UID 0 / GID 65534）
  │           └─ mwan3 OUTPUT/PREROUTING hook → 按 policy 选 WAN → 各 WAN 路由表
  └─ 绕过 OpenClash 的直连流量 → mwan3 PREROUTING hook → 按 policy 选 WAN
```

- OpenClash 保持 `mark=0x162`、`table=354`、`pref=32765` 不动。
- mwan3 的 mark 位与 OpenClash 完全错开；对 `0x162` 与 fake-ip 段 `198.18.0.0/16` 直接 `RETURN`，避免 TPROXY 包被二次路由/保存 connmark。
- 代理流量按 Mihomo **出站连接**做加权/主备；直连流量按原始 LAN 包做分流。
- **限制**：fake-ip 下 mwan3 看不到客户端原始 IP/MAC/域名；若某个终端需要按客户端/域名分流，必须让该终端**绕过 OpenClash**并使用真实 DNS（不走 fake-ip），再交给 mwan3 分流。

### 3.2 关键参数

| 项 | 规划值 | 说明 |
|---|---|---|
| `mwan3.globals.mmx_mask` | **`0xE400`**（备选 `0x3C00`） | `0xE400` 与 OpenClash `0x162`、未来可能的 `routing-mark 0x1A0A` 都不重叠；4 bit 位宽最多 12 个接口，足够 3 线；不要用默认 `0x3F00` |
| OpenClash mark/table/pref | 保持 `0x162` / `354` / `32765` | 不修改 OpenClash 启动脚本 |
| Bypass 位置 | `/etc/openclash/custom/openclash_custom_firewall_rules.sh` | 每次 OpenClash `set_firewall` 末尾执行；在 iptables-nft mangle `PREROUTING`/`OUTPUT` 位置 1 插入 `-m mark --mark 0x162/0x162 -j RETURN` 与 `-d 198.18.0.0/16 -j RETURN` |
| mwan3 清理注意 | 不用 `1000~3999` 的自定义 ip rule pref | mwan3 stop 会删除该区间规则；OpenClash TUN/IPv6 pref 1888 未来需复核 |
| 路由表 | mwan3 按接口顺序 1..N | 与 OpenClash table 354 不冲突 |
| HNAT | **必须关闭** | `turboacc.config.fastpath` 设为非 `mediatek_hnat`，确认 `hook_toggle` 非 enabled、`hnat_stats` BIND=0 |
| flow offloading | 保持 `0/0` | 不要开软件或硬件 offload |
| fullcone | 多线期间设 `0`（`fullcone6=0`） | 避免多 WAN/切换下 NAT 状态异常；稳定后再评估 |
| IPv6 | 第一阶段关闭/只绑一条主 WAN | `wan6` 先 disabled；不要多 WAN 同时做 relay master |
| SQM | 先保持关闭 | 多线稳定后按每条 WAN 单独配 egress shaping |
| 健康检查 | `track_method=ping` + 公网 IPv4 | 如 `223.5.5.5`、`119.29.29.29`；不要用 httping/nslookup（会被 router_self_proxy/53 劫持） |
| `flush_conntrack` | 默认不配；仅在可接受全局清表时配 `ifdown`/`disconnected` | mwan3 2.12 是写 `/proc/net/nf_conntrack` 全局清空，会打断所有连接与代理长连接 |

### 3.3 接口与防火墙规划

1. **确认管理口**：先用串口/AP WiFi 确认管理机不依赖 lan4；或先在空闲 lan1-3 中临时挑一个口做有线 WAN 测试，稳定后再迁到 lan4/M 口。
2. **释放 lan4**：从 `br-lan` 移除 `lan4`，给它独立 MAC（不要与 `eth1`/WiFi MAC 冲突），新增 `wanwired` 接口（`eth`/`lan4`，`proto dhcp` 或按上游改 `pppoe`/静态）。
3. **保留 5G 接口名 `wan`**：`wan` 继续绑定 `eth1`，避免 `mt5700-wan-check`、cron、LED/页面依赖改名；待 5G 驻网后再 `disabled=0`；`wan6` 先 disabled。
4. **wisp**：保留现有 `wisp`；仅作为可选第三备份（较高 metric），不作为长期大流量叠加主线路。
5. **firewall**：wan zone 加入 `wan wanwired wisp`；`masq=1`、`mtu_fix=1`；保持 lan→wan forward；`fullcone=0`。不要给新接口设 `defaultroute=0`（upstream mwan3 需要 main 表默认路由复制到各表）。
6. **网络接口 metric 唯一**：`wanwired`（有线，优先 metric 1）、`wan`（5G，metric 2）、`wisp`（WiFi STA，metric 3）；主备按 metric，叠加时在 mwan3 policy 内改用同 metric。

### 3.4 mwan3 配置草案（默认不启用）

- 首个测试阶段只启用 **有线 + wisp**（当前已有 Internet 真实线，可在不依赖 5G 的情况下验证 mwan3/OpenClash 共存）。
- 5G 驻网后再把 `wan` 加入 policy。
- 配置位置：`/etc/config/mwan3`（由本地 overlay/defaults 提供模板，mwan3 服务在确认前保持 disabled；不要影响当前单线默认路由）。
- 策略模板：
  - `failover`：`wanwired` metric 1 → `wan` metric 2 → `wisp` metric 3；`last_resort 'unreachable'`。
  - `balanced`：有线/5G（可选 wisp）同 metric、weight 例如 3:2（或先 1:1 测）。
  - `p_wired` / `p_5g`：单线策略用于分流规则。
  - 用户规则：`src_ip`、`proto`、`src_port`/`dest_port`、`dest_ip`、`ipset`（目的匹配）；按顺序在 default 前。
  - DNS 固定规则：UDP/TCP 53 走主/可靠 WAN（DoT/DoH 另按 853/443 或 dest_ip 固定）。
  - 不配置 `sticky` 作为默认（sticky 会把同源固定到同 WAN，降低多连接分摊效果；按需对特定终端启用）。
  - MAC 分流：标准 mwan3 2.12 无 `src_mac`，如确需可后续用 fw4 预标记或补丁方式实现；先按终端 IP（配合 DHCP 静态租约）实现。
- 模式切换脚本/页面（可选 P4 增强）：
  - 主备 / 叠加 / 分流三套策略与默认规则，生成 UCI 后 `uci commit mwan3` + `/etc/init.d/mwan3 restart`；
  - 不要把 `mwan3` 和 Mihomo `interface-name` 同时用来选路，避免双重绑定。

## 4. 构建与包清单（P1）

必须本地编译进固件（USTC apk 的 kmod 与自定义 6.12.118 ABI 不匹配，不能直接安装）：

```text
CONFIG_PACKAGE_mwan3=y
CONFIG_PACKAGE_luci-app-mwan3=y
CONFIG_PACKAGE_luci-i18n-mwan3-zh-cn=y
CONFIG_PACKAGE_ipset=y
CONFIG_PACKAGE_iptables-mod-conntrack-extra=y
CONFIG_PACKAGE_ip6tables-nft=y
CONFIG_PACKAGE_kmod-ipt-ipset=y
CONFIG_PACKAGE_kmod-ipt-conntrack-extra=y
CONFIG_PACKAGE_kmod-ipt-conntrack=y
CONFIG_PACKAGE_kmod-ip6tables=y
CONFIG_PACKAGE_kmod-nf-ipt6=y
CONFIG_PACKAGE_kmod-nf-conncount=y
# 可选（域名 ipset 分流时再开）：
CONFIG_PACKAGE_dnsmasq_full_ipset=y
# 可选（调试 conntrack CLI）：
CONFIG_PACKAGE_conntrack=y
```

- 运行 `make defconfig` 后必须确认内核 `.config` 出现：
  - `CONFIG_IP_SET`、`CONFIG_NETFILTER_XT_SET`、`CONFIG_IP_SET_HASH_IP/NET/MAC`、`CONFIG_IP_SET_LIST_SET`；
  - `CONFIG_NETFILTER_XT_MATCH_CONNTRACK`、`CONFIG_NETFILTER_XT_CONNMARK`；
  - `CONFIG_IP6_NF_IPTABLES/FILTER/MANGLE/RAW`、`CONFIG_NF_CONNTRACK_MARK`。
- 产物验收：`/lib/modules/6.12.118/` 含 `ip_set*.ko`、`xt_set.ko`、`xt_connmark.ko`、`ip6table_*.ko`；rootfs 含 `mwan3`、`ipset`、LuCI 页面与中文语言包。
- **默认安全策略**：包编入但 mwan3 服务默认 disabled（或首次启动不自动添加规则），保证旧配置升级后网络行为不变；启用由运维脚本/明确操作触发，并记录当前配置备份。
- 构建/验证脚本（`scripts/verify-config.sh`、`scripts/verify-build.sh`）增加 mwan3 依赖与内核配置检查。

## 5. 分阶段实施计划

### P0：基线与前置条件（只读/备份）

- 备份：`sysupgrade -b`、`/etc/config/network`、`/etc/config/firewall`、`/etc/config/mwan3`、`/etc/config/turboacc`、`/etc/config/openclash`、`/etc/openclash/custom/*`、`nft list ruleset`、`ip rule`、`ip route show table all`。
- 确认管理口与串口/WiFi 兜底；确认有线 WAN 上游类型（DHCP/PPPoE/静态）与网段；确认 5G SIM/驻网状态与 `AT^TDCFG? Mode 3`。
- 记录当前 `hnat hook_toggle`、OpenClash mark/table/pref、`mmx_mask` 不存在/旧缓存。

### P1：构建 mwan3 支持（默认不启用）

- 修改 `.config` 并重编固件；安装验证包与 kmod。
- 默认不改变 network/firewall；`mwan3` 服务 disabled；先只做只读检查：
  - `mwan3 status`/`interfaces`/`policies` 可执行；
  - `ipset -n list` 可执行；`iptables -t mangle -S` 无 mwan3 残留或仅空链；
  - OpenClash/单线网络行为与升级前一致。
- 验收通过后再进入 P2。

### P2：有线 + wisp 主备 + OpenClash 共存验证

- 释放 lan4 → `wanwired`，firewall 加入 wan zone，wisp 保留；先按主备配置。
- 先关 OpenClash 验证基础 mwan3 主备，再开 OpenClash 验证代理回归。
- 测试：有线拔线/断接口 → 切 wisp 及恢复；OpenClash TCP/UDP/DNS；`ip rule`、`iptables -t mangle -S`、`nft` 计数；`fw4 reload` / OpenClash reload 后规则仍完整；HNAT 关闭与 flow offload=0；fullcone=0。
- 确认管理机若在 lan4 已提前迁移到 lan1-3 或 WiFi。

### P3：接入 5G（eth1）作为备份/成员

- 解决 5G 驻网/附着（SIM/APN/信号/模组状态），确认 `AT+CEREG?` 已注册、`AT+CGATT? 1`、`AT+CGPADDR` 非空、`AT^TDCFG? Mode 3`。
- 启用 `network.wan`（eth1，DHCP），核对主表路由、`mt5700-wan-check` 与 cron 行为；5G 未稳定前先作为 metric 2 备份，不参与加权。
- 测试：有线断→5G；5G 断/模组重启→有线；恢复切回；track ping 是否被 CGNAT 过滤；切换时间与旧连接行为；温度/风扇。

### P4：带宽叠加与分流

- 叠加：同 metric 多 member，权重先 1:1 再按实测带宽调 3:2；用 `iperf3 -P 8` / 多 curl 并发验证比例；单流验证只走单 WAN；记录延迟/丢包/CPU/温度。
- 分流：按终端 IP（DHCP 静态租约）、协议/端口、目的 IP/ipset；如需按客户端/域名，先配置 OpenClash 绕过该终端并解决真实 DNS；MAC 分流另行评估 fw4 预标记或补丁。
- 如需要，增加本地中文简页/模式切换脚本（可选，非阻塞项）。

### P5：收尾、文档与发布

- 更新 README/operations/RFC 状态、验收记录、回滚步骤；
- 默认保持安全模式（不启用）或按用户最终选择写入默认配置；
- 新版本发布、资源归档与 SHA-256 更新。

## 6. 验证矩阵

| 类别 | 测试 | 通过标准 |
|---|---|---|
| 构建 | 包/kmod/内核配置 | mwan3、ipset、xt_set、xt_connmark、ip6tables 齐全；`make defconfig` 无缺依赖 |
| 基线 | 未启用 mwan3 时升级 | 现有 wisp 上网、OpenClash、adblock、WiFi、风扇/LED 无回归 |
| Mark 隔离 | `ip rule` / mangle 链 | `0x162` 不被 mwan3 改写；`0x162 & mmx_mask=0`；mwan3 hook 前有 RETURN |
| OpenClash | TCP 代理、fake-ip UDP TPROXY、DNS 7874、订阅/节点 | HTTP/HTTPS/UDP/DNS 正常；无 TPROXY 报错；reload 后仍正常 |
| 主备 | 有线优先，断开/恢复 | 新连接按预期切到备用并切回；mwan3 status/规则同步；记录切换时间 |
| 叠加 | 多连接并发 + 单连接 | 多连接分布接近权重；单连接只走一条 WAN |
| 分流 | 终端 IP/端口/目的 IP | 对应规则命中指定 WAN；未命中走默认策略 |
| 系统 | HNAT/offload/fullcone/IPv6 | hook_toggle 非 enabled、flow offload 0/0、fullcone 0、IPv6 不抢主 |
| 稳定性 | 高温/长稳/模组重启 | 无 oops/重启；CPU/温度/风扇可接受；连接可恢复 |
| 回滚 | 停 mwan3/恢复 network/firewall | 回到原单线 wisp，OpenClash 仍正常 |

## 7. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| OpenClash mark 冲突 | TPROXY/代理时通时断 | `mmx_mask=0xE400` + mangle `0x162/198.18 RETURN`；P2 先关/开后 OpenClash 分别验证 |
| HNAT 开启 | 绕过策略路由/TPROXY，策略失效 | 关闭 `turboacc.config.fastpath=mediatek_hnat`，验证 `hook_toggle`/BIND=0 |
| 管理口在 lan4 | 改 WAN 后失联 | 先用串口/AP WiFi 确认；先空闲 lan1-3 测试；保留 A/B 回滚 |
| 5G 未驻网/eth2 误改 | 5G 不工作 | 先解决 SIM/APN/注册；坚持 eth1 数据面；不把 USB eth2 当 5G WAN |
| 单流不叠加 | 期望落差 | 文档/验收明确 per-connection；用多连接测叠加 |
| fake-ip 按客户端分流受限 | 分流规则不生效 | 需分流终端绕过 OpenClash + 真实 DNS；否则仅按 Mihomo 外连目的分流 |
| `flush_conntrack` 全局清表 | 代理/客户端连接全断 | 默认不启用；必要时只在维护窗口用 `ifdown/disconnected` |
| IPv6 relay 多 master | 前缀/RA 冲突 | IPv4 first；IPv6 只绑单主 WAN 或关闭 |
| wisp 与 AP 共享射频 | WiFi 吞吐/延迟下降 | wisp 仅备份，权重低/不进叠加；观察 AP 质量 |
| 软 NAT CPU/温度/风扇 | 吞吐下降/噪声 | 关闭 HNAT 后测吞吐与温度；保留风扇 auto；可后续按 WAN 做 SQM |
| 规则持久化/服务重载 | 规则丢失 | 测试 `fw4 reload`、OpenClash reload、`firewall restart`；异常时重启 mwan3 并复查 `iptables -S`/`ip rule` |
| mwan3 stop 清理 pref | 误删其他规则 | 避免在 1000–3999 放自定义 ip rule；记录当前 ip rule 基线 |

## 8. 回滚

1. `/etc/init.d/mwan3 stop; /etc/init.d/mwan3 disable`（确认 mwan3 链、ipset、1000–3999 ip rule/路由表被清理，且没有误删 OpenClash 32765 规则）。
2. 恢复备份的 `/etc/config/network`、`/etc/config/firewall`、`/etc/config/turboacc`、`/etc/config/mwan3`、`/etc/openclash/custom/openclash_custom_firewall_rules.sh`。
3. `/etc/init.d/network reload`、`/etc/init.d/firewall restart`、`/etc/init.d/openclash restart`、`/etc/init.d/mwan3 disable/stop`；必要时重启设备。
4. 验证 `ip rule` 仅剩 `0/32765/32766/32767`、`ip route show table 354` 正常、`nft` 仅 fw4/OpenClash；若异常优先切 A 槽原厂 NROS 或刷回旧版镜像（A/B 槽）。
5. 若 HNAT 已关闭，回滚到旧固件时保持 flow offload 0（避免旧版 oops 组合）。

## 9. 待确认问题（实施前）

1. 初始目标模式：**只做有线优先 + 5G 备份**，还是直接支持叠加/分流三模式（建议先主备，再叠加）？
2. 有线 WAN 上游类型（DHCP / PPPoE / 静态）、是否有固定公网/内网网段；当前管理机接在哪个口？
3. 5G SIM/APN/驻网问题是否已解决；5G 预期角色（备份 / 叠加权重成员）？
4. 是否允许下一步先把 mwan3 及 kmod 编入固件但**默认禁用**（不改变现有线上行为）？
5. 是否需要顺带做中文模式切换页（主备/叠加/分流/终端规则），还是先用 LuCI mwan3 原页面 + 脚本？
6. IPv6 是否保持关闭；fullcone 是否接受先关评估？

## 10. 与另一条线（Mesh）的关系

Mesh 不在本 RFC 实施范围内；当前 Mwrt 线只做普通 AP / APCLI 回程。将来若做 802.11s/DAWN 漫游，按 `docs/mesh-components-notes.md` 切到公开 mt76/mac80211 线实现，勿在当前 mt_wifi 驱动上叠加无效组件。
