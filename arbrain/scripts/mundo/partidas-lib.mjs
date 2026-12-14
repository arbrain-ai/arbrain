// Lógica pura del convertidor de partidas (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2, nodo
// REPRODUCTOR; formato en el CONTRATO §2 de esa etapa y en arbrain/src/features/mundo/partida.ts). Sin disco ni red: el
// script partidas.mjs lee y escribe; aquí se decide. Probado en arbrain/tests/mundo/partida-*.test.ts.
//
// Una partida de la fase 1 (6 partidas × 3 turnos; diplomacia, acciones, árbitro y dados por turno) se vuelve una lista de
// PASOS por turno, en el orden en que el motor los jugó:
//   1. declaracion  (jugador)  cada actor habla: declaración pública y mensajes privados (quién → a quién)
//   2. acciones     (jugador)  cada actor decide: acción, cuándo, condición, y sus respuestas a los mensajes
//   3. evento       (dado)     el árbitro escribe la probabilidad p y el dado d100 decide: ocurre si valor ≤ 100·p
//   4. hecho        (árbitro)  la cronología del turno, por fecha
//   5. cierre       (árbitro)  el estado del tablero y cómo quedó cada pregunta
// Los actores hablan y deciden en el orden de jugadores.json por clase (emperadores, secundarios, periféricos).

import { createHash } from 'node:crypto'

export const VERSION_FORMATO = 1

