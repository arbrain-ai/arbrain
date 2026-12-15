'use client'
import { useCallback, useEffect, useState } from 'react'
import { Languages } from 'lucide-react'
import { tr } from '@/shared/i18n/tr'
import { CLAVE_VOLVER_ASISTENTE, type PreferenciaVoz } from '../lib/asistente'
import { AsistenteIdiomaVoz } from './AsistenteIdiomaVoz'

export function EntradaAsistenteVoz() {
  const [abierto, setAbierto] = useState(false)
  const [pendiente, setPendiente] = useState(false)

  useEffect(() => {
    if (sessionStorage.getItem(CLAVE_VOLVER_ASISTENTE) === 'ajustes') {
      sessionStorage.removeItem(CLAVE_VOLVER_ASISTENTE)
      setAbierto(true)
    }
    fetch('/api/voz-idiomas', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
      .then((j: { preferencia?: PreferenciaVoz | null } | null) => setPendiente(j?.preferencia?.pendiente === true))
      .catch(() => {})
  }, [])

  const alCambiar = useCallback((p: PreferenciaVoz) => setPendiente(p.pendiente), [])
  const cerrar = useCallback(() => setAbierto(false), [])

  return (
    <section className="solid-card mt-4 overflow-hidden" data-entrada-asistente-voz>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground/90">{tr('Asistente de idioma y voz')}</h3>
          <p className="mt-0.5 text-xs leading-snug text-muted">{tr('El idioma de la app y, aparte, las voces y la lectura de pantalla. Lo vuelves a correr cuando quieras.')}</p>
        </div>
        {!abierto && (
          <button type="button" onClick={() => setAbierto(true)} className="btn-secondary min-h-10 shrink-0 !px-3 text-[13px]" data-abrir-asistente-voz>
            <Languages className="size-4" aria-hidden /> {tr('Asistente de idioma y voz')}
          </button>
        )}
      </div>
      {pendiente && !abierto && (
        <p role="status" className="mx-4 my-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12.5px] leading-snug text-amber-800 dark:text-amber-200 sm:mx-5" data-aviso-voz-pendiente>
          {tr('Falta instalar una voz o la lectura de pantalla que elegiste. Abre el asistente para terminar.')}
        </p>
      )}
      {abierto && (
        <div className="px-4 py-4 sm:px-5">
          <AsistenteIdiomaVoz modo="ajustes" onPreferencia={alCambiar} onMasTarde={cerrar} onListo={cerrar} />
        </div>
      )}
    </section>
  )
}
