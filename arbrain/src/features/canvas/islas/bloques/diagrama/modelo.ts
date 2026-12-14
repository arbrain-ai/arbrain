/**
 * El bloque `diagrama` (11 dic 2026): nodos y aristas como FUNCIÓN PERMANENTE del lienzo. La parte PURA: qué acepta la
 * receta, cómo se le suma la mano de quien la edita, qué dice cada dato contra su meta y qué nodo pasa la prueba de cabina.
 *
 * Daniel (11 dic, 07:09): «lo pienso como feature para siempre que quiera representar diagramas, pero con total libertad
 * de adaptar la figura forma color que quiera» · «tiene que poder ser un sistema nervioso con botones que me manden a otros
 * lados que me abran otros paneles» · «el problema de mucho de todo esto es que tiende a ser museo wey».
 *
 * La prueba de cabina (el principio del encargo): un bloque que se usa todos los días tiene (1) un dato vivo de su fuente,
 * (2) un estado contra su meta y (3) una acción a un clic. El diagrama la mide nodo por nodo y la enseña: lo que no la pasa
 * no se esconde, se marca.
 *
 * Dos capas sobre el mismo diagrama, como el compilador del lienzo:
 *   - la RECETA (la escribe Levy o un generador desde sus fuentes; se puede regenerar),
 *   - la MANO (lo que Daniel movió, recoloreó, renombró, agregó o quitó; vive en el elemento, `islaMano`). Regenerar la
 *     receta nunca la borra: un generador solo modifica lo que posee.
 *
 * Reglas que no se rompen: un dato sin lectura dice «sin dato» o «sin medir», nunca 0; un nodo de ejemplo (modo plantilla)
 * no pide ninguna fuente; lo que no cumple se reporta en palabras y el diagrama pinta lo que sí sirve.
 *
 * Puro: sin React ni DOM (tests/canvas/islas-diagrama.test.ts).
 */
import { FORMA_FUENTE } from '../../protocolo'

// ── el vocabulario ──

/** Las figuras: proceso (caja), inicio o fin (pastilla), estado (círculo), decisión (rombo), agente (hexágono),
 *  nota (nota), datos guardados (base). La forma es libre; el significado lo pone quien dibuja. */
export const FORMAS = ['caja', 'pastilla', 'circulo', 'rombo', 'hexagono', 'nota', 'base'] as const
export type Forma = (typeof FORMAS)[number]

/** Los tonos con nombre (siguen al tema claro u oscuro). Un `#rrggbb` también vale: la mano manda. */
export const TONOS = ['morado', 'oro', 'esmeralda', 'cielo', 'rosa', 'acero', 'rojo'] as const
export type TonoNombre = (typeof TONOS)[number]
export type Tono = TonoNombre | `#${string}`
const ALIAS_TONO: Record<string, TonoNombre> = { violeta: 'morado', orquidea: 'rosa', ambar: 'oro', verde: 'esmeralda', azul: 'cielo', gris: 'acero', dolor: 'rojo' }

export const TAMANOS = { s: { w: 236, h: 112 }, m: { w: 300, h: 140 }, l: { w: 360, h: 170 }, xl: { w: 450, h: 210 } } as const
export type TamanoNombre = keyof typeof TAMANOS

/** Las aristas dicen el ESTADO de la relación, no solo su dirección (el mismo vocabulario del lienzo, más la vuelta):
 *  flujo = opera y corre la señal · agente = lo opera Levy · fragil = opera, pero se rompe · hueco = por construir, no corre
 *  nada · vuelta = el lazo que se cierra (lo de abajo regresa arriba). */
export const TIPOS_ARISTA = ['flujo', 'agente', 'fragil', 'hueco', 'vuelta'] as const
export type TipoArista = (typeof TIPOS_ARISTA)[number]

/** El sello de gobierno de un nodo: de quién es la decisión y en qué estado está. */
export const SELLOS = ['firmado', 'dicho', 'abierto', 'opera', 'por-construir', 'propuesta', 'revision'] as const
export type Sello = (typeof SELLOS)[number]

export const ICONOS = ['video', 'persona', 'puerta', 'libro', 'chispa', 'comunidad', 'estrella', 'dinero', 'robot', 'embudo',
  'cerebro', 'mensaje', 'meta', 'lazo', 'casa', 'calendario', 'grafica', 'llave'] as const
export type Icono = (typeof ICONOS)[number]

/** Cómo se lee una serie: su último día, la suma o el promedio de los últimos días con dato. */
export const AGREGAR = ['ultimo', 'suma7', 'suma30', 'prom7', 'prom30'] as const
export type Agregar = (typeof AGREGAR)[number]

