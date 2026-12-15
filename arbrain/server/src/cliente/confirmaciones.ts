/**
 * Confirmación humana nativa (AUDITORIA I8; contrato §6). En la edición cliente, lo que envía, paga, borra o publica
 * no se ejecuta con la palabra del modelo: crea una confirmación pendiente que solo resuelve un clic de la persona en
 * la app (`POST /confirmaciones/resolver` con el secreto que solo tiene la app, cliente/secreto.ts).
 *
 * El estado vive en la base del daemon (tabla `confirmaciones`): lo consultan la guardia de agentes (mismo proceso) y
 * el servidor MCP de manos (otro proceso, por HTTP). El modelo puede crear pendientes y leer su estado; nunca aprobar.
 *
 * Contrato v3 (red team C2, 11 oct 2026): nadie fuera del daemon escribe el texto que ve la persona. La guardia crea las
 * suyas con el comando LITERAL que interceptó; por HTTP (`/confirmaciones/pedir`, lo usa manos) solo se manda la acción
 * estructurada (`herramienta` + `partes`) y el daemon calcula el literal y la huella. Las huellas llevan el espacio de
 * su origen (`agente:`, `cron:`, `manos:`): una aprobación creada por un camino nunca la consume otro.
 */
import { createHash, randomBytes } from 'node:crypto'
import type Database from 'better-sqlite3'
import { avisoPatron, botonConsecuencia, frasePatron } from './frase-humana.js'
import { venceSegunTexto, type MotivoCaducidad } from '../autonomia/caducidad.js'
import { tr, trMarca } from '../i18n/tr.js'

export type CategoriaConfirmacion = 'enviar' | 'pagar' | 'borrar' | 'publicar' | 'otra'
/**
 * `corriendo` y `corrida` son solo de «Córrelo tú» (tipo `manos`): la persona apretó el botón y el comando corre en su
 * terminal visible; al terminar queda `corrida` con su salida, que vuelve al agente.
 */
/**
 * `en_cola` (cola de aprobaciones, 27 oct 2026, ronda 2; Duet: «completes remaining tasks and requests approval
 * later»): nadie la está esperando. El turno ya siguió con lo demás; la persona la ve en su cola y, cuando decide, el
 * daemon se lo dice al agente en su conversación (`alRetomar`). Vencer NUNCA es «sí»: una pendiente sin respuesta pasa
 * a la cola, no se ejecuta.
 */
/**
 * 14 dic 2026 (auditoría del regulador): `sin_ejecutar` = la persona dijo SÍ y el agente que preguntó ya no está; un sí
 * nunca caduca, queda en el resumen de decisiones hasta que Levy lo ejecute o lo cierre. `hecha` y `obsoleta` = cerrada
 * por Levy con su evidencia o su motivo (`cli.ts cerrar`): lo que se ejecutó por otra vía deja de verse como vencido.
 */
export type EstadoConfirmacion = 'pendiente' | 'en_cola' | 'permitida' | 'rechazada' | 'vencida' | 'usada' | 'corriendo' | 'corrida' | 'sin_ejecutar' | 'hecha' | 'obsoleta'
/**
 * Botón Play (27 oct 2026): `permiso` = la tarjeta de siempre (Una vez · Siempre este patrón · No); `manos` = «Córrelo
 * tú»: el agente no puede correrlo (sudo, iniciar sesión) y la persona lo corre ella misma en una terminal visible.
 */
export type TipoConfirmacion = 'permiso' | 'manos' | 'decision'
/**
 * Respuesta de la bandeja de decisiones (autonomía v2, 3 nov 2026): Sí, No u Otro (con lo que la persona quiere en su
 * lugar). «Otro» nunca ejecuta lo que se pidió: queda `rechazada` y su comentario viaja al agente.
 */
export type RespuestaDecision = 'si' | 'no' | 'otro'
export type AlcanceConfirmacion = 'una' | 'siempre'
export type OrigenConfirmacion = 'agente' | 'manos' | 'cron'
/** Quién creó la pendiente: la guardia del daemon (acción interceptada) o una petición HTTP con el pase de agente. */
export type CreadaPor = 'guardia' | 'peticion'

export interface Confirmacion {
  id: string
  estado: EstadoConfirmacion
  categoria: CategoriaConfirmacion
  origen: OrigenConfirmacion
  resumen: string
  detalle?: string
  herramienta?: string
  /** Lo que de verdad se va a ejecutar, tal cual (comando, ruta y contenido, o la acción de manos en JSON). */
  literal?: string
  /** Señales para la persona («usa internet», «decodifica texto»…). */
  avisos?: string[]
  creadaPor: CreadaPor
  creada: number
  expira: number
  resuelta?: number
  /** Botón Play: qué tarjeta es (sin campo en bases viejas: `permiso`). */
  tipo: TipoConfirmacion
  /** Qué hará, en palabras para alguien que no es técnico (lo calcula el daemon del literal, `frase-humana.ts`). */
  frase?: string
  /** Patrón que se guardaría con «Siempre este patrón» (sin campo: no se ofrece). */
  patron?: string
  /** Lo que la persona escribió junto a su sí o su no; viaja al agente. */
  comentario?: string
  /** Cómo aprobó: una vez o «Siempre este patrón». */
  alcance?: AlcanceConfirmacion
  /** «Córrelo tú»: terminal del motor donde corre y, al terminar, su salida (recortada) y código. */
  terminal?: number
  salida?: string
  codigo?: number
  /** Sesión del CLI que la pidió (para pintarla en su hilo). */
  sesion?: string
  /** Conversación de la app que la pidió (id): su cola se pinta en ese hilo y ahí vuelve la decisión. */
  conversacion?: string
  /** Desde cuándo está en la cola (nadie la espera; al decidir, se le avisa al agente). */
  enColaDesde?: number
  /** «Siempre este patrón» dicho para la persona («Permitir siempre las pruebas de tus proyectos»). */
  patronFrase?: string
  /** Lo que conviene saber antes de elegir «Permitir siempre» (la regla de la memoria vale también tras leer afuera). */
  patronAviso?: string
  /** En acciones del freno, el botón del sí dice la consecuencia («Borrar 14 archivos»). */
  botonSi?: string
  /** Bandeja (autonomía v2): título corto de la decisión, lo que Levy recomienda y por qué, y qué contestó la persona. */
  titulo?: string
  recomendacion?: string
  recomienda?: 'si' | 'no'
  respuesta?: RespuestaDecision
  /** Veces que una decisión aprobada ya autorizó una acción de manos (tope `USOS_DECISION`). */
  usos?: number
  /** A quién va (contactar): agrupa sus tarjetas en una sola en la bandeja (4 nov 2026). */
  persona?: string
  /** Vista previa (ruta absoluta de una imagen local; la web la sirve por /api/local-image): la miniatura de lo que se publica. */
  imagen?: string
  /** El órgano del negocio que toca (mapa v16, 14 nov 2026): la tarjeta aparece sobre ese órgano del mapa (`ORGANOS_TARJETA`). */
  organo?: OrganoTarjeta
  /** Cerrada por Levy (14 dic 2026): la evidencia de que se hizo, o el motivo por el que ya no aplica, y cuándo. */
  cierre?: string
  cerrada?: number
}

