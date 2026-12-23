#!/usr/bin/env node
/**
 * Computer use del alumno de punta a punta con el DAEMON REAL (14 dic 2026, docs/builds/computer-use-alumno-2026-12-14).
 *
 * Las pruebas anteriores (mac-e2e-cliente.ts, windows-e2e.ts) usan un daemon de juguete que siempre dice «encendido»:
 * nunca probaron el camino que recorre el alumno. Este arnés sí:
 *
 *   1. arranca el daemon empaquetado (`npm run build:cliente -- <dir>`) con ARBRAIN_EDICION=cliente y los secretos por
 *      stdin, como la app de escritorio (CONTRATO-DAEMON.md);
 *   2. hace lo que hace la bienvenida: acepta Autónomo con el texto del daemon y enciende computer use con el secreto de
 *      confirmar; reinicia el daemon y comprueba que siga encendido (Autónomo lo conserva entre aperturas);
 *   3. toma la configuración MCP de manos que el propio daemon le da al chat (`dist/cabina/config.js › manosMcpConfig`)
 *      y la entrega al SDK de Claude del paquete: la sesión debe ver `mcp__manos__observar` (sin llamar al modelo);
 *   4. lanza ese mismo proceso MCP con el directorio de trabajo del chat (el cerebro), aprueba la tarjeta «Siempre» de
 *      la app como lo haría la persona y llama `apps` → `observar` (con captura) sobre la Calculadora (macOS) o el
 *      Bloc de notas (Windows). `observar` tiene que devolver el árbol de la ventana.
 *
 *   node computer-use-real.mjs --daemon <dir del paquete> [--manos-app <ArbrainManos.app>] [--salida <dir>]
 *        [--caso permiso-caducado]   (macOS: el permiso de Accesibilidad es de una versión anterior; ver el workflow)
 *
 * Sale 0 si todo pasa. Deja en --salida: resultado.json, observar.txt, la captura PNG y daemon.log. En macOS solo
 * cierra la ArbrainManos que ESTE arnés abrió (por ruta exacta), nunca la de otra instalación.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined }
const DAEMON = resolve(arg('--daemon') ?? '')
const SALIDA = resolve(arg('--salida') ?? mkdtempSync(join(tmpdir(), 'cu-real-')))
const MANOS_APP = arg('--manos-app') ? resolve(arg('--manos-app')) : undefined
const MAC = process.platform === 'darwin', WIN = process.platform === 'win32'
/** `permiso-caducado` (macOS): TCC tiene ArbrainManos «permitida» para una huella vieja; las manos deben decirlo claro. */
const CASO = arg('--caso') ?? 'normal'
if (!existsSync(join(DAEMON, 'dist', 'index.js'))) { console.error(`Uso: --daemon <carpeta de build:cliente> (no encontré ${join(DAEMON, 'dist', 'index.js')})`); process.exit(2) }
if (MAC && (!MANOS_APP || !existsSync(MANOS_APP))) { console.error('En macOS: --manos-app <ruta a ArbrainManos.app de la copia> (scripts/empaquetar-manos-mac.mjs)'); process.exit(2) }
mkdirSync(SALIDA, { recursive: true })