export interface DatoNodo {
  /** La fuente viva (la misma de las islas: `foco`, `bi:vistas-canal`, `pulso:venta`…). */
  fuente: string
  /** El campo de la lectura (`semana.hechos`, `cifra`…). Sin él: el número que traiga la serie según `agregar`. */
  campo?: string
  agregar?: Agregar
  /** La meta contra la que se juzga (número). Sin meta, el dato es vivo pero no dice si va bien. */
  meta?: number
  /** Si más es mejor (por defecto) o menos (bajas, días sin publicar). */
  mejor?: 'mas' | 'menos'
  unidad?: string
  /** Lo que dice el dato cuando no hay lectura: «sin medir» por defecto (nunca 0). */
  sin?: string
  /** Solo en modo plantilla: el número de ejemplo que se enseña en lugar de pedir la fuente. */
  ejemplo?: number | string
}

export interface AccionNodo { texto: string; destino: string }

export interface NodoD {
  id: string
  texto: string
  detalle?: string
  /** Una frase en palabras simples (la ruta guiada la lee: que un niño y un anciano la entiendan). */
  simple?: string
  forma: Forma
  tono: Tono
  tamano: TamanoNombre
  /** Tamaño a mano (px lógicos del diagrama); manda sobre `tamano`. */
  w?: number
  h?: number
  /** Posición fija (centro del nodo, px lógicos del diagrama). Sin ella, el acomodo automático decide. */
  x?: number
  y?: number
  icono?: Icono
  /** La acción principal: a dónde lleva su botón (panel:, doc:, url:, lienzo:). */
  destino?: string
  /** Lo que dice ese botón («Abrir la landing»). */
  accion?: string
  acciones: AccionNodo[]
  dato?: DatoNodo
  sello?: { estado: Sello; texto?: string }
  /** El cuello de botella: donde se frena todo. Uno, a lo más, se ve encendido. */
  cuello?: boolean
  /** Por construir: el nodo existe en el plan, no en la realidad (se dibuja punteado). */
  porConstruir?: boolean
  /** LA RECURSIÓN: adentro de este nodo vive otro diagrama completo (muñecas rusas). */
  dentro?: DiagramaD
  /** Lo agregó la mano (no la receta). */
  mano?: boolean
}

export interface AristaD {
  desde: string
  hacia: string
  tipo: TipoArista
  texto?: string
  /** Existe en el plan, no en la realidad: conserva su ruta (una vuelta sigue rodeando) pero no corre señal. */
  porConstruir?: boolean
  /** Enseña cuánto pasa de un nodo al otro (el dato de llegada entre el de salida). Solo tiene sentido si los dos cuentan lo
   *  mismo en la misma ventana (personas en 7 días, por ejemplo): quien lo declara responde por eso. */
  tasa?: boolean
  /** Lo agregó la mano (no la receta). */
  mano?: boolean
}

export interface PasoRuta { nodo: string; texto?: string }

export interface DiagramaD {
  titulo?: string
  ceja?: string
  pregunta?: string
  /** Hacia dónde corre el acomodo automático; `auto` (por defecto) elige la que mejor cabe en la caja del bloque. */
  direccion: 'abajo' | 'derecha' | 'auto'
  nodos: NodoD[]
  aristas: AristaD[]
  /** Cómo se acomoda: `flujo` (por rangos, como un grafo de LangGraph) o `lazo` (las estaciones del camino principal en
   *  un anillo que se cierra con su vuelta, como un volante; lo demás, adentro del anillo). */
  disposicion?: 'flujo' | 'lazo'
  /** El centro del lazo: lo que el anillo sirve (su para qué). Solo en `lazo`. */
  centro?: { texto: string; sub?: string }
  /** La ruta guiada; sin ella, el orden del flujo desde la primera estación. */
  ruta?: PasoRuta[]
  /** Pie: de dónde salen los datos. */
  pie?: string
}

/** Las props del bloque: el diagrama, su plantilla opcional (otro negocio de ejemplo, sin un solo número del dueño) y el modo. */
export interface DiagramaP extends DiagramaD {
  /** `plantilla` = este diagrama ES el ejemplo: no pide ninguna fuente y enseña `dato.ejemplo`. */
  modo: 'vivo' | 'plantilla'
  plantilla?: DiagramaD
  /** Lo que se leyó con tolerancia (se pinta igual; Levy lo corrige en la receta). */
  avisos?: string[]
}

// ── lectura tolerante ──

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown, max = 600) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : undefined)
const de = <T extends string>(lista: readonly T[], x: unknown): T | undefined => ((lista as readonly unknown[]).includes(x) ? x as T : undefined)
const num = (x: unknown, min = -1e7, max = 1e7) => (typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : undefined)
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i
const HEX = /^#[0-9a-f]{6}$/i
const RUTA = /^[a-zA-Z0-9_.]{1,80}$/

export const MAX_NODOS = 80
export const MAX_ARISTAS = 200
export const MAX_PROFUNDIDAD = 3

