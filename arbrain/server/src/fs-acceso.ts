/**
 * Qué puede leer `/fs/*` del daemon (seguridad para clientes, 10 oct 2026; AUDITORIA I6).
 *
 * Instalación de Daniel: igual que siempre, cualquier ruta real dentro de $HOME.
 * Edición cliente: solo dentro del workspace de Arbrain y nunca secretos (.env, llaves, llaveros, bases), aunque
 * estén dentro del workspace. Así un token del daemon filtrado no se vuelve lectura de todo el disco.
 *
 * Windows: la misma regla con las trampas de NTFS: mayúsculas que no distinguen, `\\?\` y `\\server\share`,
 * separadores mixtos, `archivo:stream` (flujo alterno), puntos y espacios finales que Windows descarta (`.env.` es `.env`),
 * nombres cortos 8.3 (`ENV~1`) y nombres de dispositivo (`CON`, `NUL`, `COM1`).
 */
import { realpathSync } from 'node:fs'
import { basename, join, sep, win32 } from 'node:path'

/** Rutas que nunca se sirven en la edición cliente (por segmento o por nombre de archivo). */
const CARPETAS_SECRETAS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.config/gcloud', 'keychains', '.password-store', 'store'])
const ARCHIVO_SECRETO = /^(\.env(\..+)?|\.mcp\.json|\.netrc|\.npmrc|\.pypirc|credentials(\.json)?|id_(rsa|ed25519|ecdsa|dsa)(\.pub)?|.*\.(pem|p12|pfx|key|keychain-db|db|sqlite3?)(-wal|-shm)?)$/i
const DISPOSITIVO = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(\..*)?$/i
const NOMBRE_CORTO = /^[^.]{1,6}~\d{1,6}(\.[^.]{0,3})?$/

/** Windows: `\\?\C:\x` y `\\?\UNC\srv\sh\x` pasan a su forma normal, con `\` y sin `.`/`..`. */
export function normalizarRutaWindows(ruta: string): string {
  const sinPrefijo = ruta.replace(/^[\\/]{2}\?[\\/]UNC[\\/]/i, '\\\\').replace(/^[\\/]{2}\?[\\/]/, '')
  return win32.normalize(sinPrefijo)
}

/** Windows: un segmento tal como lo resuelve el sistema (sin flujo alterno ni puntos/espacios finales). */
const segmentoEfectivo = (p: string) => p.replace(/:.*$/, '').replace(/[. ]+$/, '')

/** Windows: ¿alguna parte de la ruta es un dispositivo, un nombre corto 8.3 o un espacio de nombres especial? */
export function rutaWindowsAmbigua(ruta: string): boolean {
  if (/^[\\/]{2}\.[\\/]/.test(ruta)) return true
  return normalizarRutaWindows(ruta).split('\\').some((p, i) => {
    if (i === 0 && /^[A-Za-z]:$/.test(p)) return false
    const s = segmentoEfectivo(p)
    return DISPOSITIVO.test(s) || NOMBRE_CORTO.test(s)
  })
}

export function rutaSecreta(real: string, plataforma: NodeJS.Platform = process.platform): boolean {
  const win = plataforma === 'win32'
  // Windows y POSIX: los dos separadores (la guardia también recibe rutas escritas por el modelo).
  const partes = (win ? normalizarRutaWindows(real) : real).split(/[\\/]/).map(p => win ? segmentoEfectivo(p) : p)
  const nombre = win ? partes[partes.length - 1] ?? '' : basename(real)
  if (ARCHIVO_SECRETO.test(nombre) && !/\.example$/i.test(nombre)) return true
  const bajas = partes.map(p => p.toLowerCase())
  return bajas.some((p, i) => CARPETAS_SECRETAS.has(p) || CARPETAS_SECRETAS.has(`${p}/${bajas[i + 1] ?? ''}`))
}

/** `real` ya pasó por realpath. Devuelve el motivo del rechazo o null si se puede servir. */
export function motivoFsRechazo(real: string, op: { home: string; cliente: boolean; workspace: string; plataforma?: NodeJS.Platform }): string | null {
  const plataforma = op.plataforma ?? process.platform
  const win = plataforma === 'win32'
  if (win && rutaWindowsAmbigua(real)) return 'nombre reservado o ambiguo de Windows'
  const clave = (r: string) => win ? normalizarRutaWindows(r).toLowerCase() : r
  const separador = win ? '\\' : sep
  const r = clave(real)
  const dentro = (raiz: string) => { const b = clave(raiz); return r === b || r.startsWith(b.endsWith(separador) ? b : b + separador) }
  // Edición cliente: el límite es el workspace del alumno, esté o no bajo $HOME (en Windows puede vivir en otro disco).
  if (op.cliente) {
    if (!dentro(op.workspace)) return 'fuera del workspace de Arbrain'
  } else {
    if (!dentro(op.home)) return 'fuera de $HOME'
    return null
  }
  if (rutaSecreta(real, plataforma)) return 'ruta con secretos'
  return null
}

/**
 * La ruta real que `/fs/*` puede servir, o null. Usa el realpath nativo: el de JS en Windows no expande nombres 8.3 ni
 * toma la mayúscula real del disco, y las dos puntas de la comparación (la ruta, el workspace y $HOME) tienen que
 * resolverse igual para que `motivoFsRechazo` no tenga un camino más laxo (ni más estricto) que el resto.
 */
export function resolverRutaFs(raw: string | null, op: { home: string; cliente: boolean; workspace: string }): string | null {
  if (!raw) return null
  const expandida = raw === '~' ? op.home : /^~[\\/]/.test(raw) && (process.platform === 'win32' || raw[1] === '/') ? join(op.home, raw.slice(2)) : raw
  const nativa = (p: string) => { try { return realpathSync.native(p) } catch { return p } }
  try {
    const real = realpathSync.native(expandida)
    return motivoFsRechazo(real, { home: nativa(op.home), cliente: op.cliente, workspace: nativa(op.workspace) }) ? null : real
  } catch {
    return null
  }
}
