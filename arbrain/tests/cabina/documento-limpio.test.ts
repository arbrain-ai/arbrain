import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { calloutsALectura, imagenesRelativas, textoLimpio } from '../../src/features/cabina/documento/limpio'

const GUION = `---
tipo: guion
---
# Guion · Algo

> [!levy] Notas
> Se graba el martes. Mis notas van aparte.
seguía la cita sin «>»

## 1. Título y miniatura

| # | Título |
|---|---|
| 1 | Uno |

![B](thumbnails/B.png)

- [ ] Casilla
  sigue la casilla
- Punto

  otro párrafo del punto

**Gancho**

No necesitas más **Agentes IA**, necesitas un [cerebro](https://x.y) artificial.
Segunda línea del mismo párrafo.

\`\`\`
código fuera
\`\`\`

<!-- comentario -->
---
¿Cuáles son esos principios?
`

test('limpio: deja solo la prosa suelta, sin estructura ni notas de Levy', () => {
  const t = textoLimpio(GUION)
  assert.equal(t, 'No necesitas más Agentes IA, necesitas un cerebro artificial.\nSegunda línea del mismo párrafo.\n\n¿Cuáles son esos principios?')
  for (const x of ['Levy', '|', '![', 'Casilla', 'Gancho', 'código', 'comentario', 'tipo:', 'otro párrafo']) assert.ok(!t.includes(x), x)
})

test('limpio: una plantilla sin texto de Daniel queda vacía', () => {
  assert.equal(textoLimpio('# T\n\n> [!levy]\n> Escribe aquí tu gancho.\n\n## 2\n\n1. Uno\n2. Dos\n'), '')
})

test('callouts: `> [!levy] título` se lee como cita con rótulo', () => {
  assert.equal(calloutsALectura('> [!levy] Para la cercanía\n> texto'), '> **Levy · Para la cercanía**\n> texto')
  assert.equal(calloutsALectura('> [!levy]\n> texto'), '> **Levy**\n> texto')
})

test('imágenes relativas: desde la carpeta del archivo; absolutas y remotas intactas', () => {
  const ruta = '/Users/x/p/video/script.md'
  assert.equal(imagenesRelativas('![a](thumbnails/B.png)', ruta), '![a](/Users/x/p/video/thumbnails/B.png)')
  assert.equal(imagenesRelativas('![a](./B.png "t")', ruta), '![a](/Users/x/p/video/B.png "t")')
  assert.equal(imagenesRelativas('![a](../otra/B.png)', ruta), '![a](/Users/x/p/otra/B.png)')
  assert.equal(imagenesRelativas('![a](<mis fotos/B.png>)', ruta), '![a](</Users/x/p/video/mis fotos/B.png>)')
  for (const s of ['![a](/Users/x/B.png)', '![a](https://x.y/B.png)', '![a](data:image/png;base64,AA)']) assert.equal(imagenesRelativas(s, ruta), s)
})