export function leerTono(x: unknown): Tono | undefined {
  if (typeof x !== 'string') return undefined
  const s = x.trim().toLowerCase()
  if (HEX.test(s)) return s as Tono
  return de(TONOS, s) ?? ALIAS_TONO[s]
}

function leerDato(x: unknown, donde: string, errores: string[]): DatoNodo | undefined {
  if (x === undefined) return undefined
  if (!obj(x)) { errores.push(`${donde}: «dato» debe ser { "fuente", "campo"?, "meta"? }.`); return undefined }
  const fuente = typeof x.fuente === 'string' && FORMA_FUENTE.test(x.fuente) ? x.fuente : undefined
  if (!fuente) { errores.push(`${donde}: «dato.fuente» falta o no tiene forma de fuente (p. ej. "bi:vistas-canal", "foco").`); return undefined }
  const d: DatoNodo = { fuente }
  if (x.campo !== undefined) { if (typeof x.campo === 'string' && RUTA.test(x.campo)) d.campo = x.campo; else errores.push(`${donde}: «dato.campo» no es una ruta de campo.`) }
  if (x.agregar !== undefined) { const a = de(AGREGAR, x.agregar); if (a) d.agregar = a; else errores.push(`${donde}: «dato.agregar» es ${AGREGAR.join(', ')}.`) }
  if (x.meta !== undefined) { const m = num(x.meta); if (m !== undefined) d.meta = m; else errores.push(`${donde}: «dato.meta» debe ser un número.`) }
  if (x.mejor === 'menos' || x.mejor === 'mas') d.mejor = x.mejor
  if (txt(x.unidad, 80)) d.unidad = txt(x.unidad, 80)
  if (txt(x.sin, 60)) d.sin = txt(x.sin, 60)
  if (typeof x.ejemplo === 'number' && Number.isFinite(x.ejemplo)) d.ejemplo = x.ejemplo
  else if (txt(x.ejemplo, 40)) d.ejemplo = txt(x.ejemplo, 40)
  return d
}

function leerNodo(x: unknown, i: number, errores: string[], profundidad: number): NodoD | null {
  if (!obj(x)) { errores.push(`Nodo ${i + 1}: no es un objeto.`); return null }
  const id = typeof x.id === 'string' && ID.test(x.id) ? x.id : null
  const texto = txt(x.texto, 120)
  if (!id || !texto) { errores.push(`Nodo ${i + 1}: «id» (letras, números y guiones) y «texto» son obligatorios.`); return null }
  const donde = `Nodo «${id}»`
  const n: NodoD = {
    id, texto,
    forma: de(FORMAS, x.forma) ?? 'caja',
    tono: leerTono(x.tono) ?? 'morado',
    tamano: de(Object.keys(TAMANOS) as TamanoNombre[], x.tamano) ?? 'm',
    acciones: [],
  }
  if (x.forma !== undefined && !de(FORMAS, x.forma)) errores.push(`${donde}: forma «${String(x.forma)}» no existe (${FORMAS.join(', ')}).`)
  if (x.tono !== undefined && !leerTono(x.tono)) errores.push(`${donde}: tono «${String(x.tono)}» no existe (${TONOS.join(', ')} o #rrggbb).`)
  if (txt(x.detalle, 240)) n.detalle = txt(x.detalle, 240)
  if (txt(x.simple, 320)) n.simple = txt(x.simple, 320)
  const w = num(x.w, 60, 1200), h = num(x.h, 40, 900)
  if (w !== undefined) n.w = Math.round(w)
  if (h !== undefined) n.h = Math.round(h)
  const px = num(x.x), py = num(x.y)
  if (px !== undefined && py !== undefined) { n.x = px; n.y = py }
  const icono = de(ICONOS, x.icono)
  if (icono) n.icono = icono
  else if (x.icono !== undefined) errores.push(`${donde}: ícono «${String(x.icono)}» no existe.`)
  if (txt(x.destino, 600)) n.destino = txt(x.destino, 600)
  if (txt(x.accion, 60)) n.accion = txt(x.accion, 60)
  if (Array.isArray(x.acciones)) n.acciones = x.acciones.filter(obj).map(a => ({ texto: txt(a.texto, 60), destino: txt(a.destino, 600) }))
    .filter((a): a is AccionNodo => !!a.texto && !!a.destino).slice(0, 4)
  const dato = leerDato(x.dato, donde, errores)
  if (dato) n.dato = dato
  if (obj(x.sello)) {
    const estado = de(SELLOS, x.sello.estado)
    if (estado) n.sello = { estado, ...(txt(x.sello.texto, 60) ? { texto: txt(x.sello.texto, 60) } : {}) }
    else errores.push(`${donde}: «sello.estado» es ${SELLOS.join(', ')}.`)
  }
  if (x.cuello === true) n.cuello = true
  if (x.porConstruir === true) n.porConstruir = true
  if (x.dentro !== undefined) {
    if (profundidad >= MAX_PROFUNDIDAD) errores.push(`${donde}: «dentro» pasa de ${MAX_PROFUNDIDAD} niveles; se ignora.`)
    else {
      const r = leerDiagramaD(x.dentro, profundidad + 1)
      if (r.d) n.dentro = r.d
      errores.push(...r.errores.map(e => `${donde} › adentro: ${e}`))
    }
  }
  return n
}

