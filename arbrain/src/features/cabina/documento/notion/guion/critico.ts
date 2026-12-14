/**
 * Crítico del guion (fase 4, 7 dic 2026). Puro: marca, nunca reescribe. Solo mira la voz del dueño (la prosa que deja
 * `textoLimpio`: lo que sale al teleprompter); los callouts de Levy, tablas, listas y rótulos no cuentan.
 *
 * Reglas y su fuente (cuando dos fuentes chocan, manda la más nueva y medida):
 * - `anuncia`: «en este video te voy a…», «te voy a mostrar», «vamos a ver». Fuente: youtube-strategy/references/
 *   reglas-youtube-2026/guion/cap3.md D07 («deja de decir lo que vas a mostrar y muéstralo»). MANDA sobre
 *   youtube-os/references/script/voice-guide.md:106, que todavía sugiere «En este video te voy a mostrar...».
 * - `resumen`: «en resumen», «para resumir». Fuente: cap3.md D12 («Un "en resumen" es una puerta de salida») y
 *   youtube-os/references/script/estructura-referentes.md («El outro no resume»).
 * - `tiempo`: un tiempo de la plantilla que se pasa de su duración, a `ppm` palabras por minuto. Duraciones de
 *   youtube-os/references/script/plantilla-guion.md: gancho 0:00–0:20, historia 0:20–1:30, la prueba en pantalla ≈1:30.
 * - `posicion`: matiz honesto ≈60 % y números duros ≈75 % (plantilla-guion.md; rangos de estructura-referentes.md:
 *   números 70–88 %); el matiz se acepta entre 50 y 70 %.
 * - `cta`: el CTA escondido fuera del 30–40 % del texto hablado (estructura-referentes.md tiempo 5; plantilla ≈35 %).
 */
import { textoLimpio } from '../../limpio'
import { tr } from '../../../../../shared/i18n/tr'

export type ReglaGuion = 'anuncia' | 'resumen' | 'tiempo' | 'posicion' | 'cta'
export interface AvisoGuion {
  /** Línea (1 = primera del archivo) y desplazamientos en el .md del tramo marcado. */
  linea: number
  desde: number
  hasta: number
  regla: ReglaGuion
  mensaje: string
}

export type IdTiempo = 'gancho' | 'historia' | 'prueba' | 'cuerpo' | 'cta' | 'matiz' | 'numeros' | 'cierre'
export interface Tiempo {
  id: IdTiempo
  nombre: string
  patron: RegExp
  /** Duración máxima en segundos. */
  max?: number
  /** Dónde debe empezar, como fracción del texto hablado. */
  posicion?: [number, number]
  /** Debe empezar antes de este segundo. */
  empiezaAntesDe?: number
}

/** Los 8 tiempos de la plantilla (plantilla-guion.md). El orden importa para encabezados con dos nombres. */
export const TIEMPOS: readonly Tiempo[] = [
  { id: 'gancho', nombre: 'Gancho', patron: /\bgancho\b|\bhook\b/, max: 20 },
  { id: 'historia', nombre: 'Tu historia', patron: /\bhistoria\b/, max: 70 },
  { id: 'prueba', nombre: 'La prueba en pantalla', patron: /\bprueba\b/, empiezaAntesDe: 90 },
  { id: 'cuerpo', nombre: 'Cuerpo', patron: /\bcuerpo\b/ },
  { id: 'cta', nombre: 'CTA escondido', patron: /\bcta\b/, posicion: [0.3, 0.4] },
  { id: 'matiz', nombre: 'Matiz honesto', patron: /\bmatiz\b/, posicion: [0.5, 0.7] },
  { id: 'numeros', nombre: 'Números duros', patron: /\bnumeros\b|\bdatos duros\b/, posicion: [0.7, 0.88] },
  { id: 'cierre', nombre: 'Cierre', patron: /\bcierre\b|\boutro\b/ },
]