/**
 * Los órganos del mapa del negocio (los mismos de `features/negocio/pulso.ts` en la web). Una tarjeta DECLARA cuál toca
 * (`--organo` al subirla); el mapa la pinta sobre ese órgano, sin adivinar por palabras.
 */
export const ORGANOS_TARJETA = ['marketing', 'venta', 'comprador', 'entrega', 'finanzas', 'sistemas'] as const
export type OrganoTarjeta = (typeof ORGANOS_TARJETA)[number]
export const organoValido = (x: unknown): OrganoTarjeta | null => (typeof x === 'string' && (ORGANOS_TARJETA as readonly string[]).includes(x) ? x as OrganoTarjeta : null)

/** Conversación de la app donde vive el turno (la misma forma que un despertador). */
export interface ConversacionConfirmacion { owner: string; account: string; conversationId: string }

export interface PedidoConfirmacion {
  origen: OrigenConfirmacion
  categoria: CategoriaConfirmacion
  resumen: string
  detalle?: string
  herramienta?: string
  literal?: string
  avisos?: string[]
  creadaPor?: CreadaPor
  /** Identifica la acción exacta: una aprobación solo vale para la misma acción, una vez. */
  huella: string
  tipo?: TipoConfirmacion
  frase?: string
  patron?: string
  sesion?: string
  conversacion?: ConversacionConfirmacion
  titulo?: string
  recomendacion?: string
  recomienda?: 'si' | 'no'
  /** Nadie la espera en el momento (decisiones de Levy): nace en la cola de la persona. */
  enCola?: boolean
  /**
   * Una decisión atada a una hora («hoy a la 1 pm», 3 nov 2026): a partir de este instante (ms) ya no aplica y vence sola
   * (`vencida`: nunca se ejecuta, queda en el historial). Nunca alarga la vida de la cola.
   */
  expira?: number
  /** A quién va, si Levy lo dice (`--persona`); si no, la bandeja lo saca del título. */
  persona?: string
  /** Vista previa: ruta absoluta de una imagen (png, jpg, webp). Otra cosa se ignora. */
  imagen?: string
  /** El órgano que toca (uno de `ORGANOS_TARJETA`); otra cosa se ignora. */
  organo?: string
}

/** El límite pedido, si es un instante futuro y no pasa del tope de su vida normal; si no, null (rige la vida normal). */
export function limiteDe(pedido: unknown, ahora: number, tope: number): number | null {
  return typeof pedido === 'number' && Number.isFinite(pedido) && pedido > ahora ? Math.min(pedido, tope) : null
}

/** Lo que acompaña una decisión de la app (tarjeta del hilo). */
export interface ExtrasDecision { comentario?: unknown; alcance?: unknown }

/** Cuántas acciones de manos puede autorizar una decisión aprobada en la bandeja (y por cuánto tiempo). */
export const USOS_DECISION = 5

/** Lo más largo que viaja de un comentario de la persona y de la salida de «Córrelo tú». */
export const COMENTARIO_MAX = 500
export const SALIDA_MAX = 4000

/** Vida de una pendiente sin respuesta y de una aprobación sin usar. */
export const VIDA_PENDIENTE_MS = 10 * 60_000
export const VIDA_APROBACION_MS = 10 * 60_000
/** Lo más que se vigila una corrida de «Córrelo tú» (la persona escribe su contraseña o inicia sesión en el navegador). */
export const VIDA_CORRIDA_MS = 10 * 60_000
/**
 * Cuánto vive una confirmación en la cola sin respuesta (después queda `vencida`: nunca se ejecuta). Tope general de la
 * caducidad por sentido (4 nov 2026: era una semana; lo que nadie tocó en 48 h ya no aplica). Ver `autonomia/caducidad.ts`.
 */
export const VIDA_COLA_MS = 48 * 60 * 60_000
/**
 * Las de manos: su encargo dura segundos o minutos y al terminar las caduca (`caducarTarjetas`). Esta es la red por si el
 * fin del encargo no llegó (el proceso murió, o la tarjeta nació antes de que existiera ese aviso).
 */
export const VIDA_COLA_MANOS_MS = 6 * 60 * 60_000
/**
 * Una aprobación dada desde la cola: el agente la usa en el turno que el daemon abre al aprobar (chat) o en la siguiente
 * corrida de la rutina. Vale una vez, para la misma acción exacta.
 */
export const VIDA_APROBACION_COLA_MS = 30 * 60_000
export const VIDA_APROBACION_COLA_RUTINA_MS = 24 * 60 * 60_000
/**
 * Orígenes que pasan a la cola en vez de vencer. A3 (0.2.15): también las de manos de computer use; antes vencían a los
 * 90 s mientras la interfaz prometía 10 min, y un clic tardío ya no servía. Ahora el clic de la cola vale para el
 * reintento de la misma acción (huella estable, A4).
 */
const ORIGENES_COLA = `('agente','cron','manos')`

export const huellaDe = (...partes: unknown[]) => createHash('sha256').update(JSON.stringify(partes)).digest('hex').slice(0, 32)

/** Lo que no cambia qué hace una herramienta (la descripción que escribe el modelo) no entra en la huella. */
const sinDescripcion = (input: unknown): unknown => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const { description: _d, ...resto } = input as Record<string, unknown>
  return resto
}
/** Huella de una acción interceptada por la guardia (chat o rutina). */
export const huellaGuardia = (origen: 'agente' | 'cron', herramienta: string, input: unknown) => `${origen}:${huellaDe(herramienta, sinDescripcion(input))}`
/** Huella de una acción de manos pedida por HTTP. */
export const huellaManos = (herramienta: string, partes: unknown) => `manos:${huellaDe(herramienta, partes)}`

const CATEGORIAS = new Set<CategoriaConfirmacion>(['enviar', 'pagar', 'borrar', 'publicar', 'otra'])
const ORIGENES = new Set<OrigenConfirmacion>(['agente', 'manos', 'cron'])

interface Fila {
  id: string; estado: EstadoConfirmacion; categoria: CategoriaConfirmacion; origen: OrigenConfirmacion; resumen: string; detalle: string | null; herramienta: string | null; literal: string | null; avisos: string | null; creada_por: CreadaPor | null; huella: string; creada: number; expira: number; resuelta: number | null
  tipo: TipoConfirmacion | null; frase: string | null; patron: string | null; comentario: string | null; alcance: AlcanceConfirmacion | null; terminal: number | null; salida: string | null; codigo: number | null; sesion: string | null
  conversacion: string | null; cola: number | null
  titulo: string | null; recomendacion: string | null; recomienda: string | null; respuesta: string | null; usos: number | null
  persona?: string | null
  imagen?: string | null
  organo?: string | null
  cierre?: string | null
  cerrada?: number | null
}
const COLUMNAS_PLAY = [['tipo', 'TEXT'], ['frase', 'TEXT'], ['patron', 'TEXT'], ['comentario', 'TEXT'], ['alcance', 'TEXT'], ['terminal', 'INTEGER'], ['salida', 'TEXT'], ['codigo', 'INTEGER'], ['sesion', 'TEXT'], ['conversacion', 'TEXT'], ['cola', 'INTEGER'],
  ['titulo', 'TEXT'], ['recomendacion', 'TEXT'], ['recomienda', 'TEXT'], ['respuesta', 'TEXT'], ['usos', 'INTEGER'], ['persona', 'TEXT'], ['imagen', 'TEXT'], ['organo', 'TEXT'], ['cierre', 'TEXT'], ['cerrada', 'INTEGER']] as const

