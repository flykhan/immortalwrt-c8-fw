# 设备运维（NRadio C8 / WT9104 / C8-688）

面向已刷机设备的操作手册：风扇温控、指示灯、overlay 持久化、刷机与回滚、5G 模组自查。
设计与决策依据见 [RFC-001](RFC-nradio-c8-native-firmware.md) 与
[RFC-002](RFC-002-led-fan-packaging.md)；实机基线见 `refs/`。

---

## 风扇温控（userspace 兜底）

DTS 里已有 `pwm-fan` 节点（`pwmchip0/pwm0`，25 kHz），但 `cpu-thermal` 的 `cooling-maps`
只绑了 WiFi、没绑风扇，**内核 governor 不会驱动风扇**。为不阻塞使用，仓库用 userspace
闭环补上这一段：

> ✅ **2026-10-03 实机复核（更正早期说法）**：25.12.2 起的镜像**确实带了**
> `kmod-hwmon-pwmfan`（**builtin**，`lsmod` 里看不到是正常现象）。实机
> `hwmon3: pwmfan` 在线，`fanctl status` 报 `mode: hwmon-pwmfan`、
> `pwm1 = 170/255 = 66% @ 73.0 ℃`。内核驱动会独占 `pwm0` 并默认停在
> `cooling-levels[0] = 50%`，所以**必须走 `hwmon` 通路** —— `kernel_driver`
> 的默认值 `hwmon` 正是为此而设，不要想当然改成直接写 `pwm0`。

- `usr/bin/fanctl`：读 `thermal_zone0` → 查曲线（线性插值）→ 写 PWM。
  带 **3 ℃ 迟滞**、单次最多降 **10%**（抑制转速突变啸叫）、**>95 ℃ 直接拉满**、
  **温度读失败时保守拉满**、开机自动补齐 `period/enable` 与 `fan-hw` 供电。
  两条通路（每个 tick 重解析，内核驱动中途上下线也能跟上）：
  | 情况 | 通路 | 写入 |
  |---|---|---|
  | 内核无 `pwmfan` 驱动 | `userspace-sysfs` | `/sys/class/pwm/pwmchip0/pwm0/duty_cycle`（ns） |
  | 内核已接管 `pwm0` | `hwmon`（默认） | `/sys/class/hwmon/*/pwm1`（0–255），**温控照旧生效** |
  | 内核已接管且 `kernel_driver='yield'` | `yield` | 不插手，交回内核 governor |

  > ⚠️ 带 `kmod-hwmon-pwmfan` 的镜像里内核会独占 `pwm0`，而 DTS 的 `cpu-thermal`
  > `cooling-maps` 只绑了 WiFi、没绑风扇 —— 所以**必须走 `hwmon` 通路**，否则风扇会
  > 死锁在内核初始化的 50%。只有将来给风扇绑了 cooling-map，才应该把
  > `kernel_driver` 改成 `yield`。
- `etc/init.d/fancontrol`：procd 托管（退出后 5 s 重启，1 h 内最多 5 次），`START=96`
  （在 95 的 `fanfallback` 之后接管）；带 `service_triggers()` + 实例级
  `reload_signal=HUP`：配置变更经 `config.change` 触发器 → 原地重载（进程不重启、
  温控不中断）。改造前是“改完必须手动 `/etc/init.d/fancontrol restart`”。
  > ⚠️ 事件由 **`/sbin/reload_config`**（procd 包自带）广播，LuCI 的 Save & Apply 走的就是它；
  > **命令行只 `uci commit` 不会生效**（本构建 `uci`/`libuci` 未链 `libubus`，自己不发事件；
  > `procd_set_param file` 也不能兜底）。命令行改完请再跑 `/sbin/reload_config`
  > （或只针对本服务 `/etc/init.d/fancontrol reload`）。机理与证据见 `docs/RFC-002` §3.5。
- `etc/config/fancontrol`：间隔、曲线、下限/上限、迟滞、降幅、硬阈值均可调；它是本包的
  **conffile**，升级时保留本地修改。
- 包依赖 `+kmod-hwmon-pwmfan +kmod-gpio-pwm` 由 `DEPENDS` 自动拉入（原来靠手写 `.config`）。

默认温度-转速曲线（实机实测：原先只有开机 50% 兜底时空载 ~77 ℃；启用本曲线后空载
稳定在 ~71–72 ℃、对应 68% 左右，余量留给 85 ℃ 以上）：

