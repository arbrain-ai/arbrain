/**
 * La Cabina — las manos de Levy sobre la interfaz de Arbrain.
 *
 * Dos verbos: `mostrar` pinta una vista viva DENTRO de la conversación y
 * `abrir` lleva a Daniel a la sección completa de Arbrain (3 oct 2026: nada saca de Arbrain; sfcal y sfmap
 * quedan como nombres viejos que caen en Calendario y Lienzo).
 *
 * El contrato es deliberadamente pequeño: la herramienta NO devuelve datos ni
 * HTML. Lo que se persiste es la INVOCACIÓN (vista + parámetros) dentro del
 * snapshot del turno; el cliente monta el componente real y lee la fuente viva
 * cada vez. Así una conversación recargada muestra datos frescos, no una foto.
 *
 * Este módulo es puro (sin SDK ni red) para que lo compartan el servidor MCP
 * por stdio del runtime de Claude y las dynamicTools del runtime de Codex.
 */

import { ESFUERZOS } from './harness/tipos.js'
import { PERFILES, PERFIL_EN_PALABRAS, esPerfil } from './perfiles.js'
import { DUENO, DUENO_M, PERSONAS, PERSONA_DUENO, REPO_TXT, SEGUNDA, SITIOS_VIGILADOS, dueno } from '../dueno.js'
import { validarDocumento } from './documento.js'
import { ayudaDeCliente, ayudaOriginal } from './ayuda.js'
import { esEdicionCliente } from '../edicion.js'
import { CABINA_SUBAGENTES } from '../cliente/politica-agentes.js'
import { subagentesClienteEncendidos } from '../cliente/subagentes-sdk.js'
import { buscar as buscarEnArchivero, describir, guardar as guardarEnArchivero, leer as leerArchivero, limpiarVista, pedirAbrir, sacar as sacarDelArchivero } from './archivero.js'
import { anotarBitacora, clientesVivos, describirPanel, emitir, emitirMapa, esperarAcuses, esperarAjustes, informe, informeMapa } from './panel-bus.js'
import { ACCIONES_JUEGO, ACCIONES_MAPA, MAPA_DESCRIPTION, esAccionJuego, parseJuego, parseMapa, resumenOrden, type OrdenBus } from './mapa.js'
import { listarPartidasDisco, resolverPartida, textoPartidas } from './mapa-partidas.js'
import { vetoDirecto, vetoEntrada } from './modo-directo.js'
import { aplicar as aplicarAjustes, describir as describirAjustesTodas, DONDES, idDeSeccion, leer as leerAjustes, NOMBRES as NOMBRES_SECCION, NOMBRES_DONDE, SECCIONES } from './panel-ajustes.js'

export const VISTAS = ['calendario', 'objetivos', 'centro', 'lienzo', 'reporte', 'negocio', 'estrategia', 'bi', 'trabajos', 'finanzas', 'contenido', 'rutinas', 'servidores', 'memoria', 'equipo', 'documento', 'diario', 'salud', 'masterclass', 'explorador', 'cohorte', 'casa', 'perro', 'historia', 'mundo', 'marcador'] as const
export const QUIENES = PERSONAS
export const SECCIONES_NEGOCIO = ['avatar', 'oferta', 'embudo', 'sistema', 'canal-levy'] as const
export const DESTINOS = ['calendario', 'objetivos', 'hoy', 'centro', 'contenido', 'lienzo', 'rutinas', 'finanzas', 'sfcal', 'sfmap'] as const
export const ALCANCES = ['dia', 'semana', 'mes'] as const

export type Vista = typeof VISTAS[number]
export type Destino = typeof DESTINOS[number]
export type Alcance = typeof ALCANCES[number]

/**
 * Edición cliente (carril U, 11 oct 2026): lo único que existe en la app del alumno. Misma lista que la web
 * (arbrain/src/lib/edicion.ts › VISTAS_CLIENTE y SECCIONES_PANEL_CLIENTE); el resto son vistas del negocio de la
 * instalación original y no se ofrecen ni se aceptan. Tu negocio y Business Intelligence (8 nov 2026) sí viajan, como
 * motor vacío que lee el cerebro y las fuentes del dueño. Finanzas (26 nov 2026) viaja como la del alumno: sus meses cerrados y
 * sus estados de cuenta, nunca la de la instalación original.
 */
export const VISTAS_CLIENTE = ['calendario', 'lienzo', 'memoria', 'documento', 'explorador', 'negocio', 'estrategia', 'bi', 'finanzas'] as const satisfies readonly Vista[]
export const DESTINOS_CLIENTE = ['lienzo'] as const satisfies readonly Destino[]
export const SECCIONES_PANEL_CLIENTE = ['calendario', 'lienzo', 'negocio', 'estrategia', 'bi', 'finanzas', 'explorador', 'extensiones', 'taller'] as const satisfies readonly (typeof SECCIONES)[number][]
/** Vistas de `mostrar` según la edición. */
export const vistasEdicion = (cliente = esEdicionCliente()): readonly Vista[] => cliente ? VISTAS_CLIENTE : VISTAS
/** Destinos de `abrir` según la edición. */
export const destinosEdicion = (cliente = esEdicionCliente()): readonly Destino[] => cliente ? DESTINOS_CLIENTE : DESTINOS

export interface MostrarInput { vista: Vista; alcance?: Alcance; fecha?: string; paginaId?: string; titulo?: string; enfoque?: string; seccion?: typeof SECCIONES_NEGOCIO[number]; agenteId?: number; fijar?: boolean; zona?: string; ruta?: string; compararCon?: string; versiones?: string[]; tiempo?: number; soltar?: boolean; pestana?: string; guardar?: boolean; quien?: typeof QUIENES[number]; icono?: string; modo?: 'tu-casa'; repetir?: boolean; telefono?: boolean }
export interface AbrirInput { destino: Destino; alcance?: Alcance; fecha?: string; paginaId?: string; zona?: string; motivo?: string }

// Dieta de contexto (27 oct 2026): estas descripciones viajan en CADA turno. Dicen qué hace la herramienta y cuándo usarla;
// el detalle (qué pinta cada vista, campos finos, reglas largas) vive en ./ayuda.ts y lo devuelve `ayuda {tema}`.
// Sin fechas fijas: se vencen solas. Sensor: dieta.test.ts (tope TOPE_CABINA).
export const MOSTRAR_DESCRIPTION = `Muestra a ${DUENO} en el chat una vista viva con datos reales (no ves sus cifras: no las afirmes sin consultar). Sale ARRIBA de tu texto: di «arriba» y pregunta al final. Úsala si ahorra explicación, una o dos por turno; no escribe nada. lienzo pide paginaId (zona encuadra); documento, ruta (archivo o carpeta, no código). fijar, soltar, guardar y telefono solo si lo pide; con «NO confirmado» no afirmes que quedó. Para enseñar, conversa en texto plano. Vistas y campos: ayuda {tema:"<vista>"}.`
export const ATENDER_DESCRIPTION = `Marca como leídos avisos de la campana que ${DUENO} ya vio o conversaron (ids de «LO QUE LLEGÓ» o de la vista reporte). todos:true solo si lo pide. No borra nada.`
export const DELEGAR_DESCRIPTION = `Lanza un subagente en el Studio: proceso propio sin pantalla ni permisos que aprobar (bypass; sobrevive a reinicios). Encargo acotado con su Definición de Terminado (qué es hecho y cómo se verifica hoy). Al salir te despierta aquí; su pregunta es tuya (retomar); la de ${DUENO}, aquí en 1:3:1. Código del repo: trabaja en su worktree. Confirma antes si escribe fuera de /tmp o toca algo de ${DUENO}. Detalle: ayuda {tema:"delegar"}.`
export const RETOMAR_DESCRIPTION = `Seguimiento a un subagente tuyo (agenteId): si terminó, abre otro turno en su sesión; si trabaja, lo toma al acabar su paso. modelo/esfuerzo cambian desde ese turno. Sus preguntas son tuyas; si necesitas a ${DUENO}, 1:3:1. Para cortar, detener.`
export const DETENER_DESCRIPTION = `Corta el paso en curso de un subagente tuyo sin cerrarlo ni perder su sesión (descarta su cola y te la devuelve); retomar lo reanuda. Para terminar, cerrar.`
export const INTERACTIVO_DESCRIPTION = `Abre la sesión de un subagente tuyo (si no trabaja) en una terminal del Taller para que ${DUENO} entre a mano. Solo si lo pide.`
export const CERRAR_DESCRIPTION = `Cierra un subagente tuyo cuando terminó o ${DUENO} lo pide: libera su lugar y registra sus tokens. Su conversación queda en disco. Nunca cierra terminales de ${DUENO}.`
export const ABRIR_DESCRIPTION = `Lleva a ${DUENO} a la sección completa de Arbrain cuando la vista se queda corta o lo pide («llévame al calendario»). Navega al terminar tu respuesta (puede cancelar); una vez por turno.`
export const textoConversacion = (quien: string) => `Conversaciones del chat de ${quien}, solo si lo pide. crear (default): una NUEVA fijada con titulo y mensaje; otro turno tuyo la trabaja sin ver esta (el mensaje lleva el contexto; abrir:true la abre). listar · renombrar · fijar|desfijar · enviar {id,mensaje}: escribes como Levy, nunca como ${quien}, y arranca su turno. Detalle: ayuda {tema:"conversaciones"}.`
export const CONVERSACION_DESCRIPTION = textoConversacion(DUENO)
export const AYUDA_DESCRIPTION = `Detalle a demanda: qué pinta cada vista y las reglas largas de cada herramienta. tema = vista o herramienta («cohorte», «delegar»); sin tema, el índice. Úsala cuando dudes.`

