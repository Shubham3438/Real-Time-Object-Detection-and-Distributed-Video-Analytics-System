"""Run against a local Compose deployment."""
import json,time,urllib.request as http
from pathlib import Path
from urllib.error import HTTPError
base='http://localhost:8090'
def stats():
    return json.load(http.urlopen(base+'/stats',timeout=5))
def send(query,body):
    return json.load(http.urlopen(http.Request(base+'/detect?'+query,data=body,headers={'Content-Type':'image/jpeg'}),timeout=15))
start=stats()
image=Path('demo.jpg').read_bytes()
for model in ['base','custom']:
    query=f'model={model}&size=640&threshold=0.25'
    one=send(query,image)
    two=send(query,image)
    assert one['objects'] and two['objects']==one['objects'] and two['hit']
try:
    send('size=20',image)
    raise AssertionError()
except HTTPError as exc:
    assert exc.code==400
for _ in range(50):
    current=stats()
    if current['frames']>=start['frames']+4 and current['hits']>=start['hits']+2:
        print('PASS',current)
        break
    time.sleep(.2)
else:
    raise AssertionError('No Kafka stats')
