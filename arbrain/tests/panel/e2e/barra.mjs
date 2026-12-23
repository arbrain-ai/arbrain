// Desde arbrain/ con ARBRAIN_PLAYWRIGHT_MODULE y ESBUILD_MODULE apuntando a las instalaciones locales.
// pesado render -- node tests/panel/e2e/barra.mjs [antes]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const { chromium, webkit } = await import(process.env.ARBRAIN_PLAYWRIGHT_MODULE ?? 'playwright')
const { build } = await import(process.env.ESBUILD_MODULE ?? 'esbuild')
const antes = process.argv[2] === 'antes'
const estado = antes ? 'antes' : 'despues'
const salida = process.env.SALIDA

// Montar Contenido y las filas originales, sin cargar visores ni sesiones del Taller.
const bundle = await build({
  entryPoints: ['tests/panel/e2e/barra.tsx'], write: false, bundle: true, outfile: 'barra.js',
  jsx: 'automatic', loader: { '.module.css': 'local-css' }, minify: true,
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  plugins: [{ name: 'aislar', setup(b) {
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'ruta', namespace: 'doble' }))
    b.onLoad({ filter: /.*/, namespace: 'doble' }, () => ({ contents: `
      export const useRouter=()=>({push(){}}), usePathname=()=>'/chat', useSearchParams=()=>new URLSearchParams(location.search)
      export const redirect=()=>{}, notFound=()=>{}, useParams=()=>({})
    ` }))
    b.onLoad({ filter: /PanelDerecho\.tsx$/ }, ({ path }) => ({
      loader: 'tsx', contents: readFileSync(path, 'utf8')
        .replace(/export const VistaFijada = memo[\s\S]*?\n}\)/, 'export const VistaFijada = () => null')
        .replace(/export function TallerPanel\(\) \{[\s\S]*?\n}/, 'export function TallerPanel() { return null }'),
    }))
  } }],
})
const archivo = ext => bundle.outputFiles.find(f => f.path.endsWith(ext)).text
const from = resolve('src/app/globals.css')
const globals = readFileSync(from, 'utf8').replace("'tailwindcss';", "'tailwindcss' source(none);\n@source '../features/cabina/panel';")
const estilos = await postcss([tailwind()]).process(globals, { from })
const css = `@font-face{font-family:Inter;src:url('/inter.woff2');font-weight:100 900}:root{--font-inter:Inter}` + estilos.css + '\n' + archivo('.css')
const js = archivo('.js')
console.log('Barra empaquetada', js.length, css.length)
for (const motor of [webkit, chromium]) {
  const browser = await motor.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 760 }, reducedMotion: 'reduce', deviceScaleFactor: 2 })
    const tactil = await browser.newContext({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const telefono = await tactil.newPage()
    const errores = []
    const vigilar = p => p.on('pageerror', e => { errores.push(e.message); console.error(e.stack?.slice(0, 600)) })
    vigilar(page)
    vigilar(telefono)
    context.on('page', vigilar)
    context.setDefaultTimeout(5000)
    tactil.setDefaultTimeout(5000)
    const guardadas = []
    const servir = async r => {
      const u = new URL(r.request().url())
      if (u.origin !== 'https://barra.invalid') return r.abort()
      if (u.pathname === '/inter.woff2') return r.fulfill({ path: 'public/piezas/fuentes/inter.woff2' })
      if (u.pathname === '/barra.js') return r.fulfill({ contentType: 'text/javascript', body: js })
      if (u.pathname === '/barra.css') return r.fulfill({ contentType: 'text/css', body: css })
      if (u.pathname === '/api/cabina/archivero' && r.request().method() === 'POST') {
        const c = r.request().postDataJSON()
        if (c.input?.ruta === 'sur/Plan.pdf') return r.fulfill({ status: 500, json: { error: 'El archivero no contestó.' } })
        const entrada = c.accion === 'guardar' ? { id: 'g1', nombre: c.nombre, input: c.input, guardadaEn: '2026-12-22T12:00:00Z', abiertoEn: null } : guardadas.find(e => e.id === c.id)
        guardadas.length = 0
        if (c.accion === 'guardar') guardadas.push(entrada)
        return r.fulfill({ json: { entrada } })
      }
      if (u.pathname !== '/') return r.fulfill({ json: { entradas: guardadas } })
      return r.fulfill({ contentType: 'text/html', body: `<!doctype html><html class="${u.searchParams.has('dark') ? 'dark' : ''}" lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/barra.css"><div id="raiz"></div><script src="/barra.js"></script></html>` })
    }
    await context.route('**/*', servir)
    await tactil.route('**/*', servir)
    const abrir = async (params, width = 1600) => {
      await page.setViewportSize({ width, height: 760 })
      await page.goto('https://barra.invalid/?' + params)
      await page.locator('header[data-barra-panel], header[data-cabecera-grupo]').first().waitFor()
      await page.evaluate(() => document.fonts.ready.then(() => true))
      assert.deepEqual(errores, [])
    }
    const tab = id => page.locator(`[data-clave="${id}"] [role=tab]`)
    const mas = page.getByRole('button', { name: 'Abrir una pestaña en el panel' })
    const foto = async (nombre, alto = 88) => {
      if (!salida || motor !== chromium) return
      const { x, width } = await page.locator('aside').boundingBox()
      await page.screenshot({ path: resolve(salida, nombre + '-' + estado + '.png'), clip: { x, y: 0, width, height: alto } })
    }
    const medir = () => page.locator('header').evaluate(h => {
      const tira = h.querySelector('nav')
      const caja = e => e.getBoundingClientRect()
      const inicio = caja(tira).left
      const mas = h.querySelector('[aria-haspopup=menu]')
      const libre = mas ? parseFloat(getComputedStyle(mas).marginRight) : 0
      const fin = caja(h.lastElementChild).right
      const exceso = tira.scrollWidth - tira.clientWidth
      const centros = [...h.querySelectorAll('[role=tab], [aria-haspopup=menu]'), document.querySelector('[data-accion-panel]')]
        .map(el => caja(el).left + caja(el).width / 2)
      const pasos = centros.slice(1).map((x, i) => x - centros[i])
      return { ancho: Math.round(caja(h.closest('aside')).width), ocupado: Math.round(fin - inicio - libre) + exceso,
        exceso, libre: Math.round(libre), alto: caja(h).height, pasos,
        tapa: fin > caja(document.querySelector('[data-accion-panel]')).left }
    })
    for (const tema of ['claro', 'oscuro']) {
      const color = tema === 'oscuro' ? '&dark' : ''
      await abrir('ancho=409' + color)
      await page.waitForTimeout(260) // termina la entrada del lateral (220 ms)
      await foto('lateral-' + tema)
      for (const ancho of [320, 393, 409, 520]) {
        await page.locator('aside').evaluate((el, n) => el.style.width = n + 'px', ancho)
        const m = await medir()
        console.log(motor.name(), tema, JSON.stringify(m))
        assert.equal(m.ancho, ancho)
        assert.equal(m.tapa, false)
        const flechas = await page.locator('header .lucide-maximize-2').count()
        const expandir = await page.locator('header [data-testid=enfoque-panel]').count()
        console.log(motor.name(), tema, 'lateral', ancho, { flechas, expandir })
        assert.equal(flechas, antes ? 1 : 0)
        assert.equal(await mas.count(), 1)
        if (!antes) {
          assert.equal(m.alto, 53)
          assert.equal(m.exceso, 0)
          await acomodo(page)
          await soloPestanas(page)
          assert.equal(expandir, 0)
          assert.deepEqual(await page.locator('[role=tab] span:visible').allTextContents(), ['Taller']) // solo la abierta dice su nombre
          assert.equal(await page.getByRole('tab', { name: 'Calendario' }).count(), 1)
          assert.equal(await tab('taller').getAttribute('aria-selected'), 'true')
        }
      }
      await abrir('ventana&docs' + color, 1120)
      await foto('ventana-' + tema)
      if (!antes) assert.ok(await tab('guia').locator('span').evaluate(el => el.scrollWidth <= el.clientWidth))
      assert.equal(await page.locator('[role=tab] span:visible').count(), 5)
      if (!antes) {
        const nombres = await page.locator('[role=tab] span:visible').allTextContents()
        console.log(motor.name(), tema, 'ventana 1120', JSON.stringify(nombres))
        assert.deepEqual(nombres, ['Calendario', 'Plan.pdf · 1', 'Plan.pdf · 2',
          'Guía de observación de las aves migratorias de la laguna.pdf', 'Taller'])
      }
      assert.ok((await tab('cal').boundingBox()).x >= 80)
    }
    if (!antes) await interacciones({ page, telefono, abrir, tab, foto })
    if (!antes) await tableta(telefono)
    assert.deepEqual(errores, [])
    console.log(motor.name(), estado, 'OK')
  } finally { await browser.close() }
}