| 温度 | 45 ℃ | 55 ℃ | 60 ℃ | 65 ℃ | 70 ℃ | 75 ℃ | 80 ℃ | ≥85 ℃ |
|---|---|---|---|---|---|---|---|---|
| 占空比 | 25% | 30% | 38% | 48% | 60% | 72% | 88% | 100% |

常用操作：

```sh
fanctl status     # 模式 / CPU 温度 / 当前占空比 / 风扇供电 / 目标档位
fanctl curve      # 查看生效曲线
fanctl mode smart # 原厂 Mwrt 风格智能温控（>85C 100%、>60C 90%、>50C 75%、其余 50%）
fanctl mode 0     # 静音 50%；mode 1=75%；mode 2=90%；mode 3=100%
fanctl mode off   # 关闭风扇供电（fan-hw=0、pwm=0；高温环境慎用）
fanctl set 80     # 手动固定 80%（持久化 mode=manual，守护进程按此保持）
fanctl auto       # 交回自动曲线温控（持久化 mode=auto）
# 改配置（两种方式，都会原地重载、pid 不变）：
#   a) LuCI 页面改 → Save & Apply（内部调 /sbin/reload_config）
#   b) 命令行：commit 后跑 /sbin/reload_config（只 commit 不发事件，见 RFC-002 §3.5）
uci set fancontrol.main.interval='5' && uci commit fancontrol
/sbin/reload_config
logread -e fanctl        # 应看到 “配置已重载：interval=5s ...”，且进程 pid 不变
```

LuCI：内置蜂窝/模组设定 → **LED/风扇** 页签提供原厂风格按钮（智能/自动曲线/
静音/低速/常规/狂躁/关闭）；`luci-app-commands` 里也保留了快捷命令。
注意：原厂 NROS/Mwrt 的智能温控可切模组温度，当前 `fanctl` 智能模式仍用
CPU `thermal_zone0`；手动档位会持久化到 UCI，重启后保持。

> **后续修法（需重新构建并实机验证）**：给 `cpu-thermal` 的 `cooling-maps` 增加风扇
> `cooling-device = <&fan ...>`，并把 `kernel_driver` 改成 `yield` 即可交回内核 governor；
> 但现成 trip 点只有 60/85/115 ℃，粒度较粗，暂不采用。
> 注：`patches/0001` 把 `fan-fg` 写成 `gpio-export,output=<1>`，实测为输出、读不到转速，
> 想要 tach 反馈需改成 input；本脚本因此不使用转速反馈。


---

## 指示灯控制（夜间定时熄灯）

默认 **00:00–06:00 关闭全部面板指示灯**，避免夜里影响睡眠。

| LED | sysfs | 引脚 | 平时由谁点亮 | 可控 |
|---|---|---|---|---|
| 电源/状态 | `blue:power` | pio10 | 开机时由 `/etc/diag.sh` → `set_state done` 点一次；之后由 `led_power`（`default-on`）接管 | ✅ |
| 组网模式 5 / 5G | `blue:indicator-0` | pio11 | `led_5g`（netdev 跟随 `eth1`） | ✅ |
| 组网模式 4 | `blue:indicator-1` | pio12 | 无（保持熄灭） | ✅ |
| WiFi | `blue:wlan` | pio34 | `led_wifi`（netdev 跟随 `phy1-ap0`） | ✅ |
| RJ45 网口灯 | — | MT7531 LED 引脚 | 硬件 link/act | ❌ 见下 |

**`blue:power` 的完整控制链（重要）**：

1. 硬件：MT7981 pinctrl `pio10`，DT flag `0x01` = `GPIO_ACTIVE_LOW`
   （与官方 DTB 的 `hc:blue:status` 一致），由 `leds-gpio` 接管为 `/sys/class/leds/blue:power`。
2. 开机：DT aliases 把 `led-boot`/`led-failsafe`/`led-running`/`led-upgrade` **全部指向 `&led_power`**，
   `/etc/init.d/done`(START=95) 调 `. /etc/diag.sh; set_state done`：先 `status_led_off`，
   再因为 `boot == running` 跳过 trigger 还原、直接 `status_led_on` → `trigger=none, brightness=1`。
