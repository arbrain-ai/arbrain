/**
 * Lector de la fase 1 del laboratorio (`~/Developer/labs/mapa-mundo-ia/2026-12-02-fase-1/`). Solo LEE.
 * El contrato de lectura (qué archivos, qué campos y qué pasa si cambian) vive en `arbrain/mundo/CONTRATO-FASE1.md`;
 * este archivo lo implementa y sus pruebas lo fijan. Si la fase 1 cambia de forma, falla aquí con el archivo y el
 * campo, nunca en silencio.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Ficha, Fuente, Pregunta, Rango, Resolucion, Vineta } from './tipos.js'

export class Fase1Invalida extends Error {}

/** minúsculas, sin acentos ni signos: para comparar encabezados. */
export const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Encabezado `## …` (normalizado, por prefijo) → campo de la ficha. El orden no importa; todos son obligatorios. */
export const SECCIONES: { prefijo: string; campo: keyof Pick<Ficha, 'quiereDice' | 'quiereHace' | 'recursos' | 'limites' | 'sabe' | 'lineasRojas' | 'lectura'>; todoLectura?: boolean }[] = [
  { prefijo: 'que quiere por lo que dice', campo: 'quiereDice' },
  { prefijo: 'que quiere por lo que hace', campo: 'quiereHace' },
  { prefijo: 'recursos', campo: 'recursos' },
  { prefijo: 'limites', campo: 'limites' },
  { prefijo: 'que sabe', campo: 'sabe' },
  { prefijo: 'lineas rojas', campo: 'lineasRojas' },
  { prefijo: 'lectura', campo: 'lectura', todoLectura: true },
]

/** Sección del segundo nivel (fichas v2) y sus 8 etiquetas obligatorias, en negrita al empezar cada viñeta. */
export const SECCION_INTERNO = 'politica interna'
export const ETIQUETAS_INTERNO = [
  'Quién puede tumbar al decisor', 'Calendario político', 'Coalición y apoyos', 'Economía', 'Opinión pública',
  'Dónde chocan el Estado y el gobierno', 'Costo interno de las jugadas típicas', 'Qué gana cooperando y qué le cuesta la guerra',
] as const

const refsDe = (t: string) => [...new Set([...t.matchAll(/\[(\d+)\]/g)].map(m => Number(m[1])))]
/** Es lectura si lo dice: «Lectura:» al empezar, «(lectura)» o «**lectura**» en el texto. */
const esLectura = (t: string) => /^\s*(\*\*)?lectura\b/i.test(t) || /\(lectura\)|\*\*lectura\*\*/i.test(t)
const vineta = (texto: string, todoLectura = false): Vineta => ({ texto: texto.trim(), refs: refsDe(texto), lectura: todoLectura || esLectura(texto) })

/** Viñetas de un bloque: cada «- » en columna 0 abre una; sangrías y sub-viñetas se pegan a la anterior; un párrafo suelto es su propia viñeta. */
export function vinetas(lineas: string[], todoLectura = false): Vineta[] {
  const out: string[] = []
  let abierta = false
  for (const l of lineas) {
    if (!l.trim()) { abierta = false; continue }
    if (/^- /.test(l)) { out.push(l.slice(2)); abierta = true; continue }
    if (/^\s+/.test(l) && abierta && out.length) { out[out.length - 1] += '\n' + l.replace(/^\s+/, '  '); continue }
    if (abierta && out.length) { out[out.length - 1] += ' ' + l.trim(); continue }
    out.push(l.trim()); abierta = true
  }
  return out.map(t => vineta(t, todoLectura))
}

export function fuentesDe(lineas: string[]): Fuente[] {
  const out: Fuente[] = []
  for (const l of lineas) {
    const m = l.match(/^\s*\[(\d+)\]\s*(.+)$/)
    if (!m) { if (l.trim() && out.length) out[out.length - 1].texto += ' ' + l.trim(); continue }
    const texto = m[2].trim()
    const url = texto.match(/https?:\/\/\S+/)?.[0].replace(/[.,;)]+$/, '') ?? null
    const partes = texto.split(/\s+—\s+/)
    const ultima = partes.length > 1 ? partes[partes.length - 1].replace(/\.$/, '').trim() : null
    out.push({ n: Number(m[1]), texto, url, fecha: ultima && !/^https?:/.test(ultima) ? ultima : null })
  }
  return out
}

