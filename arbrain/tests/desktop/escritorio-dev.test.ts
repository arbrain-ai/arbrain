import assert from 'node:assert/strict'
import test from 'node:test'
import { plan } from '../../scripts/escritorio-dev.mjs'

type Plan = { exe: string; args: string[]; env?: Record<string, string>; suelto?: boolean }
const p = (accion: string, plataforma: string, env: Record<string, string> = {}) => plan(accion, plataforma, env) as Plan

test('en macOS cada comando hace lo mismo que el script anterior de package.json', () => {
  assert.deepEqual(p('dev', 'darwin').args, ['scripts/tauri.mjs', 'dev'])
  assert.equal(p('dev', 'darwin').env?.MISSION_CONTROL_DESKTOP_PORT, '3000')
  assert.deepEqual(p('app', 'darwin').args, ['scripts/tauri.mjs', 'build', '--bundles', 'app', '--no-sign'])
  assert.deepEqual(p('open', 'darwin', { HOME: '/Users/x' }), { exe: 'open', args: ['/Users/x/Applications/Arbrain.app'] })
  assert.deepEqual(p('logs', 'darwin'), { exe: 'tail', args: ['-f', '/tmp/mission-control-desktop.log'] })
})

test('en Windows el puerto no va en línea, la app es el instalador NSIS y abrir y ver la bitácora usan sus rutas', () => {
  assert.equal(p('dev', 'win32', { MISSION_CONTROL_DESKTOP_PORT: '3100' }).env?.MISSION_CONTROL_DESKTOP_PORT, '3100')
  assert.deepEqual(p('app', 'win32').args, ['scripts/tauri.mjs', 'build', '--bundles', 'nsis', '--no-sign'])
  const abrir = p('open', 'win32', { LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' })
  assert.match(abrir.exe, /AppData.Local.Arbrain.Arbrain\.exe$/)
  assert.equal(abrir.suelto, true)
  const logs = p('logs', 'win32', { APPDATA: 'C:\\Users\\x\\AppData\\Roaming' })
  assert.equal(logs.exe, 'powershell.exe')
  assert.ok(logs.args.some((a) => /Roaming.ai\.arbrain\.app.logs.daemon\.log$/.test(a)))
  assert.ok(logs.args.includes('-Wait'))
})

test('una acción desconocida no ejecuta nada', () => {
  assert.equal(plan('borrar', 'win32', {}), null)
})
