// Ajustes › Google de la edición cliente (16 dic 2026): permisos con consentimiento informado, envío nunca por defecto,
// «conectado» solo con prueba real, acceso parcial, reanudación, errores claros y la puerta de Next al daemon (contrato v1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { alternar, PERMISOS, seleccionInicial, validarSeleccion, porPedir, serviciosDe } from '../../src/features/google/lib/permisos'
import { explicarError, urlEncenderApi } from '../../src/features/google/lib/errores'
import { avisosAntes, escribirRecorrido, estadoServicio, hayQueRetomar, leerRecorrido, pasoActual, VIGENCIA_RECORRIDO_MS, type Prueba } from '../../src/features/google/lib/recorrido'
import { crearCliente, normalizarError, normalizarEstado, revisarArchivoLlave } from '../../src/features/google/lib/cliente'
import { ACCIONES_GOOGLE, cuerpoGoogle, esAccionGoogle } from '../../src/features/google/lib/rutas'

// Tabla «Permisos» del contrato v1 (frente servidor, 16 dic 2026), copiada tal cual: si el contrato cambia, esta prueba lo dice.
const TABLA_V1 = `| \`gmail.leer\` | gmail | \`gmail.readonly\` | restringido | sí |
| \`gmail.borradores\` | gmail | \`gmail.compose\` (Google: permite crear borradores **y enviar**) | restringido | **no** |
| \`calendar.leer\` | calendar | \`calendar.events.readonly\`, \`calendar.calendarlist.readonly\` | sensible | sí |
| \`calendar.escribir\` | calendar | \`calendar.events\` | sensible | no |
| \`drive.archivos\` | drive | \`drive.file\` (solo lo que Arbrain crea o la persona abre con él) | no sensible | sí |
| \`drive.leer\` | drive | \`drive.readonly\` (todo su Drive, solo lectura) | restringido | no |`

// El ejemplo del contrato v1 (GET /google/estado), con Drive revocado y Calendar sin pedir.
const EJEMPLO = {
  cliente: 'editor', cuenta: 'persona@example.com',
  permisos: [
    { id: 'gmail.leer', servicio: 'gmail', concedido: true, estado: 'conectado', claseGoogle: 'restringido', aviso: null, porDefecto: true },
    { id: 'drive.archivos', servicio: 'drive', concedido: true, estado: 'revocado', claseGoogle: 'no_sensible', aviso: null, porDefecto: true },
    { id: 'calendar.leer', servicio: 'calendar', concedido: false, estado: 'desconectado', claseGoogle: 'sensible', aviso: 'Google mostrará «app no verificada».', porDefecto: true },
    { id: 'inventado', concedido: true, estado: 'conectado' },
  ],
  servicios: {
    gmail: { estado: 'conectado', ultimaPrueba: { ok: true, en: '2026-12-16T10:00:00Z', resumen: { mensajes: 1234, hilos: 800 } } },
    calendar: { estado: 'desconectado', ultimaPrueba: null },
    drive: { estado: 'revocado', ultimaPrueba: { ok: false, en: '2026-12-16T10:00:00Z', code: 'invalid_grant' } },
  },
  pendiente: null, error: null, verificacion: { modo: 'produccion', marca: false, sensibles: false, restringidos: false }, proyecto: null, gog: { instalado: false },
}

test('permisos: por defecto leer agenda, archivos de la app y correo; nunca nada que envíe', () => {
  assert.deepEqual(seleccionInicial(), ['calendar.leer', 'drive.archivos', 'gmail.leer'])
  for (const p of PERMISOS) if (p.puedeEnviar) assert.equal(p.porDefecto, false, `${p.id} no puede venir marcado`)
  assert.ok(PERMISOS.find((p) => p.id === 'gmail.borradores')!.puedeEnviar, 'borradores = gmail.compose, que deja enviar')
  for (const p of PERMISOS) for (const k of ['nombre', 'permite', 'nunca', 'googleDice'] as const) assert.ok(p[k].length > 8, `${p.id}.${k} explica el permiso`)
})

test('permisos: la tabla coincide con el contrato v1 (ids, servicio, clase y por defecto)', () => {
  const t = TABLA_V1
  assert.equal(t.split('\n').length, PERMISOS.length)
  for (const p of PERMISOS) {
    const fila = t.split('\n').find((l) => l.startsWith(`| \`${p.id}\``))
    assert.ok(fila, `el contrato trae ${p.id}`)
    assert.match(fila!, new RegExp(`\\| ${p.servicio} \\|`))
    assert.match(fila!, new RegExp(`\\| ${p.clase.replace('_', ' ')} \\|`))
    assert.match(fila!, p.porDefecto ? /\| sí \|$/ : /\| \*?\*?no\*?\*? \|$/)
  }
})

