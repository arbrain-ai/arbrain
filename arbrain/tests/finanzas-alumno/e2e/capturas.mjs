// Capturas de Finanzas del alumno (26 nov 2026). Esbuild + Tailwind + Chrome sin pantalla, con la API simulada y un
// alumno de EJEMPLO (cifras inventadas, nadie real). Mismo camino que tests/finanzas/e2e/capturas.mjs.
//   node tests/finanzas-alumno/e2e/capturas.mjs <carpeta de salida>      (desde arbrain/)
// Escenarios: el panel claro y oscuro, la sección a lo ancho, la tarjeta del hilo, el primer día (sin meses), el teléfono
// y la subida de un estado (archivo de prueba por el selector real, sin el diálogo del sistema).
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = resolve(aqui, '../../..')
const SALIDA = resolve(process.argv[2] ?? join(tmpdir(), 'finanzas-alumno-capturas'))
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ESBUILD = process.env.ESBUILD ?? execFileSync('sh', ['-c', 'ls ~/.npm/_npx/*/node_modules/.bin/esbuild | head -1']).toString().trim()
const dist = mkdtempSync(join(tmpdir(), 'finanzas-alumno-e2e-')), perfil = mkdtempSync(join(tmpdir(), 'finanzas-alumno-chrome-'))
const dormir = ms => new Promise(r => setTimeout(r, ms))
mkdirSync(SALIDA, { recursive: true })

execFileSync(ESBUILD, [join(aqui, 'entrada.tsx'), '--bundle', '--format=iife', '--platform=browser', `--outfile=${join(dist, 'entrada.js')}`, '--jsx=automatic',
  '--loader:.module.css=local-css', '--loader:.css=css', `--tsconfig=${join(raiz, 'tsconfig.json')}`, '--define:process.env.NODE_ENV="development"', '--define:process.env={}', '--log-level=error'], { cwd: raiz, stdio: 'inherit' })
execFileSync('node', ['-e', `
const postcss = require('postcss'), tw = require('@tailwindcss/postcss'), fs = require('fs')
const src = fs.readFileSync('src/app/globals.css', 'utf8') + '\\n' + fs.readFileSync('src/shared/movimiento/movimiento.css', 'utf8')
postcss([tw()]).process(src, { from: 'src/app/globals.css' }).then(r => fs.writeFileSync(${JSON.stringify(join(dist, 'globals.css'))}, r.css))`], { cwd: raiz, stdio: 'inherit' })

const ESTATICO = process.env.NEXT_ESTATICO ?? join(homedir(), 'Developer/artificial-brain/arbrain/.next/static')
const caras = existsSync(join(ESTATICO, 'css')) ? [...new Set(readdirSync(join(ESTATICO, 'css')).filter(f => f.endsWith('.css'))
  .flatMap(f => readFileSync(join(ESTATICO, 'css', f), 'utf8').match(/@font-face\{font-family:Inter;[^}]*\}/g) ?? []))].join('\n') : ''
const PAGINA = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"><link rel="stylesheet" href="/entrada.css"><style>${caras}:root{--font-inter:${caras ? '"Inter",' : ''}-apple-system}body{margin:0;background:var(--background);color:var(--foreground);font:14px var(--font-sans,-apple-system),system-ui,sans-serif;-webkit-font-smoothing:antialiased}</style><div id="raiz"></div><script src="/entrada.js"></script></html>`

// El alumno de EJEMPLO: tres meses cerrados con el formato de Rumbo, leídos por la MISMA regla (finanzas-cierres.ts).
const { leerMes, juntarMeses } = await import(join(raiz, 'server/src/cliente/finanzas-cierres.ts')).catch(() => ({}))
if (!leerMes) throw new Error('corre con tsx: npx tsx tests/finanzas-alumno/e2e/capturas.mjs <salida>')
const miles = n => n.toLocaleString('en-US')
const cierre = (m, trabajo, salidas, decision, tanteo) => {
  const entro = trabajo + 4500, salio = salidas.reduce((a, [, n]) => a + n, 0)
  return leerMes(m, [`# Finanzas · ${m}`, 'Fuente: estados de cuenta (EJEMPLO)', '## Entró', `- Trabajo: $${miles(trabajo)}`, '- Proyecto de diseño: $4,500', `**Total entró: $${miles(entro)}**`,
    '## Salió', ...salidas.map(([c, n]) => `- ${c}: $${miles(n)}`), '- (pago a la tarjeta $7,500 = transferencia, no gasto)', `**Total salió: $${miles(salio)}**`,
    '## El espacio', `**entró − salió = $${miles(entro - salio)}**  (tanteo previo: «${tanteo}»)`, '## Mi decisión', `- ${decision}`].join('\n'))
}
const MESES = juntarMeses([
  cierre('2026-10', 28000, [['Renta', 9000], ['Comida', 6200], ['Transporte', 2100], ['Servicios', 1800], ['Suscripciones', 1400], ['Cajero', 2000], ['Intereses de la tarjeta', 600], ['Otros', 1200]], 'Cancelar dos suscripciones que no uso', 'como 10 mil'),
  cierre('2026-09', 25500, [['Renta', 9000], ['Comida', 6900], ['Transporte', 2400], ['Servicios', 1800], ['Suscripciones', 2300], ['Otros', 2700]], 'Pagar la tarjeta completa', 'como 8 mil'),
  cierre('2026-08', 25500, [['Renta', 9000], ['Comida', 7600], ['Otros', 10800]], 'Ver en qué se me va el cajero', 'no sé'),
  cierre('2026-07', 24000, [['Renta', 9000], ['Comida', 8100], ['Otros', 9200]], 'Anotar el cajero', 'no sé'),
], [])
let estados = [
  { nombre: 'banco-octubre-2026.pdf', bytes: 412000, subido: Date.UTC(2026, 10, 2, 16) },
  { nombre: 'tarjeta-octubre-2026.csv', bytes: 18000, subido: Date.UTC(2026, 10, 2, 16) },
]
let vacio = false
const datos = () => ({ activo: true, carpeta: '.claude/memory/project/mi-rumbo/finanzas', meses: vacio ? [] : MESES, estados: vacio ? [] : estados, rutina: { existe: true, activa: false, proxima: null } })

