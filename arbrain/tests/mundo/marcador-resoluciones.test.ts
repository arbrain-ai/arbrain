// La rutina de resoluciones del marcador (etapa 2 del modelo del mundo, CONTRATO etapa 2 §4): con la API de Polymarket
// simulada, fechas falsas y un laboratorio temporal con su propio git (nunca el real). Lo que se prueba: antes de su fecha no
// consulta ni escribe; resuelto limpio escribe solo su línea con un commit solo de RESOLUCIONES.csv; sin resolver no escribe;
// criterio distinto se anota para revisión sin adivinar; es idempotente; y NUNCA escribe PREDICCIONES.csv.
import { test, mock, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  aplicarResoluciones, camposCsv, cierreDe, correr, diferenciasDeCriterio, escribirEnLab, fechaDe, interpretarMercado, leerResoluciones, urlMercado, yaPaso,
} from '../../scripts/mundo/resoluciones-lib.mjs'

const RAIZ_PRUEBAS = fs.mkdtempSync(path.join(tmpdir(), 'marcador-resoluciones-'))
const API = 'http://polymarket.falso'

before(() => {
  // git de prueba sin la configuración de quien corre (firmas, ganchos globales) y con identidad propia.
  const vacio = path.join(RAIZ_PRUEBAS, 'gitconfig-vacio')
  fs.writeFileSync(vacio, '')
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: vacio, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Prueba', GIT_AUTHOR_EMAIL: 'prueba@ejemplo.invalid', GIT_COMMITTER_NAME: 'Prueba', GIT_COMMITTER_EMAIL: 'prueba@ejemplo.invalid',
  })
})
after(() => fs.rmSync(RAIZ_PRUEBAS, { recursive: true, force: true }))

type Pregunta = { id: string; pregunta_es: string; pregunta_original: string; fecha_resolucion: string; criterio_original: string; market_slug: string; cierre_mercado_utc?: string }
const P = (id: string, fecha: string, cierre?: string): Pregunta => ({
  id, pregunta_es: `¿Pasa ${id}?`, pregunta_original: `Will ${id} happen by ${fecha}?`, fecha_resolucion: fecha,
  criterio_original: `This market will resolve to “Yes” if ${id} happens by the listed date, 11:59 PM ET.  Otherwise, “No”.\n\nThe resolution source is a consensus of credible reporting.`,
  market_slug: `${id.toLowerCase()}-by-${fecha}`, ...(cierre ? { cierre_mercado_utc: cierre } : {}),
})
const PREGUNTAS = [P('P01', '2026-12-31', '2026-12-31T20:29:00Z'), P('P02', '2026-12-31', '2027-01-01T04:59:00Z'), P('P03', '2027-03-31', '2027-04-01T03:59:00Z')]
const PRED = 'id,pregunta,mercado,modelo_directo,simulacion\nP01,"¿Pasa P01, sí?",0.785,0.806,0.7857\nP02,¿Pasa P02?,0.161,0.092,0.0714\nP03,¿Pasa P03?,0.41,0.184,0.0714\n'
const RES = 'id,resultado,fecha,fuente\nP01,,,https://polymarket.com/event/p01\nP02,,,https://polymarket.com/event/p02\nP03,,,https://polymarket.com/event/p03\n'

type Mercado = Record<string, unknown>
const mercado = (q: Pregunta, o: { closed?: boolean; uma?: string | null; precios?: [string, string]; description?: string; question?: string; slug?: string; outcomes?: string; closedTime?: string } = {}): Mercado => ({
  slug: o.slug ?? q.market_slug, question: o.question ?? q.pregunta_original, description: o.description ?? q.criterio_original,
  outcomes: o.outcomes ?? '["Yes", "No"]', outcomePrices: JSON.stringify(o.precios ?? ['0.4', '0.6']), closed: o.closed ?? false,
  umaResolutionStatus: o.uma ?? null, closedTime: o.closedTime ?? null,
})
const resuelto = (q: Pregunta, precios: [string, string], closedTime = '2026-12-31 21:02:11+00') => mercado(q, { closed: true, uma: 'resolved', precios, closedTime })

