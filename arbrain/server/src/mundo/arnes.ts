/**
 * Arnés de evaluación: vuelve a correr las mismas preguntas y deja UNA tabla comparable por condición
 * (tipo, modelo, versión de prompts, versión de fichas). Así un modelo nuevo o una mejora de prompts o fichas se
 * mide contra la anterior con las mismas preguntas.
 *
 * Condiciones que entran a la tabla:
 *  - mercado: el precio del snapshot de Polymarket que trae cada pregunta (fase 1, 2 dic 2026).
 *  - las corridas de este corredor (`DIR_MUNDO/partidas/<P>/<corrida>/corrida.json`). Corridas de la MISMA condición
 *    se suman (k y n de todas sus partidas; las muestras directas se promedian).
 *  - la fase 1 del laboratorio cuando existe: `PREDICCIONES.csv` (sellado) o, si aún no, `directo/agregado.json` y
 *    sus partidas terminadas.
 * Calificación: Brier (y log) contra `arbrain/mundo/preguntas/resoluciones.json`; mientras no haya resolución, «pendiente
 * (resuelve AAAA-MM-DD)». Siempre: distancia al mercado y distancia entre condiciones del mismo tipo.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cargarConfigV2, cargarFichas, cargarPreguntas, cargarPrompts, cargarResoluciones, PLANTILLAS_V2, type Config, type ConfigV2 } from './datos.js'
import { jeffreys, leerDirectoFase1, leerPartidasFase1, leerPrediccionesCsv, leerResolucionesCsv, type PrediccionFase1 } from './fase1.js'
import { elegirModelo, type Lanzador, type Lectura } from './modelo.js'
import { claveCondicion, correrCorrida, type Condicion, type Corrida, type Tipo } from './partida.js'
import { correrCorridaV2, prepararV2, type CorridaV2 } from './motor2.js'
import { corridasV3 } from './motor3.js'
import type { Presupuesto } from './presupuesto.js'
import { dirFase1, dirPartidas } from './rutas.js'
import type { Pregunta, Resolucion } from './tipos.js'

export interface Celda { p: number; n: number | null; detalle: string; corridas: string[] }
export interface Fila { clave: string; tipo: string; modelo: string; prompts: string; fichas: string; turnos: number | null; fuente: string; celdas: Record<string, Celda>; motor?: string }

/** El modelo con que corrió la fase 1 sellada (su DISENO.md): una etiqueta de datos externos, no configuración. */
const MODELO_FASE1 = 'claude-opus-5-5 (motor de la fase 1, DISENO.md)'

export const brier = (p: number, y: 0 | 1) => (p - y) ** 2
export const logLoss = (p: number, y: 0 | 1) => { const q = Math.min(1 - 1e-6, Math.max(1e-6, p)); return -(y * Math.log(q) + (1 - y) * Math.log(1 - q)) }

