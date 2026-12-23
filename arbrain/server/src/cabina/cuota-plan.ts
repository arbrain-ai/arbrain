/**
 * Cuota real del plan por cuenta (17 dic 2026). Criterio de Daniel: sin tope diario artificial de tokens en el
 * Studio (`CABINA_TOPE_TOKENS_DIA=Infinity`); la cautela llega del PLAN REAL de cada cuenta, al 90 % de una
 * ventana aplicable (5 h, semanal y la semanal del modelo que se lanza). Contrato completo:
 * docs/business-os/cabina-cuota-plan.md.
 *
 * Qué NO es: ni el porcentaje de contexto de una conversación (`ventanaDe`), ni los tokens acumulados del día
 * (`calcularTopes`), ni la carga de la máquina (`semaforo-carga.ts`). Son tres ejes distintos y aquí no se mezclan.
 *
 * Sensores (todos ya existían; leerlos no gasta cuota ni lanza procesos):
 *  1. `rate_limit_event` que el CLI de Claude escribe en la bitácora de cada subagente (stream-json; con la hora de
 *     la marca de la envoltura anterior al evento, nunca el mtime).
 *  2. `rate_limit_event` de las sesiones de chat (Agent SDK): `anotarRateLimit` deja la última lectura por cuenta.
 *  3. `/limits` (popover de la barra): al leerse, `anotarPlanLimits` guarda la foto (único sensor de Codex).
 * La admisión solo lee archivos locales: nunca abre una sesión ni consulta la red (cero llamadas lentas).
 *
 * Reglas de la evidencia:
 *  - Sin dato = desconocida. Nunca un cero inventado.
 *  - Dentro de una misma ventana (mismo `resetsAt`) el uso solo sube: una lectura vieja es COTA INFERIOR. Por eso
 *    «≥ 90 %» vale hasta su restablecimiento aunque sea vieja, y «< 90 %» solo vale si es fresca.
 *  - Pasado su `resetsAt`, la lectura ya no dice nada de la ventana nueva: desconocida.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DIR_ARBRAIN } from '../edicion.js'

export const UMBRAL_CAUTELA = 90
export const UMBRAL_AGOTADA = 100
/** Una lectura debajo del umbral deja de afirmar «hay holgura» pasado este tiempo (puede haber subido). */
export const FRESCURA_MS = () => (Number(process.env.CABINA_CUOTA_FRESCURA_MIN) > 0 ? Number(process.env.CABINA_CUOTA_FRESCURA_MIN) : 20) * 60_000

export type Motor = 'claude' | 'codex'
export type Fuente = 'bitacora' | 'chat' | 'limits'
export type EstadoCuota = 'normal' | 'cautela' | 'agotada' | 'desconocida'

/** Una ventana tal como la reportó el proveedor. `percent` 0..100; `resetsAt` en ms o null. */
export interface LecturaVentana { id: string; percent: number; resetsAt: number | null; rechazada?: boolean }
export interface Lectura { cuenta: string; motor: Motor; fuente: Fuente; observadoEn: number; ventanas: LecturaVentana[] }

export interface VentanaCuota {
  id: string; etiqueta: string; percent: number | null; resetsAt: string | null; observadoEn: string | null
  fuente: Fuente | null; fresca: boolean; estado: EstadoCuota; aplica: boolean
}
export interface CuotaCuenta {
  cuenta: string; motor: Motor; estado: EstadoCuota
  /** El mayor porcentaje entre las ventanas aplicables con dato válido; null si ninguna lo tiene. */
  percent: number | null
  /** La ventana que decide el estado (la peor), o null. */
  ventana: string | null
  resetsAt: string | null
  ventanas: VentanaCuota[]
  /** Ventanas aplicables sin dato válido (para decirlo, no para inventarlo). */
  sinDato: string[]
  motivo: string
}

// ── Normalización de cada sensor ──
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const rec = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
const pct = (v: number) => Math.max(0, Math.min(100, v))
const msDe = (v: unknown): number | null => { const n = num(v); return n === null ? null : n < 1e12 ? n * 1000 : n }
/** Ventanas de Claude que cuentan contra el plan. Las de overage (extra pagado) no son cuota del plan. */
const VENTANAS_CLAUDE = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'] as const

