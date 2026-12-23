import { describe, expect, it } from 'vitest'
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { CodexRuntimePool } from '../chat-runtime/codex-pool.js'
import type { ClaudeCapabilities } from '../chat-runtime/claude-capabilities.js'
import { fuenteClaude, modelosClaude } from './claude.js'
import { fuenteChatGpt } from './codex.js'
import { aliasDeCorreos, fuentesDelSelector, leerProveedores } from './registro.js'
import { crearFuenteAntigravity } from './antigravity.js'
import type { FuenteProveedor } from './tipos.js'

/** App Server falso: `account/read` y `model/list` paginado, como el real (codex 0.177). */
function poolFalso(opciones: { plan?: string; email?: string; modelos: Array<Record<string, unknown>>; paginas?: number }) {
  return new CodexRuntimePool({ cwd: '/p', bin: '/codex', accounts: { codex: { home: '/h/codex' } }, factory: () => ({
    closed: false,
    onNotification() { return () => {} }, onServerRequest() { return () => {} }, respond() { return false }, reject() { return false },
    onDisconnect() { return () => {} }, close() {},
    async request<T>(method: string, params: any = {}): Promise<T> {
      if (method === 'account/read') return { account: { type: 'chatgpt', email: opciones.email ?? 'persona.yt@example.com', planType: opciones.plan ?? 'plus' } } as T
      if (method === 'model/list') {
        // Dos páginas: la lista completa se arma siguiendo el cursor.
        const mitad = Math.ceil(opciones.modelos.length / 2)
        return (params.cursor ? { data: opciones.modelos.slice(mitad), nextCursor: null } : { data: opciones.modelos.slice(0, mitad), nextCursor: 'p2' }) as T
      }
      throw new Error(`método inesperado ${method}`)
    },
  }) })
}

const gpt = (model: string, efforts: string[], extra: Record<string, unknown> = {}) => ({ model, displayName: model.toUpperCase(), description: `desc ${model}`, defaultReasoningEffort: efforts[0], supportedReasoningEfforts: efforts.map(reasoningEffort => ({ reasoningEffort })), serviceTiers: [], inputModalities: ['text'], ...extra })

const fuenteFija = (id: string, over: Partial<FuenteProveedor> = {}): FuenteProveedor => ({
  id, harness: 'x', etiqueta: id, cuenta: id, facturacion: 'suscripcion',
  estado: async () => ({ conectado: true, plan: 'Plus', detalle: `${id}@example.com` }),
  modelos: async () => [{ id: `${id}-m`, nombre: 'M', esfuerzos: ['low'], esfuerzoDefault: 'low' }],
  ...over,
})

describe('GET /proveedores: una fuente caída no tumba a las demás', () => {
  it('la que lanza sale desconectada con su motivo; las otras, con sus modelos', async () => {
    const r = await leerProveedores([
      fuenteFija('a'),
      fuenteFija('rota', { estado: async () => { throw new Error('App Server caído') } }),
      fuenteFija('b'),
    ])
    expect(r.proveedores.map(p => [p.id, p.estado.conectado])).toEqual([['a', true], ['rota', false], ['b', true]])
    expect(r.proveedores[1].estado.detalle).toContain('App Server caído')
    expect(r.proveedores[1].modelos).toEqual([])
    expect(r.proveedores[0].modelos[0]).toMatchObject({ id: 'a-m', espacio: 'a' })
  })

  it('la que se cuelga se corta en su tope y las demás responden', async () => {
    const t0 = Date.now()
    const r = await leerProveedores([fuenteFija('a'), fuenteFija('lenta', { modelos: () => new Promise(() => {}) })], { topeMs: 60 })
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(r.proveedores[0].estado.conectado).toBe(true)
    expect(r.proveedores[1]).toMatchObject({ estado: { conectado: false }, modelos: [] })
    expect(r.proveedores[1].estado.detalle).toMatch(/no respondió/)
  })

  it('el registro completo sigue respondiendo con Claude caído', async () => {
    const fuentes = fuentesDelSelector({
      cliente: false,
      claude: { read: async () => { throw new Error('Claude no respondió') } },
      codex: poolFalso({ modelos: [gpt('gpt-6.3-astra', ['low', 'high'])] }),
      porUso: { openrouter: async () => ({ consultadoEn: '2026-12-11T00:00:00Z', modelos: null, error: 'sin red' }), habilitados: () => [], motorApi: true, llave: true, abliterated: { modelo: 'x', motivo: 'Sin llave' } },
      antigravity: crearFuenteAntigravity({ resolver: () => null }),
    })
    const { proveedores } = await leerProveedores(fuentes)
    const por = Object.fromEntries(proveedores.map(p => [p.id, p]))
    expect(por['claude-default'].estado.conectado).toBe(false)
    expect(por['chatgpt-codex'].estado).toMatchObject({ conectado: true, plan: 'Plus' })
    expect(por['chatgpt-codex'].modelos.map(m => m.id)).toEqual(['gpt-6.3-astra'])
    expect(por.openrouter.estado.conectado).toBe(false)
    expect(por['sin-filtro'].estado).toMatchObject({ conectado: false, detalle: 'Sin llave' })

    // Antigravity sin instalar: desconectado con su acción, sin tumbar a nadie.
    expect(por.antigravity).toMatchObject({ cuenta: 'antigravity', estado: { conectado: false, accion: { etiqueta: 'Instalar Antigravity' } }, modelos: [] })
  })
})

