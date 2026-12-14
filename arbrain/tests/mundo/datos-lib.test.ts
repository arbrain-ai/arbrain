import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import * as L from '../../scripts/mundo/lib.mjs'
import { nombreHistorico } from '../../scripts/mundo/nombres-historicos.mjs'

// Lógica pura del nodo DATOS (2 dic 2026): selección por año, nombres, geometría, PNG terrarium y manifiesto contra el
// CONTRATO §1 (docs/builds/2026-12-02-modelo-del-mundo/CONTRATO.md).

const cuadro = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
const rasgo = (props: Record<string, unknown>, anillos: number[][][]) =>
  ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: anillos } })

test('historia: vigente el 1 de julio, con desde y hasta incluidos', () => {
  assert.equal(L.fechaCorte(1950), '1950-07-01')
  assert.equal(L.vigenteEn('1948-09-09', '2019-12-31', '1950-07-01'), true)
  assert.equal(L.vigenteEn('1950-07-01', '1950-07-01', '1950-07-01'), true)
  assert.equal(L.vigenteEn('1950-07-02', '2019-12-31', '1950-07-01'), false)
  assert.equal(L.vigenteEn('1893-10-03', '1954-04-30', '1954-07-01'), false)
  assert.equal(L.vigenteEn(null, '2019-12-31', '1950-07-01'), false)
  assert.equal(L.fechaISO('1950-10-01T23:00:00Z'), '1950-10-01')
  const rasgos = [
    { d: '1886-01-01', h: '1954-04-30', n: 'Indochina' },
    { d: '1954-05-01', h: '1975-04-30', n: 'Vietnam del Norte' },
    { d: '1954-05-01', h: '1975-04-30', n: 'Vietnam del Sur' },
    { d: '1975-05-01', h: '2019-12-31', n: 'Vietnam' },
  ]
  const nombres = (a: number) => L.seleccionarAnio(rasgos, a, (r: { d: string; h: string }) => [r.d, r.h]).map((r: { n: string }) => r.n)
  assert.deepEqual(nombres(1950), ['Indochina'])
  assert.deepEqual(nombres(1954), ['Vietnam del Norte', 'Vietnam del Sur'])
  assert.deepEqual(nombres(1975), ['Vietnam'])
  assert.deepEqual(L.aniosDe([1886, 1890]), [1886, 1887, 1888, 1889, 1890])
})

test('historia: qué cambió entre un año y el siguiente', () => {
  const p = (gwcode: number, nombre_es: string, tipo: string, desde: string) => ({ gwcode, nombre_es, tipo, desde })
  const a = [p(365, 'Unión Soviética', 'estado', '1945-08-15'), p(815, 'Indochina', 'dependencia', '1893-10-03'), p(70, 'México', 'estado', '1886-01-01')]
  const b = [p(365, 'Rusia', 'estado', '1991-12-26'), p(369, 'Ucrania', 'estado', '1991-12-01'), p(816, 'Vietnam del Norte', 'estado', '1954-05-01'), p(70, 'México', 'estado', '1886-01-01')]
  const c = L.cambiosEntre(a, b)
  assert.deepEqual(c.aparecen, ['Ucrania', 'Vietnam del Norte'])
  assert.deepEqual(c.desaparecen, ['Indochina'])
  assert.deepEqual(c.cambia_frontera, ['Rusia'])
  assert.deepEqual(c.cambia_nombre, ['Unión Soviética → Rusia'])
  assert.equal('independencia' in c, false, 'las listas vacías no se escriben')
  assert.deepEqual(L.cambiosEntre(b, b), {})
  assert.deepEqual(L.cambiosEntre([p(1, 'X', 'dependencia', 'a')], [p(1, 'X', 'estado', 'a')]), { independencia: ['X'] })
})

test('historia: estados independientes de Gleditsch y Ward (iisystem.dat)', () => {
  const gw = L.leerGW('731\tPRK\tKorea, People\'s Republic of\t09:09:1948\t31:12:2017\n815\tVNM\tVietnam\t01:01:1816\t01:01:1893\n')
  assert.deepEqual(gw[731], [['1948-09-09', '9999-12-31']])
  assert.deepEqual(gw[815], [['1816-01-01', '1893-01-01']])
})

