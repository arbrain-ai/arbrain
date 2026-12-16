import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { enlaces, enlazaA, nombreNota, resolverNota } from '../../src/features/cabina/documento/notion/wikilinks'
import { detectar, leerPropiedades, ponerPropiedad, quitarPropiedad, renombrarPropiedad } from '../../src/features/cabina/documento/notion/frontmatter-props'
import { bloques, documentoXml, enLinea, mdADocx } from '../../src/features/cabina/documento/notion/exportar-docx'
import { criticar, secciones } from '../../src/features/cabina/documento/notion/guion/critico'
import { alinear, diferencias, parsearSrt, parsearTranscriptIntel, parsearTranscriptJson, segmentosDe, segmentosDePalabras, textoEntre } from '../../src/features/cabina/documento/notion/guion/alinear'
import { fechaDeRuta, fraseCon, valorDeDatos } from '../../src/features/cabina/documento/notion/guion/fuentes'
import { entrantes, salientes } from '../../src/lib/cabina/documento-enlaces'
import { abrirEnsayo, buscarCitas, cerrarEnsayo, esNombreEnsayo, estadoEnsayo, seguirEnsayo, transcriptPropio, ultimaJson } from '../../src/lib/cabina/guion-servidor'

const tmp = (p: string) => realpathSync(mkdtempSync(path.join(tmpdir(), p)))

// ── Fase 3 · wikilinks ──

test('enlaces: nota, alias, sección y alias escapado en tabla; ignora código y embebidos', () => {
  const md = 'Ver [[Plan de Fulano]] y [[notas/Ideas|las ideas]].\nTambién [[Guion#Gancho]] y [[#Cierre]].\n`[[no cuenta]]` ![[foto.png]]\n```\n[[tampoco]]\n```\n| a | [[Tabla\\|alias]] |'
  const e = enlaces(md)
  assert.deepEqual(e.map(x => [x.nota, x.seccion ?? null, x.alias ?? null, x.linea]), [
    ['Plan de Fulano', null, null, 1], ['notas/Ideas', null, 'las ideas', 1], ['Guion', 'Gancho', null, 2], ['', 'Cierre', null, 2], ['Tabla', null, 'alias', 7],
  ])
  assert.equal(md.slice(e[0].desde, e[0].hasta), '[[Plan de Fulano]]')
})

test('resolverNota: carpeta del documento primero, luego la más cercana; sin distinguir mayúsculas ni acentos', () => {
  const archivos = ['/r/a/Idea.md', '/r/b/idea.md', '/r/b/c/Guión.md', '/r/x/y/z/Guion.md', '/r/notas/sub/Plan.md']
  assert.equal(resolverNota('idea', '/r/b', archivos), '/r/b/idea.md')
  assert.equal(resolverNota('IDEA', '/r/a', archivos), '/r/a/Idea.md')
  assert.equal(resolverNota('guion', '/r/b', archivos), '/r/b/c/Guión.md')
  assert.equal(resolverNota('sub/Plan', '/r', archivos), '/r/notas/sub/Plan.md')
  assert.equal(resolverNota('No existe', '/r', archivos), null)
  assert.equal(nombreNota('/r/a/Mi nota.md'), 'Mi nota')
  assert.ok(enlazaA('va a [[Mi nota|x]]', 'mi nota'))
  assert.ok(!enlazaA('va a [[Mi nota larga]]', 'Mi nota'))
})

test('salientes y entrantes en un repo de juguete (rg real)', async () => {
  const repo = tmp('fase3-enlaces-')
  execFileSync('git', ['init', '-q'], { cwd: repo })
  mkdirSync(path.join(repo, 'notas'))
  writeFileSync(path.join(repo, 'notas', 'Fulano.md'), '# Fulano\nVer [[Plan]] y [[Fantasma]].\n')
  writeFileSync(path.join(repo, 'notas', 'Plan.md'), 'Plan de [[Fulano#Inicio]].\n')
  writeFileSync(path.join(repo, 'Otro.md'), 'Nada que ver con [[Fulano largo]].\nPero sí [[fulano|él]].\n')
  const doc = path.join(repo, 'notas', 'Fulano.md')
  const sal = await salientes(doc)
  assert.deepEqual(sal, [{ texto: 'Plan', destino: path.join(repo, 'notas', 'Plan.md') }, { texto: 'Fantasma', destino: null }])
  const ent = await entrantes(doc)
  assert.deepEqual(ent.map(e => [path.relative(repo, e.ruta), e.linea]).sort(), [['Otro.md', 2], ['notas/Plan.md', 1]])
})

