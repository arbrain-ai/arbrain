/**
 * Versiones de un mensaje editado (22 dic 2026). Editar no borra: el mensaje nuevo guarda en `metadata.editTurnId`
 * el turnId del que sustituye, y aquí se decide qué rama se ve. Todo sale de identidades (turnId), nunca del texto.
 *
 * El hilo es un árbol: un turno normal cuelga del último turno vigente; una edición cuelga de donde colgaba el mensaje
 * que edita, y es su hermana. Se ve una versión por grupo, con lo que cuelga de ella.
 * Una edición que nunca entró al motor (rechazada, borrador, sin respuesta registrada) NO sustituye nada: el original
 * y su continuación siguen a la vista y el intento queda al final, con su texto y su error.
 */
import type { ChatMessage } from '../hooks/useChat'
import { ordenarPorTurno } from './orden-turnos'

export interface VersionesMensaje { ids: string[]; indice: number; raiz: string }
export interface ProyeccionVersiones {
  visibles: ChatMessage[]
  /** Por turnId de cada versión (solo grupos con dos o más versiones cargadas). `indice` es base cero. */
  versiones: Map<string, VersionesMensaje>
  /** Lo que se ve no incluye el último turno vigente: es una versión anterior. */
  historica: boolean
  /** Originales que una edición cita y no están cargados: hay que traer páginas anteriores. */
  faltantes: string[]
}

/** El vínculo listo para `metadata`, o nada si no identifica a otro turno. */
export function vinculoEdicion(editTurnId: unknown, turnId: string | null | undefined): { editTurnId?: string } {
  return typeof editTurnId === 'string' && editTurnId.trim() && editTurnId.length <= 200 && editTurnId !== turnId ? { editTurnId } : {}
}

/** ¿La edición entró al motor? Pide evidencia en la respuesta de ese turno; el texto de un error no cuenta como respuesta. */
export function edicionEnVigor(respuesta: ChatMessage | undefined): boolean {
  if (!respuesta) return false
  if (respuesta.streaming) return true
  const estado = respuesta.terminalStatus ?? respuesta.metadata?.terminalStatus
  if (respuesta.sinAceptar && !estado) return false
  if (!respuesta.error && estado !== 'failed' && estado !== 'interrupted') return true
  const foto = respuesta.metadata?.runtimeSnapshot
  const texto = foto && typeof foto.text === 'string' ? foto.text
    : !respuesta.error ? respuesta.content
    : respuesta.diagnostic && respuesta.content.trim() !== respuesta.diagnostic.trim() ? respuesta.content : ''
  return !!(texto.trim() || respuesta.nativeSessionId || respuesta.branch || respuesta.thinking || respuesta.toolCalls?.length
    || respuesta.cronologia?.length || respuesta.tasks?.length)
}

interface Nodo { clave: string; filas: ChatMessage[]; /** Original citado que no está cargado. */ ausente?: boolean; edita?: string; padre: Nodo | null; grupo?: Grupo; visible: boolean }
interface Grupo { raiz: string; padre: Nodo | null; miembros: Nodo[]; elegido?: Nodo }

/**
 * Con páginas sin cargar, el original de una edición puede faltar: lo cargado antes de ella es la cola de la rama que
 * sustituyó, así que se oculta igual (y `faltantes` pide la página). Con `historialCompleto` ya no hay nada que traer:
 * ese original no existe, no se sabe qué sustituía y no se oculta nada por él.
 */
