/**
 * Fuente «Antigravity» del selector de modelos (11 dic 2026, contrato en ./tipos.ts). Todo sale del CLI oficial de
 * Google, en vivo y sin pantalla, como en T3 Code:
 *  - estado: `agy login --status` (0 = con sesión; la cuenta sale de su primera línea) y `agy usage --json` (cuota).
 *  - modelos: `agy models` (una línea por variante, `gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)`), agrupadas en
 *    un modelo con sus niveles de pensamiento: el mismo par modelo × thought_level que el CLI expone por ACP.
 * Nada lanza: sin `agy`, sin sesión o con el CLI colgado, la fuente dice `conectado:false` con su motivo y la acción.
 * Arbrain nunca lee el token: el CLI lo guarda en el llavero de macOS.
 */
import { COMANDO_INSTALAR_AGY, correrAgy, resolverAgy } from '../chat-runtime/antigravity-acp.js'
import { tr } from '../i18n/tr.js'
import type { EstadoProveedor, FuenteProveedor, ModeloProveedor } from './tipos.js'

/** Orden de los niveles de pensamiento de Antigravity (ACP `thought_level`: Low, Medium, High, Extra). */
export const NIVELES_ANTIGRAVITY = ['low', 'medium', 'high', 'xhigh'] as const
const NOMBRE_NIVEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' }

export type Correr = (bin: string, args: string[], topeMs?: number) => Promise<{ codigo: number | null; stdout: string; stderr: string; agotado: boolean }>

/** `agy models` → modelos agrupados. Líneas que no son `id<TAB>nombre` (el «Fetching…») se ignoran. */
export function parsearModelos(salida: string): ModeloProveedor[] {
  const grupos = new Map<string, { nombre: string; niveles: Set<string> }>()
  for (const linea of salida.split('\n')) {
    const [id, nombre] = linea.split('\t').map(s => s?.trim())
    if (!id || !nombre || !/^[a-z0-9][a-z0-9.\-]{1,80}$/i.test(id)) continue
    const m = /^(.*)-(low|medium|high|xhigh)$/.exec(id)
    const base = m ? m[1] : id
    const g = grupos.get(base) ?? { nombre: nombre.replace(/\s*\((low|medium|high|xhigh|extra)\)\s*$/i, ''), niveles: new Set<string>() }
    if (m) g.niveles.add(m[2])
    grupos.set(base, g)
  }
  return [...grupos].map(([id, g]) => {
    const esfuerzos = NIVELES_ANTIGRAVITY.filter(n => g.niveles.has(n))
    return {
      id,
      nombre: g.nombre,
      descripcion: esfuerzos.length ? tr('Antigravity · niveles {niveles}', { niveles: esfuerzos.map(e => NOMBRE_NIVEL[e]).join(', ') }) : 'Antigravity',
      esfuerzos,
      // El CLI abre cada sesión en High (session/new → thought_level.currentValue = high, 11 dic 2026).
      esfuerzoDefault: esfuerzos.includes('high') ? 'high' : esfuerzos.at(-1) ?? null,
      ventana: null,
    }
  })
}

/** `agy usage --json` → «Gemini 100 % semanal» (lo que el selector pinta como plan, al pie). null si no se pudo leer (la cuota es ayuda, no estado). */
export function resumirCuota(salida: string): string | null {
  try {
    const d = JSON.parse(salida.trim().split('\n').filter(l => l.trim().startsWith('{')).at(-1) ?? '')
    const grupos = d?.command?.data?.groups
    if (!Array.isArray(grupos) || !grupos.length) return null
    const partes = grupos.flatMap((g: { name?: string; buckets?: Array<{ window?: string; remaining_fraction?: number; reset_time?: string }> }) =>
      (g.buckets ?? []).filter(b => typeof b.remaining_fraction === 'number').map(b => {
        const ventana = b.window === 'weekly' ? tr('semanal') : b.window === 'daily' ? tr('diaria') : b.window ?? ''
        return `${(g.name ?? tr('Cuota')).replace(/\s+Models$/i, '')} ${Math.round(b.remaining_fraction! * 100)} % ${ventana}`.trim()
      }))
    return partes.length ? partes.join(' · ') : null
  } catch { return null }
}

