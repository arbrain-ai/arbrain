// instalar.ps1, requisitos.ps1 y desinstalar.ps1: el instalador de entrada de Windows en
// PowerShell 5.1, sin Git Bash y sin -ExecutionPolicy Bypass. Las pruebas estáticas corren en todos los sistemas
// (el .ps1 nombra los mismos pasos, estados y opciones de prueba que el .sh); las de ejecución solo en Windows, con un
// repo falso, un `claude` falso y un HOME temporal: nada se instala ni se baja.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const RAIZ = join(import.meta.dirname, '..', '..')
const WIN = process.platform === 'win32'
const DIR = join(RAIZ, 'scripts', 'instalar')
const leer = (...partes: string[]) => readFileSync(join(RAIZ, ...partes), 'utf8')
const PS1 = { instalar: join(DIR, 'instalar.ps1'), requisitos: join(DIR, 'requisitos.ps1'), desinstalar: join(DIR, 'desinstalar.ps1') }
const sinComentarios = (t: string) => t.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')

test('ps1: las fases de instalar.ps1 son las de instalar.sh, en el mismo orden', () => {
  const orden = (t: string, re: RegExp) => [...new Set([...t.matchAll(re)].map((m) => m[1]))]
  const sh = orden(sinComentarios(leer('scripts', 'instalar', 'instalar.sh')), /(?:^|[;&|{()]|\bthen|\belse)\s*fase ([a-z][a-z-]*)/gm)
  const ps = orden(sinComentarios(readFileSync(PS1.instalar, 'utf8')), /\bFase '([a-z][a-z-]*)'/g)
  assert.deepEqual(sh, ['rama', 'requisitos', 'arranque', 'login', 'carpetas', 'semilla', 'programa', 'arranque-auto', 'sesion', 'app', 'cierre'])
  assert.deepEqual(ps, sh)
})

test('ps1: mismos estados de salida, opciones y variables de prueba que el .sh', () => {
  const estados = (t: string) => new Set([...t.matchAll(/\b(INSTALAR_(?:OK|SIGUE \w+|ESPERA|FALTA|PREGUNTA \S+)|CARPETA_ANTERIOR|REQUISITOS_(?:OK|ESPERA|FALTA)|DESINSTALADO|DESINSTALAR_FALTA)\b/g)].map((m) => m[1]))
  for (const nombre of ['instalar', 'requisitos', 'desinstalar'] as const) {
    const sh = estados(leer('scripts', 'instalar', `${nombre}.sh`)), ps = estados(readFileSync(PS1[nombre], 'utf8'))
    for (const e of sh) assert.ok(ps.has(e), `${nombre}.ps1 no emite ${e}`)
  }
  const ps = readFileSync(PS1.instalar, 'utf8'), sh = leer('scripts', 'instalar', 'instalar.sh')
  for (const v of new Set(sh.match(/ARBRAIN_INSTALAR_[A-Z_]+/g))) assert.ok(ps.includes(v), `instalar.ps1 no lee ${v}`)
  for (const o of ['--sin-sesion', '--reemplazar-app-vieja']) assert.ok(ps.includes(o), o)
  for (const c of ['servidor.mjs', 'escritorio.mjs', 'arranque-automatico', 'sembrar.py', 'mi-arbrain', 'claude auth login --claudeai']) assert.ok(ps.includes(c) || ps.includes(c.replace('claude auth login --claudeai', "'auth login --claudeai'")), c)
  const des = readFileSync(PS1.desinstalar, 'utf8')
  for (const c of ['RESTAURAR.txt', 'Arbrain-respaldos', '-desinstalado', 'escritorio.json', 'datos-ai.arbrain.servidor', 'Arbrain-app', 'arbrain\\EDICION', 'ai.arbrain.servidor', 'detener', 'arranque-automatico desactivar']) assert.ok(des.includes(c), `desinstalar.ps1 sin ${c}`)
})

test('ps1: ningún .ps1 usa -ExecutionPolicy Bypass y todos se leen bien en PowerShell 5.1 (BOM o ASCII)', () => {
  for (const [nombre, ruta] of Object.entries(PS1)) {
    const bytes = readFileSync(ruta)
    const conBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    assert.ok(conBom || ![...bytes].some((b) => b > 127), `${nombre}.ps1 tiene acentos sin BOM: PowerShell 5.1 los leería como ANSI`)
    assert.doesNotMatch(sinComentarios(bytes.toString('utf8')), /Bypass/i, nombre)
  }
})

test('requisitos.ps1: entorno.sh y la huella del instalador de Claude coinciden con requisitos.sh y suscripcion.ts', () => {
  const ps = readFileSync(PS1.requisitos, 'utf8'), sh = leer('scripts', 'instalar', 'requisitos.sh')
  const entornoSh = sh.match(/<<'ENTORNO'\n([\s\S]*?)\nENTORNO\n/)?.[1]
  const entornoPs = ps.match(/\$ENTORNO_SH = @'\r?\n([\s\S]*?)\r?\n'@/)?.[1]
  assert.ok(entornoSh && entornoPs)
  assert.equal(entornoPs, entornoSh, 'el entorno.sh que deja el .ps1 es el del .sh')
  const huellasTs = leer('server', 'src', 'cliente', 'suscripcion.ts').match(/HUELLAS_INSTALADOR_PS1[^=]*=\s*\[([^\]]*)\]/)?.[1].match(/[0-9a-f]{64}/g)
  const huellasPs = ps.match(/\$HUELLAS_INSTALADOR = @\(([^)]*)\)/)?.[1].match(/[0-9a-f]{64}/g)
  assert.ok(huellasTs?.length && huellasPs?.length)
  assert.deepEqual(huellasPs, huellasTs)
  assert.match(sinComentarios(ps), /-ExecutionPolicy RemoteSigned -File \$script/, 'el instalador de Claude se ejecuta desde un archivo ya verificado')
  assert.doesNotMatch(sinComentarios(ps), /\|\s*iex\b|Invoke-Expression/i)
})