/** `rate_limit_info` del CLI o del Agent SDK → lectura. `utilization` viene en 0..1. null = el evento no traía nada. */
export function lecturaDeRateLimit(cuenta: string, info: unknown, observadoEn: number, fuente: Fuente): Lectura | null {
  const r = rec(info)
  if (!r) return null
  const ventanas = new Map<string, LecturaVentana>()
  const uni = rec(r.unifiedWindows)
  for (const id of VENTANAS_CLAUDE) {
    const w = rec(uni?.[id])
    const u = num(w?.utilization)
    if (!w || u === null) continue
    ventanas.set(id, { id, percent: pct(u * 100), resetsAt: msDe(w.resetsAt), ...(w.status === 'rejected' ? { rechazada: true } : {}) })
  }
  const tipo = typeof r.rateLimitType === 'string' ? r.rateLimitType : null
  if (tipo && (VENTANAS_CLAUDE as readonly string[]).includes(tipo)) {
    const u = num(r.utilization)
    const rechazada = r.status === 'rejected'
    const previa = ventanas.get(tipo)
    if (u !== null || rechazada) {
      const percent = Math.max(previa?.percent ?? 0, u !== null ? pct(u * 100) : 0, rechazada ? 100 : 0)
      ventanas.set(tipo, { id: tipo, percent, resetsAt: previa?.resetsAt ?? msDe(r.resetsAt), ...(rechazada || previa?.rechazada ? { rechazada: true } : {}) })
    }
  }
  if (!ventanas.size) return null
  return { cuenta, motor: 'claude', fuente, observadoEn, ventanas: [...ventanas.values()] }
}

/** Ids del popover de Claude (`plan-limits.ts`) → ids del CLI, para que las tres fuentes se junten por ventana. */
function idClaudeDeLimits(id: string, etiqueta: string): string {
  if (id === 'session') return 'five_hour'
  if (id === 'weekly_all') return 'seven_day'
  const e = etiqueta.toLowerCase()
  if (/opus/.test(e) || /opus/i.test(id)) return 'seven_day_opus'
  if (/sonnet/.test(e) || /sonnet/i.test(id)) return 'seven_day_sonnet'
  return id
}
type PlanLimitsLike = { account: string; engine: Motor; available: boolean; observedAt: string; reached?: string | null; windows: Array<{ id: string; label: string; percent: number | null; resetsAt: string | null }> }
/** Respuesta de `/limits` → lectura (las ventanas sin porcentaje no entran: quedan sin dato). */
export function lecturaDePlanLimits(l: PlanLimitsLike): Lectura | null {
  if (!l.available) return null
  const ventanas = l.windows.flatMap((w): LecturaVentana[] => {
    if (w.percent === null || !Number.isFinite(w.percent)) return []
    const id = l.engine === 'claude' ? idClaudeDeLimits(w.id, w.label) : w.id
    const r = w.resetsAt ? Date.parse(w.resetsAt) : NaN
    return [{ id, percent: pct(w.percent), resetsAt: Number.isFinite(r) ? r : null }]
  })
  const observado = Date.parse(l.observedAt)
  if (!ventanas.length || !Number.isFinite(observado)) return null
  return { cuenta: l.account, motor: l.engine, fuente: 'limits', observadoEn: observado, ventanas }
}

// ── Combinar lecturas de una cuenta ──
const ETIQUETAS: Record<string, string> = { five_hour: 'ventana de 5 h', seven_day: 'semanal', seven_day_opus: 'semanal de Opus', seven_day_sonnet: 'semanal de Sonnet' }
const etiquetaDe = (id: string) => ETIQUETAS[id] ?? (id.includes(':primary') ? 'ventana corta' : id.includes(':secondary') ? 'ventana semanal' : id)
/** ¿La ventana cuenta para un trabajo con este modelo? Las semanales por modelo solo para ese modelo. */
export function ventanaAplica(id: string, modelo?: string | null): boolean {
  const m = /^seven_day_(opus|sonnet)$/.exec(id)
  if (!m) return true
  return !!modelo && modelo.toLowerCase().includes(m[1])
}
/** Mismo `resetsAt` = misma ventana; se agrupa a 10 min porque el proveedor puede redondear distinto entre fuentes. */
const balde = (ms: number | null) => ms === null ? 'sin' : String(Math.round(ms / 600_000))
const ORDEN: Record<EstadoCuota, number> = { normal: 0, desconocida: 1, cautela: 2, agotada: 3 }

