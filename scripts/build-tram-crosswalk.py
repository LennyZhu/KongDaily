#!/usr/bin/env python3
"""Offline evidence join. Never fetches data or changes the TD snapshot. See ETA1 report."""
import argparse, json, math, re
from pathlib import Path
from hashlib import sha256
ROOT=Path(__file__).resolve().parents[1]
FIX=ROOT/'scripts/fixtures/tram-realtime/2026-12-01'
OUT=ROOT/'docs/audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json'
EAST={4001:2,4002:2,4003:1,4004:1,4005:2,4007:2}
def norm(x):
    return re.sub(r'[^a-z\u4e00-\u9fff]', '', re.sub(r'\([^)]*\)|（[^）]*）','',x.lower()))
def distance(a,b):
    x,y=math.radians(a['latitude']),math.radians(float(b['latitude']))
    h=math.sin((x-y)/2)**2+math.cos(x)*math.cos(y)*math.sin(math.radians(a['longitude']-float(b['longitude']))/2)**2
    return 2*6371008.8*math.asin(math.sqrt(min(1,h)))
def build():
    raw=(FIX/'home.json').read_bytes(); manifest=json.loads((FIX/'manifest.json').read_text())
    assert sha256(raw).hexdigest()==manifest['home.json']['sha256']
    home=json.loads(raw)['data'];td=json.loads((ROOT/'assets/data/tram-static.json').read_text())
    operator=[]
    for bucket,rows in home['stations'].items():
        for r in rows:
            operator.append(dict(key=f"hkt:stop:{bucket}:{r['loc_code']}",queryDirection=bucket,
              declaredDirection=r['direction'],locCode=r['loc_code'],operatorId=r['id'],type=r['type'],
              name={'zh-HK':r['t_chinese_name'],'en':r['english_name']},latitude=float(r['latitude']),longitude=float(r['longitude']),
              shouldShowInPicker=r['should_show_in_picker']))
    assert len({r['key'] for r in operator})==len(operator)
    visits={s['stopId']:[] for s in td['stops']}
    for route in td['routes']:
        for d in route['directions']:
            for seq,stop,pick in d['visits']:
                visits[stop].append(dict(key=f"td:tram:route:{route['routeId']}:{d['directionId']}:{seq}",routeId=route['routeId'],directionId=d['directionId'],pickDrop=pick,
                    mainLineBound='eastbound' if EAST[route['routeId']]==d['directionId'] else 'westbound'))
    entries=[]
    for s in td['stops']:
        candidates=[];good=[];vv=visits[s['stopId']]
        bound='eastbound' if '東行' in s['localizedStopNames']['zh-HK'] else 'westbound' if '西行' in s['localizedStopNames']['zh-HK'] else None
        for o in operator:
            dist=distance(s,o); zh=norm(s['localizedStopNames']['zh-HK'])==norm(o['name']['zh-HK']);en=norm(s['localizedStopNames']['en'])==norm(o['name']['en'])
            if dist>65 or not(zh or en):continue
            evidence=dict(operatorKey=o['key'],distanceMetres=round(dist,3),chineseNameMatch=zh,englishNameMatch=en,
              tdNamedDirection=bound,operatorDeclaredDirection=o['declaredDirection'],queryDirection=o['queryDirection'])
            candidates.append(evidence)
            # Independent evidence: both official names, WGS84 <=50m, explicit TD direction,
            # operator field + query bucket + code suffix, and static boarding route direction.
            compatible=[v['key'] for v in vv if v['pickDrop'] in [2,3] and v['mainLineBound']==bound]
            conflicting=any(v['pickDrop'] in [2,3] and v['mainLineBound']!=bound for v in vv)
            if zh and en and dist<=50 and bound and o['queryDirection']==bound and o['declaredDirection'].lower()==bound and o['locCode'].endswith('E' if bound=='eastbound' else 'W') and compatible and not conflicting:
                good.append(dict(operatorKey=o['key'],boardingVisitKeys=compatible))
        special=s['stopId']>=99301 or s['stopId'] in [99140,99201,99212,99225]
        if s['stopId']==99313:status,reason='closed','Existing closure override; never enable from a live response'
        elif special:status,reason=('ambiguous' if candidates else 'unmapped'),'Terminus/branch/special platform requires independent operational mapping'
        elif len(good)==1:status,reason='verified','Bilingual names + coordinates + explicit track direction + route boarding relationship'
        else:status,reason=('ambiguous' if candidates else 'unmapped'),'Conflicting/missing direction, name, geometry or unique multi-evidence match'
        entries.append(dict(tdStopId=s['stopId'],name=s['localizedStopNames'],status=status,reason=reason,
          bindings=good if status=='verified' else [],candidates=candidates,
          dropOffVisitKeys=[v['key'] for v in vv if v['pickDrop']==1],special=special))
    boundKeys={b['operatorKey'] for e in entries for b in e['bindings']}
    boardingKeys={v for e in entries for b in e['bindings'] for v in b['boardingVisitKeys']}
    allBoard=[v for vs in visits.values() for v in vs if v['pickDrop'] in [2,3]]
    byDirection=[]
    for r in td['routes']:
        for d in r['directions']:
            keys=[f"td:tram:route:{r['routeId']}:{d['directionId']}:{v[0]}" for v in d['visits'] if v[2] in [2,3]]
            byDirection.append(dict(routeId=r['routeId'],directionId=d['directionId'],boardable=len(keys),mapped=sum(k in boardingKeys for k in keys)))
    destinations=[dict(key='hkt:destination:'+r['destination'],code=r['destination'],name={'zh-HK':r['t_chinese_name'],'en':r['english_name']},
      staticRouteAssignment='none: label-only; equal destination does not prove route compatibility') for r in home['destinations']]
    return dict(schemaVersion=1,staticSourceVersion=td['sourceVersion'],operatorSha256=sha256(raw).hexdigest(),verifiedOn='2026-12-01',
      evidence=dict(operatorSource=manifest['home.json'],staticSource='assets/data/tram-static.json',basis='multi-evidence-static-join; not all bindings were queried live',maxCandidateDistanceMetres=65,maxVerifiedDistanceMetres=50),
      operatorStops=operator,entries=entries,destinations=destinations,
      unmatchedOperatorKeys=[o['key'] for o in operator if o['key'] not in boundKeys],
      coverage=dict(tdEntities=len(entries),verifiedTd=sum(e['status']=='verified' for e in entries),operatorRecords=len(operator),mappedOperatorRecords=len(boundKeys),
        boardableVisits=len(allBoard),mappedBoardableVisits=len(boardingKeys),byDirection=byDirection))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--check',action='store_true');a=p.parse_args()
    text=json.dumps(build(),ensure_ascii=False,indent=2)+'\n'
    if a.check:assert OUT.read_text()==text,'Crosswalk drift: review updated evidence before replacing'
    else:OUT.write_text(text)
    print(json.dumps(build()['coverage'],ensure_ascii=False))
