// El relato del tiempo (ronda 3): el titular-veredicto de un año, lo que cambió ESE año (el play), lo que no es como hoy
// (el oro) y la penumbra en tres escalones. Con el índice tal como lo publica el nodo de datos hoy y con su resumen nuevo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relatoDe, fraseCambios, nombresQueCambiaron, distintoDeHoy, destacadosPorArea, enLista, type IndiceHistoria } from '../../src/features/mundo/relato'
import { paisesDe, type Pais } from '../../src/features/mundo/lugares'
import { escalones, luces } from '../../src/features/mundo/estilo'
import { createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec'

const geo = (props: Record<string, unknown>, lado: number, lon = 0, lat = 0) => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + lado, lat], [lon + lado, lat + lado], [lon, lat + lado], [lon, lat]]] } }) as never

const INDICE: IndiceHistoria = {
  rango: [1886, 2019],
  anios: {
    '1947': { estados: 70, dependencias: 95, cambios_desde_el_anterior: { independencia: ['India', 'Pakistán'], cambia_frontera: ['Birmania'] } },
    '1948': { estados: 74, dependencias: 92, cambios_desde_el_anterior: { aparecen: ['Corea del Norte', 'Corea del Sur'], cambia_nombre: ['Ceilán (colonia británica) → Sri Lanka'] } },
    '1950': { estados: 82, dependencias: 90, cambios_desde_el_anterior: { aparecen: ['Taiwán (República de China)'] } },
    '1951': { estados: 82, dependencias: 90 },
    '2019': { estados: 196, dependencias: 7 },
  },
}

test('veredicto: sin resumen de datos, la cuenta contra hoy', () => {
  const r = relatoDe(INDICE, 1950)
  assert.equal(r.veredicto, '82 estados y 90 colonias y territorios; hoy, 196 estados.')
  assert.equal(r.cuenta, null, 'no se dice dos veces')
  assert.equal(r.eseAnio, 'Aparece Taiwán.', 'el paréntesis aclaratorio no va en la frase')
  assert.deepEqual(r.cambiaron, ['Taiwán (República de China)'], 'los nombres completos, para encontrar su polígono')
  assert.equal(relatoDe(INDICE, 1951).eseAnio, null, 'un año sin cambios no inventa uno')
  assert.equal(relatoDe(INDICE, 2019).veredicto, '196 estados y 7 colonias y territorios, como hoy.')
  assert.equal(relatoDe(null, 1950).veredicto, null, 'sin índice, sin veredicto (no se inventa)')
  assert.equal(relatoDe(INDICE, 1700).veredicto, null)
})

test('lo que cambió ese año: lo que más pesa primero, dos clases a lo más, nombres nuevos para encontrarlos', () => {
  assert.equal(fraseCambios(INDICE.anios['1947'].cambios_desde_el_anterior), 'Se independizan India y Pakistán. Cambia la frontera de Birmania.')
  assert.equal(fraseCambios(INDICE.anios['1948'].cambios_desde_el_anterior), 'Aparecen Corea del Norte y Corea del Sur. Ceilán pasa a llamarse Sri Lanka.')
  assert.deepEqual(nombresQueCambiaron(INDICE.anios['1948'].cambios_desde_el_anterior), ['Corea del Norte', 'Corea del Sur', 'Sri Lanka'])
  assert.equal(enLista(['A', 'B', 'C', 'D', 'E']), 'A, B, C y 2 más')
  assert.equal(fraseCambios({}), null)
})

test('el resumen del nodo de datos manda: su titular, o la frase que habla de lo que se ve', () => {
  // La forma que publica DATOS ronda 2 (historia/indice.json › anios[a].resumen; frases[0] es la cuenta).
  const resumen = {
    estados: 82, dependencias: 90, estados_hoy: 174, distintos_de_hoy: 38,
    titular: 'Unión Soviética (URSS) abarcaba, además de Rusia, lo que hoy son Kazajistán, Ucrania, Turkmenistán y 11 países más.',
    frases: [
      '82 estados independientes y 90 territorios dependientes (hoy, 174 en el mismo sistema); 38 de 172 polígonos son distintos de hoy.',
      'Unión Soviética (URSS) abarcaba, además de Rusia, lo que hoy son Kazajistán, Ucrania, Turkmenistán y 11 países más.',
      'Tíbet era lo que hoy es parte de República Popular China.',
      'República Popular China tenía un 19 % menos de territorio que hoy.',
    ],
    notas: ['Guerra de Corea desde el 25 jun 1950…'],
  }
  const indice: IndiceHistoria = { ...INDICE, hoy: { anio: 2019, estados: 174 }, anios: { ...INDICE.anios, '1950': { ...INDICE.anios['1950'], resumen } } }
  const r = relatoDe(indice, 1950)
  assert.equal(r.veredicto, resumen.titular, 'sin saber qué se ve, lo que más salta en el mundo')
  assert.equal(r.cuenta, '82 estados y 90 colonias y territorios; hoy, 174 estados.')
  assert.equal(r.cuentaLarga, resumen.frases[0])
  // Mirando Asia oriental: el Tíbet y China a la vista, la Unión Soviética no.
  const v = (nombre: string, extra: Partial<Pais> = {}) => ({ clave: nombre, nombre, corto: nombre, epoca: null, nombreHoy: null, km2: 1, ...extra })
  const asia = relatoDe(indice, 1950, { aLaVista: [v('República Popular China'), v('Tíbet'), v('Corea del Norte'), v('Corea del Sur')] })
  assert.equal(asia.veredicto, 'Tíbet era lo que hoy es parte de República Popular China.')
  // Mirando Europa del Este con la URSS a la vista, su titular.
  const europa = relatoDe(indice, 1950, { aLaVista: [v('Unión Soviética', { epoca: 'Unión Soviética (URSS)' }), v('Polonia')] })
  assert.equal(europa.veredicto, resumen.titular)
  // Lo distinto que se ve es la línea del oro (no lo distinto del otro lado del mundo).
  const dist = paisesDe({ features: [geo({ iso_a3: null, nombre_es: 'Tíbet', distinto_de_hoy: true }, 10, 85, 30), geo({ iso_a3: null, nombre_es: 'Sudán anglo-egipcio', distinto_de_hoy: true }, 15, 25, 5)] })
  const conOro = relatoDe(indice, 1950, { distintos: dist, aLaVista: [v('Tíbet', { clave: 'Tíbet' })] })
  assert.deepEqual(conOro.destacados, ['Tíbet'])
})


