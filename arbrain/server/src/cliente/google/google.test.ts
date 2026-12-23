/**
 * Conexión rápida a Google, offline (16 dic 2026). Google simulado en `fetch`; el «navegador» de la persona golpea el
 * oído loopback REAL del flujo (127.0.0.1). Cubre éxito, incremental, rechazo, consentimiento parcial, CSRF, cuenta
 * incorrecta, expiración (token de acceso, permiso en modo prueba y flujo), revocación, desconexión, cliente propio,
 * API apagada, sin red y que ninguna vista pública lleve secretos.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { abrirPuertoLocal, ConexionGoogle } from './conexion.js'
import { atenderGoogle } from './rutas.js'
import { rutaSoloApp } from '../cofre.js'
import { FULANO, GoogleFalso, MENGANO, type Cuenta } from './google-prueba.js'

const G = 'https://www.googleapis.com/auth/'
const CLIENTE_EDITOR = '1234-editor.apps.googleusercontent.com'
const CLIENTE_PROPIO = '9999-propio.apps.googleusercontent.com'

let dir: string
let g: GoogleFalso
let conexion: ConexionGoogle

function nueva(opciones: { modo?: 'prueba' | 'produccion'; sinEditor?: boolean; plazo?: number } = {}) {
  const editor = join(dir, 'editor.json')
  if (!opciones.sinEditor) writeFileSync(editor, JSON.stringify({ installed: { client_id: CLIENTE_EDITOR, client_secret: 'GOCSPX-editor-no-confidencial', project_id: 'arbrain-editor' }, arbrain: { modo: opciones.modo ?? 'produccion', verificacion: { marca: true, sensibles: false, restringidos: false } } }))
  conexion = new ConexionGoogle({
    dirConfig: () => join(dir, 'config'),
    rutaEditor: () => opciones.sinEditor ? join(dir, 'no-existe.json') : editor,
    fetch: g.fetch,
    ahora: () => g.reloj,
    gogInstalado: () => false,
    abrirPuerto: abrirPuertoLocal,
    plazoFlujoMs: opciones.plazo ?? 10 * 60_000,
  })
  return conexion
}

/** La persona en el navegador: Google le devuelve al oído loopback con código (o con error). */
async function navegador(url: string, cuenta: Cuenta, o: { alcances?: string[]; error?: string; estado?: string } = {}) {
  const e = g.emitirCodigo(url, cuenta, o.alcances)
  const q = o.error ? `error=${o.error}&state=${e.state}` : `code=${e.code}&state=${o.estado ?? e.state}`
  const r = await fetch(`${e.redirect}/?${q}`)
  return { status: r.status, html: await r.text() }
}

async function conectarCon(ids: string[], cuenta: Cuenta, o: Parameters<typeof navegador>[2] = {}) {
  const r = await conexion.conectar(ids)
  expect(r.status).toBe(202)
  const url = String(r.cuerpo.url)
  const nav = await navegador(url, cuenta, o)
  await conexion.esperarFlujo()
  return { url, nav }
}

const archivo = () => join(dir, 'config', 'google', 'concesiones.json')
const est = () => conexion.estado()
const permisoDe = (id: string) => est().permisos.find(p => p.id === id)!

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'arbrain-google-')); g = new GoogleFalso(); nueva() })
afterEach(() => { conexion.cancelar(); rmSync(dir, { recursive: true, force: true }) })

