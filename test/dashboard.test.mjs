import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
import { protect } from '../src/vault.mjs'
import { scan } from '../src/bundles.mjs'

test('UTC trend includes empty days and separates invocation sources and inventory',()=>{
  const db=new Store(':memory:')
  const day=86400000
  for(const row of [['a','s','manual:1',7*day,1],['a','s','auto',8*day,1],['b','s','other',8*day,1],['a','s','failed',8*day,0]])
    db.db.prepare('INSERT INTO calls VALUES (?,?,?,?,?)').run(...row)
  const result=db.trend(['a'],3,8*day)
  assert.deepEqual(result.map(d=>[d.manual,d.auto]),[[0,0],[1,0],[0,1]])
  db.close()
})
test('repository scan finds root and nested skills without downloading blobs',async()=>{
  const api=async path=>path.includes('commits')?{commit:{tree:{sha:'abcd'}}}:{tree:['SKILL.md','x/SKILL.md','badSKILL.md'].map(path=>({type:'blob',path}))}
  const source={repo:'test/skills',ref:'main'}
  assert.deepEqual((await scan(api,source)).paths,['','x'])
  assert.deepEqual((await scan(api,{...source,path:'x'})).paths,['x'])
})
test('Windows user credential roundtrip',{skip:process.platform!=='win32'},async()=>{
  const mock='test-only-中文'
  const blob=await protect(mock)
  assert.ok(!blob.includes(mock))
  assert.equal(await protect(blob,true),mock)
})
