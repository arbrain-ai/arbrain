import { afterEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claveSesion, forkClaudeEnHijo, forkConversation, registroForks, type ForkDeps, type ForkRequest } from './chat-fork.js'
import { forkNativeHasta, sembrarHilo } from './codex-rama.js'
import { corteEnTranscript, NOTA_SEMILLA, puntoDeCorteClaude, sembrarClaude, TOPE_SEMILLA } from './fork-hasta.js'
import { SemillasAcp } from './semilla-acp.js'
import { transcriptPath } from './claude-transcript.js'
import type { TurnRecord } from './journal.js'

const ORIGEN = '44444444-4444-4444-8444-444444444444', COPIA = '22222222-2222-4222-8222-222222222222'
const P = '0a0a0a0a-1b1b-4c2c-8d3d-4e4e4e4e4e4e', NUEVA = '0b0b0b0b-2c2c-4d3d-8e4e-5f5f5f5f5f5f', HIJA = '0c0c0c0c-2c2c-4d3d-8e4e-5f5f5f5f5f5f'
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const llave = (id: string, account = 'default') => claveSesion({ owner: 'o', account, conversationId: id })
const mensajes = [{ role: 'user' as const, content: 'hola' }, { role: 'assistant' as const, content: 'qué tal' }]
const req = (extra: Partial<ForkRequest> = {}): ForkRequest => ({ owner: 'o', account: 'default', sourceId: ORIGEN, forkId: COPIA, title: 'Plan (bifurcada)', hastaTurnId: 'T', mensajes, ...extra })
const turno = (extra: Partial<TurnRecord> = {}) => ({ turnId: 'T', owner: 'o', account: 'default', conversationId: ORIGEN, status: 'completed', input: {}, snapshot: { text: 'fin' }, nativeThreadId: P, nativeTurnId: 'nt', workerId: null, createdAt: 1, updatedAt: 2, ...extra }) as TurnRecord

function deps(over: Partial<ForkDeps> = {}) {
  const mapa = new Map([[llave(ORIGEN), HIJA], [llave(ORIGEN, 'codex'), HIJA], [llave(ORIGEN, 'antigravity'), HIJA]])
  return { mapa, getSession: (k: string) => mapa.get(k), setSession: vi.fn((k: string, v: string) => { mapa.set(k, v) }), latestStatus: () => 'completed',
    forkClaude: vi.fn(async () => NUEVA), forkCodex: vi.fn(async () => NUEVA), copyControls: () => true, registro: registroForks(new Database(':memory:')),
    turno: vi.fn(() => turno()), corteClaude: vi.fn((): string | null => 'corte'), forkCodexHasta: vi.fn(async () => NUEVA),
    sembrarClaude: vi.fn(async () => NUEVA), sembrarCodex: vi.fn(async () => NUEVA), ...over }
}

