/**
 * Modo servidor (21 oct 2026; docs/builds/modo-servidor-2026-10-21/REPORTE.md). La edición cliente corriendo desde el
 * código con `npm run servidor` (`scripts/servidor.mjs`), sin la app de escritorio: el supervisor hace el papel de
 * Tauri y la persona entra por su navegador.
 *
 *   - Servidor: `ARBRAIN_MODO_SERVIDOR=1` (lo fija el supervisor al lanzar Next) y `ARBRAIN_SERVIDOR_CONTROL`
 *     (`http://127.0.0.1:<puerto>`, el control local del supervisor: pases de entrada y llaves).
 *   - Navegador: `NEXT_PUBLIC_ARBRAIN_MODO_SERVIDOR=1`, horneado al compilar con `npm run servidor`. La app de escritorio y
 *     la instalación de Daniel se compilan sin él: para ellas nada cambia.
 *
 * Sesión: la misma cookie de la app (`arbrain_escritorio`). En modo servidor `ARBRAIN_DESKTOP_SECRET` es la contraseña de
 * la persona (persistente en su carpeta de datos) y la cookie lleva un token DERIVADO de ella (`tokenSesionServidor` en
 * desktop-auth.ts, M2 de la noche de seguridad 21→22 oct), nunca la contraseña. Desde el 27 nov 2026 dura 400 días y se
 * renueva sola con el uso (`renuevaSesion`): mientras el teléfono la use, no vuelve a pedir código.
 * Puro (sin node:*): lo importan rutas, la página de entrada y pruebas.
 */
import { esEdicionCliente } from './edicion'

type Env = Record<string, string | undefined>

/** Horneado al construir (referencia literal para que Next la reemplace en el bundle del navegador). */
const HORNEADO = (process.env.NEXT_PUBLIC_ARBRAIN_MODO_SERVIDOR ?? '').trim()

/** ¿Esta web corre en modo servidor? Solo existe dentro de la edición cliente. */
export function esModoServidor(env: Env = process.env): boolean {
  if (!esEdicionCliente(env)) return false
  return HORNEADO === '1' || (env.ARBRAIN_MODO_SERVIDOR ?? '').trim() === '1'
}

/** URL del control del supervisor, solo si es loopback literal (nunca se manda el token a otro lado). */
export function urlControl(env: Env = process.env): string | null {
  const u = (env.ARBRAIN_SERVIDOR_CONTROL ?? '').trim()
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(u) ? u : null
}

/**
 * 400 días (27 nov 2026, Daniel: «no 30 días, porque añade fricción»): el tope que respetan Chrome y Safari para una
 * cookie (RFC 6265bis recorta cualquier Max-Age mayor). Con la renovación deslizante del proxy, en la práctica es
 * permanente mientras se use; para cortarla, Ajustes › Teléfono › «Cerrar sesión en todos» (sube la generación).
 */
export const DURACION_SESION_S = 400 * 24 * 60 * 60

/**
 * ¿Esta petición renueva la cookie? Solo una página que se abre (navegación del navegador o del ícono de la pantalla de
 * inicio) o un cambio de página dentro de la app (petición RSC de Next), por GET y ya con sesión válida. Las llamadas a
 * `/api/` no: son muchas por minuto y no hace falta reescribir la cookie en cada una. Pura (tests/servidor/sesion-deslizante.test.ts).
 */
export function renuevaSesion(p: { metodo: string; ruta: string; conSesion: boolean; secFetchMode?: string | null; secFetchDest?: string | null; rsc?: string | null; accept?: string | null }): boolean {
  if (!p.conSesion || (p.metodo !== 'GET' && p.metodo !== 'HEAD')) return false
  if (p.ruta.startsWith('/api/') || p.ruta.startsWith('/_next/') || /\.[a-z0-9]{1,8}$/i.test(p.ruta)) return false
  if (p.rsc === '1') return true
  if (p.secFetchMode === 'navigate' || p.secFetchDest === 'document') return true
  // Navegadores sin Sec-Fetch-* (iOS < 16.4): una petición que pide HTML es una página.
  return !p.secFetchMode && !p.secFetchDest && (p.accept ?? '').includes('text/html')
}

/**
 * Cookie de sesión del modo servidor: HttpOnly, SameSite=Strict, 400 días, solo esta web (host-only). `segura` (el
 * teléfono por HTTPS de Tailscale, 23 oct 2026) agrega `Secure`: el navegador nunca la manda en claro.
 */
export function cookieSesion(nombre: string, valor: string, segura = false): string {
  return `${nombre}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DURACION_SESION_S}${segura ? '; Secure' : ''}`
}

/** Pase de un solo uso que da el supervisor al abrir el navegador: 64 hex. */
export const paseValido = (p: string | null | undefined): p is string => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p)

/**
 * Freno contra adivinar la contraseña (en memoria, por proceso): 10 intentos fallidos por minuto y luego 429 hasta
 * que pase el minuto. Con ~158 bits de contraseña es cinturón y tirantes. `ahora` para pruebas.
 */
export function crearFreno(maximo = 10, ventanaMs = 60_000) {
  let fallos: number[] = []
  return {
    bloqueado(ahora = Date.now()) {
      fallos = fallos.filter((t) => ahora - t < ventanaMs)
      return fallos.length >= maximo
    },
    fallo(ahora = Date.now()) { fallos.push(ahora) },
  }
}

/**
 * ¿Puede este POST de `/api/desktop/entrar` intentar la contraseña? Sin Origin (curl, navegadores viejos) sí; con Origin,
 * solo si su host es el de esta web. `Origin: null` (iframe con sandbox, `data:`, un HTML abierto como archivo) no
 * (v0.2.2, Bajo 1): antes pasaba y cualquier página podía quemar los 10 intentos por minuto y dejar fuera a la persona.
 * El formulario legítimo vive en /sin-sesion, que sirve `Referrer-Policy: strict-origin-when-cross-origin`, así que el
 * navegador manda su Origin real y no `null`.
 */
export function origenDeEntrada(origen: string | null, host: string | null): boolean {
  if (origen === null || origen === '') return true
  if (origen === 'null') return false
  try { return new URL(origen).host === host } catch { return false }
}

/** Comandos de la app de escritorio que el modo servidor atiende por HTTP (puente de features/primer-arranque/lib/llaves.ts). */
export const COMANDOS_SERVIDOR = ['llaves_estado', 'llave_guardar', 'llave_borrar', 'daemon_estado', 'daemon_reiniciar'] as const
export type ComandoServidor = (typeof COMANDOS_SERVIDOR)[number]

/** Ruta del control del supervisor para cada comando (`/api/llaves/servidor/<accion>` la reenvía). */
export const ACCIONES: Record<string, { metodo: 'GET' | 'POST'; control: string }> = {
  estado: { metodo: 'GET', control: '/llaves' },
  guardar: { metodo: 'POST', control: '/llaves/guardar' },
  borrar: { metodo: 'POST', control: '/llaves/borrar' },
  daemon: { metodo: 'GET', control: '/daemon' },
  reiniciar: { metodo: 'POST', control: '/daemon/reiniciar' },
}

export const ACCION_DE_COMANDO: Record<ComandoServidor, string> = {
  llaves_estado: 'estado',
  llave_guardar: 'guardar',
  llave_borrar: 'borrar',
  daemon_estado: 'daemon',
  daemon_reiniciar: 'reiniciar',
}
