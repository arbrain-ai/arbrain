// @ts-check
/**
 * El marcador del modelo del mundo (etapa 2, 2 dic 2026; obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2): dónde vive
 * el laboratorio de la fase 1 y qué quedó sellado. UN solo lugar para la web (servidor.ts → /api/mundo-marcador) y para la
 * rutina de resoluciones (arbrain/scripts/mundo/resoluciones.mjs), por eso es JavaScript plano: lo importan los dos.
 *
 *   ARBRAIN_MUNDO_LAB   carpeta del laboratorio (por defecto ~/Developer/labs/mapa-mundo-ia/2026-12-02-fase-1)
 *
 * Del laboratorio solo se LEE, salvo RESOLUCIONES.csv, que escribe únicamente la rutina. PREDICCIONES.csv jamás se escribe.
 */
import { homedir } from 'node:os'
import path from 'node:path'

export const VARIABLE_LAB = 'ARBRAIN_MUNDO_LAB'
const LAB_POR_DEFECTO = ['Developer', 'labs', 'mapa-mundo-ia', '2026-12-02-fase-1']

/** La carpeta del laboratorio de la fase 1.
 * @param {Record<string, string | undefined>} [env] */
export function dirLab(env = process.env) {
  const v = (env[VARIABLE_LAB] ?? '').trim()
  return v ? path.resolve(v) : path.join(homedir(), ...LAB_POR_DEFECTO)
}

/** Lo que se selló el 2 dic 2026 (ENTREGA.md y MARCADOR.md de la fase 1). El SHA-256 es el ANUNCIADO: la vista lo
 *  recalcula en vivo desde git y desde el archivo, y solo lo usa para comparar. */
export const SELLO = Object.freeze({
  commit: 'd049147',
  archivo: 'PREDICCIONES.csv',
  sha256Anunciado: '98a3b509dd553faf76928109d4596bd973dd79a13e2cdfccc14fa2b87e8dd5de',
  remoto: 'origin',
  rama: 'main',
})

/** El único archivo del laboratorio que se escribe (y solo la rutina). */
export const RESOLUCIONES = 'RESOLUCIONES.csv'
export const PREDICCIONES = SELLO.archivo
/** Criterio exacto, slug y cierre de cada mercado (solo lectura). */
export const PREGUNTAS_JSON = 'motor/preguntas.json'
/** Las etiquetas cortas de las 14 preguntas viven en la tabla de la entrega (solo lectura; si no está, va la pregunta). */
export const ENTREGA = 'ENTREGA.md'

/**
 * Lo que la rutina deja para la vista (cuándo revisó, qué quedó para revisión a mano): FUERA del laboratorio y de git, en
 * la carpeta de datos del mundo (la misma regla que lib/mundo/datos.ts › DIR_MUNDO; una prueba vigila que coincidan).
 * @param {Record<string, string | undefined>} [env]
 */
export function dirEstado(env = process.env) {
  const v = (env.ARBRAIN_MUNDO_DIR ?? '').trim()
  return path.join(v || path.join(homedir(), '.local/share/arbrain/mundo'), 'marcador')
}
export const ARCHIVO_REVISION = 'revision.json'