const rangoDe = (rol: string): Rango => {
  const p = normal(rol).split(' ')[0]
  return p === 'emperador' ? 'emperador' : p === 'secundario' ? 'secundario' : p === 'periferico' ? 'periferico' : null
}

export interface LecturaFicha { ficha: Ficha; avisos: string[] }

/**
 * Una ficha `jugadores/<id>.md` (forma de `mundo/PLANTILLA-FICHA.md`) → datos. Lanza `Fase1Invalida` si falta algo
 * obligatorio. `exigirInterno` (fichas v2 en adelante): la sección `## Política interna (segundo nivel)` con sus 8
 * etiquetas es obligatoria; sin él, es opcional (las fichas v1 no la tienen).
 */
export function leerFichaMd(id: string, md: string, archivo = `jugadores/${id}.md`, exigirInterno = false): LecturaFicha {
  const avisos: string[] = []
  // La fase 1 anunció un bloque YAML al principio (FORMATO.md); el cuerpo que vieron los agentes es lo que sigue.
  const lineas = md.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')
  const titulo = lineas.find(l => /^# /.test(l))
  const mt = titulo?.match(/^#\s*Ficha:\s*(.+?)\s*(?:\(estado al ([^)]+)\))?\s*$/)
  if (!mt) throw new Fase1Invalida(`${archivo}: falta el título «# Ficha: <actor> (estado al <fecha>)»`)
  const primera = lineas.findIndex(l => /^## /.test(l))
  if (primera < 0) throw new Fase1Invalida(`${archivo}: no tiene secciones «## …»`)
  // Encabezado: campos en negrita «**Campo:** texto» que pueden seguir en viñetas y párrafos hasta el siguiente campo.
  const cab: Record<string, string[]> = {}
  let actual: string | null = null
  for (const l of lineas.slice(lineas.indexOf(titulo!) + 1, primera)) {
    const mc = l.match(/^\*\*([^*]+?):\*\*\s*(.*)$/)
    if (mc) { actual = normal(mc[1]); cab[actual] = mc[2] ? [mc[2]] : []; continue }
    if (actual) cab[actual].push(l)
  }
  const campoCab = (prefijo: string, nombre: string) => {
    const k = Object.keys(cab).find(x => x.startsWith(prefijo))
    const v = k ? cab[k].join('\n').trim() : ''
    if (!v) throw new Fase1Invalida(`${archivo}: falta «**${nombre}:**» en el encabezado`)
    return v
  }
  const rol = campoCab('rol', 'Rol en el tablero')
  const quienDecide = campoCab('quien decide', 'Quién decide de verdad')

  // Secciones
  const bloques: { titulo: string; lineas: string[] }[] = []
  for (const l of lineas.slice(primera)) {
    if (/^## /.test(l)) bloques.push({ titulo: l.slice(3).trim(), lineas: [] })
    else bloques[bloques.length - 1].lineas.push(l)
  }
  const ficha: Partial<Ficha> & { otras: Ficha['otras'] } = { id, actor: mt[1].trim(), estadoAl: mt[2]?.trim() ?? null, rol, rango: rangoDe(rol), quienDecide, otras: [] }
  let fuentes: Fuente[] | null = null
  for (const b of bloques) {
    const n = normal(b.titulo)
    if (n.startsWith('fuentes')) { fuentes = fuentesDe(b.lineas); continue }
    if (n.startsWith(SECCION_INTERNO)) {
      if (ficha.interno) throw new Fase1Invalida(`${archivo}: sección repetida «${b.titulo}»`)
      ficha.interno = vinetas(b.lineas)
      continue
    }
    const s = SECCIONES.find(x => n.startsWith(x.prefijo))
    if (!s) { ficha.otras.push({ titulo: b.titulo, vinetas: vinetas(b.lineas) }); avisos.push(`${archivo}: sección que el contrato no conoce, conservada en «otras»: «${b.titulo}»`); continue }
    if (ficha[s.campo]) throw new Fase1Invalida(`${archivo}: sección repetida «${b.titulo}»`)
    ficha[s.campo] = vinetas(b.lineas, s.todoLectura)
  }
  for (const s of SECCIONES) if (!ficha[s.campo]) throw new Fase1Invalida(`${archivo}: falta la sección «## …» que empieza por «${s.prefijo}»`)
  if (exigirInterno && !ficha.interno) throw new Fase1Invalida(`${archivo}: falta la sección «## Política interna (segundo nivel)» (obligatoria desde las fichas v2)`)
  if (ficha.interno) {
    const etiquetas = ficha.interno.map(v => v.texto.match(/^\*\*([^*]+?):?\*\*/)?.[1]).map(x => x ? normal(x) : '')
    const faltan = ETIQUETAS_INTERNO.filter(e => !etiquetas.includes(normal(e)))
    if (faltan.length) throw new Fase1Invalida(`${archivo}: «## Política interna (segundo nivel)» sin ${faltan.map(e => `«**${e}:**»`).join(', ')} (cada viñeta empieza con su etiqueta en negrita)`)
  }
  if (!fuentes?.length) throw new Fase1Invalida(`${archivo}: falta la sección «## Fuentes» o está vacía`)
  ficha.fuentes = fuentes
  // Cada [n] citado debe existir en Fuentes: si no, se avisa (no se inventa la fuente).
  const nums = new Set(fuentes.map(f => f.n))
  const todas = [...SECCIONES.flatMap(s => ficha[s.campo] as Vineta[]), ...(ficha.interno ?? []), ...ficha.otras.flatMap(o => o.vinetas)]
  const citadas = new Set([...todas.flatMap(v => v.refs), ...refsDe(rol), ...refsDe(quienDecide)])
  for (const r of [...citadas].sort((a, b) => a - b)) if (!nums.has(r)) avisos.push(`${archivo}: cita [${r}] sin fuente en «## Fuentes»`)
  return { ficha: ficha as Ficha, avisos }
}

/** Campos de `motor/preguntas.json` que se leen (los demás se ignoran). Si falta uno obligatorio, falla. */
export const CAMPOS_PREGUNTA = ['id', 'pregunta_es', 'pregunta_original', 'fecha_resolucion', 'actores', 'teatro', 'criterio_original', 'url', 'mercado_creado', 'precio_mercado'] as const

export function leerPreguntasJson(texto: string, capturado: string | null = null, archivo = 'motor/preguntas.json'): Pregunta[] {
  let crudo: unknown
  try { crudo = JSON.parse(texto) } catch (e) { throw new Fase1Invalida(`${archivo}: no es JSON (${(e as Error).message})`) }
  if (!Array.isArray(crudo)) throw new Fase1Invalida(`${archivo}: se esperaba una lista de preguntas`)
  return crudo.map((q: Record<string, unknown>, i) => {
    for (const c of CAMPOS_PREGUNTA) if (q[c] === undefined || q[c] === null || q[c] === '') throw new Fase1Invalida(`${archivo}: la pregunta ${String(q.id ?? `#${i + 1}`)} no trae «${c}»`)
    const precio = Number(q.precio_mercado)
    if (!(precio >= 0 && precio <= 1)) throw new Fase1Invalida(`${archivo}: ${String(q.id)} tiene precio_mercado fuera de [0,1]`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(q.fecha_resolucion))) throw new Fase1Invalida(`${archivo}: ${String(q.id)} tiene fecha_resolucion sin forma AAAA-MM-DD`)
    if (!Array.isArray(q.actores) || !q.actores.length) throw new Fase1Invalida(`${archivo}: ${String(q.id)} no trae actores`)
    const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
    return {
      id: String(q.id), preguntaEs: String(q.pregunta_es), preguntaOriginal: String(q.pregunta_original),
      fechaResolucion: String(q.fecha_resolucion), actores: (q.actores as unknown[]).map(String), teatro: String(q.teatro),
      criterio: String(q.criterio_original), url: String(q.url), mercadoCreado: String(q.mercado_creado),
      mercado: { precio, bid: n(q.best_bid), ask: n(q.best_ask), liquidezBaja: q.liquidez_baja === true, capturado },
    }
  })
}

// ── Lo que la fase 1 produce como condiciones (se leen si existen) ──

export interface PrediccionFase1 { fuente: string; p: Record<string, number>; detalle?: Record<string, string> }

/** `directo/agregado.json` → condición «fase1-directo»: `{ "P01": { "p_promedio": 0.8, "muestras": [...] } }`. */
export function leerDirectoFase1(texto: string): PrediccionFase1 {
  const d = JSON.parse(texto) as Record<string, { p_promedio?: unknown; muestras?: unknown[] }>
  const p: Record<string, number> = {}, detalle: Record<string, string> = {}
  for (const [id, v] of Object.entries(d)) {
    const x = Number(v?.p_promedio)
    if (Number.isFinite(x)) { p[id] = x; if (Array.isArray(v.muestras)) detalle[id] = `${v.muestras.length} muestras` }
  }
  return { fuente: 'directo/agregado.json', p, detalle }
}

/** Fin de cada turno de las partidas de la fase 1 (`motor/partida.py`, TURNOS). Si cambian, se actualiza aquí y en el contrato. */
export const TURNOS_FASE1: Record<string, string> = { t1: '2026-12-31', t2: '2027-03-31', t3: '2027-06-30' }

/** Agregación prerregistrada de la fase 1 (DISENO.md) y de este corredor: k SÍ en n → (k + 0.5) / (n + 1). */
export const jeffreys = (k: number, n: number) => (k + 0.5) / (n + 1)

/**
 * Partidas de la fase 1 → condición «fase1-simulacion», con la regla de su `motor/agregar.py`: solo cuenta una partida
 * que completó sus turnos (t1–t3), y la pregunta es SÍ en ella si algún árbitro la marcó `si: true`. Si existe
 * `partidas/resultados.json` (lo escribe `agregar.py`), se lee ese; si no, los `arbitro.json` de las partidas completas.
 */
export function leerPartidasFase1(dir: string, preguntas: Pick<Pregunta, 'id' | 'fechaResolucion'>[]): PrediccionFase1 | null {
  const raiz = join(dir, 'partidas')
  if (!existsSync(raiz)) return null
  const porPartida: Record<string, Record<string, { si?: unknown }>> = {}
  let fuente: string
  const fr = join(raiz, 'resultados.json')
  if (existsSync(fr)) {
    const d = JSON.parse(readFileSync(fr, 'utf8')) as { por_partida?: Record<string, Record<string, { si?: unknown }>> }
    Object.assign(porPartida, d.por_partida ?? {})
    fuente = 'partidas/resultados.json'
  } else {
    const carpetas = readdirSync(raiz).filter(x => /^partida-\d+$/.test(x)).sort()
    for (const g of carpetas) {
      const res: Record<string, { si?: unknown }> = {}
      let completa = true
      for (const t of Object.keys(TURNOS_FASE1)) {
        const f = join(raiz, g, t, 'arbitro.json')
        if (!existsSync(f)) { completa = false; break }
        try {
          const r = (JSON.parse(readFileSync(f, 'utf8')).respuesta?.resoluciones ?? {}) as Record<string, { si?: unknown }>
          for (const [id, v] of Object.entries(r)) if (v?.si === true || !res[id]) res[id] = v
        } catch { completa = false; break }    // a medio escribir: no cuenta
      }
      if (completa) porPartida[g] = res
    }
    fuente = `partidas/ (${Object.keys(porPartida).length} de ${carpetas.length} completas)`
  }
  const n = Object.keys(porPartida).length
  if (!n) return null
  const p: Record<string, number> = {}, detalle: Record<string, string> = {}
  for (const q of preguntas) {
    const k = Object.values(porPartida).filter(r => r[q.id]?.si === true).length
    p[q.id] = jeffreys(k, n); detalle[q.id] = `${k}/${n} partidas`
  }
  return { fuente, p, detalle }
}

/** CSV con comillas (campos con comas, comillas dobladas y saltos de línea dentro de comillas). */
export function csv(texto: string): string[][] {
  const filas: string[][] = []
  let fila: string[] = [], campo = '', dentro = false
  const t = texto.replace(/\r\n?/g, '\n')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (dentro) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++ } else dentro = false }
      else campo += c
    } else if (c === '"') dentro = true
    else if (c === ',') { fila.push(campo); campo = '' }
    else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = '' }
    else campo += c
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila) }
  return filas.filter(f => f.some(x => x.trim()))
}

