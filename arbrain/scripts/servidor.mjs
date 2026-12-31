#!/usr/bin/env node
/**
 * Arbrain en modo servidor (21 oct 2026): tu Arbrain corre desde el código, en tu máquina, sin la app de escritorio,
 * sin Rust ni Tauri. Mac, Linux y Windows con Node 22. Informe: docs/builds/modo-servidor-2026-10-21/REPORTE.md.
 *
 *   npm run servidor                         instala si falta, compila si cambió, arranca y abre el navegador
 *   npm run servidor -- abrir                abre tu Arbrain: la app de escritorio si está instalada (o la enfoca si ya
 *                                            está abierta); si no, el navegador ya con sesión (si no corre, lo arranca)
 *   npm run servidor -- estado               ¿corre?, direcciones, arranque automático
 *   npm run servidor -- detener              apaga el servidor que esté corriendo
 *   npm run servidor -- contrasena [--nueva] muestra (o cambia) la contraseña para entrar desde otro navegador
 *   npm run servidor -- arranque-automatico activar|desactivar|estado
 *   npm run servidor -- telefono encender|apagar|estado|codigo   tu cerebro en el teléfono por tu Tailscale (scripts/servidor/telefono.mjs)
 *   npm run servidor -- conectar encender|apagar|estado          tu Levy en el teléfono SIN Tailscale, por el relay de Arbrain (scripts/servidor/conectar.mjs)
 *   npm run servidor -- empaquetar --salida <carpeta>   (CI) arma el programa ya compilado de esta plataforma
 *
 * Programa ya compilado (v0.2.7): si la versión publicada trae el programa de esta plataforma, se baja, se verifica con
 * la etiqueta firmada y se usa en vez de instalar dependencias y compilar (scripts/servidor/programa.mjs). Si no se puede,
 * se compila como antes.
 *
 * Opciones: --datos <carpeta> · --puerto <n> · --cerebro <carpeta> · --sin-navegador (no abre nada) · --navegador (abre
 *           el navegador aunque haya app de escritorio) · --compilar (fuerza compilar)
 *           · --repo-original (permite correrlo en el repo de Daniel, que no trae el marcador `arbrain/EDICION`).
 *
 * Qué hace este proceso (el «supervisor»): el papel que en la app hace Tauri (`src-tauri/src/daemon.rs`, `lib.rs ›
 * ensure_local_server_cliente`). Elige puertos en 127.0.0.1, genera los secretos por arranque (solo en memoria),
 * lanza el daemon y la web en edición cliente con los secretos y las llaves por stdin (CONTRATO-DAEMON v2 §2.1), los
 * vigila y los relanza sin rendirse (espera creciente, servidor/reintentos.mjs), y al salir los apaga. El acceso por navegador usa la misma cookie que la app; la
 * contraseña vive en `<datos>/daemon/config/acceso.json` (0600, carpeta negada a los agentes). Todo escucha solo en
 * 127.0.0.1. La instalación de Daniel no pasa por aquí.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as auto from './servidor/arranque-auto.mjs'
import {
  contrasenaNueva, dirDatosPorDefecto, entornoLimpio, errorDeLlave, estadoLlaves, LLAVES, limpiarLlave, lineaSecretos,
  PUERTO_WEB_POR_DEFECTO, puertoValido, RESERVADOS, rutasDe, secreto, carpetasGitWindows, reutilizarCompilado, huellaSinGit,
  llavesVapidDe,
} from './servidor/rutas.mjs'
import { PRELUDIO_WEB } from './servidor/preludio-web.mjs'
import { empaquetarManosMac } from './empaquetar-manos-mac.mjs'
import { appManos, armarPaquete, manosListas, programaYaCompilado } from './servidor/programa.mjs'
import { apartarMarcadoresVacios } from './servidor/marcadores-sandbox.mjs'
import { asegurarDependencias } from './servidor/dependencias.mjs'
import * as telefono from './servidor/telefono.mjs'
import * as conectar from './servidor/conectar.mjs'
import { avisoCaida, trasCaida } from './servidor/reintentos.mjs'
import { abrirOEnfocarApp, elegirApertura, leerConfigEscritorio } from './servidor/ventanas.mjs'
// Modo espejo (beta, apagado por defecto): el rol del daemon sale de lider.json; la lógica vive en espejo/.
import { arrancarCiclo as arrancarEspejo, entornoDaemon as entornoEspejo } from './espejo/supervisor.mjs'

const ARBRAIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const SERVER = join(ARBRAIN, 'server')
const REPO = resolve(ARBRAIN, '..')
const WIN = process.platform === 'win32'
const HOST = '127.0.0.1'

// ── Argumentos ────────────────────────────────────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2)
const opcion = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined }
const bandera = (n) => argv.includes(n)
const CON_VALOR = new Set(['--datos', '--puerto', '--cerebro', '--salida', '--relay', '--invitacion', '--unir'])
const posicionales = argv.filter((a, i) => !a.startsWith('--') && !CON_VALOR.has(argv[i - 1]))
const orden = posicionales[0] ?? 'iniciar'

const DATOS = resolve(opcion('--datos') ?? dirDatosPorDefecto(process.platform, process.env, homedir()))
const R = rutasDe(DATOS, tmpdir())

// ── Utilidades ────────────────────────────────────────────────────────────────────────────────────────────────────

const ahora = () => new Date().toISOString()
function registrar(msg) {
  const linea = `[arbrain ${new Date().toLocaleTimeString()}] ${msg}`
  console.log(linea)
  try { mkdirSync(R.logs, { recursive: true }); appendFileSync(join(R.logs, 'servidor.log'), `${ahora()} ${msg}\n`) } catch { /* sin log en disco */ }
}
function fallar(msg, codigo = 1) {
  console.error(`\n[arbrain] ${msg}\n`)
  try { appendFileSync(join(R.logs, 'servidor.log'), `${ahora()} ERROR ${msg}\n`) } catch { /* */ }
  process.exit(codigo)
}
function privada(dir) {
  mkdirSync(dir, { recursive: true })
  if (!WIN) try { chmodSync(dir, 0o700) } catch { /* */ }
}
function escribirPrivado(ruta, texto) {
  privada(dirname(ruta))
  const tmp = `${ruta}.${process.pid}.tmp`
  writeFileSync(tmp, texto, { mode: 0o600 })
  renameSync(tmp, ruta)
  if (!WIN) try { chmodSync(ruta, 0o600) } catch { /* */ }
}
const leerJson = (ruta) => { try { return JSON.parse(readFileSync(ruta, 'utf8')) } catch { return null } }
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const iguales = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }

/** npm sin shell (Windows: npm.cmd con shell destroza argumentos): el npm-cli.js junto a este Node. */
function npm() {
  const candidatos = [
    process.env.npm_execpath,
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter((p) => p && /npm-cli\.js$/.test(p) && existsSync(p))
  if (candidatos[0]) return { cmd: process.execPath, pre: [candidatos[0]], shell: false }
  return { cmd: WIN ? 'npm.cmd' : 'npm', pre: [], shell: WIN }
}
function correr(cmd, args, cwd, env = process.env, shell = false) {
  const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell })
  if (r.error) fallar(`No pude ejecutar ${cmd}: ${r.error.message}`)
  return r.status ?? 1
}
function correrNpm(args, cwd, env) {
  const n = npm()
  return correr(n.cmd, [...n.pre, ...args], cwd, env, n.shell)
}