test('historia: nombres en español por época', () => {
  assert.equal(nombreHistorico(365, 'Russia (Soviet Union)', '1950-07-01').nombre_es, 'Unión Soviética')
  assert.equal(nombreHistorico(365, 'Russia (Soviet Union)', '1900-07-01').nombre_es, 'Imperio ruso')
  assert.equal(nombreHistorico(365, 'Russia (Soviet Union)', '2000-07-01').nombre_es, 'Rusia')
  assert.equal(nombreHistorico(630, 'Iran (Persia)', '1930-07-01').nombre_es, 'Persia')
  assert.equal(nombreHistorico(630, 'Iran (Persia)', '1940-07-01').nombre_es, 'Irán')
  assert.equal(nombreHistorico(710, 'China', '1950-07-01').nombre_es, 'República Popular China')
  assert.equal(nombreHistorico(710, 'China', '1930-07-01').nombre_es, 'República de China')
  assert.equal(nombreHistorico(731, 'x', '1947-07-01').nombre_es, 'Corea (zona de ocupación soviética)')
  assert.equal(nombreHistorico(731, 'x', '1950-07-01').nombre_es, 'Corea del Norte')
  assert.equal(nombreHistorico(816, 'x', '1960-07-01').nombre_es, 'Vietnam del Norte')
  assert.equal(nombreHistorico(816, 'x', '1990-07-01').nombre_es, 'Vietnam')
  assert.equal(nombreHistorico(260, 'x', '1995-07-01').nombre_es, 'Alemania')
  assert.equal(nombreHistorico(70, 'Mexico', '1950-07-01').iso_a3, 'MEX')
  assert.equal(nombreHistorico(99999, 'Atlantis', '1950-07-01').nombre_es, 'Atlantis')
})

test('hoy: ISO de Natural Earth sin -99 y nombres corregidos', () => {
  assert.deepEqual(L.isoDePais({ iso_a3: '-99', iso_a3_eh: 'FRA', adm0_a3: 'FRA' }), { iso_a3: 'FRA', iso_oficial: true })
  assert.deepEqual(L.isoDePais({ iso_a3: '-99', iso_a3_eh: 'FRA', adm0_a3: 'CLP' }), { iso_a3: 'CLP', iso_oficial: false })
  assert.deepEqual(L.isoDePais({ iso_a3: '-99', iso_a3_eh: '-99', adm0_a3: 'KOS' }), { iso_a3: 'KOS', iso_oficial: false })
  const tw = L.propsPais({ ISO_A3: 'TWN', ADM0_A3: 'TWN', NAME_ES: 'República de China', NAME_EN: 'Taiwan', TYPE: 'Sovereign country', LABEL_X: 120.86821, LABEL_Y: 23.65243 })
  assert.equal(tw.nombre_es, 'Taiwán')
  assert.equal(tw.nombre_en, 'Taiwan')
  assert.equal(tw.tipo, 'estado')
  assert.deepEqual(tw.etiqueta, [120.8682, 23.6524])
  assert.equal(L.propsPais({ ISO_A3: 'MEX', ADM0_A3: 'MEX', NAME_ES: 'México', NAME_EN: 'Mexico', TYPE: 'Sovereign country' }).nombre_es, 'México')
  // Ronda 2: «Country» de NE es estado solo si es la unidad soberana (Reino Unido sí; Jersey, Hong Kong o Groenlandia no).
  assert.equal(L.propsPais({ ISO_A3: 'GBR', ADM0_A3: 'GBR', TYPE: 'Country', ADMIN: 'United Kingdom', SOVEREIGNT: 'United Kingdom' }).tipo, 'estado')
  assert.equal(L.propsPais({ ISO_A3: 'JEY', ADM0_A3: 'JEY', TYPE: 'Country', ADMIN: 'Jersey', SOVEREIGNT: 'United Kingdom' }).tipo, 'dependencia')
})

test('hoy: rango de ciudades (1 = capital o mayor)', () => {
  assert.equal(L.rangoCiudad({ capital: 'pais', poblacion: 300_000 }), 1)
  assert.equal(L.rangoCiudad({ capital: null, poblacion: 19_000_000 }), 1)
  assert.equal(L.rangoCiudad({ capital: 'region', poblacion: 50_000 }), 2)
  assert.equal(L.rangoCiudad({ capital: null, poblacion: 1_200_000 }), 2)
  assert.equal(L.rangoCiudad({ capital: null, poblacion: 300_000 }), 3)
  assert.equal(L.rangoCiudad({ capital: null, poblacion: null }), 4)
  const mx = L.propsCiudad({ NAME: 'Mexico City', NAME_ES: 'Ciudad de México', NAME_EN: 'Mexico City', FEATURECLA: 'Admin-0 capital', POP_MAX: 19028000, ADM0_A3: 'MEX' })
  assert.equal(mx.rango, 1)
  assert.equal(mx.capital, 'pais')
  assert.equal(L.propsRio({ name: 'Rio Grande', name_en: 'Rio Grande', featurecla: 'River', scalerank: 4 }).nombre_es, 'Bravo')
  assert.equal(L.propsFisico({ featurecla: 'Range/mtn', name: 'HIMALAYAS', name_es: 'Himalaya', scalerank: 1 }, 'tierra').tipo, 'cordillera')
  assert.equal(L.tipoFisico('gulf'), 'golfo')
})

