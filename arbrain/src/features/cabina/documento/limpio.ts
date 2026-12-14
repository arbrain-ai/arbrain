/**
 * Modo «Limpio» del visor (7 dic 2026, el dueño: «dos modos, uno con estructura, otro al presionarlo, quitar todo eso para que
 * pueda copiar y pegar al teleprompter facilmente»).
 *
 * Convención de los guiones (`youtube-os/references/script/plantilla-guion.md`): la voz del dueño es la prosa suelta; todo lo
 * de Levy va en callouts `> [!levy]`. Limpio deja solo esa prosa, en texto plano: fuera frontmatter, encabezados, tablas,
 * listas y casillas, imágenes, citas y callouts, bloques de código, líneas horizontales, comentarios HTML y los rótulos
 * (un párrafo que es solo negrita, como «**Gancho**»). Dentro de la prosa se quitan las marcas (negrita, cursiva, enlaces).
 *
 * Puro: lo usa la vista y lo prueba tests/cabina/documento-limpio.test.ts.
 */
import { partirFrontmatter } from './frontmatter'

const VALLA = /^ {0,3}(`{3,}|~{3,})/
const ENCABEZADO = /^ {0,3}#{1,6}(\s|$)/
const CITA = /^ {0,3}>/
const TABLA = /^ {0,3}\|/
const LISTA = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(\s|$)/
const HR = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/
const SANGRIA = /^(?: {2,}|\t)/
const SOLO_IMAGEN = /^\s*(?:!\[[^\]]*\]\([^)]*\)\s*)+$/
const ROTULO = /^\s*(?:\*\*[^*]+\*\*|__[^_]+__)\s*:?\s*$/

/** Inline: imágenes fuera, enlaces a su texto, sin marcas de énfasis ni código. */
function sinMarcas(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w_])_(?!\s)([^_]+?)_(?!\w)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1')
    .replace(/[ \t]+$/, '')
}

/** El texto de un .md listo para el teleprompter: párrafos separados por una línea en blanco. */
export function textoLimpio(md: string): string {
  const { cuerpo } = partirFrontmatter(md.replace(/\r\n?/g, '\n'))
  const lineas = cuerpo.replace(/<!--[\s\S]*?-->/g, '').split('\n')
  const parrafos: string[] = []
  let actual: string[] = []
  // dentro de qué bloque estructural vamos (las líneas perezosas siguen al bloque hasta la línea en blanco)
  let bloque: 'nada' | 'cita' | 'lista' | 'tabla' = 'nada'
  let valla: string | null = null
  let trasBlanco = false
  const cerrar = () => {
    const p = actual.join('\n')
    actual = []
    if (!p.trim() || ROTULO.test(p) || SOLO_IMAGEN.test(p)) return
    const limpio = p.split('\n').map(sinMarcas).join('\n').trim()
    if (limpio) parrafos.push(limpio)
  }
  for (const l of lineas) {
    if (valla) { if (l.trim().startsWith(valla)) valla = null; continue }
    const v = VALLA.exec(l)
    if (v) { cerrar(); bloque = 'nada'; valla = v[1][0].repeat(3); continue }
    if (!l.trim()) { cerrar(); if (bloque !== 'lista') bloque = 'nada'; trasBlanco = true; continue }
    const blanco = trasBlanco; trasBlanco = false
    // una lista sigue tras la línea en blanco solo si lo que viene va sangrado (otro párrafo del mismo punto)
    if (bloque === 'lista' && SANGRIA.test(l)) continue
    if (bloque === 'lista' && blanco && !LISTA.test(l)) bloque = 'nada'
    if (CITA.test(l)) { cerrar(); bloque = 'cita'; continue }
    if (TABLA.test(l)) { cerrar(); bloque = 'tabla'; continue }
    if (LISTA.test(l) && !HR.test(l)) { cerrar(); bloque = 'lista'; continue }
    if (ENCABEZADO.test(l) || HR.test(l)) { cerrar(); bloque = 'nada'; continue }
    if (bloque !== 'nada') continue            // continuación perezosa de cita, tabla o lista
    if (SANGRIA.test(l) && !actual.length) continue   // bloque de código sangrado
    actual.push(l)
  }
  cerrar()
  return parrafos.join('\n\n')
}

/** `> [!levy] Título` → una cita con su rótulo en negrita: el render del chat no conoce callouts. */
export function calloutsALectura(md: string): string {
  return md.replace(/^( {0,3}>[ \t]*)\[!([\w-]+)\][+-]?[ \t]*(.*)$/gm, (_, pre: string, tipo: string, titulo: string) => {
    const nombre = tipo.charAt(0).toUpperCase() + tipo.slice(1).toLowerCase()
    return `${pre}**${nombre}${titulo.trim() ? ` · ${titulo.trim()}` : ''}**`
  })
}

/** Imágenes con ruta relativa (Obsidian): se resuelven desde la carpeta del archivo. Absolutas, remotas y de `public/` no se tocan. */
export function imagenesRelativas(md: string, rutaArchivo: string): string {
  const corte = rutaArchivo.lastIndexOf('/')
  const carpeta = corte >= 0 ? rutaArchivo.slice(0, corte) : ''
  return md.replace(/(!\[[^\]]*\]\()(<[^>]+>|[^)\s]+)((?:\s+"[^"]*")?\))/g, (todo, ini: string, src: string, fin: string) => {
    const s = src.startsWith('<') ? src.slice(1, -1) : src
    if (/^([a-z][a-z0-9+.-]*:|\/|~|#)/i.test(s)) return todo
    const partes = (carpeta ? `${carpeta}/${s}` : s).split('/')
    const res: string[] = []
    for (const p of partes) { if (p === '.' || (p === '' && res.length)) continue; if (p === '..' && res.length && res[res.length - 1] !== '..' && res[res.length - 1] !== '') res.pop(); else res.push(p) }
    const unida = res.join('/')
    return `${ini}${/\s/.test(unida) ? `<${unida}>` : unida}${fin}`
  })
}
