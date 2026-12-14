/**
 * «Uso» al pie de la barra (24 nov 2026, referente: el botón Usage de T3 Code). Lógica pura de lo que pinta la vista:
 * por cuenta con suscripción, la ventana de 5 h y la semanal en barras con su reinicio; lo que el proveedor no dice
 * queda en «sin dato», nunca en cero. Los tokens de subagentes de hoy salen de la misma cifra del Taller
 * (`topes.tokens` de /api/cabina/trabajos); sin esa cifra no se pintan.
 *
 * Pruebas: tests/uso/vista-uso.test.ts.
 */
import { nivelPct, textoPct } from '../chat/lib/contexto-conversacion'
import { textoObservado, textoReinicio, type LimitesPlan } from '../chat/lib/limites-plan'
import { tokensCortos } from '../../shared/lib/uso-modelo'
import { tr, trMarcas } from '../../shared/i18n'

/** Cuentas con suscripción que lee /api/chat/limits (las de API, como DeepSeek, no tienen ventanas). */
export const CUENTAS_USO = ['default', 'bro', 'codex', 'yt'] as const
export type CuentaUso = (typeof CUENTAS_USO)[number]
export const motorDeCuenta = (id: string): 'claude' | 'codex' => (id === 'codex' || id === 'yt' ? 'codex' : 'claude')

/** Lo que se sabe de una cuenta: consultando (null), oculta (403), error de red o la respuesta validada. */
export type LecturaUso = null | { oculto: true } | { error: string } | { limits: LimitesPlan }

export interface FilaUso { id: string; etiqueta: string; valor: string; pct: number | null; ancho: number; nivel: ReturnType<typeof nivelPct>; reinicio: string | null }
export interface TarjetaUso {
  id: string
  titulo: string
  detalle: string | null
  consultando: boolean
  filas: FilaUso[]
  /** Por qué no hay dato (lo que dijo el proveedor o el error), en palabras. */
  nota: string | null
  alcanzado: string | null
  actualizado: string | null
}

const FILAS_FIJAS = () => trMarcas(['Ventana de 5 h', 'Semanal'])

/** Una ventana: «42 % usado» con su barra, o «sin dato» sin barra. */
export function filaDeUso(v: { id: string; label: string; percent: number | null; resetsAt: string | null }, ahora: Date, zona?: string): FilaUso {
  const pct = typeof v.percent === 'number' && Number.isFinite(v.percent) ? Math.max(0, Math.min(100, v.percent)) : null
  return {
    id: v.id,
    etiqueta: tr(v.label),
    valor: pct == null ? tr('sin dato') : tr('{pct} usado', { pct: textoPct(pct) }),
    pct,
    ancho: pct == null ? 0 : Math.max(pct > 0 ? 2 : 0, pct),
    nivel: nivelPct(pct),
    reinicio: pct == null ? null : textoReinicio(v.resetsAt, ahora, zona),
  }
}

/** «Límite alcanzado: Semanal.» con la ventana que nombra el proveedor; un código suyo (rate_limit_reached) no se pinta. */
export function textoAlcanzado(reached: string): string {
  return /^[a-z0-9_.-]+$/.test(reached) ? tr('Límite alcanzado.') : tr('Límite alcanzado: {limite}.', { limite: tr(reached) })
}

/** La tarjeta de una cuenta. null = la identidad no es la personal (403): no se pinta. */
export function tarjetaDeUso(cuenta: { id: string; label: string }, lectura: LecturaUso, ahora: Date = new Date(), zona?: string): TarjetaUso | null {
  if (lectura && 'oculto' in lectura) return null
  const limits = lectura && 'limits' in lectura ? lectura.limits : null
  const motor = limits?.engine ?? motorDeCuenta(cuenta.id)
  const marca = motor === 'codex' ? 'Codex' : 'Claude'
  const titulo = limits?.plan ? `${marca} ${limits.plan}` : marca
  // «Tú» es la cuenta principal y «codex» repite la marca: no aportan.
  const detalle = cuenta.label && cuenta.label !== 'Tú' && cuenta.label.toLowerCase() !== marca.toLowerCase() ? cuenta.label : null
  const vacias = FILAS_FIJAS().map(label => ({ id: label, label, percent: null, resetsAt: null }))
  const ventanas = limits?.available && limits.windows.length ? limits.windows : vacias
  const nota = !lectura ? null
    : 'error' in lectura ? lectura.error
    : !lectura.limits.available ? (lectura.limits.reason ? tr(lectura.limits.reason) : tr('El proveedor no reportó límites para esta cuenta.'))
    : null
  return {
    id: cuenta.id, titulo, detalle,
    consultando: !lectura,
    filas: ventanas.map(v => filaDeUso(v, ahora, zona)),
    nota,
    alcanzado: limits?.reached ? textoAlcanzado(limits.reached) : null,
    actualizado: limits?.available ? textoObservado(limits.observedAt, ahora) : null,
  }
}

/** Tokens de subagentes de hoy contra su tope diario (la cifra del Taller). null sin cifra o con un tope inválido. */
export function tokensDeSubagentes(topes: unknown): { valor: string; pct: number; ancho: number; nivel: ReturnType<typeof nivelPct>; sinMedir: string | null } | null {
  const t = (topes as { tokens?: { hoy?: unknown; max?: unknown; sinMedir?: unknown } } | null | undefined)?.tokens
  if (!t || typeof t.hoy !== 'number' || typeof t.max !== 'number' || !Number.isFinite(t.hoy) || !(t.max > 0)) return null
  const pct = Math.max(0, Math.min(100, (t.hoy / t.max) * 100))
  const sinMedir = typeof t.sinMedir === 'number' && t.sinMedir > 0 ? tr('{n} sin medir', { n: t.sinMedir }) : null
  return { valor: tr('{n} de {max}', { n: tokensCortos(t.hoy), max: tokensCortos(t.max) }), pct, ancho: Math.max(pct > 0 ? 2 : 0, pct), nivel: nivelPct(pct), sinMedir }
}