// ── Fase 3 · propiedades del frontmatter ──

const FM = '---\ntitulo: Guion de Fulano\nfecha: 2026-12-07\nvistas: 1200\npublicado: false\netiquetas: [ia, "a, b"]\ntemas:\n  - uno\n  - dos\n# comentario suelto\nanidado:\n  clave: x\n---\n# Cuerpo\n\nTexto.\n'

test('leerPropiedades detecta tipos y omite lo anidado', () => {
  const p = leerPropiedades(FM)
  assert.deepEqual(p.map(x => [x.clave, x.tipo, x.valor]), [
    ['titulo', 'texto', 'Guion de Fulano'], ['fecha', 'fecha', '2026-12-07'], ['vistas', 'numero', 1200], ['publicado', 'booleano', false],
    ['etiquetas', 'lista', ['ia', 'a, b']], ['temas', 'lista', ['uno', 'dos']],
  ])
  assert.equal(p[1].linea, 3)
  assert.deepEqual(detectar('"2026"'), { tipo: 'texto', valor: '2026' }, 'entre comillas es texto')
  assert.deepEqual(detectar('hola # nota'), { tipo: 'texto', valor: 'hola' })
  assert.deepEqual(leerPropiedades('# sin frontmatter'), [])
})

const diffLineas = (a: string, b: string) => { const x = a.split('\n'), y = b.split('\n'); return x.map((l, i) => (l === y[i] ? null : i)).filter(i => i !== null) }

test('ponerPropiedad reescribe solo su línea; añadir va al final del bloque; bytes intactos', () => {
  const a = ponerPropiedad(FM, 'vistas', 1500)
  assert.deepEqual(diffLineas(FM, a), [3])
  assert.equal(a.split('\n')[3], 'vistas: 1500')
  const b = ponerPropiedad(FM, 'temas', ['tres'])
  assert.ok(b.includes('temas: [tres]\n# comentario suelto'))
  assert.equal(b.replace('temas: [tres]\n', 'temas:\n  - uno\n  - dos\n'), FM)
  const c = ponerPropiedad(FM, 'estado', 'listo: ya')
  assert.ok(c.includes('  clave: x\nestado: "listo: ya"\n---\n# Cuerpo'))
  assert.equal(c.replace('estado: "listo: ya"\n', ''), FM)
  assert.equal(ponerPropiedad(FM, 'titulo', '2026', 'texto').split('\n')[1], 'titulo: "2026"')
  assert.equal(quitarPropiedad(FM, 'publicado'), FM.replace('publicado: false\n', ''))
  assert.equal(renombrarPropiedad(FM, 'vistas', 'views'), FM.replace('vistas:', 'views:'))
  assert.equal(ponerPropiedad('Hola\n', 'tipo', 'guion'), '---\ntipo: guion\n---\nHola\n')
})

test('ponerPropiedad respeta CRLF y un archivo que termina en el cierre', () => {
  const crlf = '---\r\na: 1\r\n---\r\ncuerpo\r\n'
  assert.equal(ponerPropiedad(crlf, 'a', 2), '---\r\na: 2\r\n---\r\ncuerpo\r\n')
  assert.equal(ponerPropiedad('---\na: 1\n---', 'b', true), '---\na: 1\nb: true\n---')
})

// ── Fase 3 · exportar .docx ──

const DOCMD = `---
tipo: guion
---
# Guion de Fulano

Un párrafo con **negrita**, *cursiva*, \`código\` y ==resaltado== y un [enlace](https://x.y).

- uno
- dos
  - anidado
1. primero
2. segundo
- [x] hecho

> [!levy] Nota para Fulano
> Esto va sombreado.

> Una cita.

| A | B |
|---|---|
| 1 | 2 |

Texto {++nuevo++}{>>Levy: porque sí<<} y {~~viejo~>otro~~} fin.
`

