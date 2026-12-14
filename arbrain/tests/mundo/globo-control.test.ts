// El control del mapa (CONTRATO §2): la lógica pura (resolver un lugar, recortar el año, el estado legible) y aplicarOrden
// contra un mapa simulado que registra lo que le piden. Lo que Levy le diga al globo pasa por aquí.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  aplicarOrden, describirEstado, esperarMapa, estadoMapa, hayMapa, marcarActivo, normalizarNombre, recortarAnio, registrarMapa,
  resolverLugar, resolverPaises, _reiniciarRegistro, CAPAS, type CapaMundo, type EstadoMapa, type Lugar, type MapaMontado,
} from '../../src/features/mundo/control'

const pais = (clave: string, nombre: string, en: string, lon: number, lat: number): Lugar => ({ tipo: 'pais', clave, nombre, nombres: [nombre, en, clave], lon, lat, zoom: 4 })
const LUGARES: Lugar[] = [
  pais('KOR', 'Corea del Sur', 'South Korea', 127.8, 36.4),
  pais('PRK', 'Corea del Norte', 'North Korea', 127.2, 40.1),
  pais('TWN', 'Taiwán', 'Taiwan', 121, 23.7),
  pais('CHN', 'China', 'China', 103, 35),
  pais('VNM', 'Vietnam', 'Vietnam', 106, 16),
  pais('MEX', 'México', 'Mexico', -102, 23.6),
  pais('USA', 'Estados Unidos', 'United States of America', -98, 39),
  { tipo: 'ciudad', clave: 'Seúl', nombre: 'Seúl', nombres: ['Seúl', 'Seoul'], lon: 126.98, lat: 37.57, zoom: 5.2, rango: 1, poblacion: 9.9e6 },
  { tipo: 'ciudad', clave: 'México', nombre: 'Ciudad de México', nombres: ['Ciudad de México', 'Mexico City'], lon: -99.13, lat: 19.43, zoom: 5.2, rango: 1, poblacion: 21e6 },
  { tipo: 'fisico', clave: 'Himalaya', nombre: 'Himalaya', nombres: ['Himalaya', 'Himalayas'], lon: 84, lat: 28.5, zoom: 4.3, rango: 1 },
  { tipo: 'fisico', clave: 'Estrecho de Taiwán', nombre: 'Estrecho de Taiwán', nombres: ['Estrecho de Taiwán', 'Taiwan Strait'], lon: 119.5, lat: 24.3, zoom: 5.5, rango: 3 },
]

test('normalizarNombre: sin acentos, mayúsculas ni signos', () => {
  assert.equal(normalizarNombre('  Taiwán '), 'taiwan')
  assert.equal(normalizarNombre('COREA DEL SÚR'), 'corea del sur')
  assert.equal(normalizarNombre("Côte d'Ivoire"), 'cote divoire')
  assert.equal(normalizarNombre('São Tomé y Príncipe'), 'sao tome y principe')
})

test('resolverLugar: español, inglés, ISO3, sin acentos; el país gana el empate', () => {
  assert.equal(resolverLugar('taiwan', LUGARES)?.clave, 'TWN')
  assert.equal(resolverLugar('Taiwan Strait', LUGARES)?.clave, 'Estrecho de Taiwán')
  assert.equal(resolverLugar('south korea', LUGARES)?.clave, 'KOR')
  assert.equal(resolverLugar('prk', LUGARES)?.clave, 'PRK')
  assert.equal(resolverLugar('seoul', LUGARES)?.nombre, 'Seúl')
  // «México» es país y (por su clave) ciudad: el exacto por nombre gana y entre empates manda el país.
  assert.equal(resolverLugar('mexico', LUGARES)?.tipo, 'pais')
  assert.equal(resolverLugar('ciudad de mexico', LUGARES)?.tipo, 'ciudad')
  assert.equal(resolverLugar('himalayas', LUGARES)?.tipo, 'fisico')
})

