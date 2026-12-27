/**
 * Rutas `/google/*` del daemon de la edición cliente (16 dic 2026; contrato `google-contrato.md` v1).
 * Solo la app: el pase de agente no las abre (cofre.ts › rutaSoloApp niega todo lo que no está en su lista).
 * `conectar` y `credencial` exigen además el secreto de confirmar: son gestos de la persona.
 * Excepción (18 dic 2026): `POST /google/agente`, la lectura del chat, sí la abre el pase (la usa el MCP `google`,
 * hijo del CLI). Solo lee, con los permisos ya concedidos, y nunca devuelve tokens; «Pausar todo» la frena.
 */
import { tr } from '../../i18n/tr.js'
import { abrirPuertoLocal, ConexionGoogle, type Dependencias } from './conexion.js'
import { detalleParaAgente } from './lectura.js'
import { googleMcpConfig } from './mcp-config.js'

export interface Respuesta { status: number; cuerpo: unknown }

let unica: ConexionGoogle | null = null

/** La conexión del daemon (una por proceso). */
export async function conexionGoogle(): Promise<ConexionGoogle> {
  if (unica) return unica
  const { binarioGog } = await import('../now-fuentes.js')
  const deps: Dependencias = {
    dirConfig: () => process.env.ARBRAIN_CONFIG_DIR,
    rutaEditor: () => process.env.ARBRAIN_GOOGLE_EDITOR,
    fetch: (url, init) => fetch(url, init),
    ahora: () => Date.now(),
    gogInstalado: () => binarioGog() !== null,
    abrirPuerto: abrirPuertoLocal,
    plazoFlujoMs: 10 * 60_000,
    puenteAgente: () => googleMcpConfig() !== null,
  }
  unica = new ConexionGoogle(deps)
  return unica
}

export async function atenderGoogle(metodo: string | undefined, ruta: string, cuerpo: Record<string, unknown>, ctx: { secretoApp: boolean; conexion?: ConexionGoogle; pausado?: () => boolean }): Promise<Respuesta | null> {
  if (!ruta.startsWith('/google/')) return null
  const c = ctx.conexion ?? await conexionGoogle()
  const soloPersona = { status: 403, cuerpo: { code: 'solo_persona', error: tr('Solo la persona, desde la app, puede conectar Google.') } }
  if (metodo === 'GET' && ruta === '/google/estado') return { status: 200, cuerpo: c.estado() }
  if (metodo !== 'POST') return { status: 405, cuerpo: { error: tr('Método no permitido.') } }
  switch (ruta) {
    case '/google/conectar': return ctx.secretoApp ? await c.conectar(cuerpo.permisos) : soloPersona
    case '/google/cancelar': return { status: 200, cuerpo: c.cancelar() }
    case '/google/probar': return { status: 200, cuerpo: await c.probar(cuerpo.servicio) }
    case '/google/desconectar': return { status: 200, cuerpo: await c.desconectar(cuerpo.permisos) }
    case '/google/credencial': return ctx.secretoApp ? await c.credencial(cuerpo) : soloPersona
    case '/google/agente': {
      const herramienta = typeof cuerpo.herramienta === 'string' ? cuerpo.herramienta.slice(0, 64) : '?'
      if (ctx.pausado?.()) return { status: 200, cuerpo: { ok: false, herramienta, code: 'pausado', detalle: detalleParaAgente('pausado') } }
      return { status: 200, cuerpo: await c.agente(cuerpo.herramienta, cuerpo.args) }
    }
    default: return { status: 404, cuerpo: { error: tr('Ruta de Google desconocida.') } }
  }
}