const DATE = /^\d{4}-\d{2}-\d{2}$/
const PAGE = /^[A-Za-z0-9_-]{1,100}$/

function validDate(value: unknown): string | undefined {
  if (value == null || value === '') return undefined
  if (typeof value !== 'string' || !DATE.test(value)) throw new Error('fecha debe ser YYYY-MM-DD.')
  const d = new Date(value + 'T12:00:00Z')
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error('fecha no existe en el calendario.')
  return value
}
function validPage(value: unknown): string | undefined {
  if (value == null || value === '') return undefined
  if (typeof value !== 'string' || !PAGE.test(value)) throw new Error('paginaId inválido.')
  return value
}
function validText(value: unknown, max: number): string | undefined {
  if (value == null || value === '') return undefined
  if (typeof value !== 'string') throw new Error('Se esperaba texto.')
  return value.slice(0, max)
}
function oneOf<T extends string>(value: unknown, options: readonly T[], field: string, required = false): T | undefined {
  if (value == null || value === '') { if (required) throw new Error(`${field} es obligatorio (${options.join('|')}).`); return undefined }
  if (typeof value !== 'string' || !(options as readonly string[]).includes(value)) throw new Error(`${field} debe ser ${options.join('|')}.`)
  return value as T
}

export function parseMostrar(raw: unknown): MostrarInput {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const vista = oneOf(o.vista, vistasEdicion(), 'vista', true)!
  const input: MostrarInput = { vista, alcance: oneOf(o.alcance, ALCANCES, 'alcance'), fecha: validDate(o.fecha), paginaId: validPage(o.paginaId), titulo: validText(o.titulo, 120), enfoque: validText(o.enfoque, 280) }
  if (vista === 'lienzo' && !input.paginaId) throw new Error('La vista lienzo necesita paginaId (la página de canvas que quieres mostrar).')
  if (o.zona != null && o.zona !== '') {
    if (vista !== 'lienzo') throw new Error('zona solo aplica a la vista lienzo.')
    input.zona = validText(o.zona, 120)!.trim()
  }
  // El ícono de la pestaña (22 dic 2026): el catálogo vive en la app, que ignora uno desconocido y lo deduce del nombre.
  if ((vista === 'documento' || vista === 'lienzo') && typeof o.icono === 'string' && /^[a-z]{2,20}$/.test(o.icono)) input.icono = o.icono
  if (vista === 'negocio') input.seccion = oneOf(o.seccion, SECCIONES_NEGOCIO, 'seccion')
  if (o.modo != null || o.repetir != null) {
    if (vista !== 'casa') throw new Error('modo y repetir solo aplican a la vista casa.')
    if (o.modo != null) input.modo = oneOf(o.modo, ['tu-casa'] as const, 'modo')
    if (o.repetir != null && typeof o.repetir !== 'boolean') throw new Error('repetir debe ser true o false.')
    if (o.repetir === true) input.repetir = true
  }
  if (o.quien != null) {
    if (vista !== 'diario') throw new Error('quien solo aplica a la vista diario.')
    input.quien = oneOf(o.quien, QUIENES, 'quien')
  }
  if (vista === 'trabajos' && o.agenteId != null) {
    if (!Number.isInteger(o.agenteId) || (o.agenteId as number) < 0) throw new Error('agenteId debe ser el número de terminal.')
    input.agenteId = o.agenteId as number
  }
  if (vista === 'documento') {
    if (typeof o.ruta !== 'string' || !o.ruta.trim()) throw new Error('La vista documento necesita ruta (relativa al repo, ~/Developer/… o /tmp/…).')
    const doc = validarDocumento(o.ruta)
    if ('error' in doc) throw new Error(doc.error)
    input.ruta = o.ruta.trim()
    const medio = doc.tipo === 'video' || doc.tipo === 'imagen'
    if (o.compararCon != null && o.compararCon !== '') {
      if (typeof o.compararCon !== 'string') throw new Error('compararCon debe ser "HEAD" o una ruta.')
      const otra = o.compararCon.trim()
      if (doc.tipo === 'md' || doc.tipo === 'txt') {
        if (otra !== 'HEAD') { const v = validarDocumento(otra); if ('error' in v) throw new Error(`compararCon: ${v.error}`) }
      } else if (medio) {
        // Video o imagen: la otra versión debe ser del mismo tipo (se ven lado a lado o alternando).
        const v = validarDocumento(otra)
        if ('error' in v) throw new Error(`compararCon: ${v.error}`)
        if (v.tipo !== doc.tipo) throw new Error(`compararCon: la otra versión debe ser ${doc.tipo}, no ${v.tipo}.`)
      } else throw new Error('compararCon solo aplica a .md/.txt (cambios marcados), video e imagen (versiones lado a lado).')
      input.compararCon = otra
    }
    if (o.versiones != null) {
      if (!medio) throw new Error('versiones solo aplica a video e imagen.')
      if (!Array.isArray(o.versiones) || o.versiones.length > 6 || o.versiones.some(x => typeof x !== 'string')) throw new Error('versiones debe ser una lista de hasta 6 rutas.')
      const lista = (o.versiones as string[]).map(x => x.trim()).filter(Boolean)
      for (const x of lista) { const v = validarDocumento(x); if ('error' in v) throw new Error(`versiones: ${v.error}`); if (v.tipo !== doc.tipo) throw new Error(`versiones: «${x}» debe ser ${doc.tipo}, no ${v.tipo}.`) }
      if (lista.length) input.versiones = lista
    }
    if (o.tiempo != null) {
      if (doc.tipo !== 'video' && doc.tipo !== 'audio') throw new Error('tiempo solo aplica a video y audio.')
      if (typeof o.tiempo !== 'number' || !Number.isFinite(o.tiempo) || o.tiempo < 0 || o.tiempo > 86_400) throw new Error('tiempo debe ser segundos desde el inicio (número ≥ 0).')
      input.tiempo = Math.round(o.tiempo * 1000) / 1000
    }
  } else if (o.ruta != null || o.compararCon != null || o.versiones != null || o.tiempo != null) throw new Error('ruta, compararCon, versiones y tiempo solo aplican a la vista documento.')
  if (o.fijar != null && typeof o.fijar !== 'boolean') throw new Error('fijar debe ser true o false.')
  if (o.fijar === true) input.fijar = true
  if (o.soltar != null && typeof o.soltar !== 'boolean') throw new Error('soltar debe ser true o false.')
  if (o.soltar === true) { if (input.fijar) throw new Error('fijar y soltar a la vez no tiene sentido.'); input.soltar = true }
  if (o.pestana != null && o.pestana !== '') {
    if (o.soltar !== true) throw new Error('pestana solo aplica con soltar:true.')
    if (typeof o.pestana !== 'string' || o.pestana.length > 120) throw new Error('pestana debe ser el id que devuelve panel {accion:"listar"}.')
    input.pestana = o.pestana.trim()
  }
  // «Ábrelo en mi teléfono» (14 oct 2026): la fija en el panel (uno solo para todos sus aparatos) y le manda un push.
  if (o.telefono != null && typeof o.telefono !== 'boolean') throw new Error('telefono debe ser true o false.')
  if (o.telefono === true) {
    if (esEdicionCliente()) throw new Error('telefono no está disponible en esta edición.')
    if (input.soltar) throw new Error('telefono y soltar a la vez no tiene sentido.')
    input.telefono = true
    input.fijar = true
  }
  if (o.guardar != null && typeof o.guardar !== 'boolean') throw new Error('guardar debe ser true o false.')
  if (o.guardar === true) { if (input.soltar) throw new Error('guardar y soltar a la vez no tiene sentido: guardar ya la saca de la barra.'); input.guardar = true }
  return input
}

export function parseAbrir(raw: unknown): AbrirInput {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const destino = oneOf(o.destino, destinosEdicion(), 'destino', true)!
  const input: AbrirInput = { destino, alcance: oneOf(o.alcance, ALCANCES, 'alcance'), fecha: validDate(o.fecha), paginaId: validPage(o.paginaId), motivo: validText(o.motivo, 200) }
  if (o.zona != null && o.zona !== '') {
    if (destino !== 'lienzo' && destino !== 'sfmap') throw new Error('zona solo aplica al lienzo.')
    input.zona = validText(o.zona, 120)!.trim()
  }
  // Sin paginaId la sección Lienzo abre el último lienzo usado (3 oct 2026); la zona sí necesita página.
  if (input.zona && !input.paginaId) throw new Error('zona necesita paginaId.')
  return input
}

const LABEL: Record<string, string> = { diario: 'reporte diario', documento: 'documento', reporte: 'reporte',  negocio: 'negocio', estrategia: 'estrategia', bi: 'business intelligence', trabajos: 'trabajos', calendario: 'calendario', objetivos: 'objetivos', hoy: 'hoy', centro: 'finanzas · lo que entra', contenido: 'contenido', lienzo: 'lienzo', rutinas: 'rutinas', finanzas: 'finanzas', servidores: 'servidores', memoria: 'memoria y contexto', equipo: 'equipo', salud: 'salud', masterclass: 'masterclass', explorador: 'archivos', cohorte: 'cohorte', casa: 'casa', perro: 'perro', mundo: 'mundo', sfcal: 'calendario', sfmap: 'lienzo' }
const ALC: Record<Alcance, string> = { dia: 'día', semana: 'semana', mes: 'mes' }

