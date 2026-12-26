import test from 'node:test'
import assert from 'node:assert/strict'
import {news,parseSource,catalog,newsService,eventsFrom} from '../src/news.mjs'
import {briefService,additions,selectStories} from '../src/brief.mjs'
import {associations} from '../src/web/context.mjs'
import {Store} from '../src/store.mjs'

import { Readable } from 'node:stream'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { decodedBody,localProxy,withNewsNetwork } from '../src/network.mjs'

const day=86400000
const now=Date.now()
const date=new Date(now-180000).toISOString()
const fb='https://raw.githubusercontent.com/zarazhangrui/follow-builders/main/'
const parse=(kind,input)=>parseSource(['test',fb,'AI 与研究',kind],typeof input==='string'?input:JSON.stringify(input),now)
const item=(title,source='example',id='item')=>({title,source,date,url:'https://example.org/'+id,summary:'',references:[]})

test('The catalog contains working alternatives to the two retired endpoints',()=>{
  assert.equal(catalog.length,37)
  const names=new Set(catalog.map(x=>x.name))
  assert.equal(names.size,catalog.length)
  assert.ok(names.has('InfoQ 中文')&&names.has('X · 行业人物'))
  assert.ok(!names.has('36氪')&&!names.has('机器之心'))
})
test('News joins identical links and a release version while retaining the primary, discussion and media',()=>{
  const release={...item('vLLM v1.2.3','vLLM'),section:'开源前沿',kind:'release'}
  const media={...item('vLLM 发布 1.2.3，新增推理功能','media','news'),section:'中文精选'}
  const hn={...item('Big topic','HN'),url:release.url+'?utm_source=h',kind:'hn',discussion:'https://news.ycombinator.com/item?id=1',comments:60}
  const sources={hn:[hn],media:[media],vllm:[release,item('vLLM v1.2.4','vLLM','next')]}
  const grouped=eventsFrom(sources)
  assert.equal(grouped.length,2)
  const main=grouped.find(s=>s.url===release.url)
  assert.equal(main.comments,60)
  assert.deepEqual(new Set(main.references.map(s=>s.url)),new Set([release.url,hn.discussion,media.url]))
  const hidden=eventsFrom(sources,['vLLM','media'])
  assert.equal(hidden.length,1)
  assert.equal(hidden[0].source,'HN')
})
test('RSS, Atom and podcasts use original dates and real episode links',()=>{
  const rows=parse('author','<entry><title>AI &amp; coding</title><updated>2099-01-01</updated><published>'+date+'</published><link rel="alternate" href="https://example.com/valid"/></entry>').rows
  assert.equal(rows[0].date,date)
  assert.equal(rows[0].title,'AI & coding')
  const rss='<item><title>Voice</title><pubDate>'+date+'</pubDate><enclosure url="https://example.org/ep.mp3" /></item>'
  assert.equal(parse('show',rss).rows[0].url,'https://example.org/ep.mp3')
  const p={name:'Pod',title:'Episode',publishedAt:date,url:'https://www.youtube.com/@channel',transcript:'long transcript'}
  const pods=parse('podcast',{podcasts:[p,{...p,url:'https://www.youtube.com/watch?v=abc'}]})
  assert.equal(pods.rows.length,1)
  assert.ok(!JSON.stringify(pods).includes('long transcript'))
  assert.throws(()=>parse('rss','<!DOCTYPE html><html>Not a feed</html>'),/非订阅/)
  assert.throws(()=>parse('rss',rss.replace('https:', 'javascript:')))
})
test('Author posts reject short reactions, offsite references, future and expired posts',()=>{
  const post={text:'In my last project I noticed an interesting property in my workflow with coding agents and parallel reviews.',createdAt:date,url:'https://x.com/dev/status/1'}
  const bad=[{text:'Wow'}, {text:'@someone '+post.text},{url:'https://other.example/path'},{createdAt:new Date(now+day)},{createdAt:new Date(now-8*day)}]
  const tweets=[post,...bad.map(change=>({...post,...change}))]
  const batch=parse('x',{x:[{name:'Ada',tweets}],generatedAt:date})
  assert.equal(batch.rows.length,1)
  assert.equal(batch.rows[0].author,'Ada')
  assert.ok(!JSON.stringify(batch).includes(post.text))
  assert.equal(batch.generatedAt,Date.parse(date))
})
test('A broken source only loses expired rows, refresh skips muted endpoints',async t=>{
  const ok={...item('A prior post','OpenAI'),firstSeen:now-day}
  const old={...ok,date:new Date(now-8*day).toISOString(),url:ok.url+'/stale'}
  const history={sources:{OpenAI:[old,ok]},time:now-day}
  const requests=[]
  const muteOthers=catalog.map(x=>x.name).filter(s=>s!=='OpenAI')
  t.mock.method(globalThis,'fetch',async url=>{requests.push(url);return new Response('down',{status:503})})
  const result=await news(history,muteOthers)
  assert.deepEqual(requests,['https://openai.com/news/rss.xml'])
  assert.equal(result.stories.length,1)
  assert.equal(result.stories[0].firstSeen,ok.firstSeen)
  assert.equal(result.time,history.time)
  assert.deepEqual(result.errors,['OpenAI'])
  assert.equal(result.status.find(s=>s.name==='OpenAI').error,'HTTP 503')
})
test('Cache and concurrent readers do not multiply upstream traffic', async t=>{
  const db=new Store(':memory:')
  t.after(()=>db.close())
  const mute=catalog.map(x=>x.name).filter(x=>x!=='Hacker News')
  const fetch=t.mock.method(globalThis,'fetch',async ()=>Response.json({hits:[{objectID:1,title:'Coding',created_at:date}]}))
  const service=newsService(db,news)
  await service({cache:true})
  assert.equal(fetch.mock.callCount(),0)
  const input={muted:mute}
  await Promise.all([service(input),service(input)])
  const cached=await service(input)
  assert.equal(cached.stories[0].title,'Coding')
  assert.equal(fetch.mock.callCount(),1)
  assert.equal((await service({cache:true,muted:['Hacker News']})).stories.length,0)
})
test('A source flood cannot take over the brief, topics have weight, stale and future news stay out',()=>{
  const items=Array.from({length:25},(_,i)=>item('Agent '+i,'flood','f'+i))
  items.push({...item('Claude Code', 'team','c'),section:'官方发布'},item('custom','reading','read'),
    {...item('future','other','old'),date:new Date(now+day).toISOString()})
  const chosen=selectStories(items,{topics:'custom'},now)
  assert.equal(chosen.filter(s=>s.source==='flood').length,2)
  assert.ok(chosen.some(s=>s.keyword==='custom')&&!chosen.some(s=>s.title==='future'))
})
test('Late updates augment a finished briefing without overwriting the issue or resetting read state',async t=>{
  const db=new Store(':memory:')
  t.after(()=>db.close())
  const first=item('Daily story')
  db.set('news',{time:now,stories:[first]})
  const svc=briefService(db,null,()=>now)
  const [created]=await svc.generate({})
  svc.mark(created.date)
  const latest=[{...first,firstSeen:now+10},{...item('AI agent update','late','new'),firstSeen:now+10}]
  db.set('news',{time:now+10,stories:latest})
  const [same]=await svc.generate({})
  assert.ok(same.done)
  assert.deepEqual(same.items,created.items)
  assert.deepEqual(additions(latest,same,{},now+15).map(s=>s.source),['late'])
})
test('On-screen personal links use project and tag matches, excluding disabled skills and partial matches',()=>{
  const story={...item('Codex experiments and LLM tools'),references:[{url:'https://github.com/acme/plugin/releases/tag/1'}]}
  const stars=[{name:'openai/codex'},{name:'other/codex'}]
  const skills=[{name:'example',upstream:{repo:'acme/plugin'}},{name:'test',labels:{tags:['codex']}},{name:'tool'},{name:'codex',disabled:true}]
  const hits=associations(story,stars,skills)
  assert.deepEqual(hits.repos,[stars[0]])
  assert.deepEqual(hits.skills,skills.slice(0,2))
  assert.ok(!JSON.stringify(story).includes('openai/codex'))
})
test('Comment sample stays attributed and fetches only the discussion service, never a submitted URL', async t=>{
  const requested=[]
  t.mock.method(globalThis,'fetch',async url=>{
    requested.push(url)
    if(url.includes('search_by_date'))return Response.json({hits:[{title:'How to choose a coding agent',objectID:'72',url:'https://outside.example/post',num_comments:80,created_at:date}]})
    assert.equal(url,'https://hn.algolia.com/api/v1/items/72')
    return Response.json({id:72,children:[{id:73,author:'reader',text:'I would start with a small repeatable test of the same task.'}]})
  })
  const result=await news({},catalog.map(s=>s.name).filter(s=>s!=='Hacker News'))
  assert.equal(requested.length,2)
  assert.equal(result.stories[0].notes[0].url,'https://news.ycombinator.com/item?id=73')
  assert.equal(result.stories[0].notes[0].author,'reader')
})
test('Diversity does not let a lower-scored post displace a stronger one in the same channel',()=>{
  const posts=[['a','Coding agent release','developer'],['b','Claude Code release','developer'],['c','AI','team'],['d','Github skill','other'],['e','misc','developer']].map(([source,title,section])=>({...item(title,source,source),section}))
  const result=selectStories(posts,{},now)
  assert.ok(result.findIndex(s=>s.source==='b')<result.findIndex(s=>s.source==='e'))
})


