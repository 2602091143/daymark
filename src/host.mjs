import { newsService } from './news.mjs'
import { additions, briefService, localDate, suggest } from './brief.mjs'
import { dirname } from 'node:path'
import { transfer } from './trash.mjs'
import { protect } from './vault.mjs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { readFile, rename, lstat } from 'node:fs/promises'
import { Store, skillId } from './store.mjs'
import { bundleName, changes, installBundle, localFolder, manifest, readBundle, scan, remoteBundle, within } from './bundles.mjs'
import { withGithubNetwork } from './network.mjs'
import { reconcile, editRepo, historyOf } from './projects.mjs'
import { apiFor, request, devicePoll, deviceStart, discover, releases, stars, translate, trending } from './feeds.mjs'

export const name = 'dsh-skill-dashboard'
export const inject = ['webServer', 'connection', 'skills', 'tools', 'workingDirectory']
const base = '/skill-dashboard'
const hour = 3600000
const assets = {
  [base]: ['index.html', 'text/html; charset=utf-8'],
  [base + '/projects.mjs']: ['projects.mjs', 'text/javascript; charset=utf-8'],
  [base + '/context.mjs']: ['context.mjs', 'text/javascript; charset=utf-8'],
  [base + '/app.js']: ['app.js', 'text/javascript; charset=utf-8'],
  [base + '/app.css']: ['app.css', 'text/css; charset=utf-8'],
}

function send(response, code, body, type = 'application/json; charset=utf-8') {
  response.writeHead(code, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
  })
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
}

async function payload(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw Error('请求格式无效')
  let size = 0
  const parts = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > 65536) throw Error('请求超出大小上限')
    parts.push(chunk)
  }
  return JSON.parse(Buffer.concat(parts).toString())
}

