import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Window } from 'happy-dom'
import { Editor } from '@tiptap/core'
import { nucleo, propuestas, sugerencias } from '../../src/features/cabina/documento/notion/markdown'
import { bloquesCambiados, esDeBloques } from '../../src/features/cabina/documento/notion/externo'
import { esRefCommit, historialGit, versionEn } from '../../src/lib/cabina/documento-git'

const ventana = new Window({ url: 'http://localhost/' }) as unknown as Record<string, unknown>
for (const k of ['window', 'document', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'Text', 'DocumentFragment', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  const v = ventana[k]
  Object.defineProperty(globalThis, k, { value: k === 'window' ? ventana : typeof v === 'function' && /^[a-z]/.test(k) ? (v as (...a: unknown[]) => unknown).bind(ventana) : v, configurable: true, writable: true })
}

const o = { carpeta: '/tmp/guion', urlImagen: (p: string) => p }

const DOC = `---
tipo: guion
---
# Guion de Fulano

Primer párrafo {++con algo nuevo++}{>>Levy: suena más cercano<<} y {--esto sobra--} al final.

Segundo párrafo con {~~palabra vieja~>palabra nueva~~}{>>Levy: más claro<<} en medio.

Párrafo que se propone cambiar.

> [!propuesta] Más corto y directo
> Párrafo propuesto.

Párrafo intacto del final.
`

const lineasDistintas = (a: string, b: string) => {
  const x = a.split('\n'), y = b.split('\n')
  const d: string[] = []
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) d.push(`${x[i]} → ${y[i]}`)
  return d
}

function abrir(md: string) {
  const c = nucleo.cargar(md, o)
  const editor = new Editor({ extensions: nucleo.extensiones(o), content: c.doc })
  return { c, editor, guardar: () => nucleo.guardar(editor.getJSON(), c, o) }
}

test('sugerencias: ida y vuelta byte a byte y lista pura', () => {
  const { c, editor, guardar } = abrir(DOC)
  assert.equal(nucleo.guardar(c.doc, c, o), DOC)
  assert.equal(guardar(), DOC)
  const lista = sugerencias(editor.getJSON())
  assert.deepEqual(lista.map(s => [s.tipo, s.viejo, s.nuevo, s.autor, s.porque, s.bloque]), [
    ['inserta', '', 'con algo nuevo', 'Levy', 'suena más cercano', 1],
    ['borra', 'esto sobra', '', null, null, 1],
    ['cambia', 'palabra vieja', 'palabra nueva', 'Levy', 'más claro', 2],
  ])
  editor.destroy()
})

test('sugerencias: aceptar o rechazar cambia solo su bloque', () => {
  const { editor, guardar } = abrir(DOC)
  const [ins, bor, cam] = sugerencias(editor.getJSON())
  assert.ok(editor.commands.aceptarSugerencia(ins.id))
  assert.deepEqual(lineasDistintas(DOC, guardar()), ['Primer párrafo {++con algo nuevo++}{>>Levy: suena más cercano<<} y {--esto sobra--} al final. → Primer párrafo con algo nuevo y {--esto sobra--} al final.'])
  assert.ok(editor.commands.rechazarSugerencia(bor.id))
  assert.ok(editor.commands.aceptarSugerencia(cam.id))
  assert.deepEqual(lineasDistintas(DOC, guardar()), [
    'Primer párrafo {++con algo nuevo++}{>>Levy: suena más cercano<<} y {--esto sobra--} al final. → Primer párrafo con algo nuevo y esto sobra al final.',
    'Segundo párrafo con {~~palabra vieja~>palabra nueva~~}{>>Levy: más claro<<} en medio. → Segundo párrafo con palabra nueva en medio.',
  ])
  assert.equal(sugerencias(editor.getJSON()).length, 0)
  editor.destroy()
})

test('sugerencias: aceptarTodas y rechazar un cambio', () => {
  const a = abrir(DOC)
  assert.ok(a.editor.commands.aceptarTodas())
  assert.match(a.guardar(), /^Primer párrafo con algo nuevo y  al final\.$/m)
  const b = abrir(DOC)
  const cam = sugerencias(b.editor.getJSON()).find(s => s.tipo === 'cambia')!
  b.editor.commands.rechazarSugerencia(cam.id)
  assert.match(b.guardar(), /^Segundo párrafo con palabra vieja en medio\.$/m)
  a.editor.destroy(); b.editor.destroy()
})