function puertoLibreEn(host, port) {
  return new Promise((ok) => {
    const s = net.createServer()
    s.once('error', (e) => ok(host === '::1' && e.code !== 'EADDRINUSE' && e.code !== 'EACCES'))
    s.once('listening', () => s.close(() => ok(true)))
    s.listen({ host, port, exclusive: true })
  })
}
/** Libre en 127.0.0.1 y en [::1] (lo que resuelva `localhost` no debe caer en otro proceso; red team OAuth M1). */
const puertoLibre = async (p) => puertoValido(p) && (await puertoLibreEn(HOST, p)) && (await puertoLibreEn('::1', p))
async function puertoAlAzar(evitar) {
  for (let i = 0; i < 30; i++) {
    const p = await new Promise((ok) => { const s = net.createServer(); s.listen(0, HOST, () => { const { port } = s.address(); s.close(() => ok(port)) }) })
    if (!evitar.includes(p) && (await puertoLibre(p))) return p
  }
  fallar('No encontré un puerto libre en 127.0.0.1.')
}
/** Puerto recordado en `<config>/<archivo>` si sigue libre; si no, el preferido o el siguiente libre. */
async function elegirPuerto(archivo, preferido, evitar = []) {
  const ruta = join(R.config, archivo)
  const recordado = Number.parseInt((() => { try { return readFileSync(ruta, 'utf8') } catch { return '' } })().trim(), 10)
  const candidatos = [preferido, Number.isInteger(recordado) ? recordado : null].filter((p) => p != null)
  for (const p of candidatos) if (!evitar.includes(p) && (await puertoLibre(p))) { writeFileSync(ruta, String(p)); return p }
  if (preferido != null && opcion('--puerto')) fallar(`El puerto ${preferido} está ocupado o no se permite (${RESERVADOS.join(', ')} están reservados).`)
  const base = archivo === 'puerto-web' ? PUERTO_WEB_POR_DEFECTO : null
  if (base) for (let p = base; p < base + 90; p++) if (!evitar.includes(p) && (await puertoLibre(p))) { writeFileSync(ruta, String(p)); return p }
  const p = await puertoAlAzar(evitar)
  writeFileSync(ruta, String(p))
  return p
}

function pedir(port, ruta, { metodo = 'GET', token, cuerpo, plazo = 4000 } = {}) {
  return new Promise((ok) => {
    const datos = cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
    const req = http.request({ host: HOST, port, path: ruta, method: metodo, timeout: plazo, headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(datos ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } : {}),
    } }, (res) => {
      let b = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { b += c })
      res.on('end', () => { let j = null; try { j = JSON.parse(b) } catch { /* */ } ok({ status: res.statusCode ?? 0, json: j }) })
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => ok({ status: 0, json: null }))
    if (datos) req.write(datos)
    req.end()
  })
}

function abrirNavegador(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : WIN ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]]
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref() } catch { /* sin navegador: queda la dirección impresa */ }
}

/** «Encender» del teléfono (telefono.mjs › ayudar): la app de Tailscale, o instalarla en Windows (pide el permiso de Windows). */
function abrirTailscale() {
  const [cmd, args] = process.platform === 'darwin' ? ['open', ['-a', 'Tailscale']] : [join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale-ipn.exe'), []]
  try { spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref() } catch { /* queda el texto de qué hacer */ }
}
function instalarTailscaleWindows() {
  try { spawn('winget', ['install', '--id', 'Tailscale.Tailscale', '-e', '--silent', '--accept-package-agreements', '--accept-source-agreements'], { stdio: 'ignore', detached: true, windowsHide: true }).unref() } catch { /* queda el texto */ }
}

/**
 * Una sola ventana (29 oct 2026): con la app de escritorio instalada para esta copia y esta carpeta de datos, se abre
 * (o se enfoca) la app; el navegador queda de respaldo. `--navegador` lo fuerza; `--sin-navegador` no abre nada.
 */
function apertura() {
  return elegirApertura({
    cfg: leerConfigEscritorio(homedir()), repo: REPO, datos: DATOS, home: homedir(), plataforma: process.platform,
    datosPorDefecto: resolve(dirDatosPorDefecto(process.platform, process.env, homedir())),
    sinNavegador: bandera('--sin-navegador'), navegador: bandera('--navegador'),
  })
}
function abrirApp(app) {
  const r = abrirOEnfocarApp(app, { avisar: registrar })
  console.log(r === 'abierta' ? '[arbrain] Abrí tu Arbrain en su app.' : '[arbrain] Tu Arbrain ya estaba abierto en su app: lo traje al frente.')
}

// ── Acceso (contraseña) y llaves ──────────────────────────────────────────────────────────────────────────────────

function contrasena({ nueva = false } = {}) {
  const actual = leerJson(R.acceso)
  if (!nueva && typeof actual?.contrasena === 'string' && actual.contrasena.length >= 32) return actual.contrasena
  const c = contrasenaNueva()
  escribirPrivado(R.acceso, JSON.stringify({ contrasena: c, creada: ahora() }, null, 1) + '\n')
  return c
}
/** Generación de las sesiones del navegador (M2): vive en acceso.json junto a la contraseña. */
function generacionSesiones() {
  const g = Number(leerJson(R.acceso)?.generacion)
  return Number.isSafeInteger(g) && g >= 0 ? g : 0
}
function cerrarSesiones() {
  const actual = leerJson(R.acceso)
  if (typeof actual?.contrasena !== 'string' || actual.contrasena.length < 32) return null
  const generacion = generacionSesiones() + 1
  escribirPrivado(R.acceso, JSON.stringify({ ...actual, generacion, sesionesCerradas: ahora() }, null, 1) + '\n')
  return generacion
}
/** Llaves VAPID de esta instalación (avisos al teléfono, v0.2.18): las de `avisos.json` o, la primera vez, unas nuevas. */
function llavesAvisos() {
  const l = llavesVapidDe(R.avisos, { leer: leerJson, escribir: escribirPrivado, ahora })
  if (l.regeneradas) registrar('Las llaves de los avisos al teléfono no se podían leer: generé unas nuevas (vuelve a activar los avisos en tu teléfono).')
  return l
}
const llavesGuardadas = () => { const j = leerJson(R.llaves); const o = {}; for (const k of LLAVES) if (typeof j?.[k] === 'string' && j[k]) o[k] = j[k]; return o }
const guardarLlaves = (o) => escribirPrivado(R.llaves, JSON.stringify(o, null, 1) + '\n')

// ── Compilar ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Git al alcance del supervisor y de todo lo que lance (programa.mjs, el daemon). En Windows, la app de escritorio, el
 * arranque automático y PowerShell no heredan el PATH de Git Bash: si `git` no responde, se busca en sus carpetas de
 * siempre y se antepone al PATH de este proceso. Devuelve si hay git.
 */
function asegurarGit() {
  const responde = () => spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true }).status === 0
  if (responde()) return true
  if (!WIN) return false
  const clave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const dir = carpetasGitWindows(process.env).find((d) => existsSync(join(d, 'git.exe')))
  if (!dir) return false
  process.env[clave] = [dir, process.env[clave] ?? ''].filter(Boolean).join(delimiter)
  registrar(`Git no estaba en el PATH de este arranque; uso ${dir}.`)
  return responde()
}

/** Huella del código: último commit de esas rutas + cambios sin confirmar en ellas. Sin git, `sin-git-<versión>`. */
function huella(rutas) {
  const git = (args) => spawnSync('git', args, { cwd: REPO, encoding: 'utf8', windowsHide: true })
  // El último commit que tocó ESAS rutas (no HEAD): un commit de otra parte del repo no obliga a recompilar.
  const head = git(['log', '-1', '--format=%H', '--', ...rutas])
  if (head.status !== 0 || !head.stdout.trim()) return huellaSinGit(versionRepo() || versionArbrain())
  const st = git(['status', '--porcelain', '--', ...rutas])
  return createHash('sha256').update(head.stdout.trim()).update(st.stdout ?? '').digest('hex').slice(0, 16)
}

