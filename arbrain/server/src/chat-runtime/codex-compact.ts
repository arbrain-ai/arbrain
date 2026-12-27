import type { SSEEvent } from '../agent.js'
import type { Connection } from './codex-pool.js'
import { RpcConnectionError, RpcError, type RpcNotification } from './codex-rpc.js'

/**
 * `/compact` nativo de Codex (F4 del actuador, 15 dic 2026). Esquema verificado con `codex app-server
 * generate-json-schema` en 0.153.2 (Homebrew) y 0.177.3 (`~/.local/bin/codex`, el que corre el daemon):
 *   - petición `thread/compact/start` { threadId } → respuesta `{}` (vacía: solo dice «aceptada»).
 *   - la compactación corre como un turno: `turn/started` → `item/started` { type: 'contextCompaction' } →
 *     `item/completed` { type: 'contextCompaction' } → `thread/compacted` { threadId, turnId } (obsoleto, el esquema
 *     pide usar el ítem) → `thread/tokenUsage/updated` → `turn/completed` { turn.status }.
 *
 * Regla del encargo: que la solicitud sea aceptada NO es éxito. Solo es `verificada` cuando hubo evento de terminado
 * (`turn/completed` en `completed`), evidencia de compactación (el ítem o `thread/compacted`) y una caída MEDIDA del
 * contexto por un turno real (antes > después). Todo lo demás se nombra por lo que es; nada se reintenta solo.
 * Sondas reales (15 dic, 0.177.3, hilos efímeros desechables): `thread/compacted` NO llegó (solo el ítem) y la medición
 * que manda el motor al compactar es una estimación (`last.totalTokens` con el resto en 0) que quedó POR ENCIMA de lo
 * que había antes, mientras el turno real siguiente midió 8 % menos. Ver docs/actuador-2026-12-15/F4-arneses.md.
 */

export interface MedicionContexto {
  /** Tokens en la ventana (`last.totalTokens`, el mismo criterio con que el chat pinta el porcentaje). */
  usados: number
  ventana: number | null
  /** `turno`: uso real de una llamada al modelo. `estimacion-motor`: tras compactar, Codex recalcula el historial nuevo y
   *  manda solo `last.totalTokens` (el resto en 0): es SU medida del contexto, no una llamada. `journal`: lo que guardó el
   *  chat del último turno. Sonda real del 15 dic (0.177.3): así llega la medición después de compactar. */
  fuente: 'turno' | 'estimacion-motor' | 'journal'
  /** ms epoch de la medición. */
  en: number
  turnoNativo?: string
}

export type VeredictoCompactacion =
  /** Terminó con evidencia de compactación Y un turno real posterior midió menos contexto que antes. */
  | 'verificada'
  /** Terminó con evidencia; hay medición previa y falta el primer turno real que confirme la caída. La estimación del
   *  motor no basta: en las dos sondas reales del 15 dic sobrestimó (dio más tokens que antes y el turno real, menos). */
  | 'terminada-pendiente'
  /** Terminó con evidencia pero no hay medición previa: la caída nunca podrá afirmarse. */
  | 'terminada-sin-medir'
  /** Un turno real posterior midió el mismo contexto o más que antes. */
  | 'sin-caida'
  /** El turno cerró en `completed` sin ítem `contextCompaction` ni `thread/compacted`: no hay prueba de que compactó. */
  | 'sin-evidencia'
  | 'fallida'
  | 'interrumpida'
  /** El App Server contestó error a la petición (p. ej. hilo no cargado): no empezó nada. */
  | 'rechazada'
  /** Se perdió el transporte o se agotó el tiempo después de aceptar: el resultado nativo es desconocido. */
  | 'incierta'

export interface EvidenciaCompactacion {
  aceptada: boolean
  turnoIniciado: boolean
  itemIniciado: boolean
  itemCompletado: boolean
  threadCompacted: boolean
  /** Estado de `turn/completed` del turno de compactación; null si no llegó. */
  turnoCompletado: string | null
}

