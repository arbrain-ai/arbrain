// Las tres fallas que Levy vio en la app real de Daniel (2 dic 2026, docs/builds/2026-12-02-modelo-del-mundo/fallas-1/BRIEF.md).
// Una prueba por falla, con la lógica REAL de bus.ts y features/mundo/control.ts; el globo es un mapa simulado que se registra
// como lo hace Globo.tsx, y la cámara de MapLibre se simula en lo que importa (flyTo corta la animación en curso y dispara su
// `moveend` en el acto, como camera.ts › _stop).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const mem = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 }
g.sessionStorage = g.localStorage

import {
  registrarMapa, _reiniciarRegistro, aplicarOrden, esperarMapa, estadoMapa, hayMapa, vueloDe, volarYEsperar,
  CAPAS, type CapaMundo, type EstadoMapa, type Lugar, type MapaMontado, type CamaraVuelo,
} from '../../src/features/mundo/control'

const COREA: Lugar = { tipo: 'pais', clave: 'KOR', nombre: 'Corea del Sur', nombres: ['Corea del Sur', 'South Korea', 'KOR'], lon: 128.1, lat: 36.4, zoom: 5.3 }

/** El globo simulado; `retirado` imita a Globo.tsx tras desmontarse: `mapa.current` es null y su lectura sale en cero. */
function simulado(opc: { ponerAnio?: (a: number | null) => Promise<void>; volar?: MapaMontado['volar']; camara?: () => { lon: number; lat: number; zoom: number } } = {}) {
  const log: string[] = []
  let retirado = false
  let estado: EstadoMapa = {
    donde: 'panel', modo: '3d', anio: null, centro: { lon: 14.8, lat: 24.8 }, zoom: 1.2, inclinacion: 0, rumbo: 0,
    capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, iluminados: [], visibles: { paises: ['Rusia', 'China'], ciudades: [] },
  }
  const m: MapaMontado = {
    donde: 'panel', rango: () => [1886, 2019], lugares: () => [COREA],
    volar: opc.volar ?? (async d => { log.push(`volar ${d.lon},${d.lat}`); estado = { ...estado, centro: { lon: d.lon, lat: d.lat }, zoom: d.zoom ?? estado.zoom } }),
    ponerAnio: async a => { log.push(`anio ${a}`); if (opc.ponerAnio) await opc.ponerAnio(a); estado = { ...estado, anio: a } },
    iluminar: () => {}, capas: () => {}, modo: async () => {},
    estado: () => {
      if (retirado) return { ...estado, centro: { lon: 0, lat: 0 }, zoom: 0, visibles: { paises: [], ciudades: [] } }
      const c = opc.camara?.()
      return c ? { ...estado, centro: { lon: c.lon, lat: c.lat }, zoom: c.zoom } : estado
    },
  }
  return { m, log, retirar: () => { retirado = true } }
}

beforeEach(async () => {
  _reiniciarRegistro()
  mem.clear()
  const { usePanelFijadas } = await import('../../src/features/cabina/panel/fijadas')
  usePanelFijadas.setState({ fijadas: [], orden: [], enVentana: {}, cargado: false } as never)
})

// ── Falla 1: el año pedido con el mapa cerrado se perdía al abrir ──────────────────────────────────────────────────────────

test('falla 1: una orden del mapa que la página no alcanzó a acusar se vuelve a aplicar tras recargar (y el año sobrevive)', async () => {
  const { acusarRepetido } = await import('../../src/features/cabina/panel/bus')
  const { m, log } = simulado()
  let aperturas = 0
  // La página nueva no tiene mapa: el reintento abre la pestaña Mundo, espera a que monte y aplica.
  const manos = {
    hayMapa, esperarMapa, aplicarOrden, estadoMapa,
    abrirMundo: () => { aperturas++; setTimeout(() => registrarMapa(m), 20); return { ok: true, abiertas: ['Mundo'], detalle: '' } },
    alFrente: () => {}, mundoEnOtraVentana: () => null,
  }
  const cmd = { id: 'c-anio-1950', accion: 'mapa' as const, conversacion: 'conv', orden: { que: 'anio', anio: 1950 } }
  const r = await acusarRepetido(cmd, true, manos, 2000)
  assert.equal(r.ok, true, r.detalle)
  assert.notEqual(r.detalle, 'aplicado antes de recargar la ventana', 'antes se acusaba como hecho sin aplicar nada')
  assert.match(r.detalle, /la apliqué de nuevo\. Fronteras de 1950\. Ahora: .*fronteras de 1950/)
  assert.deepEqual(log, ['anio 1950'])
  assert.equal(aperturas, 1)
  assert.equal(estadoMapa()?.anio, 1950, 'el año pedido con el mapa cerrado quedó puesto al abrir')

  // Si la página vuelve a caer en el reintento, no se reintenta en bucle: se dice que no quedó.
  const otra = await acusarRepetido(cmd, true, manos, 2000)
  assert.equal(otra.ok, false)
  assert.match(otra.detalle, /recargó dos veces.*no quedó aplicada/)
  assert.deepEqual(log, ['anio 1950'], 'no volvió a aplicar')

  // Las pestañas sí sobreviven a la recarga: para ellas el acuse de siempre.
  const fijar = await acusarRepetido({ id: 'c-fijar', accion: 'fijar', orden: undefined } as never, true, manos, 2000)
  assert.deepEqual(fijar, { ok: true, detalle: 'aplicado antes de recargar la ventana', abiertas: [] })
})

// ── Falla 2: `volar` respondía con el estado previo al vuelo ─────────────────────────────────────────────────────────────

