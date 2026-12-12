import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'

export function skillId(skill) {
  return createHash('sha256')
    .update(JSON.stringify([skill.name, skill.provider, skill.source, skill.path ?? skill.resourceBase ?? null]))
    .digest('hex')
}

export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS availability (
        skill TEXT NOT NULL, session TEXT NOT NULL, day INTEGER NOT NULL,
        PRIMARY KEY (skill, session, day)
      );
      CREATE TABLE IF NOT EXISTS calls (
        skill TEXT NOT NULL, session TEXT NOT NULL, call TEXT NOT NULL, time INTEGER NOT NULL,
        success INTEGER NOT NULL, PRIMARY KEY (session, call)
      );
    `)
  }

  get(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM state WHERE key = ?').get(key)
    return row ? JSON.parse(row.value) : fallback
  }

  set(key, value) {
    this.db.prepare('INSERT INTO state VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  observe(session, skills, at = Date.now()) {
    const add = this.db.prepare('INSERT OR IGNORE INTO availability VALUES (?, ?, ?)')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const skill of skills) add.run(skillId(skill), session, Math.floor(at / 86400000))
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  record(skill, session, call, success, at = Date.now()) {
    this.db.prepare('INSERT OR IGNORE INTO calls VALUES (?, ?, ?, ?, ?)')
      .run(skillId(skill), session, call, at, Number(success))
  }

  usage(id, days, now = Date.now()) {
    const day = Math.floor(now / 86400000) - days + 1
    const since = day * 86400000
    const { available } = this.db.prepare(`
      SELECT count(DISTINCT session) AS available FROM (
        SELECT session FROM availability WHERE skill = ? AND day >= ?
        UNION SELECT session FROM calls WHERE skill = ? AND success = 1 AND time >= ?
      )
    `).get(id, day, id, since)
    const counts = this.db.prepare(`
      SELECT count(CASE WHEN success = 1 THEN 1 END) AS calls,
        count(CASE WHEN success = 0 THEN 1 END) AS failures,
        count(DISTINCT CASE WHEN success = 1 THEN session END) AS sessions
      FROM calls WHERE skill = ? AND time >= ?
    `).get(id, since)
    const { last } = this.db.prepare('SELECT max(time) AS last FROM calls WHERE skill = ? AND success = 1').get(id)
    return { ...counts, available, last, rate: available ? counts.sessions / available : null }
  }

  trend(ids, days, now = Date.now()) {
    const first = Math.floor(now / 86400000) - days + 1
    const trend = Array.from({ length: days }, (_, i) => ({ day: (first + i) * 86400000, manual: 0, auto: 0 }))
    const results = this.db.prepare(`
      SELECT CAST(time / 86400000 AS INTEGER) AS day,
        sum(call LIKE 'manual:%') AS manual, sum(call NOT LIKE 'manual:%') AS auto
      FROM calls WHERE success = 1 AND time BETWEEN ? AND ?
      AND skill IN (SELECT value FROM json_each(?)) GROUP BY 1
    `).all(first * 86400000, now, JSON.stringify(ids))
    for (const { day, manual, auto } of results) Object.assign(trend[day - first], { manual, auto })
    return trend
  }

  close() { this.db.close() }
}