const git = (dir: string, args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
const sha = (ruta: string) => createHash('sha256').update(fs.readFileSync(ruta)).digest('hex')

let n = 0
function labTemporal(o: { res?: string; preguntas?: Pregunta[] } = {}) {
  const dir = path.join(RAIZ_PRUEBAS, `lab-${++n}`)
  fs.mkdirSync(path.join(dir, 'motor'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'PREDICCIONES.csv'), PRED)
  fs.writeFileSync(path.join(dir, 'RESOLUCIONES.csv'), o.res ?? RES)
  fs.writeFileSync(path.join(dir, 'motor/preguntas.json'), JSON.stringify(o.preguntas ?? PREGUNTAS, null, 1))
  git(dir, ['init', '-q', '-b', 'main'])
  git(dir, ['add', '.'])
  git(dir, ['commit', '-q', '-m', 'Predicciones selladas'])
  const env = { ...process.env, ARBRAIN_MUNDO_DIR: path.join(dir, '..', `estado-${n}`), ARBRAIN_POLYMARKET_API: API } as NodeJS.ProcessEnv
  return { dir, env, revision: path.join(dir, '..', `estado-${n}`, 'marcador', 'revision.json') }
}

/** Polymarket simulado: responde por slug y anota cada consulta. */
function api(mercados: Record<string, Mercado | undefined>, llamadas: string[] = []) {
  const f = (async (url: string | URL) => {
    const u = new URL(String(url))
    llamadas.push(u.searchParams.get('slug') ?? '')
    assert.equal(u.origin, API, 'solo la API configurada')
    const m = mercados[u.searchParams.get('slug') ?? '']
    return new Response(JSON.stringify(m ? [m] : []), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { fetch: f, llamadas }
}
const porSlug = (...ms: Mercado[]) => Object.fromEntries(ms.map(m => [String(m.slug), m]))

const ANTES = new Date('2026-12-02T23:00:00Z')
const PRIMERO_ENE = new Date('2027-01-01T13:15:00Z')

test('antes de su fecha no consulta el mercado ni escribe en el laboratorio, y lo dice', async () => {
  const { dir, env, revision } = labTemporal()
  const head = git(dir, ['rev-parse', 'HEAD']), antes = sha(path.join(dir, 'RESOLUCIONES.csv'))
  const { fetch, llamadas } = api({})
  const inf = await correr({ lab: dir, env, ahora: ANTES, fetch })
  assert.deepEqual(llamadas, [])
  assert.deepEqual(inf.errores, [])
  assert.deepEqual(inf.espera, ['P01', 'P02', 'P03'])
  assert.equal(sha(path.join(dir, 'RESOLUCIONES.csv')), antes)
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head)
  assert.match(inf.lineas.join('\n'), /La siguiente cierra el 31 dic 2026 \(P01, P02\)\./)
  assert.match(inf.lineas.join('\n'), /No escribí nada\./)
  // El estado para la vista sí se guarda (fuera del laboratorio): cuándo revisó y qué espera.
  const r = JSON.parse(fs.readFileSync(revision, 'utf8'))
  assert.equal(r.revisado, ANTES.toISOString())
  assert.equal(r.preguntas.P01.estado, 'espera')
})

test('en seco no escribe nada (ni el laboratorio ni el estado) aunque haya una resolución, y dice qué escribiría', async () => {
  const { dir, env, revision } = labTemporal()
  const head = git(dir, ['rev-parse', 'HEAD']), antes = sha(path.join(dir, 'RESOLUCIONES.csv'))
  const { fetch } = api(porSlug(resuelto(PREGUNTAS[0], ['1', '0']), mercado(PREGUNTAS[1])))
  const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch, seco: true })
  assert.equal(sha(path.join(dir, 'RESOLUCIONES.csv')), antes)
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head)
  assert.equal(fs.existsSync(revision), false)
  assert.equal(inf.escritas.length, 0)
  assert.match(inf.lineas.join('\n'), /P01: SÍ .*la escribiría/)
  assert.match(inf.lineas.join('\n'), /En seco: habría escrito 1 resolución; no escribí nada\./)
})

