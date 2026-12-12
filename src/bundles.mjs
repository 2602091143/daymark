import { createHash } from 'node:crypto'
import { readFile, readdir, mkdir, writeFile, rename, rm, mkdtemp } from 'node:fs/promises'
import { join, resolve, sep, isAbsolute } from 'node:path'

const atom = /^[a-z0-9][a-z0-9._-]*$/i
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const limit = 8 * 1024 * 1024
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

function validPart(value) {
  return atom.test(value) && !value.endsWith('.') &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
}

function validatePath(value) {
  if (!value.split('/').every(validPart)) throw Error('Skill 路径包含不支持的名称')
  return value
}

export async function readBundle(folder, prefix = '', bundle = new Map(), budget = { bytes: 0 }) {
  const entries = await readdir(folder, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '.git') continue
    const path = validatePath(prefix + entry.name)
    const local = join(folder, entry.name)
    if (entry.isDirectory()) {
      await readBundle(local, path + '/', bundle, budget)
    } else if (entry.isFile()) {
      const data = await readFile(local)
      budget.bytes += data.length
      if (budget.bytes > limit || bundle.size >= 200) throw Error('Skill 目录超过导入上限')
      bundle.set(path, data)
    } else {
      throw Error('Skill 目录包含链接或特殊文件')
    }
  }
  return bundle
}

export function bundleName(bundle) {
  const text = bundle.get('SKILL.md')?.toString('utf8').replace(/^\uFEFF/, '')
  const frontmatter = text?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]
  const value = frontmatter?.match(/^name:\s*(['"]?)([a-z0-9-]+)\1\s*$/m)?.[2]
  if (!value || !namePattern.test(value) || !validPart(value) || !/^description:\s*\S/m.test(frontmatter)) {
    throw Error('Skill 需要有效的 SKILL.md、name 和 description')
  }
  return value
}

export const manifest = bundle => Object.fromEntries([...bundle].map(([key, value]) => [key, hash(value)]))
export function changes(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(file => before[file] !== after[file])
    .map(file => ({ file, type: !(file in before) ? 'added' : !(file in after) ? 'removed' : 'modified' }))
}

export async function installBundle(root, bundle, expected) {
  const name = bundleName(bundle)
  await mkdir(root, { recursive: true })
  const stage = await mkdtemp(join(root, '.dashboard-'))
  const target = join(root, name)
  const incoming = join(stage, 'incoming')
  const backup = join(stage, 'backup')
  try {
    await mkdir(incoming)
    const seen = new Set()
    for (const [path, bytes] of bundle) {
      const key = validatePath(path).toLowerCase()
      if (seen.has(key)) throw Error('Skill 包含重复文件名')
      seen.add(key)
      const file = join(incoming, path)
      await mkdir(resolve(file, '..'), { recursive: true })
      await writeFile(file, bytes, { flag: 'wx' })
    }
    if (!expected) {
      await mkdir(target)
      try {
        await rename(target, backup)
        await rename(incoming, target)
      } catch (error) {
        await rename(backup, target).catch(() => {})
        throw error
      }
    } else {
      const current = manifest(await readBundle(target))
      if (changes(expected, current).length) throw Error('检测到本地改动，已保留当前版本')
      await rename(target, backup)
      try { await rename(incoming, target) }
      catch (error) {
        await rename(backup, target)
        throw error
      }
    }
    await rm(stage, { recursive: true, force: true })
  } catch (error) {
    // Keep the staging directory if restoration fails, preserving the previous files.
    let old = []
    try { old = await readdir(backup) } catch (failure) { if (failure.code !== 'ENOENT') throw failure }
    if (!old.length) await rm(stage, { recursive: true, force: true })
    throw error
  }
  return target
}

export function localFolder(path) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw Error('请输入本机 Skill 文件夹的绝对路径')
  return resolve(path)
}

export function upstreamInput({ repo, path, ref = '' }) {
  const parts = String(repo ?? '').split('/')
  if (parts.length !== 2 || !parts.every(validPart)) throw Error('请输入 owner/repository')
  if (typeof ref !== 'string' || ref.length > 200) throw Error('GitHub 分支或标签无效')
  return { repo: parts.join('/'), path: path ? validatePath(String(path).replace(/\/$/, '')) : '', ref }
}

async function repository(api, input) {
  const source = upstreamInput(input)
  const base = '/repos/' + source.repo
  if (!source.ref) source.ref = (await api(base)).default_branch
  const head = await api(base + '/commits/' + encodeURIComponent(source.ref))
  const tree = await api(base + '/git/trees/' + head.commit.tree.sha + '?recursive=1')
  if (tree.truncated) throw Error('仓库文件树超出 GitHub 返回上限')
  return { source, head, tree }
}

export async function scan(api, input) {
  const { source, tree } = await repository(api, input)
  const paths = tree.tree.filter(f => f.type === 'blob' && /(^|\/)SKILL\.md$/.test(f.path))
    .map(f => f.path.slice(0, -8).replace(/\/$/, ''))
    .filter(p => !source.path || p === source.path || p.startsWith(source.path + '/'))
  return { ...source, paths }
}

export async function remoteBundle(api, input) {
  const { source, head, tree } = await repository(api, input)
  const base = '/repos/' + source.repo
  const prefix = source.path ? source.path + '/' : ''
  const files = tree.tree.filter(row => row.path.startsWith(prefix) && row.type !== 'tree')
  if (files.length > 200 || files.some(row => row.type !== 'blob' || !['100644', '100755'].includes(row.mode)) ||
      files.reduce((sum, row) => sum + row.size, 0) > limit) throw Error('上游 Skill 过大或包含链接')
  const result = new Map()
  for (const file of files) {
    const path = validatePath(file.path.slice(prefix.length))
    const blob = await api(base + '/git/blobs/' + file.sha)
    if (blob.encoding !== 'base64') throw Error('GitHub 文件编码不受支持')
    result.set(path, Buffer.from(blob.content, 'base64'))
  }
  bundleName(result)
  return { source, sha: head.sha, files: result, manifest: manifest(result) }
}

export function within(root, file) {
  const base = resolve(root) + sep
  return resolve(file).startsWith(base)
}
