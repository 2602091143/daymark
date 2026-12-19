import test from 'node:test'
import assert from 'node:assert/strict'
import {Store} from '../src/store.mjs'
import {briefService,selectStories,localDate,suggest} from '../src/brief.mjs'

const item=(now,n=0)=>({date:new Date(now).toISOString(),url:'https://example.org/'+n,
  source:'Site'+n,type:'Tech',title:'Item '+n,summary:'Public excerpt',references:[{name:'Site'+n,url:'https://example.org/'+n}]})
function setup(t){
  const db=new Store(':memory:')
  t.after(()=>db.close())
  const now=new Date(2026,11,1,10).getTime()
  db.set('news',{time:now,stories:[item(now)]})
  return {db,now}
}
function fake(t,handler){
  t.mock.method(globalThis,'fetch',async(url,opts)=>Response.json({choices:[{message:{content:JSON.stringify(handler(JSON.parse(opts.body)))}}]}))
}
test('local ranking, exclusions, expiry and duplicate handling',()=>{
  const now=Date.now()
  const items=Array.from({length:12},(_,n)=>item(now,n))
  items.push(item(now-3*86400000,99),item(now,10))
  items[10].title='Rust compiler'
  const result=selectStories(items,{topics:'rust',muted:['Site0']},now)
  assert.equal(result.length,8)
  assert.equal(result[0].keyword,'rust')
  assert.ok(!result.some(s=>['Site0','Site99'].includes(s.source)))
  assert.equal(new Set(result.map(s=>s.url)).size,8)
})
test('daily snapshots, persistent read state and 30-day window',async t=>{
  const {db,now}=setup(t)
  let clock=now
  const svc=briefService(db,null,()=>clock)
  for(let i=0;i<32;i++){
    clock=now+i*86400000
    db.set('news',{time:clock,stories:[item(clock,i)]})
    await svc.generate({})
  }
  assert.equal(svc.history().length,30)
  assert.ok(svc.mark(localDate(clock))[0].done)
  assert.ok((await svc.generate({}))[0].done)
  assert.equal(svc.clear().length,0)
})
test('no model by default, concurrent requests share summaries and cache',async t=>{
  const {db,now}=setup(t)
  let requests=0
  fake(t,body=>{
    requests++
    assert.deepEqual(JSON.parse(body.messages[1].content),[{title:'Item 0',summary:'Public excerpt'}])
    return {items:[{abstract:'简报',impact:80}]}
  })
  const svc=briefService(db,'test',()=>now)
  await svc.generate({})
  assert.equal(requests,0)
  const options={ai:true,force:true,topics:'private keyword'}
  await Promise.all([svc.generate(options),svc.generate(options)])
  assert.equal((await svc.generate(options))[0].items[0].abstract,'简报')
  assert.equal(requests,1)
})
test('bad AI response preserves local issue and original URL',async t=>{
  const {db,now}=setup(t)
  fake(t,()=>({items:[{impact:999}]}))
  const [issue]=await briefService(db,'test',()=>now).generate({ai:true})
  assert.ok(issue.failed)
  assert.equal(issue.items[0].url,item(now).url)
})
test('skill suggestion includes only name and description',async t=>{
  fake(t,body=>{
    assert.deepEqual(JSON.parse(body.messages[1].content),{name:'review',description:'Check tests'})
    return {role:'测试',when:'提交前',tags:['test']}
  })
  const proposal=await suggest({name:'review',description:'Check tests',path:'private'},'test')
  assert.equal(proposal.tags,'test')
})