export function combinarCuota(cuenta: string, motor: Motor, lecturas: Lectura[], o: { ahora?: number; frescuraMs?: number; modelo?: string | null; esperadas?: string[] } = {}): CuotaCuenta {
  const ahora = o.ahora ?? Date.now(), frescura = o.frescuraMs ?? FRESCURA_MS()
  const porVentana = new Map<string, Array<LecturaVentana & { observadoEn: number; fuente: Fuente }>>()
  for (const l of lecturas) {
    if (l.cuenta !== cuenta || l.motor !== motor || !Number.isFinite(l.observadoEn)) continue
    for (const w of l.ventanas) {
      if (!Number.isFinite(w.percent)) continue
      // pasada su hora de restablecimiento la lectura no habla de la ventana de ahora
      if (w.resetsAt !== null && w.resetsAt <= ahora) continue
      const lista = porVentana.get(w.id) ?? []
      lista.push({ ...w, observadoEn: l.observadoEn, fuente: l.fuente })
      porVentana.set(w.id, lista)
    }
  }
  const ids = [...new Set([...(o.esperadas ?? []), ...porVentana.keys()])]
  const ventanas: VentanaCuota[] = ids.map(id => {
    const aplica = ventanaAplica(id, o.modelo)
    const todas = porVentana.get(id) ?? []
    // la ventana vigente es la de restablecimiento más tardío; sin resetsAt, solo lecturas frescas
    const conReset = todas.filter(w => w.resetsAt !== null)
    const ultimo = conReset.length ? balde(Math.max(...conReset.map(w => w.resetsAt!))) : null
    const vigentes = ultimo ? conReset.filter(w => balde(w.resetsAt) === ultimo) : todas.filter(w => ahora - w.observadoEn <= frescura)
    if (!vigentes.length) return { id, etiqueta: etiquetaDe(id), percent: null, resetsAt: null, observadoEn: null, fuente: null, fresca: false, estado: 'desconocida' as const, aplica }
    // el uso solo sube dentro de la ventana: la cota inferior más alta es la mayor lectura
    const mayor = vigentes.reduce((a, b) => b.percent > a.percent ? b : a)
    const reciente = vigentes.reduce((a, b) => b.observadoEn > a.observadoEn ? b : a)
    const rechazada = vigentes.some(w => w.rechazada)
    const fresca = ahora - reciente.observadoEn <= frescura
    const estado: EstadoCuota = rechazada || mayor.percent >= UMBRAL_AGOTADA ? 'agotada' : mayor.percent >= UMBRAL_CAUTELA ? 'cautela' : fresca ? 'normal' : 'desconocida'
    const reset = mayor.resetsAt ?? reciente.resetsAt
    return { id, etiqueta: etiquetaDe(id), percent: Math.round(mayor.percent * 10) / 10, resetsAt: reset !== null ? new Date(reset).toISOString() : null, observadoEn: new Date(reciente.observadoEn).toISOString(), fuente: reciente.fuente, fresca, estado, aplica }
  })
  const aplicables = ventanas.filter(v => v.aplica)
  const sinDato = aplicables.filter(v => v.percent === null).map(v => v.etiqueta)
  const conDato = aplicables.filter(v => v.estado !== 'desconocida')
  // la peor ventana con dato manda; si ninguna tiene dato válido, la cuenta es desconocida
  const peor = conDato.reduce<VentanaCuota | null>((a, b) => !a || ORDEN[b.estado] > ORDEN[a.estado] || (b.estado === a.estado && (b.percent ?? 0) > (a.percent ?? 0)) ? b : a, null)
  const percents = aplicables.map(v => v.percent).filter((p): p is number => p !== null && Number.isFinite(p))
  const estado: EstadoCuota = peor ? peor.estado : 'desconocida'
  const motivo = !peor
    ? (aplicables.some(v => v.percent !== null) ? 'la última lectura debajo del 90 % ya no es fresca' : 'sin lectura del plan para esta cuenta')
    : `${peor.etiqueta} al ${peor.percent} %${peor.resetsAt ? `, se restablece ${horaMx(peor.resetsAt)}` : ''}${sinDato.length ? ` (sin dato: ${sinDato.join(', ')})` : ''}`
  return { cuenta, motor, estado, percent: percents.length ? Math.max(...percents) : null, ventana: peor?.id ?? null, resetsAt: peor?.resetsAt ?? null, ventanas, sinDato, motivo }
}
export const horaMx = (iso: string) => new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