const servidor = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname
  const json = (o, st = 200) => res.writeHead(st, { 'content-type': 'application/json' }).end(JSON.stringify(o))
  if (p === '/') { vacio = u.searchParams.get('vacio') === '1'; return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGINA) }
  if (p === '/api/mis-finanzas') return json(datos())
  if (p === '/api/mis-finanzas/estados' && req.method === 'POST') {
    let cuerpo = ''; for await (const c of req) cuerpo += c
    const nombres = [...cuerpo.matchAll(/filename="([^"]+)"/g)].map(m => m[1])
    estados = [...nombres.map(n => ({ nombre: n, bytes: 1000, subido: Date.now() })), ...estados]
    return json({ ok: true, guardados: nombres })
  }
  if (p.startsWith('/api/rutinas/')) return json({ ok: true })
  if (p.startsWith('/_next/static/')) { const m = join(ESTATICO, p.slice('/_next/static/'.length)); if (existsSync(m)) return res.writeHead(200, { 'content-type': 'font/woff2' }).end(readFileSync(m)) }
  const f = join(dist, p); if (existsSync(f)) return res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'text/javascript' }).end(readFileSync(f))
  res.writeHead(404).end()
})
await new Promise(r => servidor.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${servidor.address().port}`

const PUERTO = 9600 + Math.floor(Math.random() * 300)
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' })
const fin = () => { try { chrome.kill('SIGKILL') } catch {} servidor.close() }
process.on('exit', fin); setTimeout(() => { console.log('TIEMPO AGOTADO'); fin(); process.exit(2) }, 180_000).unref()
async function pedir(r) { for (let i = 0; i < 60; i++) { try { return await (await fetch(`http://127.0.0.1:${PUERTO}${r}`)).json() } catch { await dormir(100) } } throw new Error('sin Chrome') }
const ws = new WebSocket((await pedir('/json/list')).find(t => t.type === 'page').webSocketDebuggerUrl)
await new Promise(r => (ws.onopen = r))
let n = 0; const esp = new Map(); const errores = []
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && esp.has(m.id)) { const [ok, mal] = esp.get(m.id); esp.delete(m.id); m.error ? mal(new Error(m.error.message)) : ok(m.result) } else if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description?.slice(0, 400)); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errores.push(JSON.stringify(m.params.args.map(a => a.value ?? a.description)).slice(0, 400)) }
const cdp = (method, params = {}) => new Promise((ok, mal) => { const id = ++n; esp.set(id, [ok, mal]); ws.send(JSON.stringify({ id, method, params })) })
const ev = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value }
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('DOM.enable')

async function foto(archivo, ancho) {
  await dormir(300)
  const alto = await ev(`Math.ceil(document.querySelector('[data-captura]').getBoundingClientRect().height)`)
  await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: Math.min(alto + 2, 5000), deviceScaleFactor: 2, mobile: ancho < 500 })
  await dormir(400)
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SALIDA, archivo), Buffer.from(data, 'base64')); console.log('foto', archivo)
}
async function ir(url, ancho) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: 1200, deviceScaleFactor: 2, mobile: ancho < 500 })
  await cdp('Page.navigate', { url: BASE + url }); await dormir(1500)
}

const escenarios = [
  ['panel-560-claro', '/?donde=panel&tema=claro', 560],
  ['panel-560-oscuro', '/?donde=panel&tema=oscuro', 560],
  ['seccion-980-claro', '/?donde=seccion&tema=claro', 980],
  ['hilo-640-claro', '/?donde=hilo&tema=claro', 640],
  ['primer-dia-560-claro', '/?donde=panel&tema=claro&vacio=1', 560],
  ['telefono-390-oscuro', '/?donde=panel&tema=oscuro&ancho=390', 390],
]
for (const [nombre, url, ancho] of escenarios) { await ir(url, ancho); await foto(`${nombre}.png`, ancho) }

// La subida: un archivo de prueba por el selector real; la sección dice «Listo: quedó…» y lo lista.
const prueba = join(dist, 'estado-noviembre-2026.pdf'); writeFileSync(prueba, '%PDF-1.4 ejemplo')
await ir('/?donde=panel&tema=claro', 560)
const { root } = await cdp('DOM.getDocument')
const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-testid="finanzas-archivo"]' })
await cdp('DOM.setFileInputFiles', { nodeId, files: [prueba] })
await dormir(1200)
const listo = await ev(`document.querySelector('[role=status]')?.textContent ?? ''`)
console.log('subida:', listo)
await foto('subida-560-claro.png', 560)

if (errores.length) { console.log('ERRORES EN LA PÁGINA:\n' + errores.join('\n')); fin(); process.exit(1) }
if (!/Listo: quedó estado-noviembre-2026\.pdf/.test(listo)) { console.log('la subida no dijo «Listo»'); fin(); process.exit(1) }
fin(); process.exit(0)
