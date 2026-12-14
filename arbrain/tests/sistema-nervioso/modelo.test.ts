import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  altoCielo, brillo, cielo, filaCielo, conexionesVisibles, contarFoco, cuentaEstados, esCifraSensible, estadoDe, hace, leerTerminos, masReciente, nivelZoom,
  ORGANOS, organosVisibles, trazoNervio, type VideoFoco,
} from '../../src/features/sistema-nervioso/modelo'
import { leerNova } from '../../src/features/sistema-nervioso/nova'

// Sistema nervioso del cerebro (30 nov 2026): el modelo puro. Fechas y videos sintéticos.

const H = 3_600_000
const AHORA = Date.parse('2026-11-30T12:00:00-06:00')

test('órganos · siete, el foco al centro y sin ids repetidos', () => {
  assert.equal(ORGANOS.length, 7)
  assert.equal(new Set(ORGANOS.map(o => o.id)).size, 7)
  const foco = ORGANOS.find(o => o.id === 'foco')!
  assert.deepEqual([foco.x, foco.y], [0, 0])
})

test('modo en vivo · Dinero desaparece con sus conexiones; lo demás se queda', () => {
  assert.equal(organosVisibles(false).length, 7)
  const vivos = organosVisibles(true)
  assert.equal(vivos.length, 6)
  assert.ok(!vivos.some(o => o.id === 'dinero'))
  assert.ok(!conexionesVisibles(true).some(c => c.desde === 'dinero' || c.hacia === 'dinero'))
  assert.ok(conexionesVisibles(false).some(c => c.desde === 'dinero'))
})

test('brillo · vivo, tibio y apagado según las horas de su órgano; sin dato es apagado', () => {
  const def = { vivoH: 24, tibioH: 72 }
  assert.equal(brillo(AHORA - 2 * H, AHORA, def), 'vivo')
  assert.equal(brillo(new Date(AHORA - 30 * H).toISOString(), AHORA, def), 'tibio')
  assert.equal(brillo(AHORA - 100 * H, AHORA, def), 'apagado')
  assert.equal(brillo(null, AHORA, def), 'apagado')
  assert.equal(brillo('no es fecha', AHORA, def), 'apagado')
  // Un día civil cuenta hasta el final de ese día en México: lo de ayer sigue vivo a mediodía de hoy.
  assert.equal(brillo('2026-11-29', AHORA, def), 'vivo')
})

test('masReciente y hace', () => {
  assert.equal(masReciente([null, '2026-11-01T00:00:00Z', AHORA - H, 'x']), AHORA - H)
  assert.equal(masReciente([]), null)
  assert.equal(hace(AHORA - 30_000, AHORA), 'ahora')
  assert.equal(hace(AHORA - 5 * 60_000, AHORA), 'hace 5 min')
  assert.equal(hace(AHORA - 3 * H, AHORA), 'hace 3 h')
  assert.equal(hace(AHORA - 50 * H, AHORA), 'hace 2 días')
  assert.equal(hace(null, AHORA), null)
})

test('foco · solo largos públicos; semana lun–dom y el mes del jueves de esa semana', () => {
  const v = (id: string, publicado: string, extra: Partial<VideoFoco> = {}): VideoFoco => ({ id, titulo: id, publicado, estado: 'publico', tipo: 'largo', ...extra })
  const videos = [
    v('a', '2026-11-28'), // la semana anterior, en noviembre
    v('b', '2026-12-01'), // martes de esta semana
    v('c', '2026-12-03', { tipo: 'corto' }), // un corto no llena
    v('d', '2026-12-05', { estado: 'programado' }), // programado no llena
    v('e', '2026-12-06T18:00:00Z', { tipo: null }), // sin tipo cuenta como largo
    v('f', '2026-12-20'),
  ]
  const f = contarFoco(videos, '2026-11-30')
  assert.equal(f.semana.desde, '2026-11-30')
  assert.equal(f.semana.hasta, '2026-12-06')
  assert.deepEqual(f.semana.videos.map(x => x.id), ['b', 'e'])
  assert.equal(f.mes.clave, '2026-12')
  assert.equal(f.mes.nombre, 'diciembre')
  assert.deepEqual(f.mes.videos.map(x => x.id), ['b', 'e', 'f'])
  assert.equal(f.semana.meta, 3)
  assert.equal(f.mes.meta, 12)
  // Un domingo pertenece a la semana que empezó el lunes anterior.
  assert.equal(contarFoco([], '2026-12-06').semana.desde, '2026-11-30')
  assert.equal(contarFoco([], '2026-11-29').mes.clave, '2026-11')
})

