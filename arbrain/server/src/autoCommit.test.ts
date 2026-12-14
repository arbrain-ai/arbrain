import { afterEach, expect, it } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { allowed, publishCronChanges, SeguidorBloqueo, GRACIA_MANUAL_MS, TOPE_ARCHIVOS } from './autoCommit.js'
const dirs: string[] = []
// Ruta declarada por laboratorios-vigilante (RUTAS_POR_JOB): la usan las pruebas de publicación.
const LAB = 'contenido/youtube/intel/frontera/laboratorios'
const JOB = 'laboratorios-vigilante'
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim()
function fixture() {
 const dir = mkdtempSync(join(tmpdir(), 'publisher-test-')); dirs.push(dir)
 const remote = join(dir, 'remote.git'), root = join(dir, 'work')
 git(dir, 'init', '--bare', remote); git(dir, 'clone', remote, root)
 git(root, 'config', 'user.name', 'Test'); git(root, 'config', 'user.email', 'test@example.invalid'); git(root, 'checkout', '-b', 'main')
 writeFileSync(join(root, 'README'), 'baseline'); git(root, 'add', 'README'); git(root, 'commit', '-m', 'initial'); git(root, 'push', '-u', 'origin', 'main')
 mkdirSync(join(root, '.claude/memory'), { recursive: true }); mkdirSync(join(root, LAB), { recursive: true }); return { dir, root, remote }
}
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
it('publishes literal filenames without taking unrelated WIP', () => {
 const { root, remote } = fixture(); const name = `${LAB}/$(touch SHOULD_NOT_EXIST).md`
 writeFileSync(join(root, name), 'knowledge'); writeFileSync(join(root, 'README'), 'manual WIP')
 expect(publishCronChanges(root, JOB)).toMatch(/^published/)
 expect(git(remote, 'show', `main:${name}`)).toBe('knowledge'); expect(git(remote, 'show', 'main:README')).toBe('baseline')
 expect(readFileSync(join(root, 'README'), 'utf8')).toBe('manual WIP'); expect(git(root, 'diff', '--cached', '--name-only')).toBe('')
})
it('preserves existing staging byte-for-byte', () => {
 const { root } = fixture(); writeFileSync(join(root, 'README'), 'staged'); git(root, 'add', 'README'); const before = readFileSync(join(root, '.git/index'))
 writeFileSync(join(root, LAB, 'new.md'), 'new'); expect(publishCronChanges(root, JOB)).toContain('existing staged')
 expect(readFileSync(join(root, '.git/index'))).toEqual(before)
})
it('retries rejected push with no new dirty files', () => {
 const { root, remote } = fixture(); const hook = join(remote, 'hooks/pre-receive')
 writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 }); writeFileSync(join(root, LAB, 'new.md'), 'new')
 expect(() => publishCronChanges(root, JOB)).toThrow(); expect(git(root, 'status', '--porcelain')).toBe('')
 writeFileSync(hook, '#!/bin/sh\nexit 0\n'); expect(publishCronChanges(root, 'retry')).toBe('published 1 commit(s)')
 expect(git(remote, 'rev-parse', 'main')).toBe(git(root, 'rev-parse', 'HEAD'))
})
it('preserves staged files on commit rejection', () => {
 const { root } = fixture(); writeFileSync(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
 writeFileSync(join(root, LAB, 'new.md'), 'new'); expect(() => publishCronChanges(root, JOB)).toThrow()
 expect(git(root, 'diff', '--cached', '--name-only')).toBe(`${LAB}/new.md`)
})
it('gives a fresh manual commit 2 h to its author', () => {
 const { root, remote } = fixture(); const before = git(remote, 'rev-parse', 'main')
 writeFileSync(join(root, 'README'), 'draft'); git(root, 'add', 'README'); git(root, 'commit', '-m', 'unfinished manual change')
 expect(publishCronChanges(root, JOB)).toContain('manual commits'); expect(git(remote, 'rev-parse', 'main')).toBe(before)
})
it('memoria(<máquina>) commits are automatic; bare memoria: waits for its author', () => {
 const { root, remote } = fixture()
 writeFileSync(join(root, 'README'), 'rep'); git(root, 'add', 'README'); git(root, 'commit', '-m', 'memoria(reparador): punteros')
 expect(publishCronChanges(root, JOB)).toBe('published 1 commit(s)')
 writeFileSync(join(root, 'README'), 'conv'); git(root, 'add', 'README'); git(root, 'commit', '-m', 'memoria: nota de la conversación')
 expect(publishCronChanges(root, JOB)).toContain('await their author'); expect(git(remote, 'show', 'main:README')).toBe('rep')
})
it('publishes manual commits older than 2 h together with its own (14 dic 2026)', () => {
 const { root, remote } = fixture()
 writeFileSync(join(root, 'README'), 'manual'); git(root, 'add', 'README'); git(root, 'commit', '-m', 'memoria: algo de la conversación')
 writeFileSync(join(root, LAB, 'n.md'), 'novedad')
 const ahora = Date.now() + GRACIA_MANUAL_MS + 60_000
 expect(publishCronChanges(root, JOB, { ahora })).toBe('published 2 commit(s) (incl. 1 manual >2h)')
 expect(git(remote, 'show', 'main:README')).toBe('manual'); expect(git(remote, 'show', `main:${LAB}/n.md`)).toBe('novedad')
})
it('integrates a diverged origin with a conflict-free merge, keeping WIP and no stash', () => {
 const { root, remote, dir } = fixture(); const other = join(dir, 'other')
 git(dir, 'clone', '-b', 'main', remote, other); git(other, 'config', 'user.name', 'Other'); git(other, 'config', 'user.email', 'other@example.invalid')
 writeFileSync(join(other, 'remote'), 'remote'); git(other, 'add', '.'); git(other, 'commit', '-m', 'remote'); git(other, 'push')
 writeFileSync(join(root, 'local'), 'local'); git(root, 'add', 'local'); git(root, 'commit', '-m', 'auto(test): local')
 writeFileSync(join(root, 'README'), 'WIP')
 expect(publishCronChanges(root, JOB)).toMatch(/^published/)
 expect(git(remote, 'show', 'main:local')).toBe('local'); expect(git(remote, 'show', 'main:remote')).toBe('remote')
 expect(readFileSync(join(root, 'README'), 'utf8')).toBe('WIP'); expect(git(root, 'stash', 'list')).toBe('')
})
it('does not publish when origin conflicts; logs one exception, never a push to the phone', () => {
 const { root, remote, dir } = fixture(); const other = join(dir, 'other')
 git(dir, 'clone', '-b', 'main', remote, other); git(other, 'config', 'user.name', 'Other'); git(other, 'config', 'user.email', 'other@example.invalid')
 writeFileSync(join(other, 'README'), 'theirs'); git(other, 'commit', '-am', 'remote edit'); git(other, 'push')
 writeFileSync(join(root, 'README'), 'ours'); git(root, 'commit', '-am', 'auto(test): local edit')
 const before = git(root, 'rev-parse', 'HEAD'); const remoto = git(remote, 'rev-parse', 'main'); const excepciones: unknown[] = []
 expect(publishCronChanges(root, JOB, { excepcion: e => excepciones.push(e) })).toContain('conflicts')
 expect(git(root, 'rev-parse', 'HEAD')).toBe(before); expect(git(remote, 'rev-parse', 'main')).toBe(remoto)
 expect(excepciones).toHaveLength(1); expect(git(root, 'status', '--porcelain')).toBe('')
})
it('a block lasting more than 2 h is reported once per incident', () => {
 const s = new SeguidorBloqueo(); const t0 = 1_000_000
 expect(s.registrar('blocked: x', t0)).toBe(false)
 expect(s.registrar('blocked: x', t0 + GRACIA_MANUAL_MS + 1)).toBe(true)
 expect(s.registrar('blocked: x', t0 + 3 * GRACIA_MANUAL_MS)).toBe(false)
 expect(s.registrar('published 1 commit(s)', t0 + 4 * GRACIA_MANUAL_MS)).toBe(false)
 expect(s.registrar('blocked: y', t0 + 5 * GRACIA_MANUAL_MS)).toBe(false)
})
it('memory is never swept by a cron, even one that declares other paths', () => {
 const { root, remote } = fixture()
 writeFileSync(join(root, '.claude/memory/nota.md'), 'de la conversación'); writeFileSync(join(root, LAB, 'n.md'), 'x')
 expect(publishCronChanges(root, JOB)).toMatch(/^published/)
 expect(git(remote, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('.claude/memory/nota.md')
 expect(git(root, 'status', '--porcelain', '-uall')).toContain('.claude/memory/nota.md')
})
it('rejects an unpublished submodule commit even without upstream', () => {
 const { root, remote, dir } = fixture(); const sub = join(root, 'negocio/saas-factory-community')
 git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-b', 'main', remote, 'negocio/saas-factory-community')
 git(root, 'commit', '-m', 'register submodule'); git(root, 'push')
 git(sub, 'config', 'user.name', 'Test'); git(sub, 'config', 'user.email', 'test@example.invalid')
 git(sub, 'checkout', '--detach'); writeFileSync(join(sub, 'unpublished'), 'unique')
 git(sub, 'add', 'unpublished'); git(sub, 'commit', '-m', 'not on remote')
 const before = git(root, 'rev-parse', 'HEAD')
 expect(publishCronChanges(root, 'daily')).toContain('submodule commit is not published')
 expect(git(root, 'rev-parse', 'HEAD')).toBe(before)
 expect(git(root, 'diff', '--cached', '--name-only')).toBe('')
})

it('does not publish knowledge while another cron is compiling it', () => {
 const { root, remote } = fixture()
 mkdirSync(join(root, '.claude/knowledge'), { recursive: true })
 mkdirSync(join(root, '.claude/hooks/tmp'), { recursive: true })
 const lock = join(root, '.claude/hooks/tmp/compile.lock')
 writeFileSync(lock, String(Date.now()))
 writeFileSync(join(root, '.claude/knowledge/partial.md'), 'partial wiki')
 writeFileSync(join(root, LAB, 'complete.md'), 'finished')
 expect(publishCronChanges(root, JOB)).toMatch(/^published/)
 expect(publishCronChanges(root, 'knowledge-compile')).toBe('up-to-date')
 expect(git(remote, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('partial.md')
 expect(git(remote, 'show', `main:${LAB}/complete.md`)).toBe('finished')
 expect(readFileSync(join(root, '.claude/knowledge/partial.md'), 'utf8')).toBe('partial wiki')
 rmSync(lock)
 writeFileSync(join(root, '.claude/knowledge/partial.md'), 'complete wiki')
 expect(publishCronChanges(root, 'knowledge-compile')).toMatch(/^published/)
 expect(git(remote, 'show', 'main:.claude/knowledge/partial.md')).toBe('complete wiki')
})

it('publica los transcripts del Cuartel y nada más de la carpeta del canal (24 nov 2026)', () => {
  expect(allowed('contenido/youtube/intel/a16z/transcripts/20261123_RwYz8XhZiu0.md', 'cuartel-sensor')).toBe(false) // 14 dic: a store/
  expect(allowed('contenido/youtube/intel/a16z/notas.md', 'cuartel-sensor')).toBe(false)
  expect(allowed('contenido/youtube/intel/a16z/transcripts/sub/x.md', 'cuartel-sensor')).toBe(false)
  expect(allowed('contenido/youtube/intel/a16z/transcripts/x.json', 'cuartel-sensor')).toBe(false)
  expect(allowed('contenido/youtube/videos/x/transcripts/y.md', 'cuartel-sensor')).toBe(false)
})
it('cada job publica solo sus rutas; nadie publica la memoria (14 dic 2026)', () => {
  const t = 'contenido/youtube/intel/a16z/transcripts/20261123_RwYz8XhZiu0.md'
  expect(allowed(t, 'cola-publicacion')).toBe(false)
  expect(allowed('contenido/youtube/lunes/2026-12-14.md', 'pagina-lunes')).toBe(true)
  expect(allowed('contenido/youtube/lunes/2026-12-14.md', 'tareas-espejo')).toBe(false)
  for (const j of ['tareas-espejo', 'cola-publicacion', 'hipocampo', 'knowledge-compile', 'laboratorios-vigilante'])
    expect(allowed('.claude/memory/project/fundadores/x.md', j)).toBe(false)
  expect(allowed('negocio/saas-factory-community', 'cualquiera')).toBe(true)
})

it('gobierno (frente C): os-audit, reparador y metabolismo publican sus reportes, nunca la memoria', () => {
  expect(allowed('.claude/audits/2026-12-20-os-audit.md', 'os-audit')).toBe(true)
  expect(allowed('.claude/audits/correcciones.json', 'reparador')).toBe(true)
  expect(allowed('.claude/MAPA.md', 'reparador')).toBe(true)
  expect(allowed('.claude/audits/2027-01-01-metabolismo.md', 'metabolismo')).toBe(true)
  expect(allowed('.claude/memory/MEMORY-indice.md', 'reparador')).toBe(false)
  expect(allowed('.claude/audits/x.md', 'cuartel-sensor')).toBe(false)
})

it('a cron that writes more than 50 files or 1 MB does not publish them in git (14 dic 2026)', () => {
  const { root, remote } = fixture(); const before = git(remote, 'rev-parse', 'main'); const exc: string[] = []
  for (let i = 0; i <= TOPE_ARCHIVOS; i++) writeFileSync(join(root, LAB, `n${i}.md`), 'x')
  expect(publishCronChanges(root, JOB, { excepcion: e => exc.push(e.tipo) })).toContain('skipped: output too big')
  expect(git(remote, 'rev-parse', 'main')).toBe(before); expect(exc).toEqual(['salida-grande'])
  const { root: r2, remote: rem2 } = fixture(); const b2 = git(rem2, 'rev-parse', 'main')
  writeFileSync(join(r2, LAB, 'grande.md'), 'y'.repeat(1024 * 1024 + 1))
  expect(publishCronChanges(r2, JOB)).toContain('skipped'); expect(git(rem2, 'rev-parse', 'main')).toBe(b2)
  writeFileSync(join(r2, LAB, 'grande.md'), 'chico'); expect(publishCronChanges(r2, JOB)).toBe('published 1 commit(s)')
})
