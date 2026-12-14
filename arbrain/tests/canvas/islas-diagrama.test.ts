import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import {
  aplicarMano, destinosDiagrama, fuentesDiagrama, leerDatoNodo, leerDiagrama, leerManoIsla, manoVacia, pruebaCabina,
  resumenCabina, rutaDe, type DiagramaP,
} from '../../src/features/canvas/islas/bloques/diagrama/modelo'
import { aBloque, aDiagrama, caminoPrincipal, disponer, encajar, enTrazo, medirNodo, senalesDe, trazoForma } from '../../src/features/canvas/islas/bloques/diagrama/geometria'
import { prepararIsla } from '../../src/features/canvas/islas/modelo'
import { ESQUEMA_RECETA } from '../../src/features/canvas/islas/receta'
import { leerDestino, leerEnlace } from '../../src/features/canvas/islas/destinos'

// El bloque `diagrama` (11 dic 2026): nodos y aristas como función permanente del lienzo. Cabina, no museo.

/** Un negocio de ejemplo (la plantilla): ni un número del dueño. */
const PLANTILLA = {
  titulo: 'El embudo de un negocio de ejemplo',
  nodos: [
    { id: 'video', texto: 'Un video', icono: 'video', forma: 'pastilla', destino: 'panel:contenido', dato: { fuente: 'bi:vistas-canal', agregar: 'suma7', meta: 5000, ejemplo: 3200 } },
    { id: 'landing', texto: 'La landing', destino: 'url:https://ejemplo.com/landing', dato: { fuente: 'bi:visitas', agregar: 'suma7', meta: 400, ejemplo: 120 } },
    { id: 'compra', texto: 'La compra', forma: 'rombo', tono: 'oro' },
    { id: 'resultado', texto: 'Su resultado', forma: 'circulo', tono: 'oro', dentro: { nodos: [{ id: 'a', texto: 'Adentro' }, { id: 'b', texto: 'Otro' }], aristas: [{ desde: 'a', hacia: 'b' }] } },
  ],
  aristas: [
    { desde: 'video', hacia: 'landing', texto: 'del video a la página' },
    { desde: 'landing', hacia: 'compra', tipo: 'fragil' },
    { desde: 'compra', hacia: 'resultado', tipo: 'hueco' },
    { desde: 'resultado', hacia: 'video', tipo: 'vuelta', texto: 'su caso vuelve como video' },
  ],
}

const leer = (x: Record<string, unknown>) => {
  const r = leerDiagrama(x)
  assert.ok('p' in r, `debía leerse: ${JSON.stringify(r)}`)
  return r as { p: DiagramaP; errores: string[] }
}

test('diagrama · lee la receta con tolerancia: lo que no cumple se dice en palabras y lo demás se pinta', () => {
  const { p, errores } = leer({
    ...PLANTILLA,
    nodos: [...PLANTILLA.nodos, { id: 'roto' }, { id: 'video', texto: 'repetido' }, { id: 'x', texto: 'Forma rara', forma: 'estrella', tono: 'fucsia' }],
    aristas: [...PLANTILLA.aristas, { desde: 'video', hacia: 'nadie' }, { desde: 'video', hacia: 'video' }, { desde: 'landing', hacia: 'compra', tipo: 'fragil' }],
  })
  assert.equal(p.nodos.length, 5, 'los cuatro buenos más el de forma rara (con su forma por defecto)')
  assert.equal(p.nodos.find(n => n.id === 'x')!.forma, 'caja')
  assert.equal(p.nodos.find(n => n.id === 'x')!.tono, 'morado')
  assert.equal(p.aristas.length, 4, 'sin la que apunta a nadie, sin el lazo consigo mismo y sin la repetida')
  for (const frag of ['«id»', 'repetido', 'forma «estrella»', 'tono «fucsia»', 'no existe', 'consigo mismo', 'repetida']) assert.ok(errores.some(e => e.includes(frag)), `dice ${frag}: ${errores.join(' | ')}`)
  const r = leerDiagrama({ nodos: [] })
  assert.ok(!('p' in r) && r.errores.some(e => e.includes('al menos uno')), 'sin nodos no hay diagrama')
})

