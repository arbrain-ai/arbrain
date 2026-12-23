'use client'
/** Las versiones de un mensaje corregido (22 dic 2026): ‹ 2/2 › bajo su burbuja y el aviso de que estás leyendo una anterior. */
import { tr } from '@/shared/i18n'
import { ChevronLeft, ChevronRight, GitBranch } from 'lucide-react'
import s from './edicion-mensaje.module.css'

export function NavegadorVersiones({ indice, total, onIr }: { indice: number; total: number; onIr: (indice: number) => void }) {
  if (total < 2) return null
  // `aria-disabled` y no `disabled`: al llegar al extremo el foco del teclado no se pierde.
  const paso = (a: number, etiqueta: string, icono: React.ReactNode) => {
    const fuera = a < 0 || a >= total
    return <button type="button" aria-label={etiqueta} title={etiqueta} aria-disabled={fuera} onClick={() => { if (!fuera) onIr(a) }}>{icono}</button>
  }
  return (
    <div role="group" aria-label={tr('Versiones de este mensaje')} className={s.versiones} data-versiones>
      {paso(indice - 1, tr('Versión anterior'), <ChevronLeft size={14} aria-hidden />)}
      <span aria-live="polite" aria-label={tr('Versión {n} de {total}', { n: indice + 1, total })}>{indice + 1}/{total}</span>
      {paso(indice + 1, tr('Versión siguiente'), <ChevronRight size={14} aria-hidden />)}
    </div>
  )
}

/** Sobre la caja mientras lees una versión anterior: escribir ahí iría a la conversación actual, así que se ofrece la salida. */
export function AvisoVersionAnterior({ onActual, onCrear, creando }: { onActual: () => void; onCrear?: () => void; creando?: boolean }) {
  return (
    <div role="status" className={s.historica} data-version-historica>
      <span>{tr('Estás leyendo una versión anterior.')}</span>
      <div>
        <button type="button" onClick={onActual}>{tr('Volver a la actual')}</button>
        {onCrear && <button type="button" onClick={onCrear} disabled={creando}><GitBranch size={13} aria-hidden />{tr('Crear conversación desde aquí')}</button>}
      </div>
    </div>
  )
}
