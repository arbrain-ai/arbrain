/**
 * Control del mapa del mundo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo, CONTRATO §2).
 *
 * Puro respecto a React: un registro del globo montado (la sección /mundo o la pestaña `mundo` del panel) y las funciones
 * con las que la app y Levy lo mueven. El globo (Globo.tsx) se registra con `registrarMapa`; Levy (herramienta `mapa` de la
 * Cabina, por el bus del panel) solo importa `hayMapa`, `esperarMapa`, `aplicarOrden`, `estadoMapa` y `describirEstado`.
 * La lógica que decide (resolver un lugar, recortar el año, armar el estado legible) es pura y vive aquí, probada contra un
 * mapa simulado en tests/mundo/globo-control.test.ts.
 */

import { describirPartida, leerIndicePartidas, type EstadoPartida, type IndicePartidas } from './partida'
import { textoAnio, textoTramo } from './tiempo'
export type { EstadoPartida } from './partida'

export type CapaMundo = 'relieve' | 'rios' | 'lagos' | 'fronteras' | 'ciudades' | 'fisico' | 'etiquetas'
export const CAPAS: readonly CapaMundo[] = ['relieve', 'rios', 'lagos', 'fronteras', 'ciudades', 'fisico', 'etiquetas']
export const NOMBRE_CAPA: Record<CapaMundo, string> = {
  relieve: 'Relieve', rios: 'Ríos', lagos: 'Lagos', fronteras: 'Fronteras', ciudades: 'Ciudades', fisico: 'Mares y cordilleras', etiquetas: 'Nombres',
}

/**
 * La piel del planeta (2 dic 2026, noche, docs/builds/2026-12-02-modelo-del-mundo/pieles): la misma Tierra vestida de tres
 * formas, como el botón de capas de Google Maps. Cambiar de piel no mueve la cámara ni toca el año, la luz o las capas.
 *  · noche: Luminorphism, el relieve en la noche violeta con el oro en lo que importa (la de siempre).
 *  · satelite: la Tierra como foto real de día (NASA Blue Marble, dominio público) con fronteras y nombres encima.
 *  · papel: atlas grabado claro, crema, relieve a trazos (hachuras), costas con líneas de agua y letra con serifa.
 */
export type Piel = 'noche' | 'satelite' | 'papel'
export const PIELES: readonly Piel[] = ['noche', 'satelite', 'papel']
export const NOMBRE_PIEL: Record<Piel, string> = { noche: 'Noche', satelite: 'Satélite', papel: 'Papel' }
const CLAVE_PIEL = 'arbrain-mundo-piel'
const esPiel = (v: unknown): v is Piel => typeof v === 'string' && (PIELES as readonly string[]).includes(v)
/** La piel que Daniel eligió la última vez (se recuerda en este equipo); noche si nunca eligió. */
export function pielRecordada(): Piel {
  try { const v = globalThis.localStorage?.getItem(CLAVE_PIEL); return esPiel(v) ? v : 'noche' } catch { return 'noche' }
}
export function recordarPiel(p: Piel) { try { globalThis.localStorage?.setItem(CLAVE_PIEL, p) } catch { /* sin almacenamiento */ } }

export type OrdenMapa =
  | { que: 'volar'; lugar?: string; lon?: number; lat?: number; zoom?: number; duracionMs?: number }
  | { que: 'anio'; anio: number }                       // fuera de historia.rango → el más cercano, y lo dice
  | { que: 'iluminar'; lugares: string[]; nota?: string; limpiar?: boolean } // países por nombre es/en o ISO3; limpiar:true apaga todo
  | { que: 'capas'; prender?: CapaMundo[]; apagar?: CapaMundo[] }
  | { que: 'modo'; modo: '2d' | '3d' }
  | { que: 'piel'; piel: Piel }                          // noche | satelite | papel; conserva cámara, año, luz y capas
  | { que: 'leer' }

export interface EstadoMapa {
  donde: 'seccion' | 'panel'; modo: '2d' | '3d'; anio: number | null /* null = hoy; astronómico: 0 = 1 a. C. */
  /** Historia larga: el tramo del dato que contiene el año (el mapa vale igual de desde a hasta) y su fuente. */
  tramo?: { desde: number; hasta: number; fuente: string } | null
  /** La piel a la vista (sin el campo: un globo anterior a las pieles, siempre de noche). */
  piel?: Piel
  centro: { lon: number; lat: number }; zoom: number; inclinacion: number; rumbo: number
  capas: Record<CapaMundo, boolean>; iluminados: string[]
  visibles: { paises: string[]; ciudades: string[] }    // nombres en español de lo que está en pantalla ahora
  /** Etapa 2: la partida que se está reproduciendo en este globo (si hay una). */
  partida?: EstadoPartida
}
export interface ResultadoOrden { ok: boolean; detalle: string /* español, una línea, honesto */; estado: EstadoMapa | null }

