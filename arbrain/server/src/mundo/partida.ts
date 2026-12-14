/**
 * Corredor de partidas (diseño v1, 2 dic 2026).
 *
 * Una CORRIDA = N partidas (o N muestras directas) de UNA pregunta bajo UNA condición: (tipo, modelo, versión de
 * prompts, versión de fichas, turnos). Todo queda fuera de git en `<DIR_MUNDO>/partidas/<pregunta>/<corrida>/`.
 *
 * Partida (tipo «simulacion»): juegan los actores de la pregunta (`actores` en preguntas.json), cada uno un agente sin
 * herramientas que solo ve su ficha, los dossiers públicos, la cronología de la partida y su memoria. NO conocen la
 * pregunta ni el precio del mercado. El periodo del 2 dic a la fecha de resolución se parte en T turnos; cada turno
 * tiene diplomacia (declaración pública + hasta 4 mensajes privados), acciones simultáneas y un árbitro que adjudica
 * con dados d100 pregenerados (semilla fija por corrida, partida y turno) y dice si la pregunta quedó SI, NO o ABIERTA.
 * La partida termina cuando la pregunta queda decidida o se acaban los turnos. Agregación: k SÍ de n partidas válidas
 * → (k + 0.5)/(n + 1), la misma regla prerregistrada de la fase 1 (DISENO.md), para que sean comparables.
 *
 * Tipo «directo»: el mismo modelo, misma información de fondo, sin jugar; N muestras, p = promedio. Es el control
 * contra el que se mide si la simulación agrega algo o es decoración.
 *
 * Cada llamada se guarda en su archivo al terminar: si la corrida se corta, `--corrida <id>` la reanuda sin repetir.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { etiqueta, rellenar, TOPE_CONCURRENCIA, type Config, type ConfigCasa, type Fichas, type Prompts, type Version } from './datos.js'
import { jeffreys } from './fase1.js'
import { extraerJson, llamarClaude, type Lanzador, type ModeloElegido } from './modelo.js'
import { esDetenido, todos } from './presupuesto.js'
import type { Ficha, Pregunta } from './tipos.js'

export type Tipo = 'simulacion' | 'directo'
export interface Condicion { tipo: Tipo; modelo: string; modeloOrigen: string; prompts: Version; fichas: Version; preguntas: Version; turnos: number }
/** Clave de agrupación del arnés: lo que define que dos corridas son la misma condición. */
export const claveCondicion = (c: Pick<Condicion, 'tipo' | 'modelo' | 'prompts' | 'fichas' | 'turnos'>) =>
  `${c.tipo}|${c.modelo}|prompts ${etiqueta(c.prompts)}|fichas ${etiqueta(c.fichas)}${c.tipo === 'simulacion' ? `|T${c.turnos}` : ''}`

// ── Fechas y turnos ──
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const dia = (s: string) => new Date(`${s}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
export const fechaEs = (s: string) => { const d = dia(s); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}` }
export interface TurnoDef { id: string; n: number; desde: string; hasta: string; texto: string; ultimo: boolean }

/** Parte [inicio, fin] en T turnos de días casi iguales; el último termina en la fecha de resolución. */
export function turnosDe(inicio: string, fin: string, t: number): TurnoDef[] {
  const dias = Math.round((dia(fin).getTime() - dia(inicio).getTime()) / 86_400_000) + 1
  if (dias < 1) throw new Error(`La pregunta ya venció: ${fin} es antes de ${inicio}`)
  const T = Math.max(1, Math.min(t, dias))
  const out: TurnoDef[] = []
  let desde = dia(inicio)
  for (let i = 0; i < T; i++) {
    const largo = Math.floor(dias * (i + 1) / T) - Math.floor(dias * i / T)
    const hasta = new Date(desde.getTime() + (largo - 1) * 86_400_000)
    out.push({ id: `t${i + 1}`, n: i + 1, desde: iso(desde), hasta: iso(hasta), texto: `del ${fechaEs(iso(desde))} al ${fechaEs(iso(hasta))}`, ultimo: i === T - 1 })
    desde = new Date(hasta.getTime() + 86_400_000)
  }
  return out
}

