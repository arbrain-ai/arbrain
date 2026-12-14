import { DUENO, DUENO_M } from './dueno.js'
import { configuredCronEnvironment } from './cron-account.js'
import { createRequire } from 'module'
const _require = createRequire(import.meta.url)
// cron-parser is CJS — use createRequire for reliable interop
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { parseExpression } = _require('cron-parser') as any
import { getDueTasks, createTask, updateTaskAfterRun, taskExists, deleteTask, listTasks, getDb, saveQueryUsage, type ScheduledTask } from './db.js'
import { runAgent, type AgentUsage } from './agent.js'
import { execFile } from 'child_process'
import { promisify } from 'util'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { logger } from './logger.js'
import { ALLOWED_CHAT_ID, PROJECT_ROOT, STORE_DIR } from './config.js'
import { puedeCorrer } from './cupo-crons.js'
import { perfilDeCron } from './perfil-trabajo.js'
import { mcCronResult } from './mc-client.js'
import { opsLogger } from './ops-logger.js'
import { autoCommitCronChanges } from './autoCommit.js'
import { readEnvFile } from './env.js'
import { esEdicionCliente } from './edicion.js'
import { avisarFinRutina } from './cliente/avisos-telefono.js'
import { avisarFinPrecargada, naceActiva, ofrecerActivar, prepararCorrida, pulirResultado, sembrarPrecargadas } from './cliente/rutinas-precargadas.js'
import { cerrarCorridaLoop, esLoop, opcionesLoop, promptDeCorridaLoop } from './cliente/loops.js'
import { confirmacionesDelDaemon } from './cliente/confirmaciones.js'
import { zonaDueno } from './zona.js'
import { carpetaOriginal } from './dueno.js'
import { faltaLlaveClaude, MENSAJE_FALTA_LLAVE } from './cliente/llaves.js'
import { tr } from './i18n/tr.js'
import { motorSuscripcion, MENSAJE_RUTINAS } from './cliente/suscripcion.js'
import { rutinasConLlaveTope } from './cliente/rutinas-llave.js'
import { MENSAJE_PAUSA, pausado } from './cliente/pausa.js'
import { cercaEspejo, derivarEspejo } from './cliente/espejo.js'
import { colaActiva, colaDelDaemon, DERIVAR_TRAS_MS, type ColaMemoria } from './cliente/cola-memoria.js'
import { iniciarNowAlumno, type RelojNow } from './cliente/now-alumno.js'
import { esTareaExtension, ErrorTareaExtension, type Corrida } from './extensiones/tareas.js'
import { corridaDelDaemon } from './extensiones/daemon.js'

let schedulerInterval: ReturnType<typeof setInterval> | null = null

// Only these jobs send output to Mission Control chat UI.
// Everything else runs silently (results stored in DB but no message sent).
// Excepción (4 oct 2026): los jobs con hilo en la carpeta «Rutinas» (arbrain/src/shared/constants/rutinas-hilos.ts)
// entregan su RESULTADO aunque salgan silent; lo decide el webhook, no esta lista. Sin push. v3 (10 oct 2026): los de
// «Reportes» llegan a la conversación favorita de Daniel y los de «Información», a la bitácora.
// 'evening-briefing' quitado en v40 (15 jul 2026): el job no existe en la DB
// desde hace tiempo (murió en el rediseño 80/20 de morning-briefing), era
// referencia muerta.
const VISIBLE_JOBS = new Set([
  'morning-briefing',
  // 'ritual-noche' quitado (10 oct 2026): el ritual ya no es aviso; lo inyecta el hook de contexto (agenda-context.py).
  'business-council',
  'monthly-review',
  // v42: mensual, dia 1 — SOLO habla si falta dictar el snapshot (output vacio = silencio)
  'snapshot-finanzas',
  // v91 (14 dic 2026): el resumen de decisiones del mediodía; salida vacía = silencio
  'resumen-decisiones',
  // v66: solo habla si sfocus está roto (salida vacía = silencio)
  'sfocus-guardia',
])

// Jobs that need more than the default 30-minute timeout (ms).
// Autoresearch runs 30 iterations × 16 API calls = can take 30-45 min.
const JOB_TIMEOUT_MS: Record<string, number> = {
  'autoresearch-trinity': 3_600_000, // 60 min
  'autoresearch-sensei':  3_600_000, // 60 min
  'autoresearch-levy':    3_600_000, // 60 min
  // Councils + reviews: analisis profundo, el default de 30 min los truncaba
  // ("Me tardé demasiado pensando"). Son semanales/mensuales, hay espacio.
  'business-council':     3_600_000, // 60 min
  'monthly-review':       3_600_000, // 60 min
  // Jobs de datos/ML pesados que tronaban a los 30 min (semanales o 2x/dia).
  // 'churn-predict' y 'video-conversion-model' podados en v40 (15 jul 2026,
  // ver migrateToV40) — entradas retiradas para no dejar timeouts de jobs
  // que ya no existen.
  'intel-youtube-scan':          2_700_000, // 45 min (8:15 y 20:15, 12h aparte)
  'video-feature-engineering':   2_700_000, // 45 min (domingos)
  'youtube-comments-feedback-loop': 2_700_000, // 45 min (domingos)
  // Firma Metabolismo 6 jul 2026: hermanos del mismo pipeline/síntoma que el
  // fix del 30 jun omitió — el timeout default era su causa #1 de muerte
  // (respond: 16/23 errores 30d; twitter-monitor: 4/4 esta semana).
  'youtube-comments-respond':    2_700_000, // 45 min (4x/día)
  'youtube-comments-post':       2_700_000, // 45 min (4x/día)
}

