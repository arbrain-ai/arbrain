import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { leerFuente, type LecturaFuente, type UrlsApp } from '../../src/features/canvas/islas/fuentes'
import { prepararBloque } from '../../src/features/canvas/islas/bloques/esquemas'
import { prepararIsla } from '../../src/features/canvas/islas/modelo'
import { ESQUEMA_RECETA } from '../../src/features/canvas/islas/receta'
import { PINTORES, PALETAS } from '../../src/features/canvas/islas/bloques/pintar'
import { altoBarra, cifraPaso, embudoDe, entrePasos, geometriaEmbudo, peorPaso, pctPaso, pieEmbudo } from '../../src/features/canvas/islas/bloques/embudo'
import { CATALOGO_AUTOR } from '../../src/features/bi/autor/catalogo'
import type { PasoEmbudo } from '../../src/features/bi/modelo'

// Mapa v22 · el bloque `embudo` (6 dic 2026): el embudo del BI en el lienzo, con sus pasos tal cual.

const URLS: UrlsApp = { cohorte: '/c', finanzas: '/f', rutinas: '/r', trabajos: '/t', marketing: '/m', comprador: '/co', embudo: '/e', marcador: '/ml', bi: '/api/bi', bandeja: '/d', mrr: '/mrr', hipotesis: '/h' }
const CTX = { directo: false, cliente: false }

/** La forma que da `autor/embudo-web.ts`: cuatro pasos encadenados, el pago de Polar y el onboarding aparte (sin medir). */
const PASOS: PasoEmbudo[] = [
  { id: 'about', etiqueta: 'Vieron la página de venta', valor: 339, fuente: 'SaaS Factory · eventos del embudo (en vivo)' },
  { id: 'cta', etiqueta: 'Tocaron comprar', valor: 61, fuente: 'SaaS Factory · eventos del embudo (en vivo)' },
  { id: 'checkout', etiqueta: 'Llegaron a la página de pago', valor: 30, fuente: 'SaaS Factory · eventos del embudo (en vivo)', nota: 'Incluye a miembros con acceso.' },
  { id: 'plan', etiqueta: 'Eligieron plan y fueron a pagar', valor: 1, fuente: 'SaaS Factory · eventos del embudo (en vivo)' },
  { id: 'pago', etiqueta: 'Pagaron (suscripciones nuevas)', valor: 7, fuente: 'Polar · órdenes de entrada pagadas', aparte: true, nota: 'Otra fuente.' },
  { id: 'onboarding', etiqueta: 'Terminaron el onboarding', valor: null, fuente: 'SaaS Factory · eventos del embudo (en vivo)', aparte: true, nota: 'Sin medir: el sensor no registra nada desde el 30 ago.' },
]

/** Lee `bi:embudo-web` por la fuente REAL de las islas (catálogo del autor + la respuesta de la consulta). */
async function leer(pasos: PasoEmbudo[]): Promise<LecturaFuente> {
  return leerFuente('bi:embudo-web', URLS, CTX, async url => {
    if (url === '/api/bi') return { data: { activo: true, catalogo: CATALOGO_AUTOR } }
    assert.match(url, /^\/api\/bi\/consulta\?id=embudo-web&ventana=30$/)
    return { data: { ok: true, consulta: 'embudo-web', ventana: 30, datos: { forma: 'embudo', pasos, nota: 'Personas distintas del 6 nov al 5 dic.' }, hasta: '2026-12-05' } }
  })
}