/** La cámara de MapLibre en lo que importa: una animación a la vez; empezar otra la corta y su `moveend` sale en el acto. */
function camaraML() {
  const c = { lon: 14.8, lat: 24.8, zoom: 1.2 }
  let moviendo = false, terminar: (() => void) | null = null
  const escuchas: (() => void)[] = []
  const moveend = () => { const xs = escuchas.splice(0); xs.forEach(f => f()) }
  const parar = () => { if (terminar) { const t = terminar; terminar = null; t() } }
  const animar = (destino: { center: [number, number]; zoom: number }, ms: number) => {
    parar() // camera.ts › flyTo: this.stop() → _onEaseEnd → _afterEase → fire('moveend') de la animación cortada
    moviendo = true
    const t = setTimeout(() => terminar?.(), ms)
    terminar = () => { clearTimeout(t); [c.lon, c.lat] = destino.center; c.zoom = destino.zoom; moviendo = false; moveend() }
  }
  const camara: CamaraVuelo = {
    jumpTo: o => { parar(); [c.lon, c.lat] = o.center; c.zoom = o.zoom; moveend() },
    flyTo: o => animar(o, 40),
    isMoving: () => moviendo,
    once: (_e, f) => { escuchas.push(f) },
  }
  // La entrada del planeta al abrir el mapa (Globo.tsx › easeTo de 2.6 s): sigue corriendo cuando llega la orden de Levy.
  const entrada = () => animar({ center: [c.lon, c.lat], zoom: c.zoom }, 2600)
  return { c, camara, entrada }
}

test('falla 2: `volar` acusa la cámara al terminar el vuelo, aunque corte la animación de entrada del mapa', async () => {
  const { c, camara, entrada } = camaraML()
  const { m } = simulado({ volar: d => volarYEsperar(camara, vueloDe(d, c.zoom), { essential: true }), camara: () => c })
  registrarMapa(m)
  entrada()
  const r = await aplicarOrden({ que: 'volar', lugar: 'Corea', duracionMs: 3000 })
  assert.equal(r.ok, true)
  assert.equal(r.detalle, 'Llegué a Corea del Sur.')
  assert.deepEqual(r.estado?.centro, { lon: 128.1, lat: 36.4 }, `el «Ahora» se mide al llegar, no en el cuadro cero (${JSON.stringify(r.estado?.centro)})`)
  assert.equal(r.estado?.zoom, 5.3)

  // Por la Cabina (bus.ts › atenderMapa): el «Ahora» que lee Levy es el de Corea.
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  entrada()
  const a = await atenderMapa({ id: 'c-volar', conversacion: 'conv', orden: { que: 'volar', lugar: 'Corea del Sur', duracionMs: 3000 } })
  assert.match(a.detalle, /^Llegué a Corea del Sur\. .*centro 36\.4° N, 128\.1° E, zoom 5\.3/)
  assert.doesNotMatch(a.detalle, /24\.8° N, 14\.8° E/)

  // Saltar (duracionMs 0): jumpTo dispara su moveend en el acto; igual resuelve, ya en el destino.
  c.lon = 0; c.lat = 0
  await volarYEsperar(camara, vueloDe({ lon: 127.2, lat: 40.1, zoom: 6, duracionMs: 0 }, c.zoom))
  assert.deepEqual([c.lon, c.lat, c.zoom], [127.2, 40.1, 6])
})

// ── Falla 3: en el iPhone, cambiar de año reportaba «centro 0.0° N, 0.0° E, zoom 0.0» tras 8 s ──────────────────────────────

test('falla 3: si el globo se cierra a media carga del año, responde en el acto, lo dice y nunca reporta un cero como real', async () => {
  // Red del teléfono: el año no termina de llegar. A los 50 ms Daniel vuelve al chat y la pestaña Mundo se desmonta.
  const { m, retirar } = simulado({ ponerAnio: () => new Promise<void>(() => {}) })
  const quitar = registrarMapa(m)
  setTimeout(() => { retirar(); quitar() }, 50)
  const t0 = Date.now()
  const r = await aplicarOrden({ que: 'anio', anio: 1950 })
  const ms = Date.now() - t0
  assert.ok(ms < 1500, `respondió en ${ms} ms (antes esperaba los 8 s del tope)`)
  assert.equal(r.ok, false)
  assert.equal(r.estado, null, 'sin estado inventado')
  assert.match(r.detalle, /Pedí las fronteras de 1950 y quedan para cuando lo abra\. El mapa se cerró antes de terminar/)
  assert.doesNotMatch(r.detalle, /siguen cargando tras 8 s/)

  // Por la Cabina: el acuse no trae «centro 0.0° N, 0.0° E, zoom 0.0».
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const otro = simulado({ ponerAnio: () => new Promise<void>(() => {}) })
  const quitar2 = registrarMapa(otro.m)
  setTimeout(() => { otro.retirar(); quitar2() }, 50)
  const a = await atenderMapa({ id: 'c-anio', conversacion: 'conv', orden: { que: 'anio', anio: 1960 } })
  assert.equal(a.ok, false)
  assert.doesNotMatch(a.detalle, /0\.0° N, 0\.0° E|zoom 0\.0/)
  assert.match(a.detalle, /se cerró antes de terminar/)

  // Un globo vivo que tarda más de 8 s sigue diciendo la verdad de su cámara (no cero).
  const lento = simulado({ ponerAnio: () => new Promise<void>(r => setTimeout(r, 30)) })
  registrarMapa(lento.m)
  const ok = await aplicarOrden({ que: 'anio', anio: 1970 })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.estado?.centro, { lon: 14.8, lat: 24.8 })
})
