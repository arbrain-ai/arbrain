// Taller › Historia › «Sin guardar» y la nube (24 nov 2026). Origen: tu cerebro principal estuvo 2 días separado de la nube
// con 722 archivos sin guardar y nadie lo vio. Pruebas puras (agrupar por parte, estado de la nube, atención) y una de punta a
// punta contra un repo temporal con su «nube» local (un repo desnudo en disco; sin red).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  DIA_MS, MUCHOS, agruparSinGuardar, bloquesDeNuevo, estadoNube, parsearCuenta, parsearEstado, pareceBinario, pideAtencion,
} from '../../src/features/historia/sin-guardar'
import { leerDiffSinGuardar, leerSinGuardar } from '../../src/features/historia/servidor'

const z = (...regs: string[]) => regs.join('\0') + '\0'

test('parsearEstado: cambiado, nuevo, borrado y movido (con su origen en el registro siguiente)', () => {
  const e = parsearEstado(z(' M .claude/memory/user/perro.md', '?? contenido/notas/idea.md', ' D arbrain/src/viejo.ts', 'R  .claude/skills/b/SKILL.md', '.claude/skills/a/SKILL.md', 'A  docs/x.md', 'MM arbrain/src/a.ts'))
  assert.deepEqual(e.map(x => [x.ruta, x.estado]), [
    ['.claude/memory/user/perro.md', 'cambiado'], ['contenido/notas/idea.md', 'nuevo'], ['arbrain/src/viejo.ts', 'borrado'],
    ['.claude/skills/b/SKILL.md', 'movido'], ['docs/x.md', 'nuevo'], ['arbrain/src/a.ts', 'cambiado'],
  ])
  assert.equal(e[3].antes, '.claude/skills/a/SKILL.md', 'el movido sabe de dónde venía')
})

test('parsearEstado: sin ruido de copia de trabajo, sin ignorados y sin repetir', () => {
  const e = parsearEstado(z('?? node_modules', '?? arbrain/.next/', '?? .env.local', '!! dist/x.js', ' M a.md', ' M a.md', 'basura sin formato'))
  assert.deepEqual(e.map(x => x.ruta), ['a.md'])
  assert.deepEqual(parsearEstado(''), [])
})

test('agruparSinGuardar: por parte del cerebro en su orden, solo las que tienen algo, y lo legible primero', () => {
  const g = agruparSinGuardar([
    { ruta: 'arbrain/src/z.ts', estado: 'cambiado' },
    { ruta: 'contenido/youtube/intel/a/transcripts/1.md', estado: 'nuevo' },
    { ruta: '.claude/skills/perro/SKILL.md', estado: 'cambiado' },
    { ruta: 'arbrain/README.md', estado: 'cambiado' },
    { ruta: '.claude/memory/user/perro.md', estado: 'cambiado' },
    { ruta: '.claude/plan/objetivos.md', estado: 'cambiado' },
    { ruta: 'casa/entorno-fisico/bin/kamvas', estado: 'cambiado' },
    { ruta: 'docs/builds/obra/REPORTE.md', estado: 'nuevo' },
  ])
  assert.deepEqual(g.map(x => [x.area, x.archivos.length]), [['memoria', 1], ['skills', 1], ['producto', 4], ['contenido', 1], ['sistema', 1]])
  const producto = g.find(x => x.area === 'producto')!
  assert.deepEqual(producto.archivos.map(a => [a.ruta, a.tipo]), [
    ['arbrain/README.md', 'texto'], ['docs/builds/obra/REPORTE.md', 'texto'], ['arbrain/src/z.ts', 'codigo'], ['casa/entorno-fisico/bin/kamvas', 'codigo'],
  ], 'textos antes que código; dentro, por ruta')
  assert.deepEqual(agruparSinGuardar([]), [])
  assert.equal(g.reduce((s, x) => s + x.archivos.length, 0), 8, 'ningún archivo se pierde ni se repite')
})

test('estadoNube: al día, sin subir, por bajar, separados y sin nube', () => {
  assert.equal(estadoNube({ adelante: 0, atras: 0, hayNube: true }), 'al-dia')
  assert.equal(estadoNube({ adelante: 3, atras: 0, hayNube: true }), 'sin-subir')
  assert.equal(estadoNube({ adelante: 0, atras: 2, hayNube: true }), 'por-bajar')
  assert.equal(estadoNube({ adelante: 3, atras: 2, hayNube: true }), 'separados')
  assert.equal(estadoNube({ adelante: 3, atras: 2, hayNube: false }), 'sin-nube')
  assert.equal(estadoNube({ adelante: -1, atras: 0, hayNube: true }), 'al-dia', 'una cifra rara no inventa un estado')
})

