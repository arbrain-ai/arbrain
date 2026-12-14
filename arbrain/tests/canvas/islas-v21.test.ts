import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { ESQUEMA_RECETA, leerReceta } from '../../src/features/canvas/islas/receta'
import { prepararIsla } from '../../src/features/canvas/islas/modelo'
import { leerFuente, type UrlsApp } from '../../src/features/canvas/islas/fuentes'
import { prepararBloque } from '../../src/features/canvas/islas/bloques/esquemas'
import { agendaDe, anilloFoco, civilYHora, focoDe, semanaDe } from '../../src/features/canvas/islas/bloques/v21'
import { PINTORES } from '../../src/features/canvas/islas/bloques/pintar'

// Mapa v21 «Sistema nervioso» (30 nov 2026): el foco y el calendario real como bloques vivos del lienzo.

const URLS: UrlsApp = { cohorte: '/c', finanzas: '/f', rutinas: '/r', trabajos: '/t', marketing: '/m', comprador: '/co', embudo: '/e', marcador: '/ml', bi: '/api/bi', bandeja: '/d', mrr: '/mrr', agenda: '/api/planning?x' }
const CTX = { directo: false, cliente: false }
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

test('fuente foco · cuenta solo largos públicos de la semana y del mes; sin marcador no inventa un 0', async () => {
  const videos = [
    { id: 'a', titulo: 'Largo de hoy', publicado: hoy, estado: 'publico', tipo: 'largo' },
    { id: 'b', titulo: 'Un corto', publicado: hoy, estado: 'publico', tipo: 'corto' },
    { id: 'c', titulo: 'Programado', publicado: hoy, estado: 'programado', tipo: 'largo' },
  ]
  const l = await leerFuente('foco', URLS, CTX, async url => { assert.equal(url, '/ml'); return { data: { activo: true, estado: 'ok', videos } } })
  assert.equal(l.estado, 'ok')
  const f = focoDe(l)!
  assert.equal(f.semana.hechos, 1); assert.equal(f.semana.meta, 3); assert.equal(f.mes.meta, 12)
  const apagado = await leerFuente('foco', URLS, CTX, async () => ({ data: { activo: false } }))
  assert.equal(apagado.estado, 'sin-dato'); assert.equal(focoDe(apagado), null)
  const cliente = await leerFuente('foco', URLS, { directo: false, cliente: true }, async () => { throw new Error('no debía pedir') })
  assert.equal(cliente.estado, 'sin-dato')
})

test('fuente agenda · los eventos de la semana, ordenados y sin emoji inicial; sin URL no se pide', async () => {
  const events = [
    { id: '2', title: '🎬 Grabar', start: `${hoy}T09:00:00-06:00`, end: `${hoy}T11:00:00-06:00`, allDay: false },
    { id: '1', title: 'Gym', start: `${hoy}T07:00:00-06:00`, end: `${hoy}T08:00:00-06:00`, allDay: false },
  ]
  const l = await leerFuente('agenda', URLS, CTX, async url => { assert.equal(url, '/api/planning?x'); return { data: { events } } })
  const a = agendaDe(l)!
  assert.deepEqual(a.eventos.map(e => e.titulo), ['Gym', 'Grabar'])
  const sinUrl = await leerFuente('agenda', { ...URLS, agenda: undefined }, CTX, async () => { throw new Error('no debía pedir') })
  assert.equal(sinUrl.estado, 'sin-dato')
  const col = semanaDe(a).find(c => c.hoy)!
  assert.equal(col.bloques.length, 2)
  assert.equal(col.bloques[1].h0, 9); assert.equal(col.bloques[1].h1, 11)
  assert.equal(semanaDe(a).length, 7)
})

test('foco · el anillo: 3 arcos y 12 marcas; el siguiente lugar es el que toca; sin dato no hay siguiente', () => {
  const f = { semana: { hechos: 1, meta: 3 }, mes: { hechos: 5, meta: 12, nombre: 'diciembre' } }
  const { arcos, marcas } = anilloFoco(f)
  assert.equal(arcos.length, 3); assert.equal(marcas.length, 12)
  assert.deepEqual(arcos.map(a => a.lleno), [true, false, false]); assert.deepEqual(arcos.map(a => a.siguiente), [false, true, false])
  assert.equal(marcas.filter(m => m.lleno).length, 5)
  const vacio = anilloFoco(null)
  assert.ok(vacio.arcos.every(a => !a.lleno && !a.siguiente))
  assert.equal(civilYHora('2026-12-01T09:30:00-06:00')!.hora, 9.5)
})

test('bloques foco y calendario · se validan, declaran sus fuentes y destinos; la receta sin placa se conserva', () => {
  const f = prepararBloque('foco', { fuente: 'foco', botones: [{ texto: 'Tu canal', destino: 'panel:contenido' }] })
  assert.equal(prepararBloque('foco', {}).ok, false, 'sin fuente no se pinta')
  assert.ok(f.ok)
  const c = prepararBloque('calendario', { modo: 'habits', boton: { texto: 'Abrir el calendario completo', destino: 'panel:calendario', estilo: 'oro' } })
  assert.ok(c.ok && c.tipo === 'calendario' && (c.p as { modo: string }).modo === 'habits')
  assert.equal(prepararBloque('calendario', { modo: 'otro' }).ok, false, 'un modo que no existe no se inventa')
  const r = leerReceta({ esquema: ESQUEMA_RECETA, id: 'foco', placa: false, ancho: 1000, alto: 1100, rejilla: { columnas: 1, fila: 1000, hueco: 0, margen: 0 },
    bloques: [{ tipo: 'foco', fuente: 'foco', en: [0, 0, 1, 1], botones: [{ texto: 'Tu canal', destino: 'panel:contenido' }] }] })
  assert.ok(r.ok && r.receta.placa === false)
  const i = prepararIsla({ esquema: ESQUEMA_RECETA, id: 'mi-tiempo', ancho: 1000, alto: 1600, rejilla: { columnas: 1, fila: 1500, hueco: 0, margen: 30 },
    bloques: [{ tipo: 'calendario', modo: 'week', en: [0, 0, 1, 1], titulo: 'Mi tiempo', boton: { texto: 'Abrir el calendario completo', destino: 'panel:calendario' } }] })
  assert.ok(i.ok)
  if (i.ok) { assert.deepEqual(i.isla.fuentes, ['agenda']); assert.equal(i.isla.bloques[0].ok, true) }
  assert.equal(typeof PINTORES.foco, 'function'); assert.equal(typeof PINTORES.calendario, 'function')
})
