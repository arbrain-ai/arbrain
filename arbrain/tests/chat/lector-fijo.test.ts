import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import type { SpeechState } from '../../src/features/chat/lib/chat-speech'
import type { MarcoLector } from '../../src/features/chat/components/ChatSpeechBar'
import { alDesplazar } from '../../src/features/chat/lib/controles-flotantes'

// 21 dic 2026, Daniel: «la barra horizontal debajo del header, como si pareciera un segundo header… en mobile sí existe
// debajo del header». En el teléfono el lector es la barra fija del shell; la pastilla que flota es de tableta y escritorio.
const dom = new Window({ url: 'https://chat.invalid/chat' })
let telefono = true
Object.defineProperty(dom, 'matchMedia', { configurable: true, value: (q: string) => ({ matches: /max-width: 767px/.test(q) && telefono, media: q, addEventListener() {}, removeEventListener() {} }) })
for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'CustomEvent', 'Event', 'HTMLElement', 'HTMLTextAreaElement', 'Element', 'CSS', 'MutationObserver', 'ResizeObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'location']) {
  Object.defineProperty(globalThis, k, { configurable: true, value: Reflect.get(dom, k) })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
require.extensions['.css'] = mod => { mod.exports = { enviar: 'enviar' } }
const { createRoot } = require('react-dom/client') as typeof import('react-dom/client')
const { chatSpeech } = require('../../src/features/chat/lib/chat-speech') as typeof import('../../src/features/chat/lib/chat-speech')
const { LectorFijo } = require('../../src/features/chat/components/LectorFijo') as typeof import('../../src/features/chat/components/LectorFijo')
const { ChatSpeechBar } = require('../../src/features/chat/components/ChatSpeechBar') as typeof import('../../src/features/chat/components/ChatSpeechBar')
const { renglonALaVista } = require('../../src/features/chat/lib/punto-lectura') as typeof import('../../src/features/chat/lib/punto-lectura')
after(() => dom.close())

const CLAVE = 'arbrain.lector.posicion', PERDIDA = JSON.stringify({ x: .5, y: 0 })
const leyendo: SpeechState = { active: true, id: 'm1', paused: true, rate: 1, idx: 2, total: 9, despierto: true, resumen: false, siguiendo: true }
const fuente = (r: string) => readFileSync(new URL(`../../src/${r}`, import.meta.url), 'utf8')

async function pintar(nodo: React.ReactElement, estado: SpeechState) {
  document.body.innerHTML = ''
  chatSpeech.getState = () => estado
  const caja = document.body.appendChild(document.createElement('div')), raiz = createRoot(caja)
  await act(async () => { raiz.render(nodo) })
  return { caja, quitar: () => act(async () => { raiz.unmount() }) }
}

