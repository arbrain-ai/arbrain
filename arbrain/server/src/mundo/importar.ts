/**
 * Importa la fase 1 (o su sucesora, `--origen <carpeta>`, p. ej. `fase-1b/`) a la carpeta versionada: `arbrain/mundo/fichas/<v>/` y `arbrain/mundo/preguntas/<v>.json`.
 * Es el ÚNICO que escribe fichas y preguntas (nadie las copia a mano). Idempotente: si la versión ya existe con el
 * mismo contenido no hace nada; si existe con OTRO contenido, falla y pide subir de versión (una versión publicada
 * no se reescribe: las partidas viejas la citan).
 *
 * Desde v2 (3 dic 2026) toda ficha exige la sección `## Política interna (segundo nivel)` con sus 8 etiquetas. Una
 * carpeta de origen sin `motor/preguntas.json` (la fase 1b solo trae fichas y dossiers) importa solo las fichas: las
 * preguntas siguen siendo las de la versión que ya exista.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { huellaDe, sha256, type IndiceFichas } from './datos.js'
import { Fase1Invalida, leerFichaMd, leerPreguntasJson } from './fase1.js'
import { RAIZ_MUNDO } from './rutas.js'

const conTilde = (p: string) => p.startsWith(homedir()) ? '~' + p.slice(homedir().length) : p

/** Solo lectura: `--no-optional-locks` evita que `git status` reescriba el índice del laboratorio. */
function gitDe(dir: string, rels: string[]): { commit: string | null; sinCommit: string[] } {
  try {
    const commit = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    const st = execFileSync('git', ['--no-optional-locks', '-C', dir, 'status', '--porcelain', '--', ...rels], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return { commit, sinCommit: st.split('\n').filter(Boolean).map(l => l.slice(3)) }
  } catch { return { commit: null, sinCommit: [] } }
}

export interface ResultadoImportar { version: string; origen: string; fichas: 'nueva' | 'igual'; preguntas: 'nueva' | 'igual' | 'sin-preguntas'; jugadores: string[]; preguntasIds: string[]; avisos: string[]; huella: string; interno: boolean }

/** `exigirInterno`: por defecto, toda versión desde v2 exige el segundo nivel en cada ficha. */
export function importarFase1(o: { dir: string; version: string; raiz?: string; ahora?: Date; exigirInterno?: boolean }): ResultadoImportar {
  const raiz = o.raiz ?? RAIZ_MUNDO
  if (!/^v\d+$/.test(o.version)) throw new Error(`Versión inválida «${o.version}» (usa v1, v2…)`)
  if (!existsSync(o.dir)) throw new Fase1Invalida(`No existe la carpeta de origen ${o.dir}`)
  const exigirInterno = o.exigirInterno ?? Number(o.version.slice(1)) >= 2
  const ahora = (o.ahora ?? new Date()).toISOString()

  // ── Fichas: jugadores/*.md → JSON; mundo/teatro-*.md → copia exacta ──
  const dirJug = join(o.dir, 'jugadores')
  if (!existsSync(dirJug)) throw new Fase1Invalida(`${o.dir}: falta jugadores/`)
  const mds = readdirSync(dirJug).filter(f => f.endsWith('.md')).sort()
  if (!mds.length) throw new Fase1Invalida(`${dirJug}: no hay fichas *.md`)
  const datos: Record<string, string> = {}
  const origenArchivos: Record<string, string> = {}
  const avisos: string[] = []
  for (const f of mds) {
    const md = readFileSync(join(dirJug, f), 'utf8')
    const id = f.replace(/\.md$/, '')
    const { ficha, avisos: a } = leerFichaMd(id, md, `jugadores/${f}`, exigirInterno)
    avisos.push(...a)
    datos[`jugadores/${id}.json`] = JSON.stringify(ficha, null, 1) + '\n'
    origenArchivos[`jugadores/${f}`] = sha256(md)
  }
  const dirMundo = join(o.dir, 'mundo')
  const teatros = existsSync(dirMundo) ? readdirSync(dirMundo).filter(f => /^teatro-.*\.md$/.test(f)).sort() : []
  if (!teatros.length) throw new Fase1Invalida(`${dirMundo}: no hay dossiers teatro-*.md`)
  for (const f of teatros) {
    const t = readFileSync(join(dirMundo, f), 'utf8')
    datos[`mundo/${f}`] = t
    origenArchivos[`mundo/${f}`] = sha256(t)
  }
  const huella = huellaDe(datos)
  const git = gitDe(o.dir, Object.keys(origenArchivos))
  if (git.sinCommit.length) avisos.push(`importado de archivos sin commit en la fase 1: ${git.sinCommit.join(', ')}`)

  const dirV = join(raiz, 'fichas', o.version)
  let fichas: 'nueva' | 'igual' = 'nueva'
  if (existsSync(join(dirV, 'indice.json'))) {
    const viejo = JSON.parse(readFileSync(join(dirV, 'indice.json'), 'utf8')) as IndiceFichas
    if (viejo.huella !== huella) throw new Error(`fichas/${o.version} ya existe con otro contenido (huella ${viejo.huella} ≠ ${huella}). Una versión publicada no se reescribe: importa como v${Number(o.version.slice(1)) + 1}.`)
    fichas = 'igual'
  } else {
    for (const [rel, t] of Object.entries(datos)) { mkdirSync(join(dirV, rel, '..'), { recursive: true }); writeFileSync(join(dirV, rel), t) }
    const indice: IndiceFichas = {
      version: o.version, importado: ahora,
      origen: { dir: conTilde(o.dir), commit: git.commit, sinCommit: git.sinCommit, archivos: origenArchivos },
      jugadores: mds.map(f => f.replace(/\.md$/, '')), mundo: teatros, avisos, huella,
    }
    writeFileSync(join(dirV, 'indice.json'), JSON.stringify(indice, null, 1) + '\n')
  }

  // ── Preguntas: motor/preguntas.json (+ hora de captura del snapshot de Polymarket) ──
  const fq = join(o.dir, 'motor', 'preguntas.json')
  const base = { version: o.version, origen: conTilde(o.dir), fichas, jugadores: mds.map(f => f.replace(/\.md$/, '')), avisos, huella, interno: exigirInterno }
  if (!existsSync(fq)) {
    if (!exigirInterno) throw new Fase1Invalida(`${fq}: no existe (sin preguntas con criterio y precio no hay condición «mercado»)`)
    avisos.push(`${conTilde(o.dir)} no trae motor/preguntas.json: se importan solo las fichas; las preguntas siguen siendo las vigentes`)
    return { ...base, preguntas: 'sin-preguntas', preguntasIds: [] }
  }
  const tq = readFileSync(fq, 'utf8')
  const fs = join(o.dir, 'fuentes', 'polymarket-snapshot-2026-12-02.json')
  const capturado = existsSync(fs) ? String(JSON.parse(readFileSync(fs, 'utf8')).capturado_utc ?? '') || null : null
  const preguntas = leerPreguntasJson(tq, capturado)
  const gq = gitDe(o.dir, ['motor/preguntas.json'])
  const doc = { version: o.version, origen: { archivo: conTilde(fq), sha256: sha256(tq), commit: gq.commit, sinCommit: gq.sinCommit.length > 0, capturado }, preguntas }
  const fv = join(raiz, 'preguntas', `${o.version}.json`)
  let pq: 'nueva' | 'igual' = 'nueva'
  if (existsSync(fv)) {
    const viejo = JSON.parse(readFileSync(fv, 'utf8')) as typeof doc
    if (viejo.origen.sha256 !== doc.origen.sha256) throw new Error(`preguntas/${o.version}.json ya existe con otro origen. Importa como otra versión.`)
    pq = 'igual'
  } else {
    mkdirSync(join(raiz, 'preguntas'), { recursive: true })
    // `importado` vive aparte para que re-importar lo mismo no cambie el archivo
    writeFileSync(fv, JSON.stringify({ ...doc, importado: ahora }, null, 1) + '\n')
  }
  return { ...base, preguntas: pq, preguntasIds: preguntas.map(q => q.id) }
}
