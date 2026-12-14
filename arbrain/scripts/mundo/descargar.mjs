#!/usr/bin/env node
// Datos del planeta para la sección Mundo de Arbrain (nodo DATOS, 2 dic 2026). Reproducible e idempotente:
//   node arbrain/scripts/mundo/descargar.mjs                 # todo, en orden: vectores → relieve → historia → glifos
//   node arbrain/scripts/mundo/descargar.mjs vectores        # una capa
//   node arbrain/scripts/mundo/descargar.mjs relieve --maxzoom 6
//   node arbrain/scripts/mundo/descargar.mjs satelite          # piel satélite: NASA Blue Marble z0–z7 (≈300 MB, dominio público)
// Escribe en DIR_MUNDO = $ARBRAIN_MUNDO_DIR || ~/.local/share/arbrain/mundo (fuera de git) y actualiza manifiesto.json
// tras cada capa (escritura atómica: el globo lo lee en vivo). Lo descargado queda en DIR_MUNDO/.fuentes/<fuente>/ con
// su sha256; re-correr no re-descarga lo que ya está y verifica. Herramientas (mapshaper) en DIR_MUNDO/.herramientas.
// Las carpetas con punto no las sirve /api/mundo. Contrato: docs/builds/2026-12-02-modelo-del-mundo/CONTRATO.md §1.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as L from './lib.mjs'
import { FUENTES, NE_ARCHIVOS, fuentesParaManifiesto } from './fuentes.mjs'
import { nombreHistorico } from './nombres-historicos.mjs'
import * as C from './correcciones.mjs'
import { crearComparador, resumenAnio, UMBRAL_DISTINTO as UMBRAL } from './comparar.mjs'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const DIR = process.env.ARBRAIN_MUNDO_DIR || path.join(homedir(), '.local/share/arbrain/mundo')
const FUENTES_DIR = path.join(DIR, '.fuentes')
const TRABAJO = path.join(DIR, '.trabajo')
const HERR = path.join(DIR, '.herramientas')
const MAPSHAPER_VERSION = '0.6.121'
// Sube si cambia el procesamiento (fuerza a regenerar aunque las fuentes no cambien).
const PROCESO = { vectores: 'vectores-6', historia: 'historia-5' }
// Y si cambia el código que decide propiedades, nombres o simplificación.
const CODIGO = createHash('sha256').update(['lib.mjs', 'nombres-historicos.mjs', 'descargar.mjs', 'correcciones.mjs', 'geometria.mjs', 'comparar.mjs'].map(f => readFileSync(path.join(AQUI, f), 'utf8')).join('\n')).digest('hex').slice(0, 16)

const args = process.argv.slice(2)
const opcion = (k, def) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : def }
// Ronda 2 (2 dic): z0–z7 completo en todo el planeta (mar incluido). Antes era z0–z6 global + z7 solo sobre tierra, y el
// globo mezclaba teselas de dos niveles con fuentes distintas (costura rectangular en el Himalaya con la cámara inclinada).
const MAXZOOM = Number(opcion('maxzoom', 7))
// Niveles extra SOLO sobre tierra por encima de MAXZOOM (opcional; por defecto ninguno: el relieve es parejo).
const TIERRA_HASTA = Number(opcion('tierra-hasta', MAXZOOM))
const FORZAR = args.includes('--forzar')
// Solo baja/procesa y no toca manifiesto.json (para adelantar descargas largas sin anunciar nada al globo todavía).
const SIN_MANIFIESTO = args.includes('--sin-manifiesto')
const CAPAS = args.filter((a, i) => !a.startsWith('--') && !['--maxzoom', '--tierra-hasta', '--satelite-maxzoom'].includes(args[i - 1]))
const ORDEN = ['vectores', 'relieve', 'historia', 'glifos', 'satelite']
const pedidas = CAPAS.length ? ORDEN.filter(c => CAPAS.includes(c)) : ORDEN

const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a)
const mb = b => `${(b / 1e6).toFixed(2)} MB`
const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const leerJSON = (f, def = null) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return def } }

/** Escritura atómica: archivo temporal con punto en la misma carpeta y rename. */
function escribirAtomico(destino, contenido) {
  mkdirSync(path.dirname(destino), { recursive: true })
  const tmp = path.join(path.dirname(destino), `.${path.basename(destino)}.${process.pid}.tmp`)
  writeFileSync(tmp, contenido)
  renameSync(tmp, destino)
}
const escribirGeoJSON = (destino, rasgos) => {
  const txt = JSON.stringify({ type: 'FeatureCollection', features: rasgos })
  escribirAtomico(destino, txt)
  return Buffer.byteLength(txt)
}

// ---------------------------------------------------------------------------------------------------------------
// Descargas con registro (idempotentes)
// ---------------------------------------------------------------------------------------------------------------

async function bajar(url, intentos = 4) {
  let ultimo
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'arbrain-mundo/1 (datos abiertos)' } })
      if (r.status === 404) return { estado: 404 }
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return { estado: 200, buf: Buffer.from(await r.arrayBuffer()), cabeceras: r.headers }
    } catch (e) { ultimo = e; await new Promise(res => setTimeout(res, 500 * 2 ** i)) }
  }
  throw new Error(`no pude bajar ${url}: ${ultimo?.message}`)
}

