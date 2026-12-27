#!/usr/bin/env python3
"""Download/verify FEHD bilingual licences and CSDI geometry; build a separate offline query asset.

Never opens the KongDaily user database. Use --input-dir to rebuild from saved official responses.
"""
import argparse
from collections import Counter
from datetime import date, datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile
import unicodedata
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DATASET = 'https://data.gov.hk/tc-data/dataset/hk-fehd-fehdlmis-restaurant-licences'
PORTAL = 'https://portal.csdi.gov.hk'
BASE = PORTAL + '/server/rest/services/common/fehd_rcd_1630036390312_58893/FeatureServer/0'
URLS = {
    'restaurants-en.xml': 'https://www.fehd.gov.hk/english/licensing/license/text/LP_Restaurants_EN.XML',
    'restaurants-tc.xml': 'https://www.fehd.gov.hk/tc_chi/licensing/license/text/LP_Restaurants_TC.XML',
    'restaurants.geojson': PORTAL + '/csdi-webpage/file-api?dataset_id=fehd_rcd_1630036390312_58893&format=geojson&layer_name=FEHD_RL',
    'restaurant-count.json': BASE + '/query?where=1%3D1&returnCountOnly=true&f=json',
    'restaurant-ids.json': BASE + '/query?where=1%3D1&returnIdsOnly=true&f=json',
    'restaurant-sample.json': BASE + '/query?where=OBJECTID%3D1&outFields=*&outSR=4326&f=json',
    'restaurant-layer.json': BASE + '?f=json',
    'csdi-metadata.html': PORTAL + '/csdi-webpage/metadata/fehd_rcd_1630036390312_58893/html',
}
TYPES = {'RL', 'RR', 'MR'}
SOURCE = 'fehd-restaurants'


def normalized(value):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', value or '')).strip().lower().replace('‘', "'").replace('’', "'")


# Reviewed public EPD collection points inside an identified restaurant.
# Preserve the FEHD licence, and retire the correction if the premises or point changes.
# CSDI epd_rcd_1630899452408_9505, cp_id 8352, 2026-12-27. Cross-check:
# https://www.mcdonalds.com.hk/find-a-restaurant/317/ (same shopping centre and unit).
POINT_REVIEWS = [{
    'licence': '2294805589', 'type': 'RL', 'name': '麥當勞餐廳',
    'address': '新界元朗 洪水橋田心路 洪福邨 洪福商場 地下1號鋪',
    'original': (22.434968, 113.995565), 'point': (22.436036, 113.997484),
    'epdId': '8352', 'reviewed': '2026-12-27',
}]

