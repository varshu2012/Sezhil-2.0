"""Build a single offline HTML file using Python's standard library."""
from base64 import b64encode
from pathlib import Path
import sys
import re
from hashlib import sha256

root=Path(__file__).resolve().parent
def read(path):
    return (root/path).read_text(encoding='utf8')
def data(path):
    return b64encode((root/path).read_bytes()).decode()
def digest(s):
    return "'sha256-"+b64encode(sha256(s.encode()).digest()).decode()+"'"

def build(output):
    if output.resolve()==root/'image.html':
        raise ValueError('Use a different output path')
    page=read('image.html')
    style=read('style.css')
    page=page.replace('<link rel="stylesheet" href="style.css">','<style>'+style+'</style>')
    page=page.replace('src="vine.svg"', 'src="data:image/svg+xml;base64,'+data('vine.svg')+'"')
    code="\n".join(read(file) for file in ('scan.mjs','sync.mjs','app.mjs'))
    code=re.sub('^import .*','',code,flags=re.MULTILINE)
    code=code.replace('export ','')
    begin=code.index('  const {ImageClassifier')
    end=code.index("delegate:'CPU'",begin)
    pre="""  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  const asset=(s,type)=>URL.createObjectURL(new Blob([decode(s)],{type}))
  const {ImageClassifier,FilesetResolver}=await import(asset('BUNDLE','text/javascript'))
  const fast=await FilesetResolver.isSimdSupported()
  const assets={
    wasmLoaderPath:asset(fast?'FAST_JS':'SLOW_JS','text/javascript'),
    wasmBinaryPath:asset(fast?'FAST_BIN':'SLOW_BIN','application/wasm')
  }
  return ImageClassifier.createFromOptions(assets,{
    baseOptions:{modelAssetBuffer:decode('MODEL'),"""
    for name,file in [('BUNDLE','vision_bundle.mjs'),('FAST_JS','vision_wasm_internal.js'),
                      ('FAST_BIN','vision_wasm_internal.wasm'),('MODEL','leaf.tflite'),
                      ('SLOW_JS','vision_wasm_nosimd_internal.js'),('SLOW_BIN','vision_wasm_nosimd_internal.wasm')]:
        pre=pre.replace("'"+name+"'","'"+data(file)+"'")
    code=code[:begin]+pre+code[end:]
    page=page.replace("script-src 'self'", "style-src "+digest(style)+"; script-src blob: "+digest(code))
    page=page.replace("connect-src 'self'", "connect-src 'self' blob:")
    page=page.replace('<script type="module" src="app.mjs"></script>','<script type="module">'+code+'</script>')
    page=page.replace('</body>','<!-- MediaPipe Tasks Vision, Google LLC\n'+read('MediaPipe-LICENSE.txt')+'\n-->\n</body>')
    output.write_bytes(page.encode())
if __name__=='__main__':
    build(Path(sys.argv[1]))
