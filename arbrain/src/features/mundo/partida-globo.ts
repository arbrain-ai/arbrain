/**
 * Las partidas de los motores v2 y v3 en el reproductor del globo (3 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo,
 * motor-3; pendiente de la etapa 2: «la unión de los dos índices la hace el orquestador»).
 *
 * El motor escribe sus partidas en `DIR_MUNDO/partidas/v2/` y `DIR_MUNDO/partidas/v3/`, cada carpeta con su `indice.json`, en
 * el formato `arbrain-mundo-partida/1` (arbrain/server/src/mundo/globo.ts): pasos sueltos (declaracion, mensaje, accion,
 * ejecucion, evento, cronologia, estado, resolucion). El reproductor lee `Partida` (partida.ts): pasos agrupados
 * (declaracion con sus mensajes, acciones por actor, evento del dado, hecho, cierre). Aquí, puro y probado
 * (tests/mundo/partida-globo.test.ts):
 *   · unirIndices: el índice de la fase 1 + los de los motores, en un solo índice (la fase 1 primero, luego las corridas de
 *     la más vieja a la más nueva: la última de la lista es la más reciente);
 *   · desdeGlobo: una partida del motor → `Partida`, sin inventar nada (lo que el motor no trae queda vacío).
 */
import type { ActorPartida, EntradaIndice, IndicePartidas, LugarPartida, Partida, Paso, PasoCierre, ResolucionTurno, TurnoPartida } from './partida'

export const FORMATO_GLOBO = 'arbrain-mundo-partida/1'
/** Los índices de los motores, por la misma ruta de datos del mundo (/api/mundo/<ruta dentro de DIR_MUNDO>). */
export const BASES_MOTOR = ['/api/mundo/partidas/v2', '/api/mundo/partidas/v3'] as const

// ── El índice unido ──────────────────────────────────────────────────────────────────────────────────────────────────

