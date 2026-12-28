# KongDaily 1.6.0 iOS Production 构建准备

2026-12-27 香港。可准备手动构建，尚未送审。开始时 develop 工作区干净，HEAD、origin/develop 和 git ls-remote 均为 `3484662758ac63592691561bf23e4c6eb77a19a2`。本轮提交范围仅 app.json 和本报告。

2026-12-28 香港复核，远端 develop 仍为上述提交，EAS iOS 计数仍为 9。

## 版本及生产配置

- Expo 最终配置为 1.6.0，iPhone Only，com.lennystudio.kongdaily，项目 46b3f4a1-36a6-4a62-aebf-2a65b795e9fd。沿用 Store、Release、production、非模拟器、归档输出及前台定位配置。私隱政策 v1.5 及 2026-12-27 日期不变。
- EAS 远端 iOS 编号 9，最近 Production 为 1.5.0 (9)，ID 39587690-8f67-4b61-ad14-6dda14526961。remote + autoIncrement buildNumber 预计分配 10，未预占。未见 Production 明文或 Sensitive 环境变量。Apple 会话要求登录，构建前核实 TestFlight 上传历史，若已有更高编号或冲突，先协调远端计数。
- iOS 离线 Metro 生产导出通过。数据库 18,067,456 字节，SHA-256 `737e2feca0741dfc25b9d0da8605dfc21b659dfdba0d9c06c714c2a885d2e34f`，与随包清单及原文件一致。只读完整性 ok，17,259 条，17,213 条有坐标。Hermes 产物检出官网、新渡轮、OpenStreetMap 及完整 MIT 文本。
- 本机 Maps 1.29.11 缺少资源注册，已运行原有 postinstall 校验上游清单并注册，重复执行通过。仅影响本机 node_modules。Expo FileSystem 清单存在。候选 IPA 仍需验证实际资源、签名、独立清单和同次归档 Privacy Report。
- TypeScript、git diff --check 通过。Node 22.13.0 内置 SQLite 缺 FTS5 和数学函数，首次 36/43。iOS Expo SQLite Podspec 默认开启两者。本机 Node 24.0.0 复测原组 43/43，通过渡轮、超市、设施收藏、餐厅、时间表同步、合规测试，覆盖旧库升 v19、失败回滚及四个置顶。未跑完整回归，未启动云构建。
- 送审前核对完整回归记录、真机原位升级、时间表在线更新与离线回退，以及[授权及隐私门禁](REL-1.6.0-B-PRIVACY-DATA-SOURCES.md)。

## 手动提交后构建

```sh
git add app.json docs/REL-1.6.0-C-BUILD-PREP.md
git commit -m "chore: prepare KongDaily 1.6.0 iOS production"
git push origin develop
npx --yes eas-cli@27.11.0 build --platform ios --profile production
```