// ── Lugares: lo que el globo sabe nombrar ─────────────────────────────────────────────────────────────────────────────

export type TipoLugar = 'pais' | 'ciudad' | 'fisico'
/** Un lugar que se puede nombrar: país (de hoy o del año a la vista), ciudad o rasgo físico (mar, cordillera, desierto). */
export interface Lugar {
  tipo: TipoLugar
  /** Clave estable en su capa: ISO3 del país (o su nombre si no tiene), nombre de la ciudad o del rasgo. */
  clave: string
  /** Nombre en español (el que se dice y se pinta). */
  nombre: string
  /** Todas las formas de llamarlo: español, inglés, ISO3 y alias. */
  nombres: string[]
  lon: number; lat: number
  /** Zoom sugerido para verlo entero. */
  zoom: number
  /** Ciudades: 1 = capital o mayor. Físicos: escala de Natural Earth si viene. Menor = más importante. */
  rango?: number
  poblacion?: number
}

/** Minúsculas, sin acentos, sin signos y con espacios simples: «Corea del Sur», «corea del sur» y «COREA DEL SÚR» son lo mismo. */
export function normalizarNombre(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[’'`´.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Formas cortas de decir un país en español (las de los libros y las noticias); el valor es el ISO3. */
export const ALIAS_PAISES: Record<string, string> = {
  'eeuu': 'USA', 'ee uu': 'USA', 'eua': 'USA', 'usa': 'USA', 'estados unidos de america': 'USA', 'gringolandia': 'USA',
  'uk': 'GBR', 'gran bretana': 'GBR', 'reino unido': 'GBR',
  'rusia': 'RUS', 'urss': 'RUS', 'union sovietica': 'RUS',
  'corea del norte': 'PRK', 'norcorea': 'PRK', 'corea del sur': 'KOR', 'surcorea': 'KOR',
  'taiwan': 'TWN', 'formosa': 'TWN', 'republica de china': 'TWN',
  'china': 'CHN', 'republica popular china': 'CHN', 'china continental': 'CHN',
  'holanda': 'NLD', 'paises bajos': 'NLD', 'birmania': 'MMR', 'persia': 'IRN', 'siam': 'THA', 'ceilan': 'LKA',
  'congo': 'COD', 'rdc': 'COD', 'emiratos': 'ARE', 'emiratos arabes': 'ARE', 'chequia': 'CZE', 'republica checa': 'CZE',
  'costa de marfil': 'CIV', 'vaticano': 'VAT', 'bosnia': 'BIH', 'macedonia': 'MKD', 'eswatini': 'SWZ', 'suazilandia': 'SWZ',
}

const PRIORIDAD: Record<TipoLugar, number> = { pais: 0, ciudad: 1, fisico: 2 }
const ordenLugares = (a: Lugar, b: Lugar) => PRIORIDAD[a.tipo] - PRIORIDAD[b.tipo] || (a.rango ?? 9) - (b.rango ?? 9) || (b.poblacion ?? 0) - (a.poblacion ?? 0)

/**
 * El lugar que alguien quiso decir. Primero el nombre exacto (sin acentos ni mayúsculas) en cualquier idioma o ISO3, luego
 * los alias de país, y al final el que empieza igual o lo contiene por palabras completas. Entre empates manda el país,
 * luego la ciudad más importante y al final el rasgo físico. null si nada se parece.
 */
export function resolverLugar(consulta: string, lugares: readonly Lugar[]): Lugar | null {
  const q = normalizarNombre(consulta)
  if (!q) return null
  const exactos = lugares.filter(l => l.nombres.some(n => normalizarNombre(n) === q))
  if (exactos.length) return [...exactos].sort(ordenLugares)[0]
  const alias = ALIAS_PAISES[q]
  if (alias) { const p = lugares.find(l => l.tipo === 'pais' && l.clave.toUpperCase() === alias); if (p) return p }
  if (q.length < 3) return null
  const porPalabra = new RegExp(`(^| )${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`)
  const parciales = lugares.filter(l => l.nombres.some(n => { const m = normalizarNombre(n); return m.startsWith(q) || porPalabra.test(m) }))
  return parciales.length ? [...parciales].sort(ordenLugares)[0] : null
}

/** Los países que nombra una lista (es/en/ISO3/alias), sin repetir, y lo que no se encontró, en el orden en que se pidió. */
export function resolverPaises(nombres: readonly string[], lugares: readonly Lugar[]): { encontrados: Lugar[]; faltan: string[] } {
  const paises = lugares.filter(l => l.tipo === 'pais')
  const encontrados: Lugar[] = [], faltan: string[] = []
  for (const n of nombres) {
    const l = resolverLugar(n, paises)
    if (!l) faltan.push(n)
    else if (!encontrados.some(e => e.clave === l.clave)) encontrados.push(l)
  }
  return { encontrados, faltan }
}

// ── El año ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * El año que de verdad se puede pintar con los datos (historia.rango del manifiesto) y la línea honesta que lo explica.
 * Dentro del rango, ese año. Después del rango (o este año en adelante), hoy: las fronteras de hoy son las más recientes.
 * Antes del rango, el primer año con datos. Sin datos históricos, hoy.
 */
export function recortarAnio(anio: number, rango: readonly [number, number] | null, esteAnio = new Date().getFullYear()): { anio: number | null; nota: string | null } {
  if (!Number.isFinite(anio)) return { anio: null, nota: 'Ese año no es un número; muestro hoy.' }
  const a = Math.round(anio)
  if (a >= esteAnio) return { anio: null, nota: a > esteAnio ? `${a} todavía no pasa; muestro las fronteras de hoy.` : null }
  if (!rango) return { anio: null, nota: 'Todavía no hay fronteras históricas en este equipo; muestro las de hoy.' }
  const [desde, hasta] = rango
  if (a > hasta) return { anio: null, nota: `Las fronteras históricas llegan a ${textoAnio(hasta)}; para ${textoAnio(a)} muestro las de hoy.` }
  if (a < desde) return { anio: desde, nota: `Las fronteras históricas empiezan en ${textoAnio(desde)}; muestro ${textoAnio(desde)} en lugar de ${textoAnio(a)}.` }
  return { anio: a, nota: null }
}

// ── El estado, en una línea ──────────────────────────────────────────────────────────────────────────────────────────

const grados = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? pos : neg}`
const lista = (xs: readonly string[], max: number) => xs.length <= max ? xs.join(', ') : `${xs.slice(0, max).join(', ')} y ${xs.length - max} más`

/** Lo que Daniel está viendo, en español y en una línea (para Levy y para el acuse del panel). */
export function describirEstado(e: EstadoMapa): string {
  const partes = [
    `${e.modo === '3d' ? 'Globo 3D' : 'Mapa 2D'} en ${e.donde === 'panel' ? 'el panel' : 'la sección Mundo'}${e.piel && e.piel !== 'noche' ? `, piel ${NOMBRE_PIEL[e.piel].toLowerCase()}` : ''}`,
    e.anio == null ? 'fronteras de hoy' : `fronteras de ${textoAnio(e.anio)}${e.tramo && e.tramo.desde !== e.tramo.hasta ? ` (mapa válido ${textoTramo(e.tramo.desde, e.tramo.hasta)}, ${e.tramo.fuente})` : e.tramo ? ` (${e.tramo.fuente})` : ''}`,
    `centro ${grados(e.centro.lat, 'N', 'S')}, ${grados(e.centro.lon, 'E', 'O')}, zoom ${e.zoom.toFixed(1)}${e.inclinacion >= 5 ? `, inclinado ${Math.round(e.inclinacion)}°` : ''}`,
  ]
  if (e.iluminados.length) partes.push(`iluminados: ${lista(e.iluminados, 6)}`)
  if (e.visibles.paises.length) partes.push(`en pantalla: ${lista(e.visibles.paises, 8)}`)
  if (e.visibles.ciudades.length) partes.push(`ciudades: ${lista(e.visibles.ciudades, 6)}`)
  const apagadas = CAPAS.filter(c => !e.capas[c])
  if (apagadas.length) partes.push(`capas apagadas: ${apagadas.map(c => NOMBRE_CAPA[c].toLowerCase()).join(', ')}`)
  if (e.partida) partes.unshift(describirPartida(e.partida))
  return partes.join(' · ')
}

// ── El globo montado ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Lo que un globo montado sabe hacer. Lo implementa Globo.tsx; las pruebas, un mapa simulado. Cada acción espera a que termine. */
export interface MapaMontado {
  donde: 'seccion' | 'panel'
  /**
   * El rango de años con fronteras históricas: de la historia larga (1000 a. C.) o de CShapes (1886) al último año de
   * CShapes; null si aún no hay fronteras históricas. Años astronómicos (0 = 1 a. C.).
   */
  rango(): readonly [number, number] | null
  /** Los lugares que se pueden nombrar ahora (los países son los del año a la vista). */
  lugares(): readonly Lugar[]
  volar(destino: { lon: number; lat: number; zoom?: number; duracionMs?: number }): Promise<void>
  ponerAnio(anio: number | null): Promise<void>
  /** Claves de país (Lugar.clave) a iluminar; [] apaga todo. `nota` se pinta junto a la luz. */
  iluminar(claves: string[], nota?: string): void
  capas(cambios: Partial<Record<CapaMundo, boolean>>): void
  modo(m: '2d' | '3d'): Promise<void>
  /** Cambia la piel sin tocar cámara, año, luz ni capas (resuelve cuando la nueva ya se pintó). Sin él: globo anterior a las pieles. */
  piel?(p: Piel): Promise<void>
  estado(): EstadoMapa
  /** Etapa 2: el reproductor de partidas de este globo (ModoPartida.tsx › usePartida). Un globo sin él no sabe jugar. */
  juego?: JuegoMontado
}

/** Lo que el reproductor de un globo montado sabe hacer (turno y paso cuentan desde 1). */
export interface JuegoMontado {
  /** Carga la partida (por id ya resuelto) y se pone en el turno y paso pedidos; entra al modo partida si hacía falta. */
  cargar(id: string, donde?: { turno?: number; paso?: number }): Promise<{ ok: boolean; detalle: string }>
  /** Salta dentro de la partida cargada. */
  ir(turno: number, paso?: number): Promise<void>
  reproducir(): void
  pausar(): void
  /** Sale del modo partida: el globo vuelve a como estaba (año, luz, cámara). */
  salir(): Promise<void>
  estado(): EstadoPartida | null
  /** El paso a la vista en una línea (para Levy). */
  describir(): string | null
}

/**
 * La cámara de un vuelo, sin llaves vacías (ronda 3, bug que destapó la llamada real de Levy). MapLibre hace
 * `options.duration = +options.duration` si la LLAVE existe, aunque valga undefined: `{ duration: undefined }` da NaN, la
 * cámara termina en «LngLat(NaN, NaN)» y no se mueve. Aquí la duración solo viaja si es un número finito y positivo; sin
 * ella, MapLibre calcula la suya por la distancia (con el tope de `maxDuration`). 0 = saltar sin animación.
 */
export interface Vuelo { saltar: boolean; opciones: { center: [number, number]; zoom: number; duration?: number } }
export function vueloDe(d: { lon: number; lat: number; zoom?: number; duracionMs?: number }, zoomActual: number): Vuelo {
  const zoom = typeof d.zoom === 'number' && Number.isFinite(d.zoom) ? d.zoom : zoomActual
  const opciones: Vuelo['opciones'] = { center: [d.lon, d.lat], zoom }
  const ms = d.duracionMs
  if (ms === 0) return { saltar: true, opciones }
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) opciones.duration = ms
  return { saltar: false, opciones }
}

/** Lo de MapLibre que hace falta para volar y saber cuándo terminó el vuelo (Globo.tsx le pasa el mapa; las pruebas, uno simulado). */
export interface CamaraVuelo {
  jumpTo(o: Vuelo['opciones']): unknown
  flyTo(o: Vuelo['opciones'] & Record<string, unknown>): unknown
  isMoving(): boolean
  once(evento: 'moveend', f: () => void): unknown
}
/**
 * Vuela y resuelve cuando la cámara llegó (falla 2 de docs/builds/2026-12-02-modelo-del-mundo/fallas-1: `volar Corea` acusaba
 * «Llegué a Corea del Sur» con la cámara todavía en «24.8° N, 14.8° E, zoom 1.2»). Primero se arranca y DESPUÉS se escucha:
 * `flyTo` detiene en el acto la animación en curso (la entrada del planeta al abrir el mapa, otro vuelo, un giro) y MapLibre
 * dispara ahí mismo el `moveend` de la detenida; escuchado antes de arrancar, ese `moveend` daba el vuelo por terminado en su
 * cuadro cero y el «Ahora» medía el estado previo. Si tras arrancar la cámara ya no se mueve (saltar, o el destino era el mismo
 * punto), terminó.
 */
export function volarYEsperar(m: CamaraVuelo, v: Vuelo, extra: Record<string, unknown> = {}): Promise<void> {
  if (v.saltar) m.jumpTo(v.opciones)
  else m.flyTo({ ...v.opciones, ...extra })
  if (!m.isMoving()) return Promise.resolve()
  return new Promise(resolve => { m.once('moveend', () => resolve()) })
}

const montados: MapaMontado[] = []
/** Avisos de «este globo se desmontó» para las órdenes que esperan algo de él (falla 3). */
const alRetirar = new Map<MapaMontado, Set<() => void>>()
const esperando = new Set<() => void>()

/** El globo se registra al montar y se borra con la función que regresa. El último montado (o el último tocado) es el activo. */
export function registrarMapa(m: MapaMontado): () => void {
  montados.push(m)
  for (const avisar of [...esperando]) avisar()
  return () => {
    const i = montados.indexOf(m); if (i >= 0) montados.splice(i, 1)
    const avisos = alRetirar.get(m); alRetirar.delete(m)
    for (const avisar of avisos ?? []) avisar()
  }
}
const sigueMontado = (m: MapaMontado) => montados.includes(m)
/** Resuelve cuando `m` se desmonta (y nunca si sigue). `soltar` quita el aviso. */
function cuandoSeRetire(m: MapaMontado): { promesa: Promise<void>; soltar: () => void } {
  let avisar = () => {}
  const promesa = new Promise<void>(r => { avisar = r })
  if (!sigueMontado(m)) { avisar(); return { promesa, soltar: () => {} } }
  const avisos = alRetirar.get(m) ?? new Set<() => void>()
  alRetirar.set(m, avisos); avisos.add(avisar)
  return { promesa, soltar: () => { avisos.delete(avisar) } }
}
/** Daniel tocó este globo: pasa a ser el que Levy mueve. */
export function marcarActivo(m: MapaMontado) {
  const i = montados.indexOf(m)
  if (i >= 0 && i !== montados.length - 1) { montados.splice(i, 1); montados.push(m) }
}
const activo = () => montados[montados.length - 1] ?? null

export function hayMapa(): boolean { return montados.length > 0 }
export function estadoMapa(): EstadoMapa | null { return activo()?.estado() ?? null }

/** Tras abrir la vista, espera a que el globo monte (true) o a que pase `ms` (false). */
export function esperarMapa(ms: number): Promise<boolean> {
  if (hayMapa()) return Promise.resolve(true)
  return new Promise(resolve => {
    const listo = () => { clearTimeout(t); esperando.delete(listo); resolve(true) }
    const t = setTimeout(() => { esperando.delete(listo); resolve(hayMapa()) }, Math.max(0, ms))
    esperando.add(listo)
  })
}

/** La cámara del último globo, para que «Expandir» abra la sección donde estaba la pestaña (y al revés). */
export interface Camara { lon: number; lat: number; zoom: number; modo: '2d' | '3d'; anio: number | null; inclinacion?: number; rumbo?: number }
let ultimaCamara: Camara | null = null
export function recordarCamara(c: Camara) { ultimaCamara = c }
export function camaraRecordada(): Camara | null { return ultimaCamara }

const TOPE_MS = 8000
/**
 * Espera la acción hasta el tope de 8 s, o hasta que el globo se desmonte (falla 3: en el teléfono la pestaña Mundo solo vive
 * a la vista; volver al chat a media carga la cerraba, la orden esperaba sus 8 s y luego leía un mapa muerto).
 */
const conTope = <T,>(p: Promise<T>, m: MapaMontado, ms = TOPE_MS) => new Promise<'ok' | 'tope' | 'cerrado'>((resolve, reject) => {
  const retiro = cuandoSeRetire(m)
  const t = setTimeout(() => { retiro.soltar(); resolve('tope') }, ms)
  retiro.promesa.then(() => { clearTimeout(t); resolve('cerrado') })
  p.then(() => { clearTimeout(t); retiro.soltar(); resolve('ok') }, e => { clearTimeout(t); retiro.soltar(); reject(e) })
})
/**
 * El resultado con el estado del globo. De un globo que ya se desmontó no se lee nada: su cámara ya no existe y su lectura
 * salía en «centro 0.0° N, 0.0° E, zoom 0.0», que Levy recibía como real (falla 3). Se dice que se cerró y el estado va vacío.
 */
const fin = (ok: boolean, detalle: string, m: MapaMontado | null): ResultadoOrden => {
  if (m && !sigueMontado(m)) return { ok: false, detalle: `${detalle.replace(/\s+$/, '')} ${CERRADO}`.trim(), estado: null }
  return { ok, detalle, estado: m ? m.estado() : null }
}
const CERRADO = 'El mapa se cerró antes de terminar (en el teléfono pasa al volver al chat): no sé qué hay en pantalla; ábrelo de nuevo para verlo.'
const valido = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** Aplica una orden al globo activo y espera a que termine el vuelo o la transición (tope 8 s). Nunca lanza. */
export async function aplicarOrden(o: OrdenMapa): Promise<ResultadoOrden> {
  const m = activo()
  if (!m) return fin(false, 'No hay mapa abierto: abre la vista Mundo en el panel o la sección /mundo.', null)
  try {
    switch (o.que) {
      case 'leer': return fin(true, describirEstado(m.estado()), m)
      case 'volar': {
        let destino: { lon: number; lat: number; zoom?: number } | null = null, nombre = ''
        if (valido(o.lon, -180, 180) && valido(o.lat, -90, 90)) { destino = { lon: o.lon, lat: Math.max(-85, Math.min(85, o.lat)) }; nombre = o.lugar?.trim() || `${grados(o.lat, 'N', 'S')}, ${grados(o.lon, 'E', 'O')}` }
        else if (o.lugar?.trim()) {
          const l = resolverLugar(o.lugar, m.lugares())
          if (!l) return fin(false, `No encontré "${o.lugar.trim()}" en el mapa; pásame lon/lat.`, m)
          destino = { lon: l.lon, lat: l.lat, zoom: l.zoom }; nombre = l.nombre
        } else return fin(false, 'Para volar necesito un lugar o lon/lat.', m)
        const zoom = valido(o.zoom, 0, 12) ? o.zoom : destino.zoom
        const r = await conTope(m.volar({ ...destino, zoom, duracionMs: valido(o.duracionMs, 0, 7500) ? o.duracionMs : undefined }), m)
        return fin(true, r === 'cerrado' ? `Iba volando a ${nombre}.` : r === 'tope' ? `Volando a ${nombre}; el vuelo sigue tras 8 s.` : `Llegué a ${nombre}.`, m)
      }
      case 'anio': {
        const { anio, nota } = recortarAnio(o.anio, m.rango())
        const r = await conTope(m.ponerAnio(anio), m)
        // El tramo del dato (historia larga): el mapa de 117 vale de 117 a 126, y se dice.
        const t = r === 'cerrado' ? null : m.estado().tramo
        const base = anio == null ? 'Fronteras de hoy.' : `Fronteras de ${textoAnio(anio)}${t && t.desde !== t.hasta ? ` (mapa válido ${textoTramo(t.desde, t.hasta)}, ${t.fuente})` : ''}.`
        // Cerrado a media carga, el año queda pedido: el globo lo recuerda (recordarCamara) y abre de nuevo en ese año.
        if (r === 'cerrado') return fin(false, [nota, `Pedí ${anio == null ? 'las fronteras de hoy' : `las fronteras de ${textoAnio(anio)}`} y quedan para cuando lo abra.`].filter(Boolean).join(' '), m)
        return fin(true, [nota, r === 'tope' ? `${base.slice(0, -1)} (siguen cargando tras 8 s).` : base].filter(Boolean).join(' '), m)
      }
      case 'iluminar': {
        if (o.limpiar || !o.lugares?.length) { m.iluminar([]); return fin(true, 'Apagué la luz: ningún país iluminado.', m) }
        const { encontrados, faltan } = resolverPaises(o.lugares, m.lugares())
        if (!encontrados.length) return fin(false, `No encontré ${faltan.map(f => `"${f}"`).join(', ')} entre los países a la vista${m.estado().anio != null ? ` en ${m.estado().anio}` : ''}.`, m)
        m.iluminar(encontrados.map(l => l.clave), o.nota?.trim() || undefined)
        return fin(true, `Iluminé ${lista(encontrados.map(l => l.nombre), 8)}.${faltan.length ? ` No encontré ${faltan.map(f => `"${f}"`).join(', ')}.` : ''}`, m)
      }
      case 'capas': {
        const cambios: Partial<Record<CapaMundo, boolean>> = {}
        const raras = [...(o.prender ?? []), ...(o.apagar ?? [])].filter(c => !CAPAS.includes(c))
        for (const c of o.prender ?? []) if (CAPAS.includes(c)) cambios[c] = true
        for (const c of o.apagar ?? []) if (CAPAS.includes(c)) cambios[c] = false
        if (!Object.keys(cambios).length) return fin(false, `No reconozco esas capas. Son: ${CAPAS.join(', ')}.`, m)
        m.capas(cambios)
        const dicho = Object.entries(cambios).map(([c, v]) => `${v ? 'prendí' : 'apagué'} ${NOMBRE_CAPA[c as CapaMundo].toLowerCase()}`).join(', ')
        return fin(true, `${dicho[0].toUpperCase()}${dicho.slice(1)}.${raras.length ? ` No existen: ${raras.join(', ')}.` : ''}`, m)
      }
      case 'piel': {
        if (!esPiel(o.piel)) return fin(false, `La piel es ${PIELES.join(', ')}.`, m)
        if (!m.piel) return fin(false, 'Este mapa no sabe cambiar de piel (versión vieja de la app; se actualiza sola en reposo).', m)
        const r = await conTope(m.piel(o.piel), m)
        const dicho = { noche: 'Piel de noche', satelite: 'Piel satélite: la Tierra como foto de día', papel: 'Piel de papel: atlas grabado' }[o.piel]
        return fin(true, r === 'tope' ? `${dicho}; sigue pintando tras 8 s.` : `${dicho}.`, m)
      }
      case 'modo': {
        if (o.modo !== '2d' && o.modo !== '3d') return fin(false, 'El modo es 2d o 3d.', m)
        const r = await conTope(m.modo(o.modo), m)
        return fin(true, r === 'tope' ? `Cambiando a ${o.modo.toUpperCase()}; la transición sigue tras 8 s.` : (o.modo === '3d' ? 'Globo 3D.' : 'Mapa 2D.'), m)
      }
    }
  } catch (e) {
    return fin(false, `El mapa no pudo: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240), m)
  }
  return fin(false, 'Orden desconocida.', m)
}

