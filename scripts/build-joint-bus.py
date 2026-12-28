#!/usr/bin/env python3
"""Offline TD crosswalk. Run after the direction snapshot with the same --cache-dir.
Add td-routes.xml and td-visits.xml from https://static.data.gov.hk/td/routes-fares-xml/
(ROUTE_BUS.xml and RSTOP_BUS.xml), plus td-geo.json from
https://static.data.gov.hk/td/routes-fares-geojson/JSON_BUS.json.
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from math import hypot
from pathlib import Path
import re
import unicodedata
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'assets/data'


def read(path):
    return json.loads(path.read_bytes())


def norm(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', s)).upper()


def distance(a, b):
    # Local metres, only a rejection guard in addition to TD aliases and sequence.
    return hypot((a[0]-b[0])*111200, (a[1]-b[1])*103000)


def alignment(td, visits, names):
    # Only one insertion/deletion permitted. Never project a numeric offset onto a boarding stop.
    delta = len(td) - len(visits)
    if abs(delta) > 1:
        return
    best = None
    for gap in (range(max(len(td), len(visits))) if delta else [-1]):
        left = td[:gap] + td[gap+1:] if delta == 1 else td
        right = visits[:gap] + visits[gap+1:] if delta == -1 else visits
        errors = [distance(row['point'], names[sid][2:4]) for row, (_, sid) in zip(left, right)]
        if sum(x <= 100 for x in errors) < len(errors)*0.80:
            continue
        score = (abs(delta), sum(min(x, 200) for x in errors))
        if best is None or score < best[0]:
            best = score, {r['seq']: v for r, v in zip(left, right)}
    return best


def terminal_label(s):
    return norm(s).replace('巿', '市').replace('(落客站)', '').replace('-巴士總站', '').replace('巴士總站', '').replace('游泳池', '泳池')


def match_sequence(td, kv, cv, aligned, kn, cn):
    # Direction needs both the destination and a monotone chain of common stops.
    end = td[-1]
    if any(distance(end['point'], name[2:4]) > 100 for name in (kn[kv[-1][1]], cn[cv[-1][1]])):
        return []
    labels = {terminal_label(s) for s in end['aliases']}
    # Reviewed terminal spellings only, guarded by TD stop ID and the operator stop ID.
    alternate = {('1146','CC0EA05EEADFA481'): '鑽石山站 荷里活廣場',
                 ('3027','82F73F339C0E0E45'): '堅尼地城(卑路乍灣)總站'}
    extra = alternate.get((end['id'],kv[-1][1]))
    if extra:
        labels.add(terminal_label(extra))
    for name in (kn[kv[-1][1]][0], cn[cv[-1][1]][0]):
        if terminal_label(name) not in labels:
            return []
    pairs = []
    for row in td:
        if row['seq'] not in aligned or row['pick'] not in ('2', '3') or len(row['aliases']) != 2:
            continue
        ks, kid = aligned[row['seq']]
        kname = kn[kid]
        if ks == kv[-1][0] or norm(kname[0]) != row['aliases'][0] or distance(kname[2:4], row['point']) > 80:
            continue
        hits = [(seq, sid) for seq, sid in cv if norm(cn[sid][0]) == row['aliases'][1]
                and distance(cn[sid][2:4], row['point']) <= 80 and distance(kname[2:4], cn[sid][2:4]) <= 80]
        if len(hits) != 1 or hits[0][0] == cv[-1][0]:
            continue
        cs, cid = hits[0]
        if sum(s == cid for _, s in cv) != 1 or sum(s == kid for _, s in kv) != 1:
            continue
        pairs.append((row['id'], kid, ks, cid, cs))
    if len(pairs) < (2 if len(td)<=6 else (len(td)-1)*0.45) or any(a[4] >= b[4] for a,b in zip(pairs,pairs[1:])):
        return []
    return pairs


def load_td(cache, numbers):
    routes = ET.parse(cache/'td-routes.xml').getroot()
    visits = ET.parse(cache/'td-visits.xml').getroot()
    joint = {r.findtext('ROUTE_ID'): (r.findtext('ROUTE_NAMEC'), r.findtext('COMPANY_CODE'))
             for r in routes if r.findtext('COMPANY_CODE') in ('KMB+CTB','LWB+CTB') and r.findtext('ROUTE_NAMEC') in numbers}
    geo = {}
    for feature in read(cache/'td-geo.json')['features']:
        p = feature['properties']
        rid = str(p['routeId'])
        if rid not in joint:
            continue
        if joint[rid] != (p['routeNameC'], p['companyCode']):
            raise ValueError('TD operator mismatch')
        key = rid, str(p['routeSeq']), p['stopSeq'], str(p['stopId'])
        if key in geo:
            raise ValueError('Ambiguous TD visit')
        geo[key] = feature['geometry']['coordinates'][::-1]
    lines = defaultdict(lambda: defaultdict(list))
    for v in visits:
        rid = v.findtext('ROUTE_ID')
        if rid not in joint:
            continue
        number, _ = joint[rid]
        bound, seq, sid = v.findtext('ROUTE_SEQ'), int(v.findtext('STOP_SEQ')), v.findtext('STOP_ID')
        aliases = re.split(r'/\s*<br\s*/?>', v.findtext('STOP_NAMEC'), flags=re.I)
        lines[number][rid,bound].append(dict(id=sid, seq=seq, point=geo.pop((rid,bound,seq,sid)),
            pick=v.findtext('STOP_PICK_DROP'), aliases=list(map(norm,aliases))))
    if geo or set(lines) != set(numbers):
        raise ValueError('TD sources disagree')
    for options in lines.values():
        for line in options.values():
            line.sort(key=lambda r:r['seq'])
            if [r['seq'] for r in line] != list(range(1,len(line)+1)) or line[-1]['pick'] != '1':
                raise ValueError('Invalid TD sequence')
    return lines, joint, visits.attrib['generated']


def build(cache, output):
    mapping = read(DATA/'bus-service-mapping.json')
    samples = read(ROOT/'scripts/fixtures/joint-eta-20261226.json')
    numbers = mapping['jointNumbers']
    lines, operators, generated = load_td(cache, numbers)
    seed = read(DATA/'nearby-stops.json')
    kn, cn = [{r[0]:r[1:] for r in seed['stops'][s]} for s in ('kmbLwb','citybus')]
    index = read(DATA/'nearby-stop-routes.json')
    if index['capturedAt'] != seed['capturedAt'] or mapping['provenance']['directions']['capturedAt'] != seed['capturedAt']:
        raise ValueError('Use one generation of operator snapshots')
    table = index['sources']['kmbLwb']
    paths = defaultdict(list)
    for sid, rows in table['stops'].items():
        for i, seq in rows:
            paths[tuple(table['routes'][i][:3])].append((seq,sid))
    catalogue = {(r['route'],r['bound'],str(r['service_type'])): [str(r['service_type']),r['orig_tc'],r['orig_en'],r['dest_tc'],r['dest_en']]
                 for r in read(cache/'kmb-routes.json')['data']}
    city = {(r['number'],r['bound']):r for r in mapping['citybus'] if r['number'] in numbers}
    # Existing 606 evidence includes retained live destination aliases. Do not regenerate it heuristically.
    result = [r for r in mapping['joint'] if r['number']=='606']
    for row in result:
        row['company'] = 'KMB+CTB'
    if len(result)!=2:
        raise ValueError('Missing reviewed 606 baseline')
    groups = defaultdict(list)
    for (number, bound, service), kv in sorted(paths.items()):
        if number not in numbers or number=='606':
            continue
        kv.sort()
        options = []
        for tdkey, td in lines[number].items():
            aligned = alignment(td, kv, kn)
            if aligned:
                # Same-length branches must be separated by ordered official aliases, not distance.
                exact = sum(norm(kn[sid][0]) in td[i-1]['aliases'] for i,(_,sid) in aligned[1].items())
                options.append(((aligned[0][0],-exact), tdkey, aligned[1]))
        if not options:
            continue
        options.sort()
        if len(options)>1 and (options[0][0]==options[1][0] or options[0][0][0] != 0):
            continue
        _, tdkey, aligned = options[0]
        td = lines[number][tdkey]
        hits = []
        for (n, cb), row in city.items():
            if n != number:
                continue
            # A branch union cannot be assigned to its last stop alone.
            if '／' in row['destination'][0] and td[0]['id'] != td[-1]['id']:
                continue
            pairs = match_sequence(td,kv,row['stops'],aligned,kn,cn)
            if pairs:
                hits.append((cb,pairs))
        if len(hits)==1:
            cb,pairs = hits[0]
            groups[number,cb].append((bound,service,tdkey,pairs,kv[-1][1]))
    for (number,cb), members in sorted(groups.items()):
        if len({(b,last,tuple(catalogue[number,b,s][3:])) for b,s,_,_,last in members})!=1:
            print('Conflicting destinations:',number,cb)
            continue
        bound = members[0][0]
        row = city[number,cb]
        guards, stops, sources = [], {}, []
        for _, service, tdkey, pairs, _ in members:
            guards.append(catalogue[number,bound,service])
            sources.append([service,*tdkey])
            for sid,kid,ks,cid,cs in pairs:
                v = stops.setdefault(sid,dict(tdStop=sid,citybus=[cid,cs],kmb=[],terminal=False))
                if v['citybus'] != [cid,cs] or any(s==service for s,_,_ in v['kmb']):
                    raise ValueError((number,sid,'conflicting crosswalk'))
                v['kmb'].append([service,kid,ks])
        if len({tuple(v['citybus']) for v in stops.values()})!=len(stops):
            raise ValueError((number,'ambiguous Citybus visit'))
        companies = {operators[rid][1] for _,rid,_ in sources}
        if len(companies)!=1:
            raise ValueError('Conflicting operators')
        destinations = [row['destination'], cn[row['stops'][-1][1]][:2]]
        # LWB circular services use a turning point or the return terminal in live CTB data.
        if companies == {'LWB+CTB'} and row['stops'][0][1] == row['stops'][-1][1]:
            for sample in samples.get(f'eta-{number}-c', {}).get('data', []):
                if (sample['co'],sample['route'],sample['dir']) == ('CTB',number,cb) and any(
                        sample['stop']==v['citybus'][0] for v in stops.values()):
                    destinations.append([sample['dest_tc'],sample['dest_en']])
        aliases = []
        for label in destinations:
            if label not in aliases and label != guards[0][3:]:
                aliases.append(label)
        result.append(dict(number=number,kmbBound=bound,citybusBound=cb,tdRoutes=sorted({s[1] for s in sources}),
            tdServices=sources,company=companies.pop(),catalogue=guards,destination=guards[0][3:],
            etaDestinations=aliases,stops=sorted(stops.values(),key=lambda v:v['citybus'][1])))
    for row in result:
        n, kb = row['number'], row['kmbBound']
        if row['company'] not in {operators[rid][1] for rid, _ in lines[n]}:
            raise ValueError(f'Operator changed for {n}')
        for guard in row['catalogue']:
            if catalogue[n,kb,guard[0]] != guard:
                raise ValueError(f'KMB catalogue changed for {n}')
        visits = city[n,row['citybusBound']]['stops']
        for visit in row['stops']:
            cid, cs = visit['citybus']
            if [cs,cid] not in visits or len({sid for _,sid,_ in visit['kmb']}) != 1:
                raise ValueError(f'Conflicting stop aliases for {n}/{cid}')
            for service,kid,ks in visit['kmb']:
                if (ks,kid) not in paths[n,kb,service]:
                    raise ValueError(f'KMB visit changed for {n}/{service}/{ks}')
    if len({(r['number'],r['kmbBound']) for r in result})!=len(result):
        raise ValueError('One KMB bound cannot imply two Citybus directions')
    missing = sorted(set(city)-{(r['number'],r['citybusBound']) for r in result})
    print('No direction match:',missing)
    print('Numbers, directions, stops, pairs:',len(set(r['number'] for r in result)),len(result),
          sum(not v['terminal'] for r in result for v in r['stops']),sum(len(v['kmb']) for r in result for v in r['stops'] if not v['terminal']))
    mapping['joint'] = result
    mapping['provenance']['crosswalk'] = dict(
        sources=['https://static.data.gov.hk/td/routes-fares-xml/ROUTE_BUS.xml',
                 'https://static.data.gov.hk/td/routes-fares-xml/RSTOP_BUS.xml',
                 'https://static.data.gov.hk/td/routes-fares-geojson/JSON_BUS.json'],
        generated=generated,capturedAt=seed['capturedAt'],unmatchedDirections=missing,
        sha256={f:sha256((cache/f).read_bytes()).hexdigest() for f in ('td-routes.xml','td-visits.xml','td-geo.json','kmb-routes.json')})
    output.write_text(json.dumps(mapping,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache-dir',type=Path,required=True)
    parser.add_argument('--output',type=Path,default=DATA/'bus-service-mapping.json')
    args=parser.parse_args()
    build(args.cache_dir,args.output)
