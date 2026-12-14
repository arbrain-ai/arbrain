// Las pieles del mapa (2 dic 2026, noche, docs/builds/2026-12-02-modelo-del-mundo/pieles): la orden `piel` del contrato (cambia
// la piel sin tocar cámara, año, luz ni capas; se recuerda; un globo viejo lo dice), el bus que la deja pasar, cada piel con
// sus capas, la aguada del atlas (vecinos de distinto tono) y el grabado a trazos (cuesta abajo, solo en tierra, continuo).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const mem = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 }

import {
  aplicarOrden, describirEstado, registrarMapa, _reiniciarRegistro, pielRecordada, recordarPiel, PIELES, CAPAS,
  type CapaMundo, type EstadoMapa, type MapaMontado, type Piel,
} from '../../src/features/mundo/control'
import { ORDEN, capaDe } from '../../src/features/mundo/estilo'
import { seVeEn, colorearPaises, expresionAcuarela, llavesDePintura, ACUARELA, TINTAS } from '../../src/features/mundo/pieles'
import { tono, trazosDe, metrosPorPixel, latDeFila } from '../../src/features/mundo/hachuras'
import { ordenDelBus, SABE_BUS } from '../../src/features/cabina/panel/bus'

beforeEach(() => { _reiniciarRegistro(); mem.clear() })

/** Un globo simulado: cambiar la piel solo cambia la piel; lo demás del estado debe quedar igual. */
function globo(conPiel = true) {
  let estado: EstadoMapa = {
    donde: 'seccion', modo: '3d', anio: 1914, piel: 'noche', centro: { lon: 14, lat: 49 }, zoom: 3.4, inclinacion: 0, rumbo: 0,
    capas: Object.fromEntries(CAPAS.map(c => [c, c !== 'rios'])) as Record<CapaMundo, boolean>, iluminados: ['Francia'], visibles: { paises: ['Francia'], ciudades: [] },
  }
  const pedidas: Piel[] = []
  const m: MapaMontado = {
    donde: 'seccion', rango: () => [1886, 2019], lugares: () => [],
    volar: async () => {}, ponerAnio: async () => {}, iluminar: () => {}, capas: () => {}, modo: async () => {}, estado: () => estado,
    ...(conPiel ? { piel: async (p: Piel) => { pedidas.push(p); estado = { ...estado, piel: p } } } : {}),
  }
  registrarMapa(m)
  return { m, pedidas, estado: () => estado }
}

test('orden piel: cambia la piel y nada más; lo confirma en palabras', async () => {
  const { pedidas, estado } = globo()
  const antes = { ...estado(), piel: undefined }
  const r = await aplicarOrden({ que: 'piel', piel: 'satelite' })
  assert.equal(r.ok, true)
  assert.match(r.detalle, /^Piel satélite: la Tierra como foto de día\.$/)
  assert.deepEqual(pedidas, ['satelite'])
  assert.equal(r.estado?.piel, 'satelite')
  assert.deepEqual({ ...estado(), piel: undefined }, antes, 'cámara, año, luz y capas quedan igual')
  assert.match(describirEstado(estado()), /^Globo 3D en la sección Mundo, piel satélite · fronteras de 1914/)
  assert.match((await aplicarOrden({ que: 'piel', piel: 'papel' })).detalle, /Piel de papel: atlas grabado/)
  // De noche no se menciona la piel (es la de siempre).
  await aplicarOrden({ que: 'piel', piel: 'noche' })
  assert.doesNotMatch(describirEstado(estado()), /piel/)
})

