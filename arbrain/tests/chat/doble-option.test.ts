import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dobleOption } from '../../src/features/chat/lib/doble-option'

function escenario() {
  let n = 0
  const g = dobleOption(() => { n++ })
  const e = (timeStamp: number, code = 'AltLeft') => ({ timeStamp, code, ctrlKey:false, metaKey:false, shiftKey:false, repeat:false, isComposing:false })
  function tap(t: number, code?: string) { g.bajar(e(t,code)); g.subir(e(t+50,code)) }
  return { g, tap, e, n: () => n }
}
test('dos toques completos alternan una vez y reinician el gesto', () => {
  const { tap, n } = escenario()
  tap(0); assert.equal(n(),0); tap(180); tap(280); assert.equal(n(),1)
  tap(1000,'AltRight'); tap(1200,'AltRight'); assert.equal(n(),2)
})
test('un acorde, una tecla sostenida o perder foco anulan el gesto', () => {
  for (const interrumpe of ['KeyE','ArrowRight','Space','MetaLeft','blur','repeat','hold']) {
    const { g, tap, n, e } = escenario()
    tap(0); g.bajar(e(80))
    if (interrumpe==='blur') g.limpiar()
    else if (interrumpe==='repeat') g.bajar({...e(90),repeat:true})
    else if (interrumpe!=='hold') g.bajar(e(90,interrumpe))
    g.subir(e(interrumpe==='hold'?398:120))
    assert.equal(n(),0,interrumpe)
  }
})
