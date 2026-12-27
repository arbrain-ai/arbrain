import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MARGEN_LECTOR as M, aPreferencia, areaLector, dentroDe, desdePreferencia, recorridoLector } from '../../src/features/chat/lib/limite-lector'
import { vistaCompleta, type Caja } from '../../src/shared/lib/popover-anclado'

// 21 dic 2026, Daniel desde el iPhone: «moví la barra de audio hasta arriba… y ya nunca más la pude quitar». La pastilla
// llegaba a y=6, detrás de la barra de estado, donde iOS no entrega toques, y la posición guardada la regresaba ahí.
const SIN: Caja = { top: 0, right: 0, bottom: 0, left: 0 }
const IPAD: Caja = { top: 24, right: 0, bottom: 20, left: 0 }
const pastilla = { ancho: 328, alto: 52 }
const donde = (vista: ReturnType<typeof vistaCompleta>, zona: Caja, p: { x: number; y: number }, t = pastilla) => desdePreferencia(recorridoLector(areaLector(vista, zona), t), p)

test('sin zonas seguras el límite es el de siempre: el borde visible con su margen', () => {
  assert.deepEqual(areaLector(vistaCompleta(1440, 900), SIN), { left: M, top: M, right: 1440 - M, bottom: 900 - M })
})

test('las cuatro zonas seguras quedan fuera', () => {
  const zona = { top: 59, right: 40, bottom: 34, left: 30 }
  assert.deepEqual(areaLector(vistaCompleta(820, 1180), zona), { left: 30 + M, top: 59 + M, right: 820 - 40 - M, bottom: 1180 - 34 - M })
})

test('una posición guardada y=0 (o rota, fuera de 0–1) entra sola a lo alcanzable; ningún destino del dedo sale', () => {
  const vista = vistaCompleta(820, 1180), r = recorridoLector(areaLector(vista, IPAD), pastilla)
  assert.equal(donde(vista, IPAD, { x: .5, y: 0 }).y, 24 + M)
  assert.deepEqual(donde(vista, IPAD, { x: -3, y: -9 }), { x: M, y: 24 + M })
  assert.deepEqual(donde(vista, IPAD, { x: 7, y: 7 }), { x: 820 - M - 328, y: 1180 - 20 - M - 52 })
  for (const p of [{ x: 400, y: 0 }, { x: -50, y: 5000 }, { x: 9999, y: -1 }]) {
    const d = dentroDe(r, p)
    assert.ok(d.y >= 24 + M && d.y + 52 <= 1180 - 20 - M && d.x >= M && d.x + 328 <= 820 - M, JSON.stringify(d))
  }
})

test('con teclado manda lo visible y la zona de abajo no se descuenta dos veces', () => {
  const vista = vistaCompleta(820, 1180)
  vista.visible = { ...vista.visible, bottom: 760 }
  assert.equal(areaLector(vista, IPAD).bottom, 760 - M)
  // iOS a veces corre la vista: la barra de estado sigue arriba de lo que se ve.
  vista.visible = { ...vista.visible, top: 100, bottom: 860 }
  assert.equal(areaLector(vista, IPAD).top, 100 + 24 + M)
})

test('en una ventana diminuta manda el inicio y nada sale negativo', () => {
  const area = areaLector(vistaCompleta(200, 60), { top: 59, right: 0, bottom: 34, left: 0 })
  assert.ok(area.right >= area.left && area.bottom >= area.top, JSON.stringify(area))
  assert.deepEqual(donde(vistaCompleta(200, 60), { top: 59, right: 0, bottom: 34, left: 0 }, { x: 1, y: 1 }), { x: M, y: 59 + M })
})

test('guardar y volver a leer da el mismo punto, y un extremo sigue siendo el extremo al girar', () => {
  const r = recorridoLector(areaLector(vistaCompleta(820, 1180), IPAD), pastilla), punto = { x: 200, y: 640 }
  const p = desdePreferencia(r, aPreferencia(r, punto))
  assert.ok(Math.abs(p.x - 200) < 1e-6 && Math.abs(p.y - 640) < 1e-6)
  const esquina = aPreferencia(r, { x: r.right, y: r.bottom })
  assert.deepEqual(donde(vistaCompleta(1180, 820), IPAD, esquina), { x: 1180 - M - 328, y: 820 - 20 - M - 52 })
})
