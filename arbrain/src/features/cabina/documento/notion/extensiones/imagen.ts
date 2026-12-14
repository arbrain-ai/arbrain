/**
 * Imagen con ruta relativa (7 dic 2026). `src` del nodo = la ruta tal cual está en el .md (`thumbnails/B.png`), así
 * el guardado no la cambia. Al pintar: relativa → `urlImagen(carpeta/ruta)`; absoluta local o `file://` →
 * /api/local-image, como el chat; remota, `data:` o `/assets` → tal cual. `data-ruta` lleva la ruta original para que
 * copiar y pegar dentro del editor no la pierda.
 */
import Image from '@tiptap/extension-image'
import { mergeAttributes } from '@tiptap/core'
import { localImagePath, localImageUrl } from '@/lib/local-image-path'
import type { OpcionesMarkdown } from '../contrato'

const REMOTA = /^(https?:|data:|blob:|\/\/)/i

/** URL con la que se pinta `src` (ruta del .md) dentro de `carpeta`. */
export function urlDeImagen(src: string, o: Pick<OpcionesMarkdown, 'carpeta' | 'urlImagen'> | null): string {
  const s = (src || '').trim()
  if (!s || REMOTA.test(s)) return s
  if (s.startsWith('file://') || s.startsWith('/') || s.startsWith('~/')) {
    if (s.startsWith('/') && !s.startsWith('/Users/') && !s.startsWith('/tmp/') && !s.startsWith('/private/tmp/')) return s
    const local = localImagePath(s)
    return local ? localImageUrl(local) : s
  }
  if (!o?.carpeta) return s
  let rel = s.replace(/^\.\//, '')
  try { rel = decodeURI(rel) } catch { /* se usa tal cual */ }
  return o.urlImagen(`${o.carpeta.replace(/\/+$/, '')}/${rel}`)
}

export function crearImagen(o: OpcionesMarkdown | null) {
  return Image.extend({
    addAttributes() {
      const padre = this.parent?.() ?? {}
      return {
        ...padre,
        src: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-ruta') ?? el.getAttribute('src') },
      }
    },
    renderHTML({ HTMLAttributes }) {
      const ruta = String(HTMLAttributes.src ?? '')
      return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { src: urlDeImagen(ruta, o), 'data-ruta': ruta })]
    },
  }).configure({ inline: false, allowBase64: true })
}
