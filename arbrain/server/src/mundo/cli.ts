/**
 * CLI de la casa de los jugadores. Desde `arbrain/server`:
 *
 *   npx tsx src/mundo/cli.ts modelo [P01]                   qué modelo contesta por actor y rol, y de dónde sale
 *   npx tsx src/mundo/cli.ts importar [--version v1] [--origen <carpeta>]   fase 1 (o su sucesora, p. ej. fase-1b/) → fichas/<v> (+ preguntas/<v>.json si la carpeta las trae)
 *   npx tsx src/mundo/cli.ts correr mundo [--partidas N] [--prueba] [--corrida ID] [--fichas v1|v2] [--modelo X] [--nota T]
 *                                                           motor v3: los 11 actores juegan juntos y cada partida adjudica las 14 preguntas
 *   npx tsx src/mundo/cli.ts directo [P01,P02] [--fichas v1|v2] [--muestras 5] [--modelo X] [--nueva]
 *                                                           el control del motor v3 (tabla de modelos, prompts v3, las fichas que se pidan)
 *   npx tsx src/mundo/cli.ts exportar-1b --destino <carpeta> [--fichas v2] [--clave K] [--incluir-prueba]
 *                                                           PREDICCIONES-1b.csv + METRICAS-1b.json
 *   npx tsx src/mundo/cli.ts inteligencia --destino <carpeta> [--juez] [--muestra 40] [--semilla S] [--fichas v2] [--clave K] [--incluir-prueba] [--svg]
 *                                                           «¿influye la inteligencia?»: INTELIGENCIA.md/.json/.png; solo --juez llama al modelo (tabla → modelos.juez)
 *   npx tsx src/mundo/cli.ts correr P01 [--motor v1|v2] [--partidas N] [--modelo X] [--corrida ID] [--prueba] [--nota T] [--sin-acompanantes]
 *                                                           v1 además: [--tipo simulacion|directo] [--turnos T]
 *   npx tsx src/mundo/cli.ts evaluar P01,P02 [--motor v1|v2] [--tipos simulacion,directo] [--partidas N] [--modelo X] [--nueva] [--prueba]
 *   npx tsx src/mundo/cli.ts calificar [P01,P02]            re-califica sin llamar al modelo (tabla en DIR_MUNDO/partidas/calificaciones)
 *   npx tsx src/mundo/cli.ts resolver P01 si|no|anulada --fuente URL
 *   npx tsx src/mundo/cli.ts presupuesto                    llamadas usadas contra el tope (config.json → presupuesto)
 *   npx tsx src/mundo/cli.ts compromiso codificar [P01,P02] [--fase1c <carpeta>] [--sin-guardia]
 *                                                           fase 1c: Haiku codifica x, s, c y rango por actor (3 veces por pregunta), tras verificar
 *                                                           que el prerregistro está commiteado y empujado (tabla → modelos.compromiso)
 *   npx tsx src/mundo/cli.ts compromiso calcular [--fase1c <carpeta>]
 *                                                           sin modelo: PREDICCIONES-1c.csv, RESULTADOS-1c.json y la tabla (compromiso y statu quo)
 *   npx tsx src/mundo/cli.ts globo                          re-emite las partidas v2 y v3 para el globo (DIR_MUNDO/partidas/v2/ y v3/)
 *
 * El motor por defecto es `config.json → motor`. Toda llamada real pasa por el presupuesto: al tope, o ante un límite de
 * uso de la suscripción (rate_limit_event que no sea allowed ni allowed_warning, o un error de límite), el motor se
 * detiene (código de salida 3) y la corrida se reanuda con --corrida. allowed_warning no detiene: queda la utilización.
 * El modelo: tabla `config.json → modelos` (por actor o rol) sobre el default de cabina/harness/claude.ts;
 * `--modelo` pisa todo y queda marcado como override (solo para comparar).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calificar, evaluar } from './arnes.js'
import { calcularCompromiso, codificarCompromiso } from './compromiso-cli.js'
import { cargarCasa, cargarConfig, cargarConfigV2, cargarConfigV3, cargarFichas, cargarPreguntas, cargarPrompts, PLANTILLAS_V2, PLANTILLAS_V3 } from './datos.js'
import { exportar1b } from './exportar1b.js'
import { emitirGlobo, emitirGloboV3 } from './globo.js'
import { importarFase1 } from './importar.js'
import { inteligencia } from './inteligencia.js'
import { elegirModelo, lanzadorClaude, modeloPara } from './modelo.js'
import { correrCorridaV2, prepararV2 } from './motor2.js'
import { correrCorridaV3, correrDirectoV3, DIR_MUNDO_V3, llamadasPorPartidaV3, prepararV3 } from './motor3.js'
import { correrCorrida, Cupo, tomarCandado, type Condicion, type Tipo } from './partida.js'
import { conPresupuesto, esDetenido, Presupuesto } from './presupuesto.js'
import { dirFase1, dirPartidas, RAIZ_MUNDO } from './rutas.js'

function opciones(argv: string[]): { pos: string[]; op: Record<string, string | true> } {
  const pos: string[] = [], op: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1]; if (v !== undefined && !v.startsWith('--')) { op[k] = v; i++ } else op[k] = true }
    else pos.push(a)
  }
  return { pos, op }
}
const texto = (v: string | true | undefined) => typeof v === 'string' ? v : undefined
const entero = (v: string | true | undefined) => typeof v === 'string' ? Number.parseInt(v, 10) : undefined
const log = (s: string) => process.stderr.write(`[mundo] ${new Date().toISOString().slice(11, 19)} ${s}\n`)
const TIPOS: Tipo[] = ['simulacion', 'directo']
const tipos = (s: string) => { const t = s.split(',').filter(Boolean); for (const x of t) if (!TIPOS.includes(x as Tipo)) throw new Error(`Tipo desconocido «${x}» (hay: ${TIPOS.join(', ')})`); return t as Tipo[] }

export async function principal(argv: string[]): Promise<number> {
  const [cmd, ...resto] = argv
  const { pos, op } = opciones(resto)
  const casa = cargarCasa()
  const motor = texto(op.motor) ?? casa.motor
  const presupuesto = () => Presupuesto.de(casa, dirPartidas())
  if (cmd === 'modelo') {
    const v2 = cargarConfigV2()
    const actores = pos[0] ? cargarPreguntas(casa.preguntas).preguntas.find(q => q.id === pos[0])?.actores ?? [] : Object.keys(v2.sedes)
    const tabla = Object.fromEntries([['arbitro', modeloPara('arbitro', null, casa.modelos, texto(op.modelo))], ['directo', modeloPara('directo', null, casa.modelos, texto(op.modelo))], ['juez', modeloPara('juez', null, casa.modelos, texto(op.modelo))], ...actores.map(j => [j, modeloPara('jugador', j, casa.modelos, texto(op.modelo))])])
    console.log(JSON.stringify({ porActor: tabla, motorV1: elegirModelo(texto(op.modelo)), como: 'claude -p --output-format stream-json (suscripción del CLI; sin ANTHROPIC_API_KEY)', cambiar: 'un actor o un rol: arbrain/mundo/config.json → modelos.<id|jugador|arbitro|directo|juez>; toda la casa: modeloDefault de arbrain/server/src/cabina/harness/claude.ts o CABINA_MODELO_CLAUDE en arbrain/server/.env' }, null, 1))
    return 0
  }
  if (cmd === 'presupuesto') { console.log(JSON.stringify(presupuesto().resumen(), null, 1)); return 0 }
  if (cmd === 'globo') { const r = emitirGlobo(dirPartidas()), r3 = emitirGloboV3(dirPartidas()); console.log(JSON.stringify({ v2: { partidas: r.indice.partidas.length, indice: r.archivos.at(-1) }, v3: { partidas: r3.indice.partidas.length, indice: r3.archivos.at(-1) } }, null, 1)); return 0 }
  if (cmd === 'importar') {
    const r = importarFase1({ dir: texto(op.origen) ?? texto(op.dir) ?? dirFase1(), version: texto(op.version) ?? cargarConfig().fichas })
    console.log(JSON.stringify(r, null, 1))
    return 0
  }
  if (cmd === 'exportar-1b') {
    const destino = texto(op.destino)
    if (!destino) throw new Error('Uso: exportar-1b --destino <carpeta> [--fichas v2] [--clave K] [--incluir-prueba]')
    const config = cargarConfigV3()
    const r = exportar1b({ dirPartidas: dirPartidas(), destino, preguntas: cargarPreguntas(texto(op.preguntas) ?? config.preguntas), config, fichas: texto(op.fichas), clave: texto(op.clave), incluirPrueba: op['incluir-prueba'] === true, csvFase1: join(dirFase1(), 'PREDICCIONES.csv') })
    console.log(JSON.stringify({ archivos: r.archivos, condicion: r.metricas.condicion, global: (r.metricas as { global: unknown }).global }, null, 1))
    return 0
  }
  if (cmd === 'inteligencia') {
    const destino = texto(op.destino)
    if (!destino) throw new Error('Uso: inteligencia --destino <carpeta> [--juez] [--muestra 40] [--semilla S] [--fichas v2] [--clave K] [--incluir-prueba] [--svg]')
    const config = cargarConfigV3()
    const muestra = entero(op.muestra)
    let juez: { lanzar: ReturnType<typeof conPresupuesto>; cupo: Cupo } | undefined
    let soltar = () => {}
    const pres = presupuesto()
    if (op.juez === true) {
      const pedidas = 2 * (muestra ?? 40) * config.intentos
      if (pedidas > pres.restantes()) throw new Error(`El juez pide hasta ${pedidas} llamadas (con reintentos) y quedan ${pres.restantes()} de ${pres.tope}`)
      soltar = tomarCandado(dirPartidas())
      juez = { lanzar: conPresupuesto(lanzadorClaude(), pres), cupo: new Cupo(config.concurrencia) }
      log(`inteligencia · juez ${modeloPara('juez', null, config.modelos).modelo} · hasta ${2 * (muestra ?? 40)} casos · presupuesto ${pres.usadas()} de ${pres.tope}`)
    }
    const antes = pres.usadas()
    const r = await inteligencia({ dirPartidas: dirPartidas(), dirFase1: dirFase1(), destino, preguntas: cargarPreguntas(texto(op.preguntas) ?? config.preguntas), config, cargarFichas: v => cargarFichas(v), fichas: texto(op.fichas), clave: texto(op.clave), incluirPrueba: op['incluir-prueba'] === true, juez, muestra, semilla: texto(op.semilla), grafica: op.svg ? 'svg' : 'auto', log }).finally(soltar)
    const j = r.json as { medible: { juez: Record<string, unknown> }; fuentes: Record<string, unknown>; avisos: string[] }
    console.log(JSON.stringify({ archivos: r.archivos, partidasHaikuV3: j.fuentes.partidasHaikuV3, juez: { corrido: j.medible.juez.corrido, casos: j.medible.juez.casos, juzgados: j.medible.juez.juzgados, pendientes: j.medible.juez.llamadasEstimadas, llamadasHechas: juez ? pres.usadas() - antes : 0 }, avisos: j.avisos }, null, 1))
    return 0
  }
  if (cmd === 'compromiso') {
    const sub = pos[0]
    const dir = texto(op.fase1c) ?? join(dirFase1(), 'fase-1c')
    if (sub === 'codificar') {
      const r = await codificarCompromiso({ dirFase1: dirFase1(), dir1c: dir, ids: (pos[1] ?? '').split(',').filter(Boolean), guardia: op['sin-guardia'] !== true, presupuesto: presupuesto(), log })
      console.log(JSON.stringify(r, null, 1))
      return 0
    }
    if (sub === 'calcular') {
      const r = calcularCompromiso({ dirFase1: dirFase1(), dir1c: dir })
      console.log(r.tabla)
      log(`archivos: ${r.archivos.join(' · ')}`)
      return 0
    }
    throw new Error('Uso: compromiso codificar [P01,P02] [--fase1c <carpeta>] [--sin-guardia] | compromiso calcular [--fase1c <carpeta>]')
  }
  if (cmd === 'directo') {
    const config = cargarConfigV3()
    const preguntas = cargarPreguntas(texto(op.preguntas) ?? config.preguntas)
    const ids = (pos[0] ?? '').split(',').filter(Boolean)
    const prompts = cargarPrompts(config.prompts, undefined, PLANTILLAS_V3), fichas = cargarFichas(texto(op.fichas) ?? config.fichas)
    const pres = presupuesto()
    const n = entero(op.muestras) ?? config.directo.muestras
    const qs = ids.length ? ids.length : preguntas.preguntas.length
    if (qs * n > pres.restantes()) throw new Error(`El directo pide hasta ${qs * n} llamadas y quedan ${pres.restantes()} de ${pres.tope}`)
    log(`directo v3 · ${qs} pregunta(s) × ${n} muestras · fichas ${fichas.version}@${fichas.huella} · prompts ${prompts.version}@${prompts.huella} · presupuesto ${pres.usadas()} de ${pres.tope}`)
    const t0 = Date.now()
    const soltar = tomarCandado(dirPartidas())
    const cs = await correrDirectoV3({ dirPartidas: dirPartidas(), preguntas, ids: ids.length ? ids : undefined, config, prompts, fichas, lanzar: conPresupuesto(lanzadorClaude(), pres), muestras: n, override: texto(op.modelo), nueva: op.nueva === true, log }).finally(soltar)
    console.log(JSON.stringify({ fichas: `${fichas.version}@${fichas.huella}`, corridas: cs.map(c => ({ pregunta: c.pregunta, corrida: c.id, estado: c.estado, p: c.resultado.p, n: c.resultado.n, modelo: c.condicion.modelo, muestras: c.muestras.map(m => m.p) })), presupuesto: `${pres.usadas()} de ${pres.tope}`, minutos: Math.round((Date.now() - t0) / 600) / 100 }, null, 1))
    return cs.every(c => c.estado === 'completa') ? 0 : 2
  }
  if (cmd === 'correr' && pos[0] === 'mundo') {
    const config = cargarConfigV3()
    const preguntas = cargarPreguntas(texto(op.preguntas) ?? config.preguntas)
    const prompts = cargarPrompts(config.prompts, undefined, PLANTILLAS_V3)
    const fv = texto(op.fichas) ?? config.fichas
    let fichas
    try { fichas = cargarFichas(fv) } catch (e) { throw new Error(`${(e as Error).message}. Con la información de la fase 1: --fichas v1`) }
    const pres = presupuesto()
    const p = prepararV3({ preguntas, config, prompts, fichas, override: texto(op.modelo) })
    log(`mundo · motor v3@${config.motorVersion.huella} · ${p.preguntas.length} preguntas · turnos ${p.turnos.map(t => `${t.id} ${t.desde}..${t.hasta}`).join(', ')} · ${p.jugadores.length} jugadores · fichas ${fichas.version}@${fichas.huella}`)
    for (const [k, m] of [['arbitro', p.condicion.modelos.arbitro], ...Object.entries(p.condicion.modelos.jugadores)] as const) log(`  modelo ${k}: ${m.modelo} (${m.origen})`)
    log(`presupuesto: ${pres.usadas()} de ${pres.tope} (${pres.archivo}) · ≈${llamadasPorPartidaV3(p.turnos.length, p.jugadores.length)} llamadas por partida · ${config.partida.enVuelo} partidas en vuelo · ${config.concurrencia} procesos`)
    const t0 = Date.now()
    const soltar = tomarCandado(dirPartidas())
    const c = await correrCorridaV3({ dirPartidas: dirPartidas(), preguntas, config, prompts, fichas, lanzar: conPresupuesto(lanzadorClaude(), pres), n: entero(op.partidas), corridaId: texto(op.corrida), override: texto(op.modelo), proposito: op.prueba ? 'prueba' : 'evaluacion', nota: texto(op.nota) ?? (op.prueba ? 'Corrida de prueba de punta a punta del motor v3.' : ''), presupuesto: pres, log }).finally(soltar)
    const g = emitirGloboV3(dirPartidas())
    console.log(JSON.stringify({
      corrida: c.id, dir: join(dirPartidas(), DIR_MUNDO_V3, c.id), estado: c.estado, proposito: c.proposito,
      resultados: Object.fromEntries(Object.entries(c.resultados).map(([q, r]) => [q, { p: r.p, k: r.k, n: r.n, pArbitro: r.pArbitro, pArbitroDesv: r.pArbitroDesv, mercado: p.preguntas.find(x => x.id === q)?.mercado.precio, turnos: r.turnos }])),
      pagos: c.pagos, medido: c.medido, porPartida: c.porPartida,
      auditoria: { ...c.auditoria, mundoNombraJugador: c.auditoria.mundoNombraJugador.length, ejecucionImprobable: c.auditoria.ejecucionImprobable.length, rechazosArbitro: c.auditoria.rechazosArbitro.length, rechazosJugador: c.auditoria.rechazosJugador.length },
      presupuesto: c.presupuesto, utilizacion: pres.resumen().utilizacion, globo: g.archivos.at(-1), avisos: c.avisos, minutos: Math.round((Date.now() - t0) / 600) / 100,
    }, null, 1))
    return c.estado === 'completa' ? 0 : 2
  }
  if (cmd === 'correr') {
    const id = pos[0]
    if (!id) throw new Error('Falta la pregunta: correr P01 (o «correr mundo» para el motor v3)')
    if (motor === 'v3') throw new Error('El motor v3 juega el mundo completo: «correr mundo --partidas N» (o --motor v2 / v1 para una pregunta)')
    const pres = presupuesto()
    const lanzar = conPresupuesto(lanzadorClaude(), pres)
    const t0 = Date.now()
    if (motor === 'v2') {
      const config = cargarConfigV2()
      const preguntas = cargarPreguntas(texto(op.preguntas) ?? config.preguntas)
      const q = preguntas.preguntas.find(x => x.id === id)
      if (!q) throw new Error(`No existe ${id} en preguntas/${preguntas.version}`)
      const prompts = cargarPrompts(config.prompts, undefined, PLANTILLAS_V2), fichas = cargarFichas(config.fichas)
      const acompanantes = op['sin-acompanantes'] === true ? false : undefined
      const p = prepararV2({ principal: q, preguntas, config, prompts, fichas, override: texto(op.modelo), acompanantes })
      log(`${id} · motor v2@${config.motorVersion.huella} · preguntas ${p.preguntas.map(x => x.id).join(', ')} · turnos ${p.turnos.map(t => t.id).join(', ')} · jugadores ${p.jugadores.join(', ')}`)
      for (const [k, m] of [['arbitro', p.condicion.modelos.arbitro], ...Object.entries(p.condicion.modelos.jugadores)] as const) log(`  modelo ${k}: ${m.modelo} (${m.origen})`)
      log(`presupuesto: ${pres.usadas()} de ${pres.tope} usadas`)
      const soltar = tomarCandado(dirPartidas())
      const c = await correrCorridaV2({ dirPartidas: dirPartidas(), principal: q, preguntas, config, prompts, fichas, lanzar, n: entero(op.partidas), corridaId: texto(op.corrida), override: texto(op.modelo), acompanantes, proposito: op.prueba ? 'prueba' : 'evaluacion', nota: texto(op.nota) ?? (op.prueba ? 'Corrida de prueba de punta a punta del motor v2 (etapa 2).' : ''), presupuesto: pres, log }).finally(soltar)
      const g = emitirGlobo(dirPartidas())
      console.log(JSON.stringify({ corrida: c.id, dir: join(dirPartidas(), q.id, c.id), estado: c.estado, proposito: c.proposito, resultados: c.resultados, mercado: Object.fromEntries(p.preguntas.map(x => [x.id, x.mercado.precio])), medido: c.medido, auditoria: { ...c.auditoria, mundoNombraJugador: c.auditoria.mundoNombraJugador.length, ejecucionImprobable: c.auditoria.ejecucionImprobable.length, rechazosArbitro: c.auditoria.rechazosArbitro.length }, presupuesto: c.presupuesto, globo: g.archivos.at(-1), avisos: c.avisos, minutos: Math.round((Date.now() - t0) / 600) / 100 }, null, 1))
      return c.estado === 'completa' ? 0 : 2
    }
    const config = cargarConfig()
    const preguntas = cargarPreguntas(texto(op.preguntas) ?? config.preguntas)
    const q = preguntas.preguntas.find(x => x.id === id)
    if (!q) throw new Error(`No existe ${id} en preguntas/${preguntas.version}`)
    const [tipo] = tipos(texto(op.tipo) ?? 'simulacion')
    const m = elegirModelo(texto(op.modelo))
    if (Object.values(casa.modelos).some(Boolean)) log('aviso: el motor v1 ignora la tabla config.json → modelos (un modelo para todos)')
    const prompts = cargarPrompts(texto(op.prompts) ?? config.prompts), fichas = cargarFichas(texto(op.fichas) ?? config.fichas)
    const condicion: Condicion = { tipo, modelo: m.modelo, modeloOrigen: m.origen, prompts, fichas, preguntas, turnos: entero(op.turnos) ?? config.partida.turnos }
    log(`${id} · motor v1 · ${tipo} · ${m.modelo} (${m.origen}) · prompts ${prompts.version}@${prompts.huella} · fichas ${fichas.version}@${fichas.huella} · presupuesto ${pres.usadas()} de ${pres.tope}`)
    const soltar = tomarCandado(dirPartidas())
    const c = await correrCorrida({ dirPartidas: dirPartidas(), pregunta: q, condicion, config, prompts, fichas, lanzar, n: entero(op.partidas), jugadores: texto(op.jugadores)?.split(','), corridaId: texto(op.corrida), log }).finally(soltar)
    console.log(JSON.stringify({ corrida: c.id, dir: join(dirPartidas(), q.id, c.id), estado: c.estado, resultado: c.resultado, mercado: q.mercado.precio, medido: c.medido, avisos: c.avisos, presupuesto: `${pres.usadas()} de ${pres.tope}`, minutos: Math.round((Date.now() - t0) / 600) / 100 }, null, 1))
    return c.estado === 'completa' ? 0 : 2
  }
  if (cmd === 'evaluar') {
    const ids = (pos[0] ?? '').split(',').filter(Boolean)
    if (!ids.length) throw new Error('Falta la lista de preguntas: evaluar P01,P02')
    const pres = presupuesto()
    const soltar = tomarCandado(dirPartidas())
    const r = await evaluar({
      ids, tipos: tipos(texto(op.tipos) ?? 'simulacion,directo'), modelo: texto(op.modelo), partidas: entero(op.partidas), turnos: entero(op.turnos), nueva: op.nueva === true,
      config: cargarConfig(), motor, acompanantes: op['sin-acompanantes'] === true ? false : undefined, proposito: op.prueba ? 'prueba' : 'evaluacion', nota: texto(op.nota),
      presupuesto: pres, lanzar: conPresupuesto(lanzadorClaude(), pres), log,
    }).finally(soltar)
    if (motor === 'v2') emitirGlobo(dirPartidas())
    console.log(r.markdown)
    log(`tabla: ${r.archivos.join(' · ')} · presupuesto ${pres.usadas()} de ${pres.tope}`)
    return 0
  }
  if (cmd === 'calificar') {
    const ids = (pos[0] ?? '').split(',').filter(Boolean)
    const r = calificar({ ids: ids.length ? ids : undefined, config: cargarConfig() })
    console.log(r.markdown)
    log(`tabla: ${r.archivos.join(' · ')}`)
    return 0
  }
  if (cmd === 'resolver') {
    const [id, que] = pos
    const fuente = texto(op.fuente)
    if (!id || !['si', 'no', 'anulada'].includes(que ?? '') || !fuente) throw new Error('Uso: resolver P01 si|no|anulada --fuente URL')
    const f = join(RAIZ_MUNDO, 'preguntas', 'resoluciones.json')
    const d = JSON.parse(readFileSync(f, 'utf8')) as { resoluciones: Record<string, unknown> }
    d.resoluciones[id] = { resultado: que === 'si' ? 1 : que === 'no' ? 0 : null, fecha: texto(op.fecha) ?? new Date().toISOString().slice(0, 10), fuente, ...(texto(op.nota) ? { nota: texto(op.nota) } : {}) }
    writeFileSync(f, JSON.stringify(d, null, 1) + '\n')
    console.log(`${id} → ${que} (${fuente}). Re-califica: npx tsx src/mundo/cli.ts calificar`)
    return 0
  }
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
  return cmd ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal(process.argv.slice(2)).then(c => process.exit(c), e => {
    if (esDetenido(e)) { console.error(`[mundo] DETENIDO (${e.motivo}): ${e.message}`); process.exit(3) }
    console.error(`[mundo] ${(e as Error).message}`); process.exit(1)
  })
}