/** Minúsculas, sin acentos ni signos: la misma regla que control.ts › normalizarNombre. */
export function normalizar(s) {
  return String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[’'`´.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export const huella = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex')

const r2 = (v) => Math.round(v * 100) / 100

// ── El gazetteer: lo que el planeta sabe nombrar ─────────────────────────────────────────────────────────────────────

/** Códigos de país que una capa escribe distinto que otra (Natural Earth: ciudades usa adm0_a3). */
const PAIS_EQUIVALENTE = { PSX: 'PSE', SDS: 'SSD', KOS: 'XKX', SAH: 'ESH' }
export const paisNormal = (a3) => { const c = String(a3 ?? '').toUpperCase(); return PAIS_EQUIVALENTE[c] ?? c }

/**
 * Índice de nombres → candidatos, con las tres capas del planeta (ciudades, países, rasgos físicos) y las anotaciones.
 * Cada candidato: { nombre, lon, lat, capa, pais, tipo, poblacion, rango, nota }.
 */
export function construirGazetteer({ ciudades, paises, fisico }, anot = {}) {
  const porNombre = new Map()
  const poner = (n, c) => { const k = normalizar(n); if (!k) return; const l = porNombre.get(k) ?? []; if (!l.includes(c)) l.push(c); porNombre.set(k, l) }
  const todos = []
  for (const f of ciudades?.features ?? []) {
    const p = f.properties ?? {}, g = f.geometry
    if (!g || g.type !== 'Point') continue
    const c = { nombre: p.nombre_es || p.nombre_en || p.nombre, lon: g.coordinates[0], lat: g.coordinates[1], capa: 'ciudades', pais: paisNormal(p.pais_a3), tipo: 'ciudad', poblacion: Number(p.poblacion) || 0, rango: Number(p.rango) || 4, capital: p.capital ?? null }
    todos.push(c)
    for (const n of [p.nombre_es, p.nombre_en, p.nombre, p.nombre_anterior]) if (n) poner(n, c)
  }
  for (const f of paises?.features ?? []) {
    const p = f.properties ?? {}
    const e = Array.isArray(p.etiqueta) ? p.etiqueta : null
    if (!e) continue
    const iso = String(p.iso_a3 ?? '').toUpperCase()
    const c = { nombre: p.nombre_es || p.nombre_en, lon: e[0], lat: e[1], capa: 'paises', pais: /^[A-Z]{3}$/.test(iso) ? iso : null, tipo: 'pais', poblacion: Number(p.poblacion) || 0, rango: 0 }
    todos.push(c)
    for (const n of [p.nombre_es, p.nombre_en, p.nombre_formal_en]) if (n) poner(n, c)
    if (c.pais) poner(c.pais, c)
  }
  for (const f of fisico?.features ?? []) {
    const p = f.properties ?? {}, g = f.geometry
    if (!g || g.type !== 'Point') continue
    const c = { nombre: p.nombre_es || p.nombre_en, lon: g.coordinates[0], lat: g.coordinates[1], capa: 'fisico', pais: null, tipo: p.tipo ?? 'fisico', rango: Number(p.rango) || 9 }
    todos.push(c)
    for (const n of [p.nombre_es, p.nombre_en]) if (n) poner(n, c)
  }
  const anotados = []
  for (const l of anot.LUGARES ?? []) {
    const c = { nombre: l.nombre, lon: l.lon, lat: l.lat, capa: 'anotacion', pais: l.pais ?? null, tipo: l.tipo ?? 'lugar', rango: 3, nota: l.nota ?? '' }
    anotados.push(c)
    for (const n of [l.nombre, ...(l.alias ?? [])]) poner(n, c)
  }
  const alias = new Map(Object.entries(anot.ALIAS ?? {}).map(([k, v]) => [normalizar(k), v]))
  return { porNombre, alias, todos, anotados }
}

const ORDEN_CAPA = { ciudades: 0, anotacion: 1, paises: 2, fisico: 3 }

/**
 * El candidato que mejor corresponde a un nombre. `pista.pais` (ISO3) desempata (Roma de Italia, no la de Australia);
 * `pista.tipo` ('pais' | 'ciudad' | …) prefiere esa capa; `pista.paises` (los de los actores del evento) desempata también.
 * Si el gazetteer tiene el nombre, gana sobre una anotación homónima. null si nada coincide.
 */
export function resolverNombre(gaz, nombre, pista = {}) {
  let k = normalizar(nombre)
  if (!k) return null
  if (gaz.alias.has(k)) k = normalizar(gaz.alias.get(k))
  // «Kostiantinivka (Donetsk)», «Doha, Qatar»: se prueba también sin el paréntesis y sin lo que va tras la coma.
  const variantes = [k, normalizar(String(nombre).replace(/\s*\(.*?\)\s*/g, ' ')), normalizar(String(nombre).split(',')[0])].filter((v, i, a) => v && a.indexOf(v) === i)
  // «sureste de Polonia», «afueras de Galați», «óblast de Rostov»: sin el prefijo, si no hay un alias que lo diga mejor.
  const sinPrefijo = k.replace(/^(?:(?:el|la|los|las) )?(?:norte|sur|este|oeste|noreste|noroeste|sureste|suroeste|centro|afueras|costa|frontera|oblast|provincia|region|estado|gobernacion|distrito|puerto|isla) (?:de |del )(?:la |el )?/, '')
  if (sinPrefijo !== k) variantes.push(sinPrefijo)
  let lista = []
  for (const v of variantes) { lista = gaz.porNombre.get(gaz.alias.has(v) ? normalizar(gaz.alias.get(v)) : v) ?? []; if (lista.length) break }
  if (!lista.length) return null
  const pais = pista.pais ? paisNormal(pista.pais) : null
  const paises = new Set((pista.paises ?? []).map(paisNormal))
  const tipo = pista.tipo ?? null
  const puntaje = (c) => {
    let s = 0
    if (pais && c.pais === pais) s -= 1000
    else if (pais && c.pais && c.pais !== pais) s += 600
    if (paises.size && c.pais && paises.has(c.pais)) s -= 200
    if (tipo === 'pais' && c.capa === 'paises') s -= 500
    if (tipo && tipo !== 'pais' && c.capa === 'paises') s += 150
    if (tipo === 'ciudad' && c.capa === 'ciudades') s -= 100
    s += ORDEN_CAPA[c.capa] * 40
    if (c.capa === 'ciudades') s += (c.rango ?? 4) * 10 - Math.min(9, Math.log10(1 + (c.poblacion ?? 0)))
    return s
  }
  return [...lista].sort((a, b) => puntaje(a) - puntaje(b))[0]
}

// Nombres que el gazetteer tiene como lugar pero que en estos textos son palabras comunes o personas.
const NO_SON_LUGAR = new Set(['sur', 'norte', 'este', 'oeste', 'centro', 'union', 'victoria', 'libertad', 'progreso', 'rubio', 'blanco', 'paz', 'mayo', 'enero',
  'marzo', 'abril', 'junio', 'julio', 'esperanza', 'concepcion', 'trinidad', 'mercedes', 'florida', 'golfo', 'mar', 'rio', 'santa sede', 'sede', 'consejo',
  'asamblea', 'colon', 'bolivar', 'sucre', 'miranda', 'merida', 'lara', 'zulia', 'trump', 'lai', 'li', 'xi', 'ras', 'guerra', 'nueva', 'san', 'santa', 'de', 'la', 'el',
  'georgia', 'reunion', 'eisenkot', 'herzog', 'vance', 'kushner', 'costa', 'kallas', 'rutte', 'merz'])

/**
 * Los lugares que un texto nombra de forma explícita (para verificar lo que eligió el modelo, o para elegir sin él).
 * Solo nombres que en el texto empiezan con mayúscula, de 4 letras o más, sin las palabras comunes; los más largos primero
 * («Abu Dabi» antes que «Abu»). Devuelve [{ texto, cand, pos }] en el orden en que aparecen.
 */
export function lugaresEnTexto(gaz, texto, pista = {}) {
  const t = String(texto ?? '')
  const out = []
  // Ventanas de 1 a 4 palabras que empiezan con mayúscula.
  const palabras = [...t.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\-'’]*/gu)].map(m => ({ s: m[0], i: m.index }))
  const usadas = new Set()
  for (let i = 0; i < palabras.length; i++) {
    if (!/^\p{Lu}/u.test(palabras[i].s)) continue
    for (let n = 4; n >= 1; n--) {
      if (i + n > palabras.length) continue
      const frag = t.slice(palabras[i].i, palabras[i + n - 1].i + palabras[i + n - 1].s.length)
      const k = normalizar(frag)
      if (k.length < 4 || NO_SON_LUGAR.has(k)) continue
      if ([...Array(n).keys()].some(j => usadas.has(i + j))) continue
      // «con bandera de Malta», «buque de bandera panameña»: el pabellón no dice dónde pasó.
      if (/bandera (?:de )?$/i.test(t.slice(Math.max(0, palabras[i].i - 14), palabras[i].i))) continue
      const enAlias = gaz.alias.has(k)
      if (!gaz.porNombre.has(k) && !enAlias) continue
      const cand = resolverNombre(gaz, frag, pista)
      if (!cand) continue
      // Una ciudad chica de otro continente con nombre de palabra (Pokrovsk de Yakutia) no cuenta sin el país del actor.
      if (cand.capa === 'ciudades' && (cand.rango ?? 4) >= 4 && pista.paises?.length && !pista.paises.map(paisNormal).includes(cand.pais)) continue
      for (let j = 0; j < n; j++) usadas.add(i + j)
      out.push({ texto: frag, cand, pos: palabras[i].i })
      break
    }
  }
  return out
}

// ── Los actores ──────────────────────────────────────────────────────────────────────────────────────────────────────

const termino = (xs) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${xs.join('|')})(?![\\p{L}\\p{N}])`, 'u')
/** Cómo se nombra a cada jugador en los textos del árbitro (para encender a los que toca un evento sin el modelo). */
export const MENCIONES = {
  eeuu: termino(['EE\\.\\s?UU\\.?', 'Estados Unidos', 'estadounidenses?', 'Washington', 'Trump', 'Rubio', 'Witkoff', 'Pentágono', 'Casa Blanca', 'USTR', 'OFAC', 'Congreso', 'Senado', 'Vance']),
  china: termino(['China', 'chin[oa]s?', 'Pekín', 'Xi', 'Li Qiang', 'EPL', 'MOFCOM', 'He Lifeng']),
  rusia: termino(['Rusia', 'rus[oa]s?', 'Moscú', 'Kremlin', 'Putin', 'Peskov', 'Lavrov']),
  'europa-otan': termino(['UE', 'Unión Europea', 'OTAN', 'Europa', 'europe[oa]s?', 'Bruselas', 'Consejo Europeo', 'Comisión Europea', 'Merz', 'Macron', 'Tusk', 'Rutte', 'von der Leyen', 'Polonia', 'Rumanía', 'Hungría', 'Eslovaquia', 'Alemania', 'Francia', 'Reino Unido', 'Fico', 'Orbán']),
  ucrania: termino(['Ucrania', 'ucranian[oa]s?', 'Kiev', 'Kyiv', 'Zelensky', 'Rada']),
  iran: termino(['Irán', 'iraní(?:es)?', 'Teherán', 'IRGC', 'Mojtaba', 'Khamenei', 'Araghchi', 'Pezeshkian']),
  israel: termino(['Israel', 'israelí(?:es)?', 'Knéset', 'Netanyahu', 'Eisenkot', 'Herzog', 'Likud', 'Mosad']),
  golfo: termino(['Golfo', 'CCG', 'Arabia Saudita', 'saudí(?:es)?', 'Riad', 'Qatar', 'qatarí(?:es)?', 'Doha', 'Omán', 'omaní(?:es)?', 'Mascate', 'EAU', 'Emiratos', 'emiratí(?:es)?', 'Abu Dabi']),
  taiwan: termino(['Taiwán', 'taiwanés', 'taiwanes[ae]s?', 'Taipéi', 'Lai', 'Yuan Legislativo', 'KMT', 'Legislativo taiwanés']),
  venezuela: termino(['Venezuela', 'venezolan[oa]s?', 'Caracas', 'Delcy', 'TSJ', 'CNE', 'Maduro', 'Foro Penal']),
  cuba: termino(['Cuba', 'cuban[oa]s?', 'La Habana', 'Díaz-Canel', 'GAESA', 'Matanzas']),
}

/** Los jugadores que nombra un texto, en el orden de `ids`. */
export function actoresEnTexto(texto, ids = Object.keys(MENCIONES)) {
  const t = String(texto ?? '')
  return ids.filter(id => MENCIONES[id]?.test(t))
}

const ORDEN_CLASE = { emperador: 0, secundario: 1, periferico: 2 }

/** Los actores de la partida, ordenados por clase y luego como en jugadores.json, con su sede resuelta en el gazetteer. */
export function actoresDe(jugadores, gaz, anot) {
  const lista = (jugadores?.jugadores ?? []).map((j, i) => ({ j, i }))
  lista.sort((a, b) => (ORDEN_CLASE[a.j.clase] ?? 9) - (ORDEN_CLASE[b.j.clase] ?? 9) || a.i - b.i)
  return lista.map(({ j }) => {
    const a = anot.ACTORES?.[j.id] ?? {}
    const c = a.sede ? resolverNombre(gaz, a.sede, { tipo: 'ciudad', pais: a.paises?.[0] }) : null
    const sede = c ? lugarDe(c, { via: 'actor', detalle: `sede de ${a.corto ?? j.nombre}` }) : null
    return { id: j.id, nombre: j.nombre, corto: a.corto ?? j.nombre, clase: j.clase, decisor: j.decisor ?? '', teatros: j.teatros ?? [], sede, paises: a.paises ?? [] }
  })
}

// ── Lugares ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const CAPA_FUENTE = { ciudades: 'Natural Earth · ciudades', paises: 'Natural Earth · países', fisico: 'Natural Earth · rasgos físicos', anotacion: 'anotación (partidas-anotaciones.mjs)' }

/**
 * El lugar como lo guarda la partida: nombre, lon/lat y DE DÓNDE salió la coordenada.
 *   origen: 'gazetteer' (los datos del planeta) | 'sede' (la capital del actor) | 'anotacion' (escrita a mano, con su nota)
 *   via:    quién eligió el nombre: 'texto' (aparece en el texto), 'modelo' (lo eligió el modelo y el gazetteer lo ubicó),
 *           'actor' (no hay lugar: la sede del actor)
 */
export function lugarDe(c, { via, detalle, dudoso } = {}) {
  const origen = via === 'actor' ? 'sede' : c.capa === 'anotacion' ? 'anotacion' : 'gazetteer'
  const out = { nombre: c.nombre, lon: r2(c.lon), lat: r2(c.lat), origen, capa: c.capa, pais: c.pais ?? null, via: via ?? 'texto', fuente: CAPA_FUENTE[c.capa] ?? c.capa }
  if (c.capa === 'anotacion' && c.nota) out.nota = c.nota
  if (detalle) out.detalle = detalle
  if (dudoso) out.dudoso = dudoso
  return out
}

/**
 * Dónde poner un evento o un hecho. Por orden:
 *   1. lo que eligió el modelo (`eleccion.lugar` + país/tipo), si el gazetteer o una anotación lo ubican;
 *   2. el primer lugar que el texto nombra de forma explícita;
 *   3. la sede del primer actor que el texto toca.
 * Marca `dudoso` (con el motivo) cuando: el modelo nombró algo que no se pudo ubicar; el texto nombra un lugar distinto del
 * elegido; la sede es el último recurso; o no hay nada.
 */
export function ubicar(gaz, texto, { eleccion, actores = [], porId = new Map() } = {}) {
  const paisesActores = actores.flatMap(id => porId.get(id)?.paises ?? [])
  const explicitos = lugaresEnTexto(gaz, texto, { paises: paisesActores })
  const enTexto = (c) => explicitos.some(e => e.cand === c || (e.cand.lon === c.lon && e.cand.lat === c.lat))
  if (eleccion?.lugar) {
    const c = resolverNombre(gaz, eleccion.lugar, { pais: eleccion.pais, tipo: eleccion.tipo, paises: paisesActores })
    if (c) {
      const via = enTexto(c) || normalizar(texto).includes(normalizar(c.nombre)) ? 'texto' : 'modelo'
      // El texto nombra otra ciudad concreta y el modelo eligió un país o una región: se avisa (puede ser lo correcto).
      const otra = explicitos.find(e => e.cand.capa === 'ciudades' || e.cand.capa === 'anotacion')
      const dudoso = otra && !enTexto(c) && c.capa !== 'ciudades' && c.capa !== 'anotacion' ? `el texto nombra «${otra.texto}» y se eligió «${c.nombre}»` : undefined
      return lugarDe(c, { via, detalle: via === 'modelo' ? `el modelo eligió «${eleccion.lugar}»` : undefined, dudoso })
    }
  }
  const sinUbicar = eleccion?.lugar ? `el modelo dijo «${eleccion.lugar}» y no está en el gazetteer ni en las anotaciones` : undefined
  if (explicitos.length) {
    // La ciudad o lugar puntual primero; si no hay, el primero que se nombra.
    const e = explicitos.find(x => x.cand.capa === 'ciudades' || x.cand.capa === 'anotacion') ?? explicitos[0]
    return lugarDe(e.cand, { via: 'texto', dudoso: sinUbicar })
  }
  const actor = actores.map(id => porId.get(id)).find(a => a?.sede)
  if (actor) return { ...actor.sede, via: 'actor', detalle: `sin lugar en el texto: sede de ${actor.corto}`, dudoso: sinUbicar ?? 'sin lugar en el texto: se usó la sede del actor' }
  return null
}

// ── Textos ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** «(P01)» al final de un evento: las preguntas que el árbitro dijo que el evento decide. */
export function preguntasDe(texto) {
  return [...String(texto ?? '').matchAll(/\bP(\d{2})\b/g)].map(m => `P${m[1]}`).filter((v, i, a) => a.indexOf(v) === i)
}

/** Ocurre si el dado (d100) cae en o por debajo de 100·p. */
export const umbralDe = (p) => Math.round(Number(p) * 1000) / 10
export const ocurreSegunDado = (p, valor) => Number(valor) <= umbralDe(p)

// ── Turnos y fechas ──────────────────────────────────────────────────────────────────────────────────────────────────

/** FORMATO.md: t1 = 2–31 dic 2026; t2 = 1 ene–31 mar 2027; t3 = 1 abr–30 jun 2027. */
export const TURNOS_FASE1 = [
  { id: 't1', desde: '2026-12-02', hasta: '2026-12-31' },
  { id: 't2', desde: '2027-01-01', hasta: '2027-03-31' },
  { id: 't3', desde: '2027-04-01', hasta: '2027-06-30' },
]

const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** Cómo quedó cada pregunta al cierre de un turno: 'si' (pasó, con fecha), 'no' (venció sin pasar), 'abierta'. */
export function estadoPregunta(res, pregunta, turno) {
  if (res?.si) return 'si'
  return pregunta?.fecha_resolucion && pregunta.fecha_resolucion <= turno.hasta ? 'no' : 'abierta'
}

// ── La partida ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Convierte una partida de la fase 1 al formato del globo.
 * entrada = { id, numero, titulo, jugadores, preguntas, resultados, turnos: [{ id, diplomacia: {actor: resp}, acciones: {actor: resp},
 *             arbitro: resp, dados: number[] }], lugaresModelo: { 't1': { E1: {...}, C1: {...} } },
 *             calendario?: [{ id: 't1', desde, hasta }] (sin él, el de la fase 1) }
 */
export function convertirPartida(entrada, gaz, anot) {
  const actores = actoresDe(entrada.jugadores, gaz, anot)
  const porId = new Map(actores.map(a => [a.id, a]))
  const ids = actores.map(a => a.id)
  const valido = (id) => porId.has(id)
  const preguntas = (entrada.preguntas ?? []).map(q => ({ id: q.id, pregunta: q.pregunta_es ?? q.pregunta ?? '', corta: q.corta ?? null, fecha_resolucion: q.fecha_resolucion ?? null, actores: (q.actores ?? []).filter(valido), teatro: q.teatro ?? null }))
  const qPorId = new Map(preguntas.map(q => [q.id, q]))
  // El calendario de los turnos: el de la fase 1, o el que traiga la corrida (p. ej. el motor v2: partidas/turnos.json).
  const calendario = entrada.calendario?.length ? entrada.calendario : TURNOS_FASE1
  const turnos = []
  // Una pregunta que salió SÍ en un turno sigue en SÍ después (el árbitro de cada turno solo juzga lo que sigue en juego).
  const yaSi = new Map()
  for (const [ti, t] of (entrada.turnos ?? []).entries()) {
    const def = calendario.find(x => x.id === t.id) ?? { id: t.id, desde: null, hasta: null }
    const pasos = []
    const elegido = entrada.lugaresModelo?.[t.id] ?? {}
    const dec = (id) => (t.acciones?.[id]?.decisiones ?? [])
    // 1. Hablan.
    for (const a of actores) {
      const r = t.diplomacia?.[a.id]
      if (!r) continue
      const mensajes = (r.mensajes_privados ?? []).map(m => ({ para: m.para, texto: limpio(m.texto) })).filter(m => m.texto)
      pasos.push({ tipo: 'declaracion', decide: 'jugador', actor: a.id, actores: [a.id, ...mensajes.map(m => m.para).filter(valido)].filter((v, i, x) => x.indexOf(v) === i), fecha: def.desde,
        declaracion: limpio(r.declaracion_publica), mensajes, lectura: limpio(r.lectura) })
    }
    // 2. Deciden.
    for (const a of actores) {
      const r = t.acciones?.[a.id]
      if (!r) continue
      const respuestas = (r.respuestas ?? []).map(x => ({ a: x.a, respuesta: limpio(x.respuesta) })).filter(x => x.respuesta)
      pasos.push({ tipo: 'acciones', decide: 'jugador', actor: a.id, actores: [a.id], fecha: def.desde,
        decisiones: (r.decisiones ?? []).map(d => ({ accion: limpio(d.accion), cuando: limpio(d.cuando), condicion: limpio(d.condicion) })).filter(d => d.accion),
        respuestas, nota: limpio(r.nota_para_mi) })
    }
    // 3. El dado.
    const arb = t.arbitro ?? {}
    for (const [i, e] of (arb.eventos_inciertos ?? []).entries()) {
      const clave = `E${i + 1}`, m = elegido[clave] ?? null
      const texto = limpio(e.evento)
      const actoresE = (m?.actores ?? []).filter(valido)
      const tocados = actoresE.length ? actoresE : actoresEnTexto(texto, ids)
      const lugar = ubicar(gaz, texto, { eleccion: m, actores: tocados, porId })
      const p = Number(e.p), valor = Number(e.valor)
      const ocurre = Boolean(e.ocurre)
      const paso = { tipo: 'evento', decide: 'dado', actor: null, actores: tocados, fecha: def.desde, texto, p, dado: String(e.dado ?? `D${i + 1}`), valor, ocurre, umbral: umbralDe(p),
        coherente: ocurreSegunDado(p, valor) === ocurre, preguntas: preguntasDe(texto), lugar }
      // El dado contra el jugador: la decisión (cita literal) que el evento contradice o cumple, si el modelo la encontró y
      // la cita existe tal cual en las decisiones de ese actor este turno.
      const j = m?.jugador
      if (j && valido(j.actor) && j.cita && (j.sentido === 'a_favor' || j.sentido === 'en_contra')) {
        const original = dec(j.actor).find(d => normalizar(d.accion).includes(normalizar(j.cita)) || normalizar(d.condicion).includes(normalizar(j.cita)))
        if (original) {
          const encima = (j.sentido === 'a_favor' && !ocurre) || (j.sentido === 'en_contra' && ocurre)
          paso.jugador = { actor: j.actor, cita: limpio(j.cita), sentido: j.sentido, decision: limpio(original.accion), encima }
        }
      }
      pasos.push(paso)
    }
    // 4. Lo que pasó.
    const crono = (arb.cronologia ?? []).map((c, i) => ({ c, i })).sort((a, b) => String(a.c.fecha).localeCompare(String(b.c.fecha)) || a.i - b.i)
    for (const { c, i } of crono) {
      const clave = `C${i + 1}`, m = elegido[clave] ?? null
      const texto = limpio(c.hecho)
      const actoresH = (m?.actores ?? []).filter(valido)
      const tocados = actoresH.length ? actoresH : actoresEnTexto(texto, ids)
      pasos.push({ tipo: 'hecho', decide: 'arbitro', actor: null, actores: tocados, fecha: esFecha(c.fecha) ? c.fecha : def.hasta, texto, lugar: ubicar(gaz, texto, { eleccion: m, actores: tocados, porId }) })
    }
    // 5. El cierre: el tablero y las preguntas.
    const res = arb.resoluciones ?? {}
    const resoluciones = preguntas.map(q => {
      const previa = yaSi.get(q.id)
      const r = previa ?? res[q.id] ?? null
      const estado = estadoPregunta(r, q, def)
      if (r?.si && !previa) yaSi.set(q.id, r)
      const enTurno = (f) => !!f && f >= (def.desde ?? '') && f <= (def.hasta ?? '')
      return { id: q.id, estado, si: Boolean(r?.si), fecha: r?.fecha ?? null, vence: q.fecha_resolucion, venceEsteTurno: enTurno(q.fecha_resolucion),
        nuevaEsteTurno: Boolean(r?.si) && !previa, explicacion: limpio(r?.explicacion) }
    })
    pasos.push({ tipo: 'cierre', decide: 'arbitro', actor: null, actores: [], fecha: def.hasta, tablero: limpio(arb.estado_del_tablero), resoluciones })
    pasos.forEach((p, n) => { p.n = n; p.id = `${t.id}-${String(n + 1).padStart(2, '0')}` })
    turnos.push({ id: t.id, n: ti + 1, desde: def.desde, hasta: def.hasta, dados: t.dados ?? [], pasos })
  }
  const final = entrada.resultados ?? {}
  return {
    version: VERSION_FORMATO,
    id: `fase1-${entrada.id}`,
    origen: 'fase-1',
    numero: entrada.numero,
    titulo: entrada.titulo ?? `Partida ${entrada.numero}`,
    desde: calendario[0].desde,
    hasta: calendario[calendario.length - 1].hasta,
    fuente: entrada.fuente ?? null,
    actores,
    preguntas,
    resultado: preguntas.map(q => ({ id: q.id, si: Boolean(final[q.id]?.si), fecha: final[q.id]?.fecha ?? null, turno: final[q.id]?.turno ?? null, explicacion: limpio(final[q.id]?.explicacion) })),
    turnos,
  }
}

// ── Verificación: cuántos eventos tienen coordenada y de qué tipo, y los dudosos ─────────────────────────────────────

/** Recorre las partidas convertidas. Devuelve conteos por origen y vía, la lista de dudosos y los pasos sin lugar. */
export function verificar(partidas) {
  const r = { partidas: partidas.length, turnos: 0, pasos: 0, porTipo: {}, conLugar: 0, sinLugar: [], porOrigen: {}, porVia: {}, porCapa: {}, dudosos: [], incoherentes: [], encima: [] }
  for (const pt of partidas) for (const t of pt.turnos) {
    r.turnos++
    for (const p of t.pasos) {
      r.pasos++
      r.porTipo[p.tipo] = (r.porTipo[p.tipo] ?? 0) + 1
      if (p.tipo === 'evento' && !p.coherente) r.incoherentes.push(`${pt.id} ${p.id}: p ${p.p}, dado ${p.valor}, ocurre ${p.ocurre}`)
      if (p.tipo === 'evento' && p.jugador?.encima) r.encima.push(`${pt.id} ${p.id} · ${p.jugador.actor}: «${p.jugador.cita}» · p ${p.p}, dado ${p.valor} → ${p.ocurre ? 'ocurre' : 'no ocurre'}`)
      if (p.tipo !== 'evento' && p.tipo !== 'hecho') continue
      if (!p.lugar || !Number.isFinite(p.lugar.lon) || !Number.isFinite(p.lugar.lat)) { r.sinLugar.push(`${pt.id} ${p.id}: ${p.texto.slice(0, 90)}`); continue }
      r.conLugar++
      r.porOrigen[p.lugar.origen] = (r.porOrigen[p.lugar.origen] ?? 0) + 1
      r.porVia[p.lugar.via] = (r.porVia[p.lugar.via] ?? 0) + 1
      r.porCapa[p.lugar.capa] = (r.porCapa[p.lugar.capa] ?? 0) + 1
      if (p.lugar.dudoso) r.dudosos.push(`${pt.id} ${p.id} [${p.tipo}] «${p.lugar.nombre}» (${p.lugar.origen}/${p.lugar.via}): ${p.lugar.dudoso} · ${p.texto.slice(0, 110)}`)
    }
  }
  return r
}

/** El reporte de verificar() en texto, para la terminal y la evidencia. */
export function reporteTexto(v) {
  const pct = (n, d) => d ? `${(100 * n / d).toFixed(1)} %` : '—'
  const total = (v.porTipo.evento ?? 0) + (v.porTipo.hecho ?? 0)
  const l = []
  l.push(`Partidas: ${v.partidas} · turnos: ${v.turnos} · pasos: ${v.pasos} (${Object.entries(v.porTipo).map(([k, n]) => `${k} ${n}`).join(', ')})`)
  l.push(`Eventos y hechos con coordenada: ${v.conLugar} de ${total} (${pct(v.conLugar, total)})`)
  l.push(`  por origen de la coordenada: ${Object.entries(v.porOrigen).map(([k, n]) => `${k} ${n} (${pct(n, v.conLugar)})`).join(' · ')}`)
  l.push(`  por quién eligió el nombre:   ${Object.entries(v.porVia).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  l.push(`  por capa:                     ${Object.entries(v.porCapa).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  l.push(`Dados incoherentes con p: ${v.incoherentes.length}`)
  for (const x of v.incoherentes) l.push(`  ✗ ${x}`)
  l.push(`Sin lugar: ${v.sinLugar.length}`)
  for (const x of v.sinLugar) l.push(`  ✗ ${x}`)
  l.push(`El dado le pasó por encima a un jugador: ${v.encima.length}`)
  for (const x of v.encima) l.push(`  · ${x}`)
  l.push(`Dudosos: ${v.dudosos.length}`)
  for (const x of v.dudosos) l.push(`  ? ${x}`)
  return l.join('\n')
}