/** Todas las corridas de este corredor, agrupadas por condición y pregunta. */
export function recolectar(dir: string, ids?: string[]): { filas: Fila[]; avisos: string[] } {
  const avisos: string[] = []
  if (!existsSync(dir)) return { filas: [], avisos }
  const filas = new Map<string, Fila>()
  /** Segundo estimador de las mismas partidas: la p que el árbitro escribió en t1 antes de tirar dados. Va como fila
   *  propia (tipo «simulacion-arbitro») para que el Brier diga con el tiempo cuál de los dos sirve más. */
  const arbitro = new Map<string, Fila>()
  const acum = new Map<string, { k: number; n: number; suma: number; corridas: string[]; arbSuma: number; arbN: number }>()
  /** Motor v2: una corrida adjudica su pregunta principal y sus acompañantes; cada una suma a su celda. El motor v3
   *  (mundo completo) tiene la misma forma: una corrida adjudica las 14. */
  const sumarV2 = (c: CorridaV2, ruta: string) => {
    const mv = (c as { motor: string }).motor
    if (c.estado === 'corriendo') { avisos.push(`${ruta}: corrida ${mv} «corriendo» (cortada o en curso): no entra a la tabla hasta reanudarla con --corrida ${c.id}`); return }
    if (c.estado === 'incompleta') avisos.push(`${ruta}: incompleta (${c.resultado.invalidas} inválida/s); cuentan solo sus partidas válidas`)
    const prueba = c.proposito === 'prueba'
    const molde = { modelo: c.condicion.modelosTexto, prompts: c.condicion.prompts, fichas: c.condicion.fichas, turnos: c.turnos.length, motor: c.condicion.motor }
    // Las corridas de prueba no son predicciones: la fila lo dice (y si mezcla, también).
    const fila = filas.get(c.clave)
    if (!fila) filas.set(c.clave, { clave: c.clave, tipo: 'simulacion', ...molde, fuente: `arbrain ${mv}${prueba ? ' · corrida de prueba' : ''}`, celdas: {} })
    else if (prueba !== fila.fuente.includes('prueba') || (fila.fuente.includes('corrida de prueba') && !prueba)) fila.fuente = `arbrain ${mv} · incluye corridas de prueba`
    for (const [qid, r] of Object.entries(c.resultados ?? {})) {
      if ((ids && !ids.includes(qid)) || !r.n) continue
      const k = `${c.clave}#${qid}`
      const a = acum.get(k) ?? { k: 0, n: 0, suma: 0, corridas: [], arbSuma: 0, arbN: 0 }
      a.k += r.k; a.n += r.n; a.corridas.push(c.id)
      if (r.pArbitro !== null) { a.arbSuma += r.pArbitro * r.n; a.arbN += r.n }
      acum.set(k, a)
      filas.get(c.clave)!.celdas[qid] = { p: jeffreys(a.k, a.n), n: a.n, detalle: `${a.k}/${a.n} SÍ`, corridas: a.corridas }
      if (a.arbN) {
        const ka = `${c.clave}|p-arbitro`
        if (!arbitro.has(ka)) arbitro.set(ka, { clave: ka, tipo: 'simulacion-arbitro', ...molde, fuente: filas.get(c.clave)!.fuente, celdas: {} })
        arbitro.get(ka)!.celdas[qid] = { p: a.arbSuma / a.arbN, n: a.arbN, detalle: `media de ${a.arbN} árbitros (antes de dados)`, corridas: a.corridas }
      }
    }
  }
  for (const qid of readdirSync(dir).filter(x => /^P\d+$/.test(x)).sort()) {
    for (const cid of readdirSync(join(dir, qid)).sort()) {
      const f = join(dir, qid, cid, 'corrida.json')
      if (!existsSync(f)) continue
      let c: Corrida
      try { c = JSON.parse(readFileSync(f, 'utf8')) as Corrida } catch { avisos.push(`${qid}/${cid}: corrida.json ilegible`); continue }
      if ((c as unknown as CorridaV2).motor === 'v2') { sumarV2(c as unknown as CorridaV2, `${qid}/${cid}`); continue }
      if (ids && !ids.includes(qid)) continue
      if (c.estado === 'corriendo') { avisos.push(`${qid}/${cid}: corrida «corriendo» (cortada o en curso): no entra a la tabla hasta reanudarla con --corrida ${c.id}`); continue }
      if (!c.resultado.n) continue
      if (c.estado === 'incompleta') avisos.push(`${qid}/${cid}: incompleta (${c.resultado.invalidas} inválida/s); cuentan solo sus partidas válidas`)
      const modelo = c.medido.modelosEfectivos.length === 1 ? c.medido.modelosEfectivos[0] : c.condicion.modelo
      const molde = { modelo, prompts: c.condicion.prompts, fichas: c.condicion.fichas, turnos: c.condicion.turnos, fuente: 'arbrain v1' }
      if (!filas.has(c.clave)) filas.set(c.clave, { clave: c.clave, tipo: c.tipo, ...molde, celdas: {} })
      const k = `${c.clave}#${qid}`
      const a = acum.get(k) ?? { k: 0, n: 0, suma: 0, corridas: [], arbSuma: 0, arbN: 0 }
      a.k += c.resultado.k; a.n += c.resultado.n; a.suma += (c.resultado.p ?? 0) * c.resultado.n; a.corridas.push(cid)
      if (c.resultado.pArbitroT1 !== null) { a.arbSuma += c.resultado.pArbitroT1 * c.resultado.n; a.arbN += c.resultado.n }
      acum.set(k, a)
      if (c.tipo === 'simulacion') {
        filas.get(c.clave)!.celdas[qid] = { p: jeffreys(a.k, a.n), n: a.n, detalle: `${a.k}/${a.n} SÍ`, corridas: a.corridas }
        if (a.arbN) {
          const ka = `${c.clave}|p-arbitro-t1`
          if (!arbitro.has(ka)) arbitro.set(ka, { clave: ka, tipo: 'simulacion-arbitro', ...molde, celdas: {} })
          arbitro.get(ka)!.celdas[qid] = { p: a.arbSuma / a.arbN, n: a.arbN, detalle: `media de ${a.arbN} árbitros en t1`, corridas: a.corridas }
        }
      } else filas.get(c.clave)!.celdas[qid] = { p: a.suma / a.n, n: a.n, detalle: `${a.n} muestras`, corridas: a.corridas }
    }
  }
  for (const c of corridasV3(dir)) sumarV2(c as unknown as CorridaV2, `mundo/${c.id}`)
  // Una versión con dos huellas = alguien la editó sin subirla.
  for (const campo of ['prompts', 'fichas', 'motor'] as const) {
    const porVersion = new Map<string, Set<string>>()
    for (const f of filas.values()) { const x = f[campo]; if (!x) continue; const [v] = x.split('@'); (porVersion.get(v) ?? porVersion.set(v, new Set()).get(v)!).add(x) }
    for (const [v, hs] of porVersion) if (hs.size > 1) avisos.push(`${campo} ${v} aparece con ${hs.size} huellas (${[...hs].join(', ')}): se editó sin subir de versión; cada huella va como condición aparte`)
  }
  return { filas: [...filas.values(), ...arbitro.values()], avisos }
}

