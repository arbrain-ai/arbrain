#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { posix, resolve, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = resolve(fileURLToPath(new URL('..', import.meta.url)))
const windows = process.platform === 'win32'
const [accion] = process.argv.slice(2)

export function plan(accion, plataforma, env) {
  const win = plataforma === 'win32'
  const join = win ? win32.join : posix.join
  switch (accion) {
    case 'dev':
      return { exe: process.execPath, args: ['scripts/tauri.mjs', 'dev'], env: { MISSION_CONTROL_DESKTOP_PORT: env.MISSION_CONTROL_DESKTOP_PORT || '3000' } }
    case 'app':
      return { exe: process.execPath, args: ['scripts/tauri.mjs', 'build', '--bundles', win ? 'nsis' : 'app', '--no-sign'] }
    case 'open':
      return win
        ? { exe: join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Arbrain', 'Arbrain.exe'), args: [], suelto: true }
        : { exe: 'open', args: [join(env.HOME || homedir(), 'Applications', 'Arbrain.app')] }
    case 'logs':
      return win
        ? { exe: 'powershell.exe', args: ['-NoProfile', '-Command', 'Get-Content', '-LiteralPath', join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'ai.arbrain.app', 'logs', 'daemon.log'), '-Tail', '50', '-Wait'] }
        : { exe: 'tail', args: ['-f', '/tmp/mission-control-desktop.log'] }
    default:
      return null
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = plan(accion, process.platform, process.env)
  if (!p) {
    console.error('Uso: node scripts/escritorio-dev.mjs dev|app|open|logs')
    process.exit(2)
  }
  const hijo = spawn(p.exe, p.args, { cwd: raiz, env: { ...process.env, ...p.env }, stdio: p.suelto ? 'ignore' : 'inherit', detached: !!p.suelto, windowsHide: !p.suelto && windows })
  if (p.suelto) hijo.unref()
  else hijo.on('exit', (c) => process.exit(c ?? 1))
  hijo.on('error', (e) => { console.error(e.message); process.exit(1) })
}
