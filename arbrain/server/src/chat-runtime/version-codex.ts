/**
 * La versión de Codex con que se elige el canal de la semilla (V3-F4-5, F14c, 15 dic 2026).
 *
 * El canal externo (`turn/start.additionalContext`) solo se usa con una versión medida (`CANAL_EXTERNO_DESDE` en
 * `compactacion-hibrida.ts`): 0.153.2 lo trunca. La versión sale de la matriz DETECTADA (`cabina/harness/capacidades.ts`)
 * y vale solo si su fila de Codex es del MISMO binario que corre el daemon (ruta, destino real, tamaño y fecha). Si no
 * coincide (la matriz es de otra máquina, como la foto del 15 dic, o el binario cambió después de detectarla), se vuelve a
 * detectar esa celda como lo hace la matriz (`<binario> --version`), una vez por binario. Lo que no se pueda leer queda
 * desconocido, y desconocido va por `usuario`: nunca se supone una versión.
 */
import { execFile } from 'node:child_process'
import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import type { IdentidadBinario, Matriz } from '../cabina/harness/capacidades.js'

export interface VersionDetectada {
  version: string | null
  /** `matriz` = la fila detectada del mismo binario; `sonda` = `--version` del binario vivo; `desconocida` = ninguna. */
  fuente: 'matriz' | 'sonda' | 'desconocida'
  binario: string
  detalle: string
}

/** Un nombre suelto (`codex`) se busca en el PATH como lo hace `spawn` (en Windows, el `.exe`); una ruta queda igual. */
function enPath(binario: string): string {
  if (/[\\/]/.test(binario)) return binario
  const win = process.platform === 'win32'
  const nombre = win && !/\.exe$/i.test(binario) ? `${binario}.exe` : binario
  for (const d of (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter(Boolean)) {
    const p = join(d, nombre)
    try { if (statSync(p).isFile()) { accessSync(p, constants.X_OK); return p } } catch { /* siguiente */ }
  }
  return binario
}

/** Identidad de un binario: la ruta que se usa, adónde apunta de verdad, su tamaño y su fecha. null si no existe. */
export function identidadBinario(binario: string, fs: { stat: typeof statSync; real: typeof realpathSync } = { stat: statSync, real: realpathSync }): IdentidadBinario | null {
  const ruta = enPath(binario)
  try {
    const st = fs.stat(ruta)
    if (!st.isFile()) return null
    return { ruta, real: fs.real(ruta), tamano: st.size, mtimeMs: Math.round(st.mtimeMs) }
  } catch { return null }
}

export const mismaIdentidad = (a: IdentidadBinario | null | undefined, b: IdentidadBinario | null | undefined) =>
  !!a && !!b && a.ruta === b.ruta && a.real === b.real && a.tamano === b.tamano && a.mtimeMs === b.mtimeMs

const ejecutar = promisify(execFile)
async function sondearVersion(binario: string): Promise<string | null> {
  const { stdout } = await ejecutar(binario, ['--version'], { timeout: 5_000 })
  return /(\d+\.\d+\.\d+)/.exec(stdout)?.[1] ?? null
}

const CACHE = new Map<string, string | null>()
const clave = (i: IdentidadBinario) => `${i.ruta}\u0000${i.real}\u0000${i.tamano}\u0000${i.mtimeMs}`

/** La versión del binario `binario` según la matriz o, si su fila no es de ese binario, según su `--version` (una vez
 *  por identidad: si el binario cambia, cambia la clave y se vuelve a leer). */
export async function versionCodexDe(o: {
  binario: string
  matriz: Matriz | null
  identidad?: (ruta: string) => IdentidadBinario | null
  sondear?: (binario: string) => Promise<string | null>
  cache?: Map<string, string | null>
}): Promise<VersionDetectada> {
  const cache = o.cache ?? CACHE
  const id = (o.identidad ?? identidadBinario)(o.binario)
  if (!id) return { version: null, fuente: 'desconocida', binario: o.binario, detalle: 'el binario de Codex no se encontró como archivo: versión desconocida' }
  const fila = o.matriz?.filas.find(f => f.proveedor === 'codex')
  if (fila?.version && mismaIdentidad(fila.binario, id)) return { version: fila.version, fuente: 'matriz', binario: o.binario, detalle: `matriz detectada el ${fila.detectadoEn}` }
  const porque = fila ? 'la fila de la matriz es de otro binario o de otra máquina' : 'sin fila de Codex en la matriz'
  const k = clave(id)
  if (cache.has(k)) { const v = cache.get(k) ?? null; return { version: v, fuente: v ? 'sonda' : 'desconocida', binario: o.binario, detalle: `${porque}; --version (en caché)` } }
  try {
    const v = await (o.sondear ?? sondearVersion)(o.binario)
    cache.set(k, v)
    return { version: v, fuente: v ? 'sonda' : 'desconocida', binario: o.binario, detalle: `${porque}; --version` }
  } catch (e) {
    return { version: null, fuente: 'desconocida', binario: o.binario, detalle: `${porque}; --version falló (${e instanceof Error ? e.message.slice(0, 80) : String(e)})` }
  }
}

/** La del daemon: el binario que resuelve `resolveCodexBin` y la matriz vigente (la viva si existe; si no, la foto). */
export async function versionCodexParaSemilla(): Promise<VersionDetectada> {
  const [{ resolveCodexBin }, { matrizVigente, rutaMatrizViva }, { STORE_DIR }] = await Promise.all([
    import('../codex-agent.js'), import('./comandos-universales.js'), import('../config.js'),
  ])
  let matriz: Matriz | null = null
  try { matriz = matrizVigente(rutaMatrizViva(STORE_DIR)) } catch { matriz = null }
  return versionCodexDe({ binario: resolveCodexBin(), matriz })
}
