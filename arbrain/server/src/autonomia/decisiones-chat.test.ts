import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { Confirmaciones, VIDA_APROBACION_COLA_MS } from '../cliente/confirmaciones.js'
import { debeSonarTarjeta, resumenDecisiones, MARGEN_PUSH_MS } from './bandeja.js'
import { instanteDeHoraCivil, diaCivil } from '../zona.js'

// 14 dic 2026 (auditoría del regulador, frente A): las decisiones se contestan en el chat, un sí nunca caduca y lo que se
// hizo por otra vía se cierra con su evidencia.
const nueva = (reloj: { t: number }) => new Confirmaciones(new Database(':memory:'), () => reloj.t)
const pedir = (s: Confirmaciones, titulo: string, extra: Record<string, unknown> = {}) => s.pedir({ origen: 'agente', tipo: 'decision', categoria: 'pagar', creadaPor: 'peticion', enCola: true, titulo, resumen: titulo, huella: `d:${titulo}`, recomienda: 'si', recomendacion: 'cuesta poco y lo pediste', ...extra } as never)

describe('un sí nunca caduca', () => {
  it('una decisión aprobada que nadie usó pasa a «Sí sin ejecutar», no a vencida (y ya no autoriza manos sola)', () => {
    const reloj = { t: Date.parse('2026-12-14T15:00:00Z') }
    const s = nueva(reloj)
    const c = pedir(s, 'Comprar arbrain.app')
    expect(s.resolver(c.id, 'permitir').ok).toBe(true)
    reloj.t += VIDA_APROBACION_COLA_MS + 60_000
    expect(s.get(c.id)!.estado).toBe('sin_ejecutar')
    expect(s.sinEjecutar().map(x => x.id)).toEqual([c.id])
    expect(s.usarDecision(c.id, 'pagar')).toBeNull()
  })
  it('los «sí» viejos que el plazo dejó vencidos vuelven a «Sí sin ejecutar» al arrancar', () => {
    const db = new Database(':memory:')
    const reloj = { t: Date.parse('2026-11-20T15:00:00Z') }
    let s = new Confirmaciones(db, () => reloj.t)
    const c = pedir(s, 'Publicar el video de Fable', { categoria: 'publicar' })
    s.resolver(c.id, 'permitir')
    db.prepare(`UPDATE confirmaciones SET estado = 'vencida' WHERE id = ?`).run(c.id)
    s = new Confirmaciones(db, () => reloj.t)
    expect(s.get(c.id)!.estado).toBe('sin_ejecutar')
  })
})

describe('responder desde el chat y cerrar con evidencia', () => {
  it('responder exige la cita y deja la cita como comentario; sirve también para una vencida', () => {
    const reloj = { t: Date.parse('2026-12-14T15:00:00Z') }
    const s = nueva(reloj)
    const c = pedir(s, 'Mandarle a Fulano el resumen', { categoria: 'enviar' })
    expect(s.responder(c.id, 'si', { cita: '' })).toMatchObject({ ok: false, status: 400 })
    reloj.t += 49 * 3_600_000
    expect(s.get(c.id)!.estado).toBe('vencida')
    const r = s.responder(c.id, 'si', { cita: 'sí, mándaselo' })
    expect(r.ok && r.confirmacion).toMatchObject({ estado: 'sin_ejecutar', respuesta: 'si', comentario: 'Dicho en el chat: «sí, mándaselo»' })
    const abierta = pedir(s, 'Mandarle a Mengano el resumen', { categoria: 'enviar' })
    expect(s.responder(abierta.id, 'si', { cita: 'va' })).toMatchObject({ ok: true, confirmacion: { estado: 'permitida', respuesta: 'si' } })
    const n = pedir(s, 'Pagar el dominio')
    expect(s.responder(n.id, 'no', { cita: 'no, espérate' })).toMatchObject({ ok: true, confirmacion: { estado: 'rechazada', respuesta: 'no' } })
  })
  it('cerrar marca hecha u obsoleta con su texto, nunca reabre un no, y saca la tarjeta del resumen', () => {
    const reloj = { t: Date.parse('2026-12-14T15:00:00Z') }
    const s = nueva(reloj)
    const a = pedir(s, 'Publicar Arbrain v0.2.24', { categoria: 'publicar' })
    s.resolver(a.id, 'permitir')
    reloj.t += VIDA_APROBACION_COLA_MS + 1
    expect(resumenDecisiones(s, reloj.t).sinEjecutar).toBe(1)
    expect(s.cerrar(a.id, 'hecha', '')).toMatchObject({ ok: false, status: 400 })
    expect(s.cerrar(a.id, 'hecha', 'commit f1daff5ef')).toMatchObject({ ok: true, confirmacion: { estado: 'hecha', cierre: 'commit f1daff5ef' } })
    expect(resumenDecisiones(s, reloj.t)).toMatchObject({ texto: '', sinEjecutar: 0, abiertas: 0 })
    const b = pedir(s, 'Borrar el respaldo viejo', { categoria: 'borrar' })
    s.resolver(b.id, 'rechazar')
    expect(s.cerrar(b.id, 'hecha', 'lo borré igual')).toMatchObject({ ok: false, status: 409 })
    const c = pedir(s, 'Responderle a Zutano')
    expect(s.cerrar(c.id, 'obsoleta', 'Zutano siguió solo').ok).toBe(true)
  })
})