// ── El juego sobre el mapa (etapa 2, CONTRATO §3 de docs/builds/2026-12-02-modelo-del-mundo/etapa-2) ──────────────────

export type OrdenJuego =
  | { que: 'partida'; id: string; turno?: number; paso?: number; reproducir?: boolean } // carga (el bus abre el globo si hace falta); reproducir:true la echa a andar
  | { que: 'turno'; turno: number; paso?: number }                     // salta dentro de la partida cargada
  | { que: 'reproducir' } | { que: 'pausar' } | { que: 'salir_partida' }

/** La partida que se reproduce en el globo activo, o null. */
export function estadoPartida(): EstadoPartida | null { return activo()?.juego?.estado() ?? null }

// La fase 1 y los motores v2/v3 en un solo índice (partida-globo.ts › unirIndices).
let leerIndice: () => Promise<IndicePartidas | null> = async () => {
  try { return await leerIndicePartidas() } catch { return null }
}
/** Solo pruebas: de dónde sale el índice de partidas. */
export function _fijarLectorIndice(f: () => Promise<IndicePartidas | null>) { leerIndice = f }

/**
 * Las partidas que hay para reproducir (del índice unido; no hace falta un globo montado), de la fase 1 a la corrida más
 * reciente de los motores: la última de la lista es la más nueva. [] si no hay índice.
 */
