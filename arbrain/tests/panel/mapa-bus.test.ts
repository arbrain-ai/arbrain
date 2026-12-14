// La app atiende el comando `mapa` del bus (2 dic 2026, CONTRATO §3 de docs/builds/2026-12-02-modelo-del-mundo): con el
// mapa montado aplica la orden y acusa con el resultado y lo que hay en pantalla; sin mapa abre la pestaña Mundo del panel
// PRINCIPAL, espera a que monte y aplica. Corre con la lógica REAL de bus.ts, fijadas.ts y features/mundo/control.ts; el
// globo es un mapa simulado que se registra como lo hace Globo.tsx.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// El navegador mínimo que la tienda real necesita (como tests/cabina/panel-bus-cliente.test.ts).
const mem = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 }
g.sessionStorage = g.localStorage

import { registrarMapa, _reiniciarRegistro, CAPAS, type CapaMundo, type EstadoMapa, type Lugar, type MapaMontado } from '../../src/features/mundo/control'

const pais = (clave: string, nombre: string, en: string, lon: number, lat: number): Lugar => ({ tipo: 'pais', clave, nombre, nombres: [nombre, en, clave], lon, lat, zoom: 4 })
const LUGARES: Lugar[] = [
  pais('KOR', 'Corea del Sur', 'South Korea', 127.8, 36.4), pais('PRK', 'Corea del Norte', 'North Korea', 127.2, 40.1),
  pais('TWN', 'Taiwán', 'Taiwan', 121, 23.7), pais('CHN', 'China', 'China', 103, 35),
  { tipo: 'fisico', clave: 'Península de Corea', nombre: 'Península de Corea', nombres: ['Península de Corea', 'Korean Peninsula'], lon: 127.5, lat: 37.8, zoom: 5, rango: 2 },
]

/** El globo simulado: guarda lo que le piden y responde con su estado, como Globo.tsx. */
function simulado(donde: 'panel' | 'seccion' = 'panel') {
  const log: string[] = []
  let estado: EstadoMapa = {
    donde, modo: '3d', anio: null, centro: { lon: 0, lat: 20 }, zoom: 1.5, inclinacion: 0, rumbo: 0,
    capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, iluminados: [], visibles: { paises: ['China', 'Corea del Sur'], ciudades: ['Seúl'] },
  }
  const m: MapaMontado = {
    donde, rango: () => [1886, 2019], lugares: () => LUGARES,
    volar: async d => { log.push(`volar ${d.lon},${d.lat},${d.zoom}`); estado = { ...estado, centro: { lon: d.lon, lat: d.lat }, zoom: d.zoom ?? estado.zoom } },
    ponerAnio: async a => { log.push(`anio ${a}`); estado = { ...estado, anio: a } },
    iluminar: (claves, nota) => { log.push(`iluminar ${claves.join('+')}${nota ? ` «${nota}»` : ''}`); estado = { ...estado, iluminados: claves.map(c => LUGARES.find(l => l.clave === c)!.nombre) } },
    capas: c => { log.push(`capas ${JSON.stringify(c)}`); estado = { ...estado, capas: { ...estado.capas, ...c } } },
    modo: async x => { log.push(`modo ${x}`); estado = { ...estado, modo: x } },
    estado: () => estado,
  }
  return { m, log }
}

const cmd = (orden: unknown, id = `c-${Math.random().toString(36).slice(2, 8)}`) => ({ id, conversacion: 'conv-mapa', orden })

beforeEach(async () => {
  _reiniciarRegistro()
  mem.clear()
  const { usePanelFijadas } = await import('../../src/features/cabina/panel/fijadas')
  usePanelFijadas.setState({ fijadas: [], orden: [], enVentana: {}, cargado: false } as never)
})

test('la web declara que sabe atender `mapa` (el servidor no le manda nada que no declare)', async () => {
  const { SABE_BUS } = await import('../../src/features/cabina/panel/bus')
  assert.ok(SABE_BUS.includes('mapa'))
  assert.ok(SABE_BUS.includes('editor') && SABE_BUS.includes('conversacion'), 'conserva lo que ya sabía')
})

