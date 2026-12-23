import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

const leer = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8')
const css = leer('src/app/globals.css')

const lum = (hex: string) => {
  const c = [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('la actividad de agentes solo respira en opacidad: no escala ni proyecta ondas en cabecera, equipo, ficha y delegación', () => {
  const panel = leer('src/features/cabina/panel/panel.module.css')
  const tablero = leer('src/features/cabina/panel/tablero.module.css')
  const fila = leer('src/features/cabina/panel/TableroAgentes.tsx')
  assert.match(fila, /<Bot className=\{t\.agenteActivo\}/)
  assert.match(fila, /s\.puntoVivo/)
  assert.match(leer('src/features/cabina/panel/AgentesTrabajando.tsx'), /s\.puntoVivo/)
  assert.doesNotMatch(leer('src/features/cabina/panel/Taller.tsx'), /agentes? trabajando'/)
  assert.match(leer('src/features/cabina/panel/InternaDetalle.tsx'), /esAgente \? s\.puntoVivo/)
  assert.match(leer('src/features/chat/components/AgentTaskCard.tsx'), /--actividad-agente/)
  for (const [hoja, selector] of [[panel, '.puntoVivo'], [tablero, '.agenteActivo'], [tablero, '.hijoPunto'],
    [leer('src/features/chat/components/herramientas.module.css'), ".puntoEstado[data-estado='corriendo']"]]) {
    const reglas = hoja.split('}').filter(r => r.includes(selector)).join('}')
    assert.ok(reglas, selector)
    if (selector !== '.hijoPunto') assert.match(reglas, /var\(--actividad-agente\)/)
    // 21 dic 2026 (Daniel: que respiren «de la misma forma que parpadea el punto amarillo»): el único movimiento permitido es
    // el pulso de opacidad compartido (ficha-agente.test.ts lo mide); ni escala, ni ondas, ni pseudo-elementos.
    const sinPulso = reglas.replace(/animation: (?:pulsoAgente var\(--pulso-agente-ritmo, 2\.4s\) ease-in-out infinite|none);/g, '')
    assert.doesNotMatch(sinPulso, /animation|transform|scale|shadow|::before|::after/)
  }
})

test('el ámbar conserva contraste gráfico de al menos 3:1 en ambas paletas', () => {
  const lenguaje = leer('src/app/lenguaje.css')
  assert.match(css, /--actividad-agente: var\(--l-ambar-5, var\(--gold-dark\)\)/)
  assert.match(css, /--actividad-agente: var\(--l-ambar-2, var\(--gold-bright\)\)/)
  function color(token: string) {
    const valor = new RegExp(token + ': (#[0-9a-f]{6})').exec(css + lenguaje)?.[1]
    assert.ok(valor, token)
    return valor
  }
  for (const token of ['--gold-dark', '--l-ambar-5']) {
    for (const fondo of ['#ffffff', '#f4f4f5']) assert.ok(contraste(color(token), fondo) >= 3, token)
  }
  for (const token of ['--gold-bright', '--l-ambar-2']) {
    for (const fondo of ['#141418', '#09090b', '#18181b']) assert.ok(contraste(color(token), fondo) >= 3, token)
  }
})