// Jobs de SCRIPT DIRECTO que NO deben pasar por la capa de agente LLM externa:
// envueltos en runAgent heredaban fallas ajenas al script (OAuth 401,
// session/weekly limit compartido con Daniel, timeout de 30 min de agente) —
// 7/7 errores de metrics-snapshot en 7d fueron de esa capa, cero del script.
// knowledge-compile llama al SDK ÉL MISMO (una capa LLM interna es suficiente;
// dos era el anti-patrón). Firma Metabolismo 6 jul 2026.
// Si el stdout trae el marcador [[USAGE_COST_USD=x]], se une jobId↔costo igual
// que un job de agente (compile.ts lo emite).
const __dirname_sched = path.dirname(fileURLToPath(import.meta.url))
const CLAUDECLAW_ROOT = path.resolve(__dirname_sched, '..')
const REPO_ROOT = path.resolve(CLAUDECLAW_ROOT, '..', '..')
/** Scripts directos (sin agente). Los registra la instalación original al cargar sus crons; el núcleo no trae ninguno
 * (la copia del alumno solo corre tareas de agente). */
export const RAW_SCRIPT_JOBS: Record<string, { cmd: string; args: string[]; timeoutMs: number }> = {}
export function registrarScriptsDirectos(jobs: Record<string, { cmd: string; args: string[]; timeoutMs: number }>): void {
  Object.assign(RAW_SCRIPT_JOBS, jobs)
}
const execFileAsync = promisify(execFile)

// TZ en la que se interpretan las expresiones cron. Configurable con CRON_TZ
// (p. ej. si la máquina pasa una temporada en otra zona horaria); sin la
// variable, la zona por defecto de la instalación. Mission Control la lee del
// response de /schedule para proyectar ocurrencias identicas en el Cron Lens.
// Nota: el daemon NO carga .env en process.env (ver env.ts), usar readEnvFile.
// Edición cliente: la zona del sistema del alumno (puede no estar en México).
// Zona del dueño (zona.ts): instalación original, México; alumno, ARBRAIN_TZ o la del sistema. CRON_TZ explícita sigue mandando.
export const CRON_TZ = process.env.CRON_TZ || readEnvFile(['CRON_TZ']).CRON_TZ || zonaDueno()

export function computeNextRun(cronExpression: string): number {
  const interval = parseExpression(cronExpression, { tz: CRON_TZ })
  return Math.floor(interval.next().getTime() / 1000)
}

/**
 * Ventana del restart guard (15 nov 2026). Antes era fija de 30 min y tumbaba las rutinas de menos de una hora: el pulso
 * del cuartel (HH:07 y HH:37) se saltaba una sí y una no porque arranca unos segundos tarde, y las de cada 5 y 10 min
 * corrían cada 30. Ahora es la mitad del periodo de la rutina, con piso de 1 min y techo de 30 min (las de una hora o
 * más quedan igual que siempre).
 */
export function ventanaReinicio(cronExpression: string): number {
  try {
    const it = parseExpression(cronExpression, { tz: CRON_TZ })
    const a = it.next().getTime()
    const b = it.next().getTime()
    const periodo = Math.floor((b - a) / 1000)
    return Math.max(60, Math.min(1800, Math.floor(periodo / 2)))
  } catch {
    return 1800
  }
}

/**
 * Ejecuta UN cron job end-to-end con instrumentación completa. Compartido por
 * el scheduler (corridas programadas) y el run manual del HTTP bridge
 * (/schedule/:id/run) — así TODA corrida deja el mismo rastro:
 *   1. conversations en MC (via webhook mcCronResult) con `usage` = jobId + costo UNIDOS
 *   2. query_usage local (session_key `cron:<jobId>`) — antes solo el chat escribía aquí
 *   3. ops_events cron_done con costo/tokens junto al jobId
 * Nunca rechaza por errores del agente (los reporta por los mismos canales).
 */
/** ¿Las rutinas del alumno pueden correr hoy (hay llave y, con la suscripción, una llave con tope)? Sin contar «Pausar todo». */
function rutinasPuedenCorrer(): boolean {
  return !faltaLlaveClaude() && !(motorSuscripcion() && !rutinasConLlaveTope())
}

