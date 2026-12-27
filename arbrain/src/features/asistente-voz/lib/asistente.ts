import { localeDe, type Idioma } from '@/shared/i18n/idioma'
import { ARCHIVO_IDIOMAS_VOZ, LOCALES_VOZ, localeVoz, normalizarPreferenciaVoz, type EstadoLocales, type LocaleVoz, type PreferenciaVoz } from '../../../../server/src/cliente/voz-idiomas-lista.ts'

export { ARCHIVO_IDIOMAS_VOZ, LOCALES_VOZ, localeVoz, normalizarPreferenciaVoz }
export type { EstadoLocales, LocaleVoz, PreferenciaVoz }

export const CLAVE_VOLVER_ASISTENTE = 'arbrain.asistente-voz.volver'

export type EstadoInstalacion =
  | { estado: 'inactivo' }
  | { estado: 'instalando'; idiomas: LocaleVoz[]; desde: string }
  | { estado: 'listo'; idiomas: LocaleVoz[]; hasta: string }
  | { estado: 'fallo'; idiomas: LocaleVoz[]; hasta: string; code: string; error: string }

export function preseleccion(pref: PreferenciaVoz | null, idiomaApp: Idioma): LocaleVoz[] {
  return pref?.idiomas.length ? [...pref.idiomas] : [localeVoz(localeDe(idiomaApp)) ?? 'es-MX']
}

export function ofreceInstalar(plataforma: string): boolean {
  return plataforma === 'win32'
}

export function detectaVoces(plataforma: string): boolean {
  return plataforma === 'win32' || plataforma === 'darwin'
}

export function faltantes(plataforma: string, deteccion: EstadoLocales | null, idiomas: readonly LocaleVoz[]): LocaleVoz[] {
  if (!detectaVoces(plataforma) || !deteccion) return []
  return idiomas.filter((l) => !deteccion[l]?.voz || !deteccion[l]?.ocr)
}

export function alternarIdioma(idiomas: readonly LocaleVoz[], l: LocaleVoz): LocaleVoz[] {
  if (!idiomas.includes(l)) return [...idiomas, l]
  return idiomas.length > 1 ? idiomas.filter((x) => x !== l) : [...idiomas]
}

export function conPrincipal(idiomas: readonly LocaleVoz[], principal: LocaleVoz): LocaleVoz[] {
  return idiomas.includes(principal) ? [principal, ...idiomas.filter((x) => x !== principal)] : [...idiomas]
}

export function nombreLocale(l: LocaleVoz): string {
  return LOCALES_VOZ.find((x) => x.id === l)?.nombre ?? l
}

export function plataformaDeServidor(p: string): 'windows' | 'mac' | 'linux' | 'otro' {
  return p === 'win32' ? 'windows' : p === 'darwin' ? 'mac' : p === 'linux' ? 'linux' : 'otro'
}