test('diagrama · las fuentes y los destinos; el modo plantilla no pide NADA (ni un número del dueño)', () => {
  const vivo = leer(PLANTILLA).p
  assert.deepEqual(fuentesDiagrama(vivo), ['bi:visitas', 'bi:vistas-canal'])
  assert.deepEqual(destinosDiagrama(vivo).sort(), ['panel:contenido', 'url:https://ejemplo.com/landing'])
  const plantilla = leer({ ...PLANTILLA, modo: 'plantilla' }).p
  assert.deepEqual(fuentesDiagrama(plantilla), [], 'la plantilla no lee ninguna fuente')
  const d = leerDatoNodo(plantilla.nodos[0].dato!, { estado: 'ok', valor: { ultimo: 999999 } }, true)
  assert.equal(d.estado, 'ejemplo'); assert.equal(d.texto, '3,200', 'enseña el ejemplo, nunca la lectura')
})

test('diagrama · el dato contra su meta: en meta, cerca, fuera; sin lectura nunca es 0', () => {
  const dato = { fuente: 'bi:vistas-canal', agregar: 'suma7' as const, meta: 1000 }
  const serie = (puntos: number[]) => ({ estado: 'ok', valor: { puntos, ultimo: puntos.at(-1), hasta: '2026-12-10', senal: { tono: 'dolor' } } })
  const en = leerDatoNodo(dato, serie([100, 200, 200, 200, 200, 200, 200, 200]))
  assert.equal(en.valor, 1400, 'suma de los últimos 7 días con dato'); assert.equal(en.estado, 'en-meta')
  assert.match(en.como!, /suma de los últimos 7 días con dato, hasta el 10 dic/)
  assert.equal(en.senal, 'dolor', 'la alarma del BI viaja con el dato')
  assert.equal(leerDatoNodo(dato, serie([100, 100, 100, 100, 100, 100, 100])).estado, 'cerca')
  assert.equal(leerDatoNodo(dato, serie([10, 10])).estado, 'fuera')
  for (const l of [undefined, { estado: 'leyendo', valor: null }]) assert.equal(leerDatoNodo(dato, l).texto, '…')
  const sin = leerDatoNodo(dato, { estado: 'sin-dato', valor: null })
  assert.equal(sin.texto, 'sin medir'); assert.equal(sin.valor, null)
  const err = leerDatoNodo(dato, { estado: 'error', valor: null, error: 'se cayó' })
  assert.equal(err.estado, 'error'); assert.notEqual(err.texto, '0')
  assert.equal(leerDatoNodo(dato, { estado: 'oculto', valor: null }).texto, 'oculto')
  // campo, «menos es mejor» y sin meta
  const foco = leerDatoNodo({ fuente: 'foco', campo: 'semana.hechos', meta: 3 }, { estado: 'ok', valor: { semana: { hechos: 2, meta: 3 } } })
  assert.equal(foco.valor, 2); assert.equal(foco.estado, 'cerca')
  assert.equal(leerDatoNodo({ fuente: 'bi:bajas', agregar: 'suma7', meta: 2, mejor: 'menos' }, serie([0, 1, 0, 0, 1, 0, 0])).estado, 'en-meta')
  assert.equal(leerDatoNodo({ fuente: 'bi:bajas', agregar: 'suma7' }, serie([1, 2])).estado, 'vivo')
  assert.equal(leerDatoNodo({ fuente: 'foco', campo: 'no.existe' }, { estado: 'ok', valor: {} }).texto, 'sin medir')
})

test('diagrama · la prueba de cabina: dato vivo, meta y acción a un clic', () => {
  const { p } = leer(PLANTILLA)
  const c = Object.fromEntries(p.nodos.map(n => [n.id, pruebaCabina(n)]))
  assert.deepEqual(c.video, { dato: true, meta: true, accion: true, pasa: true })
  assert.deepEqual(c.compra, { dato: false, meta: false, accion: false, pasa: false }, 'museo: ni dato, ni meta, ni acción')
  assert.equal(c.resultado.accion, true, 'abrir lo de adentro cuenta como acción')
  assert.deepEqual(resumenCabina(p), { pasan: 2, total: 4 })
})

