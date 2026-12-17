"""Add small field images and maintain the original independent test split."""
import requests, pathlib, hashlib, concurrent.futures, threading
from io import BytesIO
from PIL import Image
repo='pratikkayal/PlantDoc-Dataset'
tree=requests.get(f'https://api.github.com/repos/{repo}/git/trees/master?recursive=1',timeout=60).json()['tree']
labels=['Tomato leaf bacterial spot','Tomato Early blight leaf','Tomato leaf late blight','Tomato mold leaf','Tomato Septoria leaf spot','Tomato two spotted spider mites leaf','','Tomato leaf yellow virus','Tomato leaf mosaic virus','Tomato leaf']
local=threading.local()
def download(x):
    split,label,file=x['path'].split('/')
    if label not in labels and 'tomato' in label.lower():return 0
    i=labels.index(label) if label in labels else 10
    if split=='train' and i==10 and int(x['sha'][:2],16)>55:return 0
    dst=pathlib.Path(split,str(i),x['sha']+'.jpg')
    dst.parent.mkdir(parents=True,exist_ok=True)
    if dst.exists():return 1
    if not hasattr(local,'client'):local.client=requests.Session()
    try:
        url=f'https://raw.githubusercontent.com/{repo}/master/'+requests.utils.quote(x['path'])
        r=local.client.get(url,timeout=25)
        r.raise_for_status()
        im=Image.open(BytesIO(r.content)).convert('RGB')
        im.resize((160,160)).save(dst,quality=94)
        return 1
    except Exception:return 0
jobs=[x for x in tree if x['path'].count('/')==2 and x['size']<450000 and x['path'].lower().endswith(('.jpg','.png','.jpeg'))]
print(len(jobs),flush=True)
with concurrent.futures.ThreadPoolExecutor(8) as ex:print(sum(ex.map(download,jobs)))
