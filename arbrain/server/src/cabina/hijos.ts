/**
 * Los hijos de un subagente (2 dic 2026, Daniel: «un punto amarillo y el numero de subagentes trabajando para el
 * subagente… como lo hacemos en el header al lado de levy»). Brief: docs/builds/2026-12-02-taller-subagentes-anidados.
 *
 * Un orquestador sin pantalla lanza sus propios agentes con la herramienta `Agent` (antes `Task`). Su bitácora
 * (`~/.config/arbrain/subagentes/<id>.jsonl`, stream-json de Claude Code) ya trae todo lo que hace falta:
 *
 *  - `assistant` con un bloque `tool_use` llamado Agent/Task = nace un hijo (descripción, tipo, `run_in_background`).
 *  - Eventos con `parent_tool_use_id` = lo que hace ese hijo por dentro: su último `tool_use` es su actividad.
 *  - `system/task_started` (`is_backgrounded`), `system/task_progress` (`usage.duration_ms`) y `tool_progress`
 *    (`elapsed_time_seconds`, latido de 30 s de los de primer plano) = cuánto lleva.
 *  - Termina con su `tool_result`, salvo los de segundo plano: ese resultado solo dice «Async agent launched» y el fin
 *    llega como `system/task_notification` (completed, failed o stopped).
 *  - Si el proceso del orquestador sale (`{"arbrain":"salida"}`), los hijos que seguían abiertos se fueron con él.
 *
 * Reductor puro sobre líneas ya parseadas (pruebas con líneas reales anonimizadas en `hijos.test.ts`). Otros CLI no
 * emiten este formato: su bitácora queda sin `hijos` y el Taller no pinta nada.
 */
import { num, obj, str } from './harness/tipos.js'
import { pasoEnHumano } from './tablero.js'

export type EstadoHijo = 'trabajando' | 'terminado' | 'falló' | 'detenido'
export interface Hijo {
  /** Solo el modelo confirmado en un mensaje del propio hijo. */
  modelo?: string
  id: string
  /** El hijo que lo lanzó (nieto del orquestador); null si lo lanzó el orquestador. */
  padre: string | null
  descripcion: string
  tipo: string | null
  /** Lanzado en segundo plano: su `tool_result` no lo cierra. */
  fondo: boolean
  estado: EstadoHijo
  /** Lo último que hizo por dentro, en español («Leyendo spec.md»). */
  actividad: string | null
  /** ms epoch estimado de su arranque: la primera vez que se vio, corregido con lo que el CLI reporta que lleva. */
  desde: number
  /** Segundos que lleva (o que duró, si ya terminó), según el CLI. */
  seg: number
}
/** Por id de `tool_use`. Los ids son `toolu_…` (no numéricos): el objeto guarda el orden de llegada. */
export type Hijos = Record<string, Hijo>

/** Lo que viaja al Taller: solo con hijos trabajando. */
export interface HijoVista { id: string; modelo?: string; descripcion: string; tipo: string | null; fondo: boolean; actividad: string | null; desde: number; propios: number }
export interface ResumenHijos { trabajando: number; terminados: number; fallaron: number; lista: HijoVista[] }

const AGENTE = new Set(['Agent', 'Task'])
const MAX_LISTA = 20

/** El detalle que importa de una herramienta (mismo criterio que el adaptador de Claude). */
function detalleDe(input: Record<string, unknown>): string | undefined {
  return str(input.command) ?? str(input.file_path) ?? str(input.notebook_path) ?? str(input.path) ?? str(input.pattern) ?? str(input.url) ?? str(input.query)
}

const descripcionDe = (input: Record<string, unknown>) =>
  (str(input.description) || (str(input.prompt) ?? '').split('\n')[0] || 'Agente').trim().slice(0, 160)

function anotarSeg(h: Hijo, seg: number, ahora: number) {
  if (!(seg > 0)) return
  h.seg = Math.max(h.seg, seg)
  h.desde = Math.min(h.desde, ahora - seg * 1000)
}