describe('edición cliente', () => {
  const nada = async (): Promise<never> => { throw new Error('sin leer') }
  const ids = (contenible: boolean, cliente = true) => fuentesDelSelector({
    cliente, contenible: () => contenible, claude: { read: nada }, codex: { cuenta: nada, models: nada },
    porUso: { openrouter: async () => ({ consultadoEn: '', modelos: null, error: null }), habilitados: () => [], motorApi: false, llave: false, abliterated: { modelo: 'x', motivo: null } },
  }).map(f => f.id)
  it('una cuenta por proveedor: sin apodo sacado del correo', async () => {
    const antes = process.env.ARBRAIN_EDICION
    process.env.ARBRAIN_EDICION = 'cliente'
    try {
      const { proveedores } = await leerProveedores([fuenteFija('c', { harness: 'codex', estado: async () => ({ conectado: true, detalle: 'ana.perez@x.com' }) })])
      expect(proveedores[0].alias).toBeNull()
    } finally { if (antes === undefined) delete process.env.ARBRAIN_EDICION; else process.env.ARBRAIN_EDICION = antes }
  })
  it('Claude, ChatGPT y, solo donde el sistema lo contiene, Antigravity; nunca las cuentas alternas ni un OpenRouter que no puede conectar', () => {
    expect(ids(true)).toEqual(['claude-default', 'chatgpt-codex', 'antigravity', 'sin-filtro'])
    expect(ids(false)).toEqual(['claude-default', 'chatgpt-codex', 'sin-filtro'])
    expect(ids(false, false)).toEqual(['claude-default', 'claude-bro', 'chatgpt-codex', 'chatgpt-yt', 'antigravity', 'openrouter', 'sin-filtro'])
  })
})