interface EntradaMotor { id?: unknown; origen?: unknown; titulo?: unknown; turnos?: unknown; desde?: unknown; hasta?: unknown; archivo?: unknown; proposito?: unknown; corrida?: unknown }
const txt = (v: unknown) => (typeof v === 'string' ? v : '')

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** «20261203-1538-v3-768d» → «3 dic 15:38»; null si la corrida no empieza con fecha y hora. */
export function fechaCorrida(corrida: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(corrida)
  if (!m) return null
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1] ?? m[2]} ${m[4]}:${m[5]}`
}
/** El título que distingue dos corridas del mismo motor (sus partidas se llaman igual): la corrida y si fue de prueba. */
export function tituloMotor(titulo: string, corrida: string, proposito: string): string {
  const f = fechaCorrida(corrida)
  return `${titulo}${f ? ` · corrida ${f}` : ''}${proposito === 'prueba' ? ' (prueba)' : ''}`
}

/**
 * Un solo índice: la fase 1 tal cual y después las partidas de los motores (v2 y v3 juntas) ordenadas por corrida y número,
 * de la más vieja a la más nueva. Cada una con su número (los de la fase 1 se conservan; los demás siguen después) y su
 * archivo absoluto con la versión del índice (el servidor guarda los .json una semana: sin ella se vería una partida vieja).
 */
export function unirIndices(fase1: IndicePartidas | null, motores: readonly { base: string; crudo: unknown }[]): IndicePartidas | null {
  const base = fase1?.partidas ?? []
  const vistos = new Set(base.map(p => p.id))
  const extra: (EntradaIndice & { corrida: string })[] = []
  for (const { base: url, crudo } of motores) {
    if (!crudo || typeof crudo !== 'object' || !Array.isArray((crudo as { partidas?: unknown }).partidas)) continue
    const version = encodeURIComponent(txt((crudo as { generado?: unknown }).generado).replace(/[^0-9]/g, '').slice(0, 14) || '0')
    for (const e of (crudo as { partidas: EntradaMotor[] }).partidas) {
      const id = txt(e?.id), archivo = txt(e?.archivo)
      if (!id || !archivo || vistos.has(id) || /[\\/]|\.\./.test(archivo)) continue
      vistos.add(id)
      const corrida = txt(e.corrida), proposito = txt(e.proposito)
      extra.push({
        id, origen: txt(e.origen) || 'motor', numero: 0, titulo: tituloMotor(txt(e.titulo) || id, corrida, proposito), turnos: Number(e.turnos) || 0,
        desde: txt(e.desde), hasta: txt(e.hasta), pasos: 0, archivo: `${url}/${encodeURIComponent(archivo)}?v=${version}`, huella: version,
        corrida, ...(proposito ? { proposito } : {}),
      })
    }
  }
  if (!fase1 && !extra.length) return null
  extra.sort((a, b) => a.corrida.localeCompare(b.corrida) || a.id.localeCompare(b.id))
  let n = base.reduce((m, p) => Math.max(m, Number(p.numero) || 0), 0)
  return { version: fase1?.version ?? 1, partidas: [...base, ...extra.map(e => ({ ...e, numero: ++n }))] }
}

// ── Una partida del motor → Partida ──────────────────────────────────────────────────────────────────────────────────

interface LugarGlobo { nombre?: unknown; lon?: unknown; lat?: unknown; origen?: unknown }
interface PasoGlobo { n?: number; tipo?: string; decide?: string; quien?: string; a?: string; texto?: string; fecha?: string | null; id?: string; jugador?: string; cuando?: string; condicion?: string; p?: number | null; dado?: string | null; valor?: number | null; ocurre?: boolean; resultado?: string; consecuencia?: string; lugar?: LugarGlobo | null; pregunta?: string; estado?: string }
interface TurnoGlobo { id?: string; desde?: string; hasta?: string; pasos?: PasoGlobo[]; estado_del_tablero?: string; dados?: { valores?: number[] } | null }
export interface PartidaGlobo {
  formato: typeof FORMATO_GLOBO; id: string; origen?: string; proposito?: string; nota?: string; titulo?: string; corrida?: string; partida?: number
  condicion?: unknown; desde?: string; hasta?: string
  actores?: { id: string; nombre?: string; clase?: string | null; sede?: LugarGlobo | null; jugador?: boolean }[]
  turnos?: TurnoGlobo[]
  preguntas?: { id: string; texto?: string; fechaResolucion?: string; mercado?: number }[]
  resoluciones?: Record<string, { estado?: string; turno?: string; fecha?: string | null; explicacion?: string }>
}

/**
 * Los países que se encienden y el nombre corto de cada jugador del motor (los mismos once de la fase 1, con los mismos ids;
 * son los de `actores[].paises` de las partidas de la fase 1). Un actor que no esté aquí no enciende países.
 */
const PAISES_ACTOR: Record<string, string[]> = {
  eeuu: ['USA'], china: ['CHN'], rusia: ['RUS'], ucrania: ['UKR'], iran: ['IRN'], israel: ['ISR'], taiwan: ['TWN'], venezuela: ['VEN'], cuba: ['CUB'],
  golfo: ['SAU', 'QAT', 'OMN', 'ARE'],
  'europa-otan': ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'CZE', 'DNK', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'HUN', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'ESP', 'SWE', 'GBR', 'NOR', 'ISL', 'ALB', 'MNE', 'MKD'],
}
const CORTO_ACTOR: Record<string, string> = { eeuu: 'EE.UU.', golfo: 'Golfo', 'europa-otan': 'Europa/OTAN' }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** Un lugar del motor en la forma del reproductor. La coordenada del modelo va como anotación y dice que no está verificada. */
function lugarDe(l: LugarGlobo | null | undefined, via: LugarPartida['via']): LugarPartida | null {
  const lon = num(l?.lon), lat = num(l?.lat)
  if (!l || lon == null || lat == null) return null
  const de = txt(l.origen)
  const sede = via === 'actor' || /^sede/.test(de)
  return {
    nombre: txt(l.nombre) || 'Sin nombre', lon, lat, origen: sede ? 'sede' : 'anotacion', via, capa: '', pais: null, fuente: de || 'motor',
    ...(sede ? {} : { nota: de || 'coordenada del motor' }), ...(/sin verificar/.test(de) ? { dudoso: de } : {}),
  }
}

const estadoRes = (e: unknown): ResolucionTurno['estado'] => (e === 'SI' ? 'si' : e === 'NO' ? 'no' : 'abierta')
const entre = (f: string | null | undefined, desde: string, hasta: string) => !!f && f >= desde && f <= hasta

/** El cierre del turno: el tablero del árbitro y cada pregunta como quedó en este turno. */
function cierreDe(g: PartidaGlobo, t: TurnoGlobo, pasos: PasoGlobo[], id: string, n: number): PasoCierre {
  const desde = txt(t.desde), hasta = txt(t.hasta)
  const estado = pasos.find(p => p.tipo === 'estado')
  const res = new Map(pasos.filter(p => p.tipo === 'resolucion' && p.pregunta).map(p => [p.pregunta!, p]))
  const resoluciones: ResolucionTurno[] = (g.preguntas ?? []).map(q => {
    const r = res.get(q.id), final = g.resoluciones?.[q.id]
    const e = estadoRes(r?.estado)
    const vence = q.fechaResolucion ?? null
    return {
      id: q.id, estado: e, si: e === 'si', fecha: r?.fecha ?? null, vence, venceEsteTurno: entre(vence, desde, hasta),
      nuevaEsteTurno: e === 'si' && final?.turno === t.id, explicacion: txt(r?.texto),
    }
  })
  return { id, n, tipo: 'cierre', decide: 'arbitro', actor: null, actores: [], fecha: hasta || desde, tablero: txt(estado?.texto) || txt(t.estado_del_tablero), resoluciones }
}

/** Los pasos sueltos del motor, agrupados como los lee el reproductor y en el orden en que el motor los jugó. */
function pasosDe(g: PartidaGlobo, t: TurnoGlobo, actores: Set<string>): Paso[] {
  const crudos = (t.pasos ?? []).filter(p => p && typeof p === 'object')
  const desde = txt(t.desde)
  const fecha = (p: PasoGlobo) => txt(p.fecha) || desde
  const fuera: Paso[] = []
  let k = 0
  const nuevoId = () => `${t.id}-${++k}`
  const quien = (p: PasoGlobo) => (p.quien && actores.has(p.quien) ? p.quien : null)
  // Declaraciones con los mensajes privados de su actor; un actor que solo mandó mensajes también habla (sin declaración).
  const declaradas = new Map<string, Extract<Paso, { tipo: 'declaracion' }>>()
  const acciones = new Map<string, Extract<Paso, { tipo: 'acciones' }>>()
  for (const p of crudos) {
    const a = quien(p)
    if ((p.tipo === 'declaracion' || p.tipo === 'mensaje') && a) {
      let d = declaradas.get(a)
      if (!d) {
        d = { id: nuevoId(), n: k, tipo: 'declaracion', decide: 'jugador', actor: a, actores: [a], fecha: fecha(p), declaracion: '', mensajes: [], lectura: '' }
        declaradas.set(a, d); fuera.push(d)
      }
      if (p.tipo === 'declaracion') d.declaracion = [d.declaracion, txt(p.texto)].filter(Boolean).join(' ')
      else {
        const para = txt(p.a)
        d.mensajes.push({ para, texto: txt(p.texto) })
        if (para && actores.has(para) && !d.actores.includes(para)) d.actores.push(para)
      }
      continue
    }
    if (p.tipo === 'accion' && a) {
      let x = acciones.get(a)
      if (!x) { x = { id: nuevoId(), n: k, tipo: 'acciones', decide: 'jugador', actor: a, actores: [a], fecha: fecha(p), decisiones: [], respuestas: [], nota: '' }; acciones.set(a, x); fuera.push(x) }
      x.decisiones.push({ accion: txt(p.texto), cuando: txt(p.cuando), condicion: txt(p.condicion) })
      continue
    }
    if (p.tipo === 'ejecucion' || p.tipo === 'evento') {
      const pp = num(p.p), valor = num(p.valor)
      const lugar = lugarDe(p.lugar, 'modelo')
      if (pp != null && valor != null && p.dado) {
        const umbral = Math.round(pp * 100), ocurre = p.ocurre === true
        fuera.push({
          id: nuevoId(), n: k, tipo: 'evento', decide: 'dado', actor: a, actores: a ? [a] : [], fecha: fecha(p),
          texto: txt(p.texto), p: pp, dado: p.dado, valor, ocurre, umbral, coherente: ocurre === (valor <= umbral), preguntas: [], lugar,
          // La ejecución de lo que un jugador decidió: si el dado dijo que no, le pasó por encima.
          ...(p.tipo === 'ejecucion' && a ? { jugador: { actor: a, cita: txt(p.texto), sentido: 'a_favor' as const, decision: txt(p.texto), encima: !ocurre } } : {}),
        })
      } else {
        // Sin dado (una abstención o lo que el jugador hace sin riesgo): lo que pasó, con lo que decidió el motor.
        const r = txt(p.resultado)
        fuera.push({ id: nuevoId(), n: k, tipo: 'hecho', decide: 'arbitro', actor: a, actores: a ? [a] : [], fecha: fecha(p), texto: `${txt(p.texto)}${r && r !== 'ejecuta' ? ` (${r})` : ''}`, lugar })
      }
      continue
    }
    if (p.tipo === 'cronologia') {
      const j = p.jugador && actores.has(p.jugador) ? p.jugador : a
      fuera.push({ id: nuevoId(), n: k, tipo: 'hecho', decide: 'arbitro', actor: j, actores: j ? [j] : [], fecha: fecha(p), texto: txt(p.texto), lugar: lugarDe(p.lugar, 'modelo') })
    }
    // estado y resolucion van al cierre.
  }
  fuera.push(cierreDe(g, t, crudos, nuevoId(), k))
  return fuera
}

/** Una partida del motor (formato `arbrain-mundo-partida/1`) → `Partida`, o null si no tiene la forma. `numero`: el del índice. */
export function desdeGlobo(crudo: unknown, numero = 0): Partida | null {
  if (!crudo || typeof crudo !== 'object') return null
  const g = crudo as PartidaGlobo
  if (g.formato !== FORMATO_GLOBO || typeof g.id !== 'string' || !Array.isArray(g.turnos) || !Array.isArray(g.actores)) return null
  const actores: ActorPartida[] = g.actores.filter(a => a && typeof a.id === 'string').map(a => {
    const nombre = txt(a.nombre) || a.id
    return { id: a.id, nombre, corto: CORTO_ACTOR[a.id] ?? nombre.split(/\s+[—–-]\s+/)[0], clase: txt(a.clase) || 'secundario', decisor: '', teatros: [], sede: lugarDe(a.sede, 'actor'), paises: PAISES_ACTOR[a.id] ?? [] }
  })
  const ids = new Set(actores.map(a => a.id))
  const turnos: TurnoPartida[] = g.turnos.map((t, i) => ({
    id: txt(t?.id) || `t${i + 1}`, n: i + 1, desde: txt(t?.desde), hasta: txt(t?.hasta),
    dados: Array.isArray(t?.dados?.valores) ? t.dados.valores.filter(v => typeof v === 'number') : [], pasos: pasosDe(g, t ?? {}, ids),
  }))
  const corrida = txt(g.corrida), proposito = txt(g.proposito)
  return {
    version: 1, id: g.id, origen: txt(g.origen) || 'motor', numero: numero || Number(g.partida) || 0,
    titulo: tituloMotor(txt(g.titulo) || g.id, corrida, proposito), desde: txt(g.desde), hasta: txt(g.hasta),
    fuente: { formato: g.formato, corrida, proposito, nota: txt(g.nota), condicion: g.condicion ?? null },
    actores,
    preguntas: (g.preguntas ?? []).map(q => ({ id: q.id, pregunta: txt(q.texto), corta: null, fecha_resolucion: q.fechaResolucion ?? null, actores: [], teatro: null })),
    resultado: Object.entries(g.resoluciones ?? {}).map(([id, r]) => ({ id, si: r?.estado === 'SI', fecha: r?.fecha ?? null, turno: r?.turno ?? null, explicacion: txt(r?.explicacion) })),
    turnos,
  }
}
