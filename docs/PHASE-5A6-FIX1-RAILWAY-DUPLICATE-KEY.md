# Phase 5A6-FIX1 — 铁路详情 Duplicate Key 修复

日期：2026-11-27（香港）。`develop` HEAD／本地 `origin/develop` 仍为 `2603934`。Phase 5A6 的全部未提交修改保留，本轮未改数据库、收藏规则、ETA、视觉样式或发布配置。

## 实际根因

`MtrNextTrains` 的同一个 `<View>` 内有两个同级子元素：

```tsx
<RailwayDirectionChoice key={line} ... />
<ForecastCard key={line} ... />
```

天水围站选择屯马线时，两者的 Key 都是 `TML`；其他线路也会触发，例如 `ISL`。不同组件类型不构成独立的同级 Key 命名空间。错误来自新增选择器与原预报卡片的组件身份冲突，不是站点、线路或收藏数据重复，也与是否属于旧版收藏无关。

## 最小修复

仅修改港铁详情这两个 Key：

| 组件 | 修复后 |
| --- | --- |
| 方向选择 | `JSON.stringify(['mtr-directions', station.id, line])` |
| 全线路预报 | `JSON.stringify(['mtr-forecast', station.id, line])` |

用途前缀区分同级兄弟，官方车站和线路 ID 区分业务上下文。页内切换收藏方向时 Key 保持不变，方向作为受控属性更新，不因切换方向重置选择器或重新挂载全线路预报。切换线路或车站时 Key 改变，避免沿用其他服务的组件状态。

未增加随机值、时间戳或数组下标，未屏蔽日志，未过滤或删除任何合法方向及旧收藏。

## 本轮修改文件

- `src/components/mtr-next-trains.tsx`：两个同级组件的复合 Key。
- `scripts/test-mtr-next-train.cjs`：新增两个定向回归；修正测试替身，让线路和方向分别占用独立 Hook 状态槽；检查实际返回 JSX 的同级 Key。
- `scripts/test-facility-favorites.cjs`：已有渲染辅助函数增加同级 Key 唯一性断言；补测首页／收藏页同时展示同站旧收藏及两个方向收藏，繁中、英文均覆盖。
- 本报告。

其余工作区改动均为保留的 Phase 5A6 内容。

## 同类排查

- **轻铁详情**：方向选择器的显式 Key 与同级 `LightRailNextTrains` 未共享同一 Key；站序采用方向＋官方停靠序号，路线列表、方向选项也无重复身份。实际 JSX 回归通过，本轮未修改轻铁页面。
- **首页**：铁路卡片使用 `homePinKey`，区分交通、线路、车站和可选方向；旧无方向身份与两个新方向均独立存在。新增实际 Home JSX 测试确认三个卡片都保留且 Key 各异。
- **收藏页**：卡片使用包含方向的 `railwayFavoriteId`；新增实际 Saved JSX 测试确认旧收藏及两个方向同时保留且 Key 各异。
- **详情及 Fragment**：站点详情根组件已有包含站点、线路／路线和方向上下文的 Key；线路成员、方向分组及各自列表在独立父级内。未发现需要删除重复业务数据的情况。

## 自动验证

1. 修复前先运行新增定向测试，两个测试均失败，明确报告 `Duplicate sibling keys in rendered JSX: TML, TML` 和 `ISL, ISL`。
2. 修复后定向测试 **2/2 PASS**，覆盖旧 TML 收藏、UP／DOWN 收藏、页内方向切换、不同车站及金钟换线后的方向清空。
3. `npm run typecheck`：**PASS**。
4. `node --test scripts/test-*.cjs`：**195/195 PASS**。包括轻铁切换、方向收藏／取消、旧收藏转换、共享名额、首页新增意图、搜索／附近导航及 ETA 回归。
5. `NODE_ENV=production EXPO_NO_DOTENV=1 npx expo export --platform ios --output-dir /tmp/kongdaily-5a6-fix1-export`：**PASS**，生成 `entry-409e85a58f60b4e76333e8379b07737b.hbc`（约 8.4 MB）。
6. `git diff --check`：**PASS**。

测试执行实际 TSX 组件函数并读取真实 React JSX element 的 `key` 和同父级 `children` 数组，不靠源代码字符串判断。Hooks、原生 UI 和服务边界仍使用现有测试替身；没有运行原生 React reconciler 或模拟器，真实 Console 及设备状态恢复需人工复验。

## iPhone 人工复验

1. 从首页原有天水围／屯马线旧收藏进入详情，确认没有 `TML` Duplicate Key；方向选择与完整预报正常。
2. 分别从屯马线两个新方向收藏进入，核对选中方向；页内反复切换方向并收藏／取消，另一方向及旧收藏不受影响。
3. 金钟站切换港岛线、东铁线及其他成员线，确认无重复 Key、旧方向清空、选择新方向后收藏状态正确。
4. 从轻铁旧收藏及新方向收藏进入洪水桥，切换 751／610 和方向；检查循环路线、月台预报及取消操作仍正常。
5. 分别通过全域搜索、附近交通进入铁路详情，检查上下文与返回状态。
6. 通过首页「新增常用交通」收藏方向，核对自动置顶；普通入口保持仅收藏。收藏页同时保留旧收藏及两个方向记录。
7. 主动转换旧收藏，核对合并及置顶顺序；反复进入／返回，并观察 Console 不再出现 Duplicate Key。抽查繁中、英文及 ETA 刷新。

没有启动模拟器、创建 EAS Build 或执行 Git commit／push／merge。等待用户人工复验后再由用户提交。
