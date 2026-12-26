import test from 'node:test'
import assert from 'node:assert/strict'
import {news,translate,stars} from '../src/feeds.mjs'
test('a single failed source does not hide stories, and categories survive aggregation',async t=>{
  const date=new Date().toISOString()
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('algolia'))return Response.json({hits:[{title:'Community',created_at:date,objectID:1}]})
    if(!url.includes('github.blog'))return new Response('',{status:503})
    return new Response('<item><title>Public post</title><link>https://github.blog/example</link><pubDate>'+date+'</pubDate></item>')
  })
  const result=await news()
  assert.equal(result.stories.length,2)
  assert.deepEqual(new Set(result.stories.map(s=>s.type)),new Set(['开发与开源','社区讨论']))
  assert.equal(result.errors.length,result.status.length-2)
})
test('private repository flag preserved',async()=>{
  const rows=await stars(async()=>[{private:true,full_name:'example/private'}])
  assert.equal(rows[0].private,true)
})
test('translate public text and reject quota response',async t=>{
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.includes('Daily')?
    {responseStatus:200,responseData:{translatedText:'每日'}}:{responseStatus:429,quotaFinished:true}))
  assert.deepEqual(await translate(['Daily']),['每日'])
  await assert.rejects(translate(['Limit']))
})
