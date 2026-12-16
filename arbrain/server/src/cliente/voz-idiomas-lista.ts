export const LOCALES_VOZ = [
  { id: 'es-MX', nombre: 'Español (México)' },
  { id: 'es-ES', nombre: 'Español (España)' },
  { id: 'en-US', nombre: 'English (US)' },
  { id: 'en-GB', nombre: 'English (UK)' },
  { id: 'pt-BR', nombre: 'Português (Brasil)' },
  { id: 'fr-FR', nombre: 'Français (France)' },
  { id: 'de-DE', nombre: 'Deutsch (Deutschland)' },
  { id: 'it-IT', nombre: 'Italiano (Italia)' },
] as const

export type LocaleVoz = typeof LOCALES_VOZ[number]['id']

export const ARCHIVO_IDIOMAS_VOZ = 'idiomas-voz.json'

export interface PreferenciaVoz { idiomas: LocaleVoz[]; pendiente: boolean }

export function localeVoz(valor: unknown): LocaleVoz | null {
  if (typeof valor !== 'string') return null
  const v = valor.trim().toLowerCase()
  return LOCALES_VOZ.find((l) => l.id.toLowerCase() === v)?.id ?? null
}

export function normalizarPreferenciaVoz(valor: unknown): PreferenciaVoz | null {
  const crudo = valor as { idiomas?: unknown; pendiente?: unknown } | null
  if (!crudo || !Array.isArray(crudo.idiomas)) return null
  const idiomas: LocaleVoz[] = []
  for (const x of crudo.idiomas) {
    const l = localeVoz(x)
    if (l && !idiomas.includes(l)) idiomas.push(l)
  }
  return idiomas.length ? { idiomas, pendiente: crudo.pendiente === true } : null
}

export type TipoCapacidad = 'voz' | 'ocr'

export function capacidadWindows(locale: LocaleVoz, tipo: TipoCapacidad): string {
  return `Language.${tipo === 'voz' ? 'TextToSpeech' : 'OCR'}~~~${locale}~0.0.1.0`
}

export interface DeteccionVoz { sapi: string[]; winrt: string[]; ocr: string[] }
export type EstadoLocales = Partial<Record<LocaleVoz, { voz: boolean; ocr: boolean }>>

const lista = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x): x is string => typeof x === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(x))

export function parsearDeteccion(salida: string): DeteccionVoz | null {
  const linea = salida.split(/\r?\n/).map((l) => l.trim().replace(/^﻿/, '')).reverse().find((l) => l.startsWith('{'))
  if (!linea) return null
  try {
    const j = JSON.parse(linea) as Record<string, unknown>
    return { sapi: lista(j.sapi), winrt: lista(j.winrt), ocr: lista(j.ocr) }
  } catch {
    return null
  }
}

export function parsearVocesMac(salida: string): string[] {
  const voces: string[] = []
  for (const linea of salida.split(/\r?\n/)) {
    const m = /\s([a-z]{2,3})_([A-Z]{2})\s+#/.exec(linea)
    if (m) voces.push(`${m[1]}-${m[2]}`)
  }
  return voces
}

const lengua = (tag: string) => tag.split('-')[0].toLowerCase()

export function estadoLocales(d: DeteccionVoz, locales: readonly LocaleVoz[]): EstadoLocales {
  const r: EstadoLocales = {}
  for (const l of locales) {
    r[l] = {
      // SAPI es la voz del host (SaydWindows.cs) y WinRT la que expone WebView2 al lector del chat; la capacidad deja las dos.
      voz: [...d.sapi, ...d.winrt].some((t) => t.toLowerCase() === l.toLowerCase()),
      // El OCR de Windows (OcrWindows.cs) elige motor por prefijo de idioma: un es-ES ya lee un texto de México.
      ocr: d.ocr.some((t) => lengua(t) === lengua(l)),
    }
  }
  return r
}

export function capacidadesFaltantes(estado: EstadoLocales): string[] {
  const faltan: string[] = []
  for (const l of LOCALES_VOZ) {
    const e = estado[l.id]
    if (!e) continue
    if (!e.voz) faltan.push(capacidadWindows(l.id, 'voz'))
    if (!e.ocr) faltan.push(capacidadWindows(l.id, 'ocr'))
  }
  return faltan
}

const CAPACIDAD_VALIDA = new Set(LOCALES_VOZ.flatMap((l) => [capacidadWindows(l.id, 'voz'), capacidadWindows(l.id, 'ocr')]))

export function ordenElevada(capacidades: readonly string[]): string {
  if (!capacidades.length) throw new Error('sin capacidades')
  for (const c of capacidades) if (!CAPACIDAD_VALIDA.has(c)) throw new Error(`capacidad fuera de la lista blanca: ${c}`)
  const nombres = capacidades.map((c) => `'${c}'`).join(',')
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `foreach ($n in @(${nombres})) {`,
    '  $c = Get-WindowsCapability -Online -Name $n',
    "  if ($c.State -ne 'Installed') { Add-WindowsCapability -Online -Name $n | Out-Null }",
    '}',
    'exit 0',
  ].join('\n')
}