test('docx: bloques, formato en línea y zip válido con document.xml', () => {
  const b = bloques(DOCMD)
  assert.deepEqual(b.map(x => x.k), ['h', 'p', 'li', 'li', 'li', 'li', 'li', 'li', 'p', 'p', 'p', 'tabla', 'p'])
  assert.deepEqual(enLinea('a **b** *c* `d`').map(r => [r.t, !!r.b, !!r.i, !!r.code]), [['a ', false, false, false], ['b', true, false, false], [' ', false, false, false], ['c', false, true, false], [' ', false, false, false], ['d', false, false, true]])
  const { xml } = documentoXml(DOCMD)
  assert.ok(xml.includes('<w:pStyle w:val="Heading1"/>'))
  assert.ok(xml.includes('w:fill="EEF2F7"'), 'callout sombreado')
  assert.ok(xml.includes('Texto  y viejo fin.'), 'sugerencias: el texto de antes')
  assert.ok(!xml.includes('tipo: guion'), 'sin frontmatter')
  assert.ok(xml.includes('☑ hecho'))
  const zip = unzipSync(mdADocx(DOCMD, 'Guion de Fulano', new Date('2026-12-07T12:00:00Z')))
  assert.deepEqual(Object.keys(zip).sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/numbering.xml', 'word/styles.xml'])
  assert.ok(strFromU8(zip['docProps/core.xml']).includes('<dc:title>Guion de Fulano</dc:title>'))
  // XML bien formado: cada etiqueta abierta se cierra (prueba barata sin parser).
  const doc = strFromU8(zip['word/document.xml'])
  assert.equal((doc.match(/<w:p>|<w:p /g) ?? []).length + (doc.match(/<w:p\/>/g) ?? []).length >= b.length, true)
  assert.equal((doc.match(/<w:tbl>/g) ?? []).length, (doc.match(/<\/w:tbl>/g) ?? []).length)
})

// ── Fase 4 · crítico ──

const palabras = (n: number, w = 'palabra') => Array.from({ length: n }, () => w).join(' ')

test('criticar: anuncia y resumen solo en la voz del dueño', () => {
  const md = '# Guion\n\nHola. En este video te voy a enseñar algo útil. Vamos a ver.\n\n> [!levy]\n> En este video te voy a mostrar (callout: no cuenta)\n\nY en resumen, eso fue todo.\n'
  const a = criticar(md)
  assert.deepEqual(a.map(x => [x.regla, x.linea]), [['anuncia', 3], ['anuncia', 3], ['resumen', 8]])
  assert.equal(md.slice(a[1].desde, a[1].hasta), 'Vamos a ver')
  assert.equal(md.slice(a[2].desde, a[2].hasta), 'en resumen')
})

test('criticar: tiempos de la plantilla por palabras (150 ppm) y posición del matiz y del CTA', () => {
  // 845 palabras: gancho 60 (24 s, se pasa de 20 s), historia 150 (60 s, bien), la prueba empieza en 210 (1:24, bien),
  // CTA tras 240 (28 %, fuera del 30–40 %), matiz tras 545 (64 %, bien).
  const md = ['---', 'tipo: guion', '---', '## 3. Intro (tu texto)', '', '**Gancho**', '', palabras(60), '', '**Tu historia**', '', palabras(150),
    '', '## 4. La prueba en pantalla', '', palabras(20), '', '## 5. Cuerpo', '', palabras(10), '', '**CTA escondido**', '', 'Únete a la comunidad gratuita.',
    '', '**Otra idea**', '', palabras(300), '', '**Matiz honesto (tiempo 6), elige uno:**', '', palabras(100), '', '## 6. Cierre y CTA', '', palabras(200)].join('\n')
  assert.deepEqual(secciones(md).map(x => [x.id, x.linea, x.palabras, x.palabrasAntes]), [
    ['gancho', 6, 60, 0], ['historia', 10, 150, 60], ['prueba', 14, 20, 210], ['cuerpo', 18, 10, 230], ['cta', 22, 5, 240], ['matiz', 30, 100, 545], ['cierre', 34, 200, 645],
  ])
  const a = criticar(md)
  assert.deepEqual(a.map(x => [x.regla, x.linea]), [['tiempo', 6], ['cta', 22]])
  assert.match(a[0].mensaje, /60 palabras ≈ 0:24 a 150 ppm; la plantilla le da 0:20/)
  assert.deepEqual(criticar(md, { ppm: 200 }).map(x => x.regla), ['cta'], 'más rápido, el gancho cabe')
  assert.equal(md.slice(a[0].desde, a[0].hasta), '**Gancho**')
})

test('criticar: CTA sin rótulo se busca por frase', () => {
  const md = `Únete a la comunidad gratuita. ${palabras(200)}`
  assert.deepEqual(criticar(md).map(x => x.regla), ['cta'])
  const bien = `${palabras(70)}\n\nTe dejo el link en la descripción.\n\n${palabras(130)}`
  assert.deepEqual(criticar(bien).map(x => x.regla), [])
})

// ── Fase 4 · alinear ──

const SEGS = [
  { inicio: 0, fin: 4, texto: 'Hola soy Fulano y hoy' },
  { inicio: 4, fin: 8, texto: 'hablamos de cómo armar un guion' },
  { inicio: 8, fin: 14, texto: 'eh bueno esto lo improviso totalmente sin plan' },
  { inicio: 14, fin: 20, texto: 'el cierre es una regla que sirve fuera del video' },
]

test('alinear: cada párrafo con su tramo y su cobertura; un párrafo omitido queda en null', () => {
  const r = alinear(['Hola, soy Fulano y hoy hablamos de cómo armar un guion.', 'Este párrafo nunca se dijo en la toma.', 'El cierre es una regla que sirve fuera del video.'], SEGS)
  assert.equal(r[0].inicio, 0)
  assert.ok(r[0].fin! > 7 && r[0].fin! <= 8)
  assert.equal(r[0].cobertura, 1)
  assert.deepEqual(r[1], { inicio: null, fin: null, cobertura: 0 })
  assert.ok(r[2].inicio! >= 14 && r[2].cobertura === 1)
})

test('alinear: guion y toma largos (más allá de la DP completa) por anclas, con improvisación y un párrafo saltado', () => {
  const letras = (n: number) => { let s = ''; do { s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26) } while (n > 0); return s }
  let k = 0
  const guion = Array.from({ length: 100 }, () => Array.from({ length: 22 }, () => `p${letras(k++)}`).join(' '))
  const segs: { inicio: number; fin: number; texto: string }[] = []
  guion.forEach((p, i) => {
    if (i === 50) return                                   // el párrafo 50 no se dijo
    segs.push({ inicio: i * 10, fin: i * 10 + 8, texto: p })
    segs.push({ inicio: i * 10 + 8, fin: i * 10 + 10, texto: 'eh bueno o sea pues este' })
  })
  const r = alinear(guion, segs)
  assert.equal(r[50].cobertura, 0)
  assert.ok(r.every((x, i) => i === 50 || (x.cobertura === 1 && x.inicio! >= i * 10 && x.fin! <= i * 10 + 8.001)))
})

