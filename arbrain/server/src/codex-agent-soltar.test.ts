import { describe, expect, it } from 'vitest'
import { mensajeErrorCodex, soltarHilo } from './codex-agent.js'

describe('soltar el hilo de Codex (15 dic 2026: «already has an active writer» tras un deploy)', () => {
  it('pide thread/unsubscribe con el id del hilo y no revienta si la conexión ya cayó', async () => {
    const pedidos: Array<[string, unknown]> = []
    soltarHilo({ request: async (m, p) => { pedidos.push([m, p]); return {} } }, 'hilo-1')
    soltarHilo({ request: async () => { throw new Error('cerrada') } }, 'hilo-2')
    await new Promise(r => setTimeout(r, 0))
    expect(pedidos).toEqual([['thread/unsubscribe', { threadId: 'hilo-1' }]])
  })
  it('traduce el choque de writers y deja pasar lo demás', () => {
    expect(mensajeErrorCodex(new Error('thread 01a2 already has an active writer'))).toMatch(/Reintenta/)
    expect(mensajeErrorCodex(new Error('otra cosa'))).toBe('otra cosa')
  })
})
