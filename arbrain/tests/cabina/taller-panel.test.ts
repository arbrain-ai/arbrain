// El panel real, en memoria. Sin servidor, datos del disco ni conversaciones de otras ventanas.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { demoTablero } from '../../src/features/cabina/tablero-modelo'
import { esEdicionCliente } from '../../src/lib/edicion'

test('Taller abre la lista, recorre Operaciones y vuelve en un gesto, también por teclado', () => {
  const w = new Window({ url: 'https://example.invalid/' })
  Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const cargar = createRequire(import.meta.url)
  cargar.extensions['.css'] = mod => { mod.exports = {} }
  const { createRoot } = cargar('react-dom/client') as typeof import('react-dom/client')
  const base = '../../src/features/cabina/'
  function sustituir(rel: string, exports: object = {}) {
    const id = cargar.resolve(base + rel)
    cargar.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
  }
  const cliente = esEdicionCliente()
  const ejemplo = demoTablero()
  let datos = { ...ejemplo, terminales: [], internas: [], preparando: [], planes: [] } as typeof ejemplo
  const lecturas = new Set<string>()
  sustituir('datos', { useFuente: (url: string | null) => {
    if (url) lecturas.add(url)
    return url?.includes('trabajos') ? { data: datos } : {}
  } })
  sustituir('conversaciones', { useConversacionActiva: () => null, useTituloConversacion: (id: string) => id, useAbrirConversacion: () => () => {} })
  sustituir('panel/ventanas', { escuchar: () => {}, publicar: () => {}, mostrarPanel: () => {} })
  for (const rel of ['Cabina', 'panel/fijadas', 'panel/division-store', 'panel/telefono-pestanas', 'vistas/Documento', 'vistas/Servidores', 'panel/Secciones', 'panel/VisorResultados',
    'panel/Ventana', 'panel/VentanaDividida', 'panel/TerminalViva', 'panel/archivero', 'panel/bus', 'panel/PantallaCompleta',
    'panel/InternaDetalle', 'panel/EscucharDocumento', 'panel/ActividadViva', 'panel/ResponderAgente', 'panel/GastoAgente']) sustituir(rel)
  let aLevy = ''
  sustituir('documento/enviar', { pedirALevy: (texto: string) => { aLevy = texto } })
  sustituir('vistas/Rutinas', { urlRutinas: () => '/api/planning/crons' })
  sustituir('panel/ColaMemoriaTaller', { ColaMemoriaTaller: () => null })
  sustituir('panel/MemoriaTaller', { MemoriaTaller: () => 'Archivos de prueba' })
  sustituir('panel/RecursosTaller', { RecursosTaller: () => null })
  sustituir('panel/Reordenables', { Reordenables: () => 'Servicios de prueba' })
  sustituir('panel/Registro', { Registro: () => 'Eventos de prueba' })
  sustituir('../historia/GrafoGit', { GrafoGit: () => 'Grafo de prueba' })
  sustituir('../historia/Historia', { HistoriaTaller: () => 'Historia del dueño' })
  sustituir('../rutinas/RutinasViva', { VistaRutinasViva: () => 'Rutinas del dueño' })
  sustituir('../rutinas/RutinasCliente', { RutinasCliente: () => 'Rutinas locales' })
  sustituir('../computadora/ComputadoraCliente', { ComputadoraCliente: () => 'Recursos locales' })
  sustituir('../primer-dia/PrimerDia', { usePrimerDia: () => ({ data: { activo: cliente } }), PrimerDia: () => 'Bienvenida' })
  const { TallerPanel } = cargar(base + 'panel/PanelDerecho') as typeof import('../../src/features/cabina/panel/PanelDerecho')
  const { pedirSegmentoTaller } = cargar(base + 'panel/taller-segmento')
  const { abrirTallerDelPanel } = cargar(base + '../chat/lib/abrir-taller')
  const raiz = document.createElement('div')
  document.body.appendChild(raiz)
  const root = createRoot(raiz)
  const pintar = () => act(() => root.render(createElement(TallerPanel)))
  const buscar = (selector: string) => raiz.querySelector<HTMLButtonElement>(selector)
  const clic = (b?: HTMLElement | null) => { assert.ok(b, 'falta el botón'); act(() => b.click()) }
  const tecla = (key: string) => act(() => { document.activeElement!.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event) })
  const opciones = () => [...raiz.querySelectorAll<HTMLButtonElement>('nav button')]
  const volver = () => clic(buscar('[data-volver-agentes]'))
  const abrir = () => clic(buscar('[data-operaciones]'))
  try {
    localStorage.setItem('arbrain.panelDerecho', JSON.stringify({ taller: 'archivos', ancho: 410 }))
    pintar()
    assert.match(raiz.textContent, /Archivos de prueba/)
    volver()
    assert.match(raiz.textContent, cliente ? /Aún no has delegado/ : /Nadie trabaja/)
    assert.equal(document.activeElement, buscar('[data-operaciones]'))
    assert.equal(raiz.querySelectorAll('button').length, 1)
    assert.equal(buscar('[role=tablist]'), null)
    assert.deepEqual(JSON.parse(localStorage.getItem('arbrain.panelDerecho')!), { taller: 'terminales', ancho: 410 })
    datos = ejemplo
    pintar()
    const destinos = cliente
      ? ['Bienvenida', 'Archivos de prueba', 'Más actividad', 'Rutinas locales', 'Recursos locales']
      : ['Archivos de prueba', 'Más actividad', 'Grafo de prueba', 'Rutinas del dueño', 'Servicios de prueba', 'Eventos de prueba']
    for (const [i, texto] of destinos.entries()) {
      assert.ok(buscar('article[data-compacto]'))
      abrir()
      assert.equal(document.activeElement, opciones()[0])
      assert.equal(opciones().length, destinos.length)
      clic(opciones()[i])
      assert.ok(raiz.textContent.includes(texto), texto)
      if (texto === 'Más actividad') assert.equal(raiz.textContent.includes('Historia del dueño'), !cliente)
      assert.equal(document.activeElement, buscar('[data-volver-agentes]'))
      volver()
    }
    // La ficha de un encargo que preguntó: se lee qué preguntó y que es de Levy, sin pedirle nada al dueño.
    const ficha = () => buscar('[data-ficha-agente="900063"]')
    clic(buscar('[data-abrir-ficha="900063"]'))
    assert.equal(ficha()!.querySelector('[data-ficha-estado]')!.textContent, 'Le preguntó a Levy')
    assert.match(ficha()!.querySelector('[data-ficha-pregunta]')!.textContent!, /¿Lo firmo con tu nombre[\s\S]*Levy la contesta en su conversación\. Si la decisión es tuya, te la pregunta ahí/)
    assert.doesNotMatch(ficha()!.textContent!, /Requiere tu decisión|Te pregunta|te llega en unos minutos/)
    assert.equal(ficha()!.querySelector('[data-ficha-pasar]'), null)
    // Si ninguna conversación suya la tiene, lo dice y ofrece pasársela.
    datos = structuredClone(ejemplo)
    datos.terminales.find(x => x.id === 900063)!.subagente!.sinCoordinador = 'No se sabe qué conversación de Levy lo lanzó'
    act(() => root.render(createElement(TallerPanel, { key: 'suelta' } as object)))
    clic(buscar('[data-abrir-ficha="900063"]'))
    assert.equal(ficha()!.querySelector('[data-ficha-estado]')!.textContent, 'Pregunta sin atender')
    clic(ficha()!.querySelector<HTMLElement>('[data-ficha-pasar]'))
    assert.match(aLevy, /subagente «borrador del correo de bienvenida» \(agenteId 900063\)/)
    datos = ejemplo
    act(() => root.render(createElement(TallerPanel, { key: 'lista' } as object)))
    abrir()
    volver()
    assert.ok(buscar('article[data-compacto]'))
    abrir()
    tecla('End')
    assert.equal(document.activeElement, opciones().at(-1))
    tecla('ArrowDown')
    assert.equal(document.activeElement, opciones()[0])
    tecla('Escape')
    assert.ok(buscar('article[data-compacto]'))
    act(() => pedirSegmentoTaller('archivos'))
    act(() => abrirTallerDelPanel())
    assert.ok(buscar('article[data-compacto]'))
    abrir()
    // Solo lo que pide un gesto: uno no pudo terminar y otro se detuvo. La pregunta del encargo la tiene Levy y no se cuenta.
    clic([...raiz.querySelectorAll('button')].find(b => b.textContent?.trim() === '2 te esperan'))
    assert.ok(buscar('article[data-compacto]'))
    if (cliente) assert.ok([...lecturas].every(url => url.includes('trabajos')))
    act(() => root.render(null))
    w.location.search = '?demo-tablero=1'
    lecturas.clear()
    pintar()
    abrir()
    clic(opciones().find(b => b.textContent?.startsWith('Historial')))
    assert.match(raiz.textContent, /Modo demostración/)
    assert.doesNotMatch(raiz.textContent, /Historia del dueño/)
    act(() => pedirSegmentoTaller('archivos'))
    assert.match(raiz.textContent, /no disponible en la demostración/)
    assert.equal(lecturas.size, 0)
  } finally {
    act(() => root.unmount())
    w.close()
  }
})
