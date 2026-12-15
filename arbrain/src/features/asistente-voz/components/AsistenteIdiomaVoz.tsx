'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Clock, Download, Loader2, RotateCcw, Settings, Volume2 } from 'lucide-react'
import { SelectorIdioma } from '@/features/configuracion/components/SeccionIdioma'
import { dondeAgregarVoz } from '@/features/chat/lib/voz-sistema'
import { abrirPanel, permisosDisponibles } from '@/features/permisos/lib/permisos'
import { tr } from '@/shared/i18n/tr'
import { alternarIdioma, CLAVE_VOLVER_ASISTENTE, conPrincipal, detectaVoces, faltantes, LOCALES_VOZ, nombreLocale, ofreceInstalar, plataformaDeServidor, type EstadoInstalacion, type EstadoLocales, type LocaleVoz, type PreferenciaVoz } from '../lib/asistente'

export type ModoAsistente = 'bienvenida' | 'ajustes'

interface Datos { preferencia: PreferenciaVoz | null; predeterminada: LocaleVoz[]; plataforma: string }

const JSON_POST = { 'Content-Type': 'application/json' }

export async function guardarIdiomasVoz(p: PreferenciaVoz): Promise<string | null> {
  try {
    const r = await fetch('/api/voz-idiomas', { method: 'POST', headers: JSON_POST, body: JSON.stringify(p) })
    if (!r.ok) return (await r.json().catch(() => null) as { error?: string } | null)?.error ?? tr('No pude guardar tus idiomas de voz ({estado}).', { estado: r.status })
  } catch {
    return tr('No pude guardar tus idiomas de voz: el servidor local no respondió.')
  }
  document.documentElement.setAttribute('data-voz', p.idiomas.join(','))
  return null
}

