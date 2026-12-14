import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import type { JSONContent } from '@tiptap/core'
import { nucleo } from '../../src/features/cabina/documento/notion/markdown'
import { urlDeImagen } from '../../src/features/cabina/documento/notion/extensiones/imagen'

// El HTML en línea (`<u>`, `<mark>`) se lee con el DOM, como en el navegador.
const ventana = new Window({ url: 'http://localhost/' }) as unknown as Record<string, unknown>
for (const k of ['window', 'document', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'Text', 'DocumentFragment']) {
  Object.defineProperty(globalThis, k, { value: k === 'window' ? ventana : ventana[k], configurable: true, writable: true })
}

const o = { carpeta: '/tmp/guion', urlImagen: (p: string) => `/api/local-image?path=${encodeURIComponent(p)}` }

const GUION = `---
tipo: guion
titulo: Prueba
---

# Guion · Algo

> [!levy]
> Se graba el martes. Fulano decide lo que dice a cámara.

## 1. Título y miniatura

> [!levy] Notas para la cercanía
> - Uno, con **negritas**.
> - Dos, con \`código\`.
>
> ![Miniatura B](thumbnails/B.png)

| # | Título | Por qué |
|---|---|---|
| 1 | Uno | Corto |
| 2 | Dos | Largo |

### 1b. Casillas

- [ ] Casilla abierta
- [x] Casilla hecha

![Portada](img/portada.png)

Un párrafo con ==resaltado== y <u>subrayado</u> de Fulano.


Otro párrafo tras dos líneas en blanco.
Segunda línea del mismo párrafo.

\`\`\`ts
const x = 1
\`\`\`

<!-- comentario que no se toca -->

Último párrafo.
`

/** Pos al final del texto del primer bloque de texto que contenga `aguja`. */
function posFinal(doc: JSONContent, aguja: string): number[] | null {
  const ruta: number[] = []
  const buscar = (n: JSONContent): boolean => {
    if (n.type === 'paragraph' && (n.content ?? []).some(t => t.text?.includes(aguja))) return true
    return (n.content ?? []).some((h, i) => { ruta.push(i); if (buscar(h)) return true; ruta.pop(); return false })
  }
  return buscar(doc) ? ruta : null
}

/** Añade `extra` al final del párrafo que contiene `aguja` (sin tocar ids): la edición mínima del editor. */
function editar(doc: JSONContent, aguja: string, extra: string): JSONContent {
  const copia = structuredClone(doc)
  const ruta = posFinal(copia, aguja)
  assert.ok(ruta, `no encontré «${aguja}»`)
  let n = copia
  for (const i of ruta) n = n.content![i]
  const textos = n.content!
  textos.push({ type: 'text', text: extra })
  return copia
}

const lineasDistintas = (a: string, b: string) => {
  const x = a.split('\n'), y = b.split('\n')
  const d: string[] = []
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) d.push(`${i + 1}: ${x[i]} → ${y[i]}`)
  return d
}

test('notion: cargar y guardar sin editar deja los bytes iguales', () => {
  const c = nucleo.cargar(GUION, o)
  assert.equal(c.frontmatter, '---\ntipo: guion\ntitulo: Prueba\n---\n')
  assert.equal(nucleo.guardar(c.doc, c, o), GUION)
  const tipos = (c.doc.content ?? []).map(n => n.type)
  for (const t of ['heading', 'callout', 'table', 'taskList', 'image', 'codeBlock', 'mdCrudo']) assert.ok(tipos.includes(t), `falta ${t}`)
  assert.ok((c.doc.content ?? []).every(n => typeof n.attrs?.mdId === 'string'))
  // Sin salto final también se respeta.
  const sinSalto = GUION.trimEnd()
  const c2 = nucleo.cargar(sinSalto, o)
  assert.equal(nucleo.guardar(c2.doc, c2, o), sinSalto)
})

test('notion: callout, resaltado y subrayado se leen como nodos y marcas', () => {
  const c = nucleo.cargar(GUION, o)
  const callouts = (c.doc.content ?? []).filter(n => n.type === 'callout')
  assert.equal(callouts[0].attrs?.tipo, 'levy')
  assert.equal(callouts[1].attrs?.titulo, 'Notas para la cercanía')
  assert.deepEqual(callouts[1].content?.map(n => n.type), ['bulletList', 'image'])
  const p = (c.doc.content ?? []).find(n => n.type === 'paragraph' && JSON.stringify(n).includes('resaltado'))!
  const marcas = (p.content ?? []).flatMap(t => (t.marks ?? []).map(m => m.type))
  assert.ok(marcas.includes('highlight') && marcas.includes('underline'), JSON.stringify(p))
})

test('notion: editar un párrafo cambia solo ese párrafo', () => {
  const c = nucleo.cargar(GUION, o)
  const out = nucleo.guardar(editar(c.doc, 'Otro párrafo', ' Y más.'), c, o)
  assert.deepEqual(lineasDistintas(GUION, out), ['35: Segunda línea del mismo párrafo. → Segunda línea del mismo párrafo. Y más.'])
})

test('notion: editar dentro de un callout cambia solo esa línea y sigue `> [!levy]`', () => {
  const c = nucleo.cargar(GUION, o)
  const out = nucleo.guardar(editar(c.doc, 'Se graba el martes', ' Editado.'), c, o)
  assert.deepEqual(lineasDistintas(GUION, out), ['9: > Se graba el martes. Fulano decide lo que dice a cámara. → > Se graba el martes. Fulano decide lo que dice a cámara. Editado.'])
  assert.match(out, /^> \[!levy\]$/m)
  // Y en el callout con título, lista e imagen.
  const out2 = nucleo.guardar(editar(c.doc, 'Uno, con', ' Más.'), c, o)
  assert.deepEqual(lineasDistintas(GUION, out2), ['14: > - Uno, con **negritas**. → > - Uno, con **negritas**. Más.'])
})