/** Ejecuta un verbo de la cabina. Solo valida y confirma: la vista la monta el cliente. */
export function callCabina(tool: string, raw: unknown): { text: string; error?: boolean } {
  try {
    if (tool === 'mostrar') {
      const v = parseMostrar(raw)
      if (v.guardar) {
        const conversacion = (() => { try { return scopeDeCabina().conversationId } catch { return undefined } })()
        const e = guardarEnArchivero(v as unknown as Record<string, unknown>, { conversacion })
        const copia = e.rutaOriginal ? ` Vivía en /tmp: se copió a ${e.input.ruta} y la entrada apunta a la copia.` : ''
        return { text: `«${e.nombre}» guardada en el archivero de ${DUENO} (${e.id}; «+ › Guardadas»).${copia} ${v.fijar ? 'Además quedó abierta como pestaña, marcada como guardada.' : 'No queda en la barra: se reabre desde Guardadas o con archivero {accion:"abrir"}.'}` }
      }
      if (v.vista === 'documento') {
        const nombre = v.titulo ? `«${v.titulo}» (${v.ruta})` : v.ruta
        if (v.soltar) return { text: `Pestaña del documento ${nombre} quitada del panel de ${DUENO} (si estaba fijada).` }
        return { text: `Documento ${nombre}${v.compararCon ? (/\.(md|markdown|txt)$/i.test(v.ruta ?? '') || v.compararCon === 'HEAD' ? ` con cambios marcados contra ${v.compararCon}` : ` comparado con ${v.compararCon}`) : ''}${v.versiones?.length ? ` (+${v.versiones.length} versiones)` : ''}${v.tiempo != null ? ` abierto en ${v.tiempo} s` : ''} mostrado a ${DUENO} ${v.fijar ? 'en la conversación y fijado como pestaña del panel' : 'en la conversación'}. Se refresca solo si el archivo cambia. Sigue tu respuesta; no repitas su contenido.` }
      }
      if (v.soltar) return { text: `Vista ${LABEL[v.vista]} quitada del panel de ${DUENO} (si estaba fijada).` }
      const detail = [v.alcance && ALC[v.alcance], v.fecha, v.paginaId && `página ${v.paginaId}`, v.zona && `zona «${v.zona}»`].filter(Boolean).join(', ')
      return { text: `Vista ${LABEL[v.vista]}${detail ? ` (${detail})` : ''} mostrada a ${DUENO} ${v.fijar ? 'en la conversación y fijada en el panel' : 'en la conversación'} con datos en vivo. No viste sus datos: si vas a citarlos, consúltalos por su fuente. Sigue tu respuesta; no repitas lo que la vista ya enseña.` }
    }
    if (tool === 'abrir') {
      const v = parseAbrir(raw)
      return { text: `Al terminar tu respuesta Arbrain llevará a ${DUENO} a ${LABEL[v.destino]}${v.fecha ? ` (${v.fecha})` : ''}; puede cancelarlo. Cierra tu respuesta sin esperar confirmación de la navegación.` }
    }
    throw new Error(`Herramienta desconocida: ${tool}`)
  } catch (error) {
    return { text: error instanceof Error ? error.message : 'Invocación inválida.', error: true }
  }
}

// Schemas magros: tipos y enums; lo que antes explicaba cada campo vive en ayuda {tema:"campos_<herramienta>"}.
const S = { type: 'string' } as const
const B = { type: 'boolean' } as const
const N = { type: 'number' } as const
const LISTA = { type: 'array', items: S } as const
const AGENTE = { type: 'integer' } as const
/** Los niveles de la casa; el catálogo vivo de cada modelo decide al lanzar cuáles acepta (catalogo-delegar.ts). */
const ESFUERZO = { type: 'string', enum: [...ESFUERZOS] } as const
const alcanceSchema = { type: 'string', enum: [...ALCANCES] }
const paginaSchema = S

export const ARCHIVERO_DESCRIPTION = `Lo guardado en el archivero de ${DUENO} («+ › Guardadas»): listar | abrir {id o nombre} (como pestaña) | sacar {id o nombre} (no borra el archivo). Para guardar: mostrar guardar:true, solo si lo pide.`

export const PANEL_DESCRIPTION = `Pestañas que ${DUENO} tiene abiertas AHORA, según su app. listar: cuáles y dónde viven; úsala antes de afirmar qué ve (sin app conectada da error). secciones: lee o cambia el menú «+» (Ajustes › Panel), solo si lo pide; «NO confirmado» = escrita sin aplicar. Detalle: ayuda {tema:"panel"}.`

/**
 * Caja de siguiente paso (23 nov 2026, paridad con el `wrap_up` de la app de Claude que Daniel vio en vivo): el turno
 * cierra con la decisión lista para un toque. La app la pinta bajo la respuesta (ChatPanel, CajaSiguiente) leyendo el
 * input de esta herramienta; tocar una opción envía su `mensaje`. Sin estado en el servidor: el input es la caja.
 */
export const SIGUIENTE_DESCRIPTION = `Último paso del turno si queda una decisión de ${DUENO}: caja bajo tu respuesta con pregunta y 2–3 botones; recomendada:true en la tuya; mensaje = lo que se envía al tocar. Detalle: ayuda {tema:"siguiente"}.`

/**
 * Llave segura (24 nov 2026, referente `request_secret` de T3 Code): la llave nunca pasa por el chat. La tarjeta manda el
 * valor directo al daemon, que lo escribe en el .env del proyecto (0600); a Levy le vuelve solo el nombre. Ver llave-segura.ts.
 */
export const textoPedirLlave = (quien: string) => `Pide a ${quien} una llave o secreto (API key, token) en una tarjeta segura, nunca pegada en el chat: va directo al .env del proyecto y te vuelve solo su nombre. Detalle: ayuda {tema:"pedir_llave"}.`
export const PEDIR_LLAVE_DESCRIPTION = textoPedirLlave(DUENO)

/** Texto corto de `despertador` para el dueño `quien` (igual en las dos ediciones); el largo, en ayuda. */
export const textoDespertador = (quien: string) => `Despertadores durables de esta conversación («despiértame en 5 min», «revisa cada hora»): al vencer te llega aquí tu texto aunque el servidor se reinicie; ${quien} ve los pendientes. En vez de CronCreate o loop. crear (texto para ti + enMinutos, aLas «HH:MM» o cadaMinutos ≥ 5) | listar | cancelar {id}. Detalle: ayuda {tema:"despertador"}.`
export const DESPERTADOR_DESCRIPTION = textoDespertador(DUENO)

const obj = <P extends Record<string, unknown>, R extends readonly string[] = readonly []>(properties: P, required?: R, cerrado = false) =>
  ({ type: 'object', ...(cerrado ? { additionalProperties: false } : {}), ...(required ? { required } : {}), properties }) as const

export const CABINA_TOOLS = [
  { name: 'mostrar', description: MOSTRAR_DESCRIPTION, inputSchema: obj({
    vista: { type: 'string', enum: [...VISTAS] }, alcance: alcanceSchema, fecha: S, paginaId: paginaSchema,
    titulo: S, icono: S, enfoque: S, seccion: { type: 'string', enum: [...SECCIONES_NEGOCIO] }, quien: { type: 'string', enum: [...QUIENES] },
    agenteId: AGENTE, modo: { type: 'string', enum: ['tu-casa'] }, repetir: B, fijar: B, zona: S, ruta: S, compararCon: S,
    versiones: LISTA, tiempo: N, soltar: B, pestana: S, guardar: B, telefono: B,
  }, ['vista'] as const, true) },
  { name: 'archivero', description: ARCHIVERO_DESCRIPTION, inputSchema: obj({
    accion: { type: 'string', enum: ['listar', 'abrir', 'sacar'] }, id: S,
  }, ['accion'] as const) },
  { name: 'panel', description: PANEL_DESCRIPTION, inputSchema: obj({
    accion: { type: 'string', enum: ['listar', 'secciones'] },
    ocultar: LISTA, mostrar: LISTA, orden: LISTA, restablecer: B,
    donde: { type: 'string', enum: ['izquierda', 'derecha', 'principal'] },
  }, ['accion'] as const) },
  { name: 'abrir', description: ABRIR_DESCRIPTION, inputSchema: obj({
    destino: { type: 'string', enum: [...DESTINOS] }, alcance: alcanceSchema, fecha: S, paginaId: paginaSchema, zona: S, motivo: S,
  }, ['destino'] as const) },
  { name: 'despertador', description: DESPERTADOR_DESCRIPTION, inputSchema: obj({
    accion: { type: 'string', enum: ['crear', 'listar', 'cancelar'] }, texto: S, enMinutos: N, aLas: S, cadaMinutos: N, veces: N, id: S,
  }, ['accion'] as const) },
  { name: 'atender', description: ATENDER_DESCRIPTION, inputSchema: obj({ ids: LISTA, todos: B }) },
  { name: 'delegar', description: DELEGAR_DESCRIPTION, inputSchema: obj({
    nombre: S, harness: { type: 'string', enum: ['claude', 'codex', 'opencode', 'gemini', 'qwen', 'abliterated', 'antigravity'] }, encargo: { type: 'string', maxLength: 2000 }, cwd: S, modelo: S, esfuerzo: ESFUERZO, aislamiento: { type: 'string', enum: ['worktree', 'carpeta'] },
    perfil: { type: 'string', enum: [...PERFILES] }, plan: { anyOf: [{ type: 'boolean' }, { type: 'string' }] },
  }, undefined, true) },
  { name: 'retomar', description: RETOMAR_DESCRIPTION, inputSchema: obj({ agenteId: AGENTE, texto: { type: 'string', maxLength: 4000 }, modelo: S, esfuerzo: ESFUERZO }, ['agenteId', 'texto'] as const) },
  { name: 'detener', description: DETENER_DESCRIPTION, inputSchema: obj({ agenteId: AGENTE }, ['agenteId'] as const) },
  { name: 'interactivo', description: INTERACTIVO_DESCRIPTION, inputSchema: obj({ agenteId: AGENTE }, ['agenteId'] as const) },
  { name: 'cerrar', description: CERRAR_DESCRIPTION, inputSchema: obj({ agenteId: AGENTE }, ['agenteId'] as const) },
  { name: 'conversacion', description: CONVERSACION_DESCRIPTION, inputSchema: obj({ accion: { type: 'string', enum: ['crear', 'listar', 'renombrar', 'fijar', 'desfijar', 'enviar'] }, id: S, titulo: S, mensaje: { type: 'string', maxLength: 6000 }, abrir: B }, undefined, true) },
  { name: 'ayuda', description: AYUDA_DESCRIPTION, inputSchema: obj({ tema: S }) },
  { name: 'pedir_llave', description: PEDIR_LLAVE_DESCRIPTION, inputSchema: obj({ nombre: S, etiqueta: S, para: S, archivo: S }, ['nombre', 'etiqueta', 'para'] as const) },
  // modo (2d|3d) y piel (noche|satelite|papel) van como texto: la dieta de contexto no da para sus enum; parseMapa la valida y ayuda {tema:"mapa"} la explica.
  // Dieta (3 dic 2026, partidas): lugares, prender y apagar van como texto con comas (también aceptan lista); nota, limpiar y paso
  // se aceptan sin anunciarse (están en ayuda {tema:"mapa"}).
  { name: 'mapa', description: MAPA_DESCRIPTION, inputSchema: obj({
    accion: { type: 'string', enum: [...ACCIONES_MAPA, ...ACCIONES_JUEGO] }, lugar: S, lon: N, lat: N, zoom: N, anio: N,
    lugares: S, prender: S, apagar: S, modo: S, piel: S, partida: S, turno: N,
  }, ['accion'] as const) },
  { name: 'siguiente', description: SIGUIENTE_DESCRIPTION, inputSchema: obj({ resumen: S, pregunta: S, opciones: { type: 'array', items: obj({ etiqueta: S, mensaje: S, recomendada: B }, ['etiqueta'] as const) } }, ['pregunta', 'opciones'] as const) },
] as const