test('sugerencias: una inserción nueva se escribe en CriticMarkup', () => {
  const { editor, guardar } = abrir('Hola mundo.\n')
  editor.chain().setTextSelection(6).insertContent({ type: 'text', text: 'gran ', marks: [{ type: 'sugInserta', attrs: { id: 'x1', autor: 'Levy', porque: 'énfasis' } }] }).run()
  assert.equal(guardar(), 'Hola {++gran++}{>>Levy: énfasis<<} mundo.\n')
  editor.destroy()
})

test('propuestas: lista pura, aceptar, descartar y mezclar', () => {
  const a = abrir(DOC)
  const [p] = propuestas(a.editor.getJSON())
  assert.equal(p.original, 'Párrafo que se propone cambiar.')
  assert.equal(p.alternativa, 'Párrafo propuesto.')
  assert.equal(p.porque, 'Más corto y directo')
  assert.ok(a.editor.commands.aceptarPropuesta(p.id))
  assert.equal(a.guardar(), DOC.replace('Párrafo que se propone cambiar.\n\n> [!propuesta] Más corto y directo\n> Párrafo propuesto.', 'Párrafo propuesto.'))
  assert.equal(propuestas(a.editor.getJSON()).length, 0)

  const b = abrir(DOC)
  assert.ok(b.editor.commands.descartarPropuesta(propuestas(b.editor.getJSON())[0].id))
  assert.equal(b.guardar(), DOC.replace('\n\n> [!propuesta] Más corto y directo\n> Párrafo propuesto.', ''))

  const c = abrir(DOC)
  assert.ok(c.editor.commands.mezclarPropuesta(propuestas(c.editor.getJSON())[0].id, 'Párrafo **mezclado** de los dos.'))
  assert.equal(c.guardar(), DOC.replace('Párrafo que se propone cambiar.\n\n> [!propuesta] Más corto y directo\n> Párrafo propuesto.', 'Párrafo **mezclado** de los dos.'))
  a.editor.destroy(); b.editor.destroy(); c.editor.destroy()
})

test('externo: qué bloques cambiaron y sus prefijos de mdId', () => {
  const despues = DOC.replace('Párrafo intacto del final.', 'Párrafo intacto del final, editado por Levy.').replace('# Guion de Fulano\n', '# Guion de Fulano\n\nBloque nuevo arriba.\n')
  const r = bloquesCambiados(DOC, despues)
  assert.deepEqual(r.indices, [1, 6])
  assert.equal(r.borrados, 1)
  assert.equal(r.frontmatter, false)
  const c = nucleo.cargar(despues, o)
  const marcados = (c.doc.content ?? []).filter(n => esDeBloques(n.attrs?.mdId, r.prefijos)).map(n => n.content?.[0]?.text)
  assert.deepEqual(marcados, ['Bloque nuevo arriba.', 'Párrafo intacto del final, editado por Levy.'])
  assert.deepEqual(bloquesCambiados(DOC, DOC).indices, [])
})

test('historial por git: log --follow y versión en un sha', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'notion-historial-'))
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=Fulano', '-c', 'user.email=fulano@ejemplo.test', ...a], { encoding: 'utf8' })
  git('init', '-q')
  const f = path.join(dir, 'guion.md')
  writeFileSync(f, 'uno\n'); git('add', '.'); git('commit', '-qm', 'primero')
  writeFileSync(f, 'dos\n'); git('commit', '-qam', 'segundo')
  return historialGit(f).then(async commits => {
    assert.deepEqual(commits.map(c => [c.mensaje, c.autor]), [['segundo', 'Fulano'], ['primero', 'Fulano']])
    assert.match(commits[0].sha, /^[0-9a-f]{40}$/)
    assert.equal(await versionEn(f, commits[1].sha.slice(0, 7)), 'uno\n')
    assert.equal(await versionEn(f, 'HEAD'), 'dos\n')
    assert.equal(await versionEn(f, 'HEAD~1; rm -rf /'), null)
    assert.ok(esRefCommit('abc1234') && !esRefCommit('abc12') && !esRefCommit('../x'))
    assert.deepEqual(await historialGit(path.join(tmpdir(), 'no-existe-en-git.md')), [])
  })
})
