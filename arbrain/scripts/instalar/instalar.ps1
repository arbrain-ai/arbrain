# Instalar Arbrain en Windows con solo PowerShell 5.1: equivalente de instalar.sh (mismo orden, mismas líneas de estado,
# mismas opciones de prueba). Lo corre INSTALAR.md DESPUÉS de verificar la firma de la versión, desde la etiqueta firmada
# misma (`git show vX.Y.Z:arbrain/scripts/instalar/instalar.ps1`): este archivo viaja firmado. Sin -ExecutionPolicy Bypass:
#
#   powershell -NoProfile -ExecutionPolicy RemoteSigned -File instalar.ps1 <carpeta de Arbrain> [--sin-sesion] [--reemplazar-app-vieja]
#
# Reentrante: cada vez hace lo que falta y sale cuando necesita a la persona o cuando se acaba su plazo (9 min). Claude
# vuelve a correr EL MISMO bloque hasta `INSTALAR_OK`. La app y los accesos del menú Inicio y del Escritorio los crea
# `node scripts/escritorio.mjs instalar`; el arranque automático, `node scripts/servidor.mjs arranque-automatico activar`.
#
# Salida: igual que instalar.sh (líneas «· …», `INSTALAR_FASE <fase> <ms> <resultado>`, `CARPETA_ANTERIOR …` y UNA línea
# final INSTALAR_OK / INSTALAR_SIGUE / INSTALAR_ESPERA / INSTALAR_FALTA / INSTALAR_PREGUNTA).
#
# Solo para pruebas (las mismas de instalar.sh): ARBRAIN_INSTALAR_PLAZO_S, ARBRAIN_INSTALAR_SIN_ARRANQUE_AUTO=1,
# ARBRAIN_INSTALAR_APP_DESTINO, ARBRAIN_INSTALAR_APP_SIN_ABRIR=1 y ARBRAIN_INSTALAR_LOGIN (orden de PowerShell que abre
# el login en vez de `claude auth login --claudeai`).
param(
  [Parameter(Position = 0)][string]$Carpeta,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Opciones
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$env:PYTHONUTF8 = '1'

function Salir([string]$linea, [int]$codigo) { [Console]::Out.WriteLine($linea); exit $codigo }
$SIN_SESION = $false
$APP_VIEJA = ''
foreach ($a in $Opciones) {
  switch -Regex ($a) {
    '^(--sin-sesion|-sin-sesion)$' { $SIN_SESION = $true }
    '^(--reemplazar-app-vieja|-reemplazar-app-vieja)$' { $APP_VIEJA = '--reemplazar-app-vieja' }
    default { Salir "INSTALAR_FALTA opción desconocida: $a" 2 }
  }
}
if (-not $Carpeta) { Salir 'INSTALAR_FALTA uso: instalar.ps1 <carpeta de Arbrain> [--sin-sesion] [--reemplazar-app-vieja]' 2 }
if (-not (Test-Path -LiteralPath $Carpeta -PathType Container)) { Salir "INSTALAR_FALTA no encuentro $Carpeta" 4 }
$D = (Resolve-Path -LiteralPath $Carpeta).ProviderPath
Set-Location -LiteralPath $D
$Casa = $env:USERPROFILE
$ARB = Join-Path $Casa '.arbrain'
New-Item -ItemType Directory -Force -Path $ARB | Out-Null
$PLAZO_S = if ($env:ARBRAIN_INSTALAR_PLAZO_S) { [int]$env:ARBRAIN_INSTALAR_PLAZO_S } else { 540 }

function Ms { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$T0 = Ms
function Di([string]$t) { [Console]::Out.WriteLine("· $t") }
function Quedan { return ((([int](((Ms) - $T0) / 1000))) -lt $PLAZO_S) }
$script:FASE_T = $T0
function Fase([string]$nombre, [string]$resultado = 'ok') { $t = Ms; [Console]::Out.WriteLine("INSTALAR_FASE $nombre $($t - $script:FASE_T) $resultado"); $script:FASE_T = $t }
function Vivo([string]$archivo) {
  if (-not (Test-Path -LiteralPath $archivo)) { return $false }
  $p = Get-Content -LiteralPath $archivo -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $p) { return $false }
  return [bool](Get-Process -Id ([int]$p) -ErrorAction SilentlyContinue)
}
function App([string]$nombre) {
  $c = Get-Command $nombre -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { $c.Source } else { $null }
}
function Sesion {
  $c = App 'claude'
  if (-not $c) { return $false }
  try { return [bool](ConvertFrom-Json ((& $c auth status --json 2>$null) | Out-String)).loggedIn } catch { return $false }
}
function Gt { & git @args 2>$null }
function Node-En([string]$subcarpeta, [string[]]$argumentos) {
  Push-Location -LiteralPath (Join-Path $D $subcarpeta)
  try { & node @argumentos 2>&1 | ForEach-Object { "$_" } } finally { Pop-Location }
}
function Estado {
  $o = @(Node-En 'arbrain' @('scripts/servidor.mjs', 'estado'))
  if ($o.Count) { return "$($o[0])" } else { return '' }
}
# Start-Process deja al hijo con copias de los pipes de quien llamó (Claude Code, un arnés): esa herramienta no termina
# hasta que el servidor muere. CreateProcess sin heredar handles, con cmd abriendo los archivos, lo suelta de verdad.
function Iniciar-Aparte([string]$exe, [string]$argumentos, [string]$cwd, [string]$log) {
  if (-not ('ArbrainProc' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ArbrainProc {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static int Iniciar(string linea, string cwd) {
    var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    PROCESS_INFORMATION pi;
    uint comun = 0x08000000 | 0x00000200;
    if (!CreateProcessW(null, new StringBuilder(linea), IntPtr.Zero, IntPtr.Zero, false, comun | 0x01000000, IntPtr.Zero, cwd, ref si, out pi) &&
        !CreateProcessW(null, new StringBuilder(linea), IntPtr.Zero, IntPtr.Zero, false, comun, IntPtr.Zero, cwd, ref si, out pi)) return 0;
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return pi.dwProcessId;
  }
}
'@
  }
  $cmd = if ($env:ComSpec) { $env:ComSpec } else { 'cmd.exe' }
  return [ArbrainProc]::Iniciar("`"$cmd`" /d /s /c `"`"$exe`" $argumentos >`"$log`" 2>&1 <nul`"", $cwd)
}
function Matar-Arbol([string]$archivoPid) {
  $p = Get-Content -LiteralPath $archivoPid -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($p) { & taskkill.exe /PID $p /T /F *> $null }
}
$V = ''
if (Test-Path -LiteralPath (Join-Path $D 'VERSION')) { $V = (Get-Content -LiteralPath (Join-Path $D 'VERSION') -Raw).Trim() }

# ── 1. Su rama: todo lo suyo vive en mi-arbrain ──────────────────────────────────────────────────────────────────────
if ((Gt branch --show-current | Out-String).Trim() -ne 'mi-arbrain') {
  Gt switch -q mi-arbrain | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Gt switch -q -c mi-arbrain | Out-Null
    if ($LASTEXITCODE -ne 0) { Salir 'INSTALAR_FALTA no pude crear la rama mi-arbrain' 4 }
  }
}
Gt config --local pull.ff only | Out-Null
if (-not (Gt config user.name | Out-String).Trim()) { Gt config --local user.name 'Mi Arbrain' | Out-Null }
if (-not (Gt config user.email | Out-String).Trim()) { Gt config --local user.email 'yo@mi-arbrain.local' | Out-Null }
Fase 'rama'

# ── 2. Requisitos (Node 22, Python 3, Claude Code de terminal) ───────────────────────────────────────────────────────
$salidaReq = @(& (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File (Join-Path $D 'arbrain\scripts\instalar\requisitos.ps1') 2>&1 | ForEach-Object { "$_" })
$RC = $LASTEXITCODE
$salidaReq | Where-Object { $_ -like '· *' } | ForEach-Object { [Console]::Out.WriteLine($_) }
$ULT = ($salidaReq | Where-Object { $_ -like 'REQUISITOS_*' } | Select-Object -Last 1)
if ($ULT -like 'REQUISITOS_OK*') { }
elseif ($ULT -like 'REQUISITOS_ESPERA*') { Fase 'requisitos' 'espera'; Salir ('INSTALAR_ESPERA ' + $ULT.Substring('REQUISITOS_ESPERA'.Length).TrimStart()) 3 }
elseif ($ULT -like 'REQUISITOS_FALTA*') { Fase 'requisitos' 'falta'; Salir ('INSTALAR_FALTA ' + $ULT.Substring('REQUISITOS_FALTA'.Length).TrimStart()) 4 }
else {
  Fase 'requisitos' 'error'
  Salir ("INSTALAR_FALTA los requisitos terminaron sin estado (código $RC): " + ((@($salidaReq) | Select-Object -Last 2) -join ' ')) 4
}
. (Join-Path $ARB 'entorno.ps1')
$SES = if ($ULT -like '*sesion=si*') { 'si' } else { 'no' }
Fase 'requisitos' "sesion=$SES"

# ── 3. Arranque en segundo plano: baja Arbrain ya compilado mientras sigue lo demás ──────────────────────────────────
$pidArranque = Join-Path $ARB 'arranque.pid'
if (-not ((Estado) -clike '*Corriendo*') -and -not (Vivo $pidArranque)) {
  $pidNuevo = Iniciar-Aparte (App 'node') 'scripts/servidor.mjs --sin-navegador' (Join-Path $D 'arbrain') (Join-Path $ARB 'arranque.log')
  if (-not $pidNuevo) { Salir 'INSTALAR_FALTA no pude arrancar Arbrain en segundo plano' 4 }
  Set-Content -LiteralPath $pidArranque -Value $pidNuevo
  Di "Arbrain arranca en segundo plano (baja el programa ya compilado, verificado con la firma de $V)"
}
Fase 'arranque'

# ── 4. Sesión de Claude Code: el login oficial, en su navegador, justo después de los requisitos ─────────────────────
$pidLogin = Join-Path $ARB 'login-claude.pid'
if ($SES -eq 'no' -and -not $SIN_SESION -and -not (Vivo $pidLogin)) {
  if ($env:ARBRAIN_INSTALAR_LOGIN) {
    $codificado = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($env:ARBRAIN_INSTALAR_LOGIN))
    $pidNuevo = Iniciar-Aparte (Join-Path $PSHOME 'powershell.exe') "-NoProfile -NonInteractive -EncodedCommand $codificado" $D (Join-Path $ARB 'login-claude.log')
  } else {
    $pidNuevo = Iniciar-Aparte (App 'claude') 'auth login --claudeai' $D (Join-Path $ARB 'login-claude.log')
  }
  if (-not $pidNuevo) { Salir 'INSTALAR_FALTA no pude abrir el inicio de sesión de Claude' 4 }
  Set-Content -LiteralPath $pidLogin -Value $pidNuevo
  Set-Content -LiteralPath (Join-Path $ARB 'login-claude.desde') -Value ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
  Fase 'login' 'abierto'
  Salir 'INSTALAR_SIGUE login Se abrió tu navegador para entrar a tu cuenta de Claude: entra y pulsa «Autorizar». Mientras, sigo instalando.' 0
}
Fase 'login' $(if ($SES -eq 'si') { 'ya' } else { 'esperando' })

# ── 5. Lo que ya tenía (solo lectura): carpetas de trabajo con CLAUDE.md y .claude, cerebro de la app 0.1.x ─────────
$listaAnteriores = Join-Path $ARB 'carpetas-anteriores.txt'
function Buscar-ConClaude([string]$dir, [int]$nivel) {
  if ((Test-Path -LiteralPath (Join-Path $dir 'CLAUDE.md') -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path $dir '.claude') -PathType Container)) { $dir }
  if ($nivel -ge 2) { return }
  foreach ($s in @(Get-ChildItem -LiteralPath $dir -Directory -Force -ErrorAction SilentlyContinue)) {
    if ($s.Name -in @('node_modules', '.git', 'Library', 'AppData') -or $s.FullName -like "$Casa\Arbrain*") { continue }
    Buscar-ConClaude $s.FullName ($nivel + 1)
  }
}
function Buscar-Semilla([string]$raiz) {
  foreach ($h in @(Get-ChildItem -LiteralPath $raiz -Directory -Force -ErrorAction SilentlyContinue)) {
    if ($h.Name -eq 'semilla-cerebro') { $h.FullName }
    foreach ($n in @(Get-ChildItem -LiteralPath $h.FullName -Directory -Force -Filter 'semilla-cerebro' -ErrorAction SilentlyContinue)) { $n.FullName }
  }
}
if (-not (Test-Path -LiteralPath $listaAnteriores)) {
  $APPDIR = Join-Path $(if ($env:APPDATA) { $env:APPDATA } else { Join-Path $Casa 'AppData\Roaming' }) 'ai.arbrain.app'
  $docs = [Environment]::GetFolderPath('MyDocuments'); $escr = [Environment]::GetFolderPath('Desktop')
  $raices = @("$Casa\Developer", $docs, "$Casa\Documents", $escr, "$Casa\Desktop", "$Casa\Projects", $Casa) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) } | Select-Object -Unique
  $hallados = @()
  if (Test-Path -LiteralPath (Join-Path $APPDIR 'cerebro') -PathType Container) { $hallados += (Join-Path $APPDIR 'cerebro') }
  foreach ($r in $raices) { $hallados += @(Buscar-ConClaude $r 0) }
  foreach ($r in @($Casa, $escr, $docs) | Select-Object -Unique) { if ($r) { $hallados += @(Buscar-Semilla $r) } }
  $texto = (($hallados | Where-Object { $_ } | Sort-Object -Unique) -join "`n")
  [IO.File]::WriteAllText($listaAnteriores, $(if ($texto) { $texto + "`n" } else { '' }), (New-Object System.Text.UTF8Encoding($false)))
}
$N_CARPETAS = 0
foreach ($c in @(Get-Content -LiteralPath $listaAnteriores -Encoding UTF8 -ErrorAction SilentlyContinue)) {
  if (-not $c) { continue }
  $N_CARPETAS++
  $base = if (Test-Path -LiteralPath (Join-Path $c '.claude') -PathType Container) { $c } else { Split-Path -Parent $c }
  $memorias = @(Get-ChildItem -LiteralPath (Join-Path $base '.claude\memory') -Recurse -File -Force -ErrorAction SilentlyContinue).Count
  $skills = @(Get-ChildItem -LiteralPath (Join-Path $base '.claude\skills') -Recurse -File -Filter 'SKILL.md' -Force -ErrorAction SilentlyContinue).Count
  [Console]::Out.WriteLine("CARPETA_ANTERIOR $c memorias=$memorias skills=$skills")
}
Fase 'carpetas' "$N_CARPETAS"

# ── 6. Su capa: la semilla (solo agrega lo que falta, nunca pisa) ────────────────────────────────────────────────────
& $env:PY 'arbrain\cerebro\sembrar.py' *> $null
if ($LASTEXITCODE -ne 0) { Salir 'INSTALAR_FALTA no pude sembrar tu capa' 4 }
Gt add -A | Out-Null
Gt diff --cached --quiet | Out-Null
if ($LASTEXITCODE -ne 0) { Gt commit -qm "Mi capa: semilla de la versión $V" | Out-Null }
Fase 'semilla'

# ── 7. Esperar «Corriendo» ───────────────────────────────────────────────────────────────────────────────────────────
$LISTO = $false
while ($true) {
  if ((Estado) -clike '*Corriendo*') { $LISTO = $true; break }
  if (-not (Vivo $pidArranque)) {
    $err = Select-String -Path (Join-Path $ARB 'arranque.log') -Pattern 'ERROR' -CaseSensitive -ErrorAction SilentlyContinue | Select-Object -Last 1
    if ($err) {
      Fase 'programa' 'error'
      $linea = $err.Line; if ($linea.Length -gt 240) { $linea = $linea.Substring(0, 240) }
      Salir "INSTALAR_FALTA Arbrain no arrancó: $linea" 4
    }
  }
  if (-not (Quedan)) { break }
  Start-Sleep -Seconds 3
}
if (-not $LISTO) {
  Fase 'programa' 'bajando'
  $ultima = (Get-Content -LiteralPath (Join-Path $ARB 'arranque.log') -ErrorAction SilentlyContinue | Select-Object -Last 1)
  if ($ultima -and $ultima.Length -gt 120) { $ultima = $ultima.Substring(0, 120) }
  Salir "INSTALAR_SIGUE bajando Sigo bajando y verificando Arbrain ($ultima)." 0
}
Fase 'programa' 'corriendo'

# ── 8. Que vuelva solo al prender la computadora ─────────────────────────────────────────────────────────────────────
if ($env:ARBRAIN_INSTALAR_SIN_ARRANQUE_AUTO -eq '1') { Fase 'arranque-auto' 'omitido' }
else { Node-En 'arbrain' @('scripts/servidor.mjs', 'arranque-automatico', 'activar') | Out-Null; Fase 'arranque-auto' }

# ── 9. Esperar la sesión de Claude: sin ella, la app no se abre ──────────────────────────────────────────────────────
if ($SES -eq 'no' -and -not $SIN_SESION) {
  while (-not (Sesion)) {
    if (-not (Vivo $pidLogin)) {
      # El login terminó (lo cerró, venció o falló) sin sesión: la siguiente corrida lo vuelve a abrir.
      Remove-Item -LiteralPath $pidLogin -Force -ErrorAction SilentlyContinue
      Fase 'sesion' 'no'
      Salir 'INSTALAR_SIGUE sesion Todavía no entras a tu cuenta de Claude. Vuelvo a abrir tu navegador para que autorices.' 0
    }
    if (-not (Quedan)) { Fase 'sesion' 'esperando'; Salir 'INSTALAR_SIGUE sesion Arbrain ya está listo; falta que autorices tu cuenta de Claude en el navegador.' 0 }
    Start-Sleep -Seconds 3
  }
  $SES = 'si'
  Matar-Arbol $pidLogin; Remove-Item -LiteralPath $pidLogin -Force -ErrorAction SilentlyContinue
}
Fase 'sesion' $SES
$LLAVE = if ($env:ANTHROPIC_API_KEY) { 'si' } else { 'no' }

# ── 10. La app de escritorio, verificada con la firma, y abierta ya con su sesión ────────────────────────────────────
$APP = 'abierta'
$ARGS_APP = @('scripts/escritorio.mjs', 'instalar')
if ($env:ARBRAIN_INSTALAR_APP_DESTINO) { $ARGS_APP += @('--destino', $env:ARBRAIN_INSTALAR_APP_DESTINO) }
if ($env:ARBRAIN_INSTALAR_APP_SIN_ABRIR -eq '1') { $ARGS_APP += '--sin-abrir'; $APP = 'instalada' }
if ($APP_VIEJA) { $ARGS_APP += $APP_VIEJA }
$marcaApp = Join-Path $ARB "instalado-$V"
if (Test-Path -LiteralPath $marcaApp) {
  if ($APP -eq 'abierta') { Node-En 'arbrain' @('scripts/servidor.mjs', 'abrir') | Out-Null }
  $APP = (Get-Content -LiteralPath $marcaApp -ErrorAction SilentlyContinue | Select-Object -First 1)
} else {
  $E = @(Node-En 'arbrain' $ARGS_APP)
  $EC = $LASTEXITCODE
  if ($EC -eq 0) { }
  elseif ($EC -eq 3) { Fase 'app' 'app-vieja'; $E | Select-Object -Last 3 | ForEach-Object { [Console]::Out.WriteLine($_) }; Salir 'INSTALAR_PREGUNTA app-vieja' 0 }
  else {
    $APP = 'navegador'
    $E | Select-Object -Last 2 | ForEach-Object { [Console]::Out.WriteLine("· app: $_") }
    if ($env:ARBRAIN_INSTALAR_APP_SIN_ABRIR -ne '1') { Node-En 'arbrain' @('scripts/servidor.mjs', 'abrir', '--navegador') | Out-Null }
  }
  Set-Content -LiteralPath $marcaApp -Value $APP
}
Fase 'app' $APP

# ── 11. Cierre: todo guardado en su rama ─────────────────────────────────────────────────────────────────────────────
$SUCIO = @(Gt status --short).Count
if ($SUCIO -ne 0) { Di "Quedaron $SUCIO cambios sin guardar en ~/Arbrain" }
Fase 'cierre' "rama=$((Gt branch --show-current | Out-String).Trim()) sucio=$SUCIO"
[Console]::Out.WriteLine("INSTALAR_OK version=$V sesion=$SES app=$APP llave_api=$LLAVE")