test('distinto de hoy: manda el dato; sin él, colonias, estados sin par o con otra superficie', () => {
  const hoy = paisesDe({ features: [geo({ iso_a3: 'KOR', nombre_es: 'Corea del Sur' }, 1, 127, 35), geo({ iso_a3: 'CHN', nombre_es: 'China' }, 30, 80, 20)] })
  const porIso = new Map(hoy.map(p => [p.iso3!, p]))
  const anio = paisesDe({ features: [
    geo({ iso_a3: 'KOR', nombre_es: 'Corea del Sur', tipo: 'estado' }, 1, 127, 35),
    geo({ iso_a3: 'CHN', nombre_es: 'República Popular China', tipo: 'estado' }, 24, 80, 20),
    geo({ iso_a3: null, nombre_es: 'Vietnam (Indochina francesa: Tonkín, Annam y Cochinchina)', tipo: 'dependencia' }, 5, 102, 10),
    geo({ iso_a3: 'PRK', nombre_es: 'Corea del Norte', tipo: 'estado', distinto_de_hoy: false, nombre_epoca: 'Corea del Norte' }, 1, 125, 39),
    geo({ iso_a3: 'TWN', nombre_es: 'Taiwán (República de China)', tipo: 'estado', distinto_de_hoy: true, nombre_epoca: 'República de China' }, 1, 120, 22),
  ] })
  const d = (clave: string) => distintoDeHoy(anio.find(p => p.clave === clave)!, porIso)
  assert.equal(d('KOR'), false, 'mismo ISO y misma superficie: como hoy')
  assert.equal(d('CHN'), true, 'mismo ISO pero ~36 % menos superficie')
  assert.equal(d('Vietnam (Indochina francesa: Tonkín, Annam y Cochinchina)'), true, 'una colonia no es como hoy')
  assert.equal(d('PRK'), false, 'el dato manda aunque no tenga par en «hoy»')
  assert.equal(d('TWN'), true)
  // El nombre de la época es el que se rotula; el de hoy sigue siendo el nombre (Levy lo encuentra igual).
  const twn = anio.find(p => p.clave === 'TWN')!
  assert.equal(twn.corto, 'República de China')
  assert.equal(twn.nombre, 'Taiwán (República de China)')
  assert.deepEqual(destacadosPorArea(anio.filter(p => d(p.clave)), 2), ['República Popular China', 'Vietnam'])
})

test('escalones de luz: lo iluminado, luego lo distinto, luego la penumbra (MapLibre los evalúa así)', () => {
  const L = luces(false, true)
  const velo = escalones([], ['VNM', 'Vietnam (Indochina francesa)'], L.velo.ilu, L.velo.dist, L.velo.resto)
  const borde = escalones([], ['VNM'], L.distintoBorde.ilu, L.distintoBorde.dist, L.distintoBorde.resto)
  const ev = (expr: unknown, props: Record<string, unknown>, spec = latest.paint_fill['fill-opacity']) => {
    const e = createPropertyExpression(expr as never, spec as never)
    assert.equal(e.result, 'success', JSON.stringify(e.value))
    return (e.value as { evaluate: (g: unknown, f: unknown) => number }).evaluate({ zoom: 3 }, { type: 'Polygon', properties: props })
  }
  assert.equal(ev(velo, { iso_a3: null, nombre_es: 'Vietnam (Indochina francesa)' }), 0, 'lo distinto no se vela')
  assert.equal(ev(velo, { iso_a3: 'THA', nombre_es: 'Tailandia' }), L.velo.resto, 'lo que es como hoy, a la penumbra')
  assert.ok(L.velo.resto > 0.2, 'una penumbra que se ve')
  assert.equal(ev(borde, { iso_a3: 'VNM' }, latest.paint_line['line-opacity']), L.distintoBorde.dist)
  // Con luz de Levy, lo iluminado manda aunque también sea distinto; lo distinto queda como hilo tenue.
  const C = luces(true, true)
  const velo2 = escalones(['VNM'], ['VNM', 'IND'], C.velo.ilu, C.velo.dist, C.velo.resto)
  assert.equal(ev(velo2, { iso_a3: 'VNM' }), 0)
  assert.ok(ev(velo2, { iso_a3: 'IND' }) > 0.3)
  assert.ok(C.distintoBorde.dist < L.distintoBorde.dist)
  // En «hoy» sin luz de nadie no hay velo de países (el foco lo pone la luz del lienzo).
  assert.equal(luces(false, false).velo.resto, 0)
})

test('Pais con época: los campos nuevos son opcionales (el globo no se rompe sin ellos)', () => {
  const [p] = paisesDe({ features: [geo({ iso_a3: 'KOR', nombre_es: 'Corea del Sur' }, 1)] }) as Pais[]
  assert.equal(p.epoca, null)
  assert.equal(p.distintoDato, null)
})
