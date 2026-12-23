'use client'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ImageLightbox } from '@/shared/components/ImageLightbox'
import { Download } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { extensionDe } from '../lib/adjuntos'
import { Explorable, useExplorador, useUltimo } from './Explorar'
import { GraficaChat } from './GraficaChat'
import { tipoVisor } from './VisorArchivo'

const Video = lazy(() => import('@/features/cabina/vistas/visor/VisorVideo').then(m => ({ default: m.VisorVideo })))
const Pdf = lazy(() => import('@/features/cabina/vistas/visor/VisorPdf').then(m => ({ default: m.VisorPdf })))
const Word = lazy(() => import('@/features/cabina/vistas/visor/VisorWord').then(m => ({ default: m.VisorWord })))
const Tabla = lazy(() => import('@/features/cabina/vistas/visor/VisorTabla').then(m => ({ default: m.VisorTabla })))

export function explorable(nombre: string) {
  return ['imagen', 'video'].includes(tipoVisor(nombre)) || ['pdf', 'txt', 'md', 'json', 'csv', 'docx', 'xlsx'].includes(extensionDe(nombre))
}

function Texto({ url }: { url: string }) {
  const [texto, contenido] = useState(tr('Abriendo el documento…'))
  useEffect(() => {
    const abort = new AbortController()
    void fetch(url, { signal: abort.signal }).then(r => {
      if (!r.ok) throw new Error()
      return r.text()
    }).then(contenido).catch(() => { if (!abort.signal.aborted) contenido(tr('No se pudo abrir el documento.')) })
    return () => abort.abort()
  }, [url])
  return <pre>{texto}</pre>
}

// Solo se retiene la última vista externa de la conversación. Los documentos de
// Cabina conservan su propio nodo en el hilo, con su página, edición y reproducción.
export function VistaDelChat() {
  const ultima = useUltimo()
  const activa = useExplorador()?.seleccion === ultima
  const [completa, ampliar] = useState(false)
  const contenedor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!activa) { ampliar(false); contenedor.current?.querySelectorAll('video').forEach(v => v.pause()) }
  }, [activa])
  if (!ultima) return null
  const archivo = ultima.recurso
  const { nombre = tr('Caravana'), url = '', descarga } = archivo ?? {}
  const ext = extensionDe(nombre)
  const props = { url, archivo: nombre, ruta: url, descarga, grande: true }
  return <div ref={contenedor} key={url} hidden={!activa} data-tts-exclude>
    <Explorable externo={activa} titulo={nombre}>
      <Suspense fallback={<p role="status">{tr('Abriendo…')}</p>}>
        {!archivo ? <GraficaChat datos={{ tipo: 'caravana', p: 0.25, q: 0.4 }} /> :
          archivo.imagen || tipoVisor(nombre) === 'imagen' ? <button type="button" className="h-full w-full cursor-zoom-in" aria-label={tr('Ampliar imagen')} onClick={() => ampliar(true)}>
            <img className="h-full w-full object-contain" src={url} alt={nombre} />
          </button> :
          tipoVisor(nombre) === 'video' ? <Video versiones={[{ ruta: url, archivo: nombre, url, descarga }]} clave={url} llenar /> :
          ext === 'pdf' ? <Pdf {...props} /> : ext === 'docx' ? <Word {...props} /> :
          ext === 'csv' || ext === 'xlsx' ? <Tabla {...props} tipo={ext} /> : <Texto url={url} />}
      </Suspense>
      {completa && archivo && <ImageLightbox src={url} alt={nombre} onClose={() => ampliar(false)} />}
      {archivo && (archivo.imagen || ['txt', 'md', 'json'].includes(ext) || tipoVisor(nombre) === 'imagen') && <a href={descarga || url} download={nombre} aria-label={tr('Descargar')} rel="noopener noreferrer" target="_blank"><Download size={18} /></a>}
    </Explorable>
  </div>
}
