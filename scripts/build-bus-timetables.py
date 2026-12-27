#!/usr/bin/env python3
"""Offline TD XML + GTFS compiler. Never requests operator APIs or assumes service_type=1."""
import argparse,csv,io,json,re,unicodedata,zipfile,math
from collections import defaultdict,Counter
from datetime import date
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree as ET
ROOT=Path(__file__).resolve().parents[1];DATA=ROOT/'assets/data'
def distance(a,b):
 lat1,lat2=map(math.radians,[a[0],b[0]]);dl=math.radians(b[1]-a[1]);return 6371008.8*2*math.asin(min(1,math.sqrt(math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin(dl/2)**2)))
def read(path):return json.loads(path.read_text())
def norm(s):return ''.join(c for c in unicodedata.normalize('NFKC',re.sub('<[^>]+>','',s or '')).lower() if c.isalnum())
def names(s):return {norm(s),*(norm(p) for p in re.sub('<[^>]+>','',s or '').split('/'))}
def english_words(s):return sorted(re.findall(r'[a-z0-9]+',unicodedata.normalize('NFKC',re.sub('<[^>]+>','',s or '')).lower()))
def same_stop_name(app,td):
 if (norm(app[2]) and norm(app[2]) in names(td['STOP_NAMEC'])) or (norm(app[3]) and norm(app[3]) in names(td['STOP_NAMEE'])):return True
 words=english_words(app[3])
 return bool(words) and any(words==english_words(part) for part in re.sub('<[^>]+>','',td['STOP_NAMEE'] or '').split('/'))
def key(source,number,bound,variant,line=None):
 return json.dumps([source,variant] if source=='nlb' else [source,number,bound,variant,line] if source=='mtrBus' else [source,number,bound,variant if source=='kmbLwb' else None],separators=(',',':'))
def signature(stops):
 h=2166136261
 for c in json.dumps([[s[0],s[1]] for s in stops],separators=(',',':')):h=((h^ord(c))*16777619)&0xffffffff
 return h
def seconds(s):
 assert re.fullmatch(r'\d{2,}:[0-5]\d:[0-5]\d',s),s
 h,m,v=map(int,s.split(':'));return h*3600+m*60+v

def classification_flags(routes):
 if not routes or any(r.get('SERVICE_MODE') not in ['A','N','NT','R','T'] or r.get('SPECIAL_TYPE') not in ['0','1','2','3'] for r in routes):return None
 flags={(r.get('SERVICE_MODE'),r.get('SPECIAL_TYPE') in ['1','3']) for r in routes}
 return next(iter(flags)) if len(flags)==1 else None

EVIDENCE=Path(__file__).with_name('bus-timetable-stop-evidence.json')
def stop_evidence():
 # Operator, API stop, TD stop, both original labels and rounded separation.
 rows=read(EVIDENCE)
 evidence={tuple(row[:-1]):row[-1] for row in rows}
 assert len(rows)==len(evidence) and all(0<=d<=200 for d in evidence.values())
 return evidence