export interface ResultadoCompactacion {
  veredicto: VeredictoCompactacion
  /** true solo con `verificada`. */
  exito: boolean
  threadId: string
  turnId: string | null
  duracionMs: number
  evidencia: EvidenciaCompactacion
  antes: MedicionContexto | null
  /** Lo que el motor reportó al compactar (en 0.177.3, una estimación) o el turno real que cerró el lazo. */
  despues: MedicionContexto | null
  /** Turno real que confirmó o contradijo la caída (lo pone `confirmarConTurno`). */
  confirmadoPor?: string
  /** Si ese turno llevó la semilla híbrida: su tamaño. La caída medida entonces es la neta (nativa menos semilla). */
  semillaCaracteres?: number
  caidaTokens: number | null
  /** Caída relativa a lo que había antes (0–100). */
  caidaPct: number | null
  error: string | null
  avisos: string[]
  /** Métodos observados, en orden (sin contenido): es la evidencia reproducible del ciclo. */
  traza: string[]
}

export type FaseCompactacion = 'solicitada' | 'aceptada' | 'iniciada' | 'compactando' | 'compactada' | 'medida' | 'aviso'
export type EventoCompactacion =
  | { tipo: 'fase'; fase: FaseCompactacion; detalle?: string; contexto?: Extract<SSEEvent, { type: 'compact' }> }
  | { tipo: 'resultado'; resultado: ResultadoCompactacion }

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const txt = (v: unknown): string => typeof v === 'string' ? v : ''
const entero = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

/** `thread/tokenUsage/updated` → medición, o null si no trae `last.totalTokens`. */
export function medicionDeUso(params: Record<string, unknown>, ahora = Date.now()): MedicionContexto | null {
  const uso = obj(params.tokenUsage)
  const usados = entero(obj(uso.last).totalTokens)
  if (usados === null) return null
  const ventana = entero(uso.modelContextWindow)
  const last = obj(uso.last)
  const estimacion = usados > 0 && !entero(last.inputTokens) && !entero(last.outputTokens)
  return { usados, ventana: ventana && ventana > 0 ? ventana : null, fuente: estimacion ? 'estimacion-motor' : 'turno', en: ahora, ...(txt(params.turnId) ? { turnoNativo: txt(params.turnId) } : {}) }
}

/** Lo que el journal guardó del último turno (`snapshot.usage` del chat: contextUsed/contextTotal). */
export function medicionDeSnapshot(usage: unknown, en: number): MedicionContexto | null {
  const u = obj(usage)
  const usados = entero(u.contextUsed)
  if (usados === null) return null
  const ventana = entero(u.contextTotal)
  return { usados, ventana: ventana && ventana > 0 ? ventana : null, fuente: 'journal', en }
}

export function veredictoDe(e: EvidenciaCompactacion, antes: MedicionContexto | null, despues: MedicionContexto | null, falla: 'rechazada' | 'incierta' | null): VeredictoCompactacion {
  if (falla) return falla
  if (e.turnoCompletado === 'interrupted') return 'interrumpida'
  if (e.turnoCompletado !== 'completed') return e.turnoCompletado ? 'fallida' : 'incierta'
  if (!e.itemCompletado && !e.threadCompacted) return 'sin-evidencia'
  if (!antes) return 'terminada-sin-medir'
  // Solo una medición de turno real decide la caída; la estimación del motor queda como dato informativo.
  if (!despues || despues.fuente !== 'turno') return 'terminada-pendiente'
  return despues.usados < antes.usados ? 'verificada' : 'sin-caida'
}

export interface OpcionesCompactar {
  threadId: string
  /** Medición previa (último turno del journal). Sin ella, el resultado no puede pasar de `terminada-sin-medir`. */
  antes?: MedicionContexto | null
  /** Tope desde la aceptación hasta `turn/completed`. Agotarlo no reintenta: deja `incierta`. */
  topeMs?: number
  /** Tope de la petición misma. */
  topePeticionMs?: number
  /** Última comprobación del relevo tras ceder el iterador, antes de mutar el hilo. */
  vigente?: () => boolean
  /** Abortar: si ya se conoce el turno se pide `turn/interrupt`; el veredicto lo decide el evento de terminado. */
  signal?: AbortSignal
  /** Tras pedir la interrupción, cuánto se espera su `turn/completed` antes de declarar `incierta`. */
  graciaInterrupcionMs?: number
  ahora?: () => number
}

type Cliente = Pick<Connection, 'request' | 'onNotification' | 'onDisconnect'>

/** Ciclo completo: solicitud, inicio, compactación, medición, terminado, error, tiempo agotado y abortar.
 *  Se suscribe ANTES de pedir: `turn/started` puede llegar antes que la respuesta. */
