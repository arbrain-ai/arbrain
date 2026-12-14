// El juego del modelo del mundo con la herramienta `mapa` de Levy (3 dic 2026, pendiente 4 de la etapa 2 de
// docs/builds/2026-12-02-modelo-del-mundo). Las dos orillas y el lazo completo:
//   · contrato: las órdenes del juego del servidor (cabina/mapa.ts) son las de control.ts › OrdenJuego;
//   · el índice unido: la fase 1 y los motores v2/v3, con los mismos números y títulos en el servidor (mapa-partidas.ts) y en
//     la app (partida-globo.ts › unirIndices);
//   · una partida del motor v3 (formato arbrain-mundo-partida/1) se convierte y se reproduce paso a paso;
//   · lazo: la herramienta REAL del servidor (ejecutarCabina) deja cada orden en el bus REAL, la app REAL (bus.ts › atenderMapa)
//     la aplica con aplicarOrdenJuego sobre un globo simulado cuyo reproductor carga la partida v3 de verdad, y Levy recibe lo
//     que la app confirmó.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const mem = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 }
g.sessionStorage = g.localStorage

import { CAPAS, registrarMapa, _reiniciarRegistro, _fijarLectorIndice, type CapaMundo, type EstadoMapa, type JuegoMontado, type MapaMontado } from '../../src/features/mundo/control'
import * as P from '../../src/features/mundo/partida'
import { desdeGlobo, unirIndices } from '../../src/features/mundo/partida-globo'

const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8')

// ── Un DIR_MUNDO de juguete: fase 1 (2 partidas), motor v3 (2 corridas; la nueva es una partida v3 completa) ─────────────