test('notion: mover un bloque conserva su texto', () => {
  const c = nucleo.cargar(GUION, o)
  const doc = structuredClone(c.doc)
  const hijos = doc.content!
  const iTabla = hijos.findIndex(n => n.type === 'table')
  const [tabla] = hijos.splice(iTabla, 1)
  hijos.push(tabla)
  const out = nucleo.guardar(doc, c, o)
  const textoTabla = '| # | Título | Por qué |\n|---|---|---|\n| 1 | Uno | Corto |\n| 2 | Dos | Largo |'
  assert.ok(out.endsWith(`Último párrafo.\n\n${textoTabla}\n`), out.slice(-200))
  assert.equal(out.split(textoTabla).length, 2)
  assert.equal(out.replace(`\n\n${textoTabla}`, ''), GUION.replace(`${textoTabla}\n\n`, ''))
})

test('notion: un bloque copiado (mismo mdId) se escribe como nuevo y el original no se mueve', () => {
  const c = nucleo.cargar(GUION, o)
  const doc = structuredClone(c.doc)
  const ultimo = doc.content!.at(-1)!
  doc.content!.splice(1, 0, structuredClone(ultimo))
  const out = nucleo.guardar(doc, c, o)
  assert.equal(out, GUION.replace('# Guion · Algo\n', '# Guion · Algo\n\nÚltimo párrafo.\n'))
})

test('notion: callout nuevo y resaltado de color se escriben como el contrato', () => {
  const c = nucleo.cargar(GUION, o)
  const doc = structuredClone(c.doc)
  doc.content!.push(
    { type: 'callout', attrs: { tipo: 'levy', titulo: '' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nota nueva.' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'punto' }] }] }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'verde', marks: [{ type: 'highlight', attrs: { color: 'verde' } }] }, { type: 'text', text: ' y ' }, { type: 'text', text: 'amarillo', marks: [{ type: 'highlight', attrs: { color: 'amarillo' } }] }, { type: 'text', text: ' y ' }, { type: 'text', text: 'sub', marks: [{ type: 'underline' }] }] },
    { type: 'paragraph' },
  )
  const out = nucleo.guardar(doc, c, o)
  assert.ok(out.startsWith(GUION.trimEnd()))
  assert.equal(out.slice(GUION.trimEnd().length), '\n\n> [!levy]\n> Nota nueva.\n>\n> - punto\n\n<mark data-color="verde">verde</mark> y ==amarillo== y <u>sub</u>\n')
  // Y lo escrito se vuelve a leer igual.
  const otra = nucleo.cargar(out, o)
  assert.equal(nucleo.guardar(otra.doc, otra, o), out)
  const p = (otra.doc.content ?? []).at(-1)!
  assert.deepEqual(p.content?.[0].marks?.map(m => [m.type, m.attrs?.color]), [['highlight', 'verde']])
})

test('notion: fragmento e imágenes relativas', () => {
  const nodos = nucleo.fragmento('> [!nota] Ojo\n> hola\n\n- [ ] tarea', o)
  assert.deepEqual(nodos.map(n => n.type), ['callout', 'taskList'])
  assert.equal(urlDeImagen('thumbnails/B 1.png', o), '/api/local-image?path=' + encodeURIComponent('/tmp/guion/thumbnails/B 1.png'))
  assert.equal(urlDeImagen('https://x.y/a.png', o), 'https://x.y/a.png')
  assert.equal(urlDeImagen('/Users/x/a.png', o), '/api/local-image?path=' + encodeURIComponent('/Users/x/a.png'))
  const c = nucleo.cargar(GUION, o)
  const img = (c.doc.content ?? []).find(n => n.type === 'image')!
  assert.equal(img.attrs?.src, 'img/portada.png')
})

const REAL = '/tmp/visor-limpio/video/script.md'
test('notion: guion real (copia en /tmp) sin editar y con un párrafo editado', { skip: !existsSync(REAL) && 'no hay copia del guion real' }, () => {
  const src = readFileSync(REAL, 'utf8')
  const c = nucleo.cargar(src, o)
  assert.equal(nucleo.guardar(c.doc, c, o), src)
  const p = (c.doc.content ?? []).find(n => n.type === 'paragraph' && (n.content ?? []).length === 1 && n.content![0].type === 'text' && !n.content![0].marks)
  assert.ok(p, 'sin párrafo simple en el guion')
  const aguja = p.content![0].text!.slice(0, 20)
  const out = nucleo.guardar(editar(c.doc, aguja, ' Y son tres.'), c, o)
  const d = lineasDistintas(src, out)
  assert.equal(d.length, 1, d.join('\n'))
  assert.ok(d[0].endsWith(' Y son tres.'))
  // Dentro de cada callout: solo cambia la línea editada.
  for (const callout of (c.doc.content ?? []).filter(n => n.type === 'callout')) {
    const par = callout.content?.find(n => n.type === 'paragraph' && n.content?.[0]?.text)
    if (!par) continue
    const out2 = nucleo.guardar(editar(c.doc, par.content![0].text!.slice(0, 25), ' Editado.'), c, o)
    const d2 = lineasDistintas(src, out2)
    assert.equal(d2.length, 1, d2.join('\n'))
  }
})