export async function executeCronJob(task: ScheduledTask, opts?: { manual?: boolean }): Promise<void> {
  const manual = opts?.manual ?? false
  const nextRun = computeNextRun(task.schedule)

  logger.info({ taskId: task.id, manual, prompt: task.prompt.slice(0, 80) }, 'running scheduled task')
  opsLogger.log('cron_start', 'cron', { jobId: task.id, schedule: task.schedule, manual })

  try {
    let text: string
    let usage: AgentUsage | undefined
    // Edición cliente: ningún script de Daniel (python3/bash) aunque una tarea del alumno se llame igual.
    // Extensiones (21 nov 2026, SPEC de extensiones §1.2): `ext-<extension>--<tarea>` corre el script que declara la
    // versión INSTALADA hoy, sin agente y con un entorno mínimo (extensiones/tareas.ts). Vale en las dos ediciones: la dio
    // de alta el dueño al instalarla desde la tienda, con su «Sí».
    const corridaExt: Corrida | null = esTareaExtension(task.id) ? corridaDelDaemon(task.id) : null
    const rawScript = corridaExt
      ? { cmd: corridaExt.cmd, args: corridaExt.args, timeoutMs: corridaExt.timeoutMs }
      : esEdicionCliente() ? undefined : RAW_SCRIPT_JOBS[task.id]
    // «Tu memoria de la noche» nace activa (4 dic 2026) y corre a las 3:30: si el ambiente no la deja correr (sin llave, o
    // la suscripción sin llave con tope), no despierta a nadie con un error cada madrugada. Anota por qué en su pestaña
    // (la pestaña ya lo avisa arriba) y espera a la siguiente. Probarla a mano sí muestra el error.
    if (!rawScript && !manual && esEdicionCliente() && naceActiva(task.id) && !rutinasPuedenCorrer()) {
      updateTaskAfterRun(task.id, tr(faltaLlaveClaude() ? MENSAJE_FALTA_LLAVE : MENSAJE_RUTINAS), nextRun)
      opsLogger.log('cron_done', 'cron', { jobId: task.id, manual, omitida: 'ambiente' })
      return
    }
    // Idioma (13 nov 2026): el error queda en la pestaña Rutinas y en el aviso al teléfono tal cual, así que sale ya traducido.
    if (!rawScript && faltaLlaveClaude()) throw new Error(tr(MENSAJE_FALTA_LLAVE))
    // Motor «Mi Claude Code»: el plan de la persona es para su uso directo; las rutinas en segundo plano no lo gastan.
    // Salvo que haya una llave de OpenRouter con tope verificado (`nube.sh llave`): entonces la rutina va por ella.
    if (!rawScript && motorSuscripcion() && !rutinasConLlaveTope()) throw new Error(tr(MENSAJE_RUTINAS))
    if (esEdicionCliente() && pausado()) throw new Error(tr(MENSAJE_PAUSA))
    // Cupo (14 dic 2026): tope diario por cron a precio de lista; al llegar, no corre más hoy y no despierta a nadie.
    const dirCupo = path.join(STORE_DIR, 'cupo')
    const envCupo = readEnvFile(['CLAUDECLAW_CRON_TOPE_USD', 'CLAUDECLAW_CRON_TOPES'])
    if (!esEdicionCliente()) {
      const v = puedeCorrer(getDb(), dirCupo, task.id, envCupo)
      if (!v.correr) {
        const motivo = `(tope diario de cupo: ${v.gasto.toFixed(2)} de ${v.tope} USD de lista; vuelve a correr mañana)`
        updateTaskAfterRun(task.id, motivo, nextRun)
        opsLogger.log('cron_done', 'cron', { jobId: task.id, manual, omitida: 'tope-cupo', gasto: v.gasto, tope: v.tope })
        logger.info({ taskId: task.id, gasto: v.gasto, tope: v.tope }, 'cron omitido: tope diario de cupo')
        return
      }
    }
    // Modo espejo (beta): ¿esta máquina sigue mandando en origin, la llave tiene tope, ya salió hoy? Apagado = sin efecto.
    if (!rawScript && esEdicionCliente()) {
      const espejo = await cercaEspejo(task.id)
      if (!espejo.correr && espejo.tipo === 'omitir') {
        updateTaskAfterRun(task.id, espejo.motivo ? tr(espejo.motivo) : tr('(omitida por el espejo)'), nextRun)
        opsLogger.log('cron_done', 'cron', { jobId: task.id, manual, omitida: espejo.codigo, folio: espejo.folio })
        return
      }
      if (!espejo.correr) throw new Error(espejo.motivo ? tr(espejo.motivo) : tr('El espejo no dejó correr esta rutina.'))
    }
    if (rawScript) {
      // Script directo: sin capa de agente externa no hay OAuth/limits/timeout ajenos.
      const { stdout, stderr } = await execFileAsync(
        rawScript.cmd, rawScript.args,
        corridaExt
          ? { timeout: rawScript.timeoutMs, cwd: corridaExt.cwd, maxBuffer: 10 * 1024 * 1024, env: corridaExt.env }
          : { timeout: rawScript.timeoutMs, cwd: REPO_ROOT, maxBuffer: 10 * 1024 * 1024, env: {
            // El job y su tope viajan al script: llm_suscripcion.py anota su gasto en el libro del día y frena solo.
            ...configuredCronEnvironment(), CLAUDECLAW_JOB_ID: task.id, CLAUDECLAW_CUPO_DIR: dirCupo,
            CLAUDECLAW_CRON_TOPE_USD: String(puedeCorrer(getDb(), dirCupo, task.id, envCupo).tope) } },
      ).catch((e: Error & { stdout?: string; stderr?: string; code?: number }) => {
        throw new Error(e.stderr?.trim()?.slice(0, 500) || e.stdout?.trim()?.slice(-500) || `script failed: ${e.message}`)
      })
      if (stderr?.trim()) logger.warn({ taskId: task.id, stderr: stderr.slice(0, 300) }, 'raw script stderr')
      const costMarker = stdout?.match(/\[\[USAGE_COST_USD=([\d.]+)\]\]/)
      // TOKENS (15 jul 2026): antes se registraba inputTokens:0 hardcodeado — un
      // 0 FABRICADO, lo mismo que la linea de abajo se cuida de no hacer con el
      // costo. El metabolismo no podia juzgar por cuota (lo escaso bajo Max)
      // porque el dato llegaba en cero. compile.ts ya emite este marcador.
      const tokMarker = stdout?.match(/\[\[USAGE_TOKENS=(\d+)\/(\d+)\]\]/)
      text = (stdout ?? '')
        .replace(/\[\[USAGE_COST_USD=[\d.]+\]\]\n?/, '')
        .replace(/\[\[USAGE_TOKENS=\d+\/\d+\]\]\n?/, '')
        .trim()
      // Sin marcador = sin LLM = sin costo: null honesto, no $0 fabricado.
      usage = costMarker
        ? {
            costUsd: parseFloat(costMarker[1]),
            inputTokens: tokMarker ? parseInt(tokMarker[1], 10) : 0,
            outputTokens: tokMarker ? parseInt(tokMarker[2], 10) : 0,
            durationMs: 0,
            numTurns: 0,
          }
        : undefined
    } else {
      const timeout = JOB_TIMEOUT_MS[task.id]
      // Prefix con 🤖 + taskId para distinguir sesiones cron de conversaciones humanas
      // en el listado de Claude Code (/resume, ~/.claude/projects/). El primer user
      // message es lo que Claude Code usa como título de sesión.
      // Precargadas «De Arbrain» (edición cliente): el daemon fija la fecha y el archivo de la corrida, y el texto que
      // vuelve sale sin rutas (cliente/rutinas-precargadas.ts). Las demás rutinas corren y se guardan tal cual.
      const precargada = esEdicionCliente()
      // Loops de negocio (cliente/loops.ts): su contrato al final, y su modelo y esfuerzo.
      const loop = precargada && esLoop(task.id)
      const texto = loop ? promptDeCorridaLoop(task.id, task.prompt) : precargada ? await prepararCorrida(task.id, task.prompt) : task.prompt
      const cronPrompt = `🤖 [${task.id}]\n\n${texto}`
      // Perfil de trabajo (14 dic 2026): el cron arranca sin RETRATO, MAPA, now ni negocio; ver perfil-trabajo.ts.
      const perfil = perfilDeCron(task.id)
      const result = await runAgent(cronPrompt, undefined, undefined, 'cron', timeout, { ...(loop ? opcionesLoop(task.id) : {}), perfil, jobId: task.id })
      text = result.text?.trim() ?? ''
      if (precargada) text = pulirResultado(task.id, text)
      usage = result.usage
    }

    // jobId + costo unidos en SQLite local (mismo formato que el path de chat)
    if (usage) {
      saveQueryUsage({
        sessionKey: `cron:${task.id}`,
        costUsd: usage.costUsd,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        durationMs: usage.durationMs,
        numTurns: usage.numTurns,
      })
    }

    // TODOS los runs se registran en MC (historial input/output del Cron Lens +
    // usage para la sala Acciones), incluso sin output. Solo los VISIBLE_JOBS
    // ademas inyectan al chat Automatizaciones + push; el resto va con silent
    // (conversations si, chat/push no — eso lo resuelve el webhook).
    // Loops de negocio: lo que está en orden se archiva solo (sin aviso); la excepción sube a la bandeja como tarjeta.
    const cierreLoop = esEdicionCliente() && esLoop(task.id) ? cerrarCorridaLoop(task.id, { ok: true, texto: text, manual }, { store: confirmacionesDelDaemon }) : null
    if (cierreLoop) text = cierreLoop.texto
    const isVisible = VISIBLE_JOBS.has(task.id)
    await mcCronResult(task.id, text, undefined, { silent: !isVisible, usage })

    updateTaskAfterRun(task.id, text || '(no output)', nextRun)
    opsLogger.log('cron_done', 'cron', {
      jobId: task.id,
      resultLength: text.length,
      manual,
      costUsd: usage?.costUsd ?? 0,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      durationMs: usage?.durationMs ?? 0,
      numTurns: usage?.numTurns ?? 0,
      model: usage?.model,
    })
    logger.info({ taskId: task.id, nextRun, costUsd: usage?.costUsd }, 'task completed')
    // v0.2.18: avisos al teléfono del alumno (una rutina terminó). No espera ni lanza; sin destino, no hace nada.
    if (esEdicionCliente() && !task.id.endsWith('-migrated') && (!cierreLoop || cierreLoop.avisar)) {
      void avisarFinRutina({ id: task.id, prompt: task.prompt, ok: true, texto: text, manual })
      // Precargadas «De Arbrain»: también el aviso de la computadora (rutinas-precargadas.ts).
      avisarFinPrecargada({ id: task.id, prompt: task.prompt, ok: true, texto: text, manual })
    }

    // Auto-commit any tracked files this cron mutated (knowledge base,
    // autoresearch results, submodule pointers). Whitelisted paths only,
    // never throws. See autoCommit.ts.
    await autoCommitCronChanges(task.id)
  } catch (err) {
    logger.error({ err, taskId: task.id }, 'scheduled task error')
    // Extensión quitada (o versión que ya no declara la tarea): la fila sobra; se borra y no se vuelve a intentar.
    if (err instanceof ErrorTareaExtension && err.sobra) {
      deleteTask(task.id)
      opsLogger.log('cron_error', 'cron', { jobId: task.id, error: String(err), manual, borrada: true })
      return
    }
    // Firma Metabolismo (instrumentacion:costo-crons): el usage ya calculado por
    // runAgent NO se descarta en error — se propaga a los 3 canales igual que
    // en el happy path (antes se perdía aunque existía una línea arriba).
    const partialUsage = (err as Error & { partialUsage?: AgentUsage }).partialUsage
    if (partialUsage) {
      saveQueryUsage({
        sessionKey: `cron:${task.id}`,
        costUsd: partialUsage.costUsd,
        inputTokens: partialUsage.inputTokens,
        outputTokens: partialUsage.outputTokens,
        durationMs: partialUsage.durationMs,
        numTurns: partialUsage.numTurns,
      })
    }
    opsLogger.log('cron_error', 'cron', {
      jobId: task.id,
      error: String(err),
      manual,
      ...(partialUsage && {
        costUsd: partialUsage.costUsd,
        inputTokens: partialUsage.inputTokens,
        outputTokens: partialUsage.outputTokens,
        numTurns: partialUsage.numTurns,
      }),
    })
    // Errors always visible — Daniel needs to know if something breaks
    await mcCronResult(task.id, '', String(err), partialUsage ? { usage: partialUsage } : undefined)
    // Backoff consciente de límites (firma auditoria:youtube-comments-respond):
    // si el error es session/weekly limit, reintentar poco después del reset en
    // vez del próximo slot natural (que hoy suele caer en otra ventana agotada).
    // Jitter estable por jobId para no estampidar todos al mismo minuto.
    // 14 dic 2026: con hora de reset legible, la siguiente corrida es ESA (aunque sea después del slot natural): correr
    // antes solo vuelve a chocar contra el mismo límite. Sin hora legible (+2 h), gana el slot más cercano.
    const limitRetry = parseLimitResetEpoch(String(err), task.id)
    const conHora = limitRetry != null && /resets\s+(?:\S+\s+){0,4}?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(String(err))
    const effectiveNext = limitRetry != null && (conHora || limitRetry < nextRun) ? limitRetry : nextRun
    if (effectiveNext !== nextRun) {
      logger.info({ taskId: task.id, retryAt: new Date(effectiveNext * 1000).toISOString() }, 'limit hit — rescheduled to just after reset')
    }
    updateTaskAfterRun(task.id, `Error: ${String(err)}`, effectiveNext)
    if (esEdicionCliente() && !task.id.endsWith('-migrated')) {
      const fin = { id: task.id, prompt: task.prompt, ok: false, error: err instanceof Error ? err.message : String(err), manual }
      // Loops: tres fallas seguidas del agente lo pausan (las del ambiente, como no tener llave, no cuentan).
      const cierre = esLoop(task.id) ? cerrarCorridaLoop(task.id, fin, { store: confirmacionesDelDaemon }) : null
      if (cierre?.pausado) updateTaskAfterRun(task.id, cierre.texto, effectiveNext)
      void avisarFinRutina(cierre?.pausado ? { ...fin, error: cierre.texto } : fin)
      avisarFinPrecargada(fin)
    }
    // Even on agent error, the cron may have produced partial side effects
    // worth committing (e.g. autoresearch wrote results.tsv before timing out).
    await autoCommitCronChanges(task.id)
  }
}