/** Escritorio (22 dic 2026): además de las pestañas, la barra solo lleva sus × de esquina y un «+»; Guardar va en el clic derecho. */
async function soloPestanas(page) {
  const sobran = await page.locator('header button:not([role=tab])').evaluateAll(l => l.map(b => b.getAttribute('aria-label')))
  assert.deepEqual(sobran.filter(n => !n.startsWith('Cerrar ')), ['Abrir una pestaña en el panel'])
}

/** Las pestañas empiezan a la izquierda, el «+» sigue a la última y solo el Taller queda a la derecha; la × no ensancha su pestaña. */
async function acomodo(page) {
  const m = await page.locator('header').evaluate(h => {
    const caja = e => e.getBoundingClientRect()
    const pestanas = [...h.querySelectorAll('nav [data-clave]')], taller = h.querySelector(':scope > [data-clave=taller]')
    const mas = caja(h.querySelector('[aria-haspopup=menu]')), cab = caja(h)
    const iguales = (a, b) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 && Math.abs(a.top - b.top) < 1
    const sep = pestanas.slice(1).map((p, i) => caja(p).left - caja(pestanas[i]).right)
    return { inicio: caja(pestanas[0]).left - cab.left, trasUltima: mas.left - caja(pestanas.at(-1)).right, sep, aire: caja(taller).left - mas.right,
      // La abierta es más ancha (dice su nombre): se compara con una cerrada.
      gemelo: iguales(mas, caja(pestanas.find(p => !p.dataset.activa) ?? pestanas[0])),
      crece: [...pestanas, taller].map(p => caja(p).width - caja(p.querySelector('[role=tab]')).width),
      visibles: [...h.querySelectorAll('[aria-label^="Cerrar "]')].filter(x => getComputedStyle(x).opacity !== '0').length }
  })
  assert.ok(m.inicio <= 20, JSON.stringify(m))
  // El «+» es una pieza más: misma caja y misma separación (6 px con el zoom).
  assert.ok(m.gemelo, JSON.stringify(m))
  for (const x of [...m.sep, m.trasUltima]) assert.ok(Math.abs(x - 6) < 1, JSON.stringify(m))
  assert.ok(m.aire > 0, JSON.stringify(m))
  assert.ok(m.crece.every(n => Math.abs(n) < 1), JSON.stringify(m))
  assert.equal(m.visibles, 0) // sin el mouse encima no hay ninguna ×, tampoco en la abierta
}

