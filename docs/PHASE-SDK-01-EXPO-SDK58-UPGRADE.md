# Phase SDK-01 — Expo SDK 58 兼容性升级

核验日期：2026-12-03（香港）。结论：**PASS（代码、依赖及自动化验证）；模拟器与真机人工验收 PENDING。**

## 1. 开发基线与边界

- 开工分支 `develop`，HEAD `882a370`（`feat(weather): add UV index and regional temperatures`），与本地 `origin/develop` 一致，工作区干净。未执行 fetch、切换分支或任何 Git 写操作。
- 原完整 CJS 基线 350 项；SQLite `schemaVersion = 15`。6C UV 与 6D 分区气温代码保留。
- 正式版本仍为 1.3.0 Build 6，1.4.0 是下一业务版本目标。本轮 **app.json 的 Marketing Version 仍为 1.3.0**，未修改或查询递增远端 Build Number。
- 没有 `ios/`、`android/` 原生工程，采用 Expo CNG；未删除或重新生成项目原生目录。未清除模拟器、收藏、设置或数据库。
- 六种交通、四项共享置顶、附近默认 300 米、Feature Gate、ETA 与天气业务规则保持不变。未进入 FB 阶段。

## 2. 官方升级依据与实施

已阅读 [官方升级步骤](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/)、[SDK 58 正式说明](https://expo.dev/changelog/sdk-58)、[SDK 58 升级文章](https://expo.dev/blog/how-to-upgrade-to-sdk-58)及 [Router 57 → 58 迁移说明](https://docs.expo.dev/router/migrate/sdk-57-to-58/)。本轮仅采用稳定版 Expo 配套直接依赖。

执行 `npm install expo@^58.0.0`，实际稳定版解析为 `58.1.1`。首次 `expo install --fix` 遇到旧 Router / Symbols 锁树的 ERESOLVE；在临时目录按完整 SDK 58 版本集合及正确的 React 类型重新进行严格解析，生成锁文件后安装。没有使用 `--force`、`--legacy-peer-deps`、关闭类型检查或宽泛 `any`。

重新执行 `npx expo install --fix` 成功，`npx expo install --check` 显示 `Dependencies are up to date`。最后使用正常 lifecycle scripts 的离线 `npm ci` 验证干净安装成功；最初为检查旧 postinstall 而暂用的 `--ignore-scripts` 不作为最终安装方法。

### 直接依赖实际版本

| 依赖 | 升级前锁定 | 升级后锁定 |
| --- | --- | --- |
| expo | 57.0.33 | 58.1.1 |
| react / react-dom | 19.2.3 | 19.3.0 |
| react-native | 0.86.3 | 0.88.1 |
| expo-router | 57.0.31 | 58.0.34 |
| expo-constants | 57.0.24 | 58.0.16 |
| expo-font | 57.0.4 | 58.0.12 |
| expo-linear-gradient | 57.0.2 | 58.0.4 |
| expo-linking | 57.0.14 | 58.0.17 |
| expo-localization | 57.0.2 | 58.0.5 |
| expo-location | 57.0.23 | 58.0.24 |
| expo-splash-screen | 57.0.11 | 58.0.15 |
| expo-sqlite | 57.0.5 | 58.0.18 |
| expo-status-bar | 57.0.1 | 58.0.5 |
| expo-symbols | 57.0.3 | 58.0.5 |
| react-native-gesture-handler | 2.32.0 | 3.3.0 |
| react-native-maps | 1.27.2 | 1.29.11 |
| react-native-reanimated | 4.5.1 | 4.7.1 |
| react-native-safe-area-context | 5.7.0 | 5.11.1 |
| react-native-screens | 4.26.2 | 4.30.1 |
| react-native-worklets | 0.10.1 | 0.13.0 |
| @types/react | 19.2.18 | 19.3.3 |
| typescript | 6.0.3 | 6.0.3（不变） |
| opencc-js | 1.4.2 | 1.4.2（不变） |

未增加新的产品模块或直接依赖。锁文件更新 SDK 配套传递依赖；Babel 原有的传递依赖 `gensync@1.0.0-beta.2` 前后相同，并非本轮引入预发布 SDK。未启用 Expo Modules 2.0 beta、Rust transformer 等实验能力。

## 3. Breaking Changes 与必要修复

### React Native 0.88 严格类型

- `ScrollView`、`TextInput`、`View` 引用分别使用 `ScrollViewInstance`、`TextInputInstance`、`ViewInstance`；共享 `Screen`、铁路详情滚动、搜索输入及巴士站序定位一并同步。
- 移除巴士 `innerViewRef` 的旧类型断言，传递准确的原生实例引用。
- `ViewToken` 不再从 RN 根导出，改从 `FlatListProps` 的实际 `onViewableItemsChanged` 参数推导；列表恢复锚点只接受数值索引，兼容缺失的 `index`。
- `ListEmptyComponent` / `ListFooterComponent` 无内容时传 `undefined`，页面显示行为不变。
- `AppState.currentState` 新类型允许 `undefined`，渡轮首页时钟同步函数接受该状态，保留原有前后台刷新行为。
- `strict: true` 和现有 TypeScript 配置保留，无跳过检查或关闭严格 API 的配置。

### Expo Router 58：Tab 与导航

- 原自定义 Tab Bar 的 `navigation` prop 已移除，使用 SDK 58 的 `emitter` 与 `navigateToTab`，保留点击、长按事件及 `preventDefault`。
- 自定义栏使用 Router 提供的完整视图状态（包含尚未访问的 Tab 占位项），不将父级 Stack navigation state 当作 Tab state。通过最新引用保留手势期间的状态校验。
- 内容区域兼容首次尚无 `type` 的四个根 Tab 状态，并拒绝详情 Stack；滑动按 `state.routeNames` 确定四个 Tab 的声明顺序，再寻找已创建的 route 参数；未访问的懒加载 Tab 也能正常切换。未强制挂载所有页面。
- 首尾不循环、一次手势一次切换、过时手势拒绝、键盘保护、前台焦点、Reduce Motion 及原有地图/横向手势隔离保留。无样式、图标或间距改动。
- 项目现有 Stack 已明确配置 `headerStyle.backgroundColor`，按官方规则保留不透明标题栏；未启用已废弃的 legacy header 开关。真实 iOS 标题栏仍列人工验收。

### Router 测试与 URI 解码

- SDK 58 删除旧 `getInitialState`、`getRehydratedState`、Core `getStateFromPath` / `getActionFromState` 等测试依赖。测试改用已安装 SDK 的 `createInitialState`、`createSeededNavigationState`、`resolveNavigationDestination`、真实 Stack / Tab reducer 及新的 action result 结构。
- 新增共享 Node 测试加载器，仅替换原生服务边界，不重新实现路由算法。原有搜索目标身份、路线参数、push/pop、返回状态、收藏入口、深链接防护等断言保留。
- 新 Router 已不含 `query-string` / `decode-uri-component`，移除 SDK 57 专用 override、postinstall 和补丁脚本。清洁安装确认两者均不存在。安全测试继续通过新 Router 实际 URL parser 验证单次解码、双重编码及原生冷启动/前台非法 URL 拒绝。
- 新增 4 项 SDK 58 渲染结构及手势测试，覆盖懒加载四个按钮、未创建目标 Tab、冷启动缺失 type 与 Stack 拒绝、手势开始后切页、重复 end、事件阻止、焦点、键盘及双语无障碍标签。

## 4. iOS、Node 与构建工具链

- [官方 SDK 平台表](https://docs.expo.dev/versions/latest/#support-for-android-and-ios-versions)列明 SDK 57、58 均支持 **iOS 16.4+**，没有提高最低支持版本。已只下载官方稳定 `expo-template-bare-minimum@58.0.37` 至临时目录，确认 `IPHONEOS_DEPLOYMENT_TARGET = 16.4`，并包含 `SceneDelegate.swift` 和 Scene manifest。
- SDK 58 CNG 模板负责新的 Scene 生命周期；项目没有自维护 AppDelegate，无需手工迁移。本轮未运行 prebuild 或原生编译。
- EAS 生产映像由 `macos-tahoe-26.5-xcode-26.6` 更新为官方列出的稳定 `macos-tahoe-26.6-xcode-27.2`，避开当前 `sdk-58` alias 指向的 27.1 RC。其默认 Node 22.23.4 满足要求。[EAS 构建映像](https://docs.expo.dev/build-reference/infrastructure/#ios-server-images)
- 其余 EAS production、`appVersionSource: remote`、自动 buildNumber、签名相关配置均不变；未执行 EAS Build 或远端编号递增。本机 Xcode 26.6 / iOS SDK 26.5 满足官方表列的 26.4+ 最低要求，尚未原生编译验证。
- 当前 shell 默认 Node **24.0.0** 低于 SDK 58 要求，本轮使用已安装的 **22.13.0** 完成安装和验证。`engines.node` 为 `^22.13.0 || ^24.3.0 || >=26.0.0`；未改变用户全局 Node 默认值。

## 5. 数据库、配置与业务保护

- `src/database.ts` 保持 v15，全部 Migration、Repository、收藏身份及四项置顶规则未改。
- 完整 CJS 包含真实 Node SQLite 升级链路、失败回滚、重启、旧备份、方向收藏、并发四项名额及第五项拒绝等测试。这里证明自动化 SQL / Repository 行为，不等同于 Expo SQLite 原生模块与签名 IPA 的升级验收。
- `app.json`、权限文案、Bundle ID `com.lennystudio.kongdaily`、scheme `kongdaily`、EAS Project ID、图标和品牌未修改。
- Expo Production config introspection 通过；ATS 仍为 `NSAllowsArbitraryLoads: false`，没有 Always Location 权限或后台定位模式。已有前台定位及 Motion 声明保留，未增加项目声明的权限或数据请求。
- 现有六种交通 Provider、缓存、自动刷新/取消/退避、天气/UV/分区气温、简繁搜索、Feature Gate、Apple Maps URL 逻辑和数据源均未修改。
- 原始 XML / GeoJSON 未新增进运行时包，静态快照和电车映射文件未变。

## 6. 自动化验证实际结果

以下均以 Node 22.13.0 执行，输出及导出放在 `/tmp/kongdaily-sdk01/`，没有启动 Simulator 或 Dev Server。

| 验证 | 结果与范围 |
| --- | --- |
| `npx expo install --fix` | PASS，最终无待修复依赖 |
| `npx expo install --check` | PASS，Dependencies are up to date |
| `npx expo-doctor@latest`（1.21.9） | **20/20 PASS** |
| 正常 lifecycle scripts 的 `npm ci --offline` | PASS，锁文件可干净安装 |
| `npm run typecheck` | PASS，严格类型检查 |
| `node --test scripts/test-sdk58-navigation.cjs` | **4/4 PASS**，真实新 Router 状态与实际组件回调 |
| `node --test scripts/test-*.cjs` | **354/354 PASS**，0 fail / skipped / cancelled；原 350 项保留，新增 4 项 |
| `python3 scripts/test-tram-static.py` | **7/7 PASS** |
| 电车静态快照 `--check` | PASS，6 路线 / 12 方向 / 117 站 / 427 visits |
| `build-tram-crosswalk.py --check` | PASS，历史基础映射可重现 |
| `build-tram-eta-runtime.py --check` | PASS，最终运行时 108 bindings / 397 可上车 visits / 19,061 bytes |
| Production config introspection | PASS，版本、身份、插件、ATS 及前台权限核对 |
| iOS Metro / Hermes Production export | PASS，1,926 modules，产物 `.hbc` 8,960,694 bytes，33 项 assets |
| `git diff --check` | PASS |

首次新依赖下 CJS 为 344/350，6 个文件因旧 Router 内部 API 加载失败；适配后恢复全部旧验证，再增加 4 项回归。不是原业务测试删减或跳过。

关键重建/导出命令：

```sh
python3 scripts/build-tram-static.py scripts/fixtures/tram/td-tram-2026-11-18.zip scripts/fixtures/tram/td-tram-2026-11-18.json --check
python3 scripts/build-tram-crosswalk.py --check
python3 scripts/build-tram-eta-runtime.py --check
EXPO_NO_DOTENV=1 NODE_ENV=production npx expo export --platform ios --output-dir /tmp/kongdaily-sdk01/ios-final
```

Hermes 产物：`/tmp/kongdaily-sdk01/ios-final/_expo/static/js/ios/entry-72c908aca23f203e90299380138c803c.hbc`。静态导出不证明 Expo Go 已启动成功、真实网络准确性、原生权限、签名或设备升级通过。

## 7. 修改文件清单

依赖及工具链：

- `package.json`
- `package-lock.json`
- `eas.json`
- 删除 `scripts/prepare-uri-decoder.cjs`（上游已移除被适配的依赖）

必要兼容代码：

- `src/app/(tabs)/explore.tsx`
- `src/app/bus.tsx`
- `src/app/bus/nearby.tsx`
- `src/app/bus/route.tsx`
- `src/app/light-rail/[kind].tsx`
- `src/app/mtr/[kind].tsx`
- `src/app/search.tsx`
- `src/components/bus-ui.tsx`
- `src/components/floating-tab-bar.tsx`
- `src/components/mtr-next-trains.tsx`
- `src/components/nearby-search-sheet.tsx`
- `src/components/tab-swipe.tsx`
- `src/components/transport-ui.tsx`
- `src/components/ui.tsx`
- `src/home-ferry-clock.ts`
- `src/transport-list-position.ts`

测试与交付：

- 新增 `scripts/helpers/expo-router.cjs`
- 新增 `scripts/test-sdk58-navigation.cjs`
- `scripts/test-bus-route-map.cjs`
- `scripts/test-compliance.cjs`
- `scripts/test-explore-trailhead-navigation.cjs`
- `scripts/test-facility-favorites.cjs`
- `scripts/test-global-search-navigation.cjs`
- `scripts/test-native-link-security.cjs`
- 新增本报告 `docs/PHASE-SDK-01-EXPO-SDK58-UPGRADE.md`

## 8. 用户模拟器人工验收（全部 PENDING）

保留原有模拟器及其数据，不执行卸载、Erase 或数据库重置。由用户启动：

```sh
nvm use 22.13.0
npm start -- --clear
```

然后在已安装 SDK 58 Expo Go 的 iPhone 17 Pro / iOS 26.5 打开项目：

1. 确认无 SDK 不匹配、原生模块缺失或红屏；首页正常，原有收藏、四项置顶及设置保留。
2. 冷启动后先滑动到未访问的 Tab，再点击/连续滑动四个 Tab；确认顺序、选中状态、首尾边界、页面状态与原生返回正常，地图/横向分类不抢手势。
3. 首页四项混合交通自动刷新与下拉刷新；断网/恢复、前后台切换后 Loading 能结束，不重复发起请求。
4. 巴士、港铁、轻铁、小巴、电车、渡轮各选一个已有服务检查搜索、详情、方向与预报；电车 WST 仍为计划开出，渡轮计划开航与船舶抵达仍分开。
5. 附近交通与设施检查当前定位、拒绝后的手动地标、300/500/1000/2000 米、地图操作与 Apple Maps 跳转；无需为本轮清除既有权限。
6. 收藏/取消收藏、跨类型置顶排序、第五项拒绝、退出重开后持久化；从首页新增流程与普通收藏入口分别验证。
7. 天气、UV、分区气温、警告、探索图片、设施详情及简繁/英文搜索正常。
8. 切换繁中/英文、大字号及 VoiceOver，检查输入框焦点、列表返回位置、标题栏/安全区、悬浮 Tab 和触摸区域无回归。

## 9. 发布阶段待验证与最终结论

- **真机 / TestFlight PENDING**：使用实际 SDK 58 原生包核对旧正式版本原地升级、Expo SQLite 原生持久化、各插件/地图、前后台生命周期、原生权限与真实 ETA。
- **原生 Archive PENDING**：核对有效最低 iOS、Scene 生命周期、Xcode 27.2 镜像、签名、最终 Privacy Manifest 合并、版本/远端 Build Number；本轮未创建 EAS Build。
- Gesture Handler 3 保留现有 builder API，但上游已标记 deprecated，当前类型与 Hermes 导出通过；未来移除时再专项迁移，未在本轮重构手势。
- Phase 5A6 特殊路线及总站历史人工验收 PENDING 不因本轮自动化通过而变为 PASS。
- **SDK-01 实施 PASS，等待用户人工验收**。没有执行 Git commit / push / merge / tag、Dev Server、Simulator、设备连接、网站部署或隐私政策修改。不自动进入 FB 阶段。