/** Baja `url` a .fuentes/<fuente>/<nombre> salvo que ya esté con el sha256 registrado. Devuelve { ruta, sha256, nuevo }. */
async function descargarFuente(fuente, nombre, url) {
  const carpeta = path.join(FUENTES_DIR, fuente)
  mkdirSync(carpeta, { recursive: true })
  const registroF = path.join(carpeta, 'registro.json')
  const registro = leerJSON(registroF, {})
  const ruta = path.join(carpeta, nombre)
  const previo = registro[nombre]
  if (previo && previo.url === url && existsSync(ruta) && statSync(ruta).size === previo.bytes && sha256(readFileSync(ruta)) === previo.sha256)
    return { ruta, sha256: previo.sha256, nuevo: false }
  const { estado, buf } = await bajar(url)
  if (estado !== 200) throw new Error(`${url} → ${estado}`)
  escribirAtomico(ruta, buf)
  const h = sha256(buf)
  registro[nombre] = { url, bytes: buf.length, sha256: h, descargado: new Date().toISOString() }
  escribirAtomico(registroF, JSON.stringify(registro, null, 2))
  return { ruta, sha256: h, nuevo: true }
}

// ---------------------------------------------------------------------------------------------------------------
// mapshaper (fuera del repo, versión fija)
// ---------------------------------------------------------------------------------------------------------------

function mapshaperBin() {
  const bin = path.join(HERR, 'node/node_modules/mapshaper/bin/mapshaper')
  const pkg = leerJSON(path.join(HERR, 'node/node_modules/mapshaper/package.json'))
  if (existsSync(bin) && pkg?.version === MAPSHAPER_VERSION) return bin
  log(`instalando mapshaper ${MAPSHAPER_VERSION} en ${path.join(HERR, 'node')} (fuera del repo)`)
  mkdirSync(path.join(HERR, 'node'), { recursive: true })
  if (!existsSync(path.join(HERR, 'node/package.json'))) writeFileSync(path.join(HERR, 'node/package.json'), '{"name":"mundo-herramientas","private":true}\n')
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund', `mapshaper@${MAPSHAPER_VERSION}`], { cwd: path.join(HERR, 'node'), stdio: 'inherit' })
  if (r.status !== 0) throw new Error('npm install mapshaper falló')
  return bin
}

function mapshaper(...argumentos) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=6144', mapshaperBin(), '-quiet', ...argumentos.flat()], { cwd: TRABAJO, encoding: 'utf8', maxBuffer: 64 << 20 })
  if (r.status !== 0) throw new Error(`mapshaper falló:\n${r.stderr || r.stdout}`)
  return r.stderr
}

// ---------------------------------------------------------------------------------------------------------------
// Manifiesto
// ---------------------------------------------------------------------------------------------------------------

const MANIFIESTO = path.join(DIR, 'manifiesto.json')

/**
 * Candado del manifiesto: dos corridas a la vez (p. ej., el relieve bajando en segundo plano mientras se regenera la
 * historia) no deben pisarse el leer-modificar-escribir. mkdir es atómico; un candado de más de 2 min se da por muerto.
 */