const MESES: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

/** Epoch (s) de una fecha y hora de reloj en una zona IANA, sin librerías: corrige el desfase dos veces (cubre DST). */
export function epochEnZona(y: number, mes: number, dia: number, h: number, min: number, tz: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
  const objetivo = Date.UTC(y, mes - 1, dia, h, min)
  let t = objetivo
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map(x => [x.type, x.value]))
    const visto = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute))
    t += objetivo - visto
  }
  return Math.floor(t / 1000)
}

/**
 * Parsea la hora de reset de los mensajes de límite del SDK y regresa el epoch (segundos) de ese reset + 10 min + jitter
 * estable (0-20 min por jobId). Formatos vistos en los logs del Studio (14 dic 2026):
 *   «You've hit your session limit · resets 7am (Europe/Madrid)»
 *   «weekly limit · resets 5pm (America/Mexico_City)»
 *   «weekly limit · resets Dec 13 at 5pm (America/Mexico_City)»   ← antes caía a +2 h y martillaba cada 2 h
 * También «resets Dec 13, 5:30pm», «resets Sun Dec 13 at 5pm» y sin zona (se usa CRON_TZ o America/Mexico_City).
 * Regresa null si el error no es de límite; +2 h si es de límite y no trae hora legible.
 */
export function parseLimitResetEpoch(errText: string, jobId: string, ahoraMs = Date.now()): number | null {
  if (!/(session|weekly|usage|5-hour|opus) limit/i.test(errText)) return null
  const nowSec = Math.floor(ahoraMs / 1000)
  const m = errText.match(/resets\s+(?:on\s+)?(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([^)]+)\))?/i)
  if (!m) return nowSec + 2 * 3600 // límite sin hora parseable: +2h
  const mesTxt = m[1]?.toLowerCase()
  const mes = mesTxt ? MESES[mesTxt] : undefined
  if (mesTxt && !mes) return nowSec + 2 * 3600
  const hour = (parseInt(m[3], 10) % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0)
  const minute = m[4] ? parseInt(m[4], 10) : 0
  let tz = (m[6] ?? process.env.CRON_TZ ?? 'America/Mexico_City').trim()
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }) } catch { tz = 'America/Mexico_City' }
  const hoy = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(ahoraMs)).map(x => [x.type, Number(x.value)]))
  let reset: number
  if (mes) {
    const dia = parseInt(m[2], 10)
    reset = epochEnZona(hoy.year, mes, dia, hour, minute, tz)
    // «resets Jan 3» leído el 30 dic es del año siguiente; un reset de hace más de un día no existe.
    if (reset < nowSec - 86400) reset = epochEnZona(hoy.year + 1, mes, dia, hour, minute, tz)
  } else {
    reset = epochEnZona(hoy.year, hoy.month, hoy.day, hour, minute, tz)
    if (reset <= nowSec) reset += 86400
  }
  let jitter = 0
  for (const ch of jobId) jitter = (jitter * 31 + ch.charCodeAt(0)) % 1200
  return reset + 600 + jitter // reset + 10 min + jitter 0-20 min
}

