// Lógica pura de los datos del planeta (nodo DATOS, 2 dic 2026). Sin red ni disco: la usan `descargar.mjs`,
// `verificar.mjs` y las pruebas `tests/mundo/datos-*.test.ts`. Contrato: docs/builds/2026-12-02-modelo-del-mundo/CONTRATO.md §1.
import { inflateSync } from 'node:zlib'

export const VERSION_DATOS = 'v1'

/** Capas vectoriales que el contrato exige en `manifiesto.vectores` (se pueden agregar más, no quitar). */
export const VECTORES_CONTRATO = ['tierra', 'costas', 'rios', 'lagos', 'fronteras', 'paises', 'ciudades', 'fisico']

// ---------------------------------------------------------------------------------------------------------------
// Propiedades
// ---------------------------------------------------------------------------------------------------------------

/** Natural Earth mezcla MAYÚSCULAS y minúsculas según la capa: todo a minúsculas. */
export function minusculas(props) {
  const o = {}
  for (const [k, v] of Object.entries(props ?? {})) o[k.toLowerCase()] = v
  return o
}

const valido = v => typeof v === 'string' && /^[A-Z]{3}$/.test(v) && v !== '-99'

/**
 * ISO 3166-1 alfa-3 de un polígono de Natural Earth. NE pone -99 en ISO_A3 cuando el polígono no es el territorio ISO
 * exacto (Francia y Noruega incluyen ultramar o Svalbard): entonces vale ISO_A3_EH solo si coincide con ADM0_A3
 * (así Clipperton no se vuelve FRA ni Baikonur KAZ); si no, el código propio de NE (ADM0_A3: KOS, SOL, CYN…).
 */
export function isoDePais(p) {
  if (valido(p.iso_a3)) return { iso_a3: p.iso_a3, iso_oficial: true }
  if (valido(p.iso_a3_eh) && p.iso_a3_eh === p.adm0_a3) return { iso_a3: p.iso_a3_eh, iso_oficial: true }
  return { iso_a3: p.adm0_a3, iso_oficial: false }
}

const TIPO_PAIS = {
  'Sovereign country': 'estado', Country: 'estado', 'Sovereign': 'estado',
  Dependency: 'dependencia', Lease: 'arrendamiento', Disputed: 'disputado', Indeterminate: 'indeterminado',
}

/** Correcciones al name_es de Natural Earth: el nombre corto de uso común (o el oficial vigente) y desambiguar duplicados. */
export const NOMBRE_PAIS_ES = {
  TWN: 'Taiwán', SWZ: 'Esuatini', SXM: 'Sint Maarten', MAF: 'San Martín (Francia)', CSI: 'Islas del Mar del Coral',
}

export function propsPais(crudas) {
  const p = minusculas(crudas)
  const { iso_a3, iso_oficial } = isoDePais(p)
  return {
    iso_a3, iso_oficial, adm0_a3: p.adm0_a3,
    nombre_es: NOMBRE_PAIS_ES[iso_a3] || p.name_es || p.name_en || p.name, nombre_en: p.name_en || p.name,
    nombre_formal_en: p.formal_en || null,
    // NE marca «Country» tanto a Francia o el Reino Unido como a Jersey, Hong Kong o Groenlandia: es estado solo si la
    // unidad es la que da nombre a la soberanía (ADMIN = SOVEREIGNT).
    tipo: p.type === 'Country' && p.admin && p.sovereignt && p.admin !== p.sovereignt ? 'dependencia' : TIPO_PAIS[p.type] ?? 'estado',
    soberano_a3: p.sov_a3,
    continente: p.continent, subregion: p.subregion,
    poblacion: Number.isFinite(p.pop_est) ? p.pop_est : null,
    etiqueta: Number.isFinite(p.label_x) && Number.isFinite(p.label_y) ? [round(p.label_x, 4), round(p.label_y, 4)] : null,
    rango_etiqueta: p.labelrank ?? null, min_zoom: p.min_zoom ?? null, min_etiqueta: p.min_label ?? null,
  }
}

const TIPO_FRONTERA = {
  'International boundary (verify)': 'internacional', 'Disputed (please verify)': 'disputada',
  'Line of control (please verify)': 'linea_de_control', 'Indefinite (please verify)': 'indefinida',
  'Indeterminant frontier': 'indeterminada', 'Lease limit': 'limite_de_arrendamiento', 'Overlay limit': 'limite_superpuesto',
  Unrecognized: 'no_reconocida',
}
export function propsFrontera(crudas) {
  const p = minusculas(crudas)
  return {
    tipo: TIPO_FRONTERA[p.featurecla] ?? 'internacional', nombre: p.name || null,
    izquierda_a3: p.adm0_a3_l || null, derecha_a3: p.adm0_a3_r || null,
    rango: p.scalerank ?? null, min_zoom: p.min_zoom ?? null,
  }
}