export function apply(ctx, config = {}) {
  // DSH 0.3 scopes request authentication to an additional injected service.
  let admissionContext = ctx
  ctx.inject(['connection.authentication'], scoped => {
    admissionContext = scoped
    scoped.effect(() => () => { if (admissionContext === scoped) admissionContext = ctx })
  })
  const home = resolve(config.dshHome || process.env.DSH_HOME || join(homedir(), '.dsh'))
  const managedRoot = join(home, 'skill-dashboard', 'skills')
  const store = new Store(join(home, 'skill-dashboard', 'data.sqlite'))
  const keyForAI = process.env.DSH_SKILL_DASHBOARD_NEWS_API_KEY
  const getNews = newsService(store)
  const briefs = briefService(store,keyForAI)
  const versions = (async()=>{
    const plugin = JSON.parse(await readFile(new URL('../package.json', import.meta.url),'utf8'))
    const info = {plugin:plugin.version,supported:plugin.engines.dsh}
    let dir = dirname(process.argv[1] || process.execPath)
    for(let i=0;i<5;i++){
      try{
        const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
        if(['@deepseek-ai/dsh','@deepseek-ai/dsh-desktop-host','@deepseek-ai/dsh-desktop'].includes(pkg.name)){
          info.host=pkg.version
          break
        }
      }catch{}
      dir=dirname(dir)
    }
    return info
  })()
  const clientId = config.githubClientId || process.env.DSH_SKILL_DASHBOARD_GITHUB_CLIENT_ID
  const device = new Map()
  const previews = new Map()
  const observed = new Map()
  const managed = () => store.get('managed', {})
  let invalidate = () => {}
  async function definition(record) {
    const folder = join(managedRoot, record.name)
    const path = join(folder, 'SKILL.md')
    if (!(await lstat(folder)).isDirectory() || !(await lstat(path)).isFile()) throw Error('Skill 路径无效')
    const text = await readFile(path, 'utf-8')
    const parts = text.match(/^\uFEFF---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/) ??
      text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/)
    if (!parts) throw Error('Skill 文档头部无效')
    const [, metadata, content] = parts
    const description = metadata.match(/^description:[ \t]*([^\r\n]*)/m)?.[1]?.trim() || record.name
    return { name: record.name, description, content, path, source: 'dashboard-managed', provider: name,
      invocation: { modelInvocable: !/^disable-model-invocation:[ \t]*true\s*$/m.test(metadata),
        userInvocable: !/^user-invocable:[ \t]*false\s*$/m.test(metadata) },
      resourceBase: { kind: 'directory', path: folder } }
  }
  ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    return {
      name,
      async list() {
        const results = await Promise.allSettled(Object.values(managed()).filter(row => !row.disabled).map(definition))
        return { candidates: results.filter(row => row.status === 'fulfilled')
          .map(({ value }) => ({ ...value, locator: value.name, rank: 60 })), complete: results.every(row => row.status === 'fulfilled') }
      },
      async get(candidate) {
        const rows = managed()
        const record = Object.hasOwn(rows, candidate.locator) && rows[candidate.locator]
        if (record && !record.disabled) return definition(record).catch(() => undefined)
      },
    }
  })
  const start = store.get('started', Date.now())
  store.set('started', start)
  let recent
  let account
  let token
  let refresh
  let loginNotice = ''
  const canRemember = process.platform === 'win32'
  let savedLogin = store.get('login')
  const restore = restoreLogin()

  async function restoreLogin() {
    if (!savedLogin) return
    if (!clientId) {
      loginNotice = '未配置 GitHub Client ID，已保留原登录记录。'
      return
    }
    try {
      const session = JSON.parse(await protect(savedLogin, true))
      if (session.clientId !== clientId) {
        loginNotice = 'GitHub 应用配置已更改，无法使用原登录记录。'
        return
      }
      if (!session.account?.id || !session.account.login || !session.token) throw Error()
      account = session.account
      token = session.token
    } catch {
      loginNotice = '无法读取已保存的登录。请检查 Windows 账户并重启 DSH，或重新授权。'
    }
  }

  function clearLogin(notice = '') {
    // A different DSH process may have saved a newer account in this directory.
    if (savedLogin && savedLogin === store.get('login')) store.set('login', null)
    savedLogin = null
    account = undefined
    token = undefined
    refresh = undefined
    loginNotice = notice
    device.clear()
  }

  // Local-only. Return cached repositories exclusively for the restored account.
  function githubSession() {
    const state = account ? store.get('stars:' + account.id, { rows: [] }) : { rows: [] }
    const fresh = Boolean(state.time && Date.now() - state.time < hour)
    const safeRows = state.rows.every(row => typeof row.private === 'boolean')
    return {
      ...(safeRows ? state : { rows: [] }), account: account ?? null,
      needsSync: Boolean(account && (!fresh || !safeRows || !state.catalogVersion)),
      remembered: Boolean(account && savedLogin), canRemember,
      rememberDefault: canRemember && store.get('rememberGitHub', true),
      notice: loginNotice, clientIdConfigured: Boolean(clientId),
    }
  }

  let writeQueue = Promise.resolve()

  function serialize(run) {
    const pending = writeQueue.then(run)
    writeQueue = pending.catch(() => {})
    return pending
  }

  async function options(agent, signal) {
    return { cwd: agent ? await ctx.workingDirectory.ensure(agent, signal) : undefined, scope: agent, signal }
  }

  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    try {
      const opts = await options(agent, signal)
      const catalog = await ctx.skills.list(opts)
      recent = opts.cwd
      const session = agent.sessionId ?? agent.session?.id
      if (typeof session !== 'string') return decision
      store.observe(session, catalog.filter(skill =>
        skill.invocation.userInvocable || (skill.invocation.modelInvocable && ctx.tools.get('skill', agent))))
      observed.delete(session)
      observed.set(session, new Map(catalog.map(skill => [skill.name, skill])))
      if (observed.size > 2000) observed.delete(observed.keys().next().value)
    } catch (error) {
      ctx.logger?.debug('Could not observe Skill availability: %s', error.message)
    }
    return decision
  })

  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message' || event.data.source?.kind !== 'skill-invocation') return
    const id = String(session.id)
    const skill = observed.get(id)?.get(event.data.source.name)
    if (skill) store.record(skill, id, 'manual:' + event.seq, true, event.time)
  }, { global: true })

  ctx.on('tools/result', (execution, result) => {
    if (execution.name !== 'skill' || !execution.agent || typeof execution.arguments?.name !== 'string') return
    const session = execution.agent.sessionId ?? execution.agent.session?.id
    if (typeof session !== 'string') return
    const skill = observed.get(session)?.get(execution.arguments.name)
    if (skill) store.record(skill, session, String(execution.callId), !result.isError)
  }, { global: true })
  async function inventory(input) {
    const cwd = input.cwd ? localFolder(input.cwd) : input.auto ? recent : undefined
    const catalog = await ctx.skills.list({ cwd })
    const installed = managed()
    const rows = catalog.map(skill => {
      const id = skillId(skill)
      const record = installed[skill.name]
      const owned = record && skill.path && resolve(skill.path) === join(managedRoot, skill.name, 'SKILL.md')
      return { ...skill, id, managed: Boolean(owned), labels: store.get('labels:' + id, {}),
        upstream: owned ? record.upstream : null, usage: store.usage(id, input.days === 7 ? 7 : 30) }
    })
    for (const record of Object.values(installed)) {
      if (!record.disabled) continue
      if (rows.some(row => row.name === record.name && row.managed)) continue
      rows.push({ name: record.name, id: record.id, managed: true, disabled: true,
        source: 'dashboard-managed', path: join(managedRoot, record.name, '_SKILL.md'),
        upstream: record.upstream, labels: store.get('labels:' + record.id, {}),
        usage: store.usage(record.id, input.days === 7 ? 7 : 30) })
    }
    return { started: start, rows, cwd, trend: store.trend(rows.map(row => row.id), input.days === 7 ? 7 : 30) }
  }

  async function importSkill(input, remote) {
    const upstream = remote ? await remoteBundle(apiFor(token), input) : null
    const folder = remote ? null : localFolder(input.folder)
    if (folder && !(await lstat(folder)).isDirectory()) throw Error('请选择实际的本地文件夹')
    const bundle = upstream?.files ?? await readBundle(folder)
    const skill = bundleName(bundle)
    const saved = managed()
    if (Object.hasOwn(saved, skill)) throw Error('同名 Skill 已由插件管理')
    await installBundle(managedRoot, bundle)
    const row = { name: skill, id: skillId({ name: skill, source: 'dashboard-managed', provider: name, path: join(managedRoot, skill, 'SKILL.md') }),
      manifest: manifest(bundle), disabled: false,
      upstream: upstream ? { ...upstream.source, sha: upstream.sha } : null }
    store.set('checks', null)
    store.set('managed', { ...saved, [skill]: row })
    invalidate()
    return { name: skill }
  }

  async function update(input, action) {
    const saved = managed()
    const record = Object.hasOwn(saved, input.name) && saved[input.name]
    if (!record || record.disabled) throw Error('请先启用插件管理的 Skill')
    const upstream = await remoteBundle(apiFor(token), action === 'bind' ? input : record.upstream ?? {})
    if (bundleName(upstream.files) !== record.name) throw Error('上游 Skill 的名称不匹配')
    const target = join(managedRoot, record.name)
    const current = manifest(await readBundle(target))
    const diff = changes(current, upstream.manifest)
    const key = action + ':' + record.name
    if (!input.confirm) {
      previews.set(key, { sha: upstream.sha, current, source: upstream.source })
      return { sha: upstream.sha, diff, localChanges: changes(record.manifest, current).length > 0,
        url: 'https://github.com/' + upstream.source.repo + '/commit/' + upstream.sha }
    }
    const preview = previews.get(key)
    if (!preview || preview.sha !== input.confirm || preview.sha !== upstream.sha ||
        JSON.stringify(preview.source) !== JSON.stringify(upstream.source) || changes(preview.current, current).length) {
      throw Error('内容已变化，请重新预览')
    }
    if (action === 'bind') {
      if (diff.length) throw Error('本地文件与该版本不一致，请绑定对应的 commit 或标签')
    } else if (diff.length) {
      if (changes(record.manifest, current).length) throw Error('本地文件已修改，保留现有版本')
      await installBundle(managedRoot, upstream.files, record.manifest)
    }
    record.manifest = upstream.manifest
    record.upstream = { ...upstream.source, sha: upstream.sha }
    store.set('checks', null)
    store.set('managed', saved)
    invalidate()
    previews.delete(key)
    return { saved: true }
  }

  async function synchronize(force) {
    const old = githubSession()
    if (!account || (!force && !old.needsSync)) return old
    const auth = account
    const currentToken=token
    const key = 'stars:' + auth.id
    try {
      if(old.retryAt>Date.now())return {...old,syncError:'GitHub 限流，请等待至 '+new Date(old.retryAt).toLocaleString('zh-CN')}
      return await withGithubNetwork(fetcher=>fetchStars(auth,apiFor(currentToken,fetcher),key,old))
    } catch (error) {
      if (account !== auth) return githubSession()
      if (error.status === 401) {
        clearLogin('GitHub 授权已失效，请重新登录。')
        return githubSession()
      }
      if(error.retryAt)store.set(key,{...store.get(key,{rows:[]}),retryAt:error.retryAt})
      const syncError = [403, 429].includes(error.status)
        ? 'GitHub 暂时限制了访问，请稍后重试。'
        : '收藏同步失败，请检查网络或稍后重试。'
      return { ...githubSession(), syncError }
    }
  }

  async function fetchStars(auth, api, key, old) {
    const previous = new Map(old.rows.map(repo => [repo.id, repo]))
    const repositories = await stars(path => {
      if (account !== auth) throw Error('登录状态已变化')
      return api(path)
    })
    const rows = []
    let errors = 0, retryAt=null
    for (let offset = 0; offset < repositories.length; offset += 6) {
      if (account !== auth) return githubSession()
      const block = repositories.slice(offset, offset + 6)
      rows.push(...await Promise.all(block.map(async repo => {
        const prior = previous.get(repo.id)
        try {
          if(retryAt)throw Error('GitHub 限流')
          return { ...repo, ...await releases(api, repo, prior) }
        }
        catch (error) {
          if (error.status === 401) throw error
          if(error.retryAt)retryAt=Math.max(retryAt||0,error.retryAt)
          errors++
          return { ...repo, history:historyOf(prior), unavailable:true }
        }
      })))
    }
    if (account !== auth) return githubSession()
    const current=new Map(store.get(key,{rows:[]}).rows.map(r=>[r.id,r]))
    const state={rows:rows.map(row=>reconcile(row,current.get(row.id))),time:Date.now(),errors,retryAt,catalogVersion:1}
    store.set(key,state)
    return githubSession()
  }

  async function dispatch(action, input) {
    if (action !== 'inventory') await restore
    switch (action) {
      case 'scan': return scan(apiFor(token), input)
      case 'inventory': return inventory(input)
      case 'labels': {
        const row = (await inventory(input)).rows.find(skill => skill.id === input.id)
        if (!row) throw Error('找不到此 Skill')
        const role = String(input.role ?? '').trim().slice(0, 80)
        const when = String(input.when ?? '').trim().slice(0, 400)
        const tags = String(input.tags ?? '').split(/[,，]/).map(value => value.trim().slice(0, 40)).filter(Boolean).slice(0, 12)
        store.set('labels:' + row.id, { role, when, tags })
        return { saved: true }
      }
      case 'import-local': return serialize(() => importSkill(input, false))
      case 'import-github': return serialize(() => importSkill(input, true))
      case 'trash': return Object.entries(store.get('trash', {})).map(([key,{record,time}]) =>
        ({key,name:record.name,time,disabled:record.disabled})).sort((a,b)=>b.time-a.time)
      case 'remove':
      case 'restore': return serialize(async () => {
        const result = await transfer(store, join(home,'skill-dashboard'), input, action==='restore')
        previews.delete('update:'+result.name)
        previews.delete('bind:'+result.name)
        invalidate()
        return result
      })
      case 'toggle': return serialize(async () => {
        const saved = managed()
        const record = Object.hasOwn(saved, input.name) && saved[input.name]
        if (!record) throw Error('此 Skill 由原安装来源管理')
        const root = join(managedRoot, record.name)
        const from = join(root, record.disabled ? '_SKILL.md' : 'SKILL.md')
        const to = join(root, record.disabled ? 'SKILL.md' : '_SKILL.md')
        if (!within(managedRoot, from) || !(await lstat(root)).isDirectory() || !(await lstat(from)).isFile()) throw Error('Skill 路径无效')
        const exists = await lstat(to).then(() => true, error => { if (error.code !== 'ENOENT') throw error; return false })
        if (exists) throw Error('目标文件已存在')
        await rename(from, to)
        if (input.id && !record.disabled) record.id = input.id
        record.disabled = !record.disabled
        store.set('checks', null)
        store.set('managed', saved)
        invalidate()
        return { saved: true }
      })
      case 'bind':
      case 'update': return serialize(() => update(input, action))
      case 'updates': {
        const previous = store.get('checks')
        if (!input.force && previous && Date.now()-previous.time < 6*hour) return previous.results
        const rows = Object.values(managed()).filter(row => row.upstream && !row.disabled)
        const results = []
        for (const row of rows) {
          try {
            const next = await remoteBundle(apiFor(token), row.upstream)
            const diff = changes(row.manifest, next.manifest)
            if (diff.length) results.push({ name: row.name, diff, sha: next.sha })
          } catch (error) { results.push({ name: row.name, error: error.message }) }
        }
        store.set('checks', { time: Date.now(), results })
        return results
      }
      case 'auth-start': {
        if (!clientId) throw Error('部署者需要配置 GitHub OAuth Device Flow Client ID')
        const result = await deviceStart(clientId)
        if (!result.device_code) throw Error('GitHub 未返回授权码，请检查 OAuth App 配置')
        const delay = (result.interval || 5) * 1000
        for (const [code, pending] of device) if (pending.expires < Date.now()) device.delete(code)
        device.set(result.user_code, { code: result.device_code, wait: delay, next: Date.now() + delay,
          expires: Date.now() + result.expires_in * 1000 })
        return { code: result.user_code, url: 'https://github.com/login/device', delay }
      }
      case 'auth-poll': {
        const pending = device.get(input.code)
        if (!pending || pending.expires < Date.now()) throw Error('授权码已过期')
        if (pending.next > Date.now()) return { delay: pending.next - Date.now() }
        pending.next = Date.now() + pending.wait
        const result = await devicePoll(clientId, pending.code)
        if (result.error === 'slow_down') pending.wait += 5000
        if (['authorization_pending', 'slow_down'].includes(result.error)) {
          pending.next = Date.now() + pending.wait
          return { delay: pending.wait }
        }
        if (device.get(input.code) !== pending) throw Error('授权已取消')
        if (!result.access_token) {
          device.delete(input.code)
          throw Error('GitHub 授权未完成')
        }
        const user = await apiFor(result.access_token)('/user')
        if (device.get(input.code) !== pending) throw Error('授权已取消')
        device.clear()
        loginNotice = ''
        account = { id: user.id, login: user.login }
        token = result.access_token
        refresh = undefined
        store.set('login', null)
        savedLogin = null
        let remembered = false
        if (canRemember) store.set('rememberGitHub', input.remember === true)
        if (canRemember && input.remember === true) {
          try {
            const current = account
            const blob = await protect(JSON.stringify({ clientId, account, token }))
            if (current === account) {
              store.set('login', blob)
              savedLogin = blob
              remembered = true
            }
          } catch {}
        }
        return { account, remembered }
      }
      case 'logout':
        clearLogin()
        return { saved: true }
      case 'github-session': return githubSession()
      case 'stars': {
        if (!refresh) {
          const request = synchronize(input.force)
          refresh = request
          void request.finally(() => { if (refresh === request) refresh = undefined }).catch(() => {})
        }
        return refresh
      }
      case 'read':
      case 'repo-state': {
        if(!account || (action==='repo-state' && input.account!==account.id))throw Error('登录状态已变化，请重新打开收藏')
        const key='stars:'+account.id
        const state=store.get(key,{rows:[]})
        const row=state.rows.find(r=>r.id===input.id)
        if(!row)throw Error('收藏已变化，请同步后重试')
        if(action==='read'&&!row.latest)return {saved:false}
        editRepo(row,action==='read'?{op:'read',release:row.latest.id,value:true}:input)
        store.set(key,state)
        return action==='read'?{saved:true}:row
      }
      case 'hot-feed':
      case 'trending':
      case 'discover': {
        const search=action==='discover'
        const themes=[...new Set(String(input.themes??'').toLowerCase().split(/[,，]/).map(t=>t.trim()).filter(Boolean))]
        if(themes.length>5||themes.some(t=>!/^[-a-z0-9]{1,35}$/.test(t)))throw Error('请使用最多 5 个英文主题，可包含数字和短横线')
        if(search && input.save===true)store.set('themes',themes.join(', '))
        const period=input.period==='week'?'week':'day'
        const key=search?'discovery:'+themes.join(','):'trending:'+period
        const cached=store.get(key)
        const format=result=>action==='trending'?result.rows:result
        if(cached && Date.now()-cached.time<(input.force?30000:hour))return format(cached)
        const resetKey='searchReset:'+(account?.id||'public')
        const limited=search?store.get(resetKey,0):0
        try {
          if(limited>Date.now())throw Object.assign(Error('GitHub 搜索限流'),{retryAt:limited})
          const authToken=token
          const result=await withGithubNetwork(async(fetcher,network)=>{
            const rows=search?await discover(apiFor(authToken,fetcher),themes):
              await trending(url=>request(url,{'headers':{'User-Agent':'Daymark-dsh'}},fetcher),period)
            return {time:Date.now(),rows,network,themes:themes.join(', ')}
          })
          store.set(key,result)
          return format(result)
        }catch(error){
          if(search&&error.retryAt)store.set(resetKey,error.retryAt)
          const fallback=cached||(!search&&period==='day'?store.get('trending'):null)
          const notice=error.retryAt?'GitHub 搜索限流，请在 '+new Date(error.retryAt).toLocaleString('zh-CN')+' 后重试。':
            error.status===403?'GitHub 拒绝搜索请求，请稍后重试或登录 GitHub。':
            search?'GitHub 搜索暂不可用。':'GitHub 热榜暂不可用。'
          return format({rows:[],...fallback,stale:Boolean(fallback),unavailable:true,retryAt:error.retryAt,notice})
        }
      }
      case 'translate': {
        const texts=input.texts
        if(!Array.isArray(texts)||!texts.length||texts.length>3||texts.some(t=>typeof t!=='string'||Buffer.byteLength(t)>500)) throw Error('翻译文本超出限制')
        return translate(texts,process.env.DSH_SKILL_DASHBOARD_NEWS_API_KEY)
      }
      case 'news': {
        const digest=await getNews(input)
        const today=briefs.history().find(b=>b.date===localDate())
        return {...digest,additions:additions(digest.stories,today,input)}
      }
      case 'briefs': return briefs.history()
      case 'generate': return briefs.generate(input)
      case 'mark': return briefs.mark(input.date)
      case 'clear-briefs': return briefs.clear()
      case 'suggest': {
        const row = (await inventory(input)).rows.find(s=>s.id===input.id)
        if(!row || !input.confirm)throw Error('请先确认技能信息')
        return suggest(row,keyForAI)
      }
      case 'preferences': return { ...await versions, aiReady:Boolean(keyForAI), translator: process.env.DSH_SKILL_DASHBOARD_NEWS_API_KEY?'DeepSeek':'MyMemory', themes: store.get('themes', ''), clientIdConfigured: Boolean(clientId) }
      default: throw Error('未知操作')
    }
  }

  ctx.effect(() => ctx.webServer.register({
    path: base, kind: 'prefix',
    async handler(request, response) {
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)) {
        return send(response, 403, { error: '此面板需要本机 DSH 会话' })
      }
      const admission = admissionContext.connection.admit(request)
      if ('rejection' in admission) return send(response, admission.rejection, { error: '请先在 DSH 中登录' })
      const path = new URL(request.url, 'http://localhost').pathname
      const asset = assets[path]
      if (request.method === 'GET' && asset) {
        return send(response, 200, await readFile(new URL('./web/' + asset[0], import.meta.url)), asset[1])
      }
      if (request.method !== 'POST' || !path.startsWith(base + '/api/')) return send(response, 404, { error: '页面不存在' })
      if (request.headers['x-dsh-skill-dashboard'] !== '1') return send(response, 403, { error: '请求来源无效' })
      try { return send(response, 200, await dispatch(path.slice((base + '/api/').length), await payload(request))) }
      catch (error) { return send(response, 400, { error: error.message }) }
    },
  }))
  ctx.effect(() => () => store.close())
}
