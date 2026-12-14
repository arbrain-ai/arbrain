/** Tipos de datos de la casa de los jugadores. Los nombres de campo son contrato (`arbrain/mundo/README.md`). */

/** Una afirmación de la ficha: texto, a qué fuentes remite y si es interpretación (lectura) y no hecho. */
export interface Vineta { texto: string; refs: number[]; lectura: boolean }
export interface Fuente { n: number; texto: string; url: string | null; fecha: string | null }
export type Rango = 'emperador' | 'secundario' | 'periferico' | null

/** Ficha de un jugador como DATOS. La produce el lector de la fase 1 (`fase1.ts`); nunca se escribe a mano. */
export interface Ficha {
  id: string
  actor: string
  estadoAl: string | null
  rol: string
  rango: Rango
  quienDecide: string
  quiereDice: Vineta[]
  quiereHace: Vineta[]
  recursos: Vineta[]
  limites: Vineta[]
  sabe: Vineta[]
  lineasRojas: Vineta[]
  lectura: Vineta[]
  /**
   * Segundo nivel (fichas v2, 3 dic 2026): la política interna del actor, separada de los intereses del Estado. Sección
   * `## Política interna (segundo nivel)` con 8 viñetas etiquetadas (`ETIQUETAS_INTERNO` en fase1.ts). Opcional: las
   * fichas v1 no la tienen; el importador la exige desde v2. Es PRIVADA: el jugador la ve, el árbitro nunca.
   */
  interno?: Vineta[]
  /** Secciones que el contrato no conoce: se conservan, no se pierden. */
  otras: { titulo: string; vinetas: Vineta[] }[]
  fuentes: Fuente[]
}

/** Pregunta con fecha, criterio exacto y el precio del mercado al capturarla (condición «mercado»). */
export interface Pregunta {
  id: string
  preguntaEs: string
  preguntaOriginal: string
  fechaResolucion: string
  actores: string[]
  teatro: string
  criterio: string
  url: string
  mercadoCreado: string
  mercado: { precio: number; bid: number | null; ask: number | null; liquidezBaja: boolean; capturado: string | null }
}

export interface Resolucion { resultado: 0 | 1 | null; fecha: string; fuente: string; nota?: string }