/**
 * Rango de una ciudad (contrato: 1 = capital/mayor). 1: capital de país o ≥ 5 M; 2: ≥ 1 M o capital de primer nivel
 * (estado/provincia); 3: ≥ 200 mil; 4: el resto.
 */
export function rangoCiudad({ capital, poblacion }) {
  const pob = Number(poblacion) || 0
  if (capital === 'pais' || pob >= 5_000_000) return 1
  if (pob >= 1_000_000 || capital === 'region') return 2
  if (pob >= 200_000) return 3
  return 4
}

const CAPITAL = {
  'Admin-0 capital': 'pais', 'Admin-0 capital alt': 'pais', 'Admin-0 region capital': 'region',
  'Admin-1 capital': 'region', 'Admin-1 region capital': 'region',
}
export function propsCiudad(crudas) {
  const p = minusculas(crudas)
  const capital = CAPITAL[p.featurecla] ?? null
  const poblacion = Number.isFinite(p.pop_max) && p.pop_max > 0 ? p.pop_max : null
  const clase = { 'Scientific station': 'estacion_cientifica', 'Meteorological Station': 'estacion_cientifica', 'Historic place': 'lugar_historico' }[p.featurecla] ?? 'ciudad'
  return {
    nombre_es: p.name_es || p.name_en || p.name, nombre_en: p.name_en || p.name, nombre: p.name, clase,
    pais_a3: p.adm0_a3 || null, pais: p.adm0name || null, region: p.adm1name || null,
    poblacion, capital, rango: rangoCiudad({ capital, poblacion }),
    rango_etiqueta: p.labelrank ?? null, min_zoom: p.min_zoom ?? null,
  }
}

const TIPO_FISICO = {
  // geography_regions_polys / points
  island: 'isla', 'island group': 'archipielago', coast: 'costa', 'range/mtn': 'cordillera', 'pen/cape': 'peninsula',
  desert: 'desierto', plateau: 'meseta', geoarea: 'region', plain: 'llanura', depression: 'depresion', valley: 'valle',
  wetlands: 'humedal', delta: 'delta', basin: 'cuenca', lowland: 'tierras_bajas', gorge: 'garganta', tundra: 'tundra',
  isthmus: 'istmo', foothills: 'piedemonte', continent: 'continente', peninsula: 'peninsula', lake: 'lago',
  cape: 'cabo', waterfall: 'cascada', pole: 'polo',
  // elevation_points
  mountain: 'pico', 'spot elevation': 'cota', pass: 'paso',
  // marine_polys
  ocean: 'oceano', sea: 'mar', reef: 'arrecife', bay: 'bahia', gulf: 'golfo', strait: 'estrecho', channel: 'canal',
  sound: 'brazo_de_mar', fjord: 'fiordo', lagoon: 'laguna', generic: 'agua', inlet: 'ensenada', river: 'estuario',
}
export function tipoFisico(featurecla) {
  return TIPO_FISICO[String(featurecla ?? '').toLowerCase()] ?? null
}
export function propsFisico(crudas, origen) {
  const p = minusculas(crudas)
  const tipo = tipoFisico(p.featurecla)
  const nombre = (p.name || '').trim()
  return {
    nombre_es: (p.name_es || '').trim() || p.name_en || nombre, nombre_en: p.name_en || nombre, nombre,
    tipo, marino: origen === 'marino', rango: p.scalerank ?? null,
    min_zoom: p.min_zoom ?? p.min_label ?? null,
    elevacion: Number.isFinite(p.elevation) ? p.elevation : null,
  }
}

