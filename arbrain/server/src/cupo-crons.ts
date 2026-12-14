/**
 * Cupo de los crons (frente B de la corrección del regulador, 14 dic 2026; auditoría 04 A04-02).
 *
 * El chat de Daniel tiene prioridad: los crons corren en la cuenta alterna (`CLAUDECLAW_CRON_ACCOUNT=bro`, la carpeta
 * de `cuentas-alternas.ts`) y cada cron tiene un tope diario a precio de lista. Al llegar al tope, el cron no corre más ese
 * día: su pestaña dice por qué y la bitácora lo anota; a Daniel no le llega nada.
 *
 *  - Lo que gastan los crons de agente sale de `query_usage` (`cron:<id>`, lo escribe el scheduler).
 *  - Lo que gastan los scripts que llaman a `claude -p` por dentro (cuartel, laboratorios, juego) lo anota
 *    `scripts/ht/llm_suscripcion.py` en el libro del día (`store/cupo/crons-AAAA-MM-DD.jsonl`), con el
 *    `CLAUDECLAW_JOB_ID` y el tope que el scheduler le pasa por entorno; ese script también frena solo al llegar.
 *
 * Topes: `CLAUDECLAW_CRON_TOPE_USD` (por defecto 20 USD de lista al día por cron) y `CLAUDECLAW_CRON_TOPES`
 * (`job=usd,job2=usd`) para los que necesitan otro. `0` = sin tope para ese job.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'

export const TOPE_DEFAULT_USD = 20

export function topeDe(jobId: string, env: Record<string, string | undefined>): number {
  for (const par of (env.CLAUDECLAW_CRON_TOPES ?? '').split(',')) {
    const [j, v] = par.split('=').map(s => s?.trim())
    if (j === jobId && v && Number.isFinite(Number(v))) return Number(v)
  }
  const d = Number(env.CLAUDECLAW_CRON_TOPE_USD)
  return env.CLAUDECLAW_CRON_TOPE_USD && Number.isFinite(d) ? d : TOPE_DEFAULT_USD
}

/** Día civil local del servidor (Ciudad de México en el Studio), AAAA-MM-DD. */
export const diaLocal = (ms = Date.now()) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const inicioDelDia = (ms = Date.now()) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }

export const libroDelDia = (dir: string, ms = Date.now()) => join(dir, `crons-${diaLocal(ms)}.jsonl`)

/** Suma del libro del día para un job (lo que anotan los scripts con `claude -p`). */
export function gastoLibro(dir: string, jobId: string, ms = Date.now()): number {
  const f = libroDelDia(dir, ms)
  if (!existsSync(f)) return 0
  let total = 0
  for (const linea of readFileSync(f, 'utf8').split('\n')) {
    if (!linea.trim()) continue
    try { const e = JSON.parse(linea) as { job?: string; usd?: number }; if (e.job === jobId && typeof e.usd === 'number') total += e.usd } catch { /* línea rota: no cuenta */ }
  }
  return total
}

export function anotarLibro(dir: string, e: { job: string; usd: number; origen: string; tokens?: number }, ms = Date.now()): void {
  try {
    mkdirSync(dir, { recursive: true })
    appendFileSync(libroDelDia(dir, ms), JSON.stringify({ ts: new Date(ms).toISOString(), ...e }) + '\n')
  } catch { /* el libro nunca tumba un cron */ }
}

/** Gasto de hoy de un job: crons de agente (query_usage) + scripts (libro). */
export function gastoHoy(db: Database.Database, dir: string, jobId: string, ms = Date.now()): number {
  let agente = 0
  try {
    const r = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM query_usage WHERE session_key = ? AND created_at >= ?')
      .get(`cron:${jobId}`, inicioDelDia(ms)) as { usd: number } | undefined
    agente = r?.usd ?? 0
  } catch { /* sin tabla (pruebas, base nueva): cuenta cero */ }
  return agente + gastoLibro(dir, jobId, ms)
}

export interface Veredicto { correr: boolean; gasto: number; tope: number }
export function puedeCorrer(db: Database.Database, dir: string, jobId: string, env: Record<string, string | undefined>, ms = Date.now()): Veredicto {
  const tope = topeDe(jobId, env)
  const gasto = gastoHoy(db, dir, jobId, ms)
  return { correr: tope <= 0 || gasto < tope, gasto, tope }
}
