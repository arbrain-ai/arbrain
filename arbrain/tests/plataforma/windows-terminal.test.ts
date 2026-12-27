/**
 * Terminal inferior en Windows (dic 2026). El motor de terminales ya existe en Windows: escucha en una
 * tubería con nombre derivada de `ARBRAIN_MOTOR_SOCK` (`motor/src/tuberia.rs`) y la web llega a ella por
 * `rutaConexionMotor`. Si el binario del motor está construido (`motor/target/debug/arbrain-motor.exe`, o
 * `ARBRAIN_MOTOR_BIN`), en Windows se prueba en vivo el camino de la web: saludo con el token de la apertura, abrir
 * PowerShell, escribir, leer, redimensionar y cerrar.
 */
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { rutaConexionMotor } from '../../src/lib/motor-plataforma'
import { saludo } from '../../src/lib/motor-saludo'

test('Windows: la ruta del socket se vuelve la tubería del motor; en Mac y Linux no cambia', () => {
  assert.equal(rutaConexionMotor('C:\\x\\config\\motor.sock', 'win32'), '\\\\.\\pipe\\arbrain-motor-e5e58cf456963bbd')
  assert.equal(rutaConexionMotor('\\\\.\\pipe\\propia', 'win32'), '\\\\.\\pipe\\propia')
  assert.equal(rutaConexionMotor('/Users/a/config/motor.sock', 'darwin'), '/Users/a/config/motor.sock')
  assert.equal(rutaConexionMotor('/home/a/config/motor.sock', 'linux'), '/home/a/config/motor.sock')
})

test('la web se conecta al motor por rutaConexionMotor y ya no avisa que Windows no tiene terminal', () => {
  const s = readFileSync(path.resolve(import.meta.dirname, '../../src/lib/motor.ts'), 'utf8')
  assert.match(s, /connect\(rutaConexionMotor\(motorSock\(\)\)\)/)
  assert.doesNotMatch(s, /avisoSinMotor/)
})

const BIN = process.env.ARBRAIN_MOTOR_BIN || path.resolve(import.meta.dirname, '../../motor/target/debug/arbrain-motor.exe')

/** Cliente mínimo del cable PROTO 1 (el mismo marco que `src/lib/motor.ts`). */
function cliente(ruta: string): Promise<{ pedir: (req: Record<string, unknown>) => Promise<Record<string, unknown>>; datos: () => string; cerrar: () => void }> {
  return new Promise((ok, mal) => {
    const s: Socket = connect(ruta)
    let buf = Buffer.alloc(0), next = 1, datos = ''
    const pendientes = new Map<number, (r: Record<string, unknown>) => void>()
    s.once('error', mal)
    s.on('data', d => {
      buf = Buffer.concat([buf, d])
      while (buf.length >= 9 && buf.length >= 9 + buf.readUInt32LE(5)) {
        const kind = buf.readUInt8(0), id = buf.readUInt32LE(1), len = buf.readUInt32LE(5), p = buf.subarray(9, 9 + len)
        buf = buf.subarray(9 + len)
        if (kind === 2) { datos += p.toString('utf8'); continue }
        pendientes.get(id)?.(JSON.parse(p.toString('utf8'))); pendientes.delete(id)
      }
    })
    s.once('connect', () => ok({
      pedir: req => new Promise(r => {
        const id = next++, p = Buffer.from(JSON.stringify(req)), h = Buffer.alloc(9)
        h.writeUInt8(1, 0); h.writeUInt32LE(id, 1); h.writeUInt32LE(p.length, 5)
        pendientes.set(id, r); s.write(Buffer.concat([h, p]))
      }),
      datos: () => datos,
      cerrar: () => s.destroy(),
    }))
  })
}

const esperar = async (seg: number, f: () => Promise<boolean>) => {
  for (const fin = Date.now() + seg * 1000; Date.now() < fin;) { if (await f()) return true; await new Promise(r => setTimeout(r, 150)) }
  return false
}

test('Windows real: la web abre PowerShell en el motor, escribe, lee, redimensiona y cierra', { skip: process.platform !== 'win32' || !existsSync(BIN) ? 'solo en Windows con el motor construido' : false, timeout: 90_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'arbrain-web-motor-'))
  const sock = path.join(dir, 'config', 'motor.sock')
  const token = 'ab'.repeat(32)
  const motor: ChildProcess = spawn(BIN, [], { env: { ...process.env, ARBRAIN_MOTOR_SOCK: sock, ARBRAIN_MOTOR_SECRETOS: 'stdin' }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
  motor.stdin!.write(JSON.stringify({ ARBRAIN_MOTOR_TOKEN: token }) + '\n')
  try {
    const ruta = rutaConexionMotor(sock)
    let c: Awaited<ReturnType<typeof cliente>> | null = null
    assert.ok(await esperar(10, async () => { try { c = await cliente(ruta); return true } catch { return false } }), `sin motor en ${ruta}`)
    const web = c!
    const hola = await web.pedir(saludo('arbrain-web', token))
    assert.equal(hola.res, 'hello')
    assert.equal(hola.auth, true)
    const t = await web.pedir({ op: 'spawn', cwd: dir, cols: 100, rows: 20, scrollback: null, shell_integration: true, colorfgbg: '15;0', command: null })
    assert.equal(t.res, 'spawned')
    const id = Number(t.id)
    const pantalla = async () => String((await web.pedir({ op: 'screen', id, lines: 40 })).text ?? '')
    assert.ok(await esperar(30, async () => (await pantalla()).includes('PS ')), await pantalla())
    assert.equal((await web.pedir({ op: 'attach', id })).res, 'attached')
    assert.equal((await web.pedir({ op: 'write', id, data: 'echo hola\r' })).res, 'ok')
    assert.ok(await esperar(20, async () => (await pantalla()).split('\n').some(l => l.trim() === 'hola')), await pantalla())
    assert.ok(web.datos().includes('hola'))
    assert.equal((await web.pedir({ op: 'resize', id, cols: 132, rows: 30 })).res, 'ok')
    assert.equal((await web.pedir({ op: 'write', id, data: "'ANCHO-' + $Host.UI.RawUI.WindowSize.Width\r" })).res, 'ok')
    assert.ok(await esperar(20, async () => (await pantalla()).split('\n').some(l => l.trim() === 'ANCHO-132')), await pantalla())
    assert.equal((await web.pedir({ op: 'kill', id })).res, 'ok')
    assert.ok(await esperar(10, async () => !((await web.pedir({ op: 'list' })).terms as { id: number }[]).some(x => x.id === id)))
    web.cerrar()
  } finally {
    motor.stdin!.end()
    await new Promise(r => {
      if (motor.exitCode !== null) return r(null)
      const t = setTimeout(() => { motor.kill(); r(null) }, 5000)
      motor.once('exit', () => { clearTimeout(t); r(null) })
    })
    rmSync(dir, { recursive: true, force: true })
  }
})