describe('crear conversación desde aquí: reglas del daemon', () => {
  it('Claude: corta la sesión donde corrió ese turno, aunque la conversación ya siga en otra rama', async () => {
    const d = deps()
    expect(await forkConversation(req(), d)).toMatchObject({ engine: 'claude', nativeId: NUEVA, contexto: 'nativo' })
    expect(d.turno).toHaveBeenCalledWith({ owner: 'o', account: 'default', conversationId: ORIGEN }, 'T')
    expect(d.forkClaude).toHaveBeenCalledWith(P, 'default', 'Plan (bifurcada)', 'corte')
    expect(d.sembrarClaude).not.toHaveBeenCalled()
    expect(d.mapa.get(llave(ORIGEN))).toBe(HIJA)
  })
  it('Codex: rama nativa hasta el turno nativo, inclusive', async () => {
    const d = deps()
    expect(await forkConversation(req({ account: 'codex' }), d)).toMatchObject({ engine: 'codex', contexto: 'nativo' })
    expect(d.forkCodexHasta).toHaveBeenCalledWith(P, 'codex', 'nt')
    expect(d.forkCodex).not.toHaveBeenCalled()
  })
  it('sin corte confirmado, sin sesión nativa o si el motor falla: siembra lo visible y nunca bifurca la sesión entera', async () => {
    for (const [account, over] of [
      ['default', { corteClaude: () => null }], ['default', { turno: () => null }], ['default', { turno: () => turno({ nativeThreadId: null }) }],
      ['codex', { forkCodexHasta: async () => { throw new Error('sin ese turno') } }], ['codex', { turno: () => turno({ nativeTurnId: null }) }],
    ] as Array<[string, Partial<ForkDeps>]>) {
      const d = deps(over)
      expect(await forkConversation(req({ account }), d)).toMatchObject({ contexto: 'semilla', motivoSemilla: expect.any(String) })
      expect(account === 'codex' ? d.sembrarCodex : d.sembrarClaude).toHaveBeenCalledTimes(1)
      expect(d.forkClaude).not.toHaveBeenCalled(); expect(d.forkCodex).not.toHaveBeenCalled()
    }
  })
  it('lo imposible se rechaza sin ligar nada: demasiado largo, vacío o turno en curso', async () => {
    const sinCorte = { corteClaude: () => null }
    for (const [r, over] of [
      [req({ mensajes: [{ role: 'user', content: 'x'.repeat(TOPE_SEMILLA + 1) }] }), sinCorte], [req({ mensajes: [{ role: 'user', content: ' ' }] }), sinCorte],
      [req(), { turno: () => turno({ status: 'running' }) }], [req(), { latestStatus: () => 'running' }],
    ] as Array<[ForkRequest, Partial<ForkDeps>]>) {
      const d = deps(over)
      await expect(forkConversation(r, d)).rejects.toMatchObject({ status: 409 })
      expect(d.setSession).not.toHaveBeenCalled()
    }
    for (const malo of [{ hastaTurnId: ' ' }, { mensajes: [] }, { mensajes: undefined }, { mensajes: [{ role: 'system', content: 'x' }] as never }])
      await expect(forkConversation(req(malo), deps())).rejects.toMatchObject({ status: 400 })
  })
  it('idempotente: el reintento y el doble pedido simultáneo comparten una sesión; otro punto con el mismo id se rechaza', async () => {
    const d = deps()
    const [a, b] = await Promise.all([forkConversation(req(), d), forkConversation(req(), d)])
    expect([a.reused, b.reused]).toEqual([false, true])
    expect(await forkConversation(req(), d)).toMatchObject({ reused: true, contexto: 'nativo', nativeId: NUEVA })
    expect(d.forkClaude).toHaveBeenCalledTimes(1)
    await expect(forkConversation(req({ hastaTurnId: 'OTRO' }), d)).rejects.toMatchObject({ status: 409 })
    await expect(forkConversation(req({ hastaTurnId: undefined, mensajes: undefined }), d)).rejects.toMatchObject({ status: 409 })
  })
})

describe('crear conversación desde aquí en Antigravity', () => {
  const agy = (extra: Partial<ForkRequest> = {}) => req({ account: 'antigravity', ...extra })
  const conSemillas = (over: Partial<ForkDeps> = {}) => { const semillas = new SemillasAcp(new Database(':memory:')); return deps({ semillas, ...over }) as ReturnType<typeof deps> & { semillas: SemillasAcp } }
  const ningunMotor = (d: ReturnType<typeof deps>) => { for (const f of [d.forkClaude, d.forkCodex, d.forkCodexHasta, d.sembrarClaude, d.sembrarCodex, d.setSession]) expect(f).not.toHaveBeenCalled() }
  it('guarda lo visible en la copia, copia ajustes y no corre ni liga ningún motor; también la copia completa', async () => {
    for (const hastaTurnId of ['T', undefined]) {
      const copyControls = vi.fn(() => true), d = conSemillas({ copyControls })
      expect(await forkConversation(agy({ hastaTurnId, mensajes: [...mensajes, { role: 'user', content: '', adjuntos: 'https://x/i.png' }] }), d)).toEqual({ engine: 'antigravity', nativeId: null, reused: false, controlsCopied: true, contexto: 'semilla' })
      expect(d.semillas.leer(llave(COPIA, 'antigravity'))).toEqual([{ role: 'user', texto: 'hola' }, { role: 'assistant', texto: 'qué tal' }, { role: 'user', texto: '[Adjuntos: https://x/i.png]' }])
      expect(d.semillas.leer(llave(ORIGEN, 'antigravity'))).toBeNull(); expect(copyControls).toHaveBeenCalledTimes(1); ningunMotor(d)
    }
  })
  it('idempotente: mismo pedido, misma copia; otro punto, origen o contenido con ese id se rechaza sin pisarla', async () => {
    const d = conSemillas()
    const dos = await Promise.all([forkConversation(agy(), d), forkConversation(agy(), d)])
    expect(dos.map(r => r.reused)).toEqual([false, true])
    d.mapa.set(llave(COPIA, 'antigravity'), 'sesion-ya-iniciada')
    expect(await forkConversation(agy(), d)).toMatchObject({ reused: true, engine: 'antigravity' })
    for (const otro of [{ hastaTurnId: 'OTRO' }, { sourceId: P }, { mensajes: [{ role: 'user' as const, content: 'distinto' }] }]) await expect(forkConversation(agy(otro), d)).rejects.toMatchObject({ status: 409 })
    expect(d.semillas.leer(llave(COPIA, 'antigravity'))).toHaveLength(2); ningunMotor(d)
  })
  it('incompleto, vacío, sin mensajes o en curso: rechazo explícito y nada guardado', async () => {
    for (const [r, over, status] of [
      [agy({ mensajes: [{ role: 'user', content: 'x'.repeat(TOPE_SEMILLA + 1) }] }), {}, 409], [agy({ mensajes: [{ role: 'user', content: ' ' }] }), {}, 409],
      [agy({ mensajes: undefined }), {}, 400], [agy({ hastaTurnId: undefined, mensajes: undefined }), {}, 400],
      [agy(), { latestStatus: () => 'running' }, 409], [agy(), { turno: () => turno({ status: 'running' }) }, 409],
    ] as Array<[ForkRequest, Partial<ForkDeps>, number]>) {
      const d = conSemillas(over)
      await expect(forkConversation(r, d)).rejects.toMatchObject({ status })
      expect(d.semillas.leer(llave(COPIA, 'antigravity'))).toBeNull(); expect(d.registro!.leer(llave(COPIA, 'antigravity'))).toBeUndefined(); ningunMotor(d)
    }
  })
})

