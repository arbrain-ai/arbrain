import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { RespuestaConsulta } from '../../src/features/bi/modelo'
import { cierre, fechaMX, libro, registrar } from '../../src/features/negocio/decada'
import { leerDecada } from '../../src/features/negocio/decada-servidor'

const base = fileURLToPath(new URL('../../../', import.meta.url))

test('la vista privada se niega en cliente, en directo y sin raíz', async () => {
  assert.equal(await leerDecada(base, true), null)
  assert.equal(await leerDecada(null, false), null)
  const previo = process.env.ARBRAIN_EDICION
  try {
    process.env.ARBRAIN_EDICION = 'cliente'
    assert.equal(await leerDecada(base, false), null)
  } finally {
    if (previo === undefined) delete process.env.ARBRAIN_EDICION
    else process.env.ARBRAIN_EDICION = previo
  }
})

test('el plan privado y el sistema se leen por separado, sin proyectar archivos completos', async t => {
  if (!existsSync(base + '.claude/plan/decada.json')) return t.skip('Sin plan privado')
  const datos = await leerDecada(base, false)
  assert.ok(datos?.gobierno && datos.mapa)
  assert.equal(datos.propuesta.capacidades.length, 6)
  assert.equal(datos.propuesta.etapas.length, 4)
  assert.ok(datos.gobierno.s5.juego_infinito.fecha)
  assert.ok(!('preguntas' in datos.gobierno))
  assert.ok(!('ejecutores' in datos.mapa))
  if (!datos.corte) {
    assert.equal(datos.show, null)
    assert.equal(datos.escuela, null)
  }
})

test('BI toma el cierre pedido y conserva ceros, avisos, huecos y procedencia', () => {
  const r: RespuestaConsulta = {
    ok: true, consulta: 'clics', ventana: 7, hasta: '2026-03-02', leidoEn: '2026-03-03T10:00:00Z',
    datos: { forma: 'serie', puntos: [{ fecha: '2026-03-01', valor: 13 }, { fecha: '2026-03-02', valor: null }] },
  }
  assert.equal(cierre(r, 'clics')?.valor, null)
  assert.equal(cierre({ ...r, hasta: '2026-03-03' }, 'clics')?.valor, null)
  assert.equal(cierre(r, 'mrr'), null)
  assert.equal(cierre({ ...r, simulado: true }, 'clics'), null)
  assert.equal(cierre({ ...r, hasta: 'ayer' }, 'clics'), null)
  r.datos = { forma: 'serie', puntos: [{ fecha: '2026-03-02', valor: 0 }] }
  assert.deepEqual(cierre({ ...r, aviso: 'Retraso' }, 'clics'), { fecha: r.hasta, valor: 0, aviso: 'Retraso' })
})

function ejemplo() {
  const form = new FormData()
  for (const campo of ['decision', 'pronostico', 'base', 'fuente', 'refutacion', 'evidencia', 'observado', 'aprendizaje']) form.set(campo, campo)
  form.set('cierre', '2026-12-18')
  return form
}

test('pronóstico previo, cierre en CDMX y aprendizaje sin alterar la decisión', () => {
  const a = new Date('2026-12-18T05:59:00Z')
  const b = new Date('2026-12-18T06:00:00Z')
  assert.equal(fechaMX(a), '2026-12-17')
  const form = ejemplo()
  const antes = registrar([], form, a)
  const { id } = antes[0]
  assert.equal(antes[0].resultado, undefined)
  assert.throws(() => registrar(antes, form, a, id))
  form.set('pronostico', 'cambio retrospectivo')
  const despues = registrar(antes, form, b, id)
  assert.equal(despues[0].pronostico, 'pronostico')
  assert.equal(despues[0].resultado?.fecha, b.toISOString())
  assert.equal(antes[0].resultado, undefined)
  assert.throws(() => registrar(despues, form, b, id))
  assert.deepEqual(libro.parse(JSON.parse(JSON.stringify(despues))), despues)
})

test('no se acepta una predicción retroactiva, fecha inexistente ni base vacía', () => {
  const fecha = new Date('2026-12-17T12:00:00Z')
  const form = ejemplo()
  for (const dia of ['2026-12-16', '2026-13-01', '']) {
    form.set('cierre', dia)
    assert.throws(() => registrar([], form, fecha))
  }
  form.set('cierre', '2026-12-18')
  form.set('base', '  ')
  assert.throws(() => registrar([], form, fecha))
})
