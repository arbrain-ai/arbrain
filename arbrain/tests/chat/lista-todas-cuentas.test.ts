import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// 9 nov 2026: con Opus elegido, la lista de conversaciones del chat escondía las de «Sin filtro». La lista trae todas
// las cuentas. Desde el 19 de diciembre la identidad se consulta dentro del chat.
const raiz = join(__dirname, '..', '..', 'src', 'features', 'chat')

test('la lista del chat pide las conversaciones de todas las cuentas', () => {
  const hook = readFileSync(join(raiz, 'hooks', 'useChatHistory.ts'), 'utf8')
  const pedido = hook.match(/\/api\/chat\/sessions\?source=mc[^`]*/g) ?? []
  assert.ok(pedido.length > 0, 'no encontré el pedido de la lista')
  for (const p of pedido) assert.ok(!/account=/.test(p), `la lista no debe filtrar por cuenta: ${p}`)
})

test('las filas de otras cuentas conservan el estilo del título sin duplicar la etiqueta del chat', () => {
  for (const nombre of ['SessionItem', 'RecientesNav']) {
    const fila = readFileSync(join(raiz, 'components', nombre + '.tsx'), 'utf8')
    assert.match(fila, /cuentaReciente\(cuentaDe\((session|s)\)\)/)
    assert.match(fila, /cuenta\.colorNombre/)
    assert.doesNotMatch(fila, /cuenta\.corta|data-cuenta-reciente/)
  }
})
