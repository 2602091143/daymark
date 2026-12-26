import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTrending, trending, discover, releases, reconcile, editRepo, releaseNotes, stars } from '../src/projects.mjs'
import { activity, dailyProject, rankProjects, repositories } from '../src/web/projects.mjs'
import { withGithubNetwork } from '../src/network.mjs'

const now=Date.now()
const day=86400000
const demo={id:6,name:'lab/one',url:'https://github.com/lab/one',topics:['agents'],language:'Rust',private:false}
const version=(id,pre=false)=>({id,tag_name:'v'+id,prerelease:pre,published_at:new Date(now-(20-id)*day).toISOString(),
  html_url:demo.url+'/releases/tag/v'+id,body:'## Fixes\n- Fix task runner in local_mode.'})
const api=(...items)=>async()=>items
const sync=async(prev,...items)=>reconcile({...demo,...await releases(api(...items),demo,prev)},prev)

test('Legacy baseline keeps a previously unread release, catches multiple publish events, ignores historical backfill',async()=>{
  const prior={latest:{id:15,tag:'v15',date:version(15).published_at,url:'https://example.org'},unread:true}
  const result=await sync(prior,version(14),version(18),version(15),version(17),version(19,true),{...version(20),draft:true})
  assert.deepEqual(activity([result]).map(x=>x.latest.id),[18,17,15])
  assert.equal(result.latest.tag,'v18')
  assert.equal(result.history.find(v=>v.id===18).from,'v17')
  editRepo(result,{op:'pre',value:true})
  assert.deepEqual(activity([result]).map(x=>x.latest.id),[19,18,17,15])
  editRepo(result,{op:'read',release:18,value:true})
  editRepo(result,{op:'save',release:18,value:true})
  editRepo(result,{op:'watch',value:'mute'})
  const after=await sync(result,version(20),version(19,true),version(18))
  assert.deepEqual(activity([after]),[])
  assert.deepEqual(activity([after],2).map(x=>x.latest.id),[18])
  assert.equal(activity([after],2)[0].latest.unread,false)
  editRepo(after,{op:'watch',value:'pin'})
  assert.equal(activity([after],1)[0].latest.id,20)
  assert.deepEqual(activity([after]).map(x=>x.latest.id),[20,19,17,15])
})

test('First sync creates a baseline. All-prerelease repositories can still be inspected and tracked',async()=>{
  const list=Array.from({length:12},(_,i)=>version(19-i,true))
  const first=await releases(async path=>{
    if(path.endsWith('latest'))throw Object.assign(Error(),{status:404})
    return list
  },demo)
  assert.equal(first.latest,null)
  assert.equal(first.history.length,12)
  editRepo(first,{op:'pre',value:true})
  assert.equal(first.latest.tag,'v19')
  assert.equal(activity([first]).length,0)
  const second=await sync(first,version(20,true),...list)
  assert.deepEqual(activity([second]).map(x=>x.latest.id),[20])
})

test('Seven-day window respects time and saved releases survive history pruning',async()=>{
  const first=await sync(null,version(1),version(12),version(13),version(14))
  assert.deepEqual(activity([first],3,now).map(r=>r.latest.id),[14,13])
  editRepo(first,{op:'save',release:1,value:true})
  const second=await sync(first,...Array.from({length:12},(_,i)=>version(20-i)))
  assert.equal(activity([second],2)[0].latest.id,1)
  assert.throws(()=>editRepo(first,{op:'group',value:'A'.repeat(37)}))
  assert.throws(()=>editRepo(first,{op:'watch',value:'surprise'}))
  assert.throws(()=>editRepo(first,{op:'read',release:999,value:false}))
})

