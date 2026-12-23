/**
 * Empuja una inyección al motor vivo de ESTE proceso (agent-server sin corredor, o el corredor).
 * Claude: la sesión persistente del pool (SDKUserMessage priority 'next'). Codex no pasa
 * por aquí: confirma de forma asíncrona (`canalEnMotor`). Antigravity no tiene canal: siempre false.
 * false = no entró; el supervisor la deja pendiente y al cerrar el turno sale como turno normal.
 */
import { isCodexAccount } from '../codex-agent.js'
import { claudeRuntimePool } from './claude-pool.js'
import { canalCodex, type CanalConfirmado } from './codex-indicaciones.js'
import type { Injection } from './inyecciones.js'
import type { TurnIdentity, TurnRecord } from './journal.js'

/** undefined = este motor no usa canal confirmado (va por `inyectarEnMotor`); null = Codex sin turno que la reciba ahora. */
export function canalEnMotor(turn: TurnRecord): CanalConfirmado | null | undefined {
  return isCodexAccount(turn.account) ? canalCodex(turn) : undefined
}

export function inyectarEnMotor(turn: TurnIdentity, injection: Injection): boolean {
  if (isCodexAccount(turn.account)) return false
  const input = injection.input as { message?: unknown; imageUrl?: unknown; audioUrl?: unknown } | null
  // Adjuntos: el turno normal ya sabe prepararlos; aquí solo texto.
  if (!input || typeof input.message !== 'string' || !input.message.trim() || input.imageUrl || input.audioUrl) return false
  return claudeRuntimePool.inject(turn, injection.id, input.message)
}

/** Qué inyecciones del turno (ya cerrado) no alcanzó a leer el modelo: Stop antes de la siguiente herramienta. */
export function sinLeerEnMotor(turn: TurnIdentity): string[] {
  if (isCodexAccount(turn.account)) return []
  return claudeRuntimePool.injectionOutcome(turn)?.sinLeer ?? []
}