/** Un diagrama (el de arriba o el de adentro de un nodo). `d` null solo si no hay ni un nodo que pintar. */
export function leerDiagramaD(x: unknown, profundidad = 0): { d: DiagramaD | null; errores: string[] } {
  const errores: string[] = []
  if (!obj(x)) return { d: null, errores: ['El diagrama no es un objeto JSON.'] }
  const crudos = Array.isArray(x.nodos) ? x.nodos.slice(0, MAX_NODOS) : []
  if (Array.isArray(x.nodos) && x.nodos.length > MAX_NODOS) errores.push(`Más de ${MAX_NODOS} nodos: se pintan los primeros.`)
  const nodos: NodoD[] = []
  const vistos = new Set<string>()
  crudos.forEach((c, i) => {
    const n = leerNodo(c, i, errores, profundidad)
    if (!n) return
    if (vistos.has(n.id)) { errores.push(`Nodo «${n.id}» repetido: se queda el primero.`); return }
    vistos.add(n.id); nodos.push(n)
  })
  if (!nodos.length) return { d: null, errores: [...errores, 'El diagrama necesita «nodos»: al menos uno con «id» y «texto».'] }
  const aristas: AristaD[] = []
  const claves = new Set<string>()
  if (Array.isArray(x.aristas)) x.aristas.slice(0, MAX_ARISTAS).forEach((a, i) => {
    if (!obj(a) || typeof a.desde !== 'string' || typeof a.hacia !== 'string') { errores.push(`Arista ${i + 1}: «desde» y «hacia» son obligatorios.`); return }
    if (!vistos.has(a.desde) || !vistos.has(a.hacia)) { errores.push(`Arista ${a.desde} → ${a.hacia}: uno de sus nodos no existe.`); return }
    if (a.desde === a.hacia) { errores.push(`Arista ${a.desde} → ${a.hacia}: un nodo no se conecta consigo mismo.`); return }
    const tipo = de(TIPOS_ARISTA, a.tipo) ?? 'flujo'
    if (a.tipo !== undefined && !de(TIPOS_ARISTA, a.tipo)) errores.push(`Arista ${a.desde} → ${a.hacia}: tipo «${String(a.tipo)}» no existe (${TIPOS_ARISTA.join(', ')}).`)
    const k = claveArista(a.desde, a.hacia)
    if (claves.has(k)) { errores.push(`Arista ${a.desde} → ${a.hacia} repetida.`); return }
    claves.add(k)
    aristas.push({ desde: a.desde, hacia: a.hacia, tipo, ...(txt(a.texto, 80) ? { texto: txt(a.texto, 80) } : {}), ...(a.porConstruir === true ? { porConstruir: true } : {}), ...(a.tasa === true ? { tasa: true } : {}) })
  })
  const d: DiagramaD = { direccion: x.direccion === 'derecha' || x.direccion === 'abajo' ? x.direccion : 'auto', nodos, aristas }
  if (txt(x.titulo, 120)) d.titulo = txt(x.titulo, 120)
  if (txt(x.ceja, 120)) d.ceja = txt(x.ceja, 120)
  if (txt(x.pregunta, 200)) d.pregunta = txt(x.pregunta, 200)
  if (txt(x.pie, 400)) d.pie = txt(x.pie, 400)
  if (x.disposicion === 'lazo') d.disposicion = 'lazo'
  else if (x.disposicion !== undefined && x.disposicion !== 'flujo') errores.push(`«disposicion» es flujo o lazo (dice ${JSON.stringify(x.disposicion)}).`)
  if (obj(x.centro) && txt(x.centro.texto, 160)) d.centro = { texto: txt(x.centro.texto, 160)!, ...(txt(x.centro.sub, 200) ? { sub: txt(x.centro.sub, 200) } : {}) }
  if (Array.isArray(x.ruta)) {
    const ruta = x.ruta.filter(obj).filter(p => typeof p.nodo === 'string' && vistos.has(p.nodo))
      .map(p => ({ nodo: p.nodo as string, ...(txt(p.texto, 400) ? { texto: txt(p.texto, 400) } : {}) })).slice(0, 40)
    if (ruta.length) d.ruta = ruta
  }
  return { d, errores }
}

