#!/usr/bin/env node
// Verificador de los datos del planeta (nodo DATOS, 2 dic 2026). Solo Node, sin dependencias: lo re-corre el
// orquestador. Una línea OK/FALLA por capa del manifiesto + la prueba de verdad de Asia oriental (CONTRATO §1).
//   node arbrain/scripts/mundo/verificar.mjs            → código 0 si todo pasa
//   ARBRAIN_MUNDO_DIR=/otra/carpeta node …/verificar.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import * as L from './lib.mjs'
import * as G from './geometria.mjs'
import { AUDITORIA_NOMBRES } from './auditoria-nombres.mjs'
import { UMBRAL_DISTINTO } from './comparar.mjs'
import { CIUDADES_RENOMBRADAS } from './correcciones.mjs'

const DIR = process.env.ARBRAIN_MUNDO_DIR || path.join(homedir(), '.local/share/arbrain/mundo')
const TOPES = { paises: 3.2e6, vectorCualquiera: 4e6, anio: 1.6e6, total: 2.5e9 }
let fallas = 0
const ok = (cond, linea) => { console.log(`${cond ? 'OK   ' : 'FALLA'} ${linea}`); if (!cond) fallas++; return cond }
const mb = b => `${(b / 1e6).toFixed(2)} MB`
const leer = rel => readFileSync(path.join(DIR, rel))

function pesoCarpeta(dir) {
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) t += pesoCarpeta(p)
    else if (e.isFile()) t += statSync(p).size
  }
  return t
}

