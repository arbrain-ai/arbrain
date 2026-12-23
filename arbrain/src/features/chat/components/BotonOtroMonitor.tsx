'use client'
import { useEffect, useState } from 'react'
import { MonitorUp } from 'lucide-react'
import { isDesktopRuntime } from '@/lib/local-first/runtime'
import { esTelefonoAhora } from '@/shared/hooks/useMediaQuery'
import { tr } from '@/shared/i18n'
import { ofreceOtroMonitor } from '../lib/video-otro-monitor'

type Archivo = { ruta: string; url: string; nombre: string }

export function BotonOtroMonitor({ alAbrir, ...archivo }: Archivo & { alAbrir?: () => void }) {
  // «Ver en el otro monitor» (20 dic 2026): acuse breve junto al enlace; el enlace y el chat no cambian pase lo que pase.
  const [acuse, setAcuse] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  useEffect(() => { if (!acuse) return; const t = setTimeout(() => setAcuse(null), 6000); return () => clearTimeout(t) }, [acuse])
  const { nombre } = archivo
  if (!ofreceOtroMonitor({ escritorio: isDesktopRuntime(), telefono: esTelefonoAhora(), ver: true, nombre })) return null
  return <>
    <button type="button" disabled={enviando} data-testid="enlace-otro-monitor"
      aria-label={tr('Ver {nombre} en el otro monitor', { nombre })}
      title={tr('Ver en el otro monitor (el chat queda libre)')}
      className="inline-flex min-w-6 min-h-6 items-center justify-center self-center rounded-md text-muted/80 hover:text-foreground hover:bg-card-active transition-colors disabled:opacity-50"
      onClick={async () => {
        setEnviando(true)
        try {
          const { abrirVideoEnOtroMonitor } = await import('../lib/video-otro-monitor-abrir')
          const r = await abrirVideoEnOtroMonitor(archivo)
          setAcuse(r.texto)
          if (r.ok) alAbrir?.()
        } catch { setAcuse(tr('No se pudo abrir en el otro monitor. El enlace sigue aquí.')) }
        finally { setEnviando(false) }
      }}>
      <MonitorUp size={alAbrir ? 17 : 15} aria-hidden />
    </button>
    {acuse && <span role="status" className="self-center text-[0.75em] text-muted">{acuse}</span>}
  </>
}
