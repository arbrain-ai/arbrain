import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { conectarPinzaPdf, medirPinza, posicionEnPagina, desfase } from '../../src/features/cabina/vistas/visor/pinza-pdf'

test('dos dedos: centro y distancia independientes del orden de los dedos', () => {
  const a = { clientX: 60, clientY: 100 }, b = { clientX: 120, clientY: 180 }
  assert.deepEqual(medirPinza(a, b), { x: 90, y: 140, distancia: 100 })
  assert.deepEqual(medirPinza(b, a), medirPinza(a, b))
})

test('el mismo texto queda entre los dedos al desplazar el centro y cambiar el zoom de la app', () => {
  const punto = posicionEnPagina({ x: 100, y: 150 }, { left: -100, top: 50, width: 800, height: 800 })
  assert.deepEqual(desfase(punto, { left: -100, top: 850, width: 1600, height: 1600 }, { x: 120, y: 120 }, 1.5), { x: 120, y: 620 })
})

function lector() {
  const zona = Object.assign(new EventTarget(), { scrollTop: 450, scrollLeft: 50 })
  const escalas: number[] = []
  let escala = 1
  const pagina = (n: number) => ({ getBoundingClientRect: () => {
    const top = n * (500 * escala + 10) - zona.scrollTop
    return { top, left: -zona.scrollLeft, bottom: top + 500 * escala, height: 500 * escala, width: 400 * escala }
  } })
  const lista = [pagina(0), pagina(1)]
  const hojas = {
    children: Object.assign(lista, { item: (n: number) => lista[n] }),
    style: { transform: '' }, offsetWidth: 400,
    getBoundingClientRect: () => ({ top: -zona.scrollTop, left: -zona.scrollLeft, width: 400 }),
  }
  const liberar = conectarPinzaPdf(zona as unknown as HTMLElement, hojas as unknown as HTMLElement, 1,
    n => Math.max(.25, Math.min(5, n)), n => { escala = n; escalas.push(n) })
  function tocar(tipo: string, ...xs: number[]) {
    const evento = Object.assign(new Event(tipo, { cancelable: true }), { touches: xs.map(clientX => ({ clientX, clientY: 160 })) })
    zona.dispatchEvent(evento)
    return evento.defaultPrevented
  }
  return { zona, hojas, tocar, liberar, escalas }
}

test('pinza en página dos: vista previa fluida, una sola confirmación y hueco fijo', () => {
  const { zona, hojas, tocar, escalas } = lector()
  assert.equal(tocar('touchstart', 100), false)
  assert.equal(tocar('touchmove', 110), false)
  assert.ok(tocar('touchstart', 100, 200))
  assert.ok(tocar('touchmove', 85, 215))
  assert.ok(tocar('touchmove', 50, 250))
  assert.match(hojas.style.transform, /scale\(2\)/)
  assert.deepEqual(escalas, [])
  tocar('touchend', 250)
  tocar('touchend')
  assert.equal(hojas.style.transform, '')
  assert.deepEqual(escalas, [2])
  assert.equal(zona.scrollTop, 1050)
  assert.equal(zona.scrollLeft, 250)
})

test('cancelar, añadir un tercer dedo o desmontar deja el lector sin escala temporal', () => {
  const { hojas, tocar, liberar, escalas } = lector()
  for (const interrumpir of [() => tocar('touchcancel'), () => tocar('touchstart', 20, 30, 40), liberar]) {
    tocar('touchstart', 100, 200)
    tocar('touchmove', 125, 175)
    assert.match(hojas.style.transform, /scale\(0.5\)/)
    interrumpir()
    assert.equal(hojas.style.transform, '')
    tocar('touchend')
    assert.deepEqual(escalas, [])
  }
  assert.equal(tocar('touchstart', 100, 200), false)
})

test('pinza respeta el máximo y evita un doble zoom de WebKit solo durante el gesto', () => {
  const { tocar, escalas } = lector()
  assert.ok(!tocar('gesturestart'))
  tocar('touchstart', 145, 155)
  assert.ok(tocar('gesturechange'))
  tocar('touchmove', 0, 300)
  tocar('touchend')
  assert.deepEqual(escalas, [5])
  assert.ok(!tocar('gesturechange'))
})
