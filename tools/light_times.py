"""Round L: print the medians from a result file of time_light.py.

Usage: python tools/light_times.py <result.json> effects|combos|game|capacity|memory
"""
import json
import sys
from collections import defaultdict
from statistics import median
rs=json.load(open(sys.argv[1]))
kind=sys.argv[2]
g=defaultdict(list)
for r in rs:
    if r['kind']!=kind: continue
    if 'error' in r: print('ERROR',r['version'],r['error'][:300]); continue
    print(r['load'],r['version'],r.get('weather'),r['backend'],r['size'],'frame',r['frameMs'],r['visible'],r['seconds'],'s',r['power'])
    for n,c in r.get('costs',{}).items():
        for k,v in (c.items() if kind=='game' else [(None,c)]):
            g[(r.get('weather'),r['version'],n if k is None else n+' / '+k)].append(v)
for k,v in g.items():
    print(k[0],k[1],k[2].ljust(24),'gpu',[x['gpu'] for x in v],'med',round(median(x['gpu'] for x in v),2),'cpu',round(median(x['cpu'] for x in v),2),'first',[x.get('longestFrame') for x in v],'apart',[x['apart'] for x in v])
for r in rs:
    if r['kind'] == kind == 'capacity' and 'error' not in r:
        print(r['version'], r['weather'], r['bits'], 'bits, ms taken from a 60 fps frame:', r['ms'], r['power'])
    if r['kind'] == kind == 'memory' and 'error' not in r:
        print(r['version'], r['combo'], r['gpuMemoryMB'], 'MB')
