import { DUENO, DUENO_M } from '../dueno.js'
import { diaCivil, instanteDeHoraCivil, zonaDueno, ZONA_ORIGINAL } from '../zona.js'
import type Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { ChatJournal } from './journal.js'
import type { ChatJobInput } from './chat-job.js'
import { tr } from '../i18n/tr.js'

/**
 * Despertadores de Levy (chat vivo, 3 oct 2026).
 *
 * «Despiértame en 5 min», «revisa cada hora», «a las 14:05 corre la QA». El `CronCreate` del SDK vive
 * dentro del proceso de Claude: no es durable y muere cuando el corredor se retira tras 30 min ocioso
 * (el de las 06:17 del 3 oct nunca disparó). Aquí el despertador es una fila en SQLite; el agent-server
 * (vivo por launchd) revisa cada pocos segundos y, al vencer, acepta un turno NORMAL en el journal de
 * esa conversación. Ese turno lo toma el corredor (o lo lanza si se había retirado), retoma la sesión
 * nativa y la respuesta se ve en vivo como cualquier otro turno. Sobrevive a reinicios de todo.
 */
export interface DespertadorScope { owner: string; account: string; conversationId: string; hiloCodex?: string }
export type EstadoDespertador = 'pendiente' | 'hecho' | 'cancelado' | 'frenado'
/** `subagente`: aviso del motor cuando un subagente lanzado con `delegar` desde esta conversación termina. */
/** `confirmacion`: la persona decidió algo de su cola de aprobaciones (edición cliente, cliente/cola.ts). */
export type TipoDespertador = 'despertador' | 'subagente' | 'confirmacion'
export interface Despertador extends DespertadorScope {
  id: string
  texto: string
  dueAt: number
  cadaMs: number | null
  restantes: number | null
  disparos: number
  estado: EstadoDespertador
  motivo: string | null
  creadoAt: number
  ultimoDisparoAt: number | null
  ultimoTurnId: string | null
  tipo: TipoDespertador
  /** Avisos a Codex: el turno del encargo del que habla y cuántas veces no llegó al motor. */
  clave?: string
  intentos?: number
}

/** Topes contra bucles (un despertador que crea otro despertador cada minuto, para siempre). */
export const TOPES = {
  pendientesPorConversacion: 10,
  cadaMinimoMs: 5 * 60_000,
  recurrenteMaxDisparos: 48,
  horizonteMaxMs: 8 * 24 * 60 * 60_000,
  disparosPorHoraPorConversacion: 12,
  /** Un despertador que venció hace más de esto (servidor apagado) se dispara una vez y avisa del retraso. */
  retrasoAvisoMs: 2 * 60_000,
  /** Avisos de subagentes a Codex: cuántos caben en un turno; lo demás va en el siguiente. */
  avisosPorTurno: 8,
  /** Turnos seguidos que Levy atiende solo, sin un mensaje de la persona en medio. Al llegar, los avisos esperan a que
   *  escriba: una cadena «aviso → delega → aviso» no se alimenta sola. La más larga legítima vista, uno por aviso: 35. */
  avisosSinPersona: 24,
  /** Reintentos de un aviso que el motor no recibió: a los 15 s, 1 min, 5 min, 15 min y luego cada hora. */
  reintentosMs: [15_000, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000],
  /** Con el motor caído todo ese tiempo, el último intento ya se enseña con su error. */
  avisoCaducaMs: 48 * 60 * 60_000,
}


export class DespertadorInvalido extends Error {}

export interface CrearDespertador { texto: string; enMinutos?: number; aLas?: string; cadaMinutos?: number; veces?: number }

/**
 * Resuelve «a las 14:05» (hoy o mañana, en la zona del dueño: instalación original, México; alumno, la suya desde el 29 oct 2026) o
 * un ISO con zona. `zona` es para pruebas.
 */
