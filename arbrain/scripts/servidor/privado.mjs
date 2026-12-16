/**
 * Archivos y carpetas privados. Unix: modo 0600/0700. Windows: ACL solo del usuario actual y SYSTEM, sin herencia
 * (icacls por SID, nunca por nombre: los nombres se traducen según el idioma de Windows). Misma lógica que
 * `server/src/privado.ts`; está aquí porque estos scripts corren con node pelado, sin compilar el server.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const WIN = process.platform === 'win32'
const SID_SISTEMA = 'S-1-5-18'
const SIDS_AMPLIOS = ['S-1-1-0', 'S-1-5-11', 'S-1-5-32-544', 'S-1-5-32-545']
let sidCache = null

export function sidDelUsuario() {
  if (sidCache) return sidCache
  const salida = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
  const m = /"(S-1-[0-9-]+)"/.exec(salida)
  if (!m) throw new Error('No pude leer el usuario actual de Windows (whoami /user).')
  return (sidCache = m[1])
}

export function protegerRuta(ruta, carpeta = false) {
  if (!WIN) {
    try { chmodSync(ruta, carpeta ? 0o700 : 0o600); return true } catch { return false }
  }
  try {
    const permiso = carpeta ? '(OI)(CI)F' : 'F'
    execFileSync('icacls', [ruta, '/inheritance:r', '/grant:r', `*${sidDelUsuario()}:${permiso}`, `*${SID_SISTEMA}:${permiso}`, '/remove:g', ...SIDS_AMPLIOS.map((s) => `*${s}`)], { stdio: 'pipe', windowsHide: true })
    return true
  } catch { return false }
}

const yaProtegidas = new Set()

/** Crea la carpeta y deja privadas ella y las que nacieron para llegar a ella (en Unix `mkdir -m 700 -p` ya lo hace). */
export function carpetaPrivada(dir) {
  const nuevas = []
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

/** Escribe atómico por rename. En Windows el archivo vacío se protege ANTES de recibir el secreto; si no se puede, lanza. */
export function escribirPrivado(ruta, contenido) {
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

function aclEsPrivada(ruta) {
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
    const concedidos = [...m[2].matchAll(/\(([^)]*)\)/g)].map((a) => a[1].split(';')).filter(([tipo]) => tipo === 'A' || tipo === 'OA')
    return concedidos.length > 0 && concedidos.every(([, , , , , sid]) => permitidos.has(sid))
  } catch { return false } finally { try { rmSync(salida, { force: true }) } catch { /* */ } }
}

/** Unix: el modo es exactamente `modoUnix`. Windows: solo el usuario y SYSTEM tienen acceso. */
export function esPrivado(ruta, modoUnix) {
  if (WIN) return aclEsPrivada(ruta)
  try { return (statSync(ruta).mode & 0o777) === modoUnix } catch { return false }
}