// Anti-pileup guard (incidente 18 jul 2026): el setInterval de 60s disparaba
// runDueTasks() sin esperar al pase anterior. Tras un boot con backlog (Mac
// apagado toda la noche), cada tick creaba un runner NUEVO con un snapshot
// stale de las tareas vencidas → ~12 runners concurrentes ejecutaron cada cron
// hasta 13 veces (162 runs, cuota gastada de más y ~30 avisos duplicados).
let runDueTasksActive = false

// Catch-up con criterio (18 jul 2026): tras un boot con backlog, los jobs de
// CONVERSACION diaria pierden su valor si llegan horas tarde — un "morning
// briefing" a las 2 PM o una "evening reflection" del dia anterior solo hacen
// ruido. Si van >6h tarde, se SALTAN (next_run avanza sin ejecutar). Los jobs
// de DATOS (snapshots, syncs, backups, compile) NO van aqui: su catch-up
// siempre vale, llegue a la hora que llegue.
const STALE_SKIP_JOBS = new Set(['morning-briefing', 'evening-reflection'])
const STALE_SKIP_AFTER_S = 6 * 3600

export async function runDueTasks(): Promise<void> {
  // Guard 1: un solo pase a la vez. Si el anterior sigue drenando backlog,
  // este tick no hace nada — el pase activo ya tiene la lista.
  if (runDueTasksActive) return
  runDueTasksActive = true
  try {
    const tasks = getDueTasks()
    const cola = colaActiva() ? colaDelDaemon(getDb()) : null
    // Lo que esperaba en la cola por memoria y ya no está vencido (se pausó, se borró): fuera de la cola.
    if (cola) for (const e of cola.esperando()) if (e.tipo === 'rutina' && !tasks.some(t => t.id === e.ref)) cola.soltar(e.id)
    if (tasks.length === 0) return
    const enParalelo = esEdicionCliente()

    for (const task of tasks) {
      if (enParalelo) {
        // Sigue vencida para el próximo pase: ni se reclama mientras corre ni cuando no hay lugar.
        if (enCurso.has(task.id)) continue
        if (enCurso.size >= paraleloMax()) break
      }
      const nowEpoch = Math.floor(Date.now() / 1000)
      const nextRun = computeNextRun(task.schedule)

      // Jobs conversacionales muy tarde: avanzar sin ejecutar (ver STALE_SKIP_JOBS).
      if (STALE_SKIP_JOBS.has(task.id) && nowEpoch - task.next_run > STALE_SKIP_AFTER_S) {
        const advanced = getDb().prepare(
          'UPDATE scheduled_tasks SET next_run = ? WHERE id = ? AND next_run <= ?'
        ).run(nextRun, task.id, nowEpoch)
        if (advanced.changes > 0) {
          logger.info(
            { taskId: task.id, lateByHours: Math.round((nowEpoch - task.next_run) / 360) / 10 },
            'skipped: stale catch-up (conversational job >6h late)'
          )
        }
        continue
      }

      // Cola por memoria (5 nov 2026, cliente/cola-memoria.ts): sin aire en la máquina la rutina no se reclama; sigue
      // vencida, formada en la cola, y sale sola en orden cuando hay memoria (o la corre la otra máquina del espejo).
      let enCola: string | null = null
      if (cola) {
        const turno = await cola.pedir({ tipo: 'rutina', ref: task.id, titulo: tituloRutina(task.id) })
        if (!turno.lanzar) {
          logger.info({ taskId: task.id, cola: turno.id, posicion: turno.posicion }, 'rutina en la cola por memoria')
          await quizaDerivar(cola, turno.id, task, nowEpoch, nextRun)
          continue
        }
        enCola = turno.id
      }

      // Guard 2: CLAIM ATOMICO contra la fila FRESCA (no el snapshot).
      // Solo gana quien encuentre la tarea aun vencida Y sin correr en los
      // ultimos ventanaReinicio(schedule) segundos (restart guard: mitad del periodo, tope 30 min). Si otro pase ya la
      // reclamo, changes=0.
      const claimed = getDb().prepare(
        `UPDATE scheduled_tasks SET next_run = ?, last_run = ?
         WHERE id = ? AND status = 'active' AND next_run <= ?
           AND (last_run IS NULL OR last_run <= ?)`
      ).run(nextRun, nowEpoch, task.id, nowEpoch, nowEpoch - ventanaReinicio(task.schedule))

      if (claimed.changes === 0) {
        if (enCola) cola?.soltar(enCola, 'otra corrida la reclamó')
        // Perdio el claim: o ya la corrio/reclamo otro pase, o corrio hace
        // dentro de su ventana (restart guard). Si sigue vencida, avanzar next_run para
        // que no quede atorada en el backlog.
        const advanced = getDb().prepare(
          'UPDATE scheduled_tasks SET next_run = ? WHERE id = ? AND next_run <= ?'
        ).run(nextRun, task.id, nowEpoch)
        if (advanced.changes > 0) {
          logger.info({ taskId: task.id }, 'skipped: ran within last 30 minutes (restart guard)')
        }
        continue
      }

      if (!enParalelo) { await ejecutar(task); continue }
      // Edición cliente: la rutina corre aparte; el pase sigue con las demás (una rutina larga o que espera no detiene
      // la fila). Al terminar, un pase nuevo recoge lo que se haya quedado esperando lugar.
      enCurso.add(task.id)
      void ejecutar(task).catch((err) => logger.error({ err, taskId: task.id }, 'scheduled task error')).finally(() => {
        enCurso.delete(task.id)
        setTimeout(() => { runDueTasks().catch((err) => logger.error({ err }, 'scheduler poll error')) }, 0).unref?.()
      })
    }
  } finally {
    runDueTasksActive = false
  }
}

