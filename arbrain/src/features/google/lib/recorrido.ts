/**
 * El recorrido de «Conectar Google» (16 dic 2026): en qué paso va la persona, derivado SOLO de lo que dice su servidor
 * (estado) y de las pruebas reales. Ninguna conexión se declara por un clic: un servicio está «listo» cuando su prueba
 * trajo algo de Google. La reanudación guarda en el navegador lo mínimo (lo que eligió y en qué paso de la app propia
 * iba), nunca tokens, correos ni el archivo de la llave. Módulo puro.
 */
import { esIdPermiso, PERMISOS, serviciosDe, servicioDe, type IdPermiso, type Servicio } from './permisos'
import type { ErrorServidor } from './errores'

/** Quién pone la app de Google (cliente OAuth): el editor de Arbrain, la propia persona, o todavía nadie (contrato v1 › `cliente`). */
export type OrigenApp = 'editor' | 'propio' | 'falta'

/** `permisos[].estado` y `servicios.<s>.estado` del contrato v1. */
export type EstadoConexion = 'desconectado' | 'conectando' | 'conectado' | 'scope_insuficiente' | 'expirado' | 'revocado' | 'error'

/** Solo cifras, nunca contenido (contrato v1 › `POST /google/probar`). */
export type ResumenPrueba =
  | { servicio: 'calendar'; calendarios: number; eventosProximos7d: number }
  | { servicio: 'drive'; archivosVisibles: number; alcance: 'archivos' | 'todo' }
  | { servicio: 'gmail'; mensajes: number; hilos: number }

export type UltimaPrueba = { ok: true; en: string | null; resumen: ResumenPrueba } | { ok: false; en: string | null; error: ErrorServidor }

export interface PermisoEstado { id: IdPermiso; concedido: boolean; estado: EstadoConexion; aviso: string | null }

export interface EstadoGoogle {
  /** El servidor contesta y sabe de Google. `false` = versión sin esta función. */
  disponible: boolean
  app: OrigenApp
  /** Proyecto de Google de la app propia (para enlaces directos). */
  proyecto: string | null
  cuenta: string | null
  permisos: PermisoEstado[]
  concedidos: IdPermiso[]
  servicios: Partial<Record<Servicio, { estado: EstadoConexion; ultimaPrueba: UltimaPrueba | null }>>
  /** Hay un permiso abierto en el navegador esperando a Google. */
  pendiente: { permisos: IdPermiso[]; desde: number; expira: number | null } | null
  error: ErrorServidor | null
  /** La app de Google en modo prueba caduca el permiso a los 7 días (solo pasa con la app propia sin publicar). */
  modoPrueba: boolean
  /**
   * El chat de Levy ya puede usar esta conexión (petición aditiva al contrato v1: `agente.disponible`). El v1 no lo trae
   * («acceso de agentes: fase posterior»), así que por omisión es `false` y la pantalla no promete «pruébalo en el chat».
   */
  agente: boolean
}

/** Una prueba que la pantalla tiene en curso o acaba de recibir; pisa a la `ultimaPrueba` del estado. */
export type Prueba = { estado: 'probando' } | { estado: 'hecha'; prueba: UltimaPrueba }

export type Paso = 'cargando' | 'no_disponible' | 'app' | 'elegir' | 'esperando' | 'comprobando' | 'listo'

/** Tras esto esperando a Google sin respuesta, el recorrido se da por agotado (lo confirma el servidor con `tiempo_agotado`). */
export const ESPERA_MAX_MS = 10 * 60_000

/** La prueba vigente de un servicio: la de la pantalla si hay, si no la última del servidor. */
export function pruebaDe(s: Servicio, e: EstadoGoogle | null, locales: Partial<Record<Servicio, Prueba>>): Prueba | null {
  const l = locales[s]
  if (l) return l
  const u = e?.servicios[s]?.ultimaPrueba
  return u ? { estado: 'hecha', prueba: u } : null
}

const estaListo = (p: Prueba | null) => p?.estado === 'hecha' && p.prueba.ok

/** Servicios con al menos un permiso concedido y vigente. */
export function serviciosConcedidos(e: EstadoGoogle | null): Servicio[] {
  return e ? serviciosDe(e.concedidos) : []
}

/**
 * El paso, solo con datos del servidor: «listo» exige que cada servicio concedido tenga su prueba en verde (contrato v1,
 * regla 7). Un clic, un token o un «conectando» nunca bastan.
 */
export function pasoActual(e: EstadoGoogle | null, locales: Partial<Record<Servicio, Prueba>>): Paso {
  if (!e) return 'cargando'
  if (!e.disponible) return 'no_disponible'
  if (e.pendiente) return 'esperando'
  const servicios = serviciosConcedidos(e)
  if (!servicios.length) return e.app === 'falta' ? 'app' : 'elegir'
  return servicios.every((s) => estaListo(pruebaDe(s, e, locales))) ? 'listo' : 'comprobando'
}

export type EstadoServicio = 'sin_pedir' | 'no_concedido' | 'reconectar' | 'esperando' | 'probando' | 'listo' | 'fallo' | 'sin_probar'

/**
 * Cómo está cada servicio. `no_concedido`: se pidió y Google no lo dio (la persona desmarcó la casilla en la pantalla de
 * Google, `scope_insuficiente`): es acceso parcial, no un error. `reconectar`: el permiso venció o lo quitaron.
 */