/** Ríos en español: Natural Earth 10m no trae name_es para ríos. Tabla curada (clave = name_en o name de NE). */
export const RIOS_ES = {
  Nile: 'Nilo', 'White Nile': 'Nilo Blanco', 'Blue Nile': 'Nilo Azul', 'Mountain Nile': 'Nilo de la Montaña',
  'Victoria Nile': 'Nilo Victoria', 'Albert Nile': 'Nilo Alberto', 'Rosetta Branch': 'Brazo de Rosetta',
  'Damietta Branch': 'Brazo de Damieta', Yangtze: 'Yangtsé', Yellow: 'Amarillo (Huang He)', Huang: 'Amarillo (Huang He)',
  Mississippi: 'Misisipi', Missouri: 'Misuri', Ohio: 'Ohio', Arkansas: 'Arkansas', Tennessee: 'Tennessee',
  'St. Lawrence': 'San Lorenzo', Danube: 'Danubio', Irtysh: 'Irtish', Ertis: 'Irtish', Mekong: 'Mekong',
  Brahmaputra: 'Brahmaputra', Congo: 'Congo', Ganges: 'Ganges', Indus: 'Indo', Euphrates: 'Éufrates',
  Firat: 'Éufrates', 'Al Furat': 'Éufrates', Tigris: 'Tigris', Dicle: 'Tigris', Amur: 'Amur', Rhine: 'Rin',
  Rhein: 'Rin', Rhin: 'Rin', Dnieper: 'Dniéper', Dnepre: 'Dniéper', Dniester: 'Dniéster', Yenisey: 'Yeniséi',
  'Malyy Yenisey': 'Pequeño Yeniséi', 'Verkhniy Yenisey': 'Alto Yeniséi', Seine: 'Sena', Thames: 'Támesis',
  Tagus: 'Tajo', Tejo: 'Tajo', Tajo: 'Tajo', Vistula: 'Vístula', Elbe: 'Elba', Loire: 'Loira', Rhone: 'Ródano',
  'Rhône': 'Ródano', Oder: 'Óder', Volga: 'Volga', Ural: 'Ural', Ob: 'Obi', Lena: 'Lena', Kolyma: 'Kolimá',
  Zambezi: 'Zambeze', Niger: 'Níger', Orange: 'Orange', Salween: 'Salween', Irrawaddy: 'Irawadi',
  'Irrawaddy Delta': 'Delta del Irawadi', 'Syr  Darya': 'Sir Daria', 'Syr Darya': 'Sir Daria',
  'Amu  Darya': 'Amu Daria', 'Amu Darya': 'Amu Daria', 'Rio Grande': 'Bravo', Colorado: 'Colorado',
  Columbia: 'Columbia', Yukon: 'Yukón', Mackenzie: 'Mackenzie', 'Shatt al Arab': 'Shatt al-Arab', Jordan: 'Jordán',
  Po: 'Po', Don: 'Don', 'Severnaya Dvina': 'Dvina Septentrional', 'Zapadnaya Dvina': 'Daugava (Dvina Occidental)',
  Pechora: 'Pechora', Murray: 'Murray', Darling: 'Darling', 'São  Francisco': 'São Francisco',
  'São Francisco': 'São Francisco', Paraná: 'Paraná', Paraguay: 'Paraguay', Uruguay: 'Uruguay', Orinoco: 'Orinoco',
  Magdalena: 'Magdalena', Amazonas: 'Amazonas', Amazon: 'Amazonas', Madeira: 'Madeira', Negro: 'Negro',
  Xingu: 'Xingú', Tocantins: 'Tocantins', Ucayali: 'Ucayali', Marañón: 'Marañón', Tapajós: 'Tapajós',
  Japurá: 'Japurá (Caquetá)', Caquetá: 'Caquetá', Araguaia: 'Araguaya', Mamoré: 'Mamoré', Guaporé: 'Guaporé',
  Selenga: 'Selengá', Angara: 'Angará', Aldan: 'Aldán', Indigirka: 'Indiguirka', Tobol: 'Tobol',
  'Nizhnyaya Tunguska': 'Tunguska Inferior', Neva: 'Nevá', Ergun: 'Argún', Salado: 'Salado', Limpopo: 'Limpopo',
  Volta: 'Volta', 'Black Volta': 'Volta Negro', 'White Volta': 'Volta Blanco', Senegal: 'Senegal', 'Sénégal': 'Senegal',
  Benue: 'Benué', 'Bénoué': 'Benué', Ubangi: 'Ubangui', Kasai: 'Kasai', Lualaba: 'Lualaba', Okavango: 'Okavango',
  Shire: 'Shire', Kagera: 'Kagera', Godavari: 'Godavari', 'Godävari': 'Godavari', Krishna: 'Krishna',
  Narmada: 'Narmada', Yamuna: 'Yamuna', Sutlej: 'Sutlej', Chenab: 'Chenab', Kabul: 'Kabul', Helmand: 'Helmand',
  Kura: 'Kurá', Araks: 'Aras', Aras: 'Aras', 'Kızılırmak': 'Kızılırmak', Xi: 'Xi Jiang (Río de las Perlas)',
  Pearl: 'De las Perlas', Liao: 'Liao', Songhua: 'Songhua', Ussuri: 'Usuri', Yalu: 'Yalu', Tumen: 'Tumen',
  Red: 'Rojo', 'Chao Phraya': 'Chao Phraya', Fraser: 'Fraser', Nelson: 'Nelson', Saskatchewan: 'Saskatchewan',
  Snake: 'Snake', Sacramento: 'Sacramento', 'San Juan': 'San Juan', Usumacinta: 'Usumacinta', Grijalva: 'Grijalva',
  Balsas: 'Balsas', Lerma: 'Lerma', Santiago: 'Santiago', Fuerte: 'Fuerte', Yaqui: 'Yaqui', Conchos: 'Conchos',
  Pánuco: 'Pánuco', Nazas: 'Nazas', Ebro: 'Ebro', Duero: 'Duero', Douro: 'Duero', Guadiana: 'Guadiana',
  Guadalquivir: 'Guadalquivir', Garonne: 'Garona', Meuse: 'Mosa', Maas: 'Mosa', Moselle: 'Mosela', Main: 'Meno',
  Weser: 'Weser', Tiber: 'Tíber', Tevere: 'Tíber', Sava: 'Sava', Drava: 'Drava', Tisza: 'Tisza', Prut: 'Prut',
  'Southern Bug': 'Bug Meridional', 'Western Bug': 'Bug Occidental', Kama: 'Kama', Oka: 'Oká', Vyatka: 'Viatka',
  Belaya: 'Bélaya', Ishim: 'Ishim', Vilyuy: 'Viliui', Olenyok: 'Olenek', Khatanga: 'Jatanga', Anadyr: 'Anádyr',
  Zeya: 'Zeya', Bureya: 'Bureya', Shilka: 'Shilka', Onon: 'Onón', Kerulen: 'Kerulen', Orkhon: 'Orjón',
  Hari: 'Hari', Atrek: 'Atrek', Murghab: 'Murgab', Zerafshan: 'Zeravshan', Chu: 'Chu', Ili: 'Ili', Tarim: 'Tarim',
  'Nu': 'Salween (Nu)', Lancang: 'Mekong (Lancang)', Jinsha: 'Yangtsé (Jinsha)', 'Chang Jiang': 'Yangtsé',
  Yarlung: 'Brahmaputra (Yarlung Tsangpo)', 'Heilong Jiang': 'Amur (Heilong Jiang)', Ertix: 'Irtish',
  Donau: 'Danubio', 'Argun’': 'Argún', Abay: 'Nilo Azul (Abay)', 'El Bahr el Azraq': 'Nilo Azul',
  'El Bahr el Abyad': 'Nilo Blanco', 'Bahr el Jebel': 'Nilo de la Montaña', Dnipro: 'Dniéper',
  Ayeyarwady: 'Irawadi', 'Lower Tunguska': 'Tunguska Inferior', Daugava: 'Daugava (Dvina Occidental)',
  Mouhoun: 'Volta Negro', 'Bío-Bío': 'Biobío', Panj: 'Panj', Pamir: 'Pamir', Peace: 'Peace', Slave: 'Esclavo',
  Athabasca: 'Athabasca', Niagara: 'Niágara', 'St. Clair': 'St. Clair', Grande: 'Grande', Weir: 'Weir',
  Vaal: 'Vaal', Juruena: 'Juruena', Purus: 'Purús', Juruá: 'Juruá', Putumayo: 'Putumayo', Napo: 'Napo',
  Huallaga: 'Huallaga', Beni: 'Beni', 'Madre de Dios': 'Madre de Dios', Pilcomayo: 'Pilcomayo', Bermejo: 'Bermejo',
  Iguazú: 'Iguazú', Iguaçu: 'Iguazú', Colorado_AR: 'Colorado', Neuquén: 'Neuquén', 'Río Negro': 'Negro',
  Chubut: 'Chubut', 'Santa Cruz': 'Santa Cruz', Meta: 'Meta', Apure: 'Apure', Guaviare: 'Guaviare', Cauca: 'Cauca',
  Atrato: 'Atrato', Essequibo: 'Esequibo', Courantyne: 'Corantijn', Maroni: 'Maroni',
}

