import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Schema, type Node as NodoPM } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import {
  ajustarLetra, ajustarPpm, avanzar, colorPorCaida, emparejarParrafos, EXT_LADO, extAudio, filtrarComandosGuion, fragmentoVisible, gestoTeleprompter,
  idVideo, mdCita, mmss, normalizarCurva, notasDe, ocultos, pxPorSegundo, radiografia, rangosPlegables, recortarBordes, reemplazosEnsayo, restante,
  retencionEn, retencionPorParrafo, teclaTeleprompter, textoDato, trozos, TROZO_MAX, urlEnsayo, valorDeEntrada, valorInicial,
} from '../../src/features/cabina/documento/notion/ui/f34/logica'
import { bloquesDe, buscarEn, textoDe, ubicarTramo } from '../../src/features/cabina/documento/notion/ui/f34/capas'
import { decoracionesPlegado, PLEGADO, siguientePlegado } from '../../src/features/cabina/documento/notion/ui/f34/plegado'
import { criticar } from '../../src/features/cabina/documento/notion/guion/critico'
import type { Tramo } from '../../src/features/cabina/documento/notion/guion/alinear'

// Esquema mínimo con la forma del editor: bloques de nivel superior con `mdId`.
const esquema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', attrs: { mdId: { default: null } } },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 }, mdId: { default: null } } },
    text: { group: 'inline' },
  },
})
type B = [tipo: 'p' | 1 | 2 | 3, texto: string, mdId?: string]
const hacerDoc = (bs: B[]): NodoPM => esquema.node('doc', null, bs.map(([t, x, id]) => (t === 'p'
  ? esquema.node('paragraph', { mdId: id ?? null }, x ? [esquema.text(x)] : [])
  : esquema.node('heading', { level: t, mdId: id ?? null }, x ? [esquema.text(x)] : []))))
const posDe = (doc: NodoPM, i: number) => bloquesDe(doc)[i].pos

// ── Teleprompter ──

test('teleprompter: velocidad en pasos de 10 dentro de 60 a 320 y letra en pasos de 4', () => {
  assert.equal(ajustarPpm(140, 1), 150)
  assert.equal(ajustarPpm(140, -3), 110)
  assert.equal(ajustarPpm(315, 1), 320)
  assert.equal(ajustarPpm(70, -5), 60)
  assert.equal(ajustarPpm(143, 0), 140)
  assert.equal(ajustarLetra(48, 1), 52)
  assert.equal(ajustarLetra(26, -1), 24)
  assert.equal(ajustarLetra(96, 3), 96)
})

test('teleprompter: px/s reparte la altura entre las palabras; avanzar no pasa del final', () => {
  // 150 ppm = 2.5 palabras/s; 1500 px / 300 palabras = 5 px por palabra → 12.5 px/s
  assert.equal(pxPorSegundo(150, 1500, 300), 12.5)
  assert.equal(pxPorSegundo(150, 1500, 0), 0)
  assert.equal(pxPorSegundo(150, 0, 300), 0)
  // al doble de velocidad, el doble de px/s
  assert.equal(pxPorSegundo(300, 1500, 300), 2 * pxPorSegundo(150, 1500, 300))
  assert.equal(avanzar(100, 2, 12.5, 1000), 125)
  assert.equal(avanzar(990, 2, 12.5, 1000), 1000)
  assert.equal(avanzar(100, -1, 12.5, 1000), 100)
  assert.equal(restante(500, 1000, 12.5), 40)
  assert.equal(restante(0, 1000, 0), Infinity)
})

test('teleprompter: teclas y gestos del teléfono', () => {
  assert.equal(teclaTeleprompter(' '), 'pausa')
  assert.equal(teclaTeleprompter('ArrowUp'), 'mas')
  assert.equal(teclaTeleprompter('-'), 'menos')
  assert.equal(teclaTeleprompter('m'), 'espejo')
  assert.equal(teclaTeleprompter('Escape'), 'salir')
  assert.equal(teclaTeleprompter('x'), null)
  assert.deepEqual(gestoTeleprompter(3, -4, 120), { accion: 'pausa' })
  assert.deepEqual(gestoTeleprompter(3, -4, 600), { accion: 'desplazar' })   // dejar el dedo quieto no pausa
  assert.deepEqual(gestoTeleprompter(85, 10, 250), { accion: 'velocidad', pasos: 2 })
  assert.deepEqual(gestoTeleprompter(-45, 5, 250), { accion: 'velocidad', pasos: -1 })
  assert.deepEqual(gestoTeleprompter(10, 120, 250), { accion: 'desplazar' })
})

