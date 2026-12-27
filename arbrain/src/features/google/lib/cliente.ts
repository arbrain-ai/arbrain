/**
 * El único puente de la pantalla «Conectar Google» con su servidor (16 dic 2026). La API la define el carril del
 * servidor (contrato en el encargo «Google flujo»); si cambia una ruta o un campo, se ajusta aquí y nada más. Todo lo que
 * llega se normaliza: un campo raro vale como ausente, nunca como «conectado».
 *
 * Nada de esto toca tokens: el servidor los guarda en su carpeta local protegida. La llave de la app propia
 * (`client_secret_….json`) va del selector de archivos directo al servidor local, nunca al chat ni al navegador web.
 */
import { esIdPermiso, type IdPermiso, type Servicio } from './permisos'
import type { ErrorServidor } from './errores'
import type { EstadoConexion, EstadoGoogle, OrigenApp, PermisoEstado, ResumenPrueba, UltimaPrueba } from './recorrido'

export const BASE_GOOGLE = '/api/google'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>
type Obj = Record<string, unknown>

const ids = (x: unknown): IdPermiso[] => (Array.isArray(x) ? x.filter(esIdPermiso) : [])
const texto = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)
const obj = (x: unknown): Obj | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 0)
const fecha = (v: unknown): number | null => { const t = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null }
const ESTADOS: ReadonlySet<string> = new Set(['desconectado', 'conectando', 'conectado', 'scope_insuficiente', 'expirado', 'revocado', 'error'])
const estadoConexion = (x: unknown): EstadoConexion => (typeof x === 'string' && ESTADOS.has(x) ? x as EstadoConexion : 'desconectado')
/** Un permiso vigente: concedido y sin vencer, sin revocar ni desmarcar en Google. */
const vigente = (p: PermisoEstado) => p.concedido && (p.estado === 'conectado' || p.estado === 'conectando')

/** El `code` de una respuesta de error, venga como `{ code }`, `{ error: { code } }` o el `{ error: '…', code }` de `alDaemon`. */
export function normalizarError(x: unknown): ErrorServidor | null {
  if (typeof x === 'string') return x ? { code: x } : null
  const o = obj(x)
  if (!o) return null
  const interno = obj(o.error)
  if (interno) return normalizarError(interno)
  const code = texto(o.code)
  if (!code) return null
  return { code: code === 'sin_daemon' ? 'sin_servidor' : code, detalle: texto(o.detalle) ?? texto(o.mensaje), api: texto(o.api), proyecto: texto(o.proyecto) }
}

export function normalizarResumen(s: Servicio, x: unknown): ResumenPrueba | null {
  const o = obj(x)
  if (!o) return null
  if (s === 'calendar') return { servicio: 'calendar', calendarios: num(o.calendarios), eventosProximos7d: num(o.eventosProximos7d) }
  if (s === 'drive') return { servicio: 'drive', archivosVisibles: num(o.archivosVisibles), alcance: o.alcance === 'todo' ? 'todo' : 'archivos' }
  return { servicio: 'gmail', mensajes: num(o.mensajes), hilos: num(o.hilos) }
}

export function normalizarPrueba(s: Servicio, x: unknown): UltimaPrueba | null {
  const o = obj(x)
  if (!o) return null
  const en = texto(o.en)
  if (o.ok === true) {
    const resumen = normalizarResumen(s, o.resumen)
    return resumen ? { ok: true, en, resumen } : { ok: false, en, error: { code: 'google' } }
  }
  return { ok: false, en, error: normalizarError(o) ?? { code: 'google' } }
}

/** Contrato v1 › `GET /google/estado`. Lo que falte o venga raro cuenta como «no conectado». */
export function normalizarEstado(x: unknown): EstadoGoogle {
  const o = obj(x) ?? {}
  const app: OrigenApp = o.cliente === 'editor' || o.cliente === 'propio' ? o.cliente : 'falta'
  const permisos: PermisoEstado[] = (Array.isArray(o.permisos) ? o.permisos : []).flatMap((p) => {
    const q = obj(p)
    return q && esIdPermiso(q.id) ? [{ id: q.id, concedido: q.concedido === true, estado: estadoConexion(q.estado), aviso: texto(q.aviso) }] : []
  })
  const servicios: EstadoGoogle['servicios'] = {}
  const so = obj(o.servicios)
  for (const s of ['calendar', 'drive', 'gmail'] as const) {
    const v = obj(so?.[s])
    if (v) servicios[s] = { estado: estadoConexion(v.estado), ultimaPrueba: normalizarPrueba(s, v.ultimaPrueba) }
  }
  const p = obj(o.pendiente)
  return {
    disponible: o.disponible !== false,
    app,
    proyecto: texto(o.proyecto),
    cuenta: texto(o.cuenta),
    permisos,
    concedidos: permisos.filter(vigente).map((q) => q.id),
    servicios,
    pendiente: p ? { permisos: ids(p.permisos), desde: fecha(p.desde) ?? Date.now(), expira: fecha(p.expira) } : null,
    error: normalizarError(o.error),
    modoPrueba: obj(o.verificacion)?.modo === 'prueba',
    agente: obj(o.agente)?.disponible === true,
  }
}