test('mapa montado: aplica cada orden y acusa con el resultado y lo que hay en pantalla', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { m, log } = simulado(); registrarMapa(m)
  const volar = await atenderMapa(cmd({ que: 'volar', lugar: 'peninsula de corea' }))
  assert.equal(volar.ok, true)
  assert.match(volar.detalle, /^Llegué a Península de Corea\. Ahora: Globo 3D en el panel · fronteras de hoy · centro 37\.8° N, 127\.5° E, zoom 5\.0/)
  assert.deepEqual(volar.abiertas, [], 'no abrió nada: el mapa ya estaba')
  const anio = await atenderMapa(cmd({ que: 'anio', anio: 1950 }))
  assert.match(anio.detalle, /^Fronteras de 1950\. Ahora: .*fronteras de 1950/)
  const luz = await atenderMapa(cmd({ que: 'iluminar', lugares: ['Corea del Norte', 'Corea del Sur'], nota: 'el paralelo 38' }))
  assert.match(luz.detalle, /^Iluminé Corea del Norte, Corea del Sur\. Ahora: .*iluminados: Corea del Norte, Corea del Sur/)
  const capas = await atenderMapa(cmd({ que: 'capas', apagar: ['ciudades', 'volcanes'] }))
  assert.match(capas.detalle, /^Apagué ciudades\. Ahora: .*capas apagadas: ciudades/)
  const modo = await atenderMapa(cmd({ que: 'modo', modo: '2d' }))
  assert.match(modo.detalle, /^Mapa 2D\. Ahora: Mapa 2D en el panel/)
  const leer = await atenderMapa(cmd({ que: 'leer' }))
  assert.equal(leer.ok, true)
  assert.equal(leer.detalle, 'Mapa 2D en el panel · fronteras de 1950 · centro 37.8° N, 127.5° E, zoom 5.0 · iluminados: Corea del Norte, Corea del Sur · en pantalla: China, Corea del Sur · ciudades: Seúl · capas apagadas: ciudades', 'leer no repite el estado dos veces')
  assert.deepEqual(log, ['volar 127.5,37.8,5', 'anio 1950', 'iluminar PRK+KOR «el paralelo 38»', 'capas {"ciudades":false}', 'modo 2d'])
})

test('mapa montado: lo que el mapa no encuentra vuelve como NO, con su motivo', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  registrarMapa(simulado().m)
  const r = await atenderMapa(cmd({ que: 'volar', lugar: 'Narnia' }))
  assert.equal(r.ok, false)
  assert.match(r.detalle, /^No encontré "Narnia" en el mapa; pásame lon\/lat\./)
})

test('sin mapa montado: abre la pestaña Mundo en el panel principal, espera a que monte y aplica', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { usePanelFijadas } = await import('../../src/features/cabina/panel/fijadas')
  const { m, log } = simulado()
  // El globo monta poco después de que la pestaña aparece, como VistaMundo al cargar sus datos.
  const quitar = usePanelFijadas.subscribe(st => { if (st.fijadas.some(f => f.input.vista === 'mundo')) { quitar(); setTimeout(() => registrarMapa(m), 30) } })
  const r = await atenderMapa(cmd({ que: 'anio', anio: 1950 }, 'c-abre'), undefined, 2000)
  assert.equal(r.ok, true, r.detalle)
  assert.deepEqual(r.abiertas.length, 1)
  assert.match(r.abiertas[0], /Mundo/)
  assert.match(r.detalle, /^Fronteras de 1950\./)
  assert.deepEqual(log, ['anio 1950'])
  const tab = usePanelFijadas.getState().fijadas.find(f => f.input.vista === 'mundo')
  assert.ok(tab?.deLevy, 'la pestaña es de Levy')
  assert.equal(tab?.id, 'levy-c-abre')
  assert.equal(usePanelFijadas.getState().enVentana[tab!.id], undefined, 'en el panel principal, no en otra ventana')
})

test('sin mapa montado y el mapa no carga a tiempo: NO, con la pestaña abierta y sin aplicar', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const r = await atenderMapa(cmd({ que: 'volar', lugar: 'Taiwán' }), undefined, 60)
  assert.equal(r.ok, false)
  assert.match(r.detalle, /Abrí la pestaña Mundo, pero el mapa no terminó de cargar en 0 s; no apliqué la orden/)
  assert.equal(r.abiertas.length, 1)
})

test('sin mapa montado, leer no abre nada: dice que no hay mapa en pantalla', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { usePanelFijadas } = await import('../../src/features/cabina/panel/fijadas')
  const r = await atenderMapa(cmd({ que: 'leer' }))
  assert.deepEqual(r, { ok: true, detalle: 'No tiene el mapa abierto (ni la sección Mundo ni la pestaña Mundo del panel): no hay nada en pantalla que leer.', abiertas: [] })
  assert.equal(usePanelFijadas.getState().fijadas.length, 0)
})

test('control simulado: la pestaña Mundo en otra ventana no se alcanza desde aquí y lo dice', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  let abrio = false
  const manos = { hayMapa: () => false, esperarMapa: async () => true, aplicarOrden: async () => ({ ok: true, detalle: 'x', estado: null }), estadoMapa: () => null, abrirMundo: () => { abrio = true; return { ok: true, abiertas: ['Mundo'], detalle: '' } }, alFrente: () => {}, mundoEnOtraVentana: () => 'la Ventana 2' }
  const r = await atenderMapa(cmd({ que: 'volar', lugar: 'Seúl' }), manos)
  assert.equal(r.ok, false)
  assert.match(r.detalle, /La pestaña Mundo vive en la Ventana 2/)
  assert.equal(abrio, false, 'no abre un segundo mapa')
})

test('control simulado: con el mapa en el panel, las órdenes que cambian algo lo traen a la vista; leer no', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  let alFrente = 0
  const estado = simulado().m.estado()
  const manos = { hayMapa: () => true, esperarMapa: async () => true, aplicarOrden: async () => ({ ok: true, detalle: 'Globo 3D.', estado }), estadoMapa: () => estado, abrirMundo: () => ({ ok: true, abiertas: [], detalle: '' }), alFrente: () => { alFrente++ }, mundoEnOtraVentana: () => null }
  await atenderMapa(cmd({ que: 'modo', modo: '3d' }), manos)
  await atenderMapa(cmd({ que: 'leer' }), manos)
  assert.equal(alFrente, 1)
})