test('alternar respeta dependencias y validar exige confirmar lo que envía', () => {
  assert.deepEqual(alternar([], 'gmail.borradores'), ['gmail.leer', 'gmail.borradores'], 'borradores trae leer')
  assert.deepEqual(alternar(['gmail.leer', 'gmail.borradores'], 'gmail.leer'), [], 'quitar leer quita borradores')
  assert.equal(validarSeleccion([]).ok, false)
  const v = validarSeleccion(['gmail.leer', 'gmail.borradores'])
  assert.ok(!v.ok && v.code === 'envio_sin_confirmar')
  assert.ok(validarSeleccion(['gmail.leer', 'gmail.borradores'], ['gmail.borradores']).ok)
  assert.ok(!validarSeleccion(['calendar.escribir'], ['calendar.escribir']).ok, 'escribir sin leer no pasa')
  assert.deepEqual(porPedir(['calendar.leer', 'gmail.leer'], ['gmail.leer']), ['calendar.leer'], 'incremental: solo lo que falta')
  assert.deepEqual(serviciosDe(['gmail.leer', 'calendar.leer']), ['calendar', 'gmail'])
})

test('estado del contrato v1: solo cuenta lo vigente; un revocado pide reconectar', () => {
  const e = normalizarEstado(EJEMPLO)
  assert.equal(e.app, 'editor')
  assert.deepEqual(e.concedidos, ['gmail.leer'], 'revocado e inventado no cuentan')
  assert.equal(e.permisos.length, 3)
  assert.equal(estadoServicio('drive', e, {}), 'reconectar')
  assert.equal(estadoServicio('gmail', e, {}), 'listo')
  assert.equal(estadoServicio('calendar', e, {}), 'sin_pedir')
  assert.equal(pasoActual(e, {}), 'listo')
  assert.deepEqual(avisosAntes(e, ['calendar.leer', 'gmail.leer']), ['Google mostrará «app no verificada».'], 'el aviso va antes de abrir el navegador')
  assert.equal(normalizarEstado({ ...EJEMPLO, verificacion: { modo: 'prueba' } }).modoPrueba, true)
  // El v1 no le presta la conexión al chat: sin la señal aditiva, la pantalla no promete «pruébalo en el chat».
  assert.equal(e.agente, false)
  assert.equal(normalizarEstado({ ...EJEMPLO, agente: { disponible: true } }).agente, true)
  // Forma exacta que manda el daemon desde el 18 dic (google/conexion.ts › estado().agente): el chat ya lee.
  assert.equal(normalizarEstado({ ...EJEMPLO, agente: { disponible: true, servicios: ['gmail'] } }).agente, true)
  assert.equal(normalizarEstado({ ...EJEMPLO, agente: { disponible: false, servicios: [] } }).agente, false)
})

test('ninguna conexión por clic: concedido sin prueba en verde nunca es «listo»', () => {
  const base = { cliente: 'editor', cuenta: 'a@example.com', permisos: [{ id: 'calendar.leer', concedido: true, estado: 'conectado' }], servicios: { calendar: { estado: 'conectado', ultimaPrueba: null } }, pendiente: null }
  const e = normalizarEstado(base)
  assert.equal(pasoActual(e, {}), 'comprobando')
  assert.equal(pasoActual(e, { calendar: { estado: 'probando' } }), 'comprobando')
  const fallo: Prueba = { estado: 'hecha', prueba: { ok: false, en: null, error: { code: 'api_disabled' } } }
  assert.equal(pasoActual(e, { calendar: fallo }), 'comprobando')
  assert.equal(estadoServicio('calendar', e, { calendar: fallo }), 'fallo')
  const ok: Prueba = { estado: 'hecha', prueba: { ok: true, en: null, resumen: { servicio: 'calendar', calendarios: 2, eventosProximos7d: 5 } } }
  assert.equal(pasoActual(e, { calendar: ok }), 'listo')
  // Con un permiso abierto en Google, el paso es esperar, aunque ya haya otro concedido.
  assert.equal(pasoActual(normalizarEstado({ ...base, pendiente: { id: 'gf_1', desde: '2026-12-16T10:00:00Z', permisos: ['gmail.leer'] } }), { calendar: ok }), 'esperando')
  // Sin cliente y sin nada concedido: primero la app propia.
  assert.equal(pasoActual(normalizarEstado({ cliente: 'falta' }), {}), 'app')
  assert.equal(pasoActual(normalizarEstado({ cliente: 'propio' }), {}), 'elegir')
  assert.equal(pasoActual(normalizarEstado({ disponible: false }), {}), 'no_disponible')
})

