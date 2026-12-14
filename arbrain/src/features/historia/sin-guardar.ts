/**
 * «Sin guardar» y la nube (Taller › Historia, 24 nov 2026). Daniel: «siento que algo tipo diffs debería estar en el taller».
 * Origen: el 22–23 nov tu cerebro principal estuvo 2 días separado de la nube con 722 archivos sin guardar y nadie lo vio.
 * Referente: el panel de cambios de T3 Code y de la app de Claude (docs/builds/t3code-ux-2026-11-24/REPORTE.md).
 *
 * Lógica pura (sin disco ni procesos): lo que `git status` y `git rev-list` dicen entra como texto o cifras y sale como
 * archivos agrupados por parte del cerebro y un estado de la nube. Solo lectura: aquí no hay nada que guarde, suba ni
 * descarte; eso lo hacen Levy y las rutinas.
 */
import { AREAS, areaDe, tipoArchivo, type Area, type Bloque } from './modelo'

// ── Lo que está sin guardar ──

export type EstadoSinGuardar = 'nuevo' | 'cambiado' | 'borrado' | 'movido'
export interface EntradaSinGuardar { ruta: string; estado: EstadoSinGuardar; /** De dónde venía, si se movió. */ antes?: string }

/** Lo que no es trabajo: los enlaces que cada copia de trabajo crea al nacer (dependencias, llaves locales, compilados). */
export const RUIDO = /(^|\/)(node_modules|\.next|\.turbo|\.env[^/]*|\.DS_Store)\/?$/

/**
 * `git status --porcelain=v1 -z` → archivos. Un movido trae su ruta de origen en el registro siguiente («R  nueva\0vieja\0»).
 * Lo ignorado (`!!`) y el ruido no cuentan. Una ruta repetida cuenta una vez.
 */
export function parsearEstado(porcelana: string): EntradaSinGuardar[] {
  const partes = porcelana.split('\0')
  const out: EntradaSinGuardar[] = []
  const vistas = new Set<string>()
  for (let i = 0; i < partes.length; i++) {
    const reg = partes[i]
    if (!/^[ MADRCUT?!]{2} ./.test(reg)) continue
    const xy = reg.slice(0, 2), ruta = reg.slice(3)
    const movido = xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C'
    const antes = movido ? partes[++i] : undefined
    if (xy === '!!' || vistas.has(ruta)) continue
    if (xy === '??' && RUIDO.test(ruta)) continue
    vistas.add(ruta)
    const estado: EstadoSinGuardar = xy === '??' || xy.includes('A') ? 'nuevo' : xy.includes('D') ? 'borrado' : movido ? 'movido' : 'cambiado'
    out.push({ ruta, estado, ...(antes ? { antes } : {}) })
  }
  return out
}

export interface ArchivoSinGuardar extends EntradaSinGuardar { tipo: 'texto' | 'codigo'; /** Parece llave o secreto: se cuenta, pero no se abre desde aquí (lo marca el servidor). */ protegido?: boolean }
export interface GrupoSinGuardar { area: Area; archivos: ArchivoSinGuardar[] }

/**
 * Por parte del cerebro (memoria, habilidades, producto, contenido, sistema), en ese orden y solo las que tienen algo.
 * Dentro, primero lo que se lee como texto (memorias, habilidades, documentos) y luego por ruta, para que lo que el dueño
 * entiende quede arriba.
 */
export function agruparSinGuardar(entradas: EntradaSinGuardar[]): GrupoSinGuardar[] {
  const m = new Map<Area, ArchivoSinGuardar[]>()
  for (const e of entradas) {
    const area = areaDe(e.ruta)
    const lista = m.get(area) ?? []
    lista.push({ ...e, tipo: tipoArchivo(e.ruta, false) === 'texto' ? 'texto' : 'codigo' })
    m.set(area, lista)
  }
  return AREAS.flatMap(area => {
    const archivos = m.get(area)
    if (!archivos) return []
    archivos.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'texto' ? -1 : 1) || a.ruta.localeCompare(b.ruta))
    return [{ area, archivos }]
  })
}

// ── La nube ──

