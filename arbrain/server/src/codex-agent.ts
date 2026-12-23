import type { LiveToolbox, LiveInput } from './live/tools.js'
import { ejecutarCabina, cabinaDynamicTools } from './cabina/tools.js'
import { PREFIJO_GOOGLE_CODEX, ejecutarGoogleCodex, googleDynamicTools } from './cliente/google/codex.js'
// Persistent App Server transport, isolated by subscription account.
// Existing SSE consumers receive a compatibility projection plus native ordered items.
import { randomUUID } from 'node:crypto'
import { RpcConnectionError } from './chat-runtime/codex-rpc.js'
import { CodexRuntimePool, type CodexSelection } from './chat-runtime/codex-pool.js'
import { codexContextConfig } from './chat-runtime/codex-context.js'
import { executeCodexTurn } from './chat-runtime/codex-turn.js'
import { abrirCanal } from './chat-runtime/codex-indicaciones.js'
import { CodexSseProjection } from './chat-runtime/codex-sse.js'
import { forkNativeEdit, forkNativeThread, type NativeEdit } from './chat-runtime/codex-fork.js'
import { compactarCodex, sseCompactacion, type MedicionContexto } from './chat-runtime/codex-compact.js'
import { SIN_HERRAMIENTAS } from './chat-runtime/codex-sin-herramientas.js'
import { conclusion } from './chat-runtime/entrega-privada.js'
import { ACCION, herramientaRelevo } from './chat-runtime/relevo-codex.js'
import type { ContextoAdicional } from './chat-runtime/compactacion-hibrida.js'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PROJECT_ROOT } from './config.js'
import { opsLogger } from './ops-logger.js'
import { motorApiEncendido, rutaDeCuenta, rutasApi } from './modelos/registro.js'
import { entornoDeRuta, homeDeRuta, prepararHome } from './modelos/codex-proveedor.js'
import type { SSEEvent, OpsSource, SessionOverrides } from './agent.js'
import { esEdicionCliente, textoMotorApiApagado } from './edicion.js'
import { CUENTA_ALTERNA_NO_DISPONIBLE, dirCodexAlterna, dirCodexPrincipal } from './cuentas-alternas.js'
import { tr, trMarca } from './i18n/tr.js'
import { APROBACION_CODEX_CLIENTE, configCodexCliente, GuardiaCodex, METODOS_APROBACION } from './cliente/guardia-codex.js'
import { contextoGuardia } from './guardia-agentes.js'
import { MENSAJE_PAUSA, pausado, registrarEnCurso } from './cliente/pausa.js'
import type { ConversacionConfirmacion } from './cliente/confirmaciones.js'

/**
 * Política de ejecución del hilo. Instalación de Daniel: acceso total y sin preguntar, como siempre. Edición cliente
 * (14 dic 2026, `cliente/guardia-codex.ts`): perfil de permisos propio (sin red, escribe solo en el cerebro, llaves
 * negadas), `untrusted` (lo que no es una lectura segura pide permiso y lo decide la guardia de Arbrain), sin MCP del
 * config.toml del alumno ni apps/plugins/hooks de Codex. El perfil manda sobre `sandbox`, así que no se envía.
 */
export function ejecucionCodex(account?: string | null): { sandbox?: 'danger-full-access'; approvalPolicy: 'never' | typeof APROBACION_CODEX_CLIENTE; approvalsReviewer?: 'user'; config?: Record<string, unknown> } {
  if (!esEdicionCliente()) return { sandbox: 'danger-full-access', approvalPolicy: 'never' }
  return { approvalPolicy: APROBACION_CODEX_CLIENTE, approvalsReviewer: 'user', config: configCodexCliente(contextoGuardia({ cwd: PROJECT_ROOT }), codexHomeFor(account), PROJECT_ROOT) }
}
const conEjecucion = (account: string, config: Record<string, unknown> | undefined) => {
  const e = ejecucionCodex(account)
  const todo = { ...(config ?? {}), ...(e.config ?? {}) }
  return { ...(e.sandbox ? { sandbox: e.sandbox } : {}), approvalPolicy: e.approvalPolicy, ...(e.approvalsReviewer ? { approvalsReviewer: e.approvalsReviewer } : {}), ...(Object.keys(todo).length ? { config: todo } : {}) }
}

/** Identificador del espacio en el chat (chat_sessions.account, body.account). */
export const CODEX_ACCOUNT = 'codex'

