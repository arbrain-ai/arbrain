// Fases 3 y 4 (7 dic 2026): cada corrida recopia /tmp/visor-limpio/video sobre la carpeta del --md (nunca el script.md del
// checkout) e inyecta frontmatter `estado: borrador` y un «en resumen» en la voz del dueño. En los dos tamaños prueba:
// editar una propiedad (cambia solo esa línea), plegar (no cambia el archivo), Teleprompter (avanza, Esc cierra), Crítico
// (al menos un aviso), Exportar .docx (200 y zip), `/cita` (sin resultados lo dice), Retención sin token («sin dato») y la
// pantalla dividida con un transcript de prueba en /tmp. Rutas reales: enlaces, exportar, guion/cita y guion/transcript;
// stubs honestos: guion/retencion (necesita el token de YouTube: «sin dato») y el explorador (su raíz es el repo, el
// transcript vive en /tmp: lista la carpeta del --md).
// Fase 2 (7 dic 2026, «AI-first»): antes de abrir, cada dispositivo inyecta en la copia una sugerencia CriticMarkup y una
// propuesta por bloque; prueba comentar una selección (Redactor con la cita), aceptar la sugerencia, «Usar la de Levy»,
// un cambio externo («Levy editó aquí» y el aviso) y el Historial (la copia en /tmp no está en git: dice que no hay).
// Visor de .md (7 dic 2026): el editor estilo Notion (escribir, «/», pegar imagen, resaltar, ⌘F, índice, enfoque, pie),
// Limpio + Copiar, ⌘E y barra fija, en escritorio (1280) y teléfono (390). Cada edición se comprueba contra el archivo:
// solo cambia lo tocado. Abrir sin tocar no hace PUT. Edita el .md que recibe: pásale una copia.
//   node tests/cabina/e2e/visor-md/ejecutar.mjs <carpeta de salida> --md /tmp/x/script.md   (desde arbrain/; el .md con sus imágenes relativas)
// Misma base que visor-documentos: la pestaña REAL del panel, la API de verdad compilada para node, Playwright WebKit.
// La Cabina REAL (pestaña del panel, 1280 × 860 a 2×) con la API de verdad (documento y crudo, compiladas para node con el
// dueño simulado), servida por http local; Playwright WebKit, el motor del WKWebView de la app de escritorio.
// Mide además: tiempo hasta ver la tabla y el libro, y fluidez del desplazamiento (cuadros perdidos) en la tabla y el PDF.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, dirname, resolve, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = resolve(aqui, '../../../..')
const descarga = resolve(aqui, '../visor-descarga')
const args = process.argv.slice(2)
const opcion = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? resolve(args[i + 1]) : null }
const SALIDA = resolve(args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? join(tmpdir(), 'capturas-visor-documentos')); mkdirSync(SALIDA, { recursive: true })
const MD = opcion('md')
// La copia fresca: el original de la fase 1 sobre la carpeta del --md (se sobrescribe; lo pegado de corridas viejas se queda).
const FUENTE = opcion('fuente') ?? '/tmp/visor-limpio/video'
if (MD && existsSync(FUENTE) && resolve(FUENTE) !== dirname(MD)) cpSync(FUENTE, dirname(MD), { recursive: true, force: true })
process.env.ARBRAIN_DOC_SECRET ??= 'arnes-visor-md-0123456789abcdef0123'
const ESBUILD = process.env.ESBUILD ?? execFileSync('sh', ['-c', 'ls ~/.npm/_npx/*/node_modules/.bin/esbuild | head -1']).toString().trim()
const PW = process.env.PLAYWRIGHT_CORE ?? execFileSync('sh', ['-c', `for d in ~/.npm/_npx/*/node_modules/playwright-core; do r=$(node -e "console.log(require('$d/browsers.json').browsers.find(b=>b.name==='webkit').revision)"); [ -d ~/Library/Caches/ms-playwright/webkit-$r ] && echo $d && break; done`]).toString().trim()
const { webkit } = createRequire(import.meta.url)(PW)
// Dentro de node_modules/.cache: el bundle del servidor deja sus paquetes afuera y node los resuelve subiendo desde ahí.
mkdirSync(join(raiz, 'node_modules/.cache'), { recursive: true })
const dist = mkdtempSync(join(raiz, 'node_modules/.cache/visor-md-e2e-'))
const dormir = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log('·', ...a)

// ── El cliente (la misma entrada del arnés de «Descargar»: la pestaña real del panel) ──
execFileSync(ESBUILD, [join(descarga, 'entrada.tsx'), '--bundle', '--format=iife', '--platform=browser', `--outfile=${join(dist, 'entrada.js')}`, '--jsx=automatic',
  '--loader:.module.css=local-css', '--loader:.css=css', '--loader:.woff2=empty', '--loader:.woff=empty', `--tsconfig=${join(raiz, 'tsconfig.json')}`, `--alias:@/lib/local-first/runtime=${join(descarga, 'runtime-stub.ts')}`,
  `--alias:next/navigation=${join(raiz, 'tests/cabina/e2e/visor-carpeta/navegacion-stub.ts')}`, `--alias:next/link=${join(raiz, 'tests/cabina/e2e/visor-carpeta/enlace-stub.tsx')}`,
  `--alias:pdfjs-dist/webpack.mjs=${join(descarga, 'pdfjs-stub.ts')}`,
  '--define:process.env.NODE_ENV="production"', '--define:process.env={}', '--log-level=error'], { cwd: raiz, stdio: 'inherit' })
const postcss = (await import(join(raiz, 'node_modules/postcss/lib/postcss.js'))).default
const tailwind = (await import(join(raiz, 'node_modules/@tailwindcss/postcss/dist/index.mjs'))).default
const globales = join(raiz, 'src/app/globals.css')
writeFileSync(join(dist, 'tailwind.css'), (await postcss([tailwind()]).process(readFileSync(globales, 'utf8'), { from: globales })).css)

// ── La API real, para node ──
const stubs = join(dist, 'stubs'); mkdirSync(stubs)
writeFileSync(join(stubs, 'planning.ts'), `export const planningOwner = async () => 'dueno'\nexport const planningError = (e: unknown) => Response.json({ error: String(e) }, { status: 500 })\nexport const checkMutationOrigin = () => {}\n`)
writeFileSync(join(stubs, 'optimizar.ts'), `export const registrarArchivo = async (_: string) => null\n`)
writeFileSync(join(stubs, 'vacio.ts'), `export {}\n`)
writeFileSync(join(stubs, 'directo.ts'), `export const estadoDirecto = async () => ({ prendido: false, velo: null })\nexport const directoPrendido = async () => false\nexport const respuestaOculta = (q: string) => Response.json({ error: q }, { status: 423 })\n`)
writeFileSync(join(stubs, 'servidor.ts'), [
  `export * as documento from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/route.ts'))}`,
  `export * as crudo from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/crudo/[token]/[...ruta]/route.ts'))}`,
  `export * as imagen from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/imagen/route.ts'))}`,
  `export * as historial from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/historial/route.ts'))}`,
  `export * as enlaces from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/enlaces/route.ts'))}`,
  `export * as exportar from ${JSON.stringify(join(raiz, 'src/app/api/cabina/documento/exportar/route.ts'))}`,
  `export * as cita from ${JSON.stringify(join(raiz, 'src/app/api/cabina/guion/cita/route.ts'))}`,
  `export * as transcript from ${JSON.stringify(join(raiz, 'src/app/api/cabina/guion/transcript/route.ts'))}`, ''].join('\n'))
