import { tr, trMarca } from '@/shared/i18n'
import { esEspera, hijosDe, hijosVivos, type MotivoEspera } from '../lib/turnos-activos'
import { Clock, Star } from 'lucide-react'
import type { ChatSession } from '../hooks/useChatHistory'
import type { SessionDotState } from '../lib/session-status'
import { TITULO_ESPERA } from '../lib/espera-turno'

// Indicador a la izquierda de cada conversación (4 oct 2026): el punto del semáforo, o, si es FAVORITA
// (`is_starred`, no basta con fijada: Daniel, 4 oct «las favoritas son las que además de pinneadas yo le di en
// favorita»), una ESTRELLA que lo reemplaza. La estrella NO es dorada fija (Daniel, 4 oct 18:59: no distinguía
// si trabajaba, esperaba o terminó): toma el color del MISMO estado que el punto. Una sola tabla (`VISUAL`)
// alimenta punto y estrella, así que nunca divergen; el estado sale de deriveSessionState.
//   working      ámbar que late · en espera RELOJ gris pizarra quieto (otra forma: ni trabajando ni leída) · needs_reply azul · unread morado · read contorno gris suave (sin relleno)
export const ORO = '#ff9101'

interface VisualEstado {
  titulo: string
  punto: string
  /** Color de la estrella (relleno y trazo); `null` = solo contorno gris, sin relleno (en reposo). */
  estrella: string | null
  halo: string
}

// 22 dic 2026 (Daniel): el mostaza de los agentes también late, igual que el amarillo de Levy. Los encargos conservan su señal también con el día plegado.
export type SenalConversacion = SessionDotState | 'agentes'
// En espera no hay punto ni estrella: los sustituye RelojEspera.
const ESPERA = { punto: '', estrella: null, halo: '' }
const VISUAL: Record<SenalConversacion, VisualEstado> = {
  agentes: {
    titulo: trMarca('Agentes trabajando'),
    punto: 'bg-[var(--actividad-agente)] motion-safe:animate-pulse',
    estrella: 'var(--actividad-agente)',
    halo: 'motion-safe:animate-pulse',
  },
  working: {
    titulo: trMarca('Levy está trabajando'),
    punto: 'bg-yellow-400 motion-safe:animate-pulse shadow-[0_0_6px_rgba(250,204,21,0.8)]',
    estrella: '#fbbf24',
    halo: 'motion-safe:animate-pulse drop-shadow-[0_0_5px_rgba(251,191,36,0.95)]',
  },
  esperando_tareas: { titulo: TITULO_ESPERA.esperando_tareas, ...ESPERA },
  en_fila_turno: { titulo: TITULO_ESPERA.en_fila_turno, ...ESPERA },
  needs_reply: {
    titulo: trMarca('Levy te preguntó algo: te toca a ti'),
    punto: 'bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.85)]',
    estrella: '#3b82f6',
    halo: 'drop-shadow-[0_0_5px_rgba(59,130,246,0.85)]',
  },
  unread: {
    titulo: trMarca('Terminó, aún sin ver'),
    punto: 'bg-brand shadow-[0_0_6px_rgba(140,39,241,0.7)]',
    estrella: '#8c27f1',
    halo: 'drop-shadow-[0_0_5px_rgba(140,39,241,0.8)]',
  },
  read: {
    titulo: trMarca('Ya la viste'),
    punto: 'bg-muted/25',
    estrella: null,
    halo: '',
  },
}

export const DOT_STYLE: Record<SenalConversacion, string> = {
  agentes: VISUAL.agentes.punto,
  working: VISUAL.working.punto,
  esperando_tareas: VISUAL.esperando_tareas.punto,
  en_fila_turno: VISUAL.en_fila_turno.punto,
  needs_reply: VISUAL.needs_reply.punto,
  unread: VISUAL.unread.punto,
  read: VISUAL.read.punto,
}
export const DOT_TITLE: Record<SenalConversacion, string> = {
  agentes: VISUAL.agentes.titulo,
  working: VISUAL.working.titulo,
  esperando_tareas: VISUAL.esperando_tareas.titulo,
  en_fila_turno: VISUAL.en_fila_turno.titulo,
  needs_reply: VISUAL.needs_reply.titulo,
  unread: VISUAL.unread.titulo,
  read: VISUAL.read.titulo,
}

/** Título de la estrella: leyenda completa (es favorita + qué estado tiene). */
export const tituloFavorita = (estado: SenalConversacion) => tr('Favorita · {estado}', { estado: tr(VISUAL[estado].titulo) })

/** El turno está aceptado pero no arranca: un reloj quieto en lugar del punto o la estrella. */
export function RelojEspera({ motivo, favorita = false }: { motivo: MotivoEspera; favorita?: boolean }) {
  const titulo = favorita ? tituloFavorita(motivo) : tr(VISUAL[motivo].titulo)
  return <Clock role="img" aria-label={titulo} data-estado={motivo} data-favorita={favorita || undefined} size={11} strokeWidth={2.25}
    className="shrink-0 text-slate-600 dark:text-slate-300"><title>{titulo}</title></Clock>
}

interface Props {
  sesion: Pick<ChatSession, 'id' | 'is_starred' | 'archived_at'>
  estado: SessionDotState
  /** Clases extra del punto (p. ej. la separación vertical en «Ver todas»). */
  clase?: string
}

export function IndicadorConversacion({ sesion, estado, clase = '' }: Props) {
  const agentes = hijosDe(hijosVivos(), sesion.id) > 0
  const visual = agentes && (estado === 'read' || estado === 'working') ? 'agentes' : estado
  const v = VISUAL[visual]
  const fondo = tr(VISUAL.agentes.titulo)
  const detalle = tr(v.titulo)
  const adicional = agentes && estado !== 'read' && estado !== 'working'
  return <span className={`relative inline-flex shrink-0 items-center justify-center ${clase}`} data-agentes-vivos={agentes || undefined}>
    {esEspera(visual) ? <RelojEspera motivo={visual} favorita={!!sesion.is_starred && !sesion.archived_at} />
      : sesion.is_starred && !sesion.archived_at
      ? <Star role="img" aria-label={tituloFavorita(visual)} data-favorita="true" data-estado={visual}
          size={11} strokeWidth={1.5} fill={v.estrella ?? 'none'} color={v.estrella ?? 'currentColor'}
          className={`shrink-0 ${v.estrella ? '' : 'text-muted/50'} ${v.halo}`}>
          <title>{tituloFavorita(visual)}</title>
        </Star>
      : <span className={`size-1.5 shrink-0 rounded-full ${v.punto}`} title={detalle} aria-hidden />}
    {adicional && <span className={`absolute -top-1.5 -right-1 size-1.5 rounded-full ${VISUAL.agentes.punto}`} aria-hidden title={fondo} />}
    {agentes && <span className="sr-only">{fondo}</span>}
  </span>
}