const filaDe = (clave: string, tipo: string, fuente: string, pred: PrediccionFase1, ids: string[], modelo: string): Fila => ({
  clave, tipo, modelo, prompts: 'fase 1', fichas: 'fase 1', turnos: null, fuente: `fase 1 · ${pred.fuente}`,
  celdas: Object.fromEntries(Object.entries(pred.p).filter(([id]) => ids.includes(id)).map(([id, p]) => [id, { p, n: null, detalle: pred.detalle?.[id] ?? '', corridas: [] }])),
})

/** Las condiciones de la fase 1 que existan hoy (PREDICCIONES.csv manda si ya está sellado). */
export function condicionesFase1(dir: string, preguntas: Pregunta[]): { filas: Fila[]; avisos: string[] } {
  const filas: Fila[] = [], avisos: string[] = []
  if (!existsSync(dir)) { avisos.push(`fase 1 no encontrada en ${dir}: sin sus condiciones`); return { filas, avisos } }
  const ids = preguntas.map(q => q.id)
  const csv = join(dir, 'PREDICCIONES.csv')
  let directo: PrediccionFase1 | undefined, sim: PrediccionFase1 | null | undefined
  if (existsSync(csv)) {
    try { const r = leerPrediccionesCsv(readFileSync(csv, 'utf8')); directo = r.directo; sim = r.simulacion } catch (e) { avisos.push(`fase 1: ${(e as Error).message}`) }
  }
  if (!directo && existsSync(join(dir, 'directo', 'agregado.json'))) {
    try { directo = leerDirectoFase1(readFileSync(join(dir, 'directo', 'agregado.json'), 'utf8')) } catch (e) { avisos.push(`fase 1 directo/agregado.json: ${(e as Error).message}`) }
  }
  if (!sim) sim = leerPartidasFase1(dir, preguntas)
  if (directo) filas.push(filaDe('fase1-directo', 'directo', 'fase 1', directo, ids, MODELO_FASE1))
  if (sim) filas.push(filaDe('fase1-simulacion', 'simulacion', 'fase 1', sim, ids, MODELO_FASE1))
  if (!existsSync(csv)) avisos.push('fase 1: aún sin PREDICCIONES.csv sellado; se leen sus archivos sueltos')
  return { filas, avisos }
}