test('requisitos.sh: en Windows el instalador de Claude se verifica y se ejecuta desde un archivo, sin `iex` ni Bypass', () => {
  const sh = sinComentarios(leer('scripts', 'instalar', 'requisitos.sh'))
  assert.doesNotMatch(sh, /\biex\b|\birm\b|Invoke-Expression|Bypass/i)
  assert.match(sh, /-ExecutionPolicy RemoteSigned -File/)
  assert.match(sh, /Get-AuthenticodeSignature/)
  const huellasTs = leer('server', 'src', 'cliente', 'suscripcion.ts').match(/HUELLAS_INSTALADOR_PS1[^=]*=\s*\[([^\]]*)\]/)?.[1].match(/[0-9a-f]{64}/g)
  assert.ok(huellasTs?.length)
  assert.deepEqual(sh.match(/[0-9a-f]{64}/g), huellasTs, 'la huella de requisitos.sh es la de suscripcion.ts')
})

test('INSTALAR.md: Windows sin Git usa instalar.ps1 desde la etiqueta firmada, sin Bypass', () => {
  const guia = leer('..', 'INSTALAR.md')
  assert.match(guia, /git show "\$V:arbrain\/scripts\/instalar\/instalar\.ps1"|git show \$\{?V\}?:arbrain\/scripts\/instalar\/instalar\.ps1/, 'baja el .ps1 de la etiqueta')
  assert.match(guia, /-ExecutionPolicy RemoteSigned -File/)
  assert.doesNotMatch(guia, /Bypass/)
  assert.doesNotMatch(guia, /guarda cada bloque/i, 'ya no se le pide a Claude convertir los bloques de bash a mano')
  assert.match(guia, /desinstalar\.ps1/)
})

// ── Ejecución real (solo Windows) ─────────────────────────────────────────────────────────────────────────────────────

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const hayPython = WIN && spawnSync('python', ['--version'], { encoding: 'utf8' }).status === 0
const saltar = !WIN ? 'solo Windows' : false