test('diferencias: igual, improvisado y omitido con las palabras originales', () => {
  const t = diferencias('Hoy te cuento cómo armé el sistema.', 'Hoy, eh, te cuento rapidísimo cómo armé sistema.')
  assert.deepEqual(t, [
    { tipo: 'igual', texto: 'Hoy' }, { tipo: 'improvisado', texto: 'eh,' }, { tipo: 'igual', texto: 'te cuento' },
    { tipo: 'improvisado', texto: 'rapidísimo' }, { tipo: 'igual', texto: 'cómo armé' }, { tipo: 'omitido', texto: 'el' }, { tipo: 'igual', texto: 'sistema.' },
  ])
  assert.equal(textoEntre(SEGS, 3, 9), `${SEGS[0].texto} ${SEGS[1].texto} ${SEGS[2].texto}`)
})

test('transcripts: intel .md, .srt, json de palabras, json con segmentos y json solo texto', () => {
  const intel = parsearTranscriptIntel('# Video\n\n## Transcript\n\n`[00:00]` Hola soy Fulano\n`[00:03]` y esto sigue\n[1:02:03] marca larga\n')
  assert.deepEqual(intel.map(s => [s.inicio, s.fin, s.texto]), [[0, 3, 'Hola soy Fulano'], [3, 3723, 'y esto sigue'], [3723, 3724, 'marca larga']])
  const srt = parsearSrt('1\n00:00:01,000 --> 00:00:02,500\nHola <i>Fulano</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nadiós\n')
  assert.deepEqual(srt, [{ inicio: 1, fin: 2.5, texto: 'Hola Fulano' }, { inicio: 3, fin: 4, texto: 'adiós' }])
  const pal = segmentosDePalabras([{ text: 'Hola.', start: 0, end: 0.4 }, { text: 'Soy', start: 0.5, end: 0.7 }, { text: 'Fulano', start: 0.8, end: 1.2 }, { text: 'después', start: 3, end: 3.4 }])
  assert.deepEqual(pal.map(s => s.texto), ['Hola.', 'Soy Fulano', 'después'])
  assert.deepEqual(parsearTranscriptJson({ segments: [{ start: 1, duration: 2, text: 'a' }, { start: 3, text: 'b' }] }).map(s => [s.inicio, s.fin]), [[1, 3], [3, 4]])
  assert.deepEqual(parsearTranscriptJson({ text: 'solo texto', length_seconds: 90 }), [{ inicio: 0, fin: 90, texto: 'solo texto' }])
  assert.equal(segmentosDe('x.json', 'no es json').length, 0)
})

