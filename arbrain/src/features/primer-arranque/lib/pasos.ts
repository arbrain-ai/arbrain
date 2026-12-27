/**
 * Pasos del primer arranque del alumno, en orden (módulo puro para probarlos sin React). Cada paso nombra una sola
 * decisión; lo seguro es el botón principal y todo se cambia después en Ajustes. 0.1.2 (17 oct 2026, revierte
 * DECISIONES #11): vuelve el paso de computer use, solo donde existe (macOS y Windows). 29 oct 2026: «Dónde vive»
 * muestra los tres caminos (computadora, solo servidor, espejo) con su paso a paso y su prompt para Claude Code
 * (lib/caminos.ts); no decide nada, siempre se ve. 0.2.15 (29 oct 2026): el paso de computer use se vuelve «autonomia»,
 * que decide en una pantalla cuánto pregunta Levy (Autónomo recomendado, con su consentimiento) y, donde existe,
 * computer use.
 *
 * 24 nov 2026, firmado por el dueño: «recorta la bienvenida a 3 pasos (nombre, privacidad y llaves, y listo); lo demás con
 * valor por omisión y Levy lo ofrece el primer día». Referente: la WelcomePage de T3 Code, donde todo es opcional salvo
 * tener un agente listo. Autonomía, computer use, monitoreo y «Dónde vive» ya no se preguntan: quedan en su valor por
 * omisión del código («Automático en mi carpeta», `MODO_POR_DEFECTO` del daemon; computer use y monitoreo apagados; vive
 * donde se instaló), «Listo» lo resume en una línea y el mensaje de «Tu primer día» (features/primer-dia) los ofrece.
 * El paso «autonomia» sigue existiendo solo para la re-aceptación corta.
 */
import { trMarca } from '@/shared/i18n'

/** La bienvenida de la primera vez: nombre → idioma y voz → privacidad → llaves → listo. */
export const PASOS = ['bienvenida', 'idioma', 'legal', 'llaves', 'listo'] as const
/** Todo paso que la pantalla sabe pintar: los de la primera vez y el de autonomía de la re-aceptación corta. */
export type Paso = typeof PASOS[number] | 'autonomia'
export const ETIQUETA: Record<Paso, string> = { bienvenida: trMarca('Bienvenida'), idioma: trMarca('Idioma y voz'), legal: trMarca('Privacidad'), llaves: trMarca('Llaves'), autonomia: trMarca('Autonomía'), listo: trMarca('Listo') }

/**
 * Pasos que de verdad se muestran. Desde el 24 nov 2026 la primera vez son siempre los mismos (hoy cinco, con idioma y voz): el monitoreo (antes
 * solo con `endpoint_configurado`) y computer use (antes dentro de «autonomía») ya no son pasos, viven en Ajustes con su
 * valor por omisión. Los dos primeros argumentos se conservan para que quien llama no cambie (y la prueba de la
 * re-aceptación corta siga igual); no deciden nada.
 */
export function pasosVisibles(_conMonitoreo = false, _conComputerUse = false, reaceptacion = false): Paso[] {
  return reaceptacion ? [...PASOS_REACEPTACION] : [...PASOS]
}

/**
 * Re-aceptación corta (0.2.18, 31 oct 2026, PROPUESTA 80/20 #12): quien ya terminó la bienvenida y actualiza con textos
 * legales nuevos ve solo «legal» y «autonomía». Su nombre, sus llaves, el monitoreo y «Dónde vive» ya están decididos y
 * no cambian. El paso de autonomía va siempre: ahí se re-acepta el texto de Autónomo (si también cambió, la persona está
 * en «Automático en mi carpeta» hasta aceptarlo) o se elige otro nivel.
 */
export const PASOS_REACEPTACION = ['legal', 'autonomia'] as const satisfies readonly Paso[]

/** ¿Re-aceptación corta? Sí si ya terminó la bienvenida y lo aceptado es de otra versión de los textos. */
export function esReaceptacion(e: { completado: string | null; aceptado: { version: string } | null } | null | undefined, versionTextos: string): boolean {
  return !!e?.completado && e.aceptado?.version !== versionTextos
}
