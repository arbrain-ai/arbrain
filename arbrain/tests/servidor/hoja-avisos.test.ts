// Teléfono sin fricción (27 nov 2026). Daniel: «además habilitar las notificaciones de una vez asap». La hoja de
// instalación sigue hasta los avisos: Android al aceptar «Instalar», iPhone al abrir desde el ícono; un toque pide el
// permiso (dentro del mismo toque: iOS lo exige), suscribe y manda una prueba.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { activarYProbar, avisosPorOfrecer, CLAVE_AVISOS, CLAVE_INSTALAR, faseInicial } from '../../src/features/telefono/hoja-instalar'
import { activarEnDispositivo } from '../../src/features/notifications/lib/pushCliente'

const base = { local: false, instalada: false, plataforma: 'ios' as const, vistaInstalar: false, vistaAvisos: false }

test('faseInicial: en Safari se instala; desde el ícono, los avisos; en la computadora o vistas, nada', () => {
  assert.equal(faseInicial(base), 'instalar')
  assert.equal(faseInicial({ ...base, plataforma: 'android' }), 'instalar')
  assert.equal(faseInicial({ ...base, instalada: true }), 'avisos') // iPhone: primera vez desde la pantalla de inicio
  assert.equal(faseInicial({ ...base, instalada: true, plataforma: 'android' }), 'avisos')
  assert.equal(faseInicial({ ...base, instalada: true, vistaInstalar: true }), 'avisos') // «Ahora no» de instalar no apaga los avisos
  assert.equal(faseInicial({ ...base, instalada: true, vistaAvisos: true }), null)
  assert.equal(faseInicial({ ...base, vistaInstalar: true }), null)
  assert.equal(faseInicial({ ...base, local: true }), null)
  assert.equal(faseInicial({ ...base, plataforma: 'otro' }), null)
  assert.notEqual(CLAVE_AVISOS, CLAVE_INSTALAR)
})

test('avisosPorOfrecer: solo cuando un toque los activa', () => {
  assert.equal(avisosPorOfrecer('listo'), true)
  for (const e of ['cargando', 'activo', 'bloqueado', 'sin-configurar', 'ios-instalar', 'no-soportado', 'en-computadora']) assert.equal(avisosPorOfrecer(e), false, e)
})

test('activarYProbar: si se activan, manda la prueba; si no, se queda en «avisos» sin probar', async () => {
  const orden: string[] = []
  const ok = await activarYProbar({ activar: async () => { orden.push('activar'); return true }, probar: async () => { orden.push('probar'); return { ok: true, mensaje: 'Enviada.' } } })
  assert.deepEqual(ok, { fase: 'listo', prueba: { ok: true, mensaje: 'Enviada.' } })
  assert.deepEqual(orden, ['activar', 'probar'])
  let probo = false
  const no = await activarYProbar({ activar: async () => false, probar: async () => { probo = true; return { ok: true, mensaje: '' } } })
  assert.deepEqual(no, { fase: 'avisos' })
  assert.equal(probo, false)
})

const g = globalThis as Record<string, unknown>
const previo = g.Notification
afterEach(() => { if (previo === undefined) delete g.Notification; else g.Notification = previo })

test('el permiso se pide dentro del mismo toque (antes de cualquier await), como exige iOS', async () => {
  let pedido = false
  g.Notification = { permission: 'default', requestPermission: () => { pedido = true; return Promise.resolve('denied') } }
  let llamado = false
  const tocar = () => activarYProbar({ activar: async () => { llamado = true; return (await activarEnDispositivo()) === 'granted' }, probar: async () => ({ ok: true, mensaje: '' }) })
  const p = tocar()
  // Sin esperar nada: el permiso ya se pidió en el mismo turno del toque.
  assert.equal(llamado, true)
  assert.equal(pedido, true)
  assert.deepEqual(await p, { fase: 'avisos' }) // lo negaron: no hay prueba
})
