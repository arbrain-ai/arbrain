// Visor HTML sin marco en la pestaña del panel (19 dic 2026, Daniel: que el HTML fijado llene el panel de lado a lado y
// hasta abajo, sin bordes, radio ni scroll de fuera, y sin controles tapando los del HTML).
//   pesado render -- node tests/cabina/e2e/visor-html-panel/ejecutar.mjs [carpeta de salida] [--html otro.html]   (desde arbrain/)
// Componentes reales (VistaFijada, MarcoHtml, EscucharDocumento, ZoomController) compilados con esbuild; la API de
// documento es la de verdad, servida por http local. Playwright WebKit (el motor del WKWebView de la app de escritorio).
// Para cada zoom (1, 1.25, 1.4) y ancho del panel (330, 409, 520 px de la app) mide y exige:
//   - el marco llega a los dos bordes del panel y hasta abajo, pegado a la tira de pestañas; sin borde ni radio;
//   - la vista no tiene scroll de fuera (ni vertical ni horizontal);
//   - el documento DEL iframe ve exactamente el tamaño del marco y no se recorta (scrollWidth ≤ innerWidth);
//   - Descargar y Pantalla completa quedan arriba, junto a «Escuchar», sin tocar sus controles ni los de abajo del HTML;
//   - pantalla completa sigue cubriendo el viewport y al salir el marco vuelve a llenar el panel;
//   - con el lector activo (si WebKit tiene voz) la franja queda encima y el marco cede solo lo suyo.
// Desde el 22 dic 2026, lo mismo para PDF, Word, tablas e imágenes, sueltos y abiertos desde una carpeta (1b): borde a borde, hasta
// abajo, sin marco ni scroll de fuera; y un texto (.txt) conserva su margen.
// Y que nada cambió en el hilo del chat: el marco conserva 520 px, borde y radio, y sus acciones abajo.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, dirname, resolve, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = resolve(aqui, '../../../..')
const args = process.argv.slice(2)
const iHtml = args.indexOf('--html'), EXTRA = iHtml >= 0 ? resolve(args[iHtml + 1]) : null
const iZ = args.indexOf('--zooms'), ZOOMS = iZ >= 0 ? args[iZ + 1].split(',').map(Number) : [1, 1.25, 1.4]
const fuera = new Set([iHtml, iZ].filter(i => i >= 0).flatMap(i => [i, i + 1]))
const pos = args.filter((_, i) => !fuera.has(i))
const SALIDA = resolve(pos[0] ?? join(tmpdir(), 'capturas-visor-html-panel')); mkdirSync(SALIDA, { recursive: true })
process.env.ARBRAIN_DOC_SECRET ??= 'arnes-visor-html-panel-0123456789abcdef'
const ESBUILD = process.env.ESBUILD ?? execFileSync('sh', ['-c', 'ls ~/.npm/_npx/*/node_modules/.bin/esbuild | head -1']).toString().trim()
const PW = process.env.PLAYWRIGHT_CORE ?? execFileSync('sh', ['-c', `for d in ~/.npm/_npx/*/node_modules/playwright-core; do r=$(node -e "console.log(require('$d/browsers.json').browsers.find(b=>b.name==='webkit').revision)"); [ -d ~/Library/Caches/ms-playwright/webkit-$r ] && echo $d && break; done`]).toString().trim()
const { webkit } = createRequire(import.meta.url)(PW)
// Dentro de node_modules/.cache: el servidor compilado deja los paquetes externos y node los resuelve desde aquí.
const cache = join(raiz, 'node_modules/.cache'); mkdirSync(cache, { recursive: true })
const dist = mkdtempSync(join(cache, 'visor-html-panel-e2e-'))
const dormir = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log('·', ...a)