const u = (n: number, padre: number | null, content: unknown, extra: object = {}) => ({ type: 'user', uuid: uuid(n), parentUuid: padre === null ? null : uuid(padre), sessionId: P, cwd: '/w/app', timestamp: new Date(n * 1000).toISOString(), message: { role: 'user', content }, ...extra })
const a = (n: number, padre: number, content: object[]) => ({ type: 'assistant', uuid: uuid(n), parentUuid: uuid(padre), sessionId: P, cwd: '/w/app', timestamp: new Date(n * 1000).toISOString(), message: { role: 'assistant', content } })
const t = (text: string) => ({ type: 'text', text })
const jsonl = (l: object[]) => l.map(x => JSON.stringify(x)).join('\n') + '\n'
// A (con herramienta), B y C.
const historia = [
  u(1, null, 'A'), a(2, 1, [t('miro'), { type: 'tool_use', id: 'x', name: 'Read', input: {} }]), u(3, 2, [{ type: 'tool_result', tool_use_id: 'x', content: 'dato' }]), a(4, 3, [t('RA')]),
  u(5, 4, 'B'), a(6, 5, [t('RB')]), u(7, 6, 'C'), a(8, 7, [t('RC')]),
]
const de = (n: number, text: string) => ({ nativeTurnId: uuid(n), snapshot: { state: { text }, cursor: 1 }, status: 'completed' as const })

describe('corte en el transcript de Claude', () => {
  it('termina en la respuesta del turno, con sus herramientas y sin lo siguiente', () => {
    expect(corteEnTranscript(jsonl(historia), de(1, 'RA'))).toBe(uuid(4))
    expect(corteEnTranscript(jsonl(historia), de(5, 'RB'))).toBe(uuid(6))
    expect(corteEnTranscript(jsonl(historia), de(7, 'RC'))).toBe(uuid(8))
  })
  it('sin uuid del mensaje usa la respuesta solo si es única', () => {
    expect(corteEnTranscript(jsonl(historia), { ...de(99, 'RB') })).toBe(uuid(6))
    expect(corteEnTranscript(jsonl([...historia, u(9, 8, 'D'), a(10, 9, [t('RB')])]), de(99, 'RB'))).toBeNull()
  })
  it('no corta si la respuesta no coincide o si lo cortado es de otra rama', () => {
    expect(corteEnTranscript(jsonl(historia), de(5, 'otra cosa'))).toBeNull()
    expect(corteEnTranscript(jsonl([u(1, null, 'A'), a(2, 1, [t('RA')]), u(5, 2, 'B'), a(6, 2, [t('RB')])]), de(5, 'RB'))).toBeNull()
    expect(corteEnTranscript(jsonl([u(1, null, 'A')]), de(1, ''))).toBeNull()
  })
  it('un mensaje inyectado a mitad del turno no lo parte; uno ajeno sí', () => {
    const l = jsonl([u(1, null, 'A'), a(2, 1, [t('voy')]), u(3, 2, 'también esto'), a(4, 3, [t('RA')]), u(5, 4, 'B')])
    expect(corteEnTranscript(l, de(1, 'RA'), [uuid(3)])).toBe(uuid(4))
    expect(corteEnTranscript(l, de(1, 'RA'))).toBeNull()
  })
  it('un turno interrumpido conserva lo que alcanzó a escribir', () => {
    const l = jsonl([u(1, null, 'A'), a(2, 1, [t('a medi')]), u(3, 2, [t('[Request interrupted by user]')]), u(4, 3, 'B')])
    expect(corteEnTranscript(l, { ...de(1, 'a medi'), status: 'interrupted' })).toBe(uuid(3))
  })
})

