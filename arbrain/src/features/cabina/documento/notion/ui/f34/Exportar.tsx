'use client'
/**
 * Menú «Exportar» (fase 3, 7 dic 2026): Word descarga lo que arma el servidor (`/api/cabina/documento/exportar?formato=docx`);
 * PDF no pasa por el servidor: `window.print()` con CSS de impresión que deja SOLO la hoja (sin barras, márgenes ni capas
 * de Levy). Se imprime una copia de la hoja y se quita al terminar.
 */
import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Printer } from 'lucide-react'
import { tr } from '@/shared/i18n'
import s from './f34.module.css'

export const urlDocx = (ruta: string) => `/api/cabina/documento/exportar?ruta=${encodeURIComponent(ruta)}&formato=docx`

/**
 * Imprime solo `hoja` (el navegador ofrece «Guardar como PDF»). Se imprime una COPIA colgada de `body`: los contenedores
 * de la app (alto fijo, `overflow`) no la recortan, y el CSS de impresión esconde todo lo demás y las capas de Levy.
 */
export function imprimirHoja(hoja: HTMLElement | null) {
  if (!hoja || typeof window === 'undefined') return
  const raiz = document.documentElement
  const copia = document.createElement('div')
  copia.className = s.impresion
  copia.setAttribute('aria-hidden', 'true')
  copia.appendChild(hoja.cloneNode(true))
  document.body.appendChild(copia)
  raiz.classList.add(s.imprimiendo)
  let suelto = false
  const soltar = () => { if (suelto) return; suelto = true; raiz.classList.remove(s.imprimiendo); copia.remove(); window.removeEventListener('afterprint', soltar) }
  window.addEventListener('afterprint', soltar)
  // En pantalla la copia no se ve (display: none), así que esperar no estorba: si el navegador no avisa afterprint
  // (algunos Safari), se suelta al minuto. Soltarla antes podría dejar el PDF vacío donde print() no bloquea.
  setTimeout(() => { window.print(); setTimeout(soltar, 60_000) }, 0)
}

export function Exportar({ ruta, hoja, className }: { ruta: string; hoja: () => HTMLElement | null; className?: string }) {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierto) return
    const fuera = (ev: PointerEvent) => { if (!caja.current?.contains(ev.target as Node)) setAbierto(false) }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(false) }
    document.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', tecla) }
  }, [abierto])
  return <div ref={caja} className={s.menuCaja}>
    <button type="button" className={className ?? s.botonBarra} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} data-exportar title={tr('Exportar')}>
      <Download size={13} aria-hidden /><span className={s.textoBarra}>{tr('Exportar')}</span>
    </button>
    {abierto && <div className={s.menu} role="menu" aria-label={tr('Exportar')}>
      <a role="menuitem" className={s.opcion} href={urlDocx(ruta)} download onClick={() => setAbierto(false)} data-exportar-docx>
        <FileText size={15} aria-hidden className={s.icono} /><span className={s.opcionTexto}><b>{tr('Word')}</b><small>{tr('Descarga un .docx')}</small></span>
      </a>
      <button type="button" role="menuitem" className={s.opcion} onClick={() => { setAbierto(false); imprimirHoja(hoja()) }} data-exportar-pdf>
        <Printer size={15} aria-hidden className={s.icono} /><span className={s.opcionTexto}><b>{tr('PDF')}</b><small>{tr('Imprime solo la hoja; elige «Guardar como PDF»')}</small></span>
      </button>
    </div>}
  </div>
}

