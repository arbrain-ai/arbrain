// «Ver tu cerebro › Campos» (6 dic 2026): el modo de punta a punta sobre un cerebro de juguete (servidor, caché
// incremental, JSON de campos intacto), el modelo que pinta el lienzo y el contrato de la pantalla («Memorias» intacto).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apiPermitidaEnCliente } from '../../src/lib/edicion'
import { acomodar, construirModelo, radioCampo, URL_CAMPOS } from '../../src/features/cerebro/campos/modelo'
import type { CerebroNode } from '../../src/features/cerebro/types'

const fuente = (r: string) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8')

let base: string, cerebro: string, cache: string
const env = { ...process.env }
const JSON_CAMPOS = JSON.stringify({
  esquema: 'arbrain.campos/v1',
  arbol: { ramas: [{ n: 3, disciplina: 'Ética y política', pregunta: '¿Cómo debemos vivir, solos y juntos?', familia: 'Ciencias sociales' }] },
  campos: [
    { id: 'marketing', nombre: 'Marketing', rama: 5, estado: 'estudia' },
    { id: 'cuerpo', nombre: 'Tu cuerpo y tu cerebro', rama: 1, estado: 'estudia' },
    { id: 'computacion-ia', nombre: 'Computación e IA', rama: 2, estado: 'en-levy' },
    { id: 'historia', nombre: 'Historia', rama: 4, estado: 'en-levy' },
    { id: 'economia', nombre: 'Economía', rama: 3, estado: 'en-levy' },
  ],
}, null, 2)

before(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'campos-modo-')))
  cerebro = join(base, 'cerebro')
  cache = join(base, 'config', 'campos-clasificacion.json')
  for (const d of ['.claude/memory/user', '.claude/memory/project', '.claude/memory/feedback']) mkdirSync(join(cerebro, d), { recursive: true })
  writeFileSync(join(cerebro, '.claude/memory/MEMORY.md'), '# Memoria\n')
  writeFileSync(join(cerebro, '.claude/memory/user/campos-del-conocimiento.json'), JSON_CAMPOS)
  writeFileSync(join(cerebro, '.claude/memory/user/rutina-gym.md'), '# Rutina de gym\n\nGym de 9:30 a 12, proteína y dormir a las 21:30.\n')
  writeFileSync(join(cerebro, '.claude/memory/project/embudo-canal.md'), '# El embudo del canal\n\nMiniatura, CTR, retención y la oferta del lanzamiento.\n')
  writeFileSync(join(cerebro, '.claude/memory/feedback/crons-launchd.md'), '# Crons en launchd\n\nEl script del cron corre en el servidor; deploy por git push.\n')
  process.env.ARBRAIN_EDICION = 'cliente'
  process.env.ARBRAIN_HOME = cerebro
  process.env.ARBRAIN_CAMPOS_CLASIFICACION = cache
  delete process.env.BUSINESS_OS_ROOT
})
after(() => {
  for (const k of ['ARBRAIN_EDICION', 'ARBRAIN_HOME', 'BUSINESS_OS_ROOT', 'ARBRAIN_CAMPOS_CLASIFICACION']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] }
  rmSync(base, { recursive: true, force: true })
})

test('el proxy del alumno deja pasar la ruta de Campos', () => {
  assert.equal(apiPermitidaEnCliente(URL_CAMPOS), true)
})

test('servidor: engancha cada memoria, guarda la caché fuera del cerebro y la reusa; el JSON de campos no se toca', async () => {
  const { camposDelCerebro } = await import('../../src/features/cerebro/server/campos')
  const antes = readFileSync(join(cerebro, '.claude/memory/user/campos-del-conocimiento.json'), 'utf8')
  const r1 = await camposDelCerebro(true)
  assert.equal(r1.ok, true, JSON.stringify(r1.errores))
  assert.equal(r1.campos.length, 5)
  assert.equal(r1.ramas.length, 5, 'las ramas que falten en el árbol salen de las cinco preguntas base')
  assert.equal(r1.asignacion['memory/user/rutina-gym.md'].campos[0], 'cuerpo')
  assert.equal(r1.asignacion['memory/project/embudo-canal.md'].campos[0], 'marketing')
  assert.equal(r1.asignacion['memory/feedback/crons-launchd.md'].campos[0], 'computacion-ia')
  assert.equal(r1.resumen?.nuevas, 3)
  const guardado = JSON.parse(readFileSync(cache, 'utf8'))
  assert.equal(Object.keys(guardado.memorias).length, 3)

  const r2 = await camposDelCerebro(true)
  assert.deepEqual({ nuevas: r2.resumen?.nuevas, conservadas: r2.resumen?.conservadas }, { nuevas: 0, conservadas: 3 })

  writeFileSync(join(cerebro, '.claude/memory/user/rutina-gym.md'), '# Rutina de gym\n\nAhora también leo historia del imperio romano en el gym.\n')
  writeFileSync(join(cerebro, '.claude/memory/project/precio.md'), '# Precio y MRR\n\nEl MRR, el cobro en USD y el runway.\n')
  const r3 = await camposDelCerebro(true)
  assert.deepEqual({ nuevas: r3.resumen?.nuevas, cambiadas: r3.resumen?.cambiadas, conservadas: r3.resumen?.conservadas }, { nuevas: 1, cambiadas: 1, conservadas: 2 })
  assert.equal(r3.asignacion['memory/project/precio.md'].campos[0], 'economia')
  assert.equal(readFileSync(join(cerebro, '.claude/memory/user/campos-del-conocimiento.json'), 'utf8'), antes, 'el JSON de campos solo se lee')
})