describe('sesiones de Claude en un config dir temporal', () => {
  const dirs: string[] = []
  const temporal = () => { const d = mkdtempSync(join(tmpdir(), 'fork-hasta-')); dirs.push(d); return d }
  afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })

  it('SDK real: la copia termina en el turno elegido y la original queda igual', async () => {
    const dir = temporal(), carpeta = join(dir, 'projects', '-w-app'); mkdirSync(carpeta, { recursive: true })
    const archivo = join(carpeta, `${P}.jsonl`); writeFileSync(archivo, jsonl(historia))
    const corte = puntoDeCorteClaude(turno(de(5, 'RB')), dir)!
    const id = await forkClaudeEnHijo(P, 'x (bifurcada)', dir, undefined, corte)
    const copia = readFileSync(join(carpeta, `${id}.jsonl`), 'utf8')
    for (const si of ['"dato"', '"RA"', '"RB"']) expect(copia).toContain(si)
    expect(copia).not.toContain('"RC"'); expect(copia).not.toContain('"content":"C"')
    expect(readFileSync(archivo, 'utf8')).toBe(jsonl(historia))
  }, 30_000)

  it('la semilla es una sesión nueva y encadenada, con la nota y los mensajes tal cual, que el SDK puede volver a bifurcar', async () => {
    const dir = temporal(), cwd = temporal()
    const id = await sembrarClaude([...mensajes, { role: 'assistant', content: '  ' }, { role: 'user', content: 'mira', adjuntos: 'https://x/a.png' }], { configDir: dir, cwd, title: 'T' })
    const lineas = readFileSync(transcriptPath(id, realpathSync(cwd), dir)!, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => l.uuid)
    expect(lineas.map(l => typeof l.message.content === 'string' ? l.message.content : l.message.content[0].text)).toEqual([NOTA_SEMILLA, 'hola', 'qué tal', 'mira\n\n[Adjuntos: https://x/a.png]'])
    expect(lineas.map(l => l.parentUuid)).toEqual([null, ...lineas.slice(0, -1).map(l => l.uuid)])
    expect(await forkClaudeEnHijo(id, 'otra', dir)).not.toBe(id)
  }, 30_000)
})

describe('Codex hasta un turno', () => {
  const idle = { thread: { id: 'padre', status: { type: 'idle' } } }
  it('pide lastTurnId y confirma que la rama termina ahí', async () => {
    const request = vi.fn().mockResolvedValueOnce(idle).mockResolvedValueOnce({ thread: { id: 'hijo' } }).mockResolvedValueOnce({ data: [{ id: 'nt' }] })
    expect(await forkNativeHasta({ request }, 'padre', 'nt', { model: 'm' })).toBe('hijo')
    expect(request.mock.calls[1]).toEqual(['thread/fork', { model: 'm', threadId: 'padre', lastTurnId: 'nt', deferGoalContinuation: true }])
  })
  it('un motor que ignora lastTurnId (copiaría el futuro) o un hilo activo no pasan', async () => {
    const ignora = vi.fn().mockResolvedValueOnce(idle).mockResolvedValueOnce({ thread: { id: 'hijo' } }).mockResolvedValueOnce({ data: [{ id: 'posterior' }] })
    await expect(forkNativeHasta({ request: ignora }, 'padre', 'nt', {})).rejects.toThrow('no termina')
    const activo = vi.fn().mockResolvedValue({ thread: { id: 'padre', status: { type: 'active' } } })
    await expect(forkNativeHasta({ request: activo }, 'padre', 'nt', {})).rejects.toThrow('activo')
    expect(activo).toHaveBeenCalledTimes(1)
  })
  it('la semilla es un hilo nuevo con cada mensaje en su rol', async () => {
    const request = vi.fn().mockResolvedValueOnce({ thread: { id: 'nuevo' } }).mockResolvedValueOnce({})
    expect(await sembrarHilo({ request }, mensajes, { model: 'm' })).toBe('nuevo')
    expect(request.mock.calls[1]).toEqual(['thread/inject_items', { threadId: 'nuevo', items: [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: NOTA_SEMILLA }] },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hola' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'qué tal' }] },
    ] }])
  })
})