/** Las props del bloque, con tolerancia: el diagrama, su modo y su plantilla. */
export function leerDiagrama(x: Record<string, unknown>): { p: DiagramaP; errores: string[] } | { errores: string[] } {
  const r = leerDiagramaD(x)
  if (!r.d) return { errores: r.errores }
  const errores = [...r.errores]
  const p: DiagramaP = { ...r.d, modo: x.modo === 'plantilla' ? 'plantilla' : 'vivo' }
  if (x.plantilla !== undefined) {
    const t = leerDiagramaD(x.plantilla)
    if (t.d) p.plantilla = t.d
    errores.push(...t.errores.map(e => `Plantilla: ${e}`))
  }
  return { p, errores }
}

export const claveArista = (desde: string, hacia: string) => `${desde}→${hacia}`

// ── lo que el diagrama lee y a dónde lleva ──

/** Recorre un diagrama y los de adentro de sus nodos. */
export function cadaDiagrama(d: DiagramaD, fn: (d: DiagramaD) => void) {
  fn(d)
  for (const n of d.nodos) if (n.dentro) cadaDiagrama(n.dentro, fn)
}

/** Las fuentes vivas que pide (nunca las de un diagrama en modo plantilla: ese no lee nada del dueño). */
export function fuentesDiagrama(p: DiagramaP): string[] {
  if (p.modo === 'plantilla') return []
  const out = new Set<string>()
  cadaDiagrama(p, d => { for (const n of d.nodos) if (n.dato) out.add(n.dato.fuente) })
  return [...out].sort()
}

/** Todos los destinos de sus nodos (principal y secundarios), de arriba, de adentro y de la plantilla. */
export function destinosDiagrama(p: DiagramaP): string[] {
  const out = new Set<string>()
  const ver = (d: DiagramaD) => cadaDiagrama(d, x => { for (const n of x.nodos) { if (n.destino) out.add(n.destino); for (const a of n.acciones) out.add(a.destino) } })
  ver(p)
  if (p.plantilla) ver(p.plantilla)
  return [...out]
}

// ── la mano: lo que Daniel cambió encima de la receta ──

/** Lo que la mano puede cambiar de un nodo de la receta. */
export interface AjusteNodo {
  x?: number; y?: number; w?: number; h?: number
  forma?: Forma; tono?: Tono; tamano?: TamanoNombre
  texto?: string; detalle?: string; destino?: string
  /** La mano lo quitó (no se borra de la receta: se oculta, y se puede restablecer). */
  oculto?: boolean
}
export interface ManoDiagrama {
  nodos: Record<string, AjusteNodo>
  /** Nodos que agregó la mano. */
  extra: NodoD[]
  /** Aristas que agregó la mano. */
  aristas: AristaD[]
  /** Aristas de la receta que la mano quitó (por su clave `desde→hacia`). */
  quitadas: string[]
  /** Tipo o texto que la mano le cambió a una arista de la receta. */
  ajusteAristas: Record<string, { tipo?: TipoArista; texto?: string }>
}
/** `islaMano` del elemento: la mano de cada bloque, por su id (`#<índice>` si la receta no le dio id). */
export interface ManoIsla { v: 1; bloques: Record<string, ManoDiagrama> }

export const manoVacia = (): ManoDiagrama => ({ nodos: {}, extra: [], aristas: [], quitadas: [], ajusteAristas: {} })

function leerAjuste(x: unknown): AjusteNodo | null {
  if (!obj(x)) return null
  const a: AjusteNodo = {}
  const px = num(x.x), py = num(x.y)
  if (px !== undefined && py !== undefined) { a.x = px; a.y = py }
  const w = num(x.w, 60, 1200), h = num(x.h, 40, 900)
  if (w !== undefined) a.w = Math.round(w)
  if (h !== undefined) a.h = Math.round(h)
  const forma = de(FORMAS, x.forma); if (forma) a.forma = forma
  const tono = leerTono(x.tono); if (tono) a.tono = tono
  const tam = de(Object.keys(TAMANOS) as TamanoNombre[], x.tamano); if (tam) a.tamano = tam
  if (txt(x.texto, 120)) a.texto = txt(x.texto, 120)
  if (typeof x.detalle === 'string') a.detalle = x.detalle.trim().slice(0, 240)
  if (typeof x.destino === 'string') a.destino = x.destino.trim().slice(0, 600)
  if (x.oculto === true) a.oculto = true
  return a
}

