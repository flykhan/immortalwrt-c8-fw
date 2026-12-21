#
# luci-app-nradio-slot —— NRadio C8 A/B 双槽切换（官方系统 NRadioOS）
#
# boot_system=1 启动 B 槽（ImmortalWrt），boot_system=0 启动 A 槽（原厂 NRadioOS）。
# 通过 rpcd ucode 插件读写 U-Boot 环境并延迟重启，前端仅调用固定方法，不接受任意命令。
#
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-nradio-slot
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

PKG_LICENSE:=GPL-2.0-only
PKG_MAINTAINER:=NRadio C8 firmware maintainers

LUCI_TITLE:=LuCI 官方系统 (NRadioOS) 双槽切换
LUCI_DESCRIPTION:=NRadio C8 A/B 双槽切换：查看当前启动槽与环境状态，确认后写入 boot_system=0、回读校验、sync 并延迟重启进入 A 槽原厂 NRadioOS。
LUCI_PKGARCH:=all
LUCI_DEPENDS:=+luci-base +uboot-envtools +rpcd-mod-ucode +ucode-mod-fs

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