3. 之后：内核 `trigger=none`，**它是「开机点一次就不再变」的静态灯**，被夜里关掉后
   也不会自己恢复（`diag` 只在开机跑）。
   > ⚠️ **2026-10-03 更正**：早期文档写「`/etc/config/system` 里 **没有** `blue:power` 的
   > led 段（`uci show system` 里 0 条）」已经过时 —— 实机现在有
   > `system.@led[2].sysfs='blue:power'` / `trigger='default-on'`，`ledctl status` 也报
   > `恢复来源=uci`。该段原本是设备端手工加的，现已固化进
   > `files/etc/uci-defaults/99-nradio-c8-defaults`（新装机自动生成 `system.led_power`，
   > 已有同名声明则跳过），所以 `/etc/init.d/led start` 也会重建它。
4. 现在：`ledctl`/`ledschedule` 会在 00:00–06:00 关它、到点再点亮，以及手动 `ledctl on/off`。

`ledschedule.main.leds` 里把 `blue:power` 写成 `blue:power|1`（带显式恢复亮度），
即使第 3 条那条 UCI 段丢了也能正确点亮 —— 这就是「`|亮度` 用于 `/etc/config/system`
未声明的灯」那个设计的兜底用途。

- `usr/bin/ledctl`：关灯时逐灯 `trigger=none` + `brightness=0`；开灯时**先让
  `/etc/init.d/led start` 按 `/etc/config/system` 重建 netdev 灯，再按熄灯前快照还原
  其余灯的 trigger/device_name**，所以开灯后与熄灯前完全一致（已实测往返一致）。
- `etc/init.d/ledschedule`：procd 托管，`START=97`（在 `led`(96) 之后）；带
  `service_triggers()` + 实例级 `reload_signal=HUP`。
- **事件驱动，不做固定间隔轮询**（v1.1 起，见 `docs/RFC-002-led-fan-packaging.md`）。
  守护进程只在四种情况下醒来重算：① 时段边界（支持跨零点）② 手动覆盖到期
  ③ 配置变更（LuCI 页面 / `/sbin/reload_config` → procd 触发器 → SIGHUP；命令行只
  `uci commit` 不发事件，需再跑 `/sbin/reload_config`）④ 手动切灯
  （`ledctl off/on/auto/blink` 改完状态后显式 reload）。另外
  `etc/hotplug.d/ntp/30-ledschedule` 在 NTP 校时（时间跳变）后也会 reload。
  **不用 cron 也不用轮询**：原来那个 60 s 轮询是为了兜住“开机时刻 / NTP 跳变 /
  跨零点”，现在这三件事分别由“启动即评估 / ntp 热插拔 / 跨零点算术”直接解决。
  > 唯一例外是 `option max_sleep`（默认 3600 s）：`sleep` 走单调时钟，NTP 把墙上
  > 时间往回跳时最多晚一个上限才发现。设 `0` 即完全不限（纯事件驱动）。这是有意的
  > 取舍，不把时段正确性完全押在单一外部事件上。
- `etc/config/ledschedule`：时段、`max_sleep`、手动覆盖时长、受控 LED 列表均可调；
  改完（`uci commit` + `/sbin/reload_config`）即时生效，无需重启服务。
  `option interval`（轮询间隔）已废弃，残留时守护进程会在日志里提示一次。

真机验收记录（2026-10-04，含精确到秒的边界取证）见 `docs/RFC-002-led-fan-packaging.md` §5。

```sh
ledctl status      # 时段 / 模式 / 每个 LED 的 trigger、brightness、恢复来源
ledctl schedule    # 只看熄灯时段与当前应处状态
ledctl off         # 立刻关灯（手动覆盖）
ledctl on          # 立刻开灯（手动覆盖）
ledctl auto        # 取消手动覆盖/永久关闭，立即按时段执行
ledctl permanent-off   # 永久关闭所有面板灯（写入 UCI，重启保持；原厂 Mwrt 同款）
ledctl permanent-on    # 取消永久关闭
ledctl toggle
ledctl blink blue:power 20   # 让某颗灯闪 20 s，用来辨认面板上到底是哪一颗

# 改配置：commit 后跑 reload_config（只 commit 不发 config.change 事件，见 RFC-002 §3.5）
uci set ledschedule.main.off_start='22:30' && uci commit ledschedule
/sbin/reload_config
logread -e ledctl            # 应看到 “已重载：22:30-07:00 关灯 ...”，pid 不变
```

手动覆盖不会一直卡住：到期时间 = `min(现在 + manual_hold 分钟, 下一个时段边界)`，
默认 60 分钟；`manual_hold=0` 表示保持到下一个时段边界。