/** La mano de UN bloque, saneada (llega de la nube: puede venir de cualquier versión). */
export function leerManoDiagrama(x: unknown): ManoDiagrama {
  const m = manoVacia()
  if (!obj(x)) return m
  if (obj(x.nodos)) for (const [id, a] of Object.entries(x.nodos)) { if (!ID.test(id)) continue; const aj = leerAjuste(a); if (aj) m.nodos[id] = aj }
  if (Array.isArray(x.extra)) {
    const sobra: string[] = []
    x.extra.slice(0, MAX_NODOS).forEach((n, i) => { const v = leerNodo(n, i, sobra, MAX_PROFUNDIDAD); if (v) m.extra.push({ ...v, mano: true }) })
  }
  if (Array.isArray(x.aristas)) for (const a of x.aristas.slice(0, MAX_ARISTAS)) {
    if (!obj(a) || typeof a.desde !== 'string' || typeof a.hacia !== 'string' || a.desde === a.hacia) continue
    m.aristas.push({ desde: a.desde, hacia: a.hacia, tipo: de(TIPOS_ARISTA, a.tipo) ?? 'flujo', ...(txt(a.texto, 80) ? { texto: txt(a.texto, 80) } : {}), mano: true })
  }
  if (Array.isArray(x.quitadas)) m.quitadas = x.quitadas.filter((k): k is string => typeof k === 'string' && k.length <= 140).slice(0, MAX_ARISTAS)
  if (obj(x.ajusteAristas)) for (const [k, a] of Object.entries(x.ajusteAristas)) {
    if (k.length > 140 || !obj(a)) continue
    const tipo = de(TIPOS_ARISTA, a.tipo)
    const texto = typeof a.texto === 'string' ? a.texto.trim().slice(0, 80) : undefined
    if (tipo || texto !== undefined) m.ajusteAristas[k] = { ...(tipo ? { tipo } : {}), ...(texto !== undefined ? { texto } : {}) }
  }
  return m
}

/** `islaMano` del elemento, saneado. */
export function leerManoIsla(x: unknown): ManoIsla {
  const out: ManoIsla = { v: 1, bloques: {} }
  if (!obj(x) || !obj(x.bloques)) return out
  for (const [k, v] of Object.entries(x.bloques)) if (k.length <= 80) out.bloques[k] = leerManoDiagrama(v)
  return out
}

export const vaciaLaMano = (m: ManoDiagrama) => !Object.keys(m.nodos).length && !m.extra.length && !m.aristas.length && !m.quitadas.length && !Object.keys(m.ajusteAristas).length

/**
 * La receta con la mano encima: posiciones, formas, colores y textos de la mano; los nodos y aristas que agregó; lo que
 * quitó, fuera. Una arista que queda sin uno de sus nodos (porque la mano lo quitó) se va con él.
 */
export function aplicarMano(d: DiagramaD, m: ManoDiagrama | null | undefined): DiagramaD {
  if (!m || vaciaLaMano(m)) return d
  const nodos: NodoD[] = []
  for (const n of [...d.nodos, ...m.extra.filter(e => !d.nodos.some(x => x.id === e.id))]) {
    const a = m.nodos[n.id]
    if (a?.oculto) continue
    if (!a) { nodos.push(n); continue }
    const v: NodoD = { ...n }
    if (a.x !== undefined && a.y !== undefined) { v.x = a.x; v.y = a.y }
    if (a.tamano) { v.tamano = a.tamano; delete v.w; delete v.h }
    if (a.w !== undefined) v.w = a.w
    if (a.h !== undefined) v.h = a.h
    if (a.forma) v.forma = a.forma
    if (a.tono) v.tono = a.tono
    if (a.texto) v.texto = a.texto
    if (a.detalle !== undefined) { if (a.detalle) v.detalle = a.detalle; else delete v.detalle }
    if (a.destino !== undefined) { if (a.destino) v.destino = a.destino; else delete v.destino }
    nodos.push(v)
  }
  const hay = new Set(nodos.map(n => n.id))
  const quitadas = new Set(m.quitadas)
  const aristas: AristaD[] = []
  const claves = new Set<string>()
  for (const a of [...d.aristas, ...m.aristas]) {
    const k = claveArista(a.desde, a.hacia)
    if (quitadas.has(k) || claves.has(k) || !hay.has(a.desde) || !hay.has(a.hacia)) continue
    claves.add(k)
    const aj = m.ajusteAristas[k]
    if (!aj) { aristas.push(a); continue }
    const v: AristaD = { ...a }
    if (aj.tipo) v.tipo = aj.tipo
    if (aj.texto !== undefined) { if (aj.texto) v.texto = aj.texto; else delete v.texto }
    aristas.push(v)
  }
  return { ...d, nodos, aristas }
}

// ── el dato contra su meta ──

export type EstadoDato = 'en-meta' | 'cerca' | 'fuera' | 'vivo' | 'sin-medir' | 'leyendo' | 'oculto' | 'error' | 'ejemplo'

export interface LecturaMin { estado: string; valor: unknown; error?: string }

