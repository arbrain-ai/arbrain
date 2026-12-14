#!/usr/bin/env node
// @ts-check
/**
 * La rutina de resoluciones del marcador del modelo del mundo (etapa 2, 2 dic 2026; CONTRATO etapa 2 §4). Para cada
 * pregunta de la fase 1 cuya fecha ya pasó, revisa su mercado en la API pública de Polymarket y, si resolvió, lo escribe en
 * RESOLUCIONES.csv del laboratorio con un commit local (sin push). PREDICCIONES.csv jamás se escribe. Lógica y pruebas:
 * resoluciones-lib.mjs, tests/mundo/marcador-resoluciones.test.ts. Rutina diaria del Studio: `mundo-resoluciones` (v88).
 *
 *   node arbrain/scripts/mundo/resoluciones.mjs                 revisa y, si hay resoluciones nuevas, las escribe
 *   node arbrain/scripts/mundo/resoluciones.mjs --seco          dice lo que haría, sin escribir nada (ni el laboratorio ni el estado)
 *   … --ahora 2027-01-01T13:00:00Z                              finge la fecha (ensayos)
 *   … --antes                                                   revisa también las que no llegan a su fecha (un mercado puede resolver antes)
 *
 * El laboratorio se configura en un solo lugar: ARBRAIN_MUNDO_LAB (src/features/mundo/marcador/lab.mjs).
 * Sale con 0 si todo corrió (haya o no escrito algo) y con 1 si algo falló (red, git, laboratorio ilegible).
 */
import { correr } from './resoluciones-lib.mjs'

const args = process.argv.slice(2)
const valor = (/** @type {string} */ n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const desconocidos = args.filter((a, i) => a.startsWith('--') && !['--seco', '--antes', '--ahora'].includes(a) && args[i - 1] !== '--ahora')
if (desconocidos.length || args.includes('--ayuda') || args.includes('-h')) {
  console.error('Uso: node arbrain/scripts/mundo/resoluciones.mjs [--seco] [--antes] [--ahora AAAA-MM-DDTHH:MM:SSZ]')
  process.exit(desconocidos.length ? 2 : 0)
}
const ahoraTxt = valor('--ahora')
const ahora = ahoraTxt ? new Date(ahoraTxt) : new Date()
if (Number.isNaN(ahora.getTime())) { console.error(`--ahora no es una fecha: ${ahoraTxt}`); process.exit(2) }

const inf = await correr({ seco: args.includes('--seco'), antes: args.includes('--antes'), ahora })
console.log(inf.lineas.join('\n'))
process.exit(inf.errores.length ? 1 : 0)