// ── Dados reproducibles ──
/** d100 pregenerados con semilla (cyrb128 + mulberry32): misma semilla, mismos dados, en cualquier máquina. */
export function dados(semilla: string, n: number): number[] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < semilla.length; i++) {
    const k = semilla.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  let a = (Math.imul(h3 ^ (h1 >>> 18), 597399067) ^ Math.imul(h4 ^ (h2 >>> 22), 2869860233)) >>> 0
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    out.push(Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * 100) + 1)
  }
  return out
}

// ── Fichas como texto para el prompt ──
export function fichaTexto(f: Ficha): string {
  const v = (xs: Ficha['recursos']) => xs.map(x => `- ${x.lectura && !/^\s*(\*\*)?lectura/i.test(x.texto) ? '(lectura) ' : ''}${x.texto}`).join('\n') || '- (sin datos)'
  return [
    `# ${f.actor}${f.estadoAl ? ` (estado al ${f.estadoAl})` : ''}`,
    `Rol en el tablero: ${f.rol}`, `Quién decide de verdad: ${f.quienDecide}`,
    `## Qué quiere (por lo que dice)\n${v(f.quiereDice)}`, `## Qué quiere (por lo que hace)\n${v(f.quiereHace)}`,
    `## Recursos\n${v(f.recursos)}`, `## Límites y presiones\n${v(f.limites)}`,
    `## Qué sabe y qué no sabe (niebla de guerra)\n${v(f.sabe)}`, `## Líneas rojas y palancas\n${v(f.lineasRojas)}`,
    `## Lectura (interpretación, no hecho)\n${v(f.lectura)}`,
    ...(f.interno ? [`## Política interna (segundo nivel: tu supervivencia en casa, aparte de los intereses del Estado)\n${v(f.interno)}`] : []),
    ...f.otras.map(o => `## ${o.titulo}\n${v(o.vinetas)}`),
    `## Fuentes citadas como [n] (no tienes acceso a ellas)\n${f.fuentes.map(x => `[${x.n}] ${x.texto.replace(/\s*—\s*https?:\/\/\S+/, '')}`).join('\n')}`,
  ].join('\n\n')
}
export const dossiersTexto = (fx: Fichas) => fx.mundo.map(m => m.texto.trim()).join('\n\n---\n\n')

// ── Validación de respuestas (si no cumple, se reintenta) ──
const esTexto = (v: unknown) => typeof v === 'string'
const esLista = (v: unknown) => Array.isArray(v)
const prob = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1

export function validarDiplomacia(r: Record<string, unknown>, ids: string[], avisos: string[] = []) {
  if (!esTexto(r.lectura) || !esTexto(r.declaracion_publica ?? '') || !esLista(r.mensajes_privados ?? [])) throw new Error('diplomacia sin lectura/declaracion_publica/mensajes_privados')
  const msgs = ((r.mensajes_privados ?? []) as Record<string, unknown>[]).filter(m => m && esTexto(m.texto))
  r.mensajes_privados = msgs.filter(m => { const ok = ids.includes(String(m.para ?? '').trim().toLowerCase()); if (!ok) avisos.push(`mensaje a «${String(m.para)}», que no juega: descartado`); return ok }).slice(0, 4)
  return r
}
export function validarAcciones(r: Record<string, unknown>) {
  if (!esLista(r.decisiones) || !(r.decisiones as unknown[]).length) throw new Error('acciones sin decisiones')
  r.decisiones = (r.decisiones as unknown[]).slice(0, 5)
  if (!esTexto(r.nota_para_mi ?? '')) throw new Error('acciones: nota_para_mi no es texto')
  return r
}
export function validarArbitro(r: Record<string, unknown>, ultimo: boolean) {
  const res = (r.resolucion ?? {}) as Record<string, unknown>
  const estado = String(res.estado ?? '').toUpperCase()
  if (!['SI', 'NO', 'ABIERTA'].includes(estado)) throw new Error('árbitro: resolucion.estado debe ser SI, NO o ABIERTA')
  if (ultimo && estado === 'ABIERTA') throw new Error('árbitro: en el último turno la pregunta no puede quedar ABIERTA')
  if (!prob(r.p_pregunta)) throw new Error('árbitro: p_pregunta debe ser un número entre 0 y 1')
  if (!esLista(r.cronologia) || !esTexto(r.estado_del_tablero) || !esLista(r.eventos_inciertos ?? [])) throw new Error('árbitro: faltan cronologia/estado_del_tablero/eventos_inciertos')
  res.estado = estado
  r.resolucion = res
  return r
}
export function validarDirecto(r: Record<string, unknown>) {
  if (!prob(r.p)) throw new Error('directo: p debe ser un número entre 0 y 1')
  return r
}

