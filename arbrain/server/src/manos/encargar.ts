/**
 * `encargar`: el pedido completo de Daniel en una sola llamada MCP (nodo E, 3 oct 2026).
 *
 * Por qué existe (docs/builds/manos-noche-2026-10-02/C-velocidad.md, «Lo que quedó mal»): Levy manejando `manos`
 * turno por turno desde el chat tardaba minutos («guardados de X» unos 2 min y sin éxito al primer intento); el
 * cerebro hace lo mismo en 15–25 s porque no paga una vuelta del chat por cada clic. `encargar` le pasa el pedido
 * entero al cerebro (`cerebro.ts → pedir`): receta sin modelo → Jev → Sonnet → Opus, insistencia en código, web por
 * la extensión con URL directa y precalentado.
 *
 * Freno: la autoridad es SOLO `cita` (las palabras textuales de Daniel). El `pedido` puede redactarlo Levy; nada de
 * lo que él escriba ahí confirma un envío, un borrado, un pago o una publicación, ni enciende «quiero verte» o
 * «ponme». «Quiero verte» trae la ventana al frente con el Halo; nunca mueve el cursor de Daniel (regla del 3 oct). Si algo irreversible no tiene la cita, el encargo vuelve con `estado: requiere_confirmacion` y la
 * pregunta para Daniel.
 *
 * Avance: cada paso sale como `notifications/progress` (si el cliente mandó `progressToken`) y en
 * `~/.config/arbrain/manos/encargos/<id>.json` (o `MANOS_ENCARGOS_DIR`) para que la UI de Arbrain lo pinte.
 * El avance no lleva texto de las apps: solo herramienta, acción, rol/etiqueta de control y resultado. El estado
 * final en disco (0600, local) sí incluye el resultado y la pregunta que redactó el cerebro, igual que la respuesta.
 */
import { AGENTE, DUENO, DUENO_M, ejemploPerfilChrome } from '../dueno.js'
import { tr } from '../i18n/tr.js'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { Adaptador, Decisor } from './contrato.js'
import type { OpcionesPedir, Progreso, ResultadoPedido } from './cerebro.js'
import { DIR_ARBRAIN, esEdicionCliente } from '../edicion.js'
import { citaReal, MENSAJE_CITA_FALSA } from './politica.js'
import { caducarTarjetas, fijarContextoToque, tarjetasDelEncargo } from './confirmacion-humana.js'

export const DIR_ENCARGOS = () => process.env.MANOS_ENCARGOS_DIR || join(DIR_ARBRAIN(), 'manos', 'encargos')

/** Presupuesto por defecto: cubre Sonnet + reintento + Opus en tareas de varios pasos (medido: 8–31 s típico). */
export const TOPE_POR_DEFECTO_S = 180

export const ENCARGAR_TOOL = {
  name: 'encargar',
  description: `PRIMERA OPCIÓN para cualquier tarea de varios pasos en la Mac o en la web («abre el 6.º guardado de X», «escríbele a Lucía en WhatsApp…», «12 × 3 en la Calculadora», «¿el Dock se oculta solo?»). Resuelve el pedido COMPLETO de punta a punta con el cerebro de las manos (receta guardada sin modelo → Jev → Sonnet 5.5 → Opus 5.5, insistencia, web por la extensión con URL directa, precalentado), todo en segundo plano, y devuelve: estado, resultado verificado con su evidencia, resumen corto de pasos, tiempo y URL final o captura. Tarda segundos, no minutos: no lo partas en pasos tú. FRENO: \`cita\` = las palabras TEXTUALES de ${DUENO}; solo ellas autorizan enviar, borrar, pagar o publicar, y «quiero verte / muéstrame» (la ventana al frente con el Halo, tu cursor). El ratón de ${DUENO} no se toca: el encargo nunca usa su cursor real. Si algo irreversible no tiene su cita, a ${DUENO} le llega una tarjeta en su bandeja (Sí · No · Otro, con push) y el encargo espera su toque; si tarda, vuelve con requiere_confirmacion: dile en una línea que espera su toque (no le pidas frase) y, con su Sí, repite con \`decision\` = el id de la tarjeta. Las herramientas finas (observar, actuar, web_*) quedan para un paso suelto o para depurar un encargo que falló. Borrador en Skool: pon en \`pedido\` la URL de la comunidad y «borrador sin publicar · categoría «…» · título «…» · cuerpo «…»» (el cuerpo al final) y corre la receta en segundos, sin modelo.`,
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['pedido', 'cita'],
    properties: {
      pedido: { type: 'string', description: 'Qué hay que lograr, en lenguaje natural y con todo lo que haga falta (app, contacto, texto entre «», qué cuenta como hecho). Puede ser tu redacción.' },
      cita: { type: 'string', description: `Las palabras TEXTUALES de ${DUENO} que originan el encargo (copiadas, sin parafrasear). Es lo único que vale como confirmación del freno y para «ponme / muéstrame / quiero verte».` },
      captura: { type: 'boolean', description: 'Captura PNG del resultado (ventana o pestaña propia, sin traerla al frente). Por defecto true.' },
      perfil: { type: 'string', description: `Solo si hay varios Chrome conectados: parte del correo del perfil donde trabajar la web (p. ej. ${ejemploPerfilChrome()}). Sin él: el perfil personal de ${DUENO}, salvo que el pedido nombre la cuenta de trabajo.` },
      tope_s: { type: 'integer', minimum: 10, maximum: 600, description: `Tope del encargo completo en segundos (por defecto ${TOPE_POR_DEFECTO_S}).` },
      decision: { type: 'string', description: `Id (cf_…) de una decisión de la bandeja que ${DUENO} aprobó con su Sí: autoriza lo irreversible de su categoría en este encargo, sin otra frase ni otra tarjeta.` },
    },
  },
} as const