export function crearFuenteAntigravity(dep: { resolver?: () => string | null; correr?: Correr; ahora?: () => number } = {}): FuenteProveedor {
  const resolver = dep.resolver ?? (() => resolverAgy())
  const correr: Correr = dep.correr ?? ((bin, args, tope) => correrAgy(bin, args, tope))
  const ahora = dep.ahora ?? Date.now
  // GET /proveedores puede llamarse seguido: estado 30 s, modelos 5 min. Un fallo no se cachea.
  let cacheEstado: { en: number; v: EstadoProveedor } | null = null
  let cacheModelos: { en: number; v: ModeloProveedor[] } | null = null

  async function estado(): Promise<EstadoProveedor> {
    if (cacheEstado && ahora() - cacheEstado.en < 30_000) return cacheEstado.v
    try {
      const bin = resolver()
      if (!bin) return { conectado: false, plan: null, detalle: tr('Antigravity no está instalado en esta máquina (falta el CLI `agy`).'), accion: { etiqueta: tr('Instalar Antigravity'), comando: COMANDO_INSTALAR_AGY } }
      const login = await correr(bin, ['login', '--status'], 15_000)
      if (login.agotado) return { conectado: false, plan: null, detalle: tr('Antigravity no respondió a tiempo (agy login --status).'), accion: null }
      const primera = (login.stdout || login.stderr).trim().split('\n')[0] ?? ''
      if (login.codigo !== 0) return { conectado: false, plan: null, detalle: primera ? tr('Sin sesión: {motivo}', { motivo: primera.slice(0, 160) }) : tr('Sin sesión de Google en Antigravity.'), accion: { etiqueta: tr('Iniciar sesión con Google'), comando: 'agy login' } }
      const cuenta = /Signed in as\s+(\S+)/i.exec(primera)?.[1]?.replace(/\.$/, '') ?? null
      const uso = await correr(bin, ['usage', '--json'], 15_000)
      const cuota = uso.codigo === 0 ? resumirCuota(uso.stdout) : null
      // plan = la cuota (lo que el pie del selector muestra); detalle = la cuenta, nunca el correo pelado: el registro
      // deduce alias de los correos de las suscripciones y uno de Google cambiaría los de Claude y ChatGPT.
      const v: EstadoProveedor = { conectado: true, plan: cuota, detalle: cuenta ? tr('Cuenta de Google {cuenta}', { cuenta }) : tr('Cuenta de Google'), accion: null }
      cacheEstado = { en: ahora(), v }
      return v
    } catch (e) {
      return { conectado: false, plan: null, detalle: tr('No se pudo leer Antigravity: {motivo}', { motivo: e instanceof Error ? e.message : String(e) }), accion: null }
    }
  }

  async function modelos(): Promise<ModeloProveedor[]> {
    if (cacheModelos && ahora() - cacheModelos.en < 300_000) return cacheModelos.v
    const bin = resolver()
    if (!bin) return []
    const r = await correr(bin, ['models'], 30_000)
    if (r.agotado) throw new Error(tr('Antigravity no respondió a tiempo (agy models).'))
    if (r.codigo !== 0) throw new Error(tr('agy models falló: {motivo}', { motivo: (r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 160) || tr('sin detalle') }))
    const v = parsearModelos(r.stdout)
    if (v.length) cacheModelos = { en: ahora(), v }
    return v
  }

  // `cuenta` = el espacio del chat donde corren sus modelos (chat-runtime/antigravity-turno.ts).
  return { id: 'antigravity', harness: 'antigravity', etiqueta: 'Antigravity', cuenta: 'antigravity', facturacion: 'suscripcion', estado, modelos }
}

export const antigravity: FuenteProveedor = crearFuenteAntigravity()
