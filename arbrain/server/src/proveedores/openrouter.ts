/**
 * Proveedores por uso del selector (11 dic 2026): OpenRouter (Codex como arnés, una llave) y el espacio sin filtro.
 * Se pagan por token, así que van aparte y rotulados así. Qué modelos salen lo deciden los interruptores de
 * Configuración → Modelos; existencia y precio, el catálogo vivo de OpenRouter (modelos/catalogo.ts).
 */
import { catalogoPublico, rutaDeEntrada, CATALOGO, type ConsultaOpenRouter } from '../modelos/catalogo.js'
import { tr } from '../i18n/tr.js'
import type { EstadoProveedor, FuenteProveedor, ModeloProveedor } from './tipos.js'

/** Lo que el selector necesita además del contrato: dónde corre cada modelo y cuánto cuesta. */
export interface ModeloPorUso extends ModeloProveedor { espacio: string; precio: { entrada: number | null; salida: number | null } | null }

export interface EntornoPorUso {
  openrouter: () => Promise<ConsultaOpenRouter>
  habilitados: () => string[]
  /** Pruebas: fija llave y motor; por defecto, los del .env. */
  motorApi?: boolean
  llave?: boolean
  abliterated?: { modelo: string; motivo: string | null }
}

async function leer(env: EntornoPorUso) {
  return catalogoPublico({ openrouter: await env.openrouter(), habilitados: env.habilitados(), resolverClaude: () => null,
    ...(env.motorApi !== undefined ? { motorApi: env.motorApi } : {}), ...(env.llave !== undefined ? { llave: env.llave } : {}),
    ...(env.abliterated ? { abliterated: env.abliterated } : {}) })
}

export function fuenteOpenRouter(env: EntornoPorUso): FuenteProveedor & { modelos(): Promise<ModeloPorUso[]> } {
  return {
    id: 'openrouter',
    harness: 'codex',
    etiqueta: 'OpenRouter',
    facturacion: 'por-uso',
    async estado(): Promise<EstadoProveedor> {
      const c = await leer(env)
      const rutas = c.modelos.filter(m => m.via === 'openrouter')
      if (c.errorOpenRouter && rutas.every(m => !m.disponible)) return { conectado: false, detalle: tr('No se pudo consultar OpenRouter: {error}', { error: c.errorOpenRouter }) }
      // Todas las rutas comparten llave y motor: si ninguna está disponible, el primer motivo es el de todas.
      const bloqueo = rutas.length && rutas.every(m => !m.disponible) ? rutas[0].motivo : null
      if (bloqueo) return { conectado: false, detalle: bloqueo }
      return { conectado: true, plan: tr('Pago por uso'), detalle: tr('Cada mensaje se cobra por token a tu llave de OpenRouter.') }
    },
    async modelos(): Promise<ModeloPorUso[]> {
      const c = await leer(env)
      return c.modelos.filter(m => m.via === 'openrouter' && m.habilitado && m.disponible).map(m => {
        const ruta = rutaDeEntrada(CATALOGO.find(e => e.id === m.id)!)
        const niveles = ruta?.codex?.razonamiento?.niveles ?? ruta?.capacidades.esfuerzos ?? []
        return {
          id: m.id,
          nombre: m.nombre,
          descripcion: `${m.laboratorio} · ${m.descripcion}`,
          esfuerzos: [...niveles],
          esfuerzoDefault: ruta?.codex?.razonamiento?.porDefecto ?? (niveles.includes('medium') ? 'medium' : niveles[0] ?? null),
          ventana: ruta?.capacidades.contexto ?? null,
          espacio: m.cuenta,
          precio: m.openrouter.precio,
        }
      })
    },
  }
}

export function fuenteSinFiltro(env: EntornoPorUso): FuenteProveedor & { modelos(): Promise<ModeloPorUso[]> } {
  const fila = async () => (await leer(env)).modelos.find(m => m.via === 'abliterated')
  return {
    id: 'sin-filtro',
    harness: 'claude',
    etiqueta: tr('Sin filtro'),
    cuenta: 'abliterated',
    facturacion: 'por-uso',
    async estado(): Promise<EstadoProveedor> {
      const m = await fila()
      if (!m) return { conectado: false, detalle: tr('Este espacio no existe en esta instalación.') }
      return m.disponible ? { conectado: true, plan: tr('Pago por uso'), detalle: tr('No es Claude: DeepSeek sin filtro con los frenos del código.') } : { conectado: false, detalle: m.motivo }
    },
    async modelos(): Promise<ModeloPorUso[]> {
      const m = await fila()
      if (!m?.disponible) return []
      return [{ id: m.id, nombre: m.nombre, descripcion: m.descripcion, esfuerzos: [], esfuerzoDefault: null, ventana: null, espacio: m.cuenta, precio: m.openrouter.precio }]
    },
  }
}
