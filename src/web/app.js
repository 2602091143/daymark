const view = document.querySelector('#view')
const status = document.querySelector('#status')
const time = value => value ? new Date(value).toLocaleString('zh-CN') : '—'
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
async function api(action, data = {}) {
  const response = await fetch('/skill-dashboard/api/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-Skill-Dashboard': '1' }, body: JSON.stringify(data),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error ?? '请求失败')
  return result
}

const $ = s => document.querySelector(s)
const modal = $('dialog')
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const button = (a,t,c='') => '<button type="button" data-a="'+esc(a)+'" class="'+c+'">'+esc(t)+'</button>'
const link = (url,t) => /^https?:\/\//i.test(url) ? '<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(t)+' ↗</a>' : esc(t)
const box = (t,s) => '<section><h3>'+esc(t)+'</h3>'+s+'</section>'
const hint = t => '<p>'+esc(t)+'</p>'
const pill = t => '<small>'+esc(t)+'</small>'
const row = (a,b) => '<div class="row"><div>'+a+'</div><div>'+b+'</div></div>'
const bar = (...items) => '<div class="bar">'+items.join('')+'</div>'
const tabs = (k,n,i) => bar(...n.map((t,j)=>button(k+j,t,i===j?'active':'flat')))
const input = (id,p,v='') => '<input aria-label="'+esc(p)+'" placeholder="'+esc(p)+'" id="'+id+'" value="'+esc(v)+'">'
const pref = (k,d) => JSON.parse(localStorage.getItem('dashboard2.'+k) ?? 'null') ?? d
const save = (k,v) => localStorage.setItem('dashboard2.'+k, JSON.stringify(v))
let page=5, gh=0, feed=0, days=pref('days',30), cwd=pref('cwd',''), filter=0, query='', sort=0
let data, rows=[], checks=[], checked, stars={rows:[]}, digest={stories:[]}, config={}, hot, picks, scan
let saved=pref('saved',[]), topics=pref('topics',''), muted=pref('muted',[]), errors={}, busy={}, timer
function notify(t) {
  clearTimeout(timer)
  status.textContent=t
  timer=setTimeout(()=>status.textContent='',6500)
}
function dialog(t,s) {
  modal.innerHTML=row('<h2>'+esc(t)+'</h2>',button('close','关闭'))+s+'<p role="alert"></p>'
  modal.showModal()
}
const usage = r=>r.usage.calls
const rate = r=>r.usage.rate==null?'未观测':Math.round(r.usage.rate*100)+'%'
const low = r=>!r.disabled && r.usage.available>=5 && r.usage.rate<0.2
const change = r=>r.managed && checks.find(c=>c.name===r.name)
const detail = r=>button('detail:'+r.id,r.name,'text')
const source = r=>r.upstream?.repo || (r.managed?'本地导入':r.source)
const group = r=>r.labels.role || [['设计与前端',/design|frontend|css|figma/i],['测试与审查',/test|review|debug/i],['文档写作',/doc|writing|pdf/i],['开发工具',/git|code|build/i]].find(([,re])=>re.test(r.name))?.[0] || '未分类'
const sum = f=>rows.reduce((n,r)=>n+f(r),0)
const unread = ()=>stars.rows.filter(r=>r.unread)
const related = s=>topics.split(/[,，]/).some(t=>t.trim() && (s.title+' '+s.summary).toLowerCase().includes(t.trim().toLowerCase()))
const newsRows = ()=>digest.stories.filter(s=>!muted.includes(s.source)).sort((a,b)=>Number(related(b))-Number(related(a)) || Date.parse(b.date)-Date.parse(a.date))
function chart(){
  const totals=data.trend.map(d=>d.manual+d.auto), max=Math.max(1,...totals)
  const label=d=>new Date(d.day).toISOString().slice(5,10)
  return box('调用趋势',bar(pill('模型 '+data.trend.reduce((n,d)=>n+d.auto,0)),pill('手动 '+data.trend.reduce((n,d)=>n+d.manual,0)),'UTC · 每日成功次数')+
    '<div class="chart">'+data.trend.map((d,i)=>'<svg viewBox="0 0 20 100" preserveAspectRatio="none" role="img"><title>'+label(d)+' · 模型 '+d.auto+' / 手动 '+d.manual+'</title><rect x="2" y="0" width="16" height="100" fill="var(--soft)"/><rect x="2" y="'+(100-totals[i]*100/max)+'" width="16" height="'+totals[i]*100/max+'" fill="var(--accent)"/><rect x="2" y="'+(100-d.manual*100/max)+'" width="16" height="'+d.manual*100/max+'" fill="var(--manual)"/></svg>').join('')+'</div>'+
    row(label(data.trend[0]),'单日峰值 '+Math.max(...totals)+' 次　'+label(data.trend.at(-1)))+
    (!totals.some(Boolean)?hint('暂无成功调用。使用 DSH 技能后刷新即可查看。'):''))
}
function overview(){
  const updates=checks.filter(c=>c.diff), pending=rows.filter(low)
  const metrics=[['可用技能',rows.filter(r=>!r.disabled).length,1],['成功调用',sum(usage),2],['用过的技能',rows.filter(usage).length,2],['未读版本',stars.account?unread().length:'—',3]]
  return '<div class="metrics">'+metrics.map(([t,v,i])=>'<button data-a="'+(i===3?'unread':'page'+i)+'">'+t+'<strong>'+v+'</strong></button>').join('')+'</div><div class="grid">'+chart()+
    box('待处理',row('技能更新',button('filter3',busy.check?'检查中…':checked?updates.length+' 项更新 · '+(checks.length-updates.length)+' 项异常':'查看并检查','text'))+
      row('低使用率',button('filter2',pending.length+' 项待评估','text'))+
      row('收藏动态',button('inbox',stars.account?unread().length+' 条未读':'连接 GitHub','text'))+
      row('调用失败',button('page2',sum(r=>r.usage.failures)+' 次','text')))+
    box('常用技能',rank(rows.filter(usage).sort((a,b)=>usage(b)-usage(a)).slice(0,5)))+
    box('今日精选',balanced(newsRows(),"type").slice(0,3).map(s=>hint(s.source)+headline(s)).join('')+hint(errors.news || (busy.news?'正在获取资讯…':time(digest.time)))+button('page4','全部资讯'))+'</div>'
}
function rank(list){
  return list.map(r=>row(detail(r),usage(r)+' 次 · '+rate(r))).join('')||hint('暂无符合条件的技能')
}
function analysis(){
  const groups=new Map()
  for(const r of rows.filter(r=>!r.disabled && r.labels.role)){
    const k=r.labels.role
    groups.set(k,[...groups.get(k)||[],r])
  }
  const overlap=[...groups].filter(([,v])=>v.length>1)
  return chart() + hint('使用率 = 成功调用会话数 / 可用会话数。至少 5 个可用会话且使用率低于 20% 才标为低频，低频仅供复核。')+
    '<div class="grid">'+box('高频 · 按调用量',rank(rows.filter(r=>!low(r)&&usage(r)&&!r.disabled).sort((a,b)=>usage(b)-usage(a)).slice(0,8)))+
    box('低频 · 按使用率',rank(rows.filter(low).sort((a,b)=>a.usage.rate-b.usage.rate)))+
    box('相同职责 · 建议核对触发条件',overlap.map(([k,v])=>hint(k)+bar(...v.map(detail))).join('')||hint('尚无重复的自定义职责。可在技能详情中设置。'))+
    box('运行情况',rows.filter(r=>r.usage.failures).map(r=>row(detail(r),r.usage.failures+' 次失败')).join('')+hint(rows.filter(r=>!r.usage.available).length+' 项尚无可用会话记录。统计开始于 '+time(data.started)))+'</div>'
}
function list(){
  const list=rows.filter(r=>[true,r.managed,low(r),change(r),r.disabled][filter] && [r.name,r.description,source(r),group(r),r.labels.tags,r.labels.when].join(' ').toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=>[usage(b)-usage(a),a.name.localeCompare(b.name),(b.usage.last||0)-(a.usage.last||0),(a.usage.rate??2)-(b.usage.rate??2)][sort])
  return hint('共 '+list.length+' 项 · 点击名称查看详情')+list.map(r=>row(detail(r)+' '+pill(group(r))+' '+(r.disabled?pill('已停用'):change(r)?pill(change(r).error?'检查失败':'有更新'):low(r)?pill('低频'):'')+hint([source(r),...(r.labels.tags||[])].join(' · ')),usage(r)+' 次　'+rate(r))).join('')
}
function skills(){
  return bar(input('query','搜索名称、职责、来源或标签',query),button('check',busy.check?'正在检查…':'检查更新'),button('trash','回收站'),button('import','＋ 导入技能','primary'))+
  row(tabs('filter',['全部','托管','低频','更新与异常','停用'],filter),'<select aria-label="排序" id="sort">'+['调用量','名称','最近使用','使用率升序'].map((t,i)=>'<option '+(i===sort?'selected':'')+'>'+t+'</option>').join('')+'</select>')+
  hint(errors.check || (checked?'检查结果（缓存 6 小时）· 读取于 '+time(checked):'仅检查已启用并绑定 GitHub 的托管技能'))+'<section id="list">'+list()+'</section>'
}
const remoteFields = ()=>input('repo','GitHub 链接或 owner/repo')+input('ref','分支或标签（可选）')+input('path','子目录（可选）')
function remote(){
  const [repo,ref,path]=['repo','ref','path'].map(id=>$('#'+id).value.trim())
  const m=repo.match(/^https:\/\/github\.com\/([^/]+\/[^/?#]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/i)
  return {repo:(m?.[1]||repo).replace(/\.git$/,''),ref:ref||m?.[2]||'',path:path||decodeURIComponent(m?.[3]||'').replace(/(^|\/)SKILL\.md$/,'')}
}
function locationOf(r){
  return r.path || (r.resourceBase?.kind==='directory'?r.resourceBase.path:'')
}
function showSkill(r){
  const path=locationOf(r)
  const u=r.usage
  dialog(r.name,hint(r.description)+bar(pill(source(r)),pill(r.disabled?'停用':r.managed?'托管':'外部只读'),pill(group(r)))+
    box('文件位置',path?'<code id="skillPath">'+esc(path)+'</code>'+bar(button('copy:'+r.id,'复制路径')):hint('提供方没有公开本地路径'))+hint('成功 '+u.calls+' 次 · 失败 '+u.failures+' 次 · 使用率 '+rate(r)+'（'+u.sessions+' / '+u.available+' 个会话）')+
    hint('最近调用 '+time(u.last))+(r.invocation?hint('模型调用 '+(r.invocation.modelInvocable?'允许':'关闭')+' · 手动调用 '+(r.invocation.userInvocable?'允许':'关闭')):'')+
    box('职责与触发条件',input('role','职责',r.labels.role)+input('when','何时使用',r.labels.when)+input('tags','标签，用逗号分隔',r.labels.tags)+bar(button('labels:'+r.id,'保存分类','primary'),button('suggest:'+r.id,'AI 分类建议')))+
    (r.managed?bar(button('toggle:'+r.id,r.disabled?'启用':'停用'),r.disabled?'':r.upstream?link('https://github.com/'+r.upstream.repo+'/commit/'+r.upstream.sha,r.upstream.ref+' · '+r.upstream.sha.slice(0,7))+button('update:'+r.id,'预览更新'):button('source:'+r.id,'绑定 GitHub'),button('remove:'+r.id,'删除技能','danger')):hint('由原提供方管理，请在来源处启停。'))+hint(change(r)?.error))
}
const state=k=>hint(errors[k] || (busy[k]?'正在同步…':''))
function github(){
  const k=['stars','stars','hot','picks'][gh]
  const account=stars.account
  const list=gh===0?stars.rows:gh===1?unread():gh===2?hot:(shownPicks=recommended())
  return tabs('gh',['我的收藏','未读版本 '+unread().length,'热门项目','为你推荐'],gh)+
    (gh<2?(account?row(esc(account.login)+' · '+time(stars.time),bar(button('sync','同步'),button('logout','退出登录')))+hint('首次同步建立版本基线，后续新 Release 将进入未读。'+(stars.errors?stars.errors+' 个仓库同步失败。':'')):
      box('连接 GitHub',hint(config.clientIdConfigured?'使用设备码授权后查看收藏和新版本。':'需要先配置 GitHub OAuth Client ID。')+'<label><input id="remember" type="checkbox"> 在此 Windows 账户记住登录</label>'+button('login','登录 GitHub','primary'))):
    gh===2?hint('GitHub Trending · 热门开源仓库'):bar(input('themes','主题，如 ai-agents, rust',config.themes),button('recommend','保存并推荐','primary'))+
    hint('最多 5 个英文主题，逗号分隔。可从技能标签中选择。')+bar(...[...new Set(rows.flatMap(r=>r.labels.tags||[]))].filter(t=>/^[a-z0-9-]{1,35}$/.test(t)).slice(0,10).map(t=>button('topic:'+t,t))))+
    state(k)+(errors.stars&&!account&&gh<2?button('logout','清除登录'):'')+(errors[k]?button('gh'+gh,'重试'):'')+
    (list?.length?'<section>'+list.map((r,i)=>row(link(r.url,r.name||r.title)+(r.unread?pill('新版本'):'')+'<p>'+(r.private?esc(r.description):translated(r.description))+'</p>'+
    (r.reason?hint((r.stars?'★ '+r.stars+' · ':'')+r.reason):'')+(r.unavailable?hint('版本获取失败'):''),
    (gh===3?button('ignore:'+i,'不感兴趣'):'')+(r.latest?link(r.latest.url,r.latest.tag)+hint(time(r.latest.date)):'')+(r.unread?button('read:'+r.id,'标为已读'):''))).join('')+'</section>':!busy[k]&&(gh>1||account)?hint('暂无项目'):'')
}
const sections=['头版','AI 与研究','开发与开源','科技商业','产品与生活','网络安全','科学探索','社区讨论','收藏']
let day=0, limit=12
function dateKey(value){
  const d=new Date(value)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
function edition(){
  const d=new Date()
  d.setDate(d.getDate()-day)
  return dateKey(d)
}
function balanced(list,key){
  const buckets=new Map()
  for(const x of list){
    if(!buckets.has(x[key]))buckets.set(x[key],[])
    buckets.get(x[key]).push(x)
  }
  const result=[]
  while(result.length<list.length)for(const group of buckets.values())if(group.length)result.push(group.shift())
  return result
}
function news(){
  const today=newsRows().filter(s=>dateKey(s.date)===edition())
  const ordered=balanced(today,'source')
  const items=feed===8?saved:feed===0?balanced(ordered,'type'):ordered.filter(x=>x.type===sections[feed])
  visibleStories=items.slice(0,limit)
  const count=new Set(today.map(s=>s.source)).size
  return '<section class="mast">'+row('<b>DAYMARK　/　拾光日报</b>',bar(button('older','前一天'),button('today',edition()),day?button('newer','后一天'):''))+
    row('<strong>'+today.length+' 篇 · '+count+' 个来源</strong>',bar(button('subscriptions','订阅设置'),button('refresh',busy.news?'刷新中…':'刷新')))+
    hint('按本地发布日期分期 · 可回看近 7 天 · 上次更新 '+time(digest.time))+'</section>'+
    tabs('feed',sections,feed)+state('news')+
    (digest.errors?.length?'<details><summary>'+digest.errors.length+' 个来源刷新失败，保留可用缓存</summary>'+hint(digest.errors.join('、'))+'</details>':'')+
    (items.length?'<div class="paper">'+visibleStories.map((s,i)=>'<section>'+row(bar(pill(s.type==='discussion'?'社区讨论':s.type==='official'?'官方动态':s.type),esc(s.source)+' · '+time(s.date),related(s)?pill('兴趣匹配'):''),button('save:'+i,saved.some(x=>x.url===s.url)?'取消收藏':'收藏'))+
      '<h3>'+headline(s)+'</h3><p>'+translated(s.summary)+'</p>'+bar(...s.references.filter(x=>x.url!==s.url).map(x=>link(x.url,x.name)))+'</section>').join('')+'</div>':
      hint(busy.news?'正在汇集各栏目…':feed===8?'还没有收藏文章。':'本期暂无匹配内容，可切换栏目或阅读前一天。'))+
    (items.length>limit?button('more','继续阅读 · 还有 '+(items.length-limit)+' 篇'):'')
}
let auto=false, cache=new Map(pref('zh',[])), translating=false, paused=false
function translated(t){
  if(!auto||!t||!/[a-z]{3}/i.test(t)||/[一-鿿]/.test(t))return esc(t)
  return '<span class="english" title="'+esc(t)+'">'+esc(cache.get(t)||t)+'</span>'
}
const headline=s=>/^https?:\/\//i.test(s.url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(s.url)+'">'+translated(s.title)+' ↗</a>':esc(s.title)
const queue=new Set()
const observer=new IntersectionObserver(entries=>{
  for(const e of entries)if(e.isIntersecting&&!cache.has(e.target.title))queue.add(e.target)
  pump()
})
async function pump(){
  if(translating||!auto||paused)return
  const batch=new Set()
  for(const node of queue){
    queue.delete(node)
    if(node.isConnected&&!cache.has(node.title))batch.add(node.title)
    if(batch.size===3)break
  }
  if(!batch.size)return
  translating=true
  try{
    const keys=[...batch]
    const texts=keys.map(t=>{
      let part=t
      while(new TextEncoder().encode(part).length>500)part=part.slice(0,-10)
      return part
    })
    const values=await api('translate',{texts})
    if(!auto)return
    keys.forEach((key,i)=>cache.set(key,values[i]+(texts[i]===key?'':'…')))
    document.querySelectorAll('.english').forEach(n=>{if(cache.has(n.title))n.textContent=cache.get(n.title)})
    save('zh',[...cache].slice(-600))
  }catch(e){paused=true;notify('翻译暂停，已保留原文 · '+e.message);render()}
  finally{translating=false;setTimeout(pump,400)}
}
let issues=[], selected='', ignored=pref('ignored',[]), useAI=pref('useAI',false)
let briefReady=false, lastChecked='', shownPicks=[]
function recommended(){
  const starred=new Set(stars.rows.map(r=>r.url.toLowerCase()))
  return (picks||[]).filter(p=>!starred.has(p.url.toLowerCase())&&!ignored.includes(p.url))
}
async function generate(force=false){
  if(busy.brief||!briefReady)return
  busy.brief=true
  errors.brief=''
  render()
  try{
    issues=await api('generate',{topics,muted,force,ai:useAI&&config.aiReady})
    selected=''
    if(force)notify(issues[0]?.date===dateKey(Date.now())?'已更新今日简报':'近 48 小时没有匹配内容')
  }catch(e){errors.brief=e.message}
  finally{busy.brief=false;render()}
}
function article(s,i){
  const refs=s.references.filter(x=>x.url!==s.url)
  return '<article>'+bar('<b>'+String(i+1).padStart(2,'0')+'</b>',esc(s.source)+' · '+time(s.date),pill(s.reason))+
    '<h3>'+headline(s)+'</h3><p>'+(s.abstract?esc(s.abstract):s.reason.endsWith('条评论')&&s.summary?.endsWith('条社区评论')?'':translated(s.summary))+'</p>'+
    bar(s.abstract?pill('AI 摘要'):'',...refs.slice(0,4).map(x=>link(x.url,x.name)))+'</article>'
}
function briefing(){
  const now=dateKey(Date.now())
  const issue=issues.find(x=>x.date===(selected||now))
  const history=issues.filter(x=>x.date!==now)
  const head='<div class="mast issue">'+row('<div class="dayline">DAYMARK　/　'+esc(selected||now)+'</div>',
    bar(button('history','历史简报 · '+history.length),selected?button('current','返回今天'):button('regenerate',busy.brief?'正在整理…':'重新生成')))+
    (issue?row('<strong>'+(issue.done?'已读完本期':'今日简报')+'</strong>',issue.items.length+' 篇 · 约 '+Math.max(1,Math.ceil(issue.items.reduce((n,s)=>n+(s.abstract||s.summary||'').length+s.title.length,0)/400))+' 分钟')+
    hint((issue.ai?'AI 辅助精选':'本地精选')+' · 生成于 '+time(issue.time)+' · 来源更新于 '+time(issue.sourceTime)):hint(busy.news||busy.brief||!briefReady?'正在整理公开资讯…':'近 48 小时暂无符合订阅条件的内容。可回看往期或调整订阅。'))+'</div>'
  const latest=unread().slice(0,3)
  const action=checks.filter(x=>x.diff).length, failures=sum(s=>s.usage.failures)
  const notice=!selected&&(action||failures)?bar(action?button('filter3',action+' 项技能待更新','active'):'',failures?button('page2',failures+' 次调用失败 · 近 '+days+' 天','active'):''):''
  const project=recommended()[0]
  const side=selected?'':'<aside>'+box('收藏动态',latest.map(p=>hint(p.name)+link(p.latest?.url,p.latest?.tag)).join('')+
    (latest.length?'':hint(stars.account?'暂无未读版本':'连接 GitHub 后跟踪新版本'))+button('inbox','查看全部','text'))+
    box('今日发现',project?link(project.url,project.name)+hint(project.reason)+'<p>'+translated(project.description)+'</p>'+button('dismissPick','不感兴趣'):
    hint(errors.picks||errors.hot|| (busy.picks||busy.hot?'正在加载项目…':'选择主题，发现相关项目'))+button('findProjects','选择主题','text'))+
    box('我的技能',hint(rows.filter(r=>!r.disabled).length+' 项可用 · '+rows.filter(low).length+' 项低频')+button('page0','查看概览','text'))+'</aside>'
  return head+notice+state('brief')+(selected?'':hint(errors.news|| (digest.errors?.length?'部分资讯源暂不可用，可在资讯页查看详情。':'')))+
    (issue?.failed?hint('AI 不可用，已保留本地精选。手动重新生成可重试。'):'')+
    '<div class="'+(selected?'':'columns')+'"><div>'+
    (issue?'<section><h3>今日头条</h3>'+issue.items.slice(0,3).map(article).join('')+'</section>'+
      (issue.items.length>3?box('延伸阅读',issue.items.slice(3).map((s,i)=>article(s,i+3)).join('')):'')+
      bar(button('finish',issue.done?'标为未读':'完成阅读','primary'),button('page4','探索更多资讯')):
      bar(button('page4','打开资讯'),button('subscriptions','调整订阅')) )+'</div>'+side+'</div>'
}
function settings(){
  return '<div class="grid">'+box('简报与翻译',hint('每日本地首次加载时自动整理，优先显示缓存。手动重新生成会替换本期。')+
      bar(button('ai',useAI?'AI 摘要 · 开':'AI 摘要 · 关',useAI?'active':''),button('translate',auto?'自动翻译 · 开':'自动翻译 · 关'))+
      hint(config.aiReady?'已配置 DeepSeek · 请求可能产生费用。':'AI 摘要和技能分类需要在启动 DSH 前设置 DSH_SKILL_DASHBOARD_NEWS_API_KEY。未配置时可使用本地精选和 MyMemory 翻译。'))+
    box('兴趣与推荐',hint('资讯兴趣 · '+(topics||'未指定'))+hint('GitHub 主题 · '+(config.themes||'默认'))+
      bar(button('subscriptions','资讯订阅'),button('findProjects','GitHub 主题'),button('resetIgnored','恢复隐藏项目 · '+ignored.length)))+
    box('本地存储',hint('本机 DSH 保存近 30 天的简报和阅读状态。浏览器单独保存译文和阅读偏好。')+
      bar(button('clearCache','清理译文'),button('clearHistory','清空简报历史','danger')))+
    box('关于 Daymark',hint('插件 v'+(config.plugin||'…')+' · 宿主 '+(config.host||'版本未识别'))+hint('兼容范围 '+(config.supported||'读取中'))+
      link('https://github.com/2602091143/daymark','GitHub 项目'))+'</div>'
}
function hideProject(project){
  if(!project)return
  ignored=[...new Set([...ignored,project.url])]
  save('ignored',ignored)
  render()
}

function setDialogMessage(msg){modal.querySelector('[role=alert]').textContent=msg}
const names=['概览','技能','分析','GitHub','资讯','简报','设置']
function render(){
  const remember=$('#remember')?.checked
  const draft=$('#themes')?.value
  const focus=document.activeElement?.id
  const pos=document.activeElement?.selectionStart
  $('nav').innerHTML=bar(...[5,0,1,2,3,4,6].map(i=>button('page'+i,names[i],i===page?'active':'flat')))
  view.innerHTML=(page>=5?'':row('<h2>'+names[page]+'</h2>',page<3?bar(tabs('days',['7 天','30 天'],days===7?0:1),button('reload','刷新')):bar(paused&&auto?button('retry','重试翻译'):'',button('translate',auto?'自动翻译 · 开':'自动翻译 · 关',auto?'active':''))))+
    (page<3?bar(button('scope',cwd?'指定目录':data?.cwd?'最近工作区':'默认范围','text'),esc(data?.cwd)) + state('inventory'):'')+
    (data||page>=3?[overview,skills,analysis,github,news,briefing,settings][page]():'')
  observer.disconnect()
  queue.clear()
  if(auto)view.querySelectorAll('.english').forEach(n=>observer.observe(n))
  if(remember && $('#remember'))$('#remember').checked=true
  if(draft!=null && $('#themes'))$('#themes').value=draft
  if(['query','themes'].includes(focus)&&$('#'+focus)){
    $('#'+focus).focus()
    $('#'+focus).setSelectionRange(pos,pos)
  }
}
async function load(k,force=false){
  if(busy[k]) {if(k==='inventory')pendingReload=true;return}
  busy[k]=true
  errors[k]=''
  render()
  try{
    if(k==='inventory'){
      data=await api(k,{days,cwd,auto:true})
      rows=data.rows
    } else if(k==='news') digest=await api(k,{force})
    else if(k==='stars') stars=await api(k,{force})
    else if(k==='hot'){
      const res=await api('hot-feed')
      hot=res.rows
      if(res.unavailable)errors.hot=res.time?'热榜刷新失败，缓存于 '+time(res.time):'热榜暂时不可用，请稍后重试'
    }
    else if(k==='picks'){
      const res=await api('discover',{themes:config.themes})
      config.themes=res.themes
      picks=res.rows
      if(res.stale)errors.picks='GitHub 暂不可用，显示上次的推荐'
    } else if(k==='check'){
      checks=await api('updates',{force})
      checked=Date.now()
      if(force)notify('检查完成，更新或异常 '+checks.length+' 项')
    }
  }catch(e){errors[k]=e.message}
  finally{busy[k]=false;render();if(k==='inventory'&&pendingReload){pendingReload=false;load(k)}}
}
let pendingReload=false
let preview
async function run(a){
  const [op,id]=a.split(':')
  const r=rows.find(x=>x.id===id)
  const name=r?.name
  const value=k=>$('#'+k).value.trim()
  if(a==='regenerate'){
    if(busy.brief||busy.news||!briefReady)return notify('请等待当前刷新完成')
    await load('news',true)
    if(!newsRows().some(s=>Date.now()-Date.parse(s.date)<=172800000))return notify('近 48 小时暂无匹配内容，保留原简报')
    return generate(true)
  }
  if(a==='history')return dialog('历史简报',hint('保留近 30 天已生成的文章和阅读状态。')+issues.map(x=>row(button('issue:'+x.date,x.date,'text'),x.items.length+' 篇 · '+(x.done?'已读':'未读'))).join(''))
  if(op==='issue'){selected=id===dateKey(Date.now())?'':id;modal.close();window.scrollTo(0,0)}
  if(a==='current')selected=''
  if(a==='finish'){
    issues=await api('mark',{date:selected||dateKey(Date.now())})
    window.scrollTo(0,0)
  }
  if(a==='clearHistory')return dialog('清空全部简报？',hint('将删除本机 DSH 内的简报及阅读状态。收藏和技能不受影响。')+button('clearAll','确认清空','danger'))
  if(a==='clearAll'){issues=await api('clear-briefs');selected='';modal.close()}
  if(a==='clearCache'){cache.clear();save('zh',[]);notify('已清理译文缓存')}
  if(a==='findProjects'){page=3;gh=3;if(!picks)return load('picks')}
  if(a==='resetIgnored'){ignored=[];save('ignored',[])}
  if(a==='dismissPick')return hideProject(recommended()[0])
  if(op==='ignore')return hideProject(shownPicks[+id])
  if(a==='ai'&&!useAI){
    if(!config.aiReady)return notify('请先配置 DeepSeek API Key')
    return dialog('启用 DeepSeek 简报？',hint('每天首次生成时会发送最多 8 篇公开文章的标题与摘录，文章组合可能反映兴趣。不会发送工作目录、技能、对话或 GitHub 收藏。调用可能产生费用。')+button('aiOn','同意并开启','primary'))
  }
  if(a==='aiOn'||a==='ai'){
    useAI=a==='aiOn';save('useAI',useAI);modal.close()
    notify('下次生成简报时生效')
  }
  if(op==='suggest'||op==='acceptSuggest'){
    if(!config.aiReady)return setDialogMessage('需要先设置 DSH_SKILL_DASHBOARD_NEWS_API_KEY 并重启 DSH')
    if(op==='suggest'){
      const target=modal.querySelector('[role=alert]')
      target.innerHTML=hint('将以下名称和描述发送至 DeepSeek 生成建议，可能产生费用。仅填写空白项，保存后才生效。')+hint(name)+hint(String(r.description||'').slice(0,600))+button('acceptSuggest:'+id,'确认发送','primary')
      return
    }
    const target=$('#role')
    const result=await api('suggest',{id,cwd:data.cwd,confirm:true})
    if(!target.isConnected||!modal.open)return
    for(const k of ['role','when','tags'])if(!$('#'+k).value.trim())$('#'+k).value=result[k]
    setDialogMessage('已填入空白项，请核对后保存。已有内容不会被覆盖。')
    return
  }

  if(/^page/.test(a)){page=+a.at(-1);if(page===5)selected='';window.scrollTo(0,0)}
  if(/^gh/.test(a)){
    gh=+a.at(-1)
    if(gh===2&&(!hot||errors.hot))return load('hot')
    if(gh===3&&(!picks||errors.picks))return load('picks')
    if(gh<2)return load('stars')
  }
  if(/^feed/.test(a)){feed=+a.at(-1);limit=12}
  if(a==='older'||a==='newer'||a==='today'){
    if(day===6&&a==='older')return notify('已到最早一期')
    day=a==='today'?0:day+(a==='older'?1:-1)
    limit=12
    if(feed===8)feed=0
  }
  if(a==='more')limit+=12
  if(a==='translate'&&!config.translator)return notify('正在读取翻译服务配置，请稍后重试')
  if(a==='translate'&&!auto)return dialog('自动翻译为简体中文',hint('开启后，可见的英文资讯标题、摘要和公开 GitHub 项目简介将发送到 '+(config.translator||'MyMemory')+'。私有仓库、技能数据和登录凭据不会发送。译文缓存在本机，悬停查看原文。')+hint(config.translator==='DeepSeek'?'使用配置的 API Key，可能产生费用。':'公共翻译服务可能保存输入并有使用额度限制。')+button('enable','确认开启','primary'))
  if(['enable','translate','retry'].includes(a)){
    auto=a!=='translate';paused=false;save('translator',auto?config.translator:'');modal.close()
  }
  if(/^filter/.test(a)){filter=+a.at(-1);if(page!==1)query='';page=1}
  if(/^days/.test(a)&&!busy.inventory){days=a==='days0'?7:30;save('days',days);return load('inventory')}
  if(a==='reload'){if(page===0){load('stars',true);load('news',true);load('check',true)}return load('inventory')}
  if(a==='filter3'&&!checked)return load('check')
  if(a==='check')return load('check',true)
  if(a==='unread'){page=3;gh=1}
  if(a==='inbox'){page=3;gh=1}
  if(a==='scope')return dialog('工作区',hint('留空跟随本次运行最近一次 Agent 工作目录。')+input('cwd','绝对路径',cwd)+button('apply','应用'))
  if(a==='apply'){cwd=value('cwd');save('cwd',cwd);modal.close();return load('inventory')}
  if(a==='close')return modal.close()
  if(op==='copy'){
    try{await navigator.clipboard.writeText(locationOf(r))}
    catch{
      const range=document.createRange()
      range.selectNodeContents($('#skillPath'))
      const sel=window.getSelection()
      sel.removeAllRanges();sel.addRange(range)
      if(!document.execCommand('copy'))throw Error('路径已选中，请按 Ctrl+C 复制')
    }
    modal.querySelector('[role=alert]').textContent='已复制路径'
    return
  }
  if(op==='remove')return dialog('删除 '+name+'？',hint('将整个托管目录移入 Daymark 回收站，技能将从可用清单移除。原始导入目录和历史统计会保留。')+hint(locationOf(r))+bar(button('close','取消'),button('delete:'+id,'移入回收站','danger')))
  if(a==='trash'){
    const list=await api('trash')
    return dialog('技能回收站',hint('恢复后保留原来的启停状态。')+(list.map(x=>row(esc(x.name)+pill(x.disabled?'停用':'启用')+hint(time(x.time)),button('restore:'+x.key,'恢复'))).join('')||hint('回收站为空')))
  }
  if(op==='delete'||op==='restore'){
    const result=await api(op==='delete'?'remove':'restore',op==='delete'?{name,id}:{key:id})
    modal.close()
    checks=checks.filter(x=>x.name!==result.name)
    checked=null
    if(op==='restore'){query='';filter=0}
    notify(result.name+(op==='delete'?' 已移入回收站':' 已恢复'))
    return load('inventory')
  }
  if(op==='detail')return showSkill(r)
  if(a==='import')return dialog('导入技能',hint('仅导入信任的来源，技能可能包含脚本。')+box('从 GitHub 选择',remoteFields()+button('scan','扫描仓库','primary'))+box('本地文件夹',input('folder','包含 SKILL.md 的目录')+button('local','导入本地技能')))
  if(a==='scan'){
    scan=await api('scan',remote())
    return dialog(scan.repo,hint('发现 '+scan.paths.length+' 项')+scan.paths.map((p,i)=>'<label><input type="checkbox" value="'+i+'">'+esc(p||'根目录')+'</label>').join('')+(scan.paths.length?button('batch','导入选中项','primary'):''))
  }
  if(a==='batch'){
    const selected=[...modal.querySelectorAll(':checked')]
    if(!selected.length)throw Error('请勾选技能')
    const result=[]
    for(const el of selected){
      const path=scan.paths[el.value]
      try{const x=await api('import-github',{repo:scan.repo,ref:scan.ref,path});result.push('已导入 '+x.name)}
      catch(e){result.push((path||'根目录')+' · '+e.message)}
      el.disabled=true
    }
    dialog('导入结果',result.map(hint).join(''))
    return load('inventory')
  }
  if(op==='source')return dialog('绑定 GitHub',remoteFields()+button('bind:'+id,'核对版本'))
  if(['bind','update'].includes(op)){
    const input=op==='bind'?{name,...remote()}:{name}
    const p=await api(op,input)
    preview={op,input:{...input,confirm:p.sha}}
    return dialog('版本核对',link(p.url,p.sha.slice(0,10))+hint(p.localChanges?'检测到本地修改':p.diff.length?'文件差异':'文件一致')+p.diff.map(x=>hint(x.type+' · '+x.file)).join('')+
      (op==='bind'&&p.diff.length?hint('请绑定内容一致的版本'):op==='update'&&(p.localChanges||!p.diff.length)?'':button('confirm',op==='bind'?'确认绑定':'确认更新','primary')))
  }
  if(['labels','toggle','local','confirm'].includes(op)){
    if(op==='labels')await api(op,{id,cwd:data.cwd,role:value('role'),when:value('when'),tags:value('tags')})
    if(op==='toggle'){await api(op,{name,id});checks=checks.filter(x=>x.name!==name);checked=null}
    if(op==='local')await api('import-local',{folder:value('folder')})
    if(op==='confirm'){await api(preview.op,preview.input);checks=checks.filter(x=>x.name!==preview.input.name)}
    modal.close();notify('已保存');return load('inventory')
  }
  if(a==='sync')return load('stars',true)
  if(a==='logout'){picks=undefined;await api('logout');stars={rows:[]};errors.stars='';gh=0}
  if(op==='read'){await api('read',{id:+id});stars.rows.find(s=>s.id===+id).unread=false}
  if(a==='login'){
    const remember=$('#remember').checked
    let flow=await api('auth-start')
    const code=flow.code
    dialog('GitHub 授权',hint('复制设备码并在 GitHub 中输入，完成后自动同步。')+'<h2 id="code">'+esc(code)+'</h2>'+link(flow.url,'前往 GitHub 授权'))
    const el=$('#code')
    while(flow.delay){
      await delay(flow.delay)
      if(!modal.open||!el.isConnected)return
      flow=await api('auth-poll',{code,remember})
    }
    if(remember&&!flow.remembered)notify('本次仅在当前进程保持登录')
    modal.close();return load('stars')
  }
  if(op==='topic'){$('#themes').value=[value('themes'),id].filter(Boolean).join(', ');return}
  if(a==='recommend'){if(busy.picks)return;config.themes=value('themes');picks=undefined;return load('picks')}
  if(a==='refresh')return load('news',true)
  if(a==='subscriptions')return dialog('资讯订阅',hint('勾选需要的来源。匹配兴趣关键词的内容会优先展示。')+input('topics','关键词，用逗号分隔',topics)+
    [...new Set([...Object.keys(digest.sources||{}),...(digest.errors||[]).filter(x=>x!=='中文摘要')])].map(t=>'<label><input type="checkbox" value="'+esc(t)+'" '+(!muted.includes(t)?'checked':'')+'>'+esc(t)+'</label>').join('')+button('subscribe','保存'))
  if(a==='subscribe'){notify('已保存，重新生成简报后应用新偏好')
    topics=value('topics');save('topics',topics)
    muted=[...modal.querySelectorAll('input[type=checkbox]:not(:checked)')].map(x=>x.value)
    save('muted',muted);modal.close()
  }
  if(op==='save'){
    const x=visibleStories[+id]
    saved=saved.some(s=>s.url===x.url)?saved.filter(s=>s.url!==x.url):[x,...saved]
    save('saved',saved)
  }
  render()
}
let visibleStories=[]
save('opened',dateKey(Date.now()))
document.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-a]')
  if(!b)return
  b.disabled=true
  try{await run(b.dataset.a)}
  catch(e){if(modal.open)modal.querySelector('[role=alert]').textContent=e.message;else notify(e.message)}
  finally{b.disabled=false}
})
document.addEventListener('input',e=>{
  if(e.target.id==='query'){query=e.target.value;$('#list').innerHTML=list()}
  if(e.target.id==='sort'){sort=e.target.selectedIndex;render()}
})
load('inventory').then(()=>{if(rows.some(r=>r.upstream&&!r.disabled)) load('check')})
load('stars')

async function startDay(){
  lastChecked=dateKey(Date.now())
  try{
    const [settings,history]=await Promise.all([api('preferences'),api('briefs')])
    config=settings
    issues=history
    briefReady=true
    auto=pref('translator','')===config.translator
    render()
    if(config.themes)load('picks')
    else load('hot').then(()=>{
      if(!picks&&hot?.length&&!config.themes){
        picks=hot.map(x=>({...x,name:x.title,reason:errors.hot||'GitHub 热门项目'}))
        render()
      }
    })
    digest=await api('news',{cache:true})
    render()
    await load('news')
    if(!issues.some(x=>x.date===lastChecked))await generate()
  }catch(e){errors.brief=e.message;render()}
}
startDay()
setInterval(()=>{
  if(!document.hidden&&lastChecked!==dateKey(Date.now())){selected='';startDay()}
},30000)
