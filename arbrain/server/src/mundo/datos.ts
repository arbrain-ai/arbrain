/**
 * Lectura de la carpeta versionada `arbrain/mundo/`: fichas, preguntas, prompts, configuración y resoluciones.
 * Cada versión se identifica por su carpeta (v1, v2…) MÁS su huella (sha256 de su contenido): si alguien edita una
 * versión sin subirla, la huella cambia y el arnés lo separa como otra condición (y lo avisa).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { RAIZ_MUNDO } from './rutas.js'
import type { Ficha, Pregunta, Resolucion } from './tipos.js'

export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')

/** Huella corta de un conjunto de archivos: ruta relativa + contenido, en orden. */
export function huellaDe(archivos: Record<string, string>): string {
  const h = createHash('sha256')
  for (const k of Object.keys(archivos).sort()) h.update(k).update('\0').update(archivos[k]).update('\0')
  return h.digest('hex').slice(0, 12)
}

/** Todos los archivos de texto bajo `dir` (recursivo), por ruta relativa. */
export function archivosDe(dir: string, filtro: (rel: string) => boolean = () => true): Record<string, string> {
  const out: Record<string, string> = {}
  const andar = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) andar(p)
      else { const rel = relative(dir, p).split(sep).join('/'); if (filtro(rel)) out[rel] = readFileSync(p, 'utf8') }
    }
  }
  andar(dir)
  return out
}

export interface Version { version: string; huella: string }
export const etiqueta = (v: Version) => `${v.version}@${v.huella}`

// ── Configuración ──
/**
 * La casa (`arbrain/mundo/config.json`): lo que no es diseño de un motor. El diseño de cada motor vive en
 * `motores/<v>.json` y se versiona como los prompts (carpeta + huella).
 */
export interface ConfigCasa {
  /** Fecha del estado del mundo de las fichas (inicio de toda partida). */
  inicio: string
  preguntas: string
  /** Motor que usan `correr` y `evaluar` si no se pide otro (`--motor`). */
  motor: string
  /**
   * Lección 3 de la fase 1: el modelo de cada actor se configura en UN lugar. Clave = id de un actor (israel…) o un
   * rol (`jugador`, `arbitro`, `directo`); null o ausente = el `modeloDefault` de `cabina/harness/claude.ts`. Manda el
   * actor sobre el rol. Lo resuelve `modeloPara` (modelo.ts); el motor v1 lo ignora (un modelo para todos).
   */
  modelos: Record<string, string | null>
  /** Procesos `claude` a la vez (tope duro 3). */
  concurrencia: number
  /** Segundos por llamada antes de cortarla. */
  tiempoLlamada: number
  intentos: number
  /** Tope de llamadas al modelo (de la etapa) y el registro donde se cuentan, en `DIR_MUNDO/partidas/`. */
  presupuesto: { llamadas: number; registro: string }
}

/** Configuración del motor v1 (la forma de la etapa 1): la casa + `motores/v1.json`. */
export interface Config extends ConfigCasa {
  prompts: string
  fichas: string
  partida: { turnos: number; partidas: number; maxJugadores: number; esfuerzoJugador: string; esfuerzoArbitro: string; dados: number; semilla: string }
  directo: { muestras: number; esfuerzo: string }
  motorVersion: Version
}

/** Lo que de una ficha puede ver el árbitro (lección 1): quién es y con qué cuenta; nunca lo que quiere, sabe o calla. */
export const CAMPOS_PUBLICOS = ['actor', 'rol', 'rango', 'quienDecide', 'recursos'] as const
export const CAMPOS_PRIVADOS = ['quiereDice', 'quiereHace', 'limites', 'sabe', 'lineasRojas', 'lectura', 'interno', 'otras', 'fuentes'] as const

