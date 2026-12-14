/**
 * Enlaces entre notas estilo Obsidian (fase 3, 7 dic 2026): `[[nota]]`, `[[nota|alias]]`, `[[nota#sección]]` y
 * `[[nota#sección|alias]]`. Puro: lo usan la interfaz, `GET /api/cabina/documento/enlaces` y las pruebas.
 *
 * Resolución (como Obsidian): por nombre de archivo .md, sin distinguir mayúsculas; primero en la carpeta del documento,
 * luego en el resto del repo que lo contiene (la ruta más corta gana: la más cercana a la raíz). Con barra
 * (`[[carpeta/nota]]`) se busca como sufijo de ruta. No se resuelven embebidos de imagen (`![[x.png]]`).
 */

export interface Wikilink {
  /** Lo escrito entre corchetes, tal cual. */
  texto: string
  /** La nota a la que apunta (sin `.md`). */
  nota: string
  seccion?: string
  alias?: string
  /** Línea (1 = primera) y desplazamientos en el .md, del primer `[` al último `]`. */
  linea: number
  desde: number
  hasta: number
}

const VALLA = /^ {0,3}(`{3,}|~{3,})/

/** Los `[[…]]` de un .md, fuera de bloques de código y de código en línea. Los embebidos `![[…]]` no cuentan. */
export function enlaces(md: string): Wikilink[] {
  const out: Wikilink[] = []
  let valla: string | null = null
  let base = 0
  const lineas = md.split('\n')
  for (let n = 0; n < lineas.length; n++) {
    const l = lineas[n]
    const inicio = base
    base += l.length + 1
    if (valla) { if (l.trim().startsWith(valla)) valla = null; continue }
    const v = VALLA.exec(l)
    if (v) { valla = v[1][0].repeat(3); continue }
    // Tapa el código en línea con espacios para no ver enlaces dentro (mismas posiciones).
    const visible = l.replace(/(`+)[^`]*?\1/g, m => ' '.repeat(m.length))
    const re = /\[\[([^\]\n]+?)\]\]/g
    for (let m = re.exec(visible); m; m = re.exec(visible)) {
      if (m.index > 0 && visible[m.index - 1] === '!') continue
      const texto = m[1]
      const [destino, alias] = partirAlias(texto)
      const h = destino.indexOf('#')
      const nota = (h >= 0 ? destino.slice(0, h) : destino).trim().replace(/\.md$/i, '')
      const seccion = h >= 0 ? destino.slice(h + 1).trim() : undefined
      if (!nota && !seccion) continue
      out.push({ texto, nota, ...(seccion ? { seccion } : {}), ...(alias ? { alias } : {}), linea: n + 1, desde: inicio + m.index, hasta: inicio + m.index + m[0].length })
    }
  }
  return out
}

/** `nota|alias` (en tablas el `|` va escapado: `nota\|alias`). */
function partirAlias(t: string): [string, string | undefined] {
  const i = t.search(/\\?\|/)
  if (i < 0) return [t, undefined]
  const largo = t[i] === '\\' ? 2 : 1
  const alias = t.slice(i + largo).trim()
  return [t.slice(0, i), alias || undefined]
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
const clave = (s: string) => sinAcentos(s).toLowerCase()

/** Nombre de una nota a partir de su ruta: `a/b/Mi nota.md` → `Mi nota`. */
export function nombreNota(ruta: string): string {
  return (ruta.split('/').pop() ?? ruta).replace(/\.md$/i, '')
}

/**
 * Resuelve `nota` contra la lista de .md (rutas absolutas). `carpeta` es la del documento que enlaza.
 * Una nota vacía (`[[#sección]]`) apunta al propio documento: la resuelve quien llama.
 */
export function resolverNota(nota: string, carpeta: string, archivos: readonly string[]): string | null {
  const limpia = nota.trim().replace(/\.md$/i, '').replace(/^\.\//, '')
  if (!limpia) return null
  const buscado = clave(limpia)
  const conBarra = buscado.includes('/')
  const candidatos = archivos.filter(a => {
    const sin = clave(a.replace(/\.md$/i, ''))
    return conBarra ? sin.endsWith(`/${buscado}`) : clave(nombreNota(a)) === buscado
  })
  if (!candidatos.length) return null
  const dir = carpeta.replace(/\/+$/, '')
  const enCarpeta = candidatos.find(a => a.slice(0, a.lastIndexOf('/')) === dir)
  if (enCarpeta) return enCarpeta
  // La más cercana a la carpeta del documento (más prefijo común), luego la más corta.
  const comun = (a: string) => { const x = a.split('/'), y = dir.split('/'); let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++; return i }
  return [...candidatos].sort((a, b) => comun(b) - comun(a) || a.split('/').length - b.split('/').length || a.localeCompare(b))[0]
}

/**
 * ¿La línea enlaza a `nombre`? (para los entrantes: rg encuentra `[[nombre` y aquí se descarta `[[nombre largo]]`).
 * Acepta `[[nombre]]`, `[[nombre|…]]`, `[[nombre#…]]` y `[[…/nombre]]`, sin distinguir mayúsculas.
 */
export function enlazaA(linea: string, nombre: string): boolean {
  const buscado = clave(nombre)
  return enlaces(linea).some(e => { const n = clave(e.nota); return n === buscado || n.endsWith(`/${buscado}`) })
}
