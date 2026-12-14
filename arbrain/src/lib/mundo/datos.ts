import { homedir } from 'node:os'
import path from 'node:path'

// Datos del modelo del mundo en el disco del Studio (2 dic 2026). Contrato: docs/builds/2026-12-02-modelo-del-mundo/CONTRATO.md.

export const DIR_MUNDO = () => process.env.ARBRAIN_MUNDO_DIR || path.join(homedir(), '.local/share/arbrain/mundo')

export const TIPOS_MUNDO: Record<string, string> = {
  '.json': 'application/json', '.geojson': 'application/geo+json', '.pbf': 'application/x-protobuf',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8',
}

/** La ruta pedida, resuelta dentro de DIR_MUNDO; null si se sale, trae partes raras o una extensión que no es de datos. */
export function resolverRuta(partes: string[], raiz = DIR_MUNDO()): string | null {
  if (!partes.length || partes.some(p => !p || p === '.' || p === '..' || p.includes('\0') || p.startsWith('.') || /[\\/]/.test(p))) return null
  const base = path.resolve(raiz)
  const destino = path.resolve(base, ...partes)
  if (!destino.startsWith(base + path.sep)) return null
  return TIPOS_MUNDO[path.extname(destino).toLowerCase()] ? destino : null
}
