import { withNewsNetwork } from './network.mjs'

const fb = 'https://raw.githubusercontent.com/zarazhangrui/follow-builders/main/'
const hour = 3600000
const week = 7 * 24 * hour
const feeds = [
  ['Hugging Face','https://huggingface.co/blog/feed.xml','AI 与研究'],
  ['DeepMind','https://deepmind.google/blog/rss.xml','AI 与研究'],
  ['MIT AI','https://news.mit.edu/rss/topic/artificial-intelligence2','AI 与研究'],
  ['少数派','https://sspai.com/feed','产品与生活'],
  ['爱范儿','https://www.ifanr.com/feed','产品与生活'],
  ['The Verge','https://www.theverge.com/rss/index.xml','产品与生活'],
  ['IT之家','https://www.ithome.com/rss/','科技商业'],
  ['TechCrunch','https://techcrunch.com/feed/','科技商业'],
  ['Ars Technica','https://feeds.arstechnica.com/arstechnica/index','科技商业'],
  ['Cloudflare','https://blog.cloudflare.com/rss/','开发与开源'],
  ['Stack Overflow','https://stackoverflow.blog/feed/','开发与开源'],
  ['Rust','https://blog.rust-lang.org/feed.xml','开发与开源'],
  ['Go','https://go.dev/blog/feed.atom','开发与开源'],
  ['Krebs on Security','https://krebsonsecurity.com/feed/','网络安全'],
  ['The Hacker News','https://feeds.feedburner.com/TheHackersNews','网络安全'],
  ['NASA','https://www.nasa.gov/feed/','科学探索'],
  ['ScienceDaily','https://www.sciencedaily.com/rss/top/science.xml','科学探索'],
  ['Quanta','https://www.quantamagazine.org/feed/','科学探索'],
  ['V2EX','https://www.v2ex.com/index.xml','社区讨论'],
  ['DEV','https://dev.to/feed','社区讨论'],
  ['GitHub Blog', 'https://github.blog/feed/', '开发与开源'],
  ['Google AI', 'https://blog.google/technology/ai/rss/', 'AI 与研究'],
  ['OpenAI', 'https://openai.com/news/rss.xml', 'AI 与研究'],
  ['Hacker News', 'https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=points%3E10&hitsPerPage=40', '社区讨论','hn'],
  ['GitHub Releases', 'https://github.com/deepseek-ai/deepseek-harness/releases.atom', '开发与开源','dsh'],
  ['InfoQ 中文','https://www.infoq.cn/feed','开发与开源'],
  ['阮一峰','https://www.ruanyifeng.com/blog/atom.xml','开发与开源','author'],
  ['Simon Willison','https://simonwillison.net/atom/everything/','开发与开源','author'],
  ['Sebastian Raschka','https://magazine.sebastianraschka.com/feed','AI 与研究','author'],
  ['No Priors','https://feeds.megaphone.fm/nopriors','AI 与研究','show'],
  ['Training Data','https://feeds.megaphone.fm/trainingdata','AI 与研究','show'],
  ['vLLM','https://api.github.com/repos/vllm-project/vllm/releases/latest','开发与开源','release'],
  ['Codex','https://api.github.com/repos/openai/codex/releases/latest','开发与开源','release'],
  ['Claude Code','https://api.github.com/repos/anthropics/claude-code/releases/latest','开发与开源','release'],
  ['X · 行业人物',fb+'feed-x.json','AI 与研究','x'],
  ['技术播客',fb+'feed-podcasts.json','AI 与研究','podcast'],
  ['团队博客',fb+'feed-blogs.json','AI 与研究','blogs'],
]

