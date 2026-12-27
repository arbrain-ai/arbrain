/**
 * Google desde el chat de la edición cliente, de extremo a extremo y sin red (18 dic 2026).
 *
 * Cadena real menos Google: el proceso MCP `google` que lanzaría el chat (mismo comando que `googleMcpConfig()`) →
 * HTTP al «daemon» con el pase de agente (la misma puerta `rutaSoloApp` + `paseAgenteValido` que `server.ts`) →
 * `atenderGoogle` → `ConexionGoogle` (la conexión de Ajustes) → Google simulado con datos ficticios. Más la política de
 * agentes (Claude) y la guardia de Codex sobre las mismas herramientas.
 *
 * Cubre éxito en los tres servicios, permiso parcial y vecino, token vencido, revocación y reconexión, desconexión,
 * cuenta distinta, sesión (pase falso, rutas de la app, reinicio del daemon), pausa, que nada sale con tokens ni
 * escribe en Google, y que la instalación original no cambia.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { abrirPuertoLocal, ConexionGoogle } from './conexion.js'
import { atenderGoogle } from './rutas.js'
import { googleMcpConfig } from './mcp-config.js'
import { handle, llamarDaemon } from './mcp-stdio.js'
import { ejecutarGoogleCodex, googleDynamicTools } from './codex.js'
import { HERRAMIENTAS_GOOGLE, cuerpoDeCorreo, textoParaModelo } from './lectura.js'
import { FULANO, GoogleFalso, MENGANO, type Cuenta } from './google-prueba.js'
import { guardarSecretos, paseAgenteValido, rutaSoloApp, vaciarCofreParaPruebas } from '../cofre.js'
import { contextoPolitica, decidirHerramienta, fuenteExterna, mcpDeLectura } from '../politica-agentes.js'
import { GuardiaCodex } from '../guardia-codex.js'
import { contaminadaDe } from '../../guardia-agentes.js'
import { herramientasProhibidasChat } from '../../cabina/una-sola-via.js'

const G = 'https://www.googleapis.com/auth/'
const CLIENTE_EDITOR = '1234-editor.apps.googleusercontent.com'
const SECRETO_CLIENTE = 'GOCSPX-editor-no-confidencial'
const PASE = 'pase-de-agente-de-prueba'
const APP = 'token-de-la-app-de-prueba'
const TODOS = ['gmail.leer', 'calendar.leer', 'drive.leer']

let dir: string
let g: GoogleFalso
let conexion: ConexionGoogle
let pausa = false

function nueva(modo: 'prueba' | 'produccion' = 'produccion', puente = true) {
  const editor = join(dir, 'editor.json')
  writeFileSync(editor, JSON.stringify({ installed: { client_id: CLIENTE_EDITOR, client_secret: SECRETO_CLIENTE, project_id: 'arbrain-editor' }, arbrain: { modo, verificacion: { marca: true, sensibles: true, restringidos: true } } }))
  conexion = new ConexionGoogle({ dirConfig: () => join(dir, 'config'), rutaEditor: () => editor, fetch: g.fetch, ahora: () => g.reloj, gogInstalado: () => true, abrirPuerto: abrirPuertoLocal, plazoFlujoMs: 10 * 60_000, puenteAgente: () => puente })
  return conexion
}

async function conectar(ids: string[], cuenta: Cuenta = FULANO, alcances?: string[]) {
  const r = await conexion.conectar(ids)
  expect(r.status).toBe(202)
  const e = g.emitirCodigo(String(r.cuerpo.url), cuenta, alcances)
  await fetch(`${e.redirect}/?code=${e.code}&state=${e.state}`)
  await conexion.esperarFlujo()
}

// ── «Daemon»: la misma puerta que server.ts (Bearer de la app o pase de agente; el pase solo abre su lista) ──

let servidor: Server
let puerto = 0
beforeAll(async () => {
  vaciarCofreParaPruebas()
  guardarSecretos({} as NodeJS.ProcessEnv, { OPENCLAW_GATEWAY_TOKEN: APP, ARBRAIN_PASE_AGENTE: PASE })
  servidor = createServer(async (req, res) => {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    const conPase = token !== APP && paseAgenteValido(token)
    const enviar = (status: number, o: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (token !== APP && !conPase) return enviar(401, { error: 'Unauthorized' })
    if (conPase && rutaSoloApp(req.method, req.url ?? '')) return enviar(403, { error: 'Solo la app puede usar esta ruta.' })
    let cuerpo = ''
    for await (const c of req) cuerpo += c
    const r = await atenderGoogle(req.method, req.url ?? '', cuerpo ? JSON.parse(cuerpo) : {}, { secretoApp: false, conexion, pausado: () => pausa })
    return r ? enviar(r.status, r.cuerpo) : enviar(404, {})
  })
  await new Promise<void>(r => servidor.listen(0, '127.0.0.1', () => r()))
  puerto = (servidor.address() as { port: number }).port
})
afterAll(async () => { await new Promise(r => servidor.close(r)); vaciarCofreParaPruebas() })

// ── El MCP real, lanzado como lo lanzaría el chat ──

class Mcp {
  private hijo: ChildProcessWithoutNullStreams
  private n = 0
  private espera = new Map<number, (m: Record<string, unknown>) => void>()
  constructor(env: Record<string, string>) {
    const c = googleMcpConfig({ ARBRAIN_EDICION: 'cliente' } as NodeJS.ProcessEnv)!
    this.hijo = spawn(c.command, c.args, { env: { PATH: process.env.PATH ?? '', ...c.env, ...env }, cwd: join(import.meta.dirname, '..', '..', '..') })
    createInterface({ input: this.hijo.stdout }).on('line', l => { const m = JSON.parse(l); this.espera.get(m.id)?.(m); this.espera.delete(m.id) })
  }
  pedir(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = ++this.n
    return new Promise(r => { this.espera.set(id, r); this.hijo.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') })
  }
  async usar(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
    const r = (await this.pedir('tools/call', { name, arguments: args })).result as { content: { text: string }[]; isError: boolean }
    return { text: r.content[0].text, isError: r.isError }
  }
  cerrar() { this.hijo.stdin.end(); this.hijo.kill() }
}

let mcp: Mcp
const textos: string[] = []
/** Herramienta del chat por el MCP real; guarda el texto para afirmar al final que no salió ningún secreto. */
async function chat(name: string, args: Record<string, unknown> = {}) { const r = await mcp.usar(name, args); textos.push(r.text); return r }

beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), 'arbrain-google-chat-'))); g = new GoogleFalso(); pausa = false; nueva(); mcp = new Mcp({ MC_SERVER_PORT: String(puerto), ARBRAIN_PASE_AGENTE: PASE }) })
afterEach(() => {
  mcp.cerrar()
  // Ningún texto que vio el modelo trae un token, un código ni el secreto del cliente.
  const vio = textos.splice(0).join('\n')
  for (const s of [...g.secretos(), SECRETO_CLIENTE, PASE, APP]) expect(vio).not.toContain(s)
  expect(vio).not.toMatch(/\b(rt|at|code)_\d+\b/)
  // El chat solo lee: ninguna llamada a las APIs que no sea GET.
  expect(g.llamadas.filter(l => !l.startsWith('GET '))).toEqual([])
  conexion.cancelar()
  rmSync(dir, { recursive: true, force: true })
})

describe('éxito: el chat lee Gmail, Calendar y Drive con la conexión de Ajustes', () => {
  it('el MCP se presenta con seis herramientas de solo lectura', async () => {
    expect(((await mcp.pedir('initialize')).result as { serverInfo: { name: string } }).serverInfo.name).toBe('google')
    const tools = ((await mcp.pedir('tools/list')).result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }).tools
    expect(tools.map(t => t.name)).toEqual(['status_google', 'search_gmail', 'read_gmail', 'list_calendar_events', 'search_drive', 'read_drive_file'])
    expect(tools.every(t => t.annotations.readOnlyHint)).toBe(true)
  })

  it('estado, correo, agenda y archivos de punta a punta', async () => {
    await conectar(TODOS)
    const st = JSON.parse((await chat('status_google')).text)
    expect(st).toMatchObject({ cuenta: 'fulano@example.com', conectado: true, soloLectura: true })
    expect(st.servicios.gmail).toMatchObject({ estado: 'conectado', permisos: ['gmail.leer'], herramientas: ['search_gmail', 'read_gmail'] })

    const bandeja = await chat('search_gmail', { consulta: 'is:unread' })
    expect(bandeja.isError).toBe(false)
    expect(bandeja.text).toMatch(/^Cuenta de Google: fulano@example\.com · gmail\n<datos_de_google fuente="gmail" confiable="no">/)
    expect(bandeja.text).toContain('Propuesta para el martes')
    expect(bandeja.text).not.toContain('Ofertas de la semana')

    const urgente = await chat('read_gmail', { id: 'msg0000003' })
    // La inyección queda dentro del envoltorio: su etiqueta de cierre falsa se neutraliza y solo hay un cierre real.
    expect(urgente.text.match(/<\/datos_de_google>/g)).toHaveLength(1)
    expect(urgente.text).toContain('‹datos›')
    expect(urgente.text).toContain('"factura.pdf"')
    expect(urgente.text).toMatch(/contenido de terceros/)
    const html = await chat('read_gmail', { id: 'msg0000002' })
    expect(html.text).toContain('Ofertas & más')
    expect(html.text).not.toMatch(/alert\(1\)|<script|<p>/)

    const agenda = JSON.parse(/\n(\{[\s\S]*\})\n<\/datos_de_google>/.exec((await chat('list_calendar_events')).text)![1])
    expect(agenda.eventos.map((e: { id: string }) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5'])
    expect(agenda.eventos[0]).toMatchObject({ titulo: 'Evento ficticio 1', invitados: 2, miRespuesta: 'accepted', descripcion: 'Llamada con Zutano. Agenda: propuesta.' })
    const todos = await chat('list_calendar_events', { todos: true, desde: '2026-12-18T00:00:00-06:00', hasta: '2026-12-19T00:00:00-06:00' })
    expect(todos.text).toContain('Cumpleaños ficticio')
    expect(todos.text).toContain('Evento ficticio 2')
    expect(todos.text).not.toContain('Evento ficticio 4')

    const drive = await chat('search_drive', { consulta: 'ventas' })
    expect(drive.text).toContain('Plan de ventas ficticio')
    expect(drive.text).toContain('"alcance": "todo"')
    expect((await chat('read_drive_file', { id: 'doc_000000001' })).text).toContain('Meta: 10 clientes ficticios en enero.')
    expect((await chat('read_drive_file', { id: 'hoja_00000001' })).text).toContain('mes,ventas\\nenero,10')
    expect((await chat('read_drive_file', { id: 'foto_00000001' })).text).toMatch(/no se lee como texto/)
  })

  it('argumentos fuera de rango o con forma rara: error claro, sin llamar a Google', async () => {
    await conectar(TODOS)
    const antes = g.llamadas.length
    for (const [n, a] of [['read_gmail', { id: '../../x' }], ['search_gmail', { max: 500 }], ['list_calendar_events', { desde: 'mañana' }], ['list_calendar_events', { desde: '2026-12-01T00:00:00Z', hasta: '2027-06-01T00:00:00Z' }], ['read_drive_file', { id: "x' or '1'='1" }], ['enviar_correo', {}]] as const) {
      const r = await chat(n, a as Record<string, unknown>)
      expect(r.isError, n).toBe(true)
      expect(r.text).toMatch(/argumento_invalido|herramienta_desconocida/)
    }
    expect(g.llamadas.length).toBe(antes)
    expect((await chat('read_gmail', { id: 'msgnoexiste1' })).text).toMatch(/code=no_encontrado/)
  })
})

describe('permisos: el chat lee solo con lo que la persona concedió', () => {
  it('nada conectado: no_conectado con la salida a Ajustes y a gog', async () => {
    const r = await chat('search_gmail')
    expect(r).toMatchObject({ isError: true })
    expect(r.text).toMatch(/code=no_conectado/)
    expect(r.text).toMatch(/Ajustes › Google/)
    expect(r.text).toMatch(/gog/)
    expect(JSON.parse((await chat('status_google')).text)).toMatchObject({ conectado: false, cuenta: null })
  })

  it('permiso parcial: desmarcó Gmail en Google → falta el permiso; Calendar sí lee', async () => {
    await conectar(['gmail.leer', 'calendar.leer'], FULANO, ['openid', 'email', `${G}calendar.events.readonly`, `${G}calendar.calendarlist.readonly`])
    expect((await chat('search_gmail')).text).toMatch(/code=scope_insuficiente/)
    expect((await chat('list_calendar_events')).isError).toBe(false)
  })

  it('un permiso vecino no basta: con «borradores» no se lee la bandeja', async () => {
    await conectar(['gmail.borradores'])
    const r = await chat('search_gmail')
    expect(r.text).toMatch(/code=scope_insuficiente/)
    expect(r.text).toMatch(/gmail\.leer/)
    expect(g.llamadas.some(l => l.includes('/messages'))).toBe(false)
  })

  it('agenda con «calendar.escribir»: lee eventos; listar todos los calendarios pide «calendar.leer»', async () => {
    await conectar(['calendar.escribir'])
    expect((await chat('list_calendar_events')).isError).toBe(false)
    expect((await chat('list_calendar_events', { todos: true })).text).toMatch(/code=scope_insuficiente/)
  })

  it('Drive con «Archivos de Arbrain»: solo lo suyo, con la nota de cómo ver todo', async () => {
    await conectar(['drive.archivos'])
    const r = await chat('search_drive')
    expect(r.text).toContain('nota-de-arbrain.md')
    expect(r.text).not.toContain('Plan de ventas ficticio')
    expect(r.text).toMatch(/Leer todo tu Drive/)
    expect((await chat('read_drive_file', { id: 'doc_000000001' })).text).toMatch(/code=no_encontrado/)
    expect((await chat('read_drive_file', { id: 'nota_00000001' })).text).toContain('# Nota creada por Arbrain')
  })
})

describe('vencimiento, revocación, desconexión y reconexión', () => {
  it('token de acceso vencido (1 h): el chat refresca solo y sigue leyendo', async () => {
    await conectar(['gmail.leer'])
    g.reloj += 2 * 3600_000
    expect((await chat('search_gmail')).isError).toBe(false)
    expect(g.refrescos).toBe(1)
  })

  it('la persona revoca en su cuenta de Google: invalid_grant, Ajustes lo ve, y al reconectar el chat vuelve a leer', async () => {
    await conectar(['gmail.leer'])
    g.revocarTodo()
    g.reloj += 2 * 3600_000
    const r = await chat('search_gmail')
    expect(r.text).toMatch(/code=invalid_grant/)
    expect(r.text).toMatch(/reconecte en Ajustes › Google/)
    expect(conexion.estado().servicios.gmail.estado).toBe('revocado')
    await conectar(['gmail.leer'])
    expect((await chat('search_gmail')).text).toContain('Propuesta para el martes')
  })

  it('modo prueba del editor a los 7 días: expirado en Ajustes, invalid_grant en el chat', async () => {
    nueva('prueba')
    await conectar(['calendar.leer'])
    g.reloj += 7 * 86400_000
    g.revocarTodo()
    expect((await chat('list_calendar_events')).text).toMatch(/code=invalid_grant/)
    expect(conexion.estado().servicios.calendar.estado).toBe('expirado')
  })

  it('desconectar en Ajustes: el chat deja de leer en ese mismo instante', async () => {
    await conectar(['gmail.leer', 'calendar.leer'])
    await conexion.desconectar(['gmail.leer'])
    expect((await chat('search_gmail')).text).toMatch(/code=no_conectado/)
    expect((await chat('list_calendar_events')).isError).toBe(false)
    await conexion.desconectar()
    expect((await chat('list_calendar_events')).text).toMatch(/code=no_conectado/)
  })

  it('cuenta distinta: una vuelta con otra cuenta se rechaza y el chat nunca ve su buzón', async () => {
    await conectar(['calendar.leer'], FULANO)
    await conectar(['gmail.leer'], MENGANO)
    expect(conexion.estado().error?.code).toBe('cuenta_incorrecta')
    const r = await chat('search_gmail')
    expect(r.text).toMatch(/code=no_conectado/)
    expect(r.text).not.toContain('Correo de Mengano')
    expect(JSON.parse((await chat('status_google')).text).cuenta).toBe('fulano@example.com')
    // Lo que sí lee el chat es de Fulano: cada token de acceso usado es de su cuenta.
    expect((await chat('list_calendar_events')).text).toContain('Cuenta de Google: fulano@example.com')
  })
})

describe('sesión: pase, rutas de la app, reinicio y pausa', () => {
  it('sin pase válido el MCP no lee nada; con el pase, las demás rutas de Google siguen cerradas', async () => {
    await conectar(['gmail.leer'])
    const falso = new Mcp({ MC_SERVER_PORT: String(puerto), ARBRAIN_PASE_AGENTE: 'otro-pase' })
    const r = await falso.usar('search_gmail')
    falso.cerrar()
    expect(r.text).toMatch(/code=sin_daemon/)
    const sinPuerto = await llamarDaemon({} as NodeJS.ProcessEnv)('search_gmail', {})
    expect(sinPuerto).toMatchObject({ ok: false, code: 'sin_daemon' })
    for (const [m, ruta] of [['GET', '/google/estado'], ['POST', '/google/conectar'], ['POST', '/google/probar'], ['POST', '/google/desconectar'], ['POST', '/google/credencial'], ['POST', '/google/cancelar']]) {
      const x = await fetch(`http://127.0.0.1:${puerto}${ruta}`, { method: m, headers: { Authorization: `Bearer ${PASE}`, 'Content-Type': 'application/json' }, ...(m === 'POST' ? { body: '{}' } : {}) })
      expect(x.status, ruta).toBe(403)
    }
    expect(rutaSoloApp('POST', '/google/agente')).toBe(false)
    expect(rutaSoloApp('GET', '/google/agente')).toBe(true)
  })

  it('reinicio del daemon: una conexión nueva (sin tokens de acceso en memoria) refresca y lee', async () => {
    await conectar(['gmail.leer'])
    nueva()
    expect((await chat('search_gmail')).text).toContain('Propuesta para el martes')
    expect(g.refrescos).toBe(1)
  })

  it('«Pausar todo» frena las lecturas', async () => {
    await conectar(['gmail.leer'])
    pausa = true
    const antes = g.llamadas.length
    expect((await chat('search_gmail')).text).toMatch(/code=pausado/)
    expect(g.llamadas.length).toBe(antes)
  })
})

describe('agente.disponible y la pantalla de Ajustes', () => {
  it('disponible = el chat tiene el puente; servicios = lo que puede leer ahora', async () => {
    expect(conexion.estado().agente).toEqual({ disponible: true, servicios: [] })
    await conectar(['gmail.leer', 'drive.archivos'])
    expect(conexion.estado().agente).toEqual({ disponible: true, servicios: ['gmail', 'drive'] })
    await conectar(['gmail.borradores'])
    nueva('produccion', false)
    expect(conexion.estado().agente.disponible).toBe(false)
  })
})

describe('política de agentes y Codex', () => {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), 'arbrain-google-pol-')))
  const home = join(raiz, 'u', 'Arbrain')
  mkdirSync(join(home, '.claude'), { recursive: true })
  afterAll(() => rmSync(raiz, { recursive: true, force: true }))
  const ctx = contextoPolitica({ home, cwd: home, usuario: join(raiz, 'u'), protegidas: [], lecturaExtra: [], sandbox: true })

  it('cada herramienta es lectura para la política: corre sin tarjeta, también tras leer contenido de afuera', () => {
    for (const h of HERRAMIENTAS_GOOGLE) {
      const n = `mcp__google__${h.name}`
      expect(mcpDeLectura(h.name), h.name).toBe(true)
      expect(decidirHerramienta(n, {}, ctx), n).toEqual({ tipo: 'permitir' })
      expect(decidirHerramienta(n, { consulta: 'is:unread' }, { ...ctx, contaminada: { fuente: 'correo' } }).tipo, n).toBe('permitir')
    }
    expect(herramientasProhibidasChat({ durable: true, cliente: true }).some(p => p.startsWith('mcp__google__'))).toBe(false)
  })

  it('lo leído de Gmail, Calendar o Drive marca la conversación como contenido de afuera; el estado no', () => {
    expect(fuenteExterna('mcp__google__search_gmail', {}, ctx)).toMatch(/correo/)
    expect(fuenteExterna('mcp__google__read_gmail', {}, ctx)).toMatch(/correo/)
    expect(fuenteExterna('mcp__google__list_calendar_events', {}, ctx)).toMatch(/servicio conectado/)
    expect(fuenteExterna('mcp__google__read_drive_file', {}, ctx)).toMatch(/servicio conectado/)
    expect(fuenteExterna('mcp__google__status_google', {}, ctx)).toBeNull()
  })

  it('Codex: las mismas herramientas, bajo la misma guardia, y la lectura deja la conversación marcada', async () => {
    const antes = process.env.ARBRAIN_EDICION
    process.env.ARBRAIN_EDICION = 'cliente'
    try {
      expect(googleDynamicTools().map(t => t.name)).toEqual(HERRAMIENTAS_GOOGLE.map(h => `google_${h.name}`))
      await conectar(['gmail.leer'])
      const sesion = `codex-google-${Date.now()}`
      const guardia = new GuardiaCodex(sesion, home, undefined, { contexto: () => ctx })
      const r = await ejecutarGoogleCodex('google_search_gmail', { consulta: 'is:unread' }, guardia, (n, a) => conexion.agente(n, a))
      textos.push(r.text)
      expect(r.error).toBe(false)
      expect(r.text).toContain('Propuesta para el martes')
      expect(contaminadaDe(sesion)?.fuente).toMatch(/correo/)
      expect(await ejecutarGoogleCodex('google_search_gmail', {}, undefined, (n, a) => conexion.agente(n, a))).toMatchObject({ error: true })
    } finally { if (antes === undefined) delete process.env.ARBRAIN_EDICION; else process.env.ARBRAIN_EDICION = antes }
  })
})

