import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { compactoTerminado, esCompacto, lecturaCompacto } from '../../src/features/chat/lib/compacto'
import { contextoDeConversacion } from '../../src/features/chat/lib/contexto-conversacion'
import { snapshotMessage } from '../../src/features/chat/lib/durable-recovery'

const limite = { nativeSessionId: 'h', tokensBefore: 50000 }
const msg = { role: 'assistant' as const, compact: limite, nativeSessionId: 'h' }

test('el comando no prueba nada y una frontera en vivo no garantiza el cierre', () => {
  assert.ok(esCompacto('/compactar tema'))
  assert.ok(esCompacto('/compact'))
  assert.ok(!esCompacto('/compacto'))
  assert.equal(compactoTerminado({ role: 'assistant', terminalStatus: 'completed' }), undefined)
  for (const extra of [{ streaming: true }, { streaming: false }, { status: 'compacting' }, { error: true },
    { diagnostic: 'interrumpido' }, { nativeSessionId: 'otro' }, ...['failed', 'uncertain', 'interrupted', 'running'].map(terminalStatus => ({ terminalStatus }))])
    assert.equal(compactoTerminado({ ...msg, ...extra }), undefined)
  assert.equal(compactoTerminado({ ...msg, streaming: false, terminalStatus: 'completed' }), limite)
  assert.deepEqual(compactoTerminado({ role: 'assistant', compact: { tokensBefore: 900 } }), { tokensBefore: 900 })
})

test('evento en curso, resultado nativo estimado y primera medición', () => {
  const anterior = { role: 'assistant', usage: { contextUsed: 50000, contextTotal: 60000 } }
  const vivo = { role: 'assistant', status: 'compacting', streaming: true }
  assert.equal(contextoDeConversacion([anterior, vivo])?.pct, null)
  const r = snapshotMessage({ status: 'completed', compactacion: { threadId: 'h', evidencia: { itemCompletado: true },
    antes: { usados: 50000 }, despues: { usados: 9000, ventana: 60000, fuente: 'estimacion-motor' } } })
  const final = { ...msg, ...r }
  assert.equal(compactoTerminado(final)?.estimated, true)
  assert.equal(contextoDeConversacion([anterior, final])?.estado, 'estimado')
  assert.equal(contextoDeConversacion([anterior, final, { ...anterior, usage: { contextUsed: 9600, contextTotal: 60000 } }])?.estado, 'medido')
})

test('presentación de la plantilla de Codex sin promesas de conservación ni pérdida de avisos', () => {
  const texto = 'El motor confirmó que terminó de compactar. Antes había 50,000 tokens de 60,000; el motor estima 9,000 ahora, pero su estimación no es medición. La caída real se mide con tu próximo mensaje. La conversación original se conserva en el motor. Aviso especial.'
  assert.equal(lecturaCompacto(texto), texto)
  assert.equal(lecturaCompacto(texto, limite), 'El próximo mensaje dará una lectura del uso real. Aviso especial.')
  assert.equal(lecturaCompacto('Texto libre', limite), 'Texto libre')
})

test('si falla después de la frontera, no ofrece la estimación como resultado', () => {
  const compact = { ...limite, estimated: true, tokensAfter: 9000, contextTotal: 60000 }
  for (const terminalStatus of ['uncertain', 'failed', 'interrupted']) {
    const fallido = { ...msg, compact, terminalStatus }
    assert.equal(contextoDeConversacion([fallido])?.estado, 'pendiente')
    assert.equal(contextoDeConversacion([fallido, { ...msg, usage: { contextUsed: 13000, contextTotal: 60000 } }])?.estado, 'medido')
  }
})
