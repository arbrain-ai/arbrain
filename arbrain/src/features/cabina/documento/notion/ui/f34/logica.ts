/**
 * Lógica pura de la interfaz de las fases 3 y 4 del editor .md (7 dic 2026): teleprompter, plegado, retención por
 * párrafo, ensayo (trozos y «Traer al texto»), radiografía y el puente de los avisos del crítico a sus bloques.
 * Sin React ni CSS: lo prueba tests/cabina/documento-notion-f34-ui.test.ts.
 */
import { normalizarPalabra, textoEntre, type Alineado, type Segmento, type Tramo } from '../../guion/alinear'
import type { IdTiempo, Seccion } from '../../guion/critico'
import type { TipoPropiedad, ValorPropiedad } from '../../frontmatter-props'

// ── Teleprompter ──

export const PPM_MIN = 60
export const PPM_MAX = 320
export const PASO_PPM = 10
export const LETRA_MIN = 24
export const LETRA_MAX = 96

const acotar = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Sube o baja la velocidad en pasos de 10 ppm, dentro de 60 a 320. */
export function ajustarPpm(ppm: number, pasos: number): number {
  return acotar(Math.round((ppm + pasos * PASO_PPM) / PASO_PPM) * PASO_PPM, PPM_MIN, PPM_MAX)
}

/** Tamaño de letra en px, en pasos de 4. */
export function ajustarLetra(px: number, pasos: number): number {
  return acotar(Math.round(px + pasos * 4), LETRA_MIN, LETRA_MAX)
}

/**
 * Píxeles por segundo para leer a `ppm` palabras por minuto: la altura del texto se reparte entre sus palabras
 * (en promedio cada palabra «ocupa» altura/palabras px).
 */
export function pxPorSegundo(ppm: number, alturaTexto: number, palabras: number): number {
  if (palabras <= 0 || alturaTexto <= 0) return 0
  return (ppm / 60) * (alturaTexto / palabras)
}

/** Un paso del desplazamiento: nunca pasa del final. */
export function avanzar(scroll: number, dtSegundos: number, pps: number, maximo: number): number {
  return acotar(scroll + pps * Math.max(0, dtSegundos), 0, Math.max(0, maximo))
}

/** Segundos que faltan para llegar al final a esa velocidad. */
export function restante(scroll: number, maximo: number, pps: number): number {
  return pps > 0 ? Math.max(0, maximo - scroll) / pps : Infinity
}

export type AccionTeleprompter = 'pausa' | 'mas' | 'menos' | 'atras' | 'adelante' | 'letraMas' | 'letraMenos' | 'espejo' | 'salir'

/** Teclado: espacio pausa; + / − y ↑ / ↓ velocidad; ← / → párrafo; ] / [ letra; M espejo; Esc sale. */
export function teclaTeleprompter(tecla: string): AccionTeleprompter | null {
  switch (tecla) {
    case ' ': case 'Spacebar': case 'k': return 'pausa'
    case '+': case '=': case 'ArrowUp': return 'mas'
    case '-': case '_': case 'ArrowDown': return 'menos'
    case 'ArrowLeft': case 'PageUp': return 'atras'
    case 'ArrowRight': case 'PageDown': return 'adelante'
    case ']': return 'letraMas'
    case '[': return 'letraMenos'
    case 'm': case 'M': return 'espejo'
    case 'Escape': return 'salir'
    default: return null
  }
}

/** Gesto en el teléfono: toque = pausa; deslizar de lado = velocidad (un paso cada 40 px); vertical = desplazar a mano. */
export function gestoTeleprompter(dx: number, dy: number, ms: number): { accion: 'pausa' } | { accion: 'velocidad'; pasos: number } | { accion: 'desplazar' } {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && ms < 350) return { accion: 'pausa' }
  if (Math.abs(dx) > Math.abs(dy) * 1.5) return { accion: 'velocidad', pasos: Math.trunc(dx / 40) }
  return { accion: 'desplazar' }
}

export const contarPalabras = (s: string) => s.split(/\s+/).filter(w => normalizarPalabra(w)).length

// ── Secciones plegables ──

export interface BloqueNivel { /** Nivel de título (1 a 3), o null si no es título plegable. */ nivel: number | null }

