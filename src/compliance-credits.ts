import { hkkfPreviewEnabled } from './hkkf-preview';
import type { ComplianceLocale, ComplianceSection } from './compliance-content';
import { getExplorePlace, homeFeaturedPlaceIds } from './explore-places';
import { messages, type Messages } from './i18n';
import { lightRailSource } from './light-rail-static';
import { mtrSource } from './mtr-static';
import { regionalDatasetUrl } from './weather-regional';
import { uvDatasetUrl } from './weather-uv';
import { mtrBusSource } from './mtr-bus-static';
import photoCredits from '../assets/explore/photos/attribution.json';
import nobleHashes from '../assets/licenses/noble-hashes.json';
import restaurantMetadata from '../assets/data/fehd-restaurants-manifest.json';

const text = (zh: string, en: string) => ({ 'zh-HK': zh, en });
const source = (url: string, zh: string, en = zh) => ({ url, label: text(zh, en) });
const railwayText = (select: (copy: Messages) => string) => text(select(messages['zh-HK']), select(messages.en));
const railwayAttribution = railwayText((copy) => copy.mtr.attribution);
const forecastDisclaimer = railwayText((copy) => copy.mtr.forecastDisclaimer);

const explorePhotoCredits = Object.entries(photoCredits).map(([id, credit]) => {
  const place = getExplorePlace(id);
  const dimensions = credit.processing.pixels.join(' × ');
  const crop = credit.processing.cropPixels;
  const catalogueTitle = place?.title ?? text(credit.title, credit.title);
  const attribution = 'creditLine' in credit ? credit.creditLine : text(credit.author, credit.author);
  return {
    id,
    title: text(`${catalogueTitle['zh-HK']} · 照片`, `${catalogueTitle.en} · Photo`),
    paragraphs: [
      text(`《${credit.title}》由 ${attribution['zh-HK']} 拍攝。授權：${credit.license}。`,
        `“${credit.title}” by ${attribution.en}. Licence: ${credit.license}.`),
      'summary' in credit.processing ? credit.processing.summary : crop
        ? text(`隨 App 提供的照片取原圖上方的山脊，縮放至 ${dimensions} 並重新壓縮。首頁卡片另加漸層。`,
          `The bundled photo is cropped to the upper ridgeline, resized to ${dimensions} and recompressed. The Home card adds a gradient.`)
        : text(`隨 App 提供 ${dimensions} 的 JPEG 版本，已重新壓縮。列表和詳情按版框裁切顯示。`,
          `The bundled ${dimensions} JPEG was recompressed. The list and detail views crop the display to fit their frames.`),
      ...('notice' in credit ? [credit.notice] : []),
    ],
    links: [
      source(credit.sourcePage, '原作與攝影者', 'Original work and photographer'),
      source(credit.licenseUrl, '授權及使用條款', 'Licence and usage terms'),
      ...('independentOriginalUrl' in credit ? [source(credit.independentOriginalUrl, '下載 Commons 原圖', 'Download original from Commons')] : []),
      ...('originalPublication' in credit ? [source(credit.originalPublication, '原始發佈頁', 'Original publication')] : []),
    ],
  };
});

