// Teléfono sin fricción (27 nov 2026; docs/builds/telefono-sin-friccion-2026-11-27/REPORTE.md). Daniel: «dice que dura
// 30 dias la sesion no deberia ser asi». La cookie dura 400 días (el tope de Chrome y Safari) y el proxy la vuelve a
// poner con cada página que se abre: mientras el teléfono la use, no vuelve a pedir código. Sigue siendo el token
// derivado (nunca la contraseña) y «Cerrar sesión en todos» (subir la generación) la corta.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { proxyCliente } from '../../src/lib/proxy-cliente'
import { DURACION_SESION_S, renuevaSesion } from '../../src/lib/modo-servidor'
import { tokenSesionServidor } from '../../src/lib/desktop-auth'

const SECRETO = 'c'.repeat(64)
const LOCAL = '127.0.0.1:4399'
const TELEFONO = 'maquina.ejemplo.ts.net'
const CLAVES = ['ARBRAIN_EDICION', 'ARBRAIN_MODO_SERVIDOR', 'MISSION_CONTROL_DESKTOP_EMBED', 'ARBRAIN_DESKTOP_SECRET', 'ARBRAIN_SESION_GENERACION', 'ARBRAIN_TELEFONO_HOST']
const antes = Object.fromEntries(CLAVES.map((k) => [k, process.env[k]]))
afterEach(() => { for (const k of CLAVES) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k] })

function modoServidor(generacion = '0') {
  Object.assign(process.env, {
    ARBRAIN_EDICION: 'cliente', ARBRAIN_MODO_SERVIDOR: '1', MISSION_CONTROL_DESKTOP_EMBED: '1',
    ARBRAIN_DESKTOP_SECRET: SECRETO, ARBRAIN_SESION_GENERACION: generacion, ARBRAIN_TELEFONO_HOST: TELEFONO,
  })
}

const pagina = (ruta: string, cookie: string | null, extra: Record<string, string> = {}, host = LOCAL) =>
  new NextRequest(`${host === LOCAL ? 'http' : 'https'}://${host}${ruta}`, { headers: { host, ...(cookie ? { cookie: `arbrain_escritorio=${cookie}` } : {}), ...extra } })

test('400 días: el tope que respetan Chrome y Safari, no 30', () => {
  assert.equal(DURACION_SESION_S, 400 * 24 * 60 * 60)
})

test('renuevaSesion: páginas y cambios de página con sesión; nunca APIs, estáticos, escrituras ni sin sesión', () => {
  const base = { metodo: 'GET', ruta: '/chat', conSesion: true }
  assert.equal(renuevaSesion({ ...base, secFetchMode: 'navigate' }), true)
  assert.equal(renuevaSesion({ ...base, secFetchDest: 'document' }), true)
  assert.equal(renuevaSesion({ ...base, rsc: '1', secFetchMode: 'cors' }), true) // cambio de página dentro de la app
  assert.equal(renuevaSesion({ ...base, accept: 'text/html,application/xhtml+xml' }), true) // iOS viejo sin Sec-Fetch
  assert.equal(renuevaSesion({ ...base, secFetchMode: 'cors', accept: 'text/html' }), false)
  assert.equal(renuevaSesion({ ...base, ruta: '/api/chat/sessions', secFetchMode: 'navigate' }), false)
  assert.equal(renuevaSesion({ ...base, ruta: '/icon-192.png', secFetchMode: 'navigate' }), false)
  assert.equal(renuevaSesion({ ...base, metodo: 'POST', secFetchMode: 'navigate' }), false)
  assert.equal(renuevaSesion({ ...base, conSesion: false, secFetchMode: 'navigate' }), false)
})

test('proxy: abrir una página con sesión vuelve a poner la cookie por 400 días, con el mismo token derivado', () => {
  modoServidor()
  const token = tokenSesionServidor()!
  const r = proxyCliente(pagina('/chat', token, { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }))
  const c = r.headers.get('set-cookie') ?? ''
  assert.match(c, new RegExp(`^arbrain_escritorio=${token.replace('.', '\\.')}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000$`))
  assert.doesNotMatch(c, new RegExp(SECRETO)) // nunca la contraseña
})

test('proxy: por el teléfono (HTTPS de Tailscale) la cookie renovada lleva Secure', () => {
  modoServidor()
  const token = tokenSesionServidor()!
  const r = proxyCliente(pagina('/chat', token, { 'sec-fetch-mode': 'navigate', 'x-forwarded-proto': 'https' }, TELEFONO))
  assert.match(r.headers.get('set-cookie') ?? '', /Max-Age=34560000; Secure$/)
})

test('proxy: una llamada a la API pasa con sesión pero no reescribe la cookie', () => {
  modoServidor()
  const r = proxyCliente(pagina('/api/chat/sessions', tokenSesionServidor()!, { 'sec-fetch-mode': 'cors' }))
  assert.equal(r.headers.get('x-middleware-next'), '1') // pasa
  assert.equal(r.headers.get('set-cookie'), null)
})

test('proxy: sin sesión, con la contraseña en claro o tras «Cerrar sesión en todos» no hay renovación: va a /sin-sesion', () => {
  modoServidor('0')
  const viejo = tokenSesionServidor()!
  for (const cookie of [null, SECRETO, 's1.' + 'f'.repeat(64)]) {
    const r = proxyCliente(pagina('/chat', cookie, { 'sec-fetch-mode': 'navigate' }))
    assert.equal(r.headers.get('set-cookie'), null, String(cookie))
    assert.match(r.headers.get('location') ?? '', /\/sin-sesion$/)
  }
  modoServidor('1') // la generación subió: la cookie vieja ya no abre ni se renueva
  const r = proxyCliente(pagina('/chat', viejo, { 'sec-fetch-mode': 'navigate' }))
  assert.equal(r.headers.get('set-cookie'), null)
  assert.match(r.headers.get('location') ?? '', /\/sin-sesion$/)
})

test('fuera del modo servidor (app de escritorio) nada cambia: su cookie no se reescribe', () => {
  Object.assign(process.env, { ARBRAIN_EDICION: 'cliente', MISSION_CONTROL_DESKTOP_EMBED: '1', ARBRAIN_DESKTOP_SECRET: SECRETO })
  delete process.env.ARBRAIN_MODO_SERVIDOR
  const r = proxyCliente(pagina('/chat', SECRETO, { 'sec-fetch-mode': 'navigate' }))
  assert.equal(r.headers.get('set-cookie'), null)
})
