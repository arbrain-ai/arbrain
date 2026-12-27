import test from 'node:test'
import assert from 'node:assert/strict'
import { enviarEnSuConversacion, fuenteDelDispositivo, salidaDelEnvio, type DepsEnSuConversacion } from '../../src/features/chat/lib/envio-tras-moverse.ts'
import { offlineEnvelope, type ChatIntent, type OfflineChatEnvelope } from '../../src/features/chat/lib/offline-envelope.ts'

/**
 * Regresión del 15 dic 2026. Daniel: «envío el mensaje me paso a otra conversación vuelvo y a veces no se envía vuelve a
 * aparecer en la input bar». En la base, sus mensajes de esa conversación llevan captura: con fotos el envío espera a
 * subirlas y, si en ese lapso él abría otra conversación, se cancelaba y el texto regresaba a la caja.
 */

const base = { seMovio: false, editando: false, desdeCola: false, esComando: false }

test('enviar con fotos y cambiarse de conversación durante la subida: el mensaje sale en su conversación, no vuelve a la caja', () => {
  assert.equal(salidaDelEnvio({ ...base, seMovio: true }), 'enviar-en-su-conversacion')
})

test('sin moverse, el envío sigue por el camino de siempre', () => {
  assert.equal(salidaDelEnvio(base), 'enviar-aqui')
})

test('lo que necesita la pantalla (editar un mensaje anterior, un comando) espera en su caja', () => {
  assert.equal(salidaDelEnvio({ ...base, seMovio: true, editando: true }), 'devolver')
  assert.equal(salidaDelEnvio({ ...base, seMovio: true, esComando: true }), 'devolver')
})

// ── El envío en segundo plano ─────────────────────────────────────────────────────────────────────────────

const ORIGEN = 'e4501353-1dee-4011-ad27-144fcd90d105'
const intent = (conversationId: string | null): ChatIntent => ({
  version: 1, owner: 'dueno', account: 'default', conversationId, model: 'claude-opus-5-5', effort: 'medium', fast: false, ultracode: false, observedAt: '2026-12-15T20:43:57.000Z',
})

function falso(opts: { cache?: ChatIntent; remota?: ChatIntent; enLinea?: boolean; revisionCambia?: boolean } = {}) {
  const cola: OfflineChatEnvelope[] = [], confirmados: ChatIntent[] = [], despachos: string[] = [], marcados: string[] = []
  let revision = 0
  const deps: DepsEnSuConversacion = {
    turnId: () => 'turno-1',
    isOnline: () => opts.enLinea ?? true,
    cachedSelection: () => opts.cache,
    selectionRevision: () => revision,
    refreshSelection: async () => { if (opts.revisionCambia) revision++; if (!opts.remota) throw new Error('sin red'); return opts.remota },
    queueChatPrompt: async input => { cola.push(offlineEnvelope(input.localContext.chatEnvelope)); return { id: 'cola-1' } },
    confirmQueuedChatSelection: async (_id, _owner, i) => { confirmados.push(i); return { status: 'pending' } },
    syncChatQueue: async owner => { despachos.push(owner) },
    marcar: id => marcados.push(id),
  }
  return { deps, cola, confirmados, despachos, marcados }
}

const pedido = { owner: 'dueno', chatSessionId: ORIGEN, account: 'default', message: 'mira hermano ahora mismo veo esto', imageUrl: 'https://x/captura.png', source: 'desktop' as const, route: '/chat' }

test('sale en la conversación de ORIGEN con su foto y su modelo, y se despacha sin tocar la pantalla abierta', async () => {
  const f = falso({ cache: intent(ORIGEN) })
  const r = await enviarEnSuConversacion(pedido, f.deps)
  assert.deepEqual(r, { ok: true, turnId: 'turno-1', queueId: 'cola-1', sale: true })
  assert.equal(f.cola.length, 1)
  assert.equal(f.cola[0].chatSessionId, ORIGEN)
  assert.equal(f.cola[0].imageUrl, 'https://x/captura.png')
  assert.equal(f.cola[0].intent?.conversationId, ORIGEN)
  assert.equal(f.cola[0].createConversation, false)
  assert.deepEqual(f.despachos, ['dueno'])
  assert.deepEqual(f.marcados, [ORIGEN])
})

test('sin modelo en caché lo consulta, lo confirma en el borrador guardado y lo despacha', async () => {
  const f = falso({ remota: intent(ORIGEN) })
  const r = await enviarEnSuConversacion({ ...pedido, effort: 'high' }, f.deps)
  assert.equal(r.ok && r.sale, true)
  assert.equal(f.cola[0].intent, undefined)
  assert.equal(f.confirmados[0].effort, 'high')
  assert.deepEqual(f.despachos, ['dueno'])
})

test('si la selección cambió después del toque, no la adopta: queda guardado a la vista en su conversación, nunca perdido', async () => {
  const f = falso({ remota: intent(ORIGEN), revisionCambia: true })
  const r = await enviarEnSuConversacion(pedido, f.deps)
  assert.deepEqual(r, { ok: true, turnId: 'turno-1', queueId: 'cola-1', sale: false })
  assert.equal(f.confirmados.length, 0)
  assert.equal(f.despachos.length, 0)
})

test('sin red queda en la cola con su destino; la revisión de la cola lo manda al volver', async () => {
  const f = falso({ cache: intent(ORIGEN), enLinea: false })
  const r = await enviarEnSuConversacion(pedido, f.deps)
  assert.equal(r.ok, true)
  assert.equal(f.cola[0].chatSessionId, ORIGEN)
  assert.equal(f.despachos.length, 0)
})

test('una conversación nueva viaja con createConversation y la selección del espacio', async () => {
  const f = falso({ cache: intent(null) })
  await enviarEnSuConversacion({ ...pedido, createConversation: true }, f.deps)
  assert.equal(f.cola[0].createConversation, true)
  assert.equal(f.cola[0].intent?.conversationId, ORIGEN)
})

test('si la cola local falla, lo dice y no finge que salió (el panel devuelve el borrador a su caja)', async () => {
  const f = falso({ cache: intent(ORIGEN) })
  f.deps.queueChatPrompt = async () => { throw new Error('IndexedDB lleno') }
  const r = await enviarEnSuConversacion(pedido, f.deps)
  assert.deepEqual(r, { ok: false, motivo: 'IndexedDB lleno' })
  assert.equal(f.despachos.length, 0)
})

test('mismo criterio de dispositivo que el envío normal', () => {
  assert.equal(fuenteDelDispositivo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)'), 'mobile')
  assert.equal(fuenteDelDispositivo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/154'), 'desktop')
})