test('geometría: redondeo, vértices repetidos y punto en polígono con agujero', () => {
  const g = L.redondearGeometria({ type: 'LineString', coordinates: [[1.00004, 2], [1.00001, 2], [3.12345, 4.98765]] }, 3)
  assert.deepEqual(g.coordinates, [[1, 2], [3.123, 4.988]])
  const dona = { type: 'Polygon', coordinates: [cuadro(0, 0, 10, 10), cuadro(4, 4, 6, 6)] }
  assert.equal(L.puntoEnGeometria(1, 1, dona), true)
  assert.equal(L.puntoEnGeometria(5, 5, dona), false)
  assert.equal(L.puntoEnGeometria(11, 5, dona), false)
  assert.equal(L.contarVertices(dona), 10)
  const anilloDegenerado = L.redondearGeometria({ type: 'Polygon', coordinates: [cuadro(0, 0, 1, 1), [[5, 5], [5.0001, 5], [5, 5]]] }, 2)
  assert.equal(anilloDegenerado.coordinates.length, 1, 'un anillo que se colapsa al redondear se descarta')
})

test('prueba de verdad: detecta Coreas, Taiwán y el paralelo 17', () => {
  const P = L.PUNTOS_ASIA
  const caja = ([lon, lat]: number[], d = 0.2) => cuadro(lon - d, lat - d, lon + d, lat + d)
  const base = [
    rasgo({ nombre_es: 'Corea del Norte' }, [caja(P.pyongyang)]),
    rasgo({ nombre_es: 'Corea del Sur' }, [caja(P.seul)]),
    rasgo({ nombre_es: 'Taiwán' }, [caja(P.taipei)]),
    rasgo({ nombre_es: 'China' }, [caja(P.pekin)]),
  ]
  const unido = [...base, rasgo({ nombre_es: 'Vietnam' }, [cuadro(106, 16, 108, 18)])]
  const partido = [...base, rasgo({ nombre_es: 'Vietnam del Norte' }, [cuadro(106, 17, 108, 18)]), rasgo({ nombre_es: 'Vietnam del Sur' }, [cuadro(106, 16, 108, 17)])]
  assert.equal(L.pruebaAsiaOriental(unido, { partido17: false }).ok, true)
  assert.equal(L.pruebaAsiaOriental(partido, { partido17: false }).ok, false)
  assert.equal(L.pruebaAsiaOriental(partido, { partido17: true }).ok, true)
  const unaCorea = [rasgo({ nombre_es: 'Corea' }, [cuadro(124, 34, 131, 43)]), ...unido.slice(2)]
  const r = L.pruebaAsiaOriental(unaCorea, { partido17: false })
  assert.equal(r.ok, false)
  assert.ok(r.lineas.some((l: string) => l.startsWith('FALLA dos Coreas')))
})

// PNG mínimo (RGB, 8 bits, filtros 0 y 1) para probar el decodificador terrarium sin archivos.
function pngRGB(ancho: number, alto: number, px: (x: number, y: number) => [number, number, number]) {
  const filas: number[] = []
  for (let y = 0; y < alto; y++) {
    const filtro = y % 2
    filas.push(filtro)
    let prev = [0, 0, 0]
    for (let x = 0; x < ancho; x++) {
      const v = px(x, y)
      for (let c = 0; c < 3; c++) filas.push(filtro === 1 ? (v[c] - prev[c] + 256) & 255 : v[c])
      prev = v
    }
  }
  const crc = (buf: Buffer) => {
    let c = ~0
    for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) }
    return ~c >>> 0
  }
  const trozo = (tipo: string, datos: Buffer) => {
    const t = Buffer.concat([Buffer.from(tipo, 'latin1'), datos])
    const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length)
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(t))
    return Buffer.concat([largo, t, c])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo('IHDR', ihdr), trozo('IDAT', deflateSync(Buffer.from(filas))), trozo('IEND', Buffer.alloc(0))])
}