test('resolverLugar: alias de país y coincidencia parcial por palabra', () => {
  assert.equal(resolverLugar('EEUU', LUGARES)?.clave, 'USA')
  assert.equal(resolverLugar('EE.UU.', LUGARES)?.clave, 'USA')
  assert.equal(resolverLugar('Norcorea', LUGARES)?.clave, 'PRK')
  assert.equal(resolverLugar('Formosa', LUGARES)?.clave, 'TWN')
  // Parcial: «Corea» encuentra una de las dos Coreas (país antes que todo lo demás).
  assert.equal(resolverLugar('corea', LUGARES)?.tipo, 'pais')
  assert.equal(resolverLugar('Atlántida', LUGARES), null)
  assert.equal(resolverLugar('', LUGARES), null)
  assert.equal(resolverLugar('ko', LUGARES), null, 'dos letras no bastan para adivinar')
})

test('resolverPaises: sin repetir y con lo que falta, en orden', () => {
  const r = resolverPaises(['Corea del Norte', 'korea del sur', 'South Korea', 'PRK', 'Narnia'], LUGARES)
  assert.deepEqual(r.encontrados.map(l => l.clave), ['PRK', 'KOR'])
  assert.deepEqual(r.faltan, ['korea del sur', 'Narnia'])
  // Las ciudades y rasgos físicos no se iluminan como países.
  assert.deepEqual(resolverPaises(['Seúl', 'Himalaya'], LUGARES).encontrados, [])
})

test('recortarAnio: dentro, antes, después del rango y sin historia', () => {
  const R: [number, number] = [1886, 2019]
  assert.deepEqual(recortarAnio(1950, R, 2026), { anio: 1950, nota: null })
  assert.deepEqual(recortarAnio(1950.4, R, 2026), { anio: 1950, nota: null })
  assert.equal(recortarAnio(1800, R, 2026).anio, 1886)
  assert.match(recortarAnio(1800, R, 2026).nota!, /empiezan en 1886/)
  assert.equal(recortarAnio(2023, R, 2026).anio, null)
  assert.match(recortarAnio(2023, R, 2026).nota!, /llegan a 2019/)
  assert.deepEqual(recortarAnio(2026, R, 2026), { anio: null, nota: null })
  assert.match(recortarAnio(2040, R, 2026).nota!, /todavía no pasa/)
  assert.equal(recortarAnio(1950, null, 2026).anio, null)
  assert.match(recortarAnio(1950, null, 2026).nota!, /no hay fronteras históricas/)
  assert.equal(recortarAnio(NaN, R, 2026).anio, null)
})

const ESTADO: EstadoMapa = {
  donde: 'panel', modo: '3d', anio: 1950, centro: { lon: 126.5, lat: 37.2 }, zoom: 4.21, inclinacion: 0, rumbo: 0,
  capas: { relieve: true, rios: false, lagos: true, fronteras: true, ciudades: true, fisico: true, etiquetas: true },
  iluminados: ['Corea del Norte', 'Corea del Sur'], visibles: { paises: ['China', 'Corea del Sur', 'Japón'], ciudades: ['Seúl'] },
}

test('describirEstado: una línea en español con lo que importa', () => {
  const t = describirEstado(ESTADO)
  assert.match(t, /^Globo 3D en el panel/)
  assert.match(t, /fronteras de 1950/)
  assert.match(t, /37\.2° N, 126\.5° E/)
  assert.match(t, /zoom 4\.2/)
  assert.match(t, /iluminados: Corea del Norte, Corea del Sur/)
  assert.match(t, /en pantalla: China, Corea del Sur, Japón/)
  assert.match(t, /capas apagadas: ríos/)
  assert.ok(!t.includes('\n'))
  const plano = describirEstado({ ...ESTADO, modo: '2d', donde: 'seccion', anio: null, centro: { lon: -99.1, lat: -19.4 }, iluminados: [], capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, inclinacion: 40 })
  assert.match(plano, /^Mapa 2D en la sección Mundo · fronteras de hoy/)
  assert.match(plano, /19\.4° S, 99\.1° O/)
  assert.match(plano, /inclinado 40°/)
  assert.ok(!plano.includes('capas apagadas'))
})