const V3 = 'v3-mundo-20261203-1538-v3-768d-p01'
const V3_VIEJA = 'v3-mundo-20261203-1526-v3-d320-p01'
const sede = (nombre: string, lon: number, lat: number) => ({ nombre, lon, lat, origen: 'sede del actor (motores/v3.json → sedes)' })
const lugarModelo = (nombre: string, lon: number, lat: number) => ({ nombre, lon, lat, origen: 'árbitro (coordenada del modelo, sin verificar)' })
/** Una partida del motor v3 con cada tipo de paso que escribe globo.ts. */
function partidaV3(id = V3, corrida = '20261203-1538-v3-768d') {
  const turno = (n: number, desde: string, hasta: string) => ({
    id: `t${n}`, desde, hasta, texto: `del ${desde} al ${hasta}`, estado_del_tablero: `Tablero del turno ${n}.`, dados: { semilla: 'x', valores: [80, 24] }, pagos: {}, estado_interno: {},
    pasos: [
      { n: 1, tipo: 'declaracion', decide: 'jugador', quien: 'china', a: 'todos', texto: 'China se opone a la venta de armas a Taiwán. Esperamos estabilidad.', fecha: desde },
      { n: 2, tipo: 'mensaje', decide: 'jugador', quien: 'china', a: 'eeuu', texto: 'Prorroguemos la tregua.', fecha: desde, privado: true },
      { n: 3, tipo: 'mensaje', decide: 'jugador', quien: 'eeuu', a: 'china', texto: 'Hablemos en Doral.', fecha: desde, privado: true },
      { n: 4, tipo: 'accion', decide: 'jugador', quien: 'china', id: 'china.d1', texto: 'Ofrecer un memorándum comercial.', clase: 'accion', cuando: 'Antes del 20 dic', condicion: 'Que EE.UU. pause la venta', fecha: null },
      { n: 5, tipo: 'accion', decide: 'jugador', quien: 'china', id: 'china.d2', texto: 'No hacer ejercicios con nombre.', clase: 'abstencion', cuando: 'Todo el trimestre', condicion: '', fecha: null },
      { n: 6, tipo: 'ejecucion', decide: 'dado', quien: 'china', id: 'china.d1', texto: 'Ofrecer un memorándum comercial.', clase: 'accion', p: 0.3, dado: 'D1', valor: 80, ocurre: false, resultado: 'falla', consecuencia: 'Sin memorándum.', dependeDe: [], fecha: null, lugar: lugarModelo('Pekín', 116.4, 39.9) },
      { n: 7, tipo: 'ejecucion', decide: 'jugador', quien: 'eeuu', id: 'eeuu.d2', texto: 'No anunciar aranceles nuevos.', clase: 'abstencion', p: 1, dado: null, valor: null, ocurre: true, resultado: 'ejecuta', consecuencia: '', dependeDe: [], fecha: null, lugar: null },
      { n: 8, tipo: 'evento', decide: 'dado', quien: 'Hutíes (no jugador)', id: 'm1', texto: 'Los hutíes atacan cerca de Yanbu.', clase: 'evento', p: 0.4, dado: 'D23', valor: 24, ocurre: true, resultado: 'ocurre', consecuencia: 'Sube el riesgo.', dependeDe: [], fecha: `${desde.slice(0, 8)}17`, lugar: lugarModelo('Mar Rojo, cerca de Yanbu', 38.06, 24.09) },
      { n: 9, tipo: 'cronologia', decide: 'arbitro', quien: 'eeuu', jugador: 'eeuu', texto: 'Washington no responde y la pausa sigue.', fecha: `${desde.slice(0, 8)}20`, por: ['eeuu.d1'], lugar: lugarModelo('Washington', -77.03, 38.9) },
      { n: 10, tipo: 'estado', decide: 'arbitro', quien: 'arbitro', texto: `Al cierre del turno ${n}, la tregua sigue sin prórroga.` },
      { n: 11, tipo: 'resolucion', decide: 'arbitro', quien: 'arbitro', pregunta: 'P01', estado: n === 1 ? 'SI' : 'SI', texto: 'Sigue el alto el fuego.', fecha: hasta, por: [], porDefecto: true },
      { n: 12, tipo: 'resolucion', decide: 'arbitro', quien: 'arbitro', pregunta: 'P02', estado: 'ABIERTA', texto: 'Sin fecha todavía.', fecha: null, por: [] },
    ],
  })
  return {
    formato: 'arbrain-mundo-partida/1', id, origen: 'motor-v3', proposito: 'prueba', nota: 'CORRIDA DE PRUEBA', titulo: 'Motor v3 · mundo completo (2 preguntas, 2 actores) · partida 1',
    corrida, partida: 1, condicion: { clave: 'v3' }, desde: '2026-12-03', hasta: '2027-03-31',
    actores: [{ id: 'china', nombre: 'China', clase: 'emperador', sede: sede('Pekín', 116.4074, 39.9042), jugador: true }, { id: 'eeuu', nombre: 'Estados Unidos', clase: 'emperador', sede: sede('Washington', -77.0369, 38.9072), jugador: true }],
    turnos: [turno(1, '2026-12-03', '2026-12-31'), turno(2, '2027-01-01', '2027-03-31')],
    preguntas: [{ id: 'P01', texto: '¿Sigue el alto el fuego Israel–Irán hasta el 31 dic 2026?', fechaResolucion: '2026-12-31', mercado: 0.78 }, { id: 'P02', texto: '¿Venezuela fija fecha electoral antes del 30 jun 2027?', fechaResolucion: '2027-06-30', mercado: 0.3 }],
    resoluciones: { P01: { estado: 'SI', turno: 't1', fecha: '2026-12-31', explicacion: 'Sigue.' }, P02: { estado: 'ABIERTA', turno: null, fecha: null, explicacion: '' } },
    pagos: { china: { economia: 1 }, eeuu: { economia: 2 } },
  }
}
function sembrarMundo(raiz: string) {
  const escribir = (rel: string, v: unknown) => { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), JSON.stringify(v)) }
  escribir('juego/partidas/indice.json', { version: 1, partidas: [1, 2].map(n => ({ id: `fase1-partida-0${n}`, origen: 'fase-1', numero: n, titulo: n === 1 ? 'Irán y EE.UU. pactan Ormuz vía Qatar' : 'Venezuela pone fecha', turnos: 3, desde: '2026-12-02', hasta: '2027-06-30', pasos: 200, archivo: `/api/mundo/juego/partidas/fase1-partida-0${n}.json?v=abc`, huella: 'abc' })) })
  for (const n of [1, 2]) escribir(`juego/partidas/fase1-partida-0${n}.json`, { id: `fase1-partida-0${n}`, preguntas: Array.from({ length: 14 }, (_, i) => ({ id: `P${i + 1}` })) })
  escribir('partidas/v3/indice.json', { formato: 'arbrain-mundo-partidas/1', origen: 'motor-v3', generado: '2026-12-03T16:02:58.920Z', partidas: [V3, V3_VIEJA].map(id => ({ id, origen: 'motor-v3', titulo: 'Motor v3 · mundo completo (2 preguntas, 2 actores) · partida 1', turnos: 2, desde: '2026-12-03', hasta: '2027-03-31', archivo: `${id}.json`, proposito: 'prueba', pregunta: 'mundo', corrida: id.slice(9, -4) })) })
  escribir(`partidas/v3/${V3}.json`, partidaV3())
  escribir(`partidas/v3/${V3_VIEJA}.json`, partidaV3(V3_VIEJA, '20261203-1526-v3-d320'))
}
/** Lo que la app pide por /api/mundo/<ruta> (route.ts lo sirve de DIR_MUNDO), leído del DIR_MUNDO de juguete. */
const lectorDe = (raiz: string) => async (url: string) => {
  const ruta = join(raiz, decodeURIComponent(url.replace(/^\/api\/mundo\//, '').split('?')[0]))
  return existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : null
}

// ── Contrato ─────────────────────────────────────────────────────────────────────────────────────────────────────────

test('las órdenes del juego del servidor son las de control.ts › OrdenJuego (mismos «que», mismos campos)', () => {
  const ques = (fuente: string, re: RegExp) => [...(re.exec(fuente)?.[1] ?? '').matchAll(/que: '(\w+)'/g)].map(m => m[1]).sort()
  const servidor = leer('server/src/cabina/mapa.ts'), control = leer('src/features/mundo/control.ts')
  const deControl = ques(control, /export type OrdenJuego =([\s\S]*?)\n\n/)
  assert.deepEqual(ques(servidor, /export type OrdenJuego =([\s\S]*?)\n\/\*\*/), deControl)
  assert.deepEqual(deControl, ['partida', 'pausar', 'reproducir', 'salir_partida', 'turno'])
  for (const campo of ['turno', 'paso', 'reproducir']) assert.match(/export type OrdenJuego =([\s\S]*?)\n\n/.exec(control)![1], new RegExp(`${campo}\\?`), `control: ${campo}`)
  // La app declara que sabe el juego (el servidor no se lo manda a una que no lo declare).
  assert.match(leer('src/features/cabina/panel/bus.ts'), /'mapa-juego'/)
  assert.match(leer('server/src/cabina/panel-bus.ts'), /'mapa-juego'/)
})

// ── El índice unido ──────────────────────────────────────────────────────────────────────────────────────────────────

test('índice unido: la app y el servidor dan los mismos números, ids y títulos (fase 1 + motor v3)', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'mundo-indice-'))
  try {
    sembrarMundo(raiz)
    const app = await P.leerIndicePartidas(lectorDe(raiz))
    const { listarPartidasDisco } = await import('../../server/src/cabina/mapa-partidas')
    const servidor = listarPartidasDisco(raiz)
    assert.deepEqual(app?.partidas.map(p => [p.numero, p.id, p.titulo, p.origen, p.turnos]), servidor.map(p => [p.numero, p.id, p.titulo, p.origen, p.turnos]))
    assert.deepEqual(app?.partidas.map(p => p.id), ['fase1-partida-01', 'fase1-partida-02', V3_VIEJA, V3], 'la más nueva al final')
    const v3 = app!.partidas[3]
    assert.equal(v3.archivo, `/api/mundo/partidas/v3/${V3}.json?v=20261203160258`, 'archivo absoluto con la versión del índice')
    assert.equal(v3.titulo, 'Motor v3 · mundo completo (2 preguntas, 2 actores) · partida 1 · corrida 3 dic 15:38 (prueba)')
    // Sin índice de motores, la fase 1 sola; sin nada, null.
    assert.equal(unirIndices(P.normalizarIndice({ version: 1, partidas: [] }), [])?.partidas.length, 0)
    assert.equal(unirIndices(null, [{ base: '/x', crudo: null }]), null)
    // Un archivo con ruta no se sirve (no se sale de su carpeta).
    assert.equal(unirIndices(null, [{ base: '/api/mundo/partidas/v3', crudo: { partidas: [{ id: 'malo', archivo: '../juego/x.json' }] } }]), null)
  } finally { rmSync(raiz, { recursive: true, force: true }) }
})