export interface DepsEncargar {
  manos: Adaptador
  decisor: () => Decisor
  /** El cerebro (inyectable en pruebas). */
  pedir?: (pedido: string, op: OpcionesPedir) => Promise<ResultadoPedido>
  /** Avance en vivo hacia el cliente MCP. */
  progreso?: (p: Progreso & { encargo: string }) => void
  /** Quién llama (clientInfo del MCP), para la bitácora. */
  quien?: string
  /** Se aborta si Daniel detiene el turno (MCP `notifications/cancelled`). */
  senal?: AbortSignal
  /** Fetch para caducar las tarjetas del encargo (inyectable en pruebas). */
  caducar?: typeof fetch
}

export interface RespuestaEncargo {
  encargo: string
  estado: ResultadoPedido['estado']
  ok: boolean
  resultado: string
  evidencia?: string
  /** Solo si hay que volver con Daniel (freno o aclaración). */
  pregunta?: string
  pasos: string[]
  tiempo_s: number
  url_final?: string
  titulo_final?: string
  captura?: string
  ruta?: ResultadoPedido['ruta']
  modelos: string[]
  escalado?: ResultadoPedido['escalado']
  aprendida?: string
  bitacora_id: string
  costo_usd?: number
  /** La persona paró el encargo desde la franja de control. */
  detenido_por?: 'detenido_por_persona' | 'persona_tiene_el_control'
}

/** Estado del encargo en disco para la UI (se reescribe entero en cada avance; escritura atómica). */
function guardarEstado(id: string, datos: Record<string, unknown>): void {
  try {
    const dir = DIR_ENCARGOS()
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const ruta = join(dir, `${id}.json`)
    writeFileSync(`${ruta}.tmp`, JSON.stringify({ id, actualizado: new Date().toISOString(), ...datos }, null, 2), { mode: 0o600 })
    renameSync(`${ruta}.tmp`, ruta)
  } catch { /* el avance en disco nunca tumba el encargo */ }
}

export function preguntaPara(r: Pick<ResultadoPedido, 'estado' | 'detalle'>): string | undefined {
  // Autonomía v2 (instalación original): si ya hay tarjeta en la bandeja, no se le pide frase a nadie.
  if (r.estado === 'requiere_confirmacion' && !esEdicionCliente() && /bandeja|toque|cf_[0-9a-f]{12}/i.test(r.detalle ?? '')) return `Lo irreversible quedó como tarjeta en la bandeja de ${DUENO} (Sí · No · Otro), con su push. NO le pidas una frase: dile en una línea qué espera su toque. Si dice Sí, su respuesta te llega a esta conversación; repite el encargo con \`decision\` = el id de la tarjeta.`
  if (r.estado === 'requiere_confirmacion') return `El freno detuvo el encargo antes de algo irreversible: ${(r.detalle ?? '(sin detalle)').replace(/[.\s]+$/, '')}. Pregúntale a ${DUENO} si lo autoriza; si dice que sí, repite encargar con su respuesta TEXTUAL en cita.`
  if (r.estado === 'aclaracion') return r.detalle ?? `El encargo necesita una aclaración de ${DUENO}.`
  return undefined
}

/**
 * Al terminar, fallar o detenerse un encargo, las manos sueltan sus ventanas y el Halo se apaga YA (falla del 6 oct,
 * 19:43: Daniel detuvo un encargo y el Halo se quedó encima; el servidor MCP es persistente y nunca se desconectaba).
 */
