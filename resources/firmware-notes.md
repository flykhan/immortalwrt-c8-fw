# 固件能力与刷机注意

本文记录公开 `main` 分支当前（截至 2026-12-21，HEAD `1a8cb80`）NRadio C8
主固件的能力、验证状态和刷机要点，供其他使用者参考。更细的操作命令和
设计依据见根 [`README.md`](../README.md)、[`docs/operations.md`](../docs/operations.md)
与 [`docs/refs/`](../docs/refs/)。

## 1. 已内置的关键能力

### OpenClash + UDP TPROXY

- 软件包：`luci-app-openclash`、`kmod-tun`、`kmod-nft-tproxy`、
  `kmod-nf-tproxy`、`kmod-inet-diag`、`kmod-nft-socket`、`ruby` +
  `ruby-yaml`、`ip-full`、`unzip`、`bash`、`curl`、`dnsmasq-full`；
- 核心：Mihomo Meta `v1.19.35`（arm64 静态），安装到
  `/etc/openclash/core/clash_meta`，下载时校验固定 SHA-256；
- 默认配置：`enable=0`、`en_mode=fake-ip`、`enable_udp_proxy=1`、
  `disable_udp_quic=1`、`router_self_proxy=1`。

个人 OpenClash 配置、订阅节点、面板密码、root/Wi-Fi 密码**不在仓库和公共
固件中**。从旧备份恢复时不要整包覆盖 `/etc/init.d/openclash`、
`/etc/apk/world`、`/etc/config/firewall`；若旧配置里 `enable_udp_proxy=0`，
需显式 `uci set openclash.config.enable_udp_proxy='1'` 后重启服务。

### 默认 USTC APK 源

- `/etc/apk/repositories.d/distfeeds.list` 默认指向
  `https://mirrors.ustc.edu.cn/immortalwrt/releases/25.12.2`；
- `/etc/apk/repositories.d/zz-official.list` 保留官方源作为 fallback；
- 未启用缺少 `packages.adb` 的 video feed，避免 `apk update` 返回非 0。

具体换源与自查命令见 [`docs/operations.md`](../docs/operations.md) 的
「APK 软件源」一节。

### lan4 / MT7531 SGMII 极性修复

`patches/kernel-6.12/` 应用了 MediaTek 官方修复（PCS TX/RX 独立极性控制，
MT7531 port5 传 `MTK_SGMII_FLAG_PN_SWAP_TX`），解决 lan4（MT7531 port5 经
`2500base-x` 接 GPY211C）链路 up 但无流量的问题，已适配 ImmortalWrt
`v25.12.2` / Linux 6.12.103。

刷机后可用 `ip -s link show lan4`、`cat /sys/class/net/lan4/{carrier,speed}`、
`ping -I lan4 ...` 或 `scripts/c8-acceptance.sh` 验证；若需回退，移除
workflow 中复制内核补丁的步骤后重建。

### 官方系统（NRadioOS）A/B 槽切换

- LuCI 入口：**系统 → 官方系统 (NRadioOS)**（`luci-app-nradio-slot`）；
- 页面显示当前 `boot_system`（`1` = B 槽 ImmortalWrt，`0` = A 槽原厂
  NRadioOS）、A 槽分区 `/dev/mmcblk0p6` 与 `/dev/mmcblk0p7` 是否齐全；
- 点击切换会写入 `boot_system=0`、回读校验、`sync` 后延迟重启进入 A 槽；
  页面只提供切到 A 槽原厂系统的单向操作，不提供反向切回 B 槽的按钮；
- 若 A 槽分区不完整、U-Boot 环境工具不可用或回读不一致，页面会中止操作。

切回 ImmortalWrt 需要在 U-Boot/串口把 `boot_system` 设回 `1`（或重刷），
操作前请确认有串口 `115200` 救砖条件；分区与回滚细节见
[`docs/operations.md`](../docs/operations.md) 的「刷机与回滚」。

### 本地包

| 包 | 作用 | 备注 |
|---|---|---|
| `fanctl` | PWM 风扇温控（用户态闭环，procd 托管） | 命令行改配置后需 `uci commit` + `/sbin/reload_config` |
| `ledctl` | 面板 LED 控制与默认 00:00–06:00 夜间熄灯 | 同上；RJ45 网口灯暂无软件控制通路 |
| `luci-app-wtmodem` | MT5700M 模组状态/信号/SIM/AT 面板 | 裁剪版，只读展示，不接管数据面 |
| `luci-app-cellscan` | 展锐 MT5700M 邻区扫描（`AT^MONNC`） | 依赖 `luci-compat` |
| `luci-app-nradio-slot` | 官方系统 A/B 槽切换页 | 依赖 `uboot-envtools`、`rpcd-mod-ucode`、`ucode-mod-fs` |