export async function listarPartidas(): Promise<{ id: string; titulo: string; numero: number; origen: string; turnos: number }[]> {
  const i = await leerIndice()
  return (i?.partidas ?? []).map(p => ({ id: p.id, titulo: p.titulo, numero: p.numero, origen: p.origen, turnos: p.turnos }))
}

/**
 * La partida que alguien quiso decir: el id exacto, o «5», «partida 5», «partida-05», o una palabra del título. null si
 * no hay una sola que encaje.
 */
export function resolverIdPartida(consulta: string, lista: readonly { id: string; titulo: string; numero?: number }[]): string | null {
  const q = normalizarNombre(String(consulta ?? ''))
  if (!q) return null
  // «la última», «más reciente»: la última de la lista (el índice unido va de la más vieja a la más nueva).
  if (/^(la )?(ultima|mas reciente|reciente|nueva|mas nueva)( partida)?$/.test(q)) return lista.length ? lista[lista.length - 1].id : null
  const exacto = lista.find(p => normalizarNombre(p.id) === q)
  if (exacto) return exacto.id
  const num = /(?:^|\s)0*(\d{1,3})$/.exec(q)?.[1]
  if (num) {
    const porNumero = lista.filter(p => (p.numero != null ? String(p.numero) : /(\d+)$/.exec(p.id)?.[1]?.replace(/^0+/, '')) === num)
    if (porNumero.length === 1) return porNumero[0].id
  }
  const fin = lista.filter(p => normalizarNombre(p.id).endsWith(q))
  if (fin.length === 1) return fin[0].id
  const titulo = lista.filter(p => normalizarNombre(p.titulo).includes(q))
  return titulo.length === 1 ? titulo[0].id : null
}

