/**
 * Versiones e historial de un documento por git (7 dic 2026): `git show <ref>:./archivo` y `git log --follow`, siempre
 * con execFile y argumentos (nunca shell), en el repo que contenga el archivo (`-C` su carpeta). Sin `server-only`
 * para que las pruebas lo corran en node; lo consumen las rutas de /api/cabina/documento.
 */
import { execFile } from 'node:child_process'
import path from 'node:path'

const MAX_SALIDA = 4_000_000

/** Un commit (7 a 40 hex) o HEAD, como lo acepta `?comparar=` (7 dic 2026). */
export const esRefCommit = (ref: string) => ref === 'HEAD' || /^[0-9a-f]{7,40}$/i.test(ref)

/** El archivo tal como estaba en `ref` (HEAD o un sha). null = no está en git o no existía en ese commit. */
export function versionEn(real: string, ref: string): Promise<string | null> {
  if (!esRefCommit(ref)) return Promise.resolve(null)
  const dir = path.dirname(real)
  return new Promise(resolve => {
    execFile('git', ['-C', dir, 'show', `${ref}:./${path.basename(real)}`], { maxBuffer: MAX_SALIDA, timeout: 8000 }, (err, out) => resolve(err ? null : out))
  })
}

export interface CommitDocumento { sha: string; fecha: string; autor: string; mensaje: string }

/** Historial de un archivo (7 dic 2026): `git log --follow`, máximo `max` commits. [] si no está en git. */
export function historialGit(real: string, max = 50): Promise<CommitDocumento[]> {
  const dir = path.dirname(real)
  const n = Math.max(1, Math.min(50, Math.floor(max)))
  return new Promise(resolve => {
    execFile('git', ['-C', dir, 'log', '--follow', `-n${n}`, '--format=%H%x1f%aI%x1f%an%x1f%s%x1e', '--', `./${path.basename(real)}`], { maxBuffer: MAX_SALIDA, timeout: 8000 }, (err, out) => {
      if (err) return resolve([])
      resolve(String(out).split('\x1e').map(r => r.trim()).filter(Boolean).map(r => {
        const [sha, fecha, autor, mensaje] = r.split('\x1f')
        return { sha, fecha, autor, mensaje: mensaje ?? '' }
      }))
    })
  })
}