/** Verbos con efecto (async): atender, delegar, retomar, cerrar. mostrar/abrir se validan en callCabina. */
export async function ejecutarCabina(tool: string, raw: unknown, origenCodex?: import('./cuerpo.js').SubagenteOrigen): Promise<{ text: string; error?: boolean; imagenes?: { data: string; mimeType: string }[] }> {
  // Red team A1: en la edición cliente `delegar` y compañía no existen (lanzan procesos de CLI aparte, fuera de la
  // guardia y de I8). El alumno delega con `Agent` del SDK, que corre en su sesión bajo la guardia (cliente/subagentes-sdk.ts).
  if (esEdicionCliente() && CABINA_SUBAGENTES.has(tool)) return { text: mensajeSinSubagentes(), error: true }
  // Carril T: la campana (avisos de la instalación original) no existe en cliente.
  if (esEdicionCliente() && CABINA_SOLO_ORIGINAL.has(tool)) return { text: motivoSoloOriginal(tool), error: true }
  // Modo directo (7 nov 2026): con Daniel transmitiendo, lo vetado no se muestra ni se abre aunque un agente lo pida.
  // Va como error para que el chat no monte la vista ni navegue (Cabina.tsx no pinta una invocación con error).
  if (tool === 'mostrar' || tool === 'abrir') { const veto = vetoDirecto(tool, raw); if (veto) return { text: veto, error: true } }
  if (tool === 'mostrar') return mostrarConEfecto(raw)
  if (tool === 'abrir') return callCabina(tool, raw)
  // Dieta de contexto (27 oct 2026): el detalle que salió de las descripciones, a demanda.
  if (tool === 'ayuda') { const tema = raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).tema === 'string' ? (raw as Record<string, string>).tema : undefined; return { text: esEdicionCliente() ? ayudaDeCliente(dueno(), tema) : ayudaOriginal(tema) } }
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  try {
    if (tool === 'siguiente') {
      const opciones = Array.isArray(o.opciones) ? o.opciones.filter(x => x && typeof x === 'object' && typeof (x as Record<string, unknown>).etiqueta === 'string' && String((x as Record<string, unknown>).etiqueta).trim()) : []
      if (typeof o.pregunta !== 'string' || !o.pregunta.trim() || opciones.length === 0) throw new Error('siguiente necesita pregunta y al menos una opción con etiqueta.')
      const recomendadas = opciones.filter(x => (x as Record<string, unknown>).recomendada === true).length
      return { text: `Caja mostrada bajo tu respuesta: ${opciones.length} opción(es)${recomendadas ? ', una recomendada' : ''}. No repitas los botones en tu texto; cierra con la pregunta en una línea.` }
    }
    if (tool === 'pedir_llave') return await pedirLlave(o)
    if (tool === 'despertador') return await despertador(o)
    if (tool === 'conversacion') return await conversacion(o)
    if (tool === 'archivero') return archivero(o)
    if (tool === 'mapa') return await mapa(raw)
    if (tool === 'panel') return await panel(o)
    if (tool === 'atender') {
      const { atender } = await import('./llegado.js')
      const n = await atender({ ids: Array.isArray(o.ids) ? o.ids.map(String) : undefined, todos: o.todos === true })
      return { text: n ? `${n} aviso(s) marcados como leídos en la campana.` : 'No había avisos sin leer con esos ids.' }
    }
    const { delegar, retomar, cerrar, harnessPermitidos } = await import('./cuerpo.js')
    const quien = origenCodex ?? (() => { try { return scopeDeCabina() } catch { return undefined } })()
    if (tool === 'delegar') {
      // El resultado vuelve solo a la conversación que delega, corra donde corra (23 dic 2026). Un hilo de Codex conserva las
      // herramientas con las que nació y puede no ofrecer `avisar`: el retorno no depende de que el modelo lo pida.
      // Callarlo sí es explícito: `avisar:false` queda marcado en el origen.
      const origen: import('./cuerpo.js').SubagenteOrigen | undefined = quien && { ...quien, ...(o.avisar === false ? { sinAviso: true as const } : {}) }
      // Plan versionado (29 oct 2026, plan.ts): una ruta lo corre (la versión que Daniel dejó, ya commiteada como aprobada).
      if (typeof o.plan === 'string' && o.plan.trim()) {
        const { correrPlan } = await import('./plan.js')
        const { sub, plan } = await correrPlan(o.plan.trim(), origen ? { avisarA: origen } : {})
        return { text: `Plan ${plan.ruta} aprobado${plan.commit ? ` (commit ${plan.commit.slice(0, 8)})` : ` sin commit: ${plan.aviso ?? 'git no respondió'}`} y lanzado: agenteId ${sub.id} (${sub.harness}, perfil ${PERFIL_EN_PALABRAS[sub.perfil ?? 'total']}, ${sub.cwd}). El juez lo juzgará contra la Definición de Terminado de ese commit. Muéstralo con mostrar {vista:"trabajos", agenteId:${sub.id}}.` }
      }
      const permitidos = await harnessPermitidos()
      const harness = typeof o.harness === 'string' && permitidos.includes(o.harness) ? o.harness : null
      if (!harness || typeof o.encargo !== 'string' || !o.encargo.trim() || typeof o.cwd !== 'string' || typeof o.nombre !== 'string') throw new Error(`delegar necesita nombre, harness (${permitidos.join('|')}), encargo y cwd.`)
      const aislamiento = o.aislamiento === 'worktree' || o.aislamiento === 'carpeta' ? o.aislamiento : undefined
      if (o.perfil != null && !esPerfil(o.perfil)) throw new Error(`perfil: ${PERFILES.join(', ')}.`)
      const perfil = esPerfil(o.perfil) ? o.perfil : undefined
      // plan: true → se escribe y commitea el plan, y NO se lanza: Daniel lo edita y lo corre (o te da el «va»).
      if (o.plan === true) {
        const { proponerPlan, origenATexto, SIN_AVISO } = await import('./plan.js')
        const p = await proponerPlan({ nombre: o.nombre, harness, encargo: o.encargo, cwd: o.cwd, ...(perfil ? { perfil } : {}), ...(typeof o.modelo === 'string' && o.modelo ? { modelo: o.modelo } : {}), ...(typeof o.esfuerzo === 'string' && o.esfuerzo ? { esfuerzo: o.esfuerzo } : {}), ...(aislamiento ? { aislamiento } : {}), ...(origen ? { avisar: origen.sinAviso ? SIN_AVISO : origenATexto(origen) } : {}) })
        return { text: `Plan escrito en ${p.ruta}${p.commit ? ` (commit ${p.commit.slice(0, 8)})` : ` sin commit: ${p.aviso ?? 'git no respondió'}`}. No lancé nada: espera el «va» de ${DUENO}. Lo ve en Taller › Agentes › «Planes por correr», puede editarlo ahí y correrlo con un botón; si te da el «va» aquí, córrelo con delegar {plan:"${p.ruta}"}. Para enseñárselo: mostrar {vista:"documento", ruta:"${p.ruta}"}.` }
      }
      const sub = await delegar({ nombre: o.nombre, harness, encargo: o.encargo, cwd: o.cwd, modelo: typeof o.modelo === 'string' && o.modelo ? o.modelo : undefined, ...(typeof o.esfuerzo === 'string' && o.esfuerzo ? { esfuerzo: o.esfuerzo } : {}), ...(aislamiento ? { aislamiento } : {}), ...(perfil ? { perfil } : {}), ...(o.urgente === true ? { urgente: true } : {}), ...(origen ? { avisarA: origen } : {}) })
      const entrega = sub.entrega === 'entregado' ? 'El encargo ya le llegó.' : sub.entrega === 'falló' ? `El encargo NO se confirmó (${sub.entregaNota}); el subagente es tuyo: entrégalo con retomar.` : `El CLI sigue arrancando; la entrega se reintenta sola (${sub.entregaNota ?? 'en curso'}). Si en un minuto no trabaja, usa retomar.`
      const donde = sub.aislamiento === 'worktree' ? ` Trabaja en su worktree ${sub.cwd} (rama ${sub.rama}); al cerrarlo, wt.sh lo quita si ya está en main.` : ''
      if (sub.modo === 'sin-pantalla') return { text: `Subagente «${sub.nombre}» lanzado sin pantalla (proceso propio, sobrevive a reinicios): agenteId ${sub.id} (${sub.harness}, permisos ${sub.permisos === 'bypass' ? 'bypassPermissions' : sub.permisos}, perfil ${PERFIL_EN_PALABRAS[sub.perfil ?? 'total']}${sub.sinGuardia ? `; ojo: ${sub.harness} no acepta la guardia, corre SIN lista negra` : ''}, ${sub.cwd}). ${sub.eleccion ? `Corre con ${sub.eleccion}; si el CLI reporta otra cosa, el Taller lo marca en ámbar y te lo digo al terminar.` : ''}${donde} El encargo ya le llegó como argumento del CLI. ${sub.aviso ? `Aviso: ${sub.aviso}. ` : ''}Muéstralo con mostrar {vista:"trabajos", agenteId:${sub.id}}. ${origen?.sinAviso ? 'Va sin aviso, como pediste: su cierre no te despierta; míralo en el Taller. Si se detiene en una pregunta, esa sí te llega. ' : origen ? `Cuando su proceso salga (terminó, falló o hizo una pregunta), el servidor te despierta en ESTA conversación con su última respuesta: no necesitas despertador ni vigía para eso. ${origen.hiloCodex ? 'Si además te pidieron compactar antes de retomar, usa cabina_compactar_y_retomar en este turno (o cabina_ayuda con ese tema). ' : ''}` : ''}Para seguir la conversación usa retomar; ciérralo con cerrar cuando termine.` }
      return { text: `Subagente «${sub.nombre}» lanzado en ${sub.motor ? 'el motor de Arbrain' : 'SFTerm (motor apagado: respaldo por el gate)'}: agenteId ${sub.id} (${sub.harness}${sub.modelo ? ` · ${sub.modelo}` : ''}, permisos ${sub.permisos === 'bypass' ? 'bypassPermissions' : sub.permisos}, ${sub.cwd}). ${entrega} ${sub.aviso ? `Aviso: ${sub.aviso}. ` : ''}${sub.espera ? `Dejó una pregunta abierta, es tuya (no de ${DUENO}): «${sub.espera}»; respóndela con retomar. ` : ''}Muéstralo con mostrar {vista:"trabajos", agenteId:${sub.id}}. ${origen && !origen.sinAviso && sub.motor ? 'Cuando termine (quieto tras responder, o si su proceso muere), el servidor te despierta en ESTA conversación con su última respuesta: no necesitas despertador ni vigía para eso. ' : ''}Ciérralo con cerrar cuando termine.` }
    }
    const id = Number(o.agenteId)
    if (!Number.isInteger(id)) throw new Error('agenteId inválido.')
    if (tool === 'retomar') { if (typeof o.texto !== 'string' || !o.texto.trim()) throw new Error('retomar necesita texto.'); const cambio = { ...(typeof o.modelo === 'string' && o.modelo ? { modelo: o.modelo } : {}), ...(typeof o.esfuerzo === 'string' && o.esfuerzo ? { esfuerzo: o.esfuerzo } : {}) }; const r = await retomar(id, o.texto, cambio, quien); const conCambio = r.eleccion ? ` Desde este turno: ${r.eleccion}.` : ''; if (r.eligio) return { text: r.confirmado ? `Opción ${r.eligio} elegida en el diálogo del subagente ${id}; ya siguió.` : `Marqué la opción ${r.eligio} en el diálogo del subagente ${id}, pero el diálogo sigue en pantalla: míralo con mostrar trabajos.` }; if (r.enVivo) return { text: `Mensaje entregado EN VIVO al subagente ${id}: entró a su turno en curso y lo toma en cuanto termine el paso que está haciendo (no lo interrumpe). Te aviso cuando su proceso salga.` }; return { text: r.confirmado ? (r.encolado ? `Mensaje encolado en el subagente ${id}: seguía en medio de un paso y lo tomará al terminar (quedó en su cola).` : `Mensaje entregado al subagente ${id}.${conCambio}`) : `Mensaje enviado al subagente ${id}${r.encolado ? ' (seguía trabajando)' : ''}, pero no pude confirmar que quedara en su cola: míralo con mostrar trabajos antes de repetirlo.` } }
    if (tool === 'detener') {
      const { detenerSubagente } = await import('./sin-pantalla.js')
      const r = await detenerSubagente(id)
      if (!r.estaba) return { text: `El subagente ${id} no estaba trabajando: no había paso que cortar. Su última respuesta: «${r.respuesta.slice(0, 400) || '(sin respuesta)'}».` }
      const como = r.como === 'protocolo' ? 'con la interrupción de su protocolo' : r.como === 'señal' ? 'con una señal de interrupción' : 'a la fuerza (no respondió a la interrupción)'
      return { text: `Subagente ${id} detenido ${como}. Su sesión sigue: retomar lo reanuda con su contexto.${r.respuesta ? ` Lo último que dijo: «${r.respuesta.slice(0, 400)}».` : ''}${r.colaDescartada.length ? ` Mensajes en cola descartados: ${r.colaDescartada.map(x => `«${x.slice(0, 120)}»`).join(' · ')}.` : ''}` }
    }
    if (tool === 'interactivo') { const { abrirInteractivo } = await import('./sin-pantalla.js'); const r = await abrirInteractivo(id); return { text: `Sesión del subagente ${id} abierta a mano en la terminal ${r.terminal} del motor (${r.comando}). ${DUENO_M} la ve en el Taller; mientras viva, retomar no le escribe encima.` } }
    if (tool === 'cerrar') { await cerrar(id); return { text: `Subagente ${id} cerrado. Su conversación queda en disco.` } }
    throw new Error(`Herramienta desconocida: ${tool}`)
  } catch (error) {
    return { text: error instanceof Error ? error.message : 'No se pudo ejecutar.', error: true }
  }
}