/** Nombre de la rutina para la cola del Taller: su id en palabras («brief-de-la-manana» → «Brief de la manana»). */
const tituloRutina = (id: string): string => { const t = id.replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : tr('Rutina') }

/**
 * Cola por memoria + modo espejo: una rutina que lleva un rato esperando aire se le ofrece UNA vez a la otra máquina
 * (`derivarEspejo`). Si la acepta, aquí se reclama sin correr (avanza su próxima corrida) y la cola la marca derivada.
 */
async function quizaDerivar(cola: ColaMemoria, id: string, task: ScheduledTask, nowEpoch: number, nextRun: number): Promise<void> {
  if (!process.env.ARBRAIN_ESPEJO_GUARDA?.trim()) return
  const e = cola.obtener(id)
  if (!e || e.estado !== 'esperando' || e.derivacionIntentada || cola.ahoraMs() - e.creado < DERIVAR_TRAS_MS) return
  cola.marcarDerivacionIntentada(id)
  const r = await derivarEspejo(task.id).catch(() => ({ derivada: false as const }))
  if (!r.derivada) return
  const claimed = getDb().prepare(
    `UPDATE scheduled_tasks SET next_run = ?, last_run = ? WHERE id = ? AND status = 'active' AND next_run <= ?`
  ).run(nextRun, nowEpoch, task.id, nowEpoch)
  if (claimed.changes === 0) return
  cola.derivado(id, r.a)
  logger.info({ taskId: task.id, a: r.a }, 'rutina sin memoria aquí: la corre la otra máquina del espejo')
}