/** El árbitro no se auto-sella: se revisa que cada evento use el dado que dice y que «ocurre» respete dado ≤ 100·p. */
export function auditarDados(eventos: unknown, lista: number[]): string[] {
  const out: string[] = []
  if (!Array.isArray(eventos)) return out
  for (const e of eventos as Record<string, unknown>[]) {
    const k = Number(String(e.dado ?? '').replace(/^D/i, ''))
    if (!Number.isInteger(k) || k < 1 || k > lista.length) { out.push(`«${String(e.evento ?? '?')}»: dado «${String(e.dado)}» no existe`); continue }
    const real = lista[k - 1]
    if (Number(e.valor) !== real) out.push(`«${String(e.evento ?? '?')}»: dice ${String(e.dado)}=${String(e.valor)}, pero ${String(e.dado)}=${real}`)
    const p = Number(e.p)
    if (Number.isFinite(p) && typeof e.ocurre === 'boolean' && e.ocurre !== (real <= Math.round(100 * p))) out.push(`«${String(e.evento ?? '?')}»: p=${p}, dado ${real}, marcó ocurre=${e.ocurre}`)
  }
  return out
}

// ── Concurrencia ──
export class Cupo {
  private libres: number
  private cola: (() => void)[] = []
  constructor(n: number) { this.libres = n }
  async con<T>(f: () => Promise<T>): Promise<T> {
    if (this.libres > 0) this.libres--
    else await new Promise<void>(r => this.cola.push(r))
    try { return await f() } finally { const sig = this.cola.shift(); if (sig) sig(); else this.libres++ }
  }
}

/**
 * Una sola corrida a la vez por carpeta de partidas: así el tope de 3 procesos `claude` vale aunque alguien lance dos
 * CLI. Devuelve con qué soltarlo. Un candado de un proceso que ya murió se reemplaza.
 */
export function tomarCandado(dir: string, pid = process.pid): () => void {
  mkdirSync(dir, { recursive: true })
  const f = join(dir, '.candado')
  if (existsSync(f)) {
    const otro = Number(readFileSync(f, 'utf8').trim())
    let vivo = false
    try { if (otro && otro !== pid) { process.kill(otro, 0); vivo = true } } catch { /* murió */ }
    if (vivo) throw new Error(`Otra corrida (pid ${otro}) está jugando en ${dir}: una a la vez, para no pasar de ${TOPE_CONCURRENCIA} procesos claude.`)
  }
  writeFileSync(f, String(pid))
  return () => { try { if (readFileSync(f, 'utf8').trim() === String(pid)) rmSync(f) } catch { /* ya no está */ } }
}
// ── Registros ──
export interface Registro {
  etiqueta: string
  rol: 'jugador' | 'arbitro' | 'directo' | 'juez' | 'compromiso'
  /** Id del actor que contestó (jugador), o null (árbitro, directo). */
  actor?: string | null
  modeloPedido: string
  modeloOrigen: string
  modeloEfectivo: string | null
  apiKeySource: string | null
  herramientas: number | null
  versionCli: string | null
  esfuerzo: string | null
  fecha: string
  segundos: number
  tokens: number
  costoListaUsd: number | null
  intentos: number
  /** Por qué el motor rechazó los intentos anteriores (validación), si hubo. */
  rechazos?: string[]
  avisos: string[]
  respuesta: Record<string, unknown>
  texto: string
}