/**
 * `mostrar` con efecto sobre el panel (fijar, soltar, guardar): deja un comando para la app de Daniel y
 * confirma con SU acuse, el estado real de su panel, no con un éxito optimista. Sin cliente conectado lo dice.
 */
async function mostrarConEfecto(raw: unknown): Promise<{ text: string; error?: boolean }> {
  const base = callCabina('mostrar', raw)
  if (base.error) return base
  const v = parseMostrar(raw)
  if (!v.fijar && !v.soltar && !v.guardar) return base
  const conversacion = (() => { try { return scopeDeCabina().conversationId } catch { return undefined } })()
  const accion = v.guardar ? 'guardar' : v.soltar ? 'soltar' : 'fijar'
  const { comando, objetivos, destino } = emitir(accion, { ...limpiarVista(v as unknown as Record<string, unknown>), ...(v.fijar ? { fijar: true } : {}), ...(v.pestana ? { pestana: v.pestana } : {}) }, conversacion)
  const r = informe(comando, objetivos, await esperarAcuses(comando.id, objetivos), Date.now(), undefined, destino)
  // «NO confirmado» (app dormida, sin acuse o que rechazó) es asunto técnico: Levy lo lee en el texto y queda en la bitácora del bus,
  // pero no es un error de herramienta, o el chat de Daniel lo pinta como aviso naranja (7 oct 2026).
  if (!r.confirmado) anotarBitacora({ evento: 'mostrar-sin-confirmar', accion, comando: comando.id, vista: v.vista, ruta: v.ruta, conectados: objetivos.length, detalle: r.text })
  if (v.telefono) {
    // El push sale aunque ninguna app haya acusado: el enlace abre la vista en el teléfono y la deja en el panel compartido.
    const { avisarAlTelefono } = await import('./telefono.js')
    const push = await avisarAlTelefono(limpiarVista(v as unknown as Record<string, unknown>) as unknown as Record<string, unknown>)
    if (!push.ok) anotarBitacora({ evento: 'telefono-sin-push', vista: v.vista, ruta: v.ruta, detalle: push.texto })
    const panelTxt = r.confirmado ? `En el panel: ${r.text}` : `El escritorio no la confirmó (${r.text}); al tocar el aviso el teléfono la abre y la deja en el panel compartido.`
    return { text: `${push.ok ? `Teléfono: ${push.texto}; al tocarlo abre ${push.url.split('?')[0]} con la vista al frente.` : `Teléfono: NO confirmado, ${push.texto}. No digas que ya le llegó.`} ${panelTxt}` }
  }
  if (accion === 'fijar') return { text: r.confirmado ? `${base.text} Confirmación de la app: ${r.text}` : r.text }
  if (accion === 'soltar') return { text: r.text }
  return { text: `${base.text} Panel: ${r.text}` }
}

/** Cuánto espera `mapa` el acuse: la app puede tener que abrir la pestaña Mundo y esperar a que cargue (hasta 12 + 5 s) y luego
 *  el vuelo (tope 8 s), más un latido (3 s). `ARBRAIN_MAPA_ESPERA_MS` lo cambia en pruebas. */
export const ESPERA_MAPA_MS = 30_000

/**
 * `mapa` (2 dic 2026, obra modelo-del-mundo, CONTRATO §3): valida la orden, la deja en el bus como comando `mapa` para la app
 * de ESTA conversación y responde con lo que la app confirmó (informeMapa), nunca con un éxito optimista. No se veta en modo
 * directo: el mapa enseña geografía pública, sin clientes, dinero ni secretos (modo-directo.ts no lo nombra a propósito).
 */
async function mapa(raw: unknown): Promise<{ text: string; error?: boolean }> {
  if (esAccionJuego(raw)) return juego(raw)
  return mandarAlMapa(parseMapa(raw))
}