// ── Archivos de las fuentes 2 y 3 ──
export const dirCuota = () => join(DIR_ARBRAIN(), 'cuota-plan')
const seguro = (s: string) => s.replace(/[^a-z0-9_-]/gi, '_')
const rutaFoto = (cuenta: string, fuente: Fuente) => join(dirCuota(), `${seguro(cuenta)}.${fuente}.json`)
function guardarFoto(l: Lectura) {
  mkdirSync(dirCuota(), { recursive: true })
  const ruta = rutaFoto(l.cuenta, l.fuente), tmp = `${ruta}.${process.pid}.${randomUUID().slice(0, 6)}.tmp`
  writeFileSync(tmp, JSON.stringify(l))
  renameSync(tmp, ruta)
}
const ultimaFirma = new Map<string, { firma: string; en: number }>()
/** Fuente 2: la sesión de chat recibió un `rate_limit_event`. Nunca lanza ni bloquea el turno (es solo una foto). */
export function anotarRateLimit(cuenta: string, info: unknown, ahora = Date.now()): void {
  try {
    const l = lecturaDeRateLimit(cuenta, info, ahora, 'chat')
    if (!l) return
    // a lo más una escritura cada 30 s por cuenta salvo que cambie el porcentaje
    const firma = JSON.stringify(l.ventanas), previa = ultimaFirma.get(cuenta)
    if (previa && previa.firma === firma && ahora - previa.en < 30_000) return
    ultimaFirma.set(cuenta, { firma, en: ahora })
    guardarFoto(l)
  } catch { /* la foto nunca tumba una conversación */ }
}
/** Fuente 3: `/limits` respondió (popover de la barra). */
export function anotarPlanLimits(limits: PlanLimitsLike): void {
  try { const l = lecturaDePlanLimits(limits); if (l) guardarFoto(l) } catch { /* idem */ }
}
export function leerFotos(): Lectura[] {
  let nombres: string[]
  try { nombres = readdirSync(dirCuota()).filter(n => n.endsWith('.json')) } catch { return [] }
  return nombres.flatMap(n => {
    try {
      const l = JSON.parse(readFileSync(join(dirCuota(), n), 'utf8')) as Lectura
      return l && typeof l.cuenta === 'string' && Array.isArray(l.ventanas) && Number.isFinite(l.observadoEn) ? [l] : []
    } catch { return [] }
  })
}

// ── Fuente 1: bitácoras de los subagentes de Claude ──
// El CLI NO escribe un rate_limit_event por petición: sale al arrancar y cuando cambia de umbral (medido el 17 dic en
// 901399: uno solo, en la línea 10 de 166). Las líneas de Claude no traen hora; las de la envoltura sí (`{"arbrain":…,
// "en":ms}`). Observado = el `en` de la última marca ANTERIOR al evento: el evento pasó en ese momento o después, así
// que la edad nunca se subestima (el mtime del archivo sí la subestimaba). Sin marca previa = hora desconocida (0):
// vale como cota inferior (≥ 90 %) pero nunca como «fresca».
const PASO_BYTES = 256 * 1024
const TOPE_ATRAS = 8 * 1024 * 1024
const porArchivo = new Map<string, { mtimeMs: number; size: number; cuenta: string; lectura: Lectura | null }>()
/** El último `rate_limit_event` de una bitácora, leída de atrás hacia adelante (a lo más 8 MB). Una bitácora que no
 *  cambió desde la última vez no se vuelve a leer. */
export async function lecturaDeBitacora(ruta: string, cuenta: string): Promise<Lectura | null> {
  try {
    const st = await stat(ruta)
    const previa = porArchivo.get(ruta)
    if (previa && previa.mtimeMs === st.mtimeMs && previa.size === st.size && previa.cuenta === cuenta) return previa.lectura
    const lectura = await leerHaciaAtras(ruta, cuenta, st.size)
    porArchivo.set(ruta, { mtimeMs: st.mtimeMs, size: st.size, cuenta, lectura })
    return lectura
  } catch { return null }
}
const marcaEn = (linea: string): number | null => {
  if (!linea.startsWith('{"arbrain"')) return null
  try { const d = JSON.parse(linea); return num(d?.en) } catch { return null }
}
async function leerHaciaAtras(ruta: string, cuenta: string, size: number): Promise<Lectura | null> {
  const f = await open(ruta, 'r')
  try {
    let fin = size, resto = '', evento: { info: unknown } | null = null
    while (fin > 0 && size - fin < TOPE_ATRAS) {
      const desde = Math.max(0, fin - PASO_BYTES), buf = Buffer.alloc(fin - desde)
      await f.read(buf, 0, buf.length, desde)
      const texto = buf.toString('utf8') + resto
      const lineas = texto.split('\n')
      // la primera línea del trozo puede estar cortada: se completa con el siguiente trozo hacia atrás
      resto = desde > 0 ? lineas.shift()! : ''
      for (let i = lineas.length - 1; i >= 0; i--) {
        const s = lineas[i]
        if (!evento) {
          if (!s.includes('"rate_limit_event"')) continue
          try { const d = JSON.parse(s); if (d?.type === 'rate_limit_event') evento = { info: d.rate_limit_info } } catch { /* línea cortada */ }
          continue
        }
        const en = marcaEn(s)
        if (en !== null) return lecturaDeRateLimit(cuenta, evento.info, en, 'bitacora')
      }
      fin = desde
    }
    if (resto && evento) { const en = marcaEn(resto); if (en !== null) return lecturaDeRateLimit(cuenta, evento.info, en, 'bitacora') }
    return evento ? lecturaDeRateLimit(cuenta, evento.info, 0, 'bitacora') : null
  } finally { await f.close() }
}