test('diagrama · la mano encima de la receta: mueve, recolorea, agrega, quita; regenerar no la borra', () => {
  const { p } = leer(PLANTILLA)
  const mano = leerManoIsla({ v: 1, bloques: { vehiculo: {
    nodos: { video: { x: 10, y: 20, tono: 'esmeralda', texto: 'El video largo' }, compra: { oculto: true }, landing: { destino: '' } },
    extra: [{ id: 'anuncios', texto: 'Anuncios', forma: 'hexagono' }],
    aristas: [{ desde: 'anuncios', hacia: 'landing', tipo: 'agente' }],
    ajusteAristas: { 'video→landing': { tipo: 'agente', texto: '' } },
    quitadas: [],
  } } }).bloques.vehiculo
  const d = aplicarMano(p, mano)
  const v = d.nodos.find(n => n.id === 'video')!
  assert.deepEqual([v.x, v.y, v.tono, v.texto], [10, 20, 'esmeralda', 'El video largo'])
  assert.ok(!d.nodos.some(n => n.id === 'compra'), 'lo oculto no se pinta')
  assert.ok(!d.aristas.some(a => a.desde === 'compra' || a.hacia === 'compra'), 'sus aristas se van con él')
  assert.equal(d.nodos.find(n => n.id === 'landing')!.destino, undefined, 'la mano le quitó el destino')
  assert.ok(d.nodos.find(n => n.id === 'anuncios')!.mano, 'el nodo agregado lleva la marca de la mano')
  const va = d.aristas.find(a => a.desde === 'video')!
  assert.equal(va.tipo, 'agente'); assert.equal(va.texto, undefined, 'la mano le borró la etiqueta')
  assert.ok(d.aristas.some(a => a.desde === 'anuncios' && a.tipo === 'agente'))
  // Regenerar la receta (otro texto, un nodo nuevo) con la MISMA mano: la mano sigue mandando sobre lo suyo.
  const nueva = leer({ ...PLANTILLA, nodos: [...PLANTILLA.nodos.map(n => (n.id === 'video' ? { ...n, texto: 'Video (regenerado)' } : n)), { id: 'nuevo', texto: 'Nuevo' }] }).p
  const d2 = aplicarMano(nueva, mano)
  assert.equal(d2.nodos.find(n => n.id === 'video')!.texto, 'El video largo')
  assert.ok(d2.nodos.some(n => n.id === 'nuevo'))
  assert.equal(aplicarMano(p, manoVacia()), p, 'sin mano, la misma receta')
  assert.deepEqual(leerManoIsla('basura'), { v: 1, bloques: {} })
})

test('diagrama · la geometría: dagre acomoda, los fijos se quedan, la vuelta rodea por fuera y la señal viaja', () => {
  const { p } = leer(PLANTILLA)
  const g = disponer(p)
  assert.equal(g.nodos.size, 4)
  const [video, landing, compra, resultado] = ['video', 'landing', 'compra', 'resultado'].map(id => g.nodos.get(id)!)
  assert.ok(video.cy < landing.cy && landing.cy < compra.cy && compra.cy < resultado.cy, 'hacia abajo, en el orden del flujo')
  assert.equal(resultado.w, resultado.h, 'el círculo es redondo')
  const vuelta = g.aristas.find(a => a.tipo === 'vuelta')!
  const maxNodo = Math.max(...[...g.nodos.values()].map(n => n.caja.x + n.caja.w))
  assert.ok(Math.max(...vuelta.puntos.map(q => q.x)) > maxNodo + 40, 'la vuelta corre por su carril, por fuera de todo')
  const va = g.aristas.find(a => a.desde === 'video')!
  assert.ok(Math.abs(va.puntos[0].y - (video.caja.y + video.caja.h)) < 0.5, 'sale por abajo del video')
  assert.ok(Math.abs(va.puntos.at(-1)!.y - landing.caja.y) < 0.5, 'entra por arriba de la landing')
  assert.ok(va.largo > 0 && va.acumulado.length === va.puntos.length)
  const mitad = enTrazo(va, va.largo / 2)
  assert.ok(mitad.y > video.cy && mitad.y < landing.cy, 'la señal a la mitad va entre los dos')
  for (const a of g.aristas) for (const q of a.puntos) assert.ok(q.x >= g.limites.x && q.x <= g.limites.x + g.limites.w && q.y >= g.limites.y && q.y <= g.limites.y + g.limites.h, 'todo cabe en los límites')
  // Un nodo fijo (la mano lo movió) se queda donde dice; los demás no cambian.
  const fijo = disponer({ ...p, nodos: p.nodos.map(n => (n.id === 'compra' ? { ...n, x: 900, y: 40 } : n)) })
  assert.deepEqual([fijo.nodos.get('compra')!.cx, fijo.nodos.get('compra')!.cy], [900, 40])
  assert.ok(fijo.nodos.get('compra')!.fijo)
  assert.equal(fijo.nodos.get('video')!.cx, video.cx)
  // Hacia la derecha, en fila.
  const der = disponer({ ...p, direccion: 'derecha' })
  assert.ok(der.nodos.get('video')!.cx < der.nodos.get('landing')!.cx)
  // Las señales: por un hueco no corre nada.
  assert.equal(senalesDe('hueco', 900).cuantas, 0)
  assert.ok(senalesDe('flujo', 900).cuantas >= 1)
})

