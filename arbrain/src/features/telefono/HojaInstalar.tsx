'use client'
/**
 * Hoja de instalación (3 nov 2026; docs/builds/arbrain-connect-2026-11-03/SPEC.md): la primera vez que la persona entra
 * desde su teléfono (no en la computadora ni ya instalada), le dice en español cómo dejar su Levy en la pantalla de
 * inicio. En Android usa el aviso de instalación del navegador si existe. Se cierra con «Ahora no» y no vuelve en ese
 * teléfono. Desde iOS 17, Safari copia las cookies a la app al agregarla: la sesión entra con ella.
 *
 * 27 nov 2026 (teléfono sin fricción, lógica en ./hoja-instalar.ts): el flujo sigue hasta los avisos. Android pasa a
 * «Activar avisos» en cuanto acepta «Instalar»; en iPhone la hoja aparece en esa fase la primera vez que se abre desde
 * el ícono (Apple no deja pedir el permiso en Safari). Un toque pide el permiso, suscribe este teléfono y manda una prueba.
 */
import { useEffect, useState } from 'react'
import { Bell, CheckCircle2, Download, Loader2, Share, Smartphone, X } from 'lucide-react'
import { esEdicionCliente } from '@/lib/edicion'
import { pasosInstalar, plataformaDe, type Plataforma } from './conectar-ui'
import { activarYProbar, avisosPorOfrecer, CLAVE_AVISOS, CLAVE_INSTALAR, faseInicial, type FaseHoja } from './hoja-instalar'
import { useNotificaciones } from '@/features/notifications/hooks/useNotificaciones'
import { tr } from '@/shared/i18n'

const CLIENTE = esEdicionCliente()