export function nombreRio(p) {
  const n = (p.name_en || p.name || '').trim()
  return RIOS_ES[n] ?? RIOS_ES[(p.name || '').trim()] ?? (n || null)
}
export function propsRio(crudas) {
  const p = minusculas(crudas)
  const nombre = (p.name || '').trim() || null
  return {
    nombre_es: nombreRio(p), nombre_en: (p.name_en || '').trim() || nombre, nombre,
    tipo: p.featurecla === 'Lake Centerline' ? 'eje_de_lago' : 'rio',
    rango: p.scalerank ?? null, min_zoom: p.min_zoom ?? null, min_etiqueta: p.min_label ?? null,
  }
}
export function propsLago(crudas) {
  const p = minusculas(crudas)
  const nombre = (p.name || '').trim() || null
  const tipo = p.featurecla === 'Reservoir' ? 'embalse' : p.featurecla === 'Alkaline Lake' ? 'lago_salado' : 'lago'
  return {
    nombre_es: (p.name_es || '').trim() || (p.name_en || '').trim() || nombre, nombre_en: (p.name_en || '').trim() || nombre,
    nombre, tipo, rango: p.scalerank ?? null, min_zoom: p.min_zoom ?? null,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Historia: selección por año
// ---------------------------------------------------------------------------------------------------------------

/** El contrato fija el corte: polígonos vigentes el 1 de julio de {anio}. */
export const fechaCorte = anio => `${String(anio).padStart(4, '0')}-07-01`

/** Fecha de CShapes ("1886-01-01", "2019-12-31", a veces con hora) a "AAAA-MM-DD". */
export function fechaISO(v) {
  if (v == null || v === '') return null
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}

/** ¿Vigente el día `fecha` (AAAA-MM-DD)? `desde` y `hasta` incluidos, como en CShapes (gwsdate…gwedate). */
export function vigenteEn(desde, hasta, fecha) {
  const d = fechaISO(desde), h = fechaISO(hasta)
  if (!d || !h) return false
  return d <= fecha && fecha <= h
}

/** Los rasgos vigentes el 1 de julio de `anio`. `fechas(f)` devuelve [desde, hasta]. */
export function seleccionarAnio(rasgos, anio, fechas) {
  const corte = fechaCorte(anio)
  return rasgos.filter(f => { const [d, h] = fechas(f); return vigenteEn(d, h, corte) })
}

/** iisystem.dat: «gwcode \t abrev \t nombre \t dd:mm:aaaa \t dd:mm:aaaa». El fin 31:12:2017 es «sigue vigente». */
/** @param {string} txt @returns {Record<number, string[][]>} */
export function leerGW(txt) {
  /** @type {Record<number, string[][]>} */
  const periodos = {}
  for (const linea of txt.split(/\r?\n/)) {
    const c = linea.split('\t')
    if (c.length < 5) continue
    const iso = s => { const [d, m, a] = s.trim().split(':'); return `${a}-${m}-${d}` }
    const fin = iso(c[4]) === '2017-12-31' ? '9999-12-31' : iso(c[4])
    ;(periodos[Number(c[0])] ??= []).push([iso(c[3]), fin])
  }
  return periodos
}

/**
 * Qué cambió entre dos cortes (1 de julio de un año y del siguiente), por entidad (gwcode). Cada entrada es
 * { gwcode, nombre_es, desde?, hasta? } con lo mínimo para que el cliente y Levy lo cuenten: «en 1991 aparece Ucrania».
 */
export function cambiosEntre(previos, actuales) {
  const porCodigo = rs => new Map(rs.map(r => [r.gwcode, r]))
  const a = porCodigo(previos), b = porCodigo(actuales)
  const c = { aparecen: [], desaparecen: [], cambia_frontera: [], independencia: [], pierde_independencia: [], cambia_nombre: [] }
  for (const [k, r] of b) {
    const p = a.get(k)
    if (!p) { c.aparecen.push(r.nombre_es); continue }
    if (p.desde !== r.desde && p.tipo === r.tipo) c.cambia_frontera.push(r.nombre_es)
    if (p.tipo === 'dependencia' && r.tipo === 'estado') c.independencia.push(r.nombre_es)
    if (p.tipo === 'estado' && r.tipo === 'dependencia') c.pierde_independencia.push(r.nombre_es)
    if (p.nombre_es !== r.nombre_es) c.cambia_nombre.push(`${p.nombre_es} → ${r.nombre_es}`)
  }
  for (const [k, p] of a) if (!b.has(k)) c.desaparecen.push(p.nombre_es)
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v.length))
}