test('parsearCuenta: «adelante atrás» de rev-list --left-right --count', () => {
  assert.deepEqual(parsearCuenta('1\t0\n'), { adelante: 1, atras: 0 })
  assert.deepEqual(parsearCuenta('12 7'), { adelante: 12, atras: 7 })
  assert.equal(parsearCuenta(''), null)
  assert.equal(parsearCuenta(null), null)
  assert.equal(parsearCuenta('fatal: bad revision'), null)
})

test('pideAtencion: separado de la nube, algo de más de un día o demasiados archivos (lo del 22–23 nov)', () => {
  const ahora = Date.parse('2026-11-24T12:00:00Z')
  const hace = (ms: number) => new Date(ahora - ms).toISOString()
  assert.equal(pideAtencion({ nube: { estado: 'al-dia' }, total: 0 }, ahora), false)
  assert.equal(pideAtencion({ nube: { estado: 'al-dia' }, total: 10, masViejo: hace(3600_000) }, ahora), false, 'trabajo en curso de hoy: normal')
  assert.equal(pideAtencion({ nube: { estado: 'sin-subir', desde: hace(2 * 3600_000) }, total: 0 }, ahora), false, 'algo sin subir de hace 2 h: normal')
  assert.equal(pideAtencion({ nube: { estado: 'sin-subir', desde: hace(2 * DIA_MS) }, total: 0 }, ahora), true, 'sin subir desde hace 2 días')
  assert.equal(pideAtencion({ nube: { estado: 'separados', desde: hace(60_000) }, total: 0 }, ahora), true, 'separados siempre pide atención')
  assert.equal(pideAtencion({ nube: { estado: 'al-dia' }, total: 722 }, ahora), true, 'los 722 del 23 nov')
  assert.equal(pideAtencion({ nube: { estado: 'al-dia' }, total: MUCHOS - 1, masViejo: hace(60_000) }, ahora), false)
  assert.equal(pideAtencion({ nube: null, total: 3, masViejo: hace(DIA_MS + 1) }, ahora), true, 'un archivo olvidado desde ayer')
})

test('bloquesDeNuevo y pareceBinario: un archivo nuevo es todo «añadido»; un nulo lo vuelve binario', () => {
  const b = bloquesDeNuevo('# Idea\n\nUna línea.\n')
  assert.equal(b.mas, 3)
  assert.deepEqual(b.bloques[0].lineas.map(l => l.tipo), ['mas', 'mas', 'mas'])
  assert.equal(bloquesDeNuevo('a\nb\nc\nd\n', 2).recortado, true)
  assert.deepEqual(bloquesDeNuevo(''), { bloques: [], mas: 0, recortado: false })
  assert.equal(pareceBinario(Buffer.from('hola')), false)
  assert.equal(pareceBinario(Buffer.from([0x89, 0x50, 0, 1])), true)
})

// ── De punta a punta: repo con su nube local ──

function repoConNube() {
  const base = mkdtempSync(path.join(tmpdir(), 'sin-guardar-'))
  const nube = path.join(base, 'nube.git'), dir = path.join(base, 'cerebro'), otro = path.join(base, 'otra-maquina')
  const env = { ...process.env, GIT_AUTHOR_DATE: '', GIT_COMMITTER_DATE: '' }
  const en = (d: string) => (...a: string[]) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8', env }).trim()
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', nube])
  execFileSync('git', ['init', '-q', '-b', 'main', dir])
  const g = en(dir)
  for (const [k, v] of [['user.name', 'Autora Prueba'], ['user.email', 'prueba@example.com'], ['commit.gpgsign', 'false']]) g('config', k, v)
  const escribir = (rel: string, texto: string, raiz = dir) => { mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true }); writeFileSync(path.join(raiz, rel), texto) }
  escribir('.claude/memory/user/perro.md', '# Perro\n\nEl perro camina lento.\n')
  escribir('arbrain/src/a.ts', 'export const a = 1\n')
  g('add', '-A'); g('commit', '-q', '-m', 'Inicio'); g('remote', 'add', 'origin', nube); g('push', '-q', 'origin', 'main')
  execFileSync('git', ['clone', '-q', nube, otro])
  const o = en(otro)
  for (const [k, v] of [['user.name', 'Otra'], ['user.email', 'otra@example.com'], ['commit.gpgsign', 'false']]) o('config', k, v)
  return { dir, g, o, otro, escribir }
}

