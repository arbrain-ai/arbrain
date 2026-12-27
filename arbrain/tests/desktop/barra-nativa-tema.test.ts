// Barra nativa que sigue el tema (17 dic 2026, captura del dueño: en oscuro, la franja de los semáforos de la ventana
// principal seguía blanca y la de la ventana separada oscura). Desde macOS 26 esa franja la pinta WebKit con el color
// que muestreó del armazón fijo de la página al cargar; la apariencia de la NSWindow ya no basta. La web manda el fondo
// de su <body> y tema.rs lo fija en el webview de cada ventana. Estas pruebas cuidan el contrato de los dos lados.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { colorAHex, fondoDeBarra, FONDO_BARRA } from '../../src/shared/lib/barra-nativa'

const raiz = resolve(__dirname, '../..')
const leer = (r: string) => readFileSync(join(raiz, r), 'utf8')

test('el color computado del body se vuelve #rrggbb y solo si es opaco', () => {
  assert.equal(colorAHex('rgb(9, 9, 11)'), '#09090b')
  assert.equal(colorAHex('rgba(244, 244, 245, 1)'), '#f4f4f5')
  assert.equal(colorAHex('rgb(244 244 245 / 100%)'), '#f4f4f5')
  assert.equal(colorAHex('#131218'), '#131218')
  assert.equal(colorAHex('rgba(0, 0, 0, 0)'), null)
  assert.equal(colorAHex('rgba(9, 9, 11, 0.5)'), null)
  assert.equal(colorAHex('transparent'), null)
  assert.equal(colorAHex('color(display-p3 1 0 0)'), null)
  assert.equal(colorAHex(''), null)
})

test('sin fondo legible, la barra toma el fondo del tema (el mismo par que tema.rs)', () => {
  assert.equal(fondoDeBarra('rgba(0, 0, 0, 0)', 'dark'), FONDO_BARRA.dark)
  assert.equal(fondoDeBarra(null, 'light'), FONDO_BARRA.light)
  const rs = leer('src-tauri/src/tema.rs')
  const bytes = (hex: string) => hex.slice(1).match(/../g)!.map(h => `0x${h}`).join(', ')
  assert.ok(rs.includes(`FONDO_OSCURO: [u8; 3] = [${bytes(FONDO_BARRA.dark)}]`), 'FONDO_OSCURO de tema.rs distinto')
  assert.ok(rs.includes(`FONDO_CLARO: [u8; 3] = [${bytes(FONDO_BARRA.light)}]`), 'FONDO_CLARO de tema.rs distinto')
  // Y es el --background real de cada tema.
  const css = leer('src/app/globals.css')
  assert.match(css, /:root \{[\s\S]*?--background: #f4f4f5;/)
  assert.match(css, /\.dark \{[\s\S]*?--background: #09090b;/)
})

test('la web manda el fondo junto con el tema', () => {
  const ctx = leer('src/shared/contexts/theme-context.tsx')
  assert.match(ctx, /invoke\('tema_nativo', \{ tema: resolved, fondo \}\)/)
  assert.match(ctx, /fondoDeBarra\(fondoBody, resolved\)/)
})

test('el nativo pinta la franja de WebKit en cada ventana con barra y las nuevas heredan el tema', () => {
  const rs = leer('src-tauri/src/tema.rs')
  assert.match(rs, /pub fn tema_nativo\(app: AppHandle, tema: String, fondo: Option<String>\)/)
  assert.match(rs, /_setOverrideTopScrollEdgeEffectColor:/)
  assert.match(rs, /respondsToSelector: sel/, 'sin comprobar el selector, macOS < 26 se caería')
  assert.match(rs, /is_decorated\(\)/, 'el fantasma transparente no lleva franja')
  // Las ventanas nacen con el tema vigente (no oscuro fijo, que voltea NSApp) y heredan apariencia y franja.
  for (const archivo of ['src-tauri/src/ventanas.rs', 'src-tauri/src/lib.rs']) {
    const src = leer(archivo)
    assert.ok(!src.includes('.theme(Some(tauri::Theme::Dark))'), `${archivo}: ventana con tema oscuro fijo`)
    assert.ok(src.includes('.theme(Some(crate::tema::actual()))') || src.includes('.theme(Some(tema::actual()))'), `${archivo}: sin tema vigente`)
    assert.ok(src.includes('tema::heredar(&'), `${archivo}: la ventana nueva no hereda la barra`)
  }
})
