// El punto de lectura ante un cambio de CAJA del hilo (21 dic 2026). En el teléfono, abrir el panel pone la fila de
// pestañas encima del chat: el hilo baja 44 px y su relleno superior cede 44 px. Aquí se repite esa geometría con un
// hilo de mentira, motor por motor, y se exige que la ida y la vuelta dejen el párrafo donde estaba aunque el punto
// caduque a media visita. La prueba en navegador es scripts/qa/test-lectura-panel-telefono.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cajaMovida, puntoDeLectura, sigueAlFinal, volverAlPunto } from '../../src/features/chat/lib/punto-lectura'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

/** Un hilo con tres mensajes. `tope` es el borde superior en pantalla, `relleno` su padding-top y `scroll` su scrollTop. */
function hilo(estado: { tope: number; relleno: number; scroll: number; alto: number; arriba?: number }) {
  const filas = [0, 1, 2].map(i => ({
    dataset: { msgId: 'm' + i },
    // El mensaje 1 empieza 400 px dentro del contenido; `arriba` es lo que crezca el mensaje 0.
    desde: () => [0, 400, 1400][i] + (i ? estado.arriba ?? 0 : 0),
    alto: () => [400, 1000, 600][i] + (i ? 0 : estado.arriba ?? 0),
    getBoundingClientRect() { const top = estado.tope + estado.relleno + this.desde() - estado.scroll; return { top, bottom: top + this.alto(), height: this.alto() } },
    querySelectorAll: () => [],
  }))
  const el = {
    dataset: { chatSession: 'lab' },
    get clientHeight() { return estado.alto }, get offsetHeight() { return estado.alto },
    get scrollHeight() { return estado.relleno + 2000 + (estado.arriba ?? 0) + 16 },
    get scrollTop() { return estado.scroll }, set scrollTop(v: number) { estado.scroll = v },
    getBoundingClientRect: () => ({ top: estado.tope, bottom: estado.tope + estado.alto, height: estado.alto }),
    querySelector: (sel: string) => filas.find(f => sel.includes('"' + f.dataset.msgId + '"')) ?? null,
    querySelectorAll: (sel: string) => sel.includes('data-msg-id') ? filas : [],
  }
  return { el: el as unknown as HTMLElement, y: () => filas[1].getBoundingClientRect().top }
}
const CHAT = { tope: 0, relleno: 60, alto: 683 }
const PANEL = { tope: 44, relleno: 16, alto: 639 }

test('cajaMovida: solo cuenta un borde que de verdad cambió; un punto viejo sin borde no cuenta', () => {
  assert.equal(cajaMovida(44, 0), true)
  assert.equal(cajaMovida(0, 44), true)
  assert.equal(cajaMovida(52.3, 52), false)
  assert.equal(cajaMovida(44, undefined), false)
  assert.equal(cajaMovida(Number.NaN, 0), false)
})

test('Chromium: el texto queda quieto al abrir el panel y el punto no mueve el scroll ni a la ida ni a la vuelta', () => {
  const e = { ...CHAT, scroll: 300 }
  const { el, y } = hilo(e)
  const antes = y()
  const punto = puntoDeLectura(el)!
  assert.equal(punto.mensaje, 'm1')
  assert.equal(punto.tope, 0)
  Object.assign(e, PANEL) // el borde baja 44 y el relleno cede 44: mismo scroll, mismo píxel
  assert.equal(y(), antes)
  assert.equal(volverAlPunto(el, punto), true)
  assert.equal(e.scroll, 300, 'la ida no toca el scroll')
  Object.assign(e, CHAT)
  assert.equal(volverAlPunto(el, punto), true)
  assert.equal(e.scroll, 300, 'la vuelta tampoco')
  assert.equal(y(), antes)
})