export interface ResumenPartida { g: number; estado: 'SI' | 'NO' | 'invalida'; turno: string | null; fecha: string | null; explicacion: string; pArbitroT1: number | null; auditoriaDados: string[]; error?: string }
export interface Corrida {
  id: string
  pregunta: string
  tipo: Tipo
  clave: string
  condicion: { modelo: string; modeloOrigen: string; prompts: string; fichas: string; preguntas: string; turnos: number | null }
  diseno: Record<string, unknown>
  creada: string
  actualizada: string
  estado: 'corriendo' | 'completa' | 'incompleta'
  jugadores: string[]
  turnos: TurnoDef[]
  partidas: ResumenPartida[]
  muestras: { i: number; p: number | null; razon: string; error?: string }[]
  resultado: { p: number | null; k: number; n: number; pCruda: number | null; pArbitroT1: number | null; invalidas: number }
  medido: { modelosEfectivos: string[]; apiKeySources: string[]; herramientas: number[]; llamadas: number; segundosLlamadas: number; costoListaUsd: number; versionesCli: string[] }
  avisos: string[]
}

export interface Contexto {
  dir: string
  pregunta: Pregunta
  condicion: Condicion
  config: Config
  prompts: Prompts
  fichas: Fichas
  lanzar: Lanzador
  cupo?: Cupo
  log?: (s: string) => void
  ahora?: () => Date
}

export const leerJson = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T
export const escribir = (f: string, v: unknown) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 1) + '\n') }

/** Lo que necesita una llamada: cómo lanzar, el cupo de procesos y la configuración de la casa. */
export interface CtxLlamada { lanzar: Lanzador; cupo?: Cupo; log?: (s: string) => void; ahora?: () => Date; config: Pick<ConfigCasa, 'concurrencia' | 'tiempoLlamada' | 'intentos'> }
export interface OpcionesLlamada {
  etiqueta: string
  rol: Registro['rol']
  esfuerzo: string
  sistema: string
  entrada: string
  validar: (r: Record<string, unknown>, avisos: string[]) => Record<string, unknown>
  /** El modelo de ESTA llamada y de dónde salió (lección 3: puede variar por actor). */
  modelo: ModeloElegido
  actor?: string | null
  intentos?: number
  /** Si un intento no pasa la validación, el siguiente lleva el motivo (el motor v2 lo usa con el árbitro). */
  corregir?: boolean
}

/**
 * Una llamada con caché en disco y reintentos con validación. Si el archivo ya existe, no se llama (reanudar no repite
 * llamadas). Un `Detenido` del presupuesto (tope o aviso de límite) sale tal cual: no se reintenta.
 */
export async function llamada(cx: CtxLlamada, archivo: string, o: OpcionesLlamada): Promise<Registro> {
  if (existsSync(archivo)) return leerJson<Registro>(archivo)
  const cupo = cx.cupo ?? new Cupo(cx.config.concurrencia)
  const intentos = o.intentos ?? cx.config.intentos
  const rechazos: string[] = []
  let ultimo = ''
  for (let i = 1; i <= intentos; i++) {
    const entrada = o.corregir && ultimo
      ? `${o.entrada}\n\n=== TU RESPUESTA ANTERIOR FUE RECHAZADA POR EL MOTOR ===\n${ultimo}\nCorrígela y responde de nuevo SOLO con el bloque JSON pedido.`
      : o.entrada
    const s = await cupo.con(() => llamarClaude(cx.lanzar, { modelo: o.modelo.modelo, esfuerzo: o.esfuerzo, sistema: o.sistema, entrada, tiempoMs: cx.config.tiempoLlamada * 1000, etiqueta: o.etiqueta, rol: o.rol, actor: o.actor ?? null }))
    const avisos: string[] = []
    try {
      if (s.error) throw new Error(s.error)
      const respuesta = o.validar(extraerJson(s.final), avisos)
      const reg: Registro = {
        etiqueta: o.etiqueta, rol: o.rol, actor: o.actor ?? null, modeloPedido: o.modelo.modelo, modeloOrigen: o.modelo.origen, modeloEfectivo: s.modeloEfectivo,
        apiKeySource: s.apiKeySource, herramientas: s.herramientas, versionCli: s.version, esfuerzo: o.esfuerzo, fecha: (cx.ahora?.() ?? new Date()).toISOString(),
        segundos: Math.round(s.ms / 100) / 10, tokens: s.tokens, costoListaUsd: s.costoListaUsd, intentos: i, ...(rechazos.length ? { rechazos } : {}), avisos, respuesta, texto: s.final,
      }
      escribir(archivo, reg)
      cx.log?.(`${o.etiqueta} · ${reg.segundos}s · ${s.modeloEfectivo ?? 'modelo sin reportar'}`)
      return reg
    } catch (e) {
      if (esDetenido(e)) throw e
      ultimo = (e as Error).message
      rechazos.push(ultimo.slice(0, 500))
      cx.log?.(`${o.etiqueta} · intento ${i} falló: ${ultimo.slice(0, 200)}`)
    }
  }
  throw new Error(`${o.etiqueta}: ${ultimo}`)
}

