/**
 * App Server de Codex SIMULADO para pruebas (F4, 15 dic 2026). Habla el mismo framing JSON-RPC por líneas que
 * `codex app-server --stdio` y se conecta al `CodexRpcClient` real por dos PassThrough: lo que se prueba es el cliente
 * de verdad. Los campos requeridos de cada notificación salen del esquema extraído de 0.177.3
 * (`fixtures/codex-app-server-esquema.json`); `emitidas` deja todo lo enviado para validarlo contra ese esquema.
 * Calibrado con las sondas reales: la compactación corre como un turno, manda el ítem `contextCompaction`, NO manda
 * `thread/compacted` (salvo el guion que lo pide) y su medición es una estimación (`last.totalTokens`, el resto en 0).
 * Solo para pruebas y para la medición sintética; el daemon no lo importa.
 */
import { PassThrough } from 'node:stream'
import { CodexRpcClient } from './codex-rpc.js'

export type GuionCompactacion =
  | 'ok' | 'ok-con-deprecado' | 'solo-deprecado' | 'sin-evidencia' | 'falla' | 'reintento-y-ok' | 'cuelga'
  | 'rechaza' | 'desconecta' | 'items-solo-en-cierre' | 'inicio-antes-de-respuesta'
export type GuionTurno = 'ok' | 'falla-proveedor' | 'herramienta-pendiente' | 'cuelga' | 'desconecta'

export interface OpcionesSimulador {
  /** Contexto base de un hilo nuevo (instrucciones del sistema). Sondas reales: ~9 k en caché. */
  base?: number
  ventana?: number
  guionCompactacion?: GuionCompactacion
  guionTurno?: GuionTurno
  /** Fracción del contexto «quitable» que queda tras compactar. */
  retencion?: number
  /** Cuánto sobrestima el motor su propia medición al compactar (sondas: +7 % y +12 %). */
  sesgoEstimacion?: number
  modelos?: string[]
  itemsPrevios?: Record<string,unknown>[]
  omitirPolitica?: boolean
  /** Modelo de prueba en memoria, incluidas herramientas dinámicas del protocolo. */
  responder?: (params: Record<string,unknown>, llamar: (tool: string, args: unknown) => Promise<boolean>) => Promise<string>
}

interface Hilo { id: string; contexto: number; activo: string | null; modelo: string; cargado: boolean; turnos: string[]; compactaciones: number }

export class AppServerSimulado {
  readonly enviados: Array<Record<string, unknown>> = []
  readonly emitidas: Array<{ method: string; params: Record<string, unknown> }> = []
  readonly hilos = new Map<string, Hilo>()
  private entrada = new PassThrough()
  private salida = new PassThrough()
  private alCerrar: ((e: Error) => void) | null = null
  private sig = 0
  private colgados = new Map<string, () => void>()
  private respuestas = new Map<unknown,(ok:boolean) => void>()
  private cerrado = false
  readonly cliente: CodexRpcClient

  constructor(private o: OpcionesSimulador = {}) {
    this.entrada.on('data', (trozo: Buffer) => {
      for (const linea of trozo.toString().split('\n')) if (linea.trim()) this.recibir(JSON.parse(linea))
    })
    this.cliente = new CodexRpcClient({
      input: this.entrada, output: this.salida,
      onClose: f => { this.alCerrar = f; return () => { this.alCerrar = null } },
      close: () => { this.cerrado = true },
    })
  }

  /** Un hilo que ya existe en el motor (cargado o no) con un contexto dado. */
  sembrarHilo(id: string, contexto: number, opciones: { cargado?: boolean; modelo?: string } = {}): void {
    this.hilos.set(id, { id, contexto, activo: null, modelo: opciones.modelo ?? 'gpt-sim', cargado: opciones.cargado ?? true, turnos: [], compactaciones: 0 })
  }

  /** El proceso del App Server muere (reconexión). */
  caer(): void { this.alCerrar?.(new Error('App Server process exited; reconcile pending operations')) }

  set guionCompactacion(g: GuionCompactacion) { this.o.guionCompactacion = g }
  set guionTurno(g: GuionTurno) { this.o.guionTurno = g }