/** Años del rango [a, b] incluidos. */
export const aniosDe = ([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

// ---------------------------------------------------------------------------------------------------------------
// Geometría
// ---------------------------------------------------------------------------------------------------------------

export const round = (x, d) => { const k = 10 ** d; return Math.round(x * k) / k }

/** Redondea las coordenadas de una geometría GeoJSON a `d` decimales y quita vértices repetidos consecutivos. */
export function redondearGeometria(g, d) {
  if (!g) return g
  const punto = c => [round(c[0], d), round(c[1], d)]
  const linea = (cs, cerrar) => {
    const out = []
    for (const c of cs) { const q = punto(c); const u = out[out.length - 1]; if (!u || u[0] !== q[0] || u[1] !== q[1]) out.push(q) }
    if (cerrar && out.length > 1) { const a = out[0], z = out[out.length - 1]; if (a[0] !== z[0] || a[1] !== z[1]) out.push([a[0], a[1]]) }
    return out
  }
  const anillos = rs => rs.map(r => linea(r, true)).filter(r => r.length >= 4)
  switch (g.type) {
    case 'Point': return { type: 'Point', coordinates: punto(g.coordinates) }
    case 'MultiPoint': return { type: 'MultiPoint', coordinates: g.coordinates.map(punto) }
    case 'LineString': return { type: 'LineString', coordinates: linea(g.coordinates, false) }
    case 'MultiLineString': return { type: 'MultiLineString', coordinates: g.coordinates.map(l => linea(l, false)).filter(l => l.length >= 2) }
    case 'Polygon': return { type: 'Polygon', coordinates: anillos(g.coordinates) }
    case 'MultiPolygon': return { type: 'MultiPolygon', coordinates: g.coordinates.map(anillos).filter(p => p.length) }
    default: return g
  }
}

function enAnillo(lon, lat, anillo) {
  let dentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j]
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}
/** Punto en (Multi)Polígono GeoJSON por paridad de cruces (agujeros incluidos). */
export function puntoEnGeometria(lon, lat, g) {
  if (!g) return false
  const polis = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
  for (const p of polis) {
    if (!p.length || !enAnillo(lon, lat, p[0])) continue
    if (!p.slice(1).some(h => enAnillo(lon, lat, h))) return true
  }
  return false
}
/** Índice del primer rasgo que contiene el punto, o -1. */
export const rasgoEn = (rasgos, lon, lat) => rasgos.findIndex(f => puntoEnGeometria(lon, lat, f.geometry))

/** Cuenta vértices de una geometría (para medir la simplificación). */
export function contarVertices(g) {
  if (!g) return 0
  const prof = (c, n) => (n === 0 ? 1 : c.reduce((s, x) => s + prof(x, n - 1), 0))
  const nivel = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }[g.type]
  return nivel == null ? 0 : prof(g.coordinates, nivel)
}