/** v1: todas las llamadas con el modelo de la condición. */
const turno = (cx: Contexto, archivo: string, o: Omit<OpcionesLlamada, 'modelo'>) =>
  llamada(cx, archivo, { ...o, modelo: { modelo: cx.condicion.modelo, origen: cx.condicion.modeloOrigen } })

const lista = (xs: unknown) => Array.isArray(xs) ? xs : []

/** Juega UNA partida completa. Devuelve su resumen; un fallo la marca inválida, no tumba la corrida. */
export async function jugarPartida(cx: Contexto, corrida: Pick<Corrida, 'id' | 'jugadores' | 'turnos'>, g: number): Promise<ResumenPartida> {
  const { pregunta: q, prompts, fichas, config } = cx
  const dirP = join(cx.dir, `partida-${String(g).padStart(2, '0')}`)
  const ids = corrida.jugadores
  const avisosPrompt: string[] = []
  const dossiers = dossiersTexto(fichas)
  const sisJugador = rellenar(prompts.plantillas['jugador-sistema'], {
    dossiers, fecha_inicio: fechaEs(config.inicio), fecha_fin: fechaEs(q.fechaResolucion), n_turnos: String(corrida.turnos.length),
  }, 'jugador-sistema', avisosPrompt)
  const sisArbitro = rellenar(prompts.plantillas['arbitro-sistema'], {
    dossiers, fichas: ids.map(j => fichaTexto(fichas.fichas[j])).join('\n\n---\n\n'), fecha_inicio: fechaEs(config.inicio), fecha_fin: fechaEs(q.fechaResolucion),
  }, 'arbitro-sistema', avisosPrompt)

  const crono: unknown[] = []
  let estado = 'Es el inicio de la partida: el tablero es el de los dossiers al ' + fechaEs(config.inicio) + '.'
  const memoria: Record<string, string[]> = Object.fromEntries(ids.map(j => [j, []]))
  let pT1: number | null = null
  const auditoria: string[] = []
  try {
    for (const t of corrida.turnos) {
      const dirT = join(dirP, t.id)
      const base = (j: string) => ({
        actor: fichas.fichas[j].actor, id: j, turno: String(t.n), n_turnos: String(corrida.turnos.length), periodo: t.texto,
        ficha: fichaTexto(fichas.fichas[j]), cronologia: crono.length ? JSON.stringify(crono, null, 0) : '(nada aún)', estado,
        memoria: memoria[j].join('\n\n') || '(primer turno: sin memoria previa)', otros: ids.filter(x => x !== j).join(', ') || '(nadie más)',
      })
      // 1 · diplomacia (simultánea)
      const dip = Object.fromEntries(await todos(ids.map(async j => [j, await turno(cx, join(dirT, 'diplomacia', `${j}.json`), {
        etiqueta: `${corrida.id}/p${g}/${t.id}/diplomacia/${j}`, rol: 'jugador', actor: j, esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador,
        entrada: rellenar(prompts.plantillas['jugador-diplomacia'], base(j), 'jugador-diplomacia', avisosPrompt),
        validar: (r, a) => validarDiplomacia(r, ids.filter(x => x !== j), a),
      })] as const)))
      // 2 · acciones (simultáneas: cada quien ve lo público y su buzón, no lo que los demás decidirán)
      const publico = ids.map(x => String(dip[x].respuesta.declaracion_publica ?? '').trim() ? `- ${x}: ${String(dip[x].respuesta.declaracion_publica)}` : '').filter(Boolean).join('\n') || '(ninguna)'
      const acc = Object.fromEntries(await todos(ids.map(async j => {
        const buzon = ids.filter(x => x !== j).flatMap(x => lista(dip[x].respuesta.mensajes_privados).filter((m: Record<string, unknown>) => String(m.para).trim().toLowerCase() === j).map((m: Record<string, unknown>) => `- de ${x}: ${String(m.texto)}`)).join('\n') || '(ninguno)'
        return [j, await turno(cx, join(dirT, 'acciones', `${j}.json`), {
          etiqueta: `${corrida.id}/p${g}/${t.id}/acciones/${j}`, rol: 'jugador', actor: j, esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador,
          entrada: rellenar(prompts.plantillas['jugador-acciones'], { ...base(j), declaraciones: publico, buzon, lo_que_dijiste: JSON.stringify(dip[j].respuesta) }, 'jugador-acciones', avisosPrompt),
          validar: r => validarAcciones(r),
        })] as const
      })))
      // 3 · árbitro con dados
      const d = dados(`${config.partida.semilla}|${corrida.id}|${q.id}|partida${g}|${t.id}`, config.partida.dados)
      escribir(join(dirT, 'dados.json'), d)
      const jugadas = ids.map(x => `## ${x} (${fichas.fichas[x].actor})\nDiplomacia: ${JSON.stringify(dip[x].respuesta)}\nAcciones: ${JSON.stringify(acc[x].respuesta)}`).join('\n\n')
      const arb = await turno(cx, join(dirT, 'arbitro.json'), {
        etiqueta: `${corrida.id}/p${g}/${t.id}/arbitro`, rol: 'arbitro', esfuerzo: config.partida.esfuerzoArbitro, sistema: sisArbitro,
        entrada: rellenar(prompts.plantillas['arbitro-turno'], {
          turno: String(t.n), n_turnos: String(corrida.turnos.length), periodo: t.texto, cronologia: crono.length ? JSON.stringify(crono, null, 0) : '(inicio)', estado, jugadas,
          dados: d.map((v, i) => `D${i + 1}=${v}`).join(', '), pregunta: q.preguntaEs, pregunta_original: q.preguntaOriginal, fecha_limite: q.fechaResolucion,
          mercado_creado: q.mercadoCreado.slice(0, 10), criterio: q.criterio,
          cierre: t.ultimo ? 'ESTE ES EL ÚLTIMO TURNO: la fecha límite cae dentro de este periodo. La pregunta debe quedar SI o NO; ABIERTA no es válida.' : `Después de este turno quedan ${corrida.turnos.length - t.n} turno(s). Si nada decide la pregunta de forma irreversible en este periodo, queda ABIERTA.`,
        }, 'arbitro-turno', avisosPrompt),
        validar: r => validarArbitro(r, t.ultimo),
      })
      const a = arb.respuesta
      if (t.n === 1) pT1 = Number(a.p_pregunta)
      auditoria.push(...auditarDados(a.eventos_inciertos, d).map(x => `${t.id}: ${x}`))
      crono.push(...lista(a.cronologia))
      estado = String(a.estado_del_tablero)
      for (const j of ids) memoria[j].push(`[${t.id}, ${t.texto}] Tu lectura: ${String(dip[j].respuesta.lectura ?? '')}\nTus decisiones: ${JSON.stringify(acc[j].respuesta.decisiones)}\nNota para ti: ${String(acc[j].respuesta.nota_para_mi ?? '')}`)
      const res = a.resolucion as Record<string, unknown>
      if (res.estado === 'SI' || res.estado === 'NO') {
        const r: ResumenPartida = { g, estado: res.estado, turno: t.id, fecha: res.fecha ? String(res.fecha) : null, explicacion: String(res.explicacion ?? ''), pArbitroT1: pT1, auditoriaDados: auditoria }
        escribir(join(dirP, 'partida.json'), { ...r, avisosPrompt })
        return r
      }
    }
    throw new Error('se acabaron los turnos sin resolución')
  } catch (e) {
    if (esDetenido(e)) throw e
    const r: ResumenPartida = { g, estado: 'invalida', turno: null, fecha: null, explicacion: '', pArbitroT1: pT1, auditoriaDados: auditoria, error: (e as Error).message }
    escribir(join(dirP, 'partida.json'), { ...r, avisosPrompt })
    return r
  }
}