// ── Los documentos (en /tmp, que la vista documento permite) ──
const CARPETA = mkdtempSync('/tmp/visor-html-panel-e2e-')
// Un HTML con controles en las cuatro esquinas (como el de Calima: tema arriba a la derecha, botones abajo) y un texto
// que se puede leer. Cualquier recorte o franja se ve: el fondo es de color pleno y el borde del documento va marcado.
const SINTETICO = join(CARPETA, 'Esquinas.html')
writeFileSync(SINTETICO, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%}body{background:#16121f;color:#f2eefa;font:15px system-ui;box-shadow:inset 0 0 0 3px #f59e0b;overflow:hidden}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #3a3150}
#tema-btn{width:30px;height:30px;border-radius:50%;border:1px solid #6d5f8f;background:#241c33;color:#fff}
main{padding:16px}.abajo{position:fixed;bottom:10px;display:flex;gap:6px}.abajo button{height:34px;padding:0 12px;border-radius:9px;border:1px solid #6d5f8f;background:#241c33;color:#fff}
#abajo-izq{left:10px}#abajo-der{right:10px}</style>
<header><b>CALIMA / 2347</b><button id="tema-btn" aria-label="tema">◐</button></header>
<main><h1>Puerto orbital</h1><p>Aquí embarca tu gente. Al preparar la salida, tres aros de luz marcan el camino del transporte.</p></main>
<div class="abajo" id="abajo-izq"><button>Apagar aros</button></div><div class="abajo" id="abajo-der"><button>−</button><button>+</button><button>Centrar</button></div>
<script>addEventListener('message', e => {
  if (e.source === parent && e.data?.tipo === 'arbrain-pantalla' && typeof e.data.sinMarco === 'boolean')
    document.body.dataset.sinMarco = String(e.data.sinMarco)
})</script>`)
const DOCS = { esquinas: SINTETICO }
// Un archivo mínimo de cada clase, hecho aquí mismo.
const OTROS = join(CARPETA, 'otros'); mkdirSync(OTROS)
execFileSync('python3', ['-c', String.raw`
import sys, zipfile, zlib, struct
d = sys.argv[1] + '/'
objs = [b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R 6 0 R]/Count 2>>', b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', None,
  b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>']
t = b'BT /F1 32 Tf 72 680 Td (Pagina de prueba) Tj ET'; objs[3] = b'<</Length %d>>stream\n%s\nendstream' % (len(t), t)
o = b'%PDF-1.4\n'; pos = []
for i, x in enumerate(objs, 1): pos.append(len(o)); o += b'%d 0 obj%s endobj\n' % (i, x)
x = len(o); o += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % p for p in pos) + b'trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF' % (len(objs) + 1, x)
open(d + 'Plan.pdf', 'wb').write(o)
open(d + 'Datos.csv', 'w').write('nombre,valor\n' + ''.join('fila %d,%d\n' % (i, i * 7) for i in range(200)))
open(d + 'Notas.txt', 'w').write('Un texto corto.\n\nOtro parrafo.')
def png(n, w, h):
  c = lambda k, b: struct.pack('>I', len(b)) + k + b + struct.pack('>I', zlib.crc32(k + b))
  f = b''.join(b'\0' + bytes((124, 58, 237)) * w for _ in range(h))
  open(d + n, 'wb').write(b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(f)) + c(b'IEND', b''))
png('Alta.png', 900, 2400); png('Ancha.png', 2400, 900)
R = 'http://schemas.openxmlformats.org/'
with zipfile.ZipFile(d + 'Carta.docx', 'w') as z:
  z.writestr('[Content_Types].xml', '<Types xmlns="%spackage/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' % R)
  z.writestr('_rels/.rels', '<Relationships xmlns="%spackage/2006/relationships"><Relationship Id="r1" Type="%sofficeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' % (R, R))
  z.writestr('word/document.xml', '<w:document xmlns:w="%swordprocessingml/2006/main"><w:body>%s</w:body></w:document>' % (R, '<w:p><w:r><w:t>Una carta de prueba para el visor.</w:t></w:r></w:p>' * 30))