test('diagrama · encajar y volver: la mano arrastra en el bloque y guarda en el diagrama', () => {
  const e = encajar({ x: -100, y: -50, w: 1000, h: 500 }, { x: 0, y: 100, w: 500, h: 500 })
  assert.equal(e.s, 0.5)
  const p = { x: 123, y: -45 }
  const ida = aBloque(e, p), vuelta = aDiagrama(e, ida)
  assert.ok(Math.abs(vuelta.x - p.x) < 1e-9 && Math.abs(vuelta.y - p.y) < 1e-9)
  assert.ok(encajar({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 1000, h: 1000 }).s <= 1.15, 'un diagrama chico no se vuelve gigante')
  assert.deepEqual(medirNodo({ forma: 'circulo', tamano: 'm' }).w, medirNodo({ forma: 'circulo', tamano: 'm' }).h)
  for (const forma of ['caja', 'pastilla', 'circulo', 'rombo', 'hexagono', 'nota', 'base'] as const) assert.match(trazoForma(forma, 200, 100), /^M .* Z$/)
})

test('diagrama · la ruta guiada sigue el flujo desde la primera estación', () => {
  const { p } = leer(PLANTILLA)
  assert.deepEqual(rutaDe(p).map(x => x.nodo), ['video', 'landing', 'compra', 'resultado'])
  const conRuta = leer({ ...PLANTILLA, ruta: [{ nodo: 'resultado', texto: 'Empieza por el final' }, { nodo: 'nadie' }] }).p
  assert.deepEqual(rutaDe(conRuta), [{ nodo: 'resultado', texto: 'Empieza por el final' }])
})

test('diagrama · en una isla: se valida, lee sus fuentes y sus enlaces van como los del lienzo', () => {
  const r = prepararIsla({ esquema: ESQUEMA_RECETA, id: 'vehiculo', titulo: 'El Vehículo', ancho: 1600, vida: 'siempre',
    bloques: [{ tipo: 'diagrama', id: 'vehiculo', ...PLANTILLA }] })
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(r.isla.errores, [], 'una landing propia (cualquier https) no es error: va como los enlaces del lienzo')
  assert.deepEqual(r.isla.fuentes, ['bi:visitas', 'bi:vistas-canal'])
  assert.equal(r.isla.bloques[0].ok, true)
  // La lista blanca de las islas sigue igual para los demás bloques; el enlace de un nodo acepta https de cualquier sitio.
  assert.equal(leerDestino('url:https://ejemplo.com/landing'), null)
  assert.deepEqual(leerEnlace('url:https://ejemplo.com/landing'), { tipo: 'url', url: 'https://ejemplo.com/landing' })
  assert.equal(leerEnlace('url:http://ejemplo.com'), null, 'solo https')
  assert.equal(leerEnlace('url:https://usuario:clave@ejemplo.com'), null, 'nunca con credenciales')
  assert.equal(leerEnlace('url:javascript:alert(1)'), null)
  assert.deepEqual(leerEnlace('panel:bi'), leerDestino('panel:bi'), 'lo demás, igual que la lista blanca')
  const malo = prepararIsla({ esquema: ESQUEMA_RECETA, id: 'x', bloques: [{ tipo: 'diagrama', nodos: [{ id: 'a', texto: 'A', destino: 'ftp://x' }] }] })
  assert.ok(malo.ok && malo.isla.errores.some(e => e.includes('ftp://x')), 'un destino que no es enlace se reporta')
})

