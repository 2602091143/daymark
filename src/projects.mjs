import { decode, field } from './news.mjs'

const day=86400000
const address=/^[\w.-]+\/[\w.-]+$/
function metadata(repo) {
  return {id:repo.id,name:repo.full_name,url:repo.html_url,private:Boolean(repo.private),
    description:repo.description||'',language:repo.language||'',stars:repo.stargazers_count??null,
    topics:Array.isArray(repo.topics)?repo.topics.slice(0,20):[],pushed:repo.pushed_at||null,
    archived:Boolean(repo.archived),created:repo.created_at||null}
}
export async function stars(api) {
  const result = new Map()
  for(let page=1; ;page++){
    const batch=await api('/user/starred?per_page=100&page='+page)
    if(!Array.isArray(batch))throw Error('收藏格式异常')
    for(const r of batch)result.set(r.id,metadata(r))
    if(batch.length<100)return [...result.values()]
  }
}

function clean(line){
  return decode(line.replace(/!\[[^\]]*\]\([^)]+\)/g,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/https?:\/\/\S+/g,'').replace(/^[\s#>*+-]+/,'').replace(/[*~\x60]+|_{2,}/g,' ')
    .replace(/\s+(?:by )?@[\w-]+.*$/i,'').replace(/\s*\(#[\d,# ]+\)$/,'')).trim()
}
export function releaseNotes(r){
  const body=String(r.body||'').slice(0,3500).trim()
  const lines=body.split(/\r?\n/).filter(s=>!/^\s*(?:#{1,6}\s+|<h[1-6]\b)/i.test(s)).map(clean).filter(s=>s.length>=6 &&
    !/^(?:中文\s*\||English\s*\||this release features [\d,]+ commits|v?\d+\.\d+\.\d+$)/i.test(s) &&
    !/^(?:new contributors|full changelog|what.s changed|release notes|changelog|features|bug fixes|breaking changes|improvements|更新日志|更新内容)\s*:?\s*$/i.test(s))
  const title=clean(String(r.name||''))
  const first=lines.find(s=>/breaking change|migration required|不兼容|破坏性|需要迁移/i.test(s))||lines[0]||
    (title&&title!==r.tag_name?title:'')
  const tags=[
    [/breaking changes?|incompatible with|migration required|破坏性|不兼容|需要迁移/i,'留意兼容性'],
    [/\b(?:security|vulnerabilit\w*|CVE-\d+)\b|安全修复|漏洞/i,'安全相关'],
    [/\b(?:fix(?:es|ed)?|bugfix)\b|修复/i,'修复'],
    [/\b(?:add(?:ed|s)?|new feature|introduc\w*|support)\b|新增|支持/i,'新功能']
  ].filter(([pattern])=>pattern.test(title+' '+body)).map(([,tag])=>tag).slice(0,3)
  return {body,truncated:String(r.body||'').length>3500,summary:first.length>155?first.slice(0,152)+'…':first,tags}
}

export const historyOf=r=>r?.history??(r?.latest?[{...r.latest,unread:Boolean(r.unread),saved:false}]:[])
const byDate=(a,b)=>Date.parse(b.date)-Date.parse(a.date)
function pack(history,includePre){
  const visible=history.filter(r=>includePre||!r.pre)
  const top=visible[0]
  return {history,latest:top?{id:top.id,tag:top.tag,date:top.date,url:top.url}:null,
    unread:visible.some(r=>r.unread)}
}

// Keep user actions from the latest stored copy, even if they happened mid-sync.
export function reconcile(repo,local){
  const previous=new Map(historyOf(local).map(r=>[r.id,r]))
  const history=historyOf(repo).map(entry=>{
    const old=previous.get(entry.id)
    return old?{...entry,unread:old.pre&&!entry.pre?true:old.unread,saved:old.saved}:entry
  })
  const watch=local?.watch||'normal', includePre=Boolean(local?.includePre)
  return {...repo,...pack(history,includePre),watch,group:local?.group||'',includePre,read:local?.read??null}
}

export function editRepo(repo,input){
  const history=historyOf(repo)
  const entry=history.find(r=>r.id===input.release)
  switch(input.op){
    case 'read':
    case 'save':
      if(!entry||typeof input.value!=='boolean')throw Error('版本已变化，请同步后重试')
      if(input.op==='save')entry.saved=input.value
      else {
        entry.unread=!input.value
        if(repo.latest?.id===entry.id)repo.read=input.value?entry.id:null
      }
      break
    case 'watch':
      if(!['normal','pin','mute'].includes(input.value))throw Error('无效关注状态')
      repo.watch=input.value
      break
    case 'group':
      if(typeof input.value!=='string'||input.value.length>36)throw Error('分组名称最多 36 个字符')
      repo.group=input.value.trim()
      break
    case 'pre':
      if(typeof input.value!=='boolean')throw Error('无效的版本设置')
      repo.includePre=input.value
      break
    default:throw Error('未知收藏操作')
  }
  Object.assign(repo,pack(history,repo.includePre))
  return repo
}

export async function releases(api,repo,previous) {
  const base='/repos/'+repo.name+'/releases'
  let batch
  try{
    batch=await api(base+'?per_page=12')
    if(!Array.isArray(batch))throw Error('无效版本列表')
    if(batch.length===12&&!batch.some(r=>!r.draft&&!r.prerelease)){
      const stable=await api(base+'/latest')
      if(stable)batch.push(stable)
    }
  }catch(error){
    if(error.status!==404)throw error
    batch??=[]
  }
  const old=historyOf(previous)
  const seen=new Map(old.map(r=>[r.id,r]))
  const previousDate=pre=>Math.max(0,...old.filter(r=>pre||!r.pre).map(r=>Date.parse(r.date)||0))
  const baseline=previous&&(!previous.unavailable||old.length)
  const ordered=batch.filter(r=>!r.draft && r.id && r.tag_name && r.html_url && Number.isFinite(Date.parse(r.published_at)))
    .sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at))
  for(const r of ordered){
    const prior=seen.get(r.id)
    const unread=prior?.unread??Boolean(baseline&&Date.parse(r.published_at)>previousDate(r.prerelease))
    seen.set(r.id,{id:r.id,date:r.published_at,url:r.html_url,tag:r.tag_name,pre:Boolean(r.prerelease),
      ...releaseNotes(r),unread,saved:Boolean(prior?.saved)})
  }
  const all=[...seen.values()].sort(byDate)
  const stable=all.find(r=>!r.pre)
  const keep=all.filter((r,i)=>r===stable||r.saved||i<12||((r.unread||Date.now()-Date.parse(r.date)<=7*day)&&i<30))
  for(const r of keep){
    const prev=all.find(s=>Date.parse(s.date)<Date.parse(r.date)&&(r.pre||!s.pre))
    if(prev)r.from=prev.tag
  }
  return pack(keep,previous?.includePre)
}

export async function discover(api,themes) {
  const start=new Date(Date.now()-30*day).toISOString().slice(0,10)
  const browse=themes.length?themes:['']
  const rows=new Map()
  // Search queries are user-entered topics only. Local interests never leave the UI.
  for(const theme of browse){
    const query='archived:false is:public stars:>10 '+(theme?'topic:'+theme:'created:>='+start)
    const search=await api('/search/repositories?sort=stars&per_page='+(theme?12:24)+'&q='+encodeURIComponent(query))
    for(const data of search.items){
      if(data.private||data.archived||!address.test(data.full_name))continue
      const repo=metadata(data)
      const prior=rows.get(repo.name)
      rows.set(repo.name,{...repo,matches:theme?[...(prior?.matches||[]),theme]:[],rising:!theme})
    }
  }
  return [...rows.values()].sort((a,b)=>b.stars-a.stars)
}

const count=s=>s?Number(s.replaceAll(',','')):null
export function parseTrending(html,period){
  const items=[...html.matchAll(/<article\b[^>]*class="Box-row[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)]
  return items.slice(0,25).flatMap(([,article])=>{
    const heading=article.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1]
    const name=heading?.match(/href="\/([\w.-]+\/[\w.-]+)"/)?.[1]
    if(!name)return []
    const language=decode(article.match(/itemprop="programmingLanguage"[^>]*>([^<]+)/)?.[1])
    const link=article.match(/href="[^"]+\/stargazers"[^>]*>([\s\S]*?)<\/a>/)?.[1]
    const total=decode(link).match(/[\d,]+/)?.[0]
    const gain=article.match(period==='week'?/([\d,]+)\s+stars?\s+this week/i:/([\d,]+)\s+stars?\s+today/i)?.[1]
    return [{title:name,name,url:'https://github.com/'+name,description:field(article,'p'),language,
      stars:count(total),gain:count(gain),period}]
  })
}
export async function trending(get,period='day'){
  const week=period==='week'
  try{
    const response=await get('https://github.com/trending?since='+(week?'weekly':'daily'))
    const rows=parseTrending(await response.text(),period)
    if(rows.length)return rows
  }catch{}
  if(!week){
    const {items}=await (await get('https://githubtrending.today/feed.json')).json()
    const rows=items.slice(0,20).filter(item=>/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(item.url))
      .map(item=>{
        const name=new URL(item.url).pathname.slice(1)
        return {title:name,name,url:item.url,description:item.content_text,backup:true}
      })
    if(rows.length)return rows
  }
  throw Error('GitHub 热榜暂不可用')
}
