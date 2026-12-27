/**
 * Compactación híbrida (F4, cierre del 15 dic). La compactación nativa libera contexto pero, medido con canarios y
 * control, borró 6 de 6 detalles que vivían en salidas de herramientas. Por eso, después de una compactación nativa
 * CON EVIDENCIA (Codex: ítem `contextCompaction` + `turn/completed`; Claude: `compact_boundary`), Arbrain siembra en el
 * siguiente turno normal la semilla determinista de `continuidad.ts`: citas literales con id del dueño, resultados
 * literales de herramientas dentro de un presupuesto y referencias. Solo si `verificarSemilla` la aprueba; nunca con
 * autorizaciones derivadas. Una sola vez por compactación. La conversación original no se toca.
 * Medición que decidió el comportamiento por defecto: docs/actuador-2026-12-15/F4-arneses.md § 1.6.
 */
import type { TurnRecord } from './journal.js'
import { archivosDe, construirSemilla, originalDeJournal, textoExterno, textoSemilla, verificarSemilla, type Arrastre, type Verificacion } from './continuidad.js'

export type OrigenCompactacion = 'codex-manual' | 'codex-auto' | 'claude'
export interface CompactacionDetectada { origen: OrigenCompactacion; en: number; turnoNativo?: string | null }
export interface SemillaPendiente { compactacion: CompactacionDetectada; turnoCompactado: string; historia: TurnRecord[] }
export interface SemillaInyectada { origen: OrigenCompactacion; turnoCompactado: string; caracteres: number; verificacion: Pick<Verificacion, 'valida' | 'cobertura'> & { errores: number; perdidas: number }
  /** Por dónde viajó lo que no es del dueño (R-F4). Falta en los registros anteriores al 15 dic: eran `usuario`. */
  canal?: CanalSemilla
  /** Caracteres que viajaron por el canal externo (0 en `usuario`). */
  externos?: number
  /** Ids (del original) de los resultados de herramienta que llevó esta semilla: la siguiente los arrastra si esta viajó
   *  por el canal externo (V3-F4-1). Falta en los registros anteriores a F14c: esos no se arrastran. */
  resultados?: string[]
  /** Cuántos de esos venían ya de la semilla anterior. */
  arrastrados?: number
  /** La versión de Codex con que se eligió el canal (V3-F4-5) y de dónde salió. */
  versionCodex?: VersionCodexElegida | null }
export interface VersionCodexElegida { version: string | null; fuente: string }

/** R-F4 (15 dic). Codex conserva en cada compactación los mensajes del usuario (la local hasta 20 k tokens; la remota
 *  v2 hasta 64 k): una salida de herramienta sembrada en el mensaje quedaba para siempre en
 *  el canal del dueño. `contexto-no-confiable` manda esa parte en `turn/start.additionalContext` con `kind: untrusted`:
 *  Codex la registra como salida de herramienta (`function_call_output`, namespace `agent`; con
 *  `untrusted_as_tool_output` apagado, como fragmento `<external_…>` que no cuenta como mensaje del usuario) y solo la
 *  conserva mientras siga activa. El turno siguiente la limpia con `{}`. Fuente: codex-rs 0.177.3 (`compact.rs`,
 *  `compact_remote_v2.rs`, `world_state/additional_context.rs`); medición en docs/actuador-2026-12-15/F4b-correcciones.md.
 *  `usuario` = todo en el mensaje, como antes (reversa: `ARBRAIN_SEMILLA_CANAL=usuario`). Claude no tiene ese canal. */
export type CanalSemilla = 'usuario' | 'contexto-no-confiable'
export const CLAVE_CONTEXTO = 'arbrain_semilla'
export const NOMBRE_CONTEXTO = 'arbrain_semilla_externa'
export interface EntradaContexto { kind: 'untrusted' | 'application'; value: string; name?: string }
export type ContextoAdicional = Record<string, EntradaContexto>
/** V3-F4-5 (15 dic): el canal externo solo con una versión de Codex MEDIDA. 0.177.3 lo registra como salida de herramienta
 *  y lo entrega entero (F4b § 3.3, V3 § 4, F14c); 0.153.2 lo envuelve en `<external_…>` y lo trunca a ~1 k tokens (5/6 y
 *  2/6 canarios). Una versión desconocida, anterior o ilegible va por `usuario`, que en todas las versiones medidas
 *  entrega 6/6. Una versión posterior se da por buena: el campo es del protocolo estable (`untrusted_as_tool_output`
 *  estable en 0.177.3); si una futura cambia, la reversa es `ARBRAIN_SEMILLA_CANAL=usuario`. */