/**
 * La verdad que califica: `RESOLUCIONES.csv` de la fase 1 (si existe) más `arbrain/mundo/preguntas/resoluciones.json`.
 * Si dicen cosas distintas de la misma pregunta, manda la de Arbrain y queda el aviso.
 */
export function resolucionesUnidas(raiz: string | undefined, fase1: string): { resoluciones: Record<string, Resolucion>; avisos: string[] } {
  const avisos: string[] = []
  let lab: Record<string, Resolucion> = {}
  const f = join(fase1, 'RESOLUCIONES.csv')
  if (existsSync(f)) { try { lab = leerResolucionesCsv(readFileSync(f, 'utf8')) } catch (e) { avisos.push(`fase 1: ${(e as Error).message}`) } }
  const propias = cargarResoluciones(raiz)
  for (const [id, r] of Object.entries(propias)) if (lab[id] && lab[id].resultado !== r.resultado) avisos.push(`${id}: la fase 1 dice ${String(lab[id].resultado)} y Arbrain ${String(r.resultado)}; manda Arbrain`)
  return { resoluciones: { ...lab, ...propias }, avisos }
}

export const filaMercado = (preguntas: Pregunta[]): Fila => ({
  clave: 'mercado', tipo: 'mercado', modelo: '—', prompts: '—', fichas: '—', turnos: null, fuente: 'Polymarket (snapshot de la fase 1)',
  celdas: Object.fromEntries(preguntas.map(q => [q.id, { p: q.mercado.precio, n: null, detalle: `bid ${q.mercado.bid ?? '?'} / ask ${q.mercado.ask ?? '?'}${q.mercado.liquidezBaja ? ' · liquidez baja' : ''}${q.mercado.capturado ? ` · ${q.mercado.capturado.slice(0, 16)}Z` : ''}`, corridas: [] }])),
})

export interface Tabla {
  generado: string
  preguntas: { id: string; texto: string; fechaResolucion: string; mercado: number; resolucion: Resolucion | null }[]
  filas: (Fila & { resumen: { distMercado: number | null; brier: number | null; logLoss: number | null; resueltas: number; pendientes: string } })[]
  entreCondiciones: { a: string; b: string; tipo: string; distMedia: number; preguntas: number }[]
  avisos: string[]
}