test('teléfono: barra fija en el flujo, sin asa ni coordenadas, y no toca la posición guardada', async () => {
  localStorage.setItem(CLAVE, PERDIDA)
  const leidas: string[] = [], leer = Object.getPrototypeOf(localStorage).getItem
  Object.getPrototypeOf(localStorage).getItem = function (k: string) { leidas.push(k); return leer.call(this, k) }
  try {
    const { caja, quitar } = await pintar(createElement(LectorFijo), leyendo)
    const barra = caja.querySelector<HTMLElement>('[data-barra-fija]')
    assert.ok(barra, 'sale en su lugar del árbol, no en un portal')
    assert.equal(document.querySelectorAll('[data-lector-chat], [data-asa-lector]').length, 0)
    assert.deepEqual([barra.style.left, barra.style.top, barra.style.position], ['', '', ''])
    assert.equal(leidas.includes(CLAVE), false, 'ni la lee')
    // Contador · velocidad, anterior, reproducir, siguiente · cerrar.
    const orden = Array.from(barra.querySelectorAll('button')).map(b => b.title.replace(/ \(.*/, ''))
    assert.deepEqual(orden, ['Velocidad', 'Párrafo anterior', 'Reanudar', 'Párrafo siguiente', 'Cerrar'])
    assert.equal(barra.querySelector('[data-lectura-cuenta]')?.textContent, '3/9')
    barra.dispatchEvent(new (dom.MouseEvent as unknown as typeof MouseEvent)('pointerdown', { bubbles: true, clientX: 200, clientY: 80 }))
    assert.equal(barra.style.top, '')
    await quitar()
  } finally { Object.getPrototypeOf(localStorage).getItem = leer }
  assert.equal(localStorage.getItem(CLAVE), PERDIDA)
})

test('sin lectura, o con la de un documento del panel, el teléfono no pinta barra', async () => {
  for (const estado of [{ ...leyendo, active: false }, { ...leyendo, id: 'doc:x' }]) {
    const { caja, quitar } = await pintar(createElement(LectorFijo), estado)
    assert.equal(caja.querySelector('[data-tts-barra]'), null)
    await quitar()
  }
})

test('tableta y escritorio: la pastilla flota y recupera una y=0 guardada bajo la zona segura', async () => {
  telefono = false
  const hilo = { current: document.createElement('div') as HTMLElement }
  const { quitar } = await pintar(createElement(ChatSpeechBar as React.FC<{ marco: MarcoLector }>, { marco: { hilo, tecla: 'enviar' } }), leyendo)
  const pastilla = document.querySelector<HTMLElement>('[data-lector-chat]')
  assert.ok(pastilla?.querySelector('[data-asa-lector]')); if (!pastilla) return
  assert.equal(document.querySelector('[data-barra-fija]'), null)
  pastilla.style.scrollMarginTop = '24px' // lo que espacio-chat.css resuelve de env(safe-area-inset-top)
  window.dispatchEvent(new Event('resize'))
  assert.equal(pastilla.style.top, '30px')
  await quitar()
  telefono = true
})

test('un solo lector por pantalla: el shell pone la barra en el teléfono y el chat la pastilla fuera de él', () => {
  const shell = fuente('app/(main)/dashboard-shell.tsx')
  assert.match(shell, /<FilaPestanas \/>\}[\s\S]{0,260}\{!drawFullscreen && isMobile && <LectorFijo \/>\}/)
  assert.match(fuente('features/chat/components/ChatPanel.tsx'), /\{!telefono && <ChatSpeechBar marco=\{\{ hilo:/)
  assert.match(fuente('features/chat/components/ConsejoPanel.tsx'), /\{!telefono && <ChatSpeechBar/)
  assert.doesNotMatch(fuente('features/chat/components/PastillaLector.tsx'), /useIsMobile|data-sobre-panel|data-lector-al-pie|data-chat-movil/)
})

test('con la barra puesta los controles no ceden al desplazar; al escribir sí', () => {
  const e = { visibles: true, top: 1000, acumulado: 0, alto: 600 }, l = { max: 4000, alto: 600, fijos: true }
  assert.equal(alDesplazar(e, { ...l, top: 1300, escribiendo: false }).visibles, true)
  assert.equal(alDesplazar(e, { ...l, top: 1300, escribiendo: true }).visibles, false)
  assert.equal(alDesplazar(e, { ...l, top: 1300, escribiendo: false, fijos: false }).visibles, false, 'sin barra, como siempre')
})

test('al entrar la barra el renglón conserva su lugar en la pantalla; al principio del hilo el contenido baja completo', () => {
  document.body.innerHTML = '<div data-arbrain-scroll="chat"><div data-msg-id="a"></div><div data-msg-id="b"></div></div>'
  const hilo = document.querySelector<HTMLElement>('[data-arbrain-scroll]')!
  let arriba = 59, aire = 60, top = 500
  const caja = (y: number, alto: number) => ({ top: y, bottom: y + alto, height: alto, left: 0, right: 390, width: 390, x: 0, y }) as DOMRect
  Object.defineProperties(hilo, { clientHeight: { get: () => 800 - arriba }, offsetHeight: { get: () => 800 - arriba }, scrollHeight: { get: () => 5000 }, scrollTop: { get: () => top, set: (n: number) => { top = n } } })
  hilo.getBoundingClientRect = () => caja(arriba, 800 - arriba)
  const filas = Array.from(hilo.children) as HTMLElement[]
  filas.forEach((f, i) => { f.getBoundingClientRect = () => caja(arriba + aire - top + i * 600, 600) })
  const entra = () => { arriba = 159; aire = 16 }, sale = () => { arriba = 59; aire = 60 }
  const y = () => filas[1].getBoundingClientRect().top
  assert.equal(renglonALaVista()!.regresar(), false, 'nada de arriba cambió (escribir sin barra): no se toca ni se avisa')
  const antes = y(), abrir = renglonALaVista()!
  entra(); assert.equal(abrir.regresar(), true)
  assert.equal(y(), antes)
  const cerrar = renglonALaVista()!
  sale(); cerrar.regresar()
  assert.equal(y(), antes); assert.equal(top, 500)
  top = 0
  const enElInicio = renglonALaVista()!
  entra(); enElInicio.regresar()
  assert.equal(top, 0)
})