const only=(...names)=>catalog.filter(s=>!names.includes(s.name)).map(s=>s.name)
const article=()=>new Response('<item><title>New post</title><link>https://example.org/post</link><pubDate>'+date+'</pubDate></item>')

test('Windows routing accepts only enabled local HTTPS proxy settings and preserves exceptions',async()=>{
  const settings={ProxyEnable:'0x1',ProxyServer:'http=proxy.example:90;https=127.0.0.1:1080',ProxyOverride:'*.example.org;localhost;<local>'}
  assert.deepEqual(localProxy(settings),{HTTPS_PROXY:'http://127.0.0.1:1080',NO_PROXY:'*.example.org,localhost'})
  assert.equal(localProxy({...settings,ProxyEnable:'0x0'}),undefined)
  for(const server of ['remote.example:8080','127.0.0.1:65536','127.0.0.1:80/path','http://user:pass@localhost:80','socks=localhost:9999','localhost:12@evil.com']){
    assert.equal(localProxy({...settings,ProxyServer:server}),undefined)
  }
  const direct=(request,network)=>{assert.equal(request,fetch);assert.equal(network,'')}
  const fail=async()=>{throw Error('no registry')}
  await withNewsNetwork(direct,{},fail)
  for(const env of [{DSH_DAYMARK_NEWS_PROXY:'off'},{HTTPS_PROXY:'http://example.org'}]){
    await withNewsNetwork(direct,env,async()=>assert.fail('unexpected settings read'))
  }
  const original=globalThis.fetch
  await withNewsNetwork(async(request,network)=>{
    if(+process.versions.node.split('.')[1]>=5){
      assert.notEqual(request,fetch)
      assert.equal(network,'Windows 系统代理')
    }
  },{},async()=>settings)
  assert.equal(globalThis.fetch,original)
})

