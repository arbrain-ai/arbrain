/**
 * Llave segura (24 nov 2026): el valor que la persona escribe en la tarjeta llega al .env del proyecto con permisos 600 y
 * NUNCA aparece en la respuesta de la herramienta, en el journal del turno ni en ningún archivo de la base del daemon.
 * Las rutas fuera del proyecto y los nombres inválidos se rechazan.
 */
import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { atenderLlaveSegura, LlavesPedidas, archivoRelativo, lineaEnv, parsePedido, rutaDentroDelProyecto, escribirEnEnv } from './llave-segura.js'

const VALOR = 'sk_live_PRUEBA_9f8e7d6c5b4a3210zz'
const scope = { owner: 'dueno-prueba', account: 'default', conversationId: 'conv-llave-1' }
let dirs: string[] = []
const tmp = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d }
const previo = { ...process.env }

beforeEach(() => { dirs = [] })
afterEach(() => {
  for (const k of ['CLAUDECLAW_STORE_DIR', 'ARBRAIN_CABINA_SCOPE', 'ARBRAIN_LLAVE_ESPERA_MS', 'ARBRAIN_EDICION']) { if (previo[k] === undefined) delete process.env[k]; else process.env[k] = previo[k] }
  vi.resetModules()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

/** Todos los bytes de todos los archivos de una carpeta (la base, su WAL y su SHM). */
function todoElTexto(dir: string): string {
  return readdirSync(dir).map(f => { const p = join(dir, f); return statSync(p).isFile() ? readFileSync(p).toString('latin1') : '' }).join('\n')
}

async function esperar(cond: () => boolean, ms = 5000) {
  const fin = Date.now() + ms
  while (!cond()) { if (Date.now() > fin) throw new Error('tiempo agotado'); await new Promise(r => setTimeout(r, 20)) }
}

describe('pedir_llave: la llave va directo al .env y nunca al chat', () => {
  it('escribe con 600, devuelve solo el nombre y el valor no queda en el journal ni en la base', async () => {
    const store = tmp('llave-store-'), proyecto = tmp('llave-proy-')
    process.env.CLAUDECLAW_STORE_DIR = store
    process.env.ARBRAIN_CABINA_SCOPE = JSON.stringify(scope)
    vi.resetModules()
    const { ejecutarCabina } = await import('./tools.js')
    const input = { nombre: 'STRIPE_SECRET_KEY', etiqueta: 'Llave secreta de Stripe', para: 'Cobrar desde tu app de reservas', archivo: 'mi-app/.env.local' }
    const herramienta = ejecutarCabina('pedir_llave', input)

    // El daemon (otro proceso en la vida real) ve el pedido abierto sin valor y recibe el de la tarjeta.
    const db = new Database(join(store, 'claudeclaw.db'))
    const pedidos = new LlavesPedidas(db)
    await esperar(() => !!pedidos.abierto(scope.conversationId, 'STRIPE_SECRET_KEY'))
    const avisos: string[] = []
    const r = atenderLlaveSegura('POST', '/llave-segura/guardar', { conversacion: scope.conversationId, nombre: 'STRIPE_SECRET_KEY', valor: VALOR }, { store: () => pedidos, proyecto, esApp: true, avisar: (_s, t) => avisos.push(t) })
    expect(r?.status).toBe(200)
    expect(JSON.stringify(r?.cuerpo)).not.toContain(VALOR)

    const res = await herramienta
    expect(res.error).toBeFalsy()
    expect(res.text).toMatch(/^Guardada en STRIPE_SECRET_KEY/)
    expect(res.text).not.toContain(VALOR)
    expect(avisos).toEqual([]) // la herramienta seguía esperando: no hace falta despertar a nadie

    const env = join(proyecto, 'mi-app', '.env.local')
    expect(readFileSync(env, 'utf8')).toBe(`STRIPE_SECRET_KEY=${VALOR}\n`)
    if (process.platform !== 'win32') expect(statSync(env).mode & 0o777).toBe(0o600)

    // Lo que el turno guardaría en su journal: la llamada (input) y su resultado. Ni uno ni otro lleva el valor.
    const { ChatJournal } = await import('../chat-runtime/journal.js')
    const journal = new ChatJournal(db)
    const turno = { ...scope, turnId: 'turno-llave' }
    journal.accept(turno, { message: 'conecta Stripe' }); journal.claim(turno, 'w1'); journal.transition(turno, 'running')
    journal.append(turno, 'w1:1', { type: 'tool_use', name: 'mcp__cabina__pedir_llave', input })
    journal.append(turno, 'w1:2', { type: 'tool_result', content: res.text })
    journal.complete(turno, { done: true }, { text: 'Listo, ya quedó.' })
    expect(JSON.stringify(journal.events(turno))).toContain('STRIPE_SECRET_KEY')
    expect(JSON.stringify(journal.events(turno))).not.toContain(VALOR)
    db.pragma('wal_checkpoint(TRUNCATE)')
    db.close()
    // Ningún archivo de la base del daemon (pedidos, journal, despertadores) contiene el valor.
    expect(todoElTexto(store)).not.toContain(VALOR)
    expect(todoElTexto(store)).toContain('STRIPE_SECRET_KEY')
  })

  it('reemplaza la línea si ya existía, conserva lo demás y deja el archivo en 600', () => {
    const proyecto = tmp('llave-proy-')
    const env = join(proyecto, '.env')
    writeFileSync(env, 'OTRA=1\nSUPABASE_KEY=vieja\n# comentario\n', { mode: 0o644 })
    escribirEnEnv(rutaDentroDelProyecto(proyecto, '.env'), 'SUPABASE_KEY', 'nueva con espacio')
    expect(readFileSync(env, 'utf8')).toBe('OTRA=1\nSUPABASE_KEY="nueva con espacio"\n# comentario\n')
    if (process.platform !== 'win32') expect(statSync(env).mode & 0o777).toBe(0o600)
    expect(lineaEnv('A', 'x"y$z')).toBe('A="x\\"y\\$z"')
  })

  it('rechaza rutas fuera del proyecto: absolutas, con .., ~, otro nombre o por un enlace simbólico', () => {
    for (const malo of ['/etc/.env', '../.env', 'a/../../.env', '~/.env', 'C:/x/.env', 'config.json', 'mi-app/.envrc', '.env/../x']) {
      expect(() => archivoRelativo(malo), malo).toThrow()
    }
    expect(archivoRelativo(undefined)).toBe('.env')
    expect(archivoRelativo('./mi-app//.env.local')).toBe('mi-app/.env.local')

    const proyecto = tmp('llave-proy-'), afuera = tmp('llave-afuera-')
    symlinkSync(afuera, join(proyecto, 'escape'))
    expect(() => rutaDentroDelProyecto(proyecto, 'escape/.env')).toThrow(/fuera del proyecto/)
    writeFileSync(join(afuera, '.env'), '')
    symlinkSync(join(afuera, '.env'), join(proyecto, '.env'))
    expect(() => rutaDentroDelProyecto(proyecto, '.env')).toThrow(/enlace/)
  })

  it('rechaza nombres inválidos y pedidos incompletos (la herramienta responde con error, sin pedido)', async () => {
    for (const n of ['stripe_key', '1KEY', 'MI-LLAVE', 'A', 'K'.repeat(65), 'KEY;rm']) expect(() => parsePedido({ nombre: n, etiqueta: 'x', para: 'y' }), n).toThrow(/MAYUSCULAS/)
    expect(() => parsePedido({ nombre: 'OK_KEY', etiqueta: 'x' })).toThrow(/para/)
    const store = tmp('llave-store-')
    process.env.CLAUDECLAW_STORE_DIR = store
    process.env.ARBRAIN_CABINA_SCOPE = JSON.stringify(scope)
    vi.resetModules()
    const { ejecutarCabina } = await import('./tools.js')
    const r = await ejecutarCabina('pedir_llave', { nombre: 'OK_KEY', etiqueta: 'x', para: 'y', archivo: '../../.env' })
    expect(r.error).toBe(true)
    expect(r.text).toMatch(/salir del proyecto/)
    expect(existsSync(join(store, 'claudeclaw.db'))).toBe(false)
  })

  it('solo la app guarda; sin pedido abierto no se escribe nada; el valor debe ser de una línea', () => {
    const proyecto = tmp('llave-proy-')
    const db = new Database(':memory:')
    const pedidos = new LlavesPedidas(db)
    pedidos.pedir(scope, { nombre: 'OPENAI_API_KEY', etiqueta: 'OpenAI', para: 'resúmenes', archivo: '.env' })
    const deps = { store: () => pedidos, proyecto, esApp: false }
    expect(atenderLlaveSegura('POST', '/llave-segura/guardar', { conversacion: scope.conversationId, nombre: 'OPENAI_API_KEY', valor: VALOR }, deps)?.status).toBe(403)
    expect(atenderLlaveSegura('POST', '/llave-segura/guardar', { conversacion: 'otra', nombre: 'OPENAI_API_KEY', valor: VALOR }, { ...deps, esApp: true })?.status).toBe(404)
    const dos = atenderLlaveSegura('POST', '/llave-segura/guardar', { conversacion: scope.conversationId, nombre: 'OPENAI_API_KEY', valor: `${VALOR}\nOTRA=1` }, { ...deps, esApp: true })
    expect(dos?.status).toBe(400)
    expect(JSON.stringify(dos?.cuerpo)).not.toContain(VALOR)
    expect(existsSync(join(proyecto, '.env'))).toBe(false)
    db.close()
  })

  it('si la herramienta dejó de esperar, guardar o cancelar avisa a la conversación (sin el valor)', async () => {
    const proyecto = tmp('llave-proy-')
    mkdirSync(join(proyecto, 'app'))
    const db = new Database(':memory:')
    const pedidos = new LlavesPedidas(db)
    const { esperarPedido, textoParaLevy } = await import('./llave-segura.js')
    const p = pedidos.pedir(scope, { nombre: 'SUPABASE_URL', etiqueta: 'URL de Supabase', para: 'conectar la base', archivo: 'app/.env' })
    const espera = await esperarPedido(pedidos, p.id, 30, 5)
    expect(espera.estado).toBe('sin_esperar')
    expect(textoParaLevy(espera, 'la persona')).toMatchObject({ error: true, text: expect.stringMatching(/Sigue esperando SUPABASE_URL/) })
    const avisos: string[] = []
    const r = atenderLlaveSegura('POST', '/llave-segura/guardar', { conversacion: scope.conversationId, nombre: 'SUPABASE_URL', valor: VALOR }, { store: () => pedidos, proyecto, esApp: true, avisar: (_s, t) => avisos.push(t) })
    expect(r?.status).toBe(200)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toMatch(/guardó la llave SUPABASE_URL/)
    expect(avisos[0]).not.toContain(VALOR)
    expect(pedidos.get(p.id)?.estado).toBe('guardada')
    db.close()
  })
})
