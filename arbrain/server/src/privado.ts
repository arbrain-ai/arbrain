import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const WIN = process.platform === 'win32'
const SID_SISTEMA = 'S-1-5-18'
const SIDS_AMPLIOS = ['S-1-1-0', 'S-1-5-11', 'S-1-5-32-544', 'S-1-5-32-545']
let sidCache: string | null = null

/** SID del usuario actual (whoami /user): por SID, nunca por nombre, que se traduce según el idioma de Windows. */
export function sidDelUsuario(): string {
  if (sidCache) return sidCache
  const salida = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
  const m = /"(S-1-[0-9-]+)"/.exec(salida)
  if (!m) throw new Error('No pude leer el usuario actual de Windows (whoami /user).')
  return (sidCache = m[1])
}

/** Windows: deja la ruta solo para el usuario actual y SYSTEM, sin herencia. Otros sistemas: chmod 0600/0700. */
export function protegerRuta(ruta: string, carpeta = false): boolean {
  if (!WIN) {
    try { chmodSync(ruta, carpeta ? 0o700 : 0o600); return true } catch { return false }
  }
  try {
    const permiso = carpeta ? '(OI)(CI)F' : 'F'
    execFileSync('icacls', [ruta, '/inheritance:r', '/grant:r', `*${sidDelUsuario()}:${permiso}`, `*${SID_SISTEMA}:${permiso}`, '/remove:g', ...SIDS_AMPLIOS.map(s => `*${s}`)], { stdio: 'pipe', windowsHide: true })
    return true
  } catch { return false }
}

const yaProtegidas = new Set<string>()

/**
 * Crea la carpeta y deja privadas ella y las que nacieron para llegar a ella. Devuelve false si el disco no admite permisos.
 * Para lo que se escribe a menudo (icacls cuesta 70 a 330 ms): se cierra la carpeta una vez por proceso y los archivos que
 * nazcan dentro, o ya vivan dentro, heredan solo al usuario y SYSTEM; escribirlos con `writeFileSync` basta.
 */
export function carpetaPrivada(dir: string): boolean {
  const nuevas: string[] = []
  for (let d = dir; !existsSync(d) && dirname(d) !== d; d = dirname(d)) nuevas.unshift(d)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  let ok = true
  for (const d of nuevas.length ? nuevas : [dir]) {
    if (WIN && yaProtegidas.has(d)) continue
    // Cerrar una carpeta recorre todo lo que contiene (3,9 s con 20 000 archivos): si ya estaba cerrada de un arranque anterior, no se repite.
    if (WIN && !nuevas.length && aclEsPrivada(d)) { yaProtegidas.add(d); continue }
    if (protegerRuta(d, true)) { if (WIN) yaProtegidas.add(d) } else ok = false
  }
  return ok
}

/**
 * Escribe `contenido` en `ruta` (0600 / ACL del usuario), atómico por rename. En Windows el archivo vacío se protege ANTES de
 * recibir el secreto; si no se puede proteger (p. ej. disco FAT) no se escribe nada y lanza.
 */
export function escribirPrivado(ruta: string, contenido: string | Buffer): void {
  carpetaPrivada(dirname(ruta))
  const tmp = `${ruta}.${process.pid}.tmp`
  writeFileSync(tmp, '', { mode: 0o600 })
  if (!protegerRuta(tmp)) {
    try { rmSync(tmp, { force: true }) } catch { /* */ }
    throw new Error(`No pude dejar privado ${ruta}: el disco no admite permisos de archivo.`)
  }
  writeFileSync(tmp, contenido)
  renameSync(tmp, ruta)
}

/** Windows: ¿todos los permisos concedidos sobre `ruta`, propios o heredados, son del usuario actual y SYSTEM? Se lee del SDDL, no de nombres. */
function aclEsPrivada(ruta: string): boolean {
  const salida = join(tmpdir(), `arbrain-acl-${process.pid}-${Math.random().toString(36).slice(2)}.txt`)
  try {
    execFileSync('icacls', [ruta, '/save', salida, '/q'], { stdio: 'pipe', windowsHide: true })
    const buf = readFileSync(salida)
    // icacls /save escribe UTF-16LE, con o sin BOM según la versión de Windows.
    const texto = buf[0] === 0xff && buf[1] === 0xfe ? buf.subarray(2).toString('utf16le') : buf.includes(0) ? buf.toString('utf16le') : buf.toString('utf8')
    const m = /D:([A-Z]*)((?:\([^)]*\))*)/.exec(texto)
    if (!m) return false
    const usuario = sidDelUsuario()
    const permitidos = new Set([usuario, SID_SISTEMA, 'SY'])
    if (usuario.endsWith('-500')) permitidos.add('LA')
    const concedidos = [...m[2].matchAll(/\(([^)]*)\)/g)].map(a => a[1].split(';')).filter(([tipo]) => tipo === 'A' || tipo === 'OA')
    return concedidos.length > 0 && concedidos.every(([, , , , , sid]) => permitidos.has(sid))
  } catch { return false } finally { try { rmSync(salida, { force: true }) } catch { /* */ } }
}

/** ¿`ruta` es privada? Unix: el modo es exactamente `modoUnix`. Windows: solo el usuario y SYSTEM tienen acceso. */
export function esPrivado(ruta: string, modoUnix: number): boolean {
  if (WIN) return aclEsPrivada(ruta)
  try { return (statSync(ruta).mode & 0o777) === modoUnix } catch { return false }
}