时段支持跨零点（`option off_start '22:30'` + `option off_end '07:00'`）；
`off_start == off_end` 视为关闭该功能。LuCI 的内置蜂窝/模组设定 → **LED/风扇**
页签也提供临时关灯/开灯/恢复自动/永久关闭按钮，以及“定时开关灯”设置区
（启用每日定时、熄灯开始/开灯结束 HH:MM、手动覆盖保持分钟数；保存后经
`rpcd ucode` 写 `ledschedule` UCI 并 reload 守护进程，即时生效）。

### 关于网口（RJ45）LED

C8-688 外露 **4 个 RJ45 网口**：lan1/lan2/lan3（3×1G，MT7531 内置 PHY）+ lan4
（2.5G，MT7531 port5 + GPY211C）。每个网口只有 **1 颗** link/act 灯（另有 4 颗面板
GPIO 灯），共 **8 颗**受控 LED；`eth1`（gmac1 + GPY211C@0x15）是板内连接 5G 模组的
链路，不是外露网口，不单独暴露端口灯。

软件通路由本仓库新增：

1. `patches/0001-nradio-c8-688-wt9104-dts.patch`：为 swphy1/2/3 与 lan4 phy5 各加
   一个 `leds/led@0` 子节点（`self` 仅一颗）；`mediatek,led-config` 配置 MT7531
   内置 PHY LED 寄存器。
2. `patches/kernel-6.12/745-net-phy-mediatek-ge-add-mt7531-led-support.patch`：在
   MT7531 PHY 驱动条目注册 `.led_brightness_set`；关灯清事件位（`0xc000/0`），
   开灯写回全速 link/act（`0xc007/0x3f`）；同时驱动 LED0/LED1 两路引脚以兼容板载
   单灯接线。
3. `patches/kernel-6.12/746-net-phy-mxl-gpy-restore-led-link-activity.patch`：GPY211C
   关灯清 HWCONTROL/VSPEC1_LED，开灯恢复 `VSPEC1_LED=0x0370` 与低有效硬件控制。

`/sys/class/leds` 会出现 4 颗网口灯：`mt7530_dsa-0:01/02/03:green:lan` 与
`mdio-bus:05:green:lan`，`ledctl` 的 `auto_eth_leds` 会自动纳入；关灯/恢复 link 不掉。
原厂 NROS/Mwrt 只控制面板 4 颗 GPIO 灯，网口灯硬件默认即可工作，没有端口灯控制命令。


---

## overlay 持久化（重要）

若原厂 GPT 没有 `rootfs_data` 分区，fstools 会走"分区内 loop"路径并要求 `mkfs.f2fs`；旧镜像缺该工具 → 回退 tmpfs（**重启丢配置**）。本机处置：

1. 把原厂 `app_data`(p10) 改名为 `rootfs_data` 并缩到 96MB（`fstools` 对 ≤100MiB 的面积用 `mkfs.ext4`，镜像自带）；
2. U-Boot `bootargs` 追加 `fstools_partname_fallback_scan=1 fstools_overlay_fstype=ext4`
   （`root=PARTLABEL=` 形式下，`partname.c` 默认跳过同名分区扫描，必须显式打开）
3. 新版镜像已带 `f2fs-tools`+`kmod-fs-f2fs`：**全新安装**时（无 rootfs_data 分区）会自动用 6.5GB 的分区内 f2fs overlay，无需手工干预；若想在本机切到 6.5GB，执行 `fw_setenv bootargs`（清空）后重启即可。

---

## 刷机与回滚

1. 在仓库 CI 里手动触发 **OpenWrt Builder** 工作流。
2. 构建完成后在 **Releases** 下载 `openwrt-mediatek-filogic-nradio_c8-668gl-squashfs-sysupgrade.bin`。
3. 刷机（设备当前固件为 Mwrt/Manper，`sysupgrade -F` 不行则用原厂 LuCI 上传升级）：
   ```sh
   scp ...-squashfs-sysupgrade.bin root@192.168.66.1:/tmp/
   ssh root@192.168.66.1 'sysupgrade -v /tmp/...-squashfs-sysupgrade.bin'
   ```
   写入目标是 **B 槽**（`kernel_2nd` + `rootfs_2nd`，即当前运行槽）。
4. **回滚**：A 槽（`kernel` + `rootfs`）保留原厂固件；U-Boot 变量 `boot_system` 决定槽位
   （现网为 `1` = `rootfs_2nd`；`0` 预期为 A 槽，切换前请在串口 `115200` 下确认）。
   串口救砖：`ttyS0` 115200；U-Boot 内 `tftpboot`（env 含 `ipaddr/serverip`）。


---

## lan4 / MT7531 SGMII 极性修复