// ── Plegado ──

test('plegado: cada título pliega hasta el siguiente de su nivel o mayor; un plegado dentro de otro no cambia nada', () => {
  const bs = [{ nivel: 1 }, { nivel: null }, { nivel: 2 }, { nivel: null }, { nivel: 3 }, { nivel: 1 }, { nivel: null }, { nivel: 2 }]
  const r = rangosPlegables(bs)
  assert.deepEqual([...r.entries()], [[0, [1, 5]], [2, [3, 5]], [5, [6, 8]]])   // el h3 del índice 4 no tiene nada debajo; el h2 final tampoco
  assert.deepEqual([...ocultos(bs, new Set([2]))], [3, 4])
  assert.deepEqual([...ocultos(bs, new Set([0]))], [1, 2, 3, 4])
  assert.deepEqual([...ocultos(bs, new Set([0, 2]))], [1, 2, 3, 4])
  assert.deepEqual([...ocultos(bs, new Set([4, 9]))], [])   // sin rango o inexistente: nada
})

test('plegado: solo vista (decoraciones), sigue al título al escribir y se suelta si el título se borra', () => {
  const doc = hacerDoc([[1, 'Gancho'], ['p', 'uno'], ['p', 'dos'], [1, 'Cierre'], ['p', 'tres']])
  const clases = { titulo: 't', oculto: 'o', triangulo: 'tri' }
  const h1 = posDe(doc, 0)
  const set = decoracionesPlegado(doc, new Set([h1]), clases, p => (p ? 'Desplegar' : 'Plegar'))
  const ocultas = set.find().filter(d => (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs?.class === 'o').map(d => d.from)
  assert.deepEqual(ocultas, [posDe(doc, 1), posDe(doc, 2)])
  const plegado = set.find(h1, h1 + doc.child(0).nodeSize).find(d => (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs?.['data-plegado'] === '')
  assert.ok(plegado, 'el título plegado lleva data-plegado')
  assert.equal(set.find().filter(d => (d as unknown as { type: { spec: { plegar?: number } } }).type.spec.plegar != null).length, 2, 'un triángulo por título con contenido')

  // Escribir antes del título lo mueve: lo plegado lo sigue
  let estado = EditorState.create({ doc })
  const tr1 = estado.tr.insertText('Muy ', h1 + 1)
  const tr0 = estado.tr.insertText('x', posDe(doc, 1) + 1)
  assert.deepEqual([...siguientePlegado(new Set([posDe(doc, 3)]), tr0, tr0.doc)], [posDe(doc, 3) + 1])
  assert.deepEqual([...siguientePlegado(new Set([h1]), tr1, tr1.doc)], [h1])
  // Convertir el título en párrafo lo suelta
  estado = estado.apply(estado.tr)
  const tr2 = estado.tr.setNodeMarkup(h1, esquema.nodes.paragraph)
  assert.deepEqual([...siguientePlegado(new Set([h1]), tr2, tr2.doc)], [])
  // Metas: alternar y todos
  const tr3 = estado.tr.setMeta(PLEGADO, { alternar: h1 })
  assert.deepEqual([...siguientePlegado(new Set(), tr3, tr3.doc)], [h1])
  assert.deepEqual([...siguientePlegado(new Set([h1]), tr3, tr3.doc)], [])
  const tr4 = estado.tr.setMeta(PLEGADO, { todos: true })
  assert.deepEqual([...siguientePlegado(new Set(), tr4, tr4.doc)], [h1, posDe(doc, 3)])
  // Plegar no toca el documento
  assert.equal(decoracionesPlegado(doc, new Set([h1]), clases, () => '').find().length > 0, true)
  assert.equal(doc.textContent, 'GanchounodosCierretres')
})

// ── Retención ──

test('retención: color por caída por minuto (<4 buena, ≤10 media, >10 mala) y «sin» sin dato', () => {
  assert.equal(colorPorCaida(0), 'buena')
  assert.equal(colorPorCaida(3.9), 'buena')
  assert.equal(colorPorCaida(4), 'media')
  assert.equal(colorPorCaida(10), 'media')
  assert.equal(colorPorCaida(10.1), 'mala')
  assert.equal(colorPorCaida(null), 'sin')
  assert.equal(colorPorCaida(Number.NaN), 'sin')
})

test('retención: curva en porcentaje → fracción, interpolación y color por párrafo', () => {
  assert.deepEqual(normalizarCurva([{ ratio: 1, retencion: 50 }, { ratio: 0, retencion: 100 }]), [{ ratio: 0, retencion: 1 }, { ratio: 1, retencion: 0.5 }])
  const curva = [{ ratio: 0, retencion: 1 }, { ratio: 0.5, retencion: 0.9 }, { ratio: 1, retencion: 0.5 }]
  assert.equal(retencionEn(curva, 0.25), 0.95)
  assert.equal(retencionEn(curva, 2), 0.5)
  assert.equal(retencionEn([], 0.5), null)
  const r = retencionPorParrafo([{ ratio: 0, retencion: 1 }, { ratio: 1, retencion: 0.95 }], 600, [
    { inicio: 0, fin: 300, cobertura: 1 },     // cae 2.5 pts en 5 min → 0.5/min: buena
    { inicio: 300, fin: 303, cobertura: 1 },   // 3 s: se mide como 10 s mínimo
    { inicio: null, fin: null, cobertura: 0 }, // no se dijo: sin barra
  ])
  assert.equal(r[0]!.color, 'buena')
  assert.ok(Math.abs(r[0]!.caida - 2.5) < 1e-9)
  assert.equal(r[1]!.color, 'buena')
  assert.equal(r[2], null)
  const fuerte = retencionPorParrafo(curva, 100, [{ inicio: 50, fin: 100, cobertura: 1 }])
  assert.equal(fuerte[0]!.color, 'mala')   // 40 pts en 50 s
  assert.deepEqual(retencionPorParrafo([], 100, [{ inicio: 0, fin: 10, cobertura: 1 }]), [null])   // sin curva: sin dato, nunca inventa
})

test('retención: id de video, marcas de tiempo y párrafos ⇄ bloques', () => {
  assert.equal(idVideo('https://www.youtube.com/watch?v=abcdefghijk&t=3'), 'abcdefghijk')
  assert.equal(idVideo('youtu.be/abcdefghijk'), 'abcdefghijk')
  assert.equal(idVideo('abcdefghijk'), 'abcdefghijk')
  assert.equal(idVideo('no es'), null)
  assert.equal(mmss(65), '1:05')
  assert.equal(mmss(3723), '1:02:03')
  assert.deepEqual(emparejarParrafos(['Hola  mundo', 'Otro', 'No está'], ['Gancho', 'Hola mundo', 'otro', 'Otro']), [1, 3, null])
})

// ── Crítico: avisos → su lugar en el editor ──

test('crítico: cada aviso cae sobre su texto visible en el editor, en la misma ocurrencia', () => {
  const md = '## Gancho\n\nHola. En este video te voy a mostrar el truco.\n\n## Cierre\n\nEn resumen, eso es **todo**.\n'
  const doc = hacerDoc([[2, 'Gancho'], ['p', 'Hola. En este video te voy a mostrar el truco.'], [2, 'Cierre'], ['p', 'En resumen, eso es todo.']])
  const avisos = criticar(md).filter(a => a.regla === 'anuncia' || a.regla === 'resumen')
  assert.ok(avisos.length >= 2)
  for (const a of avisos) {
    const r = ubicarTramo(doc, md, a)
    assert.ok(r, `ubica ${a.regla}`)
    const visto = doc.textBetween(r!.from, r!.to)
    assert.equal(visto.toLowerCase(), fragmentoVisible(md, a.desde, a.hasta).texto.toLowerCase())
    const bloque = bloquesDe(doc).find(b => r!.from > b.pos && r!.to < b.pos + b.nodo.nodeSize)!
    assert.equal(bloque.i, a.regla === 'anuncia' ? 1 : 3)
  }
  // Misma frase dos veces: el aviso de la segunda cae en la segunda
  const md2 = 'te voy a mostrar esto\n\ny luego te voy a mostrar aquello'
  const doc2 = hacerDoc([['p', 'te voy a mostrar esto'], ['p', 'y luego te voy a mostrar aquello']])
  const desde = md2.lastIndexOf('te voy a mostrar')
  const r2 = ubicarTramo(doc2, md2, { desde, hasta: desde + 'te voy a mostrar'.length })!
  assert.ok(r2.from > posDe(doc2, 1))
  // Texto que ya no está: null; marcas del .md fuera
  assert.equal(ubicarTramo(doc2, 'otra cosa', { desde: 0, hasta: 9 }), null)
  assert.deepEqual(fragmentoVisible('## **Cierre**:\n', 0, 14), { texto: 'Cierre', antes: 0 })
})

test('capas: texto por bloque, mdId y búsqueda sin distinguir mayúsculas', () => {
  const doc = hacerDoc([[1, 'Título', 'b0'], ['p', 'Hola Hola hola'], ['p', '']])
  const bs = bloquesDe(doc)
  assert.deepEqual(bs.map(b => [b.i, b.mdId]), [[0, 'b0'], [1, null], [2, null]])
  assert.equal(textoDe(bs[1].nodo), 'Hola Hola hola')
  const hay = buscarEn(doc, 'HOLA')
  assert.equal(hay.length, 3)
  assert.deepEqual(hay.map(h => doc.textBetween(h.from, h.to)), ['Hola', 'Hola', 'hola'])
  assert.deepEqual(buscarEn(doc, ''), [])
})

// ── Ensayo ──

test('ensayo: trozos de ≤ 20 MB y URLs de la subida', () => {
  assert.deepEqual(trozos(0), [])
  assert.deepEqual(trozos(5), [[0, 5]])
  const t = trozos(45 * 1024 * 1024)
  assert.equal(t.length, 3)
  assert.ok(t.every(([a, b]) => b - a <= TROZO_MAX))
  assert.equal(t[2][1], 45 * 1024 * 1024)
  const una = new URL(urlEnsayo('/g/guion.md', 'm4a', 0, 1, null, 0), 'http://x')
  assert.equal(una.searchParams.get('ext'), 'm4a')
  assert.equal(una.searchParams.get('fin'), '1')
  const medio = new URL(urlEnsayo('/g/guion.md', 'm4a', 1, 3, 'ensayo-1.m4a', 20), 'http://x')
  assert.deepEqual([medio.searchParams.get('subida'), medio.searchParams.get('offset'), medio.searchParams.get('fin'), medio.searchParams.get('ext')], ['ensayo-1.m4a', '20', null, null])
  assert.equal(new URL(urlEnsayo('/g/guion.md', 'm4a', 2, 3, 'ensayo-1.m4a', 40), 'http://x').searchParams.get('fin'), '1')
  assert.equal(extAudio('toma.MP3'), 'mp3')
  assert.equal(extAudio('blob', 'audio/webm;codecs=opus'), 'webm')
  assert.equal(extAudio('blob'), 'm4a')
})

test('ensayo: «Traer al texto» reemplaza solo el tramo omitido junto a lo improvisado, o lo inserta en su sitio', () => {
  const parrafo = 'Esto es muy fácil de hacer.'
  const tramos: Tramo[] = [{ tipo: 'igual', texto: 'Esto es' }, { tipo: 'omitido', texto: 'muy fácil' }, { tipo: 'improvisado', texto: 'súper sencillo' }, { tipo: 'igual', texto: 'de hacer.' }]
  const r = reemplazosEnsayo(parrafo, tramos)
  assert.deepEqual([...r.keys()], [2])
  const x = r.get(2)!
  assert.equal(parrafo.slice(0, x.desde) + x.texto + parrafo.slice(x.hasta), 'Esto es súper sencillo de hacer.')
  // Improvisado sin omitido al lado: se inserta en su sitio, sin tocar lo demás
  const t2: Tramo[] = [{ tipo: 'igual', texto: 'Esto es' }, { tipo: 'improvisado', texto: 'de verdad' }, { tipo: 'igual', texto: 'muy fácil de hacer.' }]
  const y = reemplazosEnsayo(parrafo, t2).get(1)!
  assert.equal(parrafo.slice(0, y.desde) + y.texto + parrafo.slice(y.hasta), 'Esto es de verdad muy fácil de hacer.')
  // Lo improvisado en los bordes es del párrafo vecino
  assert.deepEqual(recortarBordes([{ tipo: 'improvisado', texto: 'a' }, { tipo: 'igual', texto: 'b' }, { tipo: 'improvisado', texto: 'c' }]), [{ tipo: 'igual', texto: 'b' }])
})

// ── Radiografía ──

test('radiografía: sin secciones en el guion, los 8 tiempos caen en las marcas de la plantilla', () => {
  const segs = Array.from({ length: 60 }, (_, i) => ({ inicio: i * 10, fin: i * 10 + 10, texto: `s${i}` }))
  const c = radiografia(segs, [], 0)
  assert.deepEqual(c.map(x => x.id), ['gancho', 'historia', 'prueba', 'cuerpo', 'cta', 'matiz', 'numeros', 'cierre'])
  assert.deepEqual(c.slice(0, 3).map(x => [x.inicio, x.fin]), [[0, 20], [20, 90], [90, 108]])
  assert.ok(c.every(x => x.origen === 'plantilla'))
  assert.equal(c[0].texto, 's0 s1')
  assert.equal(c[7].fin, 600)
  assert.deepEqual(radiografia([], [], 0), [])
  // Con el gancho del guion al 0 % y el cierre al 50 %, el del referente empieza a la mitad
  const g = radiografia(segs, [{ id: 'gancho', linea: 1, desde: 0, hasta: 1, palabras: 10, palabrasAntes: 0 }, { id: 'cierre', linea: 9, desde: 0, hasta: 1, palabras: 10, palabrasAntes: 50 }], 100)
  assert.equal(g.find(x => x.id === 'cierre')!.inicio, 300)
  assert.equal(g.find(x => x.id === 'cierre')!.origen, 'guion')
})

// ── /cita, /dato, enlaces y propiedades ──

test('comandos del guion: filtro, cita textual con su fuente y dato con su fecha', () => {
  assert.deepEqual(filtrarComandosGuion(''), ['cita', 'dato'])
  assert.deepEqual(filtrarComandosGuion('cit'), ['cita'])
  assert.deepEqual(filtrarComandosGuion('ci'), ['cita', 'dato'])   // «cifra»
  assert.deepEqual(filtrarComandosGuion('Número'), ['dato'])
  assert.deepEqual(filtrarComandosGuion('tabla'), [])
  assert.equal(mdCita('  «Nunca en mi vida\n voy a tirar la toalla.»  ', '.claude/diario/2026-10-01.md#12', '2026-10-01'), '> «Nunca en mi vida voy a tirar la toalla.» · .claude/diario/2026-10-01.md#12 (2026-10-01)')
  assert.equal(mdCita('Hola', 'x.md#1', null), '> «Hola» · x.md#1')
  assert.equal(textoDato({ valor: 1234.4, unidad: 'vistas', ventana: 30, fecha: '2026-12-07T10:00:00Z' }), '1,234 vistas (30 d, 2026-12-07)')
  assert.equal(textoDato({ valor: 2.5, unidad: 'numero', ventana: 7, fecha: '2026-12-01' }), '2.5 (7 d, 2026-12-01)')
})

test('enlaces y propiedades: notas por nombre, transcripts al lado y valores por tipo', () => {
  const res = [{ ruta: 'a/Plan.md', tipo: 'archivo' }, { ruta: 'b/plan.md', tipo: 'archivo' }, { ruta: 'c', tipo: 'carpeta' }, { ruta: 'd/video.srt', tipo: 'archivo' }, { ruta: 'e/x.png', tipo: 'archivo' }]
  assert.deepEqual(notasDe(res), [{ ruta: 'a/Plan.md', nombre: 'Plan' }])
  assert.deepEqual(notasDe(res, 8, EXT_LADO).map(n => n.nombre), ['Plan', 'plan', 'video.srt'])   // al lado: cada archivo cuenta
  assert.equal(valorDeEntrada('numero', '3,5'), 3.5)
  assert.equal(valorDeEntrada('numero', 'tres'), null)
  assert.deepEqual(valorDeEntrada('lista', 'a, b,,c'), ['a', 'b', 'c'])
  assert.equal(valorDeEntrada('fecha', '7 dic'), null)
  assert.equal(valorDeEntrada('booleano', 'true'), true)
  assert.equal(valorInicial('fecha', '2026-12-07'), '2026-12-07')
  assert.deepEqual(valorInicial('lista', 'x'), [])
})