test('una orden incompleta o rara no toca el mapa', async () => {
  const { atenderMapa, ordenDelBus } = await import('../../src/features/cabina/panel/bus')
  const { m, log } = simulado(); registrarMapa(m)
  for (const o of [undefined, null, {}, { que: 'borrar' }, { que: 'anio' }, { que: 'modo', modo: '4d' }]) {
    const r = await atenderMapa(cmd(o))
    assert.equal(r.ok, false, JSON.stringify(o))
    assert.match(r.detalle, /incompleta; no hice nada/)
  }
  assert.deepEqual(log, [])
  assert.deepEqual(ordenDelBus({ que: 'capas', prender: ['rios', 'volcanes', 3] }), { que: 'capas', prender: ['rios'] })
  assert.deepEqual(ordenDelBus({ que: 'volar', lon: 10 }), { que: 'volar', duracionMs: 3000 }, 'lon sin lat no viaja')
})

test('un vuelo sin duración viaja con la de la casa (MapLibre no acepta una duración vacía)', async () => {
  const { atenderMapa, ordenDelBus, DURACION_VUELO_MS } = await import('../../src/features/cabina/panel/bus')
  assert.equal(DURACION_VUELO_MS, 3000)
  assert.deepEqual(ordenDelBus({ que: 'volar', lugar: 'Seúl' }), { que: 'volar', lugar: 'Seúl', duracionMs: 3000 })
  assert.deepEqual(ordenDelBus({ que: 'volar', lugar: 'Seúl', duracionMs: 0 }), { que: 'volar', lugar: 'Seúl', duracionMs: 0 })
  const { m } = simulado()
  const pedidas: (number | undefined)[] = []
  const volar = m.volar
  m.volar = async d => { pedidas.push(d.duracionMs); await volar(d) }
  registrarMapa(m)
  await atenderMapa(cmd({ que: 'volar', lugar: 'Taiwán' }))
  assert.deepEqual(pedidas, [3000])
})

test('verdad, no esperanza: un vuelo que el mapa da por hecho sin mover la cámara no se acusa como hecho', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { m } = simulado()
  m.volar = async () => {} // como el globo con la duración vacía: termina sin moverse
  registrarMapa(m)
  const coords = await atenderMapa(cmd({ que: 'volar', lon: 127.5, lat: 38, zoom: 5 }))
  assert.equal(coords.ok, false)
  assert.match(coords.detalle, /^Llegué a 38\.0° N, 127\.5° E\. Pero la cámara no llegó ahí \(mira «Ahora»\): el vuelo no se hizo\. Ahora: .*centro 20\.0° N, 0\.0° E/)
  const nombre = await atenderMapa(cmd({ que: 'volar', lugar: 'Taiwán' }))
  assert.equal(nombre.ok, true, 'con un nombre no se sabe si ya estaba ahí')
  assert.match(nombre.detalle, /^Llegué a Taiwán\. La cámara no cambió: ya estaba ahí o el vuelo no se hizo\. Ahora:/)
})

test('recién montado sin países todavía: espera a que el globo los tenga antes de buscar el lugar', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { usePanelFijadas } = await import('../../src/features/cabina/panel/fijadas')
  const { m, log } = simulado()
  let datos = false
  const estado = m.estado, lugares = m.lugares
  m.lugares = () => datos ? lugares() : []
  m.estado = () => ({ ...estado(), visibles: datos ? estado().visibles : { paises: [], ciudades: [] } })
  const quitar = usePanelFijadas.subscribe(st => { if (st.fijadas.some(f => f.input.vista === 'mundo')) { quitar(); setTimeout(() => registrarMapa(m), 20); setTimeout(() => { datos = true }, 400) } })
  const r = await atenderMapa(cmd({ que: 'volar', lugar: 'Taiwán' }), undefined, 2000)
  assert.equal(r.ok, true, r.detalle)
  assert.match(r.detalle, /^Llegué a Taiwán\./)
  assert.deepEqual(log, ['volar 121,23.7,4'])
})

test('el «Ahora» se lee ya pintado: lo que iluminar y capas cambian aparece en el acuse', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const { m } = simulado()
  // Como Globo.tsx: el cambio entra a React y el estado legible lo refleja un cuadro después.
  const iluminar = m.iluminar, capas = m.capas
  m.iluminar = (c, n) => { setTimeout(() => iluminar(c, n), 30) }
  m.capas = c => { setTimeout(() => capas(c), 30) }
  registrarMapa(m)
  assert.match((await atenderMapa(cmd({ que: 'iluminar', lugares: ['Taiwán'] }))).detalle, /Ahora: .*iluminados: Taiwán/)
  assert.match((await atenderMapa(cmd({ que: 'capas', apagar: ['ciudades'] }))).detalle, /Ahora: .*capas apagadas: ciudades/)
})