/** Un globo de mentira: guarda las órdenes y responde con su estado. */
function simulado(opciones: { rango?: [number, number] | null; lento?: boolean } = {}) {
  const log: string[] = []
  let estado: EstadoMapa = { ...ESTADO, anio: null, iluminados: [], capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean> }
  const espera = () => new Promise<void>(r => setTimeout(r, opciones.lento ? 9000 : 5))
  const m: MapaMontado = {
    donde: 'panel',
    rango: () => opciones.rango === undefined ? [1886, 2019] : opciones.rango,
    lugares: () => LUGARES,
    volar: async d => { log.push(`volar ${d.lon},${d.lat},${d.zoom}`); await espera(); estado = { ...estado, centro: { lon: d.lon, lat: d.lat }, zoom: d.zoom ?? estado.zoom } },
    ponerAnio: async a => { log.push(`anio ${a}`); await espera(); estado = { ...estado, anio: a } },
    iluminar: (claves, nota) => { log.push(`iluminar ${claves.join('+')}${nota ? ` «${nota}»` : ''}`); estado = { ...estado, iluminados: claves } },
    capas: c => { log.push(`capas ${JSON.stringify(c)}`); estado = { ...estado, capas: { ...estado.capas, ...c } } },
    modo: async x => { log.push(`modo ${x}`); await espera(); estado = { ...estado, modo: x } },
    estado: () => estado,
  }
  return { m, log }
}

beforeEach(() => _reiniciarRegistro())

test('sin mapa: hayMapa false, estado null y la orden lo dice honesto', async () => {
  assert.equal(hayMapa(), false)
  assert.equal(estadoMapa(), null)
  const r = await aplicarOrden({ que: 'leer' })
  assert.equal(r.ok, false); assert.equal(r.estado, null); assert.match(r.detalle, /No hay mapa abierto/)
})

test('esperarMapa: resuelve true cuando el globo monta y false si no llega a tiempo', async () => {
  assert.equal(await esperarMapa(20), false)
  const { m } = simulado()
  const p = esperarMapa(1000)
  setTimeout(() => registrarMapa(m), 10)
  assert.equal(await p, true)
  assert.equal(await esperarMapa(0), true)
})

test('volar por nombre, por coordenadas y lo que no existe', async () => {
  const { m, log } = simulado(); registrarMapa(m)
  let r = await aplicarOrden({ que: 'volar', lugar: 'taiwan' })
  assert.equal(r.ok, true); assert.match(r.detalle, /Taiwán/); assert.deepEqual(log, ['volar 121,23.7,4'])
  r = await aplicarOrden({ que: 'volar', lon: 10, lat: 95, zoom: 3 })
  assert.equal(r.ok, false, 'latitud fuera del mundo y sin lugar')
  r = await aplicarOrden({ que: 'volar', lugar: 'Estrecho', lon: 119.5, lat: 24.3, zoom: 6 })
  assert.equal(r.ok, true); assert.equal(log.at(-1), 'volar 119.5,24.3,6')
  r = await aplicarOrden({ que: 'volar', lugar: 'Narnia' })
  assert.equal(r.ok, false); assert.equal(r.detalle, 'No encontré "Narnia" en el mapa; pásame lon/lat.')
  assert.equal(r.estado?.donde, 'panel', 'el estado viaja aunque falle')
})

test('anio: recorta al rango y lo dice; fuera de la historia, hoy', async () => {
  const { m, log } = simulado(); registrarMapa(m)
  let r = await aplicarOrden({ que: 'anio', anio: 1950 })
  assert.equal(r.ok, true); assert.equal(r.estado?.anio, 1950); assert.equal(r.detalle, 'Fronteras de 1950.')
  r = await aplicarOrden({ que: 'anio', anio: 1700 })
  assert.equal(r.estado?.anio, 1886); assert.match(r.detalle, /empiezan en 1886/)
  r = await aplicarOrden({ que: 'anio', anio: 2024 })
  assert.equal(r.estado?.anio, null); assert.match(r.detalle, /Fronteras de hoy/)
  assert.deepEqual(log, ['anio 1950', 'anio 1886', 'anio null'])
  _reiniciarRegistro()
  const sin = simulado({ rango: null }); registrarMapa(sin.m)
  r = await aplicarOrden({ que: 'anio', anio: 1950 })
  assert.equal(r.estado?.anio, null); assert.match(r.detalle, /Todavía no hay fronteras históricas/)
})

