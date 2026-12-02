#!/usr/bin/env python3
"""Project ETA1's reviewed evidence into a small runtime query allowlist; offline only."""
import argparse, importlib.util, json
from hashlib import sha256
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / 'docs/audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json'
OUT = ROOT / 'assets/data/tram-eta-mapping.json'
def build():
    spec = importlib.util.spec_from_file_location('crosswalk', ROOT / 'scripts/build-tram-crosswalk.py')
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    audit = json.loads(AUDIT.read_text())
    assert audit == module.build(), 'Review artifact drift before projecting runtime data'
    review_spec = importlib.util.spec_from_file_location('eta3_review', ROOT / 'scripts/tram-eta3-review.py')
    review_module = importlib.util.module_from_spec(review_spec); review_spec.loader.exec_module(review_module)
    additions, review_hash = review_module.apply_review(audit, ROOT, module.distance)
    operators = {o['key']: o for o in audit['operatorStops']}
    bindings = []
    for entry in audit['entries']:
        approved = entry['bindings'] if entry['status'] == 'verified' else []
        if entry['tdStopId'] in additions:
            approved = [additions[entry['tdStopId']]]
        for binding in approved:
            o = operators[binding['operatorKey']]
            bindings.append(dict(stopId=entry['tdStopId'], locCode=o['locCode'], direction=o['queryDirection'], visitKeys=binding['boardingVisitKeys']))
    assert len(bindings) == audit['coverage']['verifiedTd'] + len(additions)
    return dict(schemaVersion=1, staticSourceVersion=audit['staticSourceVersion'], operatorSha256=audit['operatorSha256'],
        auditSha256=sha256(AUDIT.read_bytes()).hexdigest(), reviewSha256=review_hash, bindings=bindings,
        destinations=[dict(code=d['code'], name=d['name']) for d in audit['destinations']])
if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--check', action='store_true'); args = parser.parse_args()
    data = build()
    text = json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n'
    if args.check: assert OUT.read_text() == text, 'Runtime mapping drift'
    else: OUT.write_text(text)
    bindings = data['bindings']
    visits = sum(len(binding['visitKeys']) for binding in bindings)
    print(f'Runtime mapping verified: {len(bindings)} bindings / {visits} boarding visits / {len(text.encode())} bytes')
