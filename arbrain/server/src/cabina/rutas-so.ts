import { realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { buscarBashGit } from '../extensiones/tareas.js'

const win = () => process.platform === 'win32'
const clave = (p: string) => win() ? p.toLowerCase() : p
const real = (p: string) => { try { return realpathSync.native(p) } catch { return p } }

/** ¿`ruta` es `base` o está dentro? En Windows no distingue mayúsculas (C:\Users = c:\users). */
export function dentroDe(ruta: string, base: string): boolean {
  const r = clave(ruta), b = clave(base)
  return r === b || r.startsWith(b.endsWith(path.sep) ? b : b + path.sep)
}

/** Carpetas de borrador que un subagente o una vista pueden usar: /tmp en Mac y Linux, el temporal del usuario en Windows. */
export function carpetasTemporales(): string[] {
  if (!win()) return ['/tmp', '/private/tmp']
  const t = tmpdir()
  return [...new Set([t, real(t)])]
}

/** `~/x` (y `~\x` en Windows) a la carpeta personal. */
export const expandirHome = (ruta: string, home = homedir()) => ruta.replace(/^~(?=[\\/])/, () => home)

/** La carpeta de borrador que se nombra al crear una nueva. */
export const tmpPrincipal = () => carpetasTemporales()[0]

export const enTemporal = (abs: string) => carpetasTemporales().some(t => dentroDe(abs, t))

/** El bash que corre los scripts `.sh` del repo (wt.sh): `/bin/bash`, o el de Git for Windows; null = Windows sin Git. */
export const bashDeScripts = (plataforma: NodeJS.Platform = process.platform, buscar: () => string | null = buscarBashGit): string | null => plataforma === 'win32' ? buscar() : '/bin/bash'
