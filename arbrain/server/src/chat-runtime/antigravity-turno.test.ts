import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import type { SSEEvent } from '../agent.js'
import { AcpConexion } from './antigravity-acp.js'
import { nivelAntigravity, ProyeccionAntigravity, respuestaPermiso, runAntigravityStream, separarModelo } from './antigravity-turno.js'

/**
 * Agente ACP falso con la forma exacta de agy 1.5.29 (initialize, session/new con configOptions, session/update,
 * session/request_permission con id de texto, stopReason y usage). «lento» espera session/cancel; la sesión
 * «perdida» no se puede reanudar; «muere» sale a mitad del turno.
 */
const AGENTE = String.raw`
const out = m => process.stdout.write(JSON.stringify(m) + '\n')
const upd = (sid, u) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: u } })
const config = (model, nivel) => [
  { id: 'model', type: 'select', currentValue: model, options: [{ value: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }] },
  { id: 'thought_level', type: 'select', currentValue: nivel, options: ['low','medium','high','xhigh'].map(v => ({ value: v, name: v })) },
]
let buf = '', esperaPermiso = null, cancelar = null, nivel = 'high'
const log = []
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) atender(JSON.parse(l)) } })
async function atender(m) {
  if (m.method === undefined) { if (esperaPermiso) esperaPermiso(m.result); return }
  log.push(m.method)
  const p = m.params || {}
  if (m.method === 'initialize') return out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1, agentInfo: { name: 'falso' } } })
  if (m.method === 'session/new') return out({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'nueva-1', configOptions: config('gemini-4-hydrogen', nivel) } })
  if (m.method === 'session/resume') {
    if (p.sessionId === 'perdida') return out({ jsonrpc: '2.0', id: m.id, error: { code: -32002, message: 'session not found' } })
    return out({ jsonrpc: '2.0', id: m.id, result: { sessionId: p.sessionId, configOptions: config('gemini-4-hydrogen', nivel) } })
  }
  if (m.method === 'session/set_config_option') { if (p.configId === 'thought_level') nivel = p.value; return out({ jsonrpc: '2.0', id: m.id, result: { configOptions: config('gemini-4-hydrogen', nivel) } }) }
  if (m.method === 'session/cancel') { if (cancelar) cancelar(); return }
  if (m.method === 'session/prompt') {
    const sid = p.sessionId, texto = p.prompt[0].text
    if (texto === 'lento') { upd(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'empiezo' } }); await new Promise(r => { cancelar = r }); return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'cancelled', usage: {} } }) }
    if (texto === 'muere') { upd(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'medio' } }); process.exit(3) }
    upd(sid, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'pienso' } })
    upd(sid, { sessionUpdate: 'tool_call', toolCallId: 't1', name: 'run_command', kind: 'execute', status: 'in_progress', rawInput: { CommandLine: 'date' } })
    out({ jsonrpc: '2.0', id: '1', method: 'session/request_permission', params: { sessionId: sid, toolCall: { toolCallId: 't1' }, options: [{ optionId: 'deny', kind: 'reject_once' }, { optionId: 'allow', kind: 'allow_once' }] } })
    const r = await new Promise(res => { esperaPermiso = res })
    upd(sid, { sessionUpdate: 'tool_call_update', toolCallId: 't1', name: 'run_command', status: 'completed', rawOutput: { output: 'permiso=' + r.outcome.optionId } })
    upd(sid, { sessionUpdate: 'usage_update', used: 1200, size: 1048576 })
    upd(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'o' } })
    upd(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'k ' + nivel + ' ' + log.join(',') } })
    out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 2 } } })
  }
}
`
const conectar = () => AcpConexion.desdeProceso(spawn(process.execPath, ['-e', AGENTE], { stdio: ['pipe', 'pipe', 'pipe'] }))

async function correr(mensaje: string, o: Partial<Parameters<typeof runAntigravityStream>[1]> = {}): Promise<SSEEvent[]> {
  const eventos: SSEEvent[] = []
  for await (const e of runAntigravityStream(mensaje, { cwd: process.cwd(), conectar, ...o })) eventos.push(e)
  return eventos
}