# DPO Address Lookup Service, GeoAddress + WGS84 premises point (not shop entrance).
# https://data.gov.hk/en-data/dataset/hk-dpo-als_01-als
POINT_REVIEWS += [
    {
        'licence': '3117801351', 'type': 'RR', 'name': 'Pool Bar',
        'address': '香港大嶼山東涌怡東路9號 香港東涌世茂喜來登酒店三樓(B部份)',
        'original': (22.311768, 114.043332), 'point': (22.29566, 113.94629),
        'geoAddress': '1250717433T20200527', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2218819090', 'type': 'RL', 'name': 'The Opposites',
        'address': '香港中環荷李活道49號 鴻豐商業中心地下低層',
        'original': (22.28275, 114.148252), 'point': (22.28278, 114.1531),
        'geoAddress': '3381815989T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2251810254', 'type': 'RL', 'name': '大快活快餐',
        'address': '九龍觀塘成業街7號 東廣場1樓101-103 & 105-107鋪',
        'original': (22.315782, 114.22309), 'point': (22.31092, 114.22631),
        'geoAddress': '4136219106P20100305', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2251810971', 'type': 'RL', 'name': 'GROVE',
        'address': '九龍觀塘巧明街98號THE ANGLE地下G27及G29號舖',
        'original': (22.321422, 114.168159), 'point': (22.31277, 114.22125),
        'geoAddress': '4084019311P20230519', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2252809220', 'type': 'RL', 'name': 'Goobne',
        'address': '九龍啟德協調道2號 AIRSIDE 5樓L510號鋪',
        'original': (22.328158, 114.194181), 'point': (22.3308, 114.19804),
        'geoAddress': '3844921306P20230601', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2252809275', 'type': 'RL', 'name': '千両/ Kagura',
        'address': '九龍啟德協調道2號 AIRSIDE 2樓 L206 & L207舖',
        'original': (22.324608, 114.199048), 'point': (22.3308, 114.19804),
        'geoAddress': '3844921306P20230601', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2252809284', 'type': 'RL', 'name': 'GOOCA',
        'address': '九龍啟德協調道2號 AIRSIDE 1樓L117號鋪',
        'original': (22.328414, 114.193578), 'point': (22.3308, 114.19804),
        'geoAddress': '3844921306P20230601', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2252809433', 'type': 'RL', 'name': '湊湊・茶米茶',
        'address': '九龍啟德協調道 2 號AIRSIDE 6樓 L603號舖',
        'original': (22.323801, 114.196348), 'point': (22.3308, 114.19804),
        'geoAddress': '3844921306P20230601', 'reviewed': '2026-12-27',
    },
    {
        'licence': '3152804603', 'type': 'RR', 'name': 'GELATO PIQUE CAFE',
        'address': '九龍啟德協調道2號 AIRSIDE 3樓L306-307 A部份',
        'original': (22.318923, 114.184287), 'point': (22.3308, 114.19804),
        'geoAddress': '3844921306P20230601', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2261821835', 'type': 'RL', 'name': '江月薈',
        'address': '九龍尖沙咀廣東道122-126號中港中心17樓',
        'original': (22.313734, 114.169815), 'point': (22.29956, 114.16869),
        'geoAddress': '3542517847T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '3862815306', 'type': 'RL', 'name': '沙嗲王',
        'address': '九龍旺角彌敦道655號3樓',
        'original': (22.310601, 114.171203), 'point': (22.31851, 114.16928),
        'geoAddress': '3548619945T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '3162806620', 'type': 'RR', 'name': '霸王茶姬奧海城店',
        'address': '九龍海庭道18號奧海城2期地下高層UG17號鋪',
        'original': (22.320272, 114.15798), 'point': (22.31646, 114.16276),
        'geoAddress': '3481419718T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2291804071', 'type': 'RL', 'name': '集成',
        'address': '新界葵涌大窩口道15號大窩口邨商業/停車場大樓 (又稱大窩口商業中心1座)2樓C15號',
        'original': (22.36773, 114.130905), 'point': (22.36836, 114.12371),
        'geoAddress': '3079225467T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2292806001', 'type': 'RL', 'name': '金鳳大餐廳',
        'address': '新界荃灣青山公路388號地下G1鋪',
        'original': (22.36699, 114.073526), 'point': (22.37542, 114.11312),
        'geoAddress': '2970226249P20050527', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2293802608', 'type': 'RL', 'name': '富臨酒家',
        'address': '新界屯門海榮路22號屯門中央廣場1樓',
        'original': (22.414226, 113.975932), 'point': (22.38125, 113.97177),
        'geoAddress': '1514526907T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '3196800841', 'type': 'RR', 'name': '仁和堂龜苓膏專門店',
        'address': '新界粉嶺皇后山邨皇后山商場地下30號鋪',
        'original': (22.491683, 114.141469), 'point': (22.50364, 114.15727),
        'geoAddress': '3425140446T20220104', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2297809713', 'type': 'RL', 'name': '潮庭 / 美中·鴨子',
        'address': '新界沙田大圍車公廟路18號圍方5樓501號舖',
        'original': (22.372249, 114.174383), 'point': (22.37303, 114.17959),
        'geoAddress': '3654825983P20230217', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2298807866', 'type': 'RL', 'name': '椰林閣',
        'address': '新界西貢將軍澳欣景路 8 號新都城中心二期第一層 1015 號舖',
        'original': (22.309141, 114.262215), 'point': (22.32325, 114.25771),
        'geoAddress': '4459620473T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2298805851', 'type': 'RL', 'name': '農耕記 ‧ 湖南土菜',
        'address': '新界西貢將軍澳重華路8號東港城第1層112號鋪',
        'original': (22.322653, 114.249348), 'point': (22.31577, 114.2658),
        'geoAddress': '4543019645T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2298807015', 'type': 'RL', 'name': '壽司郎(將軍澳廣場店)',
        'address': '新界將軍澳唐德街1號將軍澳廣場商業部份2樓 L2-12-17鋪',
        'original': (22.306909, 114.256784), 'point': (22.30826, 114.26276),
        'geoAddress': '4511718813T20050430', 'reviewed': '2026-12-27',
    },
    {
        'licence': '2298806003', 'type': 'RL', 'name': 'DAS BIER',
        'address': '新界將軍澳唐俊街28號海天晉第一層102號鋪',
        'original': (22.322653, 114.249348), 'point': (22.30367, 114.26131),
        'geoAddress': '4496818305T20171103', 'reviewed': '2026-12-27',
    },
    {
        'licence': '3161803235', 'type': 'RR', 'name': 'Fair Lady',
        'address': '九龍尖沙咀柯士甸路7-9號 煥利商業大廈地庫',
        'original': (22.303191, 114.168609), 'point': (22.30214, 114.17587),
        'geoAddress': '3616518133T20050430', 'reviewed': '2026-12-27',
    },
]


