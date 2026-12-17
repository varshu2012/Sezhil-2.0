"""Fetch a seeded selection from public GitHub dataset trees into a scratch folder."""
import requests, random, pathlib, concurrent.futures, threading, time, json
from PIL import Image
from io import BytesIO
root = pathlib.Path('data')
root.mkdir(exist_ok=True)
local = threading.local()
def get(url):
    if not hasattr(local,'session'):
        local.session=requests.Session()
    for attempt in range(3):
        try:
            r=local.session.get(url,timeout=20)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            time.sleep(1+attempt)
    raise IOError(url)

repo='spMohanty/PlantVillage-Dataset'
api='https://api.github.com/repos/'+repo+'/git/trees/'
def tree(ref):
    return json.loads(get(api+ref))['tree']
def child(ref,name):
    return next(x['sha'] for x in tree(ref) if x['path']==name)
folders=tree(child(child('master','raw'),'color'))
classes=sorted(x['path'] for x in folders if x['path'].startswith('Tomato'))
print(classes,flush=True)
def select(folder):
    label=folder['path']
    if label.startswith('Tomato'):
        n,i=260,classes.index(label)
    else:
        n,i=32,10
    files=[x['path'] for x in tree(folder['sha']) if x['path'].lower().endswith(('.jpg','.jpeg','.png'))]
    random.Random(label).shuffle(files)
    return [(i,repo+'/master/raw/color/'+label+'/'+f) for f in files[:n]]
def save(job):
    i,path=job
    import hashlib
    dst=root/str(i)/(hashlib.sha1(path.encode()).hexdigest()+'.jpg')
    if dst.exists():return 1
    dst.parent.mkdir(exist_ok=True)
    try:
        image=Image.open(BytesIO(get('https://raw.githubusercontent.com/'+path))).convert('RGB')
        image.resize((160,160)).save(dst,quality=94)
        return 1
    except Exception:return 0
with concurrent.futures.ThreadPoolExecutor(10) as ex:
    groups=list(ex.map(select,folders))
jobs=[j for group in groups for j in group]
random.Random(42).shuffle(jobs)
json.dump([classes,jobs],open('manifest.json','w'))
with concurrent.futures.ThreadPoolExecutor(14) as ex:
    ok=0
    for i,r in enumerate(ex.map(save,jobs)):
        ok+=r
        if i%100==0:print(i,ok,flush=True)
print('Downloaded',ok)
