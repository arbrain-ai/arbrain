import { describe, expect, it } from 'vitest'
import { modeloAntigravity, nivelesAntigravity, resolveAntigravitySelection } from './antigravity-seleccion.js'
import { captureChatIntent, resolveChatIntent } from './chat-intent.js'

const vivos = async () => [{ id: 'gemini-4-hydrogen', nombre: 'Gemini 4 Hydrogen', esfuerzos: ['low', 'medium', 'high', 'xhigh'], esfuerzoDefault: 'high', ventana: null }]
const sin: { model: string | null; effort: string | null; fast: boolean; ultracode: boolean } = { model: null, effort: null, fast: false, ultracode: false }

describe('selección de Antigravity', () => {
  it('sin pedido: el modelo de la cuenta en su nivel por defecto', async () => {
    expect(await resolveAntigravitySelection(sin, undefined, vivos)).toMatchObject({ account: 'antigravity', model: 'gemini-4-hydrogen', effort: 'high', fast: false, ultracode: false })
  })
  it('acepta la variante con nivel, recorta max a xhigh y rechaza lo que no existe', async () => {
    expect((await modeloAntigravity('gemini-4-hydrogen-low', vivos)).id).toBe('gemini-4-hydrogen')
    expect((await resolveAntigravitySelection({ ...sin, model: 'gemini-4-hydrogen-low' }, undefined, vivos)).effort).toBe('low')
    expect((await resolveAntigravitySelection(sin, 'max', vivos)).effort).toBe('xhigh')
    await expect(resolveAntigravitySelection({ ...sin, model: 'claude-opus-5-5' }, undefined, vivos)).rejects.toThrow(/no ofrece claude-opus-5-5/)
    await expect(resolveAntigravitySelection(sin, 'ultra', vivos)).rejects.toThrow(/Esfuerzo no disponible/)
    await expect(resolveAntigravitySelection({ ...sin, fast: true }, undefined, vivos)).rejects.toThrow(/modo rápido/)
    expect(await nivelesAntigravity(null, vivos)).toEqual(['low', 'medium', 'high', 'xhigh'])
  })
  it('el intent capturado se vuelve a confirmar igual al aceptar el turno (idempotente)', async () => {
    const scope = { owner: 'o', account: 'antigravity', conversationId: 'c' }
    const resolver = (ov: typeof sin) => resolveAntigravitySelection(ov, undefined, vivos)
    const intent = await captureChatIntent(scope, () => ({ ...sin, effort: 'low' }), resolver)
    expect(intent).toMatchObject({ model: 'gemini-4-hydrogen', effort: 'low', fast: false, ultracode: false })
    expect(await resolveChatIntent(intent, undefined, resolver)).toMatchObject({ model: 'gemini-4-hydrogen', effort: 'low' })
  })
  it('sin modelos (CLI caído): error claro', async () => {
    await expect(modeloAntigravity(null, async () => [])).rejects.toThrow(/agy login/)
  })
})