test('Chromium: si el punto caduca con el panel abierto, la vuelta no deja 44 px de deriva', () => {
  const e = { ...CHAT, scroll: 300 }
  const { el, y } = hilo(e)
  const antes = y()
  const punto = puntoDeLectura(el)!
  Object.assign(e, PANEL)
  volverAlPunto(el, punto) // la app afirma el punto vivo al abrir el panel…
  Object.assign(e, CHAT)   // …y al volver ya caducó: nadie vuelve a llamar.
  assert.equal(y(), antes, 'el párrafo está en el mismo píxel')
  assert.equal(e.scroll, 300)
})

test('WebKit: su anclaje mueve el scroll con la caja y el punto no se le opone', () => {
  const e = { ...CHAT, scroll: 300 }
  const { el, y } = hilo(e)
  const antes = y()
  const punto = puntoDeLectura(el)!
  Object.assign(e, PANEL, { scroll: 256 }) // WebKit conserva la distancia al borde: scroll −44
  volverAlPunto(el, punto)
  assert.equal(e.scroll, 256, 'la app no deshace lo que hizo el motor')
  Object.assign(e, CHAT, { scroll: 300 })  // y el motor lo deshace solo al volver
  volverAlPunto(el, punto)
  assert.equal(e.scroll, 300)
  assert.equal(y(), antes)
})

test('sin cambio de caja, el punto sigue corrigiendo lo que crece arriba', () => {
  const e: { tope: number; relleno: number; alto: number; scroll: number; arriba?: number } = { ...CHAT, scroll: 300 }
  const { el, y } = hilo(e)
  const antes = y()
  const punto = puntoDeLectura(el)!
  e.arriba = 30 // el mensaje anterior creció 30 px y nadie compensó
  assert.equal(y(), antes + 30)
  volverAlPunto(el, punto)
  assert.equal(e.scroll, 330)
  assert.equal(y(), antes)
})

test('tras medir en la caja nueva, el punto vuelve a corregir dentro de ella', () => {
  const e: { tope: number; relleno: number; alto: number; scroll: number; arriba?: number } = { ...CHAT, scroll: 300 }
  const { el, y } = hilo(e)
  const punto = puntoDeLectura(el)!
  Object.assign(e, PANEL)
  volverAlPunto(el, punto)
  const dentro = y()
  e.arriba = 20
  volverAlPunto(el, punto)
  assert.equal(y(), dentro, 'con el panel abierto, lo que crece arriba se sigue compensando')
  assert.equal(e.scroll, 320)
})

test('una conversación recién montada sí lleva el párrafo a su sitio aunque el borde sea otro', () => {
  const e = { ...CHAT, scroll: 300 }
  const { el } = hilo(e)
  const punto = puntoDeLectura(el)!
  const nuevo = { ...PANEL, scroll: 0 }
  const montado = hilo(nuevo)
  assert.equal(volverAlPunto(montado.el, punto, true), true)
  assert.equal(montado.y() - nuevo.tope, punto.y, 'misma distancia al borde que al guardar')
  assert.equal(punto.tope, 44)
})

test('otra conversación o un hilo sin alto no se tocan', () => {
  const e = { ...CHAT, scroll: 300 }
  const { el } = hilo(e)
  const punto = puntoDeLectura(el)!
  assert.equal(volverAlPunto(el, { ...punto, sesion: 'otra' }), false)
  assert.equal(volverAlPunto(el, { ...punto, mensaje: 'no-existe' }), false)
  assert.equal(e.scroll, 300)
})

test('sigueAlFinal: el evento del propio anclaje no suelta el final; moverse sí', () => {
  // Anclado al final, el contenido creció antes de que llegara el evento: nadie se movió.
  assert.equal(sigueAlFinal(false, 0, true), true)
  // Subió con el dedo o con la barra: ya no está al final.
  assert.equal(sigueAlFinal(false, -40, true), false)
  // Bajó sin llegar al final.
  assert.equal(sigueAlFinal(false, 12, true), false)
  // Quien no estaba al final no pasa a estarlo por un evento sin movimiento…
  assert.equal(sigueAlFinal(false, 0, false), false)
  // …y llegar al final siempre cuenta.
  assert.equal(sigueAlFinal(true, 30, false), true)
  assert.equal(sigueAlFinal(true, 0, false), true)
})
