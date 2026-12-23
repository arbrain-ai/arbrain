import type Database from 'better-sqlite3'
import { extracto, leerEntrega, sellar, sensible } from './entrega-privada.js'
import { createHash, randomUUID } from 'node:crypto'
import type { Subagente, SubagenteOrigen } from '../cabina/cuerpo.js'
import type { ChatJobInput } from './chat-job.js'
import type { ChatJournal, TurnIdentity, TurnRecord } from './journal.js'
import type { ResultadoCompactacion } from './codex-compact.js'
import { enmarcar, neutralizarEtiquetas, plegar } from './continuidad.js'
import { hibridoActivo } from './compactacion-hibrida.js'
import { esEdicionCliente } from '../edicion.js'

export const ACCION = 'cabina_compactar_y_retomar'
const breve = { type: 'string', maxLength: 320 }
export const herramientaRelevo = {
  name: ACCION,
  description: 'Solo por pedido explícito. Para entregas sin archivo pide una sola línea Resultado: de hasta 240 caracteres. Termina tu respuesta normal. Tras entregarla, Arbrain compactará y te retomará aquí una vez con las entregas indicadas. Sin secretos, razonamiento ni transcripciones. Archivo relativo al cwd del agente. Usa tareas vacías para continuar sin agente.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['objetivo', 'acuerdos', 'restricciones', 'tareas'],
    properties: { objetivo: breve, acuerdos: breve, restricciones: breve,
      tareas: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false,
        required: ['agenteId'], properties: { agenteId: { type: 'integer' }, archivo: breve } } } } },
}
export interface Paso { soloEntrega?: true; origen: string; fase: 'compactar' | 'retomar' }
export interface Entrega { id: number; creado: string; turno?: number; actividad: number | null; estado: 'lista' | 'error' | 'pregunta' }
interface Tarea { clave: string; agenteId: number; archivo?: string; sello?: ReturnType<typeof sellar>; cwd: string }
interface Nota { objetivo: string; acuerdos: string; restricciones: string; tareas: Tarea[] }
interface Fila {
  origen: string; hilo: string; nota: string; vence: number; siguiente: number
  compacto: string | null; retorno: string | null; intentos: number
}
const hash = (...xs: unknown[]) => createHash('sha256').update(JSON.stringify(xs)).digest('hex')
/** Un turno de un encargo de un hilo: la identidad con la que se reserva, se avisa y se deduplica. */
export const clave = (o: SubagenteOrigen, s: Pick<Entrega,'id' | 'creado' | 'turno'>) =>
  hash(o.owner, o.account, o.conversationId, o.hiloCodex, s.id, s.creado, s.turno)
/** Los turnos que todavía esperan a Levy. Un encargo que él (o la persona, en el Taller) ya cerró, o que retomó con un turno
 * nuevo, está atendido: si su aviso no había salido, sobra. `fin` = lo cerró el sistema, nadie lo vio. */
export const turnosVigentes = (registro: Subagente[]) => new Set(registro.flatMap(s =>
  s.avisarA?.hiloCodex && (!s.cerrado || s.fin) ? [clave(s.avisarA,s)] : []))
/** Un encargo que cierra durante el relevo del servidor (entre el proceso anterior y la primera pasada) cuenta como en curso. */
const GRACIA_FRONTERA_MS = 2 * 60_000
const fin = (t: TurnRecord) => ['completed', 'failed', 'interrupted'].includes(t.status)
const estado = (t: TurnRecord) => {
  const s = t.snapshot as { state?: unknown } | null
  return (s?.state ?? s ?? {}) as { text?: string; compactacion?: ResultadoCompactacion; reintentable?: boolean }
}
export function habilitado(account: string) {
  return (account === 'codex' || account === 'yt') && !esEdicionCliente() && hibridoActivo('codex')
    && process.env.ARBRAIN_RELEVO_CODEX !== '0' && process.env.ARBRAIN_SEMILLA_CANAL !== 'usuario'
}
function campo(v: unknown) {
  if (typeof v !== 'string' || v.length > 320 || sensible(v)) throw new Error('Usa notas breves, sin secretos ni trazas.')
  return v.trim()
}
function validar(raw: unknown, t: TurnRecord, registro: Subagente[]): Nota {
  const p = raw as Record<string,unknown>
  if (!p || Object.keys(p).some(k => !Object.hasOwn(herramientaRelevo.inputSchema.properties,k))
      || !Array.isArray(p.tareas) || p.tareas.length > 4 || !campo(p.objetivo)) throw new Error('Relevo inválido.')
  if (p.tareas.length && process.env.ARBRAIN_AVISO_SUBAGENTES === '0') throw new Error('El vigía de entregas está apagado.')
  const tareas = p.tareas.map(x => {
    if (!x || !Number.isSafeInteger(x.agenteId) || Object.keys(x).some(k => !['agenteId','archivo'].includes(k))) throw new Error('Tarea inválida.')
    const candidatos = registro.filter(s => s.id === x.agenteId && !s.cerrado && (s.motor || s.modo === 'sin-pantalla') &&
      s.avisarA?.owner === t.owner && s.avisarA.account === t.account && s.avisarA.conversationId === t.conversationId && s.avisarA.hiloCodex === t.nativeThreadId)
    if (candidatos.length !== 1) throw new Error('No hay un encargo inequívoco de este hilo.')
    const s = candidatos[0]
    const archivo = x.archivo === undefined ? undefined : campo(x.archivo)
    const sello = archivo === undefined ? undefined : sellar(s.cwd,archivo)
    return { clave: clave(s.avisarA!, s), agenteId: s.id, cwd: archivo ? s.cwd : '', archivo, sello }
  })
  if (new Set(tareas.map(t => t.clave)).size !== tareas.length) throw new Error('Encargo repetido.')
  return { objetivo: campo(p.objetivo), acuerdos: campo(p.acuerdos), restricciones: campo(p.restricciones), tareas }
}