test('iluminar: por nombre es/en/ISO3, dice lo que no encontró, y limpiar apaga', async () => {
  const { m, log } = simulado(); registrarMapa(m)
  let r = await aplicarOrden({ que: 'iluminar', lugares: ['Corea del Norte', 'south korea', 'twn', 'Narnia'], nota: 'la península y la isla' })
  assert.equal(r.ok, true)
  assert.equal(log.at(-1), 'iluminar PRK+KOR+TWN «la península y la isla»')
  assert.match(r.detalle, /Iluminé Corea del Norte, Corea del Sur, Taiwán\. No encontré "Narnia"\./)
  r = await aplicarOrden({ que: 'iluminar', lugares: ['Narnia'] })
  assert.equal(r.ok, false)
  r = await aplicarOrden({ que: 'iluminar', lugares: [], limpiar: true })
  assert.equal(r.ok, true); assert.equal(log.at(-1), 'iluminar '); assert.deepEqual(r.estado?.iluminados, [])
})

test('capas y modo', async () => {
  const { m, log } = simulado(); registrarMapa(m)
  let r = await aplicarOrden({ que: 'capas', apagar: ['rios', 'ciudades'], prender: ['relieve'] })
  assert.equal(r.ok, true); assert.equal(r.estado?.capas.rios, false); assert.equal(r.estado?.capas.ciudades, false)
  assert.match(r.detalle, /^Prendí relieve, apagué ríos, apagué ciudades\.$/)
  r = await aplicarOrden({ que: 'capas', prender: ['satelite' as CapaMundo] })
  assert.equal(r.ok, false)
  r = await aplicarOrden({ que: 'modo', modo: '2d' })
  assert.equal(r.ok, true); assert.equal(r.estado?.modo, '2d'); assert.equal(r.detalle, 'Mapa 2D.')
  assert.ok(log.includes('modo 2d'))
  r = await aplicarOrden({ que: 'leer' })
  assert.equal(r.ok, true); assert.match(r.detalle, /^Mapa 2D en el panel/)
})

test('el tope de 8 s: un vuelo eterno no cuelga a Levy', { timeout: 12000 }, async () => {
  const { m } = simulado({ lento: true }); registrarMapa(m)
  const t0 = Date.now()
  const r = await aplicarOrden({ que: 'volar', lugar: 'Seúl' })
  assert.ok(Date.now() - t0 < 8800)
  assert.equal(r.ok, true); assert.match(r.detalle, /sigue tras 8 s/)
})

test('con dos globos, manda el último montado o el último que tocó Daniel', async () => {
  const a = simulado(), b = simulado()
  const quitarA = registrarMapa(a.m); registrarMapa(b.m)
  await aplicarOrden({ que: 'modo', modo: '2d' })
  assert.deepEqual([a.log.length, b.log.length], [0, 1])
  marcarActivo(a.m)
  await aplicarOrden({ que: 'modo', modo: '2d' })
  assert.deepEqual([a.log.length, b.log.length], [1, 1])
  quitarA()
  await aplicarOrden({ que: 'modo', modo: '3d' })
  assert.deepEqual([a.log.length, b.log.length], [1, 2])
})

test('una orden que truena se vuelve ok:false, no una excepción', async () => {
  const { m } = simulado()
  registrarMapa({ ...m, volar: async () => { throw new Error('contexto WebGL perdido') } })
  const r = await aplicarOrden({ que: 'volar', lugar: 'China' })
  assert.equal(r.ok, false); assert.match(r.detalle, /contexto WebGL perdido/)
})