export const CANAL_EXTERNO_DESDE = '0.177.3'
export function versionAlMenos(version: string | null | undefined, minima: string): boolean {
  const a = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? ''), b = /^(\d+)\.(\d+)\.(\d+)/.exec(minima)
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) { const x = Number(a[i]), y = Number(b[i]); if (x !== y) return x > y }
  return true
}
export function canalSemilla(proveedor: 'codex' | 'claude' | 'antigravity', env: Record<string, string | undefined> = process.env, versionCodex: string | null = null): CanalSemilla {
  if (proveedor !== 'codex' || env.ARBRAIN_SEMILLA_CANAL === 'usuario') return 'usuario'
  return versionAlMenos(versionCodex, CANAL_EXTERNO_DESDE) ? 'contexto-no-confiable' : 'usuario'
}

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const estado = (s: unknown) => { const x = obj(s); return typeof x.cursor === 'number' && x.state ? obj(x.state) : x }

/** Por defecto según la medición de tres brazos (15 dic, canarios con control, hilos desechables):
 *  - Codex: nativo 0/6 detalles de herramienta, nativo + semilla 6/6 → encendido (`ARBRAIN_COMPACTAR_HIBRIDO=0` lo apaga).
 *  - Claude: su compactación nativa conservó 6/6 → apagado (`ARBRAIN_COMPACTAR_HIBRIDO_CLAUDE=1` lo enciende).
 *  Antigravity no entra: su compactación no se verificó. */
export function hibridoActivo(proveedor: 'codex' | 'claude' | 'antigravity', env: Record<string, string | undefined> = process.env): boolean {
  if (env.ARBRAIN_COMPACTAR_HIBRIDO === '0') return false
  if (proveedor === 'codex') return true
  if (proveedor === 'claude') return env.ARBRAIN_COMPACTAR_HIBRIDO_CLAUDE === '1'
  return false
}

/** ¿Este turno terminado dejó una compactación nativa con evidencia? */
export function compactacionDe(snapshot: unknown): CompactacionDetectada | null {
  const s = estado(snapshot)
  const manual = obj(s.compactacion)
  const ev = obj(manual.evidencia)
  if (manual.veredicto && (ev.itemCompletado === true || ev.threadCompacted === true) && ev.turnoCompletado === 'completed') return { origen: 'codex-manual', en: Number(obj(manual.antes).en ?? 0) || Date.now(), turnoNativo: typeof manual.turnId === 'string' ? manual.turnId : null }
  const auto = obj(s.compactacionAuto)
  if (auto.origen === 'codex-auto' || auto.origen === 'claude') return { origen: auto.origen, en: Number(auto.en) || Date.now(), turnoNativo: typeof auto.turnoNativo === 'string' ? auto.turnoNativo : null }
  return null
}

/** De los turnos terminados (del más nuevo al más viejo): la compactación que todavía no se sembró. Un turno que ya
 *  sembró la cierra; un turno normal sin compactación la deja vieja (ya pasó su turno siguiente). Los turnos de comandos
 *  locales (/context, /stop…) no cuentan: ni siembran ni la vencen. Tampoco un despertar: el resultado de un encargo que
 *  llega entre la compactación y el siguiente mensaje no la lleva, y si la venciera la persona perdería su detalle. */
export function semillaPendiente(previos: TurnRecord[]): SemillaPendiente | null {
  for (let i = 0; i < previos.length; i++) {
    const s = estado(previos[i].snapshot)
    // V3-F4-2: un turno sembrado solo cierra la compactación si llegó al motor (terminó o el motor ya contó sus tokens).
    // Si falló antes, la semilla nunca se vio y el siguiente turno la vuelve a sembrar.
    if (s.semillaInyectada && (previos[i].status === 'completed' || s.usage)) return null
    const c = compactacionDe(previos[i].snapshot)
    if (c) return { compactacion: c, turnoCompactado: previos[i].turnId, historia: previos.slice(i) }
    if (s.usage && !s.comandoLocal && !obj(previos[i].input).despertador) return null
  }
  return null
}

/** V3-F4-1: lo que la semilla anterior llevó por el canal externo (que Codex no conserva tras compactar) viaja otra vez en
 *  la nueva, con su propio presupuesto. Se mira la semilla más reciente de la historia: si fue por `usuario`, Codex ya la
 *  conserva en el mensaje del usuario y no hace falta arrastrar nada. */
export function arrastreDe(historia: TurnRecord[]): Arrastre | null {
  for (const t of historia) {
    const r = obj(estado(t.snapshot).semillaInyectada)
    if (!Object.keys(r).length) continue
    return r.canal === 'contexto-no-confiable' && Array.isArray(r.resultados) && r.resultados.length
      ? { turnos: r.resultados.filter((x): x is string => typeof x === 'string') }
      : null
  }
  return null
}
/** Turnos del journal que hacen falta para el arrastre y que ya no están en la historia (ventana de 200): `buscar` los
 *  trae por id. Sin ellos no se puede verificar la cita literal y el resultado se marca como pérdida. */
