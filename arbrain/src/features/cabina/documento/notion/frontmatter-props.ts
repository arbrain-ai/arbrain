/**
 * Propiedades del frontmatter como en Notion (fase 3, 7 dic 2026). Puro: lo usa la interfaz y lo prueba
 * tests/cabina/documento-notion-fase34.test.ts.
 *
 * INVARIANTE (la misma del editor): solo cambia lo que se tocó. Cambiar una propiedad reescribe SOLO su línea (y sus
 * líneas de continuación si era una lista en bloque `- a`); añadir agrega una línea al final del bloque; quitar borra
 * solo esas líneas. El resto del archivo, sus fines de línea y sus comentarios quedan con los mismos bytes.
 *
 * Tipos detectados: booleano (`true`/`false`), número, fecha ISO (`2026-12-07` o con hora), lista (`[a, b]` o en bloque)
 * y texto. Lo que no es un par simple `clave: valor` (anidado, comentarios) se conserva y no se ofrece como propiedad.
 */

export type TipoPropiedad = 'texto' | 'numero' | 'fecha' | 'lista' | 'booleano'
export type ValorPropiedad = string | number | boolean | string[]

export interface Propiedad {
  clave: string
  tipo: TipoPropiedad
  valor: ValorPropiedad
  /** Lo escrito tras `clave:` tal cual (sin el salto). En una lista en bloque, '' . */
  crudo: string
  /** Línea (1 = primera del archivo) donde está la clave. */
  linea: number
}

interface Bloque {
  /** Índice de la línea `---` de apertura (siempre 0) y de cierre. */
  cierre: number
  lineas: string[]
  /** Separador de líneas del archivo ('\n' o '\r\n'). */
  eol: string
}

