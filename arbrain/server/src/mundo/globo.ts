/**
 * Las partidas del motor v2 en el formato normalizado del globo (CONTRATO de la etapa 2, §2), escritas directo desde el
 * motor en `DIR_MUNDO/partidas/v2/` con su propio `indice.json` (el convertidor de la fase 1 vive en
 * `arbrain/scripts/mundo/partidas*.mjs` y es de otro nodo; la unión de los dos índices la hace el orquestador).
 *
 * Cada paso dice quién lo decidió (`decide`): `jugador` (lo que dijo o decidió un país), `dado` (la ejecución de una
 * decisión o un evento del mundo que salió por un d100 contra la p del árbitro) o `arbitro` (la crónica, el tablero y
 * las resoluciones). Todo lugar trae `lon`, `lat` y `origen` (de dónde salió la coordenada).
 *
 * Solo lee lo que dejó el motor; nunca escribe en el laboratorio. Es reproducible: mismas partidas, mismos archivos.
 *
 * Motor v3 (3 dic 2026): el MISMO formato, en `DIR_MUNDO/partidas/v3/` con su `indice.json` (`origen: "motor-v3"`,
 * `pregunta: "mundo"`). Agrega, sin quitar nada: en cada acción su `costo_interno`, en cada ejecución y evento el
 * `efecto` aplicado y su `claseSuma`, y en cada turno los `pagos` por actor y el `estado_interno` público; la partida
 * lleva su marcador final en `pagos`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cargarConfigV2, cargarConfigV3, cargarFichas, cargarPreguntas, type ConfigV2, type Fichas } from './datos.js'
import type { CorridaV2, Desenlace, Lugar } from './motor2.js'
import { DIR_MUNDO_V3, type CorridaV3 } from './motor3.js'
import type { Registro } from './partida.js'
import type { Pregunta } from './tipos.js'

export const FORMATO = 'arbrain-mundo-partida/1'
export type Decide = 'jugador' | 'dado' | 'arbitro'
export interface LugarGlobo { nombre: string; lon: number; lat: number; origen: string }
export interface PasoGlobo {
  n: number
  tipo: 'declaracion' | 'mensaje' | 'accion' | 'ejecucion' | 'evento' | 'cronologia' | 'estado' | 'resolucion'
  decide: Decide
  /** Id del jugador, o el nombre de quien no juega, o «mundo». */
  quien: string
  a?: string
  texto: string
  fecha?: string | null
  id?: string
  [k: string]: unknown
}
export interface PartidaGlobo {
  formato: typeof FORMATO
  id: string
  origen: 'motor-v2' | 'motor-v3'
  proposito: CorridaV2['proposito']
  nota: string
  titulo: string
  corrida: string
  partida: number
  condicion: { clave: string; motor: string; prompts: string; fichas: string; modelos: string }
  desde: string
  hasta: string
  actores: { id: string; nombre: string; clase: string | null; sede: LugarGlobo | null; jugador: boolean }[]
  turnos: { id: string; desde: string; hasta: string; texto: string; pasos: PasoGlobo[]; estado_del_tablero: string; dados: { semilla: string; valores: number[] } | null; pagos?: Record<string, unknown>; estado_interno?: Record<string, unknown> }[]
  preguntas: { id: string; texto: string; fechaResolucion: string; mercado: number }[]
  resoluciones: Record<string, unknown>
  /** v3: marcador final por actor (suma tal cual de los efectos; no suma cero). */
  pagos?: Record<string, unknown>
}

/** Lo que el globo lee de una corrida: v2 o v3 tienen la misma forma en lo que importa aquí. */
type CorridaGlobo = Pick<CorridaV2, 'id' | 'pregunta' | 'preguntas' | 'jugadores' | 'turnos' | 'proposito' | 'nota' | 'clave' | 'condicion'> & { motor: 'v2' | 'v3'; partidas: { g: number; estado: string; turnosJugados: string[]; resoluciones: Record<string, unknown>; pagos?: Record<string, unknown> }[] }

const leer = <T>(f: string): T | null => existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as T : null
const arr = (x: unknown): Record<string, unknown>[] => Array.isArray(x) ? x as Record<string, unknown>[] : []
const s = (x: unknown) => typeof x === 'string' ? x : ''

export const idGlobo = (c: Pick<CorridaV2, 'pregunta' | 'id'> & { motor?: string }, g: number) => `${c.motor === 'v3' ? 'v3' : 'v2'}-${c.pregunta}-${c.id}-p${String(g).padStart(2, '0')}`

