import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { DIR_ARBRAIN } from '../edicion.js'
import { tr, trMarca } from '../i18n/tr.js'
import { ARCHIVO_IDIOMAS_VOZ, capacidadesFaltantes, estadoLocales, LOCALES_VOZ, localeVoz, normalizarPreferenciaVoz, ordenElevada, parsearDeteccion, parsearVocesMac, type DeteccionVoz, type LocaleVoz } from './voz-idiomas-lista.js'

export type Ejecutar = (archivo: string, args: string[], op: { env?: NodeJS.ProcessEnv; timeout: number }) => Promise<{ codigo: number | null; salida: string; error: string }>

export const ejecutarPowerShell: Ejecutar = (archivo, args, op) => new Promise((resolve) => {
  execFile(archivo, args, { env: op.env, timeout: op.timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (e, stdout, stderr) => {
    const codigo = !e ? 0 : typeof (e as { code?: unknown }).code === 'number' ? (e as { code: number }).code : null
    resolve({ codigo, salida: String(stdout ?? ''), error: String(stderr ?? '') })
  })
})

export const PS_DETECTAR = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$sapi = @(); $winrt = @(); $ocr = @()',
  'try { Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $sapi = @(foreach ($v in $s.GetInstalledVoices()) { if ($v.Enabled) { $v.VoiceInfo.Culture.Name } }); $s.Dispose() } catch {}',
  'try { $null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]; $winrt = @(foreach ($v in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) { $v.Language }) } catch {}',
  'try { $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]; $ocr = @(foreach ($l in [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages) { $l.LanguageTag }) } catch {}',
  '[pscustomobject]@{ sapi = $sapi; winrt = $winrt; ocr = $ocr } | ConvertTo-Json -Compress',
].join('\n')

export const PS_LANZAR_ELEVADO = [
  "$ErrorActionPreference = 'Stop'",
  "if ($env:ARBRAIN_VOZ_ORDEN -notmatch '^[A-Za-z0-9+/=]+$') { [Console]::Error.WriteLine('orden_invalida'); exit 2 }",
  "$ps = Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\\v1.0\\powershell.exe'",
  'try {',
  "  $p = Start-Process -FilePath $ps -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', $env:ARBRAIN_VOZ_ORDEN)",
  '  exit $p.ExitCode',
  '} catch {',
  '  $w = $_.Exception; while ($w.InnerException) { $w = $w.InnerException }',
  "  if (($w -is [System.ComponentModel.Win32Exception] -and $w.NativeErrorCode -eq 1223) -or $_.Exception.Message -match 'cancel') { [Console]::Error.WriteLine('uac_rechazado'); exit 1223 }",
  '  [Console]::Error.WriteLine($_.Exception.Message); exit 1',
  '}',
].join('\n')

