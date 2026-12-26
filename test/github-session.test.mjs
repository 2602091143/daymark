import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../src/host.mjs'
import { Store } from '../src/store.mjs'

// Exercise the same handlers as the dashboard, without network or real credentials.
async function fixture(t) {
  const oldProxy=process.env.DSH_DAYMARK_NEWS_PROXY
  process.env.DSH_DAYMARK_NEWS_PROXY='off'
  t.after(()=>{if(oldProxy==null)delete process.env.DSH_DAYMARK_NEWS_PROXY;else process.env.DSH_DAYMARK_NEWS_PROXY=oldProxy})
  const home = await mkdtemp(join(tmpdir(), 'daymark-auth-'))
  const store = new Store(join(home, 'skill-dashboard', 'data.sqlite'))
  const user = { id: 17, login: 'demo' }
  const repo = { private: false, id: 81, full_name: 'demo/project', html_url: 'https://github.com/demo/project' }
  const remote = { user, list: () => Response.json([repo]), release: () => new Response(null, { status: 404 }) }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname
    if (path === '/login/device/code') return Response.json({ device_code: 'device', user_code: 'TEST', interval: 0.001, expires_in: 600 })
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'test-only-secret' })
    assert.equal(options.headers.Authorization, 'Bearer test-only-secret')
    if (path === '/user') return Response.json(remote.user)
    if (path === '/user/starred') return remote.list()
    if (path === '/repos/demo/project/releases' || path === '/repos/demo/moved/releases') return remote.release()
    throw Error('Unexpected request')
  })
  let handler
  const cleanup = []
  function restart(githubClientId = 'test-client') {
    while (cleanup.length) cleanup.pop()()
    apply({
      inject() {}, on() {}, skills: { registerProvider() {} },
      connection: { admit: () => ({}) },
      effect(start) { const stop = start(); if (stop) cleanup.push(stop) },
      webServer: { register(route) { handler = route.handler } },
    }, { dshHome: home, githubClientId })
  }
  t.after(async () => {
    while (cleanup.length) cleanup.pop()()
    store.close()
    await rm(home, { recursive: true, force: true })
  })
  restart()
  async function call(action, input = {}) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(input))]), {
      method: 'POST', url: '/skill-dashboard/api/' + action, socket: { remoteAddress: '127.0.0.1' },
      headers: { 'content-type': 'application/json', 'x-dsh-skill-dashboard': '1' },
    })
    let status, body
    await handler(req, { writeHead(code) { status = code }, end(data) { body = data } })
    assert.equal(status, 200, body)
    assert.doesNotMatch(body, /test-only-secret|access_token/)
    return JSON.parse(body)
  }
  async function login(remember = false) {
    const flow = await call('auth-start')
    await delay(flow.delay + 5)
    return call('auth-poll', { code: flow.code, remember })
  }
  return { call, login, restart, store, remote }
}

test('expired cache is available before slow sync, through outages and on retry', async t => {
  const { call, login, store, remote } = await fixture(t)
  await login()
  const original = await call('stars')
  assert.equal(original.rows[0].name, 'demo/project')
  store.set('stars:17', { rows: original.rows, time: 1 })
  const blocked = Promise.withResolvers()
  const started = Promise.withResolvers()
  remote.list = () => { started.resolve(); return blocked.promise }
  const pending = call('stars')
  await started.promise
  const local = await call('github-session')
  assert.equal(local.account.login, 'demo')
  assert.equal(local.needsSync, true)
  assert.equal(local.time, 1)
  assert.deepEqual(local.rows, original.rows)
  blocked.reject(new Error('network offline'))
  assert.match((await pending).syncError, /同步失败/)
  for (const status of [403, 503, 429]) {
    remote.list = () => new Response(null, { status })
    const result = await call('stars')
    assert.ok(result.syncError)
    assert.equal(result.account.login, 'demo')
    assert.equal(result.time, 1)
    assert.deepEqual(result.rows, original.rows)
  }
  assert.ok(store.get('stars:17').retryAt>Date.now())
  remote.list = () => Response.json([])
  assert.ok((await call('stars',{force:true})).syncError)
  store.set('stars:17',{...store.get('stars:17'),retryAt:Date.now()-1})
  const updated = await call('stars', { force: true })
  assert.equal(updated.needsSync, false)
  assert.equal(updated.syncError, undefined)
  assert.deepEqual(updated.rows, [])
})

test('no release does not overwrite fresh repository metadata with the old cache', async t => {
  const { call, login, remote } = await fixture(t)
  await login()
  const old = await call('stars')
  assert.equal(old.rows[0].private, false)
  remote.list = () => Response.json([{ id: 81, full_name: 'demo/moved', private: true, html_url: 'https://github.com/demo/moved' }])
  const updated = await call('stars', { force: true })
  assert.equal(updated.errors, 0)
  assert.equal(updated.rows[0].private, true)
  assert.equal(updated.rows[0].name, 'demo/moved')
  assert.equal(updated.rows[0].url, 'https://github.com/demo/moved')
})

