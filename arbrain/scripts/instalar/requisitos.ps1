# Requisitos de Arbrain en Windows sin pedirle comandos a la persona: equivalente de requisitos.sh para quien solo tiene
# PowerShell 5.1 (sin Git Bash). Lo corre instalar.ps1 después de verificar la firma de la versión, así que este archivo
# ya viene firmado. Sin -ExecutionPolicy Bypass: se invoca con
#
#   powershell -NoProfile -ExecutionPolicy RemoteSigned -File arbrain\scripts\instalar\requisitos.ps1
#
# Qué hace, solo si falta:
#   - Node 22: el oficial de nodejs.org, comprobado contra su SHASUMS256, en ~\.arbrain\node (sin administrador).
#   - Python 3: winget para tu usuario (sin administrador).
#   - Claude Code (el programa de terminal): el instalador oficial de claude.ai, bajado a un archivo y ejecutado solo si
#     su huella SHA-256 está en la lista revisada o su firma Authenticode es de Anthropic.
#   - ~\.arbrain\entorno.ps1 y entorno.sh: dejan lo recién instalado a la vista de esta misma sesión (PowerShell o Git
#     Bash) sin cerrarla. También agrega Node al PATH de tu usuario para terminales nuevas.
#
# Salida: líneas «· …» de avance y, al final, UNA línea de estado:
#   REQUISITOS_OK node=<v> python=<v> claude=<v> sesion=<si|no>
#   REQUISITOS_ESPERA <motivo>     (algo del sistema está instalándose: espera y vuelve a correr este script)
#   REQUISITOS_FALTA <motivo>      (necesita a la persona; el motivo dice qué)
# Nunca lee ni muestra llaves ni la sesión de Claude: de `claude auth status` solo toma si hay sesión.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$Casa = $env:USERPROFILE
$ARB = Join-Path $Casa '.arbrain'
New-Item -ItemType Directory -Force -Path $ARB | Out-Null
function Di([string]$t) { [Console]::Out.WriteLine("· $t") }
function Espera([string]$t) { [Console]::Out.WriteLine("REQUISITOS_ESPERA $t"); exit 3 }
function Falta([string]$t) { [Console]::Out.WriteLine("REQUISITOS_FALTA $t"); exit 4 }

$arqNativa = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
switch ($arqNativa) {
  'AMD64' { $ARQ = 'x64' }
  'ARM64' { $ARQ = 'arm64' }
  default { Falta "arquitectura no soportada: $arqNativa" }
}

# El instalador oficial de Claude Code para Windows no trae hash publicado: esta lista es la misma que
# HUELLAS_INSTALADOR_PS1 en server/src/cliente/suscripcion.ts (una prueba las compara).
$HUELLAS_INSTALADOR = @('cd17c6b555f761d60373659824bf805e1510538226e4c7028e19d7494937a333')
$URL_INSTALADOR = 'https://claude.ai/install.ps1'

# ── entorno.ps1 / entorno.sh: PATH de esta sesión con lo recién instalado (se reescriben enteros en cada corrida) ─────
$ENTORNO_PS1 = @'
# Arbrain (requisitos.ps1): lo recien instalado, visible en esta sesion sin cerrarla.
$Casa = $env:USERPROFILE
$ya = @($env:Path -split ';' | Where-Object { $_ })
$nuevos = New-Object System.Collections.ArrayList
$candidatos = New-Object System.Collections.ArrayList
foreach ($d in @("$Casa\.arbrain\node", "$Casa\.arbrain\bin", "$Casa\.local\bin", "$env:ProgramFiles\Git\cmd", "$env:LOCALAPPDATA\Python\bin")) { [void]$candidatos.Add($d) }
foreach ($p in @(Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python" -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue)) {
  [void]$candidatos.Add($p.FullName); [void]$candidatos.Add((Join-Path $p.FullName 'Scripts'))
}
foreach ($d in $candidatos) { if ((Test-Path -LiteralPath $d -PathType Container) -and -not ($ya -contains $d) -and -not ($nuevos -contains $d)) { [void]$nuevos.Add($d) } }
$registro = @()
foreach ($a in 'User', 'Machine') { $registro += @([Environment]::GetEnvironmentVariable('Path', $a) -split ';' | Where-Object { $_ }) }
$atras = @($registro | Where-Object { $_ -and -not ($ya -contains $_) -and -not ($nuevos -contains $_) } | Select-Object -Unique)
$env:Path = ((@($nuevos) + $ya + $atras) | Where-Object { $_ }) -join ';'
$env:PY = 'python3'
$ok = $false
if (Get-Command $env:PY -CommandType Application -ErrorAction SilentlyContinue) { & $env:PY -c 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)' *> $null; $ok = ($LASTEXITCODE -eq 0) }
if (-not $ok) { $env:PY = 'python' }
$env:PYTHONUTF8 = '1'
'@

$ENTORNO_SH = @'
# Arbrain (requisitos.sh): lo recién instalado, visible en esta sesión de Claude Code sin cerrarla.
for _d in "$HOME/.arbrain/node/bin" "$HOME/.arbrain/node" "$HOME/.arbrain/bin" "$HOME/.local/bin"; do
  [ -d "$_d" ] && case ":$PATH:" in *":$_d:"*) ;; *) PATH="$_d:$PATH" ;; esac