test('resuelta en SÍ: escribe solo su línea y deja un commit local con SOLO RESOLUCIONES.csv; la abierta no se escribe', async () => {
  const { dir, env, revision } = labTemporal()
  const head = git(dir, ['rev-parse', 'HEAD'])
  const { fetch, llamadas } = api(porSlug(resuelto(PREGUNTAS[0], ['1', '0']), mercado(PREGUNTAS[1], { closed: true, uma: 'proposed' })))
  const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch })
  assert.deepEqual(inf.errores, [])
  assert.deepEqual(llamadas.sort(), ['p01-by-2026-12-31', 'p02-by-2026-12-31'], 'P03 no ha llegado a su fecha: ni se consulta')
  const lineas = fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8').split('\n')
  assert.equal(lineas[1], `P01,1,2026-12-31,${urlMercado('p01-by-2026-12-31', API)}`)
  assert.deepEqual(lineas.slice(2), RES.split('\n').slice(2), 'las demás líneas quedan byte por byte')
  // El commit: uno solo, fechado, con solo RESOLUCIONES.csv, sin tocar el remoto (no hay).
  assert.equal(git(dir, ['rev-list', '--count', `${head}..HEAD`]), '1')
  assert.equal(git(dir, ['show', '--name-only', '--format=', 'HEAD']), 'RESOLUCIONES.csv')
  assert.match(git(dir, ['log', '-1', '--format=%s']), /^Resoluciones al 1 ene 2027: P01 SÍ \(Polymarket\)$/)
  assert.match(git(dir, ['log', '-1', '--format=%b']), /PREDICCIONES\.csv no se toca/)
  assert.equal(inf.commit, git(dir, ['rev-parse', '--short', 'HEAD']))
  assert.equal(git(dir, ['status', '--porcelain']), '')
  const r = JSON.parse(fs.readFileSync(revision, 'utf8'))
  assert.equal(r.preguntas.P01.estado, 'escrita')
  assert.equal(r.preguntas.P02.estado, 'abierta')
  assert.match(r.preguntas.P02.detalle, /esperando la resolución oficial \(UMA: proposed\)/)
  assert.equal(r.preguntas.P03.estado, 'espera')
})

test('idempotente: la segunda corrida no consulta lo ya resuelto, no reescribe ni hace otro commit', async () => {
  const { dir, env } = labTemporal()
  const mercados = porSlug(resuelto(PREGUNTAS[0], ['1', '0']), resuelto(PREGUNTAS[1], ['0', '1'], '2027-01-01 06:00:03+00'))
  await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: api(mercados).fetch })
  const head = git(dir, ['rev-parse', 'HEAD']), escrito = fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8')
  assert.match(escrito, /^P02,0,2027-01-01,/m)
  // Aunque el mercado dijera otra cosa después, lo escrito no se toca.
  const { fetch, llamadas } = api(porSlug(resuelto(PREGUNTAS[0], ['0', '1']), resuelto(PREGUNTAS[1], ['1', '0'])))
  const inf = await correr({ lab: dir, env, ahora: new Date('2027-01-05T13:15:00Z'), fetch })
  assert.deepEqual(llamadas, [])
  assert.deepEqual(inf.yaResueltas, ['P01', 'P02'])
  assert.equal(fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8'), escrito)
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head)
})

