import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Celda, Concepto, Matriz, Proveedor, Soporte } from '../cabina/harness/capacidades.js'

/**
 * Capa común de comandos (F4, 15 dic 2026). UN catálogo conceptual (compactar, ver contexto, modelo, esfuerzo, objetivo,
 * detener, bifurcar, revisar, rebobinar) que cada arnés traduce por dentro. Daniel escribe `/compact` igual con Claude,
 * GPT o Antigravity; si en uno no aplica, el chat lo explica en vez de mandarle el texto al modelo.
 *
 * La traducción sale de la matriz DETECTADA (`cabina/harness/capacidades.ts`): la viva en `store/capacidades-arneses.json`
 * si alguien corrió la detección, o la foto comprometida del 15 dic. Una foto de otra versión no se presume vigente.
 * La conversación original siempre se conserva: ningún comando de aquí borra historia (Claude y Codex guardan la suya
 * tras compactar y el journal de Arbrain guarda todos los turnos).
 */

export type ProveedorChat = Extract<Proveedor, 'claude' | 'codex' | 'antigravity' | 'abliterated'>

export interface ComandoUniversal {
  concepto: Concepto
  nombre: string
  aliases: string[]
  descripcion: string
  argumentHint?: string
}

/** Orden fijo de la paleta. /model, /effort y /goal ya tienen su manejo local; aquí solo se anotan. */
export const UNIVERSALES: ComandoUniversal[] = [
  { concepto: 'compact', nombre: '/compact', aliases: ['compactar'], descripcion: 'Comprime el contexto de la conversación (en cualquier motor)', argumentHint: '<instrucciones opcionales de resumen>' },
  { concepto: 'context', nombre: '/context', aliases: ['contexto'], descripcion: 'Cuánto contexto se está usando y cuándo se midió' },
  { concepto: 'model', nombre: '/model', aliases: [], descripcion: 'Cambiar el modelo de esta conversación' },
  { concepto: 'effort', nombre: '/effort', aliases: [], descripcion: 'Nivel de esfuerzo de razonamiento' },
  { concepto: 'goal', nombre: '/goal', aliases: [], descripcion: 'Objetivo persistente' },
  { concepto: 'detener', nombre: '/stop', aliases: ['detener'], descripcion: 'Detener el turno en curso' },
  { concepto: 'bifurcar', nombre: '/fork', aliases: ['bifurcar'], descripcion: 'Bifurcar la conversación en una rama nueva' },
  { concepto: 'revisar', nombre: '/review', aliases: ['revisar'], descripcion: 'Revisar los cambios de código' },
  { concepto: 'rebobinar', nombre: '/rewind', aliases: ['rebobinar'], descripcion: 'Volver a un punto anterior de la conversación' },
]

const PROPIOS = new Set(['model', 'effort', 'goal'])

export function proveedorDeCuenta(account: string | null | undefined, esCodex: (a: string) => boolean): ProveedorChat {
  const a = account || 'default'
  if (a === 'antigravity') return 'antigravity'
  if (a === 'abliterated') return 'abliterated'
  return esCodex(a) ? 'codex' : 'claude'
}

const MUESTRA = 'cabina/harness/muestras/matriz-capacidades-2026-12-15.json'
/**
 * La foto de la matriz. `tsc` solo compila .ts: en `dist/` el JSON no existe salvo que `build` lo copie
 * (scripts/copiar-recursos.mjs). Si falta, se cae al mismo archivo del código fuente antes de rendirse: sin él,
 * `resolverComando` no corre y `/compact` le llega al modelo como texto plano (15 dic 2026, lo vio Daniel en Codex).
 */
function rutaFoto(): string {
  const enDist = fileURLToPath(new URL(`../${MUESTRA}`, import.meta.url))
  if (existsSync(enDist)) return enDist
  return fileURLToPath(new URL(`../../src/${MUESTRA}`, import.meta.url))
}
const FOTO = rutaFoto()
let cache: { ruta: string; matriz: Matriz } | null = null
/** La matriz viva si existe; si no, la foto del 15 dic. `rutaViva` permite probar sin tocar el store real. */
export function matrizVigente(rutaViva?: string): Matriz {
  const ruta = rutaViva && existsSync(rutaViva) ? rutaViva : FOTO
  if (cache?.ruta === ruta) return cache.matriz
  cache = { ruta, matriz: JSON.parse(readFileSync(ruta, 'utf8')) as Matriz }
  return cache.matriz
}
export function rutaMatrizViva(storeDir: string): string { return join(storeDir, 'capacidades-arneses.json') }

export interface Disponibilidad { soporte: Soporte; conectado: boolean; nota: string }

const NOMBRE: Record<ProveedorChat, string> = { claude: 'Claude', codex: 'Codex (GPT)', antigravity: 'Antigravity', abliterated: 'el modo sin filtro' }

/** Lo que hace Arbrain en el chat con cada concepto y proveedor. `pasar` = el comando llega tal cual al motor. */
export type Accion = 'pasar' | 'compactar-codex' | 'contexto-journal' | 'explicar' | 'propio' | 'continuar'

export interface Resolucion { concepto: Concepto | 'continuar'; proveedor: ProveedorChat; accion: Accion; celda: Celda | null; texto: string; argumentos: string }

/** Dónde vive hoy cada acción de interfaz (no se manda al modelo). */
const EN_LA_INTERFAZ: Partial<Record<Concepto, string>> = {
  detener: 'Detener es el botón de parar junto a la caja de escribir: corta el turno en curso sin borrar nada. Como mensaje esperaría detrás del turno que quieres parar.',
  bifurcar: 'Bifurcar está en el menú ⋯ de la conversación → Bifurcar: abre una rama con toda la historia y la original no se toca.',
  rebobinar: 'Rebobinar es editar un mensaje tuyo: la conversación sigue desde ahí en una rama y la original se conserva.',
}