// ── Fase 4 · fuentes (cita y dato) ──

test('fraseCon: línea corta entera; larga, solo su oración; sin acentos ni mayúsculas', () => {
  assert.equal(fraseCon('- Jugar a ganar es decidir.', 'jugar a GANAR'), 'Jugar a ganar es decidir.')
  const larga = `${palabras(40, 'relleno')}. Aquí va la frase con canción dentro. ${palabras(40, 'cola')}.`
  assert.equal(fraseCon(larga, 'cancion'), 'Aquí va la frase con canción dentro.')
  assert.equal(fraseCon('nada', 'otra'), null)
  assert.equal(fechaDeRuta('.claude/diario/2026-11-04.md'), '2026-11-04')
  assert.equal(fechaDeRuta('x/20261204_abc.md'), '2026-12-04')
})

test('valorDeDatos: suma lo acumulable, último en saldos; vacío es null, nunca 0', () => {
  const serie = { forma: 'serie' as const, puntos: [{ fecha: '2026-12-01', valor: 5 }, { fecha: '2026-12-02', valor: null }, { fecha: '2026-12-03', valor: 7 }] }
  assert.deepEqual(valorDeDatos(serie, 7, true), { valor: 12, como: 'total', hasta: '2026-12-03' })
  assert.deepEqual(valorDeDatos(serie, 7, false), { valor: 7, como: 'ultimo', hasta: '2026-12-03' })
  assert.equal(valorDeDatos({ forma: 'serie', puntos: [{ fecha: '2026-12-01', valor: null }] }, 7, true), null)
  assert.deepEqual(valorDeDatos({ forma: 'barras', barras: [{ valor: 2 }, { valor: 3 }], resto: { valor: 1 } }, 30, true), { valor: 6, como: 'total' })
  assert.equal(valorDeDatos({ forma: 'embudo', pasos: [] }, 30, true), null)
})

// ── Fase 4 · servidor del guion (sin red) ──

test('citas: busca en diario y estrellas, textual, con fuente y fecha', async () => {
  const repo = tmp('fase4-citas-')
  mkdirSync(path.join(repo, '.claude/diario'), { recursive: true })
  mkdirSync(path.join(repo, '.claude/memory/estrella'), { recursive: true })
  writeFileSync(path.join(repo, '.claude/diario/2026-11-04.md'), '# Diario\n\n- Fulano dijo que la libertad es la tierra.\n')
  writeFileSync(path.join(repo, '.claude/memory/estrella/2026-12-01-algo.md'), 'Otra cosa.\nLa LIBERTAD es la tierra, no el motor.\n')
  writeFileSync(path.join(repo, 'fuera.md'), 'la libertad es la tierra\n')
  const c = await buscarCitas('libertad es la tierra', repo)
  assert.deepEqual(c, [
    { texto: 'La LIBERTAD es la tierra, no el motor.', fuente: '.claude/memory/estrella/2026-12-01-algo.md#2', fecha: '2026-12-01' },
    { texto: 'Fulano dijo que la libertad es la tierra.', fuente: '.claude/diario/2026-11-04.md#3', fecha: '2026-11-04' },
  ])
})

test('transcript propio: lo encuentra por id en el corpus del canal', async () => {
  const repo = tmp('fase4-tx-')
  const dir = path.join(repo, 'negocio/remodelacion/evidencia-imperio/canal-youtube/transcripts')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, '20260203_abcdefghijk.md'), '`[00:00]` Hola soy Fulano\n`[00:02]` sigue\n')
  const t = await transcriptPropio('abcdefghijk', repo)
  assert.equal(t?.segmentos.length, 2)
  assert.equal(await transcriptPropio('zzzzzzzzzzz', repo), null)
  assert.equal(await transcriptPropio('../../etc', repo), null)
})