test('si el criterio del mercado no es el sellado, no adivina: lo anota para revisión y no escribe', async () => {
  const q = PREGUNTAS[0]
  const casos: Array<[string, Mercado]> = [
    ['criterio', mercado(q, { closed: true, uma: 'resolved', precios: ['1', '0'], description: `${q.criterio_original}\n\nUpdate: ceasefire violations by proxies also count.` })],
    ['título', mercado(q, { closed: true, uma: 'resolved', precios: ['1', '0'], question: 'Will something else happen?' })],
    ['salidas', mercado(q, { closed: true, uma: 'resolved', precios: ['1', '0'], outcomes: '["No", "Yes"]' })],
  ]
  for (const [que, m] of casos) {
    const { dir, env, revision } = labTemporal()
    const head = git(dir, ['rev-parse', 'HEAD']), antes = sha(path.join(dir, 'RESOLUCIONES.csv'))
    const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: api(porSlug(m, mercado(PREGUNTAS[1]))).fetch })
    assert.equal(sha(path.join(dir, 'RESOLUCIONES.csv')), antes, que)
    assert.equal(git(dir, ['rev-parse', 'HEAD']), head, que)
    assert.deepEqual(inf.revisar.map(r => r.id), ['P01'], que)
    const r = JSON.parse(fs.readFileSync(revision, 'utf8'))
    assert.equal(r.preguntas.P01.estado, 'revisar', que)
    assert.match(r.preguntas.P01.detalle, /No lo califico solo/, que)
    assert.match(inf.lineas.join('\n'), /P01: PARA REVISAR A MANO/, que)
  }
  // Espacios y comillas tipográficas distintas no son un criterio distinto.
  assert.deepEqual(diferenciasDeCriterio(mercado(q, { description: q.criterio_original.replace(/“|”/g, '"').replace(/  +/g, ' ') }), q), [])
})

test('resoluciones raras: 50-50 es «anulada»; precios que no son sí ni no, o un mercado que no aparece, van a revisión', async () => {
  const { dir, env } = labTemporal()
  const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: api(porSlug(resuelto(PREGUNTAS[0], ['0.5', '0.5']), resuelto(PREGUNTAS[1], ['0.7', '0.3']))).fetch })
  assert.match(fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8'), /^P01,anulada,2026-12-31,/m)
  assert.match(fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8'), /^P02,,,/m)
  assert.deepEqual(inf.revisar.map(r => r.id), ['P02'])
  assert.match(git(dir, ['log', '-1', '--format=%s']), /P01 anulada/)
  const otro = labTemporal()
  const sinMercado = await correr({ lab: otro.dir, env: otro.env, ahora: PRIMERO_ENE, fetch: api({}).fetch })
  assert.deepEqual(sinMercado.revisar.map(r => r.id), ['P01', 'P02'])
  assert.match(sinMercado.revisar[0].detalle, /no devolvió el mercado/)
})

test('sin red no escribe nada y sale con error (la rutina lo marca como fallida)', async () => {
  const { dir, env, revision } = labTemporal()
  const antes = sha(path.join(dir, 'RESOLUCIONES.csv'))
  const caida = (async () => { throw new Error('getaddrinfo ENOTFOUND') }) as typeof fetch
  const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: caida })
  assert.equal(inf.errores.length, 2)
  assert.equal(sha(path.join(dir, 'RESOLUCIONES.csv')), antes)
  assert.equal(JSON.parse(fs.readFileSync(revision, 'utf8')).preguntas.P01.estado, 'error')
})

test('con cambios sin commit en RESOLUCIONES.csv no escribe encima', async () => {
  const { dir, env } = labTemporal()
  const ajeno = RES.replace('P03,,,', 'P03,1,2027-03-31,')
  fs.writeFileSync(path.join(dir, 'RESOLUCIONES.csv'), ajeno)
  const head = git(dir, ['rev-parse', 'HEAD'])
  const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: api(porSlug(resuelto(PREGUNTAS[0], ['1', '0']), mercado(PREGUNTAS[1]))).fetch })
  assert.match(inf.errores.join(' '), /cambios sin commit/)
  assert.equal(fs.readFileSync(path.join(dir, 'RESOLUCIONES.csv'), 'utf8'), ajeno)
  assert.equal(git(dir, ['rev-parse', 'HEAD']), head)
})

