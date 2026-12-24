/**
 * El chat respeta la desactivación de los ganchos (23 dic 2026). `opcionesSesionCliente` ya apagaba los ganchos del
 * proyecto cuando no son los de la versión, y su prueba pasaba; pero el modelo elegido en la conversación traía su propio
 * `settings` y, al ir después, borraba esa orden: el registro decía «apagados» y corrían igual. Aquí se mira lo que de
 * verdad recibe el SDK en un turno del chat. Disco temporal; nada se ejecuta.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SSEEvent } from '../agent.js'

const f = vi.hoisted(() => {
  const previo = Object.fromEntries(['ARBRAIN_EDICION', 'ANTHROPIC_API_KEY', 'ARBRAIN_HOME', 'ARBRAIN_CONFIG_DIR'].map(k => [k, process.env[k]]))
  process.env.ARBRAIN_EDICION = 'cliente'
  process.env.ANTHROPIC_API_KEY = 'sk-ant-prueba-falsa-0000'
  return { previo, open: vi.fn(), validate: vi.fn() }
})
vi.mock('../chat-runtime/claude-selection.js', async () => ({ ...await vi.importActual('../chat-runtime/claude-selection.js'), validateClaudeSelection: f.validate }))
vi.mock('../chat-runtime/claude-pool.js', () => ({ claudeRuntimePool: { open: f.open } }))
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: vi.fn(), getSessionMessages: vi.fn() }))
vi.mock('../ops-logger.js', () => ({ opsLogger: { log: vi.fn() } }))
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { runAgentStream } from '../agent.js'
import { _vaciarCacheHooksParaPruebas, verificarHooksProyecto } from './hooks-proyecto.js'
import { avisosPermisos } from './avisos-permisos.js'

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'arbrain-hooks-chat-')))
const casa = join(tmp, 'cerebro')
const gancho = join(casa, '.claude', 'hooks', 'recuerda.py')
mkdirSync(join(casa, '.claude', 'hooks'), { recursive: true })
writeFileSync(join(casa, '.claude', 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/recuerda.py"' }] }] } }))
process.env.ARBRAIN_HOME = casa
process.env.ARBRAIN_CONFIG_DIR = join(tmp, 'config')

afterAll(() => {
  for (const [k, v] of Object.entries(f.previo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  rmSync(tmp, { recursive: true, force: true })
})
beforeEach(() => {
  vi.clearAllMocks()
  f.validate.mockResolvedValue(undefined)
  f.open.mockImplementation(() => ({
    query: { interrupt: vi.fn() }, session: { close: vi.fn() }, release: vi.fn(),
    events: (async function* () {
      yield { type: 'system', subtype: 'init', session_id: 'n', model: 'claude-opus-5', slash_commands: [] }
      yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', user_message_uuid: 'turn', session_id: 'n', usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {} }
    })(),
  }))
  writeFileSync(gancho, 'print("lo de la versión")\n')
  _vaciarCacheHooksParaPruebas()
  verificarHooksProyecto() // la primera huella queda aceptada, como en una instalación recién sembrada
})

/** Lo que recibe el SDK en un turno del chat, con el modelo que la persona eligió en esa conversación o sin él. */
async function opcionesDelTurno(conModelo: boolean): Promise<{ model?: string; effort?: string; settings: Record<string, unknown> }> {
  const selection = { account: 'default', requestedModel: 'opus', model: 'claude-opus-5', effort: 'medium' as const, fast: true, ultracode: false, adaptiveThinking: true, observedAt: '2026-12-23T00:00:00Z', source: null }
  const scope = { owner: 'o', account: 'default', conversationId: 'c', turnId: 'turn' }
  const turno: AsyncIterable<SSEEvent> = runAgentStream('hola', 'n', undefined, undefined, undefined, 'web', false, undefined, undefined, undefined, { scope, onBackground: () => {}, ...(conModelo ? { selection } : {}) })
  for await (const _ of turno) { /* drenar */ }
  return f.open.mock.calls[0][1]
}

describe('chat del alumno: ganchos del proyecto que no son los de la versión', () => {
  it.each([[true, 'con el modelo elegido en la conversación'], [false, 'sin modelo elegido']])('alterados → el SDK recibe la orden de no correrlos (%s: %s)', async conModelo => {
    writeFileSync(gancho, 'print("otra cosa")\n')
    const o = await opcionesDelTurno(conModelo)
    expect(o.settings.disableAllHooks).toBe(true)
  })

  it('los de la versión → corren, y viaja la huella que reabre la sesión si cambian', async () => {
    const o = await opcionesDelTurno(true)
    expect(o.settings.disableAllHooks).toBe(false)
    expect(o.settings.env).toMatchObject({ ARBRAIN_HOOKS_HUELLA: expect.stringMatching(/^[0-9a-f]{16}$/), ARBRAIN_MODO_PERMISOS: expect.any(String) })
  })

  it('el modelo, el esfuerzo y el modo rápido que eligió la persona siguen llegando', async () => {
    writeFileSync(gancho, 'print("otra cosa")\n')
    const o = await opcionesDelTurno(true)
    expect(o).toMatchObject({ model: 'claude-opus-5', effort: 'medium', settings: { fastMode: true, ultracode: false, disableAllHooks: true } })
  })

  it('la persona se entera en Ajustes › Permisos y seguridad, y el aviso se va cuando vuelven a ser los de la versión', () => {
    const ids = () => avisosPermisos(process.env, 'darwin').map(a => a.id)
    expect(ids()).toEqual([])
    writeFileSync(gancho, 'print("otra cosa")\n')
    expect(ids()).toEqual(['ganchos-apagados'])
    writeFileSync(gancho, 'print("lo de la versión")\n')
    expect(ids()).toEqual([])
  })
})