C8-668GL 的 lan4 走 MT7531 port5，经 `2500base-x` 接 GPY211C PHY。旧固件上
lan4 可能显示 link up（1G/2.5G）但无流量，原因是 MT7531 DSA 驱动创建 PCS 时
传 `flags = 0`，而 OpenWrt 的 `pcs-mtk-lynxi` 在接口切换时会清掉 SGMII 默认
PN 极性；MT7531 需要 TX PN swap。

本仓库从 2026-12-21 构建起通过 `patches/kernel-6.12/` 应用 MediaTek 官方修复
（PCS 独立 TX/RX 极性控制 + MT7531 传 `MTK_SGMII_FLAG_PN_SWAP_TX`），已适配
v25.12.2 / Linux 6.12.103。补丁说明见
[`patches/kernel-6.12/README.md`](../patches/kernel-6.12/README.md)。

刷机后验证（接 1G 对端即可）：

```sh
ip -s link show lan4                    # state UP，RX/TX 计数随 ping 增长
cat /sys/class/net/lan4/carrier         # 应为 1
cat /sys/class/net/lan4/speed           # 1000 或 2500（视对端）
ping -I lan4 -c 5 192.168.1.1           # 对端地址按实际网段替换
```

固件默认不带 `ethtool`；需要时可在设备上 `apk add ethtool` 后查看
`ethtool lan4`。也可以直接跑只读验收脚本，一次检查系统、TUN/TPROXY、OpenClash、
lan1-lan4、无线/5G 与模块状态：

```sh
ssh root@192.168.66.1 'sh -s' < scripts/c8-acceptance.sh | tee acceptance.txt
```

脚本退出码 0 表示没有 FAIL（WARN 需人工确认），1 表示至少一项 FAIL。

若 lan4 仍无流量，先确认对端协商速率并抓包/看 `dmesg | grep -iE 'mt7530|lynxi|gpy'`；
需要回退时移除 workflow 的 `Install extra kernel patches (lan4 / MT7531 polarity)`
步骤并重建。


---

## APK 软件源（默认 USTC 镜像）

本固件默认使用中科大 USTC 镜像（`files/etc/apk/repositories.d/distfeeds.list`），
并把官方源放在 `zz-official.list` 作为 fallback；同时关闭了没有
`video/packages.adb` 的 `CONFIG_FEED_video`，避免 `apk update` 返回 1、
`apk upgrade` 返回 99。

```sh
cat /etc/apk/repositories.d/distfeeds.list
apk update                         # 预期 exit 0，无 404/unavailable 告警
apk add --simulate curl            # 预期 exit 0
```

临时换源：在同目录创建 `00-vars.list`（需写入 `/etc/sysupgrade.conf` 才能跨升级保留），
内容例如：

```sh
set mirror=https://mirror.nju.edu.cn/immortalwrt/releases/25.12.2
```

注意：镜像故障时 `apk add` 仍可回退官方源，但 `apk update` 会返回非 0，
`apk upgrade` 需加 `--force-missing-repositories` 或先切回官方源。


---

## OpenClash（UDP 透明代理）

本固件内置：

- `luci-app-openclash`（ImmortalWrt 25.12 feed，0.48.002）
- Mihomo Meta `v1.19.35`：`/etc/openclash/core/clash_meta`（arm64 静态，SHA-256 固定）
- 内核：`kmod-tun`、`kmod-nft-tproxy`、`kmod-nf-tproxy`、`kmod-inet-diag`
- 依赖：`dnsmasq-full`（含 nftset）、`ruby` + `ruby-yaml`、`ip-full`、`unzip`、`bash`、`curl`
- OpenClash 默认配置：`enable=0`、`en_mode=fake-ip`、`enable_udp_proxy=1`、`disable_udp_quic=1`、`router_self_proxy=1`

个人配置（订阅节点、面板密码、自定义规则、root/Wi-Fi 密码）**不在仓库和公共固件中**，刷机后手工恢复。
恢复时**不要整包覆盖**旧 `/etc/init.d/openclash`、`/etc/apk/world`、`/etc/config/firewall`：
旧固件为缺模块打过 `has_nft_tproxy()` 兼容补丁，新固件模块齐全应使用 feed 原版 init。

以现有备份包 `cpe-immortalwrt-openclash-backup-20261221.tar.gz` 为例：