function ps(args: string[], env: NodeJS.ProcessEnv, timeout = 120_000) {
  const temp = mkdtempSync(join(tmpdir(), 'ps-salida-'))
  const salida = join(temp, 'salida.txt')
  const fd = openSync(salida, 'w')
  // Archivo y no pipes: lo que se deja corriendo en segundo plano no debe retener la salida de esta corrida.
  const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', ...args], { stdio: ['ignore', fd, fd], env, timeout })
  closeSync(fd)
  return { status: r.status, stdout: readFileSync(salida, 'utf8').replace(/\r/g, ''), error: r.error }
}

test('ps1: los tres .ps1 se analizan sin errores en PowerShell 5.1', { skip: saltar }, () => {
  for (const ruta of Object.values(PS1)) {
    const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile($env:ARCHIVO,[ref]$t,[ref]$e);$e | ForEach-Object { $_.ToString() };exit $e.Count`], { encoding: 'utf8', env: { ...process.env, ARCHIVO: ruta } })
    assert.equal(r.status, 0, `${ruta}\n${r.stdout}`)
  }
})

function escribir(ruta: string, texto: string) {
  mkdirSync(join(ruta, '..'), { recursive: true })
  writeFileSync(ruta, texto)
}

/** Repo falso con VERSION y los scripts que llama instalar.ps1; USERPROFILE con un `claude` que tiene sesión si existe ~\.sesion. */
function montar() {
  const base = mkdtempSync(join(tmpdir(), 'instalar-ps1-'))
  const home = join(base, 'home'), repo = join(home, 'Arbrain'), bin = join(base, 'bin')
  mkdirSync(join(home, 'AppData', 'Roaming'), { recursive: true }); mkdirSync(join(home, 'AppData', 'Local'), { recursive: true })
  escribir(join(bin, 'claude.cmd'), [
    '@echo off',
    'if not "%1 %2"=="auth status" goto otro',
    'if exist "%USERPROFILE%\\.sesion" (echo {"loggedIn":true}) else (echo {"loggedIn":false})',
    'exit /b 0',
    ':otro',
    'if "%1"=="--version" (echo 2.0.0 ^(Claude Code^)) else (echo claude %* >> "%USERPROFILE%\\llamadas")',
    '',
  ].join('\r\n'))
  escribir(join(repo, 'VERSION'), '0.2.99\n')
  escribir(join(repo, 'arbrain', 'scripts', 'instalar', 'requisitos.ps1'), [
    "$ARB = Join-Path $env:USERPROFILE '.arbrain'",
    'New-Item -ItemType Directory -Force -Path $ARB | Out-Null',
    "Set-Content -LiteralPath (Join-Path $ARB 'entorno.ps1') -Value @(\"`$env:Path = '" + bin + ";' + `$env:Path\", \"`$env:PY = 'python'\")",
    "Add-Content -LiteralPath (Join-Path $env:USERPROFILE 'llamadas') -Value 'requisitos'",
    "$s = if (Test-Path (Join-Path $env:USERPROFILE '.sesion')) { 'si' } else { 'no' }",
    '[Console]::Out.WriteLine("REQUISITOS_OK node=v22 python=3 claude=2 sesion=$s")',
    '',
  ].join('\r\n'))
  escribir(join(repo, 'arbrain', 'scripts', 'servidor.mjs'), `import fs from 'node:fs'; import p from 'node:path'; const H = process.env.USERPROFILE
const a = process.argv.slice(2), marca = p.join(H, '.arbrain', 'corriendo')
const anotar = (s) => fs.appendFileSync(p.join(H, 'llamadas'), s + '\\n')
if (a[0] === 'estado') console.log(fs.existsSync(marca) ? '[arbrain] Corriendo (pid 1)' : '[arbrain] No está corriendo.')
else if (a[0] === 'arranque-automatico' || a[0] === 'abrir') anotar(a.join(' '))
else { anotar('arranque'); setTimeout(() => fs.writeFileSync(marca, ''), 600); setTimeout(() => {}, 4000) }
`)
  escribir(join(repo, 'arbrain', 'scripts', 'escritorio.mjs'), `import fs from 'node:fs'; import p from 'node:path'; const H = process.env.USERPROFILE
fs.appendFileSync(p.join(H, 'llamadas'), 'app ' + process.argv.slice(2).join(' ') + ' sesion=' + (fs.existsSync(p.join(H, '.sesion')) ? 'si' : 'no') + '\\n')
`)
  escribir(join(repo, 'arbrain', 'cerebro', 'sembrar.py'), 'import pathlib\np = pathlib.Path(".claude/memory/MEMORY.md")\np.parent.mkdir(parents=True, exist_ok=True)\np.exists() or p.write_text("semilla")\n')
  const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, encoding: 'utf8' })
  git('init', '-q', '-b', 'main'); git('config', 'core.autocrlf', 'false'); git('add', '-A'); git('commit', '-qm', 'Arbrain v0.2.99')
  const entorno = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
    ...process.env, NODE_ENV: 'test', HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    PATH: `${bin}${delimiter}${process.env.PATH}`, ARBRAIN_INSTALAR_PLAZO_S: '10', ...extra,
  })
  const resultado = (r: { status: number | null; stdout: string }) => ({
    ...r, ultima: r.stdout.trim().split('\n').pop() ?? '', fases: [...r.stdout.matchAll(/^INSTALAR_FASE (\S+) \d+ (.*)$/gm)].map((m) => `${m[1]}:${m[2].trim()}`),
  })
  const correr = (extra: Record<string, string> = {}, ...opciones: string[]) => resultado(ps(['-File', PS1.instalar, repo, ...opciones], entorno(extra)))
  /** Igual, pero `alVer` se llama con cada trozo de salida: permite actuar justo cuando la corrida llega a un punto. */
  const correrVigilando = (extra: Record<string, string>, alVer: (salida: string) => void) => new Promise<ReturnType<typeof resultado>>((resolver) => {
    const temp = mkdtempSync(join(tmpdir(), 'ps-vigila-')), salida = join(temp, 'salida.txt'), fd = openSync(salida, 'w')
    const hijo = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', PS1.instalar, repo], { stdio: ['ignore', fd, fd], env: entorno(extra) })
    const reloj = setInterval(() => { try { alVer(readFileSync(salida, 'utf8')) } catch { /* se está escribiendo */ } }, 100)
    hijo.on('close', (status) => { clearInterval(reloj); closeSync(fd); resolver(resultado({ status, stdout: readFileSync(salida, 'utf8').replace(/\r/g, '') })) })
  })
  const llamadas = () => (existsSync(join(home, 'llamadas')) ? readFileSync(join(home, 'llamadas'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : [])
  const rama = () => git('branch', '--show-current').stdout.trim()
  return { home, repo, bin, entorno, correr, correrVigilando, llamadas, rama }
}

const ESPERAR_CIERRE = 'while (-not (Test-Path (Join-Path $env:USERPROFILE ".cerrar"))) { Start-Sleep -Milliseconds 200 }'

test('instalar.ps1: el login se abre justo después de los requisitos y la app solo con sesión', { skip: saltar || (!hayPython && 'sin Python') }, () => {
  const m = montar()
  const login = { ARBRAIN_INSTALAR_LOGIN: 'Start-Sleep 1; New-Item (Join-Path $env:USERPROFILE ".sesion") -ItemType File | Out-Null; Start-Sleep 5' }
  const r1 = m.correr(login)
  assert.equal(r1.status, 0, r1.stdout)
  assert.match(r1.ultima, /^INSTALAR_SIGUE login /, 'primera corrida: avisa del navegador y regresa\n' + r1.stdout)
  assert.deepEqual(r1.fases, ['rama:ok', 'requisitos:sesion=no', 'arranque:ok', 'login:abierto'])
  assert.ok(existsSync(join(m.home, '.arbrain', 'arranque.pid')), 'el programa baja mientras la persona autoriza')
  assert.ok(!m.llamadas().some((l) => l.startsWith('app ')), 'nada de app todavía')
  assert.equal(m.rama(), 'mi-arbrain')

  const r2 = m.correr(login)
  assert.equal(r2.status, 0, r2.stdout)
  assert.match(r2.ultima, /^INSTALAR_OK version=0\.2\.99 sesion=si app=abierta llave_api=no$/, r2.stdout)
  const orden = r2.fases.map((f) => f.split(':')[0])
  assert.ok(orden.indexOf('sesion') < orden.indexOf('app'), `la sesión antes de la app: ${orden}`)
  assert.ok(r2.fases.includes('sesion:si'))
  assert.deepEqual(m.llamadas().filter((l) => l.startsWith('app ')), ['app instalar sesion=si'], 'la app se instala y se abre una vez, ya con sesión')
  assert.ok(m.llamadas().includes('arranque-automatico activar'))
  assert.equal(m.llamadas().filter((l) => l === 'arranque').length, 1, 'no arranca dos veces')
  assert.equal(readFileSync(join(m.repo, '.claude', 'memory', 'MEMORY.md'), 'utf8'), 'semilla', 'su capa sembrada y guardada')
  assert.equal(spawnSync('git', ['status', '--short'], { cwd: m.repo, encoding: 'utf8' }).stdout.trim(), '')

  const r3 = m.correr(login)
  assert.match(r3.ultima, /^INSTALAR_OK /, 'reentrante: correrlo otra vez no reinstala la app')
  assert.equal(m.llamadas().filter((l) => l.startsWith('app ')).length, 1)
})

test('instalar.ps1: sin sesión la app no se abre; con --sin-sesion sí (quien conecta OpenRouter en Llaves)', { skip: saltar || (!hayPython && 'sin Python') }, async () => {
  const m = montar()
  const cerrar = () => writeFileSync(join(m.home, '.cerrar'), '')
  const login = { ARBRAIN_INSTALAR_LOGIN: ESPERAR_CIERRE } // la persona cierra el navegador sin autorizar
  assert.match(m.correr(login).ultima, /^INSTALAR_SIGUE login /)
  let cerrado = false
  const r2 = await m.correrVigilando(login, (salida) => { if (!cerrado && salida.includes('INSTALAR_FASE arranque-auto')) { cerrado = true; cerrar() } })
  assert.match(r2.ultima, /^INSTALAR_SIGUE sesion /, r2.stdout)
  assert.equal(m.llamadas().filter((l) => l.startsWith('app ')).length, 0, 'sin sesión no hay app')
  assert.match(m.correr(login).ultima, /^INSTALAR_SIGUE login /, 'la siguiente corrida vuelve a abrir el login')
  const r4 = m.correr(login, '--sin-sesion')
  assert.match(r4.ultima, /^INSTALAR_OK version=0\.2\.99 sesion=no app=abierta /, r4.stdout)
  assert.deepEqual(m.llamadas().filter((l) => l.startsWith('app ')), ['app instalar sesion=no'])
})

test('instalar.ps1: con sesión desde los requisitos no abre el login; opciones de prueba para el arnés', { skip: saltar || (!hayPython && 'sin Python') }, () => {
  const m = montar()
  writeFileSync(join(m.home, '.sesion'), '')
  const destino = join(m.home, 'Applications')
  const r = m.correr({ ARBRAIN_INSTALAR_SIN_ARRANQUE_AUTO: '1', ARBRAIN_INSTALAR_APP_SIN_ABRIR: '1', ARBRAIN_INSTALAR_APP_DESTINO: destino })
  assert.match(r.ultima, /^INSTALAR_OK version=0\.2\.99 sesion=si app=instalada /, r.stdout)
  assert.ok(r.fases.includes('login:ya') && r.fases.includes('arranque-auto:omitido'))
  assert.ok(!m.llamadas().some((l) => /^claude auth login|arranque-automatico/.test(l)))
  assert.deepEqual(m.llamadas().filter((l) => l.startsWith('app ')), [`app instalar --destino ${destino} --sin-abrir sesion=si`])
})

test('instalar.ps1: una opción desconocida o sin carpeta termina con INSTALAR_FALTA', { skip: saltar }, () => {
  const m = montar()
  const r = resultadoSimple(ps(['-File', PS1.instalar, m.repo, '--nada'], m.entorno()))
  assert.equal(r.status, 2); assert.match(r.ultima, /^INSTALAR_FALTA opción desconocida: --nada/)
  const s = resultadoSimple(ps(['-File', PS1.instalar], m.entorno()))
  assert.equal(s.status, 2); assert.match(s.ultima, /^INSTALAR_FALTA uso: instalar\.ps1/)
  const t = resultadoSimple(ps(['-File', PS1.instalar, join(m.home, 'no-existe')], m.entorno()))
  assert.equal(t.status, 4); assert.match(t.ultima, /^INSTALAR_FALTA no encuentro /)
})
const resultadoSimple = (r: { status: number | null; stdout: string }) => ({ ...r, ultima: r.stdout.trim().split('\n').pop() ?? '' })

test('requisitos.ps1: con Node, Python y Claude ya puestos no baja nada y deja entorno.ps1 y entorno.sh', { skip: saltar || (!hayPython && 'sin Python') }, () => {
  const m = montar()
  const r = resultadoSimple(ps(['-File', PS1.requisitos], m.entorno()))
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.ultima, /^REQUISITOS_OK node=v\d+\.\d+\.\d+ python=3\.\d+\.\d+ claude=\S+ sesion=no$/, r.stdout)
  assert.ok(Number(/node=v(\d+)/.exec(r.ultima)?.[1]) >= 22)
  const arb = join(m.home, '.arbrain')
  assert.match(readFileSync(join(arb, 'entorno.ps1'), 'utf8'), /\$env:PY/)
  assert.match(readFileSync(join(arb, 'entorno.sh'), 'utf8'), /export PY/)
  writeFileSync(join(m.home, '.sesion'), '')
  assert.match(resultadoSimple(ps(['-File', PS1.requisitos], m.entorno())).ultima, / sesion=si$/)
})