const sede = (config: Pick<ConfigV2, 'sedes'>, j: string, motor = 'v2'): LugarGlobo | null => config.sedes[j] ? { nombre: config.sedes[j].lugar, lon: config.sedes[j].lon, lat: config.sedes[j].lat, origen: `sede del actor (motores/${motor}.json → sedes)` } : null
const lugarDe = (l: Lugar | null): LugarGlobo | null => l ? { nombre: l.nombre, lon: l.lon, lat: l.lat, origen: l.origen } : null

/** Una partida completa del motor v2 o v3 → el formato del globo. */
export function partidaGlobo(dirCorrida: string, c0: CorridaV2 | CorridaV3, g: number, fichas: Fichas, config: Pick<ConfigV2, 'sedes'>, preguntas: Pregunta[]): PartidaGlobo {
  const c = c0 as unknown as CorridaGlobo
  const motor = c.motor === 'v3' ? 'v3' : 'v2'
  const dirP = join(dirCorrida, `partida-${String(g).padStart(2, '0')}`)
  const resumen = c.partidas.find(x => x.g === g)
  if (!resumen || resumen.estado !== 'completa') throw new Error(`${c.id} p${g}: la partida no está completa`)
  const turnos: PartidaGlobo['turnos'] = []
  for (const t of c.turnos.filter(x => resumen.turnosJugados.includes(x.id))) {
    const dirT = join(dirP, t.id)
    const pasos: PasoGlobo[] = []
    const add = (p: { tipo: PasoGlobo['tipo']; decide: Decide; quien: string; texto: string; [k: string]: unknown }) => pasos.push({ n: pasos.length + 1, ...p } as PasoGlobo)
    const dip = Object.fromEntries(c.jugadores.map(j => [j, leer<Registro>(join(dirT, 'diplomacia', `${j}.json`))?.respuesta ?? {}]))
    const acc = Object.fromEntries(c.jugadores.map(j => [j, leer<Registro>(join(dirT, 'acciones', `${j}.json`))?.respuesta ?? {}]))
    const des = leer<{ desenlaces: (Desenlace & { efecto?: unknown; claseSuma?: string; costoInterno?: unknown })[] }>(join(dirT, 'desenlaces.json'))?.desenlaces ?? []
    const pagosT = leer<{ porActor: Record<string, unknown> }>(join(dirT, 'pagos.json'))?.porActor
    const b = leer<Registro>(join(dirT, 'arbitro-b.json'))?.respuesta ?? {}
    const dados = leer<{ semilla: string; valores: number[] }>(join(dirT, 'dados.json'))
    const crono = arr(b.cronologia)
    // 1 · lo que dijeron (jugadores)
    for (const j of c.jugadores) if (s(dip[j].declaracion_publica)) add({ tipo: 'declaracion', decide: 'jugador', quien: j, a: 'todos', texto: s(dip[j].declaracion_publica), fecha: t.desde })
    for (const j of c.jugadores) for (const m of arr(dip[j].mensajes_privados)) add({ tipo: 'mensaje', decide: 'jugador', quien: j, a: s(m.para), texto: s(m.texto), fecha: t.desde, privado: true })
    // 2 · lo que decidieron (jugadores), con su id
    for (const j of c.jugadores) arr(acc[j].decisiones).forEach((d, i) => add({ tipo: 'accion', decide: 'jugador', quien: j, id: `${j}.d${i + 1}`, texto: s(d.accion), clase: d.tipo === 'abstencion' ? 'abstencion' : 'accion', cuando: s(d.cuando), condicion: s(d.condicion), fecha: null,
      ...(motor === 'v3' ? { costo_interno: d.costo_interno ?? null, para_el_estado: s(d.para_el_estado), para_el_gobierno: s(d.para_el_gobierno) } : {}) }))
    // 3 · cómo salió (dado) y lo que pasó en el mundo (dado); fecha y lugar del hecho de la crónica que lo cita, si no trae
    for (const d of des) {
      const cita = crono.find(h => Array.isArray(h.por) && (h.por as string[]).includes(d.id))
      const lugar = lugarDe(d.lugar) ?? (cita && typeof cita.lon === 'number' && typeof cita.lat === 'number' ? { nombre: s(cita.lugar) || '(sin nombre)', lon: cita.lon, lat: cita.lat, origen: 'árbitro, en la crónica (coordenada del modelo, sin verificar)' } : null)
      add({
        tipo: d.clase === 'decision' ? 'ejecucion' : 'evento', decide: d.decide, quien: d.quien, id: d.id, texto: d.texto, clase: d.tipo,
        p: d.p, dado: d.dado, valor: d.valor, ocurre: d.resultado === 'ejecuta' || d.resultado === 'ocurre', resultado: d.resultado, consecuencia: d.consecuencia,
        dependeDe: d.dependeDe, fecha: cita ? s(cita.fecha) || null : null, lugar,
        ...(motor === 'v3' ? { efecto: d.efecto ?? {}, claseSuma: d.claseSuma ?? null } : {}),
      })
    }
    // 4 · la crónica, el tablero y las resoluciones (árbitro)
    for (const h of crono) {
      const citado = des.find(d => (h.por as string[] | undefined)?.includes(d.id) && d.lugar)
      const lugar: LugarGlobo | null = typeof h.lon === 'number' && typeof h.lat === 'number'
        ? { nombre: s(h.lugar) || '(sin nombre)', lon: h.lon, lat: h.lat, origen: 'árbitro, en la crónica (coordenada del modelo, sin verificar)' }
        : citado ? lugarDe(citado.lugar) : c.jugadores.includes(s(h.quien)) ? sede(config, s(h.quien), motor) : null
      add({ tipo: 'cronologia', decide: 'arbitro', quien: s(h.quien_declarado) || s(h.quien_texto) || s(h.quien) || 'mundo', jugador: c.jugadores.includes(s(h.quien)) ? s(h.quien) : null, texto: s(h.hecho), fecha: s(h.fecha) || null, por: h.por ?? [], lugar })
    }
    add({ tipo: 'estado', decide: 'arbitro', quien: 'arbitro', texto: s(b.estado_del_tablero), fecha: t.hasta })
    for (const [q, r] of Object.entries((b.resoluciones ?? {}) as Record<string, Record<string, unknown>>)) add({ tipo: 'resolucion', decide: 'arbitro', quien: 'arbitro', pregunta: q, estado: r.estado, texto: s(r.explicacion), fecha: s(r.fecha) || null, por: r.por ?? [], porDefecto: r.por_defecto === true })
    turnos.push({ id: t.id, desde: t.desde, hasta: t.hasta, texto: t.texto, pasos, estado_del_tablero: s(b.estado_del_tablero), dados: dados ? { semilla: dados.semilla, valores: dados.valores } : null,
      ...(motor === 'v3' ? { pagos: pagosT ?? {}, estado_interno: (b.estado_interno ?? {}) as Record<string, unknown> } : {}) })
  }
  const qs = preguntas.filter(q => c.preguntas.includes(q.id))
  const nombre = (q: Pregunta) => q.preguntaEs.replace(/^¿|\?$/g, '')
  return {
    formato: FORMATO, id: idGlobo(c, g), origen: `motor-${motor}`, proposito: c.proposito,
    nota: c.proposito === 'prueba' ? `CORRIDA DE PRUEBA del motor ${motor}: no es un set de predicciones; no está sellada ni publicada. ${c.nota}`.trim() : c.nota,
    titulo: motor === 'v3' ? `Motor v3 · mundo completo (${qs.length} preguntas, ${c.jugadores.length} actores) · partida ${g}` : `Motor v2 · ${c.pregunta} ${nombre(qs.find(q => q.id === c.pregunta) ?? qs[0])} · partida ${g}`, corrida: c.id, partida: g,
    condicion: { clave: c.clave, motor: c.condicion.motor, prompts: c.condicion.prompts, fichas: c.condicion.fichas, modelos: c.condicion.modelosTexto },
    desde: turnos[0]?.desde ?? c.turnos[0].desde, hasta: turnos.at(-1)?.hasta ?? c.turnos.at(-1)!.hasta,
    actores: c.jugadores.map(j => ({ id: j, nombre: fichas.fichas[j]?.actor ?? j, clase: fichas.fichas[j]?.rango ?? null, sede: sede(config, j, motor), jugador: true })),
    turnos, preguntas: qs.map(q => ({ id: q.id, texto: q.preguntaEs, fechaResolucion: q.fechaResolucion, mercado: q.mercado.precio })),
    resoluciones: resumen.resoluciones,
    ...(motor === 'v3' ? { pagos: resumen.pagos ?? {} } : {}),
  }
}

