/**
 * Fase 1c en disco: lo que `cli.ts compromiso` hace con archivos, git y el modelo. La mecánica pura (redacción, prompt,
 * validación, cálculo, fiabilidad, CSV) vive en `compromiso.ts` y se prueba sin red.
 *
 * - `codificarCompromiso`: verifica que el prerregistro y la copia de los prompts estén commiteados y en `origin/main`
 *   del repo de predicciones (la guardia: prerregistro empujado ANTES de codificar), verifica los SHA-256 de las fichas
 *   de la 1b contra `fichas/v2/indice.json`, les quita el mercado y llama al codificador (tabla → modelos.compromiso),
 *   con presupuesto, candado y cupo de procesos como todo el motor.
 * - `calcularCompromiso`: sin modelo. Lee las codificaciones y escribe PREDICCIONES-1c.csv, RESULTADOS-1c.json y
 *   TABLAS-1c.md junto a ellas.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  calcularPregunta, cargarDocumentos, codificar, csv1c, entradaCodificador, fiabilidadGlobal, filas1c, leerCodificaciones, tabla1c, validarPrerregistro,
  type Prerregistro, type Referencia, type ResultadoPregunta,
} from './compromiso.js'
import { cargarCasa, cargarPreguntas, sha256 } from './datos.js'
import { lanzadorClaude, modeloPara } from './modelo.js'
import { Cupo, escribir, tomarCandado } from './partida.js'
import { conPresupuesto, type Presupuesto } from './presupuesto.js'
import { dirPartidas, RAIZ_MUNDO } from './rutas.js'

export const PROMPTS_COMPROMISO = 'compromiso-v1'
const PLANTILLAS = ['sistema', 'pregunta'] as const

export function leerPrerregistro(dir1c: string): { pre: Prerregistro; texto: string } {
  const f = join(dir1c, 'PRERREGISTRO-1c.json')
  if (!existsSync(f)) throw new Error(`No existe ${f}`)
  const texto = readFileSync(f, 'utf8')
  const pre = JSON.parse(texto) as Prerregistro
  const e = validarPrerregistro(pre)
  if (e.length) throw new Error(`Prerregistro inválido:\n- ${e.join('\n- ')}`)
  return { pre, texto }
}

export function plantillasCompromiso(raiz = RAIZ_MUNDO): { sistema: string; pregunta: string } {
  const dir = join(raiz, 'prompts', PROMPTS_COMPROMISO)
  const [sistema, pregunta] = PLANTILLAS.map(p => readFileSync(join(dir, `${p}.md`), 'utf8'))
  return { sistema, pregunta }
}

const git = (dir: string, args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()

/**
 * La guardia del prerregistro: el JSON y la copia de los prompts no tienen cambios sin commitear, la copia es idéntica a
 * los prompts que se van a usar y el último commit que los tocó ya está en `origin/main` (`git ls-remote`).
 */
export function guardiaPrerregistro(dirFase1: string, dir1c: string, plantillas: { sistema: string; pregunta: string }): { commit: string; remoto: string } {
  for (const p of PLANTILLAS) {
    const copia = join(dir1c, 'prompts', `${p}.md`)
    if (!existsSync(copia) || readFileSync(copia, 'utf8') !== plantillas[p]) throw new Error(`La copia prerregistrada ${copia} no es idéntica a prompts/${PROMPTS_COMPROMISO}/${p}.md`)
  }
  const rels = ['PRERREGISTRO-1c.json', 'prompts'].map(r => join(dir1c, r))
  if (git(dirFase1, ['status', '--porcelain', '--', ...rels])) throw new Error('El prerregistro o sus prompts tienen cambios sin commitear')
  const commit = git(dirFase1, ['log', '-1', '--format=%H', '--', ...rels])
  if (!commit) throw new Error('El prerregistro no está commiteado')
  const remoto = git(dirFase1, ['ls-remote', 'origin', 'refs/heads/main']).split(/\s+/)[0]
  if (!remoto) throw new Error('git ls-remote no devolvió origin/main')
  try { git(dirFase1, ['merge-base', '--is-ancestor', commit, remoto]) } catch { throw new Error(`El commit del prerregistro ${commit.slice(0, 7)} no está en origin/main (${remoto.slice(0, 7)}): empújalo antes de codificar`) }
  return { commit, remoto }
}

function hashesFichasV2(raiz = RAIZ_MUNDO): Record<string, string> {
  const i = JSON.parse(readFileSync(join(raiz, 'fichas', 'v2', 'indice.json'), 'utf8')) as { origen: { archivos: Record<string, string>; commit: string } }
  return i.origen.archivos
}