/** El pulso y el corredor pueden vivir en procesos distintos. Nunca se confía en ids de hilo del modelo.
 * El journal conserva la evidencia nativa. Aquí solo quedan referencias y la nota hasta el cierre. */
export class Relevos {
  constructor(private db: Database.Database, private journal: ChatJournal, private ahora: () => number) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_relevos (
        origen TEXT PRIMARY KEY REFERENCES chat_runtime_turns(turn_id), hilo TEXT NOT NULL,
        nota TEXT, vence INTEGER NOT NULL, siguiente INTEGER NOT NULL DEFAULT 0,
        compacto TEXT, retorno TEXT, intentos INTEGER NOT NULL DEFAULT 0, cierre TEXT
      );
      CREATE INDEX IF NOT EXISTS chat_relevos_pendientes ON chat_relevos(siguiente) WHERE cierre IS NULL;
      CREATE TABLE IF NOT EXISTS chat_avisos_codex (
        clave TEXT NOT NULL, evento TEXT NOT NULL, PRIMARY KEY(clave,evento)
      );
      CREATE TABLE IF NOT EXISTS chat_retorno_anteriores (clave TEXT PRIMARY KEY, en INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_relevo_entregas (
        clave TEXT PRIMARY KEY, origen TEXT NOT NULL, con_archivo INTEGER NOT NULL, aviso TEXT, estado TEXT, evento TEXT
      );
      CREATE INDEX IF NOT EXISTS chat_relevo_origen ON chat_relevo_entregas(origen);
    `)
  }

  private fila(origen: string) {
    return this.db.prepare('SELECT * FROM chat_relevos WHERE origen=? AND cierre IS NULL').get(origen) as Fila | undefined
  }
  detener(o: SubagenteOrigen, sub: Subagente) {
    const r = this.db.prepare('SELECT origen FROM chat_relevo_entregas WHERE clave=?').get(clave(o,sub)) as {origen:string} | undefined
    if (r) this.invalidar({...o,turnId:r.origen})
  }
  // La reserva gana al aviso normal hasta que termine el turno que delega.
  reservado(o: SubagenteOrigen, sub: Subagente) {
    return !!this.db.prepare('SELECT 1 FROM chat_relevo_entregas WHERE clave=?').get(clave(o,sub))
  }
  delegando(o: SubagenteOrigen) {
    if (!o.turnoOrigen) return false
    return !!this.db.prepare(`SELECT 1 FROM chat_runtime_turns WHERE turn_id=? AND owner=? AND account=? AND conversation_id=?
      AND native_thread_id=? AND status NOT IN ('completed','failed','interrupted')`)
      .get(o.turnoOrigen,o.owner,o.account,o.conversationId,o.hiloCodex)
  }
  avisarUnaVez(o: SubagenteOrigen, sub: Subagente, evento: unknown, avisar: (clave: string) => void) {
    // El despertador usa la misma conexión. La marca y el aviso se confirman juntos.
    return this.db.transaction(() => {
      if (this.reservado(o,sub) || this.delegando(o)) return false
      const k = clave(o,sub)
      if (!this.db.prepare('INSERT OR IGNORE INTO chat_avisos_codex VALUES (?,?)').run(k,hash(evento)).changes) return false
      avisar(k)
      return true
    }).immediate()
  }
  /**
   * ¿Vuelve solo un encargo que la versión anterior marcó `soloOrigen`? Entonces el silencio era el default y nadie lo había
   * pedido. Vuelve si su turno sigue en curso o cierra con el retorno ya encendido. La primera pasada fija esa frontera y
   * deja anotado lo que ya había terminado: ni un reinicio ni un archivo con fecha nueva lo convierten después en aviso.
   */
  heredado(o: SubagenteOrigen, sub: Subagente, fin: number | null): boolean {
    const leer = (k: string) => (this.db.prepare('SELECT en FROM chat_retorno_anteriores WHERE clave=?').get(k) as {en:number} | undefined)?.en
    const anotar = (k: string, en: number) => this.db.prepare('INSERT OR IGNORE INTO chat_retorno_anteriores VALUES (?,?)').run(k,en)
    if (leer('frontera') === undefined) anotar('frontera',this.ahora()-GRACIA_FRONTERA_MS)
    const k = clave(o,sub)
    if (leer(k) !== undefined) return false
    if (fin === null || fin > leer('frontera')!) return true
    anotar(k,this.ahora())
    return false
  }
  /** El aviso ordinario que todavía no sale cede ante un relevo pedido después: la entrega llegará una vez, ya compactado. */
  private retirarAviso(k: string) {
    try {
      const pendiente = this.db.prepare("UPDATE chat_despertadores SET estado='cancelado', motivo='lo tomó el relevo' WHERE clave=? AND estado='pendiente'").run(k).changes
      if (pendiente) this.db.prepare('DELETE FROM chat_avisos_codex WHERE clave=?').run(k)
      return pendiente > 0
    } catch { return false } // base de una versión sin esa columna: ya salió
  }
  /** El vigía aparta únicamente la generación reservada para esta entrega. */
  espera(o: SubagenteOrigen, sub: Subagente) {
    return !!this.db.prepare(`SELECT 1 FROM chat_relevo_entregas e JOIN chat_relevos r USING(origen)
      WHERE clave=? AND evento IS NULL AND cierre IS NULL`).get(clave(o,sub))
  }
  recibir(o: SubagenteOrigen, e: Entrega, texto: string) {
    return this.db.transaction(() => {
      const k = clave(o,e)
      const r = this.db.prepare(`SELECT r.origen,r.nota FROM chat_relevo_entregas e JOIN chat_relevos r USING(origen)
        WHERE e.clave=? AND evento IS NULL AND cierre IS NULL`).get(k) as Fila | undefined
      if (!r) return false
      const nota = JSON.parse(r.nota) as Nota
      const t = nota.tareas.find(x => x.clave === k)
      if (!t) return false
      if (t.archivo && e.estado === 'lista' && t.sello) {
        try { t.sello = sellar(t.cwd,t.archivo,t.sello) }
        catch { delete t.sello }
        this.db.prepare('UPDATE chat_relevos SET nota=? WHERE origen=?').run(JSON.stringify(nota),r.origen)
      }
      return this.db.prepare(`UPDATE chat_relevo_entregas SET aviso=?,estado=?,evento=? WHERE clave=? AND evento IS NULL`)
        .run(t.archivo || e.estado === 'error' ? null : extracto(texto),e.estado,hash(e.actividad),k).changes === 1
    }).immediate()
  }
  pedir(id: TurnIdentity, raw: unknown, registro: Subagente[]) {
    return this.db.transaction(() => {
      const t = this.journal.get(id)
      if (!t || !habilitado(t.account) || t.status !== 'running' || !t.nativeThreadId || !t.nativeTurnId ||
          this.journal.cancellationRequested(t) || this.journal.humanoEsperando(t)) throw new Error('El turno ya no admite relevo.')
      const i = t.input as ChatJobInput
      if (!i.codexSelection || i.relevo || i.despertador || i.spontaneous || i.deliveryTarget || i.liveWorkspace || i.editOriginalText ||
          i.message.trimStart().startsWith('/')) throw new Error('Se requiere un turno humano normal.')
      const nota = validar(raw,t,registro)
      if (this.fila(id.turnId)) throw new Error('Este turno ya tiene relevo.')
      this.db.prepare('INSERT INTO chat_relevos(origen,hilo,nota,vence) VALUES (?,?,?,?)')
        .run(t.turnId,t.nativeThreadId,JSON.stringify(nota),this.ahora()+8*86400_000)
      for (const x of nota.tareas) {
        if (this.db.prepare('SELECT 1 FROM chat_avisos_codex WHERE clave=?').get(x.clave) && !this.retirarAviso(x.clave)) throw new Error('Ya se envió el aviso ordinario.')
        this.db.prepare('INSERT INTO chat_relevo_entregas(clave,origen,con_archivo) VALUES (?,?,?)').run(x.clave,t.turnId,Number(!!x.archivo))
      }
      return 'Relevo reservado. Termina tu respuesta normal ahora. Sin esperas, sin otro aviso ni /compact.'
    }).immediate()
  }
  cerrar(origen: string, motivo: string) {
    this.db.transaction(() => {
      this.db.prepare('UPDATE chat_relevos SET cierre=?, nota=NULL WHERE origen=? AND cierre IS NULL').run(motivo,origen)
      this.db.prepare('UPDATE chat_relevo_entregas SET aviso=NULL WHERE origen=?').run(origen)
    }).immediate()
  }
  /** También se aplica a Stop sobre el turno ya entregado mientras se espera fuera del chat. */
  invalidar(id: TurnIdentity, nuevoMensaje = false, input?: unknown) {
    const humano = input as Partial<ChatJobInput> | undefined
    const cancelar = humano?.editTurnId || humano?.editOriginalText || /^\/stop(?:\s|$)/i.test(humano?.message ?? '')
    const filas = this.db.prepare(`SELECT r.* FROM chat_relevos r JOIN chat_runtime_turns t ON t.turn_id=r.origen
      WHERE t.owner=? AND t.account=? AND t.conversation_id=? AND r.cierre IS NULL
      AND (? OR ? IN (r.origen,r.compacto,r.retorno))`).all(id.owner,id.account,id.conversationId,+nuevoMensaje,id.turnId) as Fila[]
    for (const r of filas) {
      const paso = r.retorno ?? r.compacto
      const actual = paso && this.journal.get({ ...id, turnId: paso })
      // Un mensaje invalida el compacto y el plan de continuación, pero los encargos
      // ya pedidos conservan una entrega. Nunca repetir una vuelta enviada al motor.
      if (nuevoMensaje && !cancelar && JSON.parse(r.nota).tareas.length && (!r.retorno || (actual && ['queued','dispatching'].includes(actual.status)))) {
        this.db.prepare(`UPDATE chat_relevos SET compacto=NULL, retorno=NULL, siguiente=0,
          nota=json_set(nota,'$.soloEntrega',1) WHERE origen=?`).run(r.origen)
      } else this.cerrar(r.origen,'cancelado')
      if (!paso || paso === id.turnId) continue
      if (actual && !fin(actual)) this.journal.requestCancellation(actual)
    }
  }

  private entregada(origen: string) {
    return !!this.db.prepare('SELECT 1 FROM chat_runtime_delivery WHERE turn_id=? AND delivered_at IS NOT NULL').get(origen)
  }
  private confirmada(t: TurnRecord, hilo: string) {
    const c = estado(t).compactacion, e = c?.evidencia
    return t.status === 'completed' && c?.threadId === hilo && !!c.turnId && !!e?.aceptada && e.turnoIniciado &&
      e.itemCompletado && e.turnoCompletado === 'completed' && !c.error
  }
  private listo(r: Fila) {
    return !this.db.prepare('SELECT 1 FROM chat_relevo_entregas WHERE origen=? AND evento IS NULL').get(r.origen)
  }
  /** El pulso no toma el candado de ejecución. Solo publica trabajos sintéticos con la selección congelada. */
  pulso(lector: (origen: string) => boolean) {
    const ids = this.db.prepare('SELECT origen FROM chat_relevos WHERE cierre IS NULL AND siguiente<=?').all(this.ahora()) as {origen:string}[]
    let n = 0
    for (const {origen} of ids) this.db.transaction(() => {
      const r = this.fila(origen)
      if (!r || r.siguiente > this.ahora()) return
      const id = this.db.prepare('SELECT owner,account,conversation_id AS conversationId,turn_id AS turnId FROM chat_runtime_turns WHERE turn_id=?').get(origen) as TurnIdentity
      if (!habilitado(id.account) || r.vence <= this.ahora()) return this.invalidar(id)
      // Mientras se espera el aviso no volver a decodificar un snapshot grande cada dos segundos.
      if (!this.entregada(origen)) return
      if (r.retorno) {
        const vuelta = this.journal.get({...id,turnId:r.retorno})!
        if (fin(vuelta)) this.cerrar(origen,vuelta.status)
        return
      }
      const soloEntrega = !!JSON.parse(r.nota).soloEntrega
      if (soloEntrega) {
        if (!this.listo(r)) return
        const ultimo = this.db.prepare(`SELECT turn_id FROM chat_runtime_turns WHERE owner=? AND account=? AND conversation_id=?
          AND json_extract(input_json,'$.relevo') IS NULL AND json_extract(input_json,'$.despertador') IS NULL
          AND json_extract(input_json,'$.spontaneous') IS NULL ORDER BY rowid DESC LIMIT 1`)
          .get(id.owner,id.account,id.conversationId) as {turn_id:string}
        if (!ultimo || !this.entregada(ultimo.turn_id) || lector(ultimo.turn_id)) return
      }
      if (r.compacto) {
        const c = this.journal.get({...id,turnId:r.compacto})!
        if (!fin(c)) return
        if (!this.confirmada(c,r.hilo)) {
          if (r.intentos < 2 && (estado(c).compactacion?.veredicto === 'rechazada' || estado(c).reintentable))
            this.db.prepare('UPDATE chat_relevos SET compacto=NULL,siguiente=? WHERE origen=?').run(this.ahora()+5000,origen)
          else this.cerrar(origen,'sin confirmación nativa')
          return
        }
        if (!this.listo(r)) return
      }
      if (lector(origen) || this.journal.waitsBehindAnother(id) || this.journal.humanoEsperando(id)) return
      const t = this.journal.get(id)!
      if (t.status !== 'completed' || !estado(t).text?.trim() || t.nativeThreadId !== r.hilo)
        return this.cerrar(origen,'sin respuesta')
      const fase = soloEntrega || r.compacto ? 'retomar' : 'compactar'
      const anterior = t.input as ChatJobInput
      const input: ChatJobInput = { message: fase === 'retomar' ? 'Continuación de Levy' : 'Compactación interna',
        source: anterior.source, overrides: anterior.overrides, codexSelection: anterior.codexSelection,
        effort: anterior.effort, relevo: { origen, fase, ...(soloEntrega ? { soloEntrega: true } : {}) } }
      const turnId = randomUUID()
      this.journal.accept({...t,turnId},input)
      this.db.prepare(fase === 'compactar'
        ? 'UPDATE chat_relevos SET compacto=?,intentos=intentos+1 WHERE origen=?'
        : 'UPDATE chat_relevos SET retorno=? WHERE origen=?').run(turnId,origen)
      n++
    }).immediate()
    return n
  }

  vigente(t: TurnRecord, sesion: string | undefined) {
    const p = (t.input as ChatJobInput).relevo!
    const r = this.fila(p.origen)
    if (!r || !habilitado(t.account) || r.vence <= this.ahora() || r.hilo !== sesion ||
        (p.fase === 'compactar' ? r.compacto : r.retorno) !== t.turnId ||
        this.journal.humanoEsperando(t) || this.journal.cancellationRequested(t)) return false
    const original = this.journal.get({...t,turnId:r.origen})
    if (original?.nativeThreadId !== sesion || original?.status !== 'completed' || !this.entregada(r.origen)) return false
    if (p.fase === 'compactar') return true
    if (p.soloEntrega) return !r.compacto && !!JSON.parse(r.nota).soloEntrega && this.listo(r)
    const c = r.compacto && this.journal.get({...t,turnId:r.compacto})
    return !!c && this.confirmada(c,r.hilo) && this.listo(r)
  }

  frontera(p: Paso) { return this.fila(p.origen)?.compacto }

  contexto(t: TurnRecord, turnoCompactado: string | null) {
    const r = this.fila((t.input as ChatJobInput).relevo!.origen)
    if (!r || r.retorno !== t.turnId || r.compacto !== turnoCompactado) return null
    const nota = JSON.parse(r.nota) as Nota
    const tareas = nota.tareas.map(x => {
      const e = this.db.prepare('SELECT estado,aviso FROM chat_relevo_entregas WHERE clave=? AND origen=? AND evento IS NOT NULL')
        .get(x.clave,r.origen) as { estado: Entrega['estado']; aviso: string | null } | undefined
      if (!e) return null
      if (x.archivo && e.estado === 'lista') {
        const contenido = leerEntrega(x.cwd,x.archivo,x.sello)
        return { agenteId: x.agenteId, estado: contenido ? 'lista' : 'ilegible', contenido }
      }
      return { agenteId: x.agenteId, estado: e.estado, aviso: x.archivo || !e.aviso ? null : extracto(e.aviso) }
    })
    if (tareas.includes(null)) return null
    return neutralizarEtiquetas(enmarcar(plegar(JSON.stringify({objetivo:nota.objetivo, acuerdos:nota.acuerdos, restricciones:nota.restricciones,tareas}))))
  }
}
