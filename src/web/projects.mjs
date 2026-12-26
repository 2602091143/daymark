const lower=s=>String(s||'').toLowerCase()
const date=s=>Date.parse(s)||0
export const versions=repo=>repo.history??(repo.latest?[{...repo.latest,unread:repo.unread}]:[])
export function activity(stars,mode=0,now=Date.now()){
  return stars.flatMap(repo=>versions(repo).filter(r=>{
    if(mode===2)return r.saved
    if(r.pre&&!repo.includePre)return false
    if(mode===1)return repo.watch==='pin'
    if(mode===3)return now-date(r.date)<=604800000
    return r.unread&&repo.watch!=='mute'
  }).map(latest=>({repo,latest,name:repo.name}))).sort((a,b)=>date(b.latest.date)-date(a.latest.date))
}

export function repositories(list,filters){
  const {scope,term,group,language,topic,order}=filters
  const q=lower(term).trim()
  const match=r=>(!scope||[true,r.watch==='pin',r.watch==='mute',r.unavailable,!r.latest&&versions(r).some(v=>v.pre)][scope]) &&
    (!group||group===r.group)&&(!language||language===r.language)&&(!topic||r.topics?.includes(topic)) &&
    (!q||lower([r.name,r.description,r.group,r.language,...(r.topics||[])].join(' ')).includes(q))
  const sorted=list.filter(match)
  if(order==='stars')sorted.sort((a,b)=>(b.stars||0)-(a.stars||0))
  if(order==='activity')sorted.sort((a,b)=>date(b.pushed)-date(a.pushed))
  if(order==='release')sorted.sort((a,b)=>date(b.latest?.date)-date(a.latest?.date))
  if(order==='name')sorted.sort((a,b)=>a.name.localeCompare(b.name))
  return sorted
}

function terms(repo){
  return new Set([...(repo.topics||[]),...(repo.matches||[]),...(lower((repo.name||'')+' '+(repo.description||'')).match(/[a-z0-9]+(?:-[a-z0-9]+)*/g)||[])].map(lower))
}

// Only browser-local matching. A user's repository names and labels never become a query.
export function rankProjects({sources,stars,skills,ignored,topics}){
  const omit=new Set([...stars.map(r=>r.url),...ignored].map(lower))
  const interests=lower(topics).split(/[,，]/).map(t=>t.trim()).filter(Boolean)
  const tags=new Set(skills.filter(s=>!s.disabled).flatMap(s=>s.labels?.tags||[]).map(lower).filter(t=>t.length>=2))
  const languages=new Map(),similar=new Map()
  for(const r of stars){
    if(r.private||r.watch==='mute')continue
    if(r.language)languages.set(r.language,(languages.get(r.language)||0)+1)
    for(const t of r.topics||[])if(!similar.has(t)||r.watch==='pin')similar.set(t,r)
  }
  const candidates=new Map()
  for(const item of sources.flat()){
    if(!item?.url||item.private||omit.has(lower(item.url)))continue
    const key=lower(item.url), prior=candidates.get(key)
    const merged={...prior,...item,name:item.name||item.title}
    if(prior?.period==='day')Object.assign(merged,{period:'day',gain:prior.gain})
    candidates.set(key,merged)
  }
  const result=[]
  for(const p of candidates.values()){
    const tokens=terms(p)
    const theme=interests.find(t=>tokens.has(t)||(/[一-鿿]/.test(t)&&p.description?.includes(t)))
    const tagged=[...tags].find(t=>tokens.has(t))
    const topic=[...tokens].find(t=>similar.has(t)&&t.length>=2)
    const related=similar.get(topic)
    const lang=languages.get(p.language)||0
    const score=(theme?12:0)+(tagged?8:0)+(related?.watch==='pin'?8:related?5:0)+Math.min(lang,3)
    const reason=theme?'匹配兴趣「'+theme+'」':tagged?'匹配技能标签「'+tagged+'」':
      related?'与 '+related.name+' 同属 '+topic:lang?'你收藏了 '+lang+' 个 '+p.language+' 项目':
      p.rising?'近 30 天创建的高星项目':p.period==='week'?'本周上榜':'今日上榜'
    result.push({...p,score,reason})
  }
  const ranked=result.sort((a,b)=>b.score-a.score||Number(!!b.rising)-Number(!!a.rising)||(b.stars||0)-(a.stars||0))
  return ranked.some(p=>p.score)?ranked.filter(p=>p.score):ranked.filter(p=>p.rising)
}

export function dailyProject(list,day){
  if(!list.length)return
  const group=list.filter(p=>p.score>=list[0].score-2).slice(0,5)
  return group[Math.abs(Math.floor(Date.parse(day)/86400000))%group.length]
}