export function resolverHora(aLas: string, ahora: number, zona: string = zonaDueno()): number {
  const hhmm = /^(\d{1,2}):(\d{2})$/.exec(aLas.trim())
  if (hhmm) {
    const h = Number(hhmm[1]), m = Number(hhmm[2])
    if (h > 23 || m > 59) throw new DespertadorInvalido('Hora inválida; usa HH:MM (24 h, tu hora local).')
    const hoy = diaCivil(ahora, zona)
    let t = instanteDeHoraCivil(hoy, h, m, zona)
    if (t <= ahora) {
      const manana = new Date(`${hoy}T12:00:00Z`); manana.setUTCDate(manana.getUTCDate() + 1)
      t = instanteDeHoraCivil(manana.toISOString().slice(0, 10), h, m, zona)
    }
    return t
  }
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(aLas.trim())) throw new DespertadorInvalido('aLas debe ser HH:MM (tu hora local) o un ISO con zona, p. ej. 2026-10-03T14:05:00-06:00.')
  const t = Date.parse(aLas.trim())
  if (!Number.isFinite(t)) throw new DespertadorInvalido('No entendí la fecha de aLas.')
  return t
}

/** «AAAA-MM-DD HH:MM» de un instante en la zona dada (reloj de 24 h). */
export function fechaHoraCivil(t: number, zona: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t)
  const v = (k: string) => p.find(x => x.type === k)!.value
  return `${v('year')}-${v('month')}-${v('day')} ${v('hour')}:${v('minute')}`
}

/** Cómo se nombra la zona en el aviso del despertador: instalación original, «hora de México» como siempre; alumno, su zona. */
export const etiquetaZona = (zona: string) => zona === ZONA_ORIGINAL ? 'hora de México' : `hora local, ${zona}`

type Disparo = { turnId: string; avisos?: number } | { frenado: string } | { aplazado: string } | null