done
if command -v cygpath >/dev/null 2>&1; then
  # Windows: Python de winget (por usuario) antes que el alias falso de la Microsoft Store, y lo que haya en el PATH del
  # registro (lo que un instalador agregó después de abrir Claude Code).
  for _d in "$LOCALAPPDATA"/Programs/Python/Python3*/ "$LOCALAPPDATA"/Programs/Python/Python3*/Scripts/ "$PROGRAMFILES/Git/cmd"; do
    _u="$(cygpath -u "$_d" 2>/dev/null)"; [ -d "$_u" ] && PATH="${_u%/}:$PATH"
  done
  _w="$(powershell.exe -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','User')+';'+[Environment]::GetEnvironmentVariable('Path','Machine')" 2>/dev/null | tr -d '\r')"
  [ -n "$_w" ] && PATH="$PATH:$(cygpath -up "$_w" 2>/dev/null)"
fi
export PATH
PY=python3; "$PY" -c 'import sys; assert sys.version_info[0] == 3' >/dev/null 2>&1 || PY=python
export PY
'@

function Escribir-Entorno {
  $sinBom = New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllText((Join-Path $ARB 'entorno.ps1'), $ENTORNO_PS1.Replace("`r`n", "`n"), $sinBom)
  [IO.File]::WriteAllText((Join-Path $ARB 'entorno.sh'), $ENTORNO_SH.Replace("`r`n", "`n") + "`n", $sinBom)
}
function Cargar-Entorno { . (Join-Path $ARB 'entorno.ps1') }
Escribir-Entorno
Cargar-Entorno

function App([string]$nombre) {
  $c = Get-Command $nombre -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { $c.Source } else { $null }
}
function Version-Mayor([string]$texto) { if ($texto -match '(\d+)\.') { [int]$Matches[1] } else { 0 } }

# ── Node 22 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function Node-Mayor { $n = App 'node'; if (-not $n) { return 0 }; return (Version-Mayor ((& $n -v 2>$null | Out-String).Trim().TrimStart('v'))) }
if ((Node-Mayor) -lt 22) {
  $NP = "win-$ARQ"
  $BASE = 'https://nodejs.org/dist/latest-v22.x'
  Di 'Instalando Node 22 para tu usuario (de nodejs.org, sin administrador)…'
  $linea = $null
  try {
    $sumas = (Invoke-WebRequest -UseBasicParsing -Uri "$BASE/SHASUMS256.txt" -TimeoutSec 60).Content -split "`n"
    $linea = $sumas | Where-Object { $_ -match "  node-v22\.\d+\.\d+-$NP\.zip\s*$" } | Select-Object -First 1
  } catch { }
  if (-not $linea) { Falta "no encontré Node 22 para $NP en nodejs.org (¿sin internet?)" }
  $partes = $linea.Trim() -split '\s+'
  $sha = $partes[0]; $archivo = $partes[-1]
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('arbrain-node-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try { Invoke-WebRequest -UseBasicParsing -Uri "$BASE/$archivo" -OutFile (Join-Path $tmp $archivo) -TimeoutSec 600 } catch { Falta "no se pudo bajar $archivo" }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $tmp $archivo)).Hash.ToLower() -ne $sha.ToLower()) { Falta 'Node bajado no coincide con su huella oficial; no se usa' }
  $nuevo = Join-Path $ARB 'node.nuevo'
  if (Test-Path $nuevo) { Remove-Item -Recurse -Force $nuevo }
  New-Item -ItemType Directory -Force -Path $nuevo | Out-Null
  try { Expand-Archive -LiteralPath (Join-Path $tmp $archivo) -DestinationPath $nuevo -Force } catch { Falta 'no se pudo descomprimir Node' }
  $dest = Join-Path $ARB 'node'
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Move-Item -LiteralPath (Join-Path $nuevo ([IO.Path]::GetFileNameWithoutExtension($archivo))) -Destination $dest
  Remove-Item -Recurse -Force $nuevo, $tmp -ErrorAction SilentlyContinue
  $pu = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (($pu -split ';') -contains $dest)) { [Environment]::SetEnvironmentVariable('Path', (($pu.TrimEnd(';') + ';' + $dest).TrimStart(';')), 'User') }
  Cargar-Entorno
  if ((Node-Mayor) -lt 22) { Falta 'instalé Node 22 pero no responde' }
}
$NODE_V = (& (App 'node') -v 2>$null | Out-String).Trim()
Di "Node $NODE_V"

