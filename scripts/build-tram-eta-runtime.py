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
    operators = {o['key']: o for o in audit['operatorStops']}
    bindings = []
    for entry in audit['entries']:
        if entry['status'] != 'verified': continue
        for binding in entry['bindings']:
            o = operators[binding['operatorKey']]
            bindings.append(dict(stopId=entry['tdStopId'], locCode=o['locCode'], direction=o['queryDirection'], visitKeys=binding['boardingVisitKeys']))
    assert len(bindings) == 97 and sum(len(b['visitKeys']) for b in bindings) == 374
    return dict(schemaVersion=1, staticSourceVersion=audit['staticSourceVersion'], operatorSha256=audit['operatorSha256'],
        auditSha256=sha256(AUDIT.read_bytes()).hexdigest(), bindings=bindings,
        destinations=[dict(code=d['code'], name=d['name']) for d in audit['destinations']])
if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--check', action='store_true'); args = parser.parse_args()
    text = json.dumps(build(), ensure_ascii=False, separators=(',', ':')) + '\n'
    if args.check: assert OUT.read_text() == text, 'Runtime mapping drift'
    else: OUT.write_text(text)
    print(f'Runtime mapping verified: 97 stops / 374 boarding visits / {len(text.encode())} bytes')