test('sin campos-del-conocimiento.json responde una razón, no un error', async () => {
  const { camposDelCerebro } = await import('../../src/features/cerebro/server/campos')
  const ruta = join(cerebro, '.claude/memory/user/campos-del-conocimiento.json')
  rmSync(ruta)
  try {
    const r = await camposDelCerebro(true)
    assert.equal(r.ok, false)
    assert.equal(r.razon, 'sin_campos')
  } finally { writeFileSync(ruta, JSON_CAMPOS) }
})

const nodo = (id: string, type: CerebroNode['type'], editedAt: string | null = null): CerebroNode =>
  ({ id, type, title: id, description: null, excerpt: '', tags: [], date: '2026-12-01', daysOld: 5, lines: 3, degree: 0, editedAt })

test('modelo: tamaño = memorias que alimentan; brillo = cambios en 48 h; lazos = memorias compartidas', () => {
  const ahora = Date.parse('2026-12-06T12:00:00Z')
  const r = {
    campos: [
      { id: 'a', nombre: 'A', rama: 5, estado: 'estudia' as const, nota: '', firma: 'dicho' as const },
      { id: 'b', nombre: 'B', rama: 2, estado: 'en-levy' as const, nota: '', firma: 'dicho' as const },
      { id: 'c', nombre: 'C', rama: 2, estado: 'en-levy' as const, nota: '', firma: 'dicho' as const },
    ],
    ramas: [],
    asignacion: { 'memory/user/1.md': { campos: ['a'] }, 'memory/user/2.md': { campos: ['a', 'b'] }, 'memory/user/3.md': { campos: ['b'] }, 'skills/x/SKILL.md': { campos: ['a'] } },
  }
  const nodes = [nodo('memory/user/1.md', 'user', '2026-12-06T08:00:00Z'), nodo('memory/user/2.md', 'user'), nodo('memory/user/3.md', 'project'), nodo('skills/x/SKILL.md', 'skill')]
  const m = construirModelo(r, nodes, ahora)
  const a = m.porId.get('a')!, b = m.porId.get('b')!, c = m.porId.get('c')!
  assert.equal(a.memorias.length, 2, 'las skills no son memorias')
  assert.equal(a.principales, 2)
  assert.equal(b.memorias.length, 2)
  assert.equal(b.principales, 1)
  assert.equal(c.memorias.length, 0)
  assert.equal(a.recientes, 1)
  assert.ok(a.brillo > 0 && b.brillo === 0)
  assert.equal(a.memorias[0].node.id, 'memory/user/1.md', 'lo reciente primero')
  assert.ok(a.radio > c.radio && c.radio === radioCampo(0) && c.radio > 0, 'un campo sin memorias se ve igual de entero, solo más chico')
  assert.deepEqual(m.lazos, [{ a: 'a', b: 'b', peso: 1 }])
  assert.equal(m.ramas.length, 2, 'solo los lóbulos con campos')
  assert.equal(m.recientes, 1)
})

test('acomodo: determinista, sin NaN, campos de un lóbulo sin tocarse, en 2D y 3D', () => {
  const campos = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, nombre: `C${i}`, rama: (i % 5) + 1, estado: (i % 3 ? 'en-levy' : 'estudia') as 'en-levy' | 'estudia', nota: '', firma: 'dicho' as const }))
  const nodes = Array.from({ length: 300 }, (_, i) => nodo(`memory/project/m${i}.md`, 'project'))
  const asignacion = Object.fromEntries(nodes.map((n, i) => [n.id, { campos: i % 4 ? [`c${i % 7}`] : [`c${i % 7}`, `c${(i % 7) + 5}`] }]))
  const m = construirModelo({ campos, ramas: [], asignacion }, nodes)
  for (const dim of [2, 3] as const) {
    const x = acomodar(m, dim), y = acomodar(m, dim)
    assert.deepEqual([...x.campos.entries()], [...y.campos.entries()], 'mismo cerebro en cada apertura')
    assert.equal(x.campos.size, 20)
    assert.equal(x.memorias.size, 300)
    assert.equal(x.lobulos.length, 5)
    for (const p of [...x.campos.values(), ...x.memorias.values()]) assert.ok(p.every(Number.isFinite))
    if (dim === 2) for (const p of x.campos.values()) assert.equal(p[2], 0)
    for (const r of m.ramas) {
      const deRama = m.campos.filter((c) => c.campo.rama === r.n)
      for (let i = 0; i < deRama.length; i++) for (let j = i + 1; j < deRama.length; j++) {
        const p = x.campos.get(deRama[i].campo.id)!, q = x.campos.get(deRama[j].campo.id)!
        assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > deRama[i].radio + deRama[j].radio, `${deRama[i].campo.id} y ${deRama[j].campo.id} se pisan (${dim}D)`)
      }
    }
  }
})

test('la pantalla: selector Memorias/Campos; «Memorias» sigue pintando sus lienzos de siempre; nada tenue por estado', () => {
  const vista = fuente('src/features/cerebro/components/VerTuCerebro.tsx')
  assert.match(vista, /\['memorias', 'campos'\]/)
  assert.match(vista, /!enCampos && \(vista === '3d'\s*\n?\s*\? <Graph3D/)
  assert.match(vista, /<GraphCanvas nodes=\{graph\.nodes\}/)
  assert.match(vista, /enCampos && modelo && <CamposLienzo/)
  const lienzo = fuente('src/features/cerebro/components/CamposLienzo.tsx')
  assert.doesNotMatch(lienzo, /getContext\(['"]webgl/i, 'sin WebGL (el WKWebView de macOS se caía)')
  // El alfa de un campo depende de su entrada y su profundidad, nunca de su estado
  assert.doesNotMatch(lienzo, /estado === 'en-levy' \? 0\.\d/)
})