/** `npm ci` con lockfile; sin él (una copia que no lo trajo; visto en CI el 21 oct), `npm install` en vez de fallar. */
function instalarEn(dir) {
  const orden = existsSync(join(dir, 'package-lock.json')) ? 'ci' : 'install'
  if (orden === 'install') registrar(`Aviso: ${dir} no trae package-lock.json; uso npm install.`)
  return { orden, codigo: correrNpm([orden, '--include=dev', '--no-audit', '--no-fund', '--loglevel=error'], dir) }
}

function instalarDependencias() {
  // `--include=dev` siempre: compilar necesita TypeScript y las herramientas de Next aunque la terminal tenga
  // NODE_ENV=production (con ella, `npm ci` omite las dependencias de desarrollo).
  // Además de instalar si falta algo, reinstala si el package-lock.json cambió desde la última instalación (una versión
  // nueva con dependencias nuevas): si no, `next build` falla por «Module not found» (servidor/dependencias.mjs).
  const web = asegurarDependencias(ARBRAIN, { imprescindibles: ['next', 'typescript'], cual: 'de la web', instalar: instalarEn, registrar })
  if (web.codigo !== 0) fallar(`Falló \`npm ${web.orden}\` en arbrain/. Revisa tu conexión y vuelve a correr \`npm run servidor\`.`)
  const daemon = asegurarDependencias(SERVER, { imprescindibles: ['typescript'], cual: 'del daemon', instalar: instalarEn, registrar })
  if (daemon.codigo !== 0) fallar(`Falló \`npm ${daemon.orden}\` en arbrain/server.`)
}

const STANDALONE = join(ARBRAIN, '.next', 'standalone')
const RUTAS_WEB = ['arbrain/src', 'arbrain/public', 'arbrain/next.config.ts', 'arbrain/package-lock.json', 'arbrain/tsconfig.json']

async function compilarWeb(forzar) {
  const h = huella(RUTAS_WEB)
  const marca = join(R.programa, 'web.json')
  const hay = existsSync(join(STANDALONE, 'server.js'))
  if (reutilizarCompilado({ hay, forzar, huella: h, marca: leerJson(marca) })) return
  registrar('Compilando la web (edición cliente, modo servidor). Tarda unos minutos la primera vez…')
  // Techo del heap (14 dic 2026): con el heap por defecto (~2 GB) el typecheck de `next build` se quedó sin memoria en
  // los runners de macOS de la v0.2.32 («Failed to type check»). Es un tope, no una reserva.
  const env = { ...entornoLimpio(process.env), ARBRAIN_EDICION: 'cliente', ARBRAIN_MODO_SERVIDOR: '1', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NODE_OPTIONS: '--max-old-space-size=6144' }
  const next = join(ARBRAIN, 'node_modules', 'next', 'dist', 'bin', 'next')
  // `next build` reescribe next-env.d.ts (versionado; en desarrollo apunta a .next/dev/types): se deja como venía para que
  // la copia siga idéntica a la versión firmada (git status limpio y, al actualizar, el programa ya compilado).
  const nextEnv = join(ARBRAIN, 'next-env.d.ts')
  let envAntes = null
  try { envAntes = readFileSync(nextEnv) } catch { /* no existe: que lo cree next */ }
  const restaurarNextEnv = () => { try { if (envAntes && !readFileSync(nextEnv).equals(envAntes)) writeFileSync(nextEnv, envAntes) } catch { /* */ } }
  // Los archivos vacíos que deja el aislamiento de Claude Code en Linux (package.json, package-lock.json… en la raíz)
  // descolocan a `next build`: se apartan mientras compila y vuelven al terminar (servidor/marcadores-sandbox.mjs).
  const marcadores = apartarMarcadoresVacios(REPO, join(R.programa, `marcadores-apartados-${process.pid}`))
  if (marcadores.apartados.length) registrar(`Mientras compilo aparto los archivos vacíos que deja el aislamiento de Claude Code: ${marcadores.apartados.join(', ')}.`)
  // Hasta 3 intentos: `next/font/google` baja las fuentes al compilar y a veces Google responde mal (22 oct 2026: tumbó
  // 4 corridas de CI con «loader.js:122»). Un error real del código falla igual las tres veces.
  for (let intento = 1; ; intento++) {
    const codigo = correr(process.execPath, [next, 'build', '--webpack'], ARBRAIN, env)
    restaurarNextEnv()
    if (codigo === 0) break
    if (intento >= 3) { marcadores.devolver(); fallar('Falló la compilación de la web. El detalle está arriba.') }
    registrar(`La compilación de la web falló (intento ${intento} de 3; suele ser la descarga de fuentes). Reintento en 15 s…`)
    await dormir(15_000)
  }
  marcadores.devolver()
  if (!existsSync(join(STANDALONE, 'server.js'))) fallar('La compilación no dejó .next/standalone/server.js (next.config.ts debe tener output: "standalone").')
  // Lo mismo que prepare-tauri-resources: estáticos y public junto al server.js; fuera .env y bases.
  cpSync(join(ARBRAIN, '.next', 'static'), join(STANDALONE, '.next', 'static'), { recursive: true })
  if (existsSync(join(ARBRAIN, 'public'))) cpSync(join(ARBRAIN, 'public'), join(STANDALONE, 'public'), { recursive: true })
  const { limpiarSecretos } = await import('./paquete-seguro.mjs')
  const quitados = limpiarSecretos(STANDALONE)
  if (quitados.length) registrar(`Fuera del servidor web: ${quitados.length} archivo(s) con secretos (${quitados.slice(0, 3).join(', ')}…)`)
  privada(R.programa)
  writeFileSync(marca, JSON.stringify({ huella: h, version: versionRepo(), compilado: ahora() }) + '\n')
}