/** Configuración del motor v2: la casa + `motores/v2.json`. */
export interface ConfigV2 extends ConfigCasa {
  prompts: string
  fichas: string
  calendario: { fuente: string; turnos: { id: string; desde: string; hasta: string }[] }
  partida: { partidas: number; maxJugadores: number; acompanantes: boolean; esfuerzoJugador: string; esfuerzoArbitro: string; intentosArbitro: number; maxEventosMundo: number; dados: number; semilla: string }
  arbitro: { perfil: string[]; ve: string[] }
  /** Nombres con que se reconoce a cada actor en un texto (para que un evento «del mundo» no sea en verdad un acto suyo). */
  alias: Record<string, string[]>
  sedes: Record<string, { lugar: string; lon: number; lat: number }>
  motorVersion: Version
}
export const TOPE_CONCURRENCIA = 3

/** Ejes del marcador de pagos del motor v3 (suma no cero): cada efecto es un entero en [min, max] por eje. */
export const EJES_PAGO = ['seguridad', 'economia', 'respaldo_interno'] as const
export type EjePago = typeof EJES_PAGO[number]

/** Configuración del motor v3 (3 dic 2026): la casa + `motores/v3.json`. Partida de mundo completo, juego en dos niveles,
 *  pagos de suma no cero. */
export interface ConfigV3 extends ConfigCasa {
  prompts: string
  fichas: string
  calendario: { fuente: string; turnos: { id: string; desde: string; hasta: string }[] }
  partida: {
    partidas: number
    /** Partidas que juegan a la vez sobre el MISMO cupo de procesos (tope duro 3): así el cupo no queda vacío
     *  mientras un árbitro piensa. */
    enVuelo: number
    maxJugadores: number
    maxDecisiones: number
    esfuerzoJugador: string | null
    esfuerzoArbitro: string | null
    intentosJugador: number
    intentosArbitro: number
    maxEventosMundo: number
    maxHechos: number
    dados: number
    semilla: string
  }
  pagos: { ejes: string[]; min: number; max: number }
  directo: { muestras: number; esfuerzo: string | null }
  arbitro: { perfil: string[]; ve: string[] }
  alias: Record<string, string[]>
  sedes: Record<string, { lugar: string; lon: number; lat: number }>
  motorVersion: Version
}

export function cargarCasa(raiz = RAIZ_MUNDO): ConfigCasa {
  const c = JSON.parse(readFileSync(join(raiz, 'config.json'), 'utf8')) as ConfigCasa
  if ('modelo' in (c as unknown as Record<string, unknown>)) throw new Error('config.json no lleva «modelo»: el modelo sale de harness/claude.ts (CABINA_MODELO_CLAUDE) y, por actor o rol, de la tabla «modelos»')
  c.concurrencia = Math.max(1, Math.min(TOPE_CONCURRENCIA, Math.floor(c.concurrencia || 1)))
  c.modelos = c.modelos ?? {}
  c.motor = c.motor ?? 'v1'
  c.presupuesto = { llamadas: Number(c.presupuesto?.llamadas ?? 0), registro: c.presupuesto?.registro || 'costos.jsonl' }
  return c
}

/** El diseño de un motor y su huella (sin las claves «_comentario»: editar la nota no cambia el diseño). */
export function cargarMotor(version: string, raiz = RAIZ_MUNDO): { datos: Record<string, unknown>; version: Version } {
  const f = join(raiz, 'motores', `${version}.json`)
  if (!existsSync(f)) throw new Error(`No existe el motor «${version}» (${f}).`)
  const datos = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>
  if (datos.motor !== version) throw new Error(`motores/${version}.json dice motor «${String(datos.motor)}»`)
  const limpio = Object.fromEntries(Object.entries(datos).filter(([k]) => !k.startsWith('_')).sort(([a], [b]) => a.localeCompare(b)))
  return { datos, version: { version, huella: sha256(JSON.stringify(limpio)).slice(0, 12) } }
}

/** La configuración del motor v1 (casa + `motores/v1.json`), con la forma que usa `partida.ts`. */
export function cargarConfig(raiz = RAIZ_MUNDO): Config {
  const casa = cargarCasa(raiz)
  const m = cargarMotor('v1', raiz)
  const d = m.datos as unknown as Pick<Config, 'prompts' | 'fichas' | 'partida' | 'directo'>
  return { ...casa, prompts: d.prompts, fichas: d.fichas, partida: d.partida, directo: d.directo, motorVersion: m.version }
}

