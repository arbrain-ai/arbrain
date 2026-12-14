import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  acomodarFrutos, avanceMeta, BLOQUE, caja, cajaRama, cascada, CLAVES_ESTACION, encuadreDe, enVista, estadoTronco, frutosDeRama, leerArbol, leerDestino,
  leerOferta, leerPanel, MUNDO, nivelZoom, PIEZAS, R_ORBE, siguienteCon, sonrisa, tituloLimpio, visibles, type Caja, type CampoArbol, type Rama,
} from '../../src/features/panel-cerebro/modelo'

// El panel del cerebro (30 nov 2026): el modelo puro. Lee los archivos reales del dueño en modo lectura y fechas sintéticas.

const RAIZ = path.resolve(__dirname, '../../..')
const leer = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')
const traslapan = (a: Caja, b: Caja) => { const p = caja(a), q = caja(b); return p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1 }

test('panel · lee el archivo real del dueño sin errores de esquema y con lo esencial', () => {
  const { panel, errores } = leerPanel(JSON.parse(leer('.claude/memory/project/mi-negocio/panel-cerebro.json')))
  assert.ok(panel)
  assert.deepEqual(errores, [])
  assert.ok(panel.paraQue.juego?.texto)
  assert.equal(panel.paraQue.ondas.capas.length, 5)
  assert.equal(panel.marketing.nicho.perfiles.length, 5)
  assert.ok(panel.principios.aLaVista.length >= 5 && panel.principios.aLaVista.length <= 7)
  assert.ok(panel.marketing.oferta.escalera.some(e => e.ancho))
  for (const k of CLAVES_ESTACION) assert.ok(panel.embudo.estaciones[k].numero, `la estación ${k} dice de dónde sale su número`)
  // Cada destino del archivo se pudo leer (ninguno se perdió por un formato raro).
  const crudo = leer('.claude/memory/project/mi-negocio/panel-cerebro.json')
  const declarados = (crudo.match(/"texto":\s*"[^"]+",\s*"(url|vista|negocio|doc|hondo|casa)"/g) ?? []).length
  const todos = [panel.paraQue.destinos, panel.principios.destinos, panel.calendario.destinos, panel.marketing.nicho.destinos, panel.marketing.oferta.destinos,
    panel.marketing.atencion.destinos, panel.marketing.destinos, panel.numeros.destinos, panel.cuerpo.destinos, panel.dinero.destinos, panel.foco.destinos,
    ...CLAVES_ESTACION.map(k => panel.embudo.estaciones[k].destinos)].flat()
  assert.equal(todos.length, declarados)
  for (const d of todos) if (d.tipo === 'url') assert.match(d.url, /^https:\/\//)
})

test('panel · tolerante: sin piezas no inventa; lo que falta queda vacío', () => {
  assert.equal(leerPanel({}).panel, null)
  const { panel, errores } = leerPanel({ esquema: 'otro', piezas: {} })
  assert.ok(panel)
  assert.equal(panel.paraQue.juego, null)
  assert.ok(errores.some(e => /esquema/.test(e)))
  assert.ok(errores.some(e => /juego/.test(e)))
})

test('destinos · solo https, solo secciones conocidas, sin rutas que se salgan; los privados se esconden en vivo', () => {
  assert.equal(leerDestino({ texto: 'x', url: 'http://inseguro.com' }), null)
  assert.equal(leerDestino({ texto: 'x', vista: 'inventada' }), null)
  assert.equal(leerDestino({ texto: 'x', doc: '../secreto.md' }), null)
  assert.equal(leerDestino({ texto: 'x', doc: '/etc/passwd' }), null)
  assert.equal(leerDestino({ url: 'https://a.com' }), null)
  assert.deepEqual(leerDestino({ texto: 'BI', vista: 'bi' }), { texto: 'BI', tipo: 'vista', vista: 'bi' })
  const ds = [leerDestino({ texto: 'Polar', url: 'https://polar.sh', privado: true })!, leerDestino({ texto: 'BI', vista: 'bi' })!]
  assert.equal(visibles(ds, true).length, 1)
  assert.equal(visibles(ds, false).length, 2)
})

test('árbol · cinco ramas con su pregunta y sus estantes, leídas del archivo de los campos', () => {
  const crudo = JSON.parse(leer('.claude/memory/user/campos-del-conocimiento.json'))
  const arbol = leerArbol(crudo)
  assert.ok(arbol)
  assert.deepEqual(arbol.ramas.map(r => r.n), [1, 2, 3, 4, 5])
  for (const r of arbol.ramas) { assert.ok(r.pregunta.startsWith('¿')); assert.ok(r.estantes.length > 0, `rama ${r.n} con estante`) }
  assert.ok(arbol.ramas.some(r => r.estantes.includes('14-desarrollo-personal')))
})

test('árbol · los frutos: lo que estudia primero, la ciencia que un campo ya afina no se repite y la filosofía es el tronco', () => {
  const rama: Rama = { n: 3, disciplina: 'Ética', pregunta: '¿Cómo vivir?', familia: 'Sociales', ciencias: ['Psicología', 'Economía', 'Sociología'], estantes: [] }
  const campos: CampoArbol[] = [
    { id: 'eco', nombre: 'Economía', rama: 3, estado: 'en-levy', nota: '', firma: 'lectura' },
    { id: 'pc', nombre: 'Psicología del consumidor', rama: 3, estado: 'estudia', nota: '', firma: 'dicho' },
    { id: 'der', nombre: 'Derecho', rama: 3, estado: 'podado', nota: '', firma: 'lectura' },
    { id: 'fil', nombre: 'Filosofía', rama: 3, estado: 'en-levy', nota: '', firma: 'lectura' },
  ]
  const f = frutosDeRama(rama, campos)
  assert.deepEqual(f.map(x => x.nombre), ['Psicología del consumidor', 'Economía', 'Sociología', 'Derecho'])
  assert.equal(f.find(x => x.nombre === 'Sociología')?.estado, 'mapa')
  assert.equal(estadoTronco(campos), 'en-levy')
})

test('árbol · la fila de arriba no se encima y las columnas bajan parejo', () => {
  const frutos = ['Mentalidad', 'Psicología del consumidor', 'Psicología de las masas', 'Economía', 'Sociología', 'Derecho', 'Ciencia política']
    .map((nombre, i) => ({ id: String(i), nombre, estado: (i < 3 ? 'estudia' : i < 4 ? 'en-levy' : 'mapa') as 'estudia' | 'en-levy' | 'mapa', nota: '', firma: null, rama: 3 }))
  const p = acomodarFrutos(3, frutos)
  for (const fila of [p.filter(x => x.y === p[0].y), p.filter(x => x.y !== p[0].y)]) {
    const orden = [...fila].sort((a, b) => a.x - b.x)
    for (let i = 1; i < orden.length; i++) assert.ok(orden[i].x - orden[i - 1].x > orden[i - 1].f.nombre.length * orden[i - 1].tam * 0.5, `${orden[i - 1].f.nombre} y ${orden[i].f.nombre}`)
    assert.ok(Math.abs(fila.reduce((s, x) => s + x.x, 0) / fila.length) < 400, 'la fila queda centrada')
  }
  const col = acomodarFrutos(1, frutos.slice(0, 4))
  assert.deepEqual(col.map(x => x.y - col[0].y), [0, 40, 80, 120])
})

test('geometría · el mundo encuadra en una pantalla de escritorio y nada del anillo 2 se encima ni se sale', () => {
  assert.ok(MUNDO.w / MUNDO.h >= 1.4 && MUNDO.w / MUNDO.h <= 1.85)
  const bloques = Object.entries(BLOQUE)
  for (const [a, ca] of bloques) {
    const k = caja(ca)
    assert.ok(k.x0 > -MUNDO.w / 2 && k.x1 < MUNDO.w / 2 && k.y0 > -MUNDO.h / 2 && k.y1 < MUNDO.h / 2, `${a} dentro del mundo`)
    for (const [b, cb] of bloques) if (a < b) assert.ok(!traslapan(ca, cb), `${a} y ${b} no se enciman`)
    for (const p of PIEZAS) assert.ok(!traslapan(ca, { x: p.x, y: p.y, w: R_ORBE * 2, h: R_ORBE * 2 }), `${a} no tapa el orbe ${p.id}`)
  }
  // Las ramas del árbol viven afuera: ninguna esquina tapa un bloque.
  for (const n of [1, 2, 4, 5]) for (const [b, cb] of bloques) assert.ok(!traslapan(cajaRama(n, 7), cb), `rama ${n} y ${b}`)
})

test('geometría · simetría de espejo: cada pieza de la izquierda tiene su gemela a la derecha', () => {
  const izq = PIEZAS.filter(p => p.lado === 'izq'), der = PIEZAS.filter(p => p.lado === 'der')
  assert.equal(izq.length, der.length)
  for (const p of izq) assert.ok(der.some(q => q.x === -p.x && q.y === p.y), p.id)
  assert.equal(BLOQUE.principios.x, -BLOQUE.calendario.x)
  assert.equal(BLOQUE.marketing.x, -BLOQUE.numeros.x)
  const { estaciones } = sonrisa(6)
  for (let i = 0; i < 3; i++) { assert.equal(Math.round(estaciones[i].x), -Math.round(estaciones[5 - i].x)); assert.equal(Math.round(estaciones[i].y), Math.round(estaciones[5 - i].y)) }
  // Al abrir una pieza, su encuadre incluye su orbe.
  const m = caja(encuadreDe('marketing'))
  assert.ok(m.x1 >= PIEZAS.find(p => p.id === 'marketing')!.x)
})

test('zoom semántico · relativo al encuadre: lejos la foto, al acercar el detalle', () => {
  assert.equal(nivelZoom(0.4, 0.4), 'lejos')
  assert.equal(nivelZoom(0.5, 0.4), 'lejos')
  assert.equal(nivelZoom(0.6, 0.4), 'medio')
  assert.equal(nivelZoom(0.95, 0.4), 'cerca')
  assert.equal(nivelZoom(Number.NaN, 0.4), 'lejos')
  assert.ok(enVista({ x: 0, y: 0, w: 100, h: 100 }, [500, 400, 1], 1000, 800))
  assert.ok(!enVista({ x: 3000, y: 0, w: 100, h: 100 }, [500, 400, 1], 1000, 800))
})

test('tiempo · la cascada toma lo acordado vigente y el siguiente «Grabar» ignora emojis y lo ya pasado', () => {
  const metas = [
    { scope: 'month' as const, start: '2026-12-01', end: '2027-01-01', title: 'Diciembre', status: 'agreed' },
    { scope: 'week' as const, start: '2026-11-30', end: '2026-12-07', title: 'borrador', status: 'draft' },
    { scope: 'week' as const, start: '2026-11-30', end: '2026-12-07', title: '3 videos', status: 'agreed' },
    { scope: 'day' as const, start: '2026-11-30', end: '2026-12-01', title: 'hecho', status: 'completed' },
  ]
  const c = cascada(metas, '2026-12-01')
  assert.equal(c.month?.title, 'Diciembre')
  assert.equal(c.week?.title, '3 videos')
  assert.equal(c.day, null)
  const ahora = Date.parse('2026-12-01T08:00:00-06:00')
  const ev = [
    { title: '🎬 Grabar · video del show', start: '2026-12-01T05:30:00-06:00', end: '2026-12-01T07:30:00-06:00' },
    { title: 'GYM · Pierna', start: '2026-12-01T09:30:00-06:00', end: '2026-12-01T12:00:00-06:00' },
    { title: '🎬 Grabar · video del show', start: '2026-12-03T05:30:00-06:00', end: '2026-12-03T07:30:00-06:00' },
  ]
  assert.equal(siguienteCon(ev, 'grabar', ahora)?.start, '2026-12-03T05:30:00-06:00')
  assert.equal(siguienteCon(ev, 'gym', ahora)?.title, 'GYM · Pierna')
  assert.equal(tituloLimpio('🎬 Grabar ·  video'), 'Grabar · video')
})

test('oferta · los once campos del archivo real, con su estado', () => {
  const { titulo, campos } = leerOferta(leer('.claude/memory/project/mi-negocio/02-oferta.md'))
  assert.ok(titulo)
  assert.deepEqual(campos.map(c => c.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  assert.ok(campos.every(c => c.titulo && c.cuerpo))
  assert.ok(campos.some(c => c.estado && /FIRMADO/.test(c.estado)))
})

test('meta · el avance sale del MRR en texto y nunca pasa de 1', () => {
  assert.equal(avanceMeta('$999 USD', 1000), 0.999)
  assert.equal(avanceMeta('$2 USD', 1), 1)
  assert.equal(avanceMeta(null, 1000), null)
  assert.equal(avanceMeta('$1 USD', null), null)
})

test('copia del alumno · el código del panel no trae datos del dueño (viven en su cerebro, no en la app)', () => {
  // Lo que el dueño escribió (sus URLs, su meta, sus perfiles, su juego) no puede estar escrito en el código.
  const { panel } = leerPanel(JSON.parse(leer('.claude/memory/project/mi-negocio/panel-cerebro.json')))
  assert.ok(panel)
  const suyo = [
    ...JSON.stringify(panel).match(/https:\/\/[^"]+/g) ?? [],
    panel.paraQue.meta!.cifra, panel.paraQue.juego!.texto, ...panel.marketing.nicho.perfiles, panel.marketing.oferta.producto,
  ].map(s => s.replace(/^https:\/\/(www\.)?/, '').split('/')[0]).filter(s => s.length > 4)
  const dir = path.join(RAIZ, 'arbrain/src/features/panel-cerebro')
  for (const f of readdirSync(dir)) {
    const t = readFileSync(path.join(dir, f), 'utf8')
    for (const s of suyo) assert.ok(!t.includes(s), `${f} trae «${s.slice(0, 30)}»`)
  }
})
