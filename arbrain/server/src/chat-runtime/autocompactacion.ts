/**
 * Autocompactación configurable por proveedor (F4, 15 dic 2026), consciente de lo que cada motor ya hace solo:
 *  - Claude (Agent SDK) autocompacta por su cuenta (comando `autocompact` en su lista; ventana de su política).
 *  - Codex autocompacta con `model_auto_compact_token_limit`, que Arbrain ya fija en codex-context.ts
 *    (min(90 %, 95 % de la ventana efectiva)). Encima de eso, Arbrain no dispara otra compactación por defecto.
 *  - Antigravity anuncia `/compact`; si autocompacta solo no se midió: queda «desconocido».
 *  - OpenCode, Gemini y Qwen (delegar) no compactan por el arnés que usa Arbrain: su respaldo es la continuidad.
 *
 * El 80 % es una HIPÓTESIS. Aquí vive la regla (con histéresis, sin disparar sobre mediciones viejas ni con un turno en
 * curso) y el registro con que se confirma o se descarta: `analizarUmbral` compara umbrales con datos reales.
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { MedicionContexto, VeredictoCompactacion } from './codex-compact.js'

export type ProveedorAuto = 'claude' | 'codex' | 'antigravity' | 'abliterated' | 'opencode' | 'gemini' | 'qwen'
export type ModoAuto = 'apagado' | 'confiar-en-nativo' | 'arbrain'
export interface PoliticaAuto {
  modo: ModoAuto
  /** Fracción de la ventana a la que Arbrain dispara (solo en modo `arbrain`). */
  umbral: number
  /** Histéresis: tras compactar, no vuelve a disparar hasta bajar de aquí (evita bucles si la compactación no libera). */
  rearme: number
  /** Una medición más vieja que esto no decide nada (lo no medido es desconocido). */
  vigenciaMs: number
  /** Si la última compactación no bajó el contexto, no se insiste en automático. */
  detenerTrasSinCaida: boolean
}

