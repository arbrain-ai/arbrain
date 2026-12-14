// La plantilla única de guion (youtube-os/references/script/plantilla-guion.md) en el editor del visor (7 dic 2026):
// ida y vuelta idéntica, sus ejemplos de CriticMarkup (en código) no cuentan como sugerencias y en Limpio no sale nada.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { nucleo } from '../../src/features/cabina/documento/notion/markdown'
import { sugerencias } from '../../src/features/cabina/documento/notion/extensiones/sugerencias'
import { propuestas } from '../../src/features/cabina/documento/notion/extensiones/propuestas'
import { textoLimpio } from '../../src/features/cabina/documento/limpio'

const ventana = new Window({ url: 'http://localhost/' }) as unknown as Record<string, unknown>
for (const k of ['window', 'document', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'Text', 'DocumentFragment']) {
  Object.defineProperty(globalThis, k, { value: k === 'window' ? ventana : ventana[k], configurable: true, writable: true })
}
const o = { carpeta: '/tmp/guion', urlImagen: (p: string) => p }
const ruta = new URL('../../../.claude/skills/youtube-os/references/script/plantilla-guion.md', import.meta.url)
const md = existsSync(ruta) ? readFileSync(ruta, 'utf8') : ''

test('plantilla de guion: el editor la guarda idéntica, sin sugerencias ni propuestas falsas, y Limpio queda vacío', { skip: !md && 'sin la plantilla (copia sin .claude)' }, () => {
  const c = nucleo.cargar(md, o)
  assert.equal(nucleo.guardar(c.doc, c, o), md)
  assert.deepEqual(sugerencias(c.doc), [])
  assert.deepEqual(propuestas(c.doc), [])
  assert.equal(textoLimpio(md), '')
})