export function construirTabla(filas: Fila[], preguntas: Pregunta[], resoluciones: Record<string, Resolucion>, avisos: string[] = [], ahora = new Date()): Tabla {
  const mercado = Object.fromEntries(preguntas.map(q => [q.id, q.mercado.precio]))
  const out: Tabla['filas'] = filas.map(f => {
    const ids = Object.keys(f.celdas).filter(id => mercado[id] !== undefined)
    const dist = ids.map(id => Math.abs(f.celdas[id].p - mercado[id]))
    const resueltas = ids.filter(id => resoluciones[id] && resoluciones[id].resultado !== null)
    const b = resueltas.map(id => brier(f.celdas[id].p, resoluciones[id].resultado as 0 | 1))
    const l = resueltas.map(id => logLoss(f.celdas[id].p, resoluciones[id].resultado as 0 | 1))
    const pend = preguntas.filter(q => ids.includes(q.id) && !resueltas.includes(q.id)).map(q => q.fechaResolucion).sort()
    const media = (xs: number[]) => xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null
    return { ...f, resumen: { distMercado: f.tipo === 'mercado' ? 0 : media(dist), brier: media(b), logLoss: media(l), resueltas: resueltas.length, pendientes: pend.length ? `pendiente: ${pend.length} sin resolver (la primera resuelve ${pend[0]})` : '' } }
  })
  const entre: Tabla['entreCondiciones'] = []
  for (let i = 0; i < filas.length; i++) for (let j = i + 1; j < filas.length; j++) {
    const a = filas[i], b = filas[j]
    if (a.tipo !== b.tipo || a.tipo === 'mercado') continue
    const comunes = Object.keys(a.celdas).filter(id => b.celdas[id])
    if (!comunes.length) continue
    entre.push({ a: a.clave, b: b.clave, tipo: a.tipo, distMedia: comunes.reduce((s, id) => s + Math.abs(a.celdas[id].p - b.celdas[id].p), 0) / comunes.length, preguntas: comunes.length })
  }
  return {
    generado: ahora.toISOString(),
    preguntas: preguntas.map(q => ({ id: q.id, texto: q.preguntaEs, fechaResolucion: q.fechaResolucion, mercado: q.mercado.precio, resolucion: resoluciones[q.id] ?? null })),
    filas: out, entreCondiciones: entre, avisos,
  }
}

const pc = (x: number | null) => x === null ? '—' : `${(x * 100).toFixed(1)} %`
const f3 = (x: number | null) => x === null ? '—' : x.toFixed(3)

export function tablaMarkdown(t: Tabla, comandos: string[] = []): string {
  const ids = t.preguntas.map(q => q.id).filter(id => t.filas.some(f => f.tipo !== 'mercado' && f.celdas[id]))
  const qs = t.preguntas.filter(q => ids.includes(q.id))
  const l: string[] = [`# Calificación · modelo del mundo (${t.generado.slice(0, 16).replace('T', ' ')} UTC)`, '']
  l.push('Condición = (tipo, motor, modelo por actor, versión de prompts, versión de fichas, turnos). Brier = (p − resultado)², menor es mejor; «pendiente» hasta la fecha de resolución.', '')
  l.push('## Preguntas', '', '| ID | Pregunta | Resuelve | Mercado | Resolución |', '|---|---|---|---|---|')
  for (const q of qs) l.push(`| ${q.id} | ${q.texto} | ${q.fechaResolucion} | ${pc(q.mercado)} | ${q.resolucion ? (q.resolucion.resultado === null ? 'anulada' : q.resolucion.resultado ? 'SÍ' : 'NO') + ` (${q.resolucion.fecha})` : `pendiente hasta ${q.fechaResolucion}`} |`)
  l.push('', '## Probabilidad por condición', '')
  l.push(`| Condición | Modelo | Prompts | Fichas | ${qs.map(q => q.id).join(' | ')} | Dist. media al mercado | Brier | Log |`, `|---|---|---|---|${qs.map(() => '---|').join('')}---|---|---|`)
  for (const f of t.filas) {
    const celdas = qs.map(q => { const c = f.celdas[q.id]; if (!c) return '—'; const y = q.resolucion?.resultado; return `${pc(c.p)}${c.detalle ? ` (${c.detalle})` : ''}${y === 0 || y === 1 ? ` · B ${f3(brier(c.p, y))}` : ''}` })
    const nombre = f.tipo === 'mercado' ? 'mercado' : `${f.tipo}${f.turnos ? ` T${f.turnos}` : ''} · ${f.fuente}`
    l.push(`| ${nombre} | ${f.modelo} | ${f.prompts} | ${f.fichas} | ${celdas.join(' | ')} | ${f.tipo === 'mercado' ? '0 (referencia)' : f3(f.resumen.distMercado)} | ${f.resumen.brier === null ? (f.resumen.pendientes || 'pendiente') : `${f3(f.resumen.brier)} (${f.resumen.resueltas} resueltas)`} | ${f3(f.resumen.logLoss)} |`)
  }
  if (t.entreCondiciones.length) {
    l.push('', '## Distancia entre condiciones del mismo tipo (media de |Δp| en preguntas comunes)', '', '| Tipo | A | B | Preguntas | Distancia |', '|---|---|---|---|---|')
    for (const e of t.entreCondiciones) l.push(`| ${e.tipo} | ${e.a} | ${e.b} | ${e.preguntas} | ${f3(e.distMedia)} |`)
  }
  if (t.avisos.length) l.push('', '## Avisos', '', ...t.avisos.map(a => `- ${a}`))
  if (comandos.length) l.push('', '## Volver a correr (desde `arbrain/server`)', '', '```bash', ...comandos, '```')
  return l.join('\n') + '\n'
}

