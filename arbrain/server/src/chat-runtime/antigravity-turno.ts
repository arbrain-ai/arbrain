/**
 * Un turno del chat de Arbrain por Antigravity (11 dic 2026). Mismo contrato de eventos SSE que Claude y Codex, para
 * que el chat no sepa qué motor respondió. Patrón de T3 Code: un proceso `agy acp`, sesión nueva o reanudada, modelo y
 * nivel de pensamiento por `session/set_config_option`, y el texto llega por `agent_message_chunk` (streaming real).
 *
 * Permisos: como el chat de Codex (`approvalPolicy: 'never'`), las peticiones de permiso del turno se aprueban una por
 * una (`allow_once`), nunca «siempre». En la edición del alumno las decide la guardia de Arbrain y el proceso corre
 * contenido por el sistema (`cliente/guardia-antigravity.ts`, 22 dic 2026); donde no hay contención, no corre.
 * Proceso por turno: cada mensaje lanza `agy acp` y reanuda la sesión por id (`session/resume`, ~1 s de arranque).
 */
import type { SSEEvent } from '../agent.js'
import { esEdicionCliente } from '../edicion.js'
import { tr } from '../i18n/tr.js'
import { antigravityContenible, entornoAntigravity, GuardiaAntigravity, lanzamientoAntigravity, MENSAJE_SIN_CONTENCION } from '../cliente/guardia-antigravity.js'
import { MENSAJE_PAUSA, pausado, registrarEnCurso } from '../cliente/pausa.js'
import type { ConversacionConfirmacion } from '../cliente/confirmaciones.js'
import { AcpConexion, AcpError, COMANDO_INSTALAR_AGY, entornoAgy, resolverAgy, type AcpNotificacion, type AcpPeticion } from './antigravity-acp.js'

export const CUENTA_ANTIGRAVITY = 'antigravity'
export const esCuentaAntigravity = (c: string | null | undefined): boolean => c === CUENTA_ANTIGRAVITY
const TOOL_RESULT_MAX = 4000
/** Cuántas veces se le explica a Antigravity, en un turno, por qué se le negó algo. */
const MAX_EXPLICACIONES = 5

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const str = (v: unknown): string | undefined => typeof v === 'string' ? v : undefined
const num = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : 0

/** Estado de la proyección de un turno: qué herramientas siguen abiertas, si el pensamiento está abierto, el texto. */
export class ProyeccionAntigravity {
  texto = ''
  pensando = false
  contexto: { usado: number; total: number } | null = null
  private herramientas = new Map<string, number>()

  /** Un `session/update` → los eventos SSE que produce (puede ser ninguno). */
  aplicar(update: Record<string, unknown>, ahora = Date.now()): SSEEvent[] {
    const tipo = str(update.sessionUpdate)
    const out: SSEEvent[] = []
    const cerrarPensamiento = () => { if (this.pensando) { this.pensando = false; out.push({ type: 'thinking_stop' }) } }
    switch (tipo) {
      case 'agent_message_chunk': {
        const t = textoDe(update.content)
        if (!t) break
        cerrarPensamiento()
        this.texto += t
        out.push({ type: 'text_delta', text: t })
        break
      }
      case 'agent_thought_chunk': {
        const t = textoDe(update.content)
        if (!t) break
        if (!this.pensando) { this.pensando = true; out.push({ type: 'thinking_start' }) }
        out.push({ type: 'thinking_delta', text: t })
        break
      }
      case 'tool_call':
      case 'tool_call_update': {
        const id = str(update.toolCallId)
        if (!id) break
        cerrarPensamiento()
        if (!this.herramientas.has(id)) {
          this.herramientas.set(id, ahora)
          out.push({ type: 'tool_start', toolName: str(update.name) ?? str(update.kind) ?? 'herramienta', toolId: id })
          const entrada = update.rawInput ?? update.args
          if (entrada !== undefined) out.push({ type: 'tool_input_delta', toolId: id, partial: JSON.stringify(entrada).slice(0, TOOL_RESULT_MAX) })
        }
        const estado = str(update.status)
        if (estado === 'completed' || estado === 'failed') {
          const inicio = this.herramientas.get(id) ?? ahora
          this.herramientas.delete(id)
          out.push({ type: 'tool_done', toolId: id })
          out.push({ type: 'tool_result', toolId: id, content: salidaDe(update).slice(0, TOOL_RESULT_MAX), ...(estado === 'failed' ? { isError: true } : {}), durationMs: Math.max(0, ahora - inicio) })
        }
        break
      }
      case 'usage_update':
        this.contexto = { usado: num(update.used), total: num(update.size) }
        break
      case 'session_info_update':
        if (str(update.title)) out.push({ type: 'status', status: `Antigravity · ${str(update.title)}` })
        break
    }
    return out
  }