/** Deja la orden (del mapa o del juego) en el bus para la app de ESTA conversación y responde con lo que la app confirmó. */
async function mandarAlMapa(orden: OrdenBus): Promise<{ text: string; error?: boolean }> {
  const conversacion = (() => { try { return scopeDeCabina().conversationId } catch { return undefined } })()
  const { comando, objetivos, destino, versionVieja } = emitirMapa(orden, conversacion)
  const acuses = await esperarAcuses(comando.id, objetivos, { esperaMs: Number(process.env.ARBRAIN_MAPA_ESPERA_MS) || ESPERA_MAPA_MS })
  const r = informeMapa(comando, objetivos, acuses, destino, versionVieja)
  // «NO confirmado» no es error de herramienta (el chat lo pintaría naranja): Levy lo lee en el texto y queda en la bitácora del bus.
  if (!r.confirmado) anotarBitacora({ evento: 'mapa-sin-confirmar', comando: comando.id, orden: resumenOrden(orden), conectados: objetivos.length, versionVieja, detalle: r.text })
  return { text: r.text }
}

/**
 * El juego del modelo del mundo con `mapa` (3 dic 2026, pendiente 4 de la etapa 2): listar_partidas lo contesta el servidor
 * desde el disco (mapa-partidas.ts; no hace falta la app); marcador abre la vista `marcador` como mostrar {fijar}; reproducir
 * resuelve la partida contra la lista («ultima», número o id) y manda el id exacto; las demás van tal cual como OrdenJuego.
 */
async function juego(raw: unknown): Promise<{ text: string; error?: boolean }> {
  const pedido = parseJuego(raw)
  if (pedido.tipo === 'listar') return { text: textoPartidas(listarPartidasDisco()) }
  if (pedido.tipo === 'marcador') return mostrarConEfecto({ vista: 'marcador', fijar: true })
  const { orden } = pedido
  if (orden.que === 'partida') {
    const lista = listarPartidasDisco()
    // Sin índice en este disco (otra máquina) la app resuelve con el suyo; con índice, se manda el id exacto o se corrige aquí.
    if (lista.length) {
      const p = resolverPartida(pedido.consulta ?? orden.id, lista)
      if (!p) throw new Error(`No encontré la partida «${pedido.consulta}». Usa su id, su número o «ultima»; mapa {accion:"listar_partidas"} las lista.`)
      if (orden.turno && p.turnos && orden.turno > p.turnos) throw new Error(`La partida ${p.numero} (${p.id}) tiene ${p.turnos} turnos; turno va de 1 a ${p.turnos}.`)
      return mandarAlMapa({ ...orden, id: p.id })
    }
  }
  return mandarAlMapa(orden)
}

/** Las pestañas que Daniel tiene abiertas AHORA, según lo que reporta su app; o la configuración del menú «+» (accion secciones). */
async function panel(o: Record<string, unknown>): Promise<{ text: string; error?: boolean }> {
  if (o.accion === 'secciones') return seccionesDelPanel(o)
  if (o.accion !== 'listar') throw new Error('accion debe ser listar o secciones.')
  const conversacion = (() => { try { return scopeDeCabina().conversationId } catch { return undefined } })()
  const r = describirPanel(Date.now(), undefined, conversacion)
  return { text: r.text, ...(r.conectado ? {} : { error: true }) }
}

/**
 * `panel {accion:"secciones"}` (6 oct 2026): lee o escribe la config del menú «+» (la misma que Ajustes › Panel) y, si escribe,
 * espera a que cada app conectada la reporte aplicada en su latido. Sin cliente conectado la config queda escrita y lo dice.
 */
async function seccionesDelPanel(o: Record<string, unknown>): Promise<{ text: string; error?: boolean }> {
  const lista = (v: unknown, campo: string) => { if (v === undefined) return undefined; if (!Array.isArray(v)) throw new Error(`${campo} debe ser una lista de secciones (${(esEdicionCliente() ? SECCIONES_PANEL_CLIENTE : SECCIONES).join(', ')}).`); return v }
  const ocultar = lista(o.ocultar, 'ocultar'), mostrar = lista(o.mostrar, 'mostrar'), orden = lista(o.orden, 'orden')
  if (o.donde !== undefined && typeof o.donde !== 'string') throw new Error(`donde debe ser una de: ${DONDES.join(', ')}.`)
  const donde = o.donde as string | undefined
  if (o.restablecer !== undefined && typeof o.restablecer !== 'boolean') throw new Error('restablecer debe ser true o false.')
  const restablecer = o.restablecer === true
  // Carril U: en cliente el «+» solo tiene Lienzo, Archivos y Taller; nombrar otra sección es un error, no un cambio invisible.
  const cliente = esEdicionCliente()
  const existen: readonly (typeof SECCIONES)[number][] = cliente ? SECCIONES_PANEL_CLIENTE : SECCIONES
  if (cliente) for (const [campo, xs] of [['ocultar', ocultar], ['mostrar', mostrar], ['orden', orden]] as const) for (const x of xs ?? []) {
    const id = idDeSeccion(x)
    if (!id || !existen.includes(id)) throw new Error(`${campo}: «${String(x)}» no es una sección del «+» en esta edición. Son: ${existen.map(s => NOMBRES_SECCION[s]).join(', ')}.`)
  }
  const describirAjustes = (a: Parameters<typeof describirAjustesTodas>[0]) => describirAjustesTodas(a, existen)
  if (!ocultar && !mostrar && !orden && !restablecer && donde === undefined) return { text: `${describirAjustes(leerAjustes().ajustes)} Para cambiarlo: panel {accion:"secciones", ocultar|mostrar|orden|donde|restablecer}.` }
  const antes = leerAjustes().ajustes
  const objetivos = clientesVivos()
  const nueva = aplicarAjustes({ restablecer, orden, ocultar, mostrar, donde }, 'Levy')
  const { acusaron, sinRespuesta } = await esperarAjustes(nueva.rev, objetivos, { esperaMs: Number(process.env.ARBRAIN_PANEL_ESPERA_MS) || 8000 })
  const cambios = [
    ...nueva.ocultas.filter(s => existen.includes(s) && !antes.ocultas.includes(s)).map(s => `ocultó ${NOMBRES_SECCION[s]}`),
    ...antes.ocultas.filter(s => existen.includes(s) && !nueva.ocultas.includes(s)).map(s => `volvió a mostrar ${NOMBRES_SECCION[s]}`),
    ...(nueva.orden.filter(s => existen.includes(s)).join() !== antes.orden.filter(s => existen.includes(s)).join() ? ['cambió el orden'] : []),
    ...(nueva.donde !== antes.donde ? [`ahora lo que abres cae en ${NOMBRES_DONDE[nueva.donde]}`] : []),
  ]
  const hecho = `Config del «+» escrita (v${nueva.rev}): ${cambios.join(', ') || 'sin cambios (ya estaba así)'}. ${describirAjustes(nueva)}`
  if (!objetivos.length) return { text: `NO confirmado: ${hecho} Pero no hay ninguna app de Arbrain conectada ahora: la verá en cuanto abra. No le digas a ${DUENO} que ya lo ve.`, error: true }
  if (sinRespuesta.length) return { text: `NO confirmado del todo: ${hecho} Aplicaron: ${acusaron.map(c => c.etiqueta).join(', ') || 'ninguna'}. Sin respuesta: ${sinRespuesta.map(c => c.etiqueta).join(', ')} (la config queda escrita; la tomará en su próximo latido). Verifica con panel {accion:"listar"} antes de afirmar.`, error: true }
  return { text: `${hecho} Confirmado por ${acusaron.map(c => c.etiqueta).join(', ')}: ya lo aplicó${cambios.some(c => c.startsWith('ocultó')) ? ' y cerró las pestañas de lo oculto' : ''}.` }
}

function archivero(o: Record<string, unknown>): { text: string; error?: boolean } {
  if (o.accion === 'listar') {
    const { entradas } = leerArchivero()
    return { text: entradas.length ? `${entradas.length} en el archivero:\n${entradas.map(describir).join('\n')}` : 'El archivero está vacío.' }
  }
  const quien = typeof o.id === 'string' ? o.id.trim() : ''
  if (!quien) throw new Error(`${o.accion ?? 'archivero'} necesita id (o el nombre de la entrada).`)
  if (o.accion === 'abrir') {
    const veto = vetoEntrada(buscarEnArchivero(quien)?.input as Record<string, unknown> | undefined)
    if (veto) return { text: veto, error: true }
    const e = pedirAbrir(quien)
    return e ? { text: `«${e.nombre}» se abrirá como pestaña en el panel de ${DUENO} en unos segundos (la app atiende el pedido).` } : { text: `No hay nada guardado como «${quien}». Usa accion listar.`, error: true }
  }
  if (o.accion === 'sacar') {
    const e = sacarDelArchivero(quien)
    return e ? { text: `«${e.nombre}» salió del archivero.${e.rutaOriginal ? ` Su copia ${e.input.ruta} sigue en el repo.` : ''}` } : { text: `No hay nada guardado como «${quien}». Usa accion listar.`, error: true }
  }
  throw new Error('accion debe ser listar, abrir o sacar.')
}

/** La conversación de esta Cabina: la pone el agent-server en el entorno del servidor MCP (stdio). */
function scopeDeCabina(): { owner: string; account: string; conversationId: string } {
  try {
    const s = JSON.parse(process.env.ARBRAIN_CABINA_SCOPE ?? '') as Record<string, unknown>
    if ([s.owner, s.account, s.conversationId].every(v => typeof v === 'string' && v)) return s as { owner: string; account: string; conversationId: string }
  } catch { /* sin conversación */ }
  throw new Error('Los despertadores solo existen dentro de una conversación del chat de Arbrain.')
}