const DEFAULT_CODEX_HOME = process.env['CODEX_HOME'] || path.join(os.homedir(), '.codex')

// ─── Cuarto espacio: "yt" (6 sep 2026) ───────────────────────────────────────
// Mismo motor (Codex CLI), OTRA cuenta de ChatGPT (la alterna de la instalación).
// Es a Codex lo que la cuenta alterna 'bro' es a Claude: el aislamiento se logra
// inyectando CODEX_HOME en el spawn — el CLI resuelve auth.json/config.toml
// desde ahí, así el login alterno nunca toca el ~/.codex principal (que
// además comparte con la app de escritorio de ChatGPT).
export const CODEX_YT_ACCOUNT = 'yt'

/** Home (CODEX_HOME) por espacio. Default = el ~/.codex de Daniel. */
// La carpeta es dato de la instalación (cuentas-alternas.ts); en la edición cliente 'yt' no existe.
const codexAccountHomes = (): Record<string, string> => {
  const yt = dirCodexAlterna()
  return yt ? { [CODEX_YT_ACCOUNT]: yt } : {}
}

/** ¿Este `account` lo atiende el motor Codex (y no Claude)? Incluye los espacios por API del registro
 *  (motor estándar, 2 oct 2026): mismo App Server, otro proveedor. */
export function isCodexAccount(account?: string | null): boolean {
  return account === CODEX_ACCOUNT || (account === CODEX_YT_ACCOUNT && !!dirCodexAlterna()) || !!rutaDeCuenta(account)
}

/** CODEX_HOME del espacio: 'yt' → su carpeta alterna; espacio por API → ~/.codex-<espacio>;
 *  'codex'/undefined → la carpeta principal de la instalación (`codex_principal`, aparte de la app de ChatGPT) o
 *  ~/.codex; un CODEX_HOME heredado del entorno manda sobre ambas. */
export function codexHomeFor(account?: string | null): string {
  const ruta = rutaDeCuenta(account)
  if (ruta) return homeDeRuta(ruta)
  if (account === CODEX_YT_ACCOUNT) {
    const yt = codexAccountHomes()[CODEX_YT_ACCOUNT]
    // Edición cliente: la cuenta alterna no existe; nunca se cae al ~/.codex principal en silencio.
    if (!yt) throw new Error(tr(CUENTA_ALTERNA_NO_DISPONIBLE))
    return yt
  }
  return process.env['CODEX_HOME'] ? DEFAULT_CODEX_HOME : dirCodexPrincipal() ?? DEFAULT_CODEX_HOME
}

/** `model_provider` del hilo: 'openai' en las cuentas ChatGPT; el id del registro en un espacio por API. */
export function codexModelProvider(account?: string | null): string {
  return rutaDeCuenta(account)?.codex?.providerId ?? 'openai'
}

/** Modelo que corre si Daniel no eligió otro con /model y config.toml no dice nada. */
export const CODEX_DEFAULT_MODEL = 'gpt-6-astra'

/** Catálogo curado (actualizado con OpenAI Docs, 22 sep 2026) para el header
 *  del chat y el /model. No es exhaustivo: cualquier id que empiece con gpt-/
 *  codex-/o<N> se pasa tal cual al CLI. */
export const CODEX_MODEL_DISPLAY_NAMES: Record<string, string> = {
  'gpt-6-astra': 'GPT-6 Astra',
  'gpt-6-sol': 'GPT-6 Sol',
  'gpt-6-luna': 'GPT-6 Luna',
  'gpt-5.6-sol': 'GPT-5.6 Sol',
  'gpt-5.6-terra': 'GPT-5.6 Terra',
  'gpt-5.6-luna': 'GPT-5.6 Luna',
  'gpt-5.5': 'GPT-5.5',
  'gpt-5.4-mini': 'GPT-5.4 Mini',
  'gpt-5.3-codex-spark': 'GPT-5.3 Codex Spark',
}

/** Modelo que correría el próximo turno de un espacio Codex: el override de la
 *  conversación (si es de OpenAI) o el `model =` del config.toml de ESE home. */
export function codexCurrentModel(account?: string | null, override?: string | null): string {
  const ruta = rutaDeCuenta(account)
  if (ruta) return override === ruta.modelId ? override : ruta.modelId
  return isCodexModel(override) ? (override as string) : configModel(codexHomeFor(account))
}