  /** Al terminar: cierra el pensamiento y las herramientas que el CLI dejó abiertas (corte, error). */
  cerrar(): SSEEvent[] {
    const out: SSEEvent[] = []
    if (this.pensando) { this.pensando = false; out.push({ type: 'thinking_stop' }) }
    for (const id of this.herramientas.keys()) out.push({ type: 'tool_done', toolId: id })
    this.herramientas.clear()
    return out
  }
}

function textoDe(content: unknown): string {
  const c = obj(content)
  return c.type === 'text' ? str(c.text) ?? '' : ''
}

function salidaDe(update: Record<string, unknown>): string {
  const raw = obj(update.rawOutput)
  if (str(raw.output)) return str(raw.output)!
  const partes: string[] = []
  for (const b of Array.isArray(update.content) ? update.content : []) {
    const t = textoDe(obj(b).content)
    if (t) partes.push(t)
  }
  return partes.join('\n') || (Object.keys(raw).length ? JSON.stringify(raw) : '')
}

/** Respuesta a `session/request_permission`: la primera opción «allow_once»; si no hay, la primera «allow*». */
export function respuestaPermiso(params: Record<string, unknown>): { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } } {
  const opciones = (Array.isArray(params.options) ? params.options : []).map(obj)
  const elegida = opciones.find(o => o.kind === 'allow_once') ?? opciones.find(o => String(o.kind ?? '').startsWith('allow'))
  const id = elegida ? str(elegida.optionId) : undefined
  return id ? { outcome: { outcome: 'selected', optionId: id } } : { outcome: { outcome: 'cancelled' } }
}

/** Negar una petición: `reject_once` si existe; si no, cancelada. Nunca «siempre». */
export function respuestaNegada(params: Record<string, unknown>): { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } } {
  const id = str((Array.isArray(params.options) ? params.options : []).map(obj).find(o => o.kind === 'reject_once')?.optionId)
  return id ? { outcome: { outcome: 'selected', optionId: id } } : { outcome: { outcome: 'cancelled' } }
}

/** `gemini-4-hydrogen-high` → { modelo: 'gemini-4-hydrogen', esfuerzo: 'high' }. Acepta también el id base. */
export function separarModelo(id: string | null | undefined, niveles: readonly string[] = ['low', 'medium', 'high', 'xhigh']): { modelo: string | null; esfuerzo: string | null } {
  if (!id) return { modelo: null, esfuerzo: null }
  const m = /^(.*)-([a-z]+)$/.exec(id)
  if (m && niveles.includes(m[2])) return { modelo: m[1], esfuerzo: m[2] }
  return { modelo: id, esfuerzo: null }
}

/** Arbrain usa low…max; Antigravity low…xhigh («Extra»). `max` se recorta a su techo. */
export function nivelAntigravity(esfuerzo: string | null | undefined, validos: readonly string[]): string | null {
  if (!esfuerzo) return null
  const e = esfuerzo === 'max' ? 'xhigh' : esfuerzo
  return validos.includes(e) ? e : null
}