test('acceso parcial: lo pedido que Google no dio es «no concedido», no un error', () => {
  const e = normalizarEstado({ cliente: 'editor', permisos: [{ id: 'calendar.leer', concedido: true, estado: 'conectado' }, { id: 'gmail.leer', concedido: false, estado: 'scope_insuficiente' }] })
  assert.equal(estadoServicio('gmail', e, {}, ['calendar.leer', 'gmail.leer']), 'no_concedido')
  assert.equal(estadoServicio('drive', e, {}, ['calendar.leer', 'gmail.leer']), 'sin_pedir')
  // Un «no» entero en Google no es parcial: nada quedó concedido y todo sigue «sin conectar».
  const negado = normalizarEstado({ cliente: 'editor', error: { code: 'access_denied' } })
  assert.equal(estadoServicio('gmail', negado, {}, ['gmail.leer']), 'sin_pedir')
})

test('reanudación: guarda elecciones y pasos, nunca datos de Google; descarta lo viejo o raro', () => {
  const ahora = Date.UTC(2026, 11, 16)
  const txt = escribirRecorrido({ seleccion: ['gmail.leer', 'x' as never], confirmados: [], pedidos: ['gmail.leer'], appHechos: 3 }, ahora)
  assert.doesNotMatch(txt, /token|@|secret/i)
  const r = leerRecorrido(txt, ahora + 1000)!
  assert.deepEqual(r.seleccion, ['gmail.leer'])
  assert.equal(r.appHechos, 3)
  assert.equal(leerRecorrido(txt, ahora + VIGENCIA_RECORRIDO_MS + 1), null)
  assert.equal(leerRecorrido('{nada', ahora), null)
  assert.equal(leerRecorrido(JSON.stringify({ guardado: ahora, appHechos: 99 }), ahora)!.appHechos, 5)
  assert.equal(hayQueRetomar(r, normalizarEstado({ cliente: 'falta' })), true)
  assert.equal(hayQueRetomar(r, normalizarEstado({ cliente: 'editor', permisos: [{ id: 'gmail.leer', concedido: true, estado: 'conectado' }] })), false)
})

test('errores: cada código del contrato tiene su texto propio y su acción', () => {
  const codigos = ['access_denied', 'admin_policy_enforced', 'org_internal', 'invalid_grant', 'api_disabled', 'redirect_uri_mismatch', 'sin_red', 'tiempo_agotado', 'scope_insuficiente', 'credencial_invalida', 'ya_en_curso', 'cuenta_incorrecta', 'sin_cliente', 'solo_persona', 'permiso_invalido', 'cuota', 'no_conectado', 'google']
  const generico = explicarError({ code: 'zzz' })!.titulo
  for (const code of codigos) {
    const e = explicarError({ code })!
    assert.notEqual(e.titulo, generico, `${code} tiene texto propio`)
    assert.doesNotMatch(`${e.titulo} ${e.detalle}`.replace(/«[^»]*»/g, ''), /_|Error \d|undefined/, `${code} sin jerga`)
  }
  const api = explicarError({ code: 'api_disabled', api: 'gmail', proyecto: 'mi-cerebro-123' })!
  assert.equal(api.accion.tipo, 'abrir')
  assert.equal(api.accion.tipo === 'abrir' && api.accion.url, 'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com&project=mi-cerebro-123')
  assert.doesNotMatch(urlEncenderApi('x', 'a/../b'), /project=/, 'un proyecto raro no entra a la URL')
  assert.equal(explicarError(null), null)
  assert.deepEqual(normalizarError({ error: 'Tu Arbrain local no responde.', code: 'sin_daemon' }), { code: 'sin_servidor', detalle: null, api: null, proyecto: null })
})