export async function codificarCompromiso(o: { dirFase1: string; dir1c: string; ids: string[]; guardia: boolean; presupuesto: Presupuesto; log: (s: string) => void }) {
  const casa = cargarCasa()
  const { pre } = leerPrerregistro(o.dir1c)
  const plantillas = plantillasCompromiso()
  const sello = o.guardia ? guardiaPrerregistro(o.dirFase1, o.dir1c, plantillas) : null
  if (!sello) o.log('AVISO: sin guardia del prerregistro (solo para pruebas)')
  else o.log(`prerregistro ${sello.commit.slice(0, 7)} en origin/main ${sello.remoto.slice(0, 7)}`)
  const rels = [...new Set(pre.preguntas.flatMap(q => q.documentos))]
  const documentos = cargarDocumentos(join(o.dirFase1, 'fase-1b'), rels, hashesFichasV2())
  const preguntas = cargarPreguntas(casa.preguntas).preguntas
  const qs = pre.preguntas.filter(q => !o.ids.length || o.ids.includes(q.id))
  // las entradas exactas que verá el codificador, para auditar (hash y cuánto mercado se quitó)
  escribir(join(o.dir1c, 'ENTRADAS-1c.json'), {
    prompts: PROMPTS_COMPROMISO, sistemaSha256: sha256(plantillas.sistema), preguntaSha256: sha256(plantillas.pregunta),
    documentos: Object.fromEntries(Object.values(documentos).map(d => [d.archivo, { sha256: d.sha256, piezasDeMercadoQuitadas: d.quitadas }])),
    entradas: Object.fromEntries(pre.preguntas.map(q => { const e = entradaCodificador({ q, pregunta: preguntas.find(p => p.id === q.id)!, documentos, plantilla: plantillas.pregunta, fecha: pre.fecha }); return [q.id, { sha256: sha256(e), caracteres: e.length }] })),
  })
  const modelo = modeloPara('compromiso', null, casa.modelos)
  const pedidas = qs.length * pre.codificacion.codificaciones_por_pregunta * casa.intentos
  if (pedidas > o.presupuesto.restantes()) throw new Error(`La codificación pide hasta ${pedidas} llamadas y quedan ${o.presupuesto.restantes()} de ${o.presupuesto.tope}`)
  o.log(`compromiso · ${qs.length} preguntas × ${pre.codificacion.codificaciones_por_pregunta} · ${modelo.modelo} (${modelo.origen}) · presupuesto ${o.presupuesto.usadas()} de ${o.presupuesto.tope}`)
  const soltar = tomarCandado(dirPartidas())
  const t0 = Date.now()
  const regs = await codificar({
    pre, preguntas, documentos, plantillas, modelo, intentos: casa.intentos, dirSalida: join(o.dir1c, 'codificaciones'), ids: o.ids,
    cx: { lanzar: conPresupuesto(lanzadorClaude(), o.presupuesto), cupo: new Cupo(casa.concurrencia), config: { tiempoLlamada: casa.tiempoLlamada }, log: o.log },
  }).finally(soltar)
  const todas = Object.values(regs).flat()
  return {
    sello, modelo, codificaciones: todas.length, modelosEfectivos: [...new Set(todas.map(r => r.modeloEfectivo))], apiKeySource: [...new Set(todas.map(r => r.apiKeySource))],
    intentos: todas.reduce((s, r) => s + r.intentos, 0), erroresFormato: todas.reduce((s, r) => s + r.erroresFormato, 0), reparaciones: todas.reduce((s, r) => s + r.reparaciones.length, 0),
    costoListaUsd: Math.round(todas.reduce((s, r) => s + (r.costoListaUsd ?? 0), 0) * 1e4) / 1e4, tokens: todas.reduce((s, r) => s + r.tokens, 0),
    minutos: Math.round((Date.now() - t0) / 600) / 100, presupuesto: `${o.presupuesto.usadas()} de ${o.presupuesto.tope}`,
  }
}

/** CSV simple con comillas (los de la fase 1 y la 1b). */
export function leerCsv(t: string): Record<string, string>[] {
  const filas: string[][] = []
  let campo = '', fila: string[] = [], dentro = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (dentro) { if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++ } else if (ch === '"') dentro = false; else campo += ch; continue }
    if (ch === '"') dentro = true
    else if (ch === ',') { fila.push(campo); campo = '' }
    else if (ch === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = '' }
    else if (ch !== '\r') campo += ch
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila) }
  const [cab, ...resto] = filas
  return resto.filter(f => f.length > 1).map(f => Object.fromEntries(cab.map((c, i) => [c, f[i] ?? ''])))
}

