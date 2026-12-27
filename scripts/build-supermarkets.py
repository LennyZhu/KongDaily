"""Build the standalone ODbL directory from an HK-only Overpass response (optional file argument)."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

query = '[out:json][timeout:35];area["ISO3166-1"="HK"][boundary=administrative]->.hk;nwr["shop"="supermarket"](area.hk);out center;'
if len(sys.argv) > 1:
    data = json.loads(Path(sys.argv[1]).read_bytes())
else:
    request = Request('https://overpass-api.de/api/interpreter?' + urlencode({'data': query}),
                      headers={'User-Agent': 'KongDaily/1.6 (offline directory)'})
    with urlopen(request, timeout=55) as response:
        data = json.load(response)
if data.get('remark') or not data['osm3s'].get('timestamp_areas_base'):
    raise ValueError('Incomplete or non-area response')

# Opt in grocery chains and explicit supermarket names only. Some telecom,
# convenience and furniture shops are incorrectly tagged shop=supermarket.
include = re.compile(r'超[級级]?市|supermarket|wellcome|惠康|百佳|park\s*(?:n|&)\s*shop|fusion|taste|international|market place|jasons|city.?super|aeon|一田|yata|don don donki|佳[寶宝]|kai bo|u.?select|華潤|华润|家興|ds groceries|fresh 新鮮生活|3hreesixty|marks & spencer food|great & food hall|^gourmet$|^freshmart', re.I)
exclude = re.compile(r'冷凍食品|便利店|HKBN|PRICERITE|O2O Shop|Taste of Love', re.I)
records = {}
for item in data['elements']:
    tags = item['tags']
    raw = (tags.get('name') or tags.get('brand') or '').strip()
    if (tags.get('shop') != 'supermarket' or not include.search(raw) or exclude.search(raw)
            or tags.get('access') in ('no', 'private') or tags.get('disused') == 'yes'):
        continue
    point = item.get('center', item)
    lat, lon = point['lat'], point['lon']
    key = f"{item['type']}/{item['id']}"
    if not (22.12 <= lat <= 22.59 and 113.82 <= lon <= 114.46) or key in records:
        raise ValueError(key)
    zh = tags.get('name:zh-Hant') or tags.get('name:zh')
    en = tags.get('name:en')
    record = dict(officialId=key, coordinate=dict(latitude=lat, longitude=lon),
                  name={'zh-HK': zh or raw, 'en': en or raw},
                  aliases={'zh-HK': '超市 超級市場 ' + raw, 'en': 'Supermarket ' + tags.get('brand', raw)})
    street = tags.get('addr:street')
    address = tags.get('addr:full') or ' · '.join(filter(None, [
        tags.get('addr:housename'), ' '.join(filter(None, [tags.get('addr:housenumber'), street])) if street else None]))
    if address:
        record['address'] = {'zh-HK': address, 'en': address}
    records[key] = record
if len(records) < 300:
    raise ValueError('Unexpectedly small directory')
snapshot = dict(attribution='© OpenStreetMap contributors', licence='https://opendatacommons.org/licenses/odbl/1-0/',
                timestamp=data['osm3s']['timestamp_osm_base'], records=list(records.values()))
output = Path(__file__).resolve().parents[1] / 'assets/data/osm-supermarkets.json'
output.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf-8')
print(len(records), 'supermarkets,', sum('address' in r for r in records.values()), 'with address fields')