function celdaDe(m: Matriz, p: ProveedorChat, k: Concepto): Celda | null {
  return m.filas.find(f => f.proveedor === p)?.celdas[k] ?? null
}

export function disponibilidad(p: ProveedorChat, k: Concepto, m: Matriz = matrizVigente()): Disponibilidad {
  const celda = celdaDe(m, p, k)
  if (!celda) return { soporte: 'desconocido', conectado: false, nota: `Sin medición para ${NOMBRE[p]}.` }
  const via = celda.via && celda.via !== '—' ? ` (${celda.via})` : ''
  const nota = celda.soporte === 'nativo' ? `Nativo en ${NOMBRE[p]}${via}.`
    : celda.soporte === 'parcial' ? `Equivalente parcial en ${NOMBRE[p]}${via}.`
      : celda.soporte === 'no-soportado' ? `${NOMBRE[p]} no lo tiene (${celda.evidencia}).`
        : `No se pudo medir en ${NOMBRE[p]}: ${celda.evidencia}.`
  return { soporte: celda.soporte, conectado: celda.conectado, nota }
}

/** «/compact algo» → su comando universal (por nombre o alias). null si no es uno de los nueve. */
export function comandoUniversal(texto: string): { comando: ComandoUniversal; argumentos: string } | null {
  const t = texto.trim()
  const m = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/.exec(t)
  if (!m) return null
  const palabra = m[1].toLowerCase()
  const comando = UNIVERSALES.find(c => c.nombre.slice(1) === palabra || c.aliases.includes(palabra))
  return comando ? { comando, argumentos: (m[2] ?? '').trim() } : null
}

/** Qué hace el chat con este mensaje. null = no es un comando universal (sigue su camino de siempre). */
export function resolverComando(texto: string, p: ProveedorChat, m: Matriz = matrizVigente()): Resolucion | null {
  // /continuar (F4): compactación de Arbrain, explícita. Sesión nueva del mismo motor sembrada con citas verificables.
  const cont = /^\/(continuar|continue)(?:\s+([\s\S]*))?$/i.exec(texto.trim())
  if (cont) return { concepto: 'continuar', proveedor: p, accion: 'continuar', celda: null, texto: '', argumentos: (cont[2] ?? '').trim() }
  const u = comandoUniversal(texto)
  if (!u) return null
  const k = u.comando.concepto
  const celda = celdaDe(m, p, k)
  const base = { concepto: k, proveedor: p, celda, argumentos: u.argumentos }
  if (PROPIOS.has(k)) return { ...base, accion: 'propio', texto: '' }
  if (EN_LA_INTERFAZ[k]) return { ...base, accion: 'explicar', texto: `${EN_LA_INTERFAZ[k]} ${disponibilidad(p, k, m).nota}` }
  if (k === 'compact') {
    if (p === 'codex') {
      if (celda?.soporte !== 'nativo') return { ...base, accion: 'explicar', texto: `No compacto: ${disponibilidad(p, k, m).nota} Con /continuar abro una sesión nueva sembrada con un resumen verificable.` }
      if (u.argumentos) return { ...base, accion: 'compactar-codex', texto: 'Codex compacta con su propio resumen: las instrucciones extra no se le pueden pasar (thread/compact/start solo recibe el hilo).' }
      return { ...base, accion: 'compactar-codex', texto: '' }
    }
    if (celda?.soporte === 'nativo' || celda?.soporte === 'parcial') return { ...base, accion: 'pasar', texto: '' }
    return { ...base, accion: 'explicar', texto: `${disponibilidad(p, k, m).nota} Con /continuar abro una sesión nueva del mismo motor sembrada con un resumen verificable; la original se conserva.` }
  }
  if (k === 'context') {
    if (p === 'claude' || p === 'abliterated') return { ...base, accion: 'pasar', texto: '' }
    return { ...base, accion: 'contexto-journal', texto: '' }
  }
  if (k === 'revisar') {
    if (p === 'claude' || p === 'abliterated') return { ...base, accion: 'explicar', texto: 'En Claude revisar es la skill /code-review (o /security-review): escríbela así y corre en esta conversación.' }
    return { ...base, accion: 'explicar', texto: `${disponibilidad(p, k, m).nota} Arbrain todavía no lo conecta en el chat; pídele la revisión con palabras y la hace el mismo modelo.` }
  }
  return null
}

/** Texto de `/context` cuando el motor no lo contesta solo: la última medición REAL del journal y su vigencia. */
export function textoContexto(m: { usados: number; ventana: number | null; en: number } | null, ahora = Date.now(), compactacion?: { veredicto: string } | null): string {
  if (!m) return 'Sin medir: esta conversación todavía no tiene un turno con uso de tokens reportado por el motor.'
  const miles = (n: number) => n.toLocaleString('es-MX')
  const pct = m.ventana ? ` (${Math.round(m.usados / m.ventana * 1000) / 10} % de ${miles(m.ventana)})` : ''
  const min = Math.max(0, Math.round((ahora - m.en) / 60_000))
  const cuando = min < 1 ? 'hace menos de un minuto' : min < 120 ? `hace ${min} min` : `hace ${Math.round(min / 60)} h`
  const extra = compactacion?.veredicto === 'terminada-pendiente' ? ' Hubo una compactación después: la caída real se mide con el próximo mensaje.' : ''
  return `Contexto: ${miles(m.usados)} tokens${pct}, medido en el último turno, ${cuando}.${extra}`
}
