// El ancla del párrafo que lee el lector (desplazar.ts › anclarElemento) mide DENTRO del hilo (21 dic 2026). Antes medía
// en la pantalla: cuando el hilo solo cambiaba de sitio (la fila de pestañas del panel en el teléfono lo baja 44 px), lo
// tomaba por contenido que creció arriba y corría el scroll. Aquí se repite con un hilo de mentira.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anclarElemento } from '../../src/features/chat/lib/desplazar'

/** Un hilo cuyo borde superior está en `tope` (pantalla) y un párrafo a `desde` px dentro del contenido. */
function escena(e: { tope: number; scroll: number; desde: number }) {
  let avisar: () => void = () => {}
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { constructor(cb: () => void) { avisar = cb } observe() {} disconnect() {} }
  const hilo = {
    offsetHeight: 700, clientHeight: 700, scrollHeight: 6000, children: [],
    get scrollTop() { return e.scroll }, set scrollTop(v: number) { e.scroll = v },
    getBoundingClientRect: () => ({ top: e.tope, height: 700 }),
    querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  } as unknown as HTMLElement
  const parrafo = { isConnected: true, getBoundingClientRect: () => ({ top: e.tope + e.desde - e.scroll }) } as unknown as HTMLElement
  anclarElemento(hilo, parrafo)
  return { avisar: () => avisar(), enPantalla: () => e.tope + e.desde - e.scroll }
}

test('el hilo baja 44 px (fila de pestañas) y vuelve: el ancla no toca el scroll', () => {
  const e = { tope: 0, scroll: 700, desde: 900 }
  const { avisar } = escena(e)
  e.tope = 44          // el panel se abre: la caja del hilo baja, el contenido va con ella
  avisar()             // un mensaje cambia de alto por redondeo y el observador se dispara
  assert.equal(e.scroll, 700, 'un cambio de sitio no es un cambio de contenido')
  e.tope = 0
  avisar()
  assert.equal(e.scroll, 700)
})

test('si lo de arriba crece, el ancla sigue compensando', () => {
  const e = { tope: 0, scroll: 700, desde: 900 }
  const { avisar, enPantalla } = escena(e)
  const antes = enPantalla()
  e.desde = 930        // un mensaje anterior creció 30 px
  avisar()
  assert.equal(e.scroll, 730)
  assert.equal(enPantalla(), antes, 'el párrafo queda en el mismo píxel')
})

test('las dos cosas a la vez: solo se compensa lo que creció', () => {
  const e = { tope: 0, scroll: 700, desde: 900 }
  const { avisar } = escena(e)
  e.tope = 44; e.desde = 912
  avisar()
  assert.equal(e.scroll, 712)
})