const ANUNCIA: RegExp[] = [
  /\ben (?:este|el) (?:video|vídeo) (?:te voy a|vamos a|les voy a|voy a)\b[^.!?\n]*/giu,
  /\b(?:hoy )?te voy a (?:mostrar|enseñar|ensenar|explicar)\b/giu,
  /\b(?:ahora |hoy )?vamos a ver\b/giu,
]
const RESUMEN: RegExp[] = [/\b(?:en resumen|para resumir|resumiendo|en resumidas cuentas)\b/giu]
/** Frases de CTA cuando el guion no marca el tiempo con un rótulo. */
const FRASE_CTA = /\b(?:link|enlace)s? (?:en|de) la descripci[oó]n\b|\bcomunidad gratuita\b|\bsuscr[ií]bete\b|\b[uú]nete\b|\bte dejo (?:el|un) (?:link|enlace)\b/iu

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const contar = (s: string) => (s.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).length
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const pct = (x: number) => `${Math.round(x * 100)} %`

interface Linea { texto: string; desde: number; n: number }

function lineasDe(md: string): Linea[] {
  const out: Linea[] = []
  let base = 0
  md.split('\n').forEach((texto, i) => { out.push({ texto, desde: base, n: i + 1 }); base += texto.length + 1 })
  return out
}

/** Índice de la primera línea del cuerpo (tras el frontmatter). */
function inicioCuerpo(ls: Linea[]): number {
  if (ls[0]?.texto.trimEnd() !== '---') return 0
  for (let i = 1; i < ls.length; i++) if (/^(---|\.\.\.)[ \t]*$/.test(ls[i].texto)) return i + 1
  return 0
}

export interface Seccion { id: IdTiempo; linea: number; desde: number; hasta: number; palabras: number; palabrasAntes: number }

/**
 * Las secciones de la plantilla en el .md: un encabezado o un rótulo (párrafo solo en negrita) cuyo texto nombra un
 * tiempo. Un encabezado termina en el siguiente encabezado de su nivel o mayor, o en el siguiente tiempo; un rótulo, en
 * el siguiente encabezado o rótulo. Las palabras son las de la voz del dueño dentro de cada una.
 */
