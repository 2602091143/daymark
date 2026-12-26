import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Store, skillId } from '../src/store.mjs'
import { changes, installBundle, manifest, remoteBundle } from '../src/bundles.mjs'
import { releases } from '../src/feeds.mjs'

const sample = { name: 'review', source: 'user-dsh', provider: 'local', path: '/demo/review/SKILL.md' }
const instruction = Buffer.from('---\nname: review\ndescription: Review changes\n---\nReview the diff.')
const bundle = new Map([['SKILL.md', instruction], ['references/checklist.md', Buffer.from('one')]])

test('counts a session once, tracks failures and separates scopes', () => {
  const store = new Store(':memory:')
  const now = Date.UTC(2026, 11, 12)
  try {
    store.observe('one', [sample], now)
    store.observe('two', [sample], now)
    store.record(sample, 'one', 'a', true, now)
    store.record(sample, 'one', 'b', true, now)
    store.record(sample, 'one', 'b', true, now)
    store.record(sample, 'two', 'c', false, now)
    const usage = store.usage(skillId(sample), 7, now)
    assert.deepEqual(usage, { calls: 2, failures: 1, sessions: 1, available: 2, last: now, rate: 0.5 })
    assert.equal(store.usage(skillId({ ...sample, path: '/other/review/SKILL.md' }), 30, now).rate, null)
  } finally { store.close() }
})

test('an update replaces its bundle and preserves later local modifications', async () => {
  const root = await mkdtemp(join(process.cwd(), '.test-dashboard-'))
  try {
    const folder = await installBundle(root, bundle)
    await assert.rejects(installBundle(root, bundle), { code: 'EEXIST' })
    const next = new Map(bundle)
    next.set('references/checklist.md', Buffer.from('two'))
    assert.deepEqual(changes(manifest(bundle), manifest(next)), [{ file: 'references/checklist.md', type: 'modified' }])
    await installBundle(root, next, manifest(bundle))
    const file = join(folder, 'references/checklist.md')
    assert.equal(await readFile(file, 'utf8'), 'two')
    await writeFile(file, 'local')
    await assert.rejects(installBundle(root, bundle, manifest(next)), /本地改动/)
    assert.equal(await readFile(file, 'utf8'), 'local')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('a Skill update ignores unrelated files in the GitHub tree', async () => {
  const requests = []
  const response = await remoteBundle(async path => {
    requests.push(path)
    if (path.includes('/commits/')) return { sha: 'second', commit: { tree: { sha: 'tree' } } }
    if (path.includes('/trees/')) return { tree: [
      { type: 'blob', mode: '100644', path: 'skills/review/SKILL.md', sha: 'skill', size: instruction.length },
      { type: 'blob', mode: '100644', path: 'README.md', sha: 'readme', size: 100 },
    ] }
    return { encoding: 'base64', content: instruction.toString('base64') }
  }, { repo: 'demo/skills', path: 'skills/review', ref: 'main' })
  assert.deepEqual([...response.files.keys()], ['SKILL.md'])
  assert.equal(requests.some(path => path.endsWith('/readme')), false)
})

test('first Release is a baseline, then a new ID becomes unread', async () => {
  let id = 1
  const api = async () => [{ id, tag_name: String(id), published_at: '2026-12-'+(11+id), html_url: 'https://github.com' }]
  const first = await releases(api, { name: 'demo/skill' })
  assert.equal(first.unread, false)
  id = 2
  const second = await releases(api, { name: 'demo/skill' }, first)
  assert.equal(second.unread, true)
  assert.equal((await releases(api, { name: 'demo/skill' }, second)).unread, true)
})

test('the sidebar bundle registers a DSH factory before requesting React', async () => {
  const { runInNewContext } = await import('node:vm')
  let registration
  const code = await readFile(new URL('../src/client.mjs', import.meta.url), 'utf-8')
  runInNewContext(code, { window: { __ModuleLoader__: { load: item => { registration = item } } } })
  assert.equal(registration.id, 'dsh-skill-dashboard')
  const client = registration.factory(name => {
    assert.equal(name, 'react')
    return { createElement() {} }
  })
  const slots = []
  client.apply({ slots: {
    inject(_name, activate) { activate() },
    register(options) { slots.push(options) },
  } })
  assert.equal(slots.find(item => item.name === 'main').key, registration.id)
  assert.equal(slots.find(item => item.name === 'sidebar.panellist').id, registration.id)
})