export function AsistenteIdiomaVoz({ modo, onPreferencia, onMasTarde, onListo }: { modo: ModoAsistente; onPreferencia?: (p: PreferenciaVoz) => void; onMasTarde?: () => void; onListo?: () => void }) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [idiomas, setIdiomas] = useState<LocaleVoz[]>([])
  const [deteccion, setDeteccion] = useState<EstadoLocales | null>(null)
  const [detectando, setDetectando] = useState(false)
  const [instalacion, setInstalacion] = useState<EstadoInstalacion>({ estado: 'inactivo' })
  const [error, setError] = useState<string | null>(null)
  const guardado = useRef('')

  useEffect(() => {
    fetch('/api/voz-idiomas', { cache: 'no-store' }).then((r) => r.json()).then((j: Datos & { error?: string }) => {
      if (j.error) { setError(j.error); return }
      setDatos(j)
      if (j.preferencia) guardado.current = JSON.stringify(j.preferencia)
      setIdiomas(j.preferencia?.idiomas.length ? j.preferencia.idiomas : j.predeterminada)
    }).catch(() => setError(tr('No pude hablar con tu Arbrain local. Cierra y vuelve a abrir la app.')))
  }, [])

  const plataforma = datos?.plataforma ?? ''
  const instalable = ofreceInstalar(plataforma)
  const detecta = detectaVoces(plataforma)
  const mac = plataforma === 'darwin'

  const detectar = useCallback(async () => {
    setDetectando(true)
    try {
      const r = await fetch('/api/voz-idiomas/deteccion', { cache: 'no-store' })
      const j = await r.json().catch(() => ({})) as { deteccion?: EstadoLocales | null; instalacion?: EstadoInstalacion; error?: string }
      if (!r.ok) throw new Error(j.error)
      setDeteccion(j.deteccion ?? null)
      if (j.instalacion) setInstalacion(j.instalacion)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : mac ? tr('No pude revisar qué voces tiene tu Mac. Vuelve a intentarlo en un momento.') : tr('No pude revisar qué voces tiene Windows. Vuelve a intentarlo en un momento.'))
    } finally {
      setDetectando(false)
    }
  }, [mac])

  useEffect(() => { if (detecta) void detectar() }, [detecta, detectar])

  const faltan = faltantes(plataforma, deteccion, idiomas)
  const pendiente = faltan.length > 0

  useEffect(() => {
    if (!datos || !idiomas.length) return
    const p: PreferenciaVoz = { idiomas, pendiente }
    onPreferencia?.(p)
    const firma = JSON.stringify(p)
    if (firma === guardado.current) return
    guardado.current = firma
    void guardarIdiomasVoz(p).then((e) => { if (e) setError(e) })
  }, [datos, idiomas, pendiente, onPreferencia])

  useEffect(() => {
    if (instalacion.estado !== 'instalando') return
    const t = setInterval(() => {
      fetch('/api/voz-idiomas/instalar', { cache: 'no-store' }).then((r) => r.json()).then((j: { instalacion?: EstadoInstalacion }) => {
        if (!j.instalacion) return
        setInstalacion(j.instalacion)
        if (j.instalacion.estado !== 'instalando') void detectar()
      }).catch(() => {})
    }, 4000)
    return () => clearInterval(t)
  }, [instalacion.estado, detectar])

  const instalar = async () => {
    setError(null)
    try {
      const r = await fetch('/api/voz-idiomas/instalar', { method: 'POST', headers: JSON_POST, body: JSON.stringify({ idiomas: faltan }) })
      const j = await r.json().catch(() => ({})) as { instalacion?: EstadoInstalacion; nadaQueInstalar?: boolean; error?: string }
      if (!r.ok) { setError(j.error ?? tr('No pude empezar la instalación ({estado}).', { estado: r.status })); return }
      if (j.instalacion) setInstalacion(j.instalacion)
      if (j.nadaQueInstalar) void detectar()
    } catch {
      setError(tr('No pude empezar la instalación: el servidor local no respondió.'))
    }
  }

  const instalando = instalacion.estado === 'instalando'
  const fallo = instalacion.estado === 'fallo' && pendiente ? instalacion : null

  return (
    <div className="grid gap-5 text-left" data-asistente-voz={modo} data-plataforma={plataforma || undefined}>
      <section>
        <h2 className="text-[14px] font-semibold text-foreground/90">{tr('1. Idioma de la app')}</h2>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{tr('Menús, botones, fechas y las respuestas de Levy.')}</p>
        <div className="mt-2 w-full sm:w-64">
          <SelectorIdioma volver={{ alGuardar: () => sessionStorage.setItem(CLAVE_VOLVER_ASISTENTE, modo), destino: modo === 'ajustes' ? '/settings?seccion=idioma' : undefined }} />
        </div>
      </section>

      <section>
        <h2 className="text-[14px] font-semibold text-foreground/90">{tr('2. Voces y lectura de pantalla')}</h2>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{tr('Con qué idiomas te lee Levy en voz alta y lee el texto de tu pantalla. Va aparte del idioma de la app: puedes tener la app en inglés y la voz en español, o varias voces.')}</p>
        <div role="group" aria-label={tr('Idiomas de voz')} className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {LOCALES_VOZ.map((l) => {
            const activo = idiomas.includes(l.id)
            const d = deteccion?.[l.id]
            return (
              <button key={l.id} type="button" role="checkbox" aria-checked={activo} lang={l.id} disabled={!datos || instalando} data-locale={l.id}
                onClick={() => setIdiomas(alternarIdioma(idiomas, l.id))}
                className={`nav-item w-full justify-start ${activo ? 'nav-item-active' : ''} disabled:cursor-wait`}>
                {activo ? <Check className="size-[15px]" aria-hidden /> : <Volume2 className="size-[15px] opacity-60" aria-hidden />}
                <span>{l.nombre}</span>
                {detecta && activo && d &&<span className="ml-auto text-[11px] text-muted">{d.voz && d.ocr ? tr('Instalada') : tr('Falta instalar')}</span>}
              </button>
            )
          })}
        </div>
        {idiomas.length > 1 && (
          <label className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
            {tr('Levy lee con')}
            <select value={idiomas[0]} onChange={(e) => setIdiomas(conPrincipal(idiomas, e.target.value as LocaleVoz))} className="input-field min-h-9 w-auto py-1 text-[13px]">
              {idiomas.map((l) => <option key={l} value={l}>{nombreLocale(l)}</option>)}
            </select>
          </label>
        )}
      </section>

      {datos && (instalable ? (
        <section className="rounded-2xl border border-border-subtle bg-surface/60 p-3.5 text-[12.5px] leading-snug" data-voz-windows aria-live="polite">
          {detectando && !deteccion ? (
            <p className="flex items-center gap-2 text-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> {tr('Revisando qué voces y qué lectura de pantalla tiene Windows…')}</p>
          ) : instalando ? (
            <p className="flex items-center gap-2 text-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> {tr('Instalando en Windows. Acepta la ventana de permiso de administrador; puede tardar unos minutos.')}</p>
          ) : pendiente ? (
            <div>
              {fallo ? <p role="alert" className="text-amber-700 dark:text-amber-300">{fallo.error}</p>
                : <p className="text-foreground/90">{tr('A Windows le falta la voz o la lectura de pantalla de: {lista}. Para instalarla, Windows te pedirá permiso de administrador.', { lista: faltan.map(nombreLocale).join(', ') })}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void instalar()} className="btn-primary min-h-10 !px-3 text-[13px]" data-instalar-voz>
                  {fallo ? <RotateCcw className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />} {fallo ? tr('Reintentar') : tr('Instalar ahora')}
                </button>
                <button type="button" onClick={() => onMasTarde?.()} className="btn-secondary min-h-10 !px-3 text-[13px]" data-mas-tarde-voz>
                  <Clock className="size-4" aria-hidden /> {tr('Más tarde')}
                </button>
              </div>
              <p className="mt-2 text-[11.5px] text-muted">{tr('Con «Más tarde» te queda un aviso en Ajustes › Idioma para retomarlo.')}</p>
            </div>
          ) : deteccion ? (
            <p className="flex items-center gap-2 text-foreground/90"><Check className="size-4 text-success" aria-hidden /> {tr('Windows ya tiene estas voces y su lectura de pantalla.')}</p>
          ) : null}
        </section>
      ) : mac && deteccion ? (
        <section className="rounded-2xl border border-border-subtle bg-surface/60 p-3.5 text-[12.5px] leading-snug" data-voz-mac aria-live="polite">
          {pendiente ? (
            <div>
              <p className="text-foreground/90">{tr('A tu Mac le falta la voz de: {lista}. Agrégala en Ajustes del Sistema › Accesibilidad › Leer y hablar (Contenido hablado en versiones anteriores) › Voz del sistema › Gestionar voces, y vuelve a revisar.', { lista: faltan.map(nombreLocale).join(', ') })}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {permisosDisponibles() && (
                  <button type="button" onClick={() => void abrirPanel('voz_sistema').catch(() => setError(tr('No pude abrir los ajustes de voz de macOS. Ábrelos tú en Ajustes del Sistema › Accesibilidad.')))} className="btn-primary min-h-10 !px-3 text-[13px]" data-abrir-ajustes-voz>
                    <Settings className="size-4" aria-hidden /> {tr('Abrir ajustes de voz')}
                  </button>
                )}
                <button type="button" onClick={() => void detectar()} disabled={detectando} className="btn-secondary min-h-10 !px-3 text-[13px]" data-revisar-voz>
                  <RotateCcw className="size-4" aria-hidden /> {tr('Volver a revisar')}
                </button>
                <button type="button" onClick={() => onMasTarde?.()} className="btn-secondary min-h-10 !px-3 text-[13px]" data-mas-tarde-voz>
                  <Clock className="size-4" aria-hidden /> {tr('Más tarde')}
                </button>
              </div>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-foreground/90"><Check className="size-4 text-success" aria-hidden /> {tr('Tu Mac ya tiene estas voces; la lectura de pantalla viene con macOS.')}</p>
          )}
        </section>
      ) : (
        <p className="rounded-2xl border border-border-subtle bg-surface/60 p-3.5 text-[12.5px] leading-snug text-muted" data-voz-explica>
          {dondeAgregarVoz(plataformaDeServidor(plataforma))} {tr('Tu preferencia queda guardada igual.')}
        </p>
      ))}

      {error && <p role="alert" className="text-xs text-error">{error}</p>}

      {modo === 'ajustes' && onListo && (
        <div className="flex justify-end"><button type="button" onClick={onListo} className="btn-secondary min-h-10 !px-4 text-[13px]">{tr('Listo')}</button></div>
      )}
    </div>
  )
}