test('resolverIdPartida: «ultima» y «la más reciente» son la última del índice unido', async () => {
  const { resolverIdPartida } = await import('../../src/features/mundo/control')
  const l = [{ id: 'fase1-partida-01', titulo: 'a', numero: 1 }, { id: V3, titulo: 'b', numero: 2 }]
  for (const q of ['ultima', 'última', 'la última', 'la más reciente', 'Última partida']) assert.equal(resolverIdPartida(q, l), V3, q)
  assert.equal(resolverIdPartida('ultima', []), null)
})

// ── La partida v3 en el reproductor ──────────────────────────────────────────────────────────────────────────────────

/** Recorre la partida de punta a punta con la lógica del reproductor: ningún paso la tumba. */
function recorrer(pt: P.Partida) {
  let pos: P.Pos = { t: 0, p: 0 }, n = 0
  for (;;) {
    const paso = P.pasoDe(pt, pos)
    assert.ok(paso && P.describirPaso(pt, paso).length > 0, `paso ${pos.t}/${pos.p}`)
    P.focoDe(pt, pos)
    P.estadoDe(pt, pos, false)
    n++
    if (P.esUltimo(pt, pos)) return n
    pos = P.moverPaso(pt, pos, 1)
  }
}

test('una partida del motor v3 se convierte al formato del reproductor sin inventar nada', () => {
  const pt = P.normalizarPartida(partidaV3(), 7)!
  assert.ok(pt)
  assert.equal(pt.numero, 7)
  assert.equal(pt.titulo, 'Motor v3 · mundo completo (2 preguntas, 2 actores) · partida 1 · corrida 3 dic 15:38 (prueba)')
  assert.deepEqual(pt.actores.map(a => [a.id, a.corto, a.paises, a.sede?.origen]), [['china', 'China', ['CHN'], 'sede'], ['eeuu', 'EE.UU.', ['USA'], 'sede']])
  const t1 = pt.turnos[0]
  assert.deepEqual(t1.pasos.map(p => `${p.tipo}:${p.decide}:${p.actor ?? '-'}`), [
    'declaracion:jugador:china', 'declaracion:jugador:eeuu', 'acciones:jugador:china', 'evento:dado:china', 'hecho:arbitro:eeuu', 'evento:dado:-', 'hecho:arbitro:eeuu', 'cierre:arbitro:-',
  ])
  const [china, eeuu, acciones, ejecucion, sinDado, evento, cronica, cierre] = t1.pasos as [P.PasoDeclaracion, P.PasoDeclaracion, P.PasoAcciones, P.PasoEvento, P.PasoHecho, P.PasoEvento, P.PasoHecho, P.PasoCierre]
  assert.deepEqual(china.mensajes, [{ para: 'eeuu', texto: 'Prorroguemos la tregua.' }])
  assert.equal(eeuu.declaracion, '', 'quien solo mandó mensajes no tiene declaración inventada')
  assert.deepEqual(acciones.decisiones.map(d => d.accion), ['Ofrecer un memorándum comercial.', 'No hacer ejercicios con nombre.'])
  assert.deepEqual([ejecucion.p, ejecucion.dado, ejecucion.valor, ejecucion.ocurre, ejecucion.umbral, ejecucion.coherente, ejecucion.jugador?.encima], [0.3, 'D1', 80, false, 30, true, true])
  assert.equal(ejecucion.lugar?.dudoso, 'árbitro (coordenada del modelo, sin verificar)')
  assert.equal(sinDado.texto, 'No anunciar aranceles nuevos.')
  assert.deepEqual([evento.ocurre, evento.lugar?.nombre, evento.jugador], [true, 'Mar Rojo, cerca de Yanbu', undefined])
  assert.equal(cronica.lugar?.nombre, 'Washington')
  assert.equal(cierre.tablero, 'Al cierre del turno 1, la tregua sigue sin prórroga.')
  assert.deepEqual(cierre.resoluciones.map(r => [r.id, r.estado, r.venceEsteTurno, r.nuevaEsteTurno]), [['P01', 'si', true, true], ['P02', 'abierta', false, false]])
  assert.equal(pt.turnos[1].pasos.at(-1)!.tipo, 'cierre')
  assert.equal((pt.turnos[1].pasos.at(-1) as P.PasoCierre).resoluciones[0].nuevaEsteTurno, false, 'P01 salió SÍ en t1: en t2 ya no es noticia')
  assert.equal(recorrer(pt), 16)
  assert.match(P.describirPaso(pt, ejecucion), /^El dado \(D1\): Ofrecer un memorándum comercial\. · p 30 %, salió 80: no ocurre · en Pekín · le pasó por encima a China/)
  // Lo que no es partida del motor no se toca; una a medias no tumba al globo.
  assert.equal(desdeGlobo({ formato: 'otro' }), null)
  assert.equal(P.normalizarPartida({ formato: 'arbrain-mundo-partida/1', id: 'x', actores: [], turnos: [] }), null)
})

