/**
 * Rutas de la casa de los jugadores (modelo del mundo, 2 dic 2026). Una sola fuente para todo el módulo.
 *
 * - `RAIZ_MUNDO`: la carpeta versionada `arbrain/mundo/` (fichas, prompts, preguntas, config). Va en git.
 * - `dirPartidas()`: partidas y calificaciones, FUERA de git: `$ARBRAIN_MUNDO_DIR/partidas` o
 *   `~/.local/share/arbrain/mundo/partidas` (CONTRATO.md §1 y §4; el resto de esa carpeta es del nodo DATOS).
 * - `dirFase1()`: el laboratorio de la fase 1, que se LEE y nunca se escribe.
 */
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
/** `arbrain/mundo/` (desde `arbrain/server/src/mundo/`). */
export const RAIZ_MUNDO = resolve(AQUI, '../../../mundo')

export const dirMundoDatos = (env: NodeJS.ProcessEnv = process.env) =>
  env.ARBRAIN_MUNDO_DIR || join(homedir(), '.local/share/arbrain/mundo')
export const dirPartidas = (env: NodeJS.ProcessEnv = process.env) => join(dirMundoDatos(env), 'partidas')
export const dirFase1 = (env: NodeJS.ProcessEnv = process.env) =>
  env.ARBRAIN_MUNDO_FASE1 || join(homedir(), 'Developer/labs/mapa-mundo-ia/2026-12-02-fase-1')