test('rutas Next → daemon: lista cerrada, confirmar solo en conectar y credencial, nunca { ruta } desde la web', () => {
  assert.deepEqual(Object.entries(ACCIONES_GOOGLE).filter(([, d]) => d.confirmar).map(([k]) => k).sort(), ['conectar', 'credencial'])
  assert.equal(esAccionGoogle('borrar'), false)
  assert.equal(esAccionGoogle('toString'), false)
  assert.deepEqual(cuerpoGoogle('credencial', { ruta: '/etc/passwd' }), { ok: false, code: 'credencial_invalida' })
  assert.deepEqual(cuerpoGoogle('credencial', { json: '{}', ruta: '/x' }), { ok: true, cuerpo: { json: '{}' } })
  assert.deepEqual(cuerpoGoogle('conectar', { permisos: ['gmail.leer', 'gmail.send'] }), { ok: false, code: 'permiso_invalido' })
  assert.deepEqual(cuerpoGoogle('conectar', { permisos: ['gmail.leer', 'gmail.leer'] }), { ok: true, cuerpo: { permisos: ['gmail.leer'] } })
  assert.deepEqual(cuerpoGoogle('probar', { servicio: 'fotos' }), { ok: false, code: 'no_conectado' })
  assert.deepEqual(cuerpoGoogle('desconectar', {}), { ok: true, cuerpo: {} })
  const ruta = readFileSync(new URL('../../src/app/api/google/[accion]/route.ts', import.meta.url), 'utf8')
  assert.match(ruta, /soloAppCliente\(request, metodo === 'POST'\)/, 'solo la app y con origen propio al escribir')
})

test('archivo de la llave: solo «App de escritorio» de Google', () => {
  const ok = JSON.stringify({ installed: { client_id: '123-abc.apps.googleusercontent.com', project_id: 'mi-cerebro', client_secret: 'x' } })
  assert.deepEqual(revisarArchivoLlave('client_secret_1.json', ok), { ok: true, proyecto: 'mi-cerebro' })
  assert.deepEqual(revisarArchivoLlave('client_secret_1.json', JSON.stringify({ web: {} })), { ok: false, code: 'redirect_uri_mismatch' })
  assert.deepEqual(revisarArchivoLlave('client_secret_1.json', JSON.stringify({ type: 'service_account' })), { ok: false, code: 'credencial_invalida' })
  assert.deepEqual(revisarArchivoLlave('foto.png', ok), { ok: false, code: 'credencial_invalida' })
})

test('cliente: solo abre accounts.google.com, 404 = versión sin Google, errores con su código', async () => {
  const resp = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })
  const llamadas: Array<[string, RequestInit | undefined]> = []
  const hacer = (r: () => Response) => crearCliente(async (u, i) => { llamadas.push([u, i]); return r() })
  await assert.rejects(hacer(() => resp(202, { url: 'https://evil.example/o/oauth2' })).conectar(['gmail.leer']), /google/)
  assert.deepEqual(await hacer(() => resp(202, { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })).conectar(['gmail.leer']), { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' })
  assert.deepEqual(await hacer(() => resp(200, { url: null, yaConcedidos: ['gmail.leer'] })).conectar(['gmail.leer']), { url: null })
  assert.equal(llamadas.at(-1)![0], '/api/google/conectar')
  assert.equal((await hacer(() => resp(404, {})).estado()).disponible, false)
  await assert.rejects(hacer(() => resp(409, { ok: false, code: 'ya_en_curso' })).conectar(['gmail.leer']), /ya_en_curso/)
  const p = await hacer(() => resp(200, { ok: false, servicio: 'gmail', code: 'api_disabled', api: 'gmail.googleapis.com', proyecto: 'mi-cerebro' })).probar('gmail')
  assert.ok(!p.ok && p.error.code === 'api_disabled' && p.error.proyecto === 'mi-cerebro')
  const bien = await hacer(() => resp(200, { ok: true, servicio: 'drive', resumen: { archivosVisibles: 0, alcance: 'archivos' } })).probar('drive')
  assert.deepEqual(bien, { ok: true, en: null, resumen: { servicio: 'drive', archivosVisibles: 0, alcance: 'archivos' } })
})

test('la sección vive en Ajustes del cliente y la pantalla no declara conexión sin prueba', async () => {
  const sec = readFileSync(new URL('../../src/features/configuracion/secciones.ts', import.meta.url), 'utf8')
  assert.match(sec, /'maquinas', 'google',/)
  const ui = readFileSync(new URL('../../src/features/google/SeccionGoogle.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ui, /iframe|webview/i, 'Google se abre en el navegador del sistema')
  assert.match(ui, /pasoActual\(estado, locales\)/)
  assert.doesNotMatch(ui, /#(?!747775|1F1F1F|F8F9FA|8E918F|131314|E3E3E3|1F1F20|EA4335|4285F4|FBBC05|34A853)[0-9A-Fa-f]{6}\b/, 'colores solo del tema, salvo el botón oficial de Google')
})