/** Para cada título: los bloques que pliega (los que siguen hasta el siguiente título de su nivel o mayor). [desde, hasta). */
export function rangosPlegables(bloques: readonly BloqueNivel[]): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>()
  bloques.forEach((b, i) => {
    if (b.nivel == null) return
    let fin = bloques.length
    for (let j = i + 1; j < bloques.length; j++) { const n = bloques[j].nivel; if (n != null && n <= b.nivel) { fin = j; break } }
    if (fin > i + 1) out.set(i, [i + 1, fin])
  })
  return out
}

/** Índices de bloque ocultos con esos títulos plegados (un plegado dentro de otro no cambia nada). */
export function ocultos(bloques: readonly BloqueNivel[], plegados: ReadonlySet<number>): Set<number> {
  const rangos = rangosPlegables(bloques)
  const out = new Set<number>()
  for (const i of plegados) { const r = rangos.get(i); if (r) for (let k = r[0]; k < r[1]; k++) out.add(k) }
  return out
}

// ── Retención ──

export type ColorRetencion = 'buena' | 'media' | 'mala' | 'sin'
export interface PuntoRetencion { ratio: number; retencion: number }
export interface RetencionParrafo { inicio: number; fin: number; entra: number; sale: number; caida: number; color: ColorRetencion }

/** YouTube da la retención como fracción (0 a ~1.2); si llega en porcentaje, se pasa a fracción. */
export function normalizarCurva(puntos: readonly PuntoRetencion[]): PuntoRetencion[] {
  const ps = puntos.filter(p => Number.isFinite(p.ratio) && Number.isFinite(p.retencion)).sort((a, b) => a.ratio - b.ratio)
  const enPct = ps.some(p => p.retencion > 3)
  return ps.map(p => ({ ratio: p.ratio, retencion: enPct ? p.retencion / 100 : p.retencion }))
}

/** Retención en una fracción del video (interpolación lineal). */
export function retencionEn(puntos: readonly PuntoRetencion[], ratio: number): number | null {
  if (!puntos.length) return null
  if (ratio <= puntos[0].ratio) return puntos[0].retencion
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1], b = puntos[i]
    if (ratio <= b.ratio) return b.ratio === a.ratio ? b.retencion : a.retencion + ((ratio - a.ratio) / (b.ratio - a.ratio)) * (b.retencion - a.retencion)
  }
  return puntos[puntos.length - 1].retencion
}

/**
 * Color por caída: lo que se pierde por minuto mientras suena el párrafo (en puntos de retención). Menos de 4 pts/min,
 * buena; hasta 10, media; más, mala. Una caída por minuto compara párrafos largos y cortos con la misma vara.
 */
export function colorPorCaida(caidaPorMinuto: number | null): ColorRetencion {
  if (caidaPorMinuto == null || !Number.isFinite(caidaPorMinuto)) return 'sin'
  if (caidaPorMinuto < 4) return 'buena'
  if (caidaPorMinuto <= 10) return 'media'
  return 'mala'
}

/** Curva + duración + alineación de los párrafos → retención al entrar y al salir de cada párrafo, y su color. */
export function retencionPorParrafo(puntos: readonly PuntoRetencion[], duracion: number, alineados: readonly Alineado[]): (RetencionParrafo | null)[] {
  const curva = normalizarCurva(puntos)
  return alineados.map(a => {
    if (a.inicio == null || a.fin == null || duracion <= 0 || !curva.length) return null
    const entra = retencionEn(curva, a.inicio / duracion), sale = retencionEn(curva, a.fin / duracion)
    if (entra == null || sale == null) return null
    const caida = (entra - sale) * 100
    const minutos = Math.max((a.fin - a.inicio) / 60, 1 / 6)   // un párrafo de 3 s no dispara la vara
    return { inicio: a.inicio, fin: a.fin, entra, sale, caida, color: colorPorCaida(caida / minutos) }
  })
}