describe('el resumen de decisiones', () => {
  it('una línea por tarjeta con recomendación, sí o no y su id; aparte los síes sin ejecutar', () => {
    const reloj = { t: Date.parse('2026-12-14T15:00:00Z') }
    const s = nueva(reloj)
    const a = pedir(s, 'Comprar arbrain.app (14.20 USD al año)')
    const b = pedir(s, 'Publicar el video de Fable', { categoria: 'publicar' })
    s.resolver(b.id, 'permitir')
    reloj.t += VIDA_APROBACION_COLA_MS + 1
    const r = resumenDecisiones(s, reloj.t)
    expect(r).toMatchObject({ abiertas: 1, sinEjecutar: 1 })
    expect(r.texto).toContain(`Comprar arbrain.app (14.20 USD al año). Recomiendo sí: cuesta poco y lo pediste. ¿Sí o no? [${a.id}]`)
    expect(r.texto).toContain(`· Publicar el video de Fable [${b.id}]`)
    expect(resumenDecisiones(nueva({ t: reloj.t })).texto).toBe('')
  })
  it('una pregunta no lleva punto extra ni la recomendación doble punto (página del lunes, 14 dic)', () => {
    const reloj = { t: Date.parse('2026-12-14T15:00:00Z') }
    const s = nueva(reloj)
    const a = s.pedir({ origen: 'agente', tipo: 'decision', categoria: 'otra', creadaPor: 'peticion', enCola: true, titulo: 'Página del lunes: ¿Grabas esta semana?', resumen: 'x', recomienda: 'si', recomendacion: 'te funciona (5 de 8, 62%).', huella: 'decision:lunes' })
    expect(resumenDecisiones(s, reloj.t).texto).toContain(`· Página del lunes: ¿Grabas esta semana? Recomiendo sí: te funciona (5 de 8, 62%). ¿Sí o no? [${a.id}]`)
  })
})

describe('qué tarjeta suena en el teléfono', () => {
  const zona = 'America/Mexico_City'
  const hoy = '2026-12-14', ahora = instanteDeHoraCivil(hoy, 9, 0, zona)
  const tarjeta = (o: Record<string, unknown>) => ({ id: 'cf_000000000000', estado: 'en_cola', tipo: 'decision', categoria: 'enviar', origen: 'agente', resumen: 'x', titulo: 'x', creadaPor: 'peticion', creada: ahora, expira: ahora + 48 * 3_600_000, ...o }) as never
  it('solo lo irreversible que vence hoy con al menos una hora de margen', () => {
    expect(debeSonarTarjeta(tarjeta({ expira: instanteDeHoraCivil(hoy, 13, 0, zona) }), ahora, zona)).toBe(true)
    expect(debeSonarTarjeta(tarjeta({}), ahora, zona)).toBe(false) // sin hora: al resumen
    expect(debeSonarTarjeta(tarjeta({ categoria: 'otra', expira: instanteDeHoraCivil(hoy, 13, 0, zona) }), ahora, zona)).toBe(false)
    expect(debeSonarTarjeta(tarjeta({ expira: ahora + MARGEN_PUSH_MS - 1 }), ahora, zona)).toBe(false)
    const manana = instanteDeHoraCivil('2026-12-15', 13, 0, zona)
    expect(diaCivil(manana, zona)).toBe('2026-12-15')
    expect(debeSonarTarjeta(tarjeta({ expira: manana }), ahora, zona)).toBe(false)
    expect(debeSonarTarjeta(tarjeta({ tipo: 'permiso', expira: instanteDeHoraCivil(hoy, 13, 0, zona) }), ahora, zona)).toBe(false)
  })
})