`, OTROS])
if (EXTRA && existsSync(EXTRA)) { const copia = join(CARPETA, basename(EXTRA)); copyFileSync(EXTRA, copia); DOCS.real = copia }

// ── El cliente ──
execFileSync(ESBUILD, [join(aqui, 'entrada.tsx'), '--bundle', '--format=iife', '--platform=browser', `--outfile=${join(dist, 'entrada.js')}`, '--jsx=automatic',
  '--loader:.module.css=local-css', '--loader:.css=css', '--loader:.woff2=empty', '--loader:.woff=empty', `--tsconfig=${join(raiz, 'tsconfig.json')}`,
  `--alias:@/lib/local-first/runtime=${join(raiz, 'tests/cabina/e2e/visor-descarga/runtime-stub.ts')}`,
  `--alias:next/navigation=${join(raiz, 'tests/cabina/e2e/visor-carpeta/navegacion-stub.ts')}`, `--alias:next/link=${join(raiz, 'tests/cabina/e2e/visor-carpeta/enlace-stub.tsx')}`,
  `--alias:pdfjs-dist/webpack.mjs=${join(raiz, 'tests/cabina/e2e/visor-descarga/pdfjs-stub.ts')}`,
  '--define:process.env.NODE_ENV="development"', '--define:process.env={}', '--log-level=error'], { cwd: raiz, stdio: 'inherit' })
const postcss = (await import(join(raiz, 'node_modules/postcss/lib/postcss.js'))).default
const tailwind = (await import(join(raiz, 'node_modules/@tailwindcss/postcss/dist/index.mjs'))).default
const globales = join(raiz, 'src/app/globals.css')
writeFileSync(join(dist, 'tailwind.css'), (await postcss([tailwind()]).process(readFileSync(globales, 'utf8'), { from: globales })).css)

// ── La API real, para node: el dueño ya verificado ──
const stubs = join(dist, 'stubs'); mkdirSync(stubs)
writeFileSync(join(stubs, 'planning.ts'), `export const planningOwner = async () => 'dueno'\nexport const planningError = (e: unknown) => Response.json({ error: String(e) }, { status: 500 })\nexport const checkMutationOrigin = () => {}\n`)
writeFileSync(join(stubs, 'optimizar.ts'), `export const registrarArchivo = async (_: string) => null\n`)
writeFileSync(join(stubs, 'vacio.ts'), `export {}\n`)
writeFileSync(join(stubs, 'directo.ts'), `export const estadoDirecto = async () => ({ prendido: false, velo: null })\nexport const directoPrendido = async () => false\nexport const respuestaOculta = (q: string) => Response.json({ error: q }, { status: 423 })\n`)
writeFileSync(join(stubs, 'servidor.ts'), [
  `export * as documento from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/route.ts'))}`,
  `export * as crudo from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/crudo/[token]/[...ruta]/route.ts'))}`, ''].join('\n'))
execFileSync(ESBUILD, [join(stubs, 'servidor.ts'), '--bundle', '--format=esm', '--platform=node', `--outfile=${join(dist, 'servidor.mjs')}`, `--tsconfig=${join(raiz, 'tsconfig.json')}`,
  `--alias:@/lib/planning/server=${join(stubs, 'planning.ts')}`, `--alias:@/lib/imagenes/optimizar=${join(stubs, 'optimizar.ts')}`, `--alias:server-only=${join(stubs, 'vacio.ts')}`, `--alias:@/lib/modo-directo/servidor=${join(stubs, 'directo.ts')}`,
  '--packages=external', '--log-level=error'], { cwd: raiz, stdio: 'inherit' })
const api = await import(pathToFileURL(join(dist, 'servidor.mjs')).href)

const TOKENS = `:root{--background:#faf8fc;--surface:#fff;--card:#fff;--foreground:#1d1726;--muted:#7a7088;--border:#e7e1ef;--brand:#7c3aed;--brand-rgb:124,58,237;--gold-rgb:245,158,11;--foreground-rgb:29,23,38}
body{margin:0;background:var(--background);color:var(--foreground);font:14px system-ui}`
const PAGINA = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${TOKENS}</style><div id="raiz"></div><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/entrada.css"><script src="/entrada.js"></script>`