export async function* compactarCodex(client: Cliente, o: OpcionesCompactar): AsyncGenerator<EventoCompactacion, ResultadoCompactacion> {
  const ahora = o.ahora ?? Date.now
  const inicio = ahora()
  const evidencia: EvidenciaCompactacion = { aceptada: false, turnoIniciado: false, itemIniciado: false, itemCompletado: false, threadCompacted: false, turnoCompletado: null }
  const avisos: string[] = [], traza: string[] = []
  const cola: RpcNotification[] = []
  let turnId: string | null = null
  let despues: MedicionContexto | null = null
  let error: string | null = null
  let falla: 'rechazada' | 'incierta' | null = null
  let despertar: (() => void) | undefined
  let interrupcionPedida = false
  let limite = Number.POSITIVE_INFINITY

  const offNotif = client.onNotification(n => { if (n.params.threadId === o.threadId) { cola.push(n); despertar?.() } })
  const offCaida = client.onDisconnect(e => { if (!falla && !evidencia.turnoCompletado) { falla = 'incierta'; error = `${e.message}. La compactación pudo seguir en el motor; no se reintentó.` } despertar?.() })
  const interrumpir = () => {
    if (interrupcionPedida) return
    interrupcionPedida = true
    limite = Math.min(limite, ahora() + (o.graciaInterrupcionMs ?? 10_000))
    if (turnId) void client.request('turn/interrupt', { threadId: o.threadId, turnId }).catch(() => { /* el veredicto lo da turn/completed o el tope */ })
    despertar?.()
  }
  o.signal?.addEventListener('abort', interrumpir, { once: true })

  // El motor puede dar la lectura justo antes o justo después del ítem. Hasta
  // que confirma la compactación, la alarma anterior sigue siendo válida.
  const contexto = () => contextoCompactado(o.threadId, o.antes ?? null, despues)
  const cerrar = (): ResultadoCompactacion => {
    const antes = o.antes ?? null
    const veredicto = veredictoDe(evidencia, antes, despues, falla)
    const caida = antes && despues ? antes.usados - despues.usados : null
    return {
      veredicto, exito: veredicto === 'verificada', threadId: o.threadId, turnId,
      duracionMs: ahora() - inicio, evidencia: { ...evidencia }, antes, despues,
      caidaTokens: caida, caidaPct: caida !== null && antes && antes.usados > 0 ? Math.round(caida / antes.usados * 1000) / 10 : null,
      error, avisos, traza,
    }
  }

  try {
    if (o.signal?.aborted) { falla = 'rechazada'; error = 'Cancelada antes de pedir la compactación.'; return cerrar() }
    yield { tipo: 'fase', fase: 'solicitada' }
    if (o.vigente && !o.vigente()) { falla = 'rechazada'; error = 'Relevo cancelado.'; return cerrar() }
    traza.push('→ thread/compact/start')
    try {
      await client.request('thread/compact/start', { threadId: o.threadId }, o.topePeticionMs ?? 30_000)
      evidencia.aceptada = true
      traza.push('← {} (aceptada)')
    } catch (e) {
      // Un error del protocolo es un «no» limpio. Un tiempo agotado o una caída es ambiguo: pudo haber empezado.
      falla = e instanceof RpcError ? 'rechazada' : 'incierta'
      error = e instanceof Error ? e.message : String(e)
      traza.push(`← ${e instanceof RpcError ? `error ${e.code}` : 'sin respuesta'}`)
      return cerrar()
    }
    yield { tipo: 'fase', fase: 'aceptada' }
    limite = Math.min(limite, ahora() + (o.topeMs ?? 5 * 60_000))
    if (o.signal?.aborted) interrumpir()

    while (true) {
      while (cola.length) {
        const n = cola.shift()!
        const p = n.params
        const turnoDelEvento = txt(p.turnId) || txt(obj(p.turn).id) || null
        // El primer turno que aparece tras pedir es el de la compactación (el hilo estaba quieto: lo exige quien llama).
        if (n.method === 'turn/started' && !turnId && turnoDelEvento) {
          turnId = turnoDelEvento; evidencia.turnoIniciado = true; traza.push('turn/started')
          if (interrupcionPedida) void client.request('turn/interrupt', { threadId: o.threadId, turnId }).catch(() => {})
          yield { tipo: 'fase', fase: 'iniciada', detalle: turnId }
          continue
        }
        if (turnId && turnoDelEvento && turnoDelEvento !== turnId) continue
        if (o.vigente && !turnoDelEvento) continue
        const item = obj(p.item)
        if ((n.method === 'item/started' || n.method === 'item/completed') && item.type === 'contextCompaction') {
          turnId ??= turnoDelEvento
          traza.push(`${n.method}:contextCompaction`)
          if (n.method === 'item/started') { evidencia.itemIniciado = true; yield { tipo: 'fase', fase: 'compactando' } }
          else {
            evidencia.itemCompletado = true
            if (!evidencia.threadCompacted) yield { tipo: 'fase', fase: 'compactada', contexto: contexto() }
          }
        } else if (n.method === 'thread/compacted') {
          turnId ??= turnoDelEvento
          evidencia.threadCompacted = true; traza.push('thread/compacted')
          if (!evidencia.itemCompletado) yield { tipo: 'fase', fase: 'compactada', contexto: contexto() }
        } else if (n.method === 'thread/tokenUsage/updated' && turnId && turnoDelEvento === turnId) {
          const m = medicionDeUso(p, ahora())
          if (m && m.usados > 0) {
            despues = m
            traza.push('thread/tokenUsage/updated')
            yield { tipo: 'fase', fase: 'medida', detalle: String(m.usados),
              ...(evidencia.itemCompletado || evidencia.threadCompacted ? { contexto: contexto() } : {}) }
          }
        } else if (n.method === 'error') {
          const mensaje = txt(obj(p.error).message) || txt(p.message) || 'Error del motor'
          traza.push(p.willRetry === true ? 'error(reintenta)' : 'error')
          if (p.willRetry === true) { avisos.push(mensaje); yield { tipo: 'fase', fase: 'aviso', detalle: mensaje } }
          else error = mensaje
        } else if (n.method === 'turn/completed' && turnId && turnoDelEvento === turnId) {
          const turno = obj(p.turn)
          evidencia.turnoCompletado = txt(turno.status) || 'failed'
          traza.push(`turn/completed:${evidencia.turnoCompletado}`)
          // Algunos runtimes entregan los ítems cortos solo en el cierre del turno.
          for (const it of Array.isArray(turno.items) ? turno.items : []) if (obj(it).type === 'contextCompaction') evidencia.itemCompletado = true
          if (evidencia.turnoCompletado === 'failed') error ??= txt(obj(turno.error).message) || 'El motor cerró la compactación sin confirmar éxito.'
          return cerrar()
        }
      }
      if (falla) return cerrar()
      const resta = limite - ahora()
      if (resta <= 0) {
        falla = 'incierta'
        error = interrupcionPedida
          ? 'Se pidió detener la compactación y el motor no confirmó el cierre a tiempo.'
          : `No llegó el evento de terminado en ${Math.round((o.topeMs ?? 5 * 60_000) / 1000)} s. La compactación puede seguir en el motor; no se reintentó.`
        traza.push('tope')
        return cerrar()
      }
      await new Promise<void>(resolve => {
        const reloj = setTimeout(resolve, Math.min(resta, 1_000))
        despertar = () => { clearTimeout(reloj); resolve() }
      })
      despertar = undefined
    }
  } finally {
    offNotif(); offCaida()
    o.signal?.removeEventListener('abort', interrumpir)
  }
}