test('diagrama · el lazo: el camino en anillo y en el sentido del reloj, la vuelta lo cierra, lo demás adentro y el para qué al centro', () => {
  const { p } = leer({ ...PLANTILLA, disposicion: 'lazo', centro: { texto: 'El para qué' },
    nodos: [...PLANTILLA.nodos, { id: 'asis', texto: 'Su asistente', forma: 'hexagono' }],
    aristas: [...PLANTILLA.aristas, { desde: 'asis', hacia: 'compra', tipo: 'agente' }] })
  assert.deepEqual(caminoPrincipal(p), ['video', 'landing', 'compra', 'resultado'], 'el camino más largo desde la primera estación')
  const g = disponer(p, { x: 0, y: 0, w: 1600, h: 1000 })
  assert.equal(g.direccion, 'lazo')
  const [v, l, c, r] = ['video', 'landing', 'compra', 'resultado'].map(id => g.nodos.get(id)!)
  assert.ok(l.cx > v.cx, 'arriba, de izquierda a derecha (sentido del reloj)')
  assert.ok(c.cy > v.cy && r.cx < c.cx, 'baja por la derecha y vuelve por abajo')
  const anillo = [v, l, c, r]
  const asis = g.nodos.get('asis')!
  // Con para qué al centro, lo que no es camino va por FUERA del anillo (el centro es del para qué); sin centro, adentro.
  const fuera = Math.abs(asis.cx) > Math.max(...anillo.map(n => Math.abs(n.cx))) - 1 || Math.abs(asis.cy) > Math.max(...anillo.map(n => Math.abs(n.cy))) - 1
  assert.ok(fuera, 'con centro, lo que no es camino va por fuera del anillo')
  const sinCentro = disponer(leer({ ...PLANTILLA, disposicion: 'lazo', nodos: [...PLANTILLA.nodos, { id: 'asis', texto: 'Su asistente', forma: 'hexagono' }],
    aristas: [...PLANTILLA.aristas, { desde: 'asis', hacia: 'compra', tipo: 'agente' }] }).p, { x: 0, y: 0, w: 1600, h: 1000 })
  const a2 = sinCentro.nodos.get('asis')!, anillo2 = ['video', 'landing', 'compra', 'resultado'].map(id => sinCentro.nodos.get(id)!)
  assert.ok(Math.abs(a2.cx) < Math.max(...anillo2.map(n => Math.abs(n.cx))) && Math.abs(a2.cy) <= Math.max(...anillo2.map(n => Math.abs(n.cy))), 'sin centro, va adentro')
  const vuelta = g.aristas.find(a => a.tipo === 'vuelta')!
  const borde = Math.max(...anillo.map(n => n.caja.x + n.caja.w))
  assert.ok(Math.max(...vuelta.puntos.map(q => q.x)) <= borde + 1, 'en el lazo la vuelta no necesita carril: cierra el anillo')
  const solo = disponer(leer({ ...PLANTILLA, disposicion: 'lazo', centro: { texto: 'El para qué' } }).p, { x: 0, y: 0, w: 1600, h: 1000 })
  assert.ok(solo.centro && solo.centro.ry >= 100 && solo.centro.rx >= solo.centro.ry, 'el para qué ocupa el centro, con la proporción del anillo')
  // Con algo adentro, el centro se encoge lo justo (o se va): nunca se pisan.
  const c0 = g.centro ?? { rx: 1e-9, ry: 1e-9 }
  for (const n of [...anillo, asis]) {
    // Ningún nodo pisa el centro: su esquina más cercana queda fuera de la elipse.
    const qx = Math.max(Math.abs(n.cx) - n.w / 2, 0), qy = Math.max(Math.abs(n.cy) - n.h / 2, 0)
    assert.ok((qx / c0.rx) ** 2 + (qy / c0.ry) ** 2 >= 1, `${n.id} no pisa el centro`)
  }
  for (const n of anillo) for (const o of anillo) if (n !== o) {
    const separados = n.caja.x + n.caja.w <= o.caja.x || o.caja.x + o.caja.w <= n.caja.x || n.caja.y + n.caja.h <= o.caja.y || o.caja.y + o.caja.h <= n.caja.y
    assert.ok(separados, `${n.id} y ${o.id} no se enciman`)
  }
})

test('diagrama · un nodo crece con su texto: el título largo no se corta', () => {
  const corto = medirNodo({ forma: 'caja', tamano: 'm', texto: 'Video' })
  const largo = medirNodo({ forma: 'caja', tamano: 'm', texto: 'Clases semanales y comunidad, sin uno a uno', detalle: 'algo', dato: { fuente: 'foco' }, destino: 'panel:bi', sello: { estado: 'firmado' } })
  assert.equal(corto.w, largo.w, 'el ancho lo decide la talla')
  assert.ok(largo.h > corto.h, `crece hacia abajo (${corto.h} → ${largo.h})`)
  const circ = medirNodo({ forma: 'circulo', tamano: 'm', texto: 'Su vecino lo recomienda a todo el barrio', dato: { fuente: 'foco' }, destino: 'panel:bi' })
  assert.equal(circ.w, circ.h, 'el círculo sigue redondo')
  assert.ok(circ.w > medirNodo({ forma: 'circulo', tamano: 'm' }).w, 'y crece')
})
