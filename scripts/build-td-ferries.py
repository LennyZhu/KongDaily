"""python3 scripts/build-td-ferries.py DIR (existing TD gtfs.zip + gtfs-date.csv)."""
import csv, hashlib, io, json, sys, zipfile
from pathlib import Path

# TD franchised/licensed services, keyed by corridor and GTFS variants. Exclude kaitos.
groups = [
 ('star', [7030], '尖沙咀 中環'), ('star',[7031],'尖沙咀 灣仔'),
 ('sunFerry',[7005],'中環 長洲'), ('sunFerry',[7006],'中環 梅窩'),
 ('sunFerry',[7019],'北角 紅磡'), ('sunFerry',[7020],'北角 九龍城'),
 ('sunFerry',[7015,7000008,7000009,7000010],'坪洲 梅窩 芝麻灣 長洲'),
 ('fortuneFerry',[7059],'中環 紅磡'), ('fortuneFerry',[7021,7056],'北角 觀塘 啟德'),
 ('fortuneFerry',[7025,7000003,7000004],'屯門 東涌 沙螺灣 大澳'),
 ('fortuneFerry',[7000037,7000038,7000039,7000040],'水上的士'),
 ('coral',[7022],'西灣河 觀塘'), ('coral',[7023],'西灣河 三家村'),
 ('tsuiWah',[7004],'香港仔 北角村 榕樹灣'), ('chuenKee',[7003],'香港仔 模達 索罟灣'),
 ('discovery',[7010,7000023],'中環 愉景灣'), ('pengChau',[7041,7000016],'愉景灣 梅窩'),
 ('tsuiWah',[7032,7000013],'坪洲 聖母神樂院 愉景灣'),
 ('parkIsland',[7017],'馬灣 中環'), ('parkIsland',[7018],'馬灣 荃灣')]
names = """101101 長洲渡輪碼頭 Cheung Chau Pier
101102 中環5號渡輪碼頭 Central Pier 5
101103 馬灣（珀麗灣） Ma Wan (Park Island)
101104 中環2號渡輪碼頭 Central Pier 2
101105 荃灣 Tsuen Wan
101107 梅窩 Mui Wo
101108 中環6號渡輪碼頭（東泊位） Central Pier 6 (East Berth)
101109 坪洲渡輪碼頭 Peng Chau Pier
101110 北角（西） North Point (West)
101111 紅磡（北） Hung Hom (North)
101112 九龍城 Kowloon City
101113 屯門（D泊位） Tuen Mun (D)
101114 東涌發展碼頭（東） Tung Chung Development Pier (East)
101115 芝麻灣 Chi Ma Wan
101117 沙螺灣 Sha Lo Wan
101118 灣仔 Wan Chai
101119 尖沙咀天星 Tsim Sha Tsui Star Ferry
101120 大澳海濱長廊 Tai O Promenade
101122 北角村 Pak Kok Tsuen
101123 榕樹灣 Yung Shue Wan
101124 索罟灣公眾 Sok Kwu Wan Public
101125 香港仔 Aberdeen
101127 愉景灣 Discovery Bay
101128 愉景灣稔樹灣 Discovery Bay (Nim Shue Wan)
101320 觀塘 Kwun Tong
101321 西灣河 Sai Wan Ho
101322 三家村 Sam Ka Tsuen
101323 模達 Mo Tat
101337 中環3號渡輪碼頭 Central Pier 3
101339 中環7號渡輪碼頭 Central Pier 7
101340 大水坑（聖母神樂院） Tai Shui Hang (Trappist Monastery)
101349 北角（東） North Point (East)
101350 梅窩梯台 Mui Wo Landing Steps
101355 啟德跑道公園 Kai Tak Runway Park
101356 坪洲公眾 Peng Chau Public
101357 紅磡（南） Hung Hom (South)
101358 中環8號渡輪碼頭（西泊位） Central Pier 8 (West)
80000002 尖沙咀東 Tsim Sha Tsui East
80000003 中環9號渡輪碼頭 Central Pier 9
80000015 灣仔會展 Wan Chai HKCEC
80000019 愉景灣北 Discovery Bay North
80000025 西九 WestK Quay"""
english = dict(zip('尖沙咀 中環 灣仔 長洲 梅窩 北角 紅磡 九龍城 坪洲 芝麻灣 觀塘 啟德 屯門 東涌 沙螺灣 大澳 水上的士 西灣河 三家村 香港仔 北角村 榕樹灣 模達 索罟灣 愉景灣 聖母神樂院 馬灣 荃灣'.split(),
 'Tsim Sha Tsui|Central|Wan Chai|Cheung Chau|Mui Wo|North Point|Hung Hom|Kowloon City|Peng Chau|Chi Ma Wan|Kwun Tong|Kai Tak|Tuen Mun|Tung Chung|Sha Lo Wan|Tai O|Water Taxi|Sai Wan Ho|Sam Ka Tsuen|Aberdeen|Pak Kok Tsuen|Yung Shue Wan|Mo Tat|Sok Kwu Wan|Discovery Bay|Trappist Monastery|Ma Wan|Tsuen Wan'.split('|')))

