// Los secretos del modo servidor (acceso.json con la contraseña, servidor.json con el
// tokenCli) quedan 0600/0700 en Unix y, en Windows, con una ACL solo del usuario actual y SYSTEM, sin herencia.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { carpetaPrivada, escribirPrivado, esPrivado, protegerRuta } from '../../scripts/servidor/privado.mjs'

const RAIZ = join(import.meta.dirname, '..', '..')
const WIN = process.platform === 'win32'
const nueva = () => mkdtempSync(join(tmpdir(), 'privado-acl-'))

test('control: un archivo creado de la forma común NO es privado (la prueba distingue)', () => {
  const dir = nueva()
  const f = join(dir, 'abierto.json')
  writeFileSync(f, '{}', { mode: 0o644 })
  assert.equal(esPrivado(f, 0o600), false)
  rmSync(dir, { recursive: true, force: true })
})

test('escribirPrivado: archivo y carpeta privados, contenido íntegro y sin temporales', () => {
  const base = nueva()
  const dir = join(base, 'daemon', 'config')
  const f = join(dir, 'servidor.json')
  escribirPrivado(f, JSON.stringify({ tokenCli: 'no-es-un-secreto-real' }) + '\n')
  assert.equal(JSON.parse(readFileSync(f, 'utf8')).tokenCli, 'no-es-un-secreto-real')
  assert.equal(esPrivado(f, 0o600), true)
  assert.equal(esPrivado(dir, 0o700), true)
  assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith('.tmp')), [])
  escribirPrivado(f, '{}\n')
  assert.equal(esPrivado(f, 0o600), true, 'reescribir no lo abre')
  rmSync(base, { recursive: true, force: true })
})

test('protegerRuta y carpetaPrivada cierran lo que ya existía abierto', () => {
  const base = nueva()
  const abierta = join(base, 'abierta')
  mkdirSync(abierta, { mode: 0o755 })
  const f = join(base, 'vieja.json')
  writeFileSync(f, '[]', { mode: 0o644 })
  assert.equal(esPrivado(f, 0o600), false)
  assert.equal(protegerRuta(f), true)
  assert.equal(esPrivado(f, 0o600), true)
  assert.equal(carpetaPrivada(abierta), true)
  assert.equal(esPrivado(abierta, 0o700), true)
  rmSync(base, { recursive: true, force: true })
})

test('A1: `servidor.mjs contrasena --nueva` deja acceso.json y su carpeta de configuración privados', () => {
  const datos = nueva()
  const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'servidor.mjs'), 'contrasena', '--nueva'], {
    env: { ...process.env, ARBRAIN_SERVIDOR_DATOS: datos }, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  })
  assert.equal(r.status, 0, 'la orden terminó mal')
  const config = join(datos, 'daemon', 'config')
  const acceso = join(config, 'acceso.json')
  assert.match(JSON.parse(readFileSync(acceso, 'utf8')).contrasena, /^.{32,}$/)
  assert.equal(esPrivado(acceso, 0o600), true, WIN ? 'acceso.json hereda la ACL abierta de la carpeta' : 'acceso.json no es 0600')
  assert.equal(esPrivado(config, 0o700), true, 'la carpeta de configuración no es privada')
  assert.equal(esPrivado(join(datos, 'daemon'), 0o700), true)
  rmSync(datos, { recursive: true, force: true })
})

test('servidor.mjs no vuelve a decidir los permisos a mano: usa el helper y no omite Windows', () => {
  const fuente = readFileSync(join(RAIZ, 'scripts', 'servidor.mjs'), 'utf8')
  assert.equal(/from '\.\/servidor\/privado\.mjs'/.test(fuente), true, 'servidor.mjs no importa el helper de archivos privados')
  assert.equal(/if \(!WIN\) try \{ chmodSync/.test(fuente), false, 'servidor.mjs sigue saltándose Windows al dejar privados sus archivos')
})

test('el estado del túnel (credencial) y el del teléfono se guardan privados', async () => {
  const base = nueva()
  const R = { config: join(base, 'config') }
  const conectar = await import('../../scripts/servidor/conectar.mjs')
  const telefono = await import('../../scripts/servidor/telefono.mjs')
  conectar.guardarEstado(R, { encendido: false, relay: 'https://relay.ejemplo.test' })
  telefono.guardarEstado(R, { encendido: false })
  assert.equal(esPrivado(conectar.rutaEstado(R), 0o600), true, 'conectar.json no es privado')
  assert.equal(esPrivado(telefono.rutaEstado(R), 0o600), true, 'telefono.json no es privado')
  assert.equal(esPrivado(R.config, 0o700), true, 'la carpeta de configuración no es privada')
  rmSync(base, { recursive: true, force: true })
})

test('la carpeta donde se apartan los marcadores vacíos del sandbox es privada', async () => {
  const base = nueva()
  const raiz = join(base, 'raiz')
  mkdirSync(raiz)
  writeFileSync(join(raiz, 'package-lock.json'), '')
  const { apartarMarcadoresVacios } = await import('../../scripts/servidor/marcadores-sandbox.mjs')
  const aparte = join(base, 'programa', 'marcadores-apartados-1')
  const { apartados, devolver } = apartarMarcadoresVacios(raiz, aparte)
  assert.deepEqual(apartados, ['package-lock.json'])
  assert.equal(esPrivado(aparte, 0o700), true, 'la carpeta de paso no es privada')
  devolver()
  rmSync(base, { recursive: true, force: true })
})