/** Nombre visible: el del registro en un espacio por API; el curado de OpenAI si no. */
export function codexModelName(account: string | null | undefined, model: string): string {
  const ruta = rutaDeCuenta(account)
  return ruta && model === ruta.modelId ? ruta.nombre : CODEX_MODEL_DISPLAY_NAMES[model] ?? model
}

/** ¿Este modelo pertenece al espacio? En un espacio por API, solo el de su ruta. */
export function codexModelBelongs(account: string | null | undefined, model: string | null | undefined): boolean {
  const ruta = rutaDeCuenta(account)
  return ruta ? model === ruta.modelId : isCodexModel(model)
}

/** ¿Este id de modelo es de OpenAI/Codex (y no de Claude)? Lo usa el /model
 *  del chat para decidir a qué motor pertenece un override. */
export function isCodexModel(id: string | null | undefined): boolean {
  return !!id && /^(gpt-|codex-|o[1-9])/i.test(id)
}

/** Binario del CLI. launchd NO hereda el PATH del shell (el plist apunta a nvm +
 *  homebrew), así que resolvemos rutas conocidas antes de caer al PATH. */
export function resolveCodexBin(): string {
  const candidates = [
    process.env['CODEX_BIN'],
    path.join(os.homedir(), '.local', 'bin', 'codex'),
    // Edición cliente: solo CODEX_BIN, ~/.local/bin o el PATH del alumno; nada de rutas de Homebrew ni apps de Daniel.
    ...(esEdicionCliente() ? [] : ['/opt/homebrew/bin/codex', '/usr/local/bin/codex', '/Applications/ChatGPT.app/Contents/Resources/codex']),
  ].filter((p): p is string => !!p)
  for (const p of candidates) if (existsSync(p)) return p
  return 'codex'
}

/** Modelo default del CLI: `model = "..."` en ~/.codex/config.toml (el mismo
 *  que usa la app de escritorio de ChatGPT), o nuestro default. */
function configToml(home: string): string {
  try { return readFileSync(path.join(home, 'config.toml'), 'utf8') } catch { return '' }
}
function configModel(home: string): string {
  const m = configToml(home).match(/^\s*model\s*=\s*"([^"]+)"/m)
  return m?.[1] ?? CODEX_DEFAULT_MODEL
}
function configEffort(home: string): string | null {
  const m = configToml(home).match(/^\s*model_reasoning_effort\s*=\s*"([^"]+)"/m)
  return m?.[1] ?? null
}
export function codexConfiguredEffort(account?: string | null): string | null { return configEffort(codexHomeFor(account)) }

/** Capture effective settings before accepting queued work, never at dispatch. */
export async function resolveCodexSelection(account: string, overrides: SessionOverrides, effort?: string): Promise<CodexSelection> {
  if (overrides.model && !codexModelBelongs(account, overrides.model)) throw new Error(rutaDeCuenta(account) ? 'El modelo seleccionado no pertenece a este espacio.' : 'El modelo seleccionado no pertenece a esta cuenta OpenAI.')
  if (overrides.ultracode) throw new Error('Ultracode no está anunciado por este runtime OpenAI; no se aplicará otro ajuste en su lugar.')
  return codexRuntime().resolveSelection(account, {
    model: codexCurrentModel(account, overrides.model),
    effort: effort ?? overrides.effort ?? null, // sin elección: el pool aplica el default medium (2 oct 2026)
    serviceTier: overrides.fast ? 'priority' : 'default',
  })
}

/** ¿Hay login de ChatGPT vivo? (auth.json con tokens). Sin esto el CLI
 *  intentaría abrir el navegador → en el daemon = cuelgue. */
export function codexAuthStatus(account?: string | null): { ok: boolean; mode: string | null; lastRefresh: string | null } {
  try {
    const raw = JSON.parse(readFileSync(path.join(codexHomeFor(account), 'auth.json'), 'utf8')) as Record<string, unknown>
    const tokens = raw['tokens'] as Record<string, unknown> | undefined
    const mode = typeof raw['auth_mode'] === 'string' ? raw['auth_mode'] : null
    const hasTokens = !!tokens && typeof tokens['access_token'] === 'string'
    return { ok: mode === 'chatgpt' && hasTokens, mode, lastRefresh: typeof raw['last_refresh'] === 'string' ? raw['last_refresh'] : null }
  } catch {
    return { ok: false, mode: null, lastRefresh: null }
  }
}