const DATA = mkdtempSync(join(tmpdir(), 'cu-datos-'))
const HOME_CEREBRO = join(DATA, 'workspace')
const PUERTO = String(42000 + Math.floor(Math.random() * 2000))
const S = { OPENCLAW_GATEWAY_TOKEN: randomBytes(24).toString('hex'), ARBRAIN_TOKEN_CONFIRMAR: randomBytes(24).toString('hex'), ARBRAIN_PASE_AGENTE: randomBytes(24).toString('hex') }
const ENV = { ...process.env, ARBRAIN_EDICION: 'cliente', ARBRAIN_DATA_DIR: DATA, ARBRAIN_HOME: HOME_CEREBRO, MC_SERVER_PORT: PUERTO, MISSION_CONTROL_ORIGIN: `http://127.0.0.1:${Number(PUERTO) + 1}`, ARBRAIN_SECRETOS: 'stdin', ...(MANOS_APP ? { MANOS_CASA_APP: MANOS_APP } : {}) }
for (const k of ['CLAUDECODE', 'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'ARBRAIN_CONFIG_DIR', 'CLAUDECLAW_STORE_DIR', 'MANOS_CASA_SOCKET']) delete ENV[k]

const pasos = []
const registro = []
const paso = async (nombre, f) => {
  try { const d = await f(); pasos.push({ paso: nombre, ok: true, detalle: d }); console.log(`OK    ${nombre} · ${String(d).slice(0, 400)}`) }
  catch (e) { pasos.push({ paso: nombre, ok: false, detalle: e.message }); console.log(`FALLA ${nombre} · ${e.message.slice(0, 1200)}`) }
}
const afirmar = (c, m) => { if (!c) throw new Error(m) }

// ---------- ArbrainManos de esta prueba (macOS): solo la de la ruta exacta ----------
const exeManos = MANOS_APP ? join(MANOS_APP, 'Contents', 'MacOS', 'ArbrainManos') : null
function cerrarManos() {
  if (!MAC || !exeManos) return
  for (const l of spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(l)
    if (m && (m[2] === exeManos || m[2] === '/private' + exeManos)) { try { process.kill(Number(m[1])) } catch { /* ya salió */ } }
  }
}

// ---------- Daemon ----------
let daemon = null
async function arrancarDaemon() {
  daemon = spawn(process.execPath, [join(DAEMON, 'dist', 'index.js')], { cwd: DAEMON, env: ENV, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  daemon.stdin.write(JSON.stringify(S) + '\n')
  daemon.stdout.on('data', b => registro.push(String(b))); daemon.stderr.on('data', b => registro.push(String(b)))
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PUERTO}/vivo`)).ok) return } catch { /* aún no */ }
    if (daemon.exitCode !== null) break
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error(`el daemon no respondió /vivo (salida ${daemon.exitCode}): ${registro.join('').slice(-1500)}`)
}
async function pararDaemon() {
  if (!daemon || daemon.exitCode !== null) return
  const salio = new Promise(r => daemon.once('exit', r))
  daemon.kill(); await Promise.race([salio, new Promise(r => setTimeout(r, 8000))])
}
/** Lo que hace la web de la app (`lib/daemon-local.ts › alDaemon`): Bearer del daemon y, para decidir, el secreto de confirmar. */
const app = (ruta, init = {}) => fetch(`http://127.0.0.1:${PUERTO}${ruta}`, { ...init, headers: { Authorization: `Bearer ${S.OPENCLAW_GATEWAY_TOKEN}`, 'Content-Type': 'application/json', ...(init.confirmar ? { 'X-Arbrain-Confirmar': S.ARBRAIN_TOKEN_CONFIRMAR } : {}) } })
const json = async (r) => { const t = await r.text(); try { return JSON.parse(t) } catch { return { status: r.status, texto: t } } }

const resultado = { plataforma: `${process.platform}-${process.arch}`, node: process.version, pasos }
let mcp = null
try {
  cerrarManos()
  await paso('daemon empaquetado arranca en edición cliente', async () => { await arrancarDaemon(); return `puerto ${PUERTO}, datos ${DATA}` })
  if (!pasos.at(-1).ok) throw new Error('sin daemon')

  await paso('bienvenida: Autónomo aceptado y computer use encendido', async () => {
    const p = await json(await app('/permisos'))
    afirmar(p.texto?.version && p.texto?.sha256, `el daemon no dio el texto de Autónomo: ${JSON.stringify(p).slice(0, 300)}`)
    const a = await app('/permisos', { method: 'POST', confirmar: true, body: JSON.stringify({ modo: 'autonomo', acepto: { version: p.texto.version, sha256: p.texto.sha256 }, via: 'bienvenida' }) })
    afirmar(a.ok, `POST /permisos ${a.status}: ${JSON.stringify(await json(a)).slice(0, 300)}`)
    const c = await app('/manos/interruptor', { method: 'POST', confirmar: true, body: JSON.stringify({ encendido: true }) })
    afirmar(c.ok, `POST /manos/interruptor ${c.status}: ${JSON.stringify(await json(c)).slice(0, 300)}`)
    const e = await json(await app('/manos/interruptor'))
    afirmar(e.encendido === true, JSON.stringify(e))
    return JSON.stringify(e)
  })

  await paso('reabrir Arbrain: computer use sigue encendido (Autónomo)', async () => {
    await pararDaemon(); await arrancarDaemon()
    const e = await json(await app('/manos/interruptor'))
    afirmar(e.encendido === true, `tras reabrir: ${JSON.stringify(e)}`)
    return JSON.stringify(e)
  })

  // La configuración que el daemon le da al chat. Se importa del paquete con el entorno que tiene el daemon.
  const entornoDaemon = { ARBRAIN_CONFIG_DIR: join(DATA, 'config'), MANOS_BITACORA_DIR: join(DATA, 'config', 'manos', 'bitacora'), MANOS_ENCARGOS_DIR: join(DATA, 'config', 'manos', 'encargos'), MC_SERVER_PORT: PUERTO, ARBRAIN_EDICION: 'cliente', ...(MANOS_APP ? { MANOS_CASA_APP: MANOS_APP } : {}) }
  Object.assign(process.env, entornoDaemon)
  let cfg = null
  await paso('el daemon arma el MCP de manos para el chat (manosMcpConfig)', async () => {
    const { manosMcpConfig } = await import(pathToFileURL(join(DAEMON, 'dist', 'cabina', 'config.js')).href)
    cfg = manosMcpConfig('conv-e2e')
    afirmar(cfg && cfg.command && cfg.args?.length, `manosMcpConfig devolvió ${JSON.stringify(cfg)}`)
    afirmar(cfg.args.every(a => a.startsWith('--') || existsSync(a)), `el MCP apunta a algo que no existe: ${JSON.stringify(cfg.args)}`)
    return `${cfg.command} ${cfg.args.join(' ')}`
  })
  // Lo que el CLI le hereda al MCP: el entorno del daemon (pase incluido; cofre.ts) más el `env` de la config.
  const entornoMcp = { ...ENV, ...entornoDaemon, ARBRAIN_PASE_AGENTE: S.ARBRAIN_PASE_AGENTE, ...(cfg?.env ?? {}) }
  delete entornoMcp.ARBRAIN_SECRETOS

  await paso('el chat (SDK de Claude del paquete) ve mcp__manos__observar', async () => {
    afirmar(cfg, 'sin config')
    const { query } = await import(pathToFileURL(join(DAEMON, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'sdk.mjs')).href)
    const ac = new AbortController()
    mkdirSync(HOME_CEREBRO, { recursive: true })
    const q = query({ prompt: 'hola', options: { cwd: HOME_CEREBRO, env: { ...entornoMcp, ANTHROPIC_API_KEY: 'sk-ant-sin-llamada', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' }, abortController: ac, settingSources: [], mcpServers: { manos: cfg } } })
    let init = null
    const t = setTimeout(() => ac.abort(), 90_000)
    try { for await (const m of q) { if (m.type === 'system' && m.subtype === 'init') { init = m; break } } } finally { clearTimeout(t); ac.abort() }
    afirmar(init, 'la sesión no llegó a init')
    const estado = init.mcp_servers?.find(s => s.name === 'manos')
    const herramientas = (init.tools ?? []).filter(n => n.startsWith('mcp__manos__'))
    resultado.init = { mcp_servers: init.mcp_servers, herramientas_manos: herramientas, claude_code_version: init.claude_code_version }
    afirmar(estado?.status === 'connected', `manos: ${JSON.stringify(estado)}`)
    afirmar(herramientas.includes('mcp__manos__observar'), `herramientas de manos: ${herramientas.join(',') || '(ninguna)'}`)
    return `CLI ${init.claude_code_version}: ${herramientas.join(', ')}`
  })

  // ---------- El mismo proceso MCP, hablado directo (cwd = el cerebro, como lo lanza el CLI) ----------
  mcp = spawn(cfg.command, cfg.args, { cwd: HOME_CEREBRO, env: entornoMcp, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const errMcp = []; mcp.stderr.on('data', b => errMcp.push(String(b)))
  let buf = ''; const espera = new Map(); let id = 0
  mcp.stdout.on('data', b => { buf += b; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const j = JSON.parse(l); espera.get(j.id)?.(j) } catch { /* no es JSON-RPC */ } } })
  const rpc = (method, params, plazo = 180_000) => new Promise((ok, mal) => { const n = ++id; const t = setTimeout(() => mal(new Error(`${method}: sin respuesta en ${plazo / 1000} s. stderr: ${errMcp.join('').slice(-800)}`)), plazo); espera.set(n, j => { clearTimeout(t); ok(j) }); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n') })
  const texto = r => (r.result?.content ?? []).map(c => c.type === 'text' ? c.text : `[${c.type}]`).join(' | ') || JSON.stringify(r).slice(0, 400)
  /** Herramienta; si pide el permiso por app, la persona toca «Siempre» en su tarjeta (ruta de la app) y se repite. */
  const llamar = async (name, args) => {
    const pendiente = rpc('tools/call', { name, arguments: args })
    let listo = false; pendiente.then(() => { listo = true }, () => { listo = true })
    // 23 dic 2026: la primera vez en Windows el ayudante de las manos se compila antes de pedir el permiso (12 s en un equipo
    // lento de GitHub); con una ventana fija de 10 s nadie tocaba «Siempre» y la prueba fallaba sin que fallara el producto.
    while (!listo) {
      await new Promise(r => setTimeout(r, 250))
      const l = await json(await app('/manos/apps'))
      for (const pe of l.pendientes ?? []) await app('/manos/apps/resolver', { method: 'POST', confirmar: true, body: JSON.stringify({ id: pe.id, decision: 'siempre' }) })
      if (l.pendientes?.length) break
    }
    let r = await pendiente
    if (/PERMISO_PENDIENTE/.test(texto(r))) r = await rpc('tools/call', { name, arguments: args })
    return r
  }

  await paso('el MCP de manos arranca y lista las herramientas del alumno', async () => {
    const i = await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'computer-use-real', version: '1' } }, 60_000)
    afirmar(i.result, `initialize: ${JSON.stringify(i).slice(0, 300)} ${errMcp.join('').slice(-800)}`)
    const l = await rpc('tools/list', {}, 60_000)
    const nombres = (l.result?.tools ?? []).map(t => t.name)
    afirmar(nombres.includes('observar'), `tools/list: ${nombres.join(',') || JSON.stringify(l).slice(0, 300)}`)
    return nombres.join(',')
  })

  const objetivo = MAC ? { abrir: 'com.apple.calculator', app: 'Calculadora' } : { abrir: 'notepad', app: 'notepad' }
  let pid = 0
  await paso(`apps abre ${objetivo.app} (permiso de la app: «Siempre»)`, async () => {
    const r = await llamar('apps', { abrir: objetivo.abrir })
    afirmar(!r.result?.isError, texto(r))
    pid = JSON.parse(texto(r)).pid
    return texto(r).slice(0, 300)
  })
  await new Promise(r => setTimeout(r, 1500))

  if (CASO === 'permiso-caducado') await paso('permiso caducado: observar lo dice claro (no «sin ventanas») y pide el permiso otra vez', async () => {
    const r = await llamar('observar', { ...(pid ? { pid } : { app: objetivo.app }) })
    const t = texto(r)
    writeFileSync(join(SALIDA, 'observar.txt'), t)
    afirmar(r.result?.isError, `con el permiso caducado observar no debía funcionar: ${t.slice(0, 300)}`)
    afirmar(!/no tiene ventanas/i.test(t), `el error engaña (parece que la app no tiene ventanas): ${t}`)
    afirmar(/SIN_PERMISO/.test(t) && /Accesibilidad/.test(t) && /ArbrainManos/.test(t), `el error no dice qué permiso falta: ${t}`)
    return t.slice(0, 500)
  })
  else await paso('observar devuelve la pantalla (árbol + captura)', async () => {
    const r = await llamar('observar', { ...(pid ? { pid } : { app: objetivo.app }), captura: true })
    const t = texto(r)
    writeFileSync(join(SALIDA, 'observar.txt'), t)
    afirmar(!r.result?.isError, t)
    const png = /([A-Za-z]:\\[^\s"|]+\.png|\/[^\s"|]+\.png)/.exec(t)?.[1]
    if (png && existsSync(png)) copyFileSync(png, join(SALIDA, `observar-${MAC ? 'mac' : WIN ? 'windows' : 'linux'}.png`))
    const lineas = t.split('\n').filter(l => /\be\d+\b/.test(l)).length
    afirmar(lineas >= 3, `el árbol trae ${lineas} elementos: ${t.slice(0, 600)}`)
    return `${lineas} elementos${png ? ` · captura ${png}` : ''}\n${t.split('\n').slice(0, 14).join('\n')}`
  })

  await paso('cerrar la app de prueba', async () => {
    // Solo en la CI: en la máquina de alguien la app pudo estar abierta de antes.
    if (pid && process.env.CI) try { process.kill(pid) } catch { /* ya cerró */ }
    return pid ? `pid ${pid}` : 'sin pid'
  })
} catch (e) {
  console.log('corte:', e.message)
} finally {
  try { mcp?.kill() } catch { /* */ }
  await pararDaemon()
  cerrarManos()
  writeFileSync(join(SALIDA, 'daemon.log'), registro.join(''))
  resultado.ok = pasos.length > 0 && pasos.every(p => p.ok)
  writeFileSync(join(SALIDA, 'resultado.json'), JSON.stringify(resultado, null, 1))
  console.log(`\n${resultado.ok ? 'VERDE' : 'ROJO'} · ${pasos.filter(p => p.ok).length}/${pasos.length} pasos · ${SALIDA}`)
  process.exit(resultado.ok ? 0 : 1)
}