def match_proof(source,stops,visits,geo,evidence,approved=False):
 if len(stops)!=len(visits) or len(stops)<2:return None
 direct=offsets=0
 for s,v in zip(stops,visits):
  tid=v['STOP_ID']
  if None in s[4:6] or tid not in geo:return None
  metres=distance(s[4:6],geo[tid])
  named=same_stop_name(s,v)
  if named and (metres<=100 or approved):
   direct+=1
   continue
  expected=evidence.get((source,s[1],tid,s[2],v['STOP_NAMEC']))
  if expected is None or abs(metres-expected)>2 or metres>200:return None
  offsets+=int(metres>100)
 if direct==len(stops):return 'baseline'
 # Never match a path from aliases alone, even if all IDs are known.
 if direct>=max(2,len(stops)*0.6) and offsets<=max(1,len(stops)//5):return 'stopEvidence'
 return None

def category_path(source,ss,vv,geo,evidence,consensus):
 # Classification only. A partial path must never supply a timetable or a boarding ID.
 def anchor(s,v):
  tid=v['STOP_ID']
  if None in s[4:6] or tid not in geo:return False
  metres=distance(s[4:6],geo[tid])
  if metres<=100 and same_stop_name(s,v):return True
  expected=evidence.get((source,s[1],tid,s[2],v['STOP_NAMEC']))
  return expected is not None and metres<=200 and abs(metres-expected)<=2
 if not ss or not vv:return False
 first,last=anchor(ss[0],vv[0]),anchor(ss[-1],vv[-1])
 if not consensus:
  # Mixed families need both termini and the same positional chain. Only tolerate
  # one local stop-label/coordinate discrepancy, never an insertion or a shortcut.
  if not (first and last) or len(ss)!=len(vv) or len(ss)<10:return False
  gaps=[(s,v) for s,v in zip(ss,vv) if not anchor(s,v)]
  return len(gaps)<=1 and all(None not in s[4:6] and v['STOP_ID'] in geo
   and distance(s[4:6],geo[v['STOP_ID']])<=150 for s,v in gaps)
 # Citybus can split a TD loop or publish a union. Require an anchored terminus
 # and an ordered chain, consuming each repeated stop at most once.
 if not (first or last):return False
 if len(ss)==2 and len(vv)==3 and source=='citybus':
  return (first and anchor(ss[1],vv[1])) or (last and anchor(ss[0],vv[1]))
 if not first:ss,vv=ss[::-1],vv[::-1]
 prev=[0]*len(vv)
 for s in ss[1:]:
  row=[0]
  for j,v in enumerate(vv[1:],1):
   row.append(prev[j-1]+1 if anchor(s,v) else max(prev[j],row[-1]))
  prev=row
 return 1+prev[-1]>=max(3,0.75*min(len(ss),len(vv)))

def build(args):
 evidence=stop_evidence()
 z=zipfile.ZipFile(args.gtfs)
 def gtfs_rows(n):return csv.DictReader(io.TextIOWrapper(z.open(n),encoding='utf-8-sig'))
 geo={r['stop_id']:(float(r['stop_lat']),float(r['stop_lon'])) for r in gtfs_rows('stops.txt')}
 tdroot=ET.parse(args.td/'td-routes.xml').getroot();td={r.findtext('ROUTE_ID'):{c.tag:c.text for c in r} for r in tdroot}
 visits=defaultdict(list)
 visitroot=ET.parse(args.td/'td-visits.xml').getroot()
 for r in visitroot:visits[r.findtext('ROUTE_ID'),r.findtext('ROUTE_SEQ')].append({c.tag:c.text for c in r})
 for ss in visits.values():ss.sort(key=lambda s:int(s['STOP_SEQ']))
 index=read(DATA/'nearby-stop-routes.json');rawnames=read(DATA/'nearby-stops.json')['stops'];apps={}
 def add(source,number,bound,variant,ss,destination,line=None):
  k=key(source,number,bound,variant,line);old=apps.get(k);aliases=[]
  # A reviewed direction may name the same terminus differently from the nearby snapshot.
  # Accept that label only at the same exact API identity and complete ordered stop IDs.
  if old and [(s[0],s[1]) for s in old['stops']]==[(s[0],s[1]) for s in ss] and old['destination']!=destination:
   aliases=[old['destination'],*old.get('destinationAliases',[])]
  apps[k]={'source':source,'number':number,'stops':ss,'destination':destination,'destinationAliases':aliases}
 for source,table in index['sources'].items():
  nm={s[0]:(s[1],s[2],s[3],s[4]) for s in rawnames[source]};ss=defaultdict(list)
  for sid,rows in table['stops'].items():
   for i,seq in rows:ss[i].append((seq,sid,*nm.get(sid,('','',None,None))))
  for i,row in enumerate(table['routes']):add(source,row[0],'outbound' if row[1]=='O' else 'inbound',row[2],sorted(ss[i]),row[3:5])
 for p in read(DATA/'mtr-bus-static.json')['patterns']:add('mtrBus',p['number'],p['direction'],p['referenceId'],[(s['seq'],s['id'],s['name']['zh'],s['name']['en'],s['coordinate']['latitude'],s['coordinate']['longitude']) for s in p['stops']],[p['destination']['zh'],p['destination']['en']],p['lineRef'])
 # Joint mappings can veto an inconsistent direction, never supply a missing timetable.
 mapping=read(DATA/'bus-service-mapping.json')
 joint={}
 for row in mapping['joint']:
  pairs=row.get('tdServices',[])
  if not pairs:continue
  number=row['number']
  for variant,rid,bound in pairs:
   joint[key('kmbLwb',number,'outbound' if row['kmbBound']=='O' else 'inbound',variant)]={(rid,bound)}
  joint[key('citybus',number,'outbound' if row['citybusBound']=='O' else 'inbound',None)]={(r,b) for _,r,b in pairs}
 # Citybus union paths may remain unmapped.
 nm={s[0]:(s[1],s[2],s[3],s[4]) for s in rawnames['citybus']}
 for p in mapping['citybus']:
  add('citybus',p['number'],'outbound' if p['bound']=='O' else 'inbound',None,[(int(n),str(sid),*nm.get(str(sid),('','',None,None))) for n,sid in p['stops']],p['destination'])
 approved={k:(str(v['td'][1]),str(v['td'][2])) for k,v in read(DATA/'nearby-bus-fares.json')['records'].items()}
 approved.update({k:(str(v['td'][1]),str(v['td'][2])) for k,v in read(DATA/'bus-route-geometry-approvals.json')['approvals'].items()})
 candidates=defaultdict(list);links=defaultdict(dict);families=defaultdict(list)
 for route in td.values():
  if route.get('ROUTE_TYPE')=='1':
   for source,companies in {'kmbLwb':{'KMB','LWB'},'citybus':{'CTB'},'nlb':{'NLB'},'mtrBus':{'LRTFeeder'}}.items():
    if companies & set((route.get('COMPANY_CODE') or '').split('+')):families[source,route['ROUTE_NAMEE']].append(route)
 for (rid,bound),ss in visits.items():
  route=td.get(rid,{})
  if route.get('ROUTE_TYPE')!='1':continue
  for source,companies in {'kmbLwb':{'KMB','LWB'},'citybus':{'CTB'},'nlb':{'NLB'},'mtrBus':{'LRTFeeder'}}.items():
   if companies & set((route.get('COMPANY_CODE') or '').split('+')):
    candidates[source,route['ROUTE_NAMEE'],len(ss)].append((rid,bound,ss))
    for lang,field in [('zh','HYPERLINK_C'),('en','HYPERLINK_E')]:
     url=route.get(field) or ''
     if re.match(r'https://(?:search\.kmb\.hk|mobile\.citybus\.com\.hk|www\.nlb\.com\.hk|www\.mtr\.com\.hk)/',url):links[source+':'+route['ROUTE_NAMEE']].setdefault(lang,set()).add(url)
 services={}
 def service(k,a,rs,proof):
  if classification_flags(rs) is None:return
  r=rs[0]
  services[k]={'mode':r.get('SERVICE_MODE'),'special':r.get('SPECIAL_TYPE'),'destination':a['destination'],'tdRoutes':[r['ROUTE_ID'] for r in rs],'proof':proof}
  if a.get('stops'):
   services[k]['signature']=signature(a['stops'])
   if a.get('destinationAliases'):services[k]['destinationAliases']=a['destinationAliases']
 matches={};proofs={};reasons={};reverse=Counter()
 for k,a in apps.items():
  ss=a['stops'];found={}
  options=candidates[a['source'],a['number'],len(ss)]
  for rid,bound,vv in options:
   proof=match_proof(a['source'],ss,vv,geo,evidence,approved.get(k)==(rid,bound))
   if proof:found[rid,bound]=proof
  reverse.update((a['source'],pair) for pair in found)
  if k in joint and found and not joint[k].issuperset(found):
   reasons[k]='jointConflict';continue
  if found:service(k,a,[td[rid] for rid,bound in found],'full-sequence')
  if len(found)==1:
   matches[k],proofs[k]=next(iter(found.items()))
  else:reasons[k]='ambiguous' if found else 'stopMismatch' if options else 'noCandidate'
 # Classification can use a verified catalogue endpoint pair independently of GTFS trips.
 # All published TD variants in that operator/number family must agree on the flags.
 catalogues={}
 for source,filename in [('kmbLwb','kmb-routes.json'),('citybus','ctb-routes.json'),('nlb','nlb-routes.json')]:
  raw=read(args.td/filename)
  for r in raw['routes' if source=='nlb' else 'data']:
   if source=='kmbLwb':
    k=key(source,r['route'],'outbound' if r['bound']=='O' else 'inbound',str(r['service_type']));origin=[r.get('orig_tc',''),r.get('orig_en','')];destination=[r.get('dest_tc',''),r.get('dest_en','')];number=r['route']
   elif source=='nlb':
    number=r['routeNo'];k=key(source,number,'',str(r['routeId']));zh=(r.get('routeName_c') or '').split('>');en=(r.get('routeName_e') or '').split('>')
    if len(zh)!=2 or len(en)!=2:continue
    origin=[zh[0].strip(),en[0].strip()];destination=[zh[1].strip(),en[1].strip()]
   else:
    number=r['route'];origin=[r.get('orig_tc',''),r.get('orig_en','')];destination=[r.get('dest_tc',''),r.get('dest_en','')]
    for k,a in apps.items():
     if a['source']==source and a['number']==number:catalogues[k]=(source,number,origin,destination)
    continue
   catalogues[k]=(source,number,origin,destination)
 for k,a in apps.items():
  if a['source']=='mtrBus' and a['stops']:catalogues[k]=(a['source'],a['number'],list(a['stops'][0][2:4]),a['destination'])
 def same_endpoint(a,b):return any(norm(x) and norm(x)==norm(y) for x,y in zip(a,b))
 def endpoints(r,origin,destination,qualified=False):
  def matches(label,end):
   expected=[r.get('LOC_'+end+'_NAMEC'),r.get('LOC_'+end+'_NAMEE')]
   # A qualified terminus (e.g. a via-school loop) can compete with the
   # unqualified label. Prefixes can veto a match but never establish one.
   return same_endpoint(label,expected) or (qualified and any(norm(x) and norm(y).startswith(norm(x)) for x,y in zip(label,expected)))
  return (matches(origin,'START') and matches(destination,'END')) or (matches(origin,'END') and matches(destination,'START'))
 for k,(source,number,origin,destination) in catalogues.items():
  if k in services or reasons.get(k)=='jointConflict':continue
  rs=families[source,number]
  if not rs:continue
  verified=any(endpoints(r,origin,destination) for r in rs)
  if verified and k in apps:service(k,apps[k],rs,'catalogue-endpoints-and-family-consensus')
 # Reuse confirmed operator mappings, without propagating a partner's variant
 # to the entire Citybus direction. Keep the GTFS candidate set untouched.
 unresolved={}
 for k,a in apps.items():
  if k in services:continue
  source=a['source'];rs=families[source,a['number']]
  if not rs:unresolved[k]='noOperatorRoute';continue
  if source=='kmbLwb' and k in joint and reasons.get(k)!='jointConflict':
   verified=[r for r in rs if any((r['ROUTE_ID'],b) in joint[k] and visits.get((r['ROUTE_ID'],b)) for b in ('1','2'))]
   if verified:service(k,a,verified,'joint-variant')
   if k in services:continue
  if reasons.get(k)=='jointConflict':unresolved[k]='jointConflict';continue
  consensus=classification_flags(rs) is not None
  night=all(r.get('SERVICE_MODE') in ('N','NT') for r in rs)
  paths=[r for r in rs if any(category_path(source,a['stops'],visits.get((r['ROUTE_ID'],b),[]),geo,evidence,consensus or night) for b in ('1','2'))]
  if paths and consensus:service(k,a,rs,'ordered-family-consensus')
  elif paths and night:
   # N and NT share only the night restriction. Do not claim specific hours.
   service(k,a,[r for r in rs if r['SERVICE_MODE']=='N'],'common-night')
   if k in services:services[k]['tdRoutes']=[r['ROUTE_ID'] for r in rs]
  elif source!='citybus':
   # A Citybus direction may contain multiple variants with different restrictions.
   # An exact operator variant can additionally use distinctive catalogue termini.
   if paths:service(k,a,paths,'positional-path')
   if not paths and k in catalogues and source in ('kmbLwb','mtrBus'):
    _,_,orig,dest=catalogues[k]
    ends=[r for r in rs if endpoints(r,orig,dest)]
    competing=[r for r in rs if endpoints(r,orig,dest,True)]
    if len(ends)==1 and classification_flags(competing) and any(
     category_path(source,a['stops'],visits.get((ends[0]['ROUTE_ID'],b),[]),geo,evidence,True) for b in ('1','2')):
     service(k,a,ends,'variant-endpoints-and-path')
  if k not in services:unresolved[k]='insufficientPath' if consensus else 'mixedFamily'
 assert set(services).isdisjoint(unresolved) and set(services)|set(unresolved)==set(apps)

 # Identical station sequences do not prove which API service variant owns the departures.
 for k,v in matches.items():
  if reverse[apps[k]['source'],v]!=1:reasons[k]='sharedVariant'
 matches={k:v for k,v in matches.items() if reverse[apps[k]['source'],v]==1}
 routes={r['route_id']:r for r in gtfs_rows('routes.txt')};wanted=set(matches.values());trips={}
 for r in gtfs_rows('trips.txt'):
  fields=r['trip_id'].split('-');assert len(fields)==4 and fields[0]==r['route_id'] and fields[2]==r['service_id']
  pair=fields[0],fields[1]
  if pair in wanted:
   gt=routes.get(pair[0]);tdr=td[pair[0]]
   if gt and gt['route_type']=='3' and gt['route_short_name']==tdr['ROUTE_NAMEE'] and set(gt['agency_id'].split('+'))==set(tdr['COMPANY_CODE'].split('+')):trips[r['trip_id']]={'pair':pair,'service':r['service_id'],'stops':[]}
 for r in gtfs_rows('stop_times.txt'):
  if r['trip_id'] in trips:trips[r['trip_id']]['stops'].append(r)
 frequencies=defaultdict(list)
 for r in gtfs_rows('frequencies.txt'):
  if r['trip_id'] in trips:
   start,end,headway=seconds(r['start_time']),seconds(r['end_time']),int(r['headway_secs']);assert end>=start and headway>0
   frequencies[r['trip_id']].append((start,end,headway))
 schedules=defaultdict(lambda:defaultdict(lambda:{'fixed':set(),'frequency':set()}));excluded=Counter()
 for tid,t in trips.items():
  vv=sorted(t['stops'],key=lambda s:int(s['stop_sequence']));tdv=visits[t['pair']]
  if [r['stop_id'] for r in vv]!=[r['STOP_ID'] for r in tdv] or not vv or vv[0]['pickup_type']!='0':excluded[t['pair']]+=1;continue
  bucket=schedules[t['pair']][t['service']]
  if frequencies[tid]:bucket['frequency'].update(frequencies[tid])
  elif vv[0]['departure_time'] and vv[0]['timepoint']=='1':bucket['fixed'].add(seconds(vv[0]['departure_time']))
 records={};used=set()
 for k,(rid,bound) in matches.items():
  a=apps[k];r=td[rid];days={sid:{'fixed':sorted(v['fixed']),'frequency':sorted(v['frequency'])} for sid,v in schedules[rid,bound].items() if v['fixed'] or v['frequency']}
  if not days:reasons[k]='noSchedule';continue
  used.update(days)
  records[k]={'td':[r['COMPANY_CODE'],rid,bound],'number':a['number'],'signature':signature(a['stops']),'destination':a['destination'],'mode':r.get('SERVICE_MODE'),'special':r.get('SPECIAL_TYPE'),'days':days,'partial':bool(excluded[rid,bound]),'links':{lang:r[field] for lang,field in [('zh','HYPERLINK_C'),('en','HYPERLINK_E')] if re.match(r'https://(?:search\.kmb\.hk|mobile\.citybus\.com\.hk|www\.nlb\.com\.hk|www\.mtr\.com\.hk)/',r.get(field) or '')}}
 calendars={r['service_id']:{'week':[int(r[n]) for n in ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']],'start':r['start_date'],'end':r['end_date'],'exceptions':[]} for r in gtfs_rows('calendar.txt') if r['service_id'] in used}
 for r in gtfs_rows('calendar_dates.txt'):
  if r['service_id'] in used:
   c=calendars.setdefault(r['service_id'],{'week':[0]*7,'start':'','end':'','exceptions':[]});c['exceptions'].append([r['date'],int(r['exception_type'])])
 assert used<=set(calendars),'Missing GTFS service calendar'
 fallback={k:{lang:next(iter(urls)) for lang,urls in v.items() if len(urls)==1} for k,v in links.items()}
 date_rows=list(csv.reader(args.date.open(encoding='utf-8-sig')));updated=date.fromisoformat(date_rows[1][0]).isoformat()
 assert updated==tdroot.attrib['generated'][:10]==visitroot.attrib['generated'][:10],'XML/GTFS revision differs; obtain a matching TD revision'
 result={'version':1,'updatedOn':updated,'credit':'Transport Department, HKSAR Government, via DATA.GOV.HK. Rights belong to the Government and relevant organisations.','sources':{'xml':'https://data.gov.hk/tc-data/dataset/hk-td-tis_14-routes-fares-xml','gtfs':'https://data.gov.hk/tc-data/dataset/hk-td-tis_11-pt-headway-en'},'sha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in [args.td/'td-routes.xml',args.td/'td-visits.xml',args.gtfs,args.date]},'calendars':calendars,'records':records,'links':fallback,'coverage':{'candidates':dict(Counter(a['source'] for a in apps.values())),'mapped':dict(Counter(apps[k]['source'] for k in records)),'companies':dict(Counter(r['td'][0] for r in records.values())),'unmapped':[k for k in apps if k not in records]}}
 for name in ['nearby-stop-routes.json','nearby-stops.json','mtr-bus-static.json','bus-service-mapping.json','nearby-bus-fares.json','bus-route-geometry-approvals.json']:result['sha256'][name]=sha256((DATA/name).read_bytes()).hexdigest()
 result['services']=services
 result['serviceCoverage']={'mapped':dict(Counter(apps[k]['source'] for k in services)),
  'proofs':dict(Counter(v['proof'] for v in services.values())),'unresolved':unresolved}
 print(result['serviceCoverage']|{'unresolved':Counter(unresolved.values())})
 result['serviceUpdatedOn']=tdroot.attrib['generated'][:10]
 for filename in ['kmb-routes.json','ctb-routes.json','nlb-routes.json']:result['sha256'][filename]=sha256((args.td/filename).read_bytes()).hexdigest()
 assert set(reasons)==set(result['coverage']['unmapped'])
 result['coverage']['proofs']=dict(Counter(proofs[k] for k in records))
 result['coverage']['excluded']=dict(Counter(reasons.values()))
 result['sha256'][EVIDENCE.name]=sha256(EVIDENCE.read_bytes()).hexdigest()
 result['matching']='Operator and route, unique ordered stops with names and coordinates or pinned stop-pair evidence, reverse-unique API variants, exact GTFS TD stop IDs and order'
 args.output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
 print(json.dumps(result['coverage']|{'unmapped':len(reasons)},ensure_ascii=False))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--td',type=Path,required=True);p.add_argument('--gtfs',type=Path,required=True);p.add_argument('--date',type=Path,required=True);p.add_argument('--output',type=Path,default=DATA/'bus-timetables.json');build(p.parse_args())
