# Phase 6C 香港天文台紫外線指數

**結論為 CONDITIONAL PASS。** 實作、夜間來源核驗及自動化通過。白天即時觀測、次日復更與真機顯示待人工驗收。從乾淨且與 origin/develop 對齊的 `8962945` 開始，正式版本為 1.3.0 Build 6，SQLite v15。

**2026-12-04 · 6C-FIX1：緊湊展示實作及自動化 PASS，等待人工驗收。** 使用者已提供白天畫面顯示 UV 3、觀測時間 2026/12/04 13:15 的場景證據；這不是官方數值準確性或真機跨日自動恢復的完整驗證。原 6C 的資料準確性及設備待驗事項不因此自動變為 PASS。

## 來源及樣本

| 來源 | 核驗結果 |
| --- | --- |
| [天文台現時天氣報告 rhrread 說明書](https://data.weather.gov.hk/weatherAPI/doc/HKO_Open_Data_API_Documentation.pdf#page=9) | 2026-12-02 約 23:02 HKT 的 `en` 和 `tc` 樣本均含報告發佈時間 `updateTime`，`uvindex` 為空字串。字典列出 `data[].place/value/desc` 與 `recordDesc`，未保證 UV 觀測時間 |
| [最近十五分鐘平均 UV 資料集](https://data.gov.hk/tc-data/dataset/hk-hko-rss-latest-fifteen-minute-mean-uv-index) · [官方資料字典](https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/HKO_open_data_15min_uvindex_Documentation.pdf) | [英文 CSV](https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_15min_uvindex.csv) 夜間回應 HTTP 200，實際表頭為 `Date time,past 15-minute mean UV Index`，唯一資料列為 `202612021800,0.0`。時間為 18:00 HKT 的觀測時段終點，檔案未提供站名或獨立發佈時間，`N/A` 表示缺測 |
| [香港天文台 UV 分級及防護](https://www.hko.gov.hk/tc/wxinfo/uvinfo/uvinfo.html) | 07:00–18:00 發佈，每 15 分鐘一筆。HKO 將大於 1 的 UV 顯示為最接近的整數，本 App 依此選用官方五級，保留來源數值顯示 |
| [DATA.GOV.HK 使用條款](https://data.gov.hk/en/terms-and-conditions) | 允許依條款使用合資格開放資料，須標明來源、署名並確認政府及相關機構知識產權。天氣頁底部提供相應資料集連結 |

## 解析、畫面與刷新

- 優先使用有可核驗 `recordTime`、觀測時間不晚於報告發佈且在有效期內的 `rhrread` UV。獨立英文 CSV 為缺少可靠觀測時間時的備援。兩語共用同一備援快取。分開保存觀測時間、報告發佈時間與本機接收時間。畫面標示實測時間，站名只在來源提供時顯示。
- 解析有限整數或十進位小數。零為真實數值，負值、非數字、空陣列與無效日期不轉為零。只接觀測欄位。15 分鐘平均索引以 HKT 日期和發佈時段校驗。18:00 發佈的最後一筆在該分鐘仍可採用，18:01 起顯示「暫無觀測資料」。20 分鐘為工程新鮮度上限，不跨香港曆日顯示即時值。夜間樣本的 18:00 零值仍由解析器正確保留。
- 展示方案經 6C-FIX1 調整：恢復頂部觀測卡「相對濕度 / 紫外線指數 / 氣溫觀測時間」三欄。UV 數值和小字等級並列，觀測時間在卡內一處緊湊來源行顯示。原三天預報下方的獨立標題、卡片、色條及預設防曬建議已移除。只有有效觀測顯示數值，否則保留 UV 欄並顯示破折號；VoiceOver 明確說明暫無觀測。UV 獨立連線錯誤在卡內簡潔提示，與現時天氣相同的錯誤不重複堆疊。
- 使用現有 `weather_cache` 鍵 `hko-uv-15min`。頁面可見才檢查，備援自動和手動請求間隔至少 15 分鐘，夜間跳到下一次 07:00 窗口。前台恢復檢查快取，同一來源併發合併，背景取消請求。兩種格式沿用同一 12 秒總超時，涵蓋回應體。UV 失敗與現時天氣、警告、預報分離。
- 新增 `src/weather-uv.ts`、`scripts/fixtures/hko/uv-202612021800.csv` 及共用回歸 `scripts/test-weather-observations.cjs`。調整 `src/weather.ts`、`src/weather-data.ts`、`src/weather-hooks.ts`、`src/app/weather.tsx`、`src/i18n.ts` 及路線圖。

## 驗證與發布待辦

6C 實作後先執行 TypeScript 及 UV 定向 **3／3 PASS**，再開始 6D。最終天氣定向含 timestamped rhrread 避免重複請求測試，結果 **8／8 PASS**。完整驗證與共同人工清單見 [6D 報告](PHASE-6D-HKO-REGIONAL-TEMPERATURES.md)。

白天用官方同時段 15 分鐘資料核對當前數字、等級、HKT 時間與防曬建議，抽查真實 0。晚上確認 18:00 舊值不延續到夜間，隔天開放後確認恢復。繁中、英文、最大字級及 VoiceOver 真機測試仍待完成。

FIX1 後不再要求畫面預設展示防曬建議；上述官方數值、等級與時間核對仍保留，具體畫面驗收以本文 FIX1 清單為準。

發布前統一披露天氣詳情向現有 `data.weather.gov.hk` 主機補充有效時段的 UV CSV GET、SQLite 本機快取及 HKO 來源。請求不帶 GPS、帳戶或搜尋參數。更新雙語隱私政策、資料來源頁、官網及商店說明時依實際資料流確認是否涉及 App Privacy 問卷變更。

## 6C-FIX1：恢復正式版緊湊展示（2026-12-04）

### 產品決定及 Git 基線

使用者認為正式版 1.3.0 將核心觀測集中於頂部卡片的方式更簡潔，本輪恢復該結構，不回滾天氣模組或 Phase 6C 資料層。

- 開工為乾淨 `develop`，HEAD `d622460`（`feat(search): add local search history with inline expansion`）；FB-01 及 FIX1 已提交，本輪沒有覆蓋其他工作。
- 以唯讀 `git show v1.3.0:src/app/weather.tsx` / `src/i18n.ts` 參考原實作；`v1.3.0^{commit}` 為 `52525a2`。沒有 checkout、reset、merge 或其他 Git 寫操作。
- Expo 58.1.1、RN 0.88.1、React 19.3.0、SQLite v15；驗證使用 Node 22.13.0。原 CJS 基線 377 項。

### 修改範圍

| 檔案 | 修改 |
| --- | --- |
| `src/app/weather.tsx` | 將共享 UV 結果傳入頂部 ObservationCard；恢復第二欄數值/小字等級；移除 UvSection、色條、建議及專屬樣式；維持獨立觀測時間及必要錯誤提示 |
| `src/i18n.ts` | 繁中 moderate 從「中」統一為「中等」；其他等級及英文保留 |
| `scripts/test-weather-compact-uv.cjs` | 新增 7 項頁面與共享 Hook 定向回歸 |
| 本報告 | 記錄產品決定、範圍、證據及待驗事項 |

`weather-uv.ts`、`weather-hooks.ts`、`weather-data.ts`、`weather.ts`、原 `test-weather-observations.cjs`、資料庫及依賴沒有修改。既有 8 項天氣資料測試原樣保留；未刪除測試來適配畫面。

### 頂部卡片及時間語義

- 預設三欄順序為「相對濕度 | 紫外線指數 | 氣溫觀測時間」。英文優先沿用正式版既有 `Relative humidity | UV Index | Temperature observed`，沒有重寫其他欄位翻譯。
- 依正式版 `WeatherMetric` 的結構恢復大字數值加小字等級，例如 `3 中等 / 3 Moderate`、`0 低 / 0 Low`。
- UV 使用現有 `uvLevel` 和完整等級字典，不直接使用可能語言不一致的來源描述。
- `useUv(weather)` 仍只在天氣詳情呼叫一次；結果傳入卡片，沒有新 Hook 消費者、資料訂閱來源、GPS 或額外網絡請求。
- UV 時間只使用 `reading.observedAt`，透過既有 `formatWeatherTime(..., true)` 顯示完整香港日期及時間。它不借用氣溫 `recordTime`、報告發布時間或本機接收時間。
- 有可靠 `reading.place` 才沿用「紫外線觀測：地點 · 日期時間」的緊湊來源行；CSV 沒有站名時不補造地點，顯示「紫外線指數 · 觀測於 日期時間」。UV 時間只在這一行展示。
- 氣溫觀測時間及報告更新時間保留各自原有欄位和意義。沒有把十五分鐘觀測標為「過去一小時」；不展示原始 `recordDesc` 作為當前 UV 的時間描述。
- 頁底 HKO、DATA.GOV.HK、UV 資料集及使用條款連結保留，不新增重複來源區塊或操作入口。

### 缺測、夜間及異常

- 有效數值 0 以 `value !== undefined` 判斷，正常顯示 `0 低`，不被當成缺測。
- UI 直接使用共享 Hook 已篩選的 `reading`。夜間、過期、跨日舊資料、缺值或沒有可核驗時間時，第二欄保留並顯示 `—`，VoiceOver 為「紫外線指數 · 暫無觀測資料」或對應英文。
- 不把缺測填為 0，不顯示已失效的白天數字或其時間，不影響濕度及氣溫欄。
- 現有來源恢復有效資料並更新 Hook 後，頂部數值與觀測時間一同恢復；未更改有效期、夜間窗口、15 分鐘節流、快取、請求合併、12 秒超時、錯誤恢復或前後台保護。
- 快取仍在既有有效期內而 UV 更新失敗時保留可用值並提示失敗；超過有效期後顯示 `—`。UV 與實況相同的錯誤只提示一次，未將異常偽裝為有效觀測。

### 雙語、大字及無障礙

- 配色、漸層、卡片圓角、數值字級、相對濕度與氣溫資訊保持原風格；UV 等級沿用小字標示。
- 三個指標的 Flex 欄位按系統 `fontScale` 使用可伸展的基準寬度，父層允許換行、子欄最大寬度為容器的 100%。預設寬度使用三欄，小屏幕及大字可自然變為多行，不固定卡片高度、不限制文字行數或縮小字體。
- UV 指標作為一個 VoiceOver 群組，包含完整名稱、數值和等級；缺測有清晰讀法，實際觀測時間於相鄰來源行獨立讀取。
- 具體字體、最大字級、觸控及實際 VoiceOver 表現仍需設備人工驗收，靜態審查不等同視覺 PASS。

### 自動化結果

| 驗證 | 結果 |
| --- | --- |
| `npm run typecheck` | PASS |
| 新頁面回歸 `test-weather-compact-uv.cjs` | **7/7 PASS** |
| 原 UV/分區氣溫資料回歸 `test-weather-observations.cjs` | **8/8 PASS**，原測試未改 |
| 上述天氣定向合計 | **15/15 PASS** |
| 完整 `node --test scripts/test-*.cjs` | **384/384 PASS**，原 377 項 + 7 項新增；無跳過、取消或失敗 |
| iOS Metro/Hermes Production 靜態導出 | PASS，`/tmp/kongdaily-6c-fix1-ios/` |
| `git diff --check` | PASS |

新增頁面測試使用實際 `useUv`、時間有效性及 CSV/報告解析器，模擬原生與 Feed 邊界，固定本地樣本，沒有實際天文台請求。涵蓋：白天 UV 3、真實樣本格式的 0、夜間 18:01/23:00、跨日舊值、20 分鐘過期、缺時間/缺值、來源恢復、失敗快取降級、中英文、無重複來源時間、單一共享消費者及刷新。並檢查分區氣溫、雨量、三天預報、九天預報入口、警告及資料來源仍存在。

原有資料測試繼續驗證請求去重、快取恢復、節流、背景取消、網絡恢復和超時。新的次日恢復案例是固定時鐘及來源更新下的 Hook/頁面驗證，不能寫成真機跨夜自動恢復已通過。獨立靜態復核未發現本輪新增的真實缺陷。

### 白天證據與人工驗收（PENDING）

使用者提供的白天場景為 **UV 3、觀測時間 2026/12/04 13:15**。本輪記錄該實際顯示證據，也以同日期/時間建立離線頁面測試；沒有據此宣稱已對照官方當時數值、實際夜間到次日恢復或真機運行結果。

由使用者啟動：

```sh
nvm use 22.13.0
npm start -- --clear
```

1. 白天有有效觀測時打開天氣詳情：首張卡片三欄依序為濕度、UV、氣溫觀測時間，UV 如 `3 中等`；不需要滑至下方找 UV。
2. 核對 UV 觀測日期/時間與氣溫時間分開，只有一處 UV 來源/時間；沒有「過去一小時」誤標，來源未提供地點時不出現猜測地點。
3. 確認下方不再有獨立 UV 標題、卡片、色條、預設防曬建議或其佔位留白；分區氣溫、雨量、警告、三天及九天預報入口正常。
4. 遇到官方真實有效 0 時抽查 `0 低`；該情境已有自動化覆蓋，不以缺測或手工偽造值替代真實觀測。
5. 夜間或缺測時確認 UV 欄保留 `—`，濕度及氣溫不受影響；次日有新的有效觀測後確認自動恢復。這項實際跨日驗收仍待執行。
6. 切換英文及大字，確認三欄/自然換行可讀、沒有裁切；VoiceOver 能讀出數值/等級、缺測含義和獨立的 UV 時間。
7. 按既有刷新鍵、斷網再恢復及前後台切換，確認狀態正確、無無限 Loading 或新增重複 UV 請求。

本輪只完成 6C-FIX1。SQLite v15、版本/Build、官網、首頁天氣膠囊、六種交通及搜索歷史均未改；未啟動模擬器、Dev Server、EAS Build 或執行任何 Git 寫操作。完成後停止，等待使用者人工驗收。