describe('Codex lista lo que diga model/list', () => {
  it('modelos, esfuerzos, velocidad y plan salen del App Server, sin catálogo a mano', async () => {
    const pool = poolFalso({ plan: 'plus', modelos: [
      gpt('gpt-6.3-astra', ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'], { serviceTiers: [{ id: 'priority', name: 'Fast' }] }),
      gpt('gpt-6.2-sol', ['low', 'medium', 'high']),
      gpt('modelo-que-nadie-escribio', ['high']),
    ] })
    const { proveedores: [p] } = await leerProveedores([fuenteChatGpt({ id: 'chatgpt-codex', cuenta: 'codex', lector: pool })])
    expect(p.estado).toMatchObject({ conectado: true, plan: 'Plus' })
    expect(p.modelos.map(m => m.id)).toEqual(['gpt-6.3-astra', 'gpt-6.2-sol', 'modelo-que-nadie-escribio'])
    expect(p.modelos[0]).toMatchObject({ nombre: 'GPT-6.3-ASTRA', esfuerzos: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'], esfuerzoDefault: 'medium', espacio: 'codex' })
    expect(p.modelos[0].velocidades?.map(v => v.id)).toEqual(['standard', 'fast'])
    expect(p.modelos[1].velocidades).toBeUndefined()
    // Sin «medium» anunciado, el más cercano: nunca un nivel que el modelo no tiene.
    expect(p.modelos[2].esfuerzoDefault).toBe('high')
  })

  it('un login que no es de ChatGPT sale desconectado con el motivo del pool', async () => {
    const pool = new CodexRuntimePool({ cwd: '/p', bin: '/c', accounts: { codex: { home: '/h' } }, factory: () => ({
      closed: false, onNotification() { return () => {} }, onServerRequest() { return () => {} }, respond() { return false }, reject() { return false }, onDisconnect() { return () => {} }, close() {},
      async request<T>(): Promise<T> { return { account: { type: 'apiKey' } } as T },
    }) })
    const { proveedores: [p] } = await leerProveedores([fuenteChatGpt({ id: 'chatgpt-codex', cuenta: 'codex', lector: pool })])
    expect(p.estado.conectado).toBe(false)
    expect(p.estado.detalle).toMatch(/ChatGPT/)
  })
})

describe('Claude desde su catálogo vivo', () => {
  const fila = (value: string, resolvedModel: string | undefined, displayName: string, description: string, extra: Partial<ModelInfo> = {}) =>
    ({ value, resolvedModel, displayName, description, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'], ...extra }) as ModelInfo

  it('ofrece Opus 5.6 con su id fijo en ambas cuentas cuando el SDK lo anuncia', async () => {
    const lector = { read: async (account: string): Promise<ClaudeCapabilities> => ({
      account, observedAt: 'x', commandNames: [], agentNames: [],
      models: [fila('opus', 'claude-opus-5-6', 'Opus', 'Opus 5.6 · For complex work')],
    }) }
    const { proveedores } = await leerProveedores(['default', 'bro'].map(cuenta =>
      fuenteClaude({ id: 'claude-' + cuenta, cuenta, lector })))
    for (const p of proveedores) {
      expect(p.modelos).toMatchObject([{ nombre: 'Opus 5.6', id: 'claude-opus-5-6', espacio: p.cuenta,
        esfuerzos: ['low', 'medium', 'high', 'xhigh', 'max'] }])
    }
  })

  it('sin alias sueltos ni «default»; nombre y niveles del SDK; plan y correo de accountInfo', async () => {
    const catalogo: ClaudeCapabilities = { account: 'default', observedAt: 'x', commandNames: [], agentNames: [], identidad: { email: 'persona.g00@example.com', plan: 'max' }, models: [
      fila('opus', 'claude-opus-5-5', 'Opus', 'Opus 5.5 · Best for everyday', { supportsFastMode: true }),
      fila('claude-opus-5-5', 'claude-opus-5-5', 'Opus', 'Opus 5.5 · duplicado'),
      fila('claude-fable-5-2', 'claude-fable-5-2', 'Fable 5.2', 'Custom model (claude-fable-5-2)'),
      fila('default', undefined, 'Default', 'Default'),
    ] }
    expect(modelosClaude(catalogo.models).map(m => [m.id, m.nombre])).toEqual([['claude-opus-5-5', 'Opus 5.5'], ['claude-fable-5-2', 'Fable 5.2']])
    const { proveedores: [p] } = await leerProveedores([fuenteClaude({ id: 'claude-default', cuenta: 'default', lector: { read: async () => catalogo } })])
    expect(p.estado).toMatchObject({ conectado: true, plan: 'Max', detalle: 'persona.g00@example.com' })
    expect(p.modelos[0].velocidades?.map(v => v.id)).toEqual(['standard', 'fast'])
    expect(p.modelos[0].esfuerzoDefault).toBe('medium')
  })
})

describe('plan y alias de cuenta', () => {
  it('el plan es el texto del CLI sin repetir la marca', async () => {
    const { nombrePlan } = await import('./claude.js')
    expect([nombrePlan('Claude Ultra'), nombrePlan('max'), nombrePlan('plus'), nombrePlan(null)]).toEqual(['Ultra', 'Max', 'Plus', null])
  })
  it('lo que distingue a cada correo tras el prefijo común', () => {
    const a = aliasDeCorreos(['persona.g00@x.com', 'persona.yt@x.com'])
    expect(a.get('persona.g00@x.com')).toBe('g00')
    expect(a.get('persona.yt@x.com')).toBe('yt')
  })
  it('dos carpetas con la misma cuenta se marcan como gemelas', async () => {
    const igual = { estado: async () => ({ conectado: true, plan: 'Plus', detalle: 'p.yt@x.com' }) }
    const { proveedores } = await leerProveedores([fuenteFija('c1', { harness: 'codex', ...igual }), fuenteFija('c2', { harness: 'codex', ...igual }), fuenteFija('k', { harness: 'claude', estado: async () => ({ conectado: true, detalle: 'p.g00@x.com' }) })])
    expect(proveedores.map(p => [p.id, p.alias, p.mismaCuentaQue])).toEqual([['c1', 'yt', 'c2'], ['c2', 'yt', 'c1'], ['k', 'g00', null]])
  })
})
