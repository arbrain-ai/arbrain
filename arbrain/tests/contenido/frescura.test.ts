import test from 'node:test'
import assert from 'node:assert/strict'
import { cortesDeSeccion, cuandoCorte, type Frescura } from '../../src/features/contenido/frescura'

const AHORA = Date.parse('2026-12-05T15:30:00Z') // 09:30 en CDMX
const h = (n: number) => new Date(AHORA - n * 36e5).toISOString()
const sup = (id: string, seccion: string, plazo_h: number | null, corte: string | null) =>
  ({ id, nombre: id, seccion, rutina: 'r', cada: 'cada 30 min', plazo_h, fuente: 'f', corte })

test('la fecha de corte se dice en corto y en hora de México', () => {
  assert.equal(cuandoCorte('2026-12-05T15:08:00Z', AHORA), 'hoy 09:08')
  assert.equal(cuandoCorte('2026-12-05T03:30:00Z', AHORA), 'ayer 21:30')
  assert.equal(cuandoCorte('2026-11-19', AHORA), '18 nov') // solo fecha = medianoche UTC = 18 nov en CDMX
  assert.equal(cuandoCorte(null, AHORA), 'sin fecha')
})

test('cada sección ve su corte y el aviso si se pasó de su plazo; sin fecha es vencida', () => {
  const f: Frescura = { generado: h(0.2), superficies: [sup('radar', 'radar', 2, h(0.4)), sup('sensor', 'radar', 8, h(30)), sup('ideas', 'ideas', 14, null), sup('buscar', 'buscar', null, null)] }
  const r = cortesDeSeccion(f, 'radar', AHORA)
  assert.equal(r.vigia, null)
  assert.deepEqual(r.cortes.map(c => [c.id, c.vencida]), [['radar', false], ['sensor', true]])
  assert.match(r.cortes[0].texto, /^corte hoy 09:0\d · cada 30 min$/)
  assert.match(r.cortes[1].aviso!, /se pasó de su plazo: su último corte es de hace 30 h/)
  assert.match(cortesDeSeccion(f, 'ideas', AHORA).cortes[0].aviso!, /no tiene fecha de corte/)
  assert.deepEqual(cortesDeSeccion(f, 'buscar', AHORA).cortes.map(c => c.vencida), [false])
})

test('si el vigilante dejó de correr, se dice; si nunca corrió, también', () => {
  const f: Frescura = { generado: h(5), superficies: [sup('radar', 'radar', 2, h(5))] }
  assert.match(cortesDeSeccion(f, 'radar', AHORA).vigia!, /desde hace 5 h/)
  assert.match(cortesDeSeccion(null, 'radar', AHORA).vigia!, /aún no corre/)
})
