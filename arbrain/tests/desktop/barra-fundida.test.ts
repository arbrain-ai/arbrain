import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { marcadorCliente } from '../../src/lib/edicion'
import { centroSemaforos, filaDeVentana, HUECO_SEMAFOROS, SEMAFOROS_X } from '../../src/features/cabina/panel/pantalla-completa'

const leer = (ruta: string) => readFileSync(resolve(__dirname, '../..', ruta), 'utf8')
const principal = { movil: false, lienzo: false, enfoque: false, conversaciones: true, chat: true, biblioteca: false }

test('una sola fila recibe los semáforos, según lo que realmente ocupa la esquina', () => {
  assert.equal(filaDeVentana(principal), 'columna')
  const sinColumna = { ...principal, conversaciones: false }
  assert.equal(filaDeVentana(sinColumna), 'chat')
  for (const base of [principal, sinColumna]) {
    assert.equal(filaDeVentana({ ...base, enfoque: true }), 'panel')
    assert.equal(filaDeVentana({ ...base, movil: true }), null)
    assert.equal(filaDeVentana({ ...base, lienzo: true }), null)
  }
  assert.equal(filaDeVentana({ ...sinColumna, biblioteca: true }), null)
  assert.equal(filaDeVentana({ ...sinColumna, chat: false }), null)
})

test('el borde derecho del tercer botón de AppKit queda antes del primer control con cualquier zoom', () => {
  // Medidos con las dos ventanas de AppKit en macOS, en puntos de pantalla.
  const fin = SEMAFOROS_X + 2 * 23 + 14
  assert.ok(HUECO_SEMAFOROS >= fin + 8)
  for (const zoom of [0.6, 1, 1.25, 1.8]) {
    const lateral = centroSemaforos({ top: 6 * zoom, height: 40 * zoom })
    const tira = centroSemaforos({ top: 0, height: 52 * zoom })
    assert.equal(lateral, tira)
    assert.ok(Math.abs(tira! - 26 * zoom) <= 0.125)
  }
  assert.match(leer('src/app/globals.css'), /--margen-semaforos: calc\(var\(--hueco-semaforos, 84px\) \/ var\(--ui-zoom, 1\)\)/)
})

test('la principal y la separada conservan decoración, arrastre nativo y doble clic en los huecos', () => {
  // Cada edición concede la barra por su vía. La instalación original, con su capacidad `original-local`; la copia del
  // alumno no la trae (el generador no la deja viajar) y concede en tiempo de ejecución, solo al origen de su servidor
  // local (`conceder_ipc_cliente`). La copia se reconoce por su marcador `EDICION`.
  const permisos = ['core:default', 'allow-barra-fundida', 'core:window:allow-start-dragging']
  const original = 'src-tauri/capabilities/original-local.json'
  const copiaDelAlumno = marcadorCliente(resolve(__dirname, '../..'))
  if (copiaDelAlumno) assert.equal(existsSync(resolve(__dirname, '../..', original)), false, 'la copia del alumno no lleva la capacidad de la instalación original')
  for (const ruta of copiaDelAlumno ? ['src-tauri/src/lib.rs'] : [original, 'src-tauri/src/lib.rs']) {
    const acl = leer(ruta)
    for (const permiso of permisos) assert.ok(acl.includes('"' + permiso + '"'), ruta + ' requiere ' + permiso)
  }
  // En las dos ediciones, la concesión del alumno es la que lleva los tres permisos, y solo a ventanas remotas de su origen.
  const rust = leer('src-tauri/src/lib.rs')
  const desde = rust.indexOf('fn conceder_ipc_cliente')
  const concesion = rust.slice(desde, rust.indexOf('app.add_capability', desde))
  assert.ok(desde >= 0 && concesion.length > 0, 'lib.rs concede la ventana del alumno en conceder_ipc_cliente')
  for (const permiso of permisos) assert.ok(concesion.includes('.permission("' + permiso + '")'), 'conceder_ipc_cliente requiere ' + permiso)
  assert.match(concesion, /\.remote\(origen\.to_string\(\)\)\s*\.local\(false\)/)
  const barra = leer('src-tauri/src/barra.rs')
  assert.match(barra, /TitleBarStyle::Overlay/)
  assert.match(barra, /standardWindowButton:/)
  assert.doesNotMatch(barra, /set_decorations\(false\)/)
  const panel = leer('src/features/cabina/panel/PanelDerecho.tsx')
  assert.match(panel, /data-barra-panel=\{r === 0 \|\| undefined\}/)
  assert.match(leer('src/features/cabina/panel/Ventana.tsx'), /useBarraFundida\('panel'\)/)
  for (const fuente of [panel, leer('src/features/chat/components/ChatPanel.tsx'), leer('src/shared/components/ColumnaConversaciones.tsx')]) {
    assert.match(fuente, /data-tauri-drag-region=/)
    assert.doesNotMatch(fuente, /<button\b[^>]*data-tauri-drag-region=/)
  }
})