test('Release excerpts skip language switches, headings, contributor counts and Markdown decorations',()=>{
  const r=releaseNotes({body:'[中文](#cn) | [English](#en)\n<h3>新增功能</h3>\n- 新增本地搜索体验。 @example\n## Security fixes'})
  assert.equal(r.summary,'新增本地搜索体验。')
  assert.deepEqual(r.tags,['安全相关','修复','新功能'])
  assert.equal(releaseNotes({body:'## New Features\n- Support local_mode in CLI. (#11)'}).summary,'Support local_mode in CLI.')
  assert.deepEqual(releaseNotes({body:'## Breaking changes\n**Migration required** for configuration files.'}).tags,['留意兼容性'])
})

test('Direction, language, group, alphabetical and activity filters use separate repository metadata',async()=>{
  const [r]=await stars(api({id:1,full_name:demo.name,topics:['agents'],language:'Rust',pushed_at:version(14).published_at,stargazers_count:12}))
  const other={...demo,name:'b/two',stars:23,language:'Python',pushed:version(16).published_at}
  const list=[{...r,group:'tools',watch:'pin'},other]
  assert.equal(repositories(list,{term:'LAB',scope:1,topic:'agents',language:'Rust',group:'tools'}).length,1)
  for(const order of ['activity','name','stars'])assert.equal(repositories(list,{order})[0].name,'b/two')
  assert.equal(list[0].name,demo.name)
})

test('Day and week figures never interchange, and a daily fallback has no invented gains',async()=>{
  const html='<article class="Box-row"><h2><a href="/demo/tools">repo</a></h2><span itemprop="programmingLanguage">Go</span><a href="/demo/tools/stargazers"><svg></svg>25,120</a><p>Tools</p> 1,805 stars this week</article>'
  const [repo]=parseTrending(html,'week')
  assert.equal(repo.gain,1805)
  assert.equal(repo.stars,25120)
  assert.equal(repo.language,'Go')
  assert.equal(parseTrending(html,'day')[0].gain,null)
  const get=async url=>url.includes('today')?Response.json({items:[{url:demo.url}]}):new Response('offline')
  assert.equal((await trending(get))[0].gain,undefined)
  await assert.rejects(trending(get,'week'))
})

test('Topic searches are explicit, private results are excluded and duplicate matches merge',async()=>{
  const paths=[]
  const result=await discover(async path=>{
    paths.push(decodeURIComponent(path))
    return {items:[{full_name:'lab/a',private:true},{full_name:'lab/b',html_url:'https://github.com/lab/b'}]}
  },['rust','agents'])
  assert.equal(result.length,1)
  assert.deepEqual(result[0].matches,['rust','agents'])
  assert.ok(paths.every(p=>p.includes('topic:')&&p.includes('is:public')))
})

test('Local recommendations omit starred, hidden and private repositories and do not copy trending as an empty default',()=>{
  const make=(n,fields={})=>({name:'new/'+n,url:'https://github.com/new/'+n,...fields})
  const setup={stars:[demo,{...make('secret'),private:true,topics:['secret']}],sources:[[demo,make('top'),make('agent',{topics:['agents']}),make('hidden',{topics:['tools']}),make('secret'),make('secret2',{topics:['secret']}),make('tester',{topics:['tests']})]],ignored:[make('hidden').url],skills:[{labels:{tags:['tests']}}]}
  const list=rankProjects(setup)
  assert.deepEqual(list.map(r=>r.name),['new/tester','new/agent'])
  assert.match(list[0].reason,/技能/)
  assert.match(list[1].reason,/lab\/one/)
  assert.equal(dailyProject(list,'2026-12-01'),dailyProject(list,'2026-12-01'))
  assert.equal(rankProjects({...setup,stars:[],skills:[]}).length,0)
})

test('GitHub requests cannot send Authorization to a third-party host or follow redirects',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async(_,opts)=>{assert.equal(opts.redirect,'error');return new Response('ok')})
  await withGithubNetwork(async get=>{
    const opts={headers:{Authorization:'test'}}
    await assert.rejects(get('https://githubtrending.today/feed.json',opts))
    await assert.rejects(get('https://example.org/',opts))
    await get('https://api.github.com/user/starred',opts)
  },{DSH_DAYMARK_NEWS_PROXY:'off'})
  assert.equal(mock.mock.callCount(),1)
})
