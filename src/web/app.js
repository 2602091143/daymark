import { activity, versions, rankProjects, dailyProject, repositories } from './projects.mjs'
import { associations } from './context.mjs'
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
let data, rows=[], checks=[], checked, stars={rows:[]}, digest={stories:[]}, config={}, scan
let sessionReady=false, starsRequest=0, rememberChoice=sessionStorage.getItem('daymark.skipRemember')==='1'?false:undefined
let saved=pref('saved',[]), topics=pref('topics',''), muted=pref('muted',[]), errors={}, busy={}, timer
function notify(t) {
  clearTimeout(timer)
  status.textContent=t
  timer=setTimeout(()=>status.textContent='',6500)
}
function dialog(t,s) {
  modal.innerHTML=row('<h2>'+esc(t)+'</h2>',button('close','关闭'))+s+'<p role="alert"></p>'
  if(!modal.open)modal.showModal()
}
const usage = r=>r.usage.calls
const rate = r=>r.usage.rate==null?'未观测':Math.round(r.usage.rate*100)+'%'
const low = r=>!r.disabled && r.usage.available>=5 && r.usage.rate<0.2
const change = r=>r.managed && checks.find(c=>c.name===r.name)
const detail = r=>button('detail:'+r.id,r.name,'text')
const source = r=>r.upstream?.repo || (r.managed?'本地导入':r.source)
const group = r=>r.labels.role || [['设计与前端',/design|frontend|css|figma/i],['测试与审查',/test|review|debug/i],['文档写作',/doc|writing|pdf/i],['开发工具',/git|code|build/i]].find(([,re])=>re.test(r.name))?.[0] || '未分类'
const sum = f=>rows.reduce((n,r)=>n+f(r),0)
const unread = ()=>activity(stars.rows)
const related = s=>topics.split(/[,，]/).some(t=>t.trim() && ([s.title,s.summary,s.author,s.section,s.source].join(' ')).toLowerCase().includes(t.trim().toLowerCase()))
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
      row('收藏动态',button('inbox',stars.account?unread().length+' 条未读':githubPrompt(),'text'))+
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
function githubPrompt(){
  if(!sessionReady)return errors.stars?'查看登录状态':'正在恢复登录…'
  if(stars.notice)return '查看登录提示'
  return '连接 GitHub'
}
let inboxTab=0,discoverTab=0,ghLimit=15,repoView=null
const defaultFilters=()=>({scope:0,term:'',group:'',topic:'',language:'',order:''})
let lib=defaultFilters()
const openedNotes=new Set()
const lists={hot:[],week:[],rising:[],picks:[]}, listTimes={}, discoveryKeys=['picks','hot','week','rising']
const total=n=>Number.isFinite(n)?n.toLocaleString('zh-CN'):'—'
const noteKey=(r,v)=>r.id+':'+v.id
const fieldAction=(r,op)=>'repo-'+op+':'+r.id
function recommended(){
  return rankProjects({sources:[lists.hot,lists.week,lists.rising,lists.picks],stars:stars.rows,skills:rows,ignored,
    topics:[config.themes,topics].filter(Boolean).join(',')})
}
function daily(){
  const match=dailyProject(recommended(),dateKey(Date.now()))
  if(match)return match
  const trending=lists.hot.find(x=>!ignored.includes(x.url)&&!stars.rows.some(s=>s.url===x.url))
  return trending?{...trending,reason:'今日热榜精选'}:null
}
function discoverLoad(force=false){
  const key=discoveryKeys[discoverTab]
  const loadKeys=key==='picks'?['hot','rising',...(config.themes?['picks']:[])]:[key]
  for(const k of loadKeys)if(force||!listTimes[k]||Date.now()-listTimes[k]>=3600000||errors[k])load(k,force)
}
function githubStatus(){
  if(!sessionReady)return errors.stars?'':hint('正在恢复 GitHub 登录…')
  if(stars.account){
    const label=stars.remembered?'已在此 Windows 账户记住登录':'仅本次登录'
    const last=stars.time?'上次同步于 '+time(stars.time):'首次同步建立版本基线，历史版本可在「近 7 天」查看。'
    return bar(hint(stars.account.login+' · '+label+' · '+last),
      busy.stars||errors.stars?'':button('sync','同步','text'),button('logout','退出登录','text'))+
      (stars.errors?bar('<span class="warning">'+stars.errors+' 个仓库版本检查失败，已保留可用缓存。'+(stars.retryAt>Date.now()?esc(time(stars.retryAt))+' 后可重试。':'')+'</span>',button('failedRepos','查看失败项','text')):'')
  }
  const remember=rememberChoice??stars.rememberDefault
  const option=stars.canRemember?'<label><input id="remember" type="checkbox"'+(remember?' checked':'')+'> 在此 Windows 账户记住登录</label>':''
  return box('连接 GitHub',hint(stars.notice||(stars.clientIdConfigured?'使用设备码授权后查看收藏和新版本。':'需要先配置 GitHub OAuth Client ID。'))+
    (stars.clientIdConfigured?option+button('login',stars.notice?'重新登录 GitHub':'登录 GitHub','primary'):'')+
    bar(hint('浏览开源项目无需登录。'),button('findProjects','为你推荐','text')))
}

