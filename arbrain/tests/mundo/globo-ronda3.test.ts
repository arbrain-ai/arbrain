// Ronda 3 del globo: el mar no se hunde al levantar el terreno, el planisferio entero cabe a lo ancho, los nombres nunca
// chocan ni cuelgan fuera del planeta, la letra va al tamaño del panel, y «tú estás aquí».
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplanarMar, aplanarBorde, CERO_TERRARIUM } from '../../src/features/mundo/terreno'
import { encuadrePlano, PLANO_HABITADO } from '../../src/features/mundo/transicion'
import { candidatosPaises, candidatoAqui, colocar, tamanoLetra, cabeEnDisco, espaciadoPx, LETRA_MINIMA, type Proyector } from '../../src/features/mundo/etiquetas'
import { exageracion, AQUI } from '../../src/features/mundo/estilo'
import type { Pais } from '../../src/features/mundo/lugares'

/** Un píxel terrarium (Uint32 RGBA little-endian) de `m` metros. */
const terrarium = (m: number) => {
  const v = m + 32768, r = Math.floor(v / 256), g = Math.floor(v - r * 256), b = Math.round((v - r * 256 - g) * 256)
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
}
const metros = (u: number) => (u & 0xff) * 256 + ((u >>> 8) & 0xff) + ((u >>> 16) & 0xff) / 256 - 32768

test('terreno: el fondo del mar queda en 0 m (el agua es superficie); la tierra no se toca', () => {
  assert.equal(metros(CERO_TERRARIUM), 0)
  const d = new Uint32Array([terrarium(-4000), terrarium(-0.5), terrarium(0), terrarium(1200), terrarium(8848), terrarium(-10900)])
  assert.equal(aplanarMar(d), true)
  assert.deepEqual([...d].map(metros), [0, 0, 0, 1200, 8848, 0])
  assert.equal(aplanarMar(d), false, 'idempotente')
  // Solo el marco: el centro de una tesela de 4×4 no cambia.
  const lado = 4, t = new Uint32Array(lado * lado).fill(terrarium(-3000))
  aplanarBorde(t, lado)
  const centro = [5, 6, 9, 10]
  for (let i = 0; i < t.length; i++) assert.equal(metros(t[i]), centro.includes(i) ? -3000 : 0, `píxel ${i}`)
})

test('terreno: la vertical exagerada como un relieve de museo (el Himalaya se levanta a zoom 4)', () => {
  // Con ×4 a zoom 4.4 el Everest subía ~10 px y se veía plano. Ahora > 40 px a ese zoom (3.7 km por px).
  const kmPorPx = 40075 / (512 * 2 ** 4.4)
  assert.ok((8.85 * exageracion(4.4)) / kmPorPx > 30, `${((8.85 * exageracion(4.4)) / kmPorPx).toFixed(1)} px`)
  assert.ok(exageracion(1) > exageracion(4) && exageracion(4) > exageracion(8) && exageracion(10) >= 1)
})

/** Ancho que ocupa el mundo en Mercator a un zoom (px CSS) y alto de la banda habitada. */
const yRad = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const medidas = (zoom: number) => { const mundo = 512 * 2 ** zoom; return { mundo, banda: mundo * (yRad(PLANO_HABITADO.norte) - yRad(PLANO_HABITADO.sur)) / (2 * Math.PI) } }

test('planisferio: el mundo habitado entero a lo ancho, en el panel de 520 y en la sección', () => {
  for (const [ancho, altoLibre] of [[520, 660], [720, 760], [1770, 1220], [1240, 760], [2000, 600]]) {
    const e = encuadrePlano(ancho, altoLibre), { mundo, banda } = medidas(e.zoom)
    assert.ok(mundo <= ancho + 0.5, `${ancho}×${altoLibre}: los 360° caben (mundo ${mundo.toFixed(0)} px)`)
    assert.ok(banda <= altoLibre + 0.5, `${ancho}×${altoLibre}: de 57° S a 78° N cabe a lo alto`)
    assert.ok(mundo >= ancho * 0.9 || banda >= altoLibre * 0.9, 'y no se queda chico: llena el ancho o el alto')
  }
  const e = encuadrePlano(520, 660)
  assert.equal(e.lon, 11, 'la costura en el estrecho de Bering')
  assert.ok(e.lat > 25 && e.lat < 33, `centro de la banda en Mercator (${e.lat.toFixed(1)}° N)`)
})

const pais = (clave: string, corto: string, lon: number, lat: number, km2: number): Pais => ({
  clave, nombre: corto, corto, dependencia: false, nombreEn: null, iso3: clave, lon, lat, caja: [lon - 1, lat - 1, lon + 1, lat + 1], km2,
  tipo: 'estado', desde: null, hasta: null, zoomEtiqueta: null,
})
const plano = (zoom: number, ancho = 1000, alto = 600, extra: Partial<Proyector> = {}): Proyector => ({ ancho, alto, zoom, proyectar: (lon, lat) => ({ x: lon * 10, y: 300 - lat * 10, borde: 0 }), ...extra })