function conCandado(fn) {
  const candado = path.join(DIR, '.manifiesto.candado')
  const t0 = Date.now()
  for (;;) {
    try { mkdirSync(candado); break } catch (e) {
      if (e.code !== 'EEXIST') throw e
      try { if (Date.now() - statSync(candado).mtimeMs > 120_000) { rmdirSync(candado); continue } } catch { continue }
      if (Date.now() - t0 > 60_000) throw new Error('el candado del manifiesto sigue tomado después de 60 s')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
  try { return fn() } finally { try { rmdirSync(candado) } catch {} }
}

function actualizarManifiesto(parche) {
  if (SIN_MANIFIESTO) { log('manifiesto.json sin tocar (--sin-manifiesto)'); return }
  return conCandado(() => actualizarManifiestoSinCandado(parche))
}

function actualizarManifiestoSinCandado(parche) {
  const m = leerJSON(MANIFIESTO, null) ?? { version: L.VERSION_DATOS, listo: {} }
  Object.assign(m, parche)
  m.version = L.VERSION_DATOS
  m.generado = new Date().toISOString()
  m.listo = { vectores: !!m.vectores, relieve: !!m.relieve, historia: !!m.historia, glifos: !!m.glifos, satelite: !!m.satelite, ...(parche.listo ?? {}) }
  const usadas = new Set()
  for (const v of Object.values(m.vectores ?? {})) usadas.add(v.fuente)
  if (m.relieve) usadas.add(m.relieve.fuente)
  if (m.satelite) usadas.add(m.satelite.fuente)
  if (m.historia) { usadas.add(m.historia.fuente); for (const f of m.historia.fuentes_extra ?? []) usadas.add(f) }
  if (m.glifos) usadas.add('noto-glifos')
  m.fuentes = fuentesParaManifiesto([...usadas].filter(Boolean))
  m.directorio = 'DIR_MUNDO = $ARBRAIN_MUNDO_DIR || ~/.local/share/arbrain/mundo (Studio); lo genera arbrain/scripts/mundo/descargar.mjs'
  const errores = L.validarManifiesto(m)
  if (errores.length) throw new Error(`el manifiesto no cumple el contrato:\n- ${errores.join('\n- ')}`)
  const orden = ['version', 'generado', 'listo', 'directorio', 'fuentes', 'relieve', 'satelite', 'vectores', 'glifos', 'historia']
  const salida = Object.fromEntries([...orden.filter(k => k in m), ...Object.keys(m).filter(k => !orden.includes(k))].map(k => [k, m[k]]))
  escribirAtomico(MANIFIESTO, JSON.stringify(salida, null, 2) + '\n')
  log(`manifiesto.json actualizado (listo: ${Object.entries(m.listo).filter(([, v]) => v).map(([k]) => k).join(', ')})`)
}

/** ¿Ya está hecho con estas entradas? Compara el sello guardado y que existan las salidas. */
function sellado(selloF, sello, salidas) {
  if (FORZAR) return false
  const previo = leerJSON(selloF)
  return previo && JSON.stringify(previo.sello) === JSON.stringify(sello) && salidas.every(f => existsSync(f))
}

// ---------------------------------------------------------------------------------------------------------------
// 1 · Vectores de hoy (Natural Earth 10m)
// ---------------------------------------------------------------------------------------------------------------

const leerRasgos = f => JSON.parse(readFileSync(f, 'utf8')).features ?? []
const conProps = (rasgos, fn, decimales) => rasgos
  .filter(f => f.geometry)
  .map(f => ({ type: 'Feature', properties: fn(f.properties ?? {}), geometry: L.redondearGeometria(f.geometry, decimales) }))
  .filter(f => f.geometry && (f.geometry.coordinates?.length ?? 0) > 0)

async function capaVectores() {
  log('== vectores de hoy (Natural Earth 10m)')
  const ne = {}
  for (const n of NE_ARCHIVOS) {
    const r = await descargarFuente('natural-earth-5.1.2', `${n}.geojson`, `${FUENTES['natural-earth'].descarga}${n}.geojson`)
    ne[n] = r
    log(`  ${r.nuevo ? 'bajado ' : 'ya está'} ${n}.geojson`)
  }
  const OUT = path.join(DIR, 'vectores')
  const archivos = ['tierra', 'costas', 'rios', 'lagos', 'fronteras', 'paises', 'ciudades', 'fisico', 'fisico-areas']
  const salidas = archivos.map(a => path.join(OUT, `${a}.geojson`))
  const sello = { proceso: PROCESO.vectores, mapshaper: MAPSHAPER_VERSION, codigo: CODIGO, fuentes: Object.fromEntries(Object.entries(ne).map(([k, v]) => [k, v.sha256])) }
  const selloF = path.join(OUT, '.sello.json')
  let resumen
  if (sellado(selloF, sello, salidas)) {
    log('  ya procesado (mismo sello): no se regenera')
    resumen = leerJSON(selloF).resumen
  } else {
    const W = path.join(TRABAJO, 'vectores')
    // Sin borrados: mapshaper sobrescribe sus salidas en la carpeta de trabajo.
    mkdirSync(path.join(W, 'puntos'), { recursive: true })
    const src = n => ne[n].ruta
    // Países, tierra y fronteras en UNA topología: los bordes compartidos se simplifican igual (sin huecos ni solapes
    // entre vecinos), las costas de los países caen sobre la tierra y las líneas de frontera sobre los polígonos.
    mapshaper('-i', src('ne_10m_admin_0_countries'), src('ne_10m_land'), src('ne_10m_admin_0_boundary_lines_land'), 'combine-files',
      '-simplify', '22%', 'keep-shapes',
      '-filter', 'featurecla !== "Null island"', 'target=ne_10m_land',
      '-lines', 'target=ne_10m_land', '+', 'name=costas',
      '-o', `${W}/`, 'format=geojson', 'target=*', 'precision=0.0001')
    mapshaper('-i', src('ne_10m_rivers_lake_centerlines'), '-simplify', '25%', '-o', `${W}/rios.geojson`, 'format=geojson', 'precision=0.0001')
    mapshaper('-i', src('ne_10m_lakes'), '-simplify', '30%', 'keep-shapes', '-o', `${W}/lagos.geojson`, 'format=geojson', 'precision=0.0001')
    mapshaper('-i', src('ne_10m_geography_regions_polys'), src('ne_10m_geography_marine_polys'), 'combine-files',
      '-simplify', '6%', 'keep-shapes',
      '-o', `${W}/`, 'format=geojson', 'target=*', 'precision=0.001')
    // Puntos de etiqueta dentro de cada área (no el centroide, que puede caer fuera de un golfo o de una península).
    mapshaper('-i', src('ne_10m_geography_regions_polys'), src('ne_10m_geography_marine_polys'), 'combine-files',
      '-points', 'inner', 'target=*',
      '-o', `${W}/puntos/`, 'format=geojson', 'target=*', 'precision=0.001')

    resumen = {}
    const guardar = (nombre, rasgos) => {
      const bytes = escribirGeoJSON(path.join(OUT, `${nombre}.geojson`), rasgos)
      resumen[nombre] = { rasgos: rasgos.length, bytes, v: sha256(readFileSync(path.join(OUT, `${nombre}.geojson`))).slice(0, 10) }
      log(`  ${nombre}.geojson: ${rasgos.length} rasgos, ${mb(bytes)}`)
    }
    const etiquetas = C.etiquetasSoberanas(conProps(leerRasgos(`${W}/ne_10m_admin_0_countries.json`), L.propsPais, 3).map(f => f.properties))
    for (const c of etiquetas.cambios) log(`  rótulo: ${c}`)
    const paisesRasgos = conProps(leerRasgos(`${W}/ne_10m_admin_0_countries.json`), L.propsPais, 3).map((f, i) => ({ ...f, properties: etiquetas.paises[i] }))
    guardar('paises', paisesRasgos)
    const nombresPais = new Map(paisesRasgos.map(f => [f.properties.nombre_es, f.properties.iso_a3]))
    guardar('tierra', conProps(leerRasgos(`${W}/ne_10m_land.json`), () => ({}), 3))
    guardar('costas', conProps(leerRasgos(`${W}/costas.json`), () => ({}), 3))
    guardar('fronteras', conProps(leerRasgos(`${W}/ne_10m_admin_0_boundary_lines_land.json`), L.propsFrontera, 3))
    guardar('rios', conProps(leerRasgos(`${W}/rios.geojson`), L.propsRio, 3))
    guardar('lagos', conProps(leerRasgos(`${W}/lagos.geojson`), L.propsLago, 3))
    guardar('ciudades', conProps(leerRasgos(src('ne_10m_populated_places')), p => C.renombrarCiudad(L.propsCiudad(p)), 4)
      .sort((a, b) => a.properties.rango - b.properties.rango || (b.properties.poblacion ?? 0) - (a.properties.poblacion ?? 0)))
    // Rasgos físicos con nombre: puntos (picos, cabos, islas…) + punto interior de cada área (cordilleras, desiertos,
    // mares, golfos…). Las áreas mismas van aparte en fisico-areas.geojson para iluminarlas.
    const nombrado = f => f.properties.nombre_es && f.properties.tipo
    // Exónimos que Natural Earth deja en inglés (Grenada → Granada) y, en islas, el país homónimo: si la isla se llama
    // como un país (Cuba, Jamaica, Puerto Rico) su rótulo de isla sobra; si no (La Española), el globo debe mostrarlo.
    const fisicoEs = rs => rs.map(f => {
      const nombre_es = C.FISICO_ES[f.properties.nombre_es] ?? f.properties.nombre_es
      const homonimo = ['isla', 'archipielago'].includes(f.properties.tipo) ? (nombresPais.get(nombre_es) ?? nombresPais.get(nombre_es.replace(/^Isla(s)? (de )?/, '')) ?? null) : null
      return { ...f, properties: { ...f.properties, nombre_es, pais_homonimo: homonimo } }
    })
    const fisicoPuntos = [
      ...conProps(leerRasgos(src('ne_10m_geography_regions_points')), p => L.propsFisico(p, 'tierra'), 3),
      ...conProps(leerRasgos(src('ne_10m_geography_regions_elevation_points')), p => L.propsFisico(p, 'tierra'), 3),
      ...conProps(leerRasgos(`${W}/puntos/ne_10m_geography_regions_polys.json`), p => L.propsFisico(p, 'tierra'), 3),
      ...conProps(leerRasgos(`${W}/puntos/ne_10m_geography_marine_polys.json`), p => L.propsFisico(p, 'marino'), 3),
    ].filter(nombrado).sort((a, b) => (a.properties.rango ?? 99) - (b.properties.rango ?? 99))
    guardar('fisico', fisicoEs(fisicoPuntos))
    guardar('fisico-areas', fisicoEs([
      ...conProps(leerRasgos(`${W}/ne_10m_geography_regions_polys.json`), p => L.propsFisico(p, 'tierra'), 3),
      ...conProps(leerRasgos(`${W}/ne_10m_geography_marine_polys.json`), p => L.propsFisico(p, 'marino'), 3),
    ].filter(nombrado)))
    escribirAtomico(selloF, JSON.stringify({ sello, resumen, hecho: new Date().toISOString() }, null, 2))
  }
  const capa = (archivo, extra = {}) => {
    const { v, ...r } = resumen[archivo]
    return { url: L.conVersion(`/api/mundo/vectores/${archivo}.geojson`, v), fuente: 'natural-earth', ...r, ...extra }
  }
  actualizarManifiesto({
    vectores: {
      tierra: capa('tierra', { geometria: 'poligono' }),
      costas: capa('costas', { geometria: 'linea', nota: 'contorno exacto de «tierra» (misma topología)' }),
      rios: capa('rios', { geometria: 'linea', propiedades: 'nombre_es, nombre_en, nombre, tipo (rio|eje_de_lago), rango (0 = mayor), min_zoom' }),
      lagos: capa('lagos', { geometria: 'poligono', propiedades: 'nombre_es, nombre_en, nombre, tipo (lago|embalse|lago_salado), rango, min_zoom' }),
      fronteras: capa('fronteras', { geometria: 'linea', propiedades: 'tipo (internacional|disputada|linea_de_control|indefinida|…), izquierda_a3, derecha_a3, rango, min_zoom' }),
      paises: capa('paises', { geometria: 'poligono', propiedades: 'iso_a3, iso_oficial, nombre_es, nombre_en, tipo (estado|dependencia|disputado|…), soberano_a3, continente, subregion, poblacion, etiqueta [lon,lat], rango_etiqueta, min_zoom, min_etiqueta (un estado nunca después de una dependencia menor de su subregión; el valor de Natural Earth en min_etiqueta_ne)', punto_de_vista: 'de facto (Natural Earth por defecto)' }),
      ciudades: capa('ciudades', { geometria: 'punto', renombradas: C.CIUDADES_RENOMBRADAS.map(c => `${c.antes} → ${c.nombre_es} (${c.desde})`), propiedades: 'nombre_es, nombre_en, nombre, nombre_anterior y renombrada {desde, fuente} si cambió de nombre después de Natural Earth 5.1.2, clase (ciudad|estacion_cientifica|lugar_historico), pais_a3, pais, region, poblacion, capital (pais|region|null), rango (1 capital o ≥5M · 2 ≥1M o capital regional · 3 ≥200k · 4 resto), rango_etiqueta, min_zoom' }),
      fisico: capa('fisico', { geometria: 'punto', propiedades: 'nombre_es, nombre_en, tipo (cordillera|desierto|meseta|mar|golfo|oceano|pico|isla|…), marino, rango, min_zoom, elevacion (picos, m), pais_homonimo (ISO del país que se llama igual que la isla; null en La Española: su rótulo de isla no sobra)' }),
      fisico_areas: capa('fisico-areas', { geometria: 'poligono', propiedades: 'igual que fisico; las áreas para iluminar' }),
    },
  })
}

// ---------------------------------------------------------------------------------------------------------------
// 2 · Relieve (DEM terrarium, tierra y fondo marino)
// ---------------------------------------------------------------------------------------------------------------

async function capaRelieve() {
  log(`== relieve terrarium z0–z${MAXZOOM} completo${TIERRA_HASTA > MAXZOOM ? ` + z${MAXZOOM + 1}–z${TIERRA_HASTA} sobre tierra` : ''}`)
  const OUT = path.join(DIR, 'dem')
  const fuentesF = path.join(OUT, '.fuentes-declaradas.json')
  const declaradas = leerJSON(fuentesF, {})
  const rutaT = (z, x, y) => path.join(OUT, String(z), String(x), `${y}.png`)
  const completa = f => existsSync(f) && L.esPNGCompleto(readFileSync(f))

  async function bajarTeselas(lista) {
    const pendientes = lista.filter(([z, x, y]) => FORZAR || !completa(rutaT(z, x, y)))
    log(`  ${lista.length - pendientes.length} teselas ya estaban completas; faltan ${pendientes.length}`)
    let hechas = 0, bytes = 0, ausentes = 0
    const t0 = Date.now()
    const trabajador = async () => {
      for (let t = pendientes.shift(); t; t = pendientes.shift()) {
        const [z, x, y] = t
        const url = FUENTES['terrain-tiles'].descarga.replace('{z}', z).replace('{x}', x).replace('{y}', y)
        const r = await bajar(url)
        if (r.estado === 404) { ausentes++; continue }
        if (!L.esPNGCompleto(r.buf)) throw new Error(`tesela incompleta ${z}/${x}/${y}`)
        escribirAtomico(rutaT(z, x, y), r.buf)
        const src = r.cabeceras.get('x-amz-meta-x-imagery-sources') ?? ''
        for (const s of src.split(',').map(s => s.trim().split('/')[0]).filter(Boolean)) {
          declaradas[z] ??= {}
          declaradas[z][s] = (declaradas[z][s] ?? 0) + 1
        }
        hechas++; bytes += r.buf.length
        if (hechas % 1000 === 0) log(`  ${hechas} bajadas (${mb(bytes)}, ${Math.round(hechas / ((Date.now() - t0) / 1000))}/s)`)
      }
    }
    await Promise.all(Array.from({ length: 24 }, trabajador))
    if (hechas) escribirAtomico(fuentesF, JSON.stringify(declaradas, null, 2))
    log(`  bajadas ahora: ${hechas} (${mb(bytes)}); 404: ${ausentes}`)
  }

  const contar = z => {
    const dz = path.join(OUT, String(z))
    let n = 0, peso = 0
    if (existsSync(dz)) for (const x of readdirSync(dz)) for (const y of readdirSync(path.join(dz, x))) if (y.endsWith('.png')) { n++; peso += statSync(path.join(dz, x, y)).size }
    return { n, peso }
  }

  // Global completo hasta MAXZOOM.
  const global = []
  for (let z = 0; z <= MAXZOOM; z++) for (const t of L.teselasDeNivel(z)) global.push(t)
  await bajarTeselas(global)
  let total = 0, peso = 0
  for (let z = 0; z <= MAXZOOM; z++) { const c = contar(z); total += c.n; peso += c.peso }
  const esperadas = L.totalTeselas(0, MAXZOOM)
  if (total < esperadas) throw new Error(`faltan teselas: ${total}/${esperadas}`)

  // Niveles extra solo donde hay tierra: los hijos de cada cuadrante con algún píxel sobre el nivel del mar.
  const extra = {}
  let padres = global.filter(([z]) => z === MAXZOOM)
  for (let z = MAXZOOM + 1; z <= TIERRA_HASTA; z++) {
    const hijos = []
    for (const [pz, px, py] of padres) {
      const f = rutaT(pz, px, py)
      if (!existsSync(f)) continue
      for (const [dx, dy] of L.cuadrantesConTierra(L.leerPNG(readFileSync(f)), 0)) hijos.push([z, 2 * px + dx, 2 * py + dy])
    }
    log(`  z${z}: ${hijos.length} de ${4 ** z} teselas tocan tierra`)
    await bajarTeselas(hijos)
    const c = contar(z)
    extra[z] = { teselas: c.n, bytes: c.peso }
    peso += c.peso
    padres = hijos
  }

  const fuentesPorNivel = Object.fromEntries(Object.entries(declaradas).map(([z, o]) => [z, Object.keys(o).sort()]))
  actualizarManifiesto({
    relieve: {
      teselas: L.conVersion('/api/mundo/dem/{z}/{x}/{y}.png', sha256(JSON.stringify({ total, peso, extra })).slice(0, 10)),
      codificacion: 'terrarium', tamano: 256, minzoom: 0, maxzoom: MAXZOOM,
      fuente: 'terrain-tiles', esquema: 'xyz', proyeccion: 'EPSG:3857',
      formula: 'alto_m = (R·256 + G + B/256) − 32768', teselas_total: total, bytes: peso,
      // Compatibilidad: la ronda 1 declaraba z7 solo sobre tierra en maxzoom_tierra. Hoy z7 es global (parejo) y el campo
      // se conserva con el mismo valor que maxzoom para que un cliente viejo no pida teselas que no existen.
      maxzoom_tierra: Math.max(TIERRA_HASTA, MAXZOOM), zoom_parejo: TIERRA_HASTA <= MAXZOOM,
      ...(TIERRA_HASTA > MAXZOOM ? {
        teselas_tierra: extra,
        nota_tierra: `Entre z${MAXZOOM + 1} y z${TIERRA_HASTA} solo existen las teselas que tocan tierra (sobre el nivel del mar); en mar abierto la ruta da 404 y el cliente debe sobremuestrear la de z${MAXZOOM}.`,
      } : {
        nota_tierra: `Relieve parejo: z0–z${MAXZOOM} completos en todo el planeta, mar incluido (ronda 2, 2 dic 2026). maxzoom_tierra se conserva solo por compatibilidad y vale lo mismo que maxzoom.`,
      }),
      fuentes_declaradas_por_nivel: fuentesPorNivel,
      nota: 'Un solo DEM con tierra y fondo marino (alturas negativas = batimetría). Más allá de maxzoom, sobremuestrear.',
    },
  })
}

// ---------------------------------------------------------------------------------------------------------------
// 3 · Historia (CShapes 2.0 + Gleditsch-Ward para estado/dependencia)
// ---------------------------------------------------------------------------------------------------------------

async function capaHistoria() {
  log('== historia (CShapes 2.0)')
  const cs = await descargarFuente('cshapes-2.0', 'CShapes-2.0.geojson', FUENTES['cshapes-2'].descarga)
  log(`  ${cs.nuevo ? 'bajado ' : 'ya está'} CShapes-2.0.geojson`)
  const gw = await descargarFuente('gleditsch-ward', 'iisystem.dat', FUENTES['gleditsch-ward'].descarga)
  log(`  ${gw.nuevo ? 'bajado ' : 'ya está'} iisystem.dat`)
  const OUT = path.join(DIR, 'historia')
  const RANGO = [1886, 2019]
  const anios = L.aniosDe(RANGO)
  const salidas = [...anios.map(a => path.join(OUT, `${a}.geojson`)), path.join(OUT, 'indice.json')]
  const sello = { proceso: PROCESO.historia, mapshaper: MAPSHAPER_VERSION, codigo: CODIGO, cshapes: cs.sha256, gw: gw.sha256, nombres: sha256(readFileSync(path.join(AQUI, 'nombres-historicos.mjs'))) }
  const selloF = path.join(OUT, '.sello.json')
  let resumen
  if (sellado(selloF, sello, salidas)) {
    log('  ya procesado (mismo sello): no se regenera')
    resumen = leerJSON(selloF).resumen
  } else {
    const W = path.join(TRABAJO, 'historia')
    mkdirSync(W, { recursive: true })
    // Todas las épocas en UNA topología: un borde que no cambió entre 1950 y 1960 se simplifica idéntico en los dos
    // años, así que al mover el año solo se mueve lo que de verdad cambió.
    mapshaper('-i', cs.ruta, '-simplify', '35%', 'keep-shapes', '-o', `${W}/cshapes.geojson`, 'format=geojson', 'precision=0.001')
    const gwPer = L.leerGW(readFileSync(gw.ruta, 'latin1'))
    const fecha = (a, m, d) => `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const crudos = leerRasgos(`${W}/cshapes.geojson`).filter(f => f.geometry).map(f => {
      const p = f.properties
      return { geometry: L.redondearGeometria(f.geometry, 3), p, desde: fecha(p.gwsyear, p.gwsmonth, p.gwsday), hasta: fecha(p.gweyear, p.gwemonth, p.gweday) }
    })
    // Correcciones declaradas (correcciones.mjs): Corea en el paralelo 38 hasta el armisticio, Vietnam sin partir hasta
    // Ginebra, Petsamo, Kinmen. Fallan en voz alta si la geometría no cuadra.
    const { rasgos: todos, informe } = C.aplicarCorrecciones(crudos)
    for (const i of informe) log(`  corrección ${i.id}: ${i.tramos} tramo(s); ${i.detalle[0] ?? ''}`)
    // «Hoy» para comparar = el último corte de CShapes (misma fuente y topología: un borde intacto da diferencia 0).
    const corteHoy = L.fechaCorte(RANGO[1])
    const hoyR = todos.filter(t => L.vigenteEn(t.desde, t.hasta, corteHoy))
    const comp = crearComparador(hoyR)
    const nombreHoy = new Map(hoyR.map(t => [t.p.gwcode, nombreHistorico(t.p.gwcode, t.p.cntry_name, corteHoy).nombre_epoca]))
    const nombreDe = r => nombreHoy.get(r.p.gwcode)
    const estadosHoy = hoyR.filter(t => (gwPer[t.p.gwcode] ?? []).some(([d, h]) => d <= corteHoy && corteHoy <= h)).length
    resumen = { anios: {}, mayor: 0 }
    const indice = { rango: RANGO, corte: '1 de julio', hoy: { anio: RANGO[1], estados: estadosHoy, nota: '«Hoy» para comparar = CShapes al 1 jul 2019 (misma fuente). El globo pinta hoy con Natural Earth.' }, umbral_distinto: UMBRAL, anios: {} }
    let previos = null
    for (const anio of anios) {
      const corte = L.fechaCorte(anio)
      const vig = todos.filter(t => L.vigenteEn(t.desde, t.hasta, corte))
      const rasgos = vig.map(t => {
        const estado = t.tipo_forzado ? t.tipo_forzado === 'estado' : (gwPer[t.p.gwcode] ?? []).some(([d, h]) => d <= corte && corte <= h)
        const n = nombreHistorico(t.p.gwcode, t.p.cntry_name, corte)
        const notas = C.notasDe(t.p.gwcode, corte)
        const c = comp.comparar(t)
        const hoyNombre = nombreHoy.get(t.p.gwcode) ?? null
        return {
          type: 'Feature',
          properties: {
            iso_a3: n.iso_a3 ?? null, nombre_es: n.nombre_es, nombre_epoca: n.nombre_epoca, nombre_en: n.nombre_en ?? t.p.cntry_name,
            nombre_hoy: hoyNombre, nombre_distinto_de_hoy: n.nombre_epoca !== hoyNombre,
            distinto_de_hoy: c.distinto, diferencia_hoy: Math.round(c.diferencia * 1000) / 1000,
            nombre_fuente: t.p.cntry_name, tipo: estado ? 'estado' : 'dependencia', gwcode: t.p.gwcode,
            desde: t.desde, hasta: t.hasta, capital: t.p.capname || null,
            capital_lonlat: Number.isFinite(t.p.caplong) ? [t.p.caplong, t.p.caplat] : null,
            correcciones: t.correcciones ?? [], nota_epoca: notas.length ? notas.map(x => x.texto).join(' ') : null,
          },
          geometry: t.geometry,
        }
      }).filter(r => r.geometry).sort((a, b) => a.properties.gwcode - b.properties.gwcode)
      const bytes = escribirGeoJSON(path.join(OUT, `${anio}.geojson`), rasgos)
      resumen.anios[anio] = { rasgos: rasgos.length, bytes, estados: rasgos.filter(r => r.properties.tipo === 'estado').length }
      resumen.mayor = Math.max(resumen.mayor, bytes)
      const props = rasgos.map(r => r.properties)
      const vigentes = vig.map(t => ({ r: t, nombre: nombreHistorico(t.p.gwcode, t.p.cntry_name, corte).nombre_epoca, tipo: rasgos.find(x => x.properties.gwcode === t.p.gwcode && x.properties.desde === t.desde)?.properties.tipo }))
      indice.anios[anio] = {
        poligonos: rasgos.length, estados: resumen.anios[anio].estados, dependencias: rasgos.length - resumen.anios[anio].estados,
        ...(previos ? { cambios_desde_el_anterior: L.cambiosEntre(previos, props) } : {}),
        resumen: resumenAnio(anio, vigentes.filter(v => v.tipo), { comp, nombreDe, estadosHoy, anioHoy: RANGO[1], notas: props.map(p => p.nota_epoca).filter(Boolean) }),
      }
      previos = props
    }
    indice.correcciones = C.CORRECCIONES_HISTORIA.map(c => ({ id: c.id, region: c.region, ventana: c.ventana, despues: c.despues, fuentes: c.fuentes.map(f => f.url) }))
    indice.pendientes = C.PENDIENTES
    escribirAtomico(path.join(OUT, 'indice.json'), JSON.stringify(indice))
    log(`  ${anios.length} años escritos; el mayor pesa ${mb(resumen.mayor)}`)
    escribirAtomico(selloF, JSON.stringify({ sello, resumen, hecho: new Date().toISOString() }, null, 2))
  }
  actualizarManifiesto({
    historia: {
      rango: RANGO, url: L.conVersion('/api/mundo/historia/{anio}.geojson', sha256(JSON.stringify(sello)).slice(0, 10)),
      indice: L.conVersion('/api/mundo/historia/indice.json', sha256(JSON.stringify(sello)).slice(0, 10)),
      indice_nota: 'Por año: polígonos, estados, dependencias y qué cambió respecto al 1 de julio anterior (aparecen, desaparecen, cambia_frontera, independencia, pierde_independencia, cambia_nombre). Sirve para marcar la regla de tiempo y para que Levy cuente qué pasó.',
      propiedades: 'iso_a3?, nombre_es, nombre_epoca (cómo se llamaba ESE año, en español), nombre_en, nombre_hoy (nombre de la misma entidad en 2019; null si ya no existe), nombre_distinto_de_hoy, distinto_de_hoy (no existe hoy o su forma difiere > 2 %), diferencia_hoy (1 − IoU contra 2019, 0–1), tipo (estado|dependencia), desde, hasta, nombre_fuente, gwcode, capital, capital_lonlat, correcciones (ids de correcciones.mjs aplicadas a ese polígono), nota_epoca (guerra en curso o línea que la fuente proyecta; null si nada)',
      distinto_de_hoy: { umbral: UMBRAL, regla: 'verdadero si el código de Gleditsch y Ward no está en 2019 o si 1 − IoU (malla de igual área) contra su polígono de 2019 supera el umbral', referencia_hoy: 'CShapes al 1 jul 2019 (misma fuente); Natural Earth difiere en criterio en Palestina, Somalilandia, Chipre del Norte y Sahara Occidental' },
      indice_resumen: 'historia/indice.json → anios[anio].resumen: { estados, dependencias, estados_hoy, distintos_de_hoy, poligonos, titular, frases[3–5], notas[] } para titular «qué cambió» contra hoy',
      correcciones: C.CORRECCIONES_HISTORIA.map(c => ({ id: c.id, region: c.region, ventana: c.ventana, antes: c.antes, despues: c.despues, fuentes: c.fuentes.map(f => f.url) })),
      correcciones_archivo: 'arbrain/scripts/mundo/correcciones.mjs (versionado en git; tabla humana en docs/builds/2026-12-02-modelo-del-mundo/nodos/datos2/CORRECCIONES.md)',
      pendientes: C.PENDIENTES.map(p => p.id),
      fuente: 'cshapes-2', fuentes_extra: ['gleditsch-ward'], corte: 'polígonos vigentes el 1 de julio de {anio}',
      sistema: 'Gleditsch y Ward (estados independientes) + dependencias coloniales de CShapes 2.0',
      anios: Object.keys(resumen.anios).length, bytes_max: resumen.mayor,
      licencia_aviso: 'CShapes 2.0 es CC BY-NC-SA 4.0: uso NO comercial. Para uso comercial hace falta otra fuente o permiso.',
      nota: 'Fuera del rango, el cliente usa «hoy» (vectores.paises). Cada polígono trae su vigencia exacta (desde/hasta).',
      huecos: 'Tierra sin polígono = sin estado reconocido ni colonia formal en CShapes (p. ej., el interior de África en 1886 o de Arabia antes de 1920). La Antártida no está en ningún año. Pintar «tierra» debajo y no rellenar.',
      diferencia_con_hoy: 'historia/2019 (CShapes) y vectores.paises (Natural Earth) son fuentes distintas: los bordes no coinciden vértice a vértice al pasar de 2019 a «hoy».',
    },
  })
}

// ---------------------------------------------------------------------------------------------------------------
// 4 · Glifos (opcional): Noto Sans en PBF para rótulos de MapLibre
// ---------------------------------------------------------------------------------------------------------------

async function capaGlifos() {
  log('== glifos (Noto Sans, OFL)')
  const zip = await descargarFuente('openmaptiles-fonts-2.0', 'noto-sans.zip', FUENTES['noto-glifos'].descarga)
  log(`  ${zip.nuevo ? 'bajado ' : 'ya está'} noto-sans.zip`)
  const OUT = path.join(DIR, 'glifos')
  const familias = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic']
  const sello = { zip: zip.sha256, familias }
  const selloF = path.join(OUT, '.sello.json')
  if (!sellado(selloF, sello, familias.map(f => path.join(OUT, f, '0-255.pbf')))) {
    // unzip directo a glifos/ con la lista exacta de miembros (solo las familias pedidas, solo .pbf); -o sobrescribe.
    // unzip no sigue rutas con «..» ni absolutas sin -: (zip-slip).
    mkdirSync(OUT, { recursive: true })
    const r = spawnSync('unzip', ['-q', '-o', zip.ruta, ...familias.map(f => `${f}/*.pbf`), '-d', OUT], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`unzip falló: ${r.stderr}`)
    escribirAtomico(selloF, JSON.stringify({ sello, hecho: new Date().toISOString() }, null, 2))
    log(`  ${familias.length} familias copiadas`)
  } else log('  ya estaban')
  actualizarManifiesto({
    glifos: L.conVersion('/api/mundo/glifos/{fontstack}/{range}.pbf', zip.sha256.slice(0, 10)), glifos_familias: familias,
    glifos_nota: 'Una sola familia por text-font (MapLibre pide la pila entera como carpeta: «Noto Sans Regular», no «Noto Sans Regular,Arial…»).',
  })
}

// ---------------------------------------------------------------------------------------------------------------
// 5 · Satélite (piel «satélite», 2 dic 2026, noche: docs/builds/2026-12-02-modelo-del-mundo/pieles)
// ---------------------------------------------------------------------------------------------------------------

/** Un JPEG entero: empieza con FFD8 y termina con FFD9 (una descarga cortada no termina así). */
const esJPEGCompleto = b => !!b && b.length > 200 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9

/**
 * La Tierra como foto, de día: NASA Blue Marble: Next Generation con relieve sombreado y batimetría, en teselas web
 * (EPSG:3857, 256 px) de NASA GIBS, z0–z7 completos (21 845 teselas, ≈300 MB). Dominio público; no pide llave ni cuenta.
 * Idempotente: lo que ya está entero no se vuelve a bajar. Más allá de z7 el globo sobremuestrea.
 */
async function capaSatelite() {
  const MAX = Math.min(Number(opcion('satelite-maxzoom', 7)), 8)
  log(`== satélite NASA Blue Marble z0–z${MAX}`)
  const OUT = path.join(DIR, 'satelite')
  const rutaT = (z, x, y) => path.join(OUT, String(z), String(x), `${y}.jpg`)
  const completa = f => { try { return esJPEGCompleto(readFileSync(f)) } catch { return false } }
  const lista = []
  for (let z = 0; z <= MAX; z++) for (const t of L.teselasDeNivel(z)) lista.push(t)
  const pendientes = lista.filter(([z, x, y]) => FORZAR || !completa(rutaT(z, x, y)))
  log(`  ${lista.length - pendientes.length} teselas ya estaban completas; faltan ${pendientes.length}`)
  let hechas = 0, bytes = 0, ausentes = 0
  const t0 = Date.now()
  const trabajador = async () => {
    for (let t = pendientes.shift(); t; t = pendientes.shift()) {
      const [z, x, y] = t
      const url = FUENTES['nasa-blue-marble'].descarga.replace('{z}', z).replace('{x}', x).replace('{y}', y)
      const r = await bajar(url)
      if (r.estado === 404) { ausentes++; continue }
      if (!esJPEGCompleto(r.buf)) throw new Error(`tesela satelital incompleta ${z}/${x}/${y}`)
      escribirAtomico(rutaT(z, x, y), r.buf)
      hechas++; bytes += r.buf.length
      if (hechas % 1000 === 0) log(`  ${hechas} bajadas (${mb(bytes)}, ${Math.round(hechas / ((Date.now() - t0) / 1000))}/s)`)
    }
  }
  // Doce a la vez: GIBS es un servicio público; no hace falta apretarlo más.
  await Promise.all(Array.from({ length: 12 }, trabajador))
  log(`  bajadas ahora: ${hechas} (${mb(bytes)}); 404: ${ausentes}`)
  let total = 0, peso = 0
  for (let z = 0; z <= MAX; z++) {
    const dz = path.join(OUT, String(z))
    if (existsSync(dz)) for (const x of readdirSync(dz)) for (const y of readdirSync(path.join(dz, x))) if (y.endsWith('.jpg')) { total++; peso += statSync(path.join(dz, x, y)).size }
  }
  const esperadas = L.totalTeselas(0, MAX)
  if (total < esperadas) throw new Error(`faltan teselas satelitales: ${total}/${esperadas}`)
  actualizarManifiesto({
    satelite: {
      teselas: L.conVersion('/api/mundo/satelite/{z}/{x}/{y}.jpg', sha256(JSON.stringify({ total, peso, MAX })).slice(0, 10)),
      formato: 'jpg', tamano: 256, minzoom: 0, maxzoom: MAX, fuente: 'nasa-blue-marble', esquema: 'xyz', proyeccion: 'EPSG:3857',
      capa_gibs: 'BlueMarble_ShadedRelief_Bathymetry', teselas_total: total, bytes: peso,
      nota: 'Foto de la Tierra de día (mosaico sin nubes de MODIS, 2004) con relieve sombreado y batimetría. Más allá de maxzoom, sobremuestrear.',
    },
  })
}

// ---------------------------------------------------------------------------------------------------------------

async function main() {
  mkdirSync(TRABAJO, { recursive: true })
  log(`DIR_MUNDO = ${DIR}; capas: ${pedidas.join(', ')}`)
  const hacer = { vectores: capaVectores, relieve: capaRelieve, historia: capaHistoria, glifos: capaGlifos, satelite: capaSatelite }
  for (const c of pedidas) await hacer[c]()
  log('listo')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.stack || e.message); process.exit(1) })
}
