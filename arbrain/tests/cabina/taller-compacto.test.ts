// Prueba de interacción sin servidor. Sustituye las ventanas y la red, monta la lista y las tarjetas reales.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { demoTablero } from '../../src/features/cabina/tablero-modelo'
import type { Trabajos } from '../../src/features/cabina/trabajos-modelo'

test('Agentes muestra controles y abre solo el detalle elegido. Historial conserva las entregas', () => {
  const w = new Window({ url: 'https://example.invalid/' })
  Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const cargar = createRequire(import.meta.url)
  const { createRoot } = cargar('react-dom/client') as typeof import('react-dom/client')
  const base = '../../src/features/cabina/'
  cargar.extensions['.css'] = mod => { mod.exports = {} }
  const sustituir = (rel: string, exports: object) => {
    const id = cargar.resolve(base + rel)
    cargar.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
  }
  let pieza: string | undefined, abierto: number | undefined, aLevy: string | undefined
  sustituir('conversaciones', { useConversacionActiva: () => null, useTituloConversacion: (id: string) => id, useAbrirConversacion: () => () => {} })
  sustituir('panel/Secciones', { abrirSeccion: (p: { ruta: string }) => { pieza = p.ruta } })
  sustituir('panel/VisorResultados', { VisorResultados: () => null })
  sustituir('panel/ventanas', {})
  sustituir('documento/enviar', { pedirALevy: (texto: string) => { aLevy = texto } })
  sustituir('datos', {})
  const { TableroAgentes } = cargar(base + 'panel/TableroAgentes') as typeof import('../../src/features/cabina/panel/TableroAgentes')
  const raiz = document.createElement('div')
  document.body.appendChild(raiz)
  const root = createRoot(raiz)
  const pintar = (data: Trabajos, historial = false, demo = false) => act(() => {
    root.render(createElement(TableroAgentes, { data, demo, historial, onAbrir: id => { abierto = id }, onAbrirInterna: () => {} }))
  })
  const buscar = (selector: string) => raiz.querySelector<HTMLElement>(selector)
  const boton = (texto: string) => [...raiz.querySelectorAll('button')].find(x => x.textContent?.trim() === texto)
  const clic = (e?: HTMLElement | null) => { assert.ok(e, 'control ausente'); act(() => e.click()) }

  try {
    const datos = demoTablero()
    pintar(datos)
    assert.ok(raiz.querySelectorAll('article[data-compacto]').length >= 6)
    assert.ok(!buscar('[data-mision]'))
    assert.doesNotMatch(raiz.textContent, /Agentes y controles|Misiones recientes|Más actividad/)
    clic(buscar('[data-testid=hijos-trabajando]'))
    const equipo = [...raiz.querySelectorAll('li details summary')].map(x => x.textContent)
    assert.deepEqual(equipo, ['Capturas a 520 px', 'Juez ciego del tablero', 'Comparar con el encabezado'])
    // La pregunta de un encargo la tiene Levy: se dice, sin pedirle nada al dueño. Escribirle sigue a la mano en el menú.
    const pregunta = [...raiz.querySelectorAll('article')].find(x => x.querySelector('[data-abrir-ficha="900063"]'))!
    assert.match(pregunta.textContent!, /Con Levy · [\s\S]*Le preguntó a Levy: ¿Lo firmo/)
    assert.doesNotMatch(raiz.textContent!, /Te pregunta algo|Responder|te espera/)
    assert.ok(!boton('Pasársela a Levy'))
    clic(pregunta.querySelector<HTMLElement>('[aria-haspopup=menu]'))
    clic(boton('Mandarle un mensaje'))
    assert.ok(buscar('textarea'))
    // Si ninguna conversación suya la tiene, el renglón lo dice y ofrece pasársela.
    const suelta = structuredClone(datos)
    suelta.terminales.find(x => x.id === 900063)!.subagente!.sinCoordinador = 'No se sabe qué conversación de Levy lo lanzó'
    pintar(suelta)
    assert.match(raiz.textContent!, /Pregunta sin atender: ¿Lo firmo/)
    clic(boton('Pasársela a Levy'))
    assert.match(aLevy!, /subagente «borrador del correo de bienvenida» \(agenteId 900063\) y contéstale con retomar/)

    const juez = datos.terminales.find(x => x.id === 900041)!
    juez.subagente!.nombre = 'Juez · Verificación'
    juez.subagente!.evaluacionDe = 1
    const creado = juez.subagente!.creado
    const miembros = [
      { id: 1, nombre: 'Autor', creado, rol: 'Diseño', cerrado: creado, version: 'v1', entrega: { turno: 1, resumen: 'Original', piezas: [{ nombre: 'Evidencia', ruta: 'centauro.png' }] } },
      { id: 2, nombre: 'Segundo', creado, rol: 'Diseño', dirigidoPor: 1, cerrado: creado, version: 'v2', entrega: { turno: 1, resumen: 'Alternativa', piezas: [] } },
      { id: juez.id, nombre: 'Verificador', rol: 'Revisión', creado, evalua: 1 },
    ]
    const data = { ...datos, terminales: [juez], internas: [], misiones: [{ id: 'centauro', titulo: 'Centauro', objetivo: 'Objetivo', miembros }] }
    pintar(data)
    assert.equal(buscar('[data-nombre]')?.textContent, 'Juez · Verificación')
    assert.equal(buscar('[data-evalua]')?.textContent, 'Evalúa «Autor»')
    assert.match(raiz.textContent, /1 evaluación/)
    assert.doesNotMatch(raiz.textContent, /1 trabajando/)
    assert.ok(!buscar('[aria-label^="Evaluación y versiones"]'))
    clic(buscar('[aria-haspopup=menu]'))
    clic(boton('Evaluación y versiones'))
    clic(boton('Inspeccionar evaluación'))
    assert.equal(abierto, juez.id)
    clic(boton('v2 · Segundo'))
    assert.match(raiz.textContent, /Alternativa/)
    clic(boton('Responsables y delegación'))
    assert.match(raiz.textContent, /Levy → Diseño → Diseño/)
    clic(boton('Quién lanzó qué'))
    assert.doesNotMatch(raiz.textContent, /Levy → Diseño → Diseño/)

    pintar({ ...data, terminales: [] }, true)
    assert.ok(!buscar('[data-mision]'))
    clic(boton('v1 · Evidencia'))
    assert.equal(pieza, 'centauro.png')
    pieza = undefined
    clic(boton('Centauro'))
    clic(boton('Evidencia'))
    assert.equal(pieza, 'centauro.png')
    pintar(datos, true)
    const mas = raiz.querySelector<HTMLDetailsElement>('details[data-grupo="mas"]')!
    act(() => { mas.open = true; mas.dispatchEvent(new w.Event('toggle') as unknown as Event) })
    assert.match(raiz.textContent, /Entregas terminadas/)
    assert.ok(!buscar('button button, button a'))
    assert.ok(buscar('[data-accion="recibido"]'))
    clic(buscar('[data-accion="cerrar"]'))
    assert.ok(boton('Sí, cerrarlo'))
    pintar(data, true, true)
    assert.doesNotMatch(raiz.textContent, /Centauro/)
  } finally {
    act(() => root.unmount())
    w.close()
  }
})