/**
 * Tu cerebro principal contra su copia en la nube (GitHub), leído de las referencias locales (sin red):
 *  · `al-dia`     ninguno tiene algo que el otro no.
 *  · `sin-subir`  tiene cambios guardados que la nube aún no tiene.
 *  · `por-bajar`  la nube tiene cambios que aquí aún no llegan.
 *  · `separados`  las dos cosas a la vez: se separaron y alguien tiene que juntarlas.
 *  · `sin-nube`   no hay copia en la nube que comparar.
 */
export type EstadoNube = 'al-dia' | 'sin-subir' | 'por-bajar' | 'separados' | 'sin-nube'

export function estadoNube(o: { adelante: number; atras: number; hayNube: boolean }): EstadoNube {
  if (!o.hayNube) return 'sin-nube'
  const a = Math.max(0, o.adelante | 0), b = Math.max(0, o.atras | 0)
  if (a && b) return 'separados'
  if (a) return 'sin-subir'
  if (b) return 'por-bajar'
  return 'al-dia'
}

/** `git rev-list --left-right --count main...origin/main` → { adelante, atras }. Texto raro: null. */
export function parsearCuenta(texto: string | null | undefined): { adelante: number; atras: number } | null {
  const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(texto ?? '')
  return m ? { adelante: Number(m[1]), atras: Number(m[2]) } : null
}

export interface Nube {
  estado: EstadoNube
  /** Cambios guardados aquí que la nube no tiene. */
  adelante: number
  /** Cambios de la nube que aquí no han llegado. */
  atras: number
  /** Desde cuándo hay algo sin subir: la fecha del cambio más viejo que falta subir. */
  desde?: string
  /** Cuándo se consultó la nube por última vez (lo que se compara es esa foto, no la nube en vivo). */
  leida?: string
  /** El nombre de la copia en la nube con la que se compara («origin/main»). Técnico: solo en el título. */
  referencia?: string
}

export const DIA_MS = 864e5
/** Más de esto sin guardar o sin juntar con la nube ya no es «trabajo en curso»: es algo que nadie está mirando. */
export const VIEJO_MS = DIA_MS
export const MUCHOS = 200

/**
 * ¿Pide atención? Separados de la nube, algo sin subir de hace más de un día, archivos sin guardar de hace más de un día o
 * demasiados archivos abiertos. Es lo que pasó el 22–23 nov (2 días separados, 722 archivos) y nadie lo vio.
 */
export function pideAtencion(o: { nube: Pick<Nube, 'estado' | 'desde'> | null; total: number; masViejo?: string | null }, ahora: number): boolean {
  const viejo = (iso?: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) && ahora - t > VIEJO_MS }
  if (o.nube?.estado === 'separados') return true
  if (o.nube && o.nube.estado !== 'al-dia' && viejo(o.nube.desde)) return true
  if (o.total >= MUCHOS) return true
  return o.total > 0 && viejo(o.masViejo)
}

// ── Lo que viaja a la pantalla ──

export interface SinGuardar {
  /** Total de archivos sin guardar (aunque la lista venga recortada). */
  total: number
  grupos: GrupoSinGuardar[]
  /** La lista se recortó a los primeros `TOPE_LISTA`. */
  recortado?: boolean
  /** La fecha del archivo sin guardar más viejo (por su última modificación). */
  masViejo?: string
  nube: Nube | null
  atencion: boolean
  leidoEn: string
  avisos: string[]
}

export const TOPE_LISTA = 400

/** El cambio de UN archivo sin guardar, contra lo último guardado. */
export interface DiffSinGuardar {
  ruta: string
  area: Area
  tipo: 'texto' | 'codigo' | 'binario'
  estado: EstadoSinGuardar
  mas: number
  menos: number
  bloques: Bloque[]
  resumen: string
  recortado?: boolean
}

/** Un archivo nuevo, todavía sin historia: todo su texto es «añadido». */
export function bloquesDeNuevo(texto: string, tope = 600): { bloques: Bloque[]; mas: number; recortado: boolean } {
  const lineas = texto.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')
  const mas = texto ? lineas.length : 0
  if (!texto) return { bloques: [], mas: 0, recortado: false }
  return { bloques: [{ desde: 1, lineas: lineas.slice(0, tope).map(t => ({ tipo: 'mas' as const, texto: t })) }], mas, recortado: lineas.length > tope }
}

/** ¿Parece binario? Un byte nulo en el principio basta (lo mismo que mira git). */
export const pareceBinario = (b: Uint8Array) => b.subarray(0, 8000).includes(0)