export interface Indice { formato: 'arbrain-mundo-partidas/1'; origen: 'motor-v2' | 'motor-v3'; generado: string; nota: string; partidas: { id: string; origen: 'motor-v2' | 'motor-v3'; titulo: string; turnos: number; desde: string; hasta: string; archivo: string; proposito: string; pregunta: string; corrida: string }[] }

/** Todas las corridas v2 bajo `dirPartidas` → `dirPartidas/v2/<id>.json` + `indice.json`. Devuelve el índice. */
export function emitirGlobo(dirPartidas: string, o: { config?: ConfigV2; fichas?: (v: string) => Fichas; preguntas?: (v: string) => Pregunta[]; ahora?: Date } = {}): { indice: Indice; archivos: string[] } {
  const config = o.config ?? cargarConfigV2()
  const fichasDe = o.fichas ?? (v => cargarFichas(v))
  const preguntasDe = o.preguntas ?? (v => cargarPreguntas(v).preguntas)
  const salida = join(dirPartidas, 'v2')
  mkdirSync(salida, { recursive: true })
  const indice: Indice = { formato: 'arbrain-mundo-partidas/1', origen: 'motor-v2', generado: (o.ahora ?? new Date()).toISOString(), nota: 'Partidas del motor v2 de Arbrain. Las marcadas «prueba» son corridas de prueba: no son predicciones selladas ni publicadas.', partidas: [] }
  const archivos: string[] = []
  const dirs = existsSync(dirPartidas) ? readdirSync(dirPartidas).filter(x => /^P\d+$/.test(x)).sort() : []
  for (const q of dirs) for (const cid of readdirSync(join(dirPartidas, q)).sort()) {
    const c = leer<CorridaV2>(join(dirPartidas, q, cid, 'corrida.json'))
    if (!c || c.motor !== 'v2' || c.estado === 'corriendo') continue
    const fichas = fichasDe(c.condicion.fichas.split('@')[0])
    const pregs = preguntasDe(c.condicion.preguntas.split('@')[0])
    for (const p of c.partidas.filter(x => x.estado === 'completa')) {
      const pg = partidaGlobo(join(dirPartidas, q, cid), c, p.g, fichas, config, pregs)
      const archivo = `${pg.id}.json`
      writeFileSync(join(salida, archivo), JSON.stringify(pg, null, 1) + '\n')
      archivos.push(join(salida, archivo))
      indice.partidas.push({ id: pg.id, origen: 'motor-v2', titulo: pg.titulo, turnos: pg.turnos.length, desde: pg.desde, hasta: pg.hasta, archivo, proposito: c.proposito, pregunta: c.pregunta, corrida: c.id })
    }
  }
  writeFileSync(join(salida, 'indice.json'), JSON.stringify(indice, null, 1) + '\n')
  return { indice, archivos: [...archivos, join(salida, 'indice.json')] }
}

