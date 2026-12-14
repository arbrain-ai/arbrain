/**
 * Procesos externos de la cabina (7 dic 2026): siempre execFile con argumentos (nunca shell). El servicio web del Studio
 * corre con el PATH mínimo de launchd (sin Homebrew ni ~/.local/bin), así que los binarios se buscan en sus rutas
 * conocidas y los hijos heredan un PATH completo. Sin `server-only`: lo prueban en node.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const DIRS = ['/opt/homebrew/bin', '/usr/local/bin', path.join(homedir(), '.local/bin'), '/usr/bin', '/bin']

/** Ruta del binario (o su nombre, para que lo busque el PATH). */
export function binario(nombre: string): string {
  for (const d of DIRS) { const p = path.join(d, nombre); if (existsSync(p)) return p }
  return nombre
}

/** Entorno para los hijos: el del proceso con el PATH completo. */
export function entornoHijo(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const actual = (process.env.PATH ?? '').split(':').filter(Boolean)
  // Con el node que corre este servidor: `pesado` y otros scripts con `#!/usr/bin/env node` lo necesitan.
  return { ...process.env, PATH: [...new Set([...DIRS, path.dirname(process.execPath), ...actual])].join(':'), ...extra }
}

export interface Salida { codigo: number; stdout: string; stderr: string }

/** Corre y espera. Nunca lanza: un error es `codigo` distinto de 0 (o -1 si ni arrancó / venció el tiempo). */
export function correr(bin: string, args: string[], o: { cwd?: string; timeout?: number; maxBuffer?: number; env?: Record<string, string> } = {}): Promise<Salida> {
  return new Promise(resolve => {
    execFile(binario(bin), args, { cwd: o.cwd, timeout: o.timeout ?? 15000, maxBuffer: o.maxBuffer ?? 8_000_000, env: entornoHijo(o.env) }, (err, stdout, stderr) => {
      const c = (err as { code?: unknown } | null)?.code
      const codigo = !err ? 0 : typeof c === 'number' ? c : -1
      resolve({ codigo, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

/** La raíz git que contiene `dir` (o null si no está en git). */
export async function raizGit(dir: string): Promise<string | null> {
  const r = await correr('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { timeout: 5000 })
  return r.codigo === 0 && r.stdout.trim() ? r.stdout.trim() : null
}