/**
 * `pedir_llave`: deja el pedido (sin valor) en la base del daemon y espera a que la tarjeta lo guarde o lo cancele. El
 * valor lo escribe el daemon en el .env; aquí nunca llega. Se acaba la espera: el pedido sigue abierto y el daemon avisa.
 */
async function pedirLlave(o: Record<string, unknown>): Promise<{ text: string; error?: boolean }> {
  const { LlavesPedidas, parsePedido, esperarPedido, textoParaLevy, ESPERA_MS_DEFAULT } = await import('./llave-segura.js')
  const entrada = parsePedido(o)
  let scope: ReturnType<typeof scopeDeCabina>
  try { scope = scopeDeCabina() } catch { throw new Error('pedir_llave solo existe dentro de una conversación del chat de Arbrain.') }
  const [{ default: Database }, { join }, { STORE_DIR }] = await Promise.all([import('better-sqlite3'), import('node:path'), import('../config.js')])
  const db = new Database(join(STORE_DIR, 'claudeclaw.db'))
  try {
    const store = new LlavesPedidas(db)
    const p = store.pedir(scope, entrada)
    return textoParaLevy(await esperarPedido(store, p.id, Number(process.env.ARBRAIN_LLAVE_ESPERA_MS) || ESPERA_MS_DEFAULT), dueno())
  } finally { db.close() }
}

async function despertador(o: Record<string, unknown>): Promise<{ text: string; error?: boolean }> {
  const scope = scopeDeCabina()
  const [{ default: Database }, { join }, { STORE_DIR }, { Despertadores, describirDespertador }] = await Promise.all([
    import('better-sqlite3'), import('node:path'), import('../config.js'), import('../chat-runtime/despertadores.js'),
  ])
  const db = new Database(join(STORE_DIR, 'claudeclaw.db'))
  try {
    const d = new Despertadores(db)
    const num = (v: unknown) => v === undefined || v === null ? undefined : Number(v)
    if (o.accion === 'crear') {
      const nuevo = d.crear(scope, { texto: String(o.texto ?? ''), enMinutos: num(o.enMinutos), aLas: typeof o.aLas === 'string' ? o.aLas : undefined, cadaMinutos: num(o.cadaMinutos), veces: num(o.veces) })
      return { text: `Despertador creado: ${describirDespertador(nuevo)}. Es durable: sobrevive a reinicios. ${DUENO_M} lo ve como pendiente en la conversación. Termina tu respuesta; al vencer te llega aquí el texto.` }
    }
    if (o.accion === 'listar') {
      const lista = d.listar(scope, true).slice(0, 20)
      return { text: lista.length ? lista.map(x => describirDespertador(x)).join('\n') : 'Esta conversación no tiene despertadores.' }
    }
    if (o.accion === 'cancelar') {
      if (typeof o.id !== 'string' || !o.id) throw new Error('cancelar necesita id.')
      return d.cancelar(scope, o.id) ? { text: `Despertador ${o.id} cancelado.` } : { text: `No hay un despertador pendiente ${o.id} en esta conversación.`, error: true }
    }
    throw new Error('accion debe ser crear, listar o cancelar.')
  } finally { db.close() }
}

/**
 * `conversacion` (31 oct 2026): deja el pedido en el store del agent-server (conversaciones.ts) y espera a que su pulso cree la
 * fila fijada y entregue el primer mensaje. Luego avisa a la app de ESTA conversación para que la pinte en Fijadas (y la abra si
 * `abrir`). Solo afirma lo que pasó: la fila y el turno, o «NO confirmado» con el motivo.
 */
async function conversacion(o: Record<string, unknown>): Promise<{ text: string; error?: boolean }> {
  const { parseConversacion, parseOrden, ConversacionesNuevas } = await import('./conversaciones.js')
  const orden = parseOrden(o)
  if (orden) return ordenDeConversacion(orden)
  const entrada = parseConversacion(o)
  let scope: ReturnType<typeof scopeDeCabina>
  try { scope = scopeDeCabina() } catch { throw new Error('Las conversaciones nuevas solo se abren desde una conversación del chat de Arbrain.') }
  const [{ default: Database }, { join }, { STORE_DIR }] = await Promise.all([import('better-sqlite3'), import('node:path'), import('../config.js')])
  const db = new Database(join(STORE_DIR, 'claudeclaw.db'))
  let p
  try {
    const store = new ConversacionesNuevas(db)
    p = store.pedir(scope, entrada)
    const limite = Date.now() + (Number(process.env.ARBRAIN_CONVERSACION_ESPERA_MS) || 30_000)
    while ((p.estado === 'pendiente' || p.estado === 'creando') && Date.now() < limite) {
      await new Promise(r => setTimeout(r, 250))
      p = store.get(p.id) ?? p
    }
  } finally { db.close() }
  if (p.estado === 'error') return { text: `NO se creó la conversación «${p.titulo}»: ${p.motivo ?? 'la web la rechazó'}. No digas que existe.`, error: true }
  if (p.estado !== 'hecha') return { text: `NO confirmado: pedí la conversación «${p.titulo}» (id ${p.id}) pero el servidor aún no la crea${p.motivo ? ` (último intento: ${p.motivo})` : ''}; la reintenta solo unas veces. No digas que ya está en Fijadas.`, error: true }
  const { emitirConversacion, esperarAcuses } = await import('./panel-bus.js')
  const { comando, objetivos, versionVieja } = emitirConversacion({ id: p.id, titulo: p.titulo, abrir: entrada.abrir }, scope.conversationId)
  const acuse = Object.values(await esperarAcuses(comando.id, objetivos, { esperaMs: Number(process.env.ARBRAIN_PANEL_ESPERA_MS) || 8000 }))[0]
  const app = acuse ? `${acuse.etiqueta} ${acuse.ok ? 'confirmó' : 'no confirmó'}: ${acuse.detalle}.`
    : versionVieja ? 'La app abierta es de una versión anterior: la verá en Fijadas en su próximo refresco (unos 20 s) o al volver a la ventana.'
      : `Ninguna app la confirmó todavía: aparece en Fijadas en su próximo refresco o al volver a la ventana${entrada.abrir ? '; no digas que ya la abrió' : ''}.`
  return { text: `Conversación «${p.titulo}» creada y fijada (id ${p.id}). Su primer mensaje entró como uno escrito (turno ${p.turnId}) y otro turno tuyo lo trabaja allá; no ve esta conversación. ${app}` }
}

/**
 * `conversacion` con accion listar | renombrar | fijar | desfijar | enviar (6 nov 2026, cabina/conversaciones.ts): deja la orden
 * en el store del agent-server y espera a que su pulso la atienda con la web (filas) o el journal (enviar). Solo afirma lo
 * que el pulso confirmó; si no llega a tiempo, «NO confirmado».
 */
async function ordenDeConversacion(entrada: import('./conversaciones.js').EntradaOrden): Promise<{ text: string; error?: boolean }> {
  const { OrdenesConversacion, SEMAFORO_EN_PALABRAS } = await import('./conversaciones.js')
  let scope: ReturnType<typeof scopeDeCabina>
  try { scope = scopeDeCabina() } catch { throw new Error('Las conversaciones solo se orquestan desde una conversación del chat de Arbrain.') }
  const [{ default: Database }, { join }, { STORE_DIR }] = await Promise.all([import('better-sqlite3'), import('node:path'), import('../config.js')])
  const db = new Database(join(STORE_DIR, 'claudeclaw.db'))
  let p
  try {
    const store = new OrdenesConversacion(db)
    p = store.pedir(scope, entrada)
    const limite = Date.now() + (Number(process.env.ARBRAIN_CONVERSACION_ESPERA_MS) || 20_000)
    while ((p.estado === 'pendiente' || p.estado === 'creando') && Date.now() < limite) {
      await new Promise(r => setTimeout(r, 200))
      p = store.get(p.id) ?? p
    }
  } finally { db.close() }
  const que = entrada.accion === 'listar' ? 'listar las conversaciones' : `${entrada.accion} la conversación ${entrada.id}`
  if (p.estado === 'error') return { text: `NO se pudo ${que}: ${p.motivo ?? 'la web lo rechazó'}.`, error: true }
  if (p.estado !== 'hecha') return { text: `NO confirmado: pedí ${que} (orden ${p.id}) pero el servidor aún no la atiende${p.motivo ? ` (último intento: ${p.motivo})` : ''}; la reintenta solo unas veces. No afirmes que quedó.`, error: true }
  const r = p.resultado as Record<string, unknown>
  const refresco = `La barra de ${DUENO} lo refleja en su próximo refresco (unos segundos).`
  if (entrada.accion === 'listar') {
    const lista = (Array.isArray(p.resultado) ? p.resultado : []) as import('./conversaciones.js').ConversacionListada[]
    if (!lista.length) return { text: `${DUENO_M} no tiene conversaciones en el chat.` }
    const [{ fechaHoraCivil }, { zonaDueno }] = await Promise.all([import('../chat-runtime/despertadores.js'), import('../zona.js')])
    const zona = zonaDueno()
    const lineas = lista.map(c => `${c.id} · «${c.titulo}» · ${SEMAFORO_EN_PALABRAS[c.estado]}${c.fijada ? ' · fijada' : ''}${c.cuenta !== 'default' ? ` · cuenta ${c.cuenta}` : ''}${c.ultima ? ` · última ${fechaHoraCivil(Date.parse(c.ultima), zona)}` : ''}${c.id === scope.conversationId ? ' · (esta)' : ''}`)
    return { text: `${lista.length} conversaciones de ${DUENO}, como en su barra (fijadas primero):\n${lineas.join('\n')}` }
  }
  if (entrada.accion === 'renombrar') return { text: `Conversación ${r.id} renombrada: «${r.antes ?? '(sin título)'}» → «${r.titulo}». ${refresco}` }
  if (entrada.accion === 'fijar' || entrada.accion === 'desfijar') return { text: r.yaEstaba ? `«${r.titulo}» (${r.id}) ya estaba ${entrada.accion === 'fijar' ? 'fijada' : 'sin fijar'}; no cambió nada.` : `«${r.titulo}» (${r.id}) ${entrada.accion === 'fijar' ? 'fijada arriba de Fijadas' : 'desfijada: vuelve a Recientes'}. ${refresco}` }
  return { text: `Mensaje entregado a «${r.titulo}» (${r.destino}) como turno ${r.turnId}, firmado «Levy, desde «${r.desdeTitulo}»» (no como ${DUENO}). Allá arranca un turno tuyo que no ve esta conversación: pasa a amarillo mientras trabaja y a morado al terminar.` }
}