// ---------------------------------------------------------------------------------------------------------------
// Prueba de verdad (CONTRATO §1): Asia oriental en 1950 y hoy
// ---------------------------------------------------------------------------------------------------------------

export const PUNTOS_ASIA = {
  pyongyang: [125.75, 39.03], seul: [126.98, 37.57], taipei: [121.56, 25.03], pekin: [116.4, 39.9],
  // A los dos lados del paralelo 17 en Vietnam (la línea de 1954 siguió el río Bến Hải, ≈ 17.0° N): tierra adentro de
  // Đồng Hới (Quảng Bình, norte) y de Quảng Trị (sur), ambos a menos de 50 km de la línea.
  vietnam_norte_17: [106.55, 17.4], vietnam_sur_17: [107.1, 16.75], hanoi: [105.85, 21.03], saigon: [106.7, 10.78],
}

/**
 * Prueba de verdad sobre una colección de polígonos de un año. Devuelve { ok, lineas[] } con el nombre de cada
 * polígono que la prueba. `partido17` = true exige que el paralelo 17 parta a Vietnam (1955–1975), false que no.
 */
export function pruebaAsiaOriental(rasgos, { partido17, nombre = p => p.nombre_es }) {
  const en = k => { const i = rasgoEn(rasgos, ...PUNTOS_ASIA[k]); return i < 0 ? null : { i, n: nombre(rasgos[i].properties) } }
  const r = Object.fromEntries(Object.keys(PUNTOS_ASIA).map(k => [k, en(k)]))
  const lineas = [], fallos = []
  const distintos = (a, b, que) => {
    const ok = r[a] && r[b] && r[a].i !== r[b].i
    ;(ok ? lineas : fallos).push(`${ok ? 'OK' : 'FALLA'} ${que}: ${r[a]?.n ?? '∅'} ≠ ${r[b]?.n ?? '∅'}`)
  }
  const iguales = (a, b, que) => {
    const ok = r[a] && r[b] && r[a].i === r[b].i
    ;(ok ? lineas : fallos).push(`${ok ? 'OK' : 'FALLA'} ${que}: ${r[a]?.n ?? '∅'} = ${r[b]?.n ?? '∅'}`)
  }
  distintos('pyongyang', 'seul', 'dos Coreas')
  distintos('taipei', 'pekin', 'Taiwán separado de la China continental')
  if (partido17) distintos('vietnam_norte_17', 'vietnam_sur_17', 'Vietnam partido en el paralelo 17')
  else iguales('vietnam_norte_17', 'vietnam_sur_17', 'Vietnam NO partido en el paralelo 17')
  return { ok: fallos.length === 0, lineas: [...lineas, ...fallos] }
}

// ---------------------------------------------------------------------------------------------------------------
// Teselas y PNG (DEM terrarium)
// ---------------------------------------------------------------------------------------------------------------

export function* teselasDeNivel(z) {
  const n = 2 ** z
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) yield [z, x, y]
}
export const totalTeselas = (minz, maxz) => { let t = 0; for (let z = minz; z <= maxz; z++) t += 4 ** z; return t }

/** Tesela XYZ (Web Mercator) que contiene lon/lat a zoom z. */
export function teselaDe(lon, lat, z) {
  const n = 2 ** z
  const x = Math.floor(((lon + 180) / 360) * n)
  const r = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  return [z, Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))]
}