export function comandosRepetir(ids: string[]): string[] {
  const lista = ids.join(',') || 'P01'
  return [
    `npx tsx src/mundo/cli.ts evaluar ${lista}                       # con el modelo de la casa (harness/claude.ts)`,
    `npx tsx src/mundo/cli.ts evaluar ${lista} --modelo <otro-modelo> # override solo para comparar`,
    `CABINA_MODELO_CLAUDE=<otro-modelo> npx tsx src/mundo/cli.ts evaluar ${lista}  # o cambiando la casa`,
    `npx tsx src/mundo/cli.ts calificar ${lista}                     # re-califica sin llamar al modelo`,
  ]
}

function guardar(t: Tabla, md: string, dir: string): string[] {
  const d = join(dir, 'calificaciones')
  mkdirSync(d, { recursive: true })
  const sello = t.generado.slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
  const archivos = [join(d, `tabla-${sello}.md`), join(d, `tabla-${sello}.json`), join(d, 'tabla-ultima.md'), join(d, 'tabla-ultima.json')]
  writeFileSync(archivos[0], md); writeFileSync(archivos[1], JSON.stringify(t, null, 1) + '\n')
  writeFileSync(archivos[2], md); writeFileSync(archivos[3], JSON.stringify(t, null, 1) + '\n')
  return archivos
}

export interface PedidoCalificar { ids?: string[]; config: Config; dirPartidas?: string; dirFase1?: string; raiz?: string; guardarEn?: string | null }

/** Re-califica sin llamar al modelo: junta condiciones, compara y guarda la tabla. */
export function calificar(o: PedidoCalificar): { tabla: Tabla; markdown: string; archivos: string[] } {
  const preguntas = cargarPreguntas(o.config.preguntas, o.raiz).preguntas.filter(q => !o.ids || o.ids.includes(q.id))
  const dir = o.dirPartidas ?? dirPartidas()
  const propias = recolectar(dir, o.ids)
  const f1 = condicionesFase1(o.dirFase1 ?? dirFase1(), preguntas)
  const ids = preguntas.map(q => q.id).filter(id => [...propias.filas, ...f1.filas].some(f => f.celdas[id]))
  const qs = preguntas.filter(q => !o.ids ? ids.includes(q.id) : true)
  const res = resolucionesUnidas(o.raiz, o.dirFase1 ?? dirFase1())
  const tabla = construirTabla([filaMercado(qs), ...f1.filas, ...propias.filas], qs, res.resoluciones, [...propias.avisos, ...f1.avisos, ...res.avisos])
  const markdown = tablaMarkdown(tabla, comandosRepetir(qs.map(q => q.id)))
  const archivos = o.guardarEn === null ? [] : guardar(tabla, markdown, o.guardarEn ?? dir)
  return { tabla, markdown, archivos }
}

