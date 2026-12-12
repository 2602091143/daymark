import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

export async function transfer(store, base, input, restore) {
  const managed = store.get('managed', {})
  const trash = store.get('trash', {})
  const key = restore ? input.key : randomUUID()
  const record = restore ? trash[key]?.record : managed[input.name]
  if (!record || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.name) ||
      !/^[a-f0-9-]{36}$/.test(key) ||
      (!restore && (record.name !== input.name || !input.id || record.id !== input.id))) {
    throw Error('技能已变化或不由 Daymark 托管，请刷新')
  }
  if (restore && Object.hasOwn(managed, record.name)) throw Error('已有同名技能，无法覆盖')
  const live = join(base, 'skills')
  const bin = join(base, 'trash')
  await mkdir(bin, {recursive:true})
  for (const dir of [base, live, bin]) {
    if (!(await lstat(dir)).isDirectory()) throw Error('技能目录异常，操作已取消')
  }
  const paths = [join(live,record.name), join(bin,key)]
  const [from,to] = restore ? paths.reverse() : paths
  if (!(await lstat(from)).isDirectory() ||
      !(await lstat(join(from,record.disabled ? '_SKILL.md' : 'SKILL.md'))).isFile()) {
    throw Error('技能文件异常，操作已取消')
  }
  const occupied = await lstat(to).catch(e=>{ if(e.code!=='ENOENT') throw e })
  if (occupied) throw Error('目标目录已存在，无法覆盖')
  if (restore) {
    managed[record.name] = record
    delete trash[key]
  } else {
    trash[key] = {record, time:Date.now()}
    delete managed[record.name]
  }
  await rename(from,to)
  try {
    store.db.exec('BEGIN IMMEDIATE')
    store.set('managed',managed)
    store.set('trash',trash)
    store.set('checks',null)
    store.db.exec('COMMIT')
  } catch(error) {
    if(store.db.isTransaction)store.db.exec('ROLLBACK')
    await rename(to,from)
    throw error
  }
  return {name:record.name, key}
}