/** `RESOLUCIONES.csv` de la fase 1: `id,resultado,fecha,fuente`; `resultado` 1, 0, vacío (pendiente) o `anulada`. */
export function leerResolucionesCsv(texto: string): Record<string, Resolucion> {
  const [cab, ...filas] = csv(texto)
  if (!cab) return {}
  const i = (k: string) => cab.map(normal).indexOf(k)
  const [iid, ires, ifec, ifue] = ['id', 'resultado', 'fecha', 'fuente'].map(i)
  if (iid < 0 || ires < 0) throw new Fase1Invalida('RESOLUCIONES.csv: faltan las columnas id y resultado')
  const out: Record<string, Resolucion> = {}
  for (const f of filas) {
    const r = (f[ires] ?? '').trim().toLowerCase()
    if (!r) continue
    const resultado = r === '1' ? 1 : r === '0' ? 0 : r === 'anulada' ? null : undefined
    if (resultado === undefined) throw new Fase1Invalida(`RESOLUCIONES.csv: ${f[iid]} tiene resultado «${f[ires]}» (vale 1, 0, vacío o anulada)`)
    out[f[iid].trim()] = { resultado, fecha: (f[ifec] ?? '').trim(), fuente: (f[ifue] ?? '').trim() }
  }
  return out
}

