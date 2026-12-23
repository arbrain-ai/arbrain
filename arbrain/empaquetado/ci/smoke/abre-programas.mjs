#!/usr/bin/env node
/**
 * La pieza del daemon que abre programas (cross-spawn) funciona desde el paquete que baja el alumno (23 dic 2026).
 * Ninguna otra prueba la ejercita. En Windows abre archivos .cmd, el caso que cambió en la 7.1; en Mac y Linux, un guion.
 * Comprueba que los argumentos normales (espacios, acentos, comillas) llegan iguales. No busca fallos de seguridad.
 *
 *   node arbrain/empaquetado/ci/smoke/abre-programas.mjs <carpeta del daemon ya instalado>
 */
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const MINIMA = [7, 1, 2]
const ARGS = ['hola mundo', 'mañana', 'dijo "sí"']
const WIN = process.platform === 'win32'
const falla = (m) => { console.error(`::error::${m}`); process.exit(1) }

const pedir = createRequire(join(resolve(process.argv[2] ?? ''), 'package.json'))
const spawn = pedir('cross-spawn')
const { version } = pedir('cross-spawn/package.json')
const v = version.split('.').map(Number)
if (MINIMA.reduce((d, n, i) => d || v[i] - n, 0) < 0) falla(`el paquete trae cross-spawn ${version}; se esperaba ${MINIMA.join('.')} o posterior`)

// Un programa que repite lo que recibe, en una carpeta con espacio, como la de quien tiene nombre y apellido en Windows.
const dir = mkdtempSync(join(tmpdir(), 'abre programas '))
const ruta = join(dir, WIN ? 'eco-arbrain.cmd' : 'eco-arbrain')
writeFileSync(join(dir, 'eco.cjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
writeFileSync(ruta, WIN ? `@"${process.execPath}" "%~dp0eco.cjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/eco.cjs" "$@"\n`)
if (!WIN) chmodSync(ruta, 0o755)
const PATH = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
const env = { ...process.env, [PATH]: dir + delimiter + process.env[PATH] }

for (const [como, programa] of [['por su ruta', ruta], ['por su nombre', 'eco-arbrain']]) {
  const r = spawn.sync(programa, ARGS, { encoding: 'utf8', env })
  if (r.error || r.status !== 0 || r.stdout !== JSON.stringify(ARGS)) falla(`abrir un programa ${como}: salida ${r.status}, ${r.error?.message ?? ''} ${r.stdout} ${r.stderr}`)
  console.log(`OK · cross-spawn ${version} abre un programa ${como} y sus argumentos llegan iguales`)
}
const npm = spawn.sync('npm', ['--version'], { encoding: 'utf8' })
if (npm.status !== 0 || !/^\d+\.\d+/.test(npm.stdout)) falla(`abrir npm: salida ${npm.status}, ${npm.error?.message ?? ''} ${npm.stderr}`)
console.log(`OK · abre ${WIN ? 'npm.cmd' : 'npm'} (${npm.stdout.trim()}) en ${process.platform}-${process.arch}`)