const CLAVE = /^([A-Za-z_][\w.-]*)[ \t]*:(?:[ \t]+(.*?)|[ \t]*)$/
const FECHA = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
const NUMERO = /^-?(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?$/

function partir(md: string): Bloque | null {
  const eol = /\r\n/.test(md.slice(0, md.indexOf('\n') + 1)) ? '\r\n' : '\n'
  const lineas = md.split(/\r?\n/)
  if (lineas[0]?.trimEnd() !== '---') return null
  for (let i = 1; i < lineas.length; i++) if (/^(---|\.\.\.)[ \t]*$/.test(lineas[i])) return { cierre: i, lineas, eol }
  return null
}

const sinComillas = (s: string) => {
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(s)
  if (m) return m[1].replace(/\\(["\\])/g, '$1')
  const n = /^'((?:[^']|'')*)'$/.exec(s)
  return n ? n[1].replace(/''/g, "'") : s
}

/** Quita un comentario `# …` al final (solo si va precedido de espacio y fuera de comillas). */
function sinComentario(s: string): string {
  let dentro: string | null = null
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (dentro) { if (c === dentro) dentro = null; continue }
    if (c === '"' || c === "'") { if (i === 0 || /[\s[,]/.test(s[i - 1])) dentro = c; continue }
    if (c === '#' && i > 0 && /\s/.test(s[i - 1])) return s.slice(0, i).trimEnd()
  }
  return s
}

/** Parte `a, "b, c", d` respetando comillas. */
function elementos(s: string): string[] {
  const out: string[] = []
  let cur = '', dentro: string | null = null
  for (const c of s) {
    if (dentro) { cur += c; if (c === dentro) dentro = null; continue }
    if (c === '"' || c === "'") { dentro = c; cur += c; continue }
    if (c === ',') { out.push(cur); cur = ''; continue }
    cur += c
  }
  out.push(cur)
  return out.map(x => sinComillas(x.trim())).filter(x => x !== '')
}

/** Valor escrito → tipo y valor. Exportada para la interfaz (p. ej. al teclear en una celda). */
export function detectar(crudo: string): { tipo: TipoPropiedad; valor: ValorPropiedad } {
  const s = sinComentario(crudo.trim())
  if (/^\[.*\]$/.test(s)) return { tipo: 'lista', valor: elementos(s.slice(1, -1)) }
  if (/^(true|false)$/i.test(s)) return { tipo: 'booleano', valor: s.toLowerCase() === 'true' }
  if (NUMERO.test(s)) return { tipo: 'numero', valor: Number(s) }
  const t = sinComillas(s)
  if (FECHA.test(t)) return { tipo: 'fecha', valor: t }
  return { tipo: 'texto', valor: t }
}

/** Las propiedades del frontmatter, en orden. [] si el archivo no tiene frontmatter. */
export function leerPropiedades(md: string): Propiedad[] {
  const b = partir(md)
  if (!b) return []
  const out: Propiedad[] = []
  for (let i = 1; i < b.cierre; i++) {
    const m = CLAVE.exec(b.lineas[i])
    if (!m) continue
    const crudo = m[2] ?? ''
    if (crudo.trim() === '' || crudo.trim().startsWith('#')) {
      // ¿Lista en bloque? (`- a` en las líneas siguientes)
      const items: string[] = []
      let j = i + 1
      while (j < b.cierre && /^[ \t]*-[ \t]+/.test(b.lineas[j])) { items.push(sinComillas(sinComentario(b.lineas[j].replace(/^[ \t]*-[ \t]+/, '').trim()))); j++ }
      if (items.length) { out.push({ clave: m[1], tipo: 'lista', valor: items, crudo: '', linea: i + 1 }); continue }
      // Un mapa anidado (líneas sangradas) no es una propiedad simple.
      if (j < b.cierre && /^[ \t]+\S/.test(b.lineas[j])) continue
      out.push({ clave: m[1], tipo: 'texto', valor: '', crudo, linea: i + 1 })
      continue
    }
    out.push({ clave: m[1], ...detectar(crudo), crudo, linea: i + 1 })
  }
  return out
}

/** Un texto se escribe tal cual salvo que YAML lo leería de otra forma; entonces va entre comillas dobles. */
function escalar(s: string, tipo: TipoPropiedad): string {
  const t = String(s)
  const ambiguo = tipo === 'texto' && detectar(t).tipo !== 'texto'
  const especial = t === '' || /^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(t) || /:\s|\s#|\s$/.test(t) || /^(null|~|yes|no|on|off)$/i.test(t) || /[\r\n]/.test(t)
  return ambiguo || especial ? `"${t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"` : t
}

/** Valor → lo que va tras `clave: `. */
export function serializar(valor: ValorPropiedad, tipo?: TipoPropiedad): string {
  if (Array.isArray(valor)) return `[${valor.map(v => { const e = escalar(v, 'texto'); return /,/.test(e) && !e.startsWith('"') ? `"${e}"` : e }).join(', ')}]`
  if (typeof valor === 'boolean') return valor ? 'true' : 'false'
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : '0'
  return escalar(valor, tipo ?? 'texto')
}

const claveValida = (c: string) => /^[A-Za-z_][\w.-]*$/.test(c)

/** Las líneas que ocupa la propiedad `clave` (la suya y su lista en bloque). null si no está. */
function rango(b: Bloque, clave: string): [number, number] | null {
  for (let i = 1; i < b.cierre; i++) {
    const m = CLAVE.exec(b.lineas[i])
    if (!m || m[1] !== clave) continue
    let j = i + 1
    if (!(m[2] ?? '').trim()) while (j < b.cierre && /^[ \t]*-[ \t]+/.test(b.lineas[j])) j++
    return [i, j]
  }
  return null
}

/**
 * Pone `clave: valor`. Si existe, reescribe solo su línea; si no, la añade al final del bloque; si el archivo no tiene
 * frontmatter, lo crea al inicio. `tipo` fuerza cómo se escribe un texto que parece otra cosa (p. ej. «2026» como texto).
 */
export function ponerPropiedad(md: string, clave: string, valor: ValorPropiedad, tipo?: TipoPropiedad): string {
  if (!claveValida(clave)) throw new Error(`Clave de propiedad no válida: ${clave}`)
  const linea = `${clave}: ${serializar(valor, tipo)}`
  const b = partir(md)
  if (!b) {
    const eol = /\r\n/.test(md) ? '\r\n' : '\n'
    return `---${eol}${linea}${eol}---${eol}${md}`
  }
  const r = rango(b, clave)
  const lineas = [...b.lineas]
  if (r) lineas.splice(r[0], r[1] - r[0], linea)
  else lineas.splice(b.cierre, 0, linea)
  return unir(md, b, lineas)
}

/** Quita la propiedad (su línea y su lista en bloque). Sin cambios si no existe. */
export function quitarPropiedad(md: string, clave: string): string {
  const b = partir(md)
  const r = b && rango(b, clave)
  if (!b || !r) return md
  const lineas = [...b.lineas]
  lineas.splice(r[0], r[1] - r[0])
  return unir(md, b, lineas)
}

/** Renombra la clave conservando su valor tal cual (mismos bytes tras los dos puntos). */
export function renombrarPropiedad(md: string, vieja: string, nueva: string): string {
  if (!claveValida(nueva)) throw new Error(`Clave de propiedad no válida: ${nueva}`)
  const b = partir(md)
  const r = b && rango(b, vieja)
  if (!b || !r) return md
  const lineas = [...b.lineas]
  lineas[r[0]] = lineas[r[0]].replace(/^[A-Za-z_][\w.-]*/, nueva)
  return unir(md, b, lineas)
}

/**
 * Vuelve a unir: el frontmatter se recompone con el separador del archivo y el cuerpo se copia byte a byte desde el
 * original (así un archivo con fines de línea mezclados no cambia fuera del bloque).
 */
function unir(md: string, b: Bloque, lineas: string[]): string {
  // Desplazamiento del final de la línea de cierre en el original.
  let fin = 0
  // Si la línea de cierre es la última del archivo y no lleva salto, el resultado tampoco.
  let terminaEnCierre = false
  for (let i = 0; i <= b.cierre; i++) {
    const n = md.indexOf('\n', fin)
    if (n < 0) { fin = md.length; terminaEnCierre = true; break }
    fin = n + 1
  }
  const cabeza = lineas.slice(0, b.cierre + lineas.length - b.lineas.length + 1)
  return cabeza.join(b.eol) + (terminaEnCierre ? '' : b.eol) + md.slice(fin)
}
