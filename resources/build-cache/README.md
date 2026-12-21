# NRadio C8 实验固件构建缓存（2026-12-21）

本目录登记 NRadio C8-668GL（WT9104 / C8-688）**Mwrt 全套驱动实验固件**
（私有实验分支 `mwrt-6.12.118`：ImmortalWrt 25.12 + Linux 6.12.118 +
MTK/chasey 驱动栈）的本地构建缓存说明。归档文件体积很大且含受限驱动相关
产物，**只保存在本地与网盘，不提交到公开仓库**。

## 1. 基本信息

| 项 | 值 |
|---|---|
| 设备 | NRadio C8（WT9104 / C8-688），`nradio,c8-668gl` |
| 源码基线 | 私有实验分支 `mwrt-6.12.118` @ `ef87ed7`（基于 `chasey-dev/immortalwrt-mt798x-rebase` @ `6b6cb49719cc3ec228ee373fe767ddf48c525a70`） |
| 版本 | ImmortalWrt 25.12 + Linux `6.12.118`（完整 MTK 补丁栈、`mt_wifi 7.6.7.3` / `warp` / `conninfra` / `MTK HNAT` 等） |
| 构建方式 | GS65 本地 rootless `podman` + Ubuntu 24.04 容器，`make -j12` |
| 实验固件 Release | `mwrt-6.12.118-20261221-2301`（实验产物，不在本公开仓库分发） |
| sysupgrade SHA-256 | `52ead0e830883a979e79eeeda9c1adcddafdb727583c349df7d9b7b1c9461bfd`（另见对应 Release 内的 `sha256sums`） |

## 2. 归档文件与校验

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `c8-build-cache-20261221.tar.zst` | 3,104,403,839 字节（约 2.9 GB） | `0b7aed4f2184fd032974f70a87b4b33b71e4a6c21b87c4b30d3f685fa5102f15` |
| `c8-build-img.tar.zst` | 1,341,827,545 字节（约 1.3 GB） | `bc59dfd55449c45695e11267b69c6eace96c4e570a45f384348ab2b6d4ff0385` |

同一份校验清单也存放在 [`SHA256SUMS`](SHA256SUMS)。2026-12-21 已在本地用
`sha256sum -c SHA256SUMS` 核对两份归档均一致。

```bash
sha256sum -c SHA256SUMS

# 只测试压缩包完整性
zstd -t c8-build-cache-20261221.tar.zst

# 解压
tar --zstd -xf c8-build-cache-20261221.tar.zst
```

## 3. 压缩包内容

主压缩包解压后得到 `c8-build-cache-20261221/`：

| 路径 | 原始大小（约） | 内容 |
|---|---:|---|
| `dl/` | 1.7 GB | OpenWrt/feeds/内核源码下载缓存，可离线重新编译 |
| `staging_dir/` | 2.1 GB | 已编译的 host 工具、aarch64 工具链、target staging |
| `ccache/` | 2.4 GB | 本次编译产生的 ccache 对象缓存 |
| `bin/` | 142 MB | 固件产物 + 本次内核 ABI 对应的 `packages/*.apk` |
| `repo/` | 约 21 MB | 实验分支源码快照（脚本/补丁/本地包/文档） |
| `config/` | 很小 | 实际构建的 `.config`、`feeds.conf`、`config.buildinfo` 等 |
| `build-scripts/` | 很小 | GS65 上使用的 `apt-install.sh`、`stage1.sh`、`stage2.sh`、`resume-build.sh` |
| `README.md` | — | 缓存原始说明 |

`c8-build-img.tar.zst` 是装好构建依赖的 Ubuntu 24.04 容器镜像（可选），
可用 `podman load < c8-build-img.tar.zst` 导入。

**未包含**：`openwrt/build_dir/`（约 22 GB 的中间编译对象）和容器 rootfs
其余临时文件；它们仍保留在 GS65 的本地构建树，可按需另行同步。

## 4. 保存位置

- 本机：`/home/lsl/Projects/dsh_default_workspace/c8-build-cache-20261221/`
- 坚果云：`服务器备份/硬件备份/NRADIO-C8-668GL-ImmortalWrt-build-cache-20261221/`
- 夸克网盘：`服务器备份-v2/硬件备份/NRADIO-C8-668GL-ImmortalWrt-build-cache-20261221/`

## 5. 恢复/重建概要

1. 准备 Ubuntu 24.04 环境并安装依赖（参考 `build-scripts/apt-install.sh`
   与实验分支的 GitHub Actions 打包脚本），或导入 `c8-build-img.tar.zst`
   构建容器并把工作目录挂载到 `/build`。
2. 取源码基线：
   ```bash
   git clone https://github.com/chasey-dev/immortalwrt-mt798x-rebase.git openwrt
   git -C openwrt fetch --depth 1 origin 6b6cb49719cc3ec228ee373fe767ddf48c525a70
   git -C openwrt checkout FETCH_HEAD
   ```
   将 `repo/` 放到 `/build/repo`，按实验分支 workflow 应用
   `repo/patches/*.patch`（C8 DTS 等）并接入 `repo/files`、`repo/.config`、
   `repo/packages` 及 OpenClash 核心。
3. 将解压出的 `dl/`、`staging_dir/` 复制到 `openwrt/`，`ccache/` 按需复制到
   `~/.ccache` 或挂载。容器内以 root 构建时设置
   `FORCE_UNSAFE_CONFIGURE=1`；rootless podman 下若遇到高 UID 属主问题，
   可在本地 `rules.mk` 的 `TAR_OPTIONS` 使用 `-xf - --no-same-owner`
   （仅影响本地容器，不改上游源码）。
4. 清理 `tmp/` 包元数据后配置并编译：
   ```bash
   cd /build/openwrt
   rm -f tmp/.packageinfo tmp/.config-package.in tmp/.targetinfo \
         tmp/.config-target.in tmp/.packagedirs tmp/.targetdirs
   make defconfig
   /build/repo/scripts/verify-config.sh .config
   make -j$(nproc)
   ```
   产物在 `bin/targets/mediatek/filogic/`。

> 缓存中的 `repo/`、`config/.config` 与构建快照对应；`build-scripts/` 是
> GS65 早期本地流程，若与实验分支当前 workflow 不一致，以后者为准。

## 6. 不入库原因与许可提醒

- 两份归档合计约 **4.2 GB**，超过 GitHub 单文件 100 MB 限制，且会把 Git
  历史撑大，不适合放进 `immortalwrt-c8-fw`。
- `staging_dir/`、`ccache/`、`bin/` 等包含 **MTK 私有/受限驱动**的编译产物
  与实验固件相关二进制；这些材料受 MediaTek 及原厂许可约束，仅用于本地构建
  复现，**不得上传公开仓库或公开分发**。
- 缓存的 `bin/packages/*.apk` 按本次自定义内核 ABI 编译，只能用于同类实验
  内核的离线补装，**不能**与官方 ImmortalWrt 25.12.2 kmods 混用。
- 缓存生成时已去除个人 OpenClash 订阅、Wi-Fi/root 密码等敏感配置；如发现
  任何疑似个人信息，请勿公开分享。