export function cargarConfigV2(raiz = RAIZ_MUNDO): ConfigV2 {
  const casa = cargarCasa(raiz)
  const m = cargarMotor('v2', raiz)
  const d = m.datos as unknown as Omit<ConfigV2, keyof ConfigCasa | 'motorVersion'>
  const fuera = d.arbitro.perfil.filter(c => !(CAMPOS_PUBLICOS as readonly string[]).includes(c))
  if (fuera.length) throw new Error(`motores/v2.json → arbitro.perfil pide ${fuera.join(', ')}: el árbitro no ve las fichas completas (lección 1 de la fase 1); solo ${CAMPOS_PUBLICOS.join(', ')}`)
  const t = d.calendario.turnos
  for (let i = 0; i < t.length; i++) if (t[i].desde > t[i].hasta || (i && t[i - 1].hasta >= t[i].desde)) throw new Error(`motores/v2.json → calendario: el turno ${t[i].id} no es contiguo y creciente`)
  return { ...casa, ...d, motorVersion: m.version }
}

export function cargarConfigV3(raiz = RAIZ_MUNDO): ConfigV3 {
  const casa = cargarCasa(raiz)
  const m = cargarMotor('v3', raiz)
  const d = m.datos as unknown as Omit<ConfigV3, keyof ConfigCasa | 'motorVersion'>
  const fuera = d.arbitro.perfil.filter(c => !(CAMPOS_PUBLICOS as readonly string[]).includes(c))
  if (fuera.length) throw new Error(`motores/v3.json → arbitro.perfil pide ${fuera.join(', ')}: el árbitro no ve las fichas completas (lección 1 de la fase 1); solo ${CAMPOS_PUBLICOS.join(', ')}`)
  const t = d.calendario.turnos
  for (let i = 0; i < t.length; i++) if (t[i].desde > t[i].hasta || (i && t[i - 1].hasta >= t[i].desde)) throw new Error(`motores/v3.json → calendario: el turno ${t[i].id} no es contiguo y creciente`)
  if (JSON.stringify(d.pagos.ejes) !== JSON.stringify(EJES_PAGO)) throw new Error(`motores/v3.json → pagos.ejes debe ser ${EJES_PAGO.join(', ')}`)
  // el inicio de toda partida v3 es el de su calendario (3 dic 2026), no el de la casa
  return { ...casa, ...d, inicio: t[0].desde, partida: { ...d.partida, enVuelo: Math.max(1, Math.floor(d.partida.enVuelo || 1)) }, motorVersion: m.version }
}

// ── Fichas ──
export interface Fichas extends Version { fichas: Record<string, Ficha>; mundo: { archivo: string; texto: string }[]; indice: IndiceFichas }
export interface IndiceFichas {
  version: string
  importado: string
  origen: { dir: string; commit: string | null; sinCommit: string[]; archivos: Record<string, string> }
  jugadores: string[]
  mundo: string[]
  avisos: string[]
  huella: string
}

export function cargarFichas(version: string, raiz = RAIZ_MUNDO): Fichas {
  const dir = join(raiz, 'fichas', version)
  if (!existsSync(join(dir, 'indice.json'))) throw new Error(`No existe la versión de fichas «${version}» (${dir}). Impórtala: tsx src/mundo/cli.ts importar --version ${version}`)
  const indice = JSON.parse(readFileSync(join(dir, 'indice.json'), 'utf8')) as IndiceFichas
  const datos = archivosDe(dir, r => r !== 'indice.json')
  const fichas: Record<string, Ficha> = {}
  for (const [rel, t] of Object.entries(datos)) if (rel.startsWith('jugadores/') && rel.endsWith('.json')) { const f = JSON.parse(t) as Ficha; fichas[f.id] = f }
  const mundo = Object.entries(datos).filter(([r]) => r.startsWith('mundo/')).map(([archivo, texto]) => ({ archivo, texto }))
  return { version, huella: huellaDe(datos), fichas, mundo, indice }
}

