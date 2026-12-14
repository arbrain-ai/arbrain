import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { prepararIsla } from '../../src/features/canvas/islas/modelo'
import { ESQUEMA_RECETA } from '../../src/features/canvas/islas/receta'
import { leerFuente, type UrlsApp } from '../../src/features/canvas/islas/fuentes'
import { prepararBloque } from '../../src/features/canvas/islas/bloques/esquemas'
import { arcoCentrado, arcoOpciones, cuelloDe, palancaDelCuello, decisionDe, estadoHip, fechaCorta, perillasDe } from '../../src/features/canvas/islas/bloques/v22'
import { PINTORES } from '../../src/features/canvas/islas/bloques/pintar'
import { leerModelo, nombreEtapa, RUTA_HIPOTESIS } from '../../src/features/negocio/hipotesis'
import { RUTA_EMBUDO } from '../../src/features/negocio/embudo'

// Mapa v22 «el modelo vivo» (4 dic 2026): el cuello, qué perilla mueve qué y la decisión abierta, leídos de hipotesis.json.

const URLS: UrlsApp = { cohorte: '/c', finanzas: '/f', rutinas: '/r', trabajos: '/t', marketing: '/m', comprador: '/co', embudo: '/e', marcador: '/ml', bi: '/api/bi', bandeja: '/d', mrr: '/mrr', hipotesis: '/api/negocio/hipotesis' }
const CTX = { directo: false, cliente: false }

const EMBUDO = {
  embudos: [{ id: 'Daniel', nombre: 'Tu show' }, { id: 'SFC', nombre: 'SaaS Factory' }],
  etapas: [
    { id: 'daniel.adquisicion', embudo: 'Daniel', etapa: 'Adquisición', nombre: 'Tu show', cuello: { es: true } },
    { id: 'lt.adquisicion', embudo: 'SFC', etapa: 'Adquisición', nombre: 'Atraer', cuello: { es: false } },
  ],
}
const HIP = {
  esquema: 'arbrain.hipotesis/v1',
  cuello: { etapa: 'daniel.adquisicion', texto: 'Tu show: sin video largo.', fecha: '2026-12-04', evidencia: 'YouTube' },
  hipotesis: [
    { id: 'a', perilla: 'daniel.adquisicion', mueve: 'lt.adquisicion', texto: 'Más largos, más altas.', estado: 'sin probar', fecha: '2026-12-04' },
    { id: 'b', perilla: 'lt.adquisicion', mueve: 'meta', texto: 'Un evento vende.', estado: 'probada', fecha: '2026-02-16' },
    { id: 'c', perilla: 'x.y', mueve: 'meta', texto: 'Rota.', estado: 'casi', fecha: 'ayer' },
  ],
  abiertas: [{ id: 'cinco-juegos', pregunta: '¿Qué juego?', estado: 'abierta', elegida: null, fecha: '2026-12-04', cita: 'sin papel',
    opciones: [{ id: 'instalador', nombre: 'Instalador', texto: 'La agencia.' }, { id: 'escuela', nombre: 'Escuela' }] }],
}