  private id(prefijo: string) { return `${prefijo}-${++this.sig}` }
  private escribir(m: unknown) { if (!this.cerrado) this.salida.write(JSON.stringify(m) + '\n') }
  private avisar(method: string, params: Record<string, unknown>) { this.emitidas.push({ method, params }); this.escribir({ method, params }) }
  private responder(id: unknown, result: unknown) { this.escribir({ id, result }) }
  private fallar(id: unknown, code: number, message: string) { this.escribir({ id, error: { code, message } }) }
  private uso(threadId: string, turnId: string, usados: number, estimacion = false) {
    const last = estimacion
      ? { totalTokens: usados, inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 }
      : { totalTokens: usados, inputTokens: usados - 6, cachedInputTokens: Math.floor(usados * 0.7), cacheWriteInputTokens: 0, outputTokens: 6, reasoningOutputTokens: 0 }
    this.avisar('thread/tokenUsage/updated', { threadId, turnId, tokenUsage: { total: last, last, modelContextWindow: this.o.ventana ?? 258_400 } })
  }
  private turno(id: string, status: string, items: unknown[] = [], error?: string) {
    return { id, items, status, ...(error ? { error: { message: error } } : {}) }
  }
  private item(threadId: string, turnId: string, fase: 'started' | 'completed', item: Record<string, unknown>) {
    this.avisar(`item/${fase}`, { threadId, turnId, item, [fase === 'started' ? 'startedAtMs' : 'completedAtMs']: Date.now() })
  }
  private despues(f: () => void, ms = 1) { setTimeout(() => { if (!this.cerrado) f() }, ms) }

