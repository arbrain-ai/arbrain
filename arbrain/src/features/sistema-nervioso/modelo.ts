/**
 * Sistema nervioso del cerebro (30 nov 2026): el modelo puro. Firmado por el dueño el 30 nov 06:19 («sí de acuerdo, confío
 * en ti y en tu criterio»), después de ver la página del lienzo de nueve cajas iguales («muy cuadrada»: un tablero, no un
 * sistema). La forma nueva es un cerebro con zoom semántico sobre el motor del grafo de «Tu negocio» (React Flow).
 *
 * Aquí vive lo que no depende de React: los siete órganos y dónde van, las conexiones por las que viajan los pulsos, el
 * brillo (dato reciente = brilla; viejo = tibio; nadie lo alimenta = apagado), el marcador del foco (videos largos
 * publicados contra el piso firmado de 3 por semana), la lectura del glosario «Mis términos» como constelación y el nivel de
 * detalle según el zoom. Probado en tests/sistema-nervioso/modelo.test.ts.
 */

export type IdOrgano = 'foco' | 'norte' | 'dia' | 'marketing' | 'numeros' | 'cuerpo' | 'dinero'
export type Brillo = 'vivo' | 'tibio' | 'apagado' | 'leyendo' | 'oculto'
export type Nivel = 'lejos' | 'medio' | 'cerca'
export type Acento = 'oro' | 'oro-suave' | 'morado' | 'morado-suave' | 'oro-hondo'

export interface DefOrgano {
  id: IdOrgano
  nombre: string
  /** La pregunta que responde, en una línea. */
  pregunta: string
  /** Centro en coordenadas del lienzo (el núcleo está en 0,0). */
  x: number; y: number
  acento: Acento
  /** Horas hasta las que su dato cuenta como reciente (vivo) y como viejo (tibio); después, apagado. */
  vivoH: number; tibioH: number
  /** Dinero: se oculta en Modo en vivo. */
  privado?: boolean
}

/**
 * Siete órganos, no más: los núcleos de la red. El foco al centro; el norte arriba y el dinero abajo, sobre la línea media.
 * En el hemisferio biológico (izquierda) lo que él hace con su cabeza y su cuerpo: el marketing que estudia y el cuerpo; en
 * el artificial (derecha) lo que la máquina le lleva: los números y el día (la agenda la mueve Levy). Alrededor, las
 * neuronas de los campos del conocimiento (`campos.ts`). Coordenadas del lienzo.
 */
export const ORGANOS: readonly DefOrgano[] = [
  { id: 'foco', nombre: 'El foco', pregunta: '¿Salieron los videos?', x: 0, y: 0, acento: 'oro', vivoH: 36, tibioH: 24 * 5 },
  { id: 'norte', nombre: 'Mi norte', pregunta: '¿A dónde voy y por qué?', x: 0, y: -440, acento: 'oro-suave', vivoH: 24 * 30, tibioH: 24 * 90 },
  { id: 'marketing', nombre: 'Arquitectura de Marketing', pregunta: '¿A quién, qué, cómo y dónde?', x: -560, y: -210, acento: 'morado-suave', vivoH: 48, tibioH: 24 * 7 },
  { id: 'cuerpo', nombre: 'Cuerpo', pregunta: '¿Cómo está la base?', x: -520, y: 290, acento: 'morado-suave', vivoH: 24, tibioH: 72 },
  { id: 'numeros', nombre: 'Números', pregunta: '¿Cómo va, medido?', x: 560, y: -210, acento: 'oro-suave', vivoH: 26, tibioH: 24 * 4 },
  { id: 'dia', nombre: 'Mi día', pregunta: '¿Qué toca hoy?', x: 520, y: 290, acento: 'morado', vivoH: 2, tibioH: 24 },
  { id: 'dinero', nombre: 'Dinero', pregunta: '¿Qué entró y qué salió?', x: 0, y: 480, acento: 'oro-hondo', vivoH: 24 * 7, tibioH: 24 * 30, privado: true },
]
export const ORGANO = Object.fromEntries(ORGANOS.map(o => [o.id, o])) as Record<IdOrgano, DefOrgano>