// ── Preguntas ──
export interface Preguntas extends Version { preguntas: Pregunta[]; origen: Record<string, unknown> }
export function cargarPreguntas(version: string, raiz = RAIZ_MUNDO): Preguntas {
  const f = join(raiz, 'preguntas', `${version}.json`)
  if (!existsSync(f)) throw new Error(`No existe el conjunto de preguntas «${version}» (${f}).`)
  const t = readFileSync(f, 'utf8')
  const d = JSON.parse(t) as { preguntas: Pregunta[]; origen: Record<string, unknown> }
  return { version, huella: sha256(t).slice(0, 12), preguntas: d.preguntas, origen: d.origen }
}

/** Resoluciones reales (la verdad que califica): `arbrain/mundo/preguntas/resoluciones.json`. */
export function cargarResoluciones(raiz = RAIZ_MUNDO): Record<string, Resolucion> {
  const f = join(raiz, 'preguntas', 'resoluciones.json')
  if (!existsSync(f)) return {}
  const d = JSON.parse(readFileSync(f, 'utf8')) as { resoluciones?: Record<string, Resolucion> }
  return d.resoluciones ?? {}
}

// ── Prompts ──
export interface Prompts extends Version { plantillas: Record<string, string> }
/** Plantillas que el corredor necesita en toda versión de prompts. */
export const PLANTILLAS = ['jugador-sistema', 'jugador-diplomacia', 'jugador-acciones', 'arbitro-sistema', 'arbitro-turno', 'directo-sistema', 'directo-pregunta'] as const
export type Plantilla = typeof PLANTILLAS[number]
/** El motor v2 parte al árbitro en dos llamadas (adjudicar sin ver dados; narrar lo que ya decidieron los dados). El
 *  directo no cambia en v2: su control es la condición directo del motor v1. */
export const PLANTILLAS_V2 = ['jugador-sistema', 'jugador-diplomacia', 'jugador-acciones', 'arbitro-sistema', 'arbitro-adjudicar', 'arbitro-cronica'] as const
/** El motor v3 (mundo completo, dos niveles, pagos) trae además su directo (el control con la tabla de modelos). */
export const PLANTILLAS_V3 = [...PLANTILLAS_V2, 'directo-sistema', 'directo-pregunta'] as const

export function cargarPrompts(version: string, raiz = RAIZ_MUNDO, requeridas: readonly string[] = PLANTILLAS): Prompts {
  const dir = join(raiz, 'prompts', version)
  if (!existsSync(dir)) throw new Error(`No existe la versión de prompts «${version}» (${dir}).`)
  const archivos = archivosDe(dir, r => r.endsWith('.md') && !r.startsWith('LEEME'))
  const plantillas: Record<string, string> = {}
  for (const [rel, t] of Object.entries(archivos)) plantillas[rel.replace(/\.md$/, '')] = t
  for (const p of requeridas) if (!plantillas[p]) throw new Error(`prompts/${version}: falta ${p}.md`)
  return { version, huella: huellaDe(archivos), plantillas }
}

/**
 * Rellena `{{nombre}}`. Un hueco sin valor falla. Un valor que la plantilla no usa se anota en `avisos` (queda en el
 * registro de la corrida): una versión nueva puede dejar de mostrar un dato a propósito, pero nunca en silencio.
 */
export function rellenar(plantilla: string, valores: Record<string, string>, nombre = 'plantilla', avisos?: string[]): string {
  const usados = new Set<string>()
  const out = plantilla.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, k: string) => {
    if (!(k in valores)) throw new Error(`${nombre}: el hueco {{${k}}} no tiene valor`)
    usados.add(k)
    return valores[k]
  })
  const sobran = Object.keys(valores).filter(k => !usados.has(k))
  if (sobran.length && avisos) { const a = `${nombre}: la plantilla no usa ${sobran.map(k => `{{${k}}}`).join(', ')}`; if (!avisos.includes(a)) avisos.push(a) }
  return out
}