/** Por defecto: dejar que el motor haga lo suyo donde lo tiene; Arbrain no dispara nada que no se haya medido. */
export const POLITICA_POR_DEFECTO: Record<ProveedorAuto, PoliticaAuto> = {
  claude: { modo: 'confiar-en-nativo', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  codex: { modo: 'confiar-en-nativo', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  abliterated: { modo: 'confiar-en-nativo', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  antigravity: { modo: 'apagado', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  opencode: { modo: 'apagado', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  gemini: { modo: 'apagado', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
  qwen: { modo: 'apagado', umbral: 0.8, rearme: 0.6, vigenciaMs: 30 * 60_000, detenerTrasSinCaida: true },
}

/** `ARBRAIN_AUTOCOMPACT_<PROVEEDOR>` = `off` | `nativo` | un porcentaje (`80`) para que Arbrain dispare. */
export function politicaDesdeEntorno(env: Record<string, string | undefined>): Record<ProveedorAuto, PoliticaAuto> {
  const out = structuredClone(POLITICA_POR_DEFECTO)
  for (const p of Object.keys(out) as ProveedorAuto[]) {
    const v = env[`ARBRAIN_AUTOCOMPACT_${p.toUpperCase()}`]?.trim().toLowerCase()
    if (!v) continue
    if (v === 'off' || v === 'apagado') out[p].modo = 'apagado'
    else if (v === 'nativo') out[p].modo = 'confiar-en-nativo'
    else if (/^\d{2}$/.test(v) && Number(v) >= 50 && Number(v) <= 95) { out[p].modo = 'arbrain'; out[p].umbral = Number(v) / 100; out[p].rearme = Math.max(0.3, Math.round((out[p].umbral - 0.2) * 100) / 100) }
  }
  return out
}

export type Decision =
  | { accion: 'nada'; razon: string }
  | { accion: 'dejar-al-motor'; razon: string }
  /** `semilla`: tras la compactación nativa, el siguiente turno lleva la semilla verificable (compactacion-hibrida.ts). */
  | { accion: 'compactar'; via: 'nativo' | 'continuidad'; semilla: boolean; razon: string }

export interface EstadoAuto {
  proveedor: ProveedorAuto
  medicion: MedicionContexto | null
  /** ¿El motor sabe compactar por sí mismo cuando se le pide? (de la matriz: celda compact nativa). */
  compactarNativo: boolean
  turnoEnCurso: boolean
  /** Si tras compactar en nativo se siembra la semilla (por defecto: solo Codex, donde se midió la pérdida). */
  semillaTrasNativo?: boolean
  /** Fracción de uso tras la última compactación automática, si la hubo y no se rearmó. */
  ultima?: { veredicto: VeredictoCompactacion; uso: number | null } | null
  ahora?: number
}

export function decidirAutocompactacion(e: EstadoAuto, politicas: Record<ProveedorAuto, PoliticaAuto> = POLITICA_POR_DEFECTO): Decision {
  const p = politicas[e.proveedor]
  if (p.modo === 'apagado') return { accion: 'nada', razon: 'autocompactación apagada para este proveedor' }
  if (p.modo === 'confiar-en-nativo') return { accion: 'dejar-al-motor', razon: e.proveedor === 'codex' ? 'el motor autocompacta solo; Arbrain no dispara otra, pero siembra la semilla en el turno siguiente (híbrida)' : 'el motor autocompacta solo; Arbrain no dispara una segunda vez' }
  if (e.turnoEnCurso) return { accion: 'nada', razon: 'hay un turno en curso: nunca se compacta a mitad' }
  const m = e.medicion
  if (!m || !m.ventana) return { accion: 'nada', razon: 'sin medición con ventana: desconocido, no se dispara' }
  if (m.fuente === 'estimacion-motor') return { accion: 'nada', razon: 'la última medición es una estimación del motor, no un turno real' }
  if ((e.ahora ?? Date.now()) - m.en > p.vigenciaMs) return { accion: 'nada', razon: 'la medición es vieja; se espera al próximo turno' }
  const uso = m.usados / m.ventana
  if (e.ultima) {
    if (p.detenerTrasSinCaida && (e.ultima.veredicto === 'sin-caida' || e.ultima.veredicto === 'sin-evidencia')) return { accion: 'nada', razon: 'la última compactación no liberó contexto: no se insiste solo' }
    if (uso > p.rearme) return { accion: 'nada', razon: `histéresis: falta bajar de ${Math.round(p.rearme * 100)} % para volver a disparar` }
  }
  if (uso < p.umbral) return { accion: 'nada', razon: `uso ${Math.round(uso * 100)} % < umbral ${Math.round(p.umbral * 100)} %` }
  // La continuidad ya ES la semilla; la vía nativa la suma si el proveedor pierde detalle al compactar (medido en Codex).
  const semilla = e.compactarNativo && (e.semillaTrasNativo ?? e.proveedor === 'codex')
  return { accion: 'compactar', via: e.compactarNativo ? 'nativo' : 'continuidad', semilla, razon: `uso ${Math.round(uso * 100)} % ≥ umbral ${Math.round(p.umbral * 100)} %` }
}

// ─── Medición de la hipótesis del 80 % ──────────────────────────────────────

/** Un registro por turno con uso medido (solo números y ids opacos; nada de contenido). */
export interface RegistroContexto {
  t: number
  conversacion: string
  proveedor: ProveedorAuto
  modelo: string | null
  ventana: number
  usados: number
  /** El turno terminó en error de contexto («context length exceeded» o equivalente). */
  desborde?: boolean
  /** Hubo compactación justo antes de este turno: a qué uso se disparó y qué tan bien salió. */
  compactacion?: { usoAlDisparar: number; veredicto: VeredictoCompactacion; caidaPct: number | null; recall?: number | null; costoTokens?: number | null }
}

export interface Pesos { desborde: number; perdida: number; costo: number }
export interface ResultadoUmbral { umbral: number; disparos: number; desbordesEvitables: number; desbordesNoEvitados: number; perdidaEsperada: number | null; costoEsperado: number | null; puntaje: number | null }
export interface Analisis { muestras: number; compactacionesConRecall: number; suficiente: boolean; resultados: ResultadoUmbral[]; mejor: number | null; veredicto80: 'confirmado' | 'descartado' | 'sin-datos'; nota: string }

/** Agrupa por conversación (en orden) y, para cada umbral, cuenta cuántas veces habría disparado, cuántos desbordes
 *  reales habría evitado (los que ocurrieron por encima del umbral sin compactar antes) y la pérdida esperada (1 −
 *  recall medido de compactaciones disparadas cerca de ese uso). Sin recall medido, la pérdida es desconocida y el
 *  80 % queda «sin-datos»: no se confirma con simulaciones ni con la sensación de que funciona. */
export function analizarUmbral(registros: RegistroContexto[], umbrales = [0.6, 0.7, 0.8, 0.9], o: { pesos?: Pesos; minimoRecall?: number; tolerancia?: number } = {}): Analisis {
  const pesos = o.pesos ?? { desborde: 10, perdida: 5, costo: 0.5 }
  const conRecall = registros.filter(r => typeof r.compactacion?.recall === 'number')
  const minimo = o.minimoRecall ?? 30
  const porConv = new Map<string, RegistroContexto[]>()
  for (const r of [...registros].sort((a, b) => a.t - b.t)) (porConv.get(r.conversacion) ?? porConv.set(r.conversacion, []).get(r.conversacion)!).push(r)
  const resultados: ResultadoUmbral[] = umbrales.map(u => {
    let disparos = 0, evitables = 0, noEvitados = 0
    for (const turnos of porConv.values()) {
      let armado = true
      for (const r of turnos) {
        const uso = r.usados / r.ventana
        if (r.desborde) { if (turnos.some(x => x.t < r.t && x.usados / x.ventana >= u)) evitables++; else noEvitados++ }
        if (armado && uso >= u) { disparos++; armado = false }
        if (!armado && uso < u - 0.2) armado = true
      }
    }
    // Pérdida esperada: recall de las compactaciones disparadas en una banda de ±5 puntos alrededor del umbral.
    const banda = conRecall.filter(r => Math.abs(r.compactacion!.usoAlDisparar - u) <= 0.05)
    const perdida = banda.length ? 1 - banda.reduce((a, r) => a + (r.compactacion!.recall as number), 0) / banda.length : null
    const costos = banda.map(r => r.compactacion!.costoTokens).filter((x): x is number => typeof x === 'number')
    const costo = costos.length ? costos.reduce((a, b) => a + b, 0) / costos.length : null
    const puntaje = perdida === null ? null : pesos.desborde * noEvitados + pesos.perdida * perdida * disparos + pesos.costo * disparos * (costo ? costo / 10_000 : 1)
    return { umbral: u, disparos, desbordesEvitables: evitables, desbordesNoEvitados: noEvitados, perdidaEsperada: perdida, costoEsperado: costo, puntaje }
  })
  const suficiente = conRecall.length >= minimo
  const conPuntaje = resultados.filter(r => r.puntaje !== null)
  const mejor = conPuntaje.length ? conPuntaje.reduce((a, b) => (b.puntaje! < a.puntaje! ? b : a)).umbral : null
  const r80 = resultados.find(r => Math.abs(r.umbral - 0.8) < 1e-9)
  let veredicto80: Analisis['veredicto80'] = 'sin-datos'
  if (suficiente && r80?.puntaje != null && mejor !== null) {
    const mejorPuntaje = conPuntaje.find(r => r.umbral === mejor)!.puntaje!
    veredicto80 = r80.puntaje <= mejorPuntaje * (1 + (o.tolerancia ?? 0.1)) ? 'confirmado' : 'descartado'
  }
  return {
    muestras: registros.length, compactacionesConRecall: conRecall.length, suficiente, resultados, mejor, veredicto80,
    nota: suficiente ? `Con ${conRecall.length} compactaciones con recall medido.` : `Faltan datos: ${conRecall.length} de ${minimo} compactaciones con recall medido. El 80 % sigue siendo hipótesis.`,
  }
}

/** Error de contexto lleno en el texto de error del motor (Codex, Claude, ACP). */
export const DESBORDE = /context (length|window)|maximum context|too many tokens|prompt is too long|context_length_exceeded/i

/** Anota un registro (solo números e ids opacos). Apagado salvo `ARBRAIN_MEDIR_CONTEXTO=1`: medir no es activar nada,
 *  pero escribir en el store de producción sí lo es, y eso lo decide Daniel. Nunca rompe un turno. */
export function anotarMedicion(ruta: string, r: RegistroContexto, env: Record<string, string | undefined> = process.env): boolean {
  if (env.ARBRAIN_MEDIR_CONTEXTO !== '1') return false
  try { mkdirSync(dirname(ruta), { recursive: true }); appendFileSync(ruta, JSON.stringify(r) + '\n'); return true } catch { return false }
}
