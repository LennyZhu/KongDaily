"""Apply reviewed ETA3 bindings to ETA1 evidence without changing the ETA1 artifact."""
import json
from hashlib import sha256

def apply_review(audit, root, distance):
    review_path = root / 'docs/audit-data/PHASE-6A-ETA3-TRAM-REVIEW.json'
    review = json.loads(review_path.read_bytes())
    assert review['schemaVersion'] == 1
    for field in ('staticSourceVersion', 'operatorSha256'):
        assert review[field] == audit[field], f'ETA3 {field} mismatch'
    td = json.loads((root / 'assets/data/tram-static.json').read_text())
    statuses = json.loads((root / 'assets/data/tram-service-status.json').read_text())
    service = {status['stopId']: status for status in statuses}
    fixture_dir = root / 'scripts/fixtures/tram-realtime/2026-12-02'
    manifest = json.loads((fixture_dir / 'manifest.json').read_text())
    observations = {}
    for filename, evidence in manifest.items():
        raw = (fixture_dir / filename).read_bytes()
        assert evidence['status'] == '200' and sha256(raw).hexdigest() == evidence['sha256']
        assert len(raw) == evidence['bytes']
        observations[filename] = json.loads(raw)

    operators = {o['key']: o for o in audit['operatorStops']}
    entries = {e['tdStopId']: e for e in audit['entries']}
    stops = {s['stopId']: s for s in td['stops']}
    old_codes = {key: operators[b['operatorKey']]['locCode'] for e in entries.values()
                 for b in e['bindings'] for key in b['boardingVisitKeys']}
    claimed = {b['operatorKey'] for e in entries.values() for b in e['bindings']}
    additions = {}
    for row in review['bindings']:
        stop_id, operator_key = row['stopId'], row['operatorKey']
        operator, stop, entry = operators[operator_key], stops[stop_id], entries[stop_id]
        current = service.get(stop_id, {})
        assert current.get('serviceStatus') != 'temporarily_closed'
        if entry['status'] == 'closed':
            evidence_path = root / 'docs/audit-data/PHASE-6A-ETA3-FIX1-WST-SERVICE.json'
            evidence_bytes = evidence_path.read_bytes()
            assert sha256(evidence_bytes).hexdigest() == row['restorationSha256']
            evidence = json.loads(evidence_bytes)
            assert evidence['stopId'] == stop_id and row['kind'] == 'departure'
            assert current.get('serviceStatus') == 'active' and current['notice'] == evidence['restoration']
            assert evidence['restoration']['publishedOn'] <= evidence['resumedAt'][:10] <= evidence['restoration']['checkedOn']
        else:
            assert entry['status'] in ('ambiguous', 'unmapped')
        assert operator_key not in claimed and stop_id not in additions
        assert row['tdNames'] == stop['localizedStopNames'] and row['operatorNames'] == operator['name']
        assert distance(stop, operator) <= 50
        assert row['sources'] and operator['declaredDirection'].lower() == operator['queryDirection']
        expected_visits = []
        for route in td['routes']:
            for direction in route['directions']:
                visits = direction['visits']
                prefix = f"td:tram:route:{route['routeId']}:{direction['directionId']}:"
                for i, (seq, sid, pick) in enumerate(visits):
                    if sid != stop_id or pick == 1:
                        continue
                    assert pick in (2, 3) and i + 1 < len(visits)
                    next_visit = visits[i + 1]
                    if row['kind'] == 'branchThrough':
                        terminus = additions[row['arrivalStopId']]
                        assert next_visit[1:] == [row['arrivalStopId'], 1]
                        assert operators[terminus['operatorKey']]['locCode'] == row['next']
                    else:
                        assert old_codes.get(prefix + str(next_visit[0])) == row['next']
                    if row['kind'] == 'departure':
                        assert pick == 2 and i == 0 and row['previous'] is None
                    else:
                        assert row['kind'] in ('through', 'branchThrough') and i > 0 and pick == 3
                        assert old_codes.get(prefix + str(visits[i - 1][0])) == row['previous']
                    expected_visits.append(prefix + str(seq))
        assert expected_visits, f'No boarding visits for {stop_id}'

        code, direction = operator['locCode'], operator['queryDirection']
        if code == 'WM':
            prior = fixture_dir.parent / '2026-12-01'
            prior_manifest = json.loads((prior / 'manifest.json').read_bytes())
            approach = (prior / 'eta-west.json').read_bytes()
            assert sha256(approach).hexdigest() == prior_manifest['eta-west.json']['sha256']
            assert any(eta['route_stations'][:3] == ['76W', 'WM', '78W']
                       for eta in json.loads(approach)['data']['etas'])
        if row['kind'] == 'branchThrough':
            previous = row['previous']
            approach = observations[f'{previous}-{direction}.json']['data']
            assert approach['current_station'] == previous and approach['direction'] == direction
            assert any(eta['route_stations'] == [previous, code, row['next']]
                       and eta['destination_code'] == row['next'] for eta in approach['etas'])
        response = observations[f'{code}-{direction}.json']
        assert response['success'] is True
        data = response['data']
        assert data['current_station'] == code and data['direction'] == direction
        assert any(eta['route_stations'][:2] == [code, row['next']]
                   and (eta['eta_type'] == 'SCHEDULED' and eta.get('estimated_dep_time')
                        if row['kind'] == 'departure' else
                        eta['eta_type'] == 'ACTUAL' and eta.get('estimated_arrival_time'))
                   for eta in data['etas']), f'Missing path/time evidence for {operator_key}'
        additions[stop_id] = dict(operatorKey=operator_key, boardingVisitKeys=expected_visits)
        claimed.add(operator_key)
    return additions, sha256(review_path.read_bytes()).hexdigest()