# Additional ALS matches checked by building / shopping centre phase.
# Keep exact original licence details and coordinates as guards on future refreshes.
with Path(__file__).with_name('restaurant-point-reviews.json').open(encoding='utf-8') as file:
    POINT_REVIEWS.extend(json.load(file))


def apply_point_reviews(db):
    applied = {}
    for review in POINT_REVIEWS:
        item = db.execute('SELECT id,payload FROM restaurants WHERE licence=?', (review['licence'],)).fetchone()
        if not item:
            continue
        index, payload = item
        row = json.loads(payload)
        if (row['officialType'] != review['type'] or row['name']['zh-HK'] != review['name']
                or row['address']['zh-HK'] != review['address'] or not row.get('coordinate')):
            continue
        old = row['coordinate']
        if (old['latitude'], old['longitude']) != tuple(review['original']):
            continue
        lat, lon = review['point']
        row['coordinate'] = {'latitude': lat, 'longitude': lon}
        key = 'geoAddress' if 'geoAddress' in review else 'epdId'
        row['coordinateReview'] = {key: review[key], 'reviewed': review['reviewed']}
        db.execute('UPDATE restaurants SET latitude=?,longitude=?,payload=? WHERE id=?',
                   (lat, lon, json.dumps(row, ensure_ascii=False, separators=(',', ':')), index))
        if db.execute('UPDATE restaurant_geo SET latitude=?,longitude=? WHERE id=? AND latitude=? AND longitude=?',
                      (lat, lon, index, *review['original'])).rowcount != 1:
            raise ValueError('Inconsistent restaurant spatial index')
        applied[review['licence']] = row['coordinateReview']
    return applied


def grams(text):
    # Search tokens are synthetic; never used as identities or passenger-facing text.
    result = set()
    for word in text.split():
        for i, char in enumerate(word):
            if '\u3400' <= char <= '\u9fff':
                result.add('g' + format(ord(char), 'x'))
            if i + 1 < len(word):
                result.add('g' + format(ord(char), 'x') + 'z' + format(ord(word[i+1]), 'x'))
    return ' '.join(sorted(result))


def feed(payload):
    if re.search(rb'<!\s*(DOCTYPE|ENTITY)', payload, re.I):
        raise ValueError('Unexpected XML definition')
    root = ET.fromstring(payload)
    if root.tag != 'DATA' or root.find('LPS') is None:
        raise ValueError('Invalid FEHD envelope')
    stamp = date.fromisoformat(root.findtext('GENERATION_DATE'))
    rows, counts = {}, Counter()
    labels = {n.get('ID'): n.text for n in root.findall('TYPE_CODE/CODE')}
    districts = {n.get('ID'): n.text for n in root.findall('DIST_CODE/CODE')}
    for n in root.find('LPS'):
        row = {e.tag: (e.text or '').strip() for e in n}
        identity = row['LICNO']
        if not re.fullmatch(r'\d{10}', identity) or identity in rows:
            raise ValueError('Missing or duplicate licence identity: ' + identity)
        counts[row['TYPE']] += 1
        if row['TYPE'] not in TYPES:
            continue
        if not row['SS'] or not row['ADR'] or row['DIST'] not in districts:
            raise ValueError('Missing name/address/district: ' + identity)
        date.fromisoformat(row['EXPDATE'])
        rows[identity] = row
    if not rows:
        raise ValueError('Empty licensed restaurant catalogue')
    return stamp.isoformat(), rows, counts, labels, districts