/** Aplica un evento (ya parseado) de la bitácora. Devuelve el mapa (nuevo si no había y nació un hijo). */
export function aplicarHijos(hijos: Hijos | undefined, d: Record<string, unknown>, ahora: number): Hijos | undefined {
  const padre = str(d.parent_tool_use_id) || null
  if (d.type === 'assistant') {
    const emisor = padre ? hijos?.[padre] : undefined
    const modelo = str(obj(d.message).model)?.trim()
    if (emisor?.estado === 'trabajando' && modelo && modelo !== '<synthetic>') emisor.modelo = modelo
    const bloques = Array.isArray(obj(d.message).content) ? (obj(d.message).content as unknown[]).map(obj) : []
    for (const b of bloques) {
      if (b.type !== 'tool_use') continue
      const nombre = str(b.name) ?? '', id = str(b.id), input = obj(b.input)
      if (AGENTE.has(nombre) && id && !hijos?.[id]) {
        hijos ??= {}
        hijos[id] = { id, padre: padre && hijos[padre] ? padre : null, descripcion: descripcionDe(input), tipo: str(input.subagent_type) ?? null, fondo: input.run_in_background === true, estado: 'trabajando', actividad: null, desde: ahora, seg: 0 }
      }
      // lo que hace el hijo por dentro
      const h = padre ? hijos?.[padre] : undefined
      if (h && h.estado === 'trabajando') h.actividad = pasoEnHumano(nombre || 'herramienta', detalleDe(input))
    }
    return hijos
  }
  if (!hijos) return hijos
  if (d.type === 'user') {
    const c = obj(d.message).content
    if (!Array.isArray(c)) return hijos
    const res = obj(d.tool_use_result)
    for (const b of c.map(obj)) {
      if (b.type !== 'tool_result') continue
      const h = hijos[str(b.tool_use_id) ?? '']
      if (!h || h.estado !== 'trabajando') continue
      const lanzado = res.isAsync === true || res.status === 'async_launched'
      if (lanzado) { h.fondo = true; continue }
      if (b.is_error === true) { h.estado = 'falló'; continue }
      // un hijo de fondo solo lo cierra su notificación
      if (h.fondo) continue
      h.estado = 'terminado'
      anotarSeg(h, num(res.totalDurationMs) / 1000, ahora)
    }
    return hijos
  }
  if (d.type === 'tool_progress') {
    const h = padre ? hijos[padre] : undefined
    if (h && h.estado === 'trabajando') anotarSeg(h, num(d.elapsed_time_seconds), ahora)
    return hijos
  }
  if (d.type === 'system') {
    const h = hijos[str(d.tool_use_id) ?? '']
    if (!h) return hijos
    if (d.subtype === 'task_started') { if (d.is_backgrounded === true) h.fondo = true; if (!h.tipo) h.tipo = str(d.subagent_type) ?? null }
    else if (d.subtype === 'task_progress') { if (h.estado === 'trabajando') anotarSeg(h, num(obj(d.usage).duration_ms) / 1000, ahora) }
    else if (d.subtype === 'task_notification' && h.estado === 'trabajando') {
      const st = str(d.status)
      h.estado = st === 'completed' ? 'terminado' : st === 'failed' ? 'falló' : 'detenido'
      anotarSeg(h, num(obj(d.usage).duration_ms) / 1000, ahora)
    }
  }
  return hijos
}

/** El proceso del orquestador salió: lo que seguía abierto se fue con él. */
export function cerrarHijos(hijos: Hijos | undefined): void {
  for (const h of Object.values(hijos ?? {})) if (h.estado === 'trabajando') h.estado = 'detenido'
}

/**
 * Lo que ve el Taller: los hijos directos que trabajan (con cuántos propios trabajan debajo de cada uno) y cuántos
 * del turno ya terminaron. Sin proceso vivo o sin hijos trabajando: nada (la píldora no aparece).
 */
export function resumenHijos(hijos: Hijos | undefined, corriendo: boolean): ResumenHijos | undefined {
  if (!hijos || !corriendo) return undefined
  const todos = Object.values(hijos)
  const directos = todos.filter(h => !h.padre)
  const vivos = directos.filter(h => h.estado === 'trabajando')
  if (!vivos.length) return undefined
  const propios = (id: string): number => todos.filter(h => h.padre === id && h.estado === 'trabajando').reduce((a, h) => a + 1 + propios(h.id), 0)
  return {
    trabajando: vivos.length,
    terminados: directos.filter(h => h.estado === 'terminado').length,
    fallaron: directos.filter(h => h.estado === 'falló' || h.estado === 'detenido').length,
    lista: vivos.slice(0, MAX_LISTA).map(h => ({ id: h.id, ...(h.modelo && { modelo: h.modelo }), descripcion: h.descripcion, tipo: h.tipo, fondo: h.fondo, actividad: h.actividad, desde: h.desde, propios: propios(h.id) })),
  }
}
