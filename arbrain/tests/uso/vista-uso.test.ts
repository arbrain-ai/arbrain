import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { limitesDeRespuesta } from '../../src/features/chat/lib/limites-plan'
import { CUENTAS_USO, cuentasParaUso, filaDeUso, motorDeCuenta, resumenDeTarjeta, tarjetaDeUso, tokensDeSubagentes } from '../../src/features/uso/vista-uso'

test('Uso abarca las suscripciones del dueño aunque el selector oculte Codex y respeta la edición cliente', () => {
  const opciones = [{ id: 'default', label: 'Principal' }, { id: 'bro', label: 'Segunda' }, { id: 'deepseek', label: 'API' }]
  const cuentas = cuentasParaUso(false, opciones)
  assert.deepEqual(cuentas.map(c => c.id), ['default', 'bro', 'codex', 'yt'])
  assert.deepEqual(cuentas.map(c => c.label), ['Principal', 'Segunda', 'codex', 'yt'])
  assert.deepEqual(cuentasParaUso(true, cuentas).map(c => c.id), ['default', 'codex'])
  assert.equal(tarjetaDeUso({ id: 'codex', label: 'codex' }, { ausente: true }), null)
})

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

test('sin dato honesto: available:false pinta las dos ventanas en «sin dato», sin barra, sin reinicio, sin propagar el error del proceso', () => {
  const l = limitesDeRespuesta({ ...real, account: 'yt', engine: 'codex', plan: null, available: false, reason: 'La cuenta no tiene sesión.', windows: [] })
  const t = tarjetaDeUso({ id: 'yt', label: 'yt' }, { limits: l }, ahora, ZONA)!
  assert.equal(t.titulo, 'Codex')
  assert.equal(t.detalle, 'yt')
  assert.deepEqual(t.filas.map(f => [f.etiqueta, f.valor, f.pct, f.ancho, f.reinicio]), [
    ['Ventana de 5 h', 'sin dato', null, 0, null],
    ['Semanal', 'sin dato', null, 0, null],
  ])
  assert.match(t.nota ?? '', /no reportó/)
  assert.equal(t.actualizado, null)
  // Sin motivo del proveedor, una frase propia; nunca un cero.
  const sinMotivo = tarjetaDeUso({ id: 'codex', label: 'codex' }, { limits: { ...l, account: 'codex', reason: null } }, ahora)!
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
  const tope = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: limitesDeRespuesta({ ...real, reached: 'Ventana de 5 h', windows: [{ ...real.windows[0], percent: 100 }] }) }, ahora)!
  assert.equal(tope.alcanzado, 'Límite alcanzado: Ventana de 5 h.')
  // Codex reporta un código, no una ventana: no se le enseña la jerga.
  assert.equal(tarjetaDeUso({ id: 'codex', label: 'codex' }, { limits: limitesDeRespuesta({ ...real, account: 'codex', engine: 'codex', source: 'codex-rate-limits', reached: 'rate_limit_reached' }) }, ahora)!.alcanzado, 'Límite alcanzado.')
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

test('cada período vence por separado, sin arrastrar barra, alerta o reinicio', () => {
  const limits = limitesDeRespuesta({ ...real, reached: 'Ventana de 5 h', windows: [
    { ...real.windows[0], percent: 100, resetsAt: ahora.toISOString() },
    { ...real.windows[1], percent: 0 },
    { id: 'weekly_scoped:2', label: 'Semanal · Sonnet', windowMinutes: 10080, percent: 21, resetsAt: null },
  ] })
  const t = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits }, ahora, ZONA)!
  assert.deepEqual(t.filas.map(f => [f.etiqueta, f.pct, f.reinicio]), [
    ['Ventana de 5 h', null, null], ['Semanal', 0, 'Reinicia dom 17:00'], ['Semanal · Sonnet', 21, null],
  ])
  assert.equal(t.alcanzado, null)
})

test('Codex con solo ventana semanal conserva alcance y período incluso al caducar', () => {
  const cuenta = { id: 'yt', label: 'yt' }
  const limits = limitesDeRespuesta({ ...real, account: 'yt', engine: 'codex', source: 'codex-rate-limits',
    windows: [{ ...real.windows[1], id: 'codex:primary' }] })
  const ver = (ms: number) => tarjetaDeUso(cuenta, { limits }, new Date(+ahora + ms), ZONA)!
  assert.deepEqual(ver(0).filas.map(f => [f.id, f.etiqueta, f.pct]), [['codex:primary', 'Semanal', 66]])
  const vencida = ver(90_000)
  assert.deepEqual(vencida.filas.map(f => [f.etiqueta, f.pct, f.reinicio]), [['Semanal', null, null]])
  assert.match(vencida.actualizado!, /hace/)
  assert.doesNotMatch(vencida.titulo, /Max/)
})

test('no se presta una lectura entre cuentas, motores ni fechas inválidas', () => {
  for (const cambio of [{ account: 'bro' }, { engine: 'codex' }, { observedAt: undefined },
    { observedAt: 'invalida' }, { observedAt: '2035-01-01T00:00:00Z' }]) {
    const limits = limitesDeRespuesta({ ...real, ...cambio, reached: 'rate_limit_reached' })
    const t = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits }, ahora)!
    assert.equal(t.titulo, 'Claude')
    assert.ok(t.filas.every(f => f.pct === null && !f.reinicio))
    assert.equal(t.alcanzado, null)
    assert.doesNotMatch(t.actualizado ?? '', /ahora|NaN/)
  }
})

// 20 dic 2026 (estudio de Uso): la tarjeta se lee de un vistazo. Solo presentación.
test('resumen de la tarjeta: el límite más alto, el reinicio una sola vez si coincide y lo no reportado aparte', () => {
  const dos = { ...real, windows: [
    { id: 'weekly_all', label: 'Semanal', percent: 91, resetsAt: '2026-10-03T04:38:00.000Z', windowMinutes: 10080 },
    { id: 'weekly_big', label: 'Semanal · Modelo grande', percent: 20, resetsAt: '2026-10-03T04:38:00.000Z', windowMinutes: 10080 },
    { id: 'session', label: 'Ventana de 5 h', percent: null, resetsAt: null, windowMinutes: 300 },
  ] }
  const t = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: limitesDeRespuesta(dos) }, ahora, ZONA)!
  const r = resumenDeTarjeta(t)
  assert.deepEqual(r.medidas.map(f => f.id), ['weekly_all', 'weekly_big'])
  assert.equal(r.peor?.id, 'weekly_all')
  assert.equal(r.cerca, 'weekly_all', '91 % está cerca del tope')
  assert.equal(r.reinicioComun, r.medidas[0].reinicio, 'las dos reinician igual: se dice una vez')
  assert.deepEqual(r.faltantes.map(f => [f.id, f.valor, f.pct]), [['session', 'sin dato', null]], 'sin dato nunca es cero')
})

test('resumen de la tarjeta: reinicios distintos se quedan cada uno en su fila y un uso bajo no marca nada', () => {
  const t = tarjetaDeUso({ id: 'default', label: 'Tú' }, { limits: limitesDeRespuesta(real) }, ahora, ZONA)!
  const r = resumenDeTarjeta(t)
  assert.equal(r.reinicioComun, null)
  assert.equal(r.peor?.id, 'weekly_all')
  assert.equal(r.cerca, null, '66 % todavía no avisa')
  assert.deepEqual(resumenDeTarjeta({ filas: [] }), { medidas: [], faltantes: [], peor: null, cerca: null, reinicioComun: null })
})