test('modelo · nombres de etapa como el snapshot; estado inválido se dice; fecha rota = sin fecha', () => {
  assert.equal(nombreEtapa(EMBUDO, 'daniel.adquisicion'), 'Tu show · Adquisición', 'nunca «Tu show · Tu show»')
  assert.equal(nombreEtapa(EMBUDO, 'lt.adquisicion'), 'SaaS Factory · Atraer')
  assert.equal(nombreEtapa(EMBUDO, 'meta'), 'la meta')
  assert.equal(nombreEtapa(EMBUDO, 'no.existe'), 'no.existe')
  const m = leerModelo(HIP, EMBUDO)
  assert.ok(m.ok)
  if (!m.ok) return
  assert.equal(m.modelo.cuello?.nombre, 'Tu show · Adquisición')
  assert.equal(m.modelo.hipotesis[2].estado, null)
  assert.equal(m.modelo.hipotesis[2].fecha, null)
  assert.ok(m.modelo.avisos.some(a => a.includes('estado inválido «casi»')))
  assert.deepEqual(m.modelo.avisos.filter(a => a.includes('otro cuello')), [], 'el embudo marca el mismo cuello')
  const otro = leerModelo({ ...HIP, cuello: { ...HIP.cuello, etapa: 'lt.adquisicion' } }, EMBUDO)
  assert.ok(otro.ok && otro.modelo.avisos.some(a => a === 'embudo.json marca otro cuello: Tu show · Adquisición.'))
  assert.equal(leerModelo({ esquema: 'otro' }, EMBUDO).ok, false)
  // «decidida» sin opción válida no se da por firmada
  const falsa = leerModelo({ ...HIP, abiertas: [{ ...HIP.abiertas[0], estado: 'decidida', elegida: 'medio' }] }, EMBUDO)
  assert.ok(falsa.ok && falsa.modelo.abiertas[0].estado === 'abierta' && falsa.modelo.abiertas[0].elegida === null)
  const firmada = leerModelo({ ...HIP, abiertas: [{ ...HIP.abiertas[0], estado: 'decidida', elegida: 'escuela' }] }, EMBUDO)
  assert.ok(firmada.ok && firmada.modelo.abiertas[0].estado === 'decidida' && firmada.modelo.abiertas[0].elegida === 'escuela')
  // Una decisión abierta sin opciones es válida (6 dic): se lee, sin aviso y sin opciones inventadas; «decidida» sin
  // opciones no se da por firmada.
  const sinOpciones = leerModelo({ ...HIP, abiertas: [{ id: 'fecha-evento', pregunta: '¿Qué día?', estado: 'abierta', elegida: null, fecha: '2026-12-05', opciones: [] },
    { id: 'sin-lista', pregunta: '¿Cómo se llama?', estado: 'abierta', fecha: '2026-12-05' }, { id: 'falsa', pregunta: '¿Y esto?', estado: 'decidida', elegida: 'x', opciones: [] }] }, EMBUDO)
  assert.ok(sinOpciones.ok)
  if (sinOpciones.ok) {
    assert.deepEqual(sinOpciones.modelo.abiertas.map(a => [a.id, a.opciones.length, a.estado]), [['fecha-evento', 0, 'abierta'], ['sin-lista', 0, 'abierta'], ['falsa', 0, 'abierta']])
    assert.ok(!sinOpciones.modelo.avisos.some(a => a.includes('opciones') && !a.includes('elegida')), 'sin opciones no es un renglón roto')
  }
  const sinPregunta = leerModelo({ ...HIP, abiertas: [{ id: 'x', opciones: [] }] }, EMBUDO)
  assert.ok(sinPregunta.ok && sinPregunta.modelo.abiertas.length === 0 && sinPregunta.modelo.avisos.some(a => a.includes('«pregunta»')), 'sin pregunta sí es un renglón roto')
})

test('fuente hipotesis · trae el modelo; sin archivo o apagado = sin dato (nunca un cuello inventado); sin URL no se pide', async () => {
  const m = leerModelo(HIP, EMBUDO)
  assert.ok(m.ok)
  const l = await leerFuente('hipotesis', URLS, CTX, async url => { assert.equal(url, '/api/negocio/hipotesis'); return { data: { activo: true, ruta: RUTA_HIPOTESIS, modelo: m.ok ? m.modelo : null } } })
  assert.equal(l.estado, 'ok')
  assert.equal(cuelloDe(l)?.texto, 'Tu show: sin video largo.')
  assert.equal(palancaDelCuello(l)?.id, 'a', 'lo que mueve el cuello: la hipótesis cuya perilla es su etapa')
  const sinArchivo = await leerFuente('hipotesis', URLS, CTX, async () => ({ data: { activo: true, ruta: RUTA_HIPOTESIS, modelo: null } }))
  assert.equal(sinArchivo.estado, 'sin-dato'); assert.equal(cuelloDe(sinArchivo), null); assert.equal(perillasDe(sinArchivo), null)
  const roto = await leerFuente('hipotesis', URLS, CTX, async () => ({ data: { activo: true, ruta: RUTA_HIPOTESIS, modelo: null, errores: ['no es JSON'] } }))
  assert.equal(roto.estado, 'error'); assert.equal(roto.error, 'no es JSON')
  const apagado = await leerFuente('hipotesis', URLS, CTX, async () => ({ data: { activo: false } }))
  assert.equal(apagado.estado, 'sin-dato')
  const caida = await leerFuente('hipotesis', URLS, CTX, async () => { throw new Error('red') })
  assert.equal(caida.estado, 'error'); assert.equal(cuelloDe(caida), null)
  const sinUrl = await leerFuente('hipotesis', { ...URLS, hipotesis: undefined }, CTX, async () => { throw new Error('no debía pedir') })
  assert.equal(sinUrl.estado, 'sin-dato')
})

