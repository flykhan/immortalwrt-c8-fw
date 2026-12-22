# immortalwrt-c8-fw — NRadio C8（WT9104 / C8-688）5G CPE 固件

为 **NRadio C8** 配置并构建 [ImmortalWrt](https://github.com/immortalwrt/immortalwrt) 固件。
本仓库保存构建所需的一切：构建配置（`.config`）、机型补丁（`patches/`）、
首启默认值（`files/`）与本地软件包（`packages/`）。产物是可直接 `sysupgrade` 的整机固件。

## 资源 / 参考

- 完整资源导航、下载方式与构建说明见 **[`resources/README.md`](resources/README.md)**。
- 固件产物从本仓库 **[Releases](https://github.com/flykhan/immortalwrt-c8-fw/releases)** 下载；
  手动触发 **OpenWrt Builder** 工作流构建后会自动发布。截至 2026-12-21，最新公开
  Release 为 `2026.12.21-1919`（构建于 `790a94f`）。
- 固件能力、刷机/回滚与 MT5700 限制参考 [`resources/firmware-notes.md`](resources/firmware-notes.md)。
- Linux 6.12.118 / MTK 全套驱动私有实验分支的构建缓存（约 4.2 GB）仅保存在本地与网盘：
  说明见 [`resources/build-cache/README.md`](resources/build-cache/README.md)，校验和见
  [`resources/build-cache/SHA256SUMS`](resources/build-cache/SHA256SUMS)。因体积与许可限制，
  缓存、实验固件及 MTK 私有驱动二进制均不进入公开仓库。

## 设备

| 项 | 值 |
|---|---|
| 整机 | NRadio C8（ODM 板名 `WT9104`，SKU `C8-688`，UI 型号 `C8-668GL`） |
| 机型代号 | `nradio,c8-668gl`（`mediatek/filogic` target） |
| SoC | MediaTek MT7981（2× Cortex-A53） |
| 内存 / 存储 | 1 GB DDR + 8 GB eMMC（GPT，A/B 双槽） |
| 交换 / 网口 | **4 个 RJ45**：MT7531 lan1/2/3（3×1G LAN）+ lan4（2.5G WAN/LAN 复用，MT7531 port5 + GPY211C）；gmac1 2.5G（`eth1`）为板内 5G 模组链路，不是外露网口 |
| WiFi | MT7981 内置 2×2 双频（2.4G + 5G），mt76 驱动 |
| 5G 模组 | **TD Tech MT5700M-CN**（USB `3466:3301`，UNISOC 体系） |
| 模组接口 | 2× cdc_ncm（`eth2`，备用数据面）+ 5× usbserial（`ttyUSB0..4`，**AT = ttyUSB1 @115200**） |
| 模组控制 | 串口 AT，或模块自带 **AT-over-TCP `192.168.8.1:20249`**（数据面 `eth1` 可达） |
| 按键 / LED | `reset`(pio1) + `wps`(pio9)；面板 LED 4 颗：status(10)/cmode5(11)/cmode4(12)/wifi(34)；RJ45 每个网口 1 颗 link/act 灯（共 4 颗），合计 8 颗 LED |
| 其它 GPIO | cpe-pwr(31)、cpe-sel0(29)、cpe-sel1(30)、fan-hw(27)、fan-fg(28)、PWM 风扇(25 kHz) |
| 默认网络 | LAN `192.168.66.1`，hostname `C8`，时区 CST-8 |

> ⚠️ 该模块**只有 NCM / 私有串口两种 USB 组合，没有 QMI/MBIM/ECM**，因此不能走 `uqmi/umbim`
> 原生拨号；数据面走模块侧的 IP 直通（见下）。更详细的硬件基线与勘探记录见 `docs/refs/`。

## 固件基线

- 源码：`immortalwrt/immortalwrt` **发行版 tag `v25.12.2`**（openwrt-25.12 的发行点；feeds 按 commit 固定，可复现）
- 机型：`CONFIG_TARGET_PROFILE="DEVICE_nradio_c8-668gl"`（上游已收录该机型）
- **中文界面**：`default-settings-chn` + `luci-i18n-*-zh-cn`，并在 `files/` 固定 `luci.main.lang=zh_cn`、时区 CST-8、国内 NTP
- **IPv6**：odhcpd RA/NDP 中继（`dhcp.{wan,lan}.{ra,dhcpv6,ndp}=relay` + `wan.master=1`）——
  模组只下发运营商的 /64、**无 DHCPv6-PD**，LAN 客户端直接使用上游 `2409:…/64`
- **无线**：首启固定 `country=CN`、2.4G `ch11/HE20`、5G `ch149/HE80`（实测环境最优）；
  出厂 eeprom 的 WiFi MAC 非法（驱动每次启动随机 BSSID），按 label MAC 派生固定 BSSID（lan=label，wan=label+2，wifi 取 +1/+3）
- **数据面**：默认 5G **IP 直通**（模组 `AT^TDCFG` mode 3），路由器 WAN 直接持有运营商 IP，全网单层 NAT
- **明确不含**：Docker / 容器、Samba4 / KSMBD、aria2、minidlna、smartdns 等 NAS / 娱乐组件

## 预置软件包

按用途分组（完整清单一 `.config` 为准）：

| 用途 | 代表包 |
|---|---|
| 系统 / LuCI | `luci`（`luci-mod-*`）、`luci-theme-argon` + `luci-app-argon-config`、`luci-app-commands`、`luci-app-package-manager` |
| 网络 | `dnsmasq-full`、`odhcpd-ipv6only`、`firewall4` + `nftables-json`、`kmod-nft-fullcone`、`kmod-nf-flow`、`sqm-scripts`、`miniupnpd-nftables`（默认关）、`ddns-scripts-{aliyun,cloudflare,dnspod}` |
| 代理 | `luci-app-openclash` + Mihomo Meta `v1.19.35` 核心、`kmod-tun`、`kmod-nft-tproxy`、`kmod-nf-tproxy`、`kmod-inet-diag`、`kmod-nft-socket`、`ruby` + `ruby-yaml`、`ip-full`、`unzip` |
| 局域网服务 | `umdns`（mDNS/DNS-SD，仅 `lan`；与 DAWN 配套）、NTP Server（busybox `sysntpd`，仅 `br-lan`） |
| 5G / 模组 | `kmod-usb-serial-option`、`kmod-usb-net-cdc-ncm`、`kmod-usb-net-qmi-wwan`、`usbutils`、`picocom`、`python3-light` + `python3-pyserial`、`socat` |
| 无线 | `kmod-mt7915e`、`wpad-openssl`、`iw`、`wireless-regdb`、`wifischedule`、`luci-app-dawn`（802.11k/v 漫游；其依赖 `umdns` 同时充当 mDNS/DNS-SD，见 RFC-003） |
| 风扇 / LED | `kmod-hwmon-pwmfan`、`kmod-gpio-pwm`、`kmod-leds-gpio`、`kmod-ledtrig-network`，加本地包 `fanctl` / `ledctl` |
| 存储 / overlay | `f2fs-tools`、`kmod-fs-f2fs`、`kmod-fs-ext4`、`block-mount`、`e2fsprogs`、`mmc-utils`、`smartmontools` + `smartmontools-drivedb` |
| 设备面板 | `luci-app-wtmodem`（模组状态 / 信号 / SIM）、`luci-app-cellscan`（邻区扫描）、`luci-app-nradio-slot`（系统 → 官方系统 (NRadioOS) A/B 槽切换） |
| VPN | `kmod-wireguard`、`wireguard-tools`、`luci-proto-wireguard` |
| 监控 / 运维 | `collectd` + `luci-app-statistics`（含 `collectd-mod-thermal`/`df`/`conntrack`）、`vnstat2` + `vnstati2` + `luci-app-vnstat2`（含中文）、`nlbwmon`、`lldpd`、`watchcat`、`luci-app-wol` + `etherwake`、`htop`、`tmux`、`iperf3`、`tcpdump` |

> 本地包 `fanctl` / `ledctl` 的配置：LuCI 页面改会自动原地重载；**命令行 `uci commit` 后需再跑
> `/sbin/reload_config`**（广播 `config.change` 的就是它，LuCI 的 Save & Apply 也走它；只 commit
> 不会生效。机理与实测见 `docs/RFC-002` §3.5）。
>
> 以上按当前 `main` HEAD（`1a8cb80`）的 `.config` 整理；最新公开 Release `2026.12.21-1919`
> 构建于 `790a94f`，**尚未包含** `luci-app-nradio-slot`、WireGuard、`mmc-utils`/`smartmontools`、
> `collectd-mod-*`、`vnstat2`、`kmod-nft-socket` 等后续选定项，需重新触发 **OpenWrt Builder**
> 构建才会进入公开固件。

## 本仓库对上游的改动

| 路径 | 内容 |
|---|---|
| `patches/` | 机型 DTS 修正（WiFi LED pio13→**34**、`cpe-sel1`、`fan-hw`/`fan-fg`、`pwm-fan`、4 网口各 1 颗 PHY LED）与 `bdinfo fac_mac` 修复；`patches/kernel-6.12/` 含 lan4 / MT7531 SGMII 极性修复及 745/746 MT7531/GPY211C LED 控制 |
| `files/` | 首启默认值；默认 APK 源（USTC 镜像；官方源作为注释 fallback）；MT5700M 工具链（`mt5700-at` / `-status` / `-simsel` / `-sms` / `-passthrough` / `-wan-check` 等）与自写 init/hotplug；`wifi-survey` 无线实测 |
| `packages/` | 本地 apk 包：`fanctl`（风扇温控）、`ledctl`（夜间熄灯）、`luci-app-wtmodem`、`luci-app-cellscan`、`luci-app-nradio-slot`（官方系统 A/B 槽切换） |
| `.config` | 裁剪后的软件包集合 + 机型 profile；已内置 `adblock-fast` + LuCI 中文包（默认启用 Hagezi Pro + Adguard CNAME） |
| `scripts/fetch-openclash-core.sh` | CI 下载并校验 Mihomo Meta 核心（版本与 SHA-256 固定），安装到 `/etc/openclash/core/clash_meta` |
| `scripts/verify-config.sh` / `verify-build.sh` | 编译前检查 `.config`；编译后检查内核配置、`tun.ko`/`nft_tproxy.ko`、OpenClash 核心与默认配置 |
| `.github/` | 构建 workflow 与宿主 apt 依赖清单（`apt-deps.txt`）；CI 额外执行核心下载、内核补丁安装与前后校验 |
| `resources/` | 资源导航、固件能力/刷机注意、实验分支构建缓存说明与 SHA-256 校验和（不放归档大文件或二进制） |

补丁与包的设计依据见 `docs/RFC-nradio-c8-native-firmware.md`（RFC-001）与
`docs/RFC-002-led-fan-packaging.md`（RFC-002）、`docs/RFC-003-gateway-services.md`（RFC-003，
mDNS(DNS-SD) / NTP Server / DAWN）。组 Mesh 结论与后续路线见 [`docs/mesh-components-notes.md`](docs/mesh-components-notes.md)；多线（mwan3）实施规划见 [`docs/RFC-004-multiwan-aggregation.md`](docs/RFC-004-multiwan-aggregation.md)。
`patches/` 里两条机型补丁均已实机验证（2026-10-01 首刷）：
`board_name=nradio,c8-668gl`，DTS 的按键 / LED / `gpio-export` 全部按预期注册。
lan4（MT7531 port5 / GPY211C）的 SGMII 极性修复见 `patches/kernel-6.12/`，
刷机后的验证方法见 [`docs/operations.md`](docs/operations.md)。

## 构建

触发 CI 构建（**OpenWrt Builder** workflow），完成后从 Releases 取
`openwrt-mediatek-filogic-nradio_c8-668gl-squashfs-sysupgrade.bin`。
Release 说明里会给出本次提交内容、构建信息与产物校验和。

> 本固件**不包含**个人 OpenClash 配置、订阅节点、面板密码或 Wi-Fi/root 密码；刷机后按
> [`docs/operations.md`](docs/operations.md) 的「OpenClash（UDP 透明代理）」一节手工恢复并开启
> `enable_udp_proxy=1`。默认 OpenClash 配置是 `enable=0`，核心已内置。

本地调整包集：用 `scripts/menuconfig.sh` 在 immortalwrt 工作树里开 menuconfig，
退出后自动 `defconfig` 并把 `.config` 同步回本仓库。
刷机与回滚方式见 [`docs/operations.md`](docs/operations.md)。

## 目录结构

```
.config                 构建配置（机型 + 软件包集合）
patches/                机型补丁（对 immortalwrt 源码）与 kernel-6.12/ 内核补丁
files/                  首启默认值 / 模组工具链（进 rootfs）
packages/               本地 apk 包（经 src-link nrlocal feed 进构建）
scripts/                本机与设备端运维脚本（见下）
docs/                   RFC、实机基线参考（refs/）、设备运维手册
resources/              资源导航、固件能力/刷机注意、实验构建缓存说明与校验和
.github/                CI（构建 / 只读环境探针 / tmate 调试）与 apt 依赖清单
```

`scripts/` 只放需要独立运行的工具：`menuconfig.sh`（本机调包集）、
`c8-hw-inventory.sh` / `c8-acceptance.sh` / `c8-backup.sh`（只读清点、刷机验收与备份）、
`mt5700-at.py`（只读 AT 探针）、
`scan-secrets.sh`（推送前隐私扫描）；另有两个**会写设备**的脚本
（`c8-deploy-ctl.sh` 推控制脚本、`mt5700-fw-update.sh` 刷模组固件），风险自担。

## 来源与致谢

- [immortalwrt/immortalwrt](https://github.com/immortalwrt/immortalwrt)（GPL-2.0）—— 固件基座
- [P3TERX/Actions-OpenWrt](https://github.com/P3TERX/Actions-OpenWrt)（MIT）—— 本仓库的构建
  workflow 骨架演化自该项目的模板，特此感谢
- [jerrykuku/luci-theme-argon](https://github.com/jerrykuku/luci-theme-argon)、
  [newton-miku/luci-app-cellscan](https://github.com/newton-miku/luci-app-cellscan)（GPL-3.0）、
  `luci-app-WTModem`（Manper rebuild，Apache-2.0）—— 主题与 LuCI 应用

## 许可

本仓库自身以 **MIT** 发布，见 [`LICENSE`](LICENSE)（保留上游 P3TERX 的 MIT 声明）。
`packages/` 下各组件按其自身 LICENSE（`fanctl` / `ledctl` 为 MIT、`luci-app-cellscan` 为 GPL-3.0、
`luci-app-wtmodem` 为 Apache-2.0、`luci-app-nradio-slot` 为 GPL-2.0-only）；`patches/` 是对
GPL-2.0 的 immortalwrt 源码的改动。MTK 私有驱动、实验固件及相应构建缓存受原厂许可约束，
不随本公开仓库分发。