// Por ruta absoluta y con un entorno mínimo: este PowerShell decide qué se pide con UAC, así que no se resuelve por el
// PATH ni el directorio actual, y no hereda los tokens de la app.
export function powershellDelSistema(env: NodeJS.ProcessEnv): string {
  return win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

const ENTORNO_MINIMO = ['SystemRoot', 'windir', 'ComSpec', 'PATH', 'Path', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PSModulePath'] as const

export function entornoMinimo(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const r = {} as NodeJS.ProcessEnv
  for (const k of ENTORNO_MINIMO) if (env[k] !== undefined) r[k] = env[k]
  return r
}

export function codificarPs(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

export type EstadoInstalacion =
  | { estado: 'inactivo' }
  | { estado: 'instalando'; idiomas: LocaleVoz[]; desde: string }
  | { estado: 'listo'; idiomas: LocaleVoz[]; hasta: string }
  | { estado: 'fallo'; idiomas: LocaleVoz[]; hasta: string; code: 'uac_rechazado' | 'no_instalo'; error: string }

type Respuesta = { status: number; cuerpo: Record<string, unknown> }

const PLAZO_INSTALAR_MS = 30 * 60_000
const NO_INSTALO = trMarca('Windows no terminó de instalar la voz o la lectura de pantalla. Revisa tu conexión a internet y pulsa «Reintentar», o «Más tarde» para seguir sin ella; también puedes agregarla en Configuración › Hora e idioma › Voz.')

export function idiomasPedidos(valor: unknown): { idiomas: LocaleVoz[] } | { error: string } {
  const permitidos = LOCALES_VOZ.map((l) => l.id).join(', ')
  if (!Array.isArray(valor) || !valor.length || valor.length > LOCALES_VOZ.length) return { error: tr('Manda «idiomas» como una lista con al menos uno de estos: {permitidos}.', { permitidos }) }
  const idiomas: LocaleVoz[] = []
  for (const x of valor) {
    const l = localeVoz(x)
    if (!l) return { error: tr('«{idioma}» no está en la lista de voces que Arbrain sabe instalar. Elige uno de estos: {permitidos}.', { idioma: String(x).slice(0, 40), permitidos }) }
    if (!idiomas.includes(l)) idiomas.push(l)
  }
  return { idiomas }
}

let generacion = 0
export const generacionVoces = () => generacion

export function crearVozIdiomas(deps: { plataforma?: string; ejecutar?: Ejecutar; env?: NodeJS.ProcessEnv } = {}) {
  const plataforma = deps.plataforma ?? process.platform
  const ejecutar = deps.ejecutar ?? ejecutarPowerShell
  const entorno = deps.env ?? process.env
  const POWERSHELL = powershellDelSistema(entorno)
  let estado: EstadoInstalacion = { estado: 'inactivo' }
  let trabajo: Promise<void> | null = null
  let primera: Promise<Respuesta> | null = null

  async function detectar(): Promise<DeteccionVoz | null> {
    if (plataforma === 'darwin') {
      const r = await ejecutar('/usr/bin/say', ['-v', '?'], { env: entornoMinimo(entorno), timeout: 20_000 })
      // El OCR de macOS (Vision) lee estos idiomas sin instalar nada; solo la voz puede faltar.
      return r.codigo === 0 ? { sapi: parsearVocesMac(r.salida), winrt: [], ocr: LOCALES_VOZ.map((l) => l.id) } : null
    }
    if (plataforma !== 'win32') return null
    const r = await ejecutar(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', PS_DETECTAR], { env: entornoMinimo(entorno), timeout: 60_000 })
    return parsearDeteccion(r.salida)
  }

  async function correr(idiomas: LocaleVoz[], faltan: string[]) {
    const r = await ejecutar(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', PS_LANZAR_ELEVADO], {
      env: { ...entornoMinimo(entorno), ARBRAIN_VOZ_ORDEN: codificarPs(ordenElevada(faltan)) }, timeout: PLAZO_INSTALAR_MS,
    })
    const d = await detectar().catch(() => null)
    const quedan = d ? capacidadesFaltantes(estadoLocales(d, idiomas)) : faltan
    const hasta = new Date().toISOString()
    if (!quedan.length) { estado = { estado: 'listo', idiomas, hasta }; generacion++; return }
    estado = r.codigo === 1223 || /uac_rechazado/.test(r.error)
      ? { estado: 'fallo', idiomas, hasta, code: 'uac_rechazado', error: tr('Windows no instaló nada porque no se dio el permiso de administrador. Pulsa «Reintentar» y elige «Sí» en la ventana de Windows, o «Más tarde» para seguir sin esa voz.') }
      : { estado: 'fallo', idiomas, hasta, code: 'no_instalo', error: tr(NO_INSTALO) }
  }

  async function atender(metodo: string | undefined, ruta: string, cuerpo: Record<string, unknown>, secretoApp: boolean): Promise<Respuesta | null> {
    if (ruta === '/voz-idiomas' && metodo === 'GET') {
      const d = await detectar()
      return { status: 200, cuerpo: { plataforma, instalable: plataforma === 'win32', deteccion: d ? estadoLocales(d, LOCALES_VOZ.map((l) => l.id)) : null, instalacion: estado } }
    }
    if (ruta !== '/voz-idiomas/instalar') return null
    if (metodo === 'GET') return { status: 200, cuerpo: { instalacion: estado } }
    if (metodo !== 'POST') return { status: 405, cuerpo: { error: tr('Usa GET para ver la instalación o POST para empezarla.') } }
    if (!secretoApp) return { status: 403, cuerpo: { error: tr('Solo la persona, desde la app, puede instalar voces.') } }
    const pedidos = idiomasPedidos(cuerpo.idiomas)
    if ('error' in pedidos) return { status: 400, cuerpo: { error: pedidos.error, code: 'idioma_no_permitido', permitidos: LOCALES_VOZ.map((l) => l.id) } }
    if (plataforma !== 'win32') return { status: 409, cuerpo: { error: tr('En este sistema Arbrain no instala voces: agrégalas en los ajustes de voz de tu sistema y vuelve a abrir el asistente.'), code: 'no_aplica' } }
    if (primera) {
      const r = await primera
      return r.status === 202 ? { status: 202, cuerpo: { instalacion: estado } } : r
    }
    // El cerrojo se toma antes del primer await: detectar tarda segundos y un doble clic no debe abrir dos UAC.
    let responder!: (r: Respuesta) => void
    primera = new Promise<Respuesta>((r) => { responder = r })
    const idiomas = pedidos.idiomas
    trabajo = (async () => {
      const d = await detectar().catch(() => null)
      if (!d) return responder({ status: 503, cuerpo: { error: tr('No pude revisar qué voces tiene Windows. Vuelve a intentarlo en un momento.'), code: 'sin_deteccion' } })
      const faltan = capacidadesFaltantes(estadoLocales(d, idiomas))
      if (!faltan.length) {
        estado = { estado: 'listo', idiomas, hasta: new Date().toISOString() }
        generacion++
        return responder({ status: 200, cuerpo: { instalacion: estado, nadaQueInstalar: true } })
      }
      estado = { estado: 'instalando', idiomas, desde: new Date().toISOString() }
      responder({ status: 202, cuerpo: { instalacion: estado } })
      await correr(idiomas, faltan)
        .catch(() => { estado = { estado: 'fallo', idiomas, hasta: new Date().toISOString(), code: 'no_instalo', error: tr(NO_INSTALO) } })
    })().finally(() => { trabajo = null; primera = null })
    return primera
  }

  return { atender, detectar, esperar: () => trabajo ?? Promise.resolve() }
}

let delDaemon: ReturnType<typeof crearVozIdiomas> | undefined
export const vozIdiomasDelDaemon = () => (delDaemon ??= crearVozIdiomas())

export function idiomasVozGuardados(dir: string = DIR_ARBRAIN()): LocaleVoz[] {
  try {
    return normalizarPreferenciaVoz(JSON.parse(readFileSync(join(dir, ARCHIVO_IDIOMAS_VOZ), 'utf8').replace(/^﻿/, '')))?.idiomas ?? []
  } catch {
    return []
  }
}
