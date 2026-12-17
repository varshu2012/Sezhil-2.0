import {conditions,validId,interval,analyze} from './scan.mjs'
import {payload,login} from './sync.mjs'

const $=id=>document.getElementById(id), text=(id,value)=>$(id).textContent=value
const video=document.querySelector('video'),canvas=document.querySelector('canvas')
const notify=s=>text('message',s)
const whole=[0,0,1,1]
let plants=[],photo,box=whole,stream,busy=false,latest,send,next=0,start,records=[]
try{
  const saved=JSON.parse(localStorage.getItem('sezhil-v2')||'[]')
  for(const r of saved.slice(0,500)){
    try{records.push({...payload(r),state:r.state==='Syncing'?'Sync failed':r.state})}catch{}
  }
}catch{}
const shapes={
  leaves:'M3 19Q0 2 22 2Q21 24 5 20L17 7Z',
  tomatoes:'M8 6Q0 5 2 15T12 23Q22 23 22 13Q22 5 15 6L19 3L13 4L12 0L10 4L5 3Z',
  flowers:'M12 7C5-5 0 6 6 10C-6 12 4 21 9 16C7 28 20 23 16 16C27 20 25 6 17 10C25 0 12-3 12 7',
  buds:'M12 20Q0 14 12 1Q24 14 12 20M11 19H13V24H11Z',
  fruits:'M12 7C-5 2 2 24 12 23C23 24 27 3 12 7M12 6Q12 0 19 1Q18 7 12 6'
}
for(const [k,path] of Object.entries(shapes)){
  const row=document.createElement('div')
  row.innerHTML='<span><svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'+k[0].toUpperCase()+k.slice(1)+'</span><b id="'+k+'">—</b>'
  $('parts').append(row)
}
function show(r){
  text('plant',r?.id||'Awaiting scan')
  for(const k of [...Object.keys(shapes),'stage','health'])text(k,r?.[k]??'—')
  text('greenPct',r?r.greenPct+'%':'—')
  const dx=conditions[r?.condition]
  text('condition',!r?'No diagnosis yet':dx?dx[0]+' · '+r.confidence+'%':'Uncertain symptoms')
  text('advice',!r?'Scan a leaf to check for signs of disease or pests.':dx?dx[1]+' Confirm with an agronomist before treatment.':'Regions disagree. Scan a single leaf up close.')
}
function history(){
  $('download').disabled=!records.length
  if(!records.length)return
  $('records').replaceChildren()
  for(const scan of records){
    const row=document.createElement('div')
    row.className='row'
    for(const value of [scan.id,new Date(scan.time).toLocaleString(),conditions[scan.condition]?.[0]||'Uncertain',scan.state]){
      const item=document.createElement('span')
      item.textContent=value;row.append(item)
    }
    const open=document.createElement('button')
    open.textContent='View'
    open.onclick=()=>{if(!busy){clear();show(scan);text('source','Historical record');notify('No photo stored for this scan.');location.hash='scanner'}}
    row.append(open)
    if(scan.state==='Sync failed'&&send){
      const retry=document.createElement('button')
      retry.textContent='Retry'
      retry.onclick=()=>sync(scan)
      row.append(retry)
    }
    $('records').append(row)
  }
}
function persist(){
  try{localStorage.setItem('sezhil-v2',JSON.stringify(records))}catch{notify('Browser storage is full or blocked. Export CSV before closing.')}
  history()
}
async function sync(r){
  r.state='Syncing';persist()
  try{await send(r);r.state='Synced'}catch{r.state='Sync failed'}
  persist()
}
function save(id,result){
  if(!validId(id))throw Error('Use an ID like B1V1P1.')
  const r={...payload({...result,id,time:Date.now()}),state:'Local'}
  show(r)
  records.unshift(r);records.length=Math.min(500,records.length)
  notify('Saved '+id+' on this device.')
  persist()
  if(send)sync(r)
}
function stop(){
  stream?.getTracks().forEach(track=>track.stop())
  stream=null;video.srcObject=null;video.hidden=true
}
function clear(){
  stop();photo?.close?.();photo=null;box=whole;start=null
  canvas.hidden=$('rescan').hidden=$('reset').hidden=true
  $('vine').hidden=false
  text('source','No image selected');text('scanText',plants.length?'Scan now':'Scan with camera')
  show(null);notify('Frame one plant in good light. Photos stay on this device.')
}
function draw(){
  const scale=Math.min(1,1100/Math.max(photo.width,photo.height))
  canvas.width=photo.width*scale;canvas.height=photo.height*scale
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  c.drawImage(photo,0,0,w,h)
  const [x,y,a,b]=box
  if(a<1||b<1){
    c.strokeStyle='#d2ff80';c.lineWidth=4;c.strokeRect(x*w,y*h,a*w,b*h)
  }
  $('vine').hidden=true;canvas.hidden=false
}
function point(e){
  const r=canvas.getBoundingClientRect()
  return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(n=>Math.min(1,Math.max(0,n)))
}
canvas.onpointerdown=e=>{
  if(!busy&&photo&&!plants.length){
    canvas.setPointerCapture(e.pointerId);start=point(e)
  }
}
canvas.onpointermove=e=>{
  if(!start)return
  const [x,y]=point(e),[a,b]=start
  box=[Math.min(x,a),Math.min(y,b),Math.abs(x-a),Math.abs(y-b)]
  draw()
}
canvas.onpointerup=canvas.onpointercancel=()=>{
  if(!start)return
  start=null
  if(Math.min(box[2],box[3])<.03)box=whole
  show(null);draw();notify('Press Scan selected area to check this plant.')
}
function lock(value){
  busy=value
  for(const k of ['scan','choose','reset','rescan'])$(k).disabled=value
}
async function run(auto=false){
  show(null)
  if(plants.length){
    let ok=0,lastError=''
    for(const plant of plants){
      box=plant.box;draw()
      try{save(plant.id,await analyze(photo,box,notify));ok++}
      catch(e){lastError=e.message}
    }
    notify(ok+' of '+plants.length+' regions saved. '+lastError)
    if(plants.length>1){box=whole;draw();text('source','Last successful result at right')}
    if(auto){photo.close();photo=null;canvas.width=0;canvas.hidden=true;$('vine').hidden=false;text('source','Frame released')}
  }else{
    draw();$('rescan').hidden=$('reset').hidden=false
    latest=await analyze(photo,box,notify)
    show(latest);text('plant','Unsaved')
    notify('Drag a box over one plant to refine the scan.')
    $('plantId').value='';$('identity').showModal()
  }
}
async function attempt(task){
  if(busy)return
  lock(true)
  try{await task()}
  catch(e){
    const msg=e.name==='NotAllowedError'?'Camera permission denied. Choose a photo instead.':e.message
    notify(msg+(photo&&!plants.length?' Drag over a plant to retry.':''))
  }finally{lock(false)}
}
function capture(auto=false){
  return attempt(async()=>{
    if(plants.length){
      clear();notify('Focusing camera…')
      const r=await fetch('./capture',{method:'POST',headers:{'X-Sezhil':'capture'}})
      if(!r.ok)throw Error('Camera unavailable. Check rpicam-still.')
      photo=await createImageBitmap(await r.blob())
      text('source','Camera Module 3')
    }else if(!stream){
      clear()
      if(!navigator.mediaDevices)throw Error('Use HTTPS or choose a photo.')
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160}}})
      video.srcObject=stream;video.hidden=false;$('vine').hidden=true;$('reset').hidden=false
      try{await video.play()}catch(e){clear();throw e}
      text('source','Live camera');text('scanText','Capture & scan')
      notify('Hold steady and press Capture & scan.')
      return
    }else{
      try{photo=await createImageBitmap(video)}finally{stop()}
      text('source','Camera photo');text('scanText','Scan with camera')
    }
    await run(auto)
  })
}
$('scan').onclick=()=>capture()
$('rescan').onclick=()=>attempt(()=>run())
$('reset').onclick=clear
$('choose').onclick=()=>$('file').click()
function scanFile(file){return attempt(async()=>{
  if(!file)return
  clear();$('file').value=''
  photo=await createImageBitmap(file)
  text('source',photo.width+' × '+photo.height)
  await run()
})}
$('file').onchange=()=>scanFile($('file').files[0])
if(window.parent!==window){
  document.body.classList.add('embedded')
  window.addEventListener('sezhil-photo',event=>scanFile(event.detail))
  window.addEventListener('pause-preview',()=>{if(stream)clear()})
}
$('tag').onsubmit=e=>{
  e.preventDefault()
  const id=$('plantId').value.toUpperCase()
  if(!validId(id))return
  save(id,latest);$('identity').close()
}
$('cancel').onclick=()=>$('identity').close()
$('identity').onclose=()=>{latest=null;if($('plant').textContent==='Unsaved'){show(null);notify('Scan discarded. Drag over one plant to retry.')}}
$('cloudBtn').onclick=()=>{
  if(send){send=null;text('syncState','Connect Firebase');history();return}
  $('firebase').showModal()
}
$('close').onclick=()=>$('firebase').close()
$('firebase').onclose=()=>$('connect').reset()
$('connect').onsubmit=async e=>{
  e.preventDefault();$('sign').disabled=true
  try{
    const session=await login($('db').value,$('api').value,$('email').value,$('pass').value)
    if(!$('firebase').open)return
    send=session;text('syncState','Disconnect Firebase');$('firebase').close();history()
    text('syncMsg','')
  }catch(err){text('syncMsg',err.message)}
  finally{$('sign').disabled=false;$('pass').value=''}
}
$('download').onclick=()=>{
  const keys=['id','time','condition','confidence','stage','health','greenPct',...Object.keys(shapes),'regions']
  const lines=records.map(r=>{const clean=payload(r);return keys.map(k=>k==='condition'?conditions[clean[k]]?.[0]||'Uncertain':clean[k]).join(',')})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([[keys.join(','),...lines].join('\n')],{type:'text/csv'}))
  a.download='sezhil-scans.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
window.addEventListener('pagehide',clear)
history()
if(location.origin==='http://127.0.0.1:8765'){
  const device=await fetch('./device').then(r=>r.ok?r.json():[]).catch(()=>[])
  if(device.length){
    plants=device;$('choose').hidden=true
    text('scanText','Scan now');text('mode','Pi · every 5 min')
    next=Date.now()+interval
    setInterval(()=>{
      if(Date.now()>=next&&!busy){next=Date.now()+interval;capture(true)}
      text('mode','Pi · next in '+Math.ceil((next-Date.now())/1000)+'s')
    },1000)
    capture(true)
  }
}