async function muestraDirecta(cx: Contexto, corrida: Pick<Corrida, 'id' | 'jugadores'>, i: number): Promise<Corrida['muestras'][number]> {
  const { pregunta: q, prompts, fichas, config } = cx
  try {
    const reg = await turno(cx, join(cx.dir, `muestra-${String(i).padStart(2, '0')}.json`), {
      etiqueta: `${corrida.id}/directo/${i}`, rol: 'directo', esfuerzo: config.directo.esfuerzo,
      sistema: rellenar(prompts.plantillas['directo-sistema'], { dossiers: dossiersTexto(fichas), fichas: corrida.jugadores.map(j => fichaTexto(fichas.fichas[j])).join('\n\n---\n\n'), fecha_inicio: fechaEs(config.inicio) }, 'directo-sistema'),
      entrada: rellenar(prompts.plantillas['directo-pregunta'], { pregunta: q.preguntaEs, pregunta_original: q.preguntaOriginal, fecha_limite: q.fechaResolucion, mercado_creado: q.mercadoCreado.slice(0, 10), criterio: q.criterio }, 'directo-pregunta'),
      validar: r => validarDirecto(r),
    })
    return { i, p: Number(reg.respuesta.p), razon: String(reg.respuesta.razon ?? '') }
  } catch (e) { if (esDetenido(e)) throw e; return { i, p: null, razon: '', error: (e as Error).message } }
}

