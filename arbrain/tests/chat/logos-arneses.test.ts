import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { arnesDeFila } from '../../src/features/cabina/tablero-modelo'
import { LogoArnes } from '../../src/shared/components/LogoArnes'
import logos from '../../src/shared/components/logos-arneses.json'

const huellas = {
  claude: 'ac864e9e5fb1470027a263272120067054999bd6668b3b378a39169d0d9fddc1',
  codex: '9fbc8dac2c86fe52708848cf2cc30aeef806ddddf4ab672b6e3b2516a866323f',
  antigravity: '28bfbfcd261500f0d899c1a1a853c4de11b5b1f0785679beceb74c66ee3f564b',
  opencode: '8e5599eabc381f8e2ef399942b19e2dd618a5529151690e7197b0a00af75c2c9',
  gemini: 'aaf1b85ab329583c1a6815a2d5cc9eb19fd48d947de4217a9d3dab16e6022ce9',
  qwen: 'bc73a4bfb7bb7144d4e1538260801e893dfc73bf989b5b17a079fd9925365202',
}

test('la marca renderizada es el PNG local del arnés, sin tinta heredada ni segunda lectura', () => {
  assert.deepEqual(Object.keys(logos).sort(), Object.keys(huellas).sort())
  for (const arnes of Object.keys(huellas) as (keyof typeof huellas)[]) {
    const html = renderToStaticMarkup(createElement(LogoArnes, { arnes, tamano: 20 }))
    assert.ok(html.includes(`src="${logos[arnes]}"`))
    assert.match(html, /alt=""/)
    assert.match(html, /aria-hidden="true"/)
    assert.match(html, /object-fit:contain/)
    assert.match(logos[arnes], /^data:image\/png;base64,iVBORw0KGgo/)
    const bytes = Buffer.from(logos[arnes].split(',')[1], 'base64')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), huellas[arnes])
  }
})

test('sin marca verificable se conserva el respaldo', () => {
  for (const arnes of ['otro', 'constructor', '__proto__', 'abliterated', null]) {
    assert.equal(renderToStaticMarkup(createElement(LogoArnes, { arnes, respaldo: 'agente' })), 'agente')
  }
})

test('Taller descarta el claude fijo de una tarea interna y separa la preparación de la ejecución', () => {
  for (const tipo of ['interna', 'proceso', 'preparando'] as const) {
    assert.equal(arnesDeFila({ tipo, harness: 'claude' }), null)
  }
  assert.equal(arnesDeFila({ tipo: 'encargo', harness: 'codex' }), 'codex')
  assert.equal(arnesDeFila({ tipo: 'tuya', harness: 'antigravity' }), 'antigravity')
})