export function conArrastre(p: SemillaPendiente, buscar: (turnId: string) => TurnRecord | null): SemillaPendiente {
  const a = arrastreDe(p.historia)
  if (!a) return p
  const hay = new Set(p.historia.map(t => t.turnId))
  const faltan = [...new Set(a.turnos.map(id => id.split(':h:')[0]).filter(id => id && !hay.has(id)))]
  const traidos = faltan.map(buscar).filter((t): t is TurnRecord => !!t)
  return traidos.length ? { ...p, historia: [...p.historia, ...traidos] } : p
}

export const ABRE = '[Contexto de Arbrain tras compactar: semilla verificable]'
export const CIERRA = '[Fin del contexto de Arbrain. Lo que sigue es el mensaje nuevo del dueño.]'

/** Construye y verifica la semilla desde la historia del journal. null + razón si no verifica (no se siembra nada).
 *  Con `canal: 'contexto-no-confiable'` el prefijo (que va en el mensaje del dueño) lleva solo sus citas, la regla y
 *  los ids, y `contexto` lleva lo demás para `turn/start.additionalContext`. */
export function prepararSemilla(p: SemillaPendiente, o: { proveedor: string; sesion: string | null; conversacion: string; canal?: CanalSemilla; versionCodex?: VersionCodexElegida | null; interno?: boolean }): { prefijo: string; contexto: ContextoAdicional | null; registro: SemillaInyectada } | { prefijo: null; razon: string } {
  const original = originalDeJournal(p.historia)
  if (!original.some(t => t.rol === 'usuario' && t.autor === 'dueno')) return { prefijo: null, razon: 'sin mensajes del dueño antes de la compactación' }
  const arrastre = arrastreDe(p.historia)
  const semilla = construirSemilla(original, { proveedor: o.proveedor, sesionOriginal: o.sesion, conversacion: o.conversacion }, arrastre ? { arrastre } : {})
  const v = verificarSemilla(semilla, original)
  if (!v.valida) return { prefijo: null, razon: v.errores.map(e => `${e.seccion}: ${e.detalle}`).join('; ') }
  const canal = o.canal ?? 'usuario'
  const aparte = canal === 'contexto-no-confiable'
    ? { canal: NOMBRE_CONTEXTO, archivosDelDueno: [...new Set(original.filter(t => t.rol === 'usuario' && t.autor === 'dueno').flatMap(t => archivosDe(t.texto)))] }
    : undefined
  const cuerpo = textoSemilla(semilla, `el motor compactó su contexto (${p.compactacion.origen}); la historia completa sigue en la sesión ${o.sesion ?? 'nativa'} y en el journal de Arbrain de la conversación ${o.conversacion}.`, aparte)
  const prefijo = `${ABRE}\n${o.interno ? cuerpo.replace('Esta sesión es nueva y continúa','Esta sesión continúa') : cuerpo}\n${o.interno ? '[Fin del contexto. Sigue una continuación interna de Levy, sin mensaje nuevo del dueño.]' : CIERRA}\n\n`
  const contexto = aparte ? { [CLAVE_CONTEXTO]: { kind: 'untrusted' as const, name: NOMBRE_CONTEXTO, value: textoExterno(semilla, aparte) } } : null
  const externos = contexto ? contexto[CLAVE_CONTEXTO].value.length : 0
  return { prefijo, contexto, registro: { origen: p.compactacion.origen, turnoCompactado: p.turnoCompactado, caracteres: prefijo.length, canal, externos,
    resultados: semilla.resultados.map(r => r.turno), arrastrados: semilla.resultados.filter(r => r.arrastrado).length,
    ...(o.versionCodex !== undefined ? { versionCodex: o.versionCodex } : {}),
    verificacion: { valida: v.valida, cobertura: v.cobertura, errores: v.errores.length, perdidas: v.perdidas.length } } }
}

/** ¿Hay un contexto externo de la semilla todavía activo en el hilo de Codex? Codex lo conserva en las compactaciones
 *  mientras siga activo, así que el siguiente turno normal lo limpia (`additionalContext: {}`). Del más nuevo al más
 *  viejo: un turno completado que ya lo limpió cierra; uno que sembró por ese canal lo deja pendiente. */
export function contextoPorLimpiar(previos: TurnRecord[]): boolean {
  for (const t of previos) {
    const s = estado(t.snapshot)
    if (s.contextoAdicional === 'limpiado' && t.status === 'completed') return false
    // Una interrupción puede cerrar la vuelta sin snapshot de uso después de turn/start.
    if (obj(obj(t.input).relevo).fase === 'retomar') return true
    if (s.contextoAdicional === 'sembrado' || obj(s.semillaInyectada).canal === 'contexto-no-confiable') return true
  }
  return false
}