function compilarDaemon(forzar, empaquetando = false) {
  // manos-linux (1 nov 2026) viaja junto al daemon compilado (empaquetado.json › extras): si cambia, se vuelve a copiar.
  const h = huella(['arbrain/server/src', 'arbrain/server/package-lock.json', 'arbrain/server/empaquetado.json', 'arbrain/EDICION', 'arbrain/server/manos-linux',
    'arbrain/server/scripts/build-cliente.mjs', 'arbrain/server/scripts/copiar-recursos.mjs',
    ...(process.platform === 'darwin' ? ['VERSION', 'arbrain/server/manos-casa', 'arbrain/scripts/empaquetar-manos-mac.mjs'] : [])])
  privada(R.programa)
  const destino = join(R.programa, `daemon-${h}`)
  const listo = existsSync(join(destino, 'dist', 'index.js'))
  if (listo && !forzar) return destino
  if (listo && forzar) rmSync(destino, { recursive: true, force: true })
  registrar('Compilando el daemon para este sistema…')
  const tmp = `${destino}.tmp-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  if (correr(process.execPath, [join(SERVER, 'scripts', 'build-cliente.mjs'), tmp], SERVER, entornoLimpio(process.env)) !== 0) {
    rmSync(tmp, { recursive: true, force: true })
    fallar('Falló la compilación del daemon. El detalle está arriba.')
  }
  if (process.platform === 'darwin') {
    try {
      empaquetarManosMac({ daemon: tmp, triple: process.arch === 'x64' ? 'x86_64-apple-darwin' : 'aarch64-apple-darwin' })
      if (!manosListas(tmp)) throw new Error('Falta ArbrainManos de la edición cliente.')
    } catch (e) {
      // Una personalización puede requerir compilar localmente sin Xcode. El chat sigue funcionando.
      rmSync(join(tmp, 'manos'), { recursive: true, force: true })
      if (empaquetando) throw e
      registrar('Sin ArbrainManos. Para usar la computadora, compila con Swift 6 y --compilar o usa el programa de Mac verificado.')
    }
  }
  renameSync(tmp, destino)
  // Las compilaciones viejas del daemon son nuestras y se regeneran: se quitan (queda la nueva).
  for (const d of readdirSync(R.programa)) if (d.startsWith('daemon-') && join(R.programa, d) !== destino) rmSync(join(R.programa, d), { recursive: true, force: true })
  return destino
}

// ── Procesos ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** PATH con el Node del programa primero (lo que el daemon lance como `node` usa el mismo) y luego el del sistema. */
function conPath(env) {
  const clave = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const o = { ...env }
  o[clave] = [...new Set([dirname(S.node), dirname(process.execPath)])].concat(env[clave] ?? '').filter(Boolean).join(delimiter)
  return o
}

function abrirLog(nombre) {
  const ruta = join(R.logs, nombre)
  try { if (statSync(ruta).size > 5 * 1024 * 1024) renameSync(ruta, `${ruta}.1`) } catch { /* */ }
  return ruta
}

function lanzarHijo(nombre, args, cwd, env, linea) {
  const log = abrirLog(`${nombre}.log`)
  const hijo = spawn(S.node, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  hijo.inicio = Date.now()
  const escribir = (c) => { try { appendFileSync(log, c) } catch { /* */ } }
  hijo.stdout.on('data', escribir)
  hijo.stderr.on('data', escribir)
  hijo.stdin.on('error', () => {})
  // Primera línea = secretos; después el stdin queda abierto: si este supervisor muere, el hijo se apaga solo (vigía).
  hijo.stdin.write(linea)
  return hijo
}

const S = {
  apagando: false,
  daemon: null, web: null,
  puertoWeb: 0, puertoDaemon: 0, puertoControl: 0,
  secretos: null, contrasena: '', tokenCli: '', daemonDir: '', home: '',
  // Node con el que corren daemon y web: el del programa ya compilado (su ABI) o, si se compiló aquí, este mismo.
  node: process.execPath, webDir: STANDALONE,
  // Caídas seguidas por proceso y el relanzamiento en espera (servidor/reintentos.mjs: nunca se rinde).
  caidas: { daemon: 0, web: 0 }, espera: { daemon: null, web: null },
  ultimoError: null, reiniciando: false,
  tickets: new Map(),
  codigos: telefono.crearCodigos(),
  telefonoAbiertos: new Map(),
  // Tu Levy en el teléfono sin Tailscale (3 nov 2026): secretos del QR en memoria y el túnel al relay (conectar.mjs).
  emparejamientos: conectar.crearEmparejamientos(),
  conector: null,
}

function entornoComun() {
  return {
    ...conPath(entornoLimpio(process.env)),
    ARBRAIN_EDICION: 'cliente',
    ARBRAIN_CONFIG_DIR: R.config,
    ARBRAIN_HOME: S.home,
    ARBRAIN_MOTOR_SOCK: R.motorSock,
    NODE_ENV: 'production',
    ARBRAIN_SECRETOS: 'stdin',
    ARBRAIN_VIGILAR_STDIN: '1',
    // Puente con arbrain.ai (21 oct 2026): la señal opcional dice qué versión corre (el daemon compilado vive fuera del repo).
    ARBRAIN_VERSION: versionArbrain(),
  }
}

/** VERSION de la copia (la de la etiqueta vX.Y.Z); vacío si no existe. */
function versionRepo() {
  try { return readFileSync(join(REPO, 'VERSION'), 'utf8').trim() } catch { return '' }
}

function versionArbrain() {
  try { return String(JSON.parse(readFileSync(join(ARBRAIN, 'package.json'), 'utf8')).version ?? '') } catch { return '' }
}

function lanzarDaemon() {
  const env = {
    ...entornoComun(),
    ARBRAIN_DATA_DIR: R.daemon,
    // v0.2.6: adjuntos del chat que guarda la web (src/lib/adjuntos-locales.ts); el daemon los copia a sus uploads.
    ARBRAIN_ADJUNTOS_DIR: join(R.web, 'adjuntos'),
    CLAUDECLAW_STORE_DIR: R.store,
    MC_SERVER_PORT: String(S.puertoDaemon),
    MISSION_CONTROL_ORIGIN: `http://${HOST}:${S.puertoWeb}`,
    ...entornoEspejo(S.home), // { CLAUDECLAW_ROLE: 'full' } con el espejo apagado, como siempre
    CLAUDE_CONFIG_DIR: R.claude,
    ARBRAIN_NODE_BINARY: S.node,
    ...(process.platform === 'darwin' ? { MANOS_CASA_APP: appManos(S.daemonDir) } : {}),
  }
  const linea = lineaSecretos({
    OPENCLAW_GATEWAY_TOKEN: S.secretos.daemon,
    ARBRAIN_TOKEN_CONFIRMAR: S.secretos.confirmar,
    ARBRAIN_PASE_AGENTE: S.secretos.pase,
    ...llavesGuardadas(),
  })
  // v0.2 (capas): la capa del alumno (memoria, plan, now.md) no viaja en el repo; vive en arbrain/cerebro/semilla y el
  // daemon la siembra la primera vez, sin pisar nada y dejando la marca `.arbrain-sembrado.json` (cliente/arranque.ts).
  const semilla = join(ARBRAIN, 'cerebro', 'semilla')
  if (existsSync(semilla)) env.ARBRAIN_PLANTILLA_DIR = semilla
  S.daemon = lanzarHijo('daemon', [join(S.daemonDir, 'dist', 'index.js')], R.daemon, env, linea)
  vigilar('daemon', S.daemon)
}

function lanzarWeb() {
  const avisos = llavesAvisos()
  const env = {
    ...entornoComun(),
    ARBRAIN_DATA_DIR: R.web,
    CLAUDECLAW_URL: `http://${HOST}:${S.puertoDaemon}`,
    CLAUDECLAW_URL_PINNED: `http://${HOST}:${S.puertoDaemon}`,
    PORT: String(S.puertoWeb),
    HOSTNAME: HOST,
    MISSION_CONTROL_DESKTOP_EMBED: '1',
    ARBRAIN_MODO_SERVIDOR: '1',
    // M2 (seguridad noche 21 oct): la cookie es un token derivado de la contraseña y de esta generación; subirla
    // (`cerrar-sesiones`) cierra todas las sesiones abiertas al reiniciar. No es secreta.
    ARBRAIN_SESION_GENERACION: String(generacionSesiones()),
    ARBRAIN_SERVIDOR_CONTROL: `http://${HOST}:${S.puertoControl}`,
    NEXT_TELEMETRY_DISABLED: '1',
    // Teléfono (23 oct 2026): el Host *.ts.net que publica `tailscale serve`, solo mientras esté encendido.
    ...telefono.entornoWeb(R),
    // Sin Tailscale (3 nov 2026): el Host `<handle>.<relay>` que llega por el túnel de salida, solo encendido.
    ...conectar.entornoWeb(R),
    // Avisos al teléfono (v0.2.18): la llave PÚBLICA de esta instalación (la privada va por stdin, abajo).
    ARBRAIN_VAPID_PUBLICA: avisos.publica,
  }
  const linea = lineaSecretos({
    VAPID_PRIVATE_KEY: avisos.privada,
    ARBRAIN_DESKTOP_SECRET: S.contrasena,
    OPENCLAW_GATEWAY_TOKEN: S.secretos.daemon,
    ARBRAIN_TOKEN_CONFIRMAR: S.secretos.confirmar,
    ARBRAIN_PASE_AGENTE: S.secretos.pase,
    ARBRAIN_MOTOR_TOKEN: S.secretos.motor,
  })
  S.web = lanzarHijo('web', ['-e', PRELUDIO_WEB, 'server.js'], S.webDir, env, linea)
  vigilar('web', S.web)
}