test('perillas y juegos · tope con «y N más», estados con su tono, la decisión por id y el arco de opciones', async () => {
  const m = leerModelo(HIP, EMBUDO)
  const l = await leerFuente('hipotesis', URLS, CTX, async () => ({ data: { activo: true, ruta: RUTA_HIPOTESIS, modelo: m.ok ? m.modelo : null } }))
  const r = perillasDe(l, 2)!
  assert.equal(r.lista.length, 2); assert.equal(r.mas, 1)
  assert.equal(r.lista[0].mueveNombre, 'SaaS Factory · Atraer')
  assert.deepEqual([estadoHip('probada').tono, estadoHip('refutada').tono, estadoHip('sin probar').tono, estadoHip(null).tono], ['oro', 'dolor', 'gris', 'roto'])
  assert.equal(fechaCorta('2026-12-04'), '4 dic 2026'); assert.equal(fechaCorta(null), 'sin fecha')
  assert.equal(decisionDe(l)?.id, 'cinco-juegos'); assert.equal(decisionDe(l, 'cinco-juegos')?.opciones.length, 2); assert.equal(decisionDe(l, 'otra'), null)
  const a = arcoOpciones(5, 1940, 600)
  assert.equal(a.length, 5)
  assert.ok(a[2].y > a[0].y && Math.abs(a[0].y - a[4].y) < 1e-6, 'un arco: el centro más abajo que los extremos, simétrico')
  for (let i = 1; i < a.length; i++) assert.ok(a[i].x - a[i - 1].x >= 2 * a[i].r, 'los orbes no se enciman')
  const cc = arcoCentrado(5, 1900, 736, 120)
  const arriba = Math.min(...cc.map(q => q.y - q.r)), abajo = Math.max(...cc.map(q => q.y + q.r)) + 120
  assert.ok(arriba >= 0 && abajo <= 736 + 1e-6 && Math.abs(arriba - (736 - abajo)) < 1, 'el arco con su pie cabe y queda centrado en alto')
})

test('bloques cuello, perillas y juegos · se validan, declaran su fuente y sus destinos; receta de la v22 sin errores', () => {
  assert.equal(prepararBloque('cuello', {}).ok, false, 'sin fuente no se pinta')
  assert.equal(prepararBloque('perillas', {}).ok, false)
  assert.equal(prepararBloque('juegos', {}).ok, false)
  const p = prepararBloque('perillas', { fuente: 'hipotesis', max: 99 })
  assert.ok(p.ok && (p.p as { max: number }).max === 6, 'un tope fuera de rango vuelve al de siempre')
  const i = prepararIsla({ esquema: ESQUEMA_RECETA, id: 'el-cuello', placa: false, vida: 'siempre', ancho: 1680, alto: 380,
    rejilla: { columnas: 1, fila: 95, hueco: 0, margen: 0 },
    bloques: [{ tipo: 'cuello', en: [0, 0, 1, 4], fuente: 'hipotesis', botones: [{ texto: 'El embudo, en vivo', destino: 'panel:embudo', estilo: 'oro' }] }] })
  assert.ok(i.ok)
  if (i.ok) { assert.deepEqual(i.isla.fuentes, ['hipotesis']); assert.deepEqual(i.isla.errores, []) }
  for (const t of ['cuello', 'perillas', 'juegos'] as const) assert.equal(typeof PINTORES[t], 'function')
})

test('el archivo real · hipotesis.json se lee entero contra embudo.json: cuello con nombre, estados válidos, decisión abierta', () => {
  const raiz = path.resolve(__dirname, '../../..')
  const hip = JSON.parse(readFileSync(path.join(raiz, RUTA_HIPOTESIS), 'utf8'))
  const emb = JSON.parse(readFileSync(path.join(raiz, RUTA_EMBUDO), 'utf8'))
  const m = leerModelo(hip, emb)
  assert.ok(m.ok, m.ok ? '' : m.errores.join(' '))
  if (!m.ok) return
  assert.ok(m.modelo.cuello && !m.modelo.cuello.nombre.includes('.'), 'el cuello apunta a una etapa que existe en embudo.json')
  assert.ok(m.modelo.hipotesis.every(h => h.estado !== null && h.fecha !== null), 'cada hipótesis con estado válido y fecha')
  assert.ok(m.modelo.hipotesis.every(h => !h.perillaNombre.includes('.') && !h.mueveNombre.includes('.')), 'perillas y destinos existen en embudo.json')
  assert.deepEqual(m.modelo.avisos, [])
  for (const a of m.modelo.abiertas) assert.ok(a.estado === 'abierta' || a.elegida, 'una decidida trae su opción')
  const crudas = (hip.abiertas ?? []) as Array<{ id: string; opciones?: unknown[] }>
  assert.equal(m.modelo.abiertas.length, crudas.length, 'cada decisión del archivo se lee, también las que aún no tienen opciones')
  for (const a of m.modelo.abiertas) assert.equal(a.opciones.length, crudas.find(x => x.id === a.id)?.opciones?.length ?? 0, `«${a.id}»: ni una opción inventada`)
})
