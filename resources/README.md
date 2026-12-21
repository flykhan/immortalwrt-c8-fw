# NRadio C8 固件资源与参考

本目录汇总 NRadio C8（WT9104 / C8-688 / UI 型号 C8-668GL）公开固件的下载、
能力说明与构建参考。公开仓库为
[`flykhan/immortalwrt-c8-fw`](https://github.com/flykhan/immortalwrt-c8-fw)；
私有实验分支的构建缓存仅做登记，不随仓库分发。

## 1. 固件下载（Releases）

- **Releases 页面**：<https://github.com/flykhan/immortalwrt-c8-fw/releases>
- 固件由 GitHub Actions 的 **OpenWrt Builder** 工作流
  ([`.github/workflows/openwrt-builder.yml`](../.github/workflows/openwrt-builder.yml))
  手动触发构建并发布，通常保留最近 3 个 Release。
- 整机刷机使用
  `openwrt-mediatek-filogic-nradio_c8-668gl-squashfs-sysupgrade.bin`；
  同页还有 `.manifest`、`sha256sums`、`config.buildinfo`、`feeds.buildinfo`、
  `version.buildinfo` 与 `initramfs-kernel.bin` 等产物。下载后请先对照 Release
  说明或 `sha256sums` 校验。
- 截至 2026-12-21，最新公开 Release 为 **`2026.12.21-1919`**（构建于 `790a94f`）。
  它已包含 OpenClash + TUN/TPROXY、USTC 默认 APK 源与 lan4 极性修复；
  当前 `main` HEAD（`1a8cb80`）新增的 `luci-app-nradio-slot`、WireGuard、
  `mmc-utils` / `smartmontools`、`collectd-mod-*`、`vnstat2` 等选定插件
  **尚未进入该 Release**，需要重新触发 CI 构建才会打包。
- 固件不包含个人 OpenClash 配置、订阅节点、面板密码或 Wi-Fi/root 密码；
  OpenClash 默认 `enable=0`，刷机后按
  [`docs/operations.md`](../docs/operations.md) 手工恢复。

## 2. 文档导航

| 文档 | 内容 |
|---|---|
| [根 README](../README.md) | 设备基线、固件组成、对上游的改动、软件包与构建入口 |
| [固件能力与刷机注意](firmware-notes.md) | 当前配置已内置的能力、A/B 槽切换、MT5700 限制与刷机/回滚要点 |
| [`docs/operations.md`](../docs/operations.md) | 风扇/LED、overlay 持久化、刷机回滚、lan4 验证、APK 源、OpenClash、模组自查 |
| [`docs/refs/`](../docs/refs/) | 实机硬件基线、GPIO/分区/模组勘探记录 |
| [`docs/RFC-*.md`](../docs/) | 原生固件、LED/风扇打包、网关服务（mDNS/NTP/DAWN）设计依据 |
| [`resources/build-cache/README.md`](build-cache/README.md) | 实验分支构建缓存的内容清单、校验和、保存位置与恢复方法 |
| [`resources/build-cache/SHA256SUMS`](build-cache/SHA256SUMS) | 两份构建缓存归档的 SHA-256 校验清单 |

## 3. 固件配置说明（概要）

公开主固件基于 **ImmortalWrt `v25.12.2`**，机型
`nradio,c8-668gl`（`mediatek/filogic`），使用开源 **mt76** 无线驱动。
当前 `main` HEAD 的 `.config` 主要包含：

- **OpenClash + UDP TPROXY**：`luci-app-openclash`、Mihomo Meta `v1.19.35`
  （`/etc/openclash/core/clash_meta`，SHA-256 固定）、`kmod-tun`、
  `kmod-nft-tproxy`、`kmod-nf-tproxy`、`kmod-inet-diag`、`kmod-nft-socket`、
  `ruby`/`ruby-yaml` 等；默认配置 `enable=0`、`enable_udp_proxy=1`，
  个人订阅与配置不入库。
- **默认 APK 源**：中科大 USTC 镜像（ImmortalWrt 25.12.2），
  `zz-official.list` 作为官方 fallback；未启用缺少 `packages.adb` 的 video feed。
- **lan4 修复**：`patches/kernel-6.12/` 内的 MT7531 SGMII 极性补丁
  （已适配 v25.12.2 / Linux 6.12.103）。
- **A/B 槽切换**：本地包 `luci-app-nradio-slot` 在 LuCI
  “系统 → 官方系统 (NRadioOS)” 中查看当前槽位并切换到 A 槽原厂系统。
- **本地包**：`fanctl`（风扇温控）、`ledctl`（夜间熄灯）、
  `luci-app-wtmodem`（模组面板）、`luci-app-cellscan`（邻区扫描）、
  `luci-app-nradio-slot`（A/B 槽切换）。
- **当前 HEAD 新增选定插件**：WireGuard（`kmod-wireguard` /
  `wireguard-tools` / `luci-proto-wireguard`）、`mmc-utils`、
  `smartmontools` + `smartmontools-drivedb`、
  `collectd-mod-thermal`/`df`/`conntrack`、
  `vnstat2`/`vnstati2`/`luci-app-vnstat2`（含中文）。这些项需等待主固件
  下次 CI 构建后才会出现在 Release 产物中。
- **MT5700M 模组**：只有 NCM + 私有串口，**无 QMI/MBIM/ECM**，
  不能走 `uqmi`/`umbim`；默认使用模组侧 IP 直通。

详细说明、已验证硬件与注意事项见 [firmware-notes.md](firmware-notes.md)
和根 README。

## 4. 本地构建

最省事的复现方式是直接查看并手动触发
[`.github/workflows/openwrt-builder.yml`](../.github/workflows/openwrt-builder.yml)，
宿主依赖清单在 [`.github/apt-deps.txt`](../.github/apt-deps.txt)。流程概要：

1. 克隆 `immortalwrt/immortalwrt` 并检出 `v25.12.2`；
2. 将 `packages/` 注册为 `src-link nrlocal` feed，把 `files/`、`.config`
   放入构建树；
3. 应用 `patches/*.patch`（机型 DTS / `bdinfo`），把
   `patches/kernel-6.12/*.patch` 复制到
   `target/linux/mediatek/patches-6.12/`；
4. 用 `scripts/fetch-openclash-core.sh` 下载并校验 Mihomo Meta 核心；
5. `make defconfig` 后运行 `scripts/verify-config.sh .config`，再
   `make -j$(nproc)`；产物在 `bin/targets/mediatek/filogic/`。

本地按需增删软件包可用 `scripts/menuconfig.sh`，刷机与验收见
[`docs/operations.md`](../docs/operations.md) 和 `scripts/c8-acceptance.sh`。

## 5. 构建缓存（实验分支，不入 Git）

Linux 6.12.118 + MTK 全套驱动实验构建的缓存归档保存在本地与网盘，
**不在本仓库内**：

- `c8-build-cache-20261221.tar.zst`（约 2.9 GB）：`dl/`、`staging_dir/`、
  `ccache/`、`bin/`、`repo/`、`config/`、`build-scripts/` 等内容；
- `c8-build-img.tar.zst`（约 1.3 GB）：可选的 Ubuntu 24.04 构建容器镜像。

存放位置：

- 本机：`/home/lsl/Projects/dsh_default_workspace/c8-build-cache-20261221/`
- 坚果云：`服务器备份/硬件备份/NRADIO-C8-668GL-ImmortalWrt-build-cache-20261221/`
- 夸克网盘：`服务器备份-v2/硬件备份/NRADIO-C8-668GL-ImmortalWrt-build-cache-20261221/`

校验和、内容清单与恢复步骤见
[`build-cache/README.md`](build-cache/README.md) 和
[`build-cache/SHA256SUMS`](build-cache/SHA256SUMS)。两份归档合计约 4.2 GB，
超过 GitHub 单文件限制且会严重膨胀 Git 历史；其中还包含按实验内核 ABI
编译的 MTK 私有/受限驱动相关产物，受原厂许可限制，因此只做本地/网盘保存，
不进入公开仓库，也不上传实验固件二进制。

## 6. 实验分支 `mwrt-6.12.118`

`mwrt-6.12.118` 是私有实验分支（按需向维护者获取；不提供公开访问链接），
基于 ImmortalWrt 25.12 + Linux 6.12.118 与 chasey MTK 全套驱动栈，
用于在自己的设备上验证完整厂商驱动方案；它与公开 `main` 的 mt76 主固件
相互独立。实验分支的源码、实验固件及驱动二进制不在本仓库分发。

> **许可提醒**：本公开仓库自身的脚本、配置与文档以 MIT 发布；MTK 私有驱动、
> 固件及其编译/打包产物受 MediaTek 及原厂许可约束，请勿公开分发或混入公开
> 仓库。实验缓存 `bin/packages/*.apk` 是按自定义内核 ABI 编译的，不能与
> ImmortalWrt 官方 25.12.2 的 kmods 混用。构建前请自行确认拥有相应授权。

## 7. 安全与隐私

本仓库不包含个人密码、OpenClash 订阅/节点、面板密码、Wi-Fi/root 密码、
设备 IMEI/ICCID/MAC 转储或私钥；推送前可运行 `scripts/scan-secrets.sh`
做一次扫描。个人配置请只保存在本地或私有备份中。