export interface SubagenteCuota { id: number; harness: string; cuenta?: string; bitacora?: string; creado: string; cerrado?: string }
/**
 * Las lecturas de las bitácoras de Claude de la última semana. Dentro de una ventana el uso solo sube, así que el
 * evento más nuevo es la mejor cota: por cuenta se leen las bitácoras de escritura más reciente hasta juntar
 * `porCuenta` lecturas (o `maxArchivos` leídos). Los `stat` son baratos; leer es lo que se acota.
 */
export async function lecturasDeBitacoras(registro: SubagenteCuota[], o: { legado?: string; ahora?: number; ruta?: (id: number) => string; porCuenta?: number; maxArchivos?: number } = {}): Promise<Lectura[]> {
  const ahora = o.ahora ?? Date.now(), semana = 7 * 24 * 3600_000
  const ruta = o.ruta ?? ((id: number) => join(DIR_ARBRAIN(), 'subagentes', `${id}.jsonl`))
  const recientes = registro.filter(s => s.harness === 'claude' && (!s.cerrado || ahora - Date.parse(s.cerrado) <= semana))
  const conMtime = await Promise.all(recientes.map(async s => {
    const r = s.bitacora ? s.bitacora.replace(/^~(?=\/)/, homedir()) : ruta(s.id)
    try { return { ruta: r, cuenta: s.cuenta ?? o.legado ?? 'default', mtime: (await stat(r)).mtimeMs } } catch { return null }
  }))
  const porCuenta = new Map<string, { ruta: string; mtime: number }[]>()
  for (const x of conMtime) if (x && ahora - x.mtime <= semana) porCuenta.set(x.cuenta, [...(porCuenta.get(x.cuenta) ?? []), x])
  const salida: Lectura[] = []
  await Promise.all([...porCuenta.entries()].map(async ([cuenta, lista]) => {
    lista.sort((a, b) => b.mtime - a.mtime)
    let halladas = 0
    for (const x of lista.slice(0, o.maxArchivos ?? 12)) {
      const l = await lecturaDeBitacora(x.ruta, cuenta)
      if (l) { salida.push(l); if (++halladas >= (o.porCuenta ?? 4)) break }
    }
  }))
  return salida
}

// ── La foto completa, con caché corto (la vista Trabajos la pide cada pocos segundos) ──
const CUENTAS_CLAUDE = ['default', 'bro'] as const
let cache: { en: number; clave: string; valor: Promise<Record<string, CuotaCuenta>> } | null = null
/** Cuota de cada cuenta conocida: las dos de Claude siempre (aunque sea «desconocida») y las de Codex con foto. */
export function cuotaDeCuentas(registro: SubagenteCuota[], o: { legado?: string; ahora?: number; modelo?: string | null; sinCache?: boolean } = {}): Promise<Record<string, CuotaCuenta>> {
  const ahora = o.ahora ?? Date.now(), clave = `${o.modelo ?? ''}|${o.legado ?? ''}|${registro.length}`
  if (!o.sinCache && cache && cache.clave === clave && ahora - cache.en < 15_000) return cache.valor
  const valor = (async () => {
    const lecturas = [...leerFotos(), ...(await lecturasDeBitacoras(registro, { legado: o.legado, ahora }))]
    const r: Record<string, CuotaCuenta> = {}
    for (const c of CUENTAS_CLAUDE) r[c] = combinarCuota(c, 'claude', lecturas, { ahora, modelo: o.modelo, esperadas: ['five_hour', 'seven_day'] })
    for (const c of new Set(lecturas.filter(l => l.motor === 'codex').map(l => l.cuenta))) r[c] = combinarCuota(c, 'codex', lecturas, { ahora, modelo: o.modelo })
    return r
  })()
  if (!o.sinCache) cache = { en: ahora, clave, valor }
  return valor
}
export function olvidarCuota() { cache = null }
/** Sin foto de Codex: la cuenta queda «desconocida» con su motivo (nunca normal por omisión). */
export const cuotaDesconocida = (cuenta: string, motor: Motor): CuotaCuenta => ({ cuenta, motor, estado: 'desconocida', percent: null, ventana: null, resetsAt: null, ventanas: [], sinDato: [], motivo: 'sin lectura del plan para esta cuenta' })

