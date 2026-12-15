# Desinstalar Arbrain en Windows sin borrar nada: equivalente de desinstalar.sh para quien solo tiene PowerShell 5.1.
# Lo pide la persona («desinstala Arbrain») y lo corre Claude Code siguiendo INSTALAR.md › «Desinstalar». Sin
# -ExecutionPolicy Bypass:
#
#   powershell -NoProfile -ExecutionPolicy RemoteSigned -File desinstalar.ps1 [carpeta]      (por defecto ~\Arbrain)
#
# Qué hace, en orden: cierra la app de escritorio (abierta volvería a encender Arbrain), apaga Arbrain y su arranque
# automático y MUEVE (no borra) a ~\Arbrain-respaldos\<fecha>-desinstalado\ la carpeta de Arbrain, sus datos
# (conversaciones, contraseña y llaves), la app y sus accesos directos del menú Inicio y del Escritorio. Node, Python,
# Git y Claude Code se quedan. El ancla de firmas (~\.config\arbrain\firmas-permitidas) también se queda. Para volver
# atrás: mover las carpetas de regreso (las rutas originales quedan en RESTAURAR.txt dentro del respaldo).
#
# Salida: líneas «· …» y, al final, UNA línea: DESINSTALADO <respaldo> · DESINSTALAR_FALTA <motivo>
param(
  [Parameter(Position = 0)][string]$Carpeta
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$sinBom = New-Object System.Text.UTF8Encoding($false)
$Casa = $env:USERPROFILE

function Di([string]$t) { [Console]::Out.WriteLine("· $t") }
function Falta([string]$t) { [Console]::Out.WriteLine("DESINSTALAR_FALTA $t"); exit 4 }

# Se copia a una carpeta temporal y corre desde ahí: así puede mover la carpeta de Arbrain que lo contiene.
if (-not $env:ARBRAIN_DESINSTALAR_COPIA) {
  $T = Join-Path ([IO.Path]::GetTempPath()) ('arbrain-desinstalar-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $T | Out-Null
  $copia = Join-Path $T 'desinstalar.ps1'
  Copy-Item -LiteralPath $PSCommandPath -Destination $copia
  Set-Location -LiteralPath $Casa
  $env:ARBRAIN_DESINSTALAR_COPIA = '1'
  $pasar = @(); if ($Carpeta) { $pasar += $Carpeta }
  & (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File $copia @pasar
  exit $LASTEXITCODE
}
Set-Location -LiteralPath $Casa
$entorno = Join-Path $Casa '.arbrain\entorno.ps1'
if (Test-Path -LiteralPath $entorno) { . $entorno }

$REPO = if ($Carpeta) { $Carpeta } else { Join-Path $Casa 'Arbrain' }
$APPDATA_ = if ($env:APPDATA) { $env:APPDATA } else { Join-Path $Casa 'AppData\Roaming' }
$DATOS = if ($env:ARBRAIN_SERVIDOR_DATOS) { $env:ARBRAIN_SERVIDOR_DATOS } else { Join-Path $APPDATA_ 'ai.arbrain.servidor' }
$CFG_APP = Join-Path $Casa '.config\arbrain\escritorio.json'

if (-not (Test-Path -LiteralPath (Join-Path $REPO 'arbrain\EDICION')) -and -not (Test-Path -LiteralPath $DATOS) -and -not (Test-Path -LiteralPath $CFG_APP)) {
  Falta "no encontré Arbrain instalado en esta computadora (ni $REPO, ni sus datos, ni la app)"
}
if ((Test-Path -LiteralPath $REPO -PathType Container) -and -not (Test-Path -LiteralPath (Join-Path $REPO 'arbrain\EDICION'))) {
  Falta "$REPO no es una copia de Arbrain del alumno (le falta arbrain\EDICION): no la toco"
}

$R = Join-Path $Casa ('Arbrain-respaldos\' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '-desinstalado')
try { New-Item -ItemType Directory -Force -Path $R -ErrorAction Stop | Out-Null } catch { Falta "no pude crear $R" }
[IO.File]::WriteAllText((Join-Path $R 'RESTAURAR.txt'), '', $sinBom)
function Mover([string]$origen, [string]$nombre) {
  if (-not (Test-Path -LiteralPath $origen)) { return }
  try {
    Move-Item -LiteralPath $origen -Destination (Join-Path $R $nombre) -ErrorAction Stop
    [IO.File]::AppendAllText((Join-Path $R 'RESTAURAR.txt'), ((Join-Path $R $nombre) + '  →  ' + $origen + "`n"), $sinBom)
    Di "Guardé $(Split-Path -Leaf $origen) en el respaldo."
  } catch {
    Falta "no pude mover $origen (¿una ventana o una terminal la tiene abierta? Ciérrala y vuelve a intentarlo)"
  }
}

# 1. La app de escritorio: cerrarla (solo la del alumno: se busca por su ruta exacta).
$APP = ''
if (Test-Path -LiteralPath $CFG_APP) {
  try { $APP = [string](ConvertFrom-Json ([IO.File]::ReadAllText($CFG_APP, $sinBom))).app } catch { $APP = '' }
}
if ($APP) {
  Get-Process -Name Arbrain -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $APP } | Stop-Process -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1

# 2. Apagar Arbrain y su arranque automático (con el script de la propia copia).
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ((Test-Path -LiteralPath (Join-Path $REPO 'arbrain\scripts\servidor.mjs')) -and $node) {
  Push-Location -LiteralPath (Join-Path $REPO 'arbrain')
  try {
    & $node.Source scripts/servidor.mjs detener *> $null
    & $node.Source scripts/servidor.mjs arranque-automatico desactivar *> $null
  } finally { Pop-Location }
  Di 'Apagué Arbrain y su arranque automático.'
}

# 3. La app y sus accesos directos.
if ($APP) {
  $dirApp = Split-Path -Parent $APP
  $escritorio = [Environment]::GetFolderPath('Desktop')
  if (-not $escritorio) { $escritorio = Join-Path $Casa 'Desktop' }
  $accesos = @(
    (Join-Path $APPDATA_ 'Microsoft\Windows\Start Menu\Programs\Arbrain.lnk'),
    (Join-Path $escritorio 'Arbrain.lnk')
  )
  if (Test-Path -LiteralPath $dirApp -PathType Container) { Mover $dirApp 'Arbrain-app' }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($l in $accesos) {
    if (-not (Test-Path -LiteralPath $l -PathType Leaf)) { continue }
    # Solo el acceso que apunta a la app del alumno (el de la app 0.1.x u otra se queda).
    $destino = $shell.CreateShortcut($l).TargetPath
    if ($destino -eq $APP) { Mover $l ((Split-Path -Leaf (Split-Path -Parent $l)) + '-Arbrain.lnk') }
  }
}
Mover $CFG_APP 'escritorio.json'

# 4. Sus datos (conversaciones, lienzos, contraseña, llaves) y la carpeta de Arbrain (memoria, plan, skills).
Mover $DATOS 'datos-ai.arbrain.servidor'
Mover $REPO (Split-Path -Leaf $REPO)
Mover (Join-Path $Casa '.arbrain\arranque.log') 'arranque.log'

[Console]::Out.WriteLine("DESINSTALADO $R")