test('embudo · la fuente bi:embudo-web llega con sus pasos; el aparte sin porcentaje; el sin medir no es 0; el peor se marca', async () => {
  const l = await leer(PASOS)
  assert.equal(l.estado, 'ok')
  const e = embudoDe(l)!
  assert.ok(e)
  assert.deepEqual(e.cadena.map(p => p.etiqueta), PASOS.filter(p => !p.aparte).map(p => p.etiqueta), 'la cadena en su orden')
  assert.deepEqual(e.aparte.map(p => p.etiqueta), ['Pagaron (suscripciones nuevas)', 'Terminaron el onboarding'])
  assert.ok(e.aparte.every(p => p.paso === null), 'un paso aparte nunca trae porcentaje')
  const onb = e.aparte[1]
  assert.equal(onb.valor, null); assert.equal(cifraPaso(onb), 'sin medir', '«sin medir», nunca 0')
  // el porcentaje es el del BI: 61/339, 30/61, 1/30; el más estrecho es el último (3.3 %)
  assert.deepEqual(e.cadena.map(p => p.paso === null ? null : Math.round(p.paso * 1000) / 1000), [null, 0.18, 0.492, 0.033])
  assert.equal(e.peor, 3)
  assert.equal(entrePasos(e.cadena[3]), 'pasa 3.3 %')
  assert.equal(pctPaso(0.492), '49 %'); assert.equal(pctPaso(0.008), '0.8 %'); assert.equal(pctPaso(0), '0 %')
  assert.match(e.frase, /más estrecho/)
  assert.match(pieEmbudo(e), /Hasta el 5 dic\..*Polar · órdenes de entrada pagadas/)
})

test('embudo · un paso de la cadena sin medir corta la cuenta: sin barra, sin porcentaje y nunca el peor', async () => {
  const pasos = PASOS.map(p => (p.id === 'plan' ? { ...p, valor: null, nota: 'Sin medir.' } : p))
  const e = embudoDe(await leer(pasos))!
  assert.equal(e.cadena[3].valor, null); assert.equal(e.cadena[3].paso, null)
  assert.equal(entrePasos(e.cadena[3]), 'sin medir')
  assert.equal(e.peor, 1, 'el peor sale de los pasos medidos (61/339)')
  assert.equal(altoBarra(null, 339, 300), null, 'sin medir no es una barra de alto 0')
  assert.ok(altoBarra(0, 339, 300)! > 0, 'un 0 medido sí se ve, chiquito')
  assert.equal(altoBarra(339, 339, 300), 300)
  assert.ok(Math.abs(altoBarra(85, 339, 300)! - Math.sqrt(85 / 339) * 300) < 1e-9, 'raíz cuadrada, como el panel')
  assert.equal(peorPaso([{ paso: null }, { paso: null }]), null, 'sin porcentajes no hay peor')
})

test('embudo · sin pasos, sin dato o con error: nunca un embudo inventado', async () => {
  const vacio = await leer([])
  assert.equal(embudoDe(vacio), null)
  const nadie = await leer([{ id: 'about', etiqueta: 'Vieron', valor: null }, { id: 'pago', etiqueta: 'Pagaron', valor: 2, aparte: true }])
  assert.equal(nadie.estado, 'sin-dato', 'el BI dice que no se mide en la ventana')
  const e = embudoDe(nadie)!
  assert.equal(cifraPaso(e.cadena[0]), 'sin medir', 'pero sus pasos se enseñan tal cual')
  const caida = await leerFuente('bi:embudo-web', URLS, CTX, async () => { throw new Error('red') })
  assert.equal(caida.estado, 'error'); assert.equal(embudoDe(caida), null)
  assert.equal(embudoDe(undefined), null)
  assert.equal(embudoDe({ estado: 'ok', valor: { pasos: [{ etiqueta: 'roto', valor: 'mucho' }] }, fecha: 0 } as unknown as LecturaFuente), null, 'un paso sin su forma se descarta')
})

