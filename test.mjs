import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {decide,measure,validId,interval} from './scan.mjs'
import {payload,login} from './sync.mjs'

const record={id:'B2V3P11',time:1788441122334,leaves:12,tomatoes:3,flowers:2,buds:3,
  fruits:4,greenPct:90,health:90,condition:9,confidence:93,regions:5,stage:'Ripening'}
test('position and cadence',()=>{
  assert.equal(interval,300000)
  assert.ok(validId('B123V2P01'))
  for(const bad of ['B1V1','B1V2Pa','V2P1B1','B1V1P1/x',' B1V1P1'])assert.equal(validId(bad),false)
})
test('other crops, weak votes and disagreement',()=>{
  const good={index:9,score:.94},other={index:10,score:.999}
  assert.equal(decide([]),null)
  assert.equal(decide([other,other,good]),null)
  assert.equal(decide([{index:2,score:.79}]),null)
  assert.equal(decide([good,{index:2,score:.91}]).condition,-1)
  assert.equal(decide([good,other,good]).condition,9)
})
test('color and shape estimates',()=>{
  const data=new Uint8ClampedArray(128*128*4)
  assert.equal(measure(data,128,128).usable,false)
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    if(x<50 && y<105)data.set([60,170,39,255],(x+y*128)*4)
    if((x-94)**2+(y-64)**2<16**2)data.set([224,62,44,255],(x+y*128)*4)
  }
  const m=measure(data,128,128)
  assert.equal(m.leaves,1); assert.equal(m.fruits,1);assert.equal(m.tomatoes,1)
  assert.equal(m.stage,'Ripening')
})
test('allowlisted scan payload, including re-export of uncertain scans',()=>{
  const clean=payload({...record,photo:'test',blob:'test',apiKey:'test',gps:'test'})
  assert.deepEqual(clean,{...record,version:1})
  assert.throws(()=>payload({...record,stage:'data:image/png'}))
  assert.throws(()=>payload({...record,leaves:'data:image/jpeg'}))
  const u=payload({...record,condition:-1,health:null})
  assert.deepEqual(payload(u),u)
  const rules=JSON.parse(readFileSync('database.rules.json')).rules
  assert.equal(rules['.write'],false)
  assert.equal(rules.scans.$uid.$key.$other['.validate'],false)
  for(const k of Object.keys(clean))assert.ok(rules.scans.$uid.$key[k])
})
test('Firebase requests carry only credentials or measurements',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push({url,init})
    if(calls.length===1)return Response.json({localId:'operator',idToken:'demo',refreshToken:'demo'})
    return Response.json(true)
  })
  await assert.rejects(login('https://example.org','test','test','test'))
  const send=await login('https://farm-default-rtdb.firebaseio.com','key','test@example.com','example')
  await send({...record,image:'data:image/png;base64,abc'})
  assert.equal(calls.length,3)
  assert.match(calls[2].url,/scans\/operator\/B2V3P11-/)
  assert.equal(calls[2].init.method,'PUT')
  assert.deepEqual(JSON.parse(calls[2].init.body),payload(record))
})
