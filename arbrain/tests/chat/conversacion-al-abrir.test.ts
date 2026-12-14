import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CLAVE_ULTIMO_ENLACE, sesionDeEnlaceVigente } from '../../src/features/chat/lib/conversacion-al-abrir'

const almacen = (inicial: Record<string, string> = {}) => {
  const datos = new Map(Object.entries(inicial))
  return { datos, getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => { datos.set(k, v) } }
}

test('sin enlace no hay nada que abrir y no se anota nada', () => {
  const a = almacen()
  assert.equal(sesionDeEnlaceVigente('', true, a), null)
  assert.equal(a.datos.size, 0)
})

test('un push nuevo manda aunque la app arranque en frío', () => {
  const a = almacen({ [CLAVE_ULTIMO_ENLACE]: '?session=a&msg=1' })
  assert.equal(sesionDeEnlaceVigente('?session=a&msg=2', true, a), 'a')
  assert.equal(a.datos.get(CLAVE_ULTIMO_ENLACE), '?session=a&msg=2')
})

test('reabrir con la URL que restauró el iPhone no le gana a donde te quedaste', () => {
  const a = almacen()
  assert.equal(sesionDeEnlaceVigente('?session=a&msg=1', true, a), 'a')
  assert.equal(sesionDeEnlaceVigente('?session=a&msg=1', true, a), null)
})

test('dentro de la app el mismo enlace siempre manda', () => {
  const a = almacen({ [CLAVE_ULTIMO_ENLACE]: '?session=a' })
  assert.equal(sesionDeEnlaceVigente('?session=a', false, a), 'a')
})

test('sin almacenamiento el enlace sigue funcionando', () => {
  const roto = { getItem: () => { throw new Error('privado') }, setItem: () => { throw new Error('privado') } }
  assert.equal(sesionDeEnlaceVigente('?session=a', true, roto), 'a')
})

// 4 dic 2026: la línea «Conversación completa» de una memoria (Tu memoria de la noche) enlaza `/chat?session=<id>`; en el
// lector de la memoria ese enlace abre la conversación dentro de la app, no en el navegador.
test('un enlace a una conversación de la app da su id; cualquier otro, null', async () => {
  const { sesionDeEnlace } = await import('../../src/features/chat/lib/conversacion-al-abrir')
  const aqui = 'http://127.0.0.1:3300/chat?panel=taller&taller=memoria'
  const id = '11111111-2222-4333-8444-555555555555'
  assert.equal(sesionDeEnlace(`/chat?session=${id}`, aqui), id)
  assert.equal(sesionDeEnlace('/chat?session=sdk%3Aabc', aqui), 'sdk:abc')
  // Otro puerto de la misma app (el enlace pudo escribirse desde otro origen local).
  assert.equal(sesionDeEnlace(`http://localhost:3218/chat?session=${id}`, aqui), id)
  assert.equal(sesionDeEnlace('/chat', aqui), null)
  assert.equal(sesionDeEnlace(`/rutinas?session=${id}`, aqui), null)
  assert.equal(sesionDeEnlace(`https://ejemplo.com/chat?session=${id}`, aqui), null)
  assert.equal(sesionDeEnlace(undefined, aqui), null)
})

test('el lector de Markdown abre ese enlace por el camino de «Recientes»', () => {
  const md = readFileSync(new URL('../../src/features/chat/components/MarkdownMessage.tsx', import.meta.url), 'utf8')
  assert.match(md, /const sesion = sesionDeEnlace\(href, window\.location\.href\)\s*\n\s*if \(sesion\) \{ e\.preventDefault\(\); abrirConversacion\(sesion\); return \}/)
})
