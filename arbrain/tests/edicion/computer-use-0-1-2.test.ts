// Computer use en la edición cliente 0.1.2 (17 oct 2026; revierte DECISIONES #11 con su red team). Antes (v1,
// 0.1.0/0.1.1) este archivo era «v1 sin computer use». Ahora: macOS y Windows lo traen, apagado en cada apertura; en
// Linux queda el aviso de no disponible. También la parte web de A-5 (CSP sin `https:` en imágenes ni marcos) y de M-4
// (sin MCP de Next en cliente), que siguen igual.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  COMPUTER_USE_NO_DISPONIBLE, computerUseDisponible, decisionInterruptorCliente, ESTADO_CLIENTE_SIN_COMPUTER_USE,
  explicacionComputerUse, plataformaServidor, rutaMarcadorPantalla,
} from '../../src/features/permisos/lib/disponibilidad'
import { fichaEnEdicion, FICHAS, type PermisoId } from '../../src/features/permisos/lib/permisos'
import { PASOS, pasosVisibles } from '../../src/features/primer-arranque/lib/pasos'
import { mensajeBienvenida } from '../../src/features/primer-arranque/textos/bienvenida'
import { PRIVACIDAD, TERMINOS, VERSION_TEXTOS } from '../../src/features/primer-arranque/textos/legales'

const fuente = (r: string) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8')

test('disponibilidad: cliente en macOS y Windows sí, en Linux no; la instalación original siempre', () => {
  assert.equal(computerUseDisponible(true, 'darwin'), true)
  assert.equal(computerUseDisponible(true, 'win32'), true)
  assert.equal(computerUseDisponible(true, 'linux'), false)
  assert.equal(computerUseDisponible(true, 'freebsd'), false)
  for (const p of ['darwin', 'win32', 'linux']) assert.equal(computerUseDisponible(false, p), true, p)
  assert.equal(plataformaServidor({}, 'linux'), 'linux')
  assert.equal(plataformaServidor({ ARBRAIN_PLATAFORMA_PRUEBA: 'win32' }, 'linux'), 'win32')
  assert.deepEqual(ESTADO_CLIENTE_SIN_COMPUTER_USE, { edicion: 'cliente', encendido: false, decidido: true, disponible: false })
  assert.match(COMPUTER_USE_NO_DISPONIBLE, /no está disponible en Linux/)
  // Modo servidor (1 nov 2026): Linux con pantalla virtual (marcador de root) sí; sin ella, no; otros sistemas, igual.
  assert.equal(computerUseDisponible(true, 'linux', true), true)
  assert.equal(computerUseDisponible(true, 'linux', false), false)
  assert.equal(computerUseDisponible(true, 'freebsd', true), false)
  assert.equal(rutaMarcadorPantalla({}), '/etc/arbrain/pantalla-virtual.json')
  assert.equal(rutaMarcadorPantalla({ ARBRAIN_PANTALLA_MARCADOR: '/tmp/x.json' }), '/tmp/x.json')
  assert.match(COMPUTER_USE_NO_DISPONIBLE, /nube\.sh pantalla/)
})

test('explicación: apagado por cada apertura, el clic para lo irreversible y los permisos de cada sistema', () => {
  for (const p of ['darwin', 'win32']) {
    const e = explicacionComputerUse(p)
    assert.match(e, /cada vez que cierras Arbrain/, p)
    assert.match(e, /te pide tu clic/, p)
    assert.match(e, /banco/, p)
  }
  assert.match(explicacionComputerUse('darwin'), /«ArbrainManos»: Accesibilidad y Grabación de pantalla/)
  assert.match(explicacionComputerUse('win32'), /no hay permisos extra/)
  assert.ok(!/ArbrainManos/.test(explicacionComputerUse('win32')))
  // Servidor Linux con pantalla virtual: lo que hace ahí y dónde mirarla; lo irreversible sigue pidiendo su clic.
  const lx = explicacionComputerUse('linux')
  assert.match(lx, /pantalla virtual de tu servidor/)
  assert.match(lx, /Ver la pantalla de tu servidor/)
  assert.match(lx, /te pide tu clic/)
  assert.ok(!/ArbrainManos/.test(lx))
})