let runtime: CodexRuntimePool | undefined
export function codexRuntime(): CodexRuntimePool {
  const porApi = Object.fromEntries(rutasApi().map(ruta => [ruta.cuenta, {
    home: homeDeRuta(ruta),
    apiKey: {
      // Interruptor: apagado, el espacio existe pero no lanza proceso ni gasta un token.
      prepare: () => { if (!motorApiEncendido()) throw new Error(textoMotorApiApagado('El motor por API está apagado. Enciéndelo con ARBRAIN_MOTOR_API=1 en arbrain/server/.env.')); prepararHome(ruta) },
      env: () => entornoDeRuta(ruta),
    },
  }]))
  return runtime ??= new CodexRuntimePool({
    accounts: { codex: { home: codexHomeFor('codex') }, ...(dirCodexAlterna() ? { yt: { home: codexHomeFor('yt') } } : {}), ...porApi },
    cwd: PROJECT_ROOT, bin: resolveCodexBin(),
  })
}

/** Bifurca el hilo Codex de una conversación (menú «⋯ → Bifurcar», 1 oct 2026): devuelve el id del hilo nuevo,
 *  con toda la historia del original. Mismos parámetros de ejecución que un turno normal de esa cuenta. */
export async function forkCodexThread(threadId: string, account: string): Promise<string> {
  if (esEdicionCliente() && pausado()) throw new Error(tr(MENSAJE_PAUSA))
  const pool = codexRuntime()
  const model = codexCurrentModel(account)
  const runtimeModel = await pool.validateSelection(account, { model, effort: configEffort(codexHomeFor(account)) })
  const client = await pool.connection(account)
  const config = codexContextConfig(runtimeModel)
  const lock = `${account}:${threadId}`
  if (activeNativeThreads.has(lock)) throw new Error('Esta conversación aún tiene un turno activo. Espera su finalización.')
  return forkNativeThread(client, threadId, { cwd: PROJECT_ROOT, model, modelProvider: codexModelProvider(account), ...conEjecucion(account, config) })
}

const pendingNativeQuestions = new Map<string, { answer: (answers: Record<string, string> | null) => boolean }>()
export function hasPendingCodexQuestion(requestId: string): boolean { return pendingNativeQuestions.has(requestId) }
/** Opaque one-use request IDs are returned only in the authenticated turn stream. */
export function answerCodexQuestion(requestId: string, answers: Record<string, string> | null): boolean {
  const pending = pendingNativeQuestions.get(requestId)
  if (!pending) return false
  const answered = pending.answer(answers)
  if (answered) pendingNativeQuestions.delete(requestId)
  return answered
}

const activeNativeThreads = new Set<string>()