/** Lo medido de todos los registros de la corrida: qué modelo contestó DE VERDAD (init), con qué credencial, cuánto. */
function medir(dir: string, archivos: string[]): Corrida['medido'] {
  const m: Corrida['medido'] = { modelosEfectivos: [], apiKeySources: [], herramientas: [], llamadas: 0, segundosLlamadas: 0, costoListaUsd: 0, versionesCli: [] }
  const add = <T>(xs: T[], v: T | null) => { if (v !== null && v !== undefined && !xs.includes(v)) xs.push(v) }
  for (const f of archivos) {
    if (!existsSync(join(dir, f))) continue
    const r = leerJson<Registro>(join(dir, f))
    m.llamadas++; m.segundosLlamadas += r.segundos; m.costoListaUsd += r.costoListaUsd ?? 0
    add(m.modelosEfectivos, r.modeloEfectivo); add(m.apiKeySources, r.apiKeySource); add(m.herramientas, r.herramientas); add(m.versionesCli, r.versionCli)
  }
  m.segundosLlamadas = Math.round(m.segundosLlamadas); m.costoListaUsd = Math.round(m.costoListaUsd * 1000) / 1000
  return m
}

export interface PedidoCorrida { dirPartidas: string; pregunta: Pregunta; condicion: Condicion; config: Config; prompts: Prompts; fichas: Fichas; lanzar: Lanzador; n?: number; jugadores?: string[]; corridaId?: string; log?: (s: string) => void; ahora?: () => Date; /** Cupo compartido entre corridas (el directo v3 corre varias preguntas con UN tope de 3 procesos). */ cupo?: Cupo }