  private recibir(m: Record<string, unknown>) {
    this.enviados.push(m)
    const id = m.id, metodo = m.method as string | undefined, p = (m.params ?? {}) as Record<string, unknown>
    if (!metodo) {
      this.respuestas.get(id)?.((m.result as {success?:boolean})?.success === true)
      this.respuestas.delete(id)
      return
    }
    if (id === undefined) return // notificación del cliente (initialized)
    const hilo = typeof p.threadId === 'string' ? this.hilos.get(p.threadId) : undefined
    switch (metodo) {
      case 'initialize': return this.responder(id, { userAgent: 'simulador/0.177.3' })
      case 'account/read': return this.responder(id, { account: { type: 'chatgpt', planType: 'pro' } })
      case 'model/list': return this.responder(id, { data: (this.o.modelos ?? ['gpt-sim', 'gpt-sim-mini']).map(model => ({ model, displayName: model, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }], defaultReasoningEffort: 'medium' })) })
      case 'thread/start': {
        const nuevo = this.id('hilo')
        this.sembrarHilo(nuevo, this.o.base ?? 9_000, { modelo: String(p.model ?? 'gpt-sim') })
        return this.responder(id, { thread: { id: nuevo, status: { type: 'idle' } }, model: String(p.model ?? 'gpt-sim') })
      }
      case 'thread/resume': {
        if (!hilo) return this.fallar(id, -32600, 'thread not found')
        hilo.cargado = true
        if (typeof p.model === 'string') hilo.modelo = p.model
        return this.responder(id, { thread: { id: hilo.id, status: hilo.activo ? { type: 'active', activeFlags: [] } : { type: 'idle' } }, model: hilo.modelo,
          ...(p.sandbox === 'read-only' && !this.o.omitirPolitica ? { sandbox: { type:'readOnly', networkAccess:false }, approvalPolicy:p.approvalPolicy } : {}) })
      }
      case 'thread/read': {
        if (!hilo) return this.fallar(id, -32600, 'thread not found')
        return this.responder(id, { thread: { id: hilo.id, status: !hilo.cargado ? { type: 'notLoaded' } : hilo.activo ? { type: 'active', activeFlags: [] } : { type: 'idle' } } })
      }
      case 'turn/interrupt': {
        const colgado = typeof p.turnId === 'string' ? this.colgados.get(p.turnId) : undefined
        this.responder(id, {})
        colgado?.()
        return
      }
      case 'turn/start': return this.turnoNormal(id, hilo, p)
      case 'thread/compact/start': return this.compactar(id, hilo)
      default: return this.fallar(id, -32601, `Method not found: ${metodo}`)
    }
  }

  private turnoNormal(id: unknown, hilo: Hilo | undefined, p: Record<string, unknown>) {
    if (!hilo || !hilo.cargado) return this.fallar(id, -32600, 'thread not loaded')
    if (hilo.activo) return this.fallar(id, -32600, 'thread already has an active turn')
    const turnId = this.id('turno')
    hilo.activo = turnId; hilo.turnos.push(turnId)
    if (typeof p.model === 'string') hilo.modelo = p.model
    const texto = String((Array.isArray(p.input) ? p.input : []).map(i => (i as Record<string, unknown>).text ?? '').join(''))
    this.responder(id, { turn: this.turno(turnId, 'inProgress') })
    const guion = this.o.guionTurno ?? 'ok'
    this.despues(() => {
      this.avisar('turn/started', { threadId: hilo.id, turn: this.turno(turnId, 'inProgress') })
      this.item(hilo.id, turnId, 'started', { id: `${turnId}-u`, type: 'userMessage', content: [{ type: 'text', text: texto }] })
      this.item(hilo.id, turnId, 'completed', { id: `${turnId}-u`, type: 'userMessage', content: [{ type: 'text', text: texto }] })
      const cerrar = (status: string, error?: string) => {
        hilo.activo = null; this.colgados.delete(turnId)
        this.avisar('turn/completed', { threadId: hilo.id, turn: this.turno(turnId, status, [], error) })
      }
      if (guion === 'desconecta') { this.caer(); return }
      if (guion === 'cuelga') { this.colgados.set(turnId, () => cerrar('interrupted')); return }
      if (guion === 'herramienta-pendiente') {
        this.colgados.set(turnId, () => cerrar('interrupted'))
        this.escribir({ id: `aprobacion-${turnId}`, method: 'item/commandExecution/requestApproval', params: { threadId: hilo.id, turnId, itemId: `${turnId}-c`, command: 'echo sintetico' } })
        return
      }
      if (guion === 'falla-proveedor') {
        this.avisar('error', { threadId: hilo.id, turnId, willRetry: false, error: { message: 'stream disconnected before completion' } })
        cerrar('failed', 'stream disconnected before completion'); return
      }
      for (const item of this.o.itemsPrevios ?? []) this.item(hilo.id,turnId,'completed',item)
      if (this.o.responder) {
        const llamar = (tool: string, args: unknown) => new Promise<boolean>(resolve => {
          const id = this.id('llamada')
          const item = { type: 'dynamicToolCall', id, tool, arguments: args }
          this.item(hilo.id,turnId,'started',item)
          this.respuestas.set(id, ok => {
            this.item(hilo.id,turnId,'completed',{...item,success:ok})
            resolve(ok)
          })
          this.escribir({id,method:'item/tool/call',params:{threadId:hilo.id,turnId,tool,arguments:args}})
        })
        void this.o.responder(p,llamar).then(text => {
          hilo.contexto += Math.ceil(texto.length / 4) + 40
          this.item(hilo.id,turnId,'completed',{ id: turnId+'-a', type:'agentMessage', text })
          this.uso(hilo.id,turnId,hilo.contexto)
          cerrar('completed')
        }, e => cerrar('failed',String(e)))
        return
      }
      hilo.contexto += Math.ceil(texto.length / 4) + 40
      this.item(hilo.id, turnId, 'completed', { id: `${turnId}-a`, type: 'agentMessage', text: 'listo' })
      this.uso(hilo.id, turnId, hilo.contexto)
      cerrar('completed')
    })
  }

  private compactar(id: unknown, hilo: Hilo | undefined) {
    const guion = this.o.guionCompactacion ?? 'ok'
    if (!hilo) return this.fallar(id, -32600, 'thread not found')
    if (guion === 'rechaza' || !hilo.cargado) return this.fallar(id, -32600, 'thread not loaded')
    if (hilo.activo) return this.fallar(id, -32600, 'thread already has an active turn')
    const turnId = this.id('compacto')
    hilo.activo = turnId; hilo.turnos.push(turnId)
    const base = this.o.base ?? 9_000
    const nuevo = base + Math.floor(Math.max(0, hilo.contexto - base) * (this.o.retencion ?? 0.2))
    const estimacion = Math.round(nuevo * (1 + (this.o.sesgoEstimacion ?? 0.1)))
    const iniciar = () => this.avisar('turn/started', { threadId: hilo.id, turn: this.turno(turnId, 'inProgress') })
    if (guion === 'inicio-antes-de-respuesta') iniciar()
    this.responder(id, {})
    const cerrar = (status: string, items: unknown[] = [], error?: string) => {
      hilo.activo = null; this.colgados.delete(turnId)
      this.avisar('turn/completed', { threadId: hilo.id, turn: this.turno(turnId, status, items, error) })
    }
    const item = { id: `${turnId}-cc`, type: 'contextCompaction' }
    this.despues(() => {
      if (guion !== 'inicio-antes-de-respuesta') iniciar()
      if (guion === 'desconecta') { this.caer(); return }
      if (guion === 'sin-evidencia') { cerrar('completed'); return }
      if (guion === 'items-solo-en-cierre') { hilo.contexto = nuevo; hilo.compactaciones++; this.uso(hilo.id, turnId, estimacion, true); cerrar('completed', [item]); return }
      if (guion !== 'solo-deprecado') this.item(hilo.id, turnId, 'started', item)
      if (guion === 'cuelga') { this.colgados.set(turnId, () => cerrar('interrupted')); return }
      if (guion === 'falla') {
        this.avisar('error', { threadId: hilo.id, turnId, willRetry: false, error: { message: 'context compaction failed upstream' } })
        cerrar('failed', [], 'context compaction failed upstream'); return
      }
      if (guion === 'reintento-y-ok') this.avisar('error', { threadId: hilo.id, turnId, willRetry: true, error: { message: 'Reconnecting... 1/5' } })
      hilo.contexto = nuevo; hilo.compactaciones++
      this.uso(hilo.id, turnId, estimacion, true)
      if (guion !== 'solo-deprecado') this.item(hilo.id, turnId, 'completed', item)
      if (guion === 'ok-con-deprecado' || guion === 'solo-deprecado') this.avisar('thread/compacted', { threadId: hilo.id, turnId })
      cerrar('completed')
    }, 2)
  }
}