function main() {
  const mf = path.join(DIR, 'manifiesto.json')
  if (!ok(existsSync(mf), `manifiesto.json en ${DIR}`)) return
  const m = JSON.parse(readFileSync(mf, 'utf8'))
  const errores = L.validarManifiesto(m, { exigir: ['vectores', 'relieve', 'historia'] })
  ok(errores.length === 0, `manifiesto cumple CONTRATO §1 (versión ${m.version}, generado ${m.generado})${errores.length ? ': ' + errores.join('; ') : ''}`)
  for (const [id, f] of Object.entries(m.fuentes ?? {})) ok(!!f.licencia && !!f.url, `fuente ${id}: ${f.licencia.split('.')[0].slice(0, 90)}`)

  // Vectores de hoy
  let paises = null
  for (const [capa, v] of Object.entries(m.vectores ?? {})) {
    const rel = L.rutaDeURL(v.url)
    if (!existsSync(path.join(DIR, rel))) { ok(false, `vectores.${capa}: falta ${rel}`); continue }
    const buf = leer(rel)
    let g
    try { g = JSON.parse(buf.toString('utf8')) } catch { ok(false, `vectores.${capa}: no abre como JSON`); continue }
    const n = g.features?.length ?? 0
    const tope = capa === 'paises' ? TOPES.paises : TOPES.vectorCualquiera
    const conNombre = g.features.filter(f => f.properties?.nombre_es).length
    let extra = ''
    let bien = g.type === 'FeatureCollection' && n > 0 && buf.length <= tope && g.features.every(f => f.geometry)
    if (capa === 'paises') {
      paises = g.features
      const completos = g.features.filter(f => f.properties.nombre_es && f.properties.nombre_en && f.properties.iso_a3).length
      bien &&= completos === n
      extra = `, ${completos}/${n} con nombre_es+nombre_en+iso_a3`
    } else if (capa === 'ciudades') {
      const r1 = g.features.filter(f => f.properties.rango === 1).length
      bien &&= g.features.every(f => f.properties.nombre_es && Number.isInteger(f.properties.rango))
      extra = `, ${r1} de rango 1, ${conNombre} con nombre_es`
    } else if (['rios', 'lagos', 'fisico', 'fisico_areas'].includes(capa)) extra = `, ${conNombre} con nombre_es`
    ok(bien, `vectores.${capa}: ${rel} abre, ${n} rasgos, ${mb(buf.length)} (tope ${mb(tope)})${extra}`)
  }

  // Nombres de hoy: renombres oficiales posteriores a Natural Earth 5.1.2 y rótulos del Caribe
  if (m.vectores?.ciudades && m.vectores?.fisico && paises) {
    const ciudades = JSON.parse(leer(L.rutaDeURL(m.vectores.ciudades.url)).toString('utf8')).features.map(f => f.properties)
    const fisico = JSON.parse(leer(L.rutaDeURL(m.vectores.fisico.url)).toString('utf8')).features.map(f => f.properties)
    const astana = ciudades.find(c => c.nombre_es === 'Astana' && c.pais_a3 === 'KAZ')
    const vencidos = ciudades.filter(c => CIUDADES_RENOMBRADAS.some(r => c.nombre_es === r.antes && c.pais_a3 === r.pais_a3 && (!r.region || r.region === c.region)))
    const renombradas = ciudades.filter(c => c.renombrada).map(c => `${c.nombre_anterior} → ${c.nombre_es}`)
    ok(astana?.capital === 'pais' && astana?.rango === 1 && astana?.nombre_anterior === 'Nur-Sultán' && !ciudades.some(c => /Nur-Sult/.test(c.nombre_es)) && !vencidos.length && renombradas.length === CIUDADES_RENOMBRADAS.length,
      `ciudades de hoy: Astana capital de Kazajistán (antes «${astana?.nombre_anterior}»); ${renombradas.length}/${CIUDADES_RENOMBRADAS.length} renombres oficiales aplicados (${renombradas.join(', ')}); Pekín, Bombay y Kiev se quedan como exónimos`)
    const isla = n => fisico.find(f => f.nombre_es === n && f.tipo === 'isla')
    const caribe = paises.filter(f => f.properties.subregion === 'Caribbean').map(f => f.properties)
    const sinNombre = caribe.filter(p => !p.nombre_es || !p.etiqueta)
    const pri = caribe.find(p => p.iso_a3 === 'PRI'), hti = caribe.find(p => p.iso_a3 === 'HTI'), dom = caribe.find(p => p.iso_a3 === 'DOM')
    ok(isla('La Española')?.pais_homonimo === null && isla('Cuba')?.pais_homonimo === 'CUB' && isla('Granada') && !sinNombre.length && hti.min_etiqueta <= pri.min_etiqueta && dom.min_etiqueta <= pri.min_etiqueta,
      `Caribe: ${caribe.length - sinNombre.length}/${caribe.length} países y dependencias con nombre y punto de rótulo; Haití (${hti?.min_etiqueta}) y República Dominicana (${dom?.min_etiqueta}) se rotulan no después que Puerto Rico (${pri?.min_etiqueta}); isla «La Española» sin país homónimo (su rótulo no sobra), «Cuba» = CUB`)
  }

  // Relieve
  const r = m.relieve
  if (r) {
    let total = 0
    const porNivel = []
    for (let z = r.minzoom; z <= r.maxzoom; z++) {
      const dz = path.join(DIR, 'dem', String(z))
      let n = 0
      if (existsSync(dz)) for (const x of readdirSync(dz)) for (const y of readdirSync(path.join(dz, x))) if (y.endsWith('.png')) n++
      porNivel.push(`z${z}:${n}/${4 ** z}`)
      ok(n === 4 ** z, `relieve z${z}: ${n} de ${4 ** z} teselas`)
      total += n
    }
    // Picos y fosas reales: el Everest (8 849 m) y la fosa de las Marianas (≈ −10 900 m) a maxzoom.
    const alto = (lon, lat) => {
      const t = L.teselaDe(lon, lat, r.maxzoom)
      const png = L.leerPNG(leer(`dem/${t.join('/')}.png`))
      return { ...L.rangoAlto(png, r.codificacion), t: t.join('/'), png, aqui: L.altoEnPunto(png, t, lon, lat, r.codificacion) }
    }
    const ev = alto(86.925, 27.988), ma = alto(142.2, 11.35), mx = alto(-99.13, 19.43), ori = alto(-97.27, 19.03)
    ok(ev.png.ancho === r.tamano && ev.max > 7800, `relieve Himalaya (tesela ${ev.t}): máximo ${Math.round(ev.max)} m (Everest 8 849 m), ${ev.png.ancho}×${ev.png.alto} ${r.codificacion}`)
    ok(ma.min < -9000, `relieve fondo marino (tesela ${ma.t}): mínimo ${Math.round(ma.min)} m (fosa de las Marianas ≈ −10 900 m)`)
    ok(Math.abs(mx.aqui - 2240) < 400 && ori.max > 5000, `relieve México: ${Math.round(mx.aqui)} m en el Zócalo (tesela ${mx.t}; ≈ 2 240 m); máximo ${Math.round(ori.max)} m en la tesela del Pico de Orizaba (${ori.t}; 5 636 m)`)
    // Ronda 2: relieve parejo. z7 completo en todo el planeta; maxzoom_tierra solo por compatibilidad (= maxzoom).
    ok(r.maxzoom >= 7 && r.maxzoom_tierra === r.maxzoom && !r.teselas_tierra, `relieve parejo: maxzoom ${r.maxzoom} en todo el planeta (mar incluido); maxzoom_tierra = ${r.maxzoom_tierra} solo por compatibilidad`)
    {
      // ¿Los dos niveles más finos dicen la misma altura? Delhi → meseta tibetana: z(max) promediado 2×2 contra z(max−1).
      const z = r.maxzoom - 1
      const altos = png => { const a = new Float64Array(png.ancho * png.alto); for (let i = 0; i < a.length; i++) { const k = i * png.canales; a[i] = L.altoTerrarium(png.px[k], png.px[k + 1], png.px[k + 2]) } return a }
      const [, x0, y0] = L.teselaDe(77, 34, z), [, x1, y1] = L.teselaDe(92, 27, z)
      let n = 0, sesgo = 0, abs = 0, faltan = 0
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const padre = altos(L.leerPNG(leer(`dem/${z}/${x}/${y}.png`)))
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const rel = `dem/${z + 1}/${2 * x + dx}/${2 * y + dy}.png`
          if (!existsSync(path.join(DIR, rel))) { faltan++; continue }
          const h = altos(L.leerPNG(leer(rel)))
          for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
            const m = (h[2 * j * 256 + 2 * i] + h[2 * j * 256 + 2 * i + 1] + h[(2 * j + 1) * 256 + 2 * i] + h[(2 * j + 1) * 256 + 2 * i + 1]) / 4
            const d = m - padre[(dy * 128 + j) * 256 + dx * 128 + i]
            sesgo += d; abs += Math.abs(d); n++
          }
        }
      }
      ok(!faltan && Math.abs(sesgo / n) < 5, `relieve Delhi → Tíbet: z${z + 1} promediado contra z${z}, sesgo medio ${(sesgo / n).toFixed(1)} m y |Δ| medio ${(abs / n).toFixed(0)} m (solo resolución: los dos niveles miden la misma altura; una costura de luz entre niveles vendría del sombreado por tesela, no de los datos)`)
    }
    for (const [z, info] of Object.entries(r.teselas_tierra ?? {})) {
      const dz = path.join(DIR, 'dem', z)
      let n = 0
      if (existsSync(dz)) for (const x of readdirSync(dz)) for (const y of readdirSync(path.join(dz, x))) if (y.endsWith('.png')) n++
      ok(n >= info.teselas && n > 0, `relieve z${z} (solo tierra): ${n} teselas en disco (al menos las ${info.teselas} del manifiesto), ${mb(info.bytes)}`)
    }
    ok(total === L.totalTeselas(r.minzoom, r.maxzoom), `relieve: ${total} teselas z${r.minzoom}–z${r.maxzoom}, ${r.codificacion} ${r.tamano}px (${porNivel.join(' ')})`)
  }

  // Historia
  const h = m.historia
  if (h) {
    const anios = L.aniosDe(h.rango)
    let faltan = [], grandes = [], malos = [], mayor = 0, rasgos = 0
    for (const a of anios) {
      const rel = L.rutaDeURL(h.url.replace('{anio}', a))
      if (!existsSync(path.join(DIR, rel))) { faltan.push(a); continue }
      const buf = leer(rel)
      mayor = Math.max(mayor, buf.length)
      if (buf.length > TOPES.anio) grandes.push(a)
      const g = JSON.parse(buf.toString('utf8'))
      rasgos += g.features.length
      const corte = L.fechaCorte(a)
      if (!g.features.length || !g.features.every(f => {
        const p = f.properties
        return p.nombre_es && p.nombre_en && ['estado', 'dependencia'].includes(p.tipo) && p.desde <= corte && corte <= p.hasta
      })) malos.push(a)
    }
    ok(!faltan.length && !grandes.length && !malos.length,
      `historia ${h.rango[0]}–${h.rango[1]}: ${anios.length - faltan.length}/${anios.length} años, ${rasgos} polígonos, el mayor ${mb(mayor)} (tope ${mb(TOPES.anio)}), propiedades y vigencia al 1 de julio`
      + (faltan.length ? `; faltan ${faltan.join(',')}` : '') + (grandes.length ? `; pesados ${grandes.join(',')}` : '') + (malos.length ? `; malos ${malos.join(',')}` : ''))

    if (h.indice) {
      const ind = JSON.parse(leer(L.rutaDeURL(h.indice)).toString('utf8'))
      const c91 = ind.anios?.[1992]?.cambios_desde_el_anterior ?? {}
      ok(Object.keys(ind.anios ?? {}).length === anios.length && (c91.aparecen ?? []).includes('Ucrania'),
        `historia/indice.json: ${Object.keys(ind.anios ?? {}).length} años; de 1991 a 1992 aparecen ${(c91.aparecen ?? []).length} (${(c91.aparecen ?? []).slice(0, 4).join(', ')}…)`)
    }

    // Prueba de verdad de Asia oriental
    const anio = a => JSON.parse(leer(L.rutaDeURL(h.url.replace('{anio}', a))).toString('utf8')).features
    for (const [etiqueta, rasgosAnio, partido17] of [
      ['1950', anio(1950), false],
      ['1955 (control: el paralelo 17 sí parte)', anio(1955), true],
      ['hoy (vectores.paises)', paises ?? [], false],
    ]) {
      const p = L.pruebaAsiaOriental(rasgosAnio, { partido17 })
      ok(p.ok, `verdad ${etiqueta}`)
      for (const l of p.lineas) console.log(`        ${l}`)
    }
  }

  // Correcciones declaradas (correcciones.mjs), comprobadas sobre los archivos que sirve /api/mundo
  if (h) {
    const anio = a => JSON.parse(leer(L.rutaDeURL(h.url.replace('{anio}', a))).toString('utf8')).features
    const quien = (rs, lon, lat) => rs.find(f => L.puntoEnGeometria(lon, lat, f.geometry))?.properties ?? null
    const lineas = []
    let bien = true
    const chequeo = (cond, txt) => { lineas.push(`${cond ? 'OK' : 'FALLA'} ${txt}`); bien &&= !!cond }
    const PUNTOS = { kaesong: [126.55, 37.97], ongjin: [125.36, 37.93], sokcho: [128.59, 38.2], seul: [126.98, 37.57], pechenga: [31.17, 69.55], kinmen: [118.38, 24.45], xiamen: [118.1, 24.48] }
    const TOL_COREA = 1e-6  // grados: el corte se escribe exactamente en 38.000000
    for (const a of [1946, 1950, 1953]) {
      const rs = anio(a), n = rs.find(f => f.properties.gwcode === 731), s = rs.find(f => f.properties.gwcode === 732)
      const borde = n && s ? G.bordeComun(n.geometry, s.geometry) : []
      const desv = Math.max(...borde.flat().map(([, y]) => Math.abs(y - 38)))
      chequeo(borde.length > 0 && desv <= TOL_COREA, `${a}: frontera común Norte–Sur de ${Math.round(G.largoKm(borde))} km, toda sobre el paralelo 38 (desviación máx ${desv.toExponential(1)}°, tolerancia ${TOL_COREA}°)`)
      chequeo(quien(rs, ...PUNTOS.kaesong)?.gwcode === 732 && quien(rs, ...PUNTOS.ongjin)?.gwcode === 732 && quien(rs, ...PUNTOS.sokcho)?.gwcode === 731,
        `${a}: Kaesong y Ongjin en ${quien(rs, ...PUNTOS.kaesong)?.nombre_es}; Sokcho en ${quien(rs, ...PUNTOS.sokcho)?.nombre_es}`)
    }
    {
      const rs = anio(1950), s = rs.find(f => f.properties.gwcode === 732)
      chequeo(/25 jun 1950/.test(s?.properties.nota_epoca ?? ''), `1950: la nota de Corea del Sur dice que la guerra empezó el 25 jun 1950 («${(s?.properties.nota_epoca ?? '').slice(0, 60)}…»)`)
    }
    for (const a of [1954, 2019]) {
      const rs = anio(a), n = rs.find(f => f.properties.gwcode === 731), s = rs.find(f => f.properties.gwcode === 732)
      const borde = n && s ? G.bordeComun(n.geometry, s.geometry) : []
      const lats = borde.flat().map(([, y]) => y)
      chequeo(borde.length > 0 && Math.min(...lats) < 37.9 && Math.max(...lats) > 38.5 && quien(rs, ...PUNTOS.kaesong)?.gwcode === 731 && quien(rs, ...PUNTOS.sokcho)?.gwcode === 732,
        `${a}: frontera = línea de demarcación de 1953 (${Math.round(G.largoKm(borde))} km, de ${Math.min(...lats).toFixed(2)}° a ${Math.max(...lats).toFixed(2)}° N); Kaesong en el Norte, Sokcho en el Sur`)
    }
    {
      const v54 = L.pruebaAsiaOriental(anio(1954), { partido17: false }), v55 = L.pruebaAsiaOriental(anio(1955), { partido17: true })
      chequeo(v54.ok && v55.ok, `Vietnam: el 1 jul 1954 sin partir (Ginebra fue el 21 jul) y el 1 jul 1955 partido`)
    }
    {
      const p = a => quien(anio(a), ...PUNTOS.pechenga)?.gwcode
      chequeo(p(1919) === 365 && p(1921) === 375 && p(1940) === 375 && p(1944) === 375 && p(1945) === 365, `Petsamo: ruso en 1919, finlandés de 1921 a 1944, soviético desde 1945 (${[1919, 1921, 1940, 1944, 1945].map(a => `${a}:${p(a)}`).join(' ')})`)
    }
    {
      const rs = anio(1950)
      chequeo(quien(rs, ...PUNTOS.kinmen)?.gwcode === 713 && quien(rs, ...PUNTOS.xiamen)?.gwcode === 710, `Kinmen 1950 con ${quien(rs, ...PUNTOS.kinmen)?.nombre_es}; Xiamen con ${quien(rs, ...PUNTOS.xiamen)?.nombre_es}`)
    }
    ok(bien, `correcciones declaradas (${(h.correcciones ?? []).map(c => c.id).join(', ')})`)
    for (const l of lineas) console.log(`        ${l}`)

    // Nombres de época: los casos auditados, por punto, sobre los archivos servidos
    const porAnio = {}
    const rsDe = a => (porAnio[a] ??= anio(a))
    const malos = []
    for (const [a, lugar, lon, lat, codigo, esperado] of AUDITORIA_NOMBRES) {
      const p = quien(rsDe(a), lon, lat)
      if (!p || p.gwcode !== codigo || p.nombre_epoca !== esperado) malos.push(`${a} ${lugar}: ${p ? `${p.gwcode} «${p.nombre_epoca}»` : '∅'} ≠ ${codigo} «${esperado}»`)
    }
    const ej = AUDITORIA_NOMBRES.filter(([a]) => a === 1950).slice(0, 4).map(([a, l, , , , e]) => `${l} ${a}: ${e}`).join(' · ')
    ok(!malos.length, `nombre_epoca: ${AUDITORIA_NOMBRES.length - malos.length}/${AUDITORIA_NOMBRES.length} casos auditados de 1886 a 2019 (${ej}…)`)
    for (const m of malos) console.log(`        FALLA ${m}`)

    // distinto_de_hoy: todas las propiedades presentes y los casos que definen el umbral
    let sinProps = 0
    for (const a of L.aniosDe(h.rango)) for (const f of rsDe(a)) {
      const p = f.properties
      if (typeof p.nombre_epoca !== 'string' || !p.nombre_epoca || typeof p.distinto_de_hoy !== 'boolean' || typeof p.diferencia_hoy !== 'number' || typeof p.nombre_distinto_de_hoy !== 'boolean' || !Array.isArray(p.correcciones)) sinProps++
    }
    const d = (a, lon, lat) => { const p = quien(rsDe(a), lon, lat); return p ? [p.distinto_de_hoy, p.diferencia_hoy, p.nombre_epoca] : [null, null, '∅'] }
    const casos = [
      [1950, 126.98, 37.57, true, 'Corea del Sur 1950 (paralelo 38)'], [1950, 105.85, 21.03, true, 'Indochina 1950 (no existe hoy)'],
      [1950, 2.35, 48.85, false, 'Francia 1950'], [1900, 2.35, 48.85, true, 'Francia 1900 (sin Alsacia-Lorena)'],
      [2010, 30.52, 50.45, true, 'Ucrania 2010 (con Crimea)'], [1990, 46.7, 24.7, false, 'Arabia Saudita 1990 (frontera con Yemen de 2000: 1.6 %, bajo el umbral)'],
      [1950, 121.56, 25.03, false, 'República de China 1950 = hoy (con Kinmen)'], [2019, 37.62, 55.75, false, 'Rusia 2019'],
    ]
    const fallanD = casos.filter(([a, lon, lat, esp]) => d(a, lon, lat)[0] !== esp)
    ok(!sinProps && !fallanD.length, `distinto_de_hoy (umbral ${UMBRAL_DISTINTO * 100} % de 1 − IoU, o no existe hoy): propiedades en todos los polígonos${sinProps ? ` (faltan en ${sinProps})` : ''}; ${casos.length - fallanD.length}/${casos.length} casos de control`)
    for (const [a, lon, lat, esp, txt] of casos) { const [v, x] = d(a, lon, lat); console.log(`        ${v === esp ? 'OK' : 'FALLA'} ${txt}: ${v} (diferencia ${x})`) }

    // Resumen por año en el índice (para titular «qué cambió»)
    const ind = JSON.parse(leer(L.rutaDeURL(h.indice)).toString('utf8'))
    const sinResumen = L.aniosDe(h.rango).filter(a => { const r = ind.anios?.[a]?.resumen; return !r || !Number.isInteger(r.estados) || !Number.isInteger(r.estados_hoy) || !(r.frases?.length >= 2 && r.frases.length <= 5) || !r.titular })
    const r50 = ind.anios?.[1950]?.resumen
    ok(!sinResumen.length && r50?.notas?.some(n => n.includes('25 jun 1950')), `indice.resumen en ${L.aniosDe(h.rango).length - sinResumen.length}/${L.aniosDe(h.rango).length} años; 1950: «${r50?.titular}»`)
    for (const f of r50?.frases ?? []) console.log(`        1950 · ${f}`)
  }

  // Glifos (opcionales)
  if (m.glifos) {
    const fams = m.glifos_familias ?? []
    const presentes = fams.filter(f => existsSync(path.join(DIR, 'glifos', f, '0-255.pbf')) && existsSync(path.join(DIR, 'glifos', f, '256-511.pbf')))
    ok(presentes.length === fams.length && fams.length > 0, `glifos: ${presentes.length}/${fams.length} familias (${fams.join(', ')})`)
  }

  const total = pesoCarpeta(DIR)
  ok(total <= TOPES.total, `DIR_MUNDO pesa ${mb(total)} (tope 2.5 GB)`)
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK')
  process.exitCode = fallas ? 1 : 0
}

main()