test('orden piel: una piel que no existe o un globo anterior a las pieles lo dicen, sin fingir', async () => {
  globo(false)
  const viejo = await aplicarOrden({ que: 'piel', piel: 'papel' })
  assert.equal(viejo.ok, false)
  assert.match(viejo.detalle, /no sabe cambiar de piel \(versión vieja/)
  _reiniciarRegistro(); globo()
  const rara = await aplicarOrden({ que: 'piel', piel: 'neon' as Piel })
  assert.equal(rara.ok, false)
  assert.match(rara.detalle, /La piel es noche, satelite, papel/)
  _reiniciarRegistro()
  assert.match((await aplicarOrden({ que: 'piel', piel: 'papel' })).detalle, /No hay mapa abierto/)
})

test('la piel se recuerda en el equipo; sin elección, noche', () => {
  assert.equal(pielRecordada(), 'noche')
  recordarPiel('papel')
  assert.equal(pielRecordada(), 'papel')
  mem.set('arbrain-mundo-piel', 'neón')
  assert.equal(pielRecordada(), 'noche')
})

test('el bus deja pasar la piel (y solo las tres); la app declara que la sabe', () => {
  assert.deepEqual(ordenDelBus({ que: 'piel', piel: 'satelite' }), { que: 'piel', piel: 'satelite' })
  assert.equal(ordenDelBus({ que: 'piel', piel: 'neon' }), null)
  assert.equal(ordenDelBus({ que: 'piel' }), null)
  assert.ok(SABE_BUS.includes('mapa-piel'))
})

test('cada piel enciende sus capas: la noche su relieve, el satélite su foto, el papel su grabado', () => {
  assert.deepEqual([...PIELES], ['noche', 'satelite', 'papel'])
  assert.ok(seVeEn('relieve-color', 'noche') && !seVeEn('relieve-color', 'satelite') && !seVeEn('relieve-color', 'papel'))
  assert.ok(seVeEn('satelite', 'satelite') && !seVeEn('satelite', 'noche') && !seVeEn('satelite', 'papel'))
  for (const id of ORDEN.filter(x => x.startsWith('papel-'))) assert.ok(seVeEn(id, 'papel') && !seVeEn(id, 'noche') && !seVeEn(id, 'satelite'), id)
  // Lo común (fronteras, ríos, la luz) se ve en las tres, con su pintura propia.
  for (const id of ['fronteras', 'rios', 'paises-luz', 'historia-fronteras', 'ciudades'] as const) assert.ok(PIELES.every(p => seVeEn(id, p)), id)
  const color = (p: Piel) => (capaDe('fronteras', p) as { paint: Record<string, unknown> }).paint['line-color']
  assert.equal(new Set(PIELES.map(color)).size, 3, 'las fronteras cambian de tinta con la piel')
  assert.equal(capaDe('satelite').type, 'raster')
  assert.equal(capaDe('papel-hachuras').type, 'raster')
  // Para volver de una piel a otra sin arrastrar nada, se reponen TODAS las propiedades que alguna piel toca.
  assert.ok(llavesDePintura('reticula', p => capaDe('reticula', p)).includes('line-dasharray'))
  assert.equal(TINTAS.papel.claro, true)
})

test('la aguada del atlas: vecinos con tonos distintos, determinista, y su expresión por clave', () => {
  // Una rejilla de 3×3 «países» de 10°: cada uno toca a sus ocho vecinos (cuadros con medio grado de holgura).
  const paises = [] as { clave: string; caja: [number, number, number, number]; km2: number }[]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) paises.push({ clave: `P${i}${j}`, caja: [i * 10, j * 10, i * 10 + 10, j * 10 + 10], km2: 100 - i * 3 - j })
  const tonos = colorearPaises(paises)
  for (const a of paises) for (const b of paises) {
    if (a === b) continue
    const vecinos = Math.abs(a.caja[0] - b.caja[0]) <= 10 && Math.abs(a.caja[1] - b.caja[1]) <= 10
    if (vecinos) assert.notEqual(tonos.get(a.clave), tonos.get(b.clave), `${a.clave} y ${b.clave}`)
  }
  assert.deepEqual([...colorearPaises([...paises].reverse())].sort(), [...tonos].sort(), 'mismo resultado en cualquier orden')
  const e = expresionAcuarela(tonos, ['get', 'iso_a3']) as unknown[]
  assert.equal(e[0], 'match')
  assert.equal(e[e.length - 1], ACUARELA[1])
  assert.equal(expresionAcuarela(new Map(), 'x'), ACUARELA[1])
})