export interface Conexion { id: string; desde: IdOrgano; hacia: IdOrgano; verbo: string; /** Curvatura (± = hacia qué lado se arquea). */ curva: number; /** Dónde va su rótulo a lo largo del trazo (0..1; 0.5 por omisión). */ t?: number }

/**
 * Por dónde viaja la señal. Es un lazo cerrado (el ingeniero pone el error y cierra el círculo): el norte da el rumbo, el
 * día da las horas, el foco publica, el marketing deja datos, los números corrigen el rumbo. El cuerpo es la base del día y
 * el dinero se lee en los números.
 */
export const CONEXIONES: readonly Conexion[] = [
  { id: 'norte-foco', desde: 'norte', hacia: 'foco', verbo: 'da el rumbo', curva: 0.1 },
  { id: 'dia-foco', desde: 'dia', hacia: 'foco', verbo: 'le da las horas', curva: -0.1 },
  { id: 'cuerpo-dia', desde: 'cuerpo', hacia: 'dia', verbo: 'le da la energía', curva: -0.08 },
  { id: 'foco-marketing', desde: 'foco', hacia: 'marketing', verbo: 'publica', curva: 0.12 },
  { id: 'marketing-numeros', desde: 'marketing', hacia: 'numeros', verbo: 'deja datos', curva: -0.1 },
  { id: 'numeros-norte', desde: 'numeros', hacia: 'norte', verbo: 'corrige el rumbo', curva: 0.12 },
  { id: 'dinero-numeros', desde: 'dinero', hacia: 'numeros', verbo: 'cobros y gastos', curva: 0.16, t: 0.78 },
  { id: 'norte-dia', desde: 'norte', hacia: 'dia', verbo: 'ordena la semana', curva: -0.12 },
]

/** Lo que se ve según la distancia. Lejos: el órgano y su nombre. Medio: su número y su estado. Cerca: su detalle. */
export function nivelZoom(z: number): Nivel {
  if (!Number.isFinite(z) || z < 0.8) return 'lejos'
  return z < 1.35 ? 'medio' : 'cerca'
}

/** Órganos que se pintan: en Modo en vivo, Dinero no existe (ni él ni sus conexiones). */
export function organosVisibles(enVivo: boolean): DefOrgano[] { return ORGANOS.filter(o => !(enVivo && o.privado)) }
export function conexionesVisibles(enVivo: boolean): Conexion[] {
  const ids = new Set(organosVisibles(enVivo).map(o => o.id))
  return CONEXIONES.filter(c => ids.has(c.desde) && ids.has(c.hacia))
}

// ── El brillo: cuánto hace que alguien alimentó al órgano ──

const msDe = (f: string | number | null | undefined): number | null => {
  if (f === null || f === undefined || f === '') return null
  if (typeof f === 'number') return Number.isFinite(f) ? f : null
  // Un día civil solo («2026-11-29») se toma al final de ese día en México: lo que se midió ayer no envejece desde la medianoche.
  const t = /^\d{4}-\d{2}-\d{2}$/.test(f) ? Date.parse(`${f}T23:59:59-06:00`) : Date.parse(f)
  return Number.isFinite(t) ? t : null
}

/** vivo si el dato tiene menos de `vivoH` horas, tibio hasta `tibioH`, apagado después o sin dato. */
export function brillo(fecha: string | number | null | undefined, ahora: number, def: Pick<DefOrgano, 'vivoH' | 'tibioH'>): Brillo {
  const t = msDe(fecha)
  if (t === null) return 'apagado'
  const h = Math.max(0, ahora - t) / 3_600_000
  return h <= def.vivoH ? 'vivo' : h <= def.tibioH ? 'tibio' : 'apagado'
}