/**
 * Relanzar sin rendirse (29 oct 2026). Antes: 5 caídas en 5 minutos y dejaba de reintentar, con el supervisor vivo; la
 * app y launchd creían que todo iba bien y la persona quedaba fuera hasta usar la terminal. Ahora espera 2 s, 5 s,
 * 15 s, 30 s y luego 60 s entre intentos, sin límite; si el proceso aguantó arriba 2 minutos, vuelve a la espera corta.
 * Cada caída queda en servidor.log con el aviso que la web lee en `lastError`.
 */
function vigilar(nombre, hijo) {
  hijo.on('exit', (codigo, senal) => {
    if (S.apagando || S[nombre] !== hijo) return
    S[nombre] = null
    registrar(`${nombre} se detuvo (código ${codigo ?? senal}). Detalle en ${join(R.logs, `${nombre}.log`)}`)
    // 78 = configuración incompleta: reintentar no lo arregla; guardar una llave relanza el daemon (reiniciarDaemon).
    if (nombre === 'daemon' && codigo === 78) { S.ultimoError = 'El daemon no arrancó: configuración incompleta (revisa logs/daemon.log).'; return }
    const { caidas, esperaMs } = trasCaida(S.caidas[nombre], Date.now() - (hijo.inicio ?? Date.now()))
    S.caidas[nombre] = caidas
    const aviso = avisoCaida(nombre, caidas, esperaMs)
    S.ultimoError = aviso
    registrar(aviso)
    clearTimeout(S.espera[nombre])
    S.espera[nombre] = setTimeout(() => {
      S.espera[nombre] = null
      if (S.apagando || S[nombre]) return
      registrar(`Vuelvo a encender ${nombre} (intento ${caidas}).`)
      ;(nombre === 'daemon' ? lanzarDaemon : lanzarWeb)()
      const sano = nombre === 'daemon' ? daemonSano : webSana
      void esperar(sano, 90_000).then((ok) => {
        if (!ok) return
        if (S.ultimoError === aviso) S.ultimoError = null
        registrar(`${nombre} volvió a responder.`)
      })
    }, esperaMs)
  })
}

/**
 * Un daemon de una corrida anterior que siguió vivo (supervisor matado a la fuerza) tiene el candado del store y el
 * nuevo saldría con «Another instance is already running». Igual que `daemon.rs › apagar_huerfano`: solo si el pid del
 * candado es un node que corre un daemon de ESTA carpeta de datos. Windows: sin `ps`; el candado lo resuelve el daemon.
 */
function apagarHuerfano() {
  if (WIN) return
  const pid = Number.parseInt((() => { try { return readFileSync(join(R.store, 'claudeclaw.pid'), 'utf8') } catch { return '' } })().trim(), 10)
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return
  const cmd = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout ?? ''
  if (!cmd.includes(R.programa)) return
  registrar(`Daemon huérfano de una corrida anterior (pid ${pid}): se apaga.`)
  try { process.kill(pid, 'SIGTERM') } catch { return }
  const fin = Date.now() + 6000
  while (Date.now() < fin) { try { process.kill(pid, 0) } catch { return } spawnSync('sleep', ['0.2']) }
  try { process.kill(pid, 'SIGKILL') } catch { /* ya salió */ }
}

async function esperar(prueba, ms, cada = 500) {
  const fin = Date.now() + ms
  while (Date.now() < fin) { if (await prueba()) return true; await dormir(cada) }
  return false
}
const daemonSano = async () => (await pedir(S.puertoDaemon, '/health', { token: S.secretos.daemon, plazo: 3000 })).status === 200
const webSana = async () => (await pedir(S.puertoWeb, '/api/version', { plazo: 3000 })).status === 200

async function apagarHijo(nombre) {
  const hijo = S[nombre]
  S[nombre] = null
  if (!hijo || hijo.exitCode !== null) return
  const salio = new Promise((ok) => hijo.once('exit', ok))
  if (nombre === 'daemon') await pedir(S.puertoDaemon, '/apagar', { metodo: 'POST', token: S.secretos.daemon, cuerpo: {}, plazo: 2000 })
  else if (!WIN) hijo.kill('SIGTERM')
  try { hijo.stdin.end() } catch { /* el vigía del hijo lo apaga al cerrar stdin */ }
  const a_tiempo = await Promise.race([salio.then(() => true), dormir(6000).then(() => false)])
  if (!a_tiempo) { try { hijo.kill('SIGKILL') } catch { /* */ } }
}

/**
 * Cambió una llave: el daemon las lee al arrancar (CONTRATO §4), se relanza con las nuevas. En fila: dos guardados
 * seguidos no pueden lanzar dos daemons (el segundo choca con el candado `store/claudeclaw.pid` y el primero queda
 * huérfano; visto en la prueba del 21 oct).
 */
let filaReinicio = Promise.resolve()
function reiniciarDaemon() {
  filaReinicio = filaReinicio.then(reiniciarDaemonAhora, reiniciarDaemonAhora)
  return filaReinicio
}
async function reiniciarDaemonAhora() {
  if (S.apagando) return
  S.reiniciando = true
  try {
    clearTimeout(S.espera.daemon); S.espera.daemon = null
    await apagarHijo('daemon')
    S.caidas.daemon = 0
    S.ultimoError = null
    lanzarDaemon()
    await esperar(daemonSano, 30_000)
  } finally { S.reiniciando = false }
}

/** Relanza solo la web (el teléfono cambió el Host permitido). En fila con los reinicios del daemon. */
function reiniciarWeb() {
  const ahora = async () => {
    if (S.apagando) return
    clearTimeout(S.espera.web); S.espera.web = null
    await apagarHijo('web')
    S.caidas.web = 0
    lanzarWeb()
    await esperar(webSana, 90_000)
  }
  filaReinicio = filaReinicio.then(ahora, ahora)
  return filaReinicio
}

async function apagarTodo(codigo = 0) {
  if (S.apagando) return
  S.apagando = true
  S.espejo?.detener()
  S.conector?.detener()
  clearTimeout(S.espera.daemon); clearTimeout(S.espera.web)
  registrar('Apagando Arbrain…')
  await Promise.all([apagarHijo('web'), apagarHijo('daemon')])
  try { if (leerJson(R.proceso)?.pid === process.pid) rmSync(R.proceso, { force: true }) } catch { /* */ }
  registrar('Listo, Arbrain quedó apagado.')
  process.exit(codigo)
}

// ── Control local (la web y el CLI hablan con el supervisor) ──────────────────────────────────────────────────────

const TICKET_MS = 2 * 60_000
function ticketNuevo() {
  const t = secreto()
  S.tickets.set(t, Date.now() + TICKET_MS)
  return t
}

function daemonInfo() {
  return {
    url: `http://${HOST}:${S.puertoDaemon}`, port: S.puertoDaemon, ready: false, pid: S.daemon?.pid ?? null,
    reinicios: S.caidas.daemon, lastError: S.ultimoError, pausado: false,
  }
}

/**
 * 127.0.0.1:<al azar>. Dos credenciales: la web usa el token del daemon (lo recibe por stdin, nunca está en disco) y
 * el CLI el `tokenCli` de servidor.json (carpeta de configuración, 0600, negada a los agentes). Solo JSON.
 */