test('nombres: ninguno cuelga fuera del disco del globo visto de frente', () => {
  const disco = { cx: 500, cy: 300, r: 200 }
  assert.ok(cabeEnDisco(480, 290, 40, 14, disco))
  assert.ok(!cabeEnDisco(660, 290, 80, 14, disco), 'se sale por la derecha')
  // «ESTADOS UNIDOS» con su punto a 10 px del limbo: sin el disco entra; con el disco, no.
  const ps = [pais('USA', 'Estados Unidos', 68.5, 0, 9.8e6)]
  assert.equal(colocar(candidatosPaises(ps, new Set()), plano(3), { hayLuz: false }).length, 1)
  assert.equal(colocar(candidatosPaises(ps, new Set()), plano(3, 1000, 600, { disco }), { hayLuz: false }).length, 0)
})

test('nombres: nunca se pisan (rejilla con margen), con letra medida igual que se dibuja', () => {
  // Una nube densa de países con nombres largos: lo colocado no se cruza entre sí.
  const ps: Pais[] = []
  for (let i = 0; i < 160; i++) ps.push(pais(`P${i}`, i % 3 ? 'Mauritania' : 'Malí', (i * 37) % 95 + 2, ((i * 53) % 50) - 22, 1e6 + i * 1000))
  const puestas = colocar(candidatosPaises(ps, new Set()), plano(4), { hayLuz: false })
  assert.ok(puestas.length > 10)
  for (let a = 0; a < puestas.length; a++) for (let b = a + 1; b < puestas.length; b++) {
    const p = puestas[a], q = puestas[b]
    assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${p.c.id} y ${q.c.id} se pisan`)
  }
  assert.equal(espaciadoPx('0.12em', 10), 1.2)
  assert.equal(espaciadoPx('2px', 10), 2)
})

test('letra: al tamaño del panel y del planisferio, sin bajar de lo legible', () => {
  const [c] = candidatosPaises([pais('MEX', 'México', 0, 0, 1.96e6)], new Set())
  assert.ok(tamanoLetra(c, 2, 0.9) < tamanoLetra(c, 2))
  assert.ok(tamanoLetra(c, 0, 0.5) >= LETRA_MINIMA)
  // El adelanto deja entrar más nombres en el planisferio entero (un mapa más chico con los mismos países).
  const medianos = [pais('A', 'Uno', 10, 10, 3e5), pais('B', 'Dos', 60, 10, 3e5)]
  assert.equal(colocar(candidatosPaises(medianos, new Set()), plano(0.2), { hayLuz: false }).length, 0)
  assert.equal(colocar(candidatosPaises(medianos, new Set()), plano(0.2), { hayLuz: false, adelanto: 1.25 }).length, 0, 'un país mediano sigue sin entrar de tan lejos')
  const grandes = [pais('A', 'Uno', 10, 10, 1.2e6), pais('B', 'Dos', 60, 10, 1.2e6)]
  assert.equal(colocar(candidatosPaises(grandes, new Set()), plano(0.3), { hayLuz: false }).length, 0)
  assert.equal(colocar(candidatosPaises(grandes, new Set()), plano(0.3), { hayLuz: false, adelanto: 1.25 }).length, 2)
})

test('«tú estás aquí»: en Morelia, antes que los nombres comunes y sin taparle el nombre al país', () => {
  assert.equal(AQUI.nombre, 'Morelia')
  assert.ok(Math.abs(AQUI.lon + 101.19) < 0.05 && Math.abs(AQUI.lat - 19.73) < 0.05)
  const aqui = candidatoAqui({ lon: 50, lat: 0 }, 'tú estás aquí')
  const mx = pais('MEX', 'México', 50, 2.5, 1.96e6)
  const puestas = colocar([...candidatosPaises([mx], new Set()), aqui], plano(3), { hayLuz: false })
  assert.deepEqual(puestas.map(o => o.c.id).sort(), ['aqui', 'p:MEX'], 'caben los dos')
  const o = puestas.find(x => x.c.id === 'aqui')!
  assert.ok(o.y + o.h / 2 > 300, 'la leyenda va un poco abajo de su punto')
  assert.equal(o.alfa, 1)
  // Con algo iluminado, lo iluminado pasa primero y «aquí» no se vela.
  const conLuz = colocar([...candidatosPaises([mx], new Set(['MEX'])), aqui], plano(3), { hayLuz: true })
  assert.equal(conLuz[0].c.id, 'p:MEX')
  assert.equal(conLuz.find(x => x.c.id === 'aqui')?.alfa, 1)
})
