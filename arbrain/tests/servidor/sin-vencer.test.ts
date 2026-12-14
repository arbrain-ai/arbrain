// Teléfono sin fricción (27 nov 2026): que la conexión no caduque (la llave de Tailscale de cada equipo) y que la sesión,
// ya sin vencimiento, se pueda cerrar desde Ajustes. Lo puro del supervisor y de la pantalla, y la ruta del control.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vencimientoLlaves, atenderControl } from '../../scripts/servidor/telefono.mjs'
import { estadoLlave, faltaDesactivar, urlRegreso, PANEL_MAQUINAS } from '../../src/features/telefono/sin-vencer'
import { fijarIdiomaPrueba } from '../../src/shared/i18n'

const STATUS = {
  BackendState: 'Running',
  Self: { DNSName: 'mac.ejemplo.ts.net.', OS: 'macOS', UserID: 7, KeyExpiry: '2027-05-01T10:00:00Z' },
  Peer: {
    a: { HostName: 'iPhone de Fulano', OS: 'iOS', UserID: 7 }, // ya sin vencimiento: no trae KeyExpiry
    b: { HostName: 'pixel', OS: 'android', UserID: 7, KeyExpiry: '2027-01-02T00:00:00Z' },
    c: { HostName: 'iphone-ajeno', OS: 'iOS', UserID: 99, KeyExpiry: '2027-01-02T00:00:00Z' }, // de otra persona
    d: { HostName: 'servidor', OS: 'linux', UserID: 7, KeyExpiry: '2027-01-02T00:00:00Z' }, // no es teléfono
  },
}

test('vencimientoLlaves: esta computadora y SOLO los teléfonos de la misma persona; sin KeyExpiry = no vence', () => {
  assert.deepEqual(vencimientoLlaves(JSON.stringify(STATUS)), {
    computadora: '2027-05-01T10:00:00.000Z',
    telefonos: [{ nombre: 'iPhone de Fulano', os: 'iOS', vence: null }, { nombre: 'pixel', os: 'Android', vence: '2027-01-02T00:00:00.000Z' }],
  })
  assert.deepEqual(vencimientoLlaves({ Self: { OS: 'macOS' } }), { computadora: null, telefonos: [] })
  assert.deepEqual(vencimientoLlaves('no es json'), { computadora: null, telefonos: [] })
  assert.equal(vencimientoLlaves({ Self: { KeyExpiry: '0001-01-01T00:00:00Z' } }).computadora, null) // fecha cero de Go
})

test('estadoLlave y faltaDesactivar: «No caduca», «Caduca el…» y «pronto» a menos de 30 días', () => {
  fijarIdiomaPrueba('es')
  const hoy = new Date('2026-11-27T12:00:00Z')
  assert.deepEqual(estadoLlave(null, hoy), { tono: 'ok', texto: 'No caduca' })
  assert.equal(estadoLlave('2027-05-01T10:00:00Z', hoy).tono, 'vence')
  assert.match(estadoLlave('2027-05-01T10:00:00Z', hoy).texto, /^Caduca el /)
  assert.equal(estadoLlave('2026-12-10T00:00:00Z', hoy).tono, 'pronto')
  assert.match(estadoLlave('2026-11-01T00:00:00Z', hoy).texto, /^Caducó el /)
  assert.equal(faltaDesactivar({ computadora: null, telefonos: [{ nombre: 'x', os: 'iOS', vence: null }] }), false)
  assert.equal(faltaDesactivar({ computadora: null, telefonos: [{ nombre: 'x', os: 'iOS', vence: '2027-01-01T00:00:00Z' }] }), true)
  assert.equal(faltaDesactivar(null), false)
  assert.equal(PANEL_MAQUINAS, 'https://login.tailscale.com/admin/machines')
})

test('urlRegreso: solo un pase de 64 hex vuelve a entrar; cualquier otra cosa, nada', () => {
  assert.equal(urlRegreso('a'.repeat(64)), `/api/desktop/entrar?pase=${'a'.repeat(64)}`)
  for (const malo of [undefined, '', 'A'.repeat(64), 'a'.repeat(63), '//evil.com', 42]) assert.equal(urlRegreso(malo), null)
})

function ctx(generacion: number | null) {
  const hechos: string[] = []
  return {
    hechos,
    c: {
      R: { config: '/no-existe' }, puertoWeb: () => 4399, registrar: (m: string) => hechos.push(m), codigos: { cuantos: 0 },
      reiniciarWeb: async () => { hechos.push('reinicia') }, cerrarSesiones: () => generacion, pase: () => 'b'.repeat(64),
    },
  }
}

test('control /telefono/cerrar-sesiones: solo la web; sube la generación, da un pase y relanza la web', async () => {
  const { c, hechos } = ctx(3)
  assert.equal(await atenderControl({ metodo: 'POST', ruta: '/telefono/cerrar-sesiones', cuerpo: {}, esWeb: false, esCli: true }, c), null)
  const [status, j] = (await atenderControl({ metodo: 'POST', ruta: '/telefono/cerrar-sesiones', cuerpo: {}, esWeb: true, esCli: false }, c))!
  assert.equal(status, 200)
  assert.deepEqual(j, { ok: true, generacion: 3, pase: 'b'.repeat(64), reiniciaWeb: true })
  await new Promise((r) => setTimeout(r, 400))
  assert.ok(hechos.includes('reinicia'))
  const sin = ctx(null)
  assert.equal((await atenderControl({ metodo: 'POST', ruta: '/telefono/cerrar-sesiones', cuerpo: {}, esWeb: true, esCli: false }, sin.c))![0], 409)
})