/**
 * `PREDICCIONES.csv` (sellado en git por la fase 1) → condiciones de la fase 1. Las columnas se reconocen por nombre
 * (pregunta / directo / simulación / mercado), no por posición. Manda sobre los archivos sueltos cuando existe.
 */
export function leerPrediccionesCsv(texto: string): { directo?: PrediccionFase1; simulacion?: PrediccionFase1; mercado?: PrediccionFase1 } {
  const filas = csv(texto).map(f => f.map(c => c.trim()))
  if (filas.length < 2) return {}
  const cab = filas[0].map(normal)
  // la clave es `id` (FORMATO.md de la fase 1); `pregunta` es el texto, solo si no hay `id`
  const iq = [cab.findIndex(c => c === 'id'), cab.findIndex(c => c.includes('pregunta') && !c.includes('original'))].find(i => i >= 0) ?? -1
  if (iq < 0) throw new Fase1Invalida('PREDICCIONES.csv: no encuentro la columna de la pregunta')
  // La primera columna cuyo nombre lo dice, que no sea de calificación (brier/log/resultado) y que traiga probabilidades.
  const esProb = (v: string) => v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100
  const col = (p: string) => cab.findIndex((c, i) => i !== iq && c.includes(p) && !/brier|log|resultado|resuelve|fecha/.test(c) && filas.slice(1).some(f => esProb(f[i] ?? '')))
  const idir = col('directo'), isim = col('simulacion'), imer = col('mercado')
  const tomar = (i: number, nombre: string): PrediccionFase1 | undefined => {
    if (i < 0) return undefined
    const p: Record<string, number> = {}
    for (const f of filas.slice(1)) { const x = Number(f[i]); if (f[iq] && Number.isFinite(x) && f[i] !== '') p[f[iq]] = x > 1 ? x / 100 : x }
    return Object.keys(p).length ? { fuente: `PREDICCIONES.csv (${nombre})`, p } : undefined
  }
  return { directo: tomar(idir, 'directo'), simulacion: tomar(isim, 'simulación'), mercado: tomar(imer, 'mercado') }
}
