#!/usr/bin/env python3
"""Build bounded FB-07 evidence from retained files only; never performs HTTP requests."""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_bytes())


def build(audit, verified):
    index = read(ROOT / 'assets/data/nearby-stop-routes.json')
    names = {s: {r[0]: r[1:3] for r in rows}
             for s, rows in read(ROOT / 'assets/data/nearby-stops.json')['stops'].items()}
    catalogues = {s: read(audit / f'{s}-routes.json')['data'] for s in ['ctb', 'kmb']}
    ctb = {r['route']: r for r in catalogues['ctb']}
    for file in verified.glob('ctb-stop-*.json'):
        row = read(file)['data']
        names['citybus'][row['stop']] = [row['name_tc'], row['name_en']]
    directions = []
    for i, row in enumerate(index['sources']['citybus']['routes']):
        number, bound = row[:2]
        if number in ('14', '606'):
            continue  # These reviewed sequences are loaded from the verification inputs below.
        visits = sorted((seq, stop) for stop, vv in index['sources']['citybus']['stops'].items()
                        for route, seq in vv if route == i)
        directions.append((number, bound, visits))
    for number in ['14', '606']:
        for bound, label in [('I', 'inbound'), ('O', 'outbound')]:
            rows = read(verified / f'ctb-{number}-{label}-stops.json')['data']
            directions.append((number, bound, [(r['seq'], r['stop']) for r in rows]))
    published = []
    for number, bound, stops in directions:
        row = ctb[number]
        destination = names['citybus'].get(stops[-1][1])
        origin = names['citybus'].get(stops[0][1])
        if not origin or not destination:
            raise ValueError(f'Missing endpoint names: {number}/{bound}')
        # Route 14 publishes multiple southern termini; its API sequence is a union of paths.
        # Preserve that official description, rather than claim every departure ends at its last listed stop.
        if number == '14':
            origin = [row['orig_tc'], row['orig_en']] if bound == 'O' else [row['dest_tc'], row['dest_en']]
            destination = [row['dest_tc'], row['dest_en']] if bound == 'O' else destination
        published.append(dict(number=number, bound=bound, origin=origin, destination=destination, stops=stops,
            catalogue=[row['orig_tc'], row['orig_en'], row['dest_tc'], row['dest_en']]))

    td = [{c.tag: c.text for c in r} for r in ET.parse(audit / 'td-routes.xml').getroot()]
    joint_numbers = sorted({r['ROUTE_NAMEC'] for r in td if r['COMPANY_CODE'] in ['KMB+CTB', 'LWB+CTB']
                            and r['ROUTE_NAMEC'] in ctb and any(k['route'] == r['ROUTE_NAMEC'] for k in catalogues['kmb'])})
    td_visits = defaultdict(list)
    for r in ET.parse(audit / 'td-visits.xml').getroot():
        if r.findtext('ROUTE_ID') in ['1259', '1563']:
            td_visits[r.findtext('ROUTE_ID'), r.findtext('ROUTE_SEQ')].append({c.tag: c.text for c in r})
    kmb_stops = read(audit / 'kmb-route-stops.json')['data']
    joints = []
    for bound, ctb_bound, specs in [('O', 'I', [('1', '1259', '1'), ('4', '1563', '1')]),
                                   ('I', 'O', [('1', '1259', '2')])]:
        cv = next(r for r in published if r['number'] == '606' and r['bound'] == ctb_bound)
        by_td_stop = {}
        for service, td_id, td_seq in specs:
            kr = next(r for r in catalogues['kmb'] if r['route'] == '606' and r['bound'] == bound and r['service_type'] == service)
            kv = sorted([r for r in kmb_stops if r['route'] == '606' and r['bound'] == bound and r['service_type'] == service], key=lambda r: int(r['seq']))
            tv = sorted(td_visits[td_id, td_seq], key=lambda r: int(r['STOP_SEQ']))
            if len(kv) != len(tv):
                raise ValueError('Unreviewed TD / KMB sequence length change')
            for k, t in zip(kv, tv):
                # TD publishes both operators' names on the SAME directional stop record.
                # This is an explicit reviewed crosswalk; no distance/name-only auto-merging at runtime.
                aliases = re.split(r'/\s*<br\s*/?>', t['STOP_NAMEC'], flags=re.I)
                if len(aliases) != 2 or names['kmbLwb'].get(k['stop'], [''])[0] != aliases[0].strip():
                    continue
                matches = [(seq, sid) for seq, sid in cv['stops']
                           if names['citybus'].get(sid, [''])[0] == aliases[1].strip()]
                if len(matches) != 1:
                    continue
                seq, sid = matches[0]
                key = t['STOP_ID']
                value = by_td_stop.setdefault(key, dict(tdStop=key, citybus=[sid, seq], kmb=[],
                    terminal=int(t['STOP_SEQ']) == len(tv)))
                assert value['citybus'] == [sid, seq] and value['terminal'] == (int(t['STOP_SEQ']) == len(tv))
                value['kmb'].append([service, k['stop'], int(k['seq'])])
        for service, *_ in specs:
            pairs = sorted((int(seq), int(v['citybus'][1])) for v in by_td_stop.values()
                           for st, _, seq in v['kmb'] if st == service)
            if any(a[0] >= b[0] or a[1] >= b[1] for a, b in zip(pairs, pairs[1:])):
                raise ValueError('Ambiguous or reversed operator stop mapping')
        guards = [[r['service_type'], r['orig_tc'], r['orig_en'], r['dest_tc'], r['dest_en']]
                  for r in catalogues['kmb'] if r['route'] == '606' and r['bound'] == bound]
        aliases = []
        for file in verified.glob('ctb-606-*-eta.json'):
            for r in read(file)['data']:
                if r['dir'] == ctb_bound and r['stop'] == cv['stops'][-1][1]:
                    label = [r['dest_tc'], r['dest_en']]
                    if label not in aliases:
                        aliases.append(label)
        joints.append(dict(number='606', tdRoutes=sorted({s[1] for s in specs}), kmbBound=bound, citybusBound=ctb_bound,
            catalogue=guards, destination=guards[0][3:5], etaDestinations=aliases, stops=list(by_td_stop.values())))
    sources = {name: hashlib.sha256((audit / name).read_bytes()).hexdigest()
               for name in ['td-routes.xml', 'td-visits.xml', 'kmb-routes.json', 'ctb-routes.json', 'kmb-route-stops.json']}
    return dict(provenance=dict(review='FB-07 2026-12-07', retained=sources,
                               verified={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(verified.glob('*.json'))},
                               rule='TD same directional STOP_ID with explicit operator aliases, exact operator sequences; unverified visits remain separate'),
                jointNumbers=joint_numbers, citybus=published, joint=joints)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--audit', type=Path, required=True)
    p.add_argument('--verified', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True, help='Intermediate reviewed evidence for build-nearby-stop-routes.py --mapping')
    args = p.parse_args()
    data = build(args.audit, args.verified)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(json.dumps(dict(jointNumbers=len(data['jointNumbers']), citybusDirections=len(data['citybus']),
                         reviewedDirections=len(data['joint']), stops=[len(j['stops']) for j in data['joint']])))
