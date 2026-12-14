import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  abrirDentro, BORDE_GESTO, crearPilaVisores, desplazamientoArrastre, gestoCierra, type Historial,
} from '../../src/shared/lib/salida-visor'
import { urlArchivoMismoOrigen } from '../../src/lib/archivos-chat'
import { SANDBOX_VISOR, tipoVisor } from '../../src/features/chat/components/VisorArchivo'

// 30 nov 2026, el dueño desde el iPhone: «abrí esto desde el móvil y no pude regresar atrás ni salir, me tocó cerrar y
// abrir la app». Un HTML compartido en el chat navegaba la app instalada a la página del archivo: sin barra, sin
// botón, sin atrás. Regla: todo visor de pantalla completa tiene botón arriba, gesto y atrás del sistema.

/** Historial falso con la semántica del navegador: back() es asíncrono y dispara popstate después. */
function historialFalso() {
  const entradas: unknown[] = [{ __NA: true }]
  let i = 0
  const pendientes: Array<() => void> = []
  let alPop: () => void = () => {}
  const h: Historial & { entradas: unknown[]; indice: () => number; drenar: () => void; atrasDelSistema: () => void; escuchar: (f: () => void) => void } = {
    get state() { return entradas[i] },
    pushState(estado) { entradas.splice(i + 1); entradas.push(estado); i++ },
    back() { pendientes.push(() => { if (i > 0) { i--; alPop() } }) },
    entradas,
    indice: () => i,
    drenar() { while (pendientes.length) pendientes.shift()!() },
    atrasDelSistema() { if (i > 0) { i--; alPop() } },
    escuchar(f) { alPop = f },
  }
  return h
}

test('el atrás del sistema cierra el visor de arriba y no saca de la app', () => {
  const h = historialFalso()
  const pila = crearPilaVisores(h)
  h.escuchar(() => pila.alRetroceder())
  const cerrados: string[] = []
  pila.abrir(() => cerrados.push('archivo'))
  assert.equal(h.indice(), 1, 'abrir deja una entrada en el historial')
  assert.equal((h.state as { __NA?: boolean }).__NA, true, 'la entrada conserva el estado de Next (no recarga al volver)')
  h.atrasDelSistema()
  assert.deepEqual(cerrados, ['archivo'])
  assert.equal(h.indice(), 0, 'la persona sigue en la app, en la misma página')
  assert.deepEqual(pila.abiertos(), [])
})

test('visores anidados: cada atrás cierra solo el de arriba', () => {
  const h = historialFalso()
  const pila = crearPilaVisores(h)
  h.escuchar(() => pila.alRetroceder())
  const cerrados: string[] = []
  pila.abrir(() => cerrados.push('biblioteca'))
  pila.abrir(() => cerrados.push('imagen'))
  h.atrasDelSistema()
  assert.deepEqual(cerrados, ['imagen'])
  h.atrasDelSistema()
  assert.deepEqual(cerrados, ['imagen', 'biblioteca'])
})

test('cerrar con el botón retira su entrada: el siguiente atrás no se gasta en nada', () => {
  const h = historialFalso()
  const pila = crearPilaVisores(h)
  h.escuchar(() => pila.alRetroceder())
  const cerrados: string[] = []
  pila.abrir(() => cerrados.push('fondo'))
  const arriba = pila.abrir(() => cerrados.push('arriba'))
  pila.soltar(arriba)
  h.drenar()
  assert.equal(h.indice(), 1)
  assert.deepEqual(cerrados, [], 'el popstate de nuestro propio back no cierra al de abajo')
  h.atrasDelSistema()
  assert.deepEqual(cerrados, ['fondo'])
})

test('StrictMode (montar, desmontar, montar) deja el visor abierto', () => {
  const h = historialFalso()
  const pila = crearPilaVisores(h)
  h.escuchar(() => pila.alRetroceder())
  const cerrados: number[] = []
  const a = pila.abrir(() => cerrados.push(1))
  pila.soltar(a)
  pila.abrir(() => cerrados.push(2))
  h.drenar()
  assert.deepEqual(cerrados, [])
  assert.equal(pila.abiertos().length, 1)
})