test('A timed out RSS connection retries once, but rejection and non-feed responses are terminal',async()=>{
  const mute=only('Simon Willison')
  let attempts=0
  const request=async()=>{
    if(++attempts===1)throw new DOMException('Timeout','TimeoutError')
    return article()
  }
  const result=await news({},mute,{request})
  assert.equal(attempts,2)
  assert.equal(result.stories.length,1)
  assert.deepEqual(result.errors,[])
  for(const status of [403,200]){
    let calls=0
    const bad=await news(result,mute,{request:async()=>{calls++;return new Response('<html>',{status})}})
    assert.equal(calls,1)
    assert.deepEqual(bad.errors,['Simon Willison'])
    assert.equal(bad.stories.length,1)
  }
})

test('A raw timeout and GitHub API exhaustion are reported together, without blocking the primary',async()=>{
  const mute=only('X · 行业人物')
  const paths=[]
  const reset=Math.ceil(Date.now()/1000)+600
  const request=async(url,options)=>{
    paths.push(url)
    assert.equal(options.headers.Authorization,undefined)
    if(url.startsWith(fb))throw new DOMException('Timeout','TimeoutError')
    assert.equal(options.headers.Accept,'application/vnd.github.raw+json')
    return new Response('',{status:403,headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(reset)}})
  }
  const result=await news({},mute,{request})
  assert.deepEqual(paths,[fb+'feed-x.json','https://api.github.com/repos/zarazhangrui/follow-builders/contents/feed-x.json'])
  assert.match(result.status.find(s=>s.name==='X · 行业人物').error,/请求超时.*GitHub API 请求限流/)
  assert.equal(result.githubRetryAt,reset*1000)
  paths.length=0
  const again=await news(result,mute,{request,retryFailed:true})
  assert.deepEqual(paths,[fb+'feed-x.json',fb+'feed-x.json'])
  const recovered=await news(again,mute,{request:async()=>Response.json({x:[],generatedAt:date}),retryFailed:true})
  assert.deepEqual(recovered.errors,[])
  assert.equal(recovered.status.find(s=>s.name==='X · 行业人物').recent,0)
})