const SILENCIO = (() => { const hz = 8000, n = hz * 30, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(hz, 24); b.writeUInt32LE(hz * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b })()
const servidor = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'), p = decodeURIComponent(u.pathname)
  try {
    if (p === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGINA)
    if (u.pathname === '/api/cabina/documento' || u.pathname.startsWith('/api/cabina/documento/crudo/')) {
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const request = new Request(`http://127.0.0.1${req.url}`, { method: req.method, headers })
      let r
      if (u.pathname.startsWith('/api/cabina/documento/crudo/')) {
        const [token, ...ruta] = u.pathname.slice('/api/cabina/documento/crudo/'.length).split('/')
        r = await api.crudo.GET(request, { params: Promise.resolve({ token, ruta }) })
      } else r = await api.documento.GET(request)
      res.writeHead(r.status, Object.fromEntries(r.headers))
      if (r.body) for await (const c of r.body) res.write(c)
      return res.end()
    }
    // La voz del lector: 30 s de silencio en WAV, para que la lectura siga activa mientras se mide la franja.
    if (p === '/api/chat/tts') return res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': SILENCIO.length }).end(SILENCIO)
    if (p === '/pdf.worker.mjs') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(join(raiz, 'node_modules/pdfjs-dist/build/pdf.worker.mjs')))
    if (p.startsWith('/pdfjs/') && existsSync(join(raiz, 'public', p))) return res.writeHead(200).end(readFileSync(join(raiz, 'public', p)))
    if (p.startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    const f = join(dist, p); if (existsSync(f)) return res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(readFileSync(f))
    res.writeHead(404).end()
  } catch (e) { if (!res.headersSent) res.writeHead(500).end(String(e)); else res.end() }
})
await new Promise(r => servidor.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${servidor.address().port}`
setTimeout(() => { console.log('TIEMPO AGOTADO'); process.exit(2) }, 900_000).unref()

const VIEW = { width: 1600, height: 900 }
const TOL = 1.5
const cerca = (a, b, msg) => assert.ok(Math.abs(a - b) <= TOL, `${msg}: ${a.toFixed(2)} vs ${b.toFixed(2)}`)
const cruza = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const r2 = b => b && Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v * 10) / 10]))

const navegador = await webkit.launch()
const resultados = []

async function abrir(ctx, { modo, ruta, ancho, zoom }) {
  const page = await ctx.newPage()
  const errores = []; page.on('pageerror', e => errores.push(String(e)))
  await page.addInitScript(z => {
    try { localStorage.setItem('mc-ui-zoom', String(z)) } catch {}
    // Cero sonido en pruebas (7 oct 2026): la voz del sistema no se silencia con el navegador; todo audio va a volumen 0.
    try { if (window.speechSynthesis) window.speechSynthesis.speak = () => {} } catch {}
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () { this.muted = true; this.volume = 0; return play.call(this) }
  }, zoom)
  await page.goto(`${BASE}/?modo=${modo}&ancho=${ancho ?? 409}&ruta=${encodeURIComponent(ruta)}`)
  await page.locator('iframe[data-lector]').first().waitFor({ timeout: 30_000 })
  const frame = await (async () => { for (let i = 0; i < 100; i++) { const f = page.frames().find(x => x.url().includes('/crudo/')); if (f) return f; await dormir(100) } throw new Error('sin frame') })()
  await frame.waitForLoadState('load')
  await dormir(900) // animación de entrada del panel + mensajes del documento (tema, ancla)
  return { page, frame, errores }
}

async function medirPanel(page, frame) {
  const marco = page.locator('[data-visor-html]')
  const caja = await marco.boundingBox(), aside = await page.locator('[data-panel-derecho]').boundingBox(), tira = await page.locator('[data-tira]').boundingBox()
  const estilo = await marco.evaluate(el => { const c = getComputedStyle(el); return { borde: c.borderTopWidth + ' ' + c.borderLeftWidth, radio: c.borderTopLeftRadius, alto: c.height } })
  const vista = await page.locator('[data-fijada]').evaluate(el => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, overflowY: getComputedStyle(el).overflowY }))
  const adentro = await frame.evaluate(() => ({ w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight }))
  const acciones = await page.locator('[data-acciones-marco]').boundingBox()
  const botones = await Promise.all((await page.locator('[data-acciones-marco] > *').all()).map(b => b.boundingBox()))
  const escuchar = await page.locator('[aria-label="Escuchar documento"]').boundingBox().catch(() => null)
  const controles = {}
  // Estos controles solo los trae la lámina de prueba. No esperar 30 s por cada uno en un documento real.
  for (const sel of ['#tema-btn', '#abajo-izq', '#abajo-der']) {
    const el = frame.locator(sel)
    controles[sel] = await el.count() ? await el.first().boundingBox() : null
  }
  return { caja, aside, tira, estilo, vista, adentro, acciones, botones, escuchar, controles }
}

function exigirLleno(m, etiqueta, { arriba }) {
  const bordeAside = m.aside.x + (m.aside.width - (m.aside.width)) // el `.lateral` tiene border-left de 1 px (de la app)
  void bordeAside
  assert.ok(m.caja.x - m.aside.x >= 0 && m.caja.x - m.aside.x <= 2, `${etiqueta}: borde izquierdo pegado al panel (${(m.caja.x - m.aside.x).toFixed(2)} px; solo la línea del panel)`)
  cerca(m.caja.x + m.caja.width, m.aside.x + m.aside.width, `${etiqueta}: borde derecho`)
  cerca(m.caja.y + m.caja.height, VIEW.height, `${etiqueta}: llega hasta abajo`)
  cerca(m.caja.y, arriba, `${etiqueta}: arranca pegado arriba`)
  assert.equal(m.estilo.borde, '0px 0px', `${etiqueta}: sin borde`)
  assert.equal(m.estilo.radio, '0px', `${etiqueta}: sin radio`)
  assert.ok(m.vista.sh <= m.vista.ch + 1 && m.vista.sw <= m.vista.cw + 1, `${etiqueta}: sin scroll de fuera ${JSON.stringify(m.vista)}`)
  cerca(m.adentro.w, m.caja.width, `${etiqueta}: el documento ve el ancho del marco`)
  cerca(m.adentro.h, m.caja.height, `${etiqueta}: el documento ve el alto del marco`)
  assert.ok(m.adentro.sw <= m.adentro.w, `${etiqueta}: el documento no se recorta a lo ancho (${m.adentro.sw} > ${m.adentro.w})`)
}

function exigirAcciones(m, etiqueta) {
  assert.ok(m.botones.length >= 2, `${etiqueta}: Descargar y Pantalla completa siguen ahí`)
  for (const b of m.botones) assert.ok(b && b.width >= 20 && b.height >= 20, `${etiqueta}: botón visible ${JSON.stringify(b)}`)
  assert.ok(m.acciones.y + m.acciones.height <= m.caja.y + m.caja.height * 0.25, `${etiqueta}: acciones arriba, no abajo`)
  assert.ok(m.acciones.x >= m.caja.x && m.acciones.x + m.acciones.width <= m.caja.x + m.caja.width + 0.5, `${etiqueta}: acciones dentro del marco`)
  if (m.escuchar) { assert.ok(!cruza(m.acciones, m.escuchar), `${etiqueta}: no pisan «Escuchar»`); cerca(m.acciones.y, m.escuchar.y, `${etiqueta}: en la fila de «Escuchar»`) }
  for (const [sel, c] of Object.entries(m.controles)) if (c) assert.ok(!cruza(m.acciones, c) && !(m.escuchar && cruza(m.escuchar, c) && sel !== '#tema-btn'), `${etiqueta}: no tapan ${sel} del HTML`)
}

// ── 1. Panel: zoom × ancho × documento ──
for (const zoom of ZOOMS) {
  const ctx = await navegador.newContext({ viewport: VIEW, deviceScaleFactor: 1 })
  for (const ancho of [330, 409, 520]) for (const [doc, ruta] of Object.entries(DOCS)) {
    const etiqueta = `zoom ${zoom} · ${ancho} px · ${doc}`
    const { page, frame, errores } = await abrir(ctx, { modo: 'panel', ruta, ancho, zoom })
    if (doc === 'esquinas') {
      assert.equal(await frame.evaluate(() => document.body.dataset.sinMarco), 'true', etiqueta)
    }
    const m = await medirPanel(page, frame)
    exigirLleno(m, etiqueta, { arriba: m.tira.y + m.tira.height })
    exigirAcciones(m, etiqueta)
    // Discretos: en reposo (ratón fuera) no se ven; al pasar sobre el documento aparecen.
    const opacidad = () => page.locator('[data-acciones-marco] > *').first().evaluate(el => Number(getComputedStyle(el).opacity))
    await page.mouse.move(5, 5); await dormir(250)
    const reposo = await opacidad()
    await page.mouse.move(m.caja.x + m.caja.width / 2, m.caja.y + m.caja.height / 2); await dormir(250)
    const encima = await opacidad()
    assert.equal(reposo, 0, `${etiqueta}: en reposo las acciones no tapan la cabecera del HTML`)
    assert.ok(encima >= 0.75, `${etiqueta}: al pasar sobre el documento aparecen (${encima})`)
    const captura = join(SALIDA, `panel-z${zoom}-${ancho}-${doc}.png`)
    await page.screenshot({ path: captura, clip: { x: Math.max(0, m.aside.x - 24), y: 0, width: Math.min(VIEW.width - Math.max(0, m.aside.x - 24), m.aside.width + 24), height: VIEW.height } })
    const fila = { caso: etiqueta, captura, opacidadAcciones: { reposo, encima }, marco: r2(m.caja), panel: r2(m.aside), documentoVe: m.adentro, estilo: m.estilo, vista: m.vista, acciones: r2(m.acciones), escuchar: r2(m.escuchar) }

    // Pantalla completa (solo en el sintético a 409, por zoom): cubre el viewport y al salir vuelve a llenar.
    if (doc === 'esquinas' && ancho === 409) {
      await page.locator('[data-acciones-marco] button').click()
      await page.locator('[data-visor-html][data-pantalla]').waitFor({ timeout: 5000 })
      await dormir(500)
      const pc = await page.locator('[data-visor-html]').boundingBox()
      const dentroPc = await frame.evaluate(() => ({ w: innerWidth, h: innerHeight }))
      cerca(pc.x, 0, `${etiqueta} pantalla completa x`); cerca(pc.y, 0, `${etiqueta} pantalla completa y`)
      cerca(pc.width, VIEW.width, `${etiqueta} pantalla completa ancho`); cerca(pc.height, VIEW.height, `${etiqueta} pantalla completa alto`)
      await page.screenshot({ path: join(SALIDA, `pantalla-completa-z${zoom}.png`) })
      await page.keyboard.press('Escape'); await dormir(300)
      if (await page.locator('[data-visor-html][data-pantalla]').count()) await page.locator('[aria-label="Salir de pantalla completa"]').click()
      await page.locator('[data-visor-html][data-pantalla]').waitFor({ state: 'detached', timeout: 5000 })
      await dormir(400)
      const tras = await medirPanel(page, frame)
      exigirLleno(tras, `${etiqueta} tras salir de pantalla completa`, { arriba: tras.tira.y + tras.tira.height })
      fila.pantallaCompleta = { marco: r2(pc), documentoVe: dentroPc, traSalir: r2(tras.caja) }
      log(etiqueta, '· pantalla completa', `${Math.round(pc.width)}×${Math.round(pc.height)}`, '· al salir vuelve a llenar')
    }

    // Lector activo (sintético, ancho 409): la franja queda encima y el marco cede solo lo suyo.
    if (doc === 'esquinas' && ancho === 409 && m.escuchar) {
      await page.locator('[aria-label="Escuchar documento"]').click()
      const leyo = await page.locator('[data-leyendo]').waitFor({ timeout: 8000 }).then(() => true, () => false)
      if (leyo) {
        await dormir(500)
        const ml = await medirPanel(page, frame)
        const franja = await page.locator('[data-leyendo]').boundingBox()
        exigirLleno(ml, `${etiqueta} leyendo`, { arriba: franja.y + franja.height })
        assert.ok(ml.acciones.y >= ml.caja.y && ml.acciones.y + ml.acciones.height <= ml.caja.y + 60 * zoom, `${etiqueta} leyendo: acciones arriba del marco`)
        await page.screenshot({ path: join(SALIDA, `lector-z${zoom}-409.png`), clip: { x: m.aside.x - 24, y: 0, width: m.aside.width + 24, height: VIEW.height } })
        fila.lector = { franja: r2(franja), marco: r2(ml.caja), acciones: r2(ml.acciones) }
        await page.evaluate(() => document.querySelector('[data-leyendo] button[aria-label]')?.click())
        log(etiqueta, '· leyendo: franja', Math.round(franja.height), 'px, marco', `${Math.round(ml.caja.width)}×${Math.round(ml.caja.height)}`)
      } else { fila.lector = 'WebKit sin voz en este arnés: no se activó'; log(etiqueta, '· lector: no se activó en WebKit') }
    }
    assert.deepEqual(errores, [], `${etiqueta}: sin errores de página`)
    resultados.push(fila)
    log(etiqueta, '· marco', `${Math.round(m.caja.width)}×${Math.round(m.caja.height)}`, 'en panel', `${Math.round(m.aside.width)}×${VIEW.height}`, '· documento ve', `${m.adentro.w}×${m.adentro.h}`)
    await page.close()
  }
  await ctx.close()
}

// ── 1b. PDF, Word, tablas e imágenes: borde a borde y hasta abajo, sueltos y desde su carpeta ──
const LLENO = '[data-fijada] [data-visor-lleno]'
for (const zoom of ZOOMS) {
  const ctx = await navegador.newContext({ viewport: VIEW, deviceScaleFactor: 1 })
  for (const ancho of [330, 409, 1000]) for (const doc of ['Plan.pdf', 'Carta.docx', 'Datos.csv', 'Alta.png', 'Ancha.png', 'carpeta']) {
    const etiqueta = `zoom ${zoom} · ${ancho} px · ${doc}`
    const page = await ctx.newPage(), errores = []; page.on('pageerror', e => errores.push(String(e)))
    await page.addInitScript(z => { try { localStorage.setItem('mc-ui-zoom', String(z)) } catch {} }, zoom)
    const carpeta = doc === 'carpeta'
    await page.goto(`${BASE}/?modo=panel&ancho=${ancho}&ruta=${encodeURIComponent(carpeta ? OTROS : join(OTROS, doc))}`)
    if (carpeta) await page.locator('[data-ruta$="Plan.pdf"]').click()
    await page.locator(LLENO).waitFor({ timeout: 30_000 })
    if (doc.endsWith('.pdf') || carpeta) await page.locator(`${LLENO} canvas`).first().waitFor({ timeout: 30_000 })
    await dormir(700)
    const caja = await page.locator(LLENO).boundingBox(), aside = await page.locator('[data-panel-derecho]').boundingBox()
    let arriba = await page.locator('[data-tira]').boundingBox().then(b => b.y + b.height)
    if (carpeta) { const v = await page.locator('[data-volver-carpeta]').boundingBox(); assert.ok(v.y >= arriba && v.y + v.height <= caja.y, `${etiqueta}: «Volver» arriba del visor`); arriba = caja.y; assert.ok(caja.y - (v.y + v.height) <= 10 * zoom, `${etiqueta}: sin hueco bajo «Volver»`) }
    const izq = caja.x - aside.x
    assert.ok(izq >= 0 && izq <= 2, `${etiqueta}: pegado a la izquierda (${izq})`)
    cerca(caja.x + caja.width, aside.x + aside.width, `${etiqueta}: borde derecho`)
    cerca(caja.y, arriba, `${etiqueta}: arranca pegado arriba`)
    cerca(caja.y + caja.height, VIEW.height, `${etiqueta}: llega hasta abajo`)
    const e = await page.locator(LLENO).evaluate(el => { const c = getComputedStyle(el), f = el.closest('[data-fijada]'); return { borde: c.borderTopWidth + c.borderLeftWidth, radio: c.borderTopLeftRadius, sobra: [f.scrollHeight - f.clientHeight, f.scrollWidth - f.clientWidth] } })
    assert.deepEqual([e.borde, e.radio], ['0px0px', '0px'], `${etiqueta}: sin marco`)
    assert.ok(Math.max(...e.sobra) <= 1, `${etiqueta}: sin scroll de fuera ${e.sobra}`)
    if (doc.endsWith('.png')) {
      const img = await page.locator(`${LLENO} img`).first().boundingBox(), pie = await page.locator(`${LLENO} [role=listbox]`).boundingBox()
      assert.match(await page.locator(`${LLENO} img`).first().evaluate(i => getComputedStyle(i).objectFit), /contain|scale-down/, `${etiqueta}: proporción`)
      assert.ok(img.y >= caja.y - 1 && img.y + img.height <= pie.y + 1, `${etiqueta}: la imagen no pisa el pie`)
      assert.ok(img.width >= Math.min(caja.width - 3, 900) && img.height >= caja.height * 0.7, `${etiqueta}: la imagen aprovecha el hueco ${JSON.stringify(r2(img))}`)
    }
    assert.deepEqual(errores, [], `${etiqueta}: sin errores`)
    if (zoom === 1) await page.screenshot({ path: join(SALIDA, `lleno-${ancho}-${doc}.png`), clip: { x: aside.x - 12, y: 0, width: aside.width + 12, height: VIEW.height } })
    resultados.push({ caso: etiqueta, visor: r2(caja) }); log(etiqueta, `· visor ${Math.round(caja.width)}×${Math.round(caja.height)}`)
    await page.close()
  }
  const page = await ctx.newPage()
  await page.goto(`${BASE}/?modo=panel&ancho=409&ruta=${encodeURIComponent(join(OTROS, 'Notas.txt'))}`)
  const texto = page.getByText('Un texto corto.'); await texto.waitFor(); await dormir(500)
  assert.ok((await texto.boundingBox()).x - (await page.locator('[data-panel-derecho]').boundingBox()).x >= 14, 'el texto conserva su margen')
  await ctx.close()
}

// ── 2. El hilo del chat no cambia: 520 px de alto (de la app), borde, radio y acciones abajo con texto. ──
for (const zoom of ZOOMS.filter(z => z <= 1.25)) {
  const ctx = await navegador.newContext({ viewport: VIEW, deviceScaleFactor: 1 })
  const { page, errores } = await abrir(ctx, { modo: 'hilo', ruta: SINTETICO, zoom })
  const marco = page.locator('iframe[data-lector]').locator('xpath=..')
  const caja = await marco.boundingBox()
  const estilo = await marco.evaluate(el => { const c = getComputedStyle(el); return { borde: c.borderTopWidth, radio: c.borderTopLeftRadius } })
  const acciones = await marco.locator('[data-acciones-marco]').boundingBox()
  const texto = await marco.locator('[data-acciones-marco]').innerText()
  cerca(caja.height, 520 * zoom, `hilo zoom ${zoom}: alto 520`)
  assert.equal(estilo.borde, '1px'); assert.equal(estilo.radio, '10px')
  assert.ok(acciones.y > caja.y + caja.height / 2, `hilo zoom ${zoom}: acciones abajo como antes`)
  assert.match(texto, /Descargar/); assert.match(texto, /Pantalla completa/)
  assert.deepEqual(errores, [])
  await page.screenshot({ path: join(SALIDA, `hilo-z${zoom}.png`) })
  resultados.push({ caso: `hilo zoom ${zoom}`, marco: r2(caja), estilo, acciones: r2(acciones) })
  log(`hilo zoom ${zoom} · marco`, `${Math.round(caja.width)}×${Math.round(caja.height)}`, estilo, '· acciones abajo con texto')
  await ctx.close()
}

await navegador.close(); servidor.close()
writeFileSync(join(SALIDA, `medidas-z${ZOOMS.join('_')}.json`), JSON.stringify(resultados, null, 2))
console.log('OK ·', resultados.length, 'casos · capturas y medidas en', SALIDA)