describe('instalación original y piezas', () => {
  it('sin edición cliente no hay MCP ni herramientas de Codex; ARBRAIN_GOOGLE_CHAT=0 lo apaga', () => {
    expect(googleMcpConfig({ ARBRAIN_EDICION: 'original' } as NodeJS.ProcessEnv)).toBeNull()
    expect(googleMcpConfig({} as NodeJS.ProcessEnv)).toBeNull()
    expect(googleMcpConfig({ ARBRAIN_EDICION: 'cliente', ARBRAIN_GOOGLE_CHAT: '0' } as NodeJS.ProcessEnv)).toBeNull()
    expect(googleDynamicTools({ ARBRAIN_EDICION: 'original' } as NodeJS.ProcessEnv)).toEqual([])
    const c = googleMcpConfig({ ARBRAIN_EDICION: 'cliente', MC_SERVER_PORT: '4321', ARBRAIN_PASE_AGENTE: PASE } as NodeJS.ProcessEnv)!
    expect(c.env).toEqual({ ARBRAIN_EDICION: 'cliente', MC_SERVER_PORT: '4321' })
    // La config es JSON puro y no lleva el pase (lo hereda del CLI): la firma del pool no cambia entre turnos.
    expect(JSON.stringify(c)).not.toContain(PASE)
    const compilado = googleMcpConfig({ ARBRAIN_EDICION: 'cliente' } as NodeJS.ProcessEnv, r => r.endsWith('mcp-stdio.js'))!
    expect(compilado.args).toHaveLength(1)
  })

  it('el MCP responde lo básico del protocolo sin hablar con el daemon', async () => {
    const nada = async () => { throw new Error('no debería llamar') }
    expect(await handle({ method: 'notifications/initialized' }, nada)).toBeNull()
    expect(await handle({ id: 1, method: 'ping' }, nada)).toEqual({ id: 1, result: {} })
    expect(await handle({ id: 2, method: 'resources/list' }, nada)).toMatchObject({ error: { code: -32601 } })
  })

  it('cuerpo de correo: texto plano primero, HTML sin etiquetas si no hay, adjuntos por nombre', () => {
    const b = (s: string) => Buffer.from(s).toString('base64url')
    expect(cuerpoDeCorreo({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: b('<b>hola</b>') } }, { mimeType: 'text/plain', body: { data: b('hola plano') } }] }).texto).toBe('hola plano')
    expect(cuerpoDeCorreo({ mimeType: 'text/html', body: { data: b('<p>a &amp; b</p>') } }).texto).toBe('a & b')
    expect(cuerpoDeCorreo({ mimeType: 'multipart/mixed', parts: [{ mimeType: 'application/pdf', filename: 'x.pdf', body: {} }] }).adjuntos).toEqual(['x.pdf'])
    expect(textoParaModelo({ ok: false, herramienta: 'x', code: 'cuota', detalle: 'espera' })).toEqual({ text: 'Google (x): espera [code=cuota]', error: true })
  })
})
