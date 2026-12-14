'use client'
/**
 * Un archivo del chat abierto DENTRO de la app (30 nov 2026). En la app instalada del teléfono, abrir el enlace firmado
 * en «otra pestaña» navegaba la misma ventana a la página del archivo: sin barra, sin atrás, y el dueño tuvo que matar la
 * app para salir de una presentación. Ahora se abre aquí, en el visor con salida garantizada (VisorConSalida): botón
 * «Volver», gesto y atrás del sistema. El HTML sigue aislado: el servidor lo manda con CSP `sandbox` (origen opaco) y el
 * iframe además le niega navegar la ventana de arriba.
 */
import { Download, FileText } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { VisorConSalida } from '@/shared/components/VisorConSalida'
import { extensionDe } from '@/lib/archivos-chat'
import { lazy, Suspense } from 'react'

// El reproductor de video se carga al abrir un video (no pesa en el chat ni en las pruebas que leen tipoVisor).
const VisorVideo = lazy(() => import('@/features/cabina/vistas/visor/VisorVideo').then(m => ({ default: m.VisorVideo })))

const IMAGEN = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'heic'])
const VIDEO = new Set(['mp4', 'mov', 'm4v', 'webm'])
const AUDIO = new Set(['mp3', 'wav', 'm4a', 'ogg'])
const ACTIVO = new Set(['html', 'htm', 'xhtml', 'svg', 'xml'])

export type TipoVisor = 'imagen' | 'video' | 'audio' | 'activo' | 'documento'

/** Cómo se pinta un archivo según su nombre. `activo` = HTML/SVG: iframe con sandbox y sin navegar la ventana de arriba. */
export function tipoVisor(nombre: string): TipoVisor {
  const ext = extensionDe(nombre)
  if (IMAGEN.has(ext)) return 'imagen'
  if (VIDEO.has(ext)) return 'video'
  if (AUDIO.has(ext)) return 'audio'
  if (ACTIVO.has(ext)) return 'activo'
  return 'documento'
}

/** Sin `allow-same-origin` ni `allow-top-navigation`: ni toca la app ni puede sacar a la ventana del visor. */
export const SANDBOX_VISOR = 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals'

export function VisorArchivo({ url, nombre, descarga, onClose }: { url: string; nombre: string; descarga?: string; onClose: () => void }) {
  const tipo = tipoVisor(nombre)
  const acciones = descarga ? (
    <a
      href={descarga}
      download={nombre}
      rel="noopener noreferrer"
      aria-label={tr('Descargar {nombre}', { nombre })}
      title={tr('Descargar {nombre}', { nombre })}
      className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-xl text-muted hover:text-foreground hover:bg-card-active"
    >
      <Download size={18} aria-hidden />
    </a>
  ) : null

  return (
    <VisorConSalida titulo={nombre} icono={<FileText size={14} aria-hidden className="shrink-0" />} acciones={acciones} onClose={onClose}>
      {tipo === 'imagen' ? (
        <div className="absolute inset-0 flex items-center justify-center p-3 overflow-auto">
          <img src={url} alt={nombre} className="max-w-full max-h-full object-contain" />
        </div>
      ) : tipo === 'video' ? (
        // El reproductor de Arbrain (30 nov 2026, «no tenía barra como en YouTube»): barra para saltar con el dedo, tiempo,
        // velocidad y pantalla completa nativa que gira a horizontal. Llena la caja del visor; un horizontal se ve completo.
        <Suspense fallback={null}><VisorVideo versiones={[{ ruta: url, archivo: nombre, url, descarga }]} clave={url} llenar /></Suspense>
      ) : tipo === 'audio' ? (
        <div className="absolute inset-0 flex items-center justify-center p-6"><audio src={url} controls className="w-full max-w-md" /></div>
      ) : (
        <iframe
          src={url}
          title={nombre}
          data-testid="visor-archivo-iframe"
          sandbox={tipo === 'activo' ? SANDBOX_VISOR : undefined}
          className="absolute inset-0 w-full h-full border-0 bg-white"
        />
      )}
    </VisorConSalida>
  )
}