/** La fecha más reciente de una lista (ignora lo que no se lee). */
export function masReciente(fechas: readonly (string | number | null | undefined)[]): number | null {
  let m: number | null = null
  for (const f of fechas) { const t = msDe(f); if (t !== null && (m === null || t > m)) m = t }
  return m
}

/** «hace 3 h», «hace 2 días», «ahora». */
export function hace(fecha: string | number | null | undefined, ahora: number): string | null {
  const t = msDe(fecha)
  if (t === null) return null
  const min = Math.max(0, Math.round((ahora - t) / 60_000))
  if (min < 2) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 36) return `hace ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'hace 1 día' : `hace ${d} días`
}

// ── El foco: videos largos publicados contra el piso firmado (3 por semana) ──

export const META_SEMANA = 3
export const META_MES = 12
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export interface VideoFoco { id: string; titulo: string; publicado: string; estado: string; tipo: string | null; url?: string }
export interface Foco {
  semana: { desde: string; hasta: string; videos: VideoFoco[]; meta: number }
  mes: { clave: string; nombre: string; videos: VideoFoco[]; meta: number }
}

const sumar = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const lunesDe = (dia: string) => sumar(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7))

/**
 * Cuenta solo videos LARGOS ya PÚBLICOS (un corto o uno programado no llena un lugar). La semana va de lunes a domingo; el
 * mes es el del jueves de esa semana (como las semanas ISO): el lunes 30 nov ya cuenta para diciembre, que es donde cae la
 * semana. Un video sin tipo conocido cuenta como largo solo si el sensor no lo marcó corto.
 */
export function contarFoco(videos: readonly VideoFoco[], hoy: string): Foco {
  const desde = lunesDe(hoy), hasta = sumar(desde, 6)
  const clave = sumar(desde, 3).slice(0, 7)
  const validos = videos.filter(v => v.estado === 'publico' && v.tipo !== 'corto' && /^\d{4}-\d{2}-\d{2}/.test(v.publicado))
    .map(v => ({ ...v, publicado: v.publicado.slice(0, 10) }))
    .sort((a, b) => a.publicado.localeCompare(b.publicado))
  return {
    semana: { desde, hasta, videos: validos.filter(v => v.publicado >= desde && v.publicado <= hasta), meta: META_SEMANA },
    mes: { clave, nombre: MESES[Number(clave.slice(5, 7)) - 1] ?? clave, videos: validos.filter(v => v.publicado.startsWith(clave)), meta: META_MES },
  }
}

// ── Mi norte: el glosario como constelación ──

export type EstadoTermino = 'firmado' | 'dicho' | 'adoptado' | 'lectura' | 'revision'
/** `conecta`: números de términos de OTRO grupo con los que se une (la línea de estado los nombra como `#9`). */
export interface Termino { n: number; nombre: string; grupo: string; definicion: string; citas: string[]; estado: EstadoTermino; nota: string; conecta: number[] }
/** `atribuciones`: de quién es un grupo que no nació de Daniel (la línea `> …` debajo de su `###`). */
export interface Norte { terminos: Termino[]; grupos: string[]; dudas: string[]; atribuciones: Record<string, string> }

/**
 * El estado de la línea de estado: «FIRMADO (2 nov), en revisión…» es revisión; «Lectura adoptada…» (algo ajeno que
 * Daniel pidió poner en su cielo, sin firmarlo) es adoptado y va a media luz; «Lectura…» o «Del modelo…», lectura.
 */
export function estadoDe(linea: string): EstadoTermino {
  const l = linea.trim()
  if (/^FIRMADO/i.test(l)) return /en revisi[oó]n/i.test(l.split('·')[0]) ? 'revision' : 'firmado'
  if (/^DICHO/i.test(l)) return 'dicho'
  if (/^Lectura adoptada/i.test(l)) return 'adoptado'
  return 'lectura'
}

const quitarMd = (t: string) => t.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim()