const leerConversacion = (s: string | null): ConversacionConfirmacion | null => {
  try {
    const j = JSON.parse(s ?? 'null') as Partial<ConversacionConfirmacion> | null
    return j && typeof j.owner === 'string' && typeof j.account === 'string' && typeof j.conversationId === 'string' && j.conversationId ? { owner: j.owner, account: j.account, conversationId: j.conversationId } : null
  } catch { return null }
}

/** Comentario de la persona: una línea limpia, sin controles, recortado. */
export const limpiarComentario = (v: unknown): string => typeof v === 'string'
  // eslint-disable-next-line no-control-regex
  ? v.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, COMENTARIO_MAX)
  : ''

const leerAvisos = (s: string | null): string[] => { try { const a = JSON.parse(s ?? '[]'); return Array.isArray(a) ? a.map(String) : [] } catch { return [] } }

const publica = (f: Fila): Confirmacion => ({
  id: f.id, estado: f.estado, categoria: f.categoria, origen: f.origen, resumen: f.resumen,
  ...(f.detalle ? { detalle: f.detalle } : {}), ...(f.herramienta ? { herramienta: f.herramienta } : {}),
  ...(f.literal ? { literal: f.literal } : {}), ...(f.avisos && leerAvisos(f.avisos).length ? { avisos: leerAvisos(f.avisos) } : {}),
  creadaPor: f.creada_por ?? 'guardia',
  creada: f.creada, expira: f.expira, ...(f.resuelta ? { resuelta: f.resuelta } : {}),
  tipo: f.tipo === 'manos' ? 'manos' : f.tipo === 'decision' ? 'decision' : 'permiso',
  ...(f.frase ? { frase: f.frase } : {}), ...(f.patron ? { patron: f.patron } : {}), ...(f.comentario ? { comentario: f.comentario } : {}),
  ...(f.alcance ? { alcance: f.alcance } : {}), ...(f.terminal != null ? { terminal: f.terminal } : {}),
  ...(f.salida != null ? { salida: f.salida } : {}), ...(f.codigo != null ? { codigo: f.codigo } : {}), ...(f.sesion ? { sesion: f.sesion } : {}),
  ...(leerConversacion(f.conversacion) ? { conversacion: leerConversacion(f.conversacion)!.conversationId } : {}),
  ...((f.estado === 'en_cola' || f.estado === 'corriendo' || f.estado === 'corrida') && f.cola ? { enColaDesde: f.cola } : {}),
  ...(f.patron ? { patronFrase: frasePatron(f.patron, f.herramienta ?? undefined) } : {}),
  ...(f.patron && avisoPatron(f.patron, f.herramienta ?? undefined) ? { patronAviso: avisoPatron(f.patron, f.herramienta ?? undefined)! } : {}),
  ...(f.categoria !== 'otra' && f.tipo !== 'decision' ? { botonSi: botonConsecuencia(f.categoria, f.herramienta ?? undefined, f.literal ?? undefined) } : {}),
  ...(f.titulo ? { titulo: f.titulo } : {}), ...(f.recomendacion ? { recomendacion: f.recomendacion } : {}),
  ...(f.recomienda === 'si' || f.recomienda === 'no' ? { recomienda: f.recomienda } : {}),
  ...(f.respuesta === 'si' || f.respuesta === 'no' || f.respuesta === 'otro' ? { respuesta: f.respuesta } : {}),
  ...(f.usos ? { usos: f.usos } : {}),
  ...(f.persona ? { persona: f.persona } : {}),
  ...(f.imagen ? { imagen: f.imagen } : {}),
  ...(organoValido(f.organo) ? { organo: organoValido(f.organo)! } : {}),
  ...(f.cierre ? { cierre: f.cierre } : {}), ...(f.cerrada ? { cerrada: f.cerrada } : {}),
})

/** Una vista previa válida: ruta absoluta a una imagen, sin `..` ni controles (la web vuelve a juzgarla al servirla). */
export function imagenValida(r: unknown): string | null {
  if (typeof r !== 'string' || r.length > 500 || !r.startsWith('/') || /[\0-\x1f]/.test(r) || r.split('/').includes('..')) return null
  return /\.(png|jpe?g|webp)$/i.test(r) ? r : null
}

/**
 * Hasta cuándo aplica una tarjeta abierta por su sentido (4 nov 2026): tope general de 48 h; las de manos, la red de su
 * encargo; las decisiones de Levy, el momento que nombra su título. Devuelve el límite y por qué.
 */
export function limitePorSentido(f: Pick<Fila, 'origen' | 'tipo' | 'titulo' | 'resumen' | 'creada'>): { limite: number; motivo: MotivoCaducidad } {
  let limite = f.creada + VIDA_COLA_MS, motivo: MotivoCaducidad = 'tope'
  if (f.origen === 'manos' && f.creada + VIDA_COLA_MANOS_MS < limite) { limite = f.creada + VIDA_COLA_MANOS_MS; motivo = 'encargo' }
  // Solo los títulos que escribe Levy: el resumen de una acción de manos o de la guardia es un comando, no una frase con hora.
  const porTexto = f.tipo === 'decision' ? venceSegunTexto(f.titulo || f.resumen, f.creada) : null
  if (porTexto !== null && porTexto < limite) { limite = porTexto; motivo = 'hora' }
  return { limite, motivo }
}

/** Lo que hace el daemon cuando la persona decide algo que ya nadie esperaba (cola): se lo dice al agente. */
export type Retomar = (c: Confirmacion, scope: ConversacionConfirmacion | null) => void
/** Una tarjeta abierta que caducó sin toque (nunca se ejecutó): Levy lo anota en «Lo que hice solo». */
export type AlCaducar = (c: Confirmacion, motivo: MotivoCaducidad) => void

export class Confirmaciones {
  private retomar: Retomar = () => {}
  /** Cola de aprobaciones: quién le avisa al agente cuando la persona decide algo que ya nadie esperaba. */
  alRetomar(fn: Retomar): this { this.retomar = fn; return this }
  private alCaducarFn: AlCaducar = () => {}
  /** Caducidad por sentido: quién anota lo que caducó sin enviar. */
  alCaducar(fn: AlCaducar): this { this.alCaducarFn = fn; return this }