base = Path(sys.argv[1])
z = zipfile.ZipFile(base/'gtfs.zip')
def rows(name):
    return csv.DictReader(io.TextIOWrapper(z.open(name+'.txt'), encoding='utf-8-sig'))
def label(zh,en):
    return {'zh-HK':zh,'en':en}
def minutes(s):
    h,m,sec = map(int,s.split(':'))
    assert not sec and h<48 and m<60
    return h*60+m
date = (base/'gtfs-date.csv').read_text().splitlines()[1].strip()
geo = {r['stop_id']:r for r in rows('stops')}
piers = {}
for line in names.splitlines():
    key,zh,en = line.split(' ',2)
    stop = geo[key]
    piers[key] = dict(name=label(zh,en),latitude=float(stop['stop_lat']),longitude=float(stop['stop_lon']))
# LandsD Location Search 大廟灣公眾碼頭 HK1980 (847804,814573), TD Tin Hau service.
piers['jhb'] = dict(name=label('大廟灣公眾','Joss House Bay Public'),latitude=22.269955,longitude=114.288803)
urls={r['route_id']:r['route_url'] for r in rows('routes') if r['agency_id']=='FERRY'}
ids={str(i) for _,variants,_ in groups for i in variants}
trips={r['trip_id']:dict(day=r['service_id'],calls=[],bands=[]) for r in rows('trips') if r['route_id'] in ids}
for r in rows('stop_times'):
    trip=trips.get(r['trip_id'])
    if trip is None: continue
    assert int(r['stop_sequence'])==len(trip['calls'])+1 and r['stop_id'] in piers
    trip['calls'].append((r['stop_id'],r['pickup_type'],r['drop_off_type'],r['departure_time']))
for r in rows('frequencies'):
    if r['trip_id'] in trips:
        trips[r['trip_id']]['bands'].append([minutes(r['start_time']),minutes(r['end_time']),int(r['headway_secs'])])
prices={r['fare_id']:r['price'] for r in rows('fare_attributes')}
fares={(r['route_id'],r['origin_id'],r['destination_id']):prices[r['fare_id']] for r in rows('fare_rules') if r['route_id'] in ids}
patterns={}
for key,t in trips.items():
    variant,bound=key.split('-')[:2]
    calls=t['calls']
    path=[c[0] for c in calls]
    assert calls[-1][2]=='0' and calls[0][1]=='0'
    for idx,(origin,pickup,_,time) in enumerate(calls[:-1]):
        if pickup!='0': continue
        identity=f'{variant}-{bound}-{origin}-{path[-1]}'
        pattern=patterns.setdefault(identity,dict(id=identity,path=path,boarding=idx,days={},fare=fares.get((variant,origin,path[-1]))))
        assert pattern['path']==path
        day=pattern['days'].setdefault(t['day'],dict(times=[],bands=[]))
        if t['bands'] and not idx:day['bands'].extend(t['bands'])
        elif time and not t['bands']:day['times'].append(minutes(time))
for p in patterns.values():
    for d in p['days'].values():
        d['times']=sorted(set(d['times']))
        d['bands'].sort()
used={t['day'] for t in trips.values()}
days={r['service_id']:dict(week=''.join(list(r.values())[1:8]),start=r['start_date'],end=r['end_date'],exceptions={}) for r in rows('calendar') if r['service_id'] in used}
for r in rows('calendar_dates'):
    if r['service_id'] in days:days[r['service_id']]['exceptions'][r['date']]=int(r['exception_type'])
assert set(days)==used
# Display logic splits Mon-Sat plus supplements into weekdays and Saturdays.
assert days['319']['week']=='1111110' and days['287']['week']=='1111100' and days['288']['week']=='0000010'
assert days['319']['exceptions']=={**days['287']['exceptions'],**days['288']['exceptions']}
assert all(d['start']=='20200101' and d['end']=='20991231' for d in days.values())
routes=[]
for operator,variants,title in groups:
    selections=[]
    for variant in variants:
        selected=[p for k,p in sorted(patterns.items()) if k.startswith(str(variant)+'-')]
        assert selected
        selections.extend(selected)
    routes.append(dict(operator=operator,id=variants[0],anchor=urls[str(variants[0])].split('#')[1],
        name=label(title.replace(' ',' – '),' – '.join(english[x] for x in title.split())),patterns=selections))
# Local stable identity for the annual service absent from GTFS.
routes.append(dict(operator='sunFerry',id=99001,anchor='',name=label('北角 – 大廟灣（天后誕）','North Point – Joss House Bay (Tin Hau Festival)'),
    patterns=[dict(id='festival-'+a,path=[a,b],boarding=0,days={}) for a,b in [('101110','jhb'),('jhb','101110')]]))
data=dict(date=date,sha256=hashlib.sha256((base/'gtfs.zip').read_bytes()).hexdigest(),piers=piers,days=days,routes=routes)
Path('assets/data/td-ferries.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
print(date,len(routes),len(piers),len(patterns),len(days))