const sourceGroups = [
  {
    id: 'supermarkets', title: text('超級市場', 'Supermarkets'),
    paragraphs: [text('© OpenStreetMap contributors。獨立超市名錄按 ODbL 1.0 提供。社群標記未涵蓋所有分店，位置未必是入口。資料經篩選及格式整理，可免費下載或透過支援電郵索取。',
      '© OpenStreetMap contributors. The separate supermarket directory is available under ODbL 1.0. Community coverage is partial and points may differ from entrances. The filtered and reformatted data is free to download or request by email.')],
    links: [source('https://www.openstreetmap.org/copyright', 'OpenStreetMap'), source('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL 1.0'),
      source('https://kongdaily-site.vercel.app/data/osm-supermarkets-2026-12-27.json', '下載超級市場名錄 · JSON · 2026-12-27', 'Download supermarket directory · JSON · 2026-12-27')],
  },
  {
    id: 'restaurants', title: text('持牌食肆名錄', 'Licensed restaurant directory'),
    paragraphs: [
      text('餐廳資料由香港特別行政區政府食物環境衞生署經 DATA.GOV.HK 及空間數據共享平台提供。資料及其知識產權屬政府及相關機構。',
        'Restaurant data is provided by the Food and Environmental Hygiene Department, HKSAR Government, via DATA.GOV.HK and CSDI Portal. Data and intellectual property rights belong to the Government and relevant organisations.'),
      text(`隨 App 提供的離線持牌食肆名錄日期為 ${restaurantMetadata.snapshotDate}；空間資料修訂日期為 ${restaurantMetadata.spatialRevisionDate}。牌照紀錄不代表餐廳目前正在營業；名稱、地址、牌照和位置可能其後變更。沒有可靠座標的紀錄只供文字搜尋及詳情查看。`,
        `The bundled offline licence directory is dated ${restaurantMetadata.snapshotDate}; spatial data was revised on ${restaurantMetadata.spatialRevisionDate}. A licence record does not indicate that a restaurant is open now. Names, addresses, licences and locations may change. Records without verified coordinates support text search and details only.`),
      text('個別餐廳的位置參考同一舖位的回收點。相關資料由香港特別行政區政府環境保護署經 DATA.GOV.HK 及空間數據共享平台提供，知識產權屬政府及相關機構。',
        'Some locations use collection points in the same shop, supplied by the Environmental Protection Department, HKSAR Government, via DATA.GOV.HK and CSDI Portal. Intellectual property rights belong to the Government and relevant organisations.'),
      text('部分樓宇座標來自香港特別行政區政府數字政策辦公室經 DATA.GOV.HK 提供的地址查找服務，知識產權屬政府及相關機構。',
        'Some building coordinates come from the Digital Policy Office, HKSAR Government, via the Address Lookup Service on DATA.GOV.HK. Intellectual property rights belong to the Government and relevant organisations.'),
      text('餐廳搜尋及距離計算於裝置進行，不向食環署傳送你的位置、搜尋字詞或收藏。系統地圖導航由你主動開啟。',
        'Restaurant search and distance calculations run on device. Your location, queries and saved restaurants are not sent to FEHD. System map directions are opened only at your request.'),
    ],
    links: [source('https://data.gov.hk/tc-data/dataset/hk-fehd-fehdlmis-restaurant-licences', '食環署開放數據', 'FEHD open data'),
      source('https://data.gov.hk/en-data/dataset/hk-dpo-als_01-als', '數字政策辦公室地址查找服務', 'DPO Address Lookup Service'),
      source('https://data.gov.hk/en-data/dataset/hk-epd-recycteam-waste-less-recyclable-collection-points-data', '環保署回收點資料', 'EPD collection points'),
      source('https://portal.csdi.gov.hk/geoportal/?datasetId=fehd_rcd_1630036390312_58893', 'CSDI 空間資料', 'CSDI spatial data'),
      source('https://data.gov.hk/tc/terms-and-conditions', 'DATA.GOV.HK 使用條款', 'DATA.GOV.HK terms'),
      source('https://portal.csdi.gov.hk/csdi-webpage/doc/TNC', 'CSDI 使用條款', 'CSDI terms')],
  },
  {
    id: 'special-traffic-news', title: text('特別交通消息', 'Special Traffic News'),
    paragraphs: [text('消息由香港特別行政區政府運輸署經 DATA.GOV.HK 提供，知識產權屬政府及相關機構。KongDaily 按官方狀態呈現，不自行判斷事故嚴重程度或恢復情況。',
      'Messages are supplied by the Transport Department, HKSAR Government, via DATA.GOV.HK. Intellectual property rights belong to the Government and relevant organisations. KongDaily presents official statuses without inferring incident severity or recovery.'),
    text('消息及已讀判斷於裝置處理；附近篩選只使用已取得的參考位置，不向消息接口傳送位置。官方消息內若含表格，可能需開啟官方網站查看。',
      'News and read status are processed on device. Nearby filtering reuses an obtained reference location without sending it to the news endpoint. Tables may require viewing the official website.')],
    links: [source('https://data.gov.hk/tc-data/dataset/hk-td-tis_19-special-traffic-news-v2', '運輸署開放數據集', 'Transport Department open dataset'),
      source('https://data.gov.hk/tc/terms-and-conditions', 'DATA.GOV.HK 使用條款', 'DATA.GOV.HK terms')],
  },
  {
    id: 'mtr-bus', title: text('港鐵巴士及接駁巴士', 'MTR Bus and feeder buses'),
    paragraphs: [railwayAttribution,
      text(`離線路線及站點資料更新日期：${mtrBusSource.updatedOn}。資料源自官方 CSV，走線與方向保持原有身份；資料快照不保證當下有服務。`,
        `Offline route and stop data updated ${mtrBusSource.updatedOn}. The official CSV supplies each route variant and direction. A listed route does not guarantee service at the time of travel.`),
      text('預報由港鐵官方服務提供。首站顯示預計開出時間；時間表預報會另作標示。KongDaily 為獨立應用程式，署名不代表港鐵或政府認可。',
        'The official MTR feed supplies estimates. First stops show estimated departures; scheduled estimates are labelled. KongDaily is independent; attribution does not imply endorsement by MTR or the Government.'),
    ],
    links: [source(mtrBusSource.dataset, '港鐵巴士路線及站點 · DATA.GOV.HK', 'MTR Bus routes and stops · DATA.GOV.HK'),
      source('https://data.gov.hk/en-data/dataset/mtr-mtr_bus-mtr-bus-eta-data', '港鐵巴士預報 · DATA.GOV.HK', 'MTR Bus estimates · DATA.GOV.HK')],
  },
  {
    id: 'bus',
    title: text('巴士路線、站點及到站時間', 'Bus routes, stops and arrivals'),
    paragraphs: [
      text('巴士服務限制及時間表取自運輸署經 DATA.GOV.HK 提供的路線 XML 及 GTFS 資料。App 可從 KongDaily 網站取得更新。資料知識產權屬政府及相關機構。時間表是總站開出時間，不是目前站點的到站預報；實際服務以營辦商安排為準。',
        'Bus service notes and timetables use Transport Department route XML and GTFS data via DATA.GOV.HK. The app can retrieve updates from the KongDaily website. Intellectual property rights belong to the Government and relevant organisations. Timetables show departures from the terminus, not arrivals at your stop. Services are subject to operator arrangements.'),
      text('路線、站點及到站資料來自九巴／龍運、城巴及新大嶼山巴士的官方資料服務。離線站點與站序索引由相關官方資料整理。資料權利屬香港特別行政區政府及相關營辦商。',
        'Route, stop and arrival information comes from the official KMB and Long Win, Citybus, and New Lantao Bus feeds. The offline stop and route–stop indexes are derived from these sources. Rights belong to the Hong Kong SAR Government and the relevant operators.'),
      text('成人標準車費源自香港特別行政區政府運輸署經 DATA.GOV.HK 發布的公共交通路線及收費資料。資料知識產權屬政府及相關機構。實際收費以營辦商最新公布為準。',
        'Standard adult fares come from the Transport Department, Hong Kong SAR Government, via DATA.GOV.HK. The Government and relevant organisations own the intellectual property rights. Check the operator for current fares.'),
    ],
    links: [
      source('https://data.gov.hk/tc-data/dataset/hk-td-tis_14-routes-fares-xml', '巴士路線及服務分類 · 運輸署', 'Bus routes and service categories · Transport Department'),
      source('https://data.gov.hk/tc-data/dataset/hk-td-tis_11-pt-headway-en', '巴士服務時間表 · 運輸署 GTFS', 'Bus timetables · Transport Department GTFS'),
      source('https://data.gov.hk/en-data/dataset/hk-td-tis_21-etakmb', '九巴及龍運 · DATA.GOV.HK', 'KMB and Long Win · DATA.GOV.HK'),
      source('https://data.gov.hk/en-data/dataset/ctb-eta-transport-realtime-eta', '城巴 · DATA.GOV.HK', 'Citybus · DATA.GOV.HK'),
      source('https://data.gov.hk/en-data/dataset/nlb-bus-nlb-bus-service-v2', '新大嶼山巴士 · DATA.GOV.HK', 'New Lantao Bus · DATA.GOV.HK'),
      source('https://data.gov.hk/en-data/dataset/hk-td-tis_14-routes-fares-xml', '運輸署車費資料 · DATA.GOV.HK', 'Transport Department fares · DATA.GOV.HK'),
    ],
  },
  {
    id: 'green-minibus',
    title: text('綠色專線小巴路線、站點及到站預報', 'Green minibus routes, stops and arrivals'),
    get paragraphs() {
      const { source: { capturedOn } } = require('../assets/data/gmb-nearby.json') as typeof import('../assets/data/gmb-nearby.json');
      return [
        text('運輸署經 DATA.GOV.HK 提供路線目錄及到站預報。KongDaily 的離線附近索引源自運輸署公共交通路線及收費 GeoJSON，並以官方到站預報路線目錄及空間數據共享平台的路線方向圖層核對。',
          'The Transport Department provides the route catalogue and arrival predictions via DATA.GOV.HK. KongDaily derives its offline Nearby index from the department’s public transport routes and fares GeoJSON and checks it against the official ETA route catalogue and CSDI Portal direction layer.'),
        text(`離線索引擷取日期：${capturedOn}（香港時間）。資料知識產權屬香港特別行政區政府及相關機構。KongDaily 為獨立應用程式，資料署名不代表運輸署認可。`,
          `Offline snapshot captured on ${capturedOn} (Hong Kong time). The Hong Kong SAR Government and relevant organisations own the intellectual property rights in the data. KongDaily is an independent app. Attribution does not imply endorsement by the Transport Department.`),
      ];
    },
    links: [
      source('https://data.gov.hk/en-data/dataset/hk-td-sm_7-real-time-arrival-data-of-gmb', '運輸署小巴目錄及到站預報 · DATA.GOV.HK', 'Transport Department minibus catalogue and ETA · DATA.GOV.HK'),
      source('https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-geojson/resource/ede023b4-f470-4edf-b1a0-dc6713e6021e', '小巴站點及站序 GeoJSON · DATA.GOV.HK', 'Minibus stops and stop sequences (GeoJSON) · DATA.GOV.HK'),
      source('https://portal.csdi.gov.hk/server/rest/services/common/td_rcd_1697082463580_57453/FeatureServer/0', '運輸署小巴路線方向 · 空間數據共享平台', 'Transport Department minibus route directions · CSDI Portal'),
    ],
  },
  {
    id: 'mtr-offline',
    title: text('港鐵離線綫路及車站', 'Offline MTR lines and stations'),
    paragraphs: [
      railwayAttribution,
      railwayText((copy) => copy.mtr.offlineUpdated(mtrSource.resourceUpdatedOn)),
      railwayText((copy) => copy.mtr.disclaimer),
      railwayText((copy) => copy.mtr.racecourseSourceNote),
    ],
    links: [
      { url: mtrSource.resource, label: railwayText((copy) => copy.mtr.dataset) },
      { url: mtrSource.racecourseCodeSource, label: railwayText((copy) => copy.mtr.racecourseDictionary) },
      { url: mtrSource.racecourseHours, label: railwayText((copy) => copy.mtr.serviceHours) },
    ],
  },
  {
    id: 'light-rail-offline',
    title: text('輕鐵離線路線及車站', 'Offline Light Rail routes and stops'),
    paragraphs: [
      railwayAttribution,
      railwayText((copy) => copy.mtr.offlineUpdated(lightRailSource.resourceUpdatedOn)),
      railwayText((copy) => copy.lightRail.coverage),
    ],
    links: [{ url: lightRailSource.resource, label: railwayText((copy) => copy.lightRail.dataset) }],
  },
  {
    id: 'mtr-realtime',
    title: text('港鐵即時列車預報', 'Real-time MTR train predictions'),
    paragraphs: [railwayAttribution, forecastDisclaimer],
    links: [{
      url: 'https://data.gov.hk/en-data/dataset/mtr-data2-nexttrain-data/resource/103472ed-01be-4dda-92c6-30530dee022f',
      label: railwayText((copy) => copy.mtr.nextTrains.dataset),
    }],
  },
  {
    id: 'light-rail-realtime',
    title: text('輕鐵即時列車預報', 'Real-time Light Rail train predictions'),
    paragraphs: [railwayAttribution, forecastDisclaimer],
    links: [{
      url: 'https://data.gov.hk/en-data/dataset/mtr-lrnt_data-light-rail-nexttrain-data',
      label: railwayText((copy) => copy.lightRail.nextTrains.dataset),
    }],
  },
  {
    id: 'tram',
    title: text('香港電車', 'Hong Kong trams'),
    paragraphs: [
      text('離線路線及站點資料由香港特別行政區政府運輸署透過 DATA.GOV.HK 提供。相關知識產權屬政府及有關權利人。即時預報由香港電車提供，預報僅供參考；實際服務安排以營辦商公布為準。',
        'Offline routes and stops come from the Transport Department, Hong Kong SAR Government, via DATA.GOV.HK. Intellectual property rights belong to the Government and relevant rights holders. Hong Kong Tramways supplies live predictions for reference. Check the operator’s announcements for current service arrangements.'),
    ],
    links: [
      source('https://data.gov.hk/en-data/dataset/hk-td-tis_14-routes-fares-xml', '運輸署路線及收費資料 · DATA.GOV.HK', 'Transport Department routes and fares · DATA.GOV.HK'),
      source('https://www.hktramways.com/en/schedules-fares/', '香港電車官方資訊', 'Official Hong Kong Tramways information'),
    ],
  },
  {
    id: 'weather',
    title: text('天氣、預報及警告', 'Weather, forecasts and warnings'),
    paragraphs: [
      text('觀測、九天預報、警告摘要及詳細警告來自香港特別行政區政府香港天文台的開放數據。請查閱天文台的最新消息。',
        'Observations, nine-day forecasts, warning summaries and warning details come from Hong Kong Observatory open data. The Observatory is part of the Hong Kong SAR Government. Check its notices for the latest information.'),
    ],
    links: [
      source('https://www.hko.gov.hk/en/abouthko/opendata_intro.htm', '香港天文台開放數據', 'Hong Kong Observatory Open Data'),
      source('https://data.gov.hk/en-data/dataset/hk-hko-rss-current-weather-report', '最新天氣報告', 'Current weather report'),
      { url: uvDatasetUrl('en'), label: text('紫外線指數觀測', 'UV Index observations') },
      { url: regionalDatasetUrl('en'), label: text('分區氣溫觀測', 'Regional temperature observations') },
      source('https://data.gov.hk/en-data/dataset/hk-hko-rss-9-day-weather-forecast', '九天天氣預報', 'Nine-day weather forecast'),
      source('https://data.gov.hk/en-data/dataset/hk-hko-rss-weather-warning-summary', '天氣警告摘要', 'Weather warning summary'),
      source('https://data.gov.hk/en-data/dataset/hk-hko-rss-weather-warning-information', '天氣警告詳情', 'Weather warning information'),
    ],
  },
  {
    id: 'facilities',
    title: text('公廁、公園及寵物公園', 'Toilets, parks and pet parks'),
    paragraphs: [
      text('公廁資料由食物環境衞生署經 DATA.GOV.HK 發布。郊野公園廁所由漁農自然護理署提供。公園、寵物專用公園及寵物共享公園由康樂及文化事務署提供，後四項經空間數據共享平台發放。',
        'Public toilet data is published by the Food and Environmental Hygiene Department via DATA.GOV.HK. The Agriculture, Fisheries and Conservation Department provides country park toilet data. The Leisure and Cultural Services Department provides park, dog and pet garden, and inclusive pet park data. These latter datasets are distributed via the Common Spatial Data Infrastructure Portal.'),
      text('資料的知識產權由香港特別行政區政府及相關機構擁有。版本和個別設施的服務提示可在「附近」查閱。',
        'The Hong Kong SAR Government and relevant organisations own the intellectual property rights in the data. See Nearby for snapshot dates and any notices for individual facilities.'),
    ],
    links: [
      source('https://data.gov.hk/en-data/dataset/hk-fehd-fehdlocatn-fehd-facility-and-service-locations/resource/00cb62a1-1ffc-4163-ac54-7703e5822041', '食環署設施（繁中）', 'FEHD facility data (Traditional Chinese)'),
      source('https://data.gov.hk/en-data/dataset/hk-fehd-fehdlocatn-fehd-facility-and-service-locations/resource/161df8ea-b91a-46bf-b703-817a1aadbdcb', '食環署設施（英文）', 'FEHD facility data (English)'),
      source('https://portal.csdi.gov.hk/csdi-webpage/dataset/afcd_rcd_1635136427551_29173', '漁護署郊野公園廁所', 'AFCD country park toilets'),
      source('https://www.hiking.gov.hk/news', '漁護署郊野公園設施消息', 'AFCD country park facility notices'),
      source('https://portal.csdi.gov.hk/csdi-webpage/dataset/lcsd_rcd_1629267205215_19292', '康文署公園資料', 'LCSD parks data'),
      source('https://portal.csdi.gov.hk/csdi-webpage/dataset/lcsd_rcd_1670384486075_71092', '康文署寵物專用公園', 'LCSD dog and pet gardens'),
      source('https://portal.csdi.gov.hk/csdi-webpage/dataset/lcsd_rcd_1670384557490_22821', '康文署寵物共享公園', 'LCSD inclusive parks for pets'),
      source('https://www.lcsd.gov.hk/en/facilities/otherinfo/petpark.html', '康文署寵物共享公園使用規則', 'LCSD inclusive pet park rules'),
    ],
  },
  {
    id: 'geometry',
    title: text('巴士路線折線', 'Bus route geometry'),
    paragraphs: [
      text('路線折線由香港特別行政區政府運輸署提供，經空間數據共享平台發放。KongDaily 只顯示已核實的路線對應。資料的知識產權由政府及相關機構擁有。',
        'Route geometry comes from the Transport Department, Hong Kong SAR Government, via the Common Spatial Data Infrastructure Portal. KongDaily displays only verified matches. Intellectual property rights belong to the Government and relevant organisations.'),
    ],
    links: [source('https://portal.csdi.gov.hk/csdi-webpage/dataset/td_rcd_1638844988873_41214', '運輸署巴士路線折線來源', 'Transport Department bus route dataset')],
  },
  {
    id: 'explore',
    title: text('精選探索、地點搜尋及地圖', 'Explore, place search and maps'),
    paragraphs: [
      text('精選探索的離線文字由 KongDaily 依個別場地管理者及政府機構公開資料整理。各地點詳情列出相應官方連結。線上地點搜尋由地政總署提供。App 內地圖由 Apple MapKit 提供。',
        'KongDaily’s offline Explore guides are based on public information from venue operators and government departments. Each guide links to its relevant official sources. The Lands Department supplies online place search, and Apple MapKit supplies in-app maps.'),
    ],
    links: [source('https://data.gov.hk/en-data/dataset/hk-landsd-openmap-development-location-search-api', '地政總署地點搜尋服務', 'Lands Department Location Search API')],
  },
  {
    id: 'terms',
    title: text('開放數據使用條款', 'Open data terms'),
    paragraphs: [
      text('各資料來源適用其公布的條款。刊載機構及來源供查閱。',
        'Each source is subject to its published terms. Provider details are listed so you can consult the original sources.'),
      text('KongDaily 由獨立開發者營運。香港鐵路有限公司及香港特別行政區政府在此僅作資料來源署名。',
        'KongDaily is operated by an independent developer. MTR Corporation Limited and the Hong Kong SAR Government are credited here solely as data sources.'),
    ],
    links: [
      source('https://data.gov.hk/tc/terms-and-conditions', 'DATA.GOV.HK 使用條款', 'DATA.GOV.HK terms'),
      source('https://static.csdi.gov.hk/csdi-webpage/doc/TNC', '空間數據共享平台使用條款', 'CSDI Portal terms'),
    ],
  },
  ...explorePhotoCredits,
  {
    id: 'other-photos',
    title: text('首頁維港與西九照片', 'Home photos of Victoria Harbour and West Kowloon'),
    paragraphs: [
      text('維港照片由 Kevin Huynh 拍攝，來自 Pexels。西九照片由 Jeanne Rose Gomez 拍攝，來自 Unsplash。',
        'The Victoria Harbour photograph is by Kevin Huynh via Pexels. The West Kowloon photograph is by Jeanne Rose Gomez via Unsplash.'),
    ],
    links: [
      source('https://www.pexels.com/photo/hong-kong-skyline-across-victoria-harbour-34127349/', '維港照片原作', 'Victoria Harbour original'),
      source('https://www.pexels.com/license/', 'Pexels 授權', 'Pexels licence'),
      source('https://unsplash.com/photos/a-boat-is-in-the-water-with-a-city-in-the-background-f4TcefPunWg', '西九照片原作', 'West Kowloon original'),
      source('https://unsplash.com/license', 'Unsplash 授權', 'Unsplash licence'),
    ],
  },
  {
    id: 'opencc-search',
    title: text('離線簡繁搜尋 · OpenCC', 'Offline Chinese search · OpenCC'),
    get paragraphs() {
      const notices = require('../assets/licenses/opencc-js.json') as typeof import('../assets/licenses/opencc-js.json');
      return [
        text('搜尋匹配使用 opencc-js 1.4.2（The nk2028 Project，MIT）及其 opencc-data 衍生字典（Apache-2.0）。轉換在裝置離線執行，不改動官方名稱或介面語言。以下保留原始授權與第三方聲明。',
          'Search matching uses opencc-js 1.4.2 (The nk2028 Project, MIT) and its dictionaries derived from opencc-data (Apache-2.0). Conversion runs offline on your device and does not change official names or the interface language. Original licence and third-party notices follow.'),
        text(notices.codeLicense, notices.codeLicense),
        text(notices.dictionaryNotice, notices.dictionaryNotice),
      ];
    },
    links: [source('https://github.com/nk2028/opencc-js/tree/v1.4.2', 'OpenCC 原始碼與授權', 'OpenCC source and licences')],
  },
];

