// La prueba del sello del marcador (etapa 2 del modelo del mundo, CONTRATO etapa 2 §4), verificada con git en vivo: sobre un
// repo temporal que imita al laboratorio (sello, commit posterior, remoto con su último push) y, si el laboratorio real está en
// esta máquina, sobre él (solo lectura). Lo que se prueba: que cada cifra sale de git o del archivo, y que cualquier edición
// después del sello se ve.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { hoyCivil, leerMarcador, repoDeUrl, rutaVisible, verificarSello } from '../../src/features/mundo/marcador/servidor'
import { dirEstado, dirLab, SELLO } from '../../src/features/mundo/marcador/lab.mjs'

const RAIZ = fs.mkdtempSync(path.join(tmpdir(), 'marcador-sello-'))
before(() => {
  const vacio = path.join(RAIZ, 'gitconfig-vacio')
  fs.writeFileSync(vacio, '')
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: vacio, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Prueba', GIT_AUTHOR_EMAIL: 'prueba@ejemplo.invalid', GIT_COMMITTER_NAME: 'Prueba', GIT_COMMITTER_EMAIL: 'prueba@ejemplo.invalid',
  })
})
after(() => fs.rmSync(RAIZ, { recursive: true, force: true }))

const git = (dir: string, args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
const sha = (t: string | Buffer) => createHash('sha256').update(t).digest('hex')
const PRED = 'id,pregunta,fecha_resolucion,mercado,modelo_directo,simulacion\nP01,"¿Uno, sí?",2026-12-31,0.785,0.806,0.7857\nP02,¿Dos?,2027-03-31,0.161,0.092,0.0714\n'
const RES = 'id,resultado,fecha,fuente\nP01,1,2026-12-31,https://ejemplo.invalid/p01\nP02,,,https://ejemplo.invalid/p02\n'

let n = 0
/** Un laboratorio con la misma forma: prerregistro, el sello (PREDICCIONES.csv) y un commit posterior que no lo toca. */
function lab() {
  const dir = path.join(RAIZ, `lab-${++n}`)
  fs.mkdirSync(dir)
  git(dir, ['init', '-q', '-b', 'main'])
  fs.writeFileSync(path.join(dir, 'PREGUNTAS.md'), '# preguntas\n')
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Prerregistro'])
  fs.writeFileSync(path.join(dir, 'PREDICCIONES.csv'), PRED)
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Predicciones selladas'])
  const sello = git(dir, ['rev-parse', '--short', 'HEAD'])
  fs.writeFileSync(path.join(dir, 'RESOLUCIONES.csv'), RES)
  fs.writeFileSync(path.join(dir, 'ENTREGA.md'), '| P01 | Pasa uno (31 dic) | 78.5% |\n')
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Marcador y entrega'])
  return { dir, sello, opciones: { commit: sello, shaAnunciado: sha(PRED) } }
}

test('sello intacto: el commit existe, el SHA-256 sale de git y del disco, coincide con el anunciado y nadie lo tocó', async () => {
  const { dir, sello, opciones } = lab()
  const s = await verificarSello(dir, opciones)
  assert.equal(s.existe, true)
  assert.equal(s.commitCompleto, git(dir, ['rev-parse', sello]))
  assert.equal(s.mensaje, 'Predicciones selladas')
  assert.ok(s.fecha && !Number.isNaN(Date.parse(s.fecha)))
  assert.equal(s.enHistoria, true)
  assert.equal(s.shaSellado, sha(PRED))
  assert.equal(s.shaActual, sha(PRED))
  assert.equal(s.coincide, true)
  assert.equal(s.coincideAnunciado, true)
  assert.deepEqual(s.cambiosDespues, [])
  assert.equal(s.sinCommitear, false)
  assert.equal(s.intacto, true)
  assert.deepEqual(s.errores, [])
  // Sin remoto: no lo sabe y lo dice.
  assert.equal(s.remoto.url, null)
  assert.equal(s.remoto.tieneCommit, null)
  assert.match(s.remoto.detalle, /no tiene el remoto «origin»/)
})

test('el remoto: lo que el repo sabe de su último contacto (push o fetch), sin red y sin credenciales a la vista', async () => {
  const { dir, sello, opciones } = lab()
  git(dir, ['remote', 'add', 'origin', 'https://usuario:secreto@github.com/ejemplo/predicciones.git'])
  // Nunca habló con el remoto: no hay origin/main.
  let s = await verificarSello(dir, opciones)
  assert.equal(s.remoto.url, 'https://github.com/ejemplo/predicciones.git')
  assert.equal(s.remoto.repo, 'ejemplo/predicciones')
  assert.equal(s.remoto.tieneCommit, null)
  assert.match(s.remoto.detalle, /nunca ha hablado con ejemplo\/predicciones/)
  // Un push deja origin/main y su reflog (como el del 2 dic): ya sabe que lo tiene y cuándo habló.
  git(dir, ['update-ref', '-m', 'update by push', 'refs/remotes/origin/main', 'HEAD'])
  s = await verificarSello(dir, opciones)
  assert.equal(s.remoto.tieneCommit, true)
  assert.equal(s.remoto.como, 'push')
  assert.ok(s.remoto.ultimoContacto && !Number.isNaN(Date.parse(s.remoto.ultimoContacto)))
  assert.match(s.remoto.detalle, /contiene .* según el último contacto local \(push\)/)
  // Si lo último que el remoto tiene es anterior al sello, no lo tiene.
  git(dir, ['update-ref', '-m', 'fetch: fast-forward', 'refs/remotes/origin/main', `${sello}~1`])
  s = await verificarSello(dir, opciones)
  assert.equal(s.remoto.tieneCommit, false)
  assert.equal(s.remoto.como, 'fetch')
  assert.equal(repoDeUrl('git@github.com:dueno/repo.git'), 'dueno/repo')
  assert.equal(repoDeUrl('https://gitlab.com/x/y'), null)
})

test('cualquier edición después del sello se ve: archivo cambiado, cambio sin commit, commit posterior', async () => {
  const { dir, opciones } = lab()
  const pred = path.join(dir, 'PREDICCIONES.csv')
  fs.writeFileSync(pred, PRED.replace('0.785', '0.795'))
  let s = await verificarSello(dir, opciones)
  assert.equal(s.coincide, false)
  assert.equal(s.coincideAnunciado, true, 'el commit sellado sigue siendo el anunciado')
  assert.equal(s.sinCommitear, true)
  assert.equal(s.intacto, false)
  git(dir, ['commit', '-q', '-am', 'Ajuste de predicciones'])
  s = await verificarSello(dir, opciones)
  assert.equal(s.cambiosDespues.length, 1)
  assert.equal(s.sinCommitear, false)
  assert.equal(s.intacto, false)
  // Otro SHA anunciado: el sello no es el que se dijo.
  const { dir: otro, sello } = lab()
  s = await verificarSello(otro, { commit: sello, shaAnunciado: '0'.repeat(64) })
  assert.equal(s.coincideAnunciado, false)
  assert.equal(s.intacto, false)
})

test('si el commit sellado no existe (o no es un repo), lo dice; el SHA del archivo de hoy se calcula igual', async () => {
  const { dir } = lab()
  let s = await verificarSello(dir, { commit: 'abcdef1', shaAnunciado: sha(PRED) })
  assert.equal(s.existe, false)
  assert.equal(s.shaActual, sha(PRED))
  assert.match(s.errores.join(' '), /El commit abcdef1 no existe/)
  const suelto = path.join(RAIZ, 'sin-git')
  fs.mkdirSync(suelto); fs.writeFileSync(path.join(suelto, 'PREDICCIONES.csv'), PRED)
  s = await verificarSello(suelto, { commit: 'abcdef1' })
  assert.equal(s.existe, false)
  assert.match(s.errores.join(' '), /no es un repositorio de git/)
})

test('leerMarcador: el laboratorio de ARBRAIN_MUNDO_LAB con su marcador, su sello y la última revisión de la rutina', async () => {
  const { dir } = lab()
  const estado = path.join(RAIZ, 'estado-lectura')
  const env = { ...process.env, ARBRAIN_MUNDO_LAB: dir, ARBRAIN_MUNDO_DIR: estado } as NodeJS.ProcessEnv
  fs.mkdirSync(dirEstado(env), { recursive: true })
  fs.writeFileSync(path.join(dirEstado(env), 'revision.json'), JSON.stringify({ revisado: '2027-01-01T13:15:00.000Z', preguntas: { P02: { estado: 'revisar', detalle: 'El criterio cambió.' } } }))
  const x = await leerMarcador({ env, ahora: new Date('2027-01-01T18:00:00Z') })
  assert.deepEqual(x.errores, [])
  assert.equal(x.lab.existe, true)
  assert.equal(x.marcador?.resueltas, 1)
  assert.equal(x.marcador?.hoy, '2027-01-01')
  assert.equal(x.marcador?.filas[0].etiqueta, 'Pasa uno')
  assert.equal(x.marcador?.filas[1].revision, 'El criterio cambió.')
  assert.ok(x.sello, 'el sello se verifica en cada lectura')
  assert.equal(x.revision?.revisado, '2027-01-01T13:15:00.000Z')
  // Un ensayo con ARBRAIN_MUNDO_HOY cuenta los días desde esa fecha y lo dice.
  const ensayo = await leerMarcador({ env: { ...env, ARBRAIN_MUNDO_HOY: '2027-04-03T13:00:00Z' } })
  assert.equal(ensayo.marcador?.hoy, '2027-04-03')
  assert.match(ensayo.errores.join(' '), /Ensayo: hoy cuenta como 2027-04-03/)
  // Sin laboratorio: lo dice, no inventa ceros.
  const nada = await leerMarcador({ env: { ...env, ARBRAIN_MUNDO_LAB: path.join(RAIZ, 'no-existe') } })
  assert.equal(nada.marcador, null)
  assert.match(nada.errores[0], /No encuentro el laboratorio/)
})

test('la carpeta del laboratorio se configura en un solo lugar y lo que se muestra no lleva el usuario', () => {
  assert.equal(dirLab({ ARBRAIN_MUNDO_LAB: '/tmp/otro-lab' }), path.resolve('/tmp/otro-lab'))
  assert.ok(dirLab({}).endsWith(path.join('Developer', 'labs', 'mapa-mundo-ia', '2026-12-02-fase-1')))
  assert.equal(rutaVisible(path.join(homedir(), 'Developer', 'labs')), `~${path.sep}Developer${path.sep}labs`)
  assert.equal(rutaVisible('/tmp/x'), '/tmp/x')
  assert.equal(hoyCivil(new Date('2027-01-01T05:30:00Z')), '2026-12-31', 'la fecha civil es la de México')
})

test('el laboratorio real (si está en esta máquina): sello intacto con el SHA-256 anunciado, verificado en vivo', { skip: !fs.existsSync(path.join(dirLab(), '.git')) && 'sin laboratorio' }, async () => {
  const s = await verificarSello(dirLab())
  assert.equal(s.existe, true)
  assert.equal(s.shaSellado, SELLO.sha256Anunciado)
  assert.equal(s.shaActual, SELLO.sha256Anunciado)
  assert.equal(s.intacto, true, JSON.stringify(s.errores))
})