/** Con el dedo no hay clic derecho ni rueda: una tableta conserva ×, marcador y «+». */
async function tableta(p) {
  await p.setViewportSize({ width: 1180, height: 820 })
  await p.goto('https://barra.invalid/?ancho=409&docs')
  await p.locator('[data-clave=norte] [role=tab]').tap()
  await p.locator('[data-clave=norte] button[aria-label^=Cerrar]').waitFor()
  await p.locator('header').getByRole('button', { name: 'Guardar', exact: true }).waitFor()
  await p.locator('header').getByRole('button', { name: 'Abrir una pestaña en el panel' }).tap()
  await p.getByRole('menu', { name: 'Abrir en el panel' }).waitFor()
  console.log('OK tableta con sus botones')
}

async function interacciones({ page, telefono, abrir, tab, foto }) {
  const tooltip = page.getByRole('tooltip')
  // Íconos propios: «Plan» trae bandera; se elige otro con el clic derecho y «Automático» lo devuelve. Una sección fija no lo ofrece.
  await abrir('ancho=409&docs')
  const trazo = id => tab(id).locator('svg').first().getAttribute('class')
  assert.match(await trazo('norte'), /lucide-flag/)
  assert.match(await trazo('guia'), /lucide-file-text/)
  await tab('norte').click()
  await page.waitForTimeout(260)
  await foto('abierta-con-nombre')
  await tab('norte').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Cambiar ícono' }).click()
  await foto('elegir-icono', 460)
  await page.getByRole('menuitemradio', { name: 'Ajedrez' }).click()
  assert.match(await trazo('norte'), /lucide-chess-knight/)
  assert.match(await trazo('sur'), /lucide-flag/)
  assert.equal(await tab('sur').innerText(), '') // ya no hay otra igual: sin número
  await tab('norte').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Cambiar ícono' }).click()
  await page.getByRole('menuitem', { name: /^Automático/ }).click()
  assert.match(await trazo('norte'), /lucide-flag/)
  await tab('cal').click({ button: 'right' })
  assert.equal(await page.getByRole('menuitem', { name: 'Cambiar ícono' }).count(), 0)
  await page.keyboard.press('Escape')
  await abrir('ancho=409&docs')
  await acomodo(page)
  const opacidad = id => page.locator(`[data-clave=${id}] [aria-label^="Cerrar "]`).evaluate(x => getComputedStyle(x).opacity)
  await tab('taller').hover()
  await page.waitForTimeout(220)
  assert.deepEqual([await opacidad('taller'), await opacidad('sur')], ['1', '0'])
  await tab('sur').hover()
  assert.equal(await tooltip.count(), 0) // el rótulo espera a que te detengas
  await page.waitForTimeout(220)
  assert.deepEqual([await opacidad('taller'), await opacidad('sur')], ['0', '1'])
  await foto('hover')
  await tooltip.waitFor()
  await page.locator('[data-clave=sur]').getByRole('button', { name: /^Cerrar/ }).click()
  await tab('sur').waitFor({ state: 'detached' })
  assert.equal(await tab('taller').getAttribute('aria-selected'), 'true') // cerrar otra no cambia la que ves
  await page.locator('header').getByRole('button', { name: 'Abrir una pestaña en el panel' }).click()
  const abierto = await page.getByRole('menu', { name: 'Abrir en el panel' }).boundingBox()
  assert.ok(abierto.x >= 0 && abierto.x + abierto.width <= page.viewportSize().width + 1, JSON.stringify(abierto))
  assert.ok(abierto.x >= (await page.locator('aside').boundingBox()).x - 1, 'el menú del «+» tapa el chat')
  await foto('mas-abierto', 420)
  // Lo elegido nace donde estaba el «+» y el «+» se recorre un lugar.
  const mas = page.locator('header [aria-haspopup=menu]'), donde = await mas.boundingBox()
  await page.getByRole('menuitem', { name: /^Estrategia/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-tira] > [data-clave]').length === 4)
  await page.mouse.move(300, 400)
  await page.waitForTimeout(260)
  const nueva = await page.locator('[data-tira] > [data-clave]').last().boundingBox()
  assert.ok(Math.abs(nueva.x - donde.x) < 1, JSON.stringify({ nueva, donde }))
  await acomodo(page)
  await foto('elegida')
  const pulsar = tecla => page.keyboard.press(tecla)
  const seleccion = id => page.locator(`[data-clave="${id}"] [aria-selected=true]`).waitFor()
  const navegacion = page.locator('header [role=tab] span:visible')
  const margen = async () => {
    assert.equal(await page.locator('header[data-tauri-drag-region] [data-tira][data-tauri-drag-region]').count(), 1)
    assert.equal(await page.locator('button[data-tauri-drag-region]').count(), 0)
    assert.ok((await page.locator('[data-barra-panel]').boundingBox()).x >= 80)
  }
  const dentro = async el => {
    const r = await el.boundingBox()
    assert.ok(r.x >= 0 && r.x + r.width <= page.viewportSize().width + 1, JSON.stringify(r))
  }
  for (const color of ['', '&dark']) {
    for (const ancho of [320, 393, 409, 520]) {
      await telefono.setViewportSize({ width: ancho, height: 760 })
      await telefono.goto('https://barra.invalid/?movil&fija' + color)
      const fila = telefono.locator('[data-fila-pestanas]')
      await fila.waitFor()
      assert.equal(await fila.locator('[role=tab] span:visible').count(), 2)
      const nombres = await fila.locator('[role=tab] span:visible').allTextContents()
      console.log('móvil', ancho, JSON.stringify(nombres))
      assert.deepEqual(nombres, ['Calendario', 'Taller'])
      assert.ok(await fila.getByRole('button', { name: 'Volver a Levy' }).isVisible())
      const boton = await fila.locator('[aria-haspopup=menu]').boundingBox()
      assert.ok(boton.x >= 0 && boton.x + boton.width <= ancho)
      const movilCal = fila.locator('[role=tab][data-clave=cal]')
      await movilCal.tap()
      await fila.locator('[data-clave=cal][aria-selected=true]').waitFor()
      assert.equal(await fila.getByRole('button', { name: 'Cerrar Calendario' }).count(), 0)
    }
    await abrir('ancho=409&zoom=1.25&docs' + color)
    assert.equal(await tab('norte').innerText(), '1')
    assert.equal(await tab('sur').innerText(), '2')
    assert.equal(await tab('sur').getAttribute('aria-label'), 'Plan.pdf · 2')
    await tab('sur').hover()
    await tooltip.waitFor()
    assert.equal(await tooltip.innerText(), 'Plan.pdf · 2')
    await dentro(tooltip)
    if (color) await foto('documentos', 136)
    await tab('guia').hover()
    assert.match(await tooltip.innerText(), /de la laguna.pdf/)
    await dentro(tooltip)
    await tab('cal').click()
    await seleccion('cal')
    // Elegir un documento no mueve nada: Guardar vive en el clic derecho.
    const derecha = async () => { await page.waitForTimeout(240); const b = await tab('taller').boundingBox(); return Math.round(b.x + b.width) }
    const inicial = await derecha()
    await tab('norte').click()
    await seleccion('norte')
    await soloPestanas(page)
    assert.equal(await derecha(), inicial)
    const deClave = page.getByRole('menu', { name: 'Pestaña', exact: true })
    const opcion = nombre => deClave.getByRole('menuitem', { name: nombre })
    await tab('cal').click({ button: 'right' })
    await deClave.waitFor()
    await dentro(deClave)
    assert.equal(await opcion('Guardar').count(), 0, 'una sección del panel no se guarda')
    await pulsar('Escape')
    await tab('norte').click({ button: 'right' })
    await dentro(deClave)
    await page.waitForTimeout(160)
    await foto('menu-pestana' + (color ? '-oscuro' : '-claro'), 420)
    await opcion('Guardar').click()
    await deClave.waitFor({ state: 'detached' })
    await tab('norte').click({ button: 'right' })
    await opcion('Quitar de Guardadas').click()
    await deClave.waitFor({ state: 'detached' })
    await tab('norte').click({ button: 'right' })
    await opcion('Guardar').waitFor()
    await pulsar('Escape')
    // Si el archivero falla, el menú se queda y dice por qué.
    await tab('sur').click({ button: 'right' })
    await opcion('Guardar').click()
    assert.equal(await deClave.getByRole('alert').innerText(), 'El archivero no contestó.')
    await pulsar('Escape')
    // La rueda cierra (también la que no está a la vista) y no la elige; el menú la devuelve a su lugar.
    await tab('sur').click({ button: 'middle' })
    await tab('sur').waitFor({ state: 'detached' })
    await seleccion('norte')
    await tab('norte').click({ button: 'right' })
    await opcion('Reabrir «Plan.pdf»').click()
    await seleccion('sur')
    assert.deepEqual(await page.locator('[data-tira] > [data-clave]').evaluateAll(l => l.map(e => e.dataset.clave)), ['cal', 'norte', 'sur', 'guia'])
    await tab('sur').click({ button: 'right' })
    await opcion('Cerrar pestaña').click()
    await tab('sur').waitFor({ state: 'detached' })
    // Clic derecho en lo vacío de la barra: las secciones, donde está el cursor.
    const menu = page.getByRole('menu', { name: 'Abrir en el panel' })
    const barra = await page.locator('header[data-barra-panel]').boundingBox()
    const alTaller = await tab('taller').boundingBox() // el aire queda justo antes del Taller
    await page.mouse.click(alTaller.x - 10, barra.y + barra.height / 2, { button: 'right' })
    await menu.waitFor()
    await dentro(menu)
    await page.waitForTimeout(160)
    await foto('menu-barra' + (color ? '-oscuro' : '-claro'), 700)
    await menu.locator('[data-reabrir]').click()
    await menu.waitFor({ state: 'detached' })
    await seleccion('sur')
    await tab('sur').click({ button: 'middle' })
    await tab('sur').waitFor({ state: 'detached' })
    await tab('cal').click()
    await seleccion('cal')
    await pulsar('Meta+0')
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-zoom')), '1')
  }
  console.log('OK móvil, anclada, zoom, homónimas, clic derecho, Guardar, rueda, reabrir y barra vacía')
  await abrir('ancho=520&docs')
  await page.mouse.move(500, 100)
  await page.locator('[data-accion-panel] button').focus()
  // WebKit de macOS incluye botones al recorrer con Opción+Tab.
  const retroceder = page.context().browser().browserType().name() === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab'
  // De la tecla del panel hacia atrás no hay pestañas: se entra por el Taller, la última de la barra.
  await tab('taller').focus()
  await pulsar(retroceder)
  assert.match(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), /^Abrir una pestaña/) // las × no son parada
  await pulsar(retroceder)
  assert.ok(await tab('guia').evaluate(el => el === document.activeElement))
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /de la laguna.pdf/)
  await tab('cal').hover()
  assert.equal(await tooltip.innerText(), 'Calendario')
  await page.mouse.move(500, 100)
  await pulsar('Enter')
  await seleccion('guia')
  await pulsar('Alt+ArrowLeft')
  await page.waitForFunction(() => document.querySelector('[data-clave="guia"]').nextElementSibling?.dataset.clave === 'sur')
  assert.match(await tab('guia').innerText(), /^Guía de/)
  // Lo mismo sin puntero: ⌥↓ abre el menú de la pestaña, las flechas lo recorren y Esc devuelve el foco.
  await page.waitForTimeout(60) // ⌥← devuelve el foco a la pestaña en el cuadro siguiente.
  await tab('guia').focus()
  await pulsar('Alt+ArrowDown')
  const deTeclado = page.getByRole('menu', { name: 'Pestaña', exact: true })
  await deTeclado.waitFor()
  const enfocada = () => page.evaluate(() => document.activeElement?.textContent)
  await page.waitForFunction(() => document.activeElement?.textContent === 'Guardar')
  await pulsar('ArrowUp')
  assert.match(await enfocada(), /^Abrir otra pestaña/)
  await pulsar('Escape')
  await deTeclado.waitFor({ state: 'detached' })
  assert.ok(await tab('guia').evaluate(el => el === document.activeElement))
  await pulsar('Control+q')
  await tab('guia').waitFor({ state: 'detached' })
  await pulsar('Control+Shift+t')
  await seleccion('guia')
  await pulsar('Control+q')
  await tab('guia').waitFor({ state: 'detached' })
  await pulsar('Control+t')
  const deSecciones = page.getByRole('menu', { name: 'Abrir en el panel' })
  await deSecciones.waitFor()
  assert.match(await enfocada(), /^Reabrir/)
  await pulsar('ArrowDown')
  assert.match(await enfocada(), /^Calendario/)
  await pulsar('Escape')
  await deSecciones.waitFor({ state: 'detached' })
  const a = await tab('sur').boundingBox(), b = await tab('cal').boundingBox()
  await page.mouse.move(a.x + 15, a.y + 15)
  await page.mouse.down()
  await page.mouse.move(b.x + 2, b.y + 15, { steps: 10 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('[data-tira] > :first-child').dataset.clave === 'sur')
  assert.match(await tab('sur').innerText(), /^Plan\.pdf · 2$/) // al arrastrarla quedó abierta
  await page.waitForTimeout(150) // arrastre.ts suprime el clic residual de soltar durante 120 ms.
  await tab('cal').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fijar pestaña' }).click()
  await page.locator('[data-clave=cal][data-anclada]').waitFor()
  await tab('cal').click({ button: 'middle' })
  assert.equal(await tab('cal').count(), 1, 'la rueda no cierra una fijada')
  await page.locator('[data-accion-panel] button').click()
  await page.locator('aside').waitFor({ state: 'detached' })
  await page.locator('[data-accion-panel] button').click()
  await tab('cal').waitFor()
  console.log('OK foco, Enter, ⌥←, ⌥↓, Ctrl+Q, Ctrl+T, Ctrl+⇧+T, arrastre, clic derecho y ocultar/reabrir')
  for (const salir of ['Escape', 'volver', 'reducir', 'Meta+.']) {
    await pulsar('Meta+.')
    const volver = page.getByTestId('pantalla-completa-volver')
    await volver.waitFor()
    await margen()
    assert.equal(await navegacion.count(), 4)
    if (salir === 'volver') await volver.click()
    else if (salir === 'reducir') await page.getByTestId('enfoque-panel').click()
    else await pulsar(salir)
    await volver.waitFor({ state: 'detached' })
    assert.equal(await navegacion.count(), 1)
  }
  // Con cero pestañas, el panel ofrece las secciones en grande y la barra vacía conserva su clic derecho.
  await abrir('ancho=409&vacio')
  await page.getByText('El panel está vacío').waitFor()
  await foto('vacio', 700)
  await page.locator('aside').getByRole('menuitem', { name: /^Lo que|^Calendario/ }).first().click()
  await page.locator('aside [role=tab]').waitFor()
  await pulsar('Control+q')
  await page.locator('aside [data-reabrir]').click()
  await page.locator('aside [role=tab]').waitFor()
  await pulsar('Control+q')
  const vacia = await page.locator('header[data-barra-panel]').boundingBox()
  await page.mouse.click(vacia.x + vacia.width / 2, vacia.y + vacia.height / 2, { button: 'right' })
  await deSecciones.waitFor()
  await pulsar('Escape')
  console.log('OK cero pestañas')
  await abrir('ancho=520&division')
  await page.waitForSelector('header[data-ranura="1"]')
  assert.equal(await navegacion.count(), 2) // la abierta de cada parte
  assert.equal(await page.locator('header .lucide-maximize-2').count(), 0)
  await abrir('ventana&division&docs&fija')
  await page.waitForSelector('header[data-ranura="1"]')
  assert.equal(await navegacion.count(), 5)
  // Dividido, cada parte tiene su barra: el clic derecho en la de la derecha abre ahí lo que se elija.
  const der = page.locator('header[data-ranura="1"]'), cajaDer = await der.boundingBox()
  await page.mouse.click(cajaDer.x + 200, cajaDer.y + cajaDer.height / 2, { button: 'right' })
  await page.getByRole('menuitem', { name: /^Tu negocio/ }).click()
  await der.getByRole('tab', { name: 'Tu negocio' }).waitFor()
  await foto('dividida')
  await der.getByRole('tab', { name: 'Tu negocio' }).click({ button: 'middle' })
  await der.getByRole('tab', { name: 'Tu negocio' }).waitFor({ state: 'detached' })
  await pulsar('Meta+b')
  await page.waitForSelector('[data-testid=alternar-columna][aria-pressed=false]')
  await page.getByTestId('alternar-columna').click()
  await page.waitForSelector('[data-testid=alternar-columna][aria-pressed=true]')
  console.log('OK enfoque, cuatro salidas y dos divisiones con ⌘B')
  await abrir('ventana&docs&zoom=1.25', 1120)
  await margen()
  await tab('guia').hover()
  assert.match(await tooltip.innerText(), /de la laguna.pdf/)
  await dentro(tooltip)
  await tab('sur').click()
  await seleccion('sur')
  await soloPestanas(page)
  await tab('sur').click({ button: 'middle' })
  await tab('sur').waitFor({ state: 'detached' })
  await pulsar('Meta+=')
  assert.equal(await page.evaluate(() => localStorage.getItem('mc-ui-zoom:ventana-1')), '1.35')
  await pulsar('Meta+0')
  await page.setViewportSize({ width: 409, height: 760 })
  assert.equal(await navegacion.count(), 4)
  await page.setViewportSize({ width: 1120, height: 760 })
  const otra = await page.context().newPage()
  otra.setDefaultTimeout(3500)
  await otra.goto('https://barra.invalid/?ancho=409')
  await otra.locator('[data-clave=cal]').waitFor()
  await tab('norte').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mover al panel principal' }).click()
  await tab('norte').waitFor({ state: 'detached' })
  const recibida = otra.locator('[data-clave=norte] [role=tab]')
  await recibida.waitFor()
  assert.match(await recibida.innerText(), /^(Plan\.pdf)?$/)
  await recibida.click({ button: 'right' })
  await otra.getByRole('menuitem', { name: 'Mover a la ventana 1' }).click()
  await tab('norte').waitFor()
  assert.equal(await tab('norte').innerText(), 'Plan.pdf')
  await otra.close()
  await tab('norte').click()
  await pulsar('Control+q')
  await tab('norte').waitFor({ state: 'detached' })
  console.log('OK ventana 1120/409, zoom propio, rueda, ida y vuelta entre páginas y Ctrl+Q')
}