/** Cierre del lazo: el primer turno REAL después de compactar mide el contexto de verdad. Devuelve el resultado con el
 *  veredicto final (`verificada` o `sin-caida`); si no aplica (otro veredicto, sin medición o medición no real), igual. */
export function confirmarConTurno(r: ResultadoCompactacion, siguiente: MedicionContexto | null): ResultadoCompactacion {
  if (r.veredicto !== 'terminada-pendiente' || !r.antes || !siguiente || siguiente.fuente !== 'turno') return r
  const caida = r.antes.usados - siguiente.usados
  const veredicto: VeredictoCompactacion = caida > 0 ? 'verificada' : 'sin-caida'
  return { ...r, veredicto, exito: veredicto === 'verificada', despues: siguiente, ...(siguiente.turnoNativo ? { confirmadoPor: siguiente.turnoNativo } : {}),
    caidaTokens: caida, caidaPct: r.antes.usados > 0 ? Math.round(caida / r.antes.usados * 1000) / 10 : null }
}

const miles = (n: number) => n.toLocaleString('es-MX')

/** Frase para el chat (texto plano: LemonFox la lee en voz alta). */
export function textoResultado(r: ResultadoCompactacion): string {
  const antes = r.antes ? `${miles(r.antes.usados)} tokens${r.antes.ventana ? ` de ${miles(r.antes.ventana)}` : ''}` : null
  switch (r.veredicto) {
    case 'verificada': return `Contexto compactado y verificado: de ${antes} a ${miles(r.despues!.usados)} (bajó ${r.caidaPct ?? 0} %). La conversación original se conserva en el motor.`
    case 'terminada-pendiente': return `El motor confirmó que terminó de compactar. Antes había ${antes}${r.despues ? `; el motor estima ${miles(r.despues.usados)} ahora, pero su estimación no es medición` : ''}. La caída real se mide con tu próximo mensaje. La conversación original se conserva en el motor.`
    case 'terminada-sin-medir': return 'El motor confirmó que terminó de compactar, pero no había medición previa del contexto: no puedo afirmar cuánto bajó.'
    case 'sin-caida': return `El motor compactó, pero el contexto medido no bajó: antes ${antes}, ahora ${miles(r.despues!.usados)}.`
    case 'sin-evidencia': return 'El turno cerró sin ningún evento de compactación: no hay prueba de que se compactara. No se reintentó.'
    case 'interrumpida': return 'La compactación se detuvo antes de terminar. La conversación sigue como estaba.'
    case 'rechazada': return `El motor no aceptó la compactación: ${r.error ?? 'sin detalle'}.`
    case 'incierta': return `No sé si la compactación terminó: ${r.error ?? 'se perdió la conexión'}`
    default: return `La compactación falló: ${r.error ?? 'sin detalle'}.`
  }
}

