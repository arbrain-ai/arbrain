import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { anotarLibro, gastoHoy, puedeCorrer, topeDe, TOPE_DEFAULT_USD } from './cupo-crons.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'cupo-')); dirs.push(d); return d }
function base() {
  const db = new Database(':memory:')
  db.exec('CREATE TABLE query_usage (session_key TEXT, cost_usd REAL, input_tokens INT, output_tokens INT, duration_ms INT, num_turns INT, created_at INT)')
  return db
}

describe('cupo de los crons (14 dic 2026)', () => {
  it('tope por defecto, por job y sin tope', () => {
    expect(topeDe('x', {})).toBe(TOPE_DEFAULT_USD)
    expect(topeDe('x', { CLAUDECLAW_CRON_TOPE_USD: '5' })).toBe(5)
    expect(topeDe('hipocampo', { CLAUDECLAW_CRON_TOPE_USD: '5', CLAUDECLAW_CRON_TOPES: 'a=1, hipocampo=12' })).toBe(12)
    expect(topeDe('libre', { CLAUDECLAW_CRON_TOPES: 'libre=0' })).toBe(0)
  })
  it('suma lo de agente (query_usage de hoy) y lo de los scripts (libro del día)', () => {
    const db = base(), dir = tmp(), ahora = Date.now()
    const ins = db.prepare('INSERT INTO query_usage VALUES (?,?,0,0,0,0,?)')
    ins.run('cron:council', 3, ahora); ins.run('cron:council', 9, ahora - 3 * 86400_000); ins.run('chat:x', 50, ahora)
    anotarLibro(dir, { job: 'council', usd: 1.5, origen: 'test' }); anotarLibro(dir, { job: 'otro', usd: 7, origen: 'test' })
    expect(gastoHoy(db, dir, 'council', ahora)).toBeCloseTo(4.5)
  })
  it('al llegar al tope no corre; con tope 0 siempre corre', () => {
    const db = base(), dir = tmp()
    anotarLibro(dir, { job: 'cuartel-cerebro', usd: 6, origen: 'test' })
    expect(puedeCorrer(db, dir, 'cuartel-cerebro', { CLAUDECLAW_CRON_TOPE_USD: '5' }).correr).toBe(false)
    expect(puedeCorrer(db, dir, 'cuartel-cerebro', { CLAUDECLAW_CRON_TOPE_USD: '10' }).correr).toBe(true)
    expect(puedeCorrer(db, dir, 'cuartel-cerebro', { CLAUDECLAW_CRON_TOPES: 'cuartel-cerebro=0' }).correr).toBe(true)
  })
})