```sh
# 1) 只解出需要的配置到 /tmp/restore
mkdir -p /tmp/restore
tar xzf /tmp/cpe-immortalwrt-openclash-backup-20261221.tar.gz -C /tmp/restore \
  etc/config/openclash etc/openclash/config/ikuuu.yaml etc/openclash/custom \
  etc/openclash/GeoSite.dat etc/openclash/GeoIP.dat etc/openclash/Country.mmdb \
  etc/openclash/ASN.mmdb etc/openclash/china_ip_route.ipset etc/openclash/china_ip6_route.ipset

# 2) 复制配置（不要复制 /etc/init.d/openclash、/etc/apk/world）
cp /tmp/restore/etc/config/openclash /etc/config/openclash
mkdir -p /etc/openclash/config /etc/openclash/custom
cp /tmp/restore/etc/openclash/config/ikuuu.yaml /etc/openclash/config/ikuuu.yaml
cp -a /tmp/restore/etc/openclash/custom/. /etc/openclash/custom/

# 3) 开启 UDP 透明代理：备份里的旧值是 enable_udp_proxy=0，必须显式改成 1
uci set openclash.config.enable='1'
uci set openclash.config.enable_udp_proxy='1'
uci set openclash.config.disable_udp_quic='1'
uci set openclash.config.en_mode='fake-ip'
uci set openclash.config.operation_mode='fake-ip'
uci commit openclash
/etc/init.d/openclash enable
/etc/init.d/openclash restart
```

刷机后自查：

```sh
lsmod | grep -E 'tun|tproxy'          # 应看到 tun / nft_tproxy / nf_tproxy_ipv4
nft list ruleset | grep -i tproxy      # 应有 openclash_mangle 的 tproxy 规则
/etc/openclash/core/clash_meta -v      # Mihomo Meta v1.19.35
tail -n 50 /tmp/openclash.log          # 无 module not found，最后有 Start Successful
```

如果使用 `sysupgrade` 保留配置升级，`/etc/config/openclash` 可能仍是旧的
`enable_udp_proxy='0'`；按上面第 3 步改完再重启 OpenClash。若需要 TUN 模式，可另测
`en_mode='fake-ip-tun'`；默认优先 fake-ip + UDP TPROXY。


---

## 模块状态自查（刷机后）

```sh
mt5700-at                     # 串口 AT 状态（模块/SIM/网络/数据/模式）
mt5700-at --transport tcp --json
mt5700-at --raw 'AT^SIMSQ?'   # SIM 是否在位（第二字段 0=无卡）
picocom -b 115200 /dev/ttyUSB1
```


---

## 局域网服务（NTP Server / mDNS / DAWN）（RFC-003）

设计依据见 [`RFC-003`](RFC-003-gateway-services.md)。日常自查：

```sh
# NTP Server：应只在 br-lan 监听 123（不应出现在 eth1/WAN）
ss -lnup | grep ':123'
# mDNS/DNS-SD：5353 应由 umdns 监听（不再装 avahi/dbus）
ps w | grep -E '[u]mdns|[d]awn'
ss -lnup | grep 5353
ubus call umdns browse        # 查看 umdns 在 LAN 上发现的 mDNS 服务
# DAWN：默认 network_option=2（TCP + umdns 发现）
uci show dawn | grep -E 'network_option|tcp_port'
```

常见操作：

| 需求 | 命令 |
|---|---|
| 关掉 NTP Server | `uci set system.ntp.enable_server=0 && uci commit system && /etc/init.d/sysntpd restart` |
| 临时起个 web 终端（仓库已不预置 ttyd） | `apk add ttyd && ttyd -i br-lan -c 用户名:密码 /bin/login`（用完 `apk del ttyd`） |
| 将来跨 VLAN 反射 mDNS | 加 `mdns-repeater`（约 6 KB），或改用 avahi 并停用 umdns（二者占 5353 互斥） |

> 安全取舍：本固件**不含 ttyd**。内网 HTTP 下 ttyd 会明文传 root 密码与会话，故改用
> SSH（dropbear，加密）+ LuCI + `luci-app-commands`。LuCI 默认也是 HTTP，登录密码同为明文，
> 属另一项待办（uhttpd HTTPS）。

> ⚠️ `uci-defaults` 只在**首次启动 / 恢复出厂**时执行；`sysupgrade` 保留配置升级时，本节的新默认值不会自动补上，需手工执行。

---

## 注意

- 仓库内**不含**设备隐私（IMEI/ICCID/MAC/序列号等已脱敏）；本地备份与原始转储不入库（见 `.gitignore`）。
- 推送前请运行 `scripts/scan-secrets.sh`。