test('relieve: decodifica PNG terrarium y lee alturas de tierra y fondo marino', () => {
  const terr = (h: number): [number, number, number] => { const v = h + 32768; return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v % 1) * 256)] }
  const buf = pngRGB(4, 4, (x, y) => terr(x === 0 && y === 0 ? 8848 : x === 3 && y === 3 ? -10994 : 0))
  assert.equal(L.esPNGCompleto(buf), true)
  assert.equal(L.esPNGCompleto(buf.subarray(0, buf.length - 6)), false)
  const png = L.leerPNG(buf)
  assert.equal(png.ancho, 4)
  assert.equal(png.canales, 3)
  assert.deepEqual(L.rangoAlto(png), { min: -10994, max: 8848 })
  assert.equal(L.altoEnPunto(png, [0, 0, 0], -179.9, 84), 8848)
  assert.equal(L.altoTerrarium(128, 0, 0), 0)
  assert.equal(L.altoMapbox(1, 134, 160), 0)
  assert.deepEqual(L.teselaDe(-99.13, 19.43, 6), [6, 14, 28])
  assert.equal(L.totalTeselas(0, 6), 5461)
})

const manifiestoValido = () => ({
  version: 'v1', generado: '2026-12-02T17:00:00Z',
  fuentes: { ne: { nombre: 'Natural Earth', url: 'https://x', licencia: 'Dominio público', atribucion: 'Made with Natural Earth' } },
  relieve: { teselas: '/api/mundo/dem/{z}/{x}/{y}.png', codificacion: 'terrarium', tamano: 256, minzoom: 0, maxzoom: 6, fuente: 'ne' },
  vectores: Object.fromEntries(L.VECTORES_CONTRATO.map((k: string) => [k, { url: `/api/mundo/vectores/${k}.geojson`, fuente: 'ne' }])),
  historia: { rango: [1886, 2019], url: '/api/mundo/historia/{anio}.geojson', propiedades: 'iso_a3?, nombre_es', fuente: 'ne' },
})

test('manifiesto: valida la forma del CONTRATO §1', () => {
  assert.deepEqual(L.validarManifiesto(manifiestoValido(), { exigir: ['vectores', 'relieve', 'historia'] }), [])
  const sinPaises = manifiestoValido(); delete (sinPaises.vectores as Record<string, unknown>).paises
  assert.ok(L.validarManifiesto(sinPaises).some((e: string) => e.includes('vectores.paises')))
  const malaCodif = manifiestoValido(); (malaCodif.relieve as Record<string, unknown>).codificacion = 'png'
  assert.ok(L.validarManifiesto(malaCodif).some((e: string) => e.includes('codificacion')))
  const fuenteRota = manifiestoValido(); fuenteRota.historia.fuente = 'no-existe'
  assert.ok(L.validarManifiesto(fuenteRota).some((e: string) => e.includes('historia.fuente')))
  const sinLicencia = manifiestoValido(); sinLicencia.fuentes.ne.licencia = ''
  assert.ok(L.validarManifiesto(sinLicencia).some((e: string) => e.includes('licencia')))
  // Entrega por capas: un manifiesto con solo vectores es válido mientras no se exijan las demás.
  const parcial = manifiestoValido() as Record<string, unknown>; delete parcial.relieve; delete parcial.historia
  assert.deepEqual(L.validarManifiesto(parcial), [])
  assert.ok(L.validarManifiesto(parcial, { exigir: ['vectores', 'relieve', 'historia'] }).length > 0)
  assert.equal(L.rutaDeURL('/api/mundo/glifos/Noto%20Sans%20Regular/0-255.pbf'), 'glifos/Noto Sans Regular/0-255.pbf')
  assert.equal(L.rutaDeURL('/api/mundo/vectores/paises.geojson?v=ab12cd34ef'), 'vectores/paises.geojson')
  assert.equal(L.conVersion('/api/mundo/dem/{z}/{x}/{y}.png', 'abc'), '/api/mundo/dem/{z}/{x}/{y}.png?v=abc')
  const conV = manifiestoValido(); conV.historia.url = L.conVersion(conV.historia.url, 'abc')
  assert.deepEqual(L.validarManifiesto(conV), [])
})