export function estadoServicio(s: Servicio, e: EstadoGoogle | null, locales: Partial<Record<Servicio, Prueba>>, pedidos: readonly IdPermiso[] = []): EstadoServicio {
  if (!e) return 'sin_pedir'
  if (e.pendiente?.permisos.some((p) => servicioDe(p) === s)) return 'esperando'
  const delServicio = e.permisos.filter((p) => servicioDe(p.id) === s)
  const concedido = e.concedidos.some((p) => servicioDe(p) === s)
  if (!concedido) {
    if (delServicio.some((p) => p.estado === 'expirado' || p.estado === 'revocado')) return 'reconectar'
    // Parcial de verdad: Google dio algo del mismo intento. Un «no» entero (access_denied) deja todo «sin conectar».
    const parcial = e.concedidos.length > 0 && pedidos.some((p) => servicioDe(p) === s)
    if (delServicio.some((p) => p.estado === 'scope_insuficiente') || parcial) return 'no_concedido'
    return 'sin_pedir'
  }
  const p = pruebaDe(s, e, locales)
  if (!p) return 'sin_probar'
  if (p.estado === 'probando') return 'probando'
  return p.prueba.ok ? 'listo' : 'fallo'
}

/** Los avisos del servidor que van ANTES de abrir el navegador (contrato v1: «no se oculta ni se rodea»), sin repetir. */
export function avisosAntes(e: EstadoGoogle | null, permisos: readonly IdPermiso[]): string[] {
  if (!e) return []
  return [...new Set(e.permisos.filter((p) => permisos.includes(p.id) && p.aviso).map((p) => p.aviso!))]
}

/** Permisos pedidos que Google no concedió (acceso parcial). */
export function noConcedidos(pedidos: readonly IdPermiso[], concedidos: readonly IdPermiso[]): IdPermiso[] {
  return pedidos.filter((p) => !concedidos.includes(p))
}

// ── Reanudación ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const CLAVE_RECORRIDO = 'arbrain.google.recorrido.v1'
/** Pasos de «tu app de Google» (cliente propio). */
export const PASOS_APP = 5
/** Un recorrido guardado de hace más de esto se descarta (Google y la persona ya cambiaron). */
export const VIGENCIA_RECORRIDO_MS = 14 * 24 * 3600_000

export interface Recorrido {
  /** Lo que eligió (para no volver a preguntarlo al regresar). */
  seleccion: IdPermiso[]
  /** Permisos que confirmó aparte (los que pueden enviar). */
  confirmados: IdPermiso[]
  /** Lo que pidió en el último intento (para distinguir acceso parcial). */
  pedidos: IdPermiso[]
  /** Pasos de la app propia ya hechos (0…PASOS_APP). */
  appHechos: number
  guardado: number
}

const listaIds = (x: unknown): IdPermiso[] => (Array.isArray(x) ? PERMISOS.map((p) => p.id).filter((id) => x.some((y) => y === id && esIdPermiso(y))) : [])

/** Lee lo guardado; cualquier cosa rara o vieja vale como «sin recorrido». */
export function leerRecorrido(crudo: string | null | undefined, ahora = Date.now()): Recorrido | null {
  if (!crudo) return null
  try {
    const j = JSON.parse(crudo) as Record<string, unknown>
    const guardado = typeof j.guardado === 'number' ? j.guardado : 0
    if (!guardado || ahora - guardado > VIGENCIA_RECORRIDO_MS || guardado > ahora + 60_000) return null
    const appHechos = typeof j.appHechos === 'number' && Number.isInteger(j.appHechos) ? Math.max(0, Math.min(PASOS_APP, j.appHechos)) : 0
    return { seleccion: listaIds(j.seleccion), confirmados: listaIds(j.confirmados), pedidos: listaIds(j.pedidos), appHechos, guardado }
  } catch { return null }
}

export function escribirRecorrido(r: Omit<Recorrido, 'guardado'>, ahora = Date.now()): string {
  return JSON.stringify({ seleccion: listaIds(r.seleccion), confirmados: listaIds(r.confirmados), pedidos: listaIds(r.pedidos), appHechos: r.appHechos, guardado: ahora })
}

/** ¿Hay algo que retomar? (Para el aviso «Sigues donde lo dejaste».) */
export const hayQueRetomar = (r: Recorrido | null, e: EstadoGoogle | null) => !!r && !!e && !e.pendiente && !e.concedidos.length && (r.appHechos > 0 || r.pedidos.length > 0)

// ── Conteo de pasos (lo que la persona hace con sus manos) ────────────────────────────────────────────────────────────

/**
 * Las acciones de la persona en cada camino, contadas desde «Ajustes › Google» abierto hasta ver su primera utilidad.
 * `nuestras` las mide la prueba de interfaz (scripts/qa/capturas-google.mjs); las de Google son estimadas, porque su
 * pantalla cambia según la cuenta: elegir cuenta, revisar casillas y «Continuar» (más «Configuración avanzada» › «Ir a…»
 * cuando la app es propia y no está verificada).
 */
export const PASOS_CAMINO = {
  editor: { nuestras: 1, google: 3 },
  propio: { nuestras: 1 + PASOS_APP, google: 5 },
} as const