/** Escribe y registra la unidad de arranque automático de ESTA copia y ESTA carpeta de datos (arranque-auto.mjs). */
function activarArranque(simular = false) {
  const comando = auto.comandoArranque({ node: process.execPath, script: fileURLToPath(import.meta.url), datos: DATOS })
  const path = [dirname(process.execPath), ...(process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(WIN ? ';' : ':')
  privada(R.logs)
  return auto.activar({ plataforma: process.platform, home: homedir(), env: process.env, comando, path, log: join(R.logs, 'servidor.log'), simular })
}

/**
 * Teléfono encendido = Arbrain tiene que volver solo tras apagar o reiniciar la computadora (29 oct 2026, un alumno en
 * Windows: el teléfono «se desconecta» en cada reinicio porque nada vuelve a encender el servidor). Si el arranque automático está
 * apagado, se activa (unidad del usuario, sin administrador). Solo con la carpeta de datos de siempre: las pruebas y
 * las instalaciones paralelas usan otra y nunca tocan el arranque de la máquina.
 */
function asegurarArranque() {
  // En el servidor de la persona el arranque ya es la unidad de systemd de SISTEMA (nube.sh): no se agrega otra de usuario.
  if (process.env.ARBRAIN_SERVIDOR_NUBE === '1') return { activo: true, nuevo: false }
  const base = { plataforma: process.platform, home: homedir(), env: process.env }
  if (auto.estado(base).activo) return { activo: true, nuevo: false }
  if (process.env.ARBRAIN_SERVIDOR_DATOS?.trim() || DATOS !== resolve(dirDatosPorDefecto(process.platform, process.env, homedir()))) return { activo: false, nuevo: false }
  try {
    const r = activarArranque()
    for (const n of r.notas) registrar(`Arranque automático: ${n}`)
    registrar(`Teléfono: activé el arranque automático (${r.ruta}) para que Arbrain vuelva solo tras un reinicio.`)
    return { activo: true, nuevo: true }
  } catch (e) {
    registrar(`Teléfono: no pude activar el arranque automático: ${e?.message ?? e}`)
    return { activo: false, nuevo: false }
  }
}

/** El conector al relay (uno por supervisor): el QR, el código y el boleto de entrada son los de este proceso. */
function conectorDe() {
  S.conector ??= conectar.crearConector({ R, puertoWeb: () => S.puertoWeb, registrar, emparejamientos: S.emparejamientos, codigos: S.codigos, pase: ticketNuevo })
  return S.conector
}

function servidorControl() {
  const srv = http.createServer(async (req, res) => {
    const responder = (status, j) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(j)) }
    const auth = String(req.headers.authorization ?? '')
    const dado = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    const esWeb = !!dado && iguales(dado, S.secretos.daemon)
    const esCli = !!dado && iguales(dado, S.tokenCli)
    if (!esWeb && !esCli) return responder(401, { error: 'No autorizado.' })
    if (req.headers.host && !/^127\.0\.0\.1:\d+$/.test(req.headers.host)) return responder(421, { error: 'Host no permitido.' })
    let cuerpo = {}
    if (req.method === 'POST') {
      let b = ''
      for await (const c of req) { b += c; if (b.length > 16_384) return responder(413, { error: 'Demasiado grande.' }) }
      try { cuerpo = b ? JSON.parse(b) : {} } catch { return responder(400, { error: 'JSON inválido.' }) }
    }
    const ruta = (req.url ?? '').split('?')[0]
    try {
      if (req.method === 'POST' && ruta === '/ticket' && esCli) return responder(200, { ticket: ticketNuevo(), puertoWeb: S.puertoWeb })
      if (req.method === 'POST' && ruta === '/ticket/canjear' && esWeb) {
        const t = typeof cuerpo.ticket === 'string' ? cuerpo.ticket : ''
        const vence = t && S.tickets.get(t)
        if (t) S.tickets.delete(t)
        return responder(200, { ok: !!vence && vence > Date.now() })
      }
      if (req.method === 'POST' && ruta === '/detener' && esCli) { responder(200, { ok: true }); setTimeout(() => apagarTodo(0), 50); return }
      if (req.method === 'GET' && ruta === '/estado') return responder(200, { pid: process.pid, puertoWeb: S.puertoWeb, daemon: daemonInfo(), web: { pid: S.web?.pid ?? null, pausado: false, caidas: S.caidas.web } })
      if (ruta.startsWith('/telefono/')) {
        const r = await telefono.atenderControl({ metodo: req.method, ruta, cuerpo, esWeb, esCli }, { R, puertoWeb: () => S.puertoWeb, reiniciarWeb, registrar, codigos: S.codigos, asegurarArranque, abrir: abrirNavegador, abrirApp: abrirTailscale, winget: instalarTailscaleWindows, abiertos: S.telefonoAbiertos, cerrarSesiones, pase: ticketNuevo })
        if (r) return responder(r[0], r[1])
      }
      if (ruta.startsWith('/conectar/')) {
        const r = await conectar.atenderControl({ metodo: req.method, ruta, cuerpo, esWeb, esCli }, { R, conector: conectorDe(), emparejamientos: S.emparejamientos, reiniciarWeb, registrar })
        if (r) return responder(r[0], r[1])
      }
      if (!esWeb) return responder(403, { error: 'Solo la web.' })
      if (req.method === 'GET' && ruta === '/llaves') return responder(200, estadoLlaves(llavesGuardadas()))
      if (req.method === 'POST' && ruta === '/llaves/guardar') {
        const nombre = String(cuerpo.nombre ?? '')
        const error = errorDeLlave(nombre, cuerpo.valor)
        if (error) return responder(400, { error })
        guardarLlaves({ ...llavesGuardadas(), [nombre]: limpiarLlave(cuerpo.valor) })
        registrar(`Llave guardada: ${nombre}. Reiniciando el daemon para que la tome.`)
        void reiniciarDaemon()
        return responder(200, estadoLlaves(llavesGuardadas()))
      }
      if (req.method === 'POST' && ruta === '/llaves/borrar') {
        const nombre = String(cuerpo.nombre ?? '')
        if (!LLAVES.includes(nombre)) return responder(400, { error: 'Llave no permitida.' })
        const o = llavesGuardadas(); delete o[nombre]; guardarLlaves(o)
        registrar(`Llave borrada: ${nombre}. Reiniciando el daemon.`)
        void reiniciarDaemon()
        return responder(200, estadoLlaves(o))
      }
      if (req.method === 'GET' && ruta === '/daemon') return responder(200, { ...daemonInfo(), ready: !S.reiniciando && !!S.daemon && (await daemonSano()) })
      if (req.method === 'POST' && ruta === '/daemon/reiniciar') { void reiniciarDaemon(); return responder(200, { ok: true }) }
      return responder(404, { error: 'No existe.' })
    } catch (e) {
      return responder(500, { error: e instanceof Error ? e.message : 'Error.' })
    }
  })
  return new Promise((ok, mal) => { srv.once('error', mal); srv.listen(0, HOST, () => ok(srv.address().port)) })
}

// ── Órdenes ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Servidor que ya corre con esta carpeta de datos (o null). */
async function vivo() {
  const p = leerJson(R.proceso)
  if (!p?.puertoControl || !p?.tokenCli) return null
  const r = await pedir(p.puertoControl, '/estado', { token: p.tokenCli, plazo: 2000 })
  return r.status === 200 ? { ...p, estado: r.json } : null
}

