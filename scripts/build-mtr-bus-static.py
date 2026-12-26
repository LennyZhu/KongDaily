#!/usr/bin/env python3
"""Validate and build MTR Bus offline data from official CSV files; no network calls."""
import argparse
import csv
from datetime import datetime
import hashlib
import io
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://opendata.mtr.com.hk/data/mtr_bus_'


def build(routes_raw, stops_raw, captured_at, updated_on):
    routes = list(csv.DictReader(io.StringIO(routes_raw.decode('utf-8-sig'))))
    visits = list(csv.DictReader(io.StringIO(stops_raw.decode('utf-8-sig'))))
    by_ref = {r['REFERENCE_ID']: r for r in routes}
    assert len(by_ref) == len(routes), 'Duplicate route reference'
    groups = {}
    stops = {}
    differences = []
    for row in visits:
        ref, bound, sid = row['REFERENCE_ID'], row['DIRECTION'], row['STATION_ID']
        # Some stop exports repeat the variant reference in ROUTE_ID (e.g. K66-1).
        # Only the matching route row supplies the public number and directional lineRef.
        assert ref in by_ref and bound in ['O', 'I']
        assert row['ROUTE_ID'] in (by_ref[ref]['ROUTE_ID'], ref), f'Conflicting route identity for {ref}'
        assert re.fullmatch(r'[A-Za-z0-9_-]+', sid)
        stop = dict(id=sid, name=dict(zh=row['STATION_NAME_CHI'], en=row['STATION_NAME_ENG']),
                    coordinate=dict(latitude=float(row['STATION_LATITUDE']), longitude=float(row['STATION_LONGITUDE'])))
        assert 22.12 <= stop['coordinate']['latitude'] <= 22.59 and 113.82 <= stop['coordinate']['longitude'] <= 114.46
        if sid in stops and stops[sid] != stop:
            assert stops[sid]['coordinate'] == stop['coordinate'], f'Conflicting coordinates for {sid}'
            differences.append(dict(id=sid, referenceId=ref, bound=bound))
        # Keep every visit's official metadata; the first consistent ID record is the Nearby reference point.
        stops.setdefault(sid, stop)
        groups.setdefault((ref, bound), []).append(dict(seq=int(row['STATION_SEQNO']), **stop))
    patterns = []
    for ref, row in by_ref.items():
        assert re.fullmatch(r'[A-Z0-9-]+', ref) and re.fullmatch(r'[A-Z0-9]+', row['ROUTE_ID'])
        assert row['IS_CIRCULAR'] in ['0', '1']
        for bound, field in [('O', 'LINE_UP'), ('I', 'LINE_DOWN')]:
            line = row[field]
            vv = sorted(groups.pop((ref, bound), []), key=lambda v: v['seq'])
            assert bool(line) == bool(vv), f'Incomplete pattern {ref}/{bound}'
            if not line:
                continue
            assert re.fullmatch(r'[A-Z0-9_]+', line)
            assert all(v['seq'] > 0 for v in vv) and len({v['seq'] for v in vv}) == len(vv), f'Invalid sequence {ref}/{bound}'
            patterns.append(dict(id=f'MTR-BUS:{ref}:{bound}', number=row['ROUTE_ID'], referenceId=ref, lineRef=line,
                                 direction='outbound' if bound == 'O' else 'inbound', circular=row['IS_CIRCULAR'] == '1',
                                 routeName=dict(zh=row['ROUTE_NAME_CHI'], en=row['ROUTE_NAME_ENG']),
                                 origin=vv[0]['name'], destination=vv[-1]['name'], terminalId=vv[-1]['id'], stops=vv))
    assert not groups and len({p['lineRef'] for p in patterns}) == len(patterns)
    return dict(source=dict(provider='MTR Corporation Limited', attribution='Data supplied by MTR Corporation Limited via DATA.GOV.HK; rights belong to MTR Corporation Limited.',
                            dataset='https://data.gov.hk/en-data/dataset/mtr-data-routes-fares-barrier-free-facilities',
                            terms='https://data.gov.hk/en/terms-and-conditions', updatedOn=updated_on, capturedAt=captured_at,
                            routes=dict(url=URL+'routes.csv', sha256=hashlib.sha256(routes_raw).hexdigest()),
                            stops=dict(url=URL+'stops.csv', sha256=hashlib.sha256(stops_raw).hexdigest())),
                patterns=patterns, stops=list(stops.values()), metadataDifferences=differences)


def favorite_sequences(previous, current):
    """Keep the first saved key only for proven renumberings of unchanged ordered visits."""
    old = {p['id']: p for p in previous['patterns']}
    keys = []
    for pattern in current['patterns']:
        before = old.get(pattern['id'])
        if not before or before['lineRef'] != pattern['lineRef'] or before['number'] != pattern['number']:
            continue
        ids = [s['id'] for s in pattern['stops']]
        if ids != [s['id'] for s in before['stops']]:
            continue
        for a, b in zip(before['stops'], pattern['stops']):
            if a['seq'] != b['seq'] and ids.count(a['id']) == 1:
                keys.append(dict(pattern=pattern['id'], stopId=a['id'], previous=a['seq'], current=b['seq']))
    return keys


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--routes', type=Path, required=True)
    p.add_argument('--stops', type=Path, required=True)
    p.add_argument('--captured-at', required=True)
    p.add_argument('--updated-on', required=True)
    p.add_argument('--baseline', type=Path, required=True, help='Released 1.5.0 MTR Bus snapshot')
    args = p.parse_args()
    captured = int(datetime.fromisoformat(args.captured_at).timestamp() * 1000)
    data = build(args.routes.read_bytes(), args.stops.read_bytes(), captured, args.updated_on)
    data['favoriteSequences'] = favorite_sequences(json.loads(args.baseline.read_bytes()), data)
    output = ROOT / 'assets/data/mtr-bus-static.json'
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n')
    print(json.dumps(dict(numbers=len({p['number'] for p in data['patterns']}), patterns=len(data['patterns']), stops=len(data['stops']),
                         visits=sum(len(p['stops']) for p in data['patterns']), metadataDifferences=len(data['metadataDifferences']))))