test('la ruta del interruptor: en Linux encender es 403 sin hablar con el daemon; en Mac y Windows va al daemon', () => {
  assert.equal(decisionInterruptorCliente(true).status, 403)
  assert.match(decisionInterruptorCliente(true).error!, /no está disponible en Linux/)
  assert.deepEqual(decisionInterruptorCliente(false), { status: 200 })
  assert.equal(decisionInterruptorCliente('true').status, 400)
  assert.equal(decisionInterruptorCliente(undefined).status, 400)
  const ruta = fuente('src/app/api/manos/interruptor/route.ts')
  assert.match(ruta, /computerUseDisponible\(true, plataforma\(\), pantallaVirtualServidor\(\)\)/)
  // Encender en cliente pasa por el daemon con el secreto de confirmar (fijarComputerUseCliente → alDaemon confirmar).
  assert.match(ruta, /fijarComputerUseCliente\(alDaemon, body\.encendido\)/)
  assert.match(ruta, /leerComputerUseCliente\(alDaemon\)/)
  // La rama sin computer use se decide ANTES de hablar con el daemon.
  const post = ruta.slice(ruta.indexOf('export async function POST'))
  assert.ok(post.indexOf('decisionInterruptorCliente') < post.indexOf('fijarComputerUseCliente'))
  // La instalación original sigue escribiendo su archivo, como siempre.
  assert.match(ruta, /fijarComputerUse\(body\.encendido\)/)
})