export function referencias(dirFase1: string): Record<string, Referencia> {
  const f1 = leerCsv(readFileSync(join(dirFase1, 'PREDICCIONES.csv'), 'utf8'))
  const f1b = leerCsv(readFileSync(join(dirFase1, 'fase-1b', 'PREDICCIONES-1b.csv'), 'utf8'))
  const out: Record<string, Referencia> = {}
  for (const a of f1) {
    const b = f1b.find(x => x.id === a.id)
    if (!b) throw new Error(`${a.id} no está en PREDICCIONES-1b.csv`)
    const n = (v: string, k: string) => { const x = Number(v); if (!Number.isFinite(x)) throw new Error(`${a.id}.${k}: «${v}» no es número`); return x }
    out[a.id] = { mercado: n(a.mercado, 'mercado'), directoOpus: n(a.modelo_directo, 'directo'), simOpusV1: n(a.simulacion, 'simulacion'), directoHaikuInfo1: n(b.directo_haiku_info1, 'directo_haiku_info1'), directoHaikuInfo1b: n(b.directo_haiku_info1b, 'directo_haiku_info1b'), simHaikuV3: n(b.simulacion, 'simulacion 1b') }
  }
  return out
}

export function calcularCompromiso(o: { dirFase1: string; dir1c: string }) {
  const { pre } = leerPrerregistro(o.dir1c)
  const casa = cargarCasa()
  const preguntas = cargarPreguntas(casa.preguntas).preguntas
  const dirCod = join(o.dir1c, 'codificaciones')
  const n = pre.codificacion.codificaciones_por_pregunta
  const rs: ResultadoPregunta[] = []
  const costos = { llamadas: 0, intentos: 0, erroresFormato: 0, costoListaUsd: 0, tokens: 0, segundos: 0, modelos: new Set<string>() }
  for (const q of pre.preguntas) {
    const { regs, cods } = leerCodificaciones(dirCod, q, n)
    for (const r of regs) { costos.llamadas++; costos.intentos += r.intentos; costos.erroresFormato += r.erroresFormato; costos.costoListaUsd += r.costoListaUsd ?? 0; costos.tokens += r.tokens; costos.segundos += r.segundos; if (r.modeloEfectivo) costos.modelos.add(r.modeloEfectivo) }
    rs.push(calcularPregunta(q, cods, pre))
  }
  const filas = filas1c(rs, preguntas, referencias(o.dirFase1), pre)
  const fg = fiabilidadGlobal(rs.map(r => ({ f: r.fiab, actores: r.actores.length })))
  const archivos = [join(o.dir1c, 'PREDICCIONES-1c.csv'), join(o.dir1c, 'RESULTADOS-1c.json'), join(o.dir1c, 'TABLAS-1c.md')]
  writeFileSync(archivos[0], csv1c(filas))
  const costo = { ...costos, costoListaUsd: Math.round(costos.costoListaUsd * 1e4) / 1e4, segundos: Math.round(costos.segundos), modelos: [...costos.modelos] }
  escribir(archivos[1], { fase: pre.fase, calculo: pre.calculo, fiabilidadGlobal: fg, costo, preguntas: rs })
  const tabla = tabla1c(filas)
  const fiabTabla = ['| ID | Actores | Desv. x | Desv. s | Desv. c | Desv. de P entre codificaciones | En 50 | Múltiplos de 10 | Sin dato |', '|---|---|---|---|---|---|---|---|---|',
    ...rs.map((r, i) => `| ${r.id} | ${r.actores.length} | ${r.fiab.porCampo.x.media.toFixed(1)} | ${r.fiab.porCampo.s.media.toFixed(1)} | ${r.fiab.porCampo.c.media.toFixed(1)} | ${(Number(filas[i].compromiso_desv_cod) * 100).toFixed(1)} pts | ${Math.round(r.fiab.en50 * 100)} % | ${Math.round(r.fiab.redondos10 * 100)} % | ${Math.round(r.fiab.sinDato * 100)} % |`),
    `| **Todas** | ${rs.reduce((s, r) => s + r.actores.length, 0)} | ${fg.porCampo.x.media.toFixed(1)} | ${fg.porCampo.s.media.toFixed(1)} | ${fg.porCampo.c.media.toFixed(1)} | — | ${Math.round(fg.en50 * 100)} % | ${Math.round(fg.redondos10 * 100)} % | ${Math.round(fg.sinDato * 100)} % |`].join('\n')
  const actoresTabla = rs.map(r => [`**${r.id}** (x̂ = ${r.prob.xhat.toFixed(1)}, mediana ${r.prob.xmed.toFixed(1)})`, '', '| Actor | x | s | c | peso c·s |', '|---|---|---|---|---|',
    ...r.actores.map(a => `| ${a.id} | ${a.x.toFixed(0)} (${a.x_min.toFixed(0)}–${a.x_max.toFixed(0)}) | ${a.s.toFixed(0)} | ${a.c.toFixed(0)} | ${Math.round(a.c * a.s / 100)} |`)].join('\n')).join('\n\n')
  writeFileSync(archivos[2], `# Tablas de la fase 1c (generadas por \`cli.ts compromiso calcular\`)\n\n## Probabilidad de SÍ\n\n${tabla}\n\n## Fiabilidad entre las tres codificaciones\n\n${fiabTabla}\n\n## Actores (media de las tres codificaciones)\n\n${actoresTabla}\n`)
  return { archivos, tabla, filas, fiabilidad: fg, costo }
}