const REAL = join(process.env.ARBRAIN_MUNDO_DIR || join(homedir(), '.local/share/arbrain/mundo'), 'partidas/v3')
const realIndice = existsSync(join(REAL, 'indice.json')) ? JSON.parse(readFileSync(join(REAL, 'indice.json'), 'utf8')) as { partidas: { id: string; archivo: string }[] } : null
const realPrimera = realIndice?.partidas.find(p => existsSync(join(REAL, p.archivo)))
test('las partidas v3 reales de este equipo (si las hay) se convierten y se recorren enteras (solo lectura)', { skip: !realPrimera && 'no hay partidas v3 en este equipo' }, () => {
  const crudo = JSON.parse(readFileSync(join(REAL, realPrimera!.archivo), 'utf8'))
  const pt = P.normalizarPartida(crudo, 1)
  assert.ok(pt, realPrimera!.id)
  assert.equal(pt.turnos.length, crudo.turnos.length)
  for (const t of pt.turnos) assert.equal(t.pasos.at(-1)!.tipo, 'cierre')
  assert.ok(recorrer(pt) > 10)
})

// ── El lazo completo: la herramienta, el bus, la app y la respuesta a Levy ───────────────────────────────────────────

/** Un globo simulado con un reproductor que de verdad carga la partida (del DIR_MUNDO de juguete) y se mueve en ella. */
function globoConReproductor(raiz: string) {
  const llamadas: string[] = []
  let pt: P.Partida | null = null, pos: P.Pos = { t: 0, p: 0 }, andando = false
  const leerArchivo = lectorDe(raiz)
  const juego: JuegoMontado = {
    async cargar(id, d) {
      llamadas.push(`cargar ${id} ${d?.turno ?? '-'} ${d?.paso ?? '-'}`)
      const i = await P.leerIndicePartidas(leerArchivo)
      const e = i?.partidas.find(p => p.id === id)
      const nueva = e ? P.normalizarPartida(await leerArchivo(e.archivo), e.numero) : null
      if (!nueva) return { ok: false, detalle: `No pude leer la partida ${id}.` }
      pt = nueva; pos = P.acotar(pt, { t: (d?.turno ?? 1) - 1, p: (d?.paso ?? 1) - 1 }); andando = false
      const est = P.estadoDe(pt, pos, false)
      return { ok: true, detalle: `Partida «${pt.titulo}» cargada: turno ${est.turno} de ${est.turnos}, paso ${est.paso} de ${est.pasos}. ${P.describirPaso(pt, P.pasoDe(pt, pos))}` }
    },
    async ir(t, p) { llamadas.push(`ir ${t} ${p ?? '-'}`); if (pt) pos = P.acotar(pt, { t: t - 1, p: (p ?? 1) - 1 }) },
    reproducir() { llamadas.push('reproducir'); andando = true },
    pausar() { llamadas.push('pausar'); andando = false },
    async salir() { llamadas.push('salir'); pt = null; andando = false },
    estado: () => (pt ? P.estadoDe(pt, pos, andando) : null),
    describir: () => (pt ? P.describirPartida(P.estadoDe(pt, pos, andando), pt) : null),
  }
  const base: EstadoMapa = { donde: 'seccion', modo: '3d', anio: null, centro: { lon: 50, lat: 30 }, zoom: 2, inclinacion: 0, rumbo: 0, capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, iluminados: [], visibles: { paises: ['China'], ciudades: [] } }
  const m: MapaMontado = {
    donde: 'seccion', rango: () => [1886, 2019], lugares: () => [], volar: async () => {}, ponerAnio: async () => {}, iluminar: () => {}, capas: () => {}, modo: async () => {},
    estado: () => ({ ...base, ...(juego.estado() ? { partida: juego.estado()! } : {}) }), juego,
  }
  return { m, llamadas }
}