/**
 * Fila del scheduler en la edición cliente (24 oct 2026, hallazgo del prototipo del modo espejo): antes cada rutina se
 * esperaba entera antes de la siguiente, así que una que se quedaba esperando un clic (la de `now.md`) detenía a todas.
 * Ahora corren aparte, hasta `ARBRAIN_RUTINAS_PARALELO` a la vez (2 por defecto, máximo 4); la misma rutina nunca dos
 * veces a la vez. La instalación de Daniel sigue en fila, como siempre.
 */
const enCurso = new Set<string>()
const paraleloMax = (): number => Math.min(Math.max(Math.floor(Number(process.env.ARBRAIN_RUTINAS_PARALELO) || 2), 1), 4)
/** Solo pruebas: cómo se ejecuta cada rutina (por defecto, executeCronJob). */
let ejecutar: (task: ScheduledTask) => Promise<void> = (task) => executeCronJob(task)
export function _ejecutorParaPruebas(f: ((task: ScheduledTask) => Promise<void>) | null): void { ejecutar = f ?? ((task) => executeCronJob(task)) }
export function _enCursoParaPruebas(): ReadonlySet<string> { return enCurso }

/**
 * Scheduler de la edición cliente (empaquetado, 11 oct 2026; contrato §8). No siembra ni migra los crons de Daniel
 * (python3, bash, rutas y Supabase suyas): solo corre las tareas que el propio alumno cree, que son prompts al agente
 * (TS puro, su llave). La consolidación de memoria y la limpieza de adjuntos ya corren en index.ts.
 */
