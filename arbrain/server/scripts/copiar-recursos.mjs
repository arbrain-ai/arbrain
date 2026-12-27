#!/usr/bin/env node
/**
 * Lo que `tsc` NO copia a dist/ y el daemon lee en tiempo de ejecución (15 dic 2026).
 * Sin esto, `comandos-universales.ts` no encontraba la matriz de capacidades en producción y los comandos
 * universales (/compact, /context…) le llegaban al modelo como texto. Corre al final de `npm run build`.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SERVER = dirname(dirname(fileURLToPath(import.meta.url)))
const SRC = join(SERVER, 'src')
const DIST = join(SERVER, 'dist')

/** Carpetas de src/ cuyos .json viajan tal cual a dist/. */
const CARPETAS = ['cabina/harness/muestras']

let copiados = 0
for (const carpeta of CARPETAS) {
  const desde = join(SRC, carpeta)
  if (!existsSync(desde)) continue
  for (const nombre of readdirSync(desde)) {
    if (!nombre.endsWith('.json')) continue
    const origen = join(desde, nombre)
    if (!statSync(origen).isFile()) continue
    const destino = join(DIST, carpeta, nombre)
    mkdirSync(dirname(destino), { recursive: true })
    cpSync(origen, destino)
    copiados++
  }
}
console.log(`recursos: ${copiados} archivo(s) a ${relative(SERVER, DIST)}/`)