export function getComplianceCredits(locale: ComplianceLocale, photo?: string | string[]): readonly ComplianceSection[] {
  const photoId = photo === 'dragons-back' ? homeFeaturedPlaceIds.dragon : photo;
  const selected = explorePhotoCredits.find(({ id }) => id === photoId);
  const groups = selected ? [selected, ...sourceGroups.filter(({ id }) => id !== selected.id)] : sourceGroups;
  const visible = [...groups, {
    id: 'noble-hashes', title: text('巴士時間表檔案驗證 · MIT', 'Bus timetable file verification · MIT'),
    paragraphs: [text(`時間表檔案使用 @noble/hashes ${nobleHashes.version} 核對 SHA-256。`,
      `Timetable files are checked using SHA-256 with @noble/hashes ${nobleHashes.version}.`),
      text(nobleHashes.license, nobleHashes.license)],
    links: [source('https://github.com/paulmillr/noble-hashes', '@noble/hashes')],
  }, { id: 'td-ferries', title: text('專營及持牌渡輪', 'Franchised and licensed ferries'),
    paragraphs: [text('船舶抵達預報來自 DATA.GOV.HK，相關知識產權屬新渡輪服務有限公司。查看支援航線時，裝置把航向代碼傳送至新渡輪以查詢預報。預報不代表可登船時間。',
      'Vessel arrival forecasts via DATA.GOV.HK. Rights belong to Sun Ferry Services Company Limited. Your device sends Sun Ferry a public direction code to request forecasts for supported routes. Arrival forecasts are not boarding times.'),
      text('航線、碼頭、參考票價及計劃班次由香港特別行政區政府運輸署經 DATA.GOV.HK 提供，大廟灣碼頭位置來自地政總署。知識產權屬政府及相關機構。實際服務以營辦商公布為準。',
      'Routes, piers, indicative fares and schedules from the Transport Department via DATA.GOV.HK. Joss House Bay pier location from the Lands Department. Rights belong to the HKSAR Government and relevant organisations. Check operator announcements.')],
    links: [source('https://data.gov.hk/en-data/dataset/sunferry-eta-eta','新渡輪抵達預報','Sun Ferry arrivals'),
      source('https://data.gov.hk/en-data/dataset/hk-td-tis_11-pt-headway-en','運輸署 GTFS','Transport Department GTFS'),
      source('https://www.td.gov.hk/tc/transport_in_hong_kong/public_transport/ferries/service_details/index.html','渡輪服務','Ferry services'),
      source('https://data.gov.hk/en-data/dataset/hk-landsd-openmap-development-location-search-api','地政總署','Lands Department')] },
    ...(hkkfPreviewEnabled ? [{ id: 'hkkf-preview', title: text('港九小輪', 'HKKF'),
    paragraphs: [railwayText(c => c.ferry.attribution), railwayText(c => c.ferry.previewTerms)],
    links: [source('https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data', 'DATA.GOV.HK'),
      source('https://www.hkkfeta.com/datagovhk/HKKF_ETA_API_Specification.pdf', 'API'),
      source('https://data.gov.hk/en/terms-and-conditions', 'DATA.GOV.HK 使用條款', 'DATA.GOV.HK terms'),
      source('https://hkkf.com.hk/en/hkkf-digital-services-terms-and-privacy-policy/', '營辦商條款', 'Operator terms')] }] : [])];
  return visible.map(({ id, title, paragraphs, links }) => ({
    id,
    title: title[locale],
    paragraphs: paragraphs.map((paragraph) => paragraph[locale]),
    links: links.map(({ url, label }) => ({ url, label: label[locale] })),
  }));
}