test('logout and account switch ignore an old request, including a late 401', async t => {
  const { call, login, remote } = await fixture(t)
  await login()
  await call('stars')
  const blocked = Promise.withResolvers()
  const started = Promise.withResolvers()
  remote.list = () => { started.resolve(); return blocked.promise }
  const pending = call('stars', { force: true })
  await started.promise
  await call('logout')
  const loggedOut = await call('github-session')
  assert.equal(loggedOut.account, null)
  assert.deepEqual(loggedOut.rows, [])
  remote.user = { id: 18, login: 'second' }
  await login()
  blocked.resolve(new Response(null, { status: 401 }))
  await pending
  const current = await call('github-session')
  assert.equal(current.account.login, 'second')
  assert.deepEqual(current.rows, [])
})

test('401 during a release check requires reauthorization and hides cached data', async t => {
  const { login, call, remote } = await fixture(t)
  await login()
  await call('stars')
  remote.release = () => new Response(null, { status: 401 })
  const expired = await call('stars', { force: true })
  assert.equal(expired.account, null)
  assert.deepEqual(expired.rows, [])
  assert.match(expired.notice, /重新登录/)
})

test('session-only opt-out survives reload and does not store credentials', async t => {
  const { login, call, restart, store } = await fixture(t)
  assert.equal((await call('github-session')).rememberDefault, process.platform === 'win32')
  assert.equal((await login(false)).remembered, false)
  assert.equal((await call('github-session')).account.login, 'demo')
  assert.equal(store.get('login'), null)
  restart()
  const next = await call('github-session')
  assert.equal(next.account, null)
  assert.equal(next.rememberDefault, false)
})

test('Windows remembered login survives restart, config mismatch and downtime until revoked',
  { skip: process.platform !== 'win32' }, async t => {
    const { login, call, restart, store, remote } = await fixture(t)
    assert.equal((await login(true)).remembered, true)
    const saved = store.get('login')
    assert.ok(saved && !saved.includes('test-only-secret'))
    restart('other-client')
    const mismatch = await call('github-session')
    assert.match(mismatch.notice, /配置/)
    assert.equal(mismatch.account, null)
    assert.equal(store.get('login'), saved)
    restart()
    remote.list = () => new Response(null, { status: 503 })
    const stale = await call('stars')
    assert.equal(stale.account.login, 'demo')
    assert.equal(stale.remembered, true)
    assert.equal(store.get('login'), saved)
    remote.list = () => new Response(null, { status: 401 })
    const revoked = await call('stars')
    assert.equal(revoked.account, null)
    assert.equal(store.get('login'), null)
    await login(true)
    await call('logout')
    restart()
    assert.equal((await call('github-session')).account, null)
    assert.equal(store.get('login'), null)
  })

test('In-flight refresh respects per-release reads, saved items and account-specific groups',async t=>{
  const {call,login,remote}=await fixture(t)
  const version=id=>({id,tag_name:'v'+id,html_url:'https://github.com/demo/project/releases/tag/'+id,published_at:'2026-12-0'+id})
  await login()
  remote.release=()=>Response.json([version(1)])
  await call('stars')
  remote.release=()=>Response.json([version(2),version(1)])
  const second=await call('stars',{force:true})
  assert.ok(second.rows[0].unread)
  const block=Promise.withResolvers(),started=Promise.withResolvers()
  remote.release=()=>{started.resolve();return block.promise}
  const sync=call('stars',{force:true})
  await started.promise
  for(const [op,value] of [['read',true],['save',true],['watch','pin'],['group','tools']]){
    await call('repo-state',{account:17,id:81,release:2,op,value})
  }
  block.resolve(Response.json([version(3),version(2)]))
  const after=(await sync).rows[0]
  assert.equal(after.watch,'pin')
  assert.equal(after.group,'tools')
  assert.deepEqual(after.history.map(r=>r.unread),[true,false,false])
  assert.ok(after.history[1].saved)
  await call('logout')
  remote.user={id:18,login:'other'}
  await login()
  const other=(await call('stars')).rows[0]
  assert.equal(other.watch,'normal')
  assert.equal(other.group,'')
  assert.ok(!other.history.some(r=>r.saved))
})

test('Discovery reports a cold outage separately from a valid empty response and preserves preferences',async t=>{
  const {call,store}=await fixture(t)
  const result=await call('discover',{themes:'agents',save:true})
  assert.equal(result.unavailable,true)
  assert.match(result.notice,/搜索暂不可用/)
  assert.equal(result.stale,false)
  assert.equal(store.get('themes'),'agents')
  const rows=[{name:'earlier/project'}]
  store.set('discovery:',{time:1,rows})
  const cached=await call('discover')
  assert.equal(cached.stale,true)
  assert.deepEqual(cached.rows,rows)
  assert.equal(store.get('themes'),'agents')
})
