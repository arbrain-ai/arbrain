'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Minus, Plus, Scan } from 'lucide-react'
import { ImagenInteractiva } from '@/shared/components/ImageLightbox'
import { useSalidaVisor } from '@/shared/hooks/useSalidaVisor'
import { tr } from '@/shared/i18n'
import { escalaRect } from '../lib/desplazar'
import { useExplorador } from './Explorar'
import s from './galeria-chat.module.css'

export function GaleriaChat() {
  const ctx = useExplorador()
  const galeria = ctx?.seleccion?.galeria
  return ctx && galeria ? <Visor {...galeria} volver={ctx.volver} /> : null
}

type Foto = { url: string; nombre: string }
function Visor({ fotos, indice, volver }: { fotos: Foto[]; indice: number; volver: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [actual, elegir] = useState(indice)
  const [fallo, falloDescarga] = useState<Foto | null>(null)
  const cerrar = useSalidaVisor(volver)
  const foto = fotos[actual]
  const total = fotos.length
  const mover = (paso: number) => elegir(i => Math.max(0, Math.min(total - 1, i + paso)))

  // La capa modal deja inerte el fondo, incluida la caja. Se mide el chat completo
  // bajo su cabecera, aun si cambian las columnas, el zoom de la app o la orientación.
  useLayoutEffect(() => {
    const el = dialogo.current!
    const area = el.closest<HTMLElement>('.chat-area')!
    const cabecera = area.querySelector<HTMLElement>('[data-cabecera-chat]')
    el.showModal()
    const medir = () => {
      const r = area.getBoundingClientRect()
      const y = Math.max(r.top, cabecera?.getBoundingClientRect().bottom ?? 0)
      const escala = escalaRect(area)
      el.style.left = r.left / escala + 'px'
      el.style.top = y / escala + 'px'
      el.style.width = r.width / escala + 'px'
      el.style.height = (r.bottom - y) / escala + 'px'
    }
    medir()
    const observer = new ResizeObserver(medir)
    observer.observe(area)
    if (cabecera) observer.observe(cabecera)
    window.addEventListener('resize', medir)
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
      if (e.key !== 'Escape' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') cerrar()
      else mover(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', tecla, true)
    return () => {
      window.removeEventListener('keydown', tecla, true)
      window.removeEventListener('resize', medir)
      observer.disconnect()
      el.close()
    }
  }, [cerrar, total])

  // Los navegadores ignoran download en otro origen. Convertir la imagen de Storage
  // en un enlace local solo a petición, sin navegar fuera de la conversación.
  const descargar = async () => {
    falloDescarga(null)
    try {
      const r = await fetch(foto.url)
      if (!r.ok) throw new Error()
      const blob = await r.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = foto.nombre
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch { falloDescarga(foto) }
  }
  return <dialog ref={dialogo} className={s.visor} aria-label={foto.nombre} data-galeria-chat data-vista-amplia data-tts-exclude
    onCancel={e => { e.preventDefault(); cerrar() }}>
    <ImagenInteractiva src={foto.url} alt={foto.nombre} indice={actual} barra={zoom =>
      <div className={s.barra}>
        <button type="button" onClick={cerrar} aria-label={tr('Volver a conversar')} title={tr('Volver a conversar (Esc)')}>
          <ArrowLeft size={18} /><span>{tr('Volver')}</span>
        </button>
        <strong>{foto.nombre}</strong>
        {total > 1 && <span role="status" aria-atomic="true">{tr('{n} de {total}', { n: actual + 1, total })}</span>}
        <div className={s.mandos}>
          <button type="button" aria-label={tr('Alejar')} disabled={zoom.porcentaje <= 100} onClick={zoom.alejar}><Minus size={17} /></button>
          <button type="button" aria-label={tr('Restablecer zoom')} onClick={zoom.encajar}><Scan size={15} /><span>{zoom.porcentaje}%</span></button>
          <button type="button" aria-label={tr('Acercar')} disabled={zoom.maximo} onClick={zoom.acercar}><Plus size={17} /></button>
          <button type="button" aria-label={tr('Descargar')} title={tr('Descargar')} onClick={descargar}><Download size={17} /></button>
        </div>
      </div>}>
      {total > 1 && <>
        <button type="button" className={s.anterior} aria-label={tr('Imagen anterior')} aria-keyshortcuts="ArrowLeft"
          aria-disabled={actual === 0} onClick={() => mover(-1)}><ChevronLeft size={24} /></button>
        <button type="button" className={s.siguiente} aria-label={tr('Imagen siguiente')} aria-keyshortcuts="ArrowRight"
          aria-disabled={actual === total - 1} onClick={() => mover(1)}><ChevronRight size={24} /></button>
      </>}
      {fallo === foto && <p className={s.error} role="alert">{tr('No se pudo descargar la imagen.')}</p>}
    </ImagenInteractiva>
  </dialog>
}
