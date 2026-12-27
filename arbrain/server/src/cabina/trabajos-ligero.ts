/**
 * La lectura LIGERA de `trabajos` (14 dic 2026). El iPhone de Daniel gastó 4.1 de sus 6 GB de diciembre en
 * `/api/cabina/trabajos`: el chat lo sondea cada pocos segundos (punto del semáforo, píldora «N subagentes», punto del
 * botón del panel) y cada lectura completa pesa ~300 KB crudo / ~59 KB gzip, casi todo texto que esos tres no pintan
 * (el encargo y el DoD de cada subagente, sus mensajes, las últimas líneas de pantalla, servicios y procesos).
 *
 * Esta foto conserva la FORMA de `Trabajos` (la app la lee con los mismos tipos y las mismas funciones) y solo los
 * campos que deciden estado: quién trabaja, quién pregunta, de qué conversación es, su columna y su latido (los encargos
 * de hace más de un día que ya nada cuenta no viajan, `encargoAnterior`). Los textos
 * largos se vacían; la pregunta y la última respuesta de quien pregunta se recortan a 80 caracteres (lo que usa la
 * firma de «revisado» de la app, `firmaRevision`). Las internas que corren viajan enteras (son pocas); las terminadas,
 * solo con su estado, conversación, fechas y nota (la tarjeta de tareas del chat las usa para pasar de «trabajando» a «terminó» o
 * «falló», `reconciliarConPanel`). El Taller y la vista «trabajos» siguen pidiendo la lectura completa: ninguna vista
 * pierde dato.
 *
 * Pura: la prueba vive en `trabajos-ligero.test.ts`.
 */
import type { Terminal, Trabajos } from './cuerpo.js'
import type { TareaInterna } from './internos.js'

/** Lo que la firma de «revisado» de la app toma de la pregunta o de la última respuesta. */
export const TEXTO_FIRMA = 80
const corta = (s: string | null | undefined, n: number) => (typeof s === 'string' && s.length > n ? s.slice(0, n) : s ?? null)

/** El TUI espera con una pregunta (lector) o el subagente tiene un diálogo abierto: igual que `preguntaAlgo` de la app. */
const pregunta = (t: Terminal) => (!!t.conversacion?.pregunta && t.estado === 'esperando') || !!t.subagente?.pregunta

export function terminalLigera(t: Terminal): Terminal {
  const c = t.conversacion, s = t.subagente
  const ultima = pregunta(t) && c ? [...c.mensajes].reverse().find(m => m.rol === 'assistant' && m.texto) : undefined
  return {
    id: t.id, ...(t.pid != null ? { pid: t.pid } : {}), titulo: '', cwd: '', proc: t.proc, estado: t.estado,
    actividad: null, ultimaAccion: null, ultimas: [],
    ...(t.origen ? { origen: t.origen } : {}), ...(t.soloLectura ? { soloLectura: true } : {}),
    ...(c ? { conversacion: {
      harness: c.harness, modelo: null, esfuerzo: null, ctxPct: null, ctxVentana: null, turno: c.turno, pregunta: c.pregunta, tokens: null,
      mensajes: ultima ? [{ rol: 'assistant' as const, texto: corta(ultima.texto, TEXTO_FIRMA) ?? '', herramientas: [] }] : [],
      titulo: null, ...(c.error ? { error: corta(c.error, 120) ?? undefined } : {}),
    } } : {}),
    ...(s ? { subagente: {
      id: s.id, nombre: s.nombre, harness: s.harness, encargo: '', cwd: '', creado: s.creado, origen: s.origen ?? null,
      ...(s.recibido ? { recibido: s.recibido } : {}), ...(s.sinCoordinador ? { sinCoordinador: s.sinCoordinador } : {}),
      ...(s.pregunta ? { pregunta: { ...s.pregunta, texto: corta(s.pregunta.texto, TEXTO_FIRMA) ?? '' } } : {}),
    } as Terminal['subagente'] } : {}),
    ...(t.tablero ? { tablero: {
      ...(t.tablero.detencion ? { detencion: { turno: t.tablero.detencion.turno, codigo: t.tablero.detencion.codigo } } : {}),
      columna: t.tablero.columna, motivo: '', ...(t.tablero.desde != null ? { desde: t.tablero.desde } : {}),
      latido: { ...t.tablero.latido },
    } } : {}),
  }
}

/** La ventana del tablero de la app (`VENTANA_MS` de tablero-modelo.ts) más una hora de margen por relojes. */
export const VENTANA_LIGERA_MS = 25 * 3_600_000
/**
 * Un encargo de Levy que ya no cuenta en ningún contador: no trabaja, no pregunta, su columna no está abierta y su último
 * hecho tiene más de un día. En la app cae en «anteriores» del tablero (que la píldora, el punto y el botón no cuentan);
 * el Taller lo sigue viendo en la lectura completa. Misma regla que `armarTablero` (`reciente` y `sigueViva`).
 */
export function encargoAnterior(t: Terminal, ahora = Date.now()): boolean {
  const s = t.subagente
  if (!s || t.estado === 'trabajando' || pregunta(t)) return false
  if (t.tablero && (t.tablero.columna === 'trabajando' || t.tablero.columna === 'te-espera')) return false
  const desde = t.tablero?.desde ?? (Date.parse(s.creado) || ahora)
  const fin = t.tablero?.latido.ultimaEscritura ?? desde
  return ahora - fin > VENTANA_LIGERA_MS
}

export function internaLigera(x: TareaInterna): TareaInterna {
  if (x.estado === 'trabajando') { const { resultado: _r, ...resto } = x; return resto }
  return {
    id: x.id, tipo: x.tipo, descripcion: '', estado: x.estado, desde: x.desde, actualizado: x.actualizado, ...(x.fin ? { fin: x.fin } : {}),
    conversacion: x.conversacion, turno: '', pid: x.pid, ...(x.padre ? { padre: x.padre } : {}), ...(x.segundoPlano ? { segundoPlano: true } : {}),
    ...(x.nota ? { nota: corta(x.nota, 120) ?? undefined } : {}),
  }
}

export function trabajosLigeros(d: Trabajos, ahora = Date.now()): Trabajos & { ligero: true } {
  return {
    fuente: d.fuente, sfterm: d.sfterm, ligero: true,
    ...(d.motor ? { motor: d.motor } : {}), ...(d.topes ? { topes: d.topes } : {}), ...(d.cuota ? { cuota: d.cuota } : {}),
    permitidos: { harness: [], carpetas: [] },
    internas: (d.internas ?? []).map(internaLigera),
    terminales: (d.terminales ?? []).filter(t => !encargoAnterior(t, ahora)).map(terminalLigera),
    servidores: [], servicios: [],
    ...(d.preparando?.length ? { preparando: d.preparando } : {}),
    leidoEn: d.leidoEn, ...(d.error ? { error: d.error } : {}),
  }
}