  constructor(private readonly db: Database.Database, private readonly ahora: () => number = Date.now, private readonly avisar: (tipo: 'pendiente' | 'resuelta' | 'cola', c: Confirmacion) => void = () => {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS confirmaciones (
      id TEXT PRIMARY KEY, estado TEXT NOT NULL, categoria TEXT NOT NULL, origen TEXT NOT NULL, resumen TEXT NOT NULL,
      detalle TEXT, herramienta TEXT, huella TEXT NOT NULL, creada INTEGER NOT NULL, expira INTEGER NOT NULL, resuelta INTEGER
    ); CREATE INDEX IF NOT EXISTS confirmaciones_huella ON confirmaciones(huella, estado);`)
    // Contrato v3: columnas nuevas en bases que ya existían.
    const cols = new Set((db.prepare(`PRAGMA table_info(confirmaciones)`).all() as { name: string }[]).map(c => c.name))
    for (const [c, tipo] of [['literal', 'TEXT'], ['avisos', 'TEXT'], ['creada_por', 'TEXT'], ...COLUMNAS_PLAY] as const) if (!cols.has(c)) db.exec(`ALTER TABLE confirmaciones ADD COLUMN ${c} ${tipo}`)
    // Un sí nunca caduca (14 dic 2026): los «sí» que el plazo viejo dejó como vencidos vuelven a ser «Sí sin ejecutar».
    db.prepare(`UPDATE confirmaciones SET estado = 'sin_ejecutar' WHERE estado = 'vencida' AND tipo = 'decision' AND respuesta = 'si'`).run()
  }

  /**
   * Plazos. Una pendiente del chat o de una rutina que nadie contestó pasa a la COLA (no vence, no se ejecuta); las de
   * manos de computer use, las aprobaciones sin usar, las corridas y lo que lleva una semana en la cola quedan vencidas.
   */
  private vencer(): void {
    const ahora = this.ahora()
    const filas = this.db.prepare(`SELECT id FROM confirmaciones WHERE estado = 'pendiente' AND origen IN ${ORIGENES_COLA} AND expira <= ?`).all(ahora) as { id: string }[]
    for (const { id } of filas) this.aLaCola(id)
    // Caducidad por sentido (4 nov 2026): lo que está en la cola deja de aplicar cuando pasa su momento, su encargo terminó o
    // lleva 48 h. Se calcula sobre la fila (también las de bases viejas, que nacieron con una semana de vida).
    const enCola = this.db.prepare(`SELECT * FROM confirmaciones WHERE estado = 'en_cola'`).all() as Fila[]
    for (const f of enCola) {
      const { limite, motivo } = limitePorSentido(f)
      if (limite < f.expira) this.db.prepare(`UPDATE confirmaciones SET expira = ? WHERE id = ? AND estado = 'en_cola'`).run(limite, f.id)
      if (Math.min(limite, f.expira) > ahora) continue
      if (this.db.prepare(`UPDATE confirmaciones SET estado = 'vencida', resuelta = ?, expira = ? WHERE id = ? AND estado = 'en_cola'`).run(ahora, Math.min(limite, f.expira), f.id).changes !== 1) continue
      const c = publica({ ...f, estado: 'vencida', resuelta: ahora })
      this.avisar('resuelta', c)
      try { this.alCaducarFn(c, limite <= f.expira ? motivo : f.tipo === 'decision' ? 'hora' : 'tope') } catch { /* anotar nunca tumba la bandeja */ }
    }
    // Un sí nunca caduca (14 dic 2026): la decisión aprobada que nadie usó en su plazo queda «Sí sin ejecutar» hasta
    // que Levy la ejecute o la cierre (`cerrar`), y sale en el resumen de decisiones. Las acciones de manos sí vencen.
    this.db.prepare(`UPDATE confirmaciones SET estado='sin_ejecutar' WHERE estado = 'permitida' AND tipo = 'decision' AND expira <= ?`).run(ahora)
    this.db.prepare(`UPDATE confirmaciones SET estado='vencida', resuelta=COALESCE(resuelta, ?) WHERE estado IN ('pendiente','en_cola','permitida','corriendo') AND expira <= ?`).run(ahora, ahora)
  }

  private aLaCola(id: string): Confirmacion | null {
    const ahora = this.ahora()
    const ok = this.db.prepare(`UPDATE confirmaciones SET estado = 'en_cola', cola = ?, expira = ? WHERE id = ? AND estado = 'pendiente' AND origen IN ${ORIGENES_COLA}`).run(ahora, ahora + VIDA_COLA_MS, id).changes === 1
    if (!ok) return null
    const f = this.db.prepare('SELECT * FROM confirmaciones WHERE id = ?').get(id) as Fila
    const c = publica(f)
    this.avisar('cola', c)
    return c
  }

  /**
   * Cola de aprobaciones: el turno dejó de esperar (su espera terminó o se interrumpió). La pendiente pasa a la cola de
   * la persona; el agente sigue con lo demás. Devuelve la confirmación como quedó.
   */
  encolar(id: string): Confirmacion | null {
    return this.aLaCola(id) ?? this.get(id)
  }

  /**
   * El encargo de manos que pidió esta tarjeta terminó (4 nov 2026): nadie va a repetir esa acción, así que sale de la
   * bandeja (vencida) en vez de quedarse colgada en la cola una semana. Solo las de manos que nadie contestó; una que la
   * persona ya aprobó o rechazó no se toca.
   */
  caducar(id: string): Confirmacion | null {
    const ahora = this.ahora()
    const ok = this.db.prepare(`UPDATE confirmaciones SET estado = 'vencida', resuelta = ?, expira = ? WHERE id = ? AND origen = 'manos' AND estado IN ('pendiente','en_cola')`).run(ahora, ahora, id).changes === 1
    if (!ok) return null
    const c = this.get(id)!
    this.avisar('resuelta', c)
    try { this.alCaducarFn(c, 'encargo') } catch { /* anotar nunca tumba la bandeja */ }
    return c
  }

  /** «Córrelo tú» que sigue corriendo cuando el turno se cansó de esperar: al terminar, su salida va al agente. */
  sinEspera(id: string): void {
    this.db.prepare(`UPDATE confirmaciones SET cola = ? WHERE id = ? AND estado = 'corriendo'`).run(this.ahora(), id)
  }

  private conversacionDe(id: string): ConversacionConfirmacion | null {
    const f = this.db.prepare('SELECT conversacion FROM confirmaciones WHERE id = ?').get(id) as { conversacion: string | null } | undefined
    return leerConversacion(f?.conversacion ?? null)
  }

  get(id: string): Confirmacion | null {
    this.vencer()
    const f = this.db.prepare('SELECT * FROM confirmaciones WHERE id = ?').get(id) as Fila | undefined
    return f ? publica(f) : null
  }

  /** Las que esperan a la persona (en el momento o en su cola); también las de «Córrelo tú» que están corriendo. */
  pendientes(): Confirmacion[] {
    this.vencer()
    return (this.db.prepare(`SELECT * FROM confirmaciones WHERE estado IN ('pendiente','en_cola','corriendo') ORDER BY creada DESC LIMIT 50`).all() as Fila[]).map(publica)
  }

  /**
   * «Córrelo tú» que terminó hace poco (ronda 3): su tarjeta queda en «Listo» con lo que pasó, en vez de esfumarse.
   * `corrida` guarda `expira` = fin + VIDA_APROBACION_MS, así que esto es «lo que terminó en los últimos 10 minutos».
   */
  terminadas(): Confirmacion[] {
    return (this.db.prepare(`SELECT * FROM confirmaciones WHERE estado = 'corrida' AND expira > ? ORDER BY creada DESC LIMIT 10`).all(this.ahora()) as Fila[]).map(publica)
  }

  /** Crea (o reutiliza, si la misma acción ya espera) una confirmación pendiente. */
  pedir(p: PedidoConfirmacion): Confirmacion {
    // Nunca se guarda un literal recortado: se aprobaría sobre texto incompleto (la política ya niega lo que no cabe).
    if (p.literal && String(p.literal).length > 4000) throw new Error(tr('Literal demasiado largo para que la persona lo revise completo.'))
    this.vencer()
    const categoria = CATEGORIAS.has(p.categoria) ? p.categoria : 'otra'
    const origen = ORIGENES.has(p.origen) ? p.origen : 'agente'
    const viva = this.db.prepare(`SELECT * FROM confirmaciones WHERE huella = ? AND estado IN ('pendiente','en_cola','permitida','corriendo') ORDER BY creada DESC LIMIT 1`).get(p.huella) as Fila | undefined
    const ahora = this.ahora()
    // Una decisión que Levy vuelve a subir con otra recomendación o texto la actualiza en su lugar (no se apila).
    if (viva && p.tipo === 'decision' && (viva.estado === 'pendiente' || viva.estado === 'en_cola')) {
      const expira = limiteDe(p.expira, ahora, viva.creada + (viva.estado === 'en_cola' ? VIDA_COLA_MS : VIDA_PENDIENTE_MS)) ?? viva.expira
      this.db.prepare(`UPDATE confirmaciones SET titulo = ?, recomendacion = ?, recomienda = ?, detalle = ?, expira = ?, organo = ? WHERE id = ?`).run(p.titulo ? String(p.titulo).slice(0, 160) : viva.titulo, p.recomendacion ? String(p.recomendacion).slice(0, 600) : viva.recomendacion, p.recomienda === 'si' || p.recomienda === 'no' ? p.recomienda : viva.recomienda, p.detalle ? String(p.detalle).slice(0, 2000) : viva.detalle, expira, organoValido(p.organo) ?? viva.organo ?? null, viva.id)
      return this.get(viva.id)!
    }
    // La misma acción ya estaba en la cola y el agente la vuelve a pedir: vuelve a ser una pendiente que un turno espera
    // (la persona puede estar delante); si tampoco contesta, regresa a la cola.
    if (viva?.estado === 'en_cola' && p.tipo !== 'decision') {
      this.db.prepare(`UPDATE confirmaciones SET estado = 'pendiente', cola = NULL, expira = ? WHERE id = ? AND estado = 'en_cola'`).run(ahora + VIDA_PENDIENTE_MS, viva.id)
      return this.get(viva.id)!
    }
    if (viva) return publica(viva)
    const f: Fila = {
      id: `cf_${randomBytes(6).toString('hex')}`, estado: p.enCola ? 'en_cola' : 'pendiente', categoria, origen,
      resumen: String(p.resumen ?? '').slice(0, 300) || tr('Acción irreversible'), detalle: p.detalle ? String(p.detalle).slice(0, 2000) : null,
      herramienta: p.herramienta ? String(p.herramienta).slice(0, 120) : null,
      literal: p.literal ? String(p.literal) : null, avisos: p.avisos?.length ? JSON.stringify(p.avisos.map(String).slice(0, 8)) : null,
      creada_por: p.creadaPor === 'peticion' ? 'peticion' : 'guardia', huella: String(p.huella).slice(0, 160),
      creada: ahora, expira: limiteDe(p.expira, ahora, ahora + (p.enCola ? VIDA_COLA_MS : VIDA_PENDIENTE_MS)) ?? ahora + (p.enCola ? VIDA_COLA_MS : VIDA_PENDIENTE_MS), resuelta: null,
      tipo: p.tipo === 'manos' ? 'manos' : p.tipo === 'decision' ? 'decision' : 'permiso', frase: p.frase ? String(p.frase).slice(0, 300) : null,
      // El freno nunca se guarda como regla: ni se ofrece.
      patron: p.patron && categoria === 'otra' && p.tipo !== 'manos' ? String(p.patron).slice(0, 200) : null,
      comentario: null, alcance: null, terminal: null, salida: null, codigo: null, sesion: p.sesion ? String(p.sesion).slice(0, 120) : null,
      conversacion: p.conversacion && leerConversacion(JSON.stringify(p.conversacion)) ? JSON.stringify(leerConversacion(JSON.stringify(p.conversacion))).slice(0, 600) : null, cola: p.enCola ? ahora : null,
      titulo: p.titulo ? String(p.titulo).slice(0, 160) : null, recomendacion: p.recomendacion ? String(p.recomendacion).slice(0, 600) : null,
      recomienda: p.recomienda === 'si' || p.recomienda === 'no' ? p.recomienda : null, respuesta: null, usos: null,
      persona: typeof p.persona === 'string' && p.persona.trim() ? p.persona.replace(/\s+/g, ' ').trim().slice(0, 60) : null,
      imagen: imagenValida(p.imagen),
      organo: organoValido(p.organo),
      cierre: null, cerrada: null,
    }
    this.db.prepare(`INSERT INTO confirmaciones (id, estado, categoria, origen, resumen, detalle, herramienta, literal, avisos, creada_por, huella, creada, expira, resuelta, tipo, frase, patron, comentario, alcance, terminal, salida, codigo, sesion, conversacion, cola, titulo, recomendacion, recomienda, respuesta, usos, persona, imagen, organo, cierre, cerrada)
      VALUES (@id, @estado, @categoria, @origen, @resumen, @detalle, @herramienta, @literal, @avisos, @creada_por, @huella, @creada, @expira, @resuelta, @tipo, @frase, @patron, @comentario, @alcance, @terminal, @salida, @codigo, @sesion, @conversacion, @cola, @titulo, @recomendacion, @recomienda, @respuesta, @usos, @persona, @imagen, @organo, @cierre, @cerrada)`).run(f)
    const c = publica(f)
    this.avisar('pendiente', c)
    return c
  }

  /**
   * Decisión humana. Quien llama ya verificó el secreto de la app. `extras` (tarjeta del hilo): el comentario que viaja
   * al agente y el alcance («siempre» solo si la confirmación ofreció patrón; guardar la regla es de quien llama).
   * «Córrelo tú» (tipo `manos`) no se «permite»: se corre (`empezarCorrida`) o se rechaza.
   */
  resolver(id: string, decision: unknown, extras: ExtrasDecision = {}): { ok: true; confirmacion: Confirmacion } | { ok: false; status: number; error: string } {
    // Bandeja (autonomía v2): «otro» = no lo que se pidió, sino lo que la persona escribe. Nunca ejecuta la acción.
    const otro = decision === 'otro'
    if (otro && !limpiarComentario(extras.comentario)) return { ok: false, status: 400, error: tr('«Otro» necesita que escribas qué quieres en su lugar.') }
    if (otro) decision = 'rechazar'
    if (decision !== 'permitir' && decision !== 'rechazar') return { ok: false, status: 400, error: tr('decision debe ser «permitir», «rechazar» u «otro».') }
    const actual = this.get(id)
    if (!actual) return { ok: false, status: 404, error: tr('No existe esa confirmación.') }
    if (actual.estado !== 'pendiente' && actual.estado !== 'en_cola') return { ok: false, status: 409, error: tr('La confirmación ya está {estado}.', { estado: tr(actual.estado) }) }
    if (decision === 'permitir' && actual.tipo === 'manos') return { ok: false, status: 409, error: tr('Esto no lo corre el agente: córrelo tú desde la tarjeta o recházalo.') }
    const alcance: AlcanceConfirmacion = extras.alcance === 'siempre' ? 'siempre' : 'una'
    if (decision === 'permitir' && alcance === 'siempre' && !actual.patron) return { ok: false, status: 409, error: tr('Esta acción no se puede aprobar para siempre: solo una vez.') }
    const comentario = limpiarComentario(extras.comentario) || null
    const ahora = this.ahora()
    const estado: EstadoConfirmacion = decision === 'permitir' ? 'permitida' : 'rechazada'
    // Desde la cola nadie espera: la aprobación tiene que durar lo que tarda el agente en retomarla.
    const desdeCola = actual.estado === 'en_cola'
    const vida = actual.tipo === 'decision' ? VIDA_APROBACION_COLA_MS : !desdeCola ? VIDA_APROBACION_MS : actual.origen === 'cron' ? VIDA_APROBACION_COLA_RUTINA_MS : VIDA_APROBACION_COLA_MS
    const respuesta: RespuestaDecision = otro ? 'otro' : decision === 'permitir' ? 'si' : 'no'
    const cambio = this.db.prepare(`UPDATE confirmaciones SET estado = ?, resuelta = ?, expira = ?, comentario = ?, alcance = ?, respuesta = ? WHERE id = ? AND estado = ?`)
      // Un Sí nunca estira una decisión atada a una hora: si la hora llega antes de que Levy la use, vence igual.
      .run(estado, ahora, estado === 'permitida' ? Math.min(ahora + vida, actual.tipo === 'decision' ? actual.expira : Infinity) : actual.expira, comentario, decision === 'permitir' ? alcance : null, respuesta, id, actual.estado).changes
    if (cambio !== 1) return { ok: false, status: 409, error: tr('La confirmación cambió mientras tanto.') }
    const c = this.get(id)!
    this.avisar('resuelta', c)
    // Una decisión de Levy nadie la espera en el momento: su respuesta siempre vuelve a su conversación.
    if (desdeCola || actual.tipo === 'decision') this.retomar(c, this.conversacionDe(id))
    return { ok: true, confirmacion: c }
  }

  /**
   * Bandeja (autonomía v2): el «Sí» de una decisión autoriza las acciones de manos de su categoría, como lo hacía la cita
   * de la persona, por `VIDA_APROBACION_COLA_MS` y hasta `USOS_DECISION` acciones. Devuelve la decisión si sirvió.
   */
  usarDecision(id: string, categoria: CategoriaConfirmacion): Confirmacion | null {
    this.vencer()
    // Un «Sí sin ejecutar» (14 dic 2026) ya no autoriza manos solo: su plazo pasó (y una decisión atada a una hora no se
    // estira). Para ejecutarlo, Levy lleva la cita de la persona a las manos o lo vuelve a subir; si se hizo, `cerrar`.
    const f = this.db.prepare(`SELECT * FROM confirmaciones WHERE id = ? AND tipo = 'decision' AND estado = 'permitida'`).get(id) as Fila | undefined
    if (!f || (f.usos ?? 0) >= USOS_DECISION) return null
    // Una decisión de «enviar» no autoriza borrar ni pagar: la categoría tiene que ser la misma (otra = solo lo reversible).
    if (f.categoria !== categoria) return null
    if (this.db.prepare(`UPDATE confirmaciones SET usos = COALESCE(usos, 0) + 1 WHERE id = ? AND estado = 'permitida' AND COALESCE(usos, 0) < ?`).run(id, USOS_DECISION).changes !== 1) return null
    return this.get(id)
  }

  /**
   * Levy resuelve desde la conversación (14 dic 2026, «decisiones por el chat»): la persona contestó sí o no en el chat y
   * Levy lo registra con su CITA textual, que queda como comentario. Sirve para las abiertas y para las que vencieron sin
   * toque (su respuesta llegó tarde, pero llegó). Un «sí» sigue el camino de siempre: vuelve a la conversación que la subió.
   */
  responder(id: string, respuesta: 'si' | 'no', o: { cita: string; nota?: string }): { ok: true; confirmacion: Confirmacion } | { ok: false; status: number; error: string } {
    const cita = limpiarComentario(o.cita)
    if (cita.length < 2) return { ok: false, status: 400, error: tr('Falta la cita textual de la persona (--cita «…»).') }
    const actual = this.get(id)
    if (!actual) return { ok: false, status: 404, error: tr('No existe esa confirmación.') }
    const nota = limpiarComentario(o.nota)
    const comentario = limpiarComentario(`Dicho en el chat: «${cita}»${nota ? `. ${nota}` : ''}`)
    if (actual.estado === 'vencida' && actual.tipo === 'decision') {
      // Su respuesta llegó tarde, pero llegó: queda registrada. Un sí tardío es «Sí sin ejecutar» (no autoriza manos solo).
      const ahora = this.ahora()
      const estado: EstadoConfirmacion = respuesta === 'si' ? 'sin_ejecutar' : 'rechazada'
      if (this.db.prepare(`UPDATE confirmaciones SET estado = ?, respuesta = ?, comentario = ?, resuelta = ? WHERE id = ? AND estado = 'vencida'`).run(estado, respuesta, comentario, ahora, id).changes !== 1) return { ok: false, status: 409, error: tr('La confirmación cambió mientras tanto.') }
      const c = this.get(id)!
      this.avisar('resuelta', c)
      this.retomar(c, this.conversacionDe(id))
      return { ok: true, confirmacion: c }
    }
    return this.resolver(id, respuesta === 'si' ? 'permitir' : 'rechazar', { comentario })
  }

  /**
   * Reconciliación (14 dic 2026): Levy cierra una tarjeta que se ejecutó por otra vía (`hecha`, con su evidencia) o que
   * dejó de aplicar (`obsoleta`, con su motivo). Nunca ejecuta nada; solo deja el registro en paz. Un «no» de la persona no
   * se reabre como hecho: lo rechazado queda rechazado.
   */
  cerrar(id: string, como: 'hecha' | 'obsoleta', evidencia: string): { ok: true; confirmacion: Confirmacion } | { ok: false; status: number; error: string } {
    const texto = String(evidencia ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
    if (texto.length < 3) return { ok: false, status: 400, error: como === 'hecha' ? tr('Falta la evidencia (--hecho «commit, enlace o ruta»).') : tr('Falta el motivo (--obsoleta «…»).') }
    const actual = this.get(id)
    if (!actual) return { ok: false, status: 404, error: tr('No existe esa confirmación.') }
    if (actual.estado === 'rechazada' || actual.estado === 'hecha' || actual.estado === 'obsoleta' || actual.estado === 'corriendo') return { ok: false, status: 409, error: tr('La confirmación ya está {estado}.', { estado: tr(actual.estado) }) }
    const ahora = this.ahora()
    const ok = this.db.prepare(`UPDATE confirmaciones SET estado = ?, cierre = ?, cerrada = ?, resuelta = COALESCE(resuelta, ?) WHERE id = ? AND estado = ?`).run(como, texto, ahora, ahora, id, actual.estado).changes === 1
    if (!ok) return { ok: false, status: 409, error: tr('La confirmación cambió mientras tanto.') }
    const c = this.get(id)!
    this.avisar('resuelta', c)
    return { ok: true, confirmacion: c }
  }

  /** Los «Sí sin ejecutar»: lo que la persona aprobó y nadie cerró todavía (salen en el resumen hasta cerrarse). */
  sinEjecutar(): Confirmacion[] {
    this.vencer()
    return (this.db.prepare(`SELECT * FROM confirmaciones WHERE estado = 'sin_ejecutar' ORDER BY creada ASC LIMIT 50`).all() as Fila[]).map(publica)
  }

  /** Lo que se resolvió desde `desde` (la bandeja muestra lo decidido hoy). */
  resueltasDesde(desde: number): Confirmacion[] {
    return (this.db.prepare(`SELECT * FROM confirmaciones WHERE resuelta >= ? AND estado NOT IN ('pendiente','en_cola') ORDER BY resuelta DESC LIMIT 50`).all(desde) as Fila[]).map(publica)
  }

  /**
   * Minutos que el sistema esperó por la persona entre `desde` y `hasta`: cada tarjeta suma el tiempo que estuvo abierta
   * dentro de la ventana (desde que se creó hasta que la persona decidió, venció o hasta ahora). Pura sobre la tabla.
   */
  esperaEntre(desde: number, hasta: number): { minutos: number; tarjetas: number; abiertas: number } {
    this.vencer()
    const ahora = this.ahora()
    const filas = this.db.prepare(`SELECT creada, resuelta, estado, expira FROM confirmaciones WHERE creada < ? AND COALESCE(resuelta, ?) > ?`).all(hasta, ahora, desde) as { creada: number; resuelta: number | null; estado: EstadoConfirmacion; expira: number }[]
    let ms = 0, abiertas = 0
    for (const f of filas) {
      const fin = Math.min(hasta, f.resuelta ?? ahora)
      const ini = Math.max(desde, f.creada)
      if (fin > ini) ms += fin - ini
      if (f.estado === 'pendiente' || f.estado === 'en_cola') abiertas++
    }
    return { minutos: Math.round(ms / 60_000), tarjetas: filas.length, abiertas }
  }

  /** «Córrelo tú»: la persona apretó el botón. Pasa a `corriendo` (con su terminal) si seguía pendiente. */
  empezarCorrida(id: string, terminal: number, extras: ExtrasDecision = {}, vidaMs = VIDA_CORRIDA_MS): { ok: true; confirmacion: Confirmacion } | { ok: false; status: number; error: string } {
    const actual = this.get(id)
    if (!actual) return { ok: false, status: 404, error: tr('No existe esa confirmación.') }
    if (actual.tipo !== 'manos') return { ok: false, status: 409, error: tr('Esta confirmación no es para correrla tú.') }
    if (actual.estado !== 'pendiente' && actual.estado !== 'en_cola') return { ok: false, status: 409, error: tr('La confirmación ya está {estado}.', { estado: tr(actual.estado) }) }
    const ahora = this.ahora()
    // Desde la cola, `cola` queda marcada: al terminar, la salida va al agente por su conversación (nadie la espera).
    const ok = this.db.prepare(`UPDATE confirmaciones SET estado = 'corriendo', resuelta = ?, expira = ?, terminal = ?, comentario = ? WHERE id = ? AND estado IN ('pendiente','en_cola')`)
      .run(ahora, ahora + vidaMs, terminal, limpiarComentario(extras.comentario) || null, id).changes === 1
    if (!ok) return { ok: false, status: 409, error: tr('La confirmación cambió mientras tanto.') }
    const c = this.get(id)!
    this.avisar('resuelta', c)
    return { ok: true, confirmacion: c }
  }

  /** «Córrelo tú»: terminó (o se dejó de vigilar). Guarda la salida recortada y el código. */
  terminarCorrida(id: string, salida: string, codigo: number | null): Confirmacion | null {
    const s = salida.length > SALIDA_MAX ? `[…]\n${salida.slice(-SALIDA_MAX)}` : salida
    const antes = this.db.prepare(`SELECT cola FROM confirmaciones WHERE id = ? AND estado = 'corriendo'`).get(id) as { cola: number | null } | undefined
    const cambio = this.db.prepare(`UPDATE confirmaciones SET estado = 'corrida', salida = ?, codigo = ?, expira = ? WHERE id = ? AND estado = 'corriendo'`).run(s, codigo, this.ahora() + VIDA_APROBACION_MS, id).changes
    const c = this.get(id)
    if (c) this.avisar('resuelta', c)
    if (c && cambio === 1 && antes?.cola) this.retomar(c, this.conversacionDe(id))
    return c
  }


  /** Usa (una sola vez) una aprobación vigente de esta acción. */
  consumir(huella: string): boolean {
    this.vencer()
    const f = this.db.prepare(`SELECT id FROM confirmaciones WHERE huella = ? AND estado = 'permitida' ORDER BY resuelta DESC LIMIT 1`).get(huella) as { id: string } | undefined
    if (!f) return false
    return this.db.prepare(`UPDATE confirmaciones SET estado = 'usada' WHERE id = ? AND estado = 'permitida'`).run(f.id).changes === 1
  }

  /** Espera la decisión humana hasta `ms`. Devuelve el estado final (o 'pendiente' si se acabó la espera). */
  async esperar(id: string, ms: number, cadaMs = 500, signal?: AbortSignal, corridaMs = 0): Promise<EstadoConfirmacion> {
    let fin = Date.now() + ms
    let extendida = false
    for (;;) {
      const c = this.get(id)
      if (!c) return 'vencida'
      // «Córrelo tú»: con el clic, la espera se alarga lo que dura una corrida (la persona escribe su contraseña).
      if (c.estado === 'corriendo') { if (!extendida) { extendida = true; fin = Date.now() + corridaMs } if (Date.now() >= fin || signal?.aborted) return 'corriendo'; await new Promise(r => setTimeout(r, cadaMs)); continue }
      if (c.estado === 'en_cola') return 'pendiente'
      if (c.estado !== 'pendiente') return c.estado
      if (Date.now() >= fin || signal?.aborted) return 'pendiente'
      await new Promise(r => setTimeout(r, cadaMs))
    }
  }
}

/**
 * Pedido de confirmación de manos (contrato v3 §6): `{ herramienta, partes, categoria?, motivo? }`. El literal y la
 * huella los calcula el daemon de la acción estructurada; `motivo` se muestra marcado como «declarado, sin verificar».
 */
export function pedidoManos(cuerpo: Record<string, unknown>): { error: string; status: number } | { herramienta: string; huella: string; literal: string; resumen: string; detalle?: string; categoria: CategoriaConfirmacion } {
  if ('huella' in cuerpo || 'resumen' in cuerpo) return { status: 400, error: 'Contrato v3: manda { herramienta, partes }; el daemon calcula el resumen y la huella.' }
  const herramienta = typeof cuerpo.herramienta === 'string' ? cuerpo.herramienta.trim() : ''
  if (!/^(manos|web|lienzo):[\w.-]{1,60}$/.test(herramienta) || !Array.isArray(cuerpo.partes)) return { status: 400, error: 'herramienta (manos:|web:|lienzo:<acción>) y partes (lista) requeridas.' }
  const literal = `${herramienta} ${JSON.stringify(cuerpo.partes)}`
  if (literal.length > 4000) return { status: 413, error: 'La acción es demasiado grande para que la persona la revise.' }
  const categorias = ['enviar', 'pagar', 'borrar', 'publicar', 'otra'] as const
  const categoria = categorias.includes(cuerpo.categoria as never) ? cuerpo.categoria as CategoriaConfirmacion : 'otra'
  const motivo = typeof cuerpo.motivo === 'string' ? cuerpo.motivo.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  return {
    herramienta, literal, categoria, huella: huellaManos(herramienta, cuerpo.partes),
    resumen: tr('Levy usando tu computadora: {accion}', { accion: literal.slice(0, 160) }),
    ...(motivo ? { detalle: tr('Motivo que declaró quien la pidió (sin verificar): {motivo}', { motivo }) } : {}),
  }
}

/**
 * Lo que ve el pase de agente de una confirmación (1 nov 2026): solo las de manos que pidió el MCP de manos
 * (`origen: manos`, `creadaPor: peticion`) y solo su estado, que es lo que necesita para esperar el clic. Las demás
 * (las del agente, las rutinas) no existen para el pase. Pura.
 */
export function vistaParaPase(c: Confirmacion | null): { id: string; estado: EstadoConfirmacion } | null {
  if (!c || c.origen !== 'manos' || c.creadaPor !== 'peticion') return null
  return { id: c.id, estado: c.estado }
}

// ---------- Qué es irreversible (pura) ----------

export interface AccionIrreversible { categoria: CategoriaConfirmacion; resumen: string; detalle?: string }

const BASH_IRREVERSIBLE: Array<{ re: RegExp; categoria: CategoriaConfirmacion; que: string }> = [
  { re: /\bgit\s+push\b/, categoria: 'publicar', que: trMarca('Subir cambios (git push)') },
  { re: /\b(?:npm|pnpm|yarn|bun)\s+publish\b|\bcargo\s+publish\b|\btwine\s+upload\b|\bgem\s+push\b/, categoria: 'publicar', que: trMarca('Publicar un paquete') },
  { re: /\bgh\s+(?:release\s+create|pr\s+(?:create|merge)|repo\s+(?:create|delete)|issue\s+create|gist\s+create)\b/, categoria: 'publicar', que: trMarca('Publicar en GitHub') },
  { re: /\b(?:vercel|netlify|firebase|fly|flyctl|wrangler|railway)\b[^|;&]*\b(?:deploy|publish|--prod)\b|\bdocker\s+push\b/, categoria: 'publicar', que: trMarca('Desplegar o publicar') },
  { re: /(?:^|[;&|(]\s*|\s)(?:rm|rmdir|unlink|shred|trash)\s+\S/, categoria: 'borrar', que: trMarca('Borrar archivos') },
  { re: /\bfind\b[^|;&]*\s-delete\b|\bgit\s+branch\s+-D\b|\bRemove-Item\b|(?:^|[;&|]\s*)(?:del|erase|rd|ri)\s+\S/i, categoria: 'borrar', que: trMarca('Borrar archivos o ramas') },
  { re: /\b(?:sendmail|mailx?|mutt)\b|\bgog\s+gmail\s+send\b/, categoria: 'enviar', que: trMarca('Enviar un correo') },
  { re: /\bcurl\b[^|;&]*(?:\s-X\s*(?:POST|PUT|PATCH|DELETE)\b|\s--request\s+(?:POST|PUT|PATCH|DELETE)\b|\s(?:-d|--data(?:-\w+)?|-F|--form|--json)\s)|\bwget\b[^|;&]*--post-(?:data|file)\b|\bInvoke-(?:WebRequest|RestMethod)\b[^|;&]*-Method\s+(?:Post|Put|Patch|Delete)\b/i, categoria: 'enviar', que: trMarca('Enviar datos a internet') },
  { re: /\bstripe\b[^|;&]*\b(?:create|pay|confirm|capture|refund|refunds|payouts|transfers|charges|payment_intents)\b/, categoria: 'pagar', que: trMarca('Cobrar o pagar') },
]

const MCP_IRREVERSIBLE: Array<{ re: RegExp; categoria: CategoriaConfirmacion; que: string }> = [
  { re: /(?:^|_)(?:pay|payment|pagar|pago|charge|cobrar|cobro|purchase|comprar|checkout|transfer|transferir|refund)(?:_|$)/i, categoria: 'pagar', que: trMarca('Pagar o cobrar') },
  { re: /(?:^|_)(?:publish|publicar|post|tweet|deploy|release|share|compartir)(?:_|$)/i, categoria: 'publicar', que: trMarca('Publicar') },
  { re: /(?:^|_)(?:send|enviar|reply|responder|forward|reenviar|invite|invitar)(?:_|$)/i, categoria: 'enviar', que: trMarca('Enviar') },
  { re: /(?:^|_)(?:delete|borrar|eliminar|remove|trash|destroy|drop|purge)(?:_|$)/i, categoria: 'borrar', que: trMarca('Borrar') },
]

/** ¿Esta herramienta, con este input, envía, paga, borra o publica? Pura. */
export function accionIrreversible(herramienta: string, input: unknown): AccionIrreversible | null {
  const i = (input ?? {}) as Record<string, unknown>
  if (herramienta === 'Bash' || /(^|__)(bash|shell|exec)$/i.test(herramienta)) {
    const cmd = typeof i.command === 'string' ? i.command : typeof i.cmd === 'string' ? i.cmd : ''
    for (const p of BASH_IRREVERSIBLE) if (p.re.test(cmd)) return { categoria: p.categoria, resumen: `${tr(p.que)}: ${cmd.replace(/\s+/g, ' ').trim().slice(0, 160)}`, detalle: cmd.slice(0, 2000) }
    return null
  }
  if (herramienta.startsWith('mcp__')) {
    const accion = herramienta.split('__').slice(2).join('__')
    // Las herramientas propias de Arbrain (cabina, manos) tienen su propio freno.
    if (/^mcp__(?:cabina|manos|live)__/.test(herramienta)) return null
    for (const p of MCP_IRREVERSIBLE) if (p.re.test(accion)) return { categoria: p.categoria, resumen: `${tr(p.que)}: ${herramienta}`, detalle: JSON.stringify(input ?? {}).slice(0, 2000) }
  }
  return null
}

// ---------- Instancia del daemon ----------

let instancia: Confirmaciones | null = null
export function iniciarConfirmaciones(db: Database.Database, avisar?: (tipo: 'pendiente' | 'resuelta' | 'cola', c: Confirmacion) => void): Confirmaciones {
  instancia = new Confirmaciones(db, Date.now, avisar)
  return instancia
}
export const confirmacionesDelDaemon = (): Confirmaciones | null => instancia
