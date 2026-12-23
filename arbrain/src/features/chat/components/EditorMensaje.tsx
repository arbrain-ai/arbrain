'use client'
/** Corregir un mensaje en su misma burbuja (22 dic 2026). El texto vive en el borrador durable de la conversación, aparte
 *  de la caja de escribir: cerrar la app o un guardado rechazado no lo pierde. Aquí no se detiene ni se envía nada. */
import { tr } from '@/shared/i18n'
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { useComposerDraft } from '../hooks/useComposerDraft'
import { SIN_EDICION } from '../lib/edicion-mensaje'
import { encodeTextAttachments } from '../lib/text-attachments'
import { TextAttachmentTray } from './TextAttachmentCard'
import s from './edicion-mensaje.module.css'

export type FaseEdicion = 'quieta' | 'deteniendo'

export function EditorMensaje({ borrador, original, trabajando, fase, error, onGuardar, onCancelar }: {
  /** Clave del borrador durable. */
  borrador: string
  /** Contenido guardado: sin cambios no hay nada que guardar. */
  original: string
  trabajando: boolean
  fase: FaseEdicion
  error?: string | null
  onGuardar: () => void
  onCancelar: () => void
}) {
  const { value, setters, error: errorGuardado } = useComposerDraft(borrador, SIN_EDICION)
  const caja = useRef<HTMLTextAreaElement>(null)
  const ayuda = useId()
  const ocupado = fase !== 'quieta'
  const contenido = encodeTextAttachments(value.texto, value.archivos).trim()
  const puede = !ocupado && !!contenido && contenido !== original.trim()

  useLayoutEffect(() => {
    const el = caja.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value.texto])
  useEffect(() => {
    const el = caja.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  const alTeclear = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      if (!ocupado) onCancelar()
      return
    }
    // Igual que la caja: Enter guarda en computadora; en el teléfono es un renglón nuevo.
    if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) {
      e.preventDefault()
      if (puede) onGuardar()
    }
  }
  const aviso = error || errorGuardado
  return (
    <div className={s.editor} data-editor-mensaje data-tts-exclude aria-busy={ocupado}>
      <TextAttachmentTray files={value.archivos} />
      <textarea ref={caja} data-scroll-region rows={1} className={s.texto} value={value.texto} readOnly={ocupado}
        aria-label={tr('Corregir mensaje')} aria-describedby={ayuda}
        onChange={e => setters.texto(e.target.value)} onKeyDown={alTeclear} />
      {aviso && <p role="alert" className={s.error}>{tr(aviso)}</p>}
      <div className={s.pie}>
        <p id={ayuda} role="status" className={s.ayuda}>
          {ocupado ? <><Loader2 size={12} className="animate-spin shrink-0" aria-hidden />{tr('Deteniendo a Levy…')}</>
            : trabajando ? tr('Levy sigue trabajando. Solo se detiene si guardas.') : null}
        </p>
        <button type="button" className={s.cancelar} disabled={ocupado} onClick={onCancelar}>{tr('Cancelar')}</button>
        <button type="button" className={s.guardar} disabled={!puede} onClick={onGuardar} data-guardar-edicion>
          {error ? tr('Reintentar') : trabajando ? tr('Detener y guardar') : tr('Guardar')}
        </button>
      </div>
    </div>
  )
}