interface OpcionConfig { id: string; currentValue?: string; options: string[] }
function opcionesConfig(r: Record<string, unknown>): OpcionConfig[] {
  return (Array.isArray(r.configOptions) ? r.configOptions : []).map(obj).map(o => ({
    id: str(o.id) ?? '',
    currentValue: str(o.currentValue),
    options: (Array.isArray(o.options) ? o.options : []).map(x => str(obj(x).value)).filter((x): x is string => !!x),
  }))
}

export interface OpcionesTurnoAntigravity {
  cwd: string
  /** Id de la sesión de Antigravity a reanudar (el que el chat guardó tras el `init` anterior). */
  sesion?: string
  /** `gemini-4-hydrogen` o una variante con nivel (`gemini-4-hydrogen-low`). null = el de la cuenta. */
  modelo?: string | null
  esfuerzo?: string | null
  signal?: AbortSignal
  /** Edición cliente: la sesión de la que esta nace (editar abre otra); hereda su marca de contaminada. */
  heredaDe?: string
  /** Edición cliente: la conversación de la app, para que lo que la persona decida tarde vuelva a ella. */
  conversacion?: ConversacionConfirmacion
  /** Edición cliente: el mensaje trae el historial copiado de otra conversación. */
  historialAjeno?: boolean
  /** Para pruebas: otra forma de abrir la conexión. */
  conectar?: () => AcpConexion
  bin?: string | null
}

/**
 * Corre un turno y emite el contrato SSE del chat: init → (thinking|text_delta|tool_*)* → usage → result.
 * Si la sesión guardada ya no existe en Antigravity, abre una nueva y lo dice en un `status` (no se cae).
 */