/**
 * Lee `MIS-TERMINOS.md` (29 nov): la Parte 1 (glosario, grupos con `###`, términos con `**N. Nombre**`, su definición,
 * sus citas «…» y una línea de estado FIRMADO/DICHO/Lectura) y «Cuando dudes de ti» (solo sus frases). La Parte 2 (el
 * cruce con el lienzo viejo) no viaja: era del lienzo que este cerebro reemplaza.
 */
export function leerTerminos(md: string): Norte {
  const terminos: Termino[] = [], grupos: string[] = [], dudas: string[] = []
  const atribuciones: Record<string, string> = {}
  let parte: 'antes' | 'glosario' | 'otra' | 'dudas' = 'antes'
  let grupo = ''
  let actual: Termino | null = null
  const cerrar = () => { if (actual) { terminos.push(actual); actual = null } }
  for (const crudo of md.split(/\r?\n/)) {
    const linea = crudo.trimEnd()
    if (/^##\s/.test(linea)) {
      cerrar()
      parte = /glosario/i.test(linea) ? 'glosario' : /dudes de ti/i.test(linea) ? 'dudas' : 'otra'
      continue
    }
    if (parte === 'dudas') {
      for (const m of linea.matchAll(/«([^»]+)»/g)) dudas.push(m[1].trim())
      continue
    }
    if (parte !== 'glosario') continue
    const g = /^###\s+(.+)$/.exec(linea)
    if (g) { cerrar(); grupo = quitarMd(g[1]); if (!grupos.includes(grupo)) grupos.push(grupo); continue }
    const t = /^\*\*(\d+)\.\s+(.+?)\*\*\s*$/.exec(linea)
    if (t) { cerrar(); actual = { n: Number(t[1]), nombre: quitarMd(t[2]), grupo, definicion: '', citas: [], estado: 'lectura', nota: '', conecta: [] }; continue }
    const cita = /^>\s*(.+)$/.exec(linea)
    if (cita && !actual && grupo) { atribuciones[grupo] = quitarMd(atribuciones[grupo] ? `${atribuciones[grupo]} ${cita[1]}` : cita[1]); continue }
    if (!actual || !linea.trim() || /^---/.test(linea)) continue
    const item = /^-\s+(.+)$/.exec(linea)
    if (item) {
      const cuerpo = item[1]
      if (/^(FIRMADO|DICHO|Lectura)/i.test(cuerpo)) {
        actual.estado = estadoDe(cuerpo); actual.nota = quitarMd(cuerpo.split('·')[0])
        for (const m of cuerpo.matchAll(/#(\d+)/g)) actual.conecta.push(Number(m[1]))
        continue
      }
      for (const m of cuerpo.matchAll(/«([^»]+)»/g)) actual.citas.push(m[1].trim())
      continue
    }
    actual.definicion = quitarMd(actual.definicion ? `${actual.definicion} ${linea}` : linea)
  }
  cerrar()
  return { terminos, grupos, dudas, atribuciones }
}

/** Cuántos términos hay en cada estado. */
export function cuentaEstados(ts: readonly Termino[]): Record<EstadoTermino, number> {
  const c: Record<EstadoTermino, number> = { firmado: 0, dicho: 0, adoptado: 0, lectura: 0, revision: 0 }
  for (const t of ts) c[t.estado]++
  return c
}

/** Alto del cielo en unidades de un ancho de 1000: las cuatro nubes ocupan 620; cada grupo de más, una fila abajo. */
export const ALTO_NUBES = 620
export const ALTO_FILA = 150
export const altoCielo = (nGrupos: number) => ALTO_NUBES + Math.max(0, nGrupos - 4) * ALTO_FILA
/** Dónde va el nombre de la fila `k` (grupos del quinto en adelante) y dónde sus estrellas, en las unidades de arriba. */
export const filaCielo = (k: number) => ({ rotulo: ALTO_NUBES + 20 + k * ALTO_FILA, estrellas: ALTO_NUBES + 95 + k * ALTO_FILA })

/**
 * La constelación: los cuatro primeros grupos son nubes alrededor de su centro (cuatro cuadrantes), cada término una
 * estrella; la posición es determinista (ángulo áureo dentro del grupo), así que el cielo no cambia entre aperturas. Del
 * quinto grupo en adelante (El algoritmo, 30 nov) cada grupo es una fila en el orden del archivo: son pasos, no nube.
 * Unidades 0..1 sobre un cielo de 1000 × `altoCielo(grupos.length)`.
 */
export function cielo(ts: readonly Termino[], grupos: readonly string[]): { t: Termino; x: number; y: number }[] {
  const centros = [[0.24, 0.3], [0.74, 0.28], [0.27, 0.74], [0.75, 0.73]]
  const alto = altoCielo(grupos.length)
  const porGrupo = new Map<string, Termino[]>()
  for (const t of ts) { const l = porGrupo.get(t.grupo) ?? []; l.push(t); porGrupo.set(t.grupo, l) }
  const out: { t: Termino; x: number; y: number }[] = []
  grupos.forEach((g, gi) => {
    const lista = porGrupo.get(g) ?? []
    if (gi >= centros.length) {
      const y = filaCielo(gi - centros.length).estrellas / alto
      lista.forEach((t, i) => out.push({ t, x: lista.length > 1 ? 0.12 + (0.76 * i) / (lista.length - 1) : 0.5, y }))
      return
    }
    const [cx, cy] = centros[gi]
    const k = ALTO_NUBES / alto
    lista.forEach((t, i) => {
      const a = i * 2.39996 + gi * 0.7
      const r = 0.045 + 0.14 * Math.sqrt((i + 0.6) / Math.max(lista.length, 1))
      // Dentro del cielo con margen para el nombre de la estrella (no se corta en el borde).
      out.push({ t, x: Math.min(0.9, Math.max(0.1, cx + Math.cos(a) * r * 1.2)), y: k * Math.min(0.9, Math.max(0.12, cy + Math.sin(a) * r)) })
    })
  })
  return out
}

// ── Modo en vivo: qué cifra se vela ──

/** ¿Este texto trae una cifra que no se enseña en vivo (dinero, porcentajes, métricas de varios dígitos)? */
export function esCifraSensible(texto: string): boolean {
  const t = texto.trim()
  if (!/\d/.test(t)) return false
  if (/(\$|US\$|USD|MXN|€|%)/.test(t)) return true
  return /\d[\d.,]*\d/.test(t) && !/^\d{1,2}\s*\/\s*\d{1,2}$/.test(t)
}

// ── La geometría de un nervio ──

export interface Punto { x: number; y: number }
/**
 * El trazo de un nervio entre dos centros: una curva cuadrática que se arquea hacia un lado (`curva` × la distancia) y que
 * empieza y termina en el borde de cada órgano (radios `ra` y `rb`), no en su centro. `medio` es el punto `t` del trazo
 * (donde va su rótulo).
 */
export function trazoNervio(a: Punto, b: Punto, curva: number, ra: number, rb: number, t = 0.5): { d: string; medio: Punto } {
  const dx = b.x - a.x, dy = b.y - a.y, largo = Math.hypot(dx, dy) || 1
  const nx = -dy / largo, ny = dx / largo
  const c = { x: (a.x + b.x) / 2 + nx * curva * largo, y: (a.y + b.y) / 2 + ny * curva * largo }
  const recorta = (p: Punto, hacia: Punto, r: number) => { const vx = hacia.x - p.x, vy = hacia.y - p.y, l = Math.hypot(vx, vy) || 1; return { x: p.x + vx / l * r, y: p.y + vy / l * r } }
  const p0 = recorta(a, c, ra), p1 = recorta(b, c, rb)
  const u = 1 - t
  const medio = { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y }
  const r = (n: number) => Math.round(n * 10) / 10
  return { d: `M ${r(p0.x)} ${r(p0.y)} Q ${r(c.x)} ${r(c.y)} ${r(p1.x)} ${r(p1.y)}`, medio }
}