# ── Python 3 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
function Python-Sirve {
  if (-not (App $env:PY)) { return $false }
  & $env:PY -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' *> $null
  return ($LASTEXITCODE -eq 0)
}
if (-not (Python-Sirve)) {
  Di 'Instalando Python 3.12 para tu usuario (winget, sin administrador)…'
  $winget = App 'winget'
  if ($winget) { & $winget install --id Python.Python.3.12 -e --silent --scope user --accept-package-agreements --accept-source-agreements --disable-interactivity *> $null }
  if (-not $winget -or ($LASTEXITCODE -ne 0 -and -not (Python-Sirve))) {
    Falta 'winget no pudo instalar Python. Instálalo desde https://www.python.org/downloads/ (marca «Add python.exe to PATH») y vuelve a correr este script'
  }
  Cargar-Entorno
  if (-not (Python-Sirve)) { Espera 'Python se está terminando de instalar; vuelve a correr este script en un minuto' }
}
$PY_V = (& $env:PY -c 'import platform; print(platform.python_version())' 2>$null | Out-String).Trim()
Di "Python $PY_V"

# ── Claude Code (programa de terminal) ────────────────────────────────────────────────────────────────────────────────
function Verificar-InstaladorClaude([string]$archivo) {
  $huella = (Get-FileHash -Algorithm SHA256 -LiteralPath $archivo).Hash.ToLower()
  if ($HUELLAS_INSTALADOR -contains $huella) { return $true }
  $f = Get-AuthenticodeSignature -LiteralPath $archivo
  return ($f.Status -eq 'Valid' -and $f.SignerCertificate -and $f.SignerCertificate.Subject -match '(^|,\s*)O=Anthropic(,|$)')
}
if (-not (App 'claude')) {
  Di 'Instalando Claude Code para la terminal (instalador oficial de claude.ai, sin administrador)…'
  $dir = Join-Path ([IO.Path]::GetTempPath()) ('arbrain-claude-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $script = Join-Path $dir 'install.ps1'
  $verificado = $false
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $URL_INSTALADOR -OutFile $script -PassThru -TimeoutSec 60
    $host_final = $r.BaseResponse.ResponseUri.Host
    if ($host_final -match '(^|\.)claude\.ai$' -and (Get-Item $script).Length -gt 0 -and (Get-Item $script).Length -le 262144) { $verificado = Verificar-InstaladorClaude $script }
  } catch { }
  if (-not $verificado) {
    Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
    Falta 'no pude comprobar que el instalador de Claude Code sea el oficial, así que no lo ejecuté. Sigue https://code.claude.com/docs/en/setup y vuelve a correr este script'
  }
  & (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File $script *> $null
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
  Cargar-Entorno
  if (-not (App 'claude')) { Falta 'no pude instalar Claude Code de terminal. Sigue https://code.claude.com/docs/en/setup y vuelve a correr este script' }
}
$claude = App 'claude'
$CLAUDE_V = ((& $claude --version 2>$null | Out-String).Trim() -split '\s+')[0]
$SESION = 'no'
try { if ((ConvertFrom-Json ((& $claude auth status --json 2>$null) | Out-String)).loggedIn) { $SESION = 'si' } } catch { }
Di "Claude Code $CLAUDE_V · sesión: $SESION"

[Console]::Out.WriteLine("REQUISITOS_OK node=$NODE_V python=$PY_V claude=$CLAUDE_V sesion=$SESION")