/** Codex recibe los mismos verbos como dynamicTools con prefijo explícito. Sin `despertador` ni `conversacion` por ahora:
 * su servidor no recibe la conversación (pendiente; los despertadores nacieron para el chat de Claude). */
export function cabinaDynamicTools(conOrigen = false) {
  return cabinaToolsVisibles().filter(t => t.name !== 'despertador' && t.name !== 'conversacion' && t.name !== 'siguiente' && t.name !== 'pedir_llave').map(t => ({
    name: `cabina_${t.name}`, description: t.description,
    inputSchema: conOrigen && t.name === 'delegar' ? { ...t.inputSchema, properties: { ...t.inputSchema.properties,
      avisar: { type: 'boolean', description: 'false = silencio: no te despierta al terminar. Sin él, su resultado vuelve solo a este hilo, una vez y sin compactar.' },
    } } : t.inputSchema,
  }))
}

/**
 * Herramientas de la Cabina que ve el modelo. Edición cliente (red team A1, 11 oct 2026): sin `delegar` ni el resto
 * de la familia de subagentes. Esos subagentes son CLIs aparte (Claude en `auto`, Codex sin aprobaciones) que no pasan
 * por la guardia ni por la confirmación humana, corren fuera del cerebro y sobreviven a la app; el trabajo largo del
 * alumno lo hace el propio chat (con su Task interno, que sí pasa por la guardia). Daniel: todas, como siempre.
 */
export function cabinaToolsVisibles(): Array<(typeof CABINA_TOOLS)[number]> {
  return esEdicionCliente() ? cabinaToolsCliente() : [...CABINA_TOOLS]
}
/**
 * Herramientas que solo existen en la instalación original: `atender` marca avisos de su campana (carril T); `mapa` mueve el
 * mapa del mundo (2 dic 2026), una vista que la app del alumno no tiene (lib/edicion.ts › VISTAS_CLIENTE).
 */
export const CABINA_SOLO_ORIGINAL = new Set(['atender', 'mapa'])
/** Por qué una herramienta de CABINA_SOLO_ORIGINAL no corre en cliente. */
export const motivoSoloOriginal = (tool: string) => tool === 'mapa' ? SIN_MAPA_CLIENTE : SIN_CAMPANA_CLIENTE
export const SIN_MAPA_CLIENTE = 'El mapa del mundo no está disponible en esta edición.'

/**
 * Textos de la Cabina en la edición cliente (carril U, 11 oct 2026): describen SOLO lo que existe en la app del alumno
 * (vistas lienzo, memoria, documento y explorador; el «+» con Lienzo, Archivos y Taller) y nada de la operación de la
 * instalación original. Una sola fuente: los esquemas son los de CABINA_TOOLS; aquí solo cambian las descripciones, se
 * recortan los enums a la edición y se quitan los campos de vistas que no existen. `quien` = el dueño de la instalación
 * («la persona» o `ARBRAIN_DUENO`), leído al pedir la lista y no al cargar el módulo.
 */
export function textosCabinaCliente(quien = dueno()) {
  const Quien = quien.charAt(0).toLocaleUpperCase('es') + quien.slice(1)
  const mostrar = `Muestra a ${quien}, dentro del chat, una vista viva (la app lee la fuente y se refresca sola). Aparece ARRIBA de tu texto (di «arriba»; tu pregunta va al final). Úsala si ver algo ahorra explicación, una o dos por turno; no escribe nada y no afirmes lo que no consultaste. Vistas: calendario (su plan y agenda; alcance y fecha opcionales; lee .claude/plan/calendario.json, objetivos.md y habitos.json, que tú editas cuando pide agendar o planear: cada uno trae su instructivo) · lienzo (paginaId; zona encuadra) · memoria (lo que sabes y qué entra en tu contexto) · documento (ruta: .md, .txt, .html, .pdf, .docx, .xlsx, .csv, imagen, audio, video o carpeta; nunca código) · explorador (el árbol de archivos de su cerebro) · negocio (Tu negocio: el pulso de seis órganos) · bi (Business Intelligence: sus gráficas). fijar:true la deja en el panel y soltar:true la cierra, solo si lo pide; guardar:true al archivero. Esperan el acuse de su app: si dice «NO confirmado» no afirmes que quedó. Detalle: ayuda {tema:"<vista>"}.`
  const abrir = `Lleva a ${quien} a la sección Lienzo completa de Arbrain cuando la vista se queda corta o lo pide («ábreme el lienzo en grande»). Navega al terminar tu respuesta (puede cancelar); máximo una vez por turno. paginaId y zona opcionales; sin paginaId abre el último lienzo.`
  const panel = `Las pestañas que ${quien} tiene abiertas AHORA en su panel, según su app (no lo que creas haber fijado). accion listar: id, vista, ruta, quién la abrió y en qué ventana vive; úsala antes de afirmar qué ve. Sin cliente conectado da error: nada fijado está confirmado. accion secciones: lee o cambia el menú «+» (la misma config de Ajustes › Panel) con ocultar, mostrar, orden, restablecer o donde, y espera el acuse; «NO confirmado» = escrita pero sin aplicar aún. Secciones: calendario, lienzo, explorador (Archivos) y taller. Cambiarlo solo si lo pide.`
  const archivero = `Lo guardado en el archivero de ${quien} («+ › Guardadas»). accion listar | abrir {id o nombre} (la app la abre como pestaña) | sacar {id o nombre} (no borra el archivo). Para guardar usa mostrar guardar:true, solo si lo pide.`
  const ayuda = `Detalle a demanda de la Cabina: qué pinta cada vista de mostrar y las reglas largas de cada herramienta. tema = una vista o herramienta (p. ej. "documento", "panel"); sin tema, el índice. Consúltala cuando dudes de una vista o un campo. Para delegar trabajo a un subagente (herramienta Agent, bajo la misma guardia): tema "subagentes".`
  return { quien, Quien, mostrar, abrir, panel, archivero, ayuda, despertador: textoDespertador(quien), conversacion: textoConversacion(quien), pedirLlave: textoPedirLlave(quien) }
}

type CabinaTool = (typeof CABINA_TOOLS)[number]
type Propiedades = Record<string, Record<string, unknown>>
/** Una herramienta con otra descripción y otras propiedades (quitar campos, reemplazar enum o descripción de un campo). */
function variante(t: CabinaTool, description: string, cambios: Record<string, Record<string, unknown> | null> = {}): CabinaTool {
  const props: Propiedades = { ...(t.inputSchema.properties as unknown as Propiedades) }
  for (const [k, v] of Object.entries(cambios)) { if (v === null) delete props[k]; else props[k] = { ...props[k], ...v } }
  return { ...t, description, inputSchema: { ...t.inputSchema, properties: props } } as unknown as CabinaTool
}

/** Las herramientas de la Cabina en la edición cliente, ya con sus textos. */
export function cabinaToolsCliente(quien = dueno()): CabinaTool[] {
  const tx = textosCabinaCliente(quien)
  const visibles = CABINA_TOOLS.filter(t => !CABINA_SUBAGENTES.has(t.name) && !CABINA_SOLO_ORIGINAL.has(t.name))
  return visibles.map(t => {
    switch (t.name) {
      case 'mostrar': return variante(t, tx.mostrar, { vista: { enum: [...VISTAS_CLIENTE] }, seccion: null, quien: null, agenteId: null, modo: null, repetir: null, telefono: null })
      case 'abrir': return variante(t, tx.abrir, { destino: { enum: [...DESTINOS_CLIENTE] }, alcance: null, fecha: null })
      case 'panel': return variante(t, tx.panel)
      case 'archivero': return variante(t, tx.archivero)
      case 'despertador': return variante(t, tx.despertador)
      case 'conversacion': return variante(t, tx.conversacion)
      case 'pedir_llave': return variante(t, tx.pedirLlave)
      case 'ayuda': return variante(t, tx.ayuda)
      default: return t
    }
  })
}
export const SIN_CAMPANA_CLIENTE = 'La campana de avisos no está disponible en esta edición.'
/**
 * Lo que recibe Levy si en cliente llama a `delegar` (oculto, pero un modelo puede intentarlo por costumbre). Con los
 * subagentes encendidos lo manda a `Agent`; solo si la persona los apagó (`ARBRAIN_SUBAGENTES=0`) dice que no hay.
 */
export const mensajeSinSubagentes = (env: NodeJS.ProcessEnv = process.env) => subagentesClienteEncendidos(env)
  ? 'En esta edición de Arbrain delegas con la herramienta Agent (subagent_type general-purpose, Explore o Plan): el subagente corre dentro de esta conversación, bajo la misma guardia y el mismo modo de permisos, y se ve en Taller › Agentes. delegar, retomar, detener, interactivo y cerrar no existen aquí.'
  : 'Los subagentes están apagados en esta instalación de Arbrain (ARBRAIN_SUBAGENTES=0). Haz el trabajo tú en esta conversación.'
