/**
 * Semáforo de carga en `delegar` (27 nov 2026). El Studio se cayó con ~10 subagentes generando voz y renders a la vez.
 * Daniel: «la mayor cantidad de agentes trabajando pero siempre por debajo de saturar y tumbar esto nuevamente».
 *
 * El vigía (arbrain/server/scripts/system/regulador-carga.mjs, cada 15 s) publica el color en
 * ~/.claudeclaw/semaforo-carga.json. Aquí solo se lee:
 *   · rojo: delegar espera hasta un minuto a que baje; si no baja, no lanza y lo dice (el vigía ya está congelando
 *     trabajo pesado, y un agente nuevo casi siempre trae más).
 *   · amarillo: lanza, con aviso: su trabajo pesado esperará turno en la fila `pesado`.
 *   · verde, sin archivo o archivo viejo (vigía caído): lanza como siempre. El semáforo nunca bloquea por falta de dato.
 * Todo subagente recibe la nota de la fila si `pesado` está instalado en esta máquina.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Color = 'verde' | 'amarillo' | 'rojo'
export interface Semaforo { color: Color; razones: string[]; cuando: string }

/** Ruta del semáforo. En pruebas solo con CABINA_SEMAFORO_ARCHIVO (el Studio real no se cuela en vitest). */
export const archivoSemaforo = (env: NodeJS.ProcessEnv = process.env): string | null =>
  env.CABINA_SEMAFORO_ARCHIVO || (env.VITEST ? null : join(homedir(), '.claudeclaw', 'semaforo-carga.json'))

export function leerSemaforo(archivo = archivoSemaforo(), ahora = Date.now(), maxEdadMs = 90_000): Semaforo | null {
  if (!archivo) return null
  try {
    const s = JSON.parse(readFileSync(archivo, 'utf8'))
    if (!['verde', 'amarillo', 'rojo'].includes(s?.color)) return null
    if (!(ahora - Date.parse(s.cuando) <= maxEdadMs)) return null
    return { color: s.color, razones: Array.isArray(s.razones) ? s.razones.map(String) : [], cuando: String(s.cuando) }
  } catch { return null }
}

const dormir = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Espera mientras esté en rojo, hasta `maxMs`. Devuelve el último semáforo leído (null = sin dato) y cuánto esperó. */
export async function esperarSemaforo({ archivo = archivoSemaforo(), maxMs = Number(process.env.CABINA_SEMAFORO_ESPERA_MS) || 60_000, cadaMs = 5_000 } = {}): Promise<{ semaforo: Semaforo | null; esperoMs: number }> {
  const t0 = Date.now()
  let s = leerSemaforo(archivo)
  while (s?.color === 'rojo' && Date.now() - t0 < maxMs) {
    await dormir(Math.min(cadaMs, Math.max(0, maxMs - (Date.now() - t0))))
    s = leerSemaforo(archivo)
  }
  return { semaforo: s, esperoMs: Date.now() - t0 }
}

/** Lo que `delegar` hace con el semáforo. Pura. */
export function juicioDelegar(s: Semaforo | null, nombre: string): { lanzar: true; aviso?: string } | { lanzar: false; error: string } {
  if (s?.color === 'rojo') {
    return { lanzar: false, error: `Studio en rojo (${s.razones.join(', ') || 'saturado'}): no lancé «${nombre}». El vigía ya está congelando trabajo pesado; espera unos minutos y vuelve a delegar (\`pesado estado\` muestra quién ocupa la máquina).` }
  }
  if (s?.color === 'amarillo') return { lanzar: true, aviso: `Studio en amarillo (${s.razones.join(', ')}): su voz, render o build esperará turno en la fila \`pesado\`` }
  return { lanzar: true }
}

/** ¿Está la fila instalada aquí? (la copia del alumno no la trae). */
export const hayPesado = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.CABINA_HAY_PESADO ? env.CABINA_HAY_PESADO === '1' : !env.VITEST && existsSync(join(homedir(), '.local', 'bin', 'pesado'))

export const NOTA_SEMAFORO = '\n\n[Carga del Studio] Voz local (TTS), renders (Chrome sin ventana, ffmpeg) y builds pesados van SIEMPRE por la fila: `pesado voz -- <comando>`, `pesado render -- <comando>`, `pesado build -- <comando>`. Espera turno sola y no se salta: el Studio se cayó el 27 nov con diez agentes haciéndolo a la vez. Guía de una página: ~/Developer/labs/SEMAFORO.md.'