const official = new Set(['OpenAI','Google AI','DeepMind','GitHub Blog','Cloudflare','Rust','Go'])
const chinese = new Set(['InfoQ 中文','少数派','IT之家','爱范儿','阮一峰'])
function section([name,,type,kind]) {
  if (kind === 'x') return '行业人物'
  if (['show','podcast'].includes(kind)) return '深度阅读'
  if (kind === 'blogs' || official.has(name)) return '官方发布'
  if (chinese.has(name)) return '中文精选'
  if (kind === 'author') return '行业人物'
  if (type === '社区讨论') return '社区热议'
  if (type === '开发与开源') return '开源前沿'
  if (type === 'AI 与研究' || name === 'Quanta') return '深度阅读'
  return '综合资讯'
}
export const catalog = feeds.map(spec=>({ name:spec[0], section:section(spec), via:spec[1].startsWith(fb) ? 'Follow Builders' : '' }))
export const edition = 6

export function decode(value) {
  return String(value ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
    .replace(/&(?:amp|quot|apos|lt|gt|nbsp|#39);/g, token => ({'&amp;':'&','&quot;':'"','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>','&nbsp;':' '})[token])
    .replace(/&#(x[\da-f]+|\d+);/gi, (_,v)=>{
      const n=parseInt(v.replace(/^x/i,''),/^x/i.test(v)?16:10)
      return n>0 && n<=0x10ffff ? String.fromCodePoint(n) : ''
    })
    .replace(/<[^>]{1,3000}>/g,' ').replace(/\s+/g,' ').trim()
}
export function field(block,key) {
  return decode(block.match(new RegExp('<'+key+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+key+'>','i'))?.[1])
}
function urlKey(raw) {
  try {
    const u = new URL(raw)
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password || u.href.length>2048) return ''
    if(u.hostname==='www.ruanyifeng.com')u.protocol='https:'
    for(const k of [...u.searchParams.keys()]) if(/^(utm_|ref$|fbclid$)/i.test(k))u.searchParams.delete(k)
    return u.href
  } catch { return '' }
}
function rss(text,show) {
  if (/<(?:!doctype html|html)\b/i.test(text.slice(0,150))) throw Error('网页，非订阅格式')
  const items = [...text.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].slice(0,60)
  if (!items.length && !/<(?:rss|feed)\b/i.test(text)) throw Error('无法识别订阅格式')
  return items.map(([, , item])=>({
    title:field(item,'title'),
    url:decode(item.match(/<link\s+(?![^>]*rel=["'](?:self|enclosure)["'])[^>]*href=["']([^"']+)/i)?.[1]) || field(item,'link') ||
      (show ? decode(item.match(/<enclosure\b[^>]*\burl=["']([^"']+)/i)?.[1]):''),
    date:field(item,'pubDate') || field(item,'published') || field(item,'dc:date') || field(item,'updated'),
    summary:field(item,'description') || field(item,'summary') || field(item,'content') || field(item,'itunes:summary')
  }))
}

function list(value) {
  if(!Array.isArray(value)) throw Error('数据格式变化')
  return value.slice(0,100)
}
export const subject = /\b(?:ai|llms?|agents?|coding|codex|claude|openai|anthropic|gemini|mcp|gpt|models?|opus|harness|skills?|inference|plugins?|deepseek|evals?|worktrees?|prompts?|reasoning|replit|deployments?)\b|人工智能|大模型|智能体|开源/i
function buildPosts(data) {
  return list(data.x).flatMap(person=>list(person.tweets).flatMap(post=>{
    const text=decode(post.text).replace(/https?:\/\/\S+/gi,'').trim()
    if(!/^https:\/\/x\.com\/\w+\/status\/\d+$/.test(post.url) || !person.name ||
      text.length<65 || /^@/.test(text) || !subject.test(text) || /register now|join us|use my code|dm me|tickets? (now|here)/i.test(text))return []
    // Use a short attributed excerpt, not a generated claim or a complete thread.
    const end=Math.min(128, Math.ceil(text.length*0.8))
    const line=text.slice(0,end).replace(/\s+\S*$/,'')
    return [{author:decode(person.name).slice(0,65),date:post.createdAt,url:post.url,
      title:(line || text.slice(0,end))+'…',summary:'', reactions:Math.max(0,Number(post.likes)||0)}]
  }))
}
function parseJSON(kind, data, source) {
  if(kind==='hn')return list(data.hits).filter(h=>/^\d+$/.test(h.objectID)).map(h=>{
    const discussion='https://news.ycombinator.com/item?id='+h.objectID
    return {title:h.title, url:urlKey(h.url)||discussion, discussion, date:h.created_at,
      comments:Math.max(0,Number(h.num_comments)||0), summary:decode(h.story_text)}
  })
  if(kind==='release'){
    if(!data.tag_name || !data.published_at) throw Error('版本格式变化')
    if(data.draft || data.prerelease)return []
    const summary=String(data.body||'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
      .replace(/https?:\/\/\S+|[#*]+/g,' ').replace(/\s+/g,' ').trim()
    return [{title:source+' '+(data.name||data.tag_name),date:data.published_at,url:data.html_url,summary}]
  }
  if(kind==='x')return buildPosts(data)
  return list(kind==='podcast'?data.podcasts:data.blogs).map(p=>({
    title:p.title, date:p.publishedAt||p.date, url:p.url, author:decode(p.name).slice(0,70),
    summary:kind==='blogs'?decode(p.content).slice(0,220):''
  })).filter(p=>{
    try {
      const u=new URL(p.url)
      if(!u.pathname.replaceAll('/',''))return false
      if(kind==='blogs')return /(^|\.)(anthropic\.com|claude\.com)$/i.test(u.hostname)
      if(/(^|\.)youtube\.com$/i.test(u.hostname))return (u.pathname==='/watch' && u.searchParams.has('v')) || /^\/(?:live|shorts)\//.test(u.pathname)
      return !/^\/(?:channel\/|@|playlist)/.test(u.pathname)
    }catch{return false}
  })
}

function excerpt(raw,title) {
  let text=decode(raw)
  if(text.toLowerCase().startsWith(title.toLowerCase()))text=text.slice(title.length).trim()
  text=text.replace(/^(?:[·:：\- ]+|点击查看原文[>＞]*|阅读原文[>＞]*)/,'').replace(/(?:欢迎关注|点击查看原文|扫码关注).*$/,'').trim()
  if(!text || text===title)return ''
  if(text.length<=210)return text
  const lead=text.slice(0,205)
  const sentence=lead.match(/^(.{65,}[。！？]|.{65,}[.!?](?= ))/)
  return sentence?sentence[0]:lead.replace(/\s+\w+$/,'')+'…'
}

export function parseSource(spec,text,now=Date.now()) {
  const [source,address,type,kind='rss']=spec
  const json=['x','podcast','blogs','release','hn'].includes(kind)
  const data=json ? JSON.parse(text) : null
  const raw=json ? parseJSON(kind,data,source) : rss(text,kind==='show')
  const valid=raw.flatMap(row=>{
    const date=Date.parse(row.date)
    const url=urlKey(row.url)
    const title=decode(row.title).slice(0,300)
    if(!Number.isFinite(date)||!url||!title)return []
    return [{...row, source,type,kind,section:section(spec),title:kind==='dsh'?'DeepSeek Harness · '+title:title,
      url,date:new Date(date).toISOString(),summary:excerpt(row.summary,title),
      via:address.startsWith(fb)?'Follow Builders':''}]
  })
  if(raw.length && !valid.length)throw Error('条目缺少链接或发布时间')
  const generatedAt=Date.parse(data?.generatedAt)
  return {generatedAt:Number.isFinite(generatedAt)?generatedAt:null,
    rows:valid.filter(r=>Date.parse(r.date)<=now && Date.parse(r.date)>=now-week)}
}

function httpFailure(response,api) {
  const {status,headers}=response
  const failed=Error('HTTP '+status)
  const after=headers?.get('retry-after')
  const reset=api && headers?.get('x-ratelimit-remaining')==='0' ? Number(headers.get('x-ratelimit-reset'))*1000 : 0
  if(status===429 || status===403 && (after || reset)){
    const now=Date.now()
    const delay=after && /^\d+$/.test(after)?now+Number(after)*1000:Date.parse(after)
    failed.retryAt=Math.max(now+1000,reset||0,delay||0)
    if(!after&&!reset)failed.retryAt=now+60000
    failed.message=(api?'GitHub API ':'')+'请求限流'
  }
  return failed
}

function downloader(request,previous) {
  let apiReset=previous.githubRetryAt>Date.now()?previous.githubRetryAt:null
  const deadline=Date.now()+22000
  async function download(address,timeout,raw=false) {
    const api=address.startsWith('https://api.github.com/')
    if(api && apiReset>Date.now())throw Object.assign(Error('GitHub API 请求限流'),{retryAt:apiReset})
    const budget=Math.min(timeout,deadline-Date.now())
    if(budget<=0)throw new DOMException('Timeout','TimeoutError')
    const response=await request(address,{signal:AbortSignal.timeout(budget), headers:{
      'User-Agent':'Daymark-dsh/0.5',Accept:raw?'application/vnd.github.raw+json':'*/*'
    }})
    if(!response.ok){
      const error=httpFailure(response,api)
      if(api && error.retryAt)apiReset=Math.max(apiReset||0,error.retryAt)
      await response.body?.cancel()
      throw error
    }
    const pieces=[]
    let size=0
    if(!response.body)throw Error('空响应')
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>5*1024*1024)throw Error('源文件过大')
      pieces.push(chunk)
    }
    return Buffer.concat(pieces).toString()
  }
  return {download,get apiReset(){return apiReset}}
}

function timedOut(err){
  return ['TimeoutError','AbortError'].includes(err.name) ||
    ['UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT'].includes(err.cause?.code||err.code)
}
function transient(err){
  return timedOut(err) || err instanceof TypeError ||
    ['ECONNRESET','EAI_AGAIN','EPIPE','ECONNREFUSED','ENETUNREACH'].includes(err.code)
}
async function loadSource(spec,client) {
  const {download}=client
  const address=spec[1]
  const central=address.startsWith(fb)
  let text
  try{text=await download(address,6500)}
  catch(err){
    if(!transient(err))throw err
    const fallback=(central || spec[3]==='dsh') && !(client.apiReset>Date.now())
    if(fallback){
      try{
        if(central){
          text=await download('https://api.github.com/repos/zarazhangrui/follow-builders/contents/'+address.slice(fb.length),5000,true)
        }else{
          const releases=list(JSON.parse(await download('https://api.github.com/repos/deepseek-ai/deepseek-harness/releases?per_page=12',5000)))
          return {rows:releases.filter(r=>!r.draft && urlKey(r.html_url) && r.tag_name && Date.parse(r.published_at)<=Date.now())
            .map(r=>({source:spec[0],kind:'dsh',type:spec[2],section:section(spec),url:urlKey(r.html_url),date:r.published_at,
              title:'DeepSeek Harness · '+decode(r.tag_name),summary:excerpt(r.body,'')}))}
        }
      }catch(second){
        // A limit on the backup API must never block the primary feed.
        throw Error(message(err)+'，备用接口'+message(second))
      }
    }else{
      text=await download(address,5000)
    }
  }
  const batch=parseSource(spec,text)
  if(spec[3]==='hn')await discussionNotes(batch.rows,download)
  return batch
}

// Fetch a small sample from the fixed HN service only. No requests to user-submitted URLs.
function threadWeight(row) {
  return Math.min(150,row.comments)+(/agent|coding|github|mcp|codex|skill|workflow/i.test(row.title)?120:0)
}
async function discussionNotes(rows,download) {
  const candidates=rows.filter(s=>s.comments>=20 && subject.test(s.title))
    .sort((a,b)=>threadWeight(b)-threadWeight(a)).slice(0,3)
  await Promise.allSettled(candidates.map(async row=>{
    const id=new URL(row.discussion).searchParams.get('id')
    if(!/^\d+$/.test(id))return
    const thread=JSON.parse(await download('https://hn.algolia.com/api/v1/items/'+id,3200))
    if(String(thread.id)!==id)return
    row.notes=list(thread.children).filter(c=>/^[\w-]{1,30}$/.test(c.author)&&/^\d+$/.test(c.id)&&
      !c.deleted && !c.dead && decode(c.text).length>32).slice(0,2).map(c=>({
        author:c.author,text:excerpt(c.text,''),url:'https://news.ycombinator.com/item?id='+c.id
      }))
  }))
}

// Only join matching URLs, long identical titles or a clearly identified software release.
function keyForTitle(title) {
  const release=title.match(/^(?:发布\s*)?(vllm|codex|claude code|deepseek harness)\s*(?:发布|·|releases?)?\s*v?(\d+\.\d+\.\d+(?:-[\w.]+)?)(?![\w.-])/i)
  if(release && !/漏洞|对比|vs\.?|回滚|bug|issue|vulnerabilit/i.test(title))return 'release:'+release[1].toLowerCase()+'@'+release[2]
  const normalized = title.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu,' ').trim()
  return normalized.length>23 ? normalized : ''
}
export function eventsFrom(sources,muted=[],now=Date.now()) {
  const groups=[],urls=new Map(),titles=new Map()
  const priority=s=>s.kind==='release'||s.kind==='dsh'?4:['官方发布','开源前沿'].includes(s.section)?3:s.kind==='hn'?0:s.kind==='x'?1:2
  for (const row of Object.values(sources).flat()) {
    const date=Date.parse(row.date)
    if(muted.includes(row.source)||!(date<=now && now-date<=week))continue
    const id=urlKey(row.url).replace(/\/$/,'')
    if(!id||!row.title)continue
    const title=row.kind==='x'?'':keyForTitle(row.title)
    const byUrl=urls.get(id), byTitle=title&&titles.get(title)
    const group=byUrl||byTitle||[]
    if(byUrl && byTitle && byUrl!==byTitle){
      // One report can bridge an existing URL group to an existing version group.
      for(const prior of byTitle){
        group.push(prior)
        urls.set(urlKey(prior.url).replace(/\/$/,''),group)
        if(prior.kind!=='x')titles.set(keyForTitle(prior.title),group)
      }
      byTitle.length=0
    }
    if(!group.length)groups.push(group)
    group.push(row)
    urls.set(id,group)
    if(title)titles.set(title,group)
  }
  return groups.filter(items=>items.length).map(items=>{
    items.sort((a,b)=>priority(b)-priority(a))
    const refs=new Map()
    for(const s of items){
      for (const url of [urlKey(s.url),urlKey(s.discussion)].filter(Boolean)){
        const name=url===s.discussion?'Hacker News 讨论':s.author||s.source
        if(!refs.has(url)||s.discussion===url)refs.set(url,{name,url,source:s.source,section:s.section})
      }
    }
    const notes=items.find(s=>s.notes?.length)?.notes
    return {...items[0],notes,comments:Math.max(...items.map(s=>s.comments||0)),references:[...refs.values()],
      firstSeen:Math.min(...items.map(i=>i.firstSeen||dateOf(i)))}
  }).sort((a,b)=>dateOf(b)-dateOf(a))
}
const dateOf=s=>Date.parse(s.date)
function message(err){
  if(timedOut(err))return '请求超时'
  if(err instanceof TypeError || err.code)return '连接失败'
  if(err instanceof SyntaxError)return '数据格式变化'
  return err.message.slice(0,60)
}

// Bound simultaneous connections while leaving time for two waves offline.
async function collect(previous,muted,client,retryFailed) {
  const results=[]
  const queue=feeds.flatMap((spec,i)=>{
    if(muted.includes(spec[0]))return []
    const old=previous.status?.find(s=>s.name===spec[0])
    if(old?.retryAt>Date.now() || retryFailed && !old?.error)return []
    return [i]
  })
  async function worker(){
    while(queue.length){
      const i=queue.shift()
      try{results[i]={batch:await loadSource(feeds[i],client)}}
      catch(reason){results[i]={reason}}
    }
  }
  await Promise.all(Array.from({length:Math.min(20,queue.length)},worker))
  return results
}

export async function news(previous={},muted=[],{request=fetch,network='',retryFailed=false}={}) {
  const client=downloader(request,previous)
  const results=await collect(previous,muted,client,retryFailed)
  const sources={},status=[],errors=[],now=Date.now()
  let successes=0
  feeds.forEach((spec,i)=>{
    const r=results[i], meta=catalog[i],name=meta.name
    const old=previous.status?.find(s=>s.name===name)
    const map=new Map()
    for(const item of previous.sources?.[name]||[]){
      if(!(dateOf(item)<=now && now-dateOf(item)<=week))continue
      const id=urlKey(item.url)
      if(id)map.set(id,{...item,section:meta.section,kind:spec[3]||'rss',firstSeen:item.firstSeen||previous.time||dateOf(item)})
    }
    const disabled=muted.includes(name)
    const batch=r?.batch
    if(batch){
      successes++
      for(const item of batch.rows){
        if(now-dateOf(item)>week)continue
        const prior=map.get(item.url)
        if(item.kind==='hn'&&!item.notes&&item.discussion===prior?.discussion)item.notes=prior.notes
        map.set(item.url,{...item, firstSeen:prior?.firstSeen||now})
      }
    }
    const error=r ? (r.reason?message(r.reason):'') : old?.error||''
    if(!disabled && error)errors.push(name)
    const rows=[...map.values()].sort((a,b)=>dateOf(b)-dateOf(a)).slice(0,200)
    sources[name]=rows
    const generatedAt=batch?.generatedAt??old?.generatedAt??null
    status.push({...meta,disabled, latest:rows.length?dateOf(rows[0]):null,
      lastOK:batch?now:old?.lastOK??null,generatedAt,delayed:!!generatedAt&&now-generatedAt>30*hour,
      recent:rows.filter(s=>now-dateOf(s)<=48*hour).length, error,
      retryAt:(r?r.reason?.retryAt:old?.retryAt)||null})
  })
  return {edition, sources,status,errors,network,githubRetryAt:client.apiReset,
    checkedAt:retryFailed?previous.checkedAt:now,time:successes?now:previous.time??null,stories:eventsFrom(sources,muted,now)}
}

export function filteredStories(digest,muted,now=Date.now()) {
  return digest?.sources ? eventsFrom(digest.sources,muted,now) : digest?.stories||[]
}

function refresh(cached,muted,options){
  return withNewsNetwork((request,network)=>news(cached,muted,{...options,request,network}))
}

export function newsService(store,fetchNews=refresh) {
  let inFlight
  return async function readNews(input={}) {
    const muted=catalog.filter(s=>Array.isArray(input.muted)&&input.muted.includes(s.name)).map(s=>s.name)
    const cacheOnly=input.cache || muted.length===catalog.length
    if(!cacheOnly && inFlight) await inFlight
    let cached=store.get('news',{})
    const enabled=cached.status?.filter(s=>!s.disabled).map(s=>s.name)||[]
    const changed=catalog.some(({name})=>enabled.includes(name)===muted.includes(name))
    const stale=Date.now()-(cached.checkedAt||0)>(cached.errors?.length?30:60)*60000
    const retryFailed=input.retryFailed===true
    const failed=cached.status?.some(s=>s.error && !muted.includes(s.name) && !(s.retryAt>Date.now()))
    if(!cacheOnly && (retryFailed ? failed : input.force||cached.edition!==edition||stale||changed)) {
      if(!inFlight){
        inFlight=fetchNews(cached,muted,{retryFailed}).then(({stories,...next})=>{
          store.set('news',next)
        }).finally(()=>{inFlight=null})
      }
      await inFlight
      cached=store.get('news',{})
    }
    const status=catalog.map(meta=>({...meta,...cached.status?.find(s=>s.name===meta.name),disabled:muted.includes(meta.name)}))
    return {status,network:cached.network||'',stories:filteredStories(cached,muted),time:cached.time,checkedAt:cached.checkedAt,
      errors:status.filter(s=>!s.disabled && s.error).map(s=>s.name)}
  }
}
