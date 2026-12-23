/** Una lectura por hilo. El último turno puede seguir escribiendo cuando
 * Codex mide la ventana. Una compactación confirmada corta la búsqueda aun
 * sin cambio de hilo y aun si no hay una cifra nueva. */
import { tr } from '@/shared/i18n'
import type { CompactMeta } from '../hooks/useChat'
import { tokensCortos, ventanaCorta } from '../../../shared/lib/uso-modelo'

interface UsoCrudo {
  engine?: string
  costUsd?: number
  inputTokens?: number
  outputTokens?: number
  durationMs?: number
  contextUsed?: number | null
  contextTotal?: number | null
  model?: string | null
  effort?: string | null
}

interface MensajeConUso {
  role: string; status?: string | null; streaming?: boolean; usage?: UsoCrudo
  compact?: CompactMeta; nativeSessionId?: string
  error?: boolean; diagnostic?: string; terminalStatus?: string
}

export interface ContextoConversacion {
  estado: 'medido' | 'estimado' | 'pendiente'
  /** Solo la ventana. El acumulado de llamadas del turno no mide el contexto. */
  linea: string
  /** % exacto de la ventana (0-100), null si el motor no dijo la ventana. */
  pct: number | null
  usado: number | null
  ventana: number | null
}

const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function lectura({ contextUsed: usado, contextTotal: ventana }: UsoCrudo, estimado = false): ContextoConversacion | null {
  if (!numero(ventana) || ventana <= 0 || !numero(usado) || usado <= 0) return null
  const pct = Math.min(100, (usado / ventana) * 100)
  const linea = tr('{pct} de {ventana}', { pct: textoPct(pct), ventana: ventanaCorta(ventana) })
  return { pct, usado, ventana, estado: estimado ? 'estimado' : 'medido',
    linea: estimado ? tr('Estimación de Codex · {lectura}', { lectura: linea }) : linea }
}

const pendiente = (): ContextoConversacion => ({
  linea: tr('Medición de contexto pendiente'), estado: 'pendiente',
  pct: null, usado: null, ventana: null,
})

/** En orden de turno. Una respuesta sin conteo no cancela una alerta real. */
export function contextoDeConversacion(mensajes: readonly MensajeConUso[]): ContextoConversacion | null {
  let hilo: string | undefined
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i]
    if (m.role !== 'assistant') continue
    const id = m.nativeSessionId ?? m.compact?.nativeSessionId
    if (hilo && id && id !== hilo) return pendiente()
    hilo ??= id

    // Al aceptar la operación, el porcentaje anterior ya no describe el trabajo
    // en curso. El evento compact posterior puede traer una estimación útil.
    if (m.streaming && m.status === 'compacting' && !m.compact) return pendiente()
    const u = m.usage
    if (u && (!m.streaming || u.engine === 'codex' || m.compact)) {
      const actual = lectura(u)
      if (actual) return actual
    }
    if (m.compact) {
      // Un error tras la frontera invalida la estimación, nunca una lectura real posterior.
      if (m.error || m.diagnostic || ['failed', 'uncertain', 'interrupted'].includes(m.terminalStatus ?? '')) return pendiente()
      const { tokensAfter, contextTotal, estimated, nativeSessionId } = m.compact
      if (hilo && nativeSessionId && hilo !== nativeSessionId) return pendiente()
      return lectura({ contextUsed: tokensAfter, contextTotal }, estimated) ?? pendiente()
    }
  }
  return null
}

/** «8 %», «<1 %» cuando hay uso pero redondea a cero. */
export const textoPct = (pct: number) => pct > 0 && pct < 1 ? '<1 %' : `${Math.round(pct)} %`

/** Semáforo del anillo: ≥90 rojo, ≥70 ámbar. */
export const nivelPct = (pct: number | null): 'ok' | 'aviso' | 'alto' | 'sin-dato' =>
  pct == null ? 'sin-dato' : pct >= 90 ? 'alto' : pct >= 70 ? 'aviso' : 'ok'

function duracion(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)} s`
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

/**
 * El desglose de UN turno para el tooltip de la hora: «520 entrada · 4 K salida · 39.6 s · $0.3253».
 * Cada pieza solo si el motor la reportó (un costo cero es suscripción, no se pinta).
 */
export function detalleTurno(u: UsoCrudo | undefined | null): string | null {
  if (!u) return null
  const partes = [
    numero(u.inputTokens) && u.inputTokens > 0 ? `${tokensCortos(u.inputTokens)} entrada` : null,
    numero(u.outputTokens) && u.outputTokens > 0 ? `${tokensCortos(u.outputTokens)} salida` : null,
    numero(u.durationMs) && u.durationMs > 0 ? duracion(u.durationMs) : null,
    numero(u.costUsd) && u.costUsd > 0 ? `$${u.costUsd.toFixed(4)}` : null,
  ].filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}
