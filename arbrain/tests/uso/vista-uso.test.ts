import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { limitesDeRespuesta } from '../../src/features/chat/lib/limites-plan'
import { CUENTAS_USO, filaDeUso, motorDeCuenta, tarjetaDeUso, tokensDeSubagentes } from '../../src/features/uso/vista-uso'

// Forma real de GET /limits (la misma que tests/chat/limites-plan.test.ts).
const real = { account: 'default', engine: 'claude', plan: 'Max', reached: null, observedAt: '2026-10-02T22:28:00.000Z', source: 'claude-usage', available: true, reason: null,
  windows: [
    { id: 'session', label: 'Ventana de 5 h', percent: 4.4, resetsAt: '2026-10-02T23:10:00.164639+00:00', windowMinutes: 300 },
    { id: 'weekly_all', label: 'Semanal', percent: 66, resetsAt: '2026-10-04T23:00:00.164668+00:00', windowMinutes: 10080 },
  ] }
const ahora = new Date('2026-10-02T22:28:00.000Z')
const ZONA = 'America/Mexico_City'

test('cuentas con suscripción: las cuatro, cada una con su motor', () => {
  assert.deepEqual([...CUENTAS_USO], ['default', 'bro', 'codex', 'yt'])
  assert.deepEqual(CUENTAS_USO.map(motorDeCuenta), ['claude', 'claude', 'codex', 'codex'])
})

test('porcentaje: redondeado, <1 % para lo mínimo, barra con ancho visible y semáforo', () => {
  const f = filaDeUso({ id: 's', label: 'Ventana de 5 h', percent: 4.4, resetsAt: null }, ahora)
  assert.equal(f.valor, '4 % usado')
  assert.equal(f.ancho, 4.4)
  assert.equal(f.nivel, 'ok')
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 0.3, resetsAt: null }, ahora).valor, '<1 % usado')
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 0.3, resetsAt: null }, ahora).ancho, 2)
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 0, resetsAt: null }, ahora).ancho, 0)
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 75, resetsAt: null }, ahora).nivel, 'aviso')
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 140, resetsAt: null }, ahora).valor, '100 % usado')
  assert.equal(filaDeUso({ id: 's', label: 'x', percent: 95, resetsAt: null }, ahora).nivel, 'alto')
})

test('reinicio: hora y cuenta regresiva bajo 24 h; día y hora más allá', () => {
  const t = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: limitesDeRespuesta(real) }, ahora, ZONA)!
  assert.equal(t.titulo, 'Claude Max')
  assert.equal(t.detalle, null)
  assert.deepEqual(t.filas.map(f => [f.etiqueta, f.valor, f.reinicio]), [
    ['Ventana de 5 h', '4 % usado', 'Reinicia 17:10 · en 43 min'],
    ['Semanal', '66 % usado', 'Reinicia dom 17:00'],
  ])
  assert.equal(t.nota, null)
  assert.equal(t.actualizado, 'Actualizado ahora')
})

test('sin dato honesto: available:false pinta las dos ventanas en «sin dato», sin barra, sin reinicio, con el motivo', () => {
  const l = limitesDeRespuesta({ ...real, account: 'yt', engine: 'codex', plan: null, available: false, reason: 'La cuenta no tiene sesión.', windows: [] })
  const t = tarjetaDeUso({ id: 'yt', label: 'yt' }, { limits: l }, ahora, ZONA)!
  assert.equal(t.titulo, 'Codex')
  assert.equal(t.detalle, 'yt')
  assert.deepEqual(t.filas.map(f => [f.etiqueta, f.valor, f.pct, f.ancho, f.reinicio]), [
    ['Ventana de 5 h', 'sin dato', null, 0, null],
    ['Semanal', 'sin dato', null, 0, null],
  ])
  assert.equal(t.nota, 'La cuenta no tiene sesión.')
  assert.equal(t.actualizado, null)
  // Sin motivo del proveedor, una frase propia; nunca un cero.
  const sinMotivo = tarjetaDeUso({ id: 'codex', label: 'codex' }, { limits: { ...l, reason: null } }, ahora)!
  assert.equal(sinMotivo.detalle, null)
  assert.match(sinMotivo.nota ?? '', /no reportó/)
  // Una ventana disponible pero sin % también dice «sin dato».
  const parcial = limitesDeRespuesta({ ...real, windows: [{ ...real.windows[0], percent: null }, real.windows[1]] })
  assert.equal(tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: parcial }, ahora)!.filas[0].valor, 'sin dato')
})

test('consultando, error y oculto', () => {
  const c = tarjetaDeUso({ id: 'bro', label: 'bro-claude' }, null, ahora)!
  assert.equal(c.consultando, true)
  assert.equal(c.detalle, 'bro-claude')
  assert.deepEqual(c.filas.map(f => f.valor), ['sin dato', 'sin dato'])
  assert.equal(tarjetaDeUso({ id: 'bro', label: 'bro-claude' }, { error: 'Sin respuesta del servidor' }, ahora)!.nota, 'Sin respuesta del servidor')
  assert.equal(tarjetaDeUso({ id: 'default', label: 'Tú' }, { oculto: true }, ahora), null)
  const tope = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: limitesDeRespuesta({ ...real, reached: 'Ventana de 5 h' }) }, ahora)!
  assert.equal(tope.alcanzado, 'Límite alcanzado: Ventana de 5 h.')
  // Codex reporta un código, no una ventana: no se le enseña la jerga.
  assert.equal(tarjetaDeUso({ id: 'codex', label: 'codex' }, { limits: limitesDeRespuesta({ ...real, engine: 'codex', reached: 'rate_limit_reached' }) }, ahora)!.alcanzado, 'Límite alcanzado.')
})

test('tokens de subagentes de hoy: la cifra del Taller o nada', () => {
  const s = tokensDeSubagentes({ paralelo: { vivos: 1, max: 4 }, tokens: { hoy: 1_250_000, max: 5_000_000, sinMedir: 2 } })!
  assert.equal(s.valor, '1.3 M de 5 M')
  assert.equal(s.pct, 25)
  assert.equal(s.sinMedir, '2 sin medir')
  assert.equal(tokensDeSubagentes({ tokens: { hoy: 0, max: 5_000_000, sinMedir: 0 } })!.sinMedir, null)
  assert.equal(tokensDeSubagentes(null), null)
  assert.equal(tokensDeSubagentes({ paralelo: { vivos: 0, max: 4 } }), null)
  assert.equal(tokensDeSubagentes({ tokens: { hoy: 10, max: 0 } }), null)
})