/** «1:05», «12:30», «1:02:03». */
export function mmss(seg: number): string {
  const s = Math.max(0, Math.round(seg))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

/** Id de YouTube suelto o dentro de una URL (watch?v=, youtu.be/, shorts/). */
export function idVideo(entrada: string): string | null {
  const t = entrada.trim()
  if (/^[\w-]{11}$/.test(t)) return t
  const m = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/.exec(t)
  return m ? m[1] : null
}

// ── Ensayo ──

export const TROZO_MAX = 20 * 1024 * 1024
export const AUDIO_MAX = 200 * 1024 * 1024

/** Trozos [desde, hasta) de ≤ 20 MB (el proxy corta cuerpos > 25 MB). */
export function trozos(tamano: number, max = TROZO_MAX): [number, number][] {
  if (tamano <= 0) return []
  const out: [number, number][] = []
  for (let a = 0; a < tamano; a += max) out.push([a, Math.min(tamano, a + max)])
  return out
}

/** URL de cada envío del ensayo: el primero abre la subida; los siguientes llevan `subida` y `offset`; el último `fin=1`. */
export function urlEnsayo(ruta: string, ext: string, i: number, total: number, subida: string | null, offset: number): string {
  const q = new URLSearchParams({ ruta })
  if (i === 0) q.set('ext', ext)
  else { q.set('subida', subida ?? ''); q.set('offset', String(offset)) }
  if (i === total - 1) q.set('fin', '1')
  return `/api/cabina/guion/ensayo?${q}`
}

/** Extensión del audio por nombre o tipo («m4a» si no se sabe). */
export function extAudio(nombre: string, tipo = ''): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec(nombre)
  if (m) return m[1].toLowerCase()
  if (/webm/.test(tipo)) return 'webm'
  if (/mpeg|mp3/.test(tipo)) return 'mp3'
  if (/wav/.test(tipo)) return 'wav'
  if (/ogg/.test(tipo)) return 'ogg'
  return 'm4a'
}

export interface Reemplazo { /** Desplazamientos en el texto del párrafo. */ desde: number; hasta: number; texto: string }

/** Palabras con su posición en el texto (las mismas que cuenta `palabras()` de alinear: sin las de pura puntuación). */
function palabrasConPos(texto: string): { desde: number; hasta: number }[] {
  const out: { desde: number; hasta: number }[] = []
  for (const m of texto.matchAll(/\S+/g)) if (normalizarPalabra(m[0])) out.push({ desde: m.index!, hasta: m.index! + m[0].length })
  return out
}

const nPalabras = (t: Tramo) => t.texto.split(' ').filter(Boolean).length

/**
 * Para cada tramo improvisado: qué parte del párrafo reemplaza «Traer al texto». Si junto a él hay un tramo omitido (lo
 * que se dijo en su lugar), reemplaza ese; si no, lo inserta en su sitio. Devuelve un Reemplazo por índice de tramo.
 */
export function reemplazosEnsayo(parrafo: string, tramos: readonly Tramo[]): Map<number, Reemplazo> {
  const pos = palabrasConPos(parrafo)
  const inicioDe = (k: number) => (k < pos.length ? pos[k].desde : parrafo.length)
  const finDe = (k: number) => (k > 0 ? pos[k - 1].hasta : 0)
  const out = new Map<number, Reemplazo>()
  const usados = new Set<number>()   // un omitido se reemplaza una sola vez
  // índice de palabra del párrafo donde empieza cada tramo
  const desdeTramo: number[] = []
  let k = 0
  for (const t of tramos) { desdeTramo.push(k); if (t.tipo !== 'improvisado') k += nPalabras(t) }
  tramos.forEach((t, i) => {
    if (t.tipo !== 'improvisado') return
    const ant = tramos[i - 1], sig = tramos[i + 1]
    if (ant?.tipo === 'omitido' && !usados.has(i - 1)) {
      usados.add(i - 1)
      const a = desdeTramo[i - 1], b = a + nPalabras(ant)
      out.set(i, { desde: inicioDe(a), hasta: finDe(b), texto: t.texto })
    } else if (sig?.tipo === 'omitido') {
      usados.add(i + 1)
      const a = desdeTramo[i + 1], b = a + nPalabras(sig)
      out.set(i, { desde: inicioDe(a), hasta: finDe(b), texto: t.texto })
    } else {
      const a = desdeTramo[i]
      out.set(i, a < pos.length ? { desde: inicioDe(a), hasta: inicioDe(a), texto: `${t.texto} ` } : { desde: parrafo.length, hasta: parrafo.length, texto: ` ${t.texto}` })
    }
  })
  return out
}

/** Lo improvisado en los bordes suele ser del párrafo vecino (los segmentos se toman enteros): fuera. */
export function recortarBordes(tramos: readonly Tramo[]): Tramo[] {
  let a = 0, b = tramos.length
  while (a < b && tramos[a].tipo === 'improvisado') a++
  while (b > a && tramos[b - 1].tipo === 'improvisado') b--
  return tramos.slice(a, b)
}