export interface DatoLeido {
  estado: EstadoDato
  /** El número tal cual (null si no hay). */
  valor: number | null
  /** Lo que se escribe: la cifra o la palabra honesta («sin medir», «…», «oculto»). */
  texto: string
  /** 0..1 contra la meta (para el anillo); null sin meta o sin valor. */
  avance: number | null
  /** La serie del BI (si la hay), para la gráfica del panel. */
  serie: number[]
  /** Cómo se leyó: «suma de los últimos 7 días con dato», «hasta el 10 dic»… */
  como: string | null
  /** La alarma del BI, si la serie trae una (dolor o placer). */
  senal: 'dolor' | 'placer' | null
  /** El nombre legible de la serie, si la fuente lo trae («Vistas de tu canal»). */
  nombre?: string
  error?: string
}

const objeto = obj
/** El campo de un valor por su ruta (`semana.hechos`). */
export function campoDe(v: unknown, ruta?: string): unknown {
  if (!ruta) return v
  let x: unknown = v
  for (const p of ruta.split('.')) { if (!objeto(x)) return undefined; x = x[p] }
  return x
}

const puntosDe = (v: unknown): number[] => (objeto(v) && Array.isArray(v.puntos) ? (v.puntos as unknown[]).filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [])

/** Formato corto y honesto: 4,520 · 1.2 K no (cifras exactas: el BI ya cuida su redondeo; aquí solo miles con coma). */
export function cifra(n: number): string {
  // Con cien o más, sin decimales (7,160 USD, no 7,160.5); debajo, uno (0.8, 4.5).
  const a = Math.abs(n)
  const t = Number.isInteger(n) || a >= 100 ? Math.round(a).toLocaleString('en-US') : (Math.round(a * 10) / 10).toLocaleString('en-US')
  return n < 0 ? `−${t}` : t
}

/**
 * Lo que dice el dato de un nodo. `plantilla` = el ejemplo, sin pedir nada. Sin lectura o sin valor: «sin medir» (o lo que
 * diga `sin`), nunca 0. Con meta: en meta (≥ 100 %), cerca (≥ 60 %) o fuera; si `mejor` es «menos», al revés.
 */
export function leerDatoNodo(dato: DatoNodo, l: LecturaMin | undefined, plantilla = false): DatoLeido {
  const base = { avance: null, serie: [] as number[], como: null, senal: null } as const
  if (plantilla) {
    const e = dato.ejemplo
    const valor = typeof e === 'number' ? e : null
    return { ...base, estado: 'ejemplo', valor, texto: e === undefined ? '—' : typeof e === 'number' ? cifra(e) : e, avance: valor !== null && dato.meta ? avanceDe(valor, dato.meta, dato.mejor) : null }
  }
  const sin = dato.sin ?? 'sin medir'
  if (!l || l.estado === 'leyendo') return { ...base, estado: 'leyendo', valor: null, texto: '…' }
  if (l.estado === 'oculto') return { ...base, estado: 'oculto', valor: null, texto: 'oculto' }
  if (l.estado === 'error' || l.estado === 'desconocida') return { ...base, estado: 'error', valor: null, texto: sin, error: l.error ?? 'La fuente no respondió (no es cero).' }
  if (l.estado !== 'ok') return { ...base, estado: 'sin-medir', valor: null, texto: sin, ...(l.error ? { error: l.error } : {}) }
  const serie = puntosDe(l.valor)
  const senalCruda = objeto(l.valor) && objeto(l.valor.senal) ? l.valor.senal.tono : null
  const senal = senalCruda === 'dolor' || senalCruda === 'placer' ? senalCruda : null
  let valor: number | null = null
  let como: string | null = null
  const ag = dato.agregar ?? (dato.campo ? undefined : serie.length ? 'ultimo' : undefined)
  if (ag && ag !== 'ultimo' && serie.length) {
    const n = ag.endsWith('7') ? 7 : 30
    const tramo = serie.slice(-n)
    const suma = tramo.reduce((a, b) => a + b, 0)
    valor = ag.startsWith('suma') ? suma : suma / tramo.length
    if (!ag.startsWith('suma') && Math.abs(valor) >= 10) valor = Math.round(valor)
    como = `${ag.startsWith('suma') ? 'suma' : 'promedio'} de los últimos ${tramo.length} días con dato`
  } else {
    const v = campoDe(l.valor, dato.campo ?? (ag === 'ultimo' ? 'ultimo' : undefined))
    if (typeof v === 'number' && Number.isFinite(v)) valor = v
    else if (typeof v === 'string' && v.trim() && !Number.isNaN(Number(v.replace(/,/g, '')))) valor = Number(v.replace(/,/g, ''))
    if (ag === 'ultimo') como = 'el último día con dato'
  }
  const hasta = objeto(l.valor) && typeof l.valor.hasta === 'string' ? l.valor.hasta : null
  if (hasta) como = [como, `hasta el ${fechaCorta(hasta)}`].filter(Boolean).join(', ')
  const nombre = objeto(l.valor) && typeof l.valor.nombre === 'string' && l.valor.nombre.trim() ? l.valor.nombre.trim() : undefined
  const extra = nombre ? { nombre } : {}
  if (valor === null) return { ...base, estado: 'sin-medir', valor: null, texto: sin, serie, como, senal, ...extra }
  if (dato.meta === undefined) return { ...base, estado: 'vivo', valor, texto: cifra(valor), serie, como, senal, ...extra }
  // Meta cero: «al menos cero» (o «cero o menos» si menos es mejor), como las altas netas de la escuela.
  if (dato.meta === 0) {
    const ok = dato.mejor === 'menos' ? valor <= 0 : valor >= 0
    return { ...base, estado: ok ? 'en-meta' : 'fuera', valor, texto: cifra(valor), avance: ok ? 1 : 0, serie, como, senal, ...extra }
  }
  const avance = avanceDe(valor, dato.meta, dato.mejor)
  const estado: EstadoDato = avance >= 1 ? 'en-meta' : avance >= 0.6 ? 'cerca' : 'fuera'
  return { ...base, estado, valor, texto: cifra(valor), avance, serie, como, senal, ...extra }
}