export function proyectarVersiones(messages: ChatMessage[], seleccion: Record<string, string>, { historialCompleto = false }: { historialCompleto?: boolean } = {}): ProyeccionVersiones {
  if (!messages.some(m => m.role === 'user' && m.metadata?.turnId && m.metadata.editTurnId)) {
    return { visibles: messages, versiones: new Map(), historica: false, faltantes: [] }
  }

  // 1) Un nodo por turno. Lo inyectado a mitad de un turno viaja con ese turno; lo que no trae identidad va solo.
  const presentes = new Set(messages.filter(m => !m.metadata?.injectedInto).map(m => m.metadata?.turnId).filter(Boolean))
  const nodos = new Map<string, Nodo>()
  const nodoDe = new Map<ChatMessage, Nodo>()
  ordenarPorTurno(messages).forEach((m, i) => {
    const meta = m.metadata
    const anfitrion = meta?.injectedInto && presentes.has(meta.injectedInto) ? meta.injectedInto : undefined
    const turno = anfitrion ?? meta?.turnId
    const clave = turno ? `t:${turno}` : `i:${i}`
    let nodo = nodos.get(clave)
    if (!nodo) nodos.set(clave, nodo = { clave, filas: [], padre: null, visible: true })
    nodo.filas.push(m)
    nodoDe.set(m, nodo)
    if (m.role === 'user' && turno && !anfitrion) nodo.edita ??= vinculoEdicion(meta?.editTurnId, turno).editTurnId
  })
  const enVigor = (n: Nodo) => edicionEnVigor(n.filas.find(m => m.role === 'assistant'))

  // 2) El árbol, en orden de turnos. `cabeza` es el último turno vigente: de él cuelga lo siguiente.
  const grupos = new Map<string, Grupo>() // por turnId de cada versión, y del original que falte
  const faltantes = new Set<string>()
  const orden: Nodo[] = []
  const vistos = new Set<Nodo>()
  let cabeza: Nodo | null = null
  const turnoDe = (n: Nodo) => n.clave.slice(2)

  // Los originales ausentes van antes que todo lo cargado. El primero que se cita es el más profundo: una edición
  // posterior solo puede citar, de lo ausente, un antepasado suyo.
  const cargados = [...nodos.values()]
  for (const nodo of cargados) {
    if (!nodo.edita || !enVigor(nodo)) continue
    let objetivo: string | undefined = nodo.edita
    const pasados = new Set<string>()
    while (objetivo && !pasados.has(objetivo)) {
      pasados.add(objetivo)
      const original = nodos.get(`t:${objetivo}`)
      if (!original) { faltantes.add(objetivo); break }
      objetivo = original.edita && !enVigor(original) ? original.edita : undefined
    }
  }
  if (!historialCompleto) for (const turno of [...faltantes].reverse()) {
    const ausente: Nodo = { clave: `t:${turno}`, filas: [], ausente: true, padre: cabeza, visible: true }
    nodos.set(ausente.clave, ausente)
    vistos.add(ausente)
    orden.push(ausente)
    cabeza = ausente
  }

  const colocar = (nodo: Nodo): void => {
    if (vistos.has(nodo)) return
    vistos.add(nodo)
    if (nodo.edita && !enVigor(nodo)) { // intento que no sustituyó nada: se ve al final de la rama vigente
      nodo.padre = cabeza
      orden.push(nodo)
      return
    }
    let grupo: Grupo | undefined
    let objetivo = nodo.edita
    const saltados = new Set<string>()
    while (objetivo) {
      const original = nodos.get(`t:${objetivo}`)
      if (original === nodo || saltados.has(objetivo)) break // vínculo circular: se trata como mensaje normal
      saltados.add(objetivo)
      if (!original) {
        grupo = grupos.get(objetivo) ?? { raiz: objetivo, padre: cabeza, miembros: [] }
        grupos.set(objetivo, grupo)
        break
      }
      // Reintento sobre un intento rechazado: sustituye a lo que aquel quería sustituir.
      if (original.edita && !enVigor(original)) { objetivo = original.edita; continue }
      if (!vistos.has(original)) colocar(original) // relojes distintos: el original siempre va antes que su edición
      grupo = grupos.get(objetivo)
      if (!grupo && orden.includes(original)) {
        grupo = original.grupo = { raiz: objetivo, padre: original.padre, miembros: [original] }
        grupos.set(objetivo, grupo)
      }
      break
    }
    nodo.padre = grupo ? grupo.padre : cabeza
    if (grupo) { nodo.grupo = grupo; grupo.miembros.push(nodo); grupos.set(turnoDe(nodo), grupo) }
    orden.push(nodo)
    cabeza = nodo
  }
  for (const nodo of cargados) colocar(nodo)

  // 3) Una versión por grupo: la que se eligió; si no, la de la rama vigente; si el grupo quedó en otra rama, su última.
  const vigentes = new Set<Nodo>()
  for (let n = cabeza as Nodo | null; n && !vigentes.has(n); n = n.padre) vigentes.add(n)
  const unicos = new Set(grupos.values())
  for (const g of unicos) {
    const pedida = Object.hasOwn(seleccion, g.raiz) ? seleccion[g.raiz] : undefined
    g.elegido = g.miembros.find(n => turnoDe(n) === pedida) ?? g.miembros.find(n => vigentes.has(n)) ?? g.miembros.at(-1)
  }
  for (const n of orden) n.visible = (n.padre?.visible ?? true) && (!n.grupo || n.grupo.elegido === n) // el padre siempre va antes

  const versiones = new Map<string, VersionesMensaje>()
  for (const g of unicos) {
    const ids = g.miembros.filter(n => !n.ausente).map(turnoDe)
    if (ids.length < 2) continue
    ids.forEach((id, indice) => versiones.set(id, { ids, indice, raiz: g.raiz }))
  }
  return {
    visibles: messages.filter(m => nodoDe.get(m)!.visible),
    versiones,
    historica: !!cabeza && !(cabeza as Nodo).visible,
    faltantes: [...faltantes],
  }
}
