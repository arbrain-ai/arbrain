/**
 * Aviso del sistema cuando Levy termina, falla o te pregunta (24 nov 2026). Referente: T3 Code
 * (ThreadNotificationCoordinator): aviso nativo del sistema operativo al cerrar un turno, SOLO si la ventana no tiene
 * foco, uno por conversación que reemplaza al anterior. Antes Arbrain solo avisaba al esperar un permiso
 * (cliente/aviso-sistema.ts); si la persona se iba a otra app mientras Levy trabajaba, no se enteraba de que ya terminó
 * o de que le estaba preguntando algo.
 *
 * Reglas (la decisión es pura: `decidirAvisoTurno`):
 *  - Qué avisa: el cierre de un turno (terminó / falló; con la caja de siguiente paso cuenta como pregunta) y la pregunta
 *    a mitad de turno (AskUserQuestion, el turno queda en `waiting`). Un turno detenido por la persona no avisa.
 *  - Solo sin foco: la app reporta el estado de su ventana (POST /cabina {que:'ventana'}); con alguna ventana activa y
 *    reciente no se avisa nada. Sin reporte reciente (app cerrada) cuenta como sin foco.
 *  - Modo directo prendido (transmitiendo): nada.
 *  - Una por conversación: mientras la persona sigue fuera, la misma conversación solo vuelve a avisar si lo nuevo pesa
 *    más (pregunta > falló > terminó). Windows y Linux además reemplazan el aviso anterior por su etiqueta. Al volver
 *    la ventana al frente, la cuenta empieza de cero.
 *  - No es campana ni push al teléfono: es el aviso del escritorio donde corre Arbrain (regla de la casa: telemetría a
 *    bitácora, nunca campana). Turnos del teléfono, del Consejo y respuestas espontáneas no avisan aquí.
 *
 * Pendiente: el clic no abre la conversación. `osascript` (macOS) no entrega el clic a quien lo lanzó; hacerlo exige
 * que el shell de escritorio publique el aviso con su propio centro de notificaciones.
 */
import { avisarSistema } from '../cliente/aviso-sistema.js'
import { prendido as directoPrendido } from '../cabina/modo-directo.js'
import { tr } from '../i18n/tr.js'

export type TipoAvisoTurno = 'termino' | 'fallo' | 'pregunta'
const PESO: Record<TipoAvisoTurno, number> = { termino: 1, fallo: 2, pregunta: 3 }
export type EstadoVentana = 'activa' | 'sin-foco' | 'oculta'
/** Una ventana activa cuenta mientras su último reporte tenga menos de esto (la app late cada 20 s con foco). */
export const VIGENCIA_FOCO_MS = 60_000

export interface EventoTurno {
  /** Identidad del hecho (no se avisa dos veces): `fin:<turno>` o `pregunta:<turno>:<pregunta>`. */
  clave: string
  conversationId: string
  tipo: TipoAvisoTurno
  /** La línea que acompaña al título (la pregunta o el inicio de la respuesta). */
  linea: string
}

export type DecisionAviso =
  | { avisar: true; titulo: string; cuerpo: string; etiqueta: string; sonido: boolean }
  | { avisar: false; motivo: 'repetido' | 'directo' | 'con_foco' | 'ya_avisada' }

export interface ContextoAviso {
  /** ¿Ya se decidió este mismo hecho? */
  visto: boolean
  directo: boolean
  conFoco: boolean
  /** El aviso que ya recibió esta conversación desde que la persona dejó la ventana. */
  previo?: TipoAvisoTurno
  titulo?: string | null
}

const limpio = (t: string) => t.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim()
const recorta = (t: string, max: number) => t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t