test('primer arranque: aceptar los textos deja Autónomo y computer use encendido (7 dic 2026), solo donde existe', () => {
  // 24 nov 2026 (firmado: «recorta la bienvenida a 3 pasos»): computer use ya no se pregunta la primera vez; queda apagado
  // y «Listo» lo dice en su línea de «por omisión». La casilla sigue en el paso de autonomía de la re-aceptación corta.
  assert.deepEqual([...PASOS], ['bienvenida', 'idioma', 'legal', 'llaves', 'listo'])
  assert.deepEqual(pasosVisibles(false, false), ['bienvenida', 'idioma', 'legal', 'llaves', 'listo'])
  assert.deepEqual(pasosVisibles(false, true), ['bienvenida', 'idioma', 'legal', 'llaves', 'listo'], 'con computer use la lista no cambia')
  assert.deepEqual(pasosVisibles(false, true, true), ['legal', 'autonomia'])
  const c = fuente('src/features/primer-arranque/components/PrimerArranque.tsx')
  assert.match(c, /pasosVisibles\(conMonitoreo, cu\.disponible(, reaceptacion)?\)/)
  assert.match(c, /disponible: j\?\.disponible === true/)
  // 7 dic 2026 (Daniel: «todo activado desde el inicio manos y todo»): marcado, y «legal» lo enciende con la aceptación.
  assert.match(c, /const \[computerUse, setComputerUse\] = useState\(true\)/, 'nace marcado')
  assert.match(c, /cuerpoAceptacion\(permisos\.texto, 'bienvenida'\)/)
  assert.match(c, /body: JSON\.stringify\(\{ encendido: true \}\)/)
  assert.match(c, /if \(!reaceptacion && !demo\)/, 'la re-aceptación corta no se salta su paso de autonomía')
  assert.match(c, /\{cu\.disponible && \(/, 'la casilla de computer use solo donde existe')
  assert.match(c, /Que también use tu pantalla \(computer use\)/)
  assert.match(c, /\.\.\.\(cu\.disponible \? \[computerUse \? tr\('computer use encendido'\) : tr\('computer use apagado'\)\] : \[\]\)/, 'en «Listo», solo donde existe')
})

test('Ajustes: la misma tarjeta con interruptor en Mac y Windows, aviso en Linux; sin modal suelto', () => {
  const s = fuente('src/features/configuracion/components/Secciones.tsx')
  assert.match(s, /<TarjetaComputerUse \/>/)
  assert.ok(!/TarjetaComputerUseProximamente/.test(s))
  const cu = fuente('src/features/permisos/components/ComputerUse.tsx')
  assert.match(cu, /estado\.edicion === 'cliente' && estado\.disponible === false/)
  assert.match(cu, /no disponible en Linux/)
  assert.match(cu, /explicacionComputerUse\(estado\.plataforma/)
  // Cada apertura nace apagada: una pregunta modal en cada arranque sería ruido. Solo el primer arranque pregunta.
  assert.ok(!/PrimerArranqueComputerUse/.test(fuente('src/app/(main)/dashboard-shell.tsx')))
  assert.ok(!/PrimerArranqueComputerUse/.test(cu))
})

test('permisos de Arbrain para operar la Mac: «Sin uso» en cliente (los pide ArbrainManos); como siempre en la original', () => {
  for (const id of ['accesibilidad', 'pantalla', 'automatizacion', 'entrada'] as PermisoId[]) {
    assert.equal(fichaEnEdicion(id, true).grupo, 'sin_uso', id)
    assert.match(fichaEnEdicion(id, true).para, /ArbrainManos/)
    assert.deepEqual(fichaEnEdicion(id, false), FICHAS[id])
  }
  assert.deepEqual(fichaEnEdicion('microfono', true), FICHAS.microfono)
})

test('textos: bienvenida según el sistema; términos y privacidad nombran computer use (versión nueva)', () => {
  const con = mensajeBienvenida('Fulano', { computerUse: true })
  assert.match(con, /Computer use[^\n]*Ajustes › Esta computadora[^\n]*se apaga cada vez que cierras la app/)
  assert.match(mensajeBienvenida('Fulano', { computerUse: true, modo: 'autonomo' }), /Computer use[^\n]*viene encendido[^\n]*Ajustes › Esta computadora/)
  assert.ok(!/Computer use[^\n]*llegan? en una versión próxima/.test(con.replace(/(El calendario|La edición de video)[^\n]*/, '')))
  const sin = mensajeBienvenida('Fulano')
  assert.match(sin, /Computer use[^\n]*no está disponible en este sistema/)
  assert.notEqual(VERSION_TEXTOS, 'borrador-2026-10-11b', 'los textos cambiaron: se vuelven a aceptar')
  assert.match(TERMINOS.cuerpo, /macOS y Windows, no en Linux/)
  assert.match(TERMINOS.cuerpo, /se apaga cada vez que cierras la app/)
  assert.match(TERMINOS.cuerpo, /banco, pagos, impuestos ni cripto/)
  assert.match(PRIVACIDAD.cuerpo, /capturas de tu pantalla/)
  // La bienvenida del servidor decide con la plataforma del servidor.
  assert.match(fuente('src/app/api/primer-arranque/route.ts'), /computerUse: computerUseDisponible\(true, plataformaServidor\(process\.env, process\.platform\), pantallaVirtualServidor\(\)\)/)
})

test('A-5 y M-4: CSP de cliente sin https: en imágenes ni marcos; sin MCP de Next en cliente', () => {
  const n = fuente('next.config.ts')
  const csp = n.slice(n.indexOf('const CSP_CLIENTE = ['), n.indexOf("].join('; ')"))
  const directiva = (d: string) => (csp.match(new RegExp(`"${d} ([^"]*)"`)) ?? [])[1]
  assert.equal(directiva('img-src'), "'self' data: blob:")
  assert.equal(directiva('frame-src'), "'self' blob: data:")
  assert.ok(!/https:/.test(csp), 'ningún origen https en la CSP de cliente')
  assert.deepEqual(csp.match(/http:\/\/[^\s"]+/g), ['http://ipc.localhost'], 'el único http es el IPC de Tauri')
  assert.match(n, /mcpServer: !EDICION_CLIENTE/)
})

test('pantalla de tu servidor (1 nov 2026): solo con sesión, solo mirar, sin puertos nuevos', async () => {
  const { decidirCliente } = await import('../../src/lib/proxy-cliente')
  const { paginaPermitidaEnCliente, apiPermitidaEnCliente } = await import('../../src/lib/edicion')
  // Sin sesión: la imagen y el estado responden 401 y la página manda a entrar; con sesión, pasan.
  for (const ruta of ['/api/manos/pantalla', '/api/manos/pantalla/captura']) {
    assert.equal(apiPermitidaEnCliente(ruta), true, ruta)
    assert.equal(decidirCliente(ruta, false, true).tipo, 'json', ruta)
    assert.equal((decidirCliente(ruta, false, true) as { status: number }).status, 401, ruta)
    assert.deepEqual(decidirCliente(ruta, true, true), { tipo: 'pasa' }, ruta)
  }
  assert.equal(paginaPermitidaEnCliente('/pantalla'), true)
  assert.deepEqual(decidirCliente('/pantalla', false, true), { tipo: 'redirige', a: '/sin-sesion' })
  // Las rutas vuelven a pedir la sesión de la app y solo exportan GET: no hay forma de mandar clics ni teclas.
  for (const r of ['src/app/api/manos/pantalla/route.ts', 'src/app/api/manos/pantalla/captura/route.ts']) {
    const f = fuente(r)
    assert.match(f, /const no = await soloAppCliente\(\)/, r)
    assert.ok(!/export async function (POST|PUT|PATCH|DELETE)/.test(f), r)
  }
  // La vista no lleva teclado ni ratón hacia el servidor: solo pide imágenes y estado.
  const v = fuente('src/features/pantalla/VistaPantalla.tsx')
  assert.ok(!/method:\s*'POST'/.test(v))
  assert.match(v, /\/api\/manos\/pantalla\/captura/)
})
