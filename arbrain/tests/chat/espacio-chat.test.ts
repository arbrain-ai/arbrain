import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remark } from 'remark'
import remarkGfm from 'remark-gfm'
import { remarkFormulas } from '../../src/features/chat/lib/remark-formulas'
import { caravana, equilibrio, leerGrafica, matriz } from '../../src/features/chat/lib/graficas'
import { vozChat } from '../../src/features/chat/lib/formulas-voz'

const md = remark().use(remarkGfm).use(remarkFormulas)
function formulas(texto: string) {
  const nodos: string[] = []
  JSON.stringify(md.parse(texto), (clave, valor) => {
    if (clave === 'data-tex') nodos.push(valor)
    return valor
  })
  return nodos
}

test('fórmulas de ChatGPT antes del escape de Markdown, fracciones, subíndices y matrices', () => {
  const casos = ['\\(x_i^2\\)', '\\[\n\\begin{pmatrix}2&-3\\\\-1&4\\end{pmatrix}\n\\]', '$x^2$', '$$\\frac{a}{b}$$']
  assert.deepEqual(formulas(casos.join('\n\n')), casos)
  assert.deepEqual(formulas('**\\(x * y\\)** y $a_b$'), ['\\(x * y\\)', '$a_b$'])
})
test('código, dinero, rutas, escapes y streaming parcial', () => {
  const tick = String.fromCharCode(96)
  for (const s of ['~~~ts\n$x$ y \\(x\\)\n~~~', tick + '$x$' + tick, '    \\[x\\]', 'Costo $50, $10.25 y $30', 'US$1,200.00 y $25', '\\$x\\$', '[link](/$x$)', '\\(x', '\\[x ▍', '$$x ▍', 'x $a$3']) {
    assert.deepEqual(formulas(s), [], s)
  }
  assert.deepEqual(formulas('Hoy $10 y mañana $20. Para $x$ y \\(y\\) ▍'), ['$x$', '\\(y\\)'])
})
test('voz del servidor omite datos de controles, conserva prosa y dinero', () => {
  const voz = vozChat('Cuesta $20. Usa \\(p^2\\).\n\n~~~caravana\n{"q":0.5}\n~~~\n\nListo.')
  assert.ok(voz.includes('$20') && voz.includes('Listo.'))
  assert.doesNotMatch(voz, /p\^|0\.5|caravana/i)
})
test('el equilibrio iguala todas las respuestas puras', () => {
  const { p, q, valor } = equilibrio
  assert.deepEqual([[caravana(1,1).pago, caravana(1,0).pago],[caravana(0,1).pago,caravana(0,0).pago]], matriz)
  for (let i = 0; i <= 100; i++) {
    const x = i/100
    assert.ok(Math.abs(caravana(p,x).pago-valor) < 1e-10)
    assert.ok(Math.abs(caravana(x,q).pago-valor) < 1e-10)
    assert.ok(caravana(x,q).piso <= valor && caravana(p,x).techo >= valor - 1e-10)
  }
})
test('gramática cerrada, finita, sin expresiones ni opciones adicionales', () => {
  assert.deepEqual(leerGrafica('caravana','{"p":0,"q":1}'),{tipo:'caravana',p:0,q:1})
  for (const caso of ['{"p":1.1}', '{"q":null}', '{"q":"0"}','{"p":1e999}', '{"__proto__":{}}', 'alert(1)', '<iframe>', '{"html":"x"}', '[]']) {
    assert.equal(leerGrafica('caravana',caso),null)
  }
  const datos = {titulo:'Prueba', etiquetas:['A','B'], valores:[-1,1]}
  assert.deepEqual(leerGrafica('grafica',JSON.stringify(datos)),{tipo:'grafica',...datos})
  for (const mal of [{valores:[1]}, {valores:[1,'2']},{etiquetas:['A',false]},{html:'x'},{titulo:'a'.repeat(9000)}]) {
    assert.equal(leerGrafica('grafica',JSON.stringify({...datos,...mal})),null)
  }
})
test('Trabajos: un tope nulo o infinito muestra consumo sin porcentaje; el finito conserva «n de max»', async () => {
  const { textoTokensHoy, topeFinito } = await import('../../src/features/cabina/trabajos-modelo')
  for (const max of [null, Infinity, -Infinity, NaN, 0, -5, '3000000', undefined]) assert.equal(topeFinito(max), false, String(max))
  assert.equal(topeFinito(3_000_000), true)
  // JSON del motor: Infinity viaja como null.
  const { tokens } = JSON.parse(JSON.stringify({ tokens: { hoy: 1_250_000, max: Infinity, sinMedir: 0 } }))
  assert.equal(tokens.max, null)
  assert.equal(textoTokensHoy(tokens), '1.3 M consumidos · sin tope diario local')
  assert.equal(textoTokensHoy({ hoy: 42_000, max: null, sinMedir: 2 }), '42 mil consumidos · sin tope diario local · 2 sin medir')
  assert.equal(textoTokensHoy({ hoy: 1_250_000, max: 3_000_000, sinMedir: 0 }), '1.3 M de 3.0 M')
  assert.doesNotMatch(textoTokensHoy({ hoy: 5, max: null, sinMedir: 0 }), /%|de /)
})