test('zoom semántico · lejos, medio y cerca', () => {
  assert.equal(nivelZoom(0.5), 'lejos')
  assert.equal(nivelZoom(1), 'medio')
  assert.equal(nivelZoom(1.6), 'cerca')
  assert.equal(nivelZoom(Number.NaN), 'lejos')
})

test('cifras sensibles · dinero, porcentajes y métricas sí; un marcador chico o un texto no', () => {
  for (const s of ['$999 USD', '12.5 %', '1,111 clics', 'MXN 999', '894']) assert.ok(esCifraSensible(s), s)
  for (const s of ['0/3', '1 / 12', 'Mi día', 'hace 3 h', '3']) assert.ok(!esCifraSensible(s), s)
})

test('nervio · empieza y termina en el borde de cada órgano', () => {
  const { d, medio } = trazoNervio({ x: 0, y: 0 }, { x: 200, y: 0 }, 0, 50, 20)
  assert.equal(d, 'M 50 0 Q 100 0 180 0')
  assert.deepEqual(medio, { x: 107.5, y: 0 })
  assert.match(trazoNervio({ x: 0, y: 0 }, { x: 200, y: 0 }, 0.2, 10, 10).d, /Q 100 40/)
})

const MD = `# Mis términos

**Cómo leer**
- **FIRMADO:** lo firmaste tú.

## Parte 1 · Glosario (3 términos)

### Quién soy y para qué

**1. Juego infinito**
Lo que nunca termina.
- «Mi juego infinito: gobernar sistemas.»
- FIRMADO (11 oct) · \`estrella/x.md\`

**2. Mi causa**
La causa en revisión.
- «para automatizar»
- FIRMADO (2 nov), en revisión: no te representa del todo · \`y.md\`

### Cómo trabajo

**3. Escalera**
Tres pisos.
Cada piso alimenta al de arriba.
- De Levy: «el número del timonel»
- Lectura de Levy (22 oct) · \`z.md\`

---

## Parte 2 · Tus términos contra tu lienzo

**4. No debe entrar**
- DICHO

## Cuando dudes de ti

> «Soy bueno güey.»
>
> «Nunca en mi vida voy a tirar la toalla.»
`

test('términos · glosario por grupos, estados, citas y las frases de cuando dudes', () => {
  const n = leerTerminos(MD)
  assert.deepEqual(n.grupos, ['Quién soy y para qué', 'Cómo trabajo'])
  assert.deepEqual(n.terminos.map(t => [t.n, t.estado]), [[1, 'firmado'], [2, 'revision'], [3, 'lectura']])
  assert.equal(n.terminos[2].definicion, 'Tres pisos. Cada piso alimenta al de arriba.')
  assert.deepEqual(n.terminos[0].citas, ['Mi juego infinito: gobernar sistemas.'])
  assert.equal(n.terminos[0].nota, 'FIRMADO (11 oct)')
  assert.deepEqual(n.dudas, ['Soy bueno güey.', 'Nunca en mi vida voy a tirar la toalla.'])
  assert.deepEqual(cuentaEstados(n.terminos), { firmado: 1, dicho: 0, adoptado: 0, lectura: 1, revision: 1 })
  assert.equal(estadoDe('DICHO (29 nov)'), 'dicho')
  assert.equal(estadoDe('FIRMADO como propósito (11 oct); la parte de las personas es DICHO'), 'firmado')
})

