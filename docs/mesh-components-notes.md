# 组 Mesh 组件调研结论（2026-12-22，记录待后续“另一条线”使用）

> 本结论对应两条固件线：
> - 当前私有 Mwrt 实验线（`mt_wifi` 7.6.7.3 私有驱动，ImmortalWrt 25.12 / 6.12.118）：本文“当前不适用/不要加包”主要指这条线。
> - 公开 `c8-fw` mt76 / mac80211 线：将来做真正 Mesh/802.11s/DAWN 漫游时走这条线，所需包已基本在 `.config` 中。

## 结论速查

| 场景 | 是否需要额外编译 | 现状 |
|---|---|---|
| 有线回程 + 普通 AP/漫游 | **不需要** | 副机普通 AP、同 LAN/网段、静态 IP、关 DHCP、同 SSID；当前 Mwrt 的 mt_wifi 不支持 DAWN，**不要装 DAWN**（装了也空跑） |
| 无线回程（AP+STA / APCLI） | **不需要** | mt_wifi 支持 AP + APCLI STA（每射频 1 个 STA，现网 `rax0` + `apclix0` 已在用）；副机 STA 接入并桥进 LAN 即可；可选 `relayd`/`luci-proto-relay`（纯用户态，可 `apk add`） |
| 802.11s / DAWN 真漫游 | 当前 Mwrt 线**做不了** | 需切换/重编 **mt76 (mac80211)** 固件线；`mt_wifi` 无 cfg80211/nl80211，`iw dev` 报 `nl80211 not found`，`hostapd`/`wpad` 不管理其接口 |
| 原厂 MTK EasyMesh (MAPD/WAPP) | **当前做不到** | 当前树与 NROS/Mwrt rootfs 均缺 `mapd/mapd_cli`、`wapp/wappd/wappctrl`、`p1905_managerd`、`bs20`、`EasyMesh_openwrt.sh`、`/etc/map/*` 等厂商用户态组件，需原厂额外提供匹配版本；仅驱动编译宏（MAP_R2/R3/WAPP/DOT11K/R/V、WDS、APCLI）不够 |

## 依据（实测/源码）

- 当前 Mwrt/C8 实机：`type='mtwifi'`，`ra0`/`rax0` AP + `apclix0` STA（`wisp`）；`apk list -I` 有 `wpad-openssl`、`hostapd-common`、`umdns`、`iw`，**无** `dawn`、`luci-app-dawn`、`kmod-mac80211`、`kmod-mt7915e`、`kmod-batman-adv`、`relayd`、`mesh11sd`。
- `iw dev` → `nl80211 not found.`；`ubus call hostapd bss_info {"iface":"ra0"}` → `Not found`；`/var/run/hostapd` 只有 `global`。
- 设备 DAT：`MapEnable=0/MapMode=0/MeshId=` 空、`RRMEnable=1`、`FtSupport=0`、`WdsEnable=0`、`WdsList=` 空；`mtwifi-cfg-ucode` 仅暴露 `ieee80211k`；`mtwifi.sh` 仅处理 `mode ap/sta`，`MAX_APCLI_IDX=0`（每个 device 仅 1 个 STA）。
- 构建树 `.config`：`# CONFIG_PACKAGE_kmod-mac80211 is not set`、`# CONFIG_PACKAGE_luci-app-dawn is not set`、`# CONFIG_PACKAGE_dawn is not set`；`wpad-openssl=y`、`umdns=y`、`kmod-mt_wifi=y`，驱动宏 `MTK_MAP_SUPPORT/MAP_R2/R3/WDS/APCLI/DOT11K/R/V=y`。
- `package/mtk/applications` 与全树均无 `mapd/wapp/p1905/easymesh` 组件；NROS `/tmp/nros_p7` 部分脚本调用 `mapd_cli` 但 rootfs 实际不含这些二进制；Mwrt `/tmp/mwrt_p9` 同样无 `dawn/wpad/hostapd/umdns/relayd/mesh11sd`，DAT `MapEnable=0/MapMode=0/WdsEnable=0`。
- 公开 `c8-fw` `.config` 已包含（供将来 mt76 线使用）：`kmod-mac80211`（`MAC80211_MESH=y`）、`kmod-mt7915e`、`wpad-openssl`（full，含 mesh）、`dawn`、`luci-app-dawn`、`umdns`；可选 `mesh11sd`、`batman-adv/batctl`（2 节点非必需）。

## 后续建议

1. 当前 Mwrt 线只做“有线回程 + 普通 AP”或“AP+STA（APCLI）无线回程”，不向 `.config` 加入 DAWN/802.11s/Mesh 包。
2. 若需要真正的 802.11s、DAWN 802.11k/v 漫游或原厂 EasyMesh，另起公开 **mt76/mac80211** 固件线实现（当前 `c8-fw` 已具备大部分依赖）；不要试图在 mt_wifi 私有驱动上叠加这些包。
3. 原厂 EasyMesh 需向厂商索取匹配 `mt_wifi 7.6.7.3 / MAP R3` 的 `mapd/wapp/p1905/bs20` 等用户态组件与配置，目前无法凭空编译。
