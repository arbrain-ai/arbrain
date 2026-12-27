import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import type { SpeechState } from '../../src/features/chat/lib/chat-speech'

// 21 dic 2026: con la barra fija bajo la cabecera, el aviso «No pude mantener la pantalla encendida» salía mientras el
// teléfono todavía contestaba y se iba al conceder el candado: la barra medía 87 px y luego 50 en cada arranque, al
// reanudar y al volver a la app. Solo se avisa cuando el equipo de verdad se niega.
const dom = new Window({ url: 'https://chat.invalid/chat' })
for (const k of ['window', 'document', 'localStorage', 'navigator', 'HTMLElement', 'Element']) {
  Object.defineProperty(globalThis, k, { configurable: true, value: Reflect.get(dom, k) })
}
type Candado = EventTarget & { release(): Promise<void> }
let contestar: { si(c: Candado): void; no(e: Error): void } | null = null
const pantalla = { request: () => new Promise<Candado>((si, no) => { contestar = { si, no } }) }
Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: pantalla })
const { chatSpeech } = require('../../src/features/chat/lib/chat-speech') as typeof import('../../src/features/chat/lib/chat-speech')
const motor = chatSpeech as unknown as { curId: string | null; paused: boolean; retenPantalla(): Promise<void>; soltarPantalla(): void; emit(): void; getState(): SpeechState }
after(() => { motor.curId = null; motor.soltarPantalla(); return dom.close() })

const candado = (): Candado => { const c = new EventTarget() as Candado; c.release = async () => { c.dispatchEvent(new Event('release')) }; return c }
/** Lo que la barra ve entre que se pide el candado y se contesta: `play()` emite sin esperar. */
async function pedir(como: Candado | Error) {
  const vistos: boolean[] = [], quitar = chatSpeech.subscribe(() => vistos.push(motor.getState().despierto))
  const fin = motor.retenPantalla()
  motor.emit()
  if (como instanceof Error) contestar!.no(como); else contestar!.si(como)
  await fin
  quitar()
  return vistos
}
const oculta = (v: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => v })

test('mientras el teléfono contesta no se avisa; concedido, tampoco', async () => {
  motor.curId = 'm1'
  assert.deepEqual(await pedir(candado()), [true, true])
  motor.soltarPantalla()
})

test('soltarlo en pausa o por irse a segundo plano no avisa: al volver se pide otra vez', async () => {
  const uno = candado(); await pedir(uno)
  oculta(true); await uno.release(); oculta(false)
  assert.equal(motor.getState().despierto, true)
  const dos = candado()
  assert.deepEqual(await pedir(dos), [true, true], 'al volver, sin parpadeo')
  motor.paused = true; await dos.release(); motor.paused = false
  assert.deepEqual(await pedir(candado()), [true, true], 'al reanudar, tampoco')
  motor.soltarPantalla()
})

test('si se niega, o el sistema lo suelta leyendo a la vista, sí se avisa', async () => {
  assert.deepEqual(await pedir(new Error('NotAllowedError')), [true, false])
  const c = candado(); await pedir(c)
  assert.equal(motor.getState().despierto, true, 'concedido después, el aviso se va')
  await c.release()
  assert.equal(motor.getState().despierto, false)
})

test('un candado viejo que avisa tarde no tira el nuevo', async () => {
  const viejo = candado(); viejo.release = async () => {}
  await pedir(viejo)
  motor.soltarPantalla()
  await pedir(candado())
  viejo.dispatchEvent(new Event('release'))
  assert.equal(motor.getState().despierto, true)
  motor.soltarPantalla()
})

test('sin la API se avisa desde el primer cuadro', async () => {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined })
  await motor.retenPantalla(); motor.emit()
  assert.equal(motor.getState().despierto, false)
})
