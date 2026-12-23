/**
 * Selección de modelo y esfuerzo para el espacio `antigravity` (11 dic 2026). Las conversaciones del chat congelan una
 * selección concreta al aceptar cada turno (chat-intent.ts): aquí se resuelve contra los modelos VIVOS de la cuenta de
 * Google (`agy models`, vía la fuente del selector), con la misma forma que la de Claude para que el journal, el intent
 * y los controles la traten igual. Antigravity no tiene modo rápido ni Ultracode: pedirlos es un error, no un silencio.
 */
import { antigravity } from '../proveedores/antigravity.js'
import { tr } from '../i18n/tr.js'
import type { ModeloProveedor } from '../proveedores/tipos.js'
import type { ClaudeSelection } from './claude-selection.js'
import { nivelAntigravity, separarModelo } from './antigravity-turno.js'

export type LeerModelos = () => Promise<ModeloProveedor[]>
const leerVivos: LeerModelos = () => antigravity.modelos()

/** El modelo pedido (con o sin sufijo de nivel) entre los de la cuenta; sin pedido, el primero que anuncia. */
export async function modeloAntigravity(pedido: string | null | undefined, leer: LeerModelos = leerVivos): Promise<ModeloProveedor> {
  const modelos = await leer()
  if (!modelos.length) throw new Error(tr('Antigravity no anunció modelos: revisa que `agy` esté instalado y con sesión (agy login).'))
  if (!pedido || /^(default|reset)$/i.test(pedido)) return modelos[0]
  const base = separarModelo(pedido).modelo
  const m = modelos.find(x => x.id === pedido) ?? modelos.find(x => x.id === base)
  if (!m) throw new Error(tr('Antigravity no ofrece {modelo} en tu cuenta. Disponibles: {lista}.', { modelo: pedido, lista: modelos.map(x => x.id).join(', ') }))
  return m
}

/** Niveles que anuncia el modelo de la conversación. */
export async function nivelesAntigravity(pedido: string | null | undefined, leer: LeerModelos = leerVivos): Promise<string[]> {
  return (await modeloAntigravity(pedido, leer)).esfuerzos
}

/**
 * Selección concreta: modelo de la cuenta y esfuerzo anunciado (el explícito del mensaje, el de la conversación o el
 * default del modelo; `max` se recorta a `xhigh`). Idempotente sobre su propia salida, como exige resolveChatIntent.
 */
export async function resolveAntigravitySelection(overrides: { model?: string | null; effort?: string | null; fast?: boolean; ultracode?: boolean } | null | undefined, effort?: unknown, leer: LeerModelos = leerVivos): Promise<ClaudeSelection> {
  if (overrides?.fast) throw new Error(tr('Antigravity no tiene modo rápido. Apágalo para esta conversación.'))
  if (overrides?.ultracode) throw new Error(tr('Ultracode es de Claude; Antigravity no lo tiene. Apágalo para esta conversación.'))
  const m = await modeloAntigravity(overrides?.model, leer)
  const pedido = typeof effort === 'string' && effort ? effort : overrides?.effort ?? separarModelo(overrides?.model).esfuerzo
  const nivel = nivelAntigravity(pedido, m.esfuerzos)
  if (pedido && !nivel && !/^(default|auto|reset)$/.test(pedido)) throw new Error(tr('Esfuerzo no disponible en Antigravity: {nivel}. Opciones: {lista}.', { nivel: pedido, lista: m.esfuerzos.join(', ') }))
  return {
    account: 'antigravity', requestedModel: overrides?.model ?? m.id, model: m.id,
    effort: (nivel ?? m.esfuerzoDefault) as ClaudeSelection['effort'],
    fast: false, ultracode: false, adaptiveThinking: false, observedAt: new Date().toISOString(), source: 'antigravity',
  }
}