/** Todas las corridas v3 bajo `dirPartidas/mundo/` → `dirPartidas/v3/<id>.json` + `indice.json` (mismo formato que v2). */
export function emitirGloboV3(dirPartidas: string, o: { config?: Pick<ConfigV2, 'sedes'>; fichas?: (v: string) => Fichas; preguntas?: (v: string) => Pregunta[]; ahora?: Date } = {}): { indice: Indice; archivos: string[] } {
  const config = o.config ?? cargarConfigV3()
  const fichasDe = o.fichas ?? (v => cargarFichas(v))
  const preguntasDe = o.preguntas ?? (v => cargarPreguntas(v).preguntas)
  const salida = join(dirPartidas, 'v3')
  mkdirSync(salida, { recursive: true })
  const indice: Indice = { formato: 'arbrain-mundo-partidas/1', origen: 'motor-v3', generado: (o.ahora ?? new Date()).toISOString(), nota: 'Partidas del motor v3 de Arbrain (mundo completo, dos niveles, pagos de suma no cero). Las marcadas «prueba» son corridas de prueba: no son predicciones selladas ni publicadas.', partidas: [] }
  const archivos: string[] = []
  const raiz = join(dirPartidas, DIR_MUNDO_V3)
  for (const cid of existsSync(raiz) ? readdirSync(raiz).sort() : []) {
    const c = leer<CorridaV3>(join(raiz, cid, 'corrida.json'))
    if (!c || c.motor !== 'v3' || c.estado === 'corriendo') continue
    const fichas = fichasDe(c.condicion.fichas.split('@')[0])
    const pregs = preguntasDe(c.condicion.preguntas.split('@')[0])
    for (const p of c.partidas.filter(x => x.estado === 'completa')) {
      const pg = partidaGlobo(join(raiz, cid), c, p.g, fichas, config, pregs)
      const archivo = `${pg.id}.json`
      writeFileSync(join(salida, archivo), JSON.stringify(pg, null, 1) + '\n')
      archivos.push(join(salida, archivo))
      indice.partidas.push({ id: pg.id, origen: 'motor-v3', titulo: pg.titulo, turnos: pg.turnos.length, desde: pg.desde, hasta: pg.hasta, archivo, proposito: c.proposito, pregunta: c.pregunta, corrida: c.id })
    }
  }
  writeFileSync(join(salida, 'indice.json'), JSON.stringify(indice, null, 1) + '\n')
  return { indice, archivos: [...archivos, join(salida, 'indice.json')] }
}