export function secciones(md: string): Seccion[] {
  const ls = lineasDe(md)
  const ini = inicioCuerpo(ls)
  type Marca = { i: number; id: IdTiempo | null; nivel: number; rotulo: boolean }
  const marcas: Marca[] = []
  let valla: string | null = null
  for (let i = ini; i < ls.length; i++) {
    const t = ls[i].texto
    if (valla) { if (t.trim().startsWith(valla)) valla = null; continue }
    const v = /^ {0,3}(`{3,}|~{3,})/.exec(t)
    if (v) { valla = v[1][0].repeat(3); continue }
    const h = /^ {0,3}(#{1,6})\s+(.*)$/.exec(t)
    const r = !h && (i === ini || !ls[i - 1].texto.trim()) ? /^\s*(?:\*\*([^*]+)\*\*|__([^_]+)__)\s*:?\s*$/.exec(t) : null
    if (!h && !r) continue
    const nombre = sinAcentos(h ? h[2] : (r![1] ?? r![2]))
    // Con dos nombres («Cierre y CTA»), gana el que aparece primero.
    let id: IdTiempo | null = null, pos = Infinity
    for (const tp of TIEMPOS) { const m = tp.patron.exec(nombre); if (m && m.index < pos) { pos = m.index; id = tp.id } }
    marcas.push({ i, id, nivel: h ? h[1].length : 7, rotulo: !h })
  }
  const total = (desde: number, hasta: number) => contar(textoLimpio(ls.slice(desde, hasta).map(l => l.texto).join('\n')))
  const out: Seccion[] = []
  for (let k = 0; k < marcas.length; k++) {
    const m = marcas[k]
    if (!m.id) continue
    let fin = ls.length
    for (let q = k + 1; q < marcas.length; q++) {
      const o = marcas[q]
      if (o.id || m.rotulo || o.nivel <= m.nivel) { fin = o.i; break }
    }
    const finTexto = fin < ls.length ? ls[fin].desde : md.length
    out.push({ id: m.id, linea: ls[m.i].n, desde: ls[m.i].desde, hasta: finTexto, palabras: total(m.i + 1, fin), palabrasAntes: total(ini, m.i) })
  }
  return out
}

/** ¿La línea es voz del dueño? (lo que Limpio deja, mirada línea a línea). */
const esVoz = (l: string) => textoLimpio(l).trim() !== ''

/** Avisos del guion. Nunca cambia el texto. */
export function criticar(md: string, { ppm = 150 }: { ppm?: number } = {}): AvisoGuion[] {
  const avisos: AvisoGuion[] = []
  const ls = lineasDe(md)
  const ini = inicioCuerpo(ls)
  const totalPalabras = contar(textoLimpio(md))
  const segundos = (p: number) => (p / ppm) * 60
  const palabrasHasta = (i: number) => contar(textoLimpio(ls.slice(ini, i).map(l => l.texto).join('\n')))

  // Frases: anuncia y resumen, solo en la voz del dueño.
  let valla: string | null = null
  for (let i = ini; i < ls.length; i++) {
    const l = ls[i]
    if (valla) { if (l.texto.trim().startsWith(valla)) valla = null; continue }
    const v = /^ {0,3}(`{3,}|~{3,})/.exec(l.texto)
    if (v) { valla = v[1][0].repeat(3); continue }
    if (!esVoz(l.texto)) continue
    // Dos patrones sobre la misma frase («en este video te voy a enseñar») dan un solo aviso.
    const poner = (m: RegExpMatchArray, regla: ReglaGuion, mensaje: string) => {
      const desde = l.desde + m.index!, hasta = desde + m[0].length
      if (!avisos.some(x => x.regla === regla && x.desde < hasta && desde < x.hasta)) avisos.push({ linea: l.n, desde, hasta, regla, mensaje })
    }
    for (const re of ANUNCIA) for (const m of l.texto.matchAll(re)) poner(m, 'anuncia', tr('Anuncia en vez de mostrar: di o enseña la cosa directamente.'))
    for (const re of RESUMEN) for (const m of l.texto.matchAll(re)) poner(m, 'resumen', tr('Un «en resumen» es una puerta de salida: cierra con una regla que sirva fuera del video.'))
  }

  // Tiempos de la plantilla.
  const secs = secciones(md)
  let ctaMarcado = false
  for (const s of secs) {
    const tp = TIEMPOS.find(t => t.id === s.id)!
    const rango = { linea: s.linea, desde: s.desde, hasta: ls.find(l => l.n === s.linea)!.desde + ls.find(l => l.n === s.linea)!.texto.length }
    const dura = segundos(s.palabras)
    if (tp.max && dura > tp.max) avisos.push({ ...rango, regla: 'tiempo', mensaje: tr('{tiempo}: {palabras} palabras ≈ {dura} a {ppm} ppm; la plantilla le da {max}.', { tiempo: tr(tp.nombre), palabras: s.palabras, dura: mmss(dura), ppm, max: mmss(tp.max) }) })
    if (tp.empiezaAntesDe && s.palabrasAntes > 0 && segundos(s.palabrasAntes) > tp.empiezaAntesDe) avisos.push({ ...rango, regla: 'tiempo', mensaje: tr('{tiempo} empieza en ≈ {empieza}; la plantilla la pone en {debe}.', { tiempo: tr(tp.nombre), empieza: mmss(segundos(s.palabrasAntes)), debe: mmss(tp.empiezaAntesDe) }) })
    if (s.id === 'cta') ctaMarcado = true
    if (tp.posicion && totalPalabras > 0 && s.palabras > 0) {
      const p = s.palabrasAntes / totalPalabras
      const [lo, hi] = tp.posicion
      if (p < lo || p > hi) avisos.push({ ...rango, regla: s.id === 'cta' ? 'cta' : 'posicion', mensaje: tr('{tiempo} cae al {p} del texto hablado; va entre {lo} y {hi}.', { tiempo: tr(tp.nombre), p: pct(p), lo: pct(lo), hi: pct(hi) }) })
    }
  }

  // Sin rótulo de CTA: las frases de CTA en la voz del dueño.
  if (!ctaMarcado && totalPalabras > 0) {
    for (let i = ini; i < ls.length; i++) {
      const l = ls[i]
      if (!esVoz(l.texto)) continue
      const m = FRASE_CTA.exec(l.texto)
      if (!m) continue
      const p = (palabrasHasta(i) + contar(l.texto.slice(0, m.index))) / totalPalabras
      if (p < 0.3 || p > 0.4) avisos.push({ linea: l.n, desde: l.desde + m.index, hasta: l.desde + m.index + m[0].length, regla: 'cta', mensaje: tr('El CTA cae al {p} del texto hablado; el escondido va entre 30 % y 40 %, justo después de un pico de valor.', { p: pct(p) }) })
    }
  }
  return avisos.sort((a, b) => a.desde - b.desde)
}