export async function ejecutarEncargar(args: any, deps: DepsEncargar): Promise<{ text: string; error?: boolean; respuesta?: RespuestaEncargo }> {
  const id = `enc-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  const marco = sostenerMarco(deps.manos, undefined, ordenEnDisco(id))
  const senal = deps.senal ? AbortSignal.any([deps.senal, marco.senal]) : marco.senal
  let r: Awaited<ReturnType<typeof encargarSinSoltar>> | undefined
  try {
    r = await encargarSinSoltar(args, { ...deps, senal }, id)
    if (marco.detenida) r = detenidaDesdeFranja(r, marco.detenida)
    return r
  } finally {
    marco.parar()
    // Las tarjetas que nacieron en este encargo caducan con él, salvo la que el encargo devuelve como pregunta.
    const quedan = tarjetasQueQuedan(r?.respuesta)
    await caducarTarjetas(tarjetasDelEncargo().filter(t => !quedan.has(t)), deps.caducar ? { fetcher: deps.caducar } : {}).catch(() => [])
    fijarContextoToque(null)
    await soltarManos(deps.manos)
  }
}

/** Las tarjetas por las que el encargo vuelve a preguntar (requiere_confirmacion con su id): siguen vivas. */
export function tarjetasQueQuedan(r: Pick<RespuestaEncargo, 'estado' | 'resultado' | 'pregunta'> | undefined): Set<string> {
  if (!r || r.estado !== 'requiere_confirmacion') return new Set()
  return new Set(`${r.resultado ?? ''} ${r.pregunta ?? ''}`.match(/cf_[0-9a-f]{12}/g) ?? [])
}

/** Latido del marco (ms) y cuánto vive sin otro: el cerebro piensa varios segundos entre pasos y el marco no parpadea. */
export const LATIDO_MARCO_MS = () => Number(process.env.MANOS_LATIDO_MARCO_MS) || 2_000
const SOSTENER_MARCO_S = 6

/**
 * El marco de trabajo y la franja (3 nov): encendido mientras dure el encargo, sobre la ventana en la que trabajan las manos.
 * Si la persona pulsa «Detener» o «Tomar el control» en la franja, el latido lo ve y corta el encargo (señal), así el
 * cerebro no abre otro intento. Se apaga al soltar (fin, fallo o detención).
 */
export function sostenerMarco(a: Adaptador | undefined, nombre = process.env.MANOS_NOMBRE_AGENTE || AGENTE, orden: (() => string | null) & { ruta?: string } = () => null): { senal: AbortSignal; detenida?: string; parar(): void } {
  const control = new AbortController()
  let x: any = a
  for (let i = 0; x && i < 8 && typeof x.borde !== 'function'; i++) x = x.interno
  const estado: { senal: AbortSignal; detenida?: string; parar(): void } = { senal: control.signal, parar: () => {} }
  const detener = (motivo: string) => { if (!estado.detenida) { estado.detenida = motivo; control.abort(motivo) } }
  const conBorde = !!x && typeof x.borde === 'function'
  let latiendo = false
  const latir = async (nuevo = false) => {
    // La misma franja, espejada en la conversación: la app deja la orden en disco y este latido la cumple.
    const o = orden()
    if (o) { detener(o); if (conBorde) await x.borde({ apagar: true, motivo: o === 'control' ? 'toma_control' : 'detener' }).catch(() => null); return }
    if (!conBorde) return
    const r = await x.borde({ encender: true, nuevo, nombre, sostener_s: SOSTENER_MARCO_S }).catch(() => null)
    if (r?.esta_detenida) detener(r.esta_detenida)
  }
  void latir(true)
  const t = setInterval(() => void latir(), LATIDO_MARCO_MS())
  t.unref?.()
  // «Detener» o «Tomar el control» desde la conversación (17 dic 2026): la app deja `<id>.detener` y antes esperaba al
  // latido (mediana 1,7 s medida); ahora la carpeta se vigila y la orden se cumple al instante. El latido sigue de respaldo.
  let vigia: FSWatcher | null = null
  const ruta = orden.ruta
  if (ruta) {
    try {
      const dir = DIR_ENCARGOS()
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const archivo = ruta.slice(dir.length + 1)
      vigia = watch(dir, (_e, nombre) => {
        if (latiendo || (nombre && String(nombre) !== archivo)) return
        latiendo = true
        void latir().finally(() => { latiendo = false })
      })
      vigia.unref?.()
      vigia.on('error', () => { vigia?.close(); vigia = null })
    } catch { vigia = null }
  }
  estado.parar = () => { clearInterval(t); vigia?.close(); vigia = null }
  return estado
}

/** La respuesta del encargo cuando la persona lo paró desde la franja: un error con nombre que dice no reintentar. */
function detenidaDesdeFranja(r: { text: string; error?: boolean; respuesta?: RespuestaEncargo }, motivo: string): { text: string; error?: boolean; respuesta?: RespuestaEncargo } {
  const control = motivo === 'control'
  const resultado = control
    ? `${DUENO_M} tomó el control desde la franja (persona_tiene_el_control): la ventana es suya. No reintentes ni busques otra vía; dile en una línea dónde quedó el encargo y espera a que te lo pida.`
    : `${DUENO_M} detuvo el encargo desde la franja (detenido_por_persona). No reintentes; dile en una línea dónde quedó.`
  if (!r.respuesta) return { text: resultado, error: true }
  const respuesta: RespuestaEncargo = { ...r.respuesta, estado: 'fallo', ok: false, resultado, detenido_por: control ? 'persona_tiene_el_control' : 'detenido_por_persona' }
  return { text: JSON.stringify(respuesta, null, 1), respuesta }
}

/** Primera capa del adaptador que sabe soltar (Freno → casa); `soltar` en ArbrainManos también apaga el Halo de la sesión. */
export async function soltarManos(a: Adaptador | undefined): Promise<void> {
  let x: any = a
  for (let i = 0; x && i < 8; i++, x = x.interno) if (typeof x.soltar === 'function') { await Promise.resolve(x.soltar()).catch(() => {}); return }
}

/**
 * Orden de la conversación (3 nov): la app de Arbrain escribe `<encargos>/<id>.detener` con «detener» o «control»
 * (los botones de la franja espejada en el chat). Se lee una vez y se borra.
 */
export function ordenEnDisco(id: string): (() => string | null) & { ruta: string } {
  const ruta = join(DIR_ENCARGOS(), `${id}.detener`)
  const leer = () => {
    if (!existsSync(ruta)) return null
    let o = ''
    try { o = readFileSync(ruta, 'utf8').trim() } catch { return null }
    try { unlinkSync(ruta) } catch { /* otro latido ya la tomó */ }
    return o === 'control' ? 'control' : 'detener'
  }
  return Object.assign(leer, { ruta })
}

/** El primer avance de todo encargo: corto, para decirlo en voz, y con cómo pararlo. */
export const ACUSE = 'recibido; empiezo ya (se puede detener: Detener o interrumpir)'

/** El paso en palabras de las fases sin paso propio (los pasos de herramienta traen el suyo: `pasoHumano`). */
const PASO_DE_FASE: Partial<Record<Progreso['fase'], string>> = { inicio: 'empezando', receta: 'corriendo una receta guardada', modelo: 'pensando el siguiente paso', escala: 'pasándoselo a Opus', cierre: 'verificando y cerrando' }

async function encargarSinSoltar(args: any, deps: DepsEncargar, idDado?: string): Promise<{ text: string; error?: boolean; respuesta?: RespuestaEncargo }> {
  const pedido = typeof args?.pedido === 'string' ? args.pedido.trim() : ''
  const cita = typeof args?.cita === 'string' ? args.cita.trim() : ''
  if (!pedido) return { text: 'encargar necesita `pedido` (qué hay que lograr).', error: true }
  if (!cita) return { text: `encargar necesita \`cita\`: las palabras textuales de ${DUENO}. Sin ellas el freno no tiene a quién obedecer.`, error: true }
  // Edición cliente: la cita es la autoridad del freno, así que tiene que salir de lo que la persona escribió de verdad.
  if (esEdicionCliente() && !citaReal(cita)) return { text: `FRENO (cita): ${MENSAJE_CITA_FALSA}`, error: true }
  const id = idDado ?? `enc-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  // Autonomía v2: si el freno pide su toque, la tarjeta recomienda con sus palabras; una decisión aprobada lo cubre.
  fijarContextoToque({ pedido: cita || pedido, decisiones: typeof args?.decision === 'string' ? [args.decision.trim()] : [] })
  const tope = Math.min(600, Math.max(10, Number(args?.tope_s) || TOPE_POR_DEFECTO_S))
  const lineas: string[] = []
  // La franja para la conversación: qué decir y dónde dejar «detener» o «control» (ordenEnDisco).
  const franja = { texto: tr('{agente} está trabajando', { agente: process.env.MANOS_NOMBRE_AGENTE || AGENTE }), orden: `${id}.detener`, valores: ['detener', 'control'] }
  // Reloj (5 nov 2026, Daniel: «incluso si pudieras poner un temporizador»): desde cuándo corre y qué hace ahora, en
  // palabras, para que el chat cuente los segundos solo y diga el paso sin leer texto de las apps.
  const inicio = new Date().toISOString()
  let paso = 'empezando'
  guardarEstado(id, { estado: 'en_curso', pedido: pedido.slice(0, 200), inicio, fase: 'inicio', mensaje: 'encargo recibido', paso, pasos: 0, ms: 0, quien: deps.quien, franja })
  // Acuse temprano (17 dic 2026, voz): el primer avance sale YA, antes de cargar el cerebro, y dice cómo cortarlo.
  // Una conversación de voz puede decirlo mientras el encargo arranca; interrumpir el turno o Detener lo paran.
  try { deps.progreso?.({ fase: 'inicio', mensaje: ACUSE, paso: 'empezando', pasos: 0, ms: 0, encargo: id }) } catch { /* el cliente se fue */ }
  if (deps.senal?.aborted) {
    guardarEstado(id, { estado: 'fallo', pedido: pedido.slice(0, 200), inicio, mensaje: 'detenido antes de empezar', pasos: 0 })
    return { text: JSON.stringify({ encargo: id, estado: 'fallo', ok: false, resultado: `${DUENO_M} lo detuvo antes de empezar: no se tocó nada.`, pasos: [], tiempo_s: 0 }), error: true }
  }
  const pedirFn = deps.pedir ?? (await import('./cerebro.js')).pedir
  const progreso = (p: Progreso) => {
    if (p.fase === 'paso') lineas.push(p.mensaje)
    paso = p.paso ?? PASO_DE_FASE[p.fase] ?? paso
    guardarEstado(id, { estado: p.fase === 'fin' ? 'cerrando' : 'en_curso', pedido: pedido.slice(0, 200), inicio, fase: p.fase, mensaje: p.mensaje, paso, pasos: p.pasos, ms: p.ms, ultimos: lineas.slice(-6), quien: deps.quien, franja })
    try { deps.progreso?.({ ...p, encargo: id }) } catch { /* el cliente se fue: el encargo sigue */ }
  }
  let r: ResultadoPedido
  try {
    r = await pedirFn(pedido, { manos: deps.manos, decisor: deps.decisor, cita, origen: 'encargar', silencio: true, captura: args?.captura !== false, perfil: typeof args?.perfil === 'string' ? args.perfil : undefined, presupuestoMs: tope * 1000, progreso, senal: deps.senal })
  } catch (e) {
    const msg = (e as Error).message
    guardarEstado(id, { estado: 'fallo', pedido: pedido.slice(0, 200), mensaje: msg.slice(0, 300), pasos: lineas.length })
    return { text: JSON.stringify({ encargo: id, estado: 'fallo', ok: false, resultado: `el cerebro no pudo correr: ${msg}` }), error: true }
  }
  const { resumirPasos } = await import('./cerebro.js')
  const respuesta: RespuestaEncargo = {
    encargo: id, estado: r.estado, ok: r.ok,
    resultado: r.detalle ?? (r.ok ? 'hecho' : 'sin detalle'),
    ...(r.evidencia ? { evidencia: r.evidencia } : {}),
    ...(preguntaPara(r) ? { pregunta: preguntaPara(r) } : {}),
    pasos: resumirPasos(r.pasos ?? []),
    tiempo_s: Number((r.ms / 1000).toFixed(1)),
    ...(r.url_final ? { url_final: r.url_final } : {}), ...(r.titulo_final ? { titulo_final: r.titulo_final } : {}),
    ...(r.captura ? { captura: r.captura } : {}),
    ruta: r.ruta, modelos: r.intentos.map(i => i.modelo),
    ...(r.escalado ? { escalado: r.escalado } : {}), ...(r.aprendida ? { aprendida: r.aprendida } : {}),
    bitacora_id: r.id,
    costo_usd: Number(r.intentos.reduce((s, i) => s + (i.costo_usd ?? 0), 0).toFixed(4)),
  }
  guardarEstado(id, { estado: r.estado, pedido: pedido.slice(0, 200), inicio, ok: r.ok, resultado: respuesta.resultado.slice(0, 300), pregunta: respuesta.pregunta, pasos: respuesta.pasos, tiempo_s: respuesta.tiempo_s, url_final: respuesta.url_final, captura: respuesta.captura, bitacora_id: r.id, quien: deps.quien })
  // Un fallo o una pregunta no son error del protocolo: el modelo debe leer la respuesta y decidir.
  return { text: JSON.stringify(respuesta, null, 1), respuesta }
}
