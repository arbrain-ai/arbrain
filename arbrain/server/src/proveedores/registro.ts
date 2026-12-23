/**
 * Registro de proveedores del selector de modelos (11 dic 2026). Un proveedor = un arnés con una cuenta, como en
 * T3 Code (MIT): Claude por cuenta, ChatGPT por cuenta y, aparte, lo que se paga por uso. `GET /proveedores` lee
 * cada fuente en paralelo; una fuente que falla o tarda sale con `conectado: false` y su motivo, nunca tumba a las
 * demás. Contrato compartido en ./tipos.ts. Agregar un proveedor es agregar UNA línea a `fuentesDelSelector`.
 */
import { esEdicionCliente } from '../edicion.js'
import { tr } from '../i18n/tr.js'
import { motorApiEncendido } from '../modelos/registro.js'
import { fuenteClaude, type LectorClaude } from './claude.js'
import { fuenteChatGpt, type LectorCodex } from './codex.js'
import { antigravity } from './antigravity.js'
import { antigravityContenible } from '../cliente/guardia-antigravity.js'
import { fuenteOpenRouter, fuenteSinFiltro, type EntornoPorUso } from './openrouter.js'
import type { EstadoProveedor, Facturacion, FuenteProveedor, ModeloProveedor } from './tipos.js'

export interface Dependencias { claude: LectorClaude; codex: LectorCodex; porUso: EntornoPorUso; cliente?: boolean; /** Pruebas: otra fuente en lugar del CLI real. */ antigravity?: FuenteProveedor; /** Pruebas: ¿el sistema puede contener a Antigravity? (edición cliente). */ contenible?: () => boolean }

export function fuentesDelSelector(d: Dependencias): FuenteProveedor[] {
  const fuentes: FuenteProveedor[] = [
    fuenteClaude({ id: 'claude-default', cuenta: 'default', lector: d.claude }),
    fuenteClaude({ id: 'claude-bro', cuenta: 'bro', lector: d.claude }),
    fuenteChatGpt({ id: 'chatgpt-codex', cuenta: 'codex', lector: d.codex }),
    fuenteChatGpt({ id: 'chatgpt-yt', cuenta: 'yt', lector: d.codex }),
    d.antigravity ?? antigravity,
    fuenteOpenRouter(d.porUso),
    fuenteSinFiltro(d.porUso),
  ]
  // Edición cliente: las cuentas alternas no existen. El ChatGPT del alumno (Codex, 14 dic 2026) y su Antigravity (22 dic
  // 2026) corren bajo la guardia de Arbrain; Antigravity solo donde el sistema puede contenerlo (hoy macOS). En las demás
  // máquinas no sale en la lista: no se ofrece lo que no puede correr.
  const cliente = d.cliente ?? esEdicionCliente()
  if (!cliente) return fuentes
  // OpenRouter como motor aparte necesita el motor por API; el alumno lo usa como vía de Claude (Ajustes › Llaves).
  const fuera = ['claude-bro', 'chatgpt-yt', ...((d.contenible ?? antigravityContenible)() ? [] : ['antigravity']), ...(d.porUso.motorApi ?? motorApiEncendido() ? [] : ['openrouter'])]
  return fuentes.filter(f => !fuera.includes(f.id))
}

/** Modelo tal como lo ve el front: el contrato más el espacio del chat donde corre (y el precio si es por uso). */
export interface ModeloPublico extends ModeloProveedor {
  espacio: string | null
  precio?: { entrada: number | null; salida: number | null } | null
}
export interface ProveedorPublico {
  id: string
  harness: string
  etiqueta: string
  cuenta: string | null
  facturacion: Facturacion
  /** Lo que distingue esta cuenta de las demás, sacado del correo conectado («g00», «yt»). */
  alias: string | null
  /** Otra fuente del mismo arnés conectada con la misma identidad (dos carpetas, una sola cuenta real). */
  mismaCuentaQue: string | null
  estado: EstadoProveedor
  modelos: ModeloPublico[]
}

const conTope = <T>(p: Promise<T>, ms: number, que: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(tr('{que} no respondió en {s} s.', { que, s: Math.round(ms / 1000) }))), ms) })])
    .finally(() => clearTimeout(timer))
}

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 240)
const esCorreo = (s: string | null | undefined): s is string => !!s && /^[^@\s]+@[^@\s]+$/.test(s)

/** «fulano.g00» y «fulano.yt» → «g00» y «yt»: lo que sobra tras el prefijo común de las cuentas. */
export function aliasDeCorreos(correos: string[]): Map<string, string> {
  const locales = [...new Set(correos.filter(esCorreo).map(c => c.split('@')[0].toLowerCase()))]
  const out = new Map<string, string>()
  if (!locales.length) return out
  let prefijo = locales.length > 1 ? locales[0] : ''
  for (const l of locales.slice(1)) while (!l.startsWith(prefijo)) prefijo = prefijo.slice(0, -1)
  for (const c of correos.filter(esCorreo)) {
    const local = c.split('@')[0].toLowerCase()
    const resto = local.slice(prefijo.length).replace(/^[^a-z0-9]+/i, '')
    out.set(c.toLowerCase(), resto || local)
  }
  return out
}

/** Lee todas las fuentes a la vez. Cada una con su tope: la lenta o caída no detiene a las otras. */
export async function leerProveedores(fuentes: FuenteProveedor[], opciones: { topeMs?: number } = {}): Promise<{ consultadoEn: string; proveedores: ProveedorPublico[] }> {
  const tope = opciones.topeMs ?? 20_000
  const leidos = await Promise.all(fuentes.map(async (f): Promise<ProveedorPublico> => {
    const base = { id: f.id, harness: f.harness, etiqueta: f.etiqueta, cuenta: f.cuenta ?? null, facturacion: f.facturacion, alias: null, mismaCuentaQue: null }
    const [estado, modelos] = await Promise.allSettled([conTope(f.estado(), tope, f.etiqueta), conTope(f.modelos(), tope, f.etiqueta)])
    if (estado.status === 'rejected') return { ...base, estado: { conectado: false, plan: null, detalle: motivo(estado.reason) }, modelos: [] }
    if (!estado.value.conectado) return { ...base, estado: estado.value, modelos: [] }
    if (modelos.status === 'rejected') return { ...base, estado: { ...estado.value, conectado: false, detalle: tr('No se pudieron leer sus modelos: {motivo}', { motivo: motivo(modelos.reason) }) }, modelos: [] }
    return {
      ...base,
      estado: estado.value,
      modelos: modelos.value.map(m => ({ ...m, espacio: (m as Partial<ModeloPublico>).espacio ?? f.cuenta ?? null })),
    }
  }))
  const alias = aliasDeCorreos(leidos.filter(p => p.estado.conectado && p.facturacion === 'suscripcion').map(p => p.estado.detalle ?? ''))
  for (const p of leidos) {
    const correo = p.estado.conectado && esCorreo(p.estado.detalle) ? p.estado.detalle.toLowerCase() : null
    if (!correo) continue
    // El alumno tiene una cuenta por proveedor: un apodo sacado de su correo no distingue nada.
    p.alias = esEdicionCliente() ? null : alias.get(correo) ?? null
    const gemela = leidos.find(o => o !== p && o.harness === p.harness && o.estado.conectado && o.estado.detalle?.toLowerCase() === correo)
    if (gemela) p.mismaCuentaQue = gemela.id
  }
  return { consultadoEn: new Date().toISOString(), proveedores: leidos }
}