test('repo real: sin guardar por parte, diff legible y la nube en sus cuatro estados (sin red: refs locales)', async () => {
  const { dir, g, o, otro, escribir } = repoConNube()
  // Al día y todo guardado.
  let x = await leerSinGuardar(dir)
  assert.equal(x.total, 0)
  assert.equal(x.nube?.estado, 'al-dia')
  assert.equal(x.atencion, false)

  // Sin guardar: una memoria cambiada, una nota nueva, código cambiado y un archivo de sistema; el ruido no cuenta.
  escribir('.claude/memory/user/perro.md', '# Perro\n\nEl perro camina rápido.\n\nYa sube escaleras.\n')
  escribir('contenido/notas/idea.md', '# Idea\n\nGrabar el martes.\n')
  escribir('arbrain/src/a.ts', 'export const a = 2\n')
  escribir('objetivos.txt', 'uno\n')
  mkdirSync(path.join(dir, 'node_modules'), { recursive: true }); writeFileSync(path.join(dir, '.DS_Store'), '')
  x = await leerSinGuardar(dir)
  assert.equal(x.total, 4)
  assert.deepEqual(x.grupos.map(gr => [gr.area, gr.archivos.length]), [['memoria', 1], ['producto', 1], ['contenido', 1], ['sistema', 1]])
  assert.ok(x.masViejo, 'sabe de cuándo es lo más viejo')

  const mem = await leerDiffSinGuardar(dir, '.claude/memory/user/perro.md')
  assert.equal(mem.tipo, 'texto'); assert.equal(mem.estado, 'cambiado')
  assert.ok(mem.bloques[0].lineas.some(l => l.tipo === 'cambio' && l.partes.some(p => p.tipo === 'mas' && /rápido/.test(p.texto))), 'la memoria se lee como prosa con lo cambiado por palabras')
  const nueva = await leerDiffSinGuardar(dir, 'contenido/notas/idea.md')
  assert.equal(nueva.estado, 'nuevo'); assert.equal(nueva.mas, 3); assert.match(nueva.resumen, /nuevo/i)
  const cod = await leerDiffSinGuardar(dir, 'arbrain/src/a.ts')
  assert.equal(cod.tipo, 'codigo'); assert.equal(cod.mas, 1); assert.equal(cod.menos, 1)
  await assert.rejects(leerDiffSinGuardar(dir, '../fuera.md'), /inválida/)
  await assert.rejects(leerDiffSinGuardar(dir, 'arbrain/src/no-cambio.ts'), /sin guardar/)

  // Sin subir: un cambio guardado aquí que la nube no tiene.
  g('add', '-A'); g('commit', '-q', '-m', 'Perro: escaleras')
  x = await leerSinGuardar(dir)
  assert.equal(x.total, 0)
  assert.deepEqual([x.nube?.estado, x.nube?.adelante, x.nube?.atras], ['sin-subir', 1, 0])
  assert.ok(x.nube?.desde, 'desde cuándo hay algo sin subir')
  g('push', '-q', 'origin', 'main')

  // Por bajar: otra máquina subió algo y aquí ya se consultó la nube (fetch), pero no se juntó.
  writeFileSync(path.join(otro, 'otra.md'), 'de la otra máquina\n'); o('add', '-A'); o('commit', '-q', '-m', 'Otra máquina'); o('pull', '-q', '--rebase'); o('push', '-q')
  g('fetch', '-q')
  x = await leerSinGuardar(dir)
  assert.deepEqual([x.nube?.estado, x.nube?.adelante, x.nube?.atras], ['por-bajar', 0, 1])
  assert.ok(x.nube?.leida, 'sabe cuándo se consultó la nube')

  // Separados: además, un cambio propio sin subir. Es lo del 22–23 nov: pide atención.
  escribir('.claude/skills/perro/SKILL.md', '# Skill\n'); g('add', '-A'); g('commit', '-q', '-m', 'Skill del perro')
  x = await leerSinGuardar(dir)
  assert.deepEqual([x.nube?.estado, x.nube?.adelante, x.nube?.atras], ['separados', 1, 1])
  assert.equal(x.atencion, true)

  // Algo sin guardar desde hace dos días pide atención aunque sea poco.
  g('merge', '-q', '--no-edit', 'origin/main'); g('push', '-q', 'origin', 'main')
  escribir('vieja.md', 'olvidada\n')
  const antes = (Date.now() - 2 * DIA_MS) / 1000
  utimesSync(path.join(dir, 'vieja.md'), antes, antes)
  x = await leerSinGuardar(dir)
  assert.equal(x.nube?.estado, 'al-dia')
  assert.equal(x.total, 1)
  assert.equal(x.atencion, true)
  unlinkSync(path.join(dir, 'vieja.md'))
})

test('repo sin nube: lo dice en vez de inventar «al día»', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sin-nube-'))
  const g = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim()
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 'P'); g('config', 'user.email', 'p@example.com'); g('config', 'commit.gpgsign', 'false')
  writeFileSync(path.join(dir, 'a.md'), 'a\n'); g('add', '-A'); g('commit', '-q', '-m', 'Inicio')
  const x = await leerSinGuardar(dir)
  assert.equal(x.nube?.estado, 'sin-nube')
})
