# KongDaily 1.5.0 iOS Production 构建准备

2026-12-10（香港时间）。配置及资源预检通过，可交由用户审核后手动创建 iOS Production 候选。本轮没有创建候选包或上传 App Store Connect。签名成品、真机升级及送审隐私门禁仍待核对。

## 分支、版本及编号

| 项目 | 实际核对结果 |
| --- | --- |
| Git 基线 | `develop`，开工时工作区干净。HEAD、本地 `origin/develop` 与 GitHub 只读查询均为 `4628a54268e957ff8e8c9d4d0f9fbe459308b3a5`，分支相差 0/0。交付包含 `app.json` 和本报告。 |
| App 营销版本 | Expo `version` 已改为 **1.5.0**，即签名包待核对的 `CFBundleShortVersionString`。App 源码未发现另一处硬编码的营销版本显示。官网首页的 1.4.0 仍指现有已上架版本，npm 私有包的 `0.1.0` 属包元数据。 |
| Build Number | EAS CLI 27.11.0 只读查询远端 iOS 计数为 **7**。EAS Production 历史最高为 **1.4.0 (7)**，构建 ID `7d4e18d9-0917-4cb9-8a93-121372da7403`。在已登录的 App Store Connect「TestFlight → iOS 构建版本 → 构建版本上传」核实可见最高亦为 **1.4.0 (7)**，未见 8 或 1.5.0 的上传记录。 |
| 下一次构建 | `eas.json` 保留 `appVersionSource: "remote"` 与 iOS Production `autoIncrement: "buildNumber"`。无其他构建先占号时，下一次预计为 **1.5.0 (8)**。未在本地写入 `ios.buildNumber` 或修改远端计数。实际编号以 EAS 构建记录及成品 plist 为准。 |
| 私隱政策 | 保留已发布 **v1.4**，生效及更新日 **2026-12-10**，首次公开日 **2026-11-20**。本次 `--check-live` 已匿名验证繁中香港及英文正文与本地一致。 |

[Expo 远端版本管理](https://docs.expo.dev/build-reference/app-versions/) · [繁中香港私隱政策](https://kongdaily-site.vercel.app/privacy/) · [English Privacy Policy](https://kongdaily-site.vercel.app/en/privacy/)

## 生产配置及资源

| 核对范围 | 结果 |
| --- | --- |
| iOS Production | 保留 `homeypaw/kongdaily`，Bundle ID `com.lennystudio.kongdaily`，EAS Project ID `46b3f4a1-36a6-4a62-aebf-2a65b795e9fd`。仅 iOS、`supportsTablet: false`、Store／Release、非模拟器、非 Development Client、`environment: "production"`，保留既有镜像 `macos-tahoe-26.6-xcode-27.2` 和签名配置。未调取或更换证书及描述文件。 |
| 权限及调试入口 | 保留 ATS 禁止任意加载，繁中及英文用途说明覆盖前台定位寻找设施、站点和距离。源码及锁文件未发现新增追踪、分析 SDK、后台定位、推送或后台轮询入口。现有前台刷新受画面焦点和 App 状态控制。关闭 Expo Router 默认的 `/_sitemap` 路由检视页，已用最终 Expo 插件配置验证真实路由图。现有日志诊断受 `__DEV__` 控制。 |
| 生产接口与环境 | 港鐵巴士 ETA 使用官方 `https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule`，特別交通消息使用运输署 `https://www.td.gov.hk/tc/special_news/trafficnews.xml`。巴士时间表及特殊服务分类从随包 XML／GTFS 派生快照读取。只读 EAS 查询显示 Production 无明文或 Sensitive 环境变量，源码只发现既有 HKKF 停用开关。离线生产 Metro 验证关闭本机 dotenv，未访问实时 ETA 或消息服务。 |
| SQLite 及用户资料 | `schemaVersion = 17`。v15→v16→v17 仍由同一次独占事务执行。本轮核对该路径及迁移文件无改动，复用 REL-A 的跨版本失败回滚、旧收藏、搜索历史、两类已读资料及四个混合首页置顶的验证证据。候选机原位升级仍待验收。 |
| 餐厅资源 | 餐厅独立 `.db` 已追踪且不被忽略。无自订 Metro 配置，Expo 默认支持 `.db`。最终 iOS 生产 Metro 离线导出实际包含 `fehd-restaurants.db`；资源文件为 **17,960,960 字节**，SHA-256 为 `aee587c1284837cfdcb6add07028e7e8305e936590aed2c0a24a6f37e15665c3`，与随包清单相符。只读 SQLite 完整性检查通过，餐厅 **17,259** 条、有效座标 **17,213** 条。资产映射未列出测试夹具。签名 IPA 实际资源与首次离线导入待候选核对。 |

必要验证已通过，包括 Expo 配置及路由图、iOS 离线 Metro 生产匯出及哈希、只读 SQLite 检查、官网 `--check-live`、TypeScript 和 `git diff --check`。仅本地验证 Metro 资源，未执行 EAS Build、iOS 原生构建或完整 CJS。

## 送审前隐私门禁

- 人工核对 App Store Connect 私有 App Privacy 问卷、适用外部服务是否留存 IP 或原始查询及其用途，再决定现有标签是否需要修改。本轮访问 TestFlight 只读上传记录。
- 签名候选需核对实际 `PrivacyInfo.xcprivacy`、Required Reason API 和权限。已安装的 Expo FileSystem 源清单列有 File Timestamp（`0A2A.1`、`3B52.1`）及 Disk Space（`E174.1`、`85F4.1`），历史归档曾缺该资源清单。Maps SDK 源清单列有 Precise Location 及 File Timestamp（`C617.1`）。源码声明不能证明文件已随候选归档交付。 [REL-1.5.0-B](REL-1.5.0-B-PRIVACY-DATA-SOURCES.md)
- 现有 EAS Production 配置默认交付 IPA，未设置额外归档上传路径。候选完成后可下载 IPA 和构建日志，解压 `Payload/*.app`，递归列出 `PrivacyInfo.xcprivacy` 并用 `plutil` 核读 App、Frameworks 及资源 bundle 内的清单；同时核对应用 plist 中的版本、Build、使用权限和实际餐厅资产。IPA 文件核对无法产出 Xcode 综合 Privacy Report。如当前流程只交付 IPA，须另行保留与候选配置对应的原始 `.xcarchive`，从 Xcode Organizer 的 Archives 运行 **Generate Privacy Report**，并与实际候选包核对差异。 [Expo iOS 构建产物](https://docs.expo.dev/build-reference/ios-builds/) · [Apple Xcode Privacy Report](https://developer.apple.com/videos/play/wwdc2023/10060/)

## 用户审核后的手动命令

在 KongDaily 根目录手动提交及同步 `develop`。

```sh
git add -- app.json docs/REL-1.5.0-C-BUILD-PREP.md
git commit -m "chore(release): prepare KongDaily 1.5.0 for iOS production"
git push origin develop
```

构建前重读远端编号，确认没有其他构建或上传占号，再运行 Production 构建命令。

```sh
npx --yes eas-cli@27.11.0 build:version:get --platform ios --profile production --non-interactive
npx --yes eas-cli@27.11.0 build --platform ios --profile production
```

构建命令仅创建候选，送审在完成隐私门禁及真机验收后独立处理。