const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** ¿El buffer es un PNG completo (firma + IHDR + … + IEND)? Sirve para saber si una descarga quedó entera. */
export function esPNGCompleto(buf) {
  if (!buf || buf.length < 45 || !buf.subarray(0, 8).equals(FIRMA_PNG)) return false
  return buf.subarray(buf.length - 8, buf.length - 4).toString('latin1') === 'IEND'
}

/** Decodifica un PNG de 8 bits, no entrelazado, RGB / RGBA / gris / paleta. Devuelve { ancho, alto, canales, px }. */
export function leerPNG(buf) {
  if (!buf.subarray(0, 8).equals(FIRMA_PNG)) throw new Error('no es PNG')
  let o = 8, ancho = 0, alto = 0, prof = 0, color = 0, entrel = 0, paleta = null
  const idat = []
  while (o < buf.length) {
    const largo = buf.readUInt32BE(o), tipo = buf.toString('latin1', o + 4, o + 8), datos = buf.subarray(o + 8, o + 8 + largo)
    if (tipo === 'IHDR') { ancho = datos.readUInt32BE(0); alto = datos.readUInt32BE(4); prof = datos[8]; color = datos[9]; entrel = datos[12] }
    else if (tipo === 'PLTE') paleta = datos
    else if (tipo === 'IDAT') idat.push(datos)
    else if (tipo === 'IEND') break
    o += 12 + largo
  }
  if (prof !== 8 || entrel !== 0) throw new Error(`PNG no soportado (prof ${prof}, entrelazado ${entrel})`)
  const cpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]
  if (!cpp) throw new Error(`tipo de color ${color} no soportado`)
  const crudo = inflateSync(Buffer.concat(idat))
  const fila = ancho * cpp, px = Buffer.alloc(alto * fila)
  for (let y = 0; y < alto; y++) {
    const f = crudo[y * (fila + 1)], ent = crudo.subarray(y * (fila + 1) + 1, (y + 1) * (fila + 1))
    const sal = px.subarray(y * fila, (y + 1) * fila), arriba = y ? px.subarray((y - 1) * fila, y * fila) : null
    for (let i = 0; i < fila; i++) {
      const a = i >= cpp ? sal[i - cpp] : 0, b = arriba ? arriba[i] : 0, c = arriba && i >= cpp ? arriba[i - cpp] : 0
      let v = ent[i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      sal[i] = v & 255
    }
  }
  if (color === 3 && paleta) {
    const rgb = Buffer.alloc(ancho * alto * 3)
    for (let i = 0; i < ancho * alto; i++) paleta.copy(rgb, i * 3, px[i] * 3, px[i] * 3 + 3)
    return { ancho, alto, canales: 3, px: rgb }
  }
  return { ancho, alto, canales: cpp, px }
}