export interface PedidoEvaluar {
  ids: string[]; tipos: Tipo[]; modelo?: string; partidas?: number; turnos?: number; nueva?: boolean; config: Config; lanzar: Lanzador; log?: (s: string) => void
  dirPartidas?: string; dirFase1?: string; raiz?: string
  /** Motor de la simulación (el directo siempre es el de v1: es el control). Sin valor: `config.json → motor`. */
  motor?: string; configV2?: ConfigV2; acompanantes?: boolean; proposito?: 'prueba' | 'evaluacion'; nota?: string; presupuesto?: Presupuesto; env?: Lectura
}

/** Corre lo que falte de cada (pregunta, tipo) bajo la condición actual y califica. Lo ya corrido se reutiliza. */
export async function evaluar(o: PedidoEvaluar) {
  const dir = o.dirPartidas ?? dirPartidas()
  const preguntas = cargarPreguntas(o.config.preguntas, o.raiz)
  const prompts = cargarPrompts(o.config.prompts, o.raiz), fichas = cargarFichas(o.config.fichas, o.raiz)
  const motor = o.motor ?? o.config.motor
  const hechas = recolectar(dir).filas
  for (const id of o.ids) {
    const q = preguntas.preguntas.find(x => x.id === id)
    if (!q) throw new Error(`No existe ${id} en preguntas/${preguntas.version}`)
    for (const tipo of o.tipos) {
      if (tipo === 'simulacion' && motor === 'v2') {
        const c2 = o.configV2 ?? cargarConfigV2(o.raiz)
        const p2 = cargarPrompts(c2.prompts, o.raiz, PLANTILLAS_V2), f2 = cargarFichas(c2.fichas, o.raiz)
        const { clave } = prepararV2({ principal: q, preguntas, config: c2, prompts: p2, fichas: f2, override: o.modelo, acompanantes: o.acompanantes, env: o.env })
        if (!o.nueva && hechas.some(f => f.clave === clave && f.celdas[id])) { o.log?.(`${id} · simulacion v2: ya corrida bajo ${clave}; se reutiliza (usa --nueva para sumar partidas)`); continue }
        o.log?.(`${id} · simulacion v2: corriendo bajo ${clave}`)
        await correrCorridaV2({ dirPartidas: dir, principal: q, preguntas, config: c2, prompts: p2, fichas: f2, lanzar: o.lanzar, n: o.partidas, override: o.modelo, acompanantes: o.acompanantes, proposito: o.proposito, nota: o.nota, presupuesto: o.presupuesto, env: o.env, log: o.log })
        continue
      }
      if (tipo === 'simulacion' && motor === 'v3') throw new Error('El motor v3 juega el mundo completo (las 14 preguntas en cada partida): usa «cli.ts correr mundo --partidas N» y «cli.ts directo»; «calificar» suma sus corridas a la tabla')
      if (tipo === 'simulacion' && motor !== 'v1') throw new Error(`Motor desconocido «${motor}» (hay v1, v2, v3)`)
      const m = elegirModelo(o.modelo, o.env)
      const condicion: Condicion = { tipo, modelo: m.modelo, modeloOrigen: m.origen, prompts, fichas, preguntas, turnos: o.turnos ?? o.config.partida.turnos }
      const clave = claveCondicion(condicion)
      if (!o.nueva && hechas.some(f => f.clave === clave && f.celdas[id])) { o.log?.(`${id} · ${tipo}: ya corrida bajo ${clave}; se reutiliza (usa --nueva para sumar partidas)`); continue }
      o.log?.(`${id} · ${tipo}: corriendo bajo ${clave}`)
      await correrCorrida({ dirPartidas: dir, pregunta: q, condicion, config: o.config, prompts, fichas, lanzar: o.lanzar, n: o.partidas, log: o.log })
    }
  }
  return calificar({ ids: o.ids, config: o.config, dirPartidas: dir, dirFase1: o.dirFase1, raiz: o.raiz })
}