/** La primera línea con texto, sin marcas de Markdown, en una sola línea de hasta `max` caracteres. */
export function primeraLinea(texto: string | null | undefined, max = 140): string {
  for (const cruda of String(texto ?? '').split('\n')) {
    const l = limpio(cruda
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, '')
      .replace(/[*_`~]+/g, ''))
    if (l && !/^[-=|:\s]+$/.test(l)) return recorta(l, max)
  }
  return ''
}

/** Lo que dice el aviso. Título = la conversación; cuerpo = una línea. */
export function textoAviso(tipo: TipoAvisoTurno, linea: string): string {
  const l = primeraLinea(linea)
  if (tipo === 'pregunta') return l ? tr('Levy te pregunta: {pregunta}', { pregunta: l }) : tr('Levy te hizo una pregunta.')
  if (tipo === 'fallo') return tr('Levy se detuvo por un error. Ábrela para retomarla.')
  return l ? tr('Levy terminó: {respuesta}', { respuesta: l }) : tr('Levy terminó.')
}

export const etiquetaDe = (conversationId: string) => `arbrain-${conversationId}`

/** La decisión completa, pura: si se avisa, con qué texto y con qué etiqueta. */
export function decidirAvisoTurno(e: EventoTurno, c: ContextoAviso): DecisionAviso {
  if (c.visto) return { avisar: false, motivo: 'repetido' }
  if (c.directo) return { avisar: false, motivo: 'directo' }
  if (c.conFoco) return { avisar: false, motivo: 'con_foco' }
  if (c.previo && PESO[c.previo] >= PESO[e.tipo]) return { avisar: false, motivo: 'ya_avisada' }
  const titulo = recorta(limpio(c.titulo ?? ''), 80) || tr('Conversación con Levy')
  return { avisar: true, titulo, cuerpo: textoAviso(e.tipo, e.linea), etiqueta: etiquetaDe(e.conversationId), sonido: e.tipo === 'pregunta' }
}

/** ¿Alguna ventana de la app está al frente y con foco, con un reporte vigente? */
export function hayFoco(ventanas: ReadonlyMap<string, { estado: EstadoVentana; at: number }>, ahora: number): boolean {
  for (const v of ventanas.values()) if (v.estado === 'activa' && ahora - v.at <= VIGENCIA_FOCO_MS) return true
  return false
}

// ── De los datos del turno al hecho ──

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null

/** Turnos que no son una conversación que la persona dejó corriendo en este escritorio. */
function fueraDeAlcance(input: Obj | null): boolean {
  if (!input) return false
  return input.deliveryTarget === 'consejo' || input.spontaneous != null || input.source === 'mobile'
}

/** La pregunta de la caja de siguiente paso, si el turno cerró con ella (`mcp__cabina__siguiente`). */
function preguntaDeSiguiente(snapshot: Obj | null): string | null {
  const tools = obj(snapshot?.tools)
  if (!tools) return null
  for (const t of Object.values(tools)) {
    const h = obj(t)
    if (!h || typeof h.name !== 'string' || !/(^|__)siguiente$/.test(h.name) || h.error === true) continue
    try {
      const entrada = typeof h.input === 'string' ? JSON.parse(h.input) as Obj : obj(h.input)
      if (typeof entrada?.pregunta === 'string' && entrada.pregunta.trim()) return entrada.pregunta
    } catch { /* entrada incompleta: no cuenta como pregunta */ }
  }
  return null
}

/** Del resultado que se entrega al cerrar un turno: qué hecho avisar, o null. */
export function eventoDeCierre(payload: unknown, input?: unknown): EventoTurno | null {
  const p = obj(payload)
  if (!p || typeof p.turnId !== 'string' || typeof p.chatSessionId !== 'string') return null
  if (fueraDeAlcance(obj(input)) || p.deliveryTarget === 'consejo' || p.source === 'mobile' || obj(p.origen)?.tipo === 'espontanea') return null
  const base = { clave: `fin:${p.turnId}`, conversationId: p.chatSessionId }
  if (p.terminalStatus === 'failed') return { ...base, tipo: 'fallo', linea: '' }
  if (p.terminalStatus !== 'completed') return null
  const pregunta = preguntaDeSiguiente(obj(p.runtimeSnapshot))
  if (pregunta) return { ...base, tipo: 'pregunta', linea: pregunta }
  return { ...base, tipo: 'termino', linea: typeof p.assistantMessage === 'string' ? p.assistantMessage : '' }
}

/** De un turno en espera (AskUserQuestion): un hecho por pregunta abierta. El journal guarda `{ cursor, state }`. */
export function eventosDeEspera(turn: { turnId: string; conversationId: string; snapshot: unknown; input?: unknown }): EventoTurno[] {
  if (fueraDeAlcance(obj(turn.input))) return []
  const s = obj(turn.snapshot)
  const estado = obj(s?.state) ?? s
  const preguntas = obj(estado?.questions)
  if (!preguntas) return []
  return Object.entries(preguntas).map(([requestId, q]) => {
    const lista = obj(q)?.questions
    const primera = Array.isArray(lista) ? obj(lista[0]) : null
    const texto = typeof primera?.question === 'string' ? primera.question : typeof primera?.header === 'string' ? primera.header : ''
    return { clave: `pregunta:${turn.turnId}:${requestId}`, conversationId: turn.conversationId, tipo: 'pregunta' as const, linea: texto }
  })
}

// ── Estado del proceso (agent-server) ──

const ventanas = new Map<string, { estado: EstadoVentana; at: number }>()
const avisadasEnAusencia = new Map<string, TipoAvisoTurno>()
const vistos = new Set<string>()
const titulos = new Map<string, string>()

/** La app dice cómo está su ventana. Al volver al frente, cada conversación puede volver a avisar. */
export function reportarVentana(cliente: string, estado: EstadoVentana, ahora = Date.now()): void {
  if (!cliente || !['activa', 'sin-foco', 'oculta'].includes(estado)) return
  ventanas.set(cliente.slice(0, 80), { estado, at: ahora })
  if (estado === 'activa') avisadasEnAusencia.clear()
  if (ventanas.size > 50) for (const [k, v] of ventanas) if (ahora - v.at > 10 * 60_000) ventanas.delete(k)
}

/** El título de la conversación, tal como la app lo manda con cada mensaje (el daemon no guarda títulos). */
export function recordarTitulo(conversationId: string, titulo: unknown): void {
  if (typeof titulo !== 'string' || !titulo.trim()) return
  if (titulos.size > 500) titulos.clear()
  titulos.set(conversationId, limpio(titulo).slice(0, 120))
}

/** Decide y, si toca, lanza el aviso. Un fallo nunca toca el turno. */
export function avisarTurno(e: EventoTurno | null, op: { ahora?: number; directo?: () => boolean; avisar?: typeof avisarSistema } = {}): DecisionAviso | null {
  if (!e) return null
  const ahora = op.ahora ?? Date.now()
  let directo = false
  try { directo = (op.directo ?? directoPrendido)() } catch { directo = false }
  const d = decidirAvisoTurno(e, { visto: vistos.has(e.clave), directo, conFoco: hayFoco(ventanas, ahora), previo: avisadasEnAusencia.get(e.conversationId), titulo: titulos.get(e.conversationId) })
  if (!d.avisar && d.motivo === 'repetido') return d
  if (vistos.size > 2000) vistos.clear()
  vistos.add(e.clave)
  if (!d.avisar) return d
  avisadasEnAusencia.set(e.conversationId, e.tipo)
  try { (op.avisar ?? avisarSistema)(e.clave, d.titulo, d.cuerpo, { cliente: true, silencio: false, etiqueta: d.etiqueta, sonido: d.sonido, ahora }) } catch { /* sin cómo avisar */ }
  return d
}

/** Solo pruebas. */
export function _avisoTurnoParaPruebas(): void { ventanas.clear(); avisadasEnAusencia.clear(); vistos.clear(); titulos.clear() }