test('desinstalar.ps1: mueve Arbrain, sus datos, la app y el acceso a ~\\Arbrain-respaldos sin borrar nada', { skip: saltar || (!hayPython && 'sin Python') }, () => {
  const m = montar()
  const appDir = join(m.home, 'AppData', 'Local', 'Programs', 'Arbrain'), app = join(appDir, 'Arbrain.exe')
  const datos = join(m.home, 'AppData', 'Roaming', 'ai.arbrain.servidor')
  const inicio = join(m.home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Arbrain.lnk')
  escribir(join(m.repo, 'arbrain', 'EDICION'), 'cliente\n')
  escribir(app, 'exe'); escribir(join(datos, 'llaves.json'), '{}'); escribir(join(m.home, '.config', 'arbrain', 'escritorio.json'), JSON.stringify({ app }))
  escribir(join(m.home, '.arbrain', 'arranque.log'), 'log')
  mkdirSync(join(inicio, '..'), { recursive: true })
  const lnk = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', `$a = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $a.TargetPath = $env:APPEXE; $a.Save()`], { env: { ...process.env, LNK: inicio, APPEXE: app }, encoding: 'utf8' })
  assert.equal(lnk.status, 0, lnk.stderr); assert.ok(existsSync(inicio))
  const r = resultadoSimple(ps(['-File', PS1.desinstalar], m.entorno()))
  assert.equal(r.status, 0, r.stdout)
  const respaldo = /^DESINSTALADO (.+)$/.exec(r.ultima)?.[1]
  assert.ok(respaldo && existsSync(respaldo), r.stdout)
  for (const rastro of [m.repo, appDir, datos, inicio, join(m.home, '.arbrain', 'arranque.log'), join(m.home, '.config', 'arbrain', 'escritorio.json')]) assert.ok(!existsSync(rastro), `${rastro} sigue en su sitio\n${r.stdout}`)
  for (const nombre of ['Arbrain', 'Arbrain-app', 'datos-ai.arbrain.servidor', 'Programs-Arbrain.lnk', 'arranque.log', 'escritorio.json', 'RESTAURAR.txt']) assert.ok(existsSync(join(respaldo, nombre)), `falta ${nombre} en el respaldo`)
  assert.ok(existsSync(join(respaldo, 'datos-ai.arbrain.servidor', 'llaves.json')) && existsSync(join(respaldo, 'Arbrain-app', 'Arbrain.exe')))
  assert.equal(readFileSync(join(respaldo, 'RESTAURAR.txt'), 'utf8').trim().split('\n').length, 6)
  assert.match(resultadoSimple(ps(['-File', PS1.desinstalar], m.entorno())).ultima, /^DESINSTALAR_FALTA no encontré Arbrain instalado/)
})
