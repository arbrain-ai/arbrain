// Capturas del visor de video en el teléfono (30 nov 2026, Daniel: «con los videos en horizontal … no tenía barra como en
// YouTube para mover el video al minuto que quiera o expandir con la vista horizontal»). WebKit con viewport de iPhone,
// vertical (390x844) y horizontal (844x390), contra el banco /visor-lab montado como el panel del teléfono (panel=1).
// Modos (MODO=…): `panel` (por defecto) la vista documento como el panel del teléfono; `crudo` el enlace firmado abierto como
// página suelta (lo que hacía el enlace del chat en la app instalada antes del 30 nov); `archivo` el visor de archivos del chat.
//   ARBRAIN_PLAYWRIGHT_MODULE=<ruta a playwright> node tests/visor/capturas-movil.mjs <salida> <base> <video.mp4> [prefijo]
import { mkdirSync } from 'node:fs'
const { webkit } = await import(process.env.ARBRAIN_PLAYWRIGHT_MODULE ?? 'playwright')
const [, , SALIDA = '/tmp/visor-movil/capturas', base, VIDEO = '/tmp/visor-movil/clip.mp4', PREFIJO = ''] = process.argv
const BASE = base || process.env.ARBRAIN_DEV_URL || 'http://127.0.0.1:3411'
mkdirSync(SALIDA, { recursive: true })
const navegador = await webkit.launch()
const hecho = []
try {
  for (const [nombre, ancho, alto] of [['vertical', 390, 844], ['horizontal', 844, 390]]) {
    const ctx = await navegador.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
    const p = await ctx.newPage()
    const MODO = process.env.MODO ?? 'panel'
    let url = `${BASE}/visor-lab?panel=1&ancho=${ancho}&ruta=${encodeURIComponent(VIDEO)}`
    if (MODO === 'archivo') url = `${BASE}/visor-lab?archivo=1&ruta=${encodeURIComponent(VIDEO)}`
    if (MODO === 'crudo') url = BASE + (await (await fetch(`${BASE}/api/cabina/documento?ruta=${encodeURIComponent(VIDEO)}`)).json()).url
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 })
    await p.waitForFunction(() => { const v = document.querySelector('video'); return !!v && v.readyState >= 1 && v.duration > 0 }, null, { timeout: 120_000 })
    // Un salto a la mitad, como lo haría el dedo: si la barra está a la vista, se toca; si no, se registra.
    const barra = p.locator('[role=slider][aria-label="Posición"]').first()
    const caja = await barra.boundingBox().catch(() => null)
    const aLaVista = !!caja && caja.y >= 0 && caja.y + caja.height <= alto
    if (aLaVista) { await p.touchscreen.tap(caja.x + caja.width * 0.6, caja.y + caja.height / 2); await p.waitForTimeout(1500) }
    const datos = await p.evaluate(() => {
      const v = document.querySelector('video'), r = v.getBoundingClientRect(), b = document.querySelector('[role=slider][aria-label="Posición"]')?.getBoundingClientRect()
      const full = [...document.querySelectorAll('button')].find(x => /pantalla completa/i.test(x.getAttribute('aria-label') ?? ''))?.getBoundingClientRect()
      return { video: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], barra: b ? [Math.round(b.y), Math.round(b.bottom)] : null,
        botonCompleta: full ? [Math.round(full.y), Math.round(full.bottom)] : null, tiempo: document.querySelector('[class*=tiempo]')?.textContent, alto: innerHeight, scroll: document.scrollingElement.scrollHeight }
    })
    console.log(nombre, JSON.stringify({ aLaVista, ...datos }))
    const archivo = `${SALIDA}/${PREFIJO}${nombre}-${ancho}x${alto}.png`
    await p.screenshot({ path: archivo })
    hecho.push(archivo)
    // Un toque al botón de pantalla completa: en el iPhone debe ir a la nativa del <video> (webkitEnterFullscreen), la que gira.
    const boton = p.locator('button[aria-label="Pantalla completa"]').first()
    if (await boton.count()) {
      await p.evaluate(() => { window.__nativa = 0; HTMLVideoElement.prototype.webkitEnterFullscreen = function () { window.__nativa++ } })
      const b = await boton.boundingBox()
      await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(300)
      console.log(nombre, 'pantalla completa nativa (webkitEnterFullscreen) llamada:', await p.evaluate(() => window.__nativa), 'vez')
    }
    await ctx.close()
  }
} finally { await navegador.close() }
console.log(hecho.join('\n'))