test('lazo completo: cada acción de la herramienta llega a la app como su orden y la app la aplica (partida v3)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapa-juego-lazo-')), raiz = mkdtempSync(join(tmpdir(), 'mundo-lazo-'))
  const ENV: Record<string, string> = {
    ARBRAIN_PANEL_DIR: dir, ARBRAIN_PANEL_AJUSTES: join(dir, 'panel-ajustes.json'), ARBRAIN_MODO_DIRECTO: join(dir, 'modo-directo.json'), ARBRAIN_MUNDO_DIR: raiz,
    ARBRAIN_EDICION: 'original', ARBRAIN_MAPA_ESPERA_MS: '4000', ARBRAIN_CABINA_SCOPE: JSON.stringify({ owner: 'prueba', account: 'default', conversationId: 'conv-juego' }),
  }
  const previo = Object.fromEntries(Object.keys(ENV).map(k => [k, process.env[k]]))
  Object.assign(process.env, ENV)
  let parar = () => {}
  try {
    sembrarMundo(raiz)
    _reiniciarRegistro()
    _fijarLectorIndice(() => P.leerIndicePartidas(lectorDe(raiz)))
    const { m, llamadas } = globoConReproductor(raiz)
    registrarMapa(m)
    const servidor = await import('../../server/src/cabina/panel-bus')
    // `tools.ts` es el daemon entero (SDK de Claude, better-sqlite3, pino): con un import literal, el chequeo de tipos de la WEB
    // (tsconfig de arbrain/, que `next build` corre en el Studio sin server/node_modules) lo seguía y el deploy web falló del 3 al
    // 6 dic. Con la ruta en una variable el chequeo no lo sigue; el tipo se declara a mano (lo vigila tests/plataforma/web-sin-daemon.test.ts).
    const rutaTools = '../../server/src/cabina/tools'
    const { ejecutarCabina } = await import(rutaTools) as { ejecutarCabina: (herramienta: string, raw: unknown) => Promise<{ text: string; error?: boolean }> }
    const { atenderMapa, SABE_BUS } = await import('../../src/features/cabina/panel/bus')
    assert.ok(SABE_BUS.includes('mapa-juego'))
    // La app: late cada 20 ms como useAtenderPanel, atiende cada comando `mapa` con atenderMapa y acusa en el siguiente latido.
    const acuses: unknown[] = [], recibidos: { id: string; orden?: unknown }[] = []
    let ocupado = false
    const latir = async () => {
      if (ocupado) return
      ocupado = true
      try {
        const { comandos } = servidor.sincronizar({ clientId: 'w-1', etiqueta: 'Arbrain en el navegador', dispositivo: 'mac', conversacion: 'conv-juego', escribio: { 'conv-juego': new Date().toISOString() }, pestanas: [], sabe: [...SABE_BUS], acuses: acuses.splice(0) as never })
        for (const c of comandos) { recibidos.push(c); const r = await atenderMapa(c); acuses.push({ comando: c.id, ...r, cerradas: [], pestanas: [] }) }
      } finally { ocupado = false }
    }
    await latir()
    const t = setInterval(() => { void latir() }, 20)
    parar = () => clearInterval(t)

    const pasos: [Record<string, unknown>, Record<string, unknown>, RegExp, string[]][] = [
      [{ accion: 'reproducir', partida: 'ultima' }, { que: 'partida', id: V3, reproducir: true }, /^Arbrain en el navegador confirmó: Partida «Motor v3 · .*corrida 3 dic 15:38 \(prueba\)» cargada: turno 1 de 2, paso 1 de 8\. China habla: .* Reproduciendo paso a paso\. Ahora: Partida «Motor v3 .* · turno 1 de 2, paso 1 de 8 · 3 dic 2026 · reproduciendo · Globo 3D/, [`cargar ${V3} - -`, 'reproducir']],
      [{ accion: 'saltar', turno: 2 }, { que: 'turno', turno: 2 }, /confirmó: Partida «Motor v3 .* · turno 2 de 2, paso 1 de 8 · 1 ene 2027 · reproduciendo · China habla/, ['ir 2 -']],
      [{ accion: 'pausar' }, { que: 'pausar' }, /confirmó: En pausa\. Partida .* turno 2 de 2, paso 1 de 8 .* en pausa/, ['pausar']],
      [{ accion: 'saltar', turno: 1, paso: 4 }, { que: 'turno', turno: 1, paso: 4 }, /turno 1 de 2, paso 4 de 8 · .* El dado \(D1\)/, ['ir 1 4']],
      [{ accion: 'seguir' }, { que: 'reproducir' }, /confirmó: Reproduciendo la partida paso a paso\. Ahora: Partida .* reproduciendo/, ['reproducir']],
      [{ accion: 'reproducir', partida: '1', turno: 3 }, { que: 'partida', id: 'fase1-partida-01', turno: 3, reproducir: true }, /NO lo hizo: No pude leer la partida fase1-partida-01/, ['cargar fase1-partida-01 3 -']],
      [{ accion: 'salir_partida' }, { que: 'salir_partida' }, /confirmó: Salí de la partida: el globo volvió a como estaba\. Ahora: Globo 3D en la sección Mundo/, ['salir']],
    ]
    for (const [raw, orden, espera, hizo] of pasos) {
      const antesL = llamadas.length, antesR = recibidos.length
      const r = await ejecutarCabina('mapa', raw)
      assert.equal(r.error, undefined, r.text)
      assert.match(r.text, espera, `${JSON.stringify(raw)} → ${r.text}`)
      assert.deepEqual(recibidos.slice(antesR).map(c => c.orden), [orden], JSON.stringify(raw))
      assert.deepEqual(llamadas.slice(antesL), hizo, JSON.stringify(raw))
    }
    // Sin partida cargada, saltar no finge.
    const r = await ejecutarCabina('mapa', { accion: 'saltar', turno: 2 })
    assert.match(r.text, /NO lo hizo: No hay partida cargada/)
  } finally {
    parar()
    for (const [k, v] of Object.entries(previo)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    rmSync(dir, { recursive: true, force: true }); rmSync(raiz, { recursive: true, force: true })
  }
})