describe('turno de Antigravity por ACP', () => {
  it('sesión nueva: init, pensamiento, herramienta aprobada una vez, texto en streaming, usage y result', async () => {
    const ev = await correr('hola', { esfuerzo: 'max' })
    const tipos = ev.map(e => e.type)
    expect(tipos[0]).toBe('init')
    expect(ev[0]).toEqual({ type: 'init', sessionId: 'nueva-1' })
    expect(tipos).toEqual(expect.arrayContaining(['thinking_start', 'thinking_delta', 'thinking_stop', 'tool_start', 'tool_input_delta', 'tool_done', 'tool_result']))
    expect(ev.find(e => e.type === 'tool_result')).toMatchObject({ toolId: 't1', content: 'permiso=allow' })
    const deltas = ev.filter(e => e.type === 'text_delta')
    expect(deltas.length).toBe(2)
    // max se recorta a xhigh, el techo de Antigravity
    const fin = ev.at(-1)!
    expect(fin).toMatchObject({ type: 'result', text: 'ok xhigh initialize,session/new,session/set_config_option,session/prompt' })
    expect(ev.find(e => e.type === 'usage')).toMatchObject({ engine: 'antigravity', inputTokens: 10, outputTokens: 2, model: 'gemini-4-hydrogen', effort: 'xhigh', contextUsed: 1200, contextTotal: 1048576, costUsd: 0 })
  })

  it('reanuda la sesión guardada; si ya no existe, abre otra y lo dice sin caerse', async () => {
    const r = await correr('hola', { sesion: 's-9' })
    expect(r[0]).toEqual({ type: 'init', sessionId: 's-9' })
    expect(r.at(-1)).toMatchObject({ type: 'result', text: expect.stringContaining('session/resume') })
    const p = await correr('hola', { sesion: 'perdida' })
    expect(p[0]).toMatchObject({ type: 'status', status: expect.stringMatching(/abro una nueva/) })
    expect(p.find(e => e.type === 'init')).toEqual({ type: 'init', sessionId: 'nueva-1' })
    expect(p.at(-1)!.type).toBe('result')
  })

  it('un modelo que la cuenta no ofrece se avisa y el turno sigue', async () => {
    const ev = await correr('hola', { modelo: 'claude-opus-5-5' })
    expect(ev.find(e => e.type === 'status')).toMatchObject({ status: expect.stringMatching(/no ofrece claude-opus-5-5/) })
    expect(ev.at(-1)!.type).toBe('result')
  })

  it('interrumpir manda session/cancel y cierra con interrupt + result interrumpido', async () => {
    const ac = new AbortController()
    const ev: SSEEvent[] = []
    for await (const e of runAntigravityStream('lento', { cwd: process.cwd(), conectar, signal: ac.signal })) {
      ev.push(e)
      if (e.type === 'text_delta') ac.abort()
    }
    expect(ev.map(e => e.type)).toContain('interrupt')
    expect(ev.at(-1)).toMatchObject({ type: 'result', text: 'empiezo', terminalReason: 'interrupted' })
  })

  it('si el proceso muere a mitad del turno, el chat recibe un error (no se cuelga)', async () => {
    const ev = await correr('muere')
    expect(ev.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/Antigravity/) })
  })

  it('sin agy instalado: error claro con el comando de instalación', async () => {
    const ev: SSEEvent[] = []
    for await (const e of runAntigravityStream('hola', { cwd: process.cwd(), bin: null })) ev.push(e)
    expect(ev).toEqual([{ type: 'error', message: expect.stringMatching(/install\.sh/) }])
  })
})

describe('piezas puras', () => {
  it('permiso: allow_once antes que allow_always; sin opciones de permitir → cancelled', () => {
    expect(respuestaPermiso({ options: [{ optionId: 'siempre', kind: 'allow_always' }, { optionId: 'una', kind: 'allow_once' }] })).toEqual({ outcome: { outcome: 'selected', optionId: 'una' } })
    expect(respuestaPermiso({ options: [{ optionId: 'no', kind: 'reject_once' }] })).toEqual({ outcome: { outcome: 'cancelled' } })
  })
  it('separa modelo y nivel; nivel válido o null', () => {
    expect(separarModelo('gemini-4-hydrogen-low')).toEqual({ modelo: 'gemini-4-hydrogen', esfuerzo: 'low' })
    expect(separarModelo('gemini-4-hydrogen')).toEqual({ modelo: 'gemini-4-hydrogen', esfuerzo: null })
    expect(nivelAntigravity('max', ['low', 'xhigh'])).toBe('xhigh')
    expect(nivelAntigravity('ultra', ['low'])).toBeNull()
  })
  it('una herramienta abierta al cortar se cierra', () => {
    const p = new ProyeccionAntigravity()
    p.aplicar({ sessionUpdate: 'tool_call', toolCallId: 'x', name: 'grep', status: 'in_progress' })
    expect(p.cerrar()).toEqual([{ type: 'tool_done', toolId: 'x' }])
  })
})