test('NUNCA escribe PREDICCIONES.csv: la única puerta rechaza cualquier otro archivo y una corrida completa no lo toca', async () => {
  const { dir, env } = labTemporal()
  const pred = path.join(dir, 'PREDICCIONES.csv')
  const shaPred = sha(pred)
  // 1) La puerta.
  for (const nombre of ['PREDICCIONES.csv', './PREDICCIONES.csv', 'motor/../PREDICCIONES.csv', 'motor/preguntas.json', '../RESOLUCIONES.csv']) {
    assert.throws(() => escribirEnLab(dir, nombre, 'id\n'), /solo escribe RESOLUCIONES\.csv/, nombre)
  }
  // 2) Una trampa en cada forma de escribir de node:fs: si algo apunta a PREDICCIONES.csv, queda registrado y falla.
  const violaciones: string[] = []
  const vigila = (destino: unknown) => { if (path.basename(String(destino)) === 'PREDICCIONES.csv') violaciones.push(String(destino)) }
  const escribe = (a: unknown[]) => { const f = a[1]; return typeof f === 'string' ? /[wa+]/.test(f) : typeof f === 'number' ? (f & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) !== 0 : false }
  type Obj = Record<string, (...a: unknown[]) => unknown>
  const trampas: Array<[Obj, string, number, ((a: unknown[]) => boolean)?]> = [
    [fs as unknown as Obj, 'writeFileSync', 0], [fs as unknown as Obj, 'appendFileSync', 0], [fs as unknown as Obj, 'renameSync', 1],
    [fs as unknown as Obj, 'copyFileSync', 1], [fs as unknown as Obj, 'unlinkSync', 0], [fs as unknown as Obj, 'rmSync', 0],
    [fs as unknown as Obj, 'truncateSync', 0], [fs as unknown as Obj, 'openSync', 0, escribe], [fs.promises as unknown as Obj, 'writeFile', 0],
  ]
  const espias = trampas.map(([obj, nombre, i, si]) => {
    const orig = obj[nombre]
    return mock.method(obj, nombre, (...a: unknown[]) => { if (!si || si(a)) vigila(a[i]); return Reflect.apply(orig, obj, a) })
  })
  try {
    // La trampa funciona: escribir PREDICCIONES.csv (con su mismo contenido) queda registrado.
    fs.writeFileSync(pred, fs.readFileSync(pred))
    assert.ok(violaciones.length > 0 && violaciones.every(v => v === pred), 'la trampa debe atrapar una escritura a PREDICCIONES.csv')
    violaciones.length = 0
    // Una corrida que SÍ escribe y hace commit (las dos resuelven) no lo toca.
    const inf = await correr({ lab: dir, env, ahora: PRIMERO_ENE, fetch: api(porSlug(resuelto(PREGUNTAS[0], ['1', '0']), resuelto(PREGUNTAS[1], ['0', '1']))).fetch })
    assert.equal(inf.escritas.length, 2)
    assert.deepEqual(violaciones, [], 'la rutina intentó escribir PREDICCIONES.csv')
  } finally { for (const e of espias) e.mock.restore() }
  assert.equal(sha(pred), shaPred)
  assert.equal(git(dir, ['log', '--format=%s', '--', 'PREDICCIONES.csv']), 'Predicciones selladas', 'ningún commit nuevo toca PREDICCIONES.csv')
})

test('--antes revisa también lo que no llega a su fecha (un mercado puede resolver antes)', async () => {
  const { dir, env } = labTemporal()
  const { fetch, llamadas } = api(porSlug(mercado(PREGUNTAS[0]), mercado(PREGUNTAS[1]), resuelto(PREGUNTAS[2], ['1', '0'], '2027-01-20 15:00:00+00')))
  const inf = await correr({ lab: dir, env, ahora: ANTES, fetch, antes: true })
  assert.equal(llamadas.length, 3)
  assert.deepEqual(inf.escritas.map(e => [e.id, e.resultado, e.fecha]), [['P03', '1', '2027-01-20']])
})