### 当前 HEAD 新增的选定插件（待下次公开构建）

当前 `main` 的 `.config` 已勾选以下项目，但最新公开 Release
`2026.12.21-1919` 构建于 `790a94f`，**尚未包含**它们；重新触发 OpenWrt
Builder 后才会进入 Release：

- VPN：`kmod-wireguard`、`wireguard-tools`、`luci-proto-wireguard`；
- 存储/磁盘：`mmc-utils`、`smartmontools`、`smartmontools-drivedb`；
- 监控：`collectd-mod-thermal`、`collectd-mod-df`、
  `collectd-mod-conntrack`；
- 流量统计：`vnstat2`、`vnstati2`、`luci-app-vnstat2`、
  `luci-i18n-vnstat2-zh-cn`；
- 其他：`kmod-nft-socket`、`luci-app-nradio-slot`。

### MT5700M 模组限制

- 模组为 TD Tech MT5700M-CN（USB `3466:3301`，UNISOC），USB 组合只有
  2× `cdc_ncm` + 5× `usbserial`，**没有 QMI/MBIM/ECM**，不能用
  `uqmi`/`umbim` 原生拨号；配置中 `luci-proto-qmi`、`luci-proto-mbim`、
  `kmod-usb-net-cdc-mbim` 均未启用（保留 `kmod-usb-net-qmi-wwan` 仅为
  兼容/依赖，不是 MT5700M 的拨号方式）；
- 默认数据面为模组 IP 直通（`AT^TDCFG` mode 3），路由器 WAN 直接持有运营商
  IP，全网单层 NAT；IPv6 依赖 odhcpd RA/NDP 中继，无 DHCPv6-PD；
- 串口 AT 为 `/dev/ttyUSB1` @115200，或使用模组 AT-over-TCP
  `192.168.8.1:20249`；常用工具见 `files/usr/bin/mt5700-*` 与
  `mt5700-at`。

### 其他基线

- 默认 LAN `192.168.66.1`、hostname `C8`、中文界面、时区 CST-8；
- 默认 2.4G ch11 / HE20、5G ch149 / HE80，按 label MAC 派生固定 BSSID；
- 内置 `umdns` + DAWN、仅 LAN 监听的 NTP Server、风扇/LED 控制、
  overlay 持久化支持；不内置 ttyd；
- 设备相关隐私（IMEI/ICCID/MAC/序列号转储等）与个人配置不入库。

## 2. 刷机与回滚注意

1. **先校验**：从[Releases](https://github.com/flykhan/immortalwrt-c8-fw/releases)
   下载 `...-squashfs-sysupgrade.bin`，对照 Release 说明或 `sha256sums`。
   注意 `2026.12.21-1919` 不包含当前 HEAD 新增插件，如需要最新包集请先触发
   **OpenWrt Builder** 构建。
2. **按运维手册刷机**：
   ```sh
   scp ...-squashfs-sysupgrade.bin root@192.168.66.1:/tmp/
   ssh root@192.168.66.1 'sysupgrade -v /tmp/...-squashfs-sysupgrade.bin'
   ```
   写入当前运行槽（B 槽：`kernel_2nd` + `rootfs_2nd`）；A 槽保留原厂固件。
3. **回滚/救砖**：U-Boot 变量 `boot_system` 决定启动槽（`1` = B 槽，
   `0` = A 槽原厂系统）；切换前建议先通过串口 `115200` 确认当前环境与
   `boot_system`。串口救砖可在 U-Boot 使用 `tftpboot`，具体见
   [`docs/operations.md`](../docs/operations.md)。
4. **保留配置升级的限制**：`uci-defaults` 只在首次启动或恢复出厂时执行；
   `sysupgrade` 保留配置不会自动补齐新的默认值（如 USTC 源或新增服务），
   需要手工配置。
5. **不要混用实验驱动产物**：公开主固件使用 mt76 开源驱动栈；私有实验分支
   `mwrt-6.12.118` 的 Linux 6.12.118 / MTK 全套驱动实验缓存与公开固件的
   内核 ABI 不同，相关 `.apk` 与实验固件均不在公开仓库分发，受原厂许可约束，
   请勿混用或公开传播。

## 3. 许可边界

本仓库自身以 MIT 发布（见 [`LICENSE`](../LICENSE)）；`packages/` 下各组件的
许可证以各自目录为准。MTK 私有驱动、原厂固件及实验分支构建缓存中的相关
二进制受 MediaTek/原厂许可限制，仅限持授权者本地研究/构建使用，不随本
公开仓库提供。
