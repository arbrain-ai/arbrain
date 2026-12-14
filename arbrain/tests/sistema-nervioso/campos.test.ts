import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { acomodarCampos, leerCampos, malla, munon, OVALO, sinapsis, type Campo } from '../../src/features/sistema-nervioso/campos'
import { ORGANOS } from '../../src/features/sistema-nervioso/modelo'

// Las neuronas del cerebro vivo (30 nov 2026, 06:40): campos del conocimiento en dos hemisferios, con poda.

const campo = (id: string, extra: Partial<Campo> = {}): Campo => ({ id, nombre: id, rama: 3, lado: 'biologico', estado: 'estudia', organo: 'norte', firma: 'dicho', nota: '', ...extra })

test('campos · lee con tolerancia: sin id se descarta, repetido se avisa, lo desconocido toma lo prudente', () => {
  const { campos, errores } = leerCampos({ esquema: 'arbrain.campos/v1', periodo: 'dic', campos: [
    { id: 'a', nombre: 'A', lado: 'artificial', estado: 'en-levy', organo: 'numeros', rama: 2, firma: 'dicho' },
    { id: 'b', nombre: 'B', lado: 'raro', estado: 'olvidado', organo: 'nada', rama: 9 },
    { id: 'a', nombre: 'otra A' },
    { nombre: 'sin id' },
  ] })
  assert.equal(campos?.campos.length, 2)
  assert.deepEqual(campos?.campos[1], { id: 'b', nombre: 'B', rama: null, lado: 'biologico', estado: 'podado', organo: 'norte', firma: 'lectura', nota: '' })
  assert.equal(errores.length, 2)
  assert.equal(leerCampos([]).campos, null)
})

test('campos · el archivo real: válido, con lo que estudia en el lado biológico y algo podado', () => {
  const ruta = path.join(__dirname, '../../../.claude/memory/user/campos-del-conocimiento.json')
  const { campos, errores } = leerCampos(JSON.parse(readFileSync(ruta, 'utf8')))
  assert.deepEqual(errores, [])
  const cs = campos!.campos
  assert.ok(cs.length >= 10)
  assert.ok(cs.filter(c => c.estado === 'estudia').every(c => c.lado === 'biologico'))
  assert.ok(cs.some(c => c.estado === 'podado'))
  assert.ok(cs.some(c => c.lado === 'artificial' && c.estado === 'en-levy'))
})

test('acomodo · cada hemisferio en su lado, dentro del óvalo, lejos de los órganos y sin encimarse', () => {
  const ruta = path.join(__dirname, '../../../.claude/memory/user/campos-del-conocimiento.json')
  const cs = leerCampos(JSON.parse(readFileSync(ruta, 'utf8'))).campos!.campos
  const ns = acomodarCampos(cs)
  assert.equal(ns.length, cs.length)
  for (const n of ns) {
    assert.ok(n.c.lado === 'biologico' ? n.x < 0 : n.x > 0, `${n.c.id} en su lado`)
    assert.ok(Math.abs(n.x) <= OVALO.rx * 1.1 + 1 && Math.abs(n.y) <= OVALO.ry * 1.1 + 1, `${n.c.id} dentro`)
    for (const o of ORGANOS) assert.ok(Math.hypot(o.x - n.x, o.y - n.y) > (o.id === 'foco' ? 168 : 84) + 60, `${n.c.id} lejos de ${o.id}`)
  }
  for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++)
    assert.ok(Math.hypot(ns[i].x - ns[j].x, ns[i].y - ns[j].y) > 70, `${ns[i].c.id} y ${ns[j].c.id} no se enciman`)
  // Determinista y con las podadas más afuera que las vivas de su lado.
  assert.deepEqual(acomodarCampos(cs), ns)
  const radio = (n: typeof ns[number]) => Math.hypot(n.x / OVALO.rx, n.y / OVALO.ry)
  const podadas = ns.filter(n => n.c.estado === 'podado'), vivas = ns.filter(n => n.c.estado !== 'podado')
  assert.ok(Math.min(...podadas.map(radio)) > Math.max(...vivas.map(radio)) - 0.001)
})

test('acomodo · lo que estudia va al centro del arco; un hemisferio vacío no truena', () => {
  const ns = acomodarCampos([campo('a'), campo('b', { estado: 'podado' }), campo('c', { estado: 'podado' })])
  const a = ns.find(n => n.c.id === 'a')!
  assert.ok(Math.abs(a.y) < 5, 'la primera viva cae a la mitad del arco')
  assert.equal(acomodarCampos([]).length, 0)
})

test('malla · determinista, lejos de los órganos, y sus dendritas cortas', () => {
  const m = malla()
  assert.deepEqual(malla(), m)
  assert.ok(m.puntos.length > 60)
  for (const p of m.puntos) for (const o of ORGANOS) assert.ok(Math.hypot(o.x - p.x, o.y - p.y) >= (o.id === 'foco' ? 230 : 140))
  for (const [a, b] of m.lineas) assert.ok(Math.hypot(m.puntos[a].x - m.puntos[b].x, m.puntos[a].y - m.puntos[b].y) <= 190)
})

test('sinapsis y muñón · la sinapsis termina en el borde del órgano; el muñón no llega', () => {
  assert.equal(sinapsis({ x: -400, y: 0 }, { x: 0, y: 0 }, 100, 0), 'M -400 0 Q -200 0 -100 0')
  assert.equal(munon({ x: -400, y: 0 }, { x: 0, y: 0 }, 54), 'M -386 0 L -346 0')
})