test('sin mapa montado: reproducir abre la pestaña Mundo y carga; saltar o pausar no abren nada y lo dicen', async () => {
  const { atenderMapa } = await import('../../src/features/cabina/panel/bus')
  const hechos: string[] = []
  let montado = false
  const manos = {
    hayMapa: () => montado, esperarMapa: async () => { montado = true; return true }, aplicarOrden: async () => ({ ok: true, detalle: '', estado: null }),
    aplicarOrdenJuego: async (o: unknown) => { hechos.push(JSON.stringify(o)); return { ok: true, detalle: 'Partida cargada.', estado: null } },
    estadoMapa: () => null, abrirMundo: () => { hechos.push('abrir Mundo'); return { ok: true, abiertas: ['Mundo'], donde: 'el Panel principal', detalle: '' } }, alFrente: () => {}, mundoEnOtraVentana: () => null,
  }
  let r = await atenderMapa({ id: 'c1', orden: { que: 'turno', turno: 2 } }, manos, 50)
  assert.equal(r.ok, false); assert.match(r.detalle, /No tiene el mapa abierto, así que no hay partida cargada/)
  r = await atenderMapa({ id: 'c2', orden: { que: 'salir_partida' } }, manos, 50)
  assert.equal(r.ok, true)
  assert.deepEqual(hechos, [])
  r = await atenderMapa({ id: 'c3', orden: { que: 'partida', id: V3, turno: 2, reproducir: true } }, manos, 50)
  assert.equal(r.ok, true); assert.deepEqual(r.abiertas, ['Mundo'])
  assert.deepEqual(hechos, ['abrir Mundo', JSON.stringify({ que: 'partida', id: V3, turno: 2, reproducir: true })])
  // Una orden del juego mal formada no se aplica.
  r = await atenderMapa({ id: 'c4', orden: { que: 'turno', turno: 0 } }, manos, 50)
  assert.equal(r.ok, false); assert.match(r.detalle, /incompleta/)
})