export function initSchedulerCliente(): void {
  // Rutinas precargadas «De Arbrain» (1 nov 2026): las que esta base nunca recibió llegan en pausa; lo ya sembrado no se
  // toca (borrada o editada por el dueño, se queda así). Cada arranque, y por lo tanto tras cada actualización.
  try {
    const s = sembrarPrecargadas()
    if (s.sembradas.length) logger.info({ sembradas: s.sembradas, activas: s.activas }, 'rutinas precargadas sembradas')
  } catch (err) { logger.error({ err }, 'rutinas precargadas: la siembra falló; el scheduler sigue') }
  // Instalación que ya existía: «Tu memoria de la noche» no se prende sola (lee sus conversaciones); sube UNA tarjeta a
  // la bandeja para activarla con un toque. Necesita la bandeja, que server.ts inicia antes que el scheduler.
  const ofrecidas = ofrecerActivar({ store: confirmacionesDelDaemon(), puedenCorrer: rutinasPuedenCorrer })
  if (ofrecidas.length) logger.info({ ofrecidas }, 'rutinas precargadas: tarjeta para activarlas')
  schedulerInterval = setInterval(() => {
    runDueTasks().catch((err) => logger.error({ err }, 'scheduler poll error'))
  }, 60_000)
  // `now.md` del alumno (29 oct 2026): lo escribe la máquina que corre las rutinas (la líder del espejo), al arrancar,
  // cada 20 minutos y cuando cambia su plan. Sin modelo ni llave: lee sus archivos y ya (cliente/now-alumno.ts).
  relojNow?.detener()
  relojNow = iniciarNowAlumno(PROJECT_ROOT, {
    registrar: (resultado, motivo) => { if (resultado === 'escrito' || resultado === 'editado_a_mano' || motivo.includes('fallo')) logger.info({ resultado, motivo }, 'now.md del alumno') },
  })
  logger.info('scheduler (edición cliente) started: solo tareas del alumno')
}
let relojNow: RelojNow | null = null

/** Catálogo de crons de Daniel (migraciones v2…v75 y siembra): vive aparte, en src/daniel/, para que la copia del
 * alumno no lo lleve incrustado (datos, rutas y correos suyos). Se importa con un especificador variable: en la copia
 * del alumno el archivo no existe y nada lo pide (edición cliente → initSchedulerCliente). */
let detenido = false

function arrancarSondeo(): void {
  if (detenido || schedulerInterval) return
  // Poll cada 60 segundos
  schedulerInterval = setInterval(() => {
    runDueTasks().catch((err) => logger.error({ err }, 'scheduler poll error'))
  }, 60_000)

  logger.info('scheduler started')
}

export function initScheduler(): void {
  if (esEdicionCliente()) { initSchedulerCliente(); return }
  detenido = false
  const original = carpetaOriginal()
  void (original ? import(new URL(`./${original.nombre}/crons.js`, import.meta.url).href) as Promise<{ migrarCronsDeDaniel: () => void }> : Promise.reject(new Error('sin carpeta de la instalación original')))
    .then(m => m.migrarCronsDeDaniel())
    .catch(err => logger.error({ err }, `crons de ${DUENO}: migraciones y siembra fallaron; el sondeo sigue con lo que hay`))
    .finally(arrancarSondeo)
}

export function stopScheduler(): void {
  detenido = true
  relojNow?.detener()
  relojNow = null
  if (schedulerInterval) {
    clearInterval(schedulerInterval)
    schedulerInterval = null
  }
}
