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
export interface IdentidadUso {
  alias: string | null
  compartida: CuentaUso | null
}

/** Cuentas con suscripción que lee /api/chat/limits (las de API, como DeepSeek, no tienen ventanas). */
export const CUENTAS_USO = ['default', 'bro', 'codex', 'yt'] as const
export type CuentaUso = (typeof CUENTAS_USO)[number]
// La lista de motores que acepta /limits es independiente de las pestañas del
// selector. Una instalación puede ocultar un acceso sin desactivar su cuenta.
// Edición cliente: su Claude y su ChatGPT (este, solo si está conectado: useLecturasUso); nunca las cuentas alternas.
export function cuentasParaUso(cliente: boolean, opciones: readonly { id: string; label: string }[]) {
  return CUENTAS_USO.filter(id => !cliente || id === 'default' || id === 'codex').map(id => ({
    id,
    label: opciones.find(c => c.id === id)?.label ?? id,
  }))
}
export const motorDeCuenta = (id: string): 'claude' | 'codex' => (id === 'codex' || id === 'yt' ? 'codex' : 'claude')

/** Lo que se sabe de una cuenta: consultando (null), oculta (403), sin conectar en este equipo (edición cliente), error de red o la respuesta validada. */
export type LecturaUso = null | { oculto: true } | { ausente: true } | { error: string } | { limits: LimitesPlan }

export interface FilaUso { id: string; etiqueta: string; valor: string; pct: number | null; ancho: number; nivel: ReturnType<typeof nivelPct>; reinicio: string | null }
export interface TarjetaUso {
  id: string
  titulo: string
  detalle: string | null
  consultando: boolean
  filas: FilaUso[]
  compartida: string | null
  nota: string | null
  alcanzado: string | null
  actualizado: string | null
}

// Caché del daemon de 60 s más el margen de red (la ruta corta a los 25 s).
export const VIGENCIA_MS = 90_000
export function vigente(fecha: string, ahora: Date): boolean {
  const edad = ahora.getTime() - Date.parse(fecha)
  return edad >= 0 && edad < VIGENCIA_MS
}

const FILAS_FIJAS = () => trMarcas(['Ventana de 5 h', 'Semanal'])