interface EventoInstalar extends Event { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const leer = (k: string) => { try { return localStorage.getItem(k) === '1' } catch { return false } }
const marcar = (k: string) => { try { localStorage.setItem(k, '1') } catch { /* modo privado */ } }

function Hoja({ fase, plataforma, icono, titulo, texto, onCerrar, children }: {
  fase: FaseHoja; plataforma: Plataforma; icono: React.ReactNode; titulo: string; texto: string; onCerrar: () => void; children: React.ReactNode
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" role="dialog" aria-modal="false" aria-labelledby="hoja-instalar-titulo" data-hoja-instalar={plataforma} data-fase={fase}>
      <div className="mx-auto max-w-md rounded-2xl border border-border-subtle bg-background/95 p-4 shadow-2xl backdrop-blur">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand-ink">{icono}</span>
          <div className="min-w-0 flex-1">
            <h2 id="hoja-instalar-titulo" className="text-[15px] font-semibold text-foreground">{titulo}</h2>
            <p className="text-[13px] text-muted">{texto}</p>
          </div>
          <button type="button" className="rounded-lg p-1 text-muted hover:text-foreground" aria-label={tr('Cerrar')} onClick={onCerrar}><X className="size-4" aria-hidden /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Fase «avisos» (y «listo»): un toque activa y manda la prueba. Solo se monta en el teléfono, así que solo ahí consulta. */
function PasoAvisos({ plataforma, onCerrar }: { plataforma: Plataforma; onCerrar: () => void }) {
  const { estado, ocupado, error, activar, enviarPrueba } = useNotificaciones()
  const [prueba, setPrueba] = useState<{ ok: boolean; mensaje: string } | null>(null)
  const [probando, setProbando] = useState(false)
  // Tras el toque la hoja se queda hasta el final (mientras se activa el estado pasa a «activo» o, si lo niegan, a
  // «bloqueado», y sin esto desaparecería a media prueba o se llevaría el error).
  const [tocado, setTocado] = useState(false)

  // Ya activos (o sin forma de activarlos con un toque): no hay nada que ofrecer; si ya están, no se vuelve a consultar.
  useEffect(() => { if (estado === 'activo' && !tocado) marcar(CLAVE_AVISOS) }, [estado, tocado])
  if (!prueba && !tocado && !avisosPorOfrecer(estado)) return null

  const tocar = () => {
    setTocado(true)
    // Sin awaits antes de activar(): iOS solo deja pedir el permiso desde el toque mismo.
    void activarYProbar({ activar, probar: async () => { setProbando(true); try { return await enviarPrueba() } finally { setProbando(false) } } })
      .then((r) => { if (r.fase === 'listo') { marcar(CLAVE_AVISOS); setPrueba(r.prueba) } })
  }

  if (prueba) {
    return (
      <Hoja fase="listo" plataforma={plataforma} icono={<CheckCircle2 className="size-4.5" aria-hidden />} titulo={tr('Avisos activados')} texto={prueba.ok ? tr('Te mandé una de prueba: llega en unos segundos.') : tr(prueba.mensaje)} onCerrar={onCerrar}>
        <p className="mt-3 text-[13px] leading-relaxed text-foreground/90">{tr('Desde ahora Levy te avisa cuando espera tu decisión, cuando una rutina termina y cuando acaba una respuesta larga, aunque la app esté cerrada.')}</p>
        <div className="mt-3 flex"><button type="button" className="btn-primary ml-auto !px-3 !py-1.5 text-[13px]" onClick={onCerrar}>{tr('Listo')}</button></div>
      </Hoja>
    )
  }

  return (
    <Hoja fase="avisos" plataforma={plataforma} icono={<Bell className="size-4.5" aria-hidden />} titulo={tr('Último paso: que Levy te avise')} texto={tr('Un toque y te llegan sus avisos aunque la app esté cerrada. Te mando uno de prueba.')} onCerrar={onCerrar}>
      {error && <p role="alert" className="mt-3 text-[13px] text-error">{tr(error)}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className="btn-primary !px-3 !py-1.5 text-[13px]" disabled={ocupado || probando} onClick={tocar} data-activar-avisos>
          {ocupado || probando ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Bell className="size-3.5" aria-hidden />} {ocupado ? tr('Activando…') : probando ? tr('Enviando la prueba…') : tr('Activar avisos')}
        </button>
        <button type="button" className="ml-auto text-[13px] text-muted hover:text-foreground" onClick={onCerrar}>{tr('Ahora no')}</button>
      </div>
    </Hoja>
  )
}

export function HojaInstalar() {
  const [plataforma, setPlataforma] = useState<Plataforma | null>(null)
  const [fase, setFase] = useState<FaseHoja | null>(null)
  const [aviso, setAviso] = useState<EventoInstalar | null>(null)

  useEffect(() => {
    if (!CLIENTE) return
    const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)
    const instalada = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
    const p = plataformaDe(navigator.userAgent)
    const f = faseInicial({ local, instalada, plataforma: p, vistaInstalar: leer(CLAVE_INSTALAR), vistaAvisos: leer(CLAVE_AVISOS) })
    if (!f) return
    setPlataforma(p)
    setFase(f)
    if (f !== 'instalar') return
    const alAviso = (e: Event) => { e.preventDefault(); setAviso(e as EventoInstalar) }
    // Android: instalada por el menú del navegador (sin nuestro botón) también sigue a los avisos.
    const alInstalar = () => { marcar(CLAVE_INSTALAR); setFase('avisos') }
    window.addEventListener('beforeinstallprompt', alAviso)
    window.addEventListener('appinstalled', alInstalar)
    return () => { window.removeEventListener('beforeinstallprompt', alAviso); window.removeEventListener('appinstalled', alInstalar) }
  }, [])

  if (!plataforma || !fase) return null
  const cerrar = () => { marcar(fase === 'instalar' ? CLAVE_INSTALAR : CLAVE_AVISOS); setFase(null) }

  if (fase !== 'instalar') return <PasoAvisos plataforma={plataforma} onCerrar={cerrar} />

  const instalar = () => {
    if (!aviso) return
    void aviso.prompt()
      .then(() => aviso.userChoice)
      .then((c) => { marcar(CLAVE_INSTALAR); setAviso(null); if (c?.outcome === 'dismissed') setFase(null); else setFase('avisos') })
      .catch(() => { marcar(CLAVE_INSTALAR); setFase(null) })
  }

  return (
    <Hoja fase="instalar" plataforma={plataforma} icono={<Smartphone className="size-4.5" aria-hidden />} titulo={tr('Ponlo en tu pantalla de inicio')} texto={tr('Así abres a tu Levy con un toque, como cualquier app, sin volver a escanear.')} onCerrar={cerrar}>
      <ol className="mt-3 space-y-1.5 text-[13.5px] leading-relaxed text-foreground/90">
        {pasosInstalar(plataforma).map((p, i) => (
          <li key={i} className="flex gap-2"><span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-brand/12 text-[11px] font-semibold text-brand-ink">{i + 1}</span><span>{p}</span></li>
        ))}
      </ol>
      {plataforma === 'ios' && <p className="mt-2 text-[12.5px] text-muted">{tr('Al abrirlo desde el ícono te pido los avisos con un toque.')}</p>}
      <div className="mt-3 flex items-center gap-2">
        {aviso ? (
          <button type="button" className="btn-primary !px-3 !py-1.5 text-[13px]" onClick={instalar}><Download className="size-3.5" aria-hidden /> {tr('Instalar')}</button>
        ) : plataforma === 'ios' ? (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-muted"><Share className="size-3.5" aria-hidden /> {tr('Busca este icono abajo en Safari')}</span>
        ) : null}
        <button type="button" className="ml-auto text-[13px] text-muted hover:text-foreground" onClick={cerrar}>{tr('Ahora no')}</button>
      </div>
    </Hoja>
  )
}
