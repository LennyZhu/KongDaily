# Phase 6C 香港天文台紫外線指數

**結論為 CONDITIONAL PASS。** 實作、夜間來源核驗及自動化通過。白天即時觀測、次日復更與真機顯示待人工驗收。從乾淨且與 origin/develop 對齊的 `8962945` 開始，正式版本為 1.3.0 Build 6，SQLite v15。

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
- 沿用天氣詳情，在三天預報下方放置 UV 區塊。數字與文字等級可由 VoiceOver 讀出，色條輔助辨識。一句防曬建議按 HKO 分級調整。原實況卡上的 UV 移至此區塊。只有日間有效觀測可被標為現在。連線失敗顯示獨立錯誤，過期值隱藏。
- 使用現有 `weather_cache` 鍵 `hko-uv-15min`。頁面可見才檢查，備援自動和手動請求間隔至少 15 分鐘，夜間跳到下一次 07:00 窗口。前台恢復檢查快取，同一來源併發合併，背景取消請求。兩種格式沿用同一 12 秒總超時，涵蓋回應體。UV 失敗與現時天氣、警告、預報分離。
- 新增 `src/weather-uv.ts`、`scripts/fixtures/hko/uv-202612021800.csv` 及共用回歸 `scripts/test-weather-observations.cjs`。調整 `src/weather.ts`、`src/weather-data.ts`、`src/weather-hooks.ts`、`src/app/weather.tsx`、`src/i18n.ts` 及路線圖。

## 驗證與發布待辦

6C 實作後先執行 TypeScript 及 UV 定向 **3／3 PASS**，再開始 6D。最終天氣定向含 timestamped rhrread 避免重複請求測試，結果 **8／8 PASS**。完整驗證與共同人工清單見 [6D 報告](PHASE-6D-HKO-REGIONAL-TEMPERATURES.md)。

白天用官方同時段 15 分鐘資料核對當前數字、等級、HKT 時間與防曬建議，抽查真實 0。晚上確認 18:00 舊值不延續到夜間，隔天開放後確認恢復。繁中、英文、最大字級及 VoiceOver 真機測試仍待完成。

發布前統一披露天氣詳情向現有 `data.weather.gov.hk` 主機補充有效時段的 UV CSV GET、SQLite 本機快取及 HKO 來源。請求不帶 GPS、帳戶或搜尋參數。更新雙語隱私政策、資料來源頁、官網及商店說明時依實際資料流確認是否涉及 App Privacy 問卷變更。