async function abrirConSesion(p) {
  const a = apertura()
  if (a.via === 'nada') return
  if (a.via === 'app') return abrirApp(a.app)
  const r = await pedir(p.puertoControl, '/ticket', { metodo: 'POST', token: p.tokenCli, cuerpo: {} })
  if (r.status !== 200 || !r.json?.ticket) return fallar('El servidor está corriendo pero no me dio un pase. Prueba `npm run servidor -- detener` y arráncalo otra vez.')
  // Pase de un solo uso y 2 minutos: aunque quede en el historial del navegador o en `ps`, ya no sirve.
  abrirNavegador(`http://${HOST}:${r.json.puertoWeb}/api/desktop/entrar?pase=${r.json.ticket}`)
  console.log(`[arbrain] Abrí tu Arbrain en el navegador: http://${HOST}:${r.json.puertoWeb}`)
}

function resolverCerebro() {
  const elegido = opcion('--cerebro') ?? process.env.ARBRAIN_SERVIDOR_CEREBRO
  if (elegido) return resolve(elegido)
  // La copia del alumno (repositorio) ES su cerebro: CLAUDE.md, .claude/ y arbrain/cerebro/ en la raíz.
  if (existsSync(join(ARBRAIN, 'EDICION')) && existsSync(join(REPO, 'CLAUDE.md'))) return REPO
  return R.cerebro
}

async function iniciar() {
  const [mayor, menor] = process.versions.node.split('.').map(Number)
  if (mayor < 20 || (mayor === 20 && menor < 9)) fallar(`Necesitas Node 22 (tienes ${process.version}). Instálalo desde https://nodejs.org y vuelve a correr \`npm run servidor\`.`)
  if (mayor < 22) registrar(`Aviso: probado con Node 22; tienes ${process.version}.`)
  if (!existsSync(join(ARBRAIN, 'EDICION')) && !bandera('--repo-original')) {
    fallar('Esta carpeta no es la copia del alumno (falta arbrain/EDICION). En el repo original el modo servidor compilaría encima de su .next; si de verdad quieres, agrega --repo-original.')
  }
  privada(DATOS); privada(R.daemon); privada(R.config); privada(R.store); privada(R.claude); privada(R.web); privada(R.logs)

  const ya = await vivo()
  if (ya && ya.repo === REPO && ya.version === versionRepo()) {
    console.log(`[arbrain] Tu Arbrain ya está corriendo (pid ${ya.pid}).`)
    await abrirConSesion(ya)
    return
  }
  if (ya) {
    // Otro Arbrain con esta carpeta de datos: de otra versión o de otra copia (una reinstalación con el anterior todavía
    // encendido, 23 oct 2026). Sin esto la instalación nueva diría «Corriendo» con el programa viejo. Se apaga y sigue.
    registrar(`Hay un Arbrain anterior corriendo (pid ${ya.pid}, versión ${ya.version || 'anterior a la 0.2.9'}): lo apago para arrancar el ${versionRepo() || 'de esta copia'}.`)
    await pedir(ya.puertoControl, '/detener', { metodo: 'POST', token: ya.tokenCli, cuerpo: {} })
    if (!(await esperar(async () => !(await vivo()), 20_000))) fallar('Hay un Arbrain anterior corriendo y no se apagó. Corre `npm run servidor -- detener` y vuelve a intentarlo.')
  }

  if (!asegurarGit()) registrar('Aviso: no encontré git; no puedo verificar el programa ya compilado de esta versión.')
  const listo = bandera('--compilar') ? null : await programaYaCompilado({ repo: REPO, dirProgramas: R.programa, version: versionRepo(), avisar: registrar })
  if (listo) {
    S.webDir = listo.web
    S.daemonDir = listo.daemon
    S.node = listo.node
  } else {
    instalarDependencias()
    await compilarWeb(bandera('--compilar'))
    S.daemonDir = compilarDaemon(bandera('--compilar'))
  }
  S.home = resolverCerebro()
  privada(S.home)
  // Igual que la app (`desktop_env::mark_client_edition`): la marca de edición vive en SU configuración, nunca en ~/.config/arbrain.
  writeFileSync(join(R.config, 'edicion'), 'cliente\n')

  const preferido = opcion('--puerto') ?? process.env.ARBRAIN_PUERTO
  S.puertoWeb = await elegirPuerto('puerto-web', preferido ? Number.parseInt(preferido, 10) : null)
  S.puertoDaemon = await elegirPuerto('puerto-daemon', null, [S.puertoWeb])
  S.secretos = { daemon: secreto(), confirmar: secreto(), pase: secreto(), motor: secreto() }
  const primeraVez = !existsSync(R.acceso)
  S.contrasena = contrasena()
  // Solo en la terminal (nunca en el log): la primera vez, para guardarla en su gestor de contraseñas.
  if (primeraVez && process.stdout.isTTY) console.log(`\n  Tu contraseña de Arbrain (para entrar desde otro navegador): ${S.contrasena}\n  Guárdala; la vuelves a ver con: npm run servidor -- contrasena\n`)
  S.tokenCli = secreto()
  S.puertoControl = await servidorControl()
  escribirPrivado(R.proceso, JSON.stringify({ pid: process.pid, puertoWeb: S.puertoWeb, puertoDaemon: S.puertoDaemon, puertoControl: S.puertoControl, tokenCli: S.tokenCli, inicio: ahora(), datos: DATOS, repo: REPO, version: versionRepo() }, null, 1) + '\n')

  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => void apagarTodo(0))
  process.on('uncaughtException', (e) => { registrar(`Error inesperado del supervisor: ${e?.stack ?? e}`); void apagarTodo(1) })

  registrar(`Datos: ${DATOS}`)
  registrar(`Cerebro: ${S.home}`)
  // Qué web y qué Node corren en este arranque (soporte 29 oct: «¿qué web contesta?» según quién lo encendió).
  registrar(`Web: ${S.webDir} (${listo ? 'programa ya compilado' : 'compilado aquí'}) · Node: ${S.node} · versión ${versionRepo() || '?'}`)
  apagarHuerfano()
  lanzarDaemon()
  if (!(await esperar(daemonSano, 60_000))) {
    registrar(`El daemon no respondió en 60 s. Revisa ${join(R.logs, 'daemon.log')}.`)
    return apagarTodo(1)
  }
  lanzarWeb()
  if (!(await esperar(webSana, 90_000))) {
    registrar(`La web no respondió en 90 s. Revisa ${join(R.logs, 'web.log')}.`)
    return apagarTodo(1)
  }
  try { await sembrarLienzos() } catch (e) { registrar(`Lienzos de inicio: ${e?.message ?? e}`) }
  void telefono.alArrancar({ R, puertoWeb: S.puertoWeb, registrar }).catch((e) => registrar(`Teléfono: ${e?.message ?? e}`))
  if (conectar.leerEstado(R).encendido) conectorDe().arrancar()
  S.espejo = arrancarEspejo({ cerebro: S.home, registrar, alCambiarRol: () => void reiniciarDaemon() })
  const url = `http://${HOST}:${S.puertoWeb}`
  console.log(`
  Arbrain está corriendo en ${url}  (solo en esta computadora)
  · Para entrar desde otro navegador: npm run servidor -- contrasena
  · Registros: ${R.logs}
  · Para apagarlo: Ctrl+C aquí, o npm run servidor -- detener
`)
  const a = apertura()
  if (a.via === 'app') abrirApp(a.app)
  else if (a.via === 'navegador') abrirNavegador(`${url}/api/desktop/entrar?pase=${ticketNuevo()}`)
}