test('términos · el archivo real del lienzo trae sus 24 términos y cae dentro del cielo', () => {
  const ruta = path.join(__dirname, '../../../docs/builds/sistema-nervioso-2026-11-30/MIS-TERMINOS.md')
  const n = leerTerminos(readFileSync(ruta, 'utf8'))
  assert.equal(n.terminos.length, 24)
  assert.equal(n.grupos.length, 4)
  assert.ok(n.dudas.length >= 5)
  assert.ok(n.terminos.every(t => t.definicion && t.grupo))
  const c = cielo(n.terminos, n.grupos)
  assert.equal(c.length, 24)
  assert.ok(c.every(s => s.x > 0 && s.x < 1 && s.y > 0 && s.y < 1))
})

test('términos · El algoritmo: grupo ajeno con atribución, media luz, puentes a otro grupo y fila en orden', () => {
  const nube = (g: string, n0: number) => `### ${g}\n\n` + [0, 1, 2].map(i => `**${n0 + i}. T${n0 + i}**\nDef.\n- DICHO (1 nov)\n`).join('\n')
  const md = `## Parte 1 · Glosario\n\n${nube('A', 1)}\n${nube('B', 4)}\n${nube('C', 7)}\n${nube('D', 10)}\n### El algoritmo\n\n> Elon Musk, según la biografía de Isaacson\n\nCinco pasos.\n\n` +
    ['Cuestiona', 'Borra', 'Simplifica', 'Acelera', 'Automatiza (al final, nunca al principio)'].map((x, i) =>
      `**${25 + i}. ${x}**\nDef ${i}.\n- Lectura adoptada (30 nov)${i === 1 ? ' · conecta con #9 (No sumar variedad)' : i === 4 ? ' · conecta con #12 (Ingenierizar)' : ''}\n`).join('\n') +
    `\n---\n\n## Parte 2\n`
  const n = leerTerminos(md)
  assert.equal(n.grupos.length, 5)
  assert.deepEqual(n.atribuciones, { 'El algoritmo': 'Elon Musk, según la biografía de Isaacson' })
  const alg = n.terminos.filter(t => t.grupo === 'El algoritmo')
  assert.deepEqual(alg.map(t => t.n), [25, 26, 27, 28, 29])
  assert.ok(alg.every(t => t.estado === 'adoptado' && t.definicion.startsWith('Def')))
  assert.deepEqual(alg.map(t => t.conecta), [[], [9], [], [], [12]])
  assert.equal(alg[0].nota, 'Lectura adoptada (30 nov)')
  assert.equal(cuentaEstados(n.terminos).adoptado, 5)
  // La fila: de izquierda a derecha en el orden del archivo, debajo de las cuatro nubes y dentro del cielo.
  const H = altoCielo(n.grupos.length)
  const c = cielo(n.terminos, n.grupos)
  const fila = c.filter(s => s.t.grupo === 'El algoritmo')
  assert.ok(fila.every((s, i) => i === 0 || s.x > fila[i - 1].x))
  assert.ok(fila.every(s => s.y * H === filaCielo(0).estrellas && s.y < 1))
  const nubes = c.filter(s => s.t.grupo !== 'El algoritmo')
  assert.ok(nubes.every(s => s.y * H <= 0.9 * 620 + 1e-6 && s.y * H < filaCielo(0).rotulo - 20))
})

test('nova · lee letras e ítems con tolerancia', () => {
  const { nova, errores } = leerNova({ esquema: 'arbrain.nova/v1', actualizado: '2026-11-29', letras: [
    { letra: 'N', nombre: 'Nicho', pregunta: '¿A quién?', items: [{ estado: 'firmado', rotulo: 'firmado', texto: 'uno', cita: true }, { estado: 'raro', texto: 'dos' }, { texto: '' }] },
    { nombre: 'sin letra' },
  ] })
  assert.equal(nova?.letras.length, 1)
  assert.deepEqual(nova?.letras[0].items.map(i => i.estado), ['firmado', 'lectura'])
  assert.equal(errores.length, 1)
  assert.equal(leerNova(null).nova, null)
})

test('nova · el archivo real del cerebro', () => {
  const ruta = path.join(__dirname, '../../../.claude/memory/project/mi-negocio/nova.json')
  const { nova, errores } = leerNova(JSON.parse(readFileSync(ruta, 'utf8')))
  assert.deepEqual(errores, [])
  assert.deepEqual(nova?.letras.map(l => l.letra), ['N', 'O', 'V', 'A'])
})