export async function* runCodexStream(
  message: string,
  threadId?: string,
  signal?: AbortSignal,
  effort?: string,
  source: OpsSource = 'web',
  imagePaths: string[] = [],
  overrides?: SessionOverrides,
  account: string = CODEX_ACCOUNT,
  edit?: NativeEdit,
  selection?: CodexSelection,
  live?: LiveToolbox,
  /** `/compact` nativo (F4, 15 dic 2026): mismo candado, mismo resume y misma política que un turno; en vez de
   *  `turn/start` corre `thread/compact/start` y su ciclo (chat-runtime/codex-compact.ts). Nunca crea un hilo. */
  operacion?: { tipo: 'compactar'; antes: MedicionContexto | null; nota?: string },
  /** Contexto del turno fuera del mensaje del usuario (R-F4): la parte externa de la semilla híbrida, o `{}` para
   *  limpiarla en el turno siguiente. Solo va en `turn/start`. */
  turno?: {
    contextoAdicional?: ContextoAdicional
    /** De qué conversación y turno sale lo que se delegue aquí: a ella vuelve su resultado. Va en todo turno del chat, no
     *  solo en el que puede pedir el relevo. */
    origen?: { turnoOrigen?: string; owner: string; account: string; conversationId: string }
    /** El espacio admite compactar y retomar. El hilo nace con la herramienta aunque su primer turno no pueda usarla:
     *  `thread/resume` no acepta herramientas nuevas y se quedaría sin ella toda su vida. */
    relevo?: boolean
    /** Este turno sí puede pedirlo. */
    cabina?: { pedir: (raw: unknown) => Promise<string>; ayuda: () => string }
    leerRelevo?: () => string | null
    /** Edición cliente: la conversación de la app, para que lo que la persona decida tarde vuelva a ella. */
    conversacion?: ConversacionConfirmacion
    vigente?: () => boolean
  },
): AsyncGenerator<SSEEvent> {
  // Edición cliente (14 dic 2026): Codex corre bajo la guardia de Arbrain (`cliente/guardia-codex.ts`). «Pausar todo» lo frena.
  const cliente = esEdicionCliente()
  if (cliente && pausado()) { yield { type: 'error', message: tr(MENSAJE_PAUSA) }; return }
  const pool = codexRuntime()
  const home = codexHomeFor(account)
  const model = selection ? selection.model : codexCurrentModel(account, overrides?.model)
  const effortLevel = selection ? selection.effort : effort ?? overrides?.effort ?? configEffort(home)
  const startedAt = Date.now()
  let lock = threadId ? `${account}:${threadId}` : undefined
  if (lock && activeNativeThreads.has(lock)) {
    yield { type: 'error', message: 'Esta conversación aún tiene un turno activo. Espera su finalización o interrúmpelo.' }
    return
  }
  if (lock) activeNativeThreads.add(lock)
  const unanswered = new Map<string, () => void>()
  let mutationPending = false
  // Cliente: la pausa interrumpe el turno (como en Claude); la señal de quien llama sigue mandando.
  const local = cliente ? new AbortController() : undefined
  const quitarDeEnCurso = local ? registrarEnCurso(local) : undefined
  const alAbortar = () => local?.abort()
  const externa = signal
  // Editar un mensaje bifurca el hilo: la copia hereda la marca de contaminada del original (como `heredaDe` en Claude).
  const hiloOriginal = threadId
  if (local) { if (externa?.aborted) local.abort(); else externa?.addEventListener('abort', alAbortar, { once: true }); signal = local.signal }
  let offGuardia: (() => void) | undefined
  // Soltar el hilo al terminar (15 dic 2026): sin `thread/unsubscribe`, el app-server que lo abrió se queda como su
  // «writer» y otro proceso (el corredor nuevo tras un deploy) choca con «thread … already has an active writer».
  let conexion: Awaited<ReturnType<typeof pool.connection>> | undefined
  let quizaSigueCorriendo = false
  let indicaciones: ReturnType<typeof abrirCanal> | undefined
  try {
    if (signal?.aborted) throw new Error('Interrumpido antes de enviar.')
    if (operacion && !threadId) {
      const texto = 'Todavía no hay conversación de Codex que compactar: no se creó ningún hilo.'
      yield { type: 'text_delta', text: texto }; yield { type: 'result', text: texto, terminalReason: 'completed' }
      return
    }
    const runtimeModel = await pool.validateSelection(account, { model, effort: effortLevel, ...(selection ? { serviceTier: selection.serviceTier } : {}) })
    const client = await pool.connection(account)
    conexion = client
    if (signal?.aborted) throw new Error('Interrumpido antes de enviar.')
    // Preserve the existing daemon's explicit execution policy. Permissions UI is
    // a separate contract; no hidden approval or account fallback is introduced here.
    const config = codexContextConfig(runtimeModel)
    // Google desde el chat (18 dic 2026): solo edición cliente; en hilos nuevos (las herramientas se fijan al crear el hilo).
    const lectura = turno?.vigente && !operacion
    const params = { ...(!threadId ? { dynamicTools: [...cabinaDynamicTools(!!turno?.origen && !cliente), ...(turno?.relevo && !cliente ? [herramientaRelevo] : []), ...(cliente ? googleDynamicTools() : []), ...(live ? live.dynamicTools() : [])] } : {}), cwd: PROJECT_ROOT, model, modelProvider: codexModelProvider(account), ...conEjecucion(account, config),
      ...(lectura ? { sandbox: 'read-only', approvalPolicy: 'never', config: {
        ...config, ...SIN_HERRAMIENTAS,
      } } : {}) }
    let session: { sandbox?: {type:string; networkAccess?:boolean}; approvalPolicy?: string; thread: { id: string; status?: { type: string } }; model: string }
    if (edit) {
      if (!threadId) throw new Error('No existe una conversación nativa para esta edición.')
      const fork = await forkNativeEdit(client, threadId, edit, params, signal, () => { mutationPending = true })
      mutationPending = false
      // Persist branch provenance before rebinding the conversation or dispatch.
      yield { type: 'native_branch', ...fork.branch }
      threadId = fork.branch.threadId
      session = { thread: { id: threadId }, model: fork.model }
    } else {
      mutationPending = true
      session = await client.request(threadId ? 'thread/resume' : 'thread/start', {
        ...params, ...(threadId ? { threadId, excludeTurns: true } : {}),
      })
      mutationPending = false
    }
    if (!session.thread?.id || (threadId && session.thread.id !== threadId)) throw new Error('El motor no confirmó la identidad de la conversación.')
    if (session.thread.status?.type === 'active') throw new Error('El motor sigue trabajando en esta conversación. Hay que recuperar ese turno antes de enviar otro.')
    threadId = session.thread.id
    if (!lock) { lock = `${account}:${threadId}`; activeNativeThreads.add(lock) }
    yield { type: 'init', sessionId: threadId }
    yield { type: 'model_changed', model: session.model, resolved: session.model }
    if (turno?.vigente && (!turno.vigente() || session.model !== model)) throw new Error('Relevo cancelado o modelo distinto.')
    if (operacion?.tipo === 'compactar') {
      const inicio = Date.now()
      mutationPending = true
      const ciclo = compactarCodex(client, { threadId, antes: operacion.antes, signal, vigente: turno?.vigente })
      let paso = await ciclo.next()
      let contextoEmitido = false
      for (; !paso.done; paso = await ciclo.next()) {
        for (const e of sseCompactacion(paso.value, session.model, inicio)) {
          if (e.type === 'compact') contextoEmitido = true
          yield e
        }
      }
      mutationPending = false
      const resultado = paso.value
      yield { type: 'native_update', update: { type: 'compaction', resultado } }
      opsLogger.log('session_compact', source, { engine: 'codex-app-server', veredicto: resultado.veredicto, tokensBefore: resultado.antes?.usados ?? null, estimacionMotor: resultado.despues?.usados ?? null, duracionMs: resultado.duracionMs }, threadId)
      for (const e of sseCompactacion({ tipo: 'resultado', resultado }, session.model, inicio)) {
        // Algunos motores entregan el ítem únicamente en el cierre.
        if (e.type === 'compact' && contextoEmitido) continue
        yield e.type === 'result' && operacion.nota ? { ...e, text: `${e.text} ${operacion.nota}` } : e
      }
      return
    }
    yield { type: 'status', status: 'requesting' }
    if (signal?.aborted) throw new Error('Interrumpido antes de enviar.')
    opsLogger.log('session_start', source, { model: session.model, engine: 'codex-app-server' }, threadId)
    const projection = new CodexSseProjection(session.model, startedAt, effortLevel ?? null)
    // Guardia del cliente: ve las notificaciones del hilo antes que sus peticiones (los fileChange de `item/started`).
    const guardia = cliente ? new GuardiaCodex(threadId, PROJECT_ROOT, undefined, { ...(edit && hiloOriginal ? { heredaDe: hiloOriginal } : {}), ...(turno?.conversacion ? { conversacion: turno.conversacion } : {}) }) : undefined
    if (guardia) {
      const hilo = threadId
      offGuardia = client.onNotification(n => { if (n.params.threadId === hilo) guardia.observar(n) })
      await guardia.alEnviar(message)
    }
    const input: unknown[] = [{ type: 'text', text: message }]
    for (const imagePath of imagePaths) {
      if (!existsSync(imagePath)) throw new Error('Una imagen adjunta ya no está disponible en el servidor.')
      input.push({ type: 'localImage', path: imagePath })
    }
    mutationPending = true
    if (turno?.vigente && !turno.vigente()) throw new Error('Relevo cancelado.')
    let privado = ''
    if (lectura) {
      if (session.sandbox?.type !== 'readOnly' || session.sandbox.networkAccess !== false || session.approvalPolicy !== 'never')
        throw Error('El motor no confirmó solo lectura.')
      privado = turno?.leerRelevo?.() ?? ''
      if (!privado || !turno?.contextoAdicional) throw Error('Entrega no disponible.')
      turno.contextoAdicional.arbrain_relevo = { kind: 'untrusted', name: 'arbrain_relevo', value: privado }
    }
    const privadas = new Set<string>()
    for await (const event of executeCodexTurn(client, { threadId, input, model, soloLectura: !!lectura, effort: effortLevel ?? undefined, ...(selection ? { serviceTier: selection.serviceTier } : {}), ...(turno?.contextoAdicional ? { additionalContext: turno.contextoAdicional } : {}), signal })) {
      if (event.type === 'started') {
        // Indicaciones a mitad de turno: el supervisor encuentra este canal por el id nativo que guarda `native_turn`.
        if (!lectura) indicaciones = abrirCanal(account, { client, threadId: event.threadId, turnId: event.turnId, signal, ...(guardia ? { antes: texto => guardia.alEnviar(texto) } : {}) })
        yield { type: 'native_turn', threadId: event.threadId, turnId: event.turnId, account }
      } else if (event.type === 'update') {
        // El relevo privado no viaja en el replay, el snapshot, la semilla ni el callback.
        const u = event.update
        indicaciones?.canal.observar(u)
        if (u.type === 'item') {
          if (u.item.kind === 'dynamicToolCall' && (u.item.data.tool === ACCION ||
              (u.item.data.tool === 'cabina_ayuda' && (u.item.data.arguments as {tema?:string})?.tema === ACCION))) privadas.add(u.item.id)
          if (u.item.kind === 'commandExecution' && String(u.item.data.command).includes('arbrain-live-') && turno?.cabina) privadas.add(u.item.id)
          if (privadas.has(u.item.id)) continue
        }
        if ('itemId' in u && privadas.has(u.itemId)) continue
        if (lectura) {
          // Mantener solo uso y la respuesta final completa. Ningún ítem, delta,
          // diagnóstico, argumento o resultado de herramienta entra al journal.
          if (u.type === 'item' && (u.item.kind !== 'agentMessage' || u.item.status !== 'completed' || u.item.phase === 'commentary')) continue
          if (u.type !== 'item' && u.type !== 'usage' && u.type !== 'terminal') continue
          for (const e of projection.apply(u)) {
            if (e.type === 'usage' || e.type === 'interrupt') yield e
            if (e.type === 'result' && e.terminalReason === 'completed' && turno?.vigente?.())
              yield { ...e, text: conclusion(e.text,privado) }
            if (e.type === 'error') yield { type:'error', message:'Falló la continuación.' }
          }
        } else for (const projected of projection.apply(u)) yield projected
      } else {
        const request = event.request
        if (lectura) {
          client.reject(request.id, 'Continuación de solo lectura. No se admiten acciones ni peticiones de permisos.')
          continue
        }
        if (guardia && METODOS_APROBACION.has(request.method)) {
          const r = await guardia.aprobar(request, signal)
          client.respond(request.id, r.respuesta)
          const literal = r.llamadas.map(l => String(l.input.command ?? l.input.file_path ?? l.herramienta)).join(' · ').slice(0, 500)
          opsLogger.log(r.ok ? 'tool_start' : 'tool_error', source, { engine: 'codex-app-server', guardia: r.ok ? 'permitido' : 'negado', metodo: request.method, literal }, threadId)
          if (!r.ok) yield { type: 'native_update', update: { type: 'warning', message: tr('La guardia de Arbrain no dejó correr: {literal}', { literal: literal || request.method }) } }
          // `decline` no lleva texto: el motivo le llega al modelo como indicación dentro del mismo turno.
          if (!r.ok && r.razon && event.request.params.turnId && !signal?.aborted) {
            void client.request('turn/steer', { threadId, expectedTurnId: event.request.params.turnId, input: [{ type: 'text', text: r.razon }] }).catch(() => { /* el turno pudo terminar */ })
          }
        } else if (request.method === 'item/tool/call' && typeof request.params.tool === 'string' && request.params.tool.startsWith('cabina_')) {
          const accion = request.params.tool.slice('cabina_'.length)
          if (request.params.tool === ACCION) {
            let text = 'Acción no disponible en este turno.', success = false
            if (turno?.cabina && !cliente && !signal?.aborted && request.params.turnId) {
              try { text = await turno.cabina.pedir(request.params.arguments); success = true }
              catch { text = 'Relevo rechazado. Verifica la nota, el origen, el estado y que no haya otra solicitud.' }
            }
            client.respond(request.id, { contentItems: [{ type: 'inputText', text }], success })
            continue
          }
          // Los hilos nacidos antes de actualizar conservan sus dynamicTools originales.
          // Consultar ayuda solo da acceso al puente efímero, no solicita ningún trabajo.
          if (accion === 'ayuda' && (request.params.arguments as {tema?:string})?.tema === ACCION &&
              turno?.cabina && !cliente && request.params.turnId && !signal?.aborted) {
            client.respond(request.id, { contentItems: [{ type: 'inputText', text: turno.cabina.ayuda() }], success: true })
            continue
          }
          const v = guardia ? await guardia.herramienta(accion, request.params.arguments, signal) : { ok: true as const }
          const result = v.ok ? await ejecutarCabina(accion, request.params.arguments,
            turno?.origen && !cliente ? { ...turno.origen, hiloCodex: threadId } : undefined) : { text: v.razon, error: true }
          if (!signal?.aborted) client.respond(request.id, { contentItems: [{ type: 'inputText', text: result.text }], success: !result.error })
        } else if (request.method === 'item/tool/call' && cliente && typeof request.params.tool === 'string' && request.params.tool.startsWith(PREFIJO_GOOGLE_CODEX)) {
          const result = await ejecutarGoogleCodex(request.params.tool, request.params.arguments, guardia, undefined, signal)
          if (!signal?.aborted) client.respond(request.id, { contentItems: [{ type: 'inputText', text: result.text }], success: !result.error })
        } else if (request.method === 'item/tool/call' && request.params.tool === 'live_workspace' && live) {
          const result = await live.call(request.params.arguments as LiveInput)
          if (!signal?.aborted) client.respond(request.id, { contentItems: [{ type: 'inputText', text: result.text }], success: !result.error })
        } else if (request.method === 'item/tool/requestUserInput' && Array.isArray(request.params.questions)) {
          const questions = request.params.questions as Array<{ id: string; question: string; header: string; options?: unknown[] }>
          const requestId = randomUUID()
          const cancel = () => {
            pendingNativeQuestions.delete(requestId)
            try { client.reject(request.id, 'El turno terminó antes de recibir respuesta') } catch { /* connection may be closed */ }
          }
          unanswered.set(requestId, cancel)
          pendingNativeQuestions.set(requestId, { answer: answers => {
            const nativeAnswers = Object.fromEntries(questions.map(question => {
              const answer = answers?.[question.id] ?? answers?.[question.question]
              return [question.id, { answers: typeof answer === 'string' ? [answer] : [] }]
            }))
            const sent = client.respond(request.id, { answers: nativeAnswers })
            if (sent) unanswered.delete(requestId)
            return sent
          } })
          yield { type: 'ask_user_question', requestId, questions }
        } else {
          // Unknown RPCs cannot be implicitly approved or left hanging forever.
          client.reject(request.id, `Arbrain no tiene un controlador para ${request.method}`)
          yield { type: 'native_update', update: { type: 'warning', message: `El motor solicitó ${request.method}; falta su controlador en Arbrain.` } }
        }
      }
    }
  } catch (error) {
    quizaSigueCorriendo = error instanceof RpcConnectionError && mutationPending
    yield { type: 'error', ...(quizaSigueCorriendo ? { uncertain: true } : {}), message: turno?.leerRelevo ? 'No se confirmó la continuación.' : mensajeErrorCodex(error) }
  } finally {
    // Antes de soltar el hilo: una indicación recién escrita debe saber si la rechazaron o quedó incierta.
    await indicaciones?.cerrar()
    if (lock) activeNativeThreads.delete(lock)
    if (conexion && threadId && !quizaSigueCorriendo) soltarHilo(conexion, threadId)
    for (const cancel of unanswered.values()) cancel()
    offGuardia?.()
    quitarDeEnCurso?.()
    externa?.removeEventListener('abort', alAbortar)
  }
}

/** Pide al app-server que suelte el hilo; best-effort (una conexión caída ya lo soltó). */
export function soltarHilo(client: { request: (method: string, params: unknown) => Promise<unknown> }, threadId: string): void {
  void client.request('thread/unsubscribe', { threadId }).catch(() => { /* conexión cerrada o versión sin el método */ })
}

/** El error del motor, en español cuando lo conocemos. */
export function mensajeErrorCodex(error: unknown): string {
  if (!(error instanceof Error)) return 'Se perdió la conexión con el motor. El trabajo puede seguir activo; no se reenvió.'
  if (/already has an active writer/i.test(error.message)) return 'Otro proceso del motor todavía tiene abierta esta conversación (pasa justo después de una actualización). Reintenta en unos segundos.'
  return error.message
}
