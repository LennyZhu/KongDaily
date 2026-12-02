# Phase 6D 香港分區氣溫

**結論為 PASS，待統一人工驗收。** 開工基線為乾淨的 develop／origin/develop `8962945`，正式版本 1.3.0 Build 6，SQLite v15。6C 的 TypeScript 與定向測試通過後接續本階段。

## 來源及樣本

| 核驗項目 | 結果 |
| --- | --- |
| [現時天氣報告 rhrread](https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en) | 2026-12-02 23:02 HKT 發佈，23:00 觀測。兩語樣本的 `temperature.data` 有 27 個站點，使用整數 |
| [香港分區天氣資料集](https://data.gov.hk/tc-data/dataset/hk-hko-rss-latest-one-minute-mean-air-temp) · [溫度字典](https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/HKO_open_data_temperature_Documentation.pdf) | 獨立來源涵蓋更多實體站，並提供小數，且每 10 分鐘發佈最新一分鐘平均氣溫。字典欄位為 `YYYYMMDDHHMN`、自動氣象站名稱、攝氏氣溫。數據屬臨時資料 |
| [英文 CSV](https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_temperature.csv) · [繁中 CSV](https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_temperature_uc.csv) | 23:00 HKT 的兩份同步樣本各 39 個站點，38 筆有效讀數，山頂為 `N/A`。天文台 `24.0°C`、大帽山 `18.3°C`、橫瀾島 `22.8°C` |
| [天文台氣象站資料](https://www.hko.gov.hk/en/cis/stn.htm) · [DATA.GOV.HK 使用條款](https://data.gov.hk/en/terms-and-conditions) | 以官方站名及地理位置核對分組。使用資料時保持 HKO 署名、資料集連結及知識產權說明 |

## 實作

- 天氣詳情的「分區氣溫」入口打開完整站點頁。預設全部，可篩選港島、九龍、新界或離島。使用現有可換行的雙語篩選控制及無障礙文字。列表以當前語言站名排序，使用實體站名稱和攝氏值。首頁天氣膠囊繼續取現時天氣報告的原站點。
- 執行期只讀英文 CSV，雙語名稱按已核對官方樣本使用精確對應。站點鍵以英文原名固定，重複站保留較新的實測資料，未知名稱保留原文及全部分類。大老山只列於全部，避免把區域邊界歸屬變成氣溫判斷。分組為產品導覽，數值對應氣象站的實測值。
- 保留 `24.0°C` 等來源精度，資料為整數時直接顯示整數。0 與負值有效，`N/A`、空白、非法數值顯示缺測。部分站點缺測不影響其餘站點。每列保存真實觀測時間，列表共用的時間與該列不同時才單獨標示。
- 分區頁可見才請求。分類切換只篩選同一資料，手動及自動間隔至少 10 分鐘。同資料集請求合併。背景取消，前台恢復重新檢查，總超時 12 秒，失敗保留可用快取。使用現有 SQLite `weather_cache` 的 `hko-regional-temperature` 鍵。觀測 25 分鐘後標示曾存資料，六小時後隱藏數值。
- 新增 `src/weather-regional.ts`、`src/app/weather/regional.tsx` 及雙語 CSV 測試樣本。共用天氣 Repository、hooks、解析及雙語文案一併更新。導航變更在 `src/app/_layout.tsx` 和 `src/app/weather.tsx`，回歸在 `scripts/test-weather-observations.cjs`。更新開發路線圖及兩份交付報告。

## 最終驗證

| 驗證 | 實際結果 |
| --- | --- |
| TypeScript | PASS |
| UV、分區氣溫、現時天氣膠囊選值與警告定向 CJS | 8／8 PASS |
| 完整 CJS，含六種交通、首頁置頂、收藏及 SQLite | 350／350 PASS |
| Python 既有資料 | 7／7 PASS |
| 電車靜態快照、歷史 crosswalk、現用 ETA 映射重建校驗 | PASS，現用 108 站／397 可上車停靠 |
| iOS Metro／Hermes 生產靜態匯出 | PASS |
| `git diff --check` | PASS |

定向測試採固定官方樣本及 mock，涵蓋刷新間隔、背景取消、回應體超時、快取重開、現時天氣及警告與區域錯誤隔離。生產 Hermes 產物所在目錄為 `/tmp/kongdaily-6cd/ios-final`，大小 8,714,957 bytes，SHA-256 為 `0a853ef45a27ace88077fca4c9a72a2c504a09e6020dbf4c79c8f98fb9641362`。

## 統一人工驗收

1. 開啟 App，確認右上角天氣膠囊顯示原有當前氣溫並進入天氣詳情。
2. 白天確認 UV 數字、文字等級、防曬提示和 HKT 觀測時間；夜間確認「暫無觀測資料」並在次日重新核對。
3. 打開「查看各區氣象站」，比較同時刻官方站點資料，測試全部、港島、九龍、新界及離島。檢查小數、山區、離島及缺測顯示。
4. 切換繁中與英文，使用大字級和 VoiceOver 核對讀數、篩選狀態及連結。
5. 測試手動更新、短時間重複更新及切換前後台。斷網確認期限內快取、過期標籤或缺測，復網後可恢復。
6. 核對原有天氣警告、六種交通、首頁最多四項置頂及重啟後的本機收藏。
7. 既有正式版原位升級、現場交通預報及輕鐵特殊路線待驗收項目留到發布階段。

## 發布資料及後續工作

新增天氣傳輸為裝置向現有 HKO 主機讀取兩份官方 CSV。兩語共用請求，資料存於既有本機資料庫。發布階段更新雙語隱私政策、App 資料來源、官網及 App Store 介紹，按最終資料流檢查 App Privacy。一般請求仍可能暴露網路連線資訊，沒有新增定位或帳戶參數。

6C 和 6D 人工驗收後進入 FB，等待使用者提供實際問題。其後才逐頁進行 UI 審查、實作和整體回歸。天氣新增資訊在大字級的掃讀順序、與既有天氣區塊的間距及較長站名是 UI 審查事項。此輪真機、白天 UV 和簽名 IPA 尚未驗收。