/** Alto en metros de un píxel terrarium (Mapzen): (R·256 + G + B/256) − 32768. */
export const altoTerrarium = (r, g, b) => r * 256 + g + b / 256 - 32768
/** Alto en metros de un píxel Mapbox Terrain-RGB: −10000 + (R·65536 + G·256 + B)·0.1. */
export const altoMapbox = (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1

/** Alto en metros en lon/lat dentro de la tesela z/x/y ya decodificada (vecino más cercano). */
export function altoEnPunto(png, [z, x, y], lon, lat, codificacion = 'terrarium') {
  const n = 2 ** z, r = (lat * Math.PI) / 180
  const fx = ((lon + 180) / 360) * n - x
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n - y
  const px = Math.min(png.ancho - 1, Math.max(0, Math.floor(fx * png.ancho)))
  const py = Math.min(png.alto - 1, Math.max(0, Math.floor(fy * png.alto)))
  const k = (py * png.ancho + px) * png.canales
  return (codificacion === 'mapbox' ? altoMapbox : altoTerrarium)(png.px[k], png.px[k + 1], png.px[k + 2])
}

/**
 * Cuadrantes (hijos del siguiente nivel) de una tesela que tocan tierra: alguno de sus píxeles está por encima de
 * `umbral` metros. Devuelve [[dx, dy], …] con dx, dy ∈ {0, 1}: el hijo es (2x+dx, 2y+dy) en z+1.
 */
export function cuadrantesConTierra(png, umbral = 0, codificacion = 'terrarium') {
  const f = codificacion === 'mapbox' ? altoMapbox : altoTerrarium
  const mitadX = png.ancho / 2, mitadY = png.alto / 2, hay = [false, false, false, false]
  for (let y = 0; y < png.alto; y++) for (let x = 0; x < png.ancho; x++) {
    const q = (y >= mitadY ? 2 : 0) + (x >= mitadX ? 1 : 0)
    if (hay[q]) continue
    const k = (y * png.ancho + x) * png.canales
    if (f(png.px[k], png.px[k + 1], png.px[k + 2]) > umbral) hay[q] = true
  }
  return hay.flatMap((v, q) => (v ? [[q & 1, q >> 1]] : []))
}

/** Mínimo y máximo de alto de una tesela decodificada. */
export function rangoAlto(png, codificacion = 'terrarium') {
  const f = codificacion === 'mapbox' ? altoMapbox : altoTerrarium
  let min = Infinity, max = -Infinity
  for (let i = 0; i < png.ancho * png.alto; i++) {
    const k = i * png.canales, h = f(png.px[k], png.px[k + 1], png.px[k + 2])
    if (h < min) min = h
    if (h > max) max = h
  }
  return { min, max }
}

// ---------------------------------------------------------------------------------------------------------------
// Manifiesto
// ---------------------------------------------------------------------------------------------------------------

const esURLApi = u => typeof u === 'string' && u.startsWith('/api/mundo/')

/** Errores del manifiesto contra el CONTRATO §1. `exigir` = capas que deben estar (por defecto, las que traiga). */
export function validarManifiesto(m, { exigir } = {}) {
  const e = []
  if (!m || typeof m !== 'object') return ['el manifiesto no es un objeto']
  if (typeof m.version !== 'string') e.push('version debe ser texto')
  if (typeof m.generado !== 'string' || Number.isNaN(Date.parse(m.generado))) e.push('generado debe ser fecha ISO')
  const fuentes = m.fuentes ?? {}
  if (typeof fuentes !== 'object') e.push('fuentes debe ser objeto')
  for (const [id, f] of Object.entries(fuentes))
    for (const k of ['nombre', 'url', 'licencia', 'atribucion'])
      if (typeof f?.[k] !== 'string' || !f[k].trim()) e.push(`fuentes.${id}.${k} falta`)
  const fuenteOk = (donde, id) => { if (!fuentes[id]) e.push(`${donde}.fuente "${id}" no está en fuentes`) }
  const capas = exigir ?? ['vectores', 'relieve', 'historia'].filter(k => m[k] != null)
  if (capas.includes('vectores')) {
    if (!m.vectores || typeof m.vectores !== 'object') e.push('vectores falta')
    else for (const k of VECTORES_CONTRATO) {
      const v = m.vectores[k]
      if (!v) { e.push(`vectores.${k} falta`); continue }
      if (!esURLApi(v.url)) e.push(`vectores.${k}.url debe empezar con /api/mundo/`)
      fuenteOk(`vectores.${k}`, v.fuente)
    }
  }
  if (capas.includes('relieve')) {
    const r = m.relieve
    if (!r) e.push('relieve falta')
    else {
      if (!esURLApi(r.teselas) || !['{z}', '{x}', '{y}'].every(t => r.teselas.includes(t))) e.push('relieve.teselas debe ser /api/mundo/…{z}/{x}/{y}')
      if (!['terrarium', 'mapbox'].includes(r.codificacion)) e.push('relieve.codificacion debe ser terrarium o mapbox')
      if (![256, 512].includes(r.tamano)) e.push('relieve.tamano debe ser 256 o 512')
      if (!Number.isInteger(r.minzoom) || !Number.isInteger(r.maxzoom) || r.minzoom > r.maxzoom) e.push('relieve.minzoom/maxzoom inválidos')
      fuenteOk('relieve', r.fuente)
    }
  }
  if (capas.includes('historia')) {
    const h = m.historia
    if (!h) e.push('historia falta')
    else {
      if (!Array.isArray(h.rango) || h.rango.length !== 2 || !h.rango.every(Number.isInteger) || h.rango[0] > h.rango[1]) e.push('historia.rango debe ser [inicio, fin]')
      if (!esURLApi(h.url) || !h.url.includes('{anio}')) e.push('historia.url debe ser /api/mundo/…{anio}…')
      if (typeof h.propiedades !== 'string') e.push('historia.propiedades debe ser texto')
      fuenteOk('historia', h.fuente)
    }
  }
  if (m.glifos != null && (!esURLApi(m.glifos) || !m.glifos.includes('{fontstack}') || !m.glifos.includes('{range}'))) e.push('glifos debe ser /api/mundo/…{fontstack}/{range}.pbf')
  return e
}

/** Ruta relativa en DIR_MUNDO de una URL /api/mundo/… del manifiesto (sin la consulta ?v=…). */
export const rutaDeURL = url => decodeURIComponent(url.replace(/^\/api\/mundo\//, '').replace(/\?.*$/, ''))

/**
 * URL con versión de contenido: la ruta sirve con caché privada de 7 días, así que cuando los datos cambian el manifiesto
 * (que siempre se revalida) apunta a una URL nueva y el cliente no se queda con lo viejo. La ruta ignora la consulta.
 */
export const conVersion = (url, v) => (v ? `${url}?v=${v}` : url)