describe('éxito y lectura de prueba de cada servicio', () => {
  it('conecta los tres servicios en una vuelta, con PKCE y alcances mínimos, y lee cifras de cada uno', async () => {
    const { url, nav } = await conectarCon(['gmail.leer', 'calendar.leer', 'drive.archivos'], FULANO)
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(u.searchParams.get('code_challenge_method')).toBe('S256')
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(u.searchParams.get('include_granted_scopes')).toBeNull()
    expect(u.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(u.searchParams.get('scope')!.split(' ').sort()).toEqual(['openid', 'email', `${G}gmail.readonly`, `${G}calendar.events.readonly`, `${G}calendar.calendarlist.readonly`, `${G}drive.file`].sort())
    expect(nav.status).toBe(200)
    expect(nav.html).toContain('Listo')

    const e = est()
    expect(e.cliente).toBe('editor')
    expect(e.cuenta).toBe('fulano@example.com')
    expect(e.error).toBeNull()
    expect(e.pendiente).toBeNull()
    expect(e.servicios.gmail).toMatchObject({ estado: 'conectado', ultimaPrueba: { ok: true, resumen: { mensajes: 42, hilos: 17 } } })
    expect(e.servicios.calendar).toMatchObject({ estado: 'conectado', ultimaPrueba: { ok: true, resumen: { calendarios: 3, eventosProximos7d: 5 } } })
    expect(e.servicios.drive).toMatchObject({ estado: 'conectado', ultimaPrueba: { ok: true, resumen: { archivosVisibles: 0, alcance: 'archivos' } } })
    expect(permisoDe('gmail.borradores')).toMatchObject({ concedido: false, estado: 'desconectado', porDefecto: false })
  })

  it('ninguna vista pública lleva tokens ni el secreto del cliente; el archivo es 0600 en carpeta 0700', async () => {
    await conectarCon(['gmail.leer'], FULANO)
    const publico = JSON.stringify([est(), await conexion.probar('gmail'), await atenderGoogle('GET', '/google/estado', {}, { secretoApp: false, conexion })])
    expect(publico).not.toMatch(/rt_\d|at_\d|code_\d|GOCSPX/)
    if (process.platform !== 'win32') {
      expect(statSync(archivo()).mode & 0o777).toBe(0o600)
      expect(statSync(join(dir, 'config', 'google')).mode & 0o777).toBe(0o700)
    }
  })

  it('incremental: el segundo servicio pide SOLO lo suyo, con login_hint de la cuenta; lo ya concedido no reabre Google', async () => {
    await conectarCon(['calendar.leer'], FULANO)
    const r = await conexion.conectar(['gmail.leer'])
    const u = new URL(String(r.cuerpo.url))
    expect(u.searchParams.get('scope')!.split(' ').sort()).toEqual(['email', `${G}gmail.readonly`, 'openid'].sort())
    expect(u.searchParams.get('login_hint')).toBe('fulano@example.com')
    await navegador(String(r.cuerpo.url), FULANO)
    await conexion.esperarFlujo()
    expect(est().servicios.gmail.estado).toBe('conectado')
    expect(est().servicios.calendar.estado).toBe('conectado')
    expect(await conexion.conectar(['gmail.leer'])).toMatchObject({ status: 200, cuerpo: { url: null } })
  })
})

describe('rechazo, consentimiento parcial y CSRF', () => {
  it('«No» en Google: access_denied y nada guardado', async () => {
    const { nav } = await conectarCon(['gmail.leer'], FULANO, { error: 'access_denied' })
    expect(nav.html).toContain('No se conectó nada')
    expect(est().error?.code).toBe('access_denied')
    expect(est().servicios.gmail.estado).toBe('desconectado')
    expect(existsSync(archivo())).toBe(false)
  })

  it('desmarca Gmail en la pantalla granular: Calendar conectado, Gmail scope_insuficiente', async () => {
    await conectarCon(['gmail.leer', 'calendar.leer'], FULANO, { alcances: ['openid', 'email', `${G}calendar.events.readonly`, `${G}calendar.calendarlist.readonly`] })
    expect(est().servicios.calendar.estado).toBe('conectado')
    expect(permisoDe('gmail.leer')).toMatchObject({ concedido: false, estado: 'scope_insuficiente' })
    expect(est().error?.code).toBe('scope_insuficiente')
  })

  it('desmarca todo: no se guarda nada y la concesión se revoca', async () => {
    await conectarCon(['gmail.leer'], FULANO, { alcances: ['openid', 'email'] })
    expect(est().error?.code).toBe('scope_insuficiente')
    expect(existsSync(archivo())).toBe(false)
    expect(g.revocados.length).toBe(1)
  })

  it('una vuelta con state ajeno no toca nada y el flujo sigue esperando', async () => {
    const r = await conexion.conectar(['gmail.leer'])
    const nav = await navegador(String(r.cuerpo.url), FULANO, { estado: 'otro' })
    expect(nav.status).toBe(400)
    expect(est().pendiente).not.toBeNull()
    expect(est().servicios.gmail.estado).toBe('conectando')
  })

  it('un solo flujo a la vez (ya_en_curso) y cancelar lo cierra', async () => {
    const r = await conexion.conectar(['gmail.leer'])
    expect((await conexion.conectar(['drive.archivos'])).cuerpo.code).toBe('ya_en_curso')
    conexion.cancelar()
    expect(est().pendiente).toBeNull()
    const tarde = await fetch(`${new URL(String(r.cuerpo.url)).searchParams.get('redirect_uri')}/?code=x&state=y`).catch(() => null)
    expect(tarde === null || tarde.status === 400).toBe(true)
    expect(existsSync(archivo())).toBe(false)
  })
})

describe('cuenta incorrecta', () => {
  it('con Fulano conectado, una vuelta con Mengano se revoca al instante y Fulano queda intacto', async () => {
    await conectarCon(['calendar.leer'], FULANO)
    await conectarCon(['gmail.leer'], MENGANO)
    expect(est().error?.code).toBe('cuenta_incorrecta')
    expect(est().cuenta).toBe('fulano@example.com')
    expect(est().servicios.gmail.estado).toBe('desconectado')
    expect(est().servicios.calendar.estado).toBe('conectado')
    const rtMengano = [...g.refresh.entries()].find(([, v]) => v.cuenta.sub === '222')![0]
    expect(g.revocados).toContain(rtMengano)
    expect(readFileSync(archivo(), 'utf8')).not.toContain(rtMengano)
  })
})

describe('expiración y revocación', () => {
  it('el token de acceso caduca (1 h): la prueba refresca sola', async () => {
    await conectarCon(['gmail.leer'], FULANO)
    g.reloj += 2 * 3600_000
    expect(await conexion.probar('gmail')).toMatchObject({ ok: true, resumen: { mensajes: 42 } })
    expect(g.refrescos).toBe(1)
  })

  it('la persona quita la app en su cuenta de Google: revocado, y reconectar lo recupera', async () => {
    await conectarCon(['gmail.leer', 'drive.archivos'], FULANO)
    g.revocarTodo()
    g.reloj += 2 * 3600_000
    expect(await conexion.probar('gmail')).toMatchObject({ ok: false, code: 'invalid_grant' })
    expect(est().servicios.gmail.estado).toBe('revocado')
    expect(permisoDe('gmail.leer').concedido).toBe(false)
    await conexion.probar('drive')
    expect(est().servicios.drive.estado).toBe('revocado')
    await conectarCon(['gmail.leer', 'drive.archivos'], FULANO)
    expect(est().servicios.gmail.estado).toBe('conectado')
    expect(est().servicios.drive.estado).toBe('conectado')
    expect(JSON.parse(readFileSync(archivo(), 'utf8')).concesiones).toHaveLength(1)
  })

  it('editor en modo prueba: aviso antes de abrir y, a los 7 días, expirado', async () => {
    nueva({ modo: 'prueba' })
    expect(permisoDe('gmail.leer').aviso).toMatch(/modo prueba/)
    expect(permisoDe('drive.archivos').aviso).toBeNull()
    await conectarCon(['gmail.leer'], FULANO)
    g.reloj += 7 * 86400_000
    g.revocarTodo()
    expect(await conexion.probar('gmail')).toMatchObject({ ok: false, code: 'invalid_grant' })
    expect(est().servicios.gmail.estado).toBe('expirado')
  })

  it('el flujo caduca a los 10 min: tiempo_agotado y la vuelta tardía no guarda nada', async () => {
    const r = await conexion.conectar(['gmail.leer'])
    g.reloj += 11 * 60_000
    expect(est().error?.code).toBe('tiempo_agotado')
    expect(est().pendiente).toBeNull()
    const nav = await navegador(String(r.cuerpo.url), FULANO).catch(() => ({ status: 0 }))
    expect(nav.status === 0 || nav.status === 400).toBe(true)
    expect(existsSync(archivo())).toBe(false)
  })

  it('sin red: la prueba dice sin_red y el servicio queda en error (no revocado)', async () => {
    await conectarCon(['gmail.leer'], FULANO)
    g.reloj += 2 * 3600_000
    g.sinRed = true
    expect(await conexion.probar('gmail')).toMatchObject({ ok: false, code: 'sin_red' })
    expect(est().servicios.gmail.estado).toBe('error')
    g.sinRed = false
    expect(await conexion.probar('gmail')).toMatchObject({ ok: true })
    expect(est().servicios.gmail.estado).toBe('conectado')
  })
})

describe('desconexión', () => {
  it('un permiso: borrado local sin tocar Google mientras queden otros; todo: revoca cada concesión', async () => {
    await conectarCon(['calendar.leer'], FULANO)
    await conectarCon(['drive.archivos'], FULANO)
    const parcial = await conexion.desconectar(['drive.archivos'])
    expect(parcial).toMatchObject({ ok: true, revocadoEnGoogle: false })
    expect(parcial.nota).toMatch(/myaccount\.google\.com\/permissions/)
    expect(g.revocados).toHaveLength(0)
    expect(parcial.estado.servicios.drive.estado).toBe('desconectado')
    expect(parcial.estado.servicios.calendar.estado).toBe('conectado')
    const todo = await conexion.desconectar()
    expect(todo).toMatchObject({ ok: true, revocadoEnGoogle: true, nota: null })
    expect(g.revocados.length).toBeGreaterThanOrEqual(1)
    expect(existsSync(archivo())).toBe(false)
    expect(todo.estado.cuenta).toBeNull()
  })

  it('el último permiso por id también revoca en Google', async () => {
    await conectarCon(['gmail.leer'], FULANO)
    expect(await conexion.desconectar(['gmail.leer'])).toMatchObject({ revocadoEnGoogle: true })
    expect(g.revocados).toHaveLength(1)
  })

  it('sin red al desconectar: lo local se borra igual y la nota lo dice', async () => {
    await conectarCon(['gmail.leer'], FULANO)
    g.sinRed = true
    const r = await conexion.desconectar()
    expect(r.revocadoEnGoogle).toBe(false)
    expect(r.nota).toMatch(/sin red/)
    expect(existsSync(archivo())).toBe(false)
  })
})

describe('cliente propio y sin cliente', () => {
  it('sin cliente del editor ni propio: cliente «falta» y conectar responde sin_cliente', async () => {
    nueva({ sinEditor: true })
    expect(est().cliente).toBe('falta')
    expect(await conexion.conectar(['gmail.leer'])).toMatchObject({ status: 503, cuerpo: { code: 'sin_cliente' } })
  })

  it('carga su cliente de escritorio, conecta, y la API apagada en su proyecto da api_disabled con api y proyecto', async () => {
    nueva({ sinEditor: true })
    const ruta = join(dir, 'client_secret_x.json')
    writeFileSync(ruta, JSON.stringify({ installed: { client_id: CLIENTE_PROPIO, client_secret: 'GOCSPX-propio', project_id: 'mi-cerebro', redirect_uris: ['http://localhost'] } }))
    expect(await conexion.credencial({ ruta })).toMatchObject({ status: 200, cuerpo: { ok: true, proyecto: 'mi-cerebro' } })
    expect(est()).toMatchObject({ cliente: 'propio', proyecto: 'mi-cerebro' })
    expect(permisoDe('gmail.leer').aviso).toMatch(/propio proyecto/)
    g.apiApagada = 'gmail.googleapis.com'
    await conectarCon(['gmail.leer'], FULANO)
    expect(est().cuenta).toBe('fulano@example.com')
    expect(await conexion.probar('gmail')).toMatchObject({ ok: false, code: 'api_disabled', api: 'gmail.googleapis.com', proyecto: 'mi-cerebro' })
    expect(est().servicios.gmail.estado).toBe('error')
    expect(JSON.stringify(est())).not.toContain('GOCSPX')
    expect(await conexion.credencial({ quitar: true })).toMatchObject({ status: 200 })
    expect(est().cliente).toBe('falta')
    expect(est().cuenta).toBeNull()
  })

  it('un cliente web (no de escritorio) o basura: credencial_invalida', async () => {
    expect((await conexion.credencial({ json: { web: { client_id: CLIENTE_PROPIO } } })).cuerpo.code).toBe('credencial_invalida')
    expect((await conexion.credencial({ json: '{no json' })).cuerpo.code).toBe('credencial_invalida')
  })
})

describe('rutas', () => {
  it('conectar y credencial exigen el gesto de la persona; las rutas /google/* son solo de la app', async () => {
    expect(await atenderGoogle('POST', '/google/conectar', { permisos: ['gmail.leer'] }, { secretoApp: false, conexion })).toMatchObject({ status: 403, cuerpo: { code: 'solo_persona' } })
    expect(await atenderGoogle('POST', '/google/credencial', { json: {} }, { secretoApp: false, conexion })).toMatchObject({ status: 403 })
    expect(await atenderGoogle('POST', '/google/conectar', { permisos: ['gmail.enviar'] }, { secretoApp: true, conexion })).toMatchObject({ status: 400, cuerpo: { code: 'permiso_invalido' } })
    expect((await atenderGoogle('POST', '/google/conectar', { permisos: ['gmail.leer'] }, { secretoApp: true, conexion }))!.status).toBe(202)
    expect(await atenderGoogle('GET', '/otra', {}, { secretoApp: true, conexion })).toBeNull()
    for (const [m, r] of [['GET', '/google/estado'], ['POST', '/google/conectar'], ['POST', '/google/probar'], ['POST', '/google/desconectar'], ['POST', '/google/credencial'], ['POST', '/google/cancelar']]) expect(rutaSoloApp(m, r)).toBe(true)
  })
})