test('embudo · la geometría cabe en su caja: columnas sin encimarse, aparte a la derecha, filas en orden', () => {
  for (const [nc, na, w, h] of [[4, 2, 3200, 810], [3, 0, 2400, 700], [1, 1, 1600, 700]] as const) {
    const g = geometriaEmbudo(nc, na, w, h)
    assert.equal(g.columnas.length, nc)
    for (let k = 1; k < nc; k++) assert.ok(g.columnas[k].x >= g.columnas[k - 1].x + g.columnas[k - 1].w - 1e-9, 'las columnas no se enciman')
    for (const c of g.columnas) assert.ok(c.barraW < c.w && c.x + c.w <= (g.aparte ? g.aparte.x : w) + 1e-9)
    const f = g.filas
    assert.ok(g.cabeza.y + g.cabeza.h <= f.etiqueta && f.etiqueta + 70 <= f.barras[0] && f.barras[0] < f.barras[1] && f.barras[1] <= f.numero && f.numero + 70 <= f.nota + 2 && f.nota + 3 * 19 * 1.3 <= f.fin && f.fin <= g.pie.y)
    if (na) {
      assert.ok(g.aparte && g.aparte.x + g.aparte.w <= w + 1e-9 && g.aparte.tarjetas.length === na)
      const t = g.aparte!.tarjetas
      assert.ok(t.every(q => q.h >= 190), 'cada tarjeta aparte con sitio para etiqueta, número y nota')
      assert.ok(t.at(-1)!.y + t.at(-1)!.h <= f.fin + 1e-9)
    } else assert.equal(g.aparte, null)
  }
})

test('bloque embudo · se valida (solo fuentes del BI), declara su fuente, la receta de la v22 sin errores y su dibujo no truena', async () => {
  assert.equal(prepararBloque('embudo', {}).ok, false)
  assert.equal(prepararBloque('embudo', { fuente: 'hipotesis' }).ok, false, 'un embudo sale del BI')
  const b = prepararBloque('embudo', { fuente: 'bi:embudo-web', titulo: 'De la página al pago' })
  assert.ok(b.ok && (b.p as { titulo?: string }).titulo === 'De la página al pago')
  const i = prepararIsla({ esquema: ESQUEMA_RECETA, id: 'el-embudo', placa: false, vida: 'siempre', ancho: 3200, alto: 810, animacion: 'quieta',
    rejilla: { columnas: 1, fila: 90, hueco: 0, margen: 0 }, lejos: { forma: 'ninguna' },
    bloques: [{ tipo: 'embudo', en: [0, 0, 1, 9], fuente: 'bi:embudo-web' }] })
  assert.ok(i.ok)
  if (!i.ok) return
  assert.deepEqual(i.isla.fuentes, ['bi:embudo-web']); assert.deepEqual(i.isla.errores, [])
  // El dibujo ligero con un contexto de mentira: cada llamada se acepta; se cuentan los textos escritos.
  const escritos: string[] = []
  const ctx = new Proxy({ globalAlpha: 1, measureText: (t: string) => ({ width: t.length * 14 }), fillText: (t: string) => { escritos.push(t) } } as Record<string, unknown>, {
    get: (o, k) => (k in o ? o[k as string] : () => {}), set: (o, k, v) => { o[k as string] = v; return true },
  }) as unknown as CanvasRenderingContext2D
  const l = await leer(PASOS)
  for (const lectura of [l, undefined, { estado: 'error', valor: null, error: 'x', fecha: '2026-12-06' } as LecturaFuente]) {
    escritos.length = 0
    const caja = i.isla.bloques[0].ok ? (i.isla.bloques[0] as { caja: { x: number; y: number; w: number; h: number } }).caja : { x: 0, y: 0, w: 3200, h: 810 }
    PINTORES.embudo({ ctx, P: PALETAS.oscuro, leer: () => lectura, s: 1, variante: 'neutra' } as never, { fuente: 'bi:embudo-web' }, caja)
    if (lectura === l) {
      for (const t of ['339', '61', '30', '1', '7', 'sin medir', 'pasa 3.3 %', 'AQUÍ SE CAE', 'APARTE · OTRA FUENTE, SIN PORCENTAJE']) assert.ok(escritos.some(x => x.includes(t)), `el dibujo escribe «${t}»`)
      assert.ok(!escritos.some(x => /^0$/.test(x)), 'ningún «0» por un paso sin medir')
      assert.equal(escritos.filter(x => x.startsWith('pasa ')).length, 3, 'tres porcentajes: solo entre pasos encadenados')
    } else assert.ok(escritos.length >= 1 && !escritos.some(x => /\d/.test(x)), 'sin dato: una frase, ningún número')
  }
})