test('el CLI: --seco sobre un laboratorio de ARBRAIN_MUNDO_LAB antes de las fechas no escribe nada, lo dice y sale con 0', () => {
  const { dir, env, revision } = labTemporal()
  const antes = sha(path.join(dir, 'RESOLUCIONES.csv'))
  const salida = execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/mundo/resoluciones.mjs'), '--seco', '--ahora', ANTES.toISOString()], { env: { ...env, ARBRAIN_MUNDO_LAB: dir }, encoding: 'utf8' })
  assert.match(salida, /en seco: no escribo nada/)
  assert.match(salida, /En seco: no escribí nada\./)
  assert.equal(sha(path.join(dir, 'RESOLUCIONES.csv')), antes)
  assert.equal(fs.existsSync(revision), false)
  assert.throws(() => execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/mundo/resoluciones.mjs'), '--borrar'], { env: { ...env, ARBRAIN_MUNDO_LAB: dir }, stdio: 'ignore' }), 'una opción desconocida no corre nada')
})

test('aplicarResoluciones: solo la línea vacía de cada id; respeta CRLF, comillas, columnas extra y lo ya resuelto', () => {
  const t = 'id,resultado,fecha,fuente,nota\r\nP01,,,u1,"a, b"\r\nP02,0,2026-12-31,u2,\r\nP03,,,u3,x\r\n'
  const out = aplicarResoluciones(t, [
    { id: 'P01', resultado: '1', fecha: '2026-12-31', fuente: 'https://api/x?slug=a,b' },
    { id: 'P02', resultado: '1', fecha: '2027-01-01', fuente: 'otra' },
    { id: 'P09', resultado: '0', fecha: '2027-06-30', fuente: 'u9' },
  ])
  assert.equal(out, 'id,resultado,fecha,fuente,nota\r\nP01,1,2026-12-31,"https://api/x?slug=a,b","a, b"\r\nP02,0,2026-12-31,u2,\r\nP03,,,u3,x\r\nP09,0,2027-06-30,u9,\r\n')
  assert.deepEqual(camposCsv(out.split('\r\n')[1]), ['P01', '1', '2026-12-31', 'https://api/x?slug=a,b', 'a, b'])
  assert.equal(leerResoluciones(out).get('P02'), '0')
  assert.throws(() => aplicarResoluciones('id,valor\nP01,\n', []), /no tiene las columnas/)
})

test('el mercado: cuándo llega una pregunta a su fecha, qué cuenta como resuelto y la fecha de cierre', () => {
  const p01 = PREGUNTAS[0]
  assert.equal(cierreDe(p01).toISOString(), '2026-12-31T20:29:00.000Z')
  assert.equal(yaPaso(p01, new Date('2026-12-31T20:28:59Z')), false)
  assert.equal(yaPaso(p01, new Date('2026-12-31T20:29:00Z')), true)
  assert.equal(cierreDe({ fecha_resolucion: '2027-03-31' }).toISOString(), '2027-04-01T05:00:00.000Z', 'sin cierre: después de las 11:59 PM de Nueva York')
  assert.equal(interpretarMercado(mercado(p01), p01).estado, 'abierto')
  assert.equal(interpretarMercado(mercado(p01, { closed: true, uma: null, precios: ['1', '0'] }), p01).estado, 'abierto', 'cerrado no es resuelto')
  assert.equal(interpretarMercado(mercado(p01, { closed: false, uma: 'resolved', precios: ['1', '0'] }), p01).estado, 'abierto')
  assert.deepEqual(interpretarMercado(resuelto(p01, ['0', '1']), p01), { estado: 'resuelta', resultado: '0', fecha: '2026-12-31', detalle: 'Polymarket resolvió NO' })
  assert.equal(interpretarMercado(mercado(p01, { slug: 'otro', closed: true, uma: 'resolved', precios: ['1', '0'] }), p01).estado, 'revisar')
  assert.equal(interpretarMercado(undefined, p01).estado, 'revisar')
  assert.equal(fechaDe('2026-12-01 07:04:06.393446+00'), '2026-12-01')
  assert.equal(fechaDe('2027-04-01T03:59:00Z'), '2027-04-01')
  assert.equal(fechaDe(''), null)
  assert.equal(urlMercado('a b', 'https://x'), 'https://x/markets?slug=a%20b')
})