const finJuego = (ok: boolean, detalle: string, m: MapaMontado | null) => ({ ok, detalle, estado: m?.juego?.estado() ?? null })
const entero = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

/** Aplica una orden del juego al globo activo. Nunca lanza. Turno y paso cuentan desde 1. */
export async function aplicarOrdenJuego(o: OrdenJuego): Promise<{ ok: boolean; detalle: string; estado: EstadoPartida | null }> {
  const m = activo()
  if (!m) return finJuego(false, 'No hay mapa abierto: abre la vista Mundo en el panel o la sección /mundo.', null)
  const j = m.juego
  if (!j) return finJuego(false, 'Este globo no sabe reproducir partidas (versión vieja de la app).', m)
  try {
    switch (o?.que) {
      case 'partida': {
        const indice = await leerIndice()
        const lista = (indice?.partidas ?? []).map(p => ({ id: p.id, titulo: p.titulo, numero: p.numero }))
        if (!lista.length) return finJuego(false, 'No hay partidas en este equipo (corre node arbrain/scripts/mundo/partidas.mjs).', m)
        const id = resolverIdPartida(o.id, lista)
        if (!id) return finJuego(false, `No encontré la partida "${o.id}". Hay: ${lista.map(p => `${p.id} (${p.titulo})`).join('; ')}.`, m)
        const r = await j.cargar(id, { turno: o.turno, paso: o.paso })
        if (r.ok && o.reproducir) { j.reproducir(); return finJuego(true, `${r.detalle.replace(/\s+$/, '')}${/[.!?»]$/.test(r.detalle.trim()) ? '' : '.'} Reproduciendo paso a paso.`, m) }
        return finJuego(r.ok, r.detalle, m)
      }
      case 'turno': {
        const e = j.estado()
        if (!e) return finJuego(false, 'No hay partida cargada: primero { que: "partida", id }.', m)
        if (!entero(o.turno, 1, e.turnos)) return finJuego(false, `El turno va de 1 a ${e.turnos}.`, m)
        if (o.paso != null && !entero(o.paso, 1, 999)) return finJuego(false, 'El paso es un entero desde 1.', m)
        await j.ir(o.turno, o.paso)
        return finJuego(true, j.describir() ?? `Turno ${o.turno}.`, m)
      }
      case 'reproducir': {
        if (!j.estado()) return finJuego(false, 'No hay partida cargada.', m)
        j.reproducir()
        return finJuego(true, 'Reproduciendo la partida paso a paso.', m)
      }
      case 'pausar': {
        if (!j.estado()) return finJuego(false, 'No hay partida cargada.', m)
        j.pausar()
        return finJuego(true, `En pausa. ${j.describir() ?? ''}`.trim(), m)
      }
      case 'salir_partida': {
        if (!j.estado()) return finJuego(true, 'No había partida: el globo ya está en su modo normal.', m)
        await j.salir()
        return finJuego(true, 'Salí de la partida: el globo volvió a como estaba.', m)
      }
    }
  } catch (e) {
    return finJuego(false, `El juego no pudo: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240), m)
  }
  return finJuego(false, 'Orden de juego desconocida.', m)
}

/** Solo para pruebas: deja el registro vacío. */
export function _reiniciarRegistro() { montados.length = 0; esperando.clear(); alRetirar.clear(); ultimaCamara = null }
