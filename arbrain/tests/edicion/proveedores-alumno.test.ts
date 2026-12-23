/**
 * Regresión de la 0.2.32 y la 0.2.33: el selector del alumno mostraba ChatGPT, pero elegirlo pasaba por `toChatAccount`,
 * que lo volvía `default`: se abría otra conversación de Claude sin decir nada. La edición se lee al cargar los módulos,
 * por eso este archivo la fija antes de importarlos (cada archivo de prueba corre en su propio proceso).
 */
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.ARBRAIN_EDICION = 'cliente'

test('elegir ChatGPT o Antigravity conserva su espacio y se recuerda; las cuentas alternas caen a la principal', async () => {
  const { NON_DEFAULT_ACCOUNTS, toChatAccount } = await import('../../src/features/chat/stores/account-store')
  const { cuentaPreferida } = await import('../../src/features/modelo/preferencia-store')
  assert.ok(NON_DEFAULT_ACCOUNTS.includes('codex') && NON_DEFAULT_ACCOUNTS.includes('antigravity'))
  assert.deepEqual(['codex', 'antigravity', 'bro', 'yt'].map(toChatAccount), ['codex', 'antigravity', 'default', 'default'])
  assert.deepEqual(['codex', 'antigravity', 'bro'].map(motor => cuentaPreferida({ motor, modelo: null, esfuerzo: null })), ['codex', 'antigravity', null])
})

test('el riel dice el proveedor a secas: ni espacio interno ni apodo del correo', async () => {
  const { marcaDeCuenta, nombreProveedor } = await import('../../src/features/chat/lib/proveedores')
  const p = { etiqueta: 'ChatGPT', cuenta: 'codex', alias: null, facturacion: 'suscripcion' as const }
  assert.equal(marcaDeCuenta(p), null)
  assert.equal(nombreProveedor(p), 'ChatGPT')
})

test('la barra lateral filtra y nombra las conversaciones de cada proveedor sin apodos del dueño', async () => {
  const { cuentaDe, cuentaReciente, filtroCuentas } = await import('../../src/features/chat/lib/recientes-cuentas')
  assert.deepEqual((['default', 'codex', 'antigravity'] as const).map(i => cuentaReciente(i).etiqueta), ['Claude', 'ChatGPT', 'Antigravity'])
  assert.equal(cuentaDe({ account: 'codex' }), 'codex')
  assert.deepEqual(filtroCuentas('default,codex,antigravity,bro'), { or: 'account.is.null,account.in.(codex,antigravity)' })
})