/**
 * Lienzos de inicio (21 oct 2026): la primera vez que la web responde, crea en el lienzo local «Mi plan · mes, semana y
 * día» y «Calendario de 12 semanas» (specs en scripts/servidor/lienzos/, las mismas de docs/builds/calendario-cliente-
 * 2026-10-21). Una sola vez por carpeta de datos: la marca `<datos>/web/lienzos-sembrados.json` anota lo creado, y lo
 * que la persona borre no vuelve. Si ya existe un lienzo con ese nombre no lo duplica. Un fallo solo va al log.
 */
async function sembrarLienzos() {
  const marca = join(R.web, 'lienzos-sembrados.json')
  let hechos = []
  try { hechos = JSON.parse(readFileSync(marca, 'utf8')).lienzos ?? [] } catch { /* primera vez */ }
  const dir = join(ARBRAIN, 'scripts', 'servidor', 'lienzos')
  if (!existsSync(dir)) return
  const token = S.secretos.daemon
  const lista = await pedir(S.puertoWeb, '/api/canvas/pages', { token, plazo: 15_000 })
  if (lista.status !== 200) { registrar(`Lienzos de inicio: el lienzo no respondió (${lista.status}); se intenta en el próximo arranque.`); return }
  const paginas = lista.json?.paginas ?? lista.json?.pages ?? []
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    let p
    try { p = JSON.parse(readFileSync(join(dir, f), 'utf8')) } catch { continue }
    if (hechos.includes(p.regionId)) continue
    if (!paginas.some((x) => (x.nombre ?? x.name) === p.nombre)) {
      const nueva = await pedir(S.puertoWeb, '/api/canvas/pages', { metodo: 'POST', token, cuerpo: { nombre: p.nombre }, plazo: 15_000 })
      const id = nueva.json?.pagina?.id
      if (!id) { registrar(`Lienzos de inicio: no se pudo crear «${p.nombre}» (${nueva.status}).`); continue }
      const r = await pedir(S.puertoWeb, `/api/canvas/pages/${encodeURIComponent(id)}/region`, { metodo: 'POST', token, plazo: 60_000,
        cuerpo: { regionId: p.regionId, theme: p.theme, targetAspect: p.targetAspect, spec: p.spec } })
      if (r.status !== 200 || r.json?.ok === false) { registrar(`Lienzos de inicio: «${p.nombre}» quedó sin dibujar (${r.status}).`); continue }
      registrar(`Lienzos de inicio: creé «${p.nombre}».`)
    }
    hechos.push(p.regionId)
  }
  escribirPrivado(marca, JSON.stringify({ lienzos: hechos, actualizado: ahora() }, null, 1) + '\n')
}

/** CI: compila aquí y arma el paquete del programa ya compilado de esta plataforma (programa.yml). */
async function empaquetar() {
  const salida = resolve(opcion('--salida') ?? 'salida-programa')
  const version = versionRepo()
  if (!/^\d+\.\d+\.\d+$/.test(version)) fallar(`VERSION no es X.Y.Z: «${version}»`)
  privada(DATOS); privada(R.logs)
  instalarDependencias()
  await compilarWeb(true)
  const daemon = compilarDaemon(true, true)
  mkdirSync(salida, { recursive: true })
  await armarPaquete({ salida, version, web: STANDALONE, daemon, arbrain: ARBRAIN, registrar })
}

async function main() {
  if (orden === 'iniciar') return iniciar()
  if (orden === 'empaquetar') return empaquetar()
  if (orden === 'abrir') {
    const ya = await vivo()
    if (ya) return abrirConSesion(ya)
    // Apagado y con app: la app lo enciende ella misma (sin navegador) y enseña el progreso en su ventana.
    const a = apertura()
    if (a.via === 'app') return abrirApp(a.app)
    return iniciar()
  }
  if (orden === 'detener') {
    const ya = await vivo()
    if (!ya) { console.log('[arbrain] No hay un Arbrain corriendo con esta carpeta de datos.'); return }
    await pedir(ya.puertoControl, '/detener', { metodo: 'POST', token: ya.tokenCli, cuerpo: {} })
    const fuera = await esperar(async () => !(await vivo()), 15_000)
    console.log(fuera ? '[arbrain] Arbrain quedó apagado.' : '[arbrain] Pedí apagarlo pero sigue respondiendo; revisa logs/servidor.log.')
    return
  }
  if (orden === 'estado') {
    const ya = await vivo()
    const a = auto.estado({ plataforma: process.platform, home: homedir(), env: process.env })
    console.log(ya
      ? `[arbrain] Corriendo (pid ${ya.pid}) en http://${HOST}:${ya.puertoWeb} · daemon ${ya.estado?.daemon?.pid ? 'vivo' : 'detenido'}`
      : '[arbrain] No está corriendo.')
    console.log(`[arbrain] Datos: ${DATOS}`)
    console.log(`[arbrain] Arranque automático: ${a.activo ? `activado (${a.ruta})` : 'desactivado'}`)
    return
  }
  if (orden === 'contrasena') {
    privada(R.config)
    const nueva = bandera('--nueva')
    const c = contrasena({ nueva })
    console.log(`\n  Tu contraseña de Arbrain: ${c}\n  Guárdala en tu gestor de contraseñas. Vive en ${R.acceso}.`)
    if (nueva) console.log('  Es nueva: las sesiones abiertas se cierran cuando reinicies el servidor.')
    console.log('')
    return
  }
  if (orden === 'cerrar-sesiones') {
    privada(R.config)
    const g = cerrarSesiones()
    if (g === null) { console.log('[arbrain] Todavía no hay contraseña: no hay sesiones que cerrar.'); return }
    const ya = await vivo()
    console.log(`[arbrain] Listo: todas las sesiones del navegador quedan cerradas (generación ${g}).`)
    console.log(ya ? '[arbrain] Reinicia para aplicarlo: npm run servidor -- detener && npm run servidor' : '[arbrain] Se aplica la próxima vez que arranques.')
    return
  }
  if (orden === 'telefono') {
    privada(R.config)
    const guardado = () => { const n = Number.parseInt((() => { try { return readFileSync(join(R.config, 'puerto-web'), 'utf8') } catch { return '' } })().trim(), 10); return puertoValido(n) ? n : null }
    return telefono.orden({ R, sub: posicionales[1], vivo, pedir, puertoGuardado: guardado, asegurarArranque })
  }
  if (orden === 'conectar') {
    privada(R.config)
    return conectar.orden({ R, sub: posicionales[1], vivo, pedir, banderas: opcion })
  }
  if (orden === 'arranque-automatico') {
    const sub = posicionales[1] ?? 'estado'
    const base = { plataforma: process.platform, home: homedir(), env: process.env }
    if (sub === 'activar' || sub === 'simular') {
      const r = activarArranque(sub === 'simular')
      if (sub === 'simular') { console.log(`# ${r.ruta}\n${r.texto}`); return }
      console.log(`[arbrain] Arranque automático activado: ${r.ruta}`)
      for (const n of r.notas) console.log(`[arbrain] ${n}`)
      return
    }
    if (sub === 'desactivar') {
      const r = auto.desactivar(base)
      console.log(r.habia ? `[arbrain] Arranque automático desactivado (quité ${r.ruta}).` : '[arbrain] El arranque automático ya estaba desactivado.')
      for (const n of r.notas) console.log(`[arbrain] ${n}`)
      return
    }
    const a = auto.estado(base)
    console.log(`[arbrain] Arranque automático: ${a.activo ? `activado (${a.ruta})` : 'desactivado'}`)
    return
  }
  fallar(`Orden desconocida: ${orden}. Usa: iniciar, abrir, estado, detener, contrasena, cerrar-sesiones, arranque-automatico, telefono, conectar, empaquetar.`)
}

main().catch((e) => fallar(e?.stack ?? String(e)))