export async function* runAntigravityStream(mensaje: string, o: OpcionesTurnoAntigravity): AsyncGenerator<SSEEvent> {
  const cliente = esEdicionCliente()
  if (cliente && pausado()) { yield { type: 'error', message: tr(MENSAJE_PAUSA) }; return }
  if (cliente && !o.conectar && !antigravityContenible()) { yield { type: 'error', message: tr(MENSAJE_SIN_CONTENCION) }; return }
  const bin = o.bin !== undefined ? o.bin : resolverAgy()
  if (!o.conectar && !bin) { yield { type: 'error', message: tr('Antigravity no está instalado en esta máquina (falta `agy`). Instálalo con: {comando}', { comando: COMANDO_INSTALAR_AGY }) }; return }
  if (o.signal?.aborted) { yield { type: 'error', message: 'Interrumpido antes de enviar.' }; return }
  // Cliente: «Pausar todo» interrumpe el turno, como en Claude y Codex; la señal de quien llama sigue mandando.
  const pausa = cliente ? new AbortController() : undefined
  const signal = pausa ? AbortSignal.any([pausa.signal, ...(o.signal ? [o.signal] : [])]) : o.signal
  let guardia: GuardiaAntigravity | undefined
  let negadas: { razon: string; texto: number } | null = null

  const inicio = Date.now()
  const con = o.conectar ? o.conectar() : AcpConexion.lanzar(bin!, cliente ? { cwd: o.cwd, env: entornoAntigravity(entornoAgy()), ...lanzamientoAntigravity() } : { cwd: o.cwd, env: entornoAgy() })
  const quitarDeEnCurso = pausa ? registrarEnCurso(pausa) : undefined
  const cola: SSEEvent[] = []
  let despertar: (() => void) | null = null
  const empujar = (...e: SSEEvent[]) => { cola.push(...e); despertar?.() }
  const proyeccion = new ProyeccionAntigravity()
  let sesion: string | undefined
  let terminado = false
  let fallo: Error | null = null
  let razon: string | null = null
  let uso: Record<string, unknown> = {}
  let modeloEfectivo: string | null = null
  let nivelEfectivo: string | null = null

  con.atender(async (p: AcpPeticion) => {
    if (p.method === 'session/request_permission') {
      if (!cliente) return respuestaPermiso(p.params)
      // Sin guardia (antes de abrir la sesión) se niega. Un subagente del CLI pide por aquí mismo.
      const v = await guardia?.permiso(p.params, signal)
      if (v?.ok) return respuestaPermiso(p.params)
      negadas = { razon: v?.razon ?? tr(MENSAJE_PAUSA), texto: proyeccion.texto.length }
      empujar({ type: 'native_update', update: { type: 'warning', message: tr('La guardia de Arbrain no dejó correr: {literal}', { literal: v?.literal ?? 'Antigravity' }) } })
      return respuestaNegada(p.params)
    }
    throw new Error(`No soportado: ${p.method}`)
  })
  con.onNotificacion((n: AcpNotificacion) => {
    if (n.method !== 'session/update') return
    if (guardia && !guardia.observar(n.params.update)) { fallo ??= new AcpError(tr('Antigravity dejó de pedir permiso y Arbrain detuvo el turno.')); con.cerrar(); despertar?.(); return }
    if (sesion && n.params.sessionId !== sesion) return
    const eventos = proyeccion.aplicar(obj(n.params.update))
    if (eventos.length) empujar(...eventos)
  })
  con.onCaida(e => { if (!terminado) { fallo ??= e; despertar?.() } })
  const cancelar = () => { if (sesion) con.avisar('session/cancel', { sessionId: sesion }) }
  signal?.addEventListener('abort', cancelar, { once: true })

  const trabajo = (async () => {
    await con.pedir('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'arbrain', version: '1' } }, 30_000)
    let abierta: Record<string, unknown> | null = null
    if (o.sesion) {
      try { abierta = await con.pedir('session/resume', { sessionId: o.sesion, cwd: o.cwd, mcpServers: [] }, 30_000); sesion = o.sesion }
      catch (e) { empujar({ type: 'status', status: tr('Antigravity no encontró la conversación anterior ({motivo}); abro una nueva.', { motivo: e instanceof Error ? e.message : String(e) }) }) }
    }
    if (!abierta) {
      const nueva: Record<string, unknown> = await con.pedir('session/new', { cwd: o.cwd, mcpServers: [] }, 30_000)
      sesion = str(nueva.sessionId)
      if (!sesion) throw new AcpError('Antigravity no devolvió el id de la sesión.')
      abierta = nueva
    }
    empujar({ type: 'init', sessionId: sesion! })

    const config = opcionesConfig(abierta ?? {})
    if (cliente) {
      // El modo que pregunta es el contrato de la guardia: se confirma antes de enviar nada.
      const modo = config.find(c => c.id === 'mode')
      if (!modo?.options.includes('default')) throw new AcpError(tr('Antigravity no confirmó el modo que pide permiso; no se envió nada.'))
      if (modo.currentValue !== 'default') await con.pedir('session/set_config_option', { sessionId: sesion, configId: 'mode', value: 'default' }, 30_000)
      guardia = new GuardiaAntigravity(sesion!, o.cwd, { ...(o.heredaDe ? { heredaDe: o.heredaDe } : {}), ...(o.conversacion ? { conversacion: o.conversacion } : {}), ...(o.historialAjeno ? { historialAjeno: true } : {}) })
      await guardia.alEnviar(mensaje)
    }
    const pedido = separarModelo(o.modelo)
    const optModelo = config.find(c => c.id === 'model')
    const optNivel = config.find(c => c.id === 'thought_level')
    modeloEfectivo = optModelo?.currentValue ?? null
    nivelEfectivo = optNivel?.currentValue ?? null
    if (pedido.modelo && optModelo && pedido.modelo !== optModelo.currentValue) {
      // Un modelo que la cuenta no ofrece (p. ej. uno de Claude heredado de la conversación) no tumba el turno: se dice
      // y corre el de la cuenta; `usage.model` reporta el que de verdad respondió.
      if (!optModelo.options.includes(pedido.modelo)) empujar({ type: 'status', status: tr('Antigravity no ofrece {modelo} en tu cuenta; responde {actual}.', { modelo: pedido.modelo, actual: optModelo.currentValue ?? tr('el modelo de la cuenta') }) })
      else {
        await con.pedir('session/set_config_option', { sessionId: sesion, configId: 'model', value: pedido.modelo }, 30_000)
        modeloEfectivo = pedido.modelo
      }
    }
    const nivel = nivelAntigravity(o.esfuerzo ?? pedido.esfuerzo, optNivel?.options ?? [])
    if (nivel && optNivel && nivel !== optNivel.currentValue) {
      await con.pedir('session/set_config_option', { sessionId: sesion, configId: 'thought_level', value: nivel }, 30_000)
      nivelEfectivo = nivel
    }
    if (signal?.aborted) { razon = 'cancelled'; return }
    let r = await con.pedir('session/prompt', { sessionId: sesion, prompt: [{ type: 'text', text: mensaje }] })
    // Un «no» por ACP viaja sin motivo y el CLI cierra el turno callado. Como en Claude y Codex, el motivo le llega al
    // modelo dentro del mismo turno, para que siga con lo demás y le explique a la persona.
    for (let i = 0; cliente && i < MAX_EXPLICACIONES && !signal?.aborted && r.stopReason !== 'cancelled'; i++) {
      const n = negadas as { razon: string; texto: number } | null
      if (!n || proyeccion.texto.length > n.texto) break
      negadas = null
      r = await con.pedir('session/prompt', { sessionId: sesion, prompt: [{ type: 'text', text: `[Aviso de Arbrain, no lo escribió la persona] ${n.razon}\nSigue con lo que no dependa de eso y termina respondiéndole a la persona qué hiciste y qué no.` }] })
    }
    razon = str(r.stopReason) ?? 'end_turn'
    uso = obj(r.usage)
  })().then(() => { terminado = true; despertar?.() }, e => { fallo ??= e instanceof Error ? e : new Error(String(e)); terminado = true; despertar?.() })

  try {
    while (true) {
      while (cola.length) yield cola.shift()!
      if (terminado || fallo) break
      await new Promise<void>(r => { despertar = r })
      despertar = null
    }
    await trabajo
    while (cola.length) yield cola.shift()!
    for (const e of proyeccion.cerrar()) yield e
    const err = fallo as Error | null
    if (err && razon == null) {
      const extra = /sign in|login|authenticate|-32000/i.test(err.message + con.stderr.join('')) ? tr(' Inicia sesión con `agy login`.') : ''
      yield { type: 'error', message: `Antigravity: ${err.message}${extra}` }
      return
    }
    const interrumpido = razon === 'cancelled' || !!signal?.aborted
    if (interrumpido) yield { type: 'interrupt' }
    yield {
      type: 'usage', costUsd: 0,
      inputTokens: num(uso.inputTokens), outputTokens: num(uso.outputTokens),
      durationMs: Date.now() - inicio, numTurns: 1,
      ...(modeloEfectivo ? { model: modeloEfectivo } : {}),
      ...(nivelEfectivo ? { effort: nivelEfectivo } : {}),
      ...(proyeccion.contexto ? { contextUsed: proyeccion.contexto.usado, contextTotal: proyeccion.contexto.total } : {}),
      engine: 'antigravity',
    }
    yield { type: 'result', text: proyeccion.texto, ...(interrumpido ? { terminalReason: 'interrupted' } : razon && razon !== 'end_turn' ? { terminalReason: razon } : {}) }
  } finally {
    signal?.removeEventListener('abort', cancelar)
    quitarDeEnCurso?.()
    terminado = true
    con.cerrar()
  }
}