// ── Admisión de trabajo nuevo ──
/** Cuántos trabajos de una cuenta en cautela pueden correr a la vez antes de pedir que se cierre lo que corre. */
export const PARALELO_CAUTELA = () => {
  const v = (process.env.CABINA_CUOTA_PARALELO_CAUTELA ?? '').trim()
  if (/^(infinity|infinito|ilimitado|sin[- ]tope)$/i.test(v)) return Infinity
  const n = Number(v)
  return v && Number.isFinite(n) && n >= 1 ? Math.floor(n) : 2
}
export interface JuicioCuota { lanzar: boolean; estado: EstadoCuota; aviso?: string; error?: string; nota?: string }
export const NOTA_CUOTA = (c: CuotaCuenta) => `\n\n[Cuota del plan] La cuenta en la que corres va en ${c.motivo}. Prioriza cerrar: haz lo esencial de la Definición de Terminado, sin agentes hijos ni exploración extra, y si no alcanzas deja un punto de reanudación claro (qué falta y cómo seguir).`

/**
 * El juicio de la Cabina antes de lanzar un trabajo NUEVO (retomar y lo que ya corre nunca pasan por aquí):
 *  - normal o desconocida → se lanza (sin dato no se inventa un freno).
 *  - cautela (≥ 90 %) → se lanza con aviso y nota de cierre; si esa cuenta ya tiene `PARALELO_CAUTELA` trabajos
 *    corriendo, se prioriza cerrarlos y no se abre otro, salvo `urgente`.
 *  - agotada (100 % o rechazada) → no se lanza en esa cuenta: fallaría al primer mensaje o gastaría extra.
 * Con política de cuenta fija nunca se cambia de cuenta solo: se dice cómo está la otra.
 */
export function juicioCuota(c: CuotaCuenta, o: { corriendoEnCuenta: number; urgente?: boolean; politicaFija?: boolean; otra?: CuotaCuenta | null; paralelo?: number }): JuicioCuota {
  const otra = o.otra && o.otra.cuenta !== c.cuenta ? o.otra : null
  const sobreOtra = otra ? ` La cuenta ${otra.cuenta} está ${otra.estado === 'desconocida' ? 'sin dato' : `en ${otra.motivo}`}${o.politicaFija ? '; la política de cuenta es fija (CABINA_CLAUDE_CUENTA), así que no la uso sola' : ''}.` : ''
  if (c.estado === 'agotada') {
    return { lanzar: false, estado: c.estado, error: `La cuenta ${c.cuenta} agotó su plan (${c.motivo}). No lanzo trabajo nuevo ahí: fallaría al primer mensaje o cobraría uso extra. Lo que ya corre sigue.${sobreOtra}` }
  }
  if (c.estado === 'cautela') {
    const max = o.paralelo ?? PARALELO_CAUTELA()
    if (!o.urgente && o.corriendoEnCuenta >= max) {
      return { lanzar: false, estado: c.estado, error: `Cuota de la cuenta ${c.cuenta} en ${c.motivo}: priorizo cerrar lo que corre (${o.corriendoEnCuenta} trabajando en esa cuenta, máximo ${max} en cautela). Lánzalo cuando alguno termine, o con urgente: true si no puede esperar.${sobreOtra}` }
    }
    return { lanzar: true, estado: c.estado, aviso: `cuota de la cuenta ${c.cuenta} en ${c.motivo}: lanzado con cautela y nota de cierre`, nota: NOTA_CUOTA(c) }
  }
  return { lanzar: true, estado: c.estado }
}
/** Lo que queda en el registro del subagente: el estado del plan al nacer (para el Taller y la auditoría). */
export const resumenCuota = (c: CuotaCuenta) => ({ estado: c.estado, percent: c.percent, ventana: c.ventana, resetsAt: c.resetsAt })