// ── Párrafos del guion ⇄ bloques del editor ──

/** Texto comparable: espacios colapsados, sin marcas sueltas. */
export const comparable = (s: string) => s.replace(/\s+/g, ' ').trim()

/**
 * Los párrafos de `textoLimpio` (la voz del dueño) → índice del bloque del editor que los contiene, en orden.
 * Un párrafo que no aparece queda en null (p. ej. lo editado después de cargar la curva).
 */
export function emparejarParrafos(limpios: readonly string[], bloques: readonly string[]): (number | null)[] {
  const bs = bloques.map(comparable)
  let desde = 0
  return limpios.map(p => {
    const q = comparable(p)
    if (!q) return null
    for (let j = desde; j < bs.length; j++) if (bs[j] === q) { desde = j + 1; return j }
    return null
  })
}

/**
 * Lo que el crítico marcó (`md.slice(desde, hasta)`) como se ve en el editor: sin `#`, `>` ni marcas, solo la primera
 * línea. Y cuántas veces aparece antes en el .md (para elegir la misma ocurrencia en el editor).
 */
export function fragmentoVisible(md: string, desde: number, hasta: number): { texto: string; antes: number } {
  const crudo = md.slice(desde, hasta).split('\n')[0]
  const texto = crudo.replace(/^ {0,3}(?:#{1,6}\s+|>\s*)/, '').replace(/\*\*|__|==|~~|`/g, '').replace(/^\s*[*_]|[*_]\s*:?\s*$/g, '').replace(/:\s*$/, '').trim()
  if (!texto) return { texto: '', antes: 0 }
  let antes = 0
  for (let i = md.indexOf(texto); i >= 0 && i < desde; i = md.indexOf(texto, i + 1)) antes++
  return { texto, antes }
}

// ── Radiografía de un referente ──

/** Dónde empieza cada tiempo si el guion no trae sus secciones (plantilla-guion.md): segundos o fracción del video. */
const NOMINAL: Record<IdTiempo, { seg?: number; frac?: number }> = {
  gancho: { seg: 0 }, historia: { seg: 20 }, prueba: { seg: 90 }, cuerpo: { frac: 0.18 }, cta: { frac: 0.35 },
  matiz: { frac: 0.6 }, numeros: { frac: 0.75 }, cierre: { frac: 0.9 },
}
const ORDEN: IdTiempo[] = ['gancho', 'historia', 'prueba', 'cuerpo', 'cta', 'matiz', 'numeros', 'cierre']

export interface CorteRadiografia { id: IdTiempo; inicio: number; fin: number; texto: string; segmentos: Segmento[]; origen: 'guion' | 'plantilla' }

/**
 * Parte el transcript de un referente en los 8 tiempos. Si el guion tiene sus secciones, cada tiempo empieza en la misma
 * fracción del video que en el guion (palabras antes / palabras totales); si no, en la marca de la plantilla.
 */
export function radiografia(segmentos: readonly Segmento[], seccionesGuion: readonly Seccion[], totalPalabrasGuion: number): CorteRadiografia[] {
  if (!segmentos.length) return []
  const duracion = Math.max(...segmentos.map(s => s.fin))
  const desdeGuion = new Map<IdTiempo, number>()
  if (totalPalabrasGuion > 0) for (const s of seccionesGuion) if (!desdeGuion.has(s.id)) desdeGuion.set(s.id, s.palabrasAntes / totalPalabrasGuion)
  const inicios = ORDEN.map(id => {
    const f = desdeGuion.get(id)
    if (f != null) return { id, t: f * duracion, origen: 'guion' as const }
    const n = NOMINAL[id]
    return { id, t: n.seg != null ? Math.min(n.seg, duracion) : (n.frac ?? 0) * duracion, origen: 'plantilla' as const }
  }).sort((a, b) => a.t - b.t)
  return inicios.map((x, i) => {
    const fin = i + 1 < inicios.length ? inicios[i + 1].t : duracion
    const segs = segmentos.filter(s => s.inicio >= x.t && s.inicio < fin)
    return { id: x.id, inicio: x.t, fin, texto: fin > x.t ? textoEntre(segs, x.t, fin) : '', segmentos: segs, origen: x.origen }
  })
}

// ── Comandos «/cita» y «/dato» ──

/** Comandos del guion en el menú «/» (aparte del catálogo de bloques del núcleo). Nombres en español: la interfaz los traduce. */
export type IdComandoGuion = 'cita' | 'dato'
export const COMANDOS_GUION: readonly { id: IdComandoGuion; claves: string }[] = [
  { id: 'cita', claves: 'cita frase textual diario estrella fuente quote' },
  { id: 'dato', claves: 'dato cifra numero metrica negocio bi ventas data' },
]
const plano = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Los comandos del guion que casan con lo escrito tras «/» (por palabra clave, sin acentos). Vacío = todos. */
export function filtrarComandosGuion(consulta: string): IdComandoGuion[] {
  const q = plano(consulta.trim())
  return COMANDOS_GUION.filter(c => !q || c.claves.split(' ').some(k => k.startsWith(q))).map(c => c.id)
}

/** `> «texto» · fuente (fecha)`: la frase textual con su fuente, sin tocar sus palabras (solo se juntan los espacios). */
export function mdCita(texto: string, fuente: string, fecha?: string | null): string {
  const t = texto.replace(/\s+/g, ' ').trim().replace(/^[«"“]+|[»"”]+$/g, '')
  return `> «${t}» · ${fuente}${fecha ? ` (${fecha.slice(0, 10)})` : ''}`
}

/** El valor de un dato del BI con su ventana y la fecha en que se leyó: «1,234 USD (30 d, 2026-12-07)». */
export function textoDato(d: { valor: number; unidad: string; moneda?: string; ventana: number; fecha: string; como?: 'total' | 'ultimo' }, locale = 'es-MX'): string {
  const v = new Intl.NumberFormat(locale, { maximumFractionDigits: Math.abs(d.valor) < 10 ? 2 : 0 }).format(d.valor)
  const unidad = d.moneda ?? (d.unidad && d.unidad !== 'numero' ? d.unidad : '')
  const fecha = d.fecha.slice(0, 10)
  return `${v}${unidad ? ` ${unidad}` : ''} (${d.ventana} d, ${fecha})`
}

/** Extensiones que se pueden tener al lado en la pantalla dividida (notas y transcripts). */
export const EXT_NOTA = /\.md$/i
export const EXT_LADO = /\.(md|srt|vtt|txt)$/i

/** Notas que ofrece el buscador de `[[` (solo .md) o el de la pantalla dividida (`ext`): por nombre, sin repetir. */
export function notasDe(resultados: readonly { ruta: string; tipo: string }[], max = 8, ext: RegExp = EXT_NOTA): { ruta: string; nombre: string }[] {
  const vistos = new Set<string>()
  const out: { ruta: string; nombre: string }[] = []
  for (const r of resultados) {
    if (r.tipo !== 'archivo' || !ext.test(r.ruta)) continue
    const archivo = r.ruta.split('/').pop() ?? r.ruta
    const nombre = /\.md$/i.test(archivo) ? archivo.replace(/\.md$/i, '') : archivo
    if (vistos.has(r.ruta) || (ext === EXT_NOTA && vistos.has(nombre.toLowerCase()))) continue
    vistos.add(r.ruta); vistos.add(nombre.toLowerCase()); out.push({ ruta: r.ruta, nombre })
    if (out.length >= max) break
  }
  return out
}

// ── Propiedades ──

/** Lo tecleado en una propiedad → su valor según el tipo (null si no vale: un número que no es número). */
export function valorDeEntrada(tipo: TipoPropiedad, entrada: string): ValorPropiedad | null {
  const t = entrada.trim()
  switch (tipo) {
    case 'numero': { const n = Number(t.replace(',', '.')); return t && Number.isFinite(n) ? n : null }
    case 'booleano': return t === 'true'
    case 'lista': return t.split(',').map(x => x.trim()).filter(Boolean)
    case 'fecha': return /^\d{4}-\d{2}-\d{2}/.test(t) ? t : null
    default: return t
  }
}

/** Con qué nace una propiedad nueva. `hoy` en ISO (AAAA-MM-DD). */
export function valorInicial(tipo: TipoPropiedad, hoy: string): ValorPropiedad {
  return tipo === 'numero' ? 0 : tipo === 'booleano' ? false : tipo === 'lista' ? [] : tipo === 'fecha' ? hoy : ''
}
