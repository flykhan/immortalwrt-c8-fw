# 内核补丁：MT7531 SGMII 极性修复（lan4）

这三个补丁来自 MediaTek 官方 OpenWrt feed（`mediatek/mtk-openwrt-feeds`，25.12
分支，2025-09 的提交），用于修复 MT7531 DSA 驱动向 `pcs-mtk-lynxi` 传
`flags = 0` 导致 SGMII 默认 PN 极性被清除的问题。C8-668GL 的 lan4 走
MT7531 port5（`2500base-x` 接 GPY211C），会出现链路 up 但无流量；MT7531
需要给 PCS 传 `MTK_SGMII_FLAG_PN_SWAP_TX`。

- `742-net-pcs-mtk-lynxi-add-individual-polarity-control.patch`：
  把 `MTK_SGMII_FLAG_PN_SWAP` 拆成 TX/RX 两个 flag，PCS 配置时始终按
  flags 写 `SGMSYS_QPHY_WRAP_CTRL`（未设置 flag 时写 0）。
- `743-net-dsa-mt7530-mdio-add-individual-polarity-control-for-SGMII.patch`：
  `mt7531_create_sgmii()` 创建 port5/port6 的 PCS 时传
  `MTK_SGMII_FLAG_PN_SWAP_TX`。
- `744-net-ethernet-mtk-eth-soc-add-individual-polarity-control-for-SGMII.patch`：
  `mtk_eth_soc` 解析 `mediatek,pnswap` / `pnswap-tx` / `pnswap-rx`，与
  MT7981 DTS 的 `sgmiisys0 { mediatek,pnswap; }` 行为保持一致。

上游原始补丁基于 MediaTek feed 的内核树，直接套 OpenWrt v25.12.2
（Linux 6.12.103）会有上下文偏移；这里已按 v25.12.2 的
`pcs-mtk-lynxi` 补丁栈（`602-02`、`739-03`、`750`、`740`、`741`）适配并
验证可无冲突应用。CI 的 `Install extra kernel patches (lan4 / MT7531 polarity)`
步骤会把本目录下的补丁复制到
`openwrt/target/linux/mediatek/patches-6.12/`，由 OpenWrt 内核构建时应用。

如果 lan4 验证失败，可先移除 workflow 中该复制步骤（或删除本目录补丁）重建，
回退到上游默认行为。