/** Una ventana: «42 % usado» con su barra, o «sin dato» sin barra. */
export function filaDeUso(v: { id: string; label: string; percent: number | null; resetsAt: string | null }, ahora: Date, zona?: string): FilaUso {
  const vencida = v.resetsAt != null && Date.parse(v.resetsAt) <= ahora.getTime()
  const pct = !vencida && typeof v.percent === 'number' && Number.isFinite(v.percent) && v.percent >= 0 ? Math.min(100, v.percent) : null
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

/** Una tarjeta por espacio. Las ventanas parciales y por modelo conservan su propio período y reinicio. */
export function tarjetaDeUso(cuenta: { id: string; label: string }, lectura: LecturaUso, ahora: Date = new Date(), zona?: string, identidad?: IdentidadUso): TarjetaUso | null {
  if (lectura && ('oculto' in lectura || 'ausente' in lectura)) return null
  const motor = motorDeCuenta(cuenta.id)
  const marca = motor === 'codex' ? 'Codex' : 'Claude'
  const recibida = lectura && 'limits' in lectura ? lectura.limits : null
  const coincide = recibida?.account === cuenta.id && recibida.engine === motor
  const limits = coincide && vigente(recibida.observedAt, ahora) ? recibida : null
  const plan = limits?.plan && /^[\w .+-]{1,32}$/.test(limits.plan) ? limits.plan : null
  const titulo = plan ? `${marca} ${plan}` : marca
  const espacio = cuenta.label && cuenta.label !== 'Tú' && cuenta.label.toLowerCase() !== marca.toLowerCase() ? cuenta.label : null
  const alias = identidad?.alias
  const detalle = alias && alias !== cuenta.id ? (cuenta.id === 'default' ? alias : `${alias} (${cuenta.id})`) : espacio
  const vacias = FILAS_FIJAS().map(label => ({ id: label, label, percent: null, resetsAt: null }))
  const ventanas = limits?.available ? limits.windows
    : coincide && recibida.windows.length ? recibida.windows.map(v => ({ ...v, percent: null, resetsAt: null }))
    : vacias
  const filas = ventanas.map(v => filaDeUso(v, ahora, zona))
  const medidas = filas.filter(f => f.pct != null)
  const nota = !lectura ? null
    : 'error' in lectura ? lectura.error
    : !coincide ? tr('Respuesta de límites no válida.')
    : !limits ? tr('Sin dato')
    : !medidas.length ? tr('El proveedor no reportó límites para esta cuenta.')
    : null
  const alcanzado = limits?.reached && medidas.length && (
    medidas.some(f => f.etiqueta === limits.reached && f.pct === 100) ||
    (/^[a-z0-9_.-]+$/.test(limits.reached) && medidas.length === filas.length)
  ) ? textoAlcanzado(limits.reached) : null
  return {
    id: cuenta.id, titulo, detalle, filas, nota, alcanzado,
    consultando: !lectura,
    compartida: identidad?.compartida ? tr('Misma cuenta que {otra}: las dos carpetas tienen el mismo login.', { otra: identidad.compartida }) : null,
    actualizado: coincide && recibida.available && (!limits || medidas.length > 0) ? textoObservado(recibida.observedAt, ahora) : null,
  }
}

/**
 * Cómo se lee una tarjeta de un vistazo (20 dic 2026, del estudio de Uso): cuál límite va más alto y si ya está cerca del
 * tope, las ventanas medidas en filas, las que el proveedor no reportó aparte (nunca como cero) y el reinicio UNA vez
 * cuando todas las medidas reinician a la misma hora. Solo presentación: no cambia lecturas, cuentas ni cuotas.
 */
export interface ResumenTarjeta { medidas: FilaUso[]; faltantes: FilaUso[]; peor: FilaUso | null; cerca: string | null; reinicioComun: string | null }
export function resumenDeTarjeta(t: Pick<TarjetaUso, 'filas'>): ResumenTarjeta {
  const medidas = t.filas.filter(f => f.pct != null), faltantes = t.filas.filter(f => f.pct == null)
  const peor = medidas.reduce<FilaUso | null>((m, f) => (!m || f.pct! > m.pct! ? f : m), null)
  const primero = medidas[0]?.reinicio ?? null
  const reinicioComun = medidas.length >= 2 && primero && medidas.every(f => f.reinicio === primero) ? primero : null
  return { medidas, faltantes, peor, cerca: peor && peor.nivel !== 'ok' ? peor.id : null, reinicioComun }
}

/** Tokens de subagentes de hoy contra su tope diario (la cifra del Taller). null sin cifra o con un tope inválido. */
export function tokensDeSubagentes(topes: unknown): { valor: string; pct: number; ancho: number; nivel: ReturnType<typeof nivelPct>; sinMedir: string | null } | null {
  const t = (topes as { tokens?: { hoy?: unknown; max?: unknown; sinMedir?: unknown } } | null | undefined)?.tokens
  if (!t || typeof t.hoy !== 'number' || typeof t.max !== 'number' || !Number.isFinite(t.hoy) || t.hoy < 0 || !Number.isFinite(t.max) || !(t.max > 0)) return null
  const pct = Math.max(0, Math.min(100, (t.hoy / t.max) * 100))
  const sinMedir = typeof t.sinMedir === 'number' && t.sinMedir > 0 ? tr('{n} sin medir', { n: t.sinMedir }) : null
  return { valor: tr('{n} de {max}', { n: tokensCortos(t.hoy), max: tokensCortos(t.max) }), pct, ancho: Math.max(pct > 0 ? 2 : 0, pct), nivel: nivelPct(pct), sinMedir }
}