function versionStory({repo:r,latest:v}){
  const key=noteKey(r,v),opened=openedNotes.has(key)
  const info=(v.tags||[]).map(t=>'<small class="'+(/安全|兼容/.test(t)?'warning':'')+'">'+esc(t)+'</small>').join('')
  const body=v.body||''
  const text=v.summary&&!r.private&&pref('releaseTranslation',false)?translated(v.summary):esc(v.summary)
  const previous=v.from&&v.from!==v.tag?v.from+' → ':''
  const compare=previous?link('https://github.com/'+r.name+'/compare/'+encodeURIComponent(v.from)+'...'+encodeURIComponent(v.tag),'比较差异'):''
  const skills=rows.filter(s=>!s.disabled&&s.upstream?.repo?.toLowerCase()===r.name.toLowerCase())
  return '<article class="version">'+row(bar((v.unread?'<i class="newDot" aria-label="未读"></i>':'')+link(r.url,r.name),
      r.watch==='pin'?pill('重点'):'',r.private?pill('私有'):'',v.pre?pill('预发布'):''),
      esc(shortTime(v.date)))+
    '<h3>'+link(v.url,previous+v.tag)+info+'</h3>'+
    (text?'<p>'+text+'</p>':hint('没有可摘录的版本说明，可打开版本页查看。'))+
    (r.unavailable?hint('本次检查失败，正在显示缓存。'):'')+
    (opened?'<div class="rawNotes">'+esc(body)+(v.truncated?hint('说明过长，点击版本号查看完整内容。'):'')+'</div>':'')+
    (skills.length?bar('关联技能',...skills.map(s=>detail(s))):'')+
    row(bar(body?button('note:'+key,opened?'收起原文':'展开原文','text'):'',compare,
      button('later:'+key,v.saved?'移出稍后读':'稍后读','text')),
      button('versionRead:'+key,v.unread?'标为已读':'标为未读'))+'</article>'
}
function moreRepos(n){return n>ghLimit?button('moreRepos','继续查看 · 剩余 '+(n-ghLimit)+' 项'):''}
function inbox(){
  const focus=stars.rows.find(r=>r.id===repoView)
  const list=focus?versions(focus).map(latest=>({repo:focus,latest})):activity(stars.rows,inboxTab)
  const count=unread().length, savedCount=activity(stars.rows,2).length
  const pinned=stars.rows.filter(r=>r.watch==='pin')
  const msg=['暂无未读版本','重点关注的项目暂无版本','还没有稍后读的版本','近 7 天没有可显示的版本'][inboxTab]
  const preOnly=stars.rows.filter(r=>!r.latest&&versions(r).some(v=>v.pre))
  const empty=busy.stars?'正在检查收藏…':!stars.time?'尚未完成首次同步':errors.stars||stars.errors?'部分检查未完成，缓存中'+msg:msg
  const project=daily()
  const side='<aside>'+box('重点关注',pinned.slice(0,6).map(r=>row(link(r.url,r.name),r.latest?link(r.latest.url,r.latest.tag):'暂无版本')).join('')+
    (pinned.length?'':hint('在收藏中标记常用项目，随时回看它们的更新。'))+button('managePins','管理关注','text'))+
    box('今天值得一试',(project?link(project.url,project.name)+hint(project.reason)+'<p>'+translated(project.description)+'</p>':hint('从感兴趣的主题开始探索。'))+
    button('findProjects','为你推荐','text'))+'</aside>'
  return '<div class="ghgrid"><section>'+(focus?
    row('<b>'+esc(focus.name)+' · 版本记录</b>',button('gh1','返回收藏','text')):
    tabs('inboxTab',['未读 '+count,'重点关注','稍后读 '+savedCount,'近 7 天'],inboxTab))+
    (!focus&&preOnly.length?bar(hint(preOnly.length+' 个仓库仅检测到预发布版，默认不提醒。'),button('preRepos','选择仓库','text')):'')+
    (list.length?list.slice(0,ghLimit).map(versionStory).join('')+moreRepos(list.length):
      '<div class="ghEmpty">'+hint(empty)+(inboxTab!==3?button('inboxTab3','回看近 7 天','text'):'')+'</div>')+'</section>'+side+'</div>'
}
function selectRepo(field,title,values){
  return '<select id="repo-'+field+'" aria-label="'+esc(title)+'"><option value="">'+esc(title)+'</option>'+
    values.map(([value,name])=>'<option value="'+esc(value)+'" '+(lib[field]===value?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select>'
}
function library(){
  const list=repositories(stars.rows,lib)
  const choices=key=>[...new Set(stars.rows.flatMap(r=>r[key]||[]))].sort().map(v=>[v,v])
  return '<section>'+tabs('scopeRepo',['全部 '+stars.rows.length,'重点关注','已静默','检查失败','仅预发布'],lib.scope)+
    '<div class="filtersGH">'+input('repoSearch','搜索名称、简介或主题',lib.term)+
    selectRepo('group','全部分组',choices('group'))+selectRepo('language','全部语言',choices('language'))+
    selectRepo('topic','全部主题',choices('topics'))+
    selectRepo('order','收藏顺序',[['release','最新发布'],['activity','最近推送'],['stars','Star 数'],['name','仓库名称']])+
    button('clearRepoSearch','清除筛选','text')+'</div>'+
    hint('匹配 '+list.length+' 项 · 分组和关注状态仅保存在本机。静默后不再计入未读提醒。')+
    list.slice(0,ghLimit).map(r=>'<article class="repository">'+
      row(bar(link(r.url,r.name),r.private?pill('私有'):'',r.archived?pill('已归档'):'',r.group?pill(r.group):'',
        r.watch==='pin'?pill('重点关注'):r.watch==='mute'?pill('静默'):''),
        bar(r.language?esc(r.language):'','★ '+total(r.stars)))+
      (r.description?'<p>'+(r.private?esc(r.description):translated(r.description))+'</p>':'')+
      hint([r.pushed?'最近推送 '+shortTime(r.pushed):'',...(r.topics||[]).slice(0,4)].filter(Boolean).join(' · '))+
      bar(r.latest?link(r.latest.url,r.latest.tag):versions(r).length?'仅预发布':'未检测到版本',
        versions(r).length?button('repoView:'+r.id,'版本记录','text'):'',
        r.unavailable?'<span class="warning">版本检查失败</span>':'',
        button(fieldAction(r,'pin'),r.watch==='pin'?'取消重点':'重点关注','text'),
        button(fieldAction(r,'mute'),r.watch==='mute'?'取消静默':'静默','text'),
        button(fieldAction(r,'group'),r.group?'修改分组':'分组','text'),
        button(fieldAction(r,'pre'),r.includePre?'预发布 · 开':'预发布 · 关','text'))+'</article>').join('')+
    (!list.length?hint(stars.rows.length?'没有符合筛选条件的仓库。':'尚无可显示的收藏。'):'')+moreRepos(list.length)+'</section>'
}
function discoverProjects(){
  const k=discoveryKeys[discoverTab]
  const all=k==='picks'?recommended():lists[k].filter(p=>!ignored.includes(p.url))
  const names=new Set(stars.rows.map(r=>r.url.toLowerCase()))
  const featured=daily()
  const items=(k==='picks'&&featured&&all.some(r=>r.url===featured.url))?[featured,...all.filter(r=>r.url!==featured.url)]:all
  shownPicks=items
  const themes=k!=='picks'?'':'<div class="themesGH">'+bar(input('themes','GitHub 主题，如 ai-agents, rust',config.themes),button('recommend','保存并推荐','primary'))+
    hint('最多 5 个主题，用逗号分隔。保存的主题会用于 GitHub 搜索，收藏与技能标签仅在本机匹配。')+
    bar(...[...new Set(rows.filter(r=>!r.disabled).flatMap(r=>r.labels.tags||[]))].filter(t=>/^[a-z0-9-]{1,35}$/.test(t)).slice(0,8).map(t=>button('topic:'+t,t)))+'</div>'
  const pending=k==='picks'?['hot','rising','picks'].some(key=>busy[key]):busy[k]
  const hints=['根据兴趣、公开收藏和技能匹配，已排除收藏与隐藏项目。','GitHub 日榜 · 今日新增 Star','GitHub 周榜 · 本周新增 Star','近 30 天创建、超过 10 个 Star 的公开项目，按总 Star 数排序。']
  const problem=errors[k]||(k==='picks'?(errors.rising||errors.hot):'')
  return '<section>'+tabs('discoverTab',['为你推荐','今日热门','本周黑马','潜力新星'],discoverTab)+themes+
    row(hint(hints[discoverTab]+(k!=='picks'&&listTimes[k]?' · '+time(listTimes[k]):'')),bar(
      ignored.length?button('resetIgnored','恢复隐藏 · '+ignored.length,'text'):'',
      pending?'正在同步…':button('refreshProjects',problem?'重试':'刷新')))+
    hint(problem||'')+(k==='picks'&&items.length&&!items.some(p=>p.score)?hint('暂未匹配到个人兴趣，先展示近期新项目。'):'')+
    items.slice(0,ghLimit).map((p,i)=>'<article class="repository">'+
    row(bar(link(p.url,p.name||p.title),p.language?pill(p.language):'',names.has(p.url.toLowerCase())?pill('已收藏'):'',
      k==='picks'&&p.url===featured?.url?pill('今日推荐'):''),
      bar(p.stars!=null?'★ '+total(p.stars):'',p.gain!=null?'<b>'+(p.period==='week'?'本周':'今日')+' +'+total(p.gain)+'</b>':''))+
    '<p>'+translated(p.description)+'</p>'+
    row(hint(k==='picks'?p.reason:p.backup?'备用热榜 · 缺少增长数据':p.created?'创建于 '+shortTime(p.created):''),button('ignore:'+i,'不感兴趣','text'))+'</article>').join('')+
    (!items.length&&!pending&&!problem?hint('暂时没有匹配项目。可以更换主题或浏览热榜。'):'')+moreRepos(items.length)+'</section>'
}
function github(){
  const titles=['收藏动态','我的收藏','发现项目']
  const count=unread(),n=count.filter(x=>x.repo.watch==='pin').length
  return '<div class="github"><div class="issue">'+row('<h2 class="dayline">GitHub</h2>',tabs('gh',titles,gh))+
    row('<strong>'+titles[gh]+'</strong>',bar(paused&&auto?button('retry','重试翻译','text'):'',
      button('translate',auto?'自动翻译 · 开':'自动翻译 · 关','text')))+
    (auto&&!pref('releaseTranslation',false)?button('translateNotes','启用版本摘录翻译','text'):'')+
    (gh===0&&stars.account&&count.length?hint('共 '+count.length+' 条未读版本，其中 '+n+' 条来自重点关注。'):'')+'</div>'+
    (gh===2?discoverProjects():githubStatus()+(busy.stars&&sessionReady?hint('正在同步收藏…'):'')+
    (errors.stars?bar(hint(errors.stars),button('sync','重试')):'')+(stars.account?(gh===0?inbox():library()):''))+'</div>'
}
const sections=['头版','官方发布','行业人物','开源前沿','社区热议','深度阅读','中文精选','综合资讯','收藏']
const subjects=['全部主题','AI 与研究','开发与开源','产品与生活','科技商业','网络安全','科学探索','社区讨论']
const aiTopic=s=>s.type==='AI 与研究'||/\b(AI|GPT|LLMs?|agents?|Claude|Codex|MCP|Anthropic|Gemini|vLLM|OpenAI|DeepSeek)\b|大模型|智能体|多模态|推理框架|人工智能|机器学习/i.test(s.title)
let day=-1, limit=12, subject=0
function dateKey(value){
  const d=new Date(value)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
function edition(){
  const d=new Date()
  d.setDate(d.getDate()-Math.max(day,0))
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
const shortTime=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const byline=s=>[s.author,s.kind==='x'?'X':s.source].filter(Boolean).join(' · ')
function storyLinks(s) {
  const refs=s.references.filter(x=>x.url!==s.url)
  const links=refs.slice(0,5).map(x=>link(x.url,x.url.includes('news.ycombinator.com/item?')?'社区讨论'+(s.comments?' · '+s.comments+' 条':''):x.name))
  if(s.via)links.push(link('https://github.com/zarazhangrui/follow-builders','经 '+s.via))
  return links.length?bar(...links):''
}
function discussion(s,expanded=false){
  if(!s.notes?.length)return ''
  return '<div class="discussion"><b>讨论摘录</b>'+s.notes.slice(0,expanded?2:1).map(n=>
    '<p>'+link(n.url,n.author)+'　'+translated(n.text)+'</p>').join('')+'</div>'
}
function connections(s){
  const match=associations(s,stars.account?stars.rows:[],rows)
  if(!match.repos.length&&!match.skills.length)return ''
  return '<div class="connections">'+bar('与我有关',
    ...match.repos.map(repo=>link(repo.url,repo.name+(repo.unread&&repo.watch!=='mute'?' · 新版本':''))),
    ...match.skills.map(skill=>button('detail:'+skill.id,skill.name+(change(skill)?.diff?' · 有更新':''),'text')) )+'</div>'
}
const sourceState=s=>s.disabled?'已停用':s.error|| (s.delayed?'上游更新较慢':!s.lastOK?'等待获取':s.recent?'近 48 小时 '+s.recent+' 条':'已连接 · 近 48 小时无新稿')
function sourcesDialog(edit){
  const all=digest.status||[]
  if(!all.length)return notify('正在读取来源列表，请稍后重试')
  const enabled=all.filter(s=>!s.disabled)
  const failures=enabled.filter(s=>s.error)
  const retryable=failures.filter(s=>!(s.retryAt>Date.now()))
  const connected=enabled.filter(s=>!s.error&&s.lastOK).length
  const summary=connected+' / '+enabled.length+' 个来源已连接'+(digest.network?' · '+digest.network:'')
  const groups=sections.slice(1,-1).map(section=>{
    const controls=all.filter(s=>s.section===section).map(s=>{
      const enabled=!muted.includes(s.name)
      const title=esc(s.name)+(s.via?' · '+esc(s.via):'')
      const state='<span class="'+(enabled&&(s.error||s.delayed)?'warning':'')+'">'+esc(sourceState(s))+'</span>'
      if(edit)return '<label><input type="checkbox" value="'+esc(s.name)+'" '+(enabled?'checked':'')+'> '+title+'</label>'
      const details=s.lastOK?['上次成功 '+time(s.lastOK)]:[]
      if(s.generatedAt)details.push('上游生成 '+time(s.generatedAt))
      if(s.latest)details.push((s.error?'缓存稿件 ':'最新稿件 ')+time(s.latest))
      if(enabled && s.retryAt>Date.now())details.push(time(s.retryAt)+' 后可重试')
      return '<div class="sourceRow">'+row(title,state)+(details.length?hint(details.join(' · ')):'')+'</div>'
    })
    return '<fieldset><legend>'+esc(section)+'</legend>'+controls.join('')+'</fieldset>'
  })
  dialog(edit?'资讯订阅':'来源状态', (edit?
    hint('按作者、栏目或关键词优先选稿。停用来源后，本窗口刷新时会跳过该来源。')+
    input('topics','关键词，用逗号分隔',topics)+bar(button('allSources','全选'),button('noSources','清空选择')):
    '<div data-health>'+row('<b>'+esc(summary)+'</b>',busy.news?'正在同步…':retryable.length?
      button('retryFailed','只重试失败来源（'+retryable.length+'）'):failures.length?'等待限流解除':'')+
    hint(errors.news||'上游时间来自 Follow Builders。请求失败时保留七天内的缓存。')+'</div>')+
    '<div class="sourceGrid">'+groups.join('')+'</div>'+
    (edit?button('subscribe','保存订阅','primary'):button('subscriptions','订阅设置')))
}
function news(){
  const all=newsRows()
  const weekly=day<0 && sections[feed]==='深度阅读'
  const today=all.filter(s=>day<0?(Date.now()-Date.parse(s.date)<=(weekly?168:48)*3600000):dateKey(s.date)===edition())
  const ordered=balanced(today.filter(s=>!subject||(subject===1?aiTopic(s):s.type===subjects[subject])),'source')
  const lead=new Set(issues.find(x=>x.date===dateKey(Date.now()))?.items.map(s=>s.url)||[])
  const front=balanced(ordered,'section').sort((a,b)=>Number(related(b))-Number(related(a))||Number(lead.has(b.url))-Number(lead.has(a.url)))
  const items=feed===8?saved:feed===0?front:ordered.filter(x=>x.section===sections[feed])
  visibleStories=items.slice(0,limit)
  const count=new Set(items.map(s=>s.source)).size
  const focus='<select id="subject" aria-label="按主题筛选">'+subjects.map((s,i)=>'<option '+(subject===i?'selected':'')+'>'+s+'</option>').join('')+'</select>'
  const failures=digest.errors?.length||0
  return '<section class="mast">'+row('<b>DAYMARK　/　拾光日报</b>',bar(button('previous48',feed===5?'近 7 天':'近 48 小时',day<0?'active':''),day===6?'':button('older',day<0?'按日查看':'前一天'),button('today',day<0?'今天':edition()),day>0?button('newer','后一天'):''))+
    row('<strong>'+items.length+' 篇 · '+count+' 个来源</strong>',bar(button('subscriptions','订阅设置'),button('health','来源状态'+(failures?' · '+failures+' 异常':'')),button('refresh',busy.news?'刷新中…':'刷新')))+
    hint('按原文发布时间收录 · 最近检查 '+time(digest.checkedAt)+(failures?' · 部分来源使用缓存':''))+'</section>'+
    row(tabs('feed',sections,feed),feed===8?'':focus)+state('news')+
    (items.length?'<div class="paper">'+visibleStories.map((s,i)=>'<section>'+row(bar(pill(s.section||s.type),esc(byline(s))+' · '+shortTime(s.date),related(s)?pill('兴趣匹配'):''),button('save:'+i,saved.some(x=>x.url===s.url)?'取消收藏':'收藏'))+
      '<h3>'+headline(s)+'</h3><p>'+translated(s.summary)+'</p>'+storyLinks(s)+discussion(s)+connections(s)+'</section>').join('')+'</div>':
      hint(busy.news?'正在汇集各栏目…':feed===8?'还没有收藏文章。':'当前日期和筛选条件下暂无内容。可切换主题或查看前一天。'))+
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
async function generate(force=false){
  if(busy.brief||!briefReady)return
  busy.brief=true
  errors.brief=''
  render()
  try{
    issues=await api('generate',{topics,muted,force,ai:useAI&&config.aiReady})
    digest.additions=[]
    selected=''
    if(force)notify(issues[0]?.date===dateKey(Date.now())?'已更新今日简报':'近 48 小时没有匹配内容')
  }catch(e){errors.brief=e.message}
  finally{busy.brief=false;render()}
}
function article(s,i){
  const excerpt=s.abstract?esc(s.abstract):s.summary?.endsWith('条社区评论')?'':translated(s.summary)
  const reason=s.reason&&(!s.reason.endsWith('条评论')||s.discussion===s.url)?pill(s.reason):''
  return '<article>'+bar('<b>'+String(i+1).padStart(2,'0')+'　'+esc(s.section||s.type)+'</b>',esc(byline(s))+' · '+shortTime(s.date),reason,s.abstract?pill('AI 摘要'):'')+
    '<h3>'+headline(s)+'</h3>'+(excerpt?'<p>'+excerpt+'</p>':'')+storyLinks(s)+discussion(s,i===0)+(selected?'':connections(s))+'</article>'
}
function briefing(){
  const now=dateKey(Date.now())
  const issue=issues.find(x=>x.date===(selected||now))
  const history=issues.filter(x=>x.date!==now)
  const title=selected?'往期晨报':issue?.done?'已读完本期':'今日晨报'
  const head='<div class="issue">'+row('<div class="dayline">DAYMARK　/　'+esc(selected||now)+'</div>',
    bar(button('history','历史简报 · '+history.length),selected?button('current','返回今天'):button('regenerate',busy.brief?'正在整理…':'重新生成')))+
    row('<strong>'+title+'</strong>',issue?issue.items.length+' 篇 · 约 '+Math.max(1,Math.ceil(issue.items.reduce((n,s)=>n+(s.abstract||s.summary||'').length+s.title.length,0)/400))+' 分钟':'')+
    row(hint(issue?(issue.ai?'AI 辅助精选':'本地精选')+' · 生成于 '+time(issue.time):busy.news||busy.brief||!briefReady?'正在整理公开资讯…':'近 48 小时暂无符合订阅条件的内容。可回看往期或调整订阅。'),
      selected?'':bar(paused&&auto?button('retry','重试翻译','text'):'',button('translate',auto?'翻译 · 开':'翻译 · 关','text'),button('subscriptions','订阅设置','text'),button('health',busy.news?'同步中…':('来源状态'+(digest.errors?.length?' · '+digest.errors.length+' 异常':'')),'text')))+'</div>'
  const latest=unread().slice(0,3)
  const action=checks.filter(x=>x.diff).length, failures=sum(s=>s.usage.failures)
  const project=daily()
  const side=selected?'':'<aside>'+box('收藏动态',latest.map(p=>hint(p.name)+link(p.latest.url,p.latest.tag)+(p.latest.summary?'<p>'+(p.repo.private||!pref('releaseTranslation',false)?esc(p.latest.summary):translated(p.latest.summary))+'</p>':'')).join('')+
    (latest.length?'':hint(stars.account?(busy.stars?'正在同步收藏…':stars.time?'暂无未读版本':'尚未同步收藏'):githubPrompt()))+
    (errors.stars?hint(errors.stars):'')+button('inbox','查看全部','text'))+
    box('我的技能',hint(rows.filter(r=>!r.disabled).length+' 项可用 · '+rows.filter(low).length+' 项低频')+
      bar(action?button('filter3',action+' 项待更新','text'):'',failures?button('page2',failures+' 次调用失败','text'):'',button('page0','查看概览','text'))) +
    box('今日发现',project?link(project.url,project.name)+hint(project.reason)+'<p>'+translated(project.description)+'</p>'+button('dismissPick','不感兴趣'):
    hint(errors.picks||errors.hot|| (busy.picks||busy.hot||busy.rising?'正在加载项目…':'选择主题，发现相关项目'))+button('findProjects','选择主题','text'))+'</aside>'
  const extras=!selected&&issue?digest.additions||[]:[]
  const extra=extras.length?box('今日增补',hint('本期生成后新收录的内容，原简报和已读状态已保留。')+extras.map(article).join('')):''
  const waiting=!issue&&busy.news?newsRows().filter(s=>Date.now()-Date.parse(s.date)<=172800000).slice(0,3):[]
  const pending=waiting.length?box('上次获取',waiting.map(s=>row(headline(s),s.source?esc(s.source):'')).join('')):''
  return head+state('brief')+(selected?'':hint(errors.news))+
    (issue?.failed?hint('AI 不可用，已保留本地精选。手动重新生成可重试。'):'')+
    '<div class="'+(selected?'':'columns')+'"><div>'+
    (issue?extra+'<section class="lead"><h3>今日头条</h3>'+issue.items.slice(0,3).map(article).join('')+'</section>'+
      (issue.items.length>3?box('延伸阅读',issue.items.slice(3).map((s,i)=>article(s,i+3)).join('')):'')+
      bar(button('finish',issue.done?'标为未读':'完成阅读','primary'),button('page4','探索更多资讯')):
      pending+bar(button('page4','打开资讯'),button('subscriptions','调整订阅')) )+'</div>'+side+'</div>'
}
function settings(){
  return '<div class="grid">'+box('简报与翻译',hint('每天首次打开时整理晨报。后续收录的重要消息单列在「今日增补」。手动重新生成会替换本期。')+
      bar(button('ai',useAI?'AI 摘要 · 开':'AI 摘要 · 关',useAI?'active':''),button('translate',auto?'自动翻译 · 开':'自动翻译 · 关'))+
      hint(config.aiReady?'已配置 DeepSeek · 请求可能产生费用。':'AI 摘要和技能分类需要在启动 DSH 前设置 DSH_SKILL_DASHBOARD_NEWS_API_KEY。未配置时可使用本地精选和 MyMemory 翻译。'))+
    box('兴趣与推荐',hint('资讯兴趣 · '+(topics||'未指定'))+hint('GitHub 主题 · '+(config.themes||'默认'))+
      bar(button('subscriptions','资讯订阅'),button('findProjects','GitHub 主题'),button('resetIgnored','恢复隐藏项目 · '+ignored.length)))+
    box('资讯来源',hint('获取官方公告、作者博客、GitHub 与社区动态。部分人物、博客与播客线索由 Follow Builders 提供。')+bar(button('health','来源状态'),link('https://github.com/zarazhangrui/follow-builders','Follow Builders')))+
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
  const draft=$('#themes')?.value
  const focus=document.activeElement?.id
  const pos=document.activeElement?.selectionStart
  $('nav').innerHTML=bar(...[5,0,1,2,3,4,6].map(i=>button('page'+i,names[i],i===page?'active':'flat')))
  view.innerHTML=(page>=5||page===3?'':row('<h2>'+names[page]+'</h2>',page<3?bar(tabs('days',['7 天','30 天'],days===7?0:1),button('reload','刷新')):bar(paused&&auto?button('retry','重试翻译'):'',button('translate',auto?'自动翻译 · 开':'自动翻译 · 关',auto?'active':''))))+
    (page<3?bar(button('scope',cwd?'指定目录':data?.cwd?'最近工作区':'默认范围','text'),esc(data?.cwd)) + state('inventory'):'')+
    (data||page>=3?[overview,skills,analysis,github,news,briefing,settings][page]():'')
  observer.disconnect()
  queue.clear()
  if(auto)view.querySelectorAll('.english').forEach(n=>observer.observe(n))
  if(draft!=null && $('#themes'))$('#themes').value=draft
  if(['query','themes','repoSearch'].includes(focus)&&$('#'+focus)){
    $('#'+focus).focus()
    $('#'+focus).setSelectionRange(pos,pos)
  }
}
async function loadStars(force){
  if(busy.stars)return
  const request=++starsRequest
  busy.stars=true
  errors.stars=''
  render()
  try{
    const local=await api('github-session')
    if(request!==starsRequest)return
    stars=local
    sessionReady=true
    if(!local.account||(!force&&!local.needsSync))return
    render()
    const next=await api('stars',{force})
    if(request!==starsRequest)return
    stars=next
    if(next.syncError)errors.stars=next.syncError+(next.time?' 正在显示上次同步的收藏。':'')
  }catch{
    if(request===starsRequest)errors.stars=stars.account?'无法同步收藏，请稍后重试。':'无法读取登录状态，请重试。'
  }finally{
    if(request===starsRequest){busy.stars=false;render()}
  }
}
async function load(k,force=false,retryFailed=false){
  if(k==='stars')return loadStars(force)
  if(busy[k]) {if(k==='inventory')pendingReload=true;return}
  busy[k]=true
  errors[k]=''
  render()
  try{
    if(k==='inventory'){
      data=await api(k,{days,cwd,auto:true})
      rows=data.rows
    } else if(k==='news'){
      if(!retryFailed)lastPull=Date.now()
      if(modal.open&&modal.querySelector('[data-health]'))sourcesDialog(false)
      digest=await api(k,{force,muted,topics,retryFailed})
    }
    else if(discoveryKeys.includes(k)){
      const query=k==='hot'||k==='week'?'hot-feed':'discover'
      const res=await api(query,{period:k,force,themes:k==='picks'?config.themes:'',save:k==='picks'&&force})
      lists[k]=res.rows.map(r=>({...r,name:r.name||r.title}))
      listTimes[k]=res.time
      if(res.unavailable)errors[k]=(res.notice||'GitHub 暂不可用。')+(res.stale?'正在显示 '+time(res.time)+' 的缓存。':'')
    } else if(k==='check'){
      checks=await api('updates',{force})
      checked=Date.now()
      if(force)notify('检查完成，更新或异常 '+checks.length+' 项')
    }
  }catch(e){errors[k]=e.message}
  finally{
    busy[k]=false
    render()
    if(k==='news'&&modal.open&&modal.querySelector('[data-health]'))sourcesDialog(false)
    if(k==='inventory'&&pendingReload){pendingReload=false;load(k)}
  }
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
  if(a==='clearAll'){issues=await api('clear-briefs');digest.additions=[];selected='';modal.close()}
  if(a==='clearCache'){cache.clear();save('zh',[]);notify('已清理译文缓存')}
  if(a==='findProjects'||a==='refreshProjects'||/^discoverTab\d$/.test(a)){
    if(a==='findProjects'){page=3;gh=2;discoverTab=0;window.scrollTo(0,0)}
    else if(a!=='refreshProjects')discoverTab=+a.at(-1)
    ghLimit=15
    discoverLoad(a==='refreshProjects')
  }
  if(op==='repoView'){repoView=+id;gh=0;ghLimit=15;window.scrollTo(0,0)}
  if(/^inboxTab\d$/.test(a)){inboxTab=+a.at(-1);ghLimit=15}
  if(/^scopeRepo\d$/.test(a)){lib.scope=+a.at(-1);ghLimit=15}
  if(a==='managePins'||a==='failedRepos'||a==='preRepos'||a==='clearRepoSearch'){
    gh=1;lib=defaultFilters();ghLimit=15
    if(a==='failedRepos')lib.scope=3
    if(a==='preRepos')lib.scope=4
    window.scrollTo(0,0)
  }
  if(a==='moreRepos')ghLimit+=20
  if(op==='note'){
    const key=a.slice(5)
    if(openedNotes.has(key))openedNotes.delete(key)
    else openedNotes.add(key)
  }
  if(['versionRead','later'].includes(op)||op.startsWith('repo-')){
    const release=+a.split(':')[2]
    const repo=stars.rows.find(r=>r.id===+id)
    if(!repo||!stars.account)return notify('收藏已变化，请重新同步')
    const account=stars.account.id
    let action=op.slice(5),next
    if(op==='versionRead'||op==='later'){
      const item=versions(repo).find(r=>r.id===release)
      if(!item)return notify('版本已变化，请重新同步')
      action=op==='versionRead'?'read':'save'
      next=action==='read'?Boolean(item.unread):!item.saved
    }else if(action==='pin'||action==='mute'){
      next=repo.watch===action?'normal':action
      action='watch'
    }else if(action==='group'){
      const groups=[...new Set(stars.rows.map(r=>r.group).filter(Boolean))]
      return dialog('收藏分组',hint(repo.name)+input('groupName','分组名称，留空移出分组',repo.group||'')+
        bar(...groups.map((g,i)=>button('chooseGroup:'+i,g)))+
        button(fieldAction(repo,'saveGroup'),'保存分组','primary'))
    }else if(action==='saveGroup'){
      next=value('groupName');action='group'
    }else if(action==='pre')next=!repo.includePre
    const result=await api('repo-state',{account,id:repo.id,op:action,value:next,release})
    if(stars.account?.id!==account)return
    const index=stars.rows.findIndex(r=>r.id===repo.id)
    if(index>=0)stars.rows[index]=result
    if(action==='group'){modal.close();lib.group='';notify('分组已保存')}
    if(action==='save')notify(next?'已加入稍后读':'已移出稍后读')
    if(action==='read')notify(next?'已标为已读':'已标为未读')
  }
  if(op==='chooseGroup'){$('#groupName').value=[...new Set(stars.rows.map(r=>r.group).filter(Boolean))][+id]||'';return}

  if(a==='resetIgnored'){ignored=[];save('ignored',[])}
  if(a==='dismissPick')return hideProject(daily())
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

  if(/^page/.test(a)){
    page=+a.at(-1)
    if(page===5)selected=''
    if(page===3&&gh===2)discoverLoad()
    window.scrollTo(0,0)
  }
  if(/^gh\d$/.test(a)){
    gh=+a.at(-1);ghLimit=15;repoView=null
    if(gh===2)discoverLoad()
    else if(!busy.stars&&(!sessionReady||stars.needsSync&&!errors.stars))return load('stars')
  }
  if(/^feed/.test(a)){feed=+a.slice(4);limit=12}
  if(a==='previous48'){day=-1;limit=12;if(feed===8)feed=0}
  if(a==='older'||a==='newer'||a==='today'){
    if(day===6&&a==='older')return notify('已到最早一期')
    day=a==='today'?0:day+(a==='older'?1:-1)
    limit=12
    if(feed===8)feed=0
  }
  if(a==='more')limit+=12
  if(a==='translate'&&!config.translator)return notify('正在读取翻译服务配置，请稍后重试')
  if(a==='translateNotes'||a==='translate'&&!auto)return dialog('自动翻译为简体中文',hint('开启后，可见的英文资讯、讨论摘录和公开 GitHub 项目简介、版本摘录将发送到 '+(config.translator||'MyMemory')+'。私有仓库、技能数据和登录凭据不会发送。译文缓存在本机，悬停查看原文。')+hint(config.translator==='DeepSeek'?'使用配置的 API Key，可能产生费用。':'公共翻译服务可能保存输入并有使用额度限制。')+button('enable','确认开启','primary'))
  if(['enable','translate','retry'].includes(a)){
    if(a==='enable')save('releaseTranslation',true)
    auto=a!=='translate';paused=false;save('translator',auto?config.translator:'');modal.close()
  }
  if(/^filter/.test(a)){filter=+a.at(-1);if(page!==1)query='';page=1}
  if(/^days/.test(a)&&!busy.inventory){days=a==='days0'?7:30;save('days',days);return load('inventory')}
  if(a==='reload'){if(page===0){load('stars',true);load('news',true);load('check',true)}return load('inventory')}
  if(a==='filter3'&&!checked)return load('check')
  if(a==='check')return load('check',true)
  if(a==='unread'||a==='inbox'){page=3;gh=0;repoView=null;inboxTab=0;ghLimit=15;window.scrollTo(0,0)}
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
  if(a==='logout'){
    await api('logout')
    ++starsRequest
    busy.stars=false
    sessionReady=false
    stars={rows:[]}
    lib=defaultFilters();openedNotes.clear();inboxTab=0;repoView=null
    gh=0
    return loadStars(false)
  }
  if(a==='login'){
    const remember=$('#remember')?.checked??false
    let flow=await api('auth-start')
    const code=flow.code
    dialog('GitHub 授权',hint('复制设备码并在 GitHub 中输入，完成后自动同步。')+'<h2 id="code">'+esc(code)+'</h2>'+link(flow.url,'前往 GitHub 授权'))
    const el=$('#code')
    while(flow.delay){
      await delay(flow.delay)
      if(!modal.open||!el.isConnected)return
      flow=await api('auth-poll',{code,remember})
    }
    if(remember&&!flow.remembered)notify('无法保存登录，退出 DSH 后需要重新授权。')
    sessionStorage.removeItem('daymark.skipRemember')
    rememberChoice=undefined
    modal.close()
    stars={rows:[],account:flow.account,remembered:flow.remembered}
    return loadStars(false)
  }
  if(op==='topic'){$('#themes').value=[value('themes'),id].filter(Boolean).join(', ');return}
  if(a==='recommend'){
    if(busy.picks)return
    const topics=value('themes').toLowerCase().split(/[,，]/).map(t=>t.trim()).filter(Boolean)
    if(topics.length>5||topics.some(t=>!/^[-a-z0-9]{1,35}$/.test(t)))return notify('最多 5 个英文主题，可包含数字和短横线')
    config.themes=[...new Set(topics)].join(', ')
    lists.picks=[];ghLimit=15
    return load('picks',true)
  }
  if(a==='refresh'){if(busy.news)return;return awaitRefresh(true)}
  if(a==='health')return sourcesDialog(false)
  if(a==='retryFailed'){
    if(busy.news)return
    await load('news',false,true)
    if(!issues.some(x=>x.date===dateKey(Date.now()))&&briefReady&&!busy.brief)await generate()
    return
  }
  if(a==='subscriptions')return sourcesDialog(true)
  if(a==='allSources'||a==='noSources'){
    for(const el of modal.querySelectorAll('input[type=checkbox]'))el.checked=a==='allSources'
    return
  }
  if(a==='subscribe'){
    if(!modal.querySelector('input[type=checkbox]:checked'))return setDialogMessage('至少选择一个来源。')
    if(busy.news||busy.brief)return setDialogMessage('正在刷新，请稍后保存。')
    topics=value('topics').slice(0,500);save('topics',topics)
    muted=[...modal.querySelectorAll('input[type=checkbox]:not(:checked)')].map(x=>x.value)
    save('muted',muted);modal.close()
    notify('订阅已保存。已生成的简报保持不变，可点「重新生成」应用新偏好。')
    limit=12
    await load('news')
    if(!issues.some(x=>x.date===dateKey(Date.now())))await generate()
    return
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
  if(e.target.id==='remember'){
    rememberChoice=e.target.checked
    if(rememberChoice)sessionStorage.removeItem('daymark.skipRemember')
    else sessionStorage.setItem('daymark.skipRemember','1')
  }
  if(e.target.id==='repoSearch'){lib.term=e.target.value;ghLimit=15;render()}
  if(e.target.id.startsWith('repo-')){lib[e.target.id.slice(5)]=e.target.value;ghLimit=15;render()}
  if(e.target.id==='query'){query=e.target.value;$('#list').innerHTML=list()}
  if(e.target.id==='subject'){subject=e.target.selectedIndex;limit=12;render()}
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
    load('hot');load('rising')
    digest=await api('news',{cache:true,muted,topics})
    render()
    await load('news')
    if(!issues.some(x=>x.date===lastChecked))await generate()
  }catch(e){errors.brief=e.message;render()}
}
let lastPull=Date.now()
async function awaitRefresh(force=false){
  await load('news',force)
  if(!issues.some(x=>x.date===dateKey(Date.now())))await generate()
}
startDay()
setInterval(()=>{
  if(document.hidden||busy.news||busy.brief)return
  if(lastChecked!==dateKey(Date.now())){selected='';load('stars');startDay();return}
  if(briefReady && !modal.open && Date.now()-(digest.checkedAt||0)>3600000 && Date.now()-lastPull>3600000){
    load('stars');load('hot');load('rising');if(config.themes)load('picks');awaitRefresh()
  }
},30000)