// El total de Codex con entrada y salida en cero es una estimación útil
// para el anillo. Nunca se convierte en consumo, coste ni éxito verificado.
function contextoCompactado(nativeSessionId: string, antes: MedicionContexto | null, despues: MedicionContexto | null): Extract<SSEEvent, { type: 'compact' }> {
  return { type: 'compact', nativeSessionId,
    ...(antes ? { tokensBefore: antes.usados } : {}),
    ...(despues ? { tokensAfter: despues.usados, estimated: despues.fuente === 'estimacion-motor' } : {}),
    ...(despues?.ventana ? { contextTotal: despues.ventana } : {}) }
}

/** Proyección al SSE del chat: el mismo `compact`/`usage`/`result` que ya pinta un compacto de Claude. */
export function sseCompactacion(e: EventoCompactacion, modelo: string | null, inicio: number): SSEEvent[] {
  if (e.tipo === 'fase') {
    if (e.contexto) return [e.contexto]
    if (e.fase === 'aceptada' || e.fase === 'compactando') return [{ type: 'status', status: 'compacting' }]
    if (e.fase === 'aviso') return [{ type: 'native_update', update: { type: 'warning', message: e.detalle ?? 'Aviso del motor' } }]
    return []
  }
  const r = e.resultado
  const out: SSEEvent[] = [{ type: 'status', status: 'idle' }]
  if (r.evidencia.itemCompletado || r.evidencia.threadCompacted) out.push(contextoCompactado(r.threadId, r.antes, r.despues))
  // La estimación del motor no se pinta como contexto medido: el indicador se actualiza con el próximo turno real.
  if ((r.evidencia.itemCompletado || r.evidencia.threadCompacted) && r.despues?.fuente === 'turno') out.push({ type: 'usage', costUsd: 0, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - inicio, numTurns: 1, ...(modelo ? { model: modelo } : {}), contextUsed: r.despues.usados, ...(r.despues.ventana ? { contextTotal: r.despues.ventana } : {}), engine: 'codex' })
  const texto = textoResultado(r)
  if (r.veredicto === 'verificada' || r.veredicto === 'terminada-pendiente' || r.veredicto === 'terminada-sin-medir' || r.veredicto === 'sin-caida') out.push({ type: 'result', text: texto, terminalReason: 'completed' })
  else if (r.veredicto === 'interrumpida') out.push({ type: 'interrupt' }, { type: 'result', text: texto, terminalReason: 'interrupted' })
  else out.push({ type: 'error', message: texto, ...(r.veredicto === 'incierta' ? { uncertain: true } : {}) })
  return out
}
