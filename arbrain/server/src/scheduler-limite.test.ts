import { describe, expect, it } from 'vitest'
import { epochEnZona, parseLimitResetEpoch } from './scheduler.js'

// Reloj fijo: sáb 12 dic 2026 22:10 UTC = 16:10 en Ciudad de México (UTC-6, sin horario de verano).
const AHORA = Date.UTC(2026, 11, 12, 22, 10)
const MX = 'America/Mexico_City'
const jitter = (job: string) => { let j = 0; for (const ch of job) j = (j * 31 + ch.charCodeAt(0)) % 1200; return j }
const esperado = (epoch: number, job: string) => epoch + 600 + jitter(job)

describe('parseLimitResetEpoch (14 dic 2026: «resets Dec 13 at 5pm» caía a +2 h)', () => {
  it('entiende el formato con fecha de la cuenta semanal', () => {
    const r = parseLimitResetEpoch("Claude Code returned an error result: You've hit your weekly limit · resets Dec 13 at 5pm (America/Mexico_City)", 'cuartel-cerebro', AHORA)
    expect(r).toBe(esperado(Date.UTC(2026, 11, 13, 23, 0) / 1000, 'cuartel-cerebro'))
  })
  it('entiende el formato sin fecha (hoy o mañana)', () => {
    expect(parseLimitResetEpoch('weekly limit · resets 5pm (America/Mexico_City)', 'x', AHORA)).toBe(esperado(Date.UTC(2026, 11, 12, 23, 0) / 1000, 'x'))
    // 7am ya pasó hoy en Madrid (23:10 allá): es mañana
    expect(parseLimitResetEpoch("You've hit your session limit · resets 7am (Europe/Madrid)", 'x', AHORA)).toBe(esperado(Date.UTC(2026, 11, 13, 6, 0) / 1000, 'x'))
  })
  it('variantes: coma, minutos, día de la semana, sin zona y cambio de año', () => {
    expect(parseLimitResetEpoch('weekly limit · resets Dec 13, 5:30pm (America/Mexico_City)', 'x', AHORA)).toBe(esperado(Date.UTC(2026, 11, 13, 23, 30) / 1000, 'x'))
    expect(parseLimitResetEpoch('weekly limit · resets Sun Dec 13 at 5pm (America/Mexico_City)', 'x', AHORA)).toBe(esperado(Date.UTC(2026, 11, 13, 23, 0) / 1000, 'x'))
    const sinZona = parseLimitResetEpoch('weekly limit · resets Dec 13 at 5pm', 'x', AHORA)
    expect(sinZona).toBe(esperado(Date.UTC(2026, 11, 13, 23, 0) / 1000, 'x'))
    expect(parseLimitResetEpoch('weekly limit · resets Jan 3 at 9am (America/Mexico_City)', 'x', Date.UTC(2026, 11, 30, 12))).toBe(esperado(Date.UTC(2027, 0, 3, 15, 0) / 1000, 'x'))
  })
  it('null si no es un límite; +2 h si es límite sin hora legible', () => {
    expect(parseLimitResetEpoch('ECONNRESET', 'x', AHORA)).toBeNull()
    expect(parseLimitResetEpoch('weekly limit reached', 'x', AHORA)).toBe(Math.floor(AHORA / 1000) + 7200)
  })
  it('epochEnZona respeta el horario de verano de Madrid', () => {
    expect(epochEnZona(2026, 7, 1, 9, 0, 'Europe/Madrid')).toBe(Date.UTC(2026, 6, 1, 7, 0) / 1000)
    expect(epochEnZona(2026, 1, 1, 9, 0, 'Europe/Madrid')).toBe(Date.UTC(2026, 0, 1, 8, 0) / 1000)
  })
})