execFileSync(ESBUILD, [join(stubs, 'servidor.ts'), '--bundle', '--format=esm', '--platform=node', `--outfile=${join(dist, 'servidor.mjs')}`, `--tsconfig=${join(raiz, 'tsconfig.json')}`,
  `--alias:@/lib/planning/server=${join(stubs, 'planning.ts')}`, `--alias:@/lib/imagenes/optimizar=${join(stubs, 'optimizar.ts')}`, `--alias:server-only=${join(stubs, 'vacio.ts')}`, `--alias:@/lib/modo-directo/servidor=${join(stubs, 'directo.ts')}`,
  '--packages=external', '--log-level=error'], { cwd: raiz, stdio: 'inherit' })
const api = await import(pathToFileURL(join(dist, 'servidor.mjs')).href)

const PAGINA = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--font-inter:'Inter',-apple-system,BlinkMacSystemFont,system-ui;--font-jetbrains-mono:'JetBrains Mono','SF Mono',ui-monospace,Menlo}body{margin:0;background:var(--background);color:var(--foreground);font:14px var(--font-inter)}</style><div id="raiz"></div><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/entrada.css"><script src="/entrada.js"></script>`
const TIPOS = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf' }
let puts = 0
const llamadas = []
const servidor = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'), p = decodeURIComponent(u.pathname)
  try {
    if (p === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGINA)
    if (u.pathname === '/api/cabina/documento/imagen' && req.method === 'POST') {
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const cuerpo = []; for await (const c of req) cuerpo.push(c)
      const r = await api.imagen.POST(new Request(`http://127.0.0.1${req.url}`, { method: 'POST', headers, body: Buffer.concat(cuerpo) }))
      return res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()))
    }
    // GET de verdad (fases 2 a 4)
    const reales = { '/api/cabina/documento/historial': api.historial, '/api/cabina/documento/enlaces': api.enlaces, '/api/cabina/documento/exportar': api.exportar,
      '/api/cabina/guion/cita': api.cita, '/api/cabina/guion/transcript': api.transcript }
    if (reales[u.pathname] && req.method === 'GET') {
      llamadas.push(u.pathname)
      const r = await reales[u.pathname].GET(new Request(`http://127.0.0.1${req.url}`))
      return res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()))
    }
    // Stub honesto: la curva sale de YouTube Analytics con el token real; sin él, la ruta real dice exactamente esto.
    if (u.pathname === '/api/cabina/guion/retencion') { llamadas.push(u.pathname); return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'sin dato' })) }
    // Stub del explorador: su raíz es el repo y el transcript de prueba vive en /tmp; lista la carpeta del --md por nombre.
    if (u.pathname === '/api/cabina/explorador' && u.searchParams.has('buscar')) {
      const q = (u.searchParams.get('buscar') ?? '').toLowerCase()
      const resultados = readdirSync(dirname(MD)).filter(f => f.toLowerCase().includes(q)).map(f => ({ ruta: f, tipo: 'archivo' }))
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ raiz: { nombre: 'video', ruta: dirname(MD) }, resultados }))
    }
    if (u.pathname === '/api/cabina/documento' || u.pathname.startsWith('/api/cabina/documento/crudo/')) {
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const request = new Request(`http://127.0.0.1${req.url}`, { method: req.method, headers })
      let r
      if (u.pathname.startsWith('/api/cabina/documento/crudo/')) {
        const [token, ...ruta] = u.pathname.slice('/api/cabina/documento/crudo/'.length).split('/')
        r = await api.crudo.GET(request, { params: Promise.resolve({ token, ruta }) })
      } else if (req.method === 'PUT') {
        puts++
        const cuerpo = []; for await (const c of req) cuerpo.push(c)
        r = await api.documento.PUT(new Request(`http://127.0.0.1${req.url}`, { method: 'PUT', headers, body: Buffer.concat(cuerpo) }))
      } else r = await api.documento.GET(request)
      res.writeHead(r.status, Object.fromEntries(r.headers))
      if (r.body) for await (const c of r.body) { if (!res.write(c)) await new Promise(ok => res.once('drain', ok)) }
      return res.end()
    }
    if (p === '/pdf.worker.mjs') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(join(raiz, 'node_modules/pdfjs-dist/build/pdf.worker.mjs')))
    if (p.startsWith('/pdfjs/') && existsSync(join(raiz, 'public', p))) return res.writeHead(200, { 'content-type': TIPOS[extname(p)] ?? 'application/octet-stream' }).end(readFileSync(join(raiz, 'public', p)))
    // /api/local-image: el archivo tal cual (el real valida raíces y reduce; aquí solo importa que la ruta resuelva)
    if (p === '/api/local-image') { const f = u.searchParams.get('path'); return existsSync(f) ? res.writeHead(200, { 'content-type': 'image/png' }).end(readFileSync(f)) : res.writeHead(404).end() }
    if (p.startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    const f = join(dist, p); if (existsSync(f)) return res.writeHead(200, { 'content-type': TIPOS[extname(p)] ?? 'text/javascript' }).end(readFileSync(f))
    res.writeHead(404).end()
  } catch (e) { if (!res.headersSent) res.writeHead(500).end(String(e)); else res.end() }
})
await new Promise(r => servidor.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${servidor.address().port}`
setTimeout(() => { console.log('TIEMPO AGOTADO'); process.exit(2) }, 900_000).unref()

const navegador = await webkit.launch()
const resumen = { capturas: [], medidas: {} }
const captura = async (page, nombre) => { const f = join(SALIDA, `${nombre}.png`); await page.screenshot({ path: f }); resumen.capturas.push(f); log('captura', nombre) }
assert.ok(MD && existsSync(MD), 'falta --md')

const leer = () => readFileSync(MD, 'utf8')
const carpetaMd = dirname(MD)
/** Qué líneas cambiaron entre dos versiones (prefijo y sufijo comunes fuera). */
const diffLineas = (a, b) => {
  const A = a.split('\n'), B = b.split('\n'); let i = 0
  while (i < A.length && i < B.length && A[i] === B[i]) i++
  let j = 0
  while (j < A.length - i && j < B.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++
  return { quitadas: A.slice(i, A.length - j), puestas: B.slice(i, B.length - j) }
}
const esperar = async (fn, ms = 8000, que = 'condición') => { const fin = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fin) throw new Error(`no se cumplió: ${que}`); await dormir(150) } }
/** Espera a que el archivo llegue a lo esperado (`listo`) y el indicador diga «Guardado» (lo intermedio, como «/cas», no cuenta). */
const guardadoTras = async (page, antes, que, listo) => {
  await esperar(() => { const t = leer(); return t !== antes && listo(t) }, 9000, `se guarda: ${que}`)
  await esperar(async () => (await page.locator('[role="status"][data-estado]').getAttribute('data-estado').catch(() => null)) === 'guardado', 6000, `indicador Guardado: ${que}`)
  await dormir(300)
  return leer()
}
/** Cursor (o selección) dentro del párrafo que empieza con `inicio`, por la API del editor. */
const enParrafo = (page, inicio, desde, hasta) => page.evaluate(([t, d, h]) => {
  const ed = document.querySelector('[data-editor-notion]').editor
  const p = [...ed.view.dom.querySelectorAll('p')].find(x => x.textContent.startsWith(t))
  if (!p) return false
  const ini = ed.view.posAtDOM(p, 0), largo = p.textContent.length
  const from = ini + (d ?? largo), to = ini + (h ?? d ?? largo)
  ed.view.focus(); ed.chain().setTextSelection({ from, to }).scrollIntoView().run()
  return true
}, [inicio, desde, hasta])

// ── Fase 2: lo que Levy deja en el .md ──
const SUG_VIEJA = 'te darás cuenta que son super simples.'
const SUG_MD = 'te darás cuenta que son super {~~simples~>sencillos~~}{>>Levy: más natural<<}.'
const PROP_ORIGINAL = '¿Qué significa entonces exprimir la IA al máximo?'
const PROP_ALTERNATIVA = '¿Qué es exprimir la IA al máximo?'
const EXTERNO_LINEA = 'Y si soy honesto'
const EXTERNO_SUG = '{++ Sin rodeos.++}{>>Levy: cierre más firme<<}'
function inyectarFase2() {
  // lo que dejó el dispositivo anterior (aceptó «sencillos» y usó la de Levy) vuelve a como estaba
  let t = leer().replace('te darás cuenta que son super sencillos.', SUG_VIEJA).split('\n').map(l => (l === PROP_ALTERNATIVA ? PROP_ORIGINAL : l)).join('\n')
  assert.ok(t.includes(SUG_VIEJA) && t.includes(PROP_ORIGINAL), 'la copia trae los párrafos de la fase 2 (recópiala desde /tmp/visor-limpio/video/)')
  t = t.replace(SUG_VIEJA, SUG_MD).replace(`${PROP_ORIGINAL}\n`, `${PROP_ORIGINAL}\n\n> [!propuesta] más directo\n> ${PROP_ALTERNATIVA}\n`)
  writeFileSync(MD, t)
}
const sinBlancas = xs => xs.filter(x => x.trim())

// ── Fases 3 y 4: frontmatter, un «en resumen» en la voz del dueño y un transcript de referente al lado ──
const FM = '---\nestado: borrador\n---\n'
const RESUMEN_LINEA = 'Entendí que la IA nunca fue la meta'
const RESUMEN = ' En resumen, todo cambia.'
const TRANSCRIPT = join(dirname(MD ?? '/tmp/x/script.md'), 'transcript-referente.txt')
function inyectarF34() {
  let t = leer().replace(/^---\n[\s\S]*?\n---\n/, '')
  t = FM + t.split('\n').map(l => (l.startsWith(RESUMEN_LINEA) && !l.endsWith(RESUMEN) ? l + RESUMEN : l)).join('\n')
  assert.ok(t.includes(RESUMEN), 'la copia trae el párrafo del «en resumen»')
  writeFileSync(MD, t)
  writeFileSync(TRANSCRIPT, ['[00:00] Hoy te enseño el sistema que uso para escribir guiones.', '[00:12] Primero, el gancho: una promesa concreta en diez segundos.',
    '[00:31] Luego la prueba en pantalla, sin anunciarla.', '[01:05] Y al final, una regla que sirva fuera del video.', ''].join('\n'))
}

const CASOS = {
  escritorio: { escribir: 'Pero te lo juro', marca: 'Mira', color: 'verde' },
  telefono: { escribir: 'No necesitas más Agentes IA', marca: 'Cuáles', color: 'azul', antesMarca: '¿' },
}

for (const [disp, vp] of [['escritorio', { width: 1280, height: 860, deviceScaleFactor: 2 }], ['telefono', { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true }]]) {
  const caso = CASOS[disp]
  const ctx = await navegador.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor, isMobile: vp.isMobile, hasTouch: vp.hasTouch })
  await ctx.addInitScript(() => { localStorage.setItem('mission-control-theme', 'light'); localStorage.setItem('mission-control-theme-hasta', String(Date.now() + 864e5))
    // el portapapeles se registra aquí: WebKit sin ventana no deja leerlo de vuelta
    window.__COPIADO__ = null; const nav = navigator; const cb = nav.clipboard ?? {}; Object.defineProperty(nav, 'clipboard', { configurable: true, value: { ...cb, writeText: async t => { window.__COPIADO__ = t } } }) })
  const page = await ctx.newPage()
  const errores = []; page.on('pageerror', e => errores.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(m.text()) })
  inyectarFase2()
  inyectarF34()
  const putsAntes = puts, alAbrir = leer()
  await page.goto(`${BASE}/?modo=panel&ruta=${encodeURIComponent(MD)}`)
  // 1) El .md abre en «Editor»; abrir y no tocar no escribe
  await page.locator('[data-editor-notion]').waitFor({ timeout: 30_000 })
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').innerText(), 'Editor', `${disp}: abre en Editor`)
  assert.deepEqual(await page.locator('[role="tab"]').allInnerTexts(), ['Editor', 'Limpio', 'Markdown'], `${disp}: conmutador`)
  await dormir(2500)
  assert.equal(puts, putsAntes, `${disp}: abrir sin tocar no hace PUT`)
  assert.equal(leer(), alAbrir, `${disp}: abrir sin tocar no cambia el archivo`)
  resumen.medidas[`${disp}-imagenes`] = await page.evaluate(() => [...document.querySelectorAll('[data-editor-notion] img')].map(i => ({ ruta: i.getAttribute('data-ruta'), ok: i.complete && i.naturalWidth > 0 })))
  resumen.medidas[`${disp}-callouts-levy`] = await page.locator('[data-editor-notion] div[data-callout][data-tipo="levy"]').count()
  resumen.medidas[`${disp}-pie`] = await page.locator('[data-cuenta]').innerText()
  assert.match(resumen.medidas[`${disp}-pie`], /palabras · tu voz [\d,.\s]+ · ~\d+:\d\d/, `${disp}: pie con palabras, voz y duración`)
  resumen.medidas[`${disp}-indice-lateral`] = await page.locator('[data-indice]').count()
  await captura(page, `${disp}-1-editor`)

  // ── Fase 2 ──
  const tactil = disp === 'telefono'
  const tocar = loc => (tactil ? loc.tap() : loc.click())
  // a) la sugerencia se pinta como Google Docs y la propuesta va lado a lado (en el teléfono, una debajo de la otra)
  assert.equal(await page.locator('[data-editor-notion] del[data-sug]').innerText(), 'simples', `${disp}: borrado tachado`)
  assert.equal(await page.locator('[data-editor-notion] ins[data-sug]').innerText(), 'sencillos', `${disp}: insertado en color`)
  assert.equal(await page.locator('[data-editor-notion] ins[data-sug]').getAttribute('title'), 'más natural', `${disp}: el porqué al pasar`)
  assert.equal(await page.locator('[data-sugerencias-boton]').innerText(), 'Sugerencias (2)', `${disp}: «Sugerencias (n)» en la barra`)
  const lado = await page.evaluate(() => {
    const o = document.querySelector('[data-editor-notion] [data-propuesta-original]').getBoundingClientRect(), l = document.querySelector('[data-editor-notion] div[data-tipo="propuesta"]').getBoundingClientRect()
    return { ladoALado: Math.abs(o.top - l.top) < 4 && l.left > o.right - 2, debajo: l.top >= o.bottom - 2 }
  })
  resumen.medidas[`${disp}-propuesta`] = lado
  assert.ok(tactil ? lado.debajo : lado.ladoALado, `${disp}: propuesta ${tactil ? 'una debajo de la otra' : 'lado a lado'} (${JSON.stringify(lado)})`)
  await page.locator('[data-propuesta-acciones]').scrollIntoViewIfNeeded()
  await captura(page, `${disp}-f2-1-propuesta`)

  // b) seleccionar → «Comentar» → el Redactor sale con esa cita; al agregarlo queda subrayado (sin tocar el .md)
  const lineaGancho = leer().split('\n').find(l => l.startsWith('No necesitas más Agentes'))
  const cita = 'fuego de Prometeo', iCita = lineaGancho.indexOf(cita)
  assert.ok(await enParrafo(page, 'No necesitas más Agentes', iCita, iCita + cita.length), `${disp}: selección a comentar`)
  await page.locator('[data-burbuja] [data-burbuja-comentar]').waitFor({ timeout: 5000 })
  // los botones de la burbuja no roban el foco (preventDefault en pointerdown): en el teléfono se tocan con el dedo
  await tocar(page.locator('[data-burbuja] [data-burbuja-comentar]'))
  await page.locator('[data-redactor]').waitFor({ timeout: 5000 })
  assert.equal(await page.locator('[data-redactor] q').innerText(), cita, `${disp}: el Redactor trae la cita`)
  assert.match(await page.locator('[data-redactor] b').innerText(), /script\.md:\d+$/, `${disp}: con su línea`)
  await captura(page, `${disp}-f2-2-comentar`)
  const antesComentar = leer()
  await page.locator('[data-redactor] textarea').fill('Prueba de comentario')
  await page.locator('[data-redactor] button[type="submit"]').click()
  await esperar(() => page.locator('[data-editor-notion] .comentado').count(), 4000, 'lo comentado se subraya')
  assert.equal(await page.locator('[data-editor-notion] .comentado').innerText(), cita, `${disp}: subrayado justo lo citado`)
  await dormir(1200)
  assert.equal(leer(), antesComentar, `${disp}: comentar no escribe en el .md`)
  await captura(page, `${disp}-f2-3-comentado`)
  // el botón «Comentar» de la barra hace lo mismo con lo seleccionado; en el escritorio, además, «Preguntar a Levy»
  const cita2 = 'rueda de hamster', iCita2 = lineaGancho.indexOf(cita2)
  assert.ok(await enParrafo(page, 'No necesitas más Agentes', iCita2, iCita2 + cita2.length), `${disp}: segunda selección`)
  await tocar(page.locator('[data-comentar]'))
  await page.locator('[data-redactor]').waitFor({ timeout: 5000 })
  assert.equal(await page.locator('[data-redactor] q').innerText(), cita2, `${disp}: «Comentar» de la barra trae la cita`)
  await tocar(page.locator('[data-redactor] button[type="button"]'))
  await esperar(async () => (await page.locator('[data-redactor]').count()) === 0, 3000, 'cancelar cierra el Redactor')
  if (!tactil) {
    assert.ok(await enParrafo(page, 'No necesitas más Agentes', iCita2, iCita2 + cita2.length), `${disp}: selección a preguntar`)
    await page.locator('[data-burbuja] [data-burbuja-preguntar]').click()
    await page.locator('[data-redactor][data-pregunta]').waitFor({ timeout: 5000 })
    assert.equal(await page.locator('[data-redactor] q').innerText(), cita2, `${disp}: «Preguntar a Levy» trae la cita`)
    await page.keyboard.press('Escape')
    await esperar(async () => (await page.locator('[data-redactor]').count()) === 0, 3000, 'Esc cierra el Redactor')
  }
  assert.equal(leer(), antesComentar, `${disp}: abrir y cancelar no escribe`)

  // c) aceptar la sugerencia: cambia solo esa línea y queda «sencillos» (escritorio por la tarjeta, teléfono por el panel)
  let antes = leer(), ahora, dif
  if (tactil) {
    await tocar(page.locator('[data-sugerencias-boton]'))
    await page.locator('[data-panel-sugerencias] li[data-sugerencia]').waitFor({ timeout: 3000 })
    await captura(page, `${disp}-f2-4-panel`)
    await tocar(page.locator('[data-panel-sugerencias] li[data-sugerencia] [data-aceptar]'))
  } else {
    await page.locator('[data-editor-notion] ins[data-sug]').click()
    await page.locator('[data-tarjeta-sugerencia]').waitFor({ timeout: 3000 })
    assert.match(await page.locator('[data-tarjeta-sugerencia]').innerText(), /más natural/, `${disp}: la tarjeta trae el porqué`)
    await captura(page, `${disp}-f2-4-tarjeta`)
    await page.locator('[data-tarjeta-sugerencia] [data-aceptar]').click()
  }
  ahora = await guardadoTras(page, antes, 'aceptar sugerencia', t => !t.includes('{~~'))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-sugerencia`] = dif
  assert.equal(dif.quitadas.length, 1, `${disp}: aceptar cambia una línea`); assert.equal(dif.puestas.length, 1, `${disp}: aceptar cambia una línea`)
  assert.equal(dif.puestas[0], dif.quitadas[0].replace(SUG_MD, 'te darás cuenta que son super sencillos.'), `${disp}: queda «sencillos»`)
  if (tactil && await page.locator('[data-panel-sugerencias]').count()) await page.locator('[data-panel-sugerencias] button[aria-label="Cerrar"]').tap()

  // d) «Usar la de Levy» en la propuesta: cambian solo esas líneas
  antes = ahora
  await tocar(page.locator('[data-propuesta-acciones] [data-accion="aceptar"]'))
  ahora = await guardadoTras(page, antes, 'usar la de Levy', t => !t.includes('[!propuesta]'))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-propuesta`] = dif
  assert.deepEqual(sinBlancas(dif.puestas), [PROP_ALTERNATIVA], `${disp}: entra la de Levy`)
  assert.deepEqual(sinBlancas(dif.quitadas), [PROP_ORIGINAL, '> [!propuesta] más directo', `> ${PROP_ALTERNATIVA}`], `${disp}: se van la tuya y el callout`)
  assert.equal(await page.locator('[data-propuesta-acciones]').count(), 0, `${disp}: sin botones de propuesta`)

  // e) cambio externo (Levy escribe el archivo): «Levy editó aquí», el aviso de la barra; rechazar lo deja como estaba
  const antesExterno = ahora
  writeFileSync(MD, antesExterno.split('\n').map(l => (l.startsWith(EXTERNO_LINEA) ? l + EXTERNO_SUG : l)).join('\n'))
  // la marca y el aviso nacen juntos al adoptar el cambio; el aviso vive 7 s, así que se esperan a la vez y se lee al llegar
  const [, textoAviso] = await Promise.all([
    page.locator('[data-editor-notion] [data-levy-edito] span').waitFor({ timeout: 12000 }),
    page.locator('[data-aviso-levy]').waitFor({ timeout: 12000 }).then(() => page.locator('[data-aviso-levy]').innerText()),
  ])
  assert.equal(textoAviso, 'Levy dejó 1 sugerencia', `${disp}: aviso en la barra`)
  assert.equal(await page.locator('[data-editor-notion] .levy-edito').count(), 1, `${disp}: un bloque marcado`)
  assert.ok((await page.locator('[data-editor-notion] .levy-edito').innerText()).startsWith(EXTERNO_LINEA), `${disp}: marca el bloque que cambió`)
  await page.evaluate(() => document.querySelector('[data-editor-notion] .levy-edito').scrollIntoView({ block: 'center' }))
  await dormir(300)
  await captura(page, `${disp}-f2-5-levy-edito`)
  await esperar(async () => (await page.locator('[data-editor-notion] [data-levy-edito]').count()) === 0, 12_000, 'la marca se desvanece')
  antes = leer()
  if (tactil) {
    await page.locator('[data-editor-notion] ins[data-sug]').tap()
    await page.locator('[data-tarjeta-sugerencia] [data-rechazar]').tap()
  } else {
    await page.locator('[data-sugerencias-boton]').click()
    await page.locator('[data-panel-sugerencias] li[data-sugerencia]').waitFor({ timeout: 3000 })
    const junto = await page.evaluate(() => { const h = document.querySelector('[data-editor-notion]').getBoundingClientRect(), p = document.querySelector('[data-panel-sugerencias]').getBoundingClientRect(); return { hoja: Math.round(h.width), panel: Math.round(p.width), alLado: p.left >= h.right } })
    resumen.medidas[`${disp}-panel`] = junto
    assert.ok(junto.alLado && junto.hoja > junto.panel, `${disp}: el panel va al lado de la hoja, más angosto (${JSON.stringify(junto)})`)
    await captura(page, `${disp}-f2-6-panel`)
    await page.locator('[data-panel-sugerencias] li[data-sugerencia] [data-rechazar]').click()
  }
  ahora = await guardadoTras(page, antes, 'rechazar sugerencia', t => !t.includes('{++'))
  assert.equal(ahora, antesExterno, `${disp}: rechazar deja la línea como estaba`)

  // f) Historial: la copia en /tmp no está en git
  await page.locator('[data-historial-boton]').click()
  await page.locator('[data-historial] [data-sin-historial]').waitFor({ timeout: 5000 })
  await captura(page, `${disp}-f2-7-historial`)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-historial]').count(), 0, `${disp}: Esc cierra el historial`)

  // 2) Escribir en un párrafo: el archivo cambia solo en esa línea
  antes = leer()
  assert.ok(await enParrafo(page, caso.escribir), `${disp}: párrafo a editar`)
  const agregado = disp === 'escritorio' ? ' Prueba-escritorio.' : ' Prueba-telefono.'
  await page.keyboard.type(agregado, { delay: 15 })
  ahora = await guardadoTras(page, antes, 'escribir', t => t.includes(agregado))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-escribir`] = dif
  assert.equal(dif.quitadas.length, 1, `${disp}: escribir cambia una línea`); assert.equal(dif.puestas.length, 1, `${disp}: escribir cambia una línea`)
  assert.equal(dif.puestas[0], dif.quitadas[0] + agregado, `${disp}: la línea es la misma más lo escrito`)
  await captura(page, `${disp}-2-escrito`)

  // 3) «/» → casilla
  antes = ahora
  await page.keyboard.press('Enter')
  await page.keyboard.type('/cas', { delay: 40 })
  await page.locator('[data-menu-slash] [data-bloque="casilla"]').waitFor({ timeout: 5000 })
  await captura(page, `${disp}-3-menu-slash`)
  if (disp === 'escritorio') await page.keyboard.press('Enter'); else await page.locator('[data-menu-slash] [data-bloque="casilla"]').click()
  await page.keyboard.type('Tarea de prueba', { delay: 15 })
  ahora = await guardadoTras(page, antes, 'casilla', t => t.includes('- [ ] Tarea de prueba'))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-casilla`] = dif
  assert.equal(dif.quitadas.filter(x => x.trim()).length, 0, `${disp}: la casilla no quita nada`)
  assert.deepEqual(dif.puestas.filter(x => x.trim()), ['- [ ] Tarea de prueba'], `${disp}: entra la casilla`)
  assert.ok(await page.locator('[data-editor-notion] ul[data-type="taskList"] li', { hasText: 'Tarea de prueba' }).count(), `${disp}: se ve la casilla`)

  // 4) Pegar una imagen: se sube junto al .md y entra con su ruta relativa
  antes = ahora
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
  const pegadasAntes = new Set(readdirSync(carpetaMd).filter(f => f.startsWith('pegada-')))
  await page.evaluate(async () => {
    const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC'
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'prueba.png', { type: 'image/png' }))
    const ev = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'clipboardData', { value: dt })
    document.querySelector('[data-editor-notion]').dispatchEvent(ev)
  })
  ahora = await guardadoTras(page, antes, 'imagen', t => /!\[prueba\]\(pegada-/.test(t))
  const nuevas = readdirSync(carpetaMd).filter(f => f.startsWith('pegada-') && !pegadasAntes.has(f))
  assert.equal(nuevas.length, 1, `${disp}: aparece la imagen en la carpeta`)
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-imagen`] = dif
  assert.equal(dif.quitadas.filter(x => x.trim()).length, 0, `${disp}: la imagen no quita nada`)
  assert.deepEqual(dif.puestas.filter(x => x.trim()), [`![prueba](${nuevas[0]})`], `${disp}: entra la imagen relativa`)
  await esperar(() => page.evaluate(n => { const i = document.querySelector(`[data-editor-notion] img[data-ruta="${n}"]`); return !!i && i.complete && i.naturalWidth > 0 }, nuevas[0]), 5000, 'la imagen pegada se ve')
  await captura(page, `${disp}-4-imagen`)

  // 5) Resaltar una selección con color (burbuja → paleta)
  antes = ahora
  const desde = caso.antesMarca ? caso.antesMarca.length : 0
  assert.ok(await enParrafo(page, (caso.antesMarca ?? '') + caso.marca, desde, desde + caso.marca.length), `${disp}: selección a resaltar`)
  await page.locator('[data-burbuja]').waitFor({ timeout: 5000 })
  await page.locator('[data-burbuja] [data-resaltar]').click()
  await page.locator(`[data-burbuja] button[data-color="${caso.color}"]`).waitFor({ timeout: 3000 })
  await captura(page, `${disp}-5-burbuja-colores`)
  await page.locator(`[data-burbuja] button[data-color="${caso.color}"]`).click()
  ahora = await guardadoTras(page, antes, 'resaltar', t => t.includes(`<mark data-color="${caso.color}">`))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-resaltar`] = dif
  assert.equal(dif.quitadas.length, 1, `${disp}: resaltar cambia una línea`); assert.equal(dif.puestas.length, 1, `${disp}: resaltar cambia una línea`)
  assert.equal(dif.puestas[0], dif.quitadas[0].replace(caso.marca, `<mark data-color="${caso.color}">${caso.marca}</mark>`), `${disp}: la línea lleva el resaltado`)
  assert.ok(await page.locator(`[data-editor-notion] mark[data-color="${caso.color}"]`).count(), `${disp}: se ve el resaltado`)
  await page.evaluate(() => document.querySelector('[data-editor-notion]').editor.commands.setTextSelection(1))
  await dormir(200)
  await captura(page, `${disp}-6-resaltado`)

  // 6) Índice (teléfono: hoja desde el pie), ⌘F y enfoque (escritorio)
  if (disp === 'telefono') {
    await page.locator('[data-pie] button[aria-label="Secciones"]').click()
    await page.locator('[data-indice-hoja]').waitFor({ timeout: 3000 })
    await captura(page, `${disp}-7-indice`)
    await page.locator('[data-indice-hoja] li button').nth(2).click(); await dormir(600)
    assert.equal(await page.locator('[data-indice-hoja]').count(), 0, `${disp}: el índice se cierra al elegir`)
  } else {
    await page.keyboard.press('Meta+f')
    await page.locator('[data-buscar] input').waitFor({ timeout: 3000 })
    await page.keyboard.type('principios'); await dormir(300)
    resumen.medidas.buscar = await page.locator('.buscar-coincide, .buscar-actual').count()
    assert.ok(resumen.medidas.buscar >= 2, `${disp}: ⌘F resalta coincidencias (${resumen.medidas.buscar})`)
    await page.keyboard.press('Enter'); await dormir(300)
    await captura(page, `${disp}-7-buscar`)
    await page.keyboard.press('Escape'); await dormir(200)
    assert.equal(await page.locator('[data-buscar]').count(), 0, `${disp}: Esc cierra la búsqueda`)
    await page.keyboard.press('Meta+Shift+f'); await dormir(300)
    assert.ok(await page.locator('[data-salir-enfoque]').count(), `${disp}: ⌘⇧F entra al enfoque`)
    assert.equal(await page.locator('[role="tablist"]').isVisible(), false, `${disp}: enfoque oculta la barra`)
    await captura(page, `${disp}-8-enfoque`)
    await page.locator('[data-salir-enfoque]').click(); await dormir(200)
  }

  // barra fija: al bajar, sigue arriba
  await page.evaluate(() => { const s = document.querySelector('[data-hilo]'); s.scrollTop = 2200 }); await dormir(500)
  const barra = await page.evaluate(() => { const r = document.querySelector('[role="tablist"]').getBoundingClientRect(); return { top: Math.round(r.top) } })
  resumen.medidas[`${disp}-barra-tras-scroll`] = barra
  assert.ok(barra.top >= 0 && barra.top < 60, `${disp}: la barra queda fija (${barra.top})`)
  await captura(page, `${disp}-9-barra-fija`)
  // Limpio + Copiar (con lo escrito)
  await page.locator('[role="tab"]', { hasText: 'Limpio' }).click(); await dormir(800)
  await page.evaluate(() => { document.querySelector('[data-hilo]').scrollTop = 0 })
  await captura(page, `${disp}-10-limpio`)
  await page.locator('[data-copiar-limpio]').click(); await dormir(300)
  const copiado = await page.evaluate(() => window.__COPIADO__)
  writeFileSync(join(SALIDA, `${disp}-copiado.txt`), copiado ?? '')
  assert.ok(copiado?.startsWith('No necesitas más Agentes IA'), `${disp}: copia empieza bien`)
  assert.ok(copiado.includes(agregado.trim()), `${disp}: Limpio trae lo escrito en el Editor`)
  for (const x of ['Levy', '|', '![', '<mark', 'Tarea de prueba']) assert.ok(!copiado.includes(x), `${disp}: sin «${x}»`)
  // ⌘E: Editor ⇄ Markdown
  if (disp === 'escritorio') {
    await page.locator('[role="tab"]', { hasText: 'Editor' }).click(); await page.locator('[data-editor-notion]').waitFor({ timeout: 5000 })
    await page.keyboard.press('Meta+e'); await dormir(500)
    assert.ok(await page.locator('textarea[aria-label="Texto del documento"]').count(), '⌘E abre Markdown')
    await captura(page, `${disp}-11-cmd-e-markdown`)
    await page.keyboard.press('Meta+e'); await dormir(800)
    assert.ok(await page.locator('[data-editor-notion]').count(), '⌘E vuelve al Editor')
    resumen.medidas.tooltip = await page.locator('[role="tab"]', { hasText: 'Editor' }).getAttribute('title')
  }
  // ── Fases 3 y 4 ──
  if (!(await page.locator('[data-editor-notion]').count())) { await page.locator('[role="tab"]', { hasText: 'Editor' }).click(); await page.locator('[data-editor-notion]').waitFor({ timeout: 5000 }) }
  await page.evaluate(() => { document.querySelector('[data-hilo]').scrollTop = 0 }); await dormir(400)
  /** Abre una opción: en el escritorio desde la barra si está ahí; si no (o en el teléfono), desde «Más». */
  const desdeMas = async id => {
    await tocar(page.locator('[data-mas]'))
    await page.locator(`[data-menu-mas] [data-mas-opcion="${id}"]`).waitFor({ timeout: 3000 })
    return page.locator(`[data-menu-mas] [data-mas-opcion="${id}"]`)
  }
  // la barra cabe: nada se sale de la pantalla y todo se puede tocar
  const barraF34 = await page.evaluate(() => [...document.querySelectorAll('[role="tablist"] ~ div button, [role="tablist"] ~ div a')].filter(b => b.getClientRects().length)
    .map(b => { const r = b.getBoundingClientRect(); return { t: (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().slice(0, 24), izq: Math.round(r.left), der: Math.round(r.right), alto: Math.round(r.height) } }))
  resumen.medidas[`${disp}-f34-barra`] = barraF34
  for (const b of barraF34) assert.ok(b.izq >= 0 && b.der <= vp.width, `${disp}: «${b.t}» cabe en la barra (${b.izq}–${b.der})`)
  const grueso = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  resumen.medidas[`${disp}-pointer-coarse`] = grueso
  if (tactil && grueso) for (const b of barraF34) assert.ok(b.alto >= 30, `${disp}: «${b.t}» se puede tocar (${b.alto} px)`)
  await captura(page, `${disp}-f34-1-barra`)

  // a) Propiedades: editar `estado` cambia solo esa línea
  antes = leer()
  assert.ok(antes.startsWith(FM), `${disp}: la copia trae el frontmatter`)
  const valorEstado = page.locator('[data-propiedades] [data-propiedad="estado"] input[aria-label="estado"]')
  assert.equal(await valorEstado.inputValue(), 'borrador', `${disp}: la propiedad se ve`)
  await captura(page, `${disp}-f34-2-propiedades`)
  await valorEstado.fill('listo'); await valorEstado.press('Enter')
  ahora = await guardadoTras(page, antes, 'propiedad', t => t.startsWith('---\nestado: listo\n---\n'))
  dif = diffLineas(antes, ahora)
  resumen.medidas[`${disp}-diff-propiedad`] = dif
  assert.deepEqual(dif, { quitadas: ['estado: borrador'], puestas: ['estado: listo'] }, `${disp}: cambia solo la línea de la propiedad`)

  // b) Plegar una sección: se esconde en pantalla, el archivo no cambia ni se manda nada
  antes = leer(); let putsPlegar = puts
  const triangulo = page.locator('[data-editor-notion] h2', { hasText: 'Estructura' }).locator('[data-plegar]')
  await triangulo.scrollIntoViewIfNeeded()
  await tocar(triangulo)
  // el triángulo responde a mousedown (un toque real lo emite); si el toque simulado no lo trae, se anota y se usa clic
  const porToque = await esperar(() => page.locator('[data-editor-notion] [data-plegado-oculto]').count(), 1500, 'pliega').then(() => true, () => false)
  resumen.medidas[`${disp}-plegar-por-toque`] = porToque
  if (!porToque) await triangulo.click()
  await esperar(() => page.locator('[data-editor-notion] [data-plegado-oculto]').count(), 3000, 'la sección se pliega')
  resumen.medidas[`${disp}-plegados`] = await page.locator('[data-editor-notion] [data-plegado-oculto]').count()
  await captura(page, `${disp}-f34-3-plegado`)
  await dormir(1500)
  assert.equal(leer(), antes, `${disp}: plegar no cambia el archivo`)
  assert.equal(puts, putsPlegar, `${disp}: plegar no hace PUT`)
  await (porToque ? tocar(triangulo) : triangulo.click())
  await esperar(async () => (await page.locator('[data-editor-notion] [data-plegado-oculto]').count()) === 0, 3000, 'se despliega')
  // «Plegar todo» desde «Más» y de vuelta
  await tocar(await desdeMas('plegar'))
  await esperar(() => page.locator('[data-editor-notion] [data-plegado-oculto]').count(), 3000, 'plegar todo')
  await tocar(await desdeMas('plegar'))
  await esperar(async () => (await page.locator('[data-editor-notion] [data-plegado-oculto]').count()) === 0, 3000, 'desplegar todo')
  assert.equal(leer(), antes, `${disp}: plegar todo no cambia el archivo`)

  // c) Teleprompter: avanza solo; Esc cierra
  await tocar(await desdeMas('teleprompter'))
  await page.locator('[data-teleprompter]').waitFor({ timeout: 3000 })
  await tocar(page.locator('[data-teleprompter] [data-tp-pausa]'))
  await dormir(2500)
  const avance = await page.evaluate(() => document.querySelector('[data-teleprompter] > div').scrollTop)
  resumen.medidas[`${disp}-teleprompter-avance`] = avance
  assert.ok(avance > 0, `${disp}: el teleprompter avanza (${avance})`)
  await captura(page, `${disp}-f34-4-teleprompter`)
  await page.keyboard.press('Escape')
  await esperar(async () => (await page.locator('[data-teleprompter]').count()) === 0, 3000, 'Esc cierra el teleprompter')

  // d) Crítico: al menos un aviso (el «en resumen» inyectado), en el margen o como punto; nunca reescribe
  antes = leer()
  await tocar(page.locator('[data-critico-boton]'))
  await esperar(() => page.locator('[data-editor-notion] [data-regla="resumen"]').count(), 4000, 'aviso del crítico')
  resumen.medidas[`${disp}-critico`] = await page.locator('[data-critico-boton]').innerText().catch(() => '')
  resumen.medidas[`${disp}-critico-avisos`] = await page.locator('[data-editor-notion] [data-f34-clic="critico"][data-regla]').count()
  await page.evaluate(() => document.querySelector('[data-editor-notion] [data-regla="resumen"]').scrollIntoView({ block: 'center' })); await dormir(300)
  await captura(page, `${disp}-f34-5-critico`)
  await tocar(page.locator('[data-critico-apagar]'))
  await esperar(async () => (await page.locator('[data-editor-notion] [data-regla="resumen"]').count()) === 0, 3000, 'apagar el crítico')
  assert.equal(leer(), antes, `${disp}: el crítico no escribe`)
  await page.evaluate(() => { document.querySelector('[data-hilo]').scrollTop = 0 }); await dormir(300)

  // e) Exportar a Word: 200 con un zip (.docx), y el clic descarga
  let docx
  if (tactil) docx = await desdeMas('word')
  else { await page.locator('[data-exportar]').click(); docx = page.locator('[data-exportar-docx]'); await docx.waitFor({ timeout: 3000 }) }
  await captura(page, `${disp}-f34-6-exportar`)
  const href = await docx.getAttribute('href')
  const pk = await page.evaluate(async h => { const r = await fetch(h); const b = new Uint8Array(await r.arrayBuffer()); return { estado: r.status, tipo: r.headers.get('content-type'), zip: b[0] === 0x50 && b[1] === 0x4b, bytes: b.length } }, href)
  resumen.medidas[`${disp}-docx`] = pk
  assert.ok(pk.estado === 200 && pk.zip && pk.bytes > 1000, `${disp}: el .docx responde 200 y es un zip (${JSON.stringify(pk)})`)
  const [bajada] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), tocar(docx)])
  const destinoDocx = join(SALIDA, `${disp}-f34-export.docx`); await bajada.saveAs(destinoDocx)
  assert.equal(readFileSync(destinoDocx).subarray(0, 2).toString('latin1'), 'PK', `${disp}: la descarga es un .docx`)
  if (await page.locator('[data-exportar-docx], [data-menu-mas]').count()) await page.keyboard.press('Escape')

  // f) `/cita` con una búsqueda: sin diario en el entorno de prueba (o sin esa frase) dice que no hay y no inserta nada
  antes = leer()
  assert.ok(await enParrafo(page, RESUMEN_LINEA), `${disp}: párrafo para /cita`)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/cita', { delay: 40 })
  await page.locator('[data-menu-slash] [data-guion="cita"]').waitFor({ timeout: 5000 })
  await captura(page, `${disp}-f34-7-slash-cita`)
  await page.locator('[data-menu-slash] [data-guion="cita"]').click()
  await page.locator('[data-dialogo-guion="cita"] input').waitFor({ timeout: 3000 })
  await page.locator('[data-dialogo-guion="cita"] input').fill('frase que no existe zqxw')
  await esperar(async () => (await page.locator('[data-dialogo-guion="cita"]').innerText()).match(/Sin dato|No se pudo|«/), 8000, 'la búsqueda de /cita responde')
  const textoCita = await page.locator('[data-dialogo-guion="cita"]').innerText()
  resumen.medidas[`${disp}-cita`] = textoCita.split('\n').slice(-1)[0]
  assert.match(textoCita, /Sin dato: no encontré esa frase textual/, `${disp}: /cita sin resultados lo dice`)
  await captura(page, `${disp}-f34-8-cita`)
  await page.keyboard.press('Escape')
  await esperar(async () => (await page.locator('[data-dialogo-guion]').count()) === 0, 3000, 'Esc cierra /cita')
  await page.evaluate(() => document.querySelector('[data-editor-notion]').editor.commands.focus())
  await page.keyboard.press('Backspace')
  await dormir(1500)
  assert.equal(leer(), antes, `${disp}: /cita sin resultado no inserta nada`)

  // g) Retención sin token: «sin dato», sin inventar curva
  await page.evaluate(() => { document.querySelector('[data-hilo]').scrollTop = 0 }); await dormir(300)
  await tocar(await desdeMas('retencion'))
  await page.locator('[data-retencion] input').fill('dQw4w9WgXcQ')
  await tocar(page.locator('[data-retencion] button[type="submit"]'))
  await page.locator('[data-retencion] [data-sin-dato]').waitFor({ timeout: 8000 })
  assert.match(await page.locator('[data-retencion] [data-sin-dato]').innerText(), /^Sin dato/, `${disp}: Retención dice «sin dato»`)
  assert.equal(await page.locator('[data-editor-notion] [data-ret]').count(), 0, `${disp}: sin curva pintada`)
  await captura(page, `${disp}-f34-9-retencion`)
  await tocar(page.locator('[data-retencion] button[aria-label="Cerrar"]'))

  // h) Pantalla dividida con el transcript de prueba
  if (tactil) await tocar(await desdeMas('dividir')); else await page.locator('[data-dividir]').click()
  await page.locator('[data-dividido] input[aria-label="Buscar nota"]').waitFor({ timeout: 3000 })
  await page.locator('[data-dividido] input[aria-label="Buscar nota"]').fill('transcript')
  const nota = page.locator('[data-dividido] aside button[title$="transcript-referente.txt"]')
  await nota.waitFor({ timeout: 5000 })
  await tocar(nota)
  await page.locator('[data-dividido] aside', { hasText: 'el gancho: una promesa concreta' }).waitFor({ timeout: 8000 })
  assert.ok(await page.locator('[data-dividido] [data-editor-notion]').count() >= 1, `${disp}: el editor sigue al lado`)
  const divi = await page.evaluate(() => { const ed = document.querySelector('[data-dividido] [data-editor-notion]').getBoundingClientRect(), a = document.querySelector('[data-dividido] aside').getBoundingClientRect(); return { alLado: a.left >= ed.right - 2, debajo: a.top >= ed.bottom - 2, ancho: Math.round(a.width) } })
  resumen.medidas[`${disp}-dividido`] = divi
  assert.ok(tactil ? divi.debajo : divi.alLado, `${disp}: el panel va ${tactil ? 'abajo' : 'al lado'} (${JSON.stringify(divi)})`)
  if (tactil) await page.locator('[data-dividido] aside').scrollIntoViewIfNeeded()
  await captura(page, `${disp}-f34-10-dividido`)
  await tocar(page.locator('[data-dividido] aside button[aria-label="Cerrar el panel"]'))
  await esperar(async () => (await page.locator('[data-dividido]').count()) === 0, 3000, 'cerrar la división')
  resumen.medidas[`${disp}-llamadas`] = [...new Set(llamadas)]

  assert.deepEqual(errores, [], `${disp}: sin errores (${errores.join(' | ')})`)
  await ctx.close()
}
await navegador.close(); servidor.close()
writeFileSync(join(SALIDA, 'resumen.json'), JSON.stringify(resumen, null, 2))
rmSync(dist, { recursive: true, force: true })
console.log(JSON.stringify(resumen.medidas, null, 2))
console.log('OK ·', resumen.capturas.length, 'capturas en', SALIDA)
process.exit(0)