test('ensayo: subida por trozos idempotente, cierre lanza por pesado y el estado se lee', async () => {
  const dir = tmp('fase4-ensayo-')
  const nombre = await abrirEnsayo(dir, 'm4a', new Uint8Array([1, 2, 3]), new Date(2026, 11, 7, 9, 5, 1))
  assert.equal(nombre, 'ensayo-20261207-090501.m4a')
  assert.ok(esNombreEnsayo(nombre) && !esNombreEnsayo('../x.m4a') && !esNombreEnsayo('ensayo-20261207-090501.sh'))
  assert.deepEqual(await seguirEnsayo(dir, nombre, 3, new Uint8Array([4, 5])), { recibidos: 5 })
  assert.deepEqual(await seguirEnsayo(dir, nombre, 3, new Uint8Array([4, 5])), { recibidos: 5 }, 'reintento del mismo trozo')
  assert.equal('error' in await seguirEnsayo(dir, nombre, 1, new Uint8Array([9])), true)
  const otro = await abrirEnsayo(dir, 'm4a', new Uint8Array([1]), new Date(2026, 11, 7, 9, 5, 1))
  assert.equal(otro, 'ensayo-20261207-090501-2.m4a')
  let lanzado: { bin: string; args: string[] } | null = null
  const { audio } = await cerrarEnsayo(dir, nombre, '/repo', (bin, args) => { lanzado = { bin, args }; return 999_999_999 })
  assert.deepEqual([...readFileSync(audio)], [1, 2, 3, 4, 5])
  assert.ok(lanzado!.bin.endsWith('pesado'))
  assert.deepEqual(lanzado!.args.slice(0, 4), ['voz', '--etiqueta', 'ensayo', '--'])
  assert.ok(lanzado!.args.includes(path.join('/repo', '.claude/skills/edicion-de-video/scripts/stt_verbatim.py')))
  assert.equal(lanzado!.args[lanzado!.args.indexOf('-o') + 1], `${audio}.json`)
  // El pid no vive y no hay transcript: error. Con el transcript: listo con segmentos.
  assert.equal((await estadoEnsayo(audio)).estado, 'error')
  writeFileSync(`${audio}.json`, JSON.stringify({ words: [{ text: 'Hola', start: 0, end: 0.3 }, { text: 'Fulano.', start: 0.4, end: 0.9 }] }))
  const e = await estadoEnsayo(audio)
  assert.equal(e.estado, 'listo')
  assert.deepEqual(e.segmentos, [{ inicio: 0, fin: 0.9, texto: 'Hola Fulano.' }])
  assert.equal((await estadoEnsayo(path.join(dir, otro))).estado, 'sin transcripcion')
  assert.ok(!existsSync(path.join(dir, `${nombre}.parcial`)))
})

test('retención: la última línea JSON de la salida del script', () => {
  assert.deepEqual(ultimaJson('Token refresh failed: x\n{"puntos":[{"ratio":0,"retencion":1}],"leidoEn":"t"}\n'), { puntos: [{ ratio: 0, retencion: 1 }], leidoEn: 't' })
  assert.equal(ultimaJson('nada'), null)
})

// ── Humo de rutas (sin red ni sesión: el contrato de guardas en la fuente, como crudo-sandbox.test.ts) ──

test('rutas nuevas: dueño en todas, origen en la escritura, sin shell', () => {
  const raiz = path.join(__dirname, '../../src/app/api/cabina')
  const rutas = ['documento/enlaces', 'documento/exportar', 'guion/retencion', 'guion/transcript', 'guion/ensayo', 'guion/cita', 'guion/dato']
  for (const r of rutas) {
    const f = readFileSync(path.join(raiz, r, 'route.ts'), 'utf8')
    assert.match(f, /await planningOwner\(\)/, `${r}: dueño`)
    assert.match(f, /export const runtime = 'nodejs'/, `${r}: node`)
    assert.ok(!/shell:\s*true|\bexec\(|execSync/.test(f), `${r}: sin shell`)
  }
  const ensayo = readFileSync(path.join(raiz, 'guion/ensayo/route.ts'), 'utf8')
  assert.match(ensayo, /export async function POST[\s\S]*checkMutationOrigin\(request\)/)
  for (const r of ['documento/enlaces', 'documento/exportar', 'guion/ensayo']) assert.match(readFileSync(path.join(raiz, r, 'route.ts'), 'utf8'), /resolverEnDisco\(/, `${r}: ruta validada`)
  const servidor = readFileSync(path.join(__dirname, '../../src/lib/cabina/guion-servidor.ts'), 'utf8')
  assert.match(servidor, /binario\('pesado'\), args/)
  assert.ok(!/shell:\s*true/.test(servidor))
})