test('Targeted retries skip healthy, muted and rate-limited sources without renewing the full refresh',async t=>{
  const db=new Store(':memory:')
  t.after(()=>db.close())
  const paths=[]
  let down=true
  const request=async url=>{
    paths.push(url)
    if(url.includes('github.blog'))return new Response('',{status:429,headers:{'Retry-After':'120'}})
    if(down && !url.includes('openai.com'))return new Response('',{status:503})
    return article()
  }
  const read=newsService(db,(cache,muted,options)=>news(cache,muted,{...options,request}))
  const muted=only('OpenAI','GitHub Blog','Simon Willison','Cloudflare')
  const initial=await read({muted})
  assert.equal(initial.errors.length,3)
  const status=(d,name)=>d.status.find(s=>s.name===name)
  assert.ok(status(initial,'GitHub Blog').retryAt>Date.now())
  const cached=db.get('news')
  cached.checkedAt-=10000
  db.set('news',cached)
  down=false
  paths.length=0
  const next=await read({retryFailed:true,muted:[...muted,'Cloudflare']})
  assert.deepEqual(paths,['https://simonwillison.net/atom/everything/'])
  assert.deepEqual(next.errors,['GitHub Blog'])
  assert.equal(status(next,'Cloudflare').disabled,true)
  assert.equal(status(next,'OpenAI').lastOK,status(initial,'OpenAI').lastOK)
  assert.equal(next.checkedAt,cached.checkedAt)
  await read({muted,force:true})
  assert.equal(paths.filter(url=>url.includes('github.blog')).length,0)
  assert.equal(paths.filter(url=>url.includes('openai.com')).length,1)
})

test('Plain, gzip, deflate and Brotli XML share the decoded byte limit on the proxy route',async()=>{
  const xml=Buffer.from(await article().text())
  const batch=async (encoding,data)=>{
    const stream=Readable.from([data])
    stream.headers={'content-encoding':encoding}
    return news({},only('DeepMind'),{request:async()=>({ok:true,body:decodedBody(stream)})})
  }
  for(const [encoding,compress] of [['gzip',gzipSync],['deflate',deflateSync],['br',brotliCompressSync],[undefined,x=>x]]){
    const result=await batch(encoding,compress(xml))
    assert.equal(result.stories[0].title,'New post')
  }
  const tooBig=await batch('gzip',gzipSync(Buffer.alloc(5*1024*1024+1)))
  assert.equal(tooBig.status.find(s=>s.name==='DeepMind').error,'源文件过大')
})