/** Corre (o reanuda) una corrida completa y deja `corrida.json`. */
export async function correrCorrida(o: PedidoCorrida): Promise<Corrida> {
  const ahora = () => (o.ahora?.() ?? new Date())
  const { pregunta: q, condicion: c, config } = o
  const jugadores = o.jugadores ?? q.actores
  const faltan = jugadores.filter(j => !o.fichas.fichas[j])
  if (faltan.length) throw new Error(`Sin ficha en fichas/${o.fichas.version}: ${faltan.join(', ')}`)
  if (jugadores.length > config.partida.maxJugadores) throw new Error(`${jugadores.length} jugadores > maxJugadores (${config.partida.maxJugadores})`)
  const id = o.corridaId ?? `${ahora().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}-${c.tipo}-${c.modelo.replace(/[^a-z0-9.]+/gi, '')}-p${c.prompts.version}-f${c.fichas.version}-${randomBytes(2).toString('hex')}`
  const dir = join(o.dirPartidas, q.id, id)
  const f = join(dir, 'corrida.json')
  const clave = claveCondicion(c)
  const n = o.n ?? (c.tipo === 'simulacion' ? config.partida.partidas : config.directo.muestras)
  let corrida: Corrida
  if (existsSync(f)) {
    corrida = leerJson<Corrida>(f)
    if (corrida.clave !== clave) throw new Error(`La corrida ${id} es de otra condición (${corrida.clave}); no se mezcla con ${clave}`)
  } else {
    corrida = {
      id, pregunta: q.id, tipo: c.tipo, clave,
      condicion: { modelo: c.modelo, modeloOrigen: c.modeloOrigen, prompts: etiqueta(c.prompts), fichas: etiqueta(c.fichas), preguntas: etiqueta(c.preguntas), turnos: c.tipo === 'simulacion' ? c.turnos : null },
      diseno: c.tipo === 'simulacion'
        ? { n, inicio: config.inicio, ...config.partida, agregacion: '(k + 0.5)/(n + 1) (Jeffreys, igual que la fase 1)' }
        : { n, inicio: config.inicio, ...config.directo, agregacion: 'promedio de muestras' },
      creada: ahora().toISOString(), actualizada: ahora().toISOString(), estado: 'corriendo', jugadores,
      turnos: c.tipo === 'simulacion' ? turnosDe(config.inicio, q.fechaResolucion, c.turnos) : [],
      partidas: [], muestras: [], resultado: { p: null, k: 0, n: 0, pCruda: null, pArbitroT1: null, invalidas: 0 },
      medido: { modelosEfectivos: [], apiKeySources: [], herramientas: [], llamadas: 0, segundosLlamadas: 0, costoListaUsd: 0, versionesCli: [] },
      avisos: [],
    }
    escribir(f, corrida)
  }
  const cx: Contexto = { dir, pregunta: q, condicion: c, config, prompts: o.prompts, fichas: o.fichas, lanzar: o.lanzar, cupo: o.cupo ?? new Cupo(config.concurrencia), log: o.log, ahora: o.ahora }
  const total = Number(corrida.diseno.n)
  if (c.tipo === 'simulacion') {
    corrida.partidas = await todos(Array.from({ length: total }, (_, i) => jugarPartida(cx, corrida, i + 1)))
    const validas = corrida.partidas.filter(p => p.estado !== 'invalida')
    const k = validas.filter(p => p.estado === 'SI').length
    const pts = corrida.partidas.map(p => p.pArbitroT1).filter((x): x is number => typeof x === 'number')
    corrida.resultado = { k, n: validas.length, p: validas.length ? jeffreys(k, validas.length) : null, pCruda: validas.length ? k / validas.length : null, pArbitroT1: pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : null, invalidas: total - validas.length }
    const audit = corrida.partidas.flatMap(p => p.auditoriaDados.map(x => `p${p.g} ${x}`))
    corrida.avisos = audit.length ? [`el árbitro no respetó los dados en ${audit.length} evento(s): ${audit.slice(0, 5).join(' · ')}`] : []
  } else {
    corrida.muestras = await todos(Array.from({ length: total }, (_, i) => muestraDirecta(cx, corrida, i + 1)))
    const ps = corrida.muestras.map(m => m.p).filter((x): x is number => typeof x === 'number')
    corrida.resultado = { k: 0, n: ps.length, p: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null, pCruda: null, pArbitroT1: null, invalidas: total - ps.length }
  }
  const archivos = c.tipo === 'simulacion'
    ? corrida.partidas.flatMap(p => corrida.turnos.flatMap(t => [...corrida.jugadores.flatMap(j => [`diplomacia/${j}.json`, `acciones/${j}.json`]), 'arbitro.json'].map(x => `partida-${String(p.g).padStart(2, '0')}/${t.id}/${x}`)))
    : corrida.muestras.map(m => `muestra-${String(m.i).padStart(2, '0')}.json`)
  corrida.medido = medir(dir, archivos)
  if (corrida.medido.modelosEfectivos.some(m => m !== c.modelo)) corrida.avisos.push(`el CLI reportó ${corrida.medido.modelosEfectivos.join(', ')} y se pidió ${c.modelo}`)
  if (corrida.medido.apiKeySources.some(s => s !== 'none')) corrida.avisos.push(`credencial distinta de la suscripción: apiKeySource=${corrida.medido.apiKeySources.join(', ')}`)
  corrida.estado = corrida.resultado.invalidas ? 'incompleta' : 'completa'
  corrida.actualizada = ahora().toISOString()
  escribir(f, corrida)
  return corrida
}
