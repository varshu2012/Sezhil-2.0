import {validId} from './scan.mjs'

export function payload(scan){
  if(!validId(scan.id))throw Error('Invalid plant ID')
  const clean={id:scan.id}
  for(const key of ['time','leaves','tomatoes','flowers','buds','fruits','greenPct','health','condition','confidence','regions']){
    if(key==='health' && scan.condition===-1 && scan[key]==null)continue
    if(!Number.isSafeInteger(scan[key]))throw Error('Invalid measurement')
    clean[key]=scan[key]
  }
  if(!['Vegetative','Budding','Flowering','Fruiting','Ripening'].includes(scan.stage))throw Error('Invalid growth stage')
  return {...clean,stage:scan.stage,version:1}
}

export async function login(url,key,email,password){
  const root=url.trim().replace(/\/$/,'')
  if(!/^https:\/\/[a-z0-9-]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(root))
    throw Error('Use the root HTTPS Realtime Database URL.')
  const post=async(endpoint,body)=>{
    const res=await fetch('https://'+endpoint+'?key='+encodeURIComponent(key),{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error'})
    if(!res.ok)throw Error('Firebase sign-in failed. Check web key and credentials.')
    return res.json()
  }
  const user=await post('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword',{email,password,returnSecureToken:true})
  password=''
  let expires=Date.now()+3300000
  const target=root+'/scans/'+encodeURIComponent(user.localId)+'/'
  const check=await fetch(root+'/operators/'+encodeURIComponent(user.localId)+'.json?auth='+encodeURIComponent(user.idToken),{redirect:'error'})
  if(!check.ok || await check.json()!==true)throw Error('Operator access is missing. Check database rules and UID.')
  return async scan=>{
    if(Date.now()>expires){
      const next=await post('securetoken.googleapis.com/v1/token',{grant_type:'refresh_token',refresh_token:user.refreshToken})
      user.idToken=next.id_token
      user.refreshToken=next.refresh_token
      expires=Date.now()+3300000
    }
    const data=payload(scan)
    const response=await fetch(target+data.id+'-'+data.time+'.json?auth='+encodeURIComponent(user.idToken),{
      method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'error'})
    if(!response.ok)throw Error('Firebase write failed')
  }
}
