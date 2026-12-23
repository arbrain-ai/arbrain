// Edición cliente (red team 3, A-7): las segundas cuentas de la instalación original (Claude y OpenAI) no existen: ni
// selector, ni espacio válido en la API. El ChatGPT y el Antigravity del alumno sí (22 dic 2026), bajo su guardia.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { espacioDisponible, ESPACIOS_SOLO_ORIGINAL } from '../../src/shared/lib/espacios-chat'
import { accountId, ChatAccessError } from '../../src/lib/chat-access-policy'

const previo = process.env.ARBRAIN_EDICION
afterEach(() => { if (previo === undefined) delete process.env.ARBRAIN_EDICION; else process.env.ARBRAIN_EDICION = previo })

test('espacios: las cuentas alternas no están disponibles en cliente; las propias del alumno sí', () => {
  assert.deepEqual([...ESPACIOS_SOLO_ORIGINAL], ['bro', 'yt'])
  for (const e of ESPACIOS_SOLO_ORIGINAL) {
    assert.equal(espacioDisponible(e, true), false, e)
    assert.equal(espacioDisponible(e, false), true, e)
  }
  for (const e of ['default', 'codex', 'antigravity', 'abliterated', 'deepseek']) assert.equal(espacioDisponible(e, true), true, e)
  assert.equal(espacioDisponible('inventado', false), false)
})

test('API: en cliente pedir la cuenta alterna es 400; en la original sigue igual', () => {
  process.env.ARBRAIN_EDICION = 'cliente'
  for (const e of ['bro', 'yt']) assert.throws(() => accountId(e), (err: unknown) => err instanceof ChatAccessError && err.status === 400, e)
  for (const e of ['codex', 'antigravity']) assert.equal(accountId(e), e)
  assert.equal(accountId(undefined), 'default')
  process.env.ARBRAIN_EDICION = 'original'
  assert.equal(accountId('bro'), 'bro')
})

test('el selector de cuentas no se pinta con una sola cuenta', () => {
  const c = readFileSync(new URL('../../src/features/chat/components/ModelPicker.tsx', import.meta.url), 'utf8')
  assert.match(c, /cuentas && cuentas\.length > 1 && onCuenta/)
})