function avanceDe(valor: number, meta: number, mejor: DatoNodo['mejor']): number {
  if (mejor === 'menos') return valor <= meta ? 1 : Math.max(0, meta / Math.max(valor, 1e-9))
  return Math.max(0, Math.min(1.5, valor / meta))
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export function fechaCorta(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]}` : iso
}

/** Cuánto pasa de un nodo al siguiente («pasa 0.65 %»): null si falta alguno de los dos o el de salida es 0. */
export function tasaEntre(desde: DatoLeido | null, hacia: DatoLeido | null): string | null {
  if (!desde || !hacia || desde.valor === null || hacia.valor === null || desde.valor <= 0 || hacia.valor < 0) return null
  const p = (hacia.valor / desde.valor) * 100
  const t = p >= 10 ? Math.round(p).toString() : p >= 1 ? (Math.round(p * 10) / 10).toString() : (Math.round(p * 100) / 100).toString()
  return `pasa ${t} %`
}

/** El nombre de una fuente en palabras (para el panel; el identificador queda en el `title`). */
const NOMBRES_FUENTE: Record<string, string> = {
  foco: 'tus videos largos de la semana (YouTube)', hipotesis: 'el modelo vivo de tu negocio', embudo: 'tu embudo',
  'polar:mrr': 'Polar, en vivo', 'cohorte:resumen': 'tu cohorte', 'finanzas:resumen': 'tus finanzas', agenda: 'tu calendario',
  'canal-levy': 'el canal de Levy',
}
export function nombreFuente(fuente: string, nombre?: string): string {
  if (nombre && nombre !== fuente) return nombre
  if (NOMBRES_FUENTE[fuente]) return NOMBRES_FUENTE[fuente]
  if (fuente.startsWith('pulso:')) return `el pulso de ${fuente.slice(6)}`
  if (fuente.startsWith('bi:')) return `la serie «${fuente.slice(3).replace(/-/g, ' ')}» del BI`
  return fuente
}

// ── la prueba de cabina ──

export interface Cabina { dato: boolean; meta: boolean; accion: boolean; pasa: boolean }

/** ¿Este nodo es cabina o museo? Dato vivo con fuente, meta contra la que se juzga y una acción a un clic. */
export function pruebaCabina(n: NodoD): Cabina {
  const dato = !!n.dato
  const meta = !!n.dato && n.dato.meta !== undefined
  const accion = !!n.destino || n.acciones.length > 0 || !!n.dentro
  return { dato, meta, accion, pasa: dato && meta && accion }
}

export function resumenCabina(d: DiagramaD): { pasan: number; total: number } {
  const total = d.nodos.length
  return { pasan: d.nodos.filter(n => pruebaCabina(n).pasa).length, total }
}

// ── la ruta guiada ──

/**
 * Los pasos de la ruta: los de la receta, o el orden del flujo desde la primera estación (la que no recibe nada, o la
 * primera declarada), siguiendo aristas que no son vuelta; lo que no se alcanza va al final, en el orden declarado.
 */
export function rutaDe(d: DiagramaD): PasoRuta[] {
  if (d.ruta?.length) return d.ruta
  const recibe = new Set(d.aristas.filter(a => a.tipo !== 'vuelta').map(a => a.hacia))
  const inicio = d.nodos.find(n => !recibe.has(n.id)) ?? d.nodos[0]
  const orden: string[] = []
  const vistos = new Set<string>()
  const cola = [inicio.id]
  while (cola.length) {
    const id = cola.shift()!
    if (vistos.has(id)) continue
    vistos.add(id); orden.push(id)
    for (const a of d.aristas) if (a.desde === id && a.tipo !== 'vuelta' && !vistos.has(a.hacia)) cola.push(a.hacia)
  }
  for (const n of d.nodos) if (!vistos.has(n.id)) orden.push(n.id)
  return orden.map(nodo => ({ nodo }))
}