export class ErrorGoogle extends Error {
  constructor(public info: ErrorServidor) { super(info.code) }
}

export function crearCliente(f: Fetch = (i, init) => fetch(i, init), base = BASE_GOOGLE) {
  async function pedir(ruta: string, init?: RequestInit): Promise<Obj> {
    let r: Response
    try { r = await f(`${base}${ruta}`, { cache: 'no-store', ...init }) } catch { throw new ErrorGoogle({ code: 'sin_servidor' }) }
    const j = obj(await r.json().catch(() => null)) ?? {}
    if (r.status === 404 && !j.code) throw new ErrorGoogle({ code: 'no_disponible' })
    if (!r.ok || j.ok === false) throw new ErrorGoogle(normalizarError(j) ?? { code: r.status >= 500 ? 'sin_servidor' : 'google' })
    return j
  }
  const post = (ruta: string, cuerpo: unknown) => pedir(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}) })

  return {
    async estado(): Promise<EstadoGoogle> {
      try { return normalizarEstado(await pedir('/estado')) } catch (e) {
        if (e instanceof ErrorGoogle && e.info.code === 'no_disponible') return { ...normalizarEstado({}), disponible: false }
        throw e
      }
    },
    /**
     * Abre el permiso: la URL de Google que la pantalla abre en el navegador del sistema (nunca en un iframe). `url: null`
     * = todo lo pedido ya estaba concedido. Solo se aceptan URLs de accounts.google.com.
     */
    async conectar(permisos: IdPermiso[]): Promise<{ url: string | null }> {
      const j = await post('/conectar', { permisos })
      if (j.url === null || j.url === undefined) return { url: null }
      const url = texto(j.url)
      if (!url || !/^https:\/\/accounts\.google\.com\//.test(url)) throw new ErrorGoogle({ code: 'google' })
      return { url }
    },
    cancelar: () => post('/cancelar', {}).then(() => undefined),
    /** Lectura mínima de Google: cifras, nunca contenido. Un fallo de Google vuelve como prueba fallida, no como excepción. */
    async probar(servicio: Servicio): Promise<UltimaPrueba> {
      try {
        const j = await post('/probar', { servicio })
        return normalizarPrueba(servicio, j) ?? { ok: false, en: null, error: { code: 'google' } }
      } catch (e) {
        if (e instanceof ErrorGoogle) return { ok: false, en: null, error: e.info }
        throw e
      }
    },
    /** La llave de la app propia: el contenido del `client_secret_….json` tal cual, sin guardarlo en ningún otro lado. */
    async credencial(contenido: string): Promise<{ proyecto: string | null }> {
      const j = await post('/credencial', { json: contenido })
      return { proyecto: texto(j.proyecto) }
    },
    /** Sin permisos = todo (revoca en Google). Con permisos = solo esos; `nota` dice si Google conserva la autorización. */
    async desconectar(permisos?: IdPermiso[]): Promise<{ nota: string | null; estado: EstadoGoogle | null }> {
      const j = await post('/desconectar', permisos ? { permisos } : {})
      return { nota: texto(j.nota), estado: obj(j.estado) ? normalizarEstado(j.estado) : null }
    },
  }
}

export type ClienteGoogle = ReturnType<typeof crearCliente>

/**
 * Revisión local del archivo antes de mandarlo: ¿es una llave de «App de escritorio» de Google? Evita subir el archivo
 * equivocado (la llave de una cuenta de servicio, un cliente web). No valida vigencia: eso lo dice Google.
 */
export function revisarArchivoLlave(nombre: string, contenido: string): { ok: true; proyecto: string | null } | { ok: false; code: 'credencial_invalida' | 'redirect_uri_mismatch' } {
  if (contenido.length > 64 * 1024 || !/\.json$/i.test(nombre)) return { ok: false, code: 'credencial_invalida' }
  let j: Record<string, unknown>
  try { j = JSON.parse(contenido) as Record<string, unknown> } catch { return { ok: false, code: 'credencial_invalida' } }
  if (j.web) return { ok: false, code: 'redirect_uri_mismatch' }
  const i = j.installed as Record<string, unknown> | undefined
  if (!i || typeof i.client_id !== 'string' || !/\.apps\.googleusercontent\.com$/.test(i.client_id)) return { ok: false, code: 'credencial_invalida' }
  return { ok: true, proyecto: texto(i.project_id) }
}