def build(input_dir, output_dir, acquired):
    raw = {name: (input_dir / name).read_bytes() for name in URLS}
    en_date, en, en_counts, en_types, en_districts = feed(raw['restaurants-en.xml'])
    zh_date, zh, zh_counts, zh_types, zh_districts = feed(raw['restaurants-tc.xml'])
    if en_date != zh_date or en.keys() != zh.keys() or en_counts != zh_counts:
        raise ValueError('Bilingual catalogues differ; retain previous asset and review')
    if en_date > acquired[:10]:
        raise ValueError('Snapshot is newer than acquisition')
    geo = json.loads(raw['restaurants.geojson'])
    layer = json.loads(raw['restaurant-layer.json'])
    ids = json.loads(raw['restaurant-ids.json'])['objectIds']
    count = json.loads(raw['restaurant-count.json'])['count']
    features = geo['features']
    text = re.sub(r'<[^>]+>', ' ', raw['csdi-metadata.html'].decode('utf-8'))
    revision = re.search(r'Date:\s+(\d{4}-\d{2}-\d{2})\s+Date type:\s+Date type code:\s+revision', text)
    if not revision:
        raise ValueError('Missing official spatial revision date')
    object_ids = [f['properties']['OBJECTID'] for f in features]
    if (geo['type'] != 'FeatureCollection' or geo['name'] != 'FEHD_RL'
            or len(features) != count or len(set(object_ids)) != count or set(object_ids) != set(ids)):
        raise ValueError('Incomplete/duplicate CSDI download (count/ID check failed)')
    if layer['sourceSpatialReference'].get('latestWkid') != 2326:
        raise ValueError('Unexpected source reference system')
    if geo.get('crs') and geo['crs']['properties']['name'] not in ['EPSG:4326', 'urn:ogc:def:crs:OGC:1.3:CRS84']:
        raise ValueError('Unexpected GeoJSON coordinate system')
    spatial = {}
    for f in features:
        p = f['properties']; licence = p['SEARCH02_EN']
        if licence != p['SEARCH02_TC'] or licence in spatial:
            raise ValueError('Ambiguous CSDI licence identity')
        spatial[licence] = f
    sample = json.loads(raw['restaurant-sample.json'])
    if sample['spatialReference']['wkid'] != 4326 or sample.get('exceededTransferLimit'):
        raise ValueError('Invalid official WGS84 cross-check')
    for item in sample['features']:
        actual = next(f for f in features if f['properties']['OBJECTID'] == item['attributes']['OBJECTID'])['geometry']['coordinates']
        if max(abs(actual[0]-item['geometry']['x']), abs(actual[1]-item['geometry']['y'])) > .000002:
            raise ValueError('WGS84 conversion differs from official query')
    rows, audit = [], Counter()
    for licence in sorted(en):
        e, z = en[licence], zh[licence]
        if any(e[k] != z[k] for k in ['TYPE', 'DIST', 'INFO', 'EXPDATE']):
            raise ValueError('Bilingual identity mismatch: ' + licence)
        if e['EXPDATE'] < en_date:
            audit['expiredAtSnapshot'] += 1
            continue
        row = {'source': SOURCE, 'officialId': licence, 'category': 'restaurants',
               'sourceUrl': DATASET, 'sourceName': {'zh-HK': '食物環境衞生署／空間數據共享平台', 'en': 'FEHD / CSDI Portal'},
               'officialType': e['TYPE'], 'typeName': {'zh-HK': zh_types[e['TYPE']], 'en': en_types[e['TYPE']]},
               'name': {'zh-HK': z['SS'], 'en': e['SS']}, 'address': {'zh-HK': z['ADR'], 'en': e['ADR']},
               'district': {'zh-HK': zh_districts[e['DIST']], 'en': en_districts[e['DIST']]},
               'updatedAt': en_date, 'licenceExpiry': e['EXPDATE']}
        f = spatial.get(licence)
        if not f:
            audit['missingSpatialLicence'] += 1
        else:
            p = f['properties']
            if (p['NSEARCH02_EN'] != e['TYPE'] or p['NSEARCH02_TC'] != z['TYPE']
                    or normalized(p['ADDRESS_EN']) != normalized(e['ADR']) or normalized(p['ADDRESS_TC']) != normalized(z['ADR'])):
                audit['spatialAddressOrTypeConflict'] += 1
            else:
                point = f.get('geometry')
                xy = point.get('coordinates', []) if point and point.get('type') == 'Point' else []
                if (len(xy) < 2 or not all(isinstance(v, (float, int)) and math.isfinite(v) for v in xy[:2])
                        or not (113.82 <= xy[0] <= 114.46 and 22.12 <= xy[1] <= 22.59)
                        or max(abs(float(p['LATITUDE'])-xy[1]), abs(float(p['LONGITUDE'])-xy[0])) > .000002):
                    audit['invalidCoordinate'] += 1
                else:
                    row['coordinate'] = {'latitude': xy[1], 'longitude': xy[0]}
                    audit['withCoordinate'] += 1
                if normalized(p['NSEARCH03_EN']) != normalized(e['SS']) or normalized(p['NSEARCH03_TC']) != normalized(z['SS']):
                    audit['updatedTradeNameSameLicenceAndAddress'] += 1
        rows.append(row)
    # Use the same installed T→S dictionary as App search; one offline batched conversion.
    strings = [[*r['name'].values(), *r['address'].values(), *r['district'].values()] for r in rows]
    converter = "const fs=require('node:fs'),c=require('opencc-js/t2cn').Converter({from:'hk',to:'cn'});process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8')).map(a=>a.map(c))));"
    folded = json.loads(subprocess.run(['node', '-e', converter], input=json.dumps(strings), capture_output=True, text=True, check=True, cwd=ROOT).stdout)
    output_dir.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=output_dir, suffix='.db'); os.close(handle)
    tmp = Path(name)
    try:
        db = sqlite3.connect(tmp)
        db.executescript('''PRAGMA page_size=4096;
          CREATE TABLE restaurants(id INTEGER PRIMARY KEY, licence TEXT NOT NULL UNIQUE, latitude REAL, longitude REAL,
            names TEXT NOT NULL, search_text TEXT NOT NULL, payload TEXT NOT NULL);
          CREATE VIRTUAL TABLE restaurant_search USING fts5(terms,content='',columnsize=0,detail=none);
          CREATE TABLE restaurant_geo(id INTEGER PRIMARY KEY,latitude REAL NOT NULL,longitude REAL NOT NULL);
          CREATE INDEX restaurant_coordinates ON restaurant_geo(latitude,longitude);
        ''')
        for index, (row, forms) in enumerate(zip(rows, folded), 1):
            originals = strings[index-1]
            names = '\n'.join(normalized(v) for v in [*originals[:2], *forms[:2]])
            search = '\n'.join(sorted({normalized(v) for v in [*originals, *forms]}))
            point = row.get('coordinate', {})
            compact = {k: v for k, v in row.items() if k not in ['source', 'category', 'sourceName', 'sourceUrl', 'typeName', 'updatedAt']}
            db.execute('INSERT INTO restaurants VALUES(?,?,?,?,?,?,?)', (index, row['officialId'], point.get('latitude'), point.get('longitude'), names, search, json.dumps(compact, ensure_ascii=False, separators=(',', ':'))))
            db.execute('INSERT INTO restaurant_search(rowid,terms) VALUES(?,?)', (index, grams(search)))
            if point:
                db.execute('INSERT INTO restaurant_geo VALUES(?,?,?)', (index, point['latitude'], point['longitude']))
        db.execute("INSERT INTO restaurant_search(restaurant_search) VALUES('optimize')")
        db.commit(); db.execute('VACUUM')
        with db:
            reviews = apply_point_reviews(db)
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('Snapshot integrity check failed')
        db.close()
        payload = tmp.read_bytes()
        source_digest = {n: hashlib.sha256(data).hexdigest() for n, data in raw.items()}
        manifest = {'format': 1, 'source': SOURCE, 'snapshotDate': en_date, 'spatialRevisionDate': revision.group(1), 'fetchedAt': acquired,
                    'recordCount': len(rows), 'coordinateCount': audit['withCoordinate'], 'bytes': len(payload),
                    'sha256': hashlib.sha256(payload).hexdigest(), 'datasetUrl': DATASET,
                    'sourceUrls': URLS, 'sourceHashes': source_digest, 'typeCounts': dict(en_counts),
                    'typeLabels': {key: {'zh-HK': zh_types[key], 'en': en_types[key]} for key in sorted(TYPES)},
                    'audit': {**dict(audit), 'spatialRecords': count, 'spatialOnlyExcluded': len(spatial.keys()-en.keys()),
                              'bilingualPairs': len(rows), 'duplicateLicences': 0},
                    'attribution': 'Data © HKSAR Government, Food and Environmental Hygiene Department and CSDI Portal. Derived offline directory; not live opening status.',
                    'terms': ['https://data.gov.hk/tc/terms-and-conditions', PORTAL + '/csdi-webpage/doc/TNC']}
        if reviews:
            manifest['coordinateReviews'] = reviews
        tmp.chmod(0o644)
        os.replace(tmp, output_dir / 'fehd-restaurants.db')
        manifest_path = output_dir / 'fehd-restaurants-manifest.json'
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n')
        return manifest
    finally:
        tmp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input-dir', type=Path, required=True)
    parser.add_argument('--download', action='store_true', help='Download official raw files into input-dir, no automatic retries')
    parser.add_argument('--fetched-at', default=datetime.now(timezone.utc).isoformat(timespec='seconds'))
    parser.add_argument('--output-dir', type=Path, default=ROOT / 'assets/data')
    args = parser.parse_args()
    if args.download:
        args.input_dir.mkdir(parents=True, exist_ok=True)
        for name, url in URLS.items():
            subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location', '--max-time', '40', '--output', str(args.input_dir/name), url], check=True)
    print(json.dumps(build(args.input_dir, args.output_dir, args.fetched_at), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