export class Despertadores {
  /** `vigentes`: los turnos de encargos que siguen abiertos (`clave` de relevo-codex.ts), leídos al momento de avisar. Uno que
   *  Levy ya cerró o retomó mientras su aviso esperaba no necesita que se lo repitan. null = no se pudo leer: se avisa. */
  constructor(private db: Database.Database, private clock: () => number = Date.now, private vigentes?: () => Set<string> | null) {
    db.pragma('busy_timeout = 5000')
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_despertadores (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL, account TEXT NOT NULL, conversation_id TEXT NOT NULL,
        texto TEXT NOT NULL,
        due_at INTEGER NOT NULL,
        cada_ms INTEGER,
        restantes INTEGER,
        disparos INTEGER NOT NULL DEFAULT 0,
        estado TEXT NOT NULL CHECK(estado IN ('pendiente','hecho','cancelado','frenado')),
        motivo TEXT,
        creado_at INTEGER NOT NULL,
        ultimo_disparo_at INTEGER,
        ultimo_turn_id TEXT
      );
      CREATE INDEX IF NOT EXISTS chat_despertadores_vencen ON chat_despertadores(estado, due_at);
      CREATE INDEX IF NOT EXISTS chat_despertadores_conversacion ON chat_despertadores(owner, account, conversation_id, estado);
      CREATE TABLE IF NOT EXISTS chat_despertador_disparos (
        despertador_id TEXT NOT NULL, owner TEXT NOT NULL, account TEXT NOT NULL, conversation_id TEXT NOT NULL,
        turn_id TEXT NOT NULL, at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS chat_despertador_disparos_conv ON chat_despertador_disparos(owner, account, conversation_id, at);
    `)
    const columnas = (db.prepare('PRAGMA table_info(chat_despertadores)').all() as Array<{ name: string }>).map(c => c.name)
    if (!columnas.includes('hilo_codex')) db.exec('ALTER TABLE chat_despertadores ADD COLUMN hilo_codex TEXT')
    if (!columnas.includes('tipo')) db.exec(`ALTER TABLE chat_despertadores ADD COLUMN tipo TEXT NOT NULL DEFAULT 'despertador'`)
    // Retorno a Codex (23 dic 2026): de qué turno de qué encargo habla, cuántas veces se intentó y cómo quedó su entrega.
    for (const [columna, tipo] of [['clave', 'TEXT'], ['intentos', 'INTEGER NOT NULL DEFAULT 0'], ['entrega', 'TEXT']]) {
      if (columnas.includes(columna)) continue
      try { db.exec(`ALTER TABLE chat_despertadores ADD COLUMN ${columna} ${tipo}`) }
      catch (error) { if (!/duplicate column/i.test(String(error))) throw error } // el MCP de la Cabina abre la misma base
    }
    db.exec(`CREATE INDEX IF NOT EXISTS chat_despertadores_por_confirmar ON chat_despertadores(ultimo_turn_id) WHERE estado = 'hecho' AND hilo_codex IS NOT NULL AND entrega IS NULL`)
  }

  crear(scope: DespertadorScope, pedido: CrearDespertador): Despertador {
    for (const value of [scope.owner, scope.account, scope.conversationId]) if (typeof value !== 'string' || !value.trim()) throw new DespertadorInvalido('Falta la conversación del despertador.')
    const texto = typeof pedido.texto === 'string' ? pedido.texto.trim() : ''
    if (!texto) throw new DespertadorInvalido('El despertador necesita texto: qué debes hacer al despertar.')
    if (texto.length > 2000) throw new DespertadorInvalido('El texto del despertador pasa de 2000 caracteres.')
    const ahora = this.clock()
    const formas = [pedido.enMinutos !== undefined, pedido.aLas !== undefined].filter(Boolean).length
    if (formas !== 1 && pedido.cadaMinutos === undefined) throw new DespertadorInvalido('Indica UNA forma: enMinutos, aLas o cadaMinutos.')
    if (formas > 1) throw new DespertadorInvalido('Usa enMinutos o aLas, no ambos.')
    let cadaMs: number | null = null
    if (pedido.cadaMinutos !== undefined) {
      if (!Number.isFinite(pedido.cadaMinutos) || pedido.cadaMinutos * 60_000 < TOPES.cadaMinimoMs) throw new DespertadorInvalido(`cadaMinutos mínimo ${TOPES.cadaMinimoMs / 60_000}.`)
      cadaMs = Math.round(pedido.cadaMinutos * 60_000)
    }
    let dueAt: number
    if (pedido.enMinutos !== undefined) {
      if (!Number.isFinite(pedido.enMinutos) || pedido.enMinutos <= 0) throw new DespertadorInvalido('enMinutos debe ser mayor que 0.')
      dueAt = ahora + Math.round(pedido.enMinutos * 60_000)
    } else if (pedido.aLas !== undefined) dueAt = resolverHora(String(pedido.aLas), ahora)
    else dueAt = ahora + cadaMs!
    if (dueAt - ahora > TOPES.horizonteMaxMs) throw new DespertadorInvalido('Más de 8 días: para eso usa el calendario o una rutina del servidor.')
    if (dueAt < ahora - 1000) throw new DespertadorInvalido('Esa hora ya pasó.')
    let restantes: number | null = null
    if (cadaMs) {
      const veces = pedido.veces === undefined ? TOPES.recurrenteMaxDisparos : Math.floor(pedido.veces)
      if (!Number.isFinite(veces) || veces < 1) throw new DespertadorInvalido('veces debe ser 1 o más.')
      restantes = Math.min(veces, TOPES.recurrenteMaxDisparos)
    } else if (pedido.veces !== undefined && pedido.veces !== 1) throw new DespertadorInvalido('veces solo aplica con cadaMinutos.')
    const pendientes = (this.db.prepare(`SELECT COUNT(*) AS n FROM chat_despertadores WHERE owner = ? AND account = ? AND conversation_id = ? AND estado = 'pendiente'`)
      .get(scope.owner, scope.account, scope.conversationId) as { n: number }).n
    if (pendientes >= TOPES.pendientesPorConversacion) throw new DespertadorInvalido(`Esta conversación ya tiene ${pendientes} despertadores pendientes (tope ${TOPES.pendientesPorConversacion}). Cancela alguno antes.`)
    const id = `d-${randomUUID().slice(0, 8)}`
    this.db.prepare(`INSERT INTO chat_despertadores (id, owner, account, conversation_id, texto, due_at, cada_ms, restantes, estado, creado_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?)`)
      .run(id, scope.owner, scope.account, scope.conversationId, texto, dueAt, cadaMs, restantes, ahora)
    return this.get(id)!
  }

  /** Aviso que vence YA (subagente del motor que terminó): mismo camino que un despertador, sin el tope de
   * pendientes (no los programa Levy) pero sí con el de disparos por hora al disparar. */
  avisar(scope: DespertadorScope, texto: string, tipo: TipoDespertador = 'subagente', clave?: string): Despertador {
    for (const value of [scope.owner, scope.account, scope.conversationId]) if (typeof value !== 'string' || !value.trim()) throw new DespertadorInvalido('Falta la conversación del aviso.')
    const limpio = texto.trim().slice(0, 6000)
    if (!limpio) throw new DespertadorInvalido('El aviso necesita texto.')
    const id = `${tipo === 'subagente' ? 's' : tipo === 'confirmacion' ? 'c' : 'd'}-${randomUUID().slice(0, 8)}`
    const ahora = this.clock()
    this.db.prepare(`INSERT INTO chat_despertadores (id, owner, account, conversation_id, texto, due_at, estado, creado_at, tipo, hilo_codex, clave) VALUES (?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?, ?)`)
      .run(id, scope.owner, scope.account, scope.conversationId, limpio, ahora, ahora, tipo, scope.hiloCodex ?? null, clave ?? null)
    return this.get(id)!
  }

  get(id: string): Despertador | null {
    const row = this.db.prepare('SELECT * FROM chat_despertadores WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? decode(row) : null
  }

  listar(scope: DespertadorScope, todos = false): Despertador[] {
    return (this.db.prepare(`SELECT * FROM chat_despertadores WHERE owner = ? AND account = ? AND conversation_id = ? ${todos ? '' : "AND estado = 'pendiente'"} ORDER BY CASE WHEN estado = 'pendiente' THEN 0 ELSE 1 END, due_at LIMIT 50`)
      .all(scope.owner, scope.account, scope.conversationId) as Array<Record<string, unknown>>).map(decode)
  }

  cancelar(scope: DespertadorScope, id: string): boolean {
    return this.db.prepare(`UPDATE chat_despertadores SET estado = 'cancelado', motivo = 'cancelado' WHERE id = ? AND owner = ? AND account = ? AND conversation_id = ? AND estado = 'pendiente'`)
      .run(id, scope.owner, scope.account, scope.conversationId).changes === 1
  }

  /** De los avisos a Codex sale uno por conversación (los demás viajan con él): una conversación ocupada, con muchos en
   * espera, no le quita su lugar a las otras. */
  vencidos(limit = 20): Despertador[] {
    const ahora = this.clock()
    return (this.db.prepare(`SELECT * FROM chat_despertadores d WHERE estado = 'pendiente' AND due_at <= ?
      AND (NOT ${aCodex('d')} OR rowid = (SELECT MIN(x.rowid) FROM chat_despertadores x WHERE x.owner = d.owner AND x.account = d.account AND x.conversation_id = d.conversation_id
        AND x.estado = 'pendiente' AND x.due_at <= ? AND ${aCodex('x')}))
      ORDER BY due_at LIMIT ?`).all(ahora, ahora, limit) as Array<Record<string, unknown>>).map(decode)
  }

  /**
   * El resultado de lo delegado vuelve a Codex. Cada turno suyo cuesta, y diez encargos que cierran juntos no son diez
   * interrupciones: esperan a que la conversación esté libre y viajan en un solo turno. Ninguno se descarta por un tope:
   * se aplaza y se junta con los que sigan llegando.
   */
  private entregar(primero: Despertador, journal: ChatJournal, ahora: number): Disparo {
    const de = [primero.owner, primero.account, primero.conversationId]
    if (journal.ocupada(primero)) return null
    const pendientes = `owner = ? AND account = ? AND conversation_id = ? AND estado = 'pendiente' AND ${aCodex('chat_despertadores')}`
    const aplazar = (hasta: number, motivo: string): Disparo => {
      this.db.prepare(`UPDATE chat_despertadores SET due_at = MAX(due_at, ?), motivo = ? WHERE ${pendientes}`).run(hasta, motivo, ...de)
      return { aplazado: motivo }
    }
    const hora = this.db.prepare('SELECT COUNT(*) AS n, MIN(at) AS desde FROM chat_despertador_disparos WHERE owner = ? AND account = ? AND conversation_id = ? AND at > ?').get(...de, ahora - 3600_000) as { n: number; desde: number }
    if (hora.n >= TOPES.disparosPorHoraPorConversacion) return aplazar(hora.desde + 3600_000 + 1, `En pausa: ${hora.n} despertares en la última hora en esta conversación (tope ${TOPES.disparosPorHoraPorConversacion}). Sigue en cuanto se libere.`)
    if (journal.avisosSeguidos(primero, TOPES.avisosSinPersona) >= TOPES.avisosSinPersona) return aplazar(ahora + 60_000, `En pausa: ${TOPES.avisosSinPersona} avisos seguidos sin un mensaje tuyo. Sigue en cuanto escribas.`)
    let grupo = (this.db.prepare(`SELECT * FROM chat_despertadores WHERE ${pendientes} AND due_at <= ? ORDER BY creado_at, rowid LIMIT ?`).all(...de, ahora, TOPES.avisosPorTurno) as Array<Record<string, unknown>>).map(decode)
    const vigentes = this.vigentes?.()
    const atendidos = vigentes ? grupo.filter(a => a.clave && !vigentes.has(a.clave)) : []
    for (const a of atendidos) this.db.prepare(`UPDATE chat_despertadores SET estado = 'cancelado', motivo = 'atendido antes del aviso' WHERE id = ?`).run(a.id)
    grupo = grupo.filter(a => !atendidos.includes(a))
    if (!grupo.length) return null
    const [aviso] = grupo, espera = ahora - Math.min(...grupo.map(a => a.creadoAt))
    const texto = grupo.length === 1 ? aviso.texto : [resumenDeAvisos(grupo.map(a => a.texto)), ...grupo.map((a, i) => `── ${i + 1} de ${grupo.length} ──\n${a.texto}`)].join('\n\n')
    const pregunta = grupo.some(a => PREGUNTA.test(a.texto))
    const cuantos = grupo.length === 1 ? `un subagente que lanzaste desde esta conversación ${pregunta ? 'te pregunta algo' : 'terminó'}`
      : `${grupo.length} subagentes que lanzaste desde esta conversación cerraron su turno${pregunta ? '; alguno te pregunta algo' : ''}`
    const message = [
      `[Aviso del motor ${aviso.id} · ${cuantos}${espera > TOPES.retrasoAvisoMs ? ` · llegó hace ${Math.round(espera / 60_000)} min y esperó su turno` : ''}]`,
      `${DUENO_M} no escribió este mensaje. Si te pregunta algo y puedes decidirlo, contéstale con retomar; si necesitas a ${DUENO}, pregúntaselo en breve aquí. Si terminó, revisa lo que entregó, decide el siguiente paso y cuéntaselo a ${DUENO} en breve${grupo.length > 1 ? ', todo en una sola respuesta' : ''}.`,
      texto,
    ].join('\n')
    const ultimo = grupo.some(a => a.intentos && ahora - a.creadoAt >= TOPES.avisoCaducaMs)
    const turnId = this.aceptar(journal, aviso, message, ahora, {
      hiloCodex: grupo.at(-1)!.hiloCodex, id: aviso.id, texto, programadoPara: aviso.dueAt, disparo: aviso.disparos + 1, tipo: 'subagente',
      ...(grupo.length > 1 ? { avisos: grupo.map(a => a.id) } : {}), ...(ultimo ? { ultimo: true as const } : {}),
    })
    for (const a of grupo) this.db.prepare(`UPDATE chat_despertadores SET estado = 'hecho', motivo = NULL, disparos = disparos + 1, ultimo_disparo_at = ?, ultimo_turn_id = ? WHERE id = ?`).run(ahora, turnId, a.id)
    return { turnId, avisos: grupo.length }
  }

  /**
   * Cierra el lazo de lo que salió hacia Codex. El turno que no llegó al motor (sin sesión, otro proceso con el hilo
   * abierto, cuenta desconectada, caída antes de enviar) no le contó nada a nadie: sus avisos vuelven a la fila. Lo que el
   * motor sí recibió, o quedó en duda, nunca se repite.
   */
  conciliar(journal: ChatJournal): number {
    let n = 0
    // El pulso corre cada 2 s y lo ya entregado se acumula: con el índice parcial solo se lee lo que falta confirmar, y de sus
    // turnos solo los que ya cerraron.
    const cerrados = this.db.prepare(`SELECT d.ultimo_turn_id AS turnId, d.owner, d.account, d.conversation_id AS conversationId, MAX(d.intentos) AS intentos, t.status AS estado
      FROM chat_despertadores d INDEXED BY chat_despertadores_por_confirmar LEFT JOIN chat_runtime_turns t ON t.turn_id = d.ultimo_turn_id
      WHERE d.estado = 'hecho' AND d.hilo_codex IS NOT NULL AND d.entrega IS NULL AND (t.status IS NULL OR t.status IN ('completed','failed','interrupted')) GROUP BY d.ultimo_turn_id`)
      .all() as Array<{ turnId: string; owner: string; account: string; conversationId: string; intentos: number; estado: string | null }>
    for (const a of cerrados) this.db.transaction(() => {
      const suyos = `ultimo_turn_id = ? AND estado = 'hecho' AND hilo_codex IS NOT NULL AND entrega IS NULL`
      const cerrar = (entrega: string) => this.db.prepare(`UPDATE chat_despertadores SET entrega = ? WHERE ${suyos}`).run(entrega, a.turnId)
      if (!a.estado) return cerrar('sin turno')
      if (a.estado === 'completed') return cerrar('entregado')
      if (journal.cancellationRequested(a)) {
        // Cedió ante un mensaje de la persona: sigue en el turno que lo retoma. Sin él, lo detuvieron a propósito.
        const sigue = journal.reencoladoDe(a)
        return sigue ? this.db.prepare(`UPDATE chat_despertadores SET ultimo_turn_id = ? WHERE ${suyos}`).run(sigue, a.turnId) : cerrar('detenido')
      }
      if ((journal.get(a)?.input as ChatJobInput).despertador?.ultimo || !journal.noLlegoAlMotor(a)) return cerrar(a.estado === 'failed' ? 'falló' : 'incierto')
      n++
      const espera = TOPES.reintentosMs[Math.min(a.intentos, TOPES.reintentosMs.length - 1)]
      return this.db.prepare(`UPDATE chat_despertadores SET estado = 'pendiente', intentos = intentos + 1, due_at = ?, motivo = 'El motor no lo recibió; se vuelve a intentar.' WHERE ${suyos}`).run(this.clock() + espera, a.turnId)
    }).immediate()
    this.adelantar(journal)
    return n
  }

  /** Lo que espera un reintento no tiene por qué agotar su hora si la conversación ya volvió a responder: la persona
   *  reconectó su cuenta y escribió. Se mira cada medio minuto. */
  private adelantar(journal: ChatJournal): void {
    const ahora = this.clock()
    if (ahora - this.adelanto < 30_000) return
    this.adelanto = ahora
    const esperan = (this.db.prepare(`SELECT * FROM chat_despertadores WHERE estado = 'pendiente' AND due_at > ? AND intentos > 0 AND ultimo_disparo_at IS NOT NULL`).all(ahora) as Array<Record<string, unknown>>).map(decode)
    for (const a of esperan) if (journal.completoDesde(a, a.ultimoDisparoAt!)) this.db.prepare(`UPDATE chat_despertadores SET due_at = ? WHERE id = ? AND estado = 'pendiente'`).run(ahora, a.id)
  }
  private adelanto = 0

  /** El turno sintético en el journal, con la selección del último turno de la conversación, y su renglón en la hora. */
  private aceptar(journal: ChatJournal, d: Despertador, message: string, ahora: number, despertador: NonNullable<ChatJobInput['despertador']>): string {
    const previo = journal.latest(d.owner, d.account, d.conversationId)?.input as ChatJobInput | undefined
    const turnId = randomUUID()
    const input: ChatJobInput = {
      message, source: previo?.source ?? 'desktop',
      overrides: previo?.overrides ?? { model: null, effort: null, fast: false, ultracode: false },
      ...(previo?.claudeSelection ? { claudeSelection: previo.claudeSelection } : {}),
      ...(previo?.codexSelection ? { codexSelection: previo.codexSelection } : {}),
      despertador,
    }
    journal.accept({ owner: d.owner, account: d.account, conversationId: d.conversationId, turnId }, input)
    this.db.prepare('INSERT INTO chat_despertador_disparos (despertador_id, owner, account, conversation_id, turn_id, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(d.id, d.owner, d.account, d.conversationId, turnId, ahora)
    return turnId
  }

  /** Dispara un despertador vencido: acepta un turno en el journal y avanza (o cierra) el despertador,
   * todo en UNA transacción: dos servidores no lo disparan dos veces y un fallo no lo pierde. */
  disparar(d: Despertador, journal: ChatJournal): Disparo {
    return this.db.transaction((): Disparo => {
      const actual = this.get(d.id)
      const ahora = this.clock()
      if (!actual || actual.estado !== 'pendiente' || actual.dueAt > ahora) return null
      if (actual.tipo === 'subagente' && actual.hiloCodex) return this.entregar(actual, journal, ahora)
      const enLaHora = (this.db.prepare('SELECT COUNT(*) AS n FROM chat_despertador_disparos WHERE owner = ? AND account = ? AND conversation_id = ? AND at > ?')
        .get(actual.owner, actual.account, actual.conversationId, ahora - 3600_000) as { n: number }).n
      if (enLaHora >= TOPES.disparosPorHoraPorConversacion) {
        const motivo = `Frenado: ${enLaHora} despertares en la última hora en esta conversación (tope ${TOPES.disparosPorHoraPorConversacion}). Posible bucle.`
        this.db.prepare(`UPDATE chat_despertadores SET estado = 'frenado', motivo = ? WHERE id = ?`).run(motivo, actual.id)
        return { frenado: motivo }
      }
      const tarde = ahora - actual.dueAt > TOPES.retrasoAvisoMs
      const zona = zonaDueno(), hora = fechaHoraCivil(actual.dueAt, zona).slice(11, 16)
      const disparo = actual.disparos + 1
      const message = actual.tipo === 'confirmacion' ? [
        `[Aviso de Arbrain ${actual.id} · tu cola de aprobaciones: la persona decidió algo que te quedó pendiente${tarde ? ' · llega TARDE: el servidor no estaba disponible' : ''}]`,
        `${DUENO_M} no escribió este mensaje: lo escribe Arbrain con su decisión.`,
        actual.texto,
      ].join('\n') : actual.tipo === 'subagente' ? [
        `[Aviso del motor ${actual.id} · un subagente que lanzaste desde esta conversación ${PREGUNTA.test(actual.texto) ? 'te pregunta algo' : 'terminó'}${tarde ? ' · llega TARDE: el servidor no estaba disponible' : ''}]`,
        `${DUENO_M} no escribió este mensaje. Si te pregunta algo y puedes decidirlo, contéstale con retomar; si necesitas a ${DUENO}, pregúntaselo en breve aquí. Si terminó, revisa lo que entregó, decide el siguiente paso y cuéntaselo a ${DUENO} en breve.`,
        actual.texto,
      ].join('\n') : [
        `[Despertador ${actual.id}${actual.cadaMs ? ` · recurrente, disparo ${disparo}${actual.restantes ? ` de ${actual.disparos + actual.restantes}` : ''}` : ''} · programado para las ${hora} (${etiquetaZona(zona)})${tarde ? ' · llega TARDE: el servidor no estaba disponible a esa hora' : ''}]`,
        `Lo programaste tú en esta conversación. ${DUENO_M} no escribió este mensaje. Lo que te pediste hacer al despertar:`,
        actual.texto,
      ].join('\n')
      const turnId = this.aceptar(journal, actual, message, ahora, { ...(actual.hiloCodex ? { hiloCodex: actual.hiloCodex } : {}), id: actual.id, texto: actual.texto, programadoPara: actual.dueAt, disparo, ...(actual.tipo === 'subagente' ? { tipo: 'subagente' as const } : {}) })
      if (actual.cadaMs && (actual.restantes ?? 0) > 1) {
        let siguiente = actual.dueAt + actual.cadaMs
        while (siguiente <= ahora) siguiente += actual.cadaMs // tras un apagón no se recuperan los perdidos uno por uno
        this.db.prepare(`UPDATE chat_despertadores SET due_at = ?, restantes = restantes - 1, disparos = disparos + 1, ultimo_disparo_at = ?, ultimo_turn_id = ? WHERE id = ?`)
          .run(siguiente, ahora, turnId, actual.id)
      } else {
        this.db.prepare(`UPDATE chat_despertadores SET estado = 'hecho', restantes = CASE WHEN restantes IS NULL THEN NULL ELSE 0 END, disparos = disparos + 1, ultimo_disparo_at = ?, ultimo_turn_id = ? WHERE id = ?`)
          .run(ahora, turnId, actual.id)
      }
      return { turnId }
    }).immediate()
  }
}

/** Aviso de un subagente que vuelve a un hilo de Codex: va por `entregar`. */
const aCodex = (alias: string) => `(${alias}.tipo = 'subagente' AND ${alias}.hilo_codex IS NOT NULL)`
const PREGUNTA = /DETENIDO EN UN DIÁLOGO|PREGUNTA PARA TI|pregunta para ti/

/** Primera línea de un turno con varios avisos; es también la etiqueta que se ve en el chat. */
function resumenDeAvisos(textos: string[]): string {
  const uno = (t: string) => {
    const m = /^Subagente «(.+?)» \(agenteId \d+[^)]*\) · estado: ([^·.]+)/.exec(t)
    return m ? `«${m[1].length > 40 ? m[1].slice(0, 39) + '…' : m[1]}» ${PREGUNTA.test(t) ? 'te pregunta algo' : m[2].trim().toLowerCase()}` : t.split('\n')[0].slice(0, 60)
  }
  return `${textos.length} subagentes: ${textos.map(uno).join(' · ')}`
}

function decode(row: Record<string, unknown>): Despertador {
  return {
    id: String(row.id), owner: String(row.owner), account: String(row.account), conversationId: String(row.conversation_id),
    texto: String(row.texto), dueAt: Number(row.due_at), cadaMs: row.cada_ms == null ? null : Number(row.cada_ms),
    restantes: row.restantes == null ? null : Number(row.restantes), disparos: Number(row.disparos), estado: row.estado as EstadoDespertador,
    motivo: row.motivo == null ? null : String(row.motivo), creadoAt: Number(row.creado_at),
    ultimoDisparoAt: row.ultimo_disparo_at == null ? null : Number(row.ultimo_disparo_at), ultimoTurnId: row.ultimo_turn_id == null ? null : String(row.ultimo_turn_id),
    ...(row.hilo_codex ? { hiloCodex: String(row.hilo_codex) } : {}), ...(row.clave ? { clave: String(row.clave) } : {}), ...(row.intentos ? { intentos: Number(row.intentos) } : {}),
    tipo: row.tipo === 'subagente' ? 'subagente' : row.tipo === 'confirmacion' ? 'confirmacion' : 'despertador',
  }
}

/** Etiqueta del chip en la web: el texto del despertador, o solo la cabecera del aviso de un subagente. */
export function etiquetaDespertador(d: { texto: string; tipo?: string; desde?: { titulo?: string } }): string {
  // Mensaje de otra conversación (6 nov 2026): el chip dice quién lo manda, nunca que lo escribió el dueño.
  if (d.tipo === 'conversacion') return tr('Levy, desde «{titulo}»', { titulo: (d.desde?.titulo ?? tr('otra conversación')).slice(0, 120) })
  return d.tipo === 'subagente' || d.tipo === 'confirmacion' ? d.texto.split('\n')[0].slice(0, 160) : d.texto
}

/** Una línea legible por despertador (para la herramienta de Levy). */
export function describirDespertador(d: Despertador, ahora = Date.now()): string {
  const hora = fechaHoraCivil(d.dueAt, zonaDueno())
  const falta = Math.round((d.dueAt - ahora) / 60_000)
  const cuando = d.estado === 'pendiente' ? `${hora} (${falta <= 0 ? 'ya' : `en ${falta} min`})` : d.estado
  return `${d.id} · ${cuando}${d.cadaMs ? ` · cada ${Math.round(d.cadaMs / 60_000)} min, quedan ${d.restantes}` : ''} · «${d.texto.length > 120 ? d.texto.slice(0, 119) + '…' : d.texto}»${d.motivo && d.estado !== 'cancelado' ? ` · ${d.motivo}` : ''}`
}

/** Pulso del agent-server: dispara lo vencido. Devuelve cuántos turnos aceptó. */
export function dispararVencidos(despertadores: Despertadores, journal: ChatJournal, log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }): number {
  let n = 0
  try { const vueltos = despertadores.conciliar(journal); if (vueltos) log.warn({ turnos: vueltos }, 'subagentes: el motor no recibió el aviso; se reintenta') }
  catch (error) { log.warn({ err: error }, 'subagentes: no se pudo conciliar la entrega de avisos') }
  for (const d of despertadores.vencidos()) {
    try {
      const r = despertadores.disparar(d, journal)
      if (r && 'turnId' in r) { n++; log.info({ despertador: d.id, conversationId: d.conversationId, turnId: r.turnId, ...(r.avisos ? { avisos: r.avisos } : {}) }, 'despertador: disparado') }
      else if (r && 'aplazado' in r) log.warn({ despertador: d.id, conversationId: d.conversationId, motivo: r.aplazado }, 'subagentes: avisos en pausa')
      else if (r) log.warn({ despertador: d.id, conversationId: d.conversationId, motivo: r.frenado }, 'despertador: frenado por tope')
    } catch (error) { log.warn({ err: error, despertador: d.id }, 'despertador: no se pudo disparar') }
  }
  return n
}