test('el gesto: deslizar desde el borde izquierdo o arrastrar la barra hacia abajo cierra; un scroll no', () => {
  assert.equal(gestoCierra({ x0: 8, y0: 400, x: 120, y: 410, ms: 300 }, 'borde'), true)
  assert.equal(gestoCierra({ x0: 8, y0: 400, x: 50, y: 402, ms: 40 }, 'borde'), true, 'tirón rápido corto')
  assert.equal(gestoCierra({ x0: 8, y0: 400, x: 50, y: 402, ms: 400 }, 'borde'), false, 'lento y corto no')
  assert.equal(gestoCierra({ x0: BORDE_GESTO + 40, y0: 400, x: 300, y: 400, ms: 200 }, 'borde'), false, 'lejos del borde no')
  assert.equal(gestoCierra({ x0: 8, y0: 400, x: 60, y: 600, ms: 200 }, 'borde'), false, 'scroll vertical no')
  assert.equal(gestoCierra({ x0: 200, y0: 30, x: 210, y: 140, ms: 250 }, 'barra'), true)
  assert.equal(gestoCierra({ x0: 200, y0: 30, x: 200, y: 10, ms: 100 }, 'barra'), false, 'hacia arriba no')
  assert.equal(desplazamientoArrastre({ x0: 8, y0: 0, x: -20, y: 0, ms: 0 }, 'borde'), 0, 'nunca se mueve al revés')
})

test('el archivo del chat se abre dentro de la app en el teléfono y en la app instalada; no en escritorio', () => {
  assert.equal(abrirDentro({ escritorio: false, instalada: true, telefono: true }), true)
  assert.equal(abrirDentro({ escritorio: false, instalada: true, telefono: false }), true, 'PWA en tablet o compu')
  assert.equal(abrirDentro({ escritorio: false, instalada: false, telefono: true }), true, 'Safari del teléfono')
  assert.equal(abrirDentro({ escritorio: false, instalada: false, telefono: false }), false, 'navegador de compu: pestaña nueva')
  assert.equal(abrirDentro({ escritorio: true, instalada: false, telefono: false }), false, 'app de escritorio: navegador del sistema')
})

test('el HTML del visor va aislado y sin poder navegar la ventana de arriba', () => {
  assert.equal(tipoVisor('index.html'), 'activo')
  assert.equal(tipoVisor('diagrama.svg'), 'activo')
  assert.equal(tipoVisor('propuesta.pdf'), 'documento')
  assert.equal(tipoVisor('foto.JPG'), 'imagen')
  assert.equal(tipoVisor('clase.mp4'), 'video')
  assert.doesNotMatch(SANDBOX_VISOR, /allow-same-origin|allow-top-navigation/)
})

test('un enlace http a un archivo de la propia app también se abre en el visor', () => {
  const o = 'https://arbrain.test'
  assert.equal(urlArchivoMismoOrigen('https://arbrain.test/api/chat/archivo/f/tok/index.html', o), '/api/chat/archivo/f/tok/index.html')
  assert.equal(urlArchivoMismoOrigen('/api/reporte?x=1', o), '/api/reporte?x=1')
  assert.equal(urlArchivoMismoOrigen('https://otro.com/api/x', o), null, 'otro sitio: Safari')
  assert.equal(urlArchivoMismoOrigen('https://arbrain.test/calendar', o), null, 'una página de la app tiene su navegación')
})

// Contrato de fuente: cada vista de pantalla completa del teléfono tiene su salida. Si alguien agrega otra, que la ponga.
const LEER = (r: string) => readFileSync(new URL(`../../src/${r}`, import.meta.url), 'utf8')
test('cada visor de pantalla completa usa la salida común (atrás del sistema)', () => {
  for (const f of [
    'shared/components/VisorConSalida.tsx',
    'shared/components/ImageLightbox.tsx',
    'shared/components/AvatarLightbox.tsx',
    'shared/components/LibraryOverlay.tsx',
    'features/chat/components/MermaidDiagram.tsx',
    'features/pantalla/VistaPantalla.tsx',
  ]) assert.match(LEER(f), /useSalidaVisor\(/, f)
  for (const f of ['features/chat/components/HtmlPreview.tsx', 'features/chat/components/VisorArchivo.tsx']) {
    assert.match(LEER(f), /<VisorConSalida/, f)
  }
})

test('el visor: botón Volver arriba con safe-area, franja de gesto encima del contenido', () => {
  const m = LEER('shared/components/VisorConSalida.tsx')
  assert.match(m, /safe-area-inset-top/)
  assert.match(m, /visor-salida-volver/)
  assert.match(m, /min-h-11 min-w-11/, 'blanco de 44 px para el pulgar')
  assert.match(m, /visor-salida-borde/)
})

test('el enlace del chat no navega la app instalada: abre el visor', () => {
  const e = LEER('features/chat/components/EnlaceArchivo.tsx')
  assert.match(e, /abreDentro\(\)\) \{ e\.preventDefault\(\); setVisor\(true\)/)
  const lib = LEER('shared/components/LibraryOverlay.tsx')
  assert.doesNotMatch(lib, /inReader && !isTouch/, 'el libro en el teléfono también muestra su botón de volver')
  assert.match(LEER('features/cabina/panel/Artefacto.tsx'), /artefacto-volver/)
})