test('el grabado a trazos: una llanura queda en blanco y el mar limpio; una ladera da trazos cuesta abajo, más cargados en sombra', () => {
  const mpp = metrosPorPixel(7, 0)
  assert.equal(trazosDe(() => 300, mpp, { x: 0, y: 0 }).length, 0, 'llanura')
  assert.equal(trazosDe((u) => -3000 + u * 20, mpp, { x: 0, y: 0 }).filter(t => t.x0 < 120).length, 0, 'el mar no se graba')
  // Una ladera que baja hacia el este (x crece): los trazos van de oeste a este.
  const este = trazosDe((u) => 40000 - u * 150, mpp, { x: 0, y: 0 })
  assert.ok(este.length > 400)
  assert.ok(este.every(t => t.x1 > t.x0 && Math.abs(t.y1 - t.y0) < Math.abs(t.x1 - t.x0)))
  // La misma ladera bajando hacia el oeste mira a la luz (noroeste): trazos más finos que la que baja al este.
  const oeste = trazosDe((u) => 400 + u * 150, mpp, { x: 0, y: 0 })
  const media = (ts: { ancho: number }[]) => ts.reduce((s, t) => s + t.ancho, 0) / ts.length
  assert.ok(media(oeste) < media(este))
  // La rejilla y el temblor son del mundo, no de la tesela: dos teselas que se traslapan dan los MISMOS trazos en lo común.
  const ladera = (gu: number) => 40000 - gu * 150
  const centro = (t: { x0: number; x1: number; y0: number; y1: number }, ox: number) => `${((t.x0 + t.x1) / 2 + ox).toFixed(3)},${((t.y0 + t.y1) / 2).toFixed(3)}`
  const A = new Set(trazosDe(u => ladera(u), mpp, { x: 0, y: 0 }).map(t => centro(t, 0)).filter(k => { const x = Number(k.split(',')[0]); return x > 140 && x < 250 }))
  const B = new Set(trazosDe(u => ladera(u + 128), mpp, { x: 128, y: 0 }).map(t => centro(t, 128)).filter(k => { const x = Number(k.split(',')[0]); return x > 140 && x < 250 }))
  assert.ok(A.size > 100)
  assert.deepEqual([...A].sort(), [...B].sort())
})

test('el peso de la pendiente se compensa con el tamaño del píxel: una cordillera pesa parecido de lejos y de cerca', () => {
  // El Himalaya: ~0.4 de pendiente con píxeles de 1.2 km; ~0.07 con píxeles de 39 km.
  const cerca = tono(0.4, metrosPorPixel(7, 28)), lejos = tono(0.07, metrosPorPixel(2, 28))
  assert.ok(cerca > 0.8 && lejos > 0.5, `${cerca} ${lejos}`)
  assert.ok(tono(0.004, metrosPorPixel(6, 0)) < 0.07, 'lo llano no se graba')
  assert.ok(Math.abs(latDeFila(0, 0)) < 1e-9)
  assert.ok(latDeFila(0, 1) > 60)
})

test('noche (3 dic, 1:3:1 opción 2): los nombres de agua en lavanda clara y casi opaca; el resto de la noche, igual', async () => {
  const { colorDe, fijarPielEtiquetas } = await import('../../src/features/mundo/etiquetas')
  fijarPielEtiquetas('noche')
  const agua = colorDe({ tipo: 'agua' } as never)
  const alfa = Number(/,\s*([\d.]+)\)$/.exec(agua)![1])
  assert.ok(alfa >= 0.9, agua)
  // Sobre el mar más claro de la noche (#3b305a), la lavanda nueva pasa 4.5:1 sin contar el contorno.
  const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const [r, g, b] = agua.match(/[\d.]+/g)!.map(Number)
  const fondo = [0x3b, 0x30, 0x5a]
  const mezcla = [r, g, b].map((v, i) => v * alfa + fondo[i] * (1 - alfa))
  const razon = (lum(mezcla[0], mezcla[1], mezcla[2]) + 0.05) / (lum(fondo[0], fondo[1], fondo[2]) + 0.05)
  assert.ok(razon >= 4.5, String(razon))
  // El carácter de la noche no cambia: países en marfil, el oro de lo iluminado.
  assert.equal(colorDe({ tipo: 'pais', iluminado: true } as never), '#ffb64d')
  assert.equal(colorDe({ tipo: 'pais' } as never), 'rgba(243,230,211,0.82)')
})
