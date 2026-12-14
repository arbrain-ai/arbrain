/**
 * Perfil de trabajo para crons y subagentes del motor (frente B de la corrección del regulador, 14 dic 2026;
 * auditoría 01, C01-02: «Crons y subagentes pagan el retrato y la personalidad de Daniel», 37 a 45K tokens por corrida).
 *
 * Quien habla con Daniel carga su identidad; quien hace trabajo de fondo carga solo las reglas de su trabajo.
 *
 * Mecanismo: el mismo cwd, los mismos hooks y candados (`.claude/settings.json` del proyecto sigue cargando) y las mismas
 * skills, más el ajuste nativo `claudeMdExcludes` del CLI, que deja fuera de la memoria los @imports de CLAUDE.md que solo
 * sirven para conversar con Daniel: RETRATO, MAPA, now y negocio. CLAUDE.md (con sus reglas de oro, §3) y MEMORY.md
 * (reglas vivas) se quedan. `ARBRAIN_PERFIL=trabajo` en el entorno le dice a los hooks de contexto (memory-recall,
 * agenda) que no inyecten la agenda del turno. Probado con el CLI 2.1.321: la exclusión aplica a archivos importados.
 *
 * El chat con Daniel no cambia: este módulo solo lo usan `runAgent` (crons) y la delegación del motor.
 *
 * Despliegue: `CLAUDECLAW_PERFIL_TRABAJO` = `activo` (todos), `sombra` (solo la lista de prueba) u `off`.
 * `CLAUDECLAW_PERFIL_COMPLETO=job1,job2` deja a un cron con el perfil completo si de verdad necesita el retrato.
 */
import { readEnvFile } from './env.js'

export type Perfil = 'completo' | 'trabajo'
export type Modo = 'off' | 'sombra' | 'activo'

/** Lo que el perfil de trabajo no carga. Patrones picomatch sobre rutas absolutas: valen en el checkout y en worktrees. */
export const EXCLUIDOS_TRABAJO = [
  '**/.claude/memory/RETRATO.md',
  '**/.claude/MAPA.md',
  '**/.claude/now.md',
  '**/.claude/negocio.md',
] as const

/** Modo por defecto si el .env no dice nada. 14 dic 2026: primero en sombra (snapshot-finanzas, business-council y
 *  monthly-review con su prompt real, más la delegación perfil-sombra-prueba: memoria fija de 37,861 a 9,546 tokens, sin
 *  perder hooks ni skills; gmail-cleanup y metrics-snapshot resultaron scripts directos, sin agente)
 *  y después activo para todos. `CLAUDECLAW_PERFIL_TRABAJO=sombra|off` en el .env lo regresa sin tocar código. */
export const MODO_DEFAULT: Modo = 'activo'
/** La prueba en sombra: crons de agente reales y sin aviso a Daniel, y la delegación que se nombre así. */
export const SOMBRA_CRONS = ['snapshot-finanzas', 'business-council', 'monthly-review'] as const
export const SOMBRA_SUBAGENTE = /^perfil-sombra\b/i

export const ajustesTrabajo = () => ({ claudeMdExcludes: [...EXCLUIDOS_TRABAJO] })
export const ENTORNO_TRABAJO = { ARBRAIN_PERFIL: 'trabajo' } as const

const lista = (v?: string) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean)

export function leerConfig(env: Record<string, string | undefined> = readEnvFile(['CLAUDECLAW_PERFIL_TRABAJO', 'CLAUDECLAW_PERFIL_COMPLETO'])): { modo: Modo; completos: string[] } {
  const m = (env.CLAUDECLAW_PERFIL_TRABAJO ?? '').trim()
  return { modo: m === 'off' || m === 'sombra' || m === 'activo' ? m : MODO_DEFAULT, completos: lista(env.CLAUDECLAW_PERFIL_COMPLETO) }
}

export function perfilDeCron(jobId: string, cfg = leerConfig()): Perfil {
  if (cfg.modo === 'off' || cfg.completos.includes(jobId)) return 'completo'
  if (cfg.modo === 'activo') return 'trabajo'
  return (SOMBRA_CRONS as readonly string[]).includes(jobId) ? 'trabajo' : 'completo'
}

export function perfilDeSubagente(nombre: string, cfg = leerConfig()): Perfil {
  if (cfg.modo === 'off') return 'completo'
  if (cfg.modo === 'activo') return 'trabajo'
  return SOMBRA_SUBAGENTE.test(nombre) ? 'trabajo' : 'completo'
}
