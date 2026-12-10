# KongDaily 1.5.0 Build 8 签名候选包检查

2026-12-10（香港时间）。**版本、餐厅离线资源、Expo FileSystem 私隱清单及签名核验通过。Build 8 可保留作验收，但其 Maps SDK 专属 Required Reason API 清单有实证缺口，应修复打包并以 Build 9 送审。原始归档 Privacy Report、标签问卷与外部接收方留存仍待核对。**

## EAS 来源与候选包身份

| 检查项 | 实际证据 |
| --- | --- |
| EAS | `@homeypaw/kongdaily` · Build ID `1cfe93f8-64a5-4da1-a2be-70ec5e79960e` · iOS `production / STORE / FINISHED`；完成时间 `2026-12-10 19:13:42.682 HKT`。只读 EAS 构建列表与详情相符。 [EAS Build 8](https://expo.dev/accounts/homeypaw/projects/kongdaily/builds/1cfe93f8-64a5-4da1-a2be-70ec5e79960e) |
| Git 完整 SHA | `304ac43224fdd2ccad5b979f9e67d9eef4a5a65c`，匹配 EAS 记录及本地提交。 |
| IPA | **30,698,030 字节**，SHA-256 `8fad9df950286d2a69d47e9a7e18375d613c5e10d0e85b9e3e85a49effee4b68`。ZIP CRC 全部通过，检查前后 SHA-256 一致。 |
| 主包 `Info.plist` | `CFBundleShortVersionString = 1.5.0`，`CFBundleVersion = 8`，`CFBundleIdentifier = com.lennystudio.kongdaily`，`UIDeviceFamily = [1]`（iPhone 家族）。arm64、最低 iOS 16.4、`DTSDKName = iphoneos27.2`。 |
| 签名证据 | Team ID `8SSF5V63H9`，App 标识相符，`get-task-allow = false`、`beta-reports-active = true`。初次受限环境的 `CSSMERR_TP_NOT_TRUSTED` 已定位。同一份 IPA 在普通主机权限下通过 `codesign --verify --deep --strict`。证书、资源和 entitlements 的详细结果见补充核实。 |

## 餐厅离线数据库

- 包内只发现一份数据库，位于 `Payload/KongDaily.app/assets/assets/data/fehd-restaurants.db`，大小 **17,960,960 字节**。
- SHA-256 为 `aee587c1284837cfdcb6add07028e7e8305e936590aed2c0a24a6f37e15665c3`，与仓库随包快照清单及 App `CodeResources` 记录相符。
- 临时副本以只读 SQLite 打开，`PRAGMA integrity_check` 为 `ok`，`foreign_key_check` 无异常。目录 **17,259** 条，空间索引 **17,213** 条，差额 **46** 条；FTS5 查询可执行。设备上的首次离线导入和 v15→v17 原位升级仍待真机验收。

## 实际随包的 11 份私隱清单

以下目录相对于 `Payload/KongDaily.app/`，每行均实际包含 `PrivacyInfo.xcprivacy`。所有 11 份清单的 `NSPrivacyCollectedDataTypes` 为空、`NSPrivacyTracking` 为 `false`，且无非空追踪域名声明。该结果记录随包声明，外部服务是否留存用户资料仍须另行核实。

| 目录 | Required Reason API |
| --- | --- |
| App 根目录 | UserDefaults `CA92.1`、File Timestamp `C617.1`、System Boot Time `35F9.1` |
| `ExpoConstants_privacy.bundle` | UserDefaults `CA92.1` |
| `ExpoLocalization_privacy.bundle` | UserDefaults `CA92.1` |
| `React-cxxreact_privacy.bundle` | File Timestamp `C617.1` |
| `React-timing_privacy.bundle` | System Boot Time `35F9.1` |
| `Frameworks/React.framework` | UserDefaults `CA92.1`、File Timestamp `C617.1`、System Boot Time `35F9.1` |
| `Frameworks/ReactNativeDependencies.framework/ReactNativeDependencies_SocketRocket.bundle` | 理由数组为空 |
| `Frameworks/ReactNativeDependencies.framework/ReactNativeDependencies_boost.bundle` | File Timestamp `C617.1`、System Boot Time `35F9.1` |
| `Frameworks/ReactNativeDependencies.framework/ReactNativeDependencies_folly.bundle` | File Timestamp `C617.1` |
| `Frameworks/ReactNativeDependencies.framework/ReactNativeDependencies_glog.bundle` | File Timestamp `C617.1` |
| `Frameworks/ExpoFileSystem.framework/expo-file-system_ExpoFileSystem.bundle` | File Timestamp `0A2A.1`／`3B52.1`、Disk Space `E174.1`／`85F4.1` |

- **Expo FileSystem 58.0.16 · 随包证据通过。** Framework 内资源 bundle 的清单与锁定 SDK 的源清单内容及 SHA-256 完全一致。App 根目录下另有 `ExpoFileSystem_privacy.bundle`，仅含 `Info.plist`；同一构建日志及 IPA 均证实实际清单位于 framework 内。历史候选缺失 FileSystem 清单的问题在此 IPA 未复现。
- **react-native-maps 1.29.11 · 清单差异待核。** 同次 Xcode 日志确认 AirMaps 源文件已编译，主执行文件链接 Apple MapKit 并引用 `MKMapView`。IPA 中未发现 Maps 独立清单、Google Maps SDK 或 Google Maps 清单。Maps 源清单声明 `PreciseLocation` 用于 `App Functionality`、未关联、非追踪，并列 File Timestamp `C617.1`。该 SDK 的默认 Maps subspec 未将这份清单登记为资源，Google subspec 另有自己的 bundle 声明。IPA 根清单虽列有相同时间戳理由，包内无 Maps 源清单的精确位置声明。该差异需结合实际 MapKit 接收者、SDK 上游声明和 Apple 规定评估，不能从源清单缺失推断定位未被处理，也未取得 Apple 对本候选的合规判定。 [Apple SDK 清单要求](https://developer.apple.com/support/third-party-SDK-requirements/) · [Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)

## 未通过的发布门禁

1. **同次归档及 Xcode Privacy Report。** EAS 的 `applicationArchiveUrl` 与 `buildUrl` 指向同一 IPA，另提供同次 Xcode 构建日志，无额外归档附件。日志确认云端生成过 `.xcarchive` 并报告 `ARCHIVE SUCCEEDED`，本机归档目录也未取得同次归档。未能生成 Build 8 的 Xcode Privacy Report。取得同次原始归档后可在 Xcode Organizer 运行 Generate Privacy Report。 [EAS iOS 归档及产物](https://docs.expo.dev/build-reference/ios-builds/) · [Apple Privacy Report](https://developer.apple.com/videos/play/wwdc2023/10060/)
2. **Maps 清单。** Build 8 静态链接了含受限文件时间戳读取的 Maps 代码，SDK 专属清单未随包。按 Apple 的 SDK 声明规则修复后，需要新签名包才能关闭门禁。签名信任问题已在补充核实中关闭。
3. **问卷、适用接收方留存和真机。** 私有 App Store Connect 问卷、适用外部接收方的访问及留存、候选包实际安装、旧资料原位升级和餐厅首次离线使用仍待核对。

IPA、提取内容和日志均保存在临时目录，工作区仅新增本报告。

## 补充核实 · 2026-12-10（香港时间）

### Maps SDK 与 Build 9 决策

- **确切范围及漏包原因。** `react-native-maps@1.29.11` 的 `Maps`／AirMaps 子规格使用 Apple MapKit。同次 Xcode 日志记录 `libreact-native-maps.a` 及 `AIRMapUrlTileCachedOverlay` 编译，IPA 主执行文件仍有该 Obj-C 类及 `doesFileNeedRefresh:fromFilePath:withMaxAge:` 方法。该原生方法通过 `attributesOfItemAtPath:error:` 读取瓦片快取文件的 `NSFileModificationDate`。KongDaily 页面未启用自定义瓦片覆盖层。原始 `ios/PrivacyInfo.xcprivacy` SHA-256 为 `05d0f3e830f40883cc0c8a8de19656c2c2be6c760043705096518dc86109be32`。锁定 podspec 的 `Maps` 子规格没有把此文件登记为资源。Google 子规格另有资源 bundle，且未进入候选。React Native 聚合器只从已登记的 Pod 资源 bundle 读取 Required Reason API，因此未读取这份 Maps 清单。 [原版 SDK](https://github.com/react-native-maps/react-native-maps/tree/v1.29.11)
- **Apple 规则及覆盖。** `react-native-maps` 未被列入 Apple 指定常用 SDK 清单，也未发现本候选的 AirMaps 子规格重新封装该清单内的 SDK。指定清单的独立规则与通用 Required Reason API 规则分别适用。App 根清单及 React 自身清单都含 `C617.1`，在主执行文件层有相同类别及理由，但 Apple 明确要求 SDK 为自身的受限 API 提供声明，不能借用宿主或其他 SDK 的清单。读取 App 容器内瓦片快取时间戳与 `C617.1` 的说明相符，随包 SDK 代码及缺少 SDK 清单均已证实。功能未启用可说明运行范围，无法补齐缺失声明。 [Apple 第三方 SDK 清单](https://developer.apple.com/support/third-party-SDK-requirements/) · [Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) · [批准理由](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons)
- **Precise Location 单独判定。** SDK 源清单声明精确位置用于 App 功能、未关联、非追踪。KongDaily 的 Expo Location 前台定位在本地计算，设施地图关闭 `showsUserLocation` 并把参考坐标作为本机 Marker 或相机位置交给 MapKit。主包链接 MapKit，未发现 Google Maps SDK、独立 Maps 上报端点或把 GPS 发送给业务接口的路径。Apple 地图服务可按自身政策处理位置及连线资料，Apple 自行收集的资料有标签例外。未有上游证据说明该 SDK 声明在纯 AirMaps 集成下涵盖哪个接收方、是否可留存及由谁访问。补打包时应确认 SDK 声明的适用范围。App Store 标签须按实际路径核对。 [Apple 地图私隱说明](https://www.apple.com/legal/privacy/data/en/apple-maps/) · [Apple 隐私标签与 MapKit](https://developer.apple.com/app-store/app-privacy-details/#additional-guidance)
- **发布决定。** 当前证据足以确认源声明漏包，且相关代码留在签名候选。Build 8 可以保留作真机验收。按已公布规则，应在送审前补齐适用的 Maps SDK 清单并重建 **Build 9**，然后在新 IPA 验证资源和声明。若 Apple 明确确认这个构建的现有静态打包符合要求，可重新评估是否沿用 Build 8。当前未取得该确认，也没有 Apple 对此构建的处理结果。

### 签名、归档与 Xcode Privacy Report

- **代码签名通过。** 叶证书为团队 `8SSF5V63H9` 的 iPhone Distribution，有效期 `2026-08-28 03:17:24 UTC` 至 `2027-08-28 03:17:23 UTC`。签发链为 Apple Worldwide Developer Relations Certification Authority **G3**（2020-02-19 至 2030-02-20 UTC）及 Apple Root CA（至 2035-02-09 UTC）。嵌入根指纹与 Apple 公布值一致。macOS `security verify-cert -p codeSign -L` 对嵌入链在构建时间和本次核对时间均通过。 [Apple 根证书指纹](https://support.apple.com/en-ie/105116)
- **完整性及 entitlements。** 独立比对 App 和八个嵌套 frameworks 的 **9 份 CMS、5,600 个代码页哈希、248 项资源摘要**，均匹配，同一签名叶证书列在发行描述文件内。App 签名带 XML 及 DER entitlements；应用与团队标识、`get-task-allow=false`、`beta-reports-active=true` 与描述文件一致，无推送 entitlement，描述文件无装置名单。受限环境中 Apple 自带的 `/usr/bin/printf` 与 TextEdit 同报 `CSSMERR_TP_NOT_TRUSTED`，且该环境无法读用户／管理员信任设定。以普通主机权限对同一解包 App 重跑 `codesign --verify --deep --strict`，候选与 Apple 系统对照均通过。未修改 Keychain 或信任设定。签名证据不要求重建。
- **原始归档仍不可取得。** 再次查询 EAS Build ID `1cfe93f8-64a5-4da1-a2be-70ec5e79960e`，只提供 IPA 和该次 Xcode 日志，`applicationArchiveUrl` 与 IPA 下载相同，无 `buildArtifactsUrl`。日志证实云端执行了 `xcodebuild ... -archivePath` 并归档成功。仍未取得该次 `.xcarchive` 或生成 Xcode Privacy Report。IPA 清单清点、Xcode 日志和代码签名结果可作为替代核验记录。若取得原始归档，仍应由 Xcode Organizer 生成报告。 [Expo iOS 产物](https://docs.expo.dev/build-reference/ios-builds/) · [Apple Privacy Report](https://developer.apple.com/videos/play/wwdc2023/10060/)

### 隐私申报 · 外部接收方核实结果

复用 REL-B 的实际字段及传输路径。公开资料补充如下，未向服务方发送查询或联系邮件。

| 接收方 | 已有证据及仍待确认 |
| --- | --- |
| 地政总署 GeoInfo Map | 官方 API 文件确认 `q` 接收地址、建筑物或地名。App 的地标请求不附带 GPS。接口文件未交代原文、IP／UA、网关或备份可读期限。需由地政总署确认是否在请求后可读、实际用途及能否关联。若属于适用接收方且原文留存，评估 **Search History／App Functionality**；是否涉及可识别住址、分析用途或身份关联按实证核对。 [地政总署 API 与联络方式](https://portal.csdi.gov.hk/csdi-webpage/apidoc/LocationSearchAPI) |
| 港鐵巴士、DATA.GOV.HK 网关 | 已核对请求为公开路线编号及语言，接收端可取得网络连接元数据。DATA.GOV.HK 网站政策提到访问统计及系统故障诊断，未说明 `rt.data.gov.hk` API 日志字段、可读期限、实际可访问方或用途。港铁的一般声明和 MTR Mobile 帐户留存条款也未确认开放 ETA 的日志。需由港铁及网关确认。 [官方 ETA 数据集](https://data.gov.hk/tc-data/dataset/mtr-mtr_bus-mtr-bus-eta-data) · [平台政策](https://data.gov.hk/en/privacy-policy) · [港铁私隱政策](https://www.mtr.com.hk/en/customer/main/cust_privacy.html) |
| 運輸署交通消息、香港天文台及既有交通营办商 | 交通消息为公开 XML，天气及既有交通以服务类别、语言或公开交通识别参数查询。运输署及天文台公布一般用途与保留原则，未为这些具体接口说明 IP／请求日志期限。分别确认适用接收方、各端点可读时间、用途及是否关联。 [运输署私隱政策](https://www.td.gov.hk/en/privacy_policy/index.html) · [香港天文台私隱政策](https://www.hko.gov.hk/en/privacy/policy.htm) |
| Apple、用户主动外部导航及营运者 | MapKit 的 Apple 独立处理、主动把公共目的地交给外部地图，以及主动支援电邮，各按其实际接收者核对。支援电邮的 12 个月规则来自已发布政策。用户仍需确认实际取得或使用 Apple 诊断和 TestFlight 反馈的范围，并核对支援联系的可选披露条件。离线餐厅、SQLite 收藏及提醒已读没有新增外传字段。 [REL-B 数据流](REL-1.5.0-B-PRIVACY-DATA-SOURCES.md) |

Apple 的标签判定取决于开发者或适用合作方在即时请求完成后是否仍可读取资料。IP 留存须按用途判断适用类型，路线上下文也须与位置推断分开评估。现有证据未确认新增开发者收集或追踪，也不足以保证公开「不收集資料」标签可继续沿用。须完成接收方确认及用户对 App Store Connect 私有问卷的核对。 [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/)

## REL-1.5.0-D2 · Maps SDK 清单修复及 Build 9 准备

2026-12-10（香港时间）。用户确认 Build 8 真机验收及签名完整性检查均已通过。Build 9 的打包修复已准备好，尚未创建构建。

- **根因及修复。** `react-native-maps@1.29.11` 的默认 AirMaps `Maps` 子规格包含原始清单，但未将文件登记为 CocoaPods 资源。仓库的 npm `postinstall` 会运行 [Maps 打包补丁](../scripts/patch-maps-privacy.cjs)，先检查 SDK 版本与原始清单 SHA-256，再只给 `Maps` 子规格登记 `ReactNativeMapsPrivacy.bundle`。重复执行时保留相同结果。EAS 先安装 npm 依赖，再执行 Expo prebuild 及 CocoaPods，干净环境也会应用相同补丁。 [EAS iOS 构建顺序](https://docs.expo.dev/build-reference/ios-builds/)
- **声明保持原样。** 补丁只修改 Podspec 资源注册，继续使用 SDK 原始 `PrivacyInfo.xcprivacy`。`plutil -lint` 及逐字段核对通过，保留 File Timestamp `C617.1`、`PreciseLocation` 用于 `AppFunctionality`、未关联身份、非追踪及空追踪域名。原始文件 SHA-256 仍为 `05d0f3e830f40883cc0c8a8de19656c2c2be6c760043705096518dc86109be32`。App 根清单未被补丁覆盖，Expo FileSystem 源清单 SHA-256 未变。 [Apple 文件时间戳理由](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons)
- **同次归档保留。** iOS Production 通过 Fastlane 的 `GYM_ARCHIVE_PATH` 将原始归档写到 `ios/build/KongDaily.xcarchive`，EAS `buildArtifactPaths` 将整份归档列为额外产物。既有 Gymfile 生成、发行签名设置和默认 IPA 选取保持原样。已用 EAS CLI 的配置解析器及相同目录匹配方式验证归档和 IPA 的路径各自独立。实际云端归档及额外产物上传待 Build 9 确认。 [Fastlane archive_path](https://docs.fastlane.tools/actions/gym/) · [EAS 产物配置](https://docs.expo.dev/eas/json/)

| 构建前检查 | 结论 |
| --- | --- |
| 全新 SDK 副本与重复执行 | 在临时目录成功应用 npm 生命周期脚本两次，第二次 Podspec 哈希不变。模拟原清单变更时脚本在写 Podspec 前明确终止。 |
| Expo 原生生成与 CocoaPods | 临时目录 Expo iOS prebuild 通过。隔离 CocoaPods 项目生成 `react-native-maps-ReactNativeMapsPrivacy` 资源目标和 App 资源复制项。单独构建这个 Release **资源目标**，实际生成 `ReactNativeMapsPrivacy.bundle/PrivacyInfo.xcprivacy`，解析字段与原始 SDK 文件一致。 |
| 版本、资料、隐私政策及静态检查 | App **1.5.0**、SQLite **v17**、已发布私隱政策 **v1.4（2026-12-10）**，依赖锁、业务源码、快照均未改动。TypeScript 及 `git diff --check` 通过。EAS 远端计数为 **8**，无其他构建先占号时下一次自动递增为 **9**。 |

**Build 9 验收门禁。** 下载同次签名 IPA，必须核实 `ReactNativeMapsPrivacy.bundle/PrivacyInfo.xcprivacy` 实际随包并保留原始声明，同时检查原有 App 与 Expo FileSystem 清单。确认 EAS 额外产物含该次 `.xcarchive` 后，从 Xcode Organizer 生成 Privacy Report。私有问卷及适用接收方留存仍是独立门禁。配置、资源目标和隔离 CocoaPods 验证只证明构建前准备。

用户审核后手动执行：

```sh
git add -- package.json eas.json scripts/patch-maps-privacy.cjs docs/REL-1.5.0-D1-IPA-INSPECTION.md
git commit -m "fix(ios): bundle the Maps SDK privacy manifest"
git push origin develop
npx --yes eas-cli@27.11.0 build:version:get --platform ios --profile production --non-interactive
npx --yes eas-cli@27.11.0 build --platform ios --profile production
```

## REL-1.5.0-D3 · Build 9 最终候选包检查

2026-12-10（香港时间）。**Build 9 的版本配置、Maps 清单打包、完整签名、餐厅快照及同次归档 Privacy Report 均已核实。没有发现需要重建的候选包问题。App Store 隐私申报仍待核对。** 上文 Build 8 的打包与归档限制属于历史记录。

### 候选身份、签名与餐厅快照

| 检查项 | 实际证据 |
| --- | --- |
| EAS | `@homeypaw/kongdaily`，Build ID `39587690-8f67-4b61-ad14-6dda14526961`，iOS `production / STORE / FINISHED`，完成于 `2026-12-10 20:02:35.198 HKT`。[EAS Build 9](https://expo.dev/accounts/homeypaw/projects/kongdaily/builds/39587690-8f67-4b61-ad14-6dda14526961) |
| Git | `c6c069e8b55e5c3b5bb339b9fcac6fb17ffb6be7`，与 EAS 及本地 `develop` HEAD 一致。与 Build 8 的 `304ac43224fdd2ccad5b979f9e67d9eef4a5a65c` 比较，只有 `eas.json` 的归档产物配置、`package.json` 的 `postinstall`、Maps 资源补丁和本报告有变化。业务功能、数据库迁移及餐厅数据无变化。 |
| IPA | **30,699,473 字节**，SHA-256 `205ddc5042990ffb8d217290b0d734c340a2a428e049ffe952e731eb2e929160`，ZIP 完整性通过。实际 `Info.plist` 为 `1.5.0 (9)`、`com.lennystudio.kongdaily`、`UIDeviceFamily = [1]`（iPhone Only）。 |
| 签名与资源 | 解包后的 App 在主机环境通过 `codesign --verify --deep --strict --verbose=2`，返回 0，资源及嵌套签名有效，满足 designated requirement。Team `8SSF5V63H9`，链为 Apple Distribution、Apple Worldwide Developer Relations Certification Authority、Apple Root CA。 |
| 餐厅 SQLite | `Payload/KongDaily.app/assets/assets/data/fehd-restaurants.db`，**17,960,960 字节**，SHA-256 `aee587c1284837cfdcb6add07028e7e8305e936590aed2c0a24a6f37e15665c3`，与 Build 8 逐字节相同。只读 `integrity_check` 为 `ok`，`foreign_key_check` 无异常，目录 **17,259** 条，空间索引 **17,213** 条。 |

### 随包清单及 Xcode Privacy Report

- **12 份清单。** IPA 与 EAS 同次归档的 12 份 `PrivacyInfo.xcprivacy` 按相对路径及字节完全一致。Build 8 清点的 11 份清单均在原路径且逐字节不变，包括 App 根清单、Expo FileSystem framework 资源清单及其他 9 份清单。唯一新增为 `ReactNativeMapsPrivacy.bundle/PrivacyInfo.xcprivacy`。
- **Maps SDK。** 随包清单与锁定的 `react-native-maps@1.29.11` 原始文件逐字节及逐项一致。SHA-256 `05d0f3e830f40883cc0c8a8de19656c2c2be6c760043705096518dc86109be32`。该清单声明 `Precise Location` 用于 `App Functionality`、不关联用户、非追踪，无追踪域名。Required Reason API 为 File Timestamp `C617.1`。
- **同次原始归档已取得。** 从同一 EAS Build ID 的额外产物下载并解出 `KongDaily.xcarchive`，附 dSYMs。归档元数据与 IPA 的版本、Bundle ID 和团队相符，创建于 `2026-12-10 20:02:17 HKT`。下载的归档产物 SHA-256 `21007365c4d2ee63ac32120f2b24af55cbfa9297bf77c7f1766f827df6d0b2e8`。
- **已生成原生报告。** 在 Xcode 26.6 Organizer 选中 `1.5.0 (9)` 的同次归档，使用 Generate Privacy Report 导出一页 PDF。报告仅列 `Precise Location`，来源为 `KongDaily.app/ReactNativeMapsPrivacy.bundle/PrivacyInfo.xcprivacy`，用途 `App Functionality`，Tracking `NO`、Linked `NO`。PDF SHA-256 `ee1fb0627c4872910f59c6b25d52a912accb309a3dab52ee985a6c70ab15c84b`，本地临时文件名 `KongDaily-1.5.0-9-PrivacyReport.pdf`。 [Apple 归档报告流程](https://developer.apple.com/videos/play/wwdc2023/10060/)
- **Required Reason API 单独核对。** 此次导出的 PDF 没有 API 理由栏，以下证据来自同一归档及 IPA 的原始清单。App 根清单保留 UserDefaults `CA92.1`、File Timestamp `C617.1`、System Boot Time `35F9.1`。Expo FileSystem 保留 File Timestamp `0A2A.1`／`3B52.1` 及 Disk Space `E174.1`／`85F4.1`。Maps 的 File Timestamp `C617.1` 现由 SDK 自己的随包清单声明。其余 SDK 理由与上文 Build 8 清点一致。 [Apple Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)

### 对外标签差异与剩余送审门禁

1. **Precise Location。** REL-B 核实的香港公开商品页显示「不收集資料」，Build 9 的 Xcode 报告则汇总了 Maps SDK 的精确位置声明。现有数据流证据显示，App 使用 Apple MapKit，未发现独立 Maps SDK 上报端点或把 GPS 发给交通及地标业务接口。按 Apple 规则，Apple 自行收集的数据适用其标签说明。仍须确认 SDK 声明在纯 AirMaps／MapKit 路径下的实际接收者及留存。若开发者或适用合作方能在即时处理后继续读取精确位置，应按实情核对 `Precise Location`、用途、身份关联及追踪。 [公开商品页](https://apps.apple.com/hk/app/kongdaily-hong-kong-transit/id6837312302) · [Apple 标签及 MapKit 指引](https://developer.apple.com/app-store/app-privacy-details/#additional-guidance)
2. **外部接收方及本机数据。** 需要确认地政总署地标搜索 `q`、港鐵巴士及 DATA.GOV.HK 网关的路线和语言参数、運輸署交通消息、天文台及既有交通接口的实际接收方、请求字段及网络日志留存、用途与可关联性。现有公开政策没有给出这些端点的完整留存证据。餐厅离线目录、收藏、已读与本机距离计算没有新增外传路径。用户主动外部导航、支援电邮及营运者实际取得的 Apple 诊断或 TestFlight 反馈，仍按 REL-B 的数据流核对。 [REL-B 数据流](REL-1.5.0-B-PRIVACY-DATA-SOURCES.md)
3. **私有问卷。** 用户需以实际数据流及接收方证据核对 App Store Connect 的现有问卷和待发布草稿，确认是否可保留「不收集資料」。本轮没有修改问卷或提交审核。
