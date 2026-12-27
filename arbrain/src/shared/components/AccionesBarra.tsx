'use client'
import { BookOpen, Settings } from 'lucide-react'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { useAjustes } from '@/shared/stores/ajustes-store'
import { useAuth } from '@/hooks/useAuth'
import { canAccessRoute } from '@/lib/permissions'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { ThemeToggle } from '@/shared/components/ThemeToggle'
import { esEdicionCliente } from '@/lib/edicion'
import { tr } from '@/shared/i18n'
import { BotonUso } from '@/features/uso/BotonUso'
import { abrirManualCerebro } from '@/features/cabina/panel/manual-cerebro'

/**
 * Pie de la barra lateral única. Rediseño del 4 oct 2026 (noche): a la izquierda el perfil, que lleva a ajustes
 * (el engrane suelto se fue ahí); a la derecha Manual, Uso (24 nov), avisos con su contador y tema. Igual en escritorio y en el
 * cajón del teléfono; en el teléfono cada blanco mide 44 px.
 */
export function AccionesBarra({ onNavegar, tactil = false }: { onNavegar?: () => void; tactil?: boolean }) {
  const { role, profile, user } = useAuth()
  const libraryOpen = useLayoutStore((s) => s.libraryOpen)
  const nombre = profile?.full_name?.trim().split(/\s+/)[0] || user?.email?.split('@')[0] || ''
  // Sin nombre dado, el perfil local se llama «Tú» (NOMBRE_SIN_DAR): en inglés se pinta «You».
  const inicial = ((nombre && tr(nombre)) || (esEdicionCliente() ? tr('Tú') : 'D')).charAt(0).toUpperCase()
  const enAjustes = useAjustes((s) => s.abierto)
  const perfil = (
    <>
      {profile?.avatar_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={profile.avatar_url} alt="" className={`shrink-0 rounded-full object-cover ring-1 ring-border-subtle ${tactil ? 'size-8' : 'size-7'}`} />
        : <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand/80 to-brand-ink/90 font-semibold text-white ${tactil ? 'size-8 text-[13px]' : 'size-7 text-[length:var(--tam-texto-meta)]'}`} aria-hidden>{inicial}</span>}
      {/* Con la barra angosta (cinco blancos desde «Uso», 24 nov 2026) el nombre se cortaba en «D…»: ahí queda solo la foto. Con
          los cuatro del alumno y el ancho de fábrica quedan 101 px: caben su nombre y «Ajustes» (23 dic 2026). */}
      <span className="hidden min-w-0 flex-1 text-left leading-tight @[6rem]:block" data-nombre-perfil>
        <span className={`block truncate font-medium text-foreground ${tactil ? 'text-[14px]' : 'text-[length:var(--tam-texto-control)]'}`}>{nombre ? tr(nombre) : tr('Ajustes')}</span>
        {nombre && <span className={`block truncate text-muted ${tactil ? 'text-[12px]' : 'text-[length:var(--tam-texto-meta)]'}`}>{tr('Ajustes')}</span>}
      </span>
      {!nombre && <Settings className="size-4 shrink-0 text-muted" aria-hidden />}
    </>
  )
  const clasePerfil = `@container flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 transition-colors hover:bg-foreground/[0.06] focus-visible:outline-2 focus-visible:outline-brand ${tactil ? 'min-h-12' : 'min-h-[var(--tam-icono-boton)]'} ${enAjustes ? 'bg-foreground/[0.06]' : ''}`
  return (
    <div className={`flex items-center gap-0.5 py-1.5 ${tactil ? '[&_.icon-btn-ghost]:size-11' : '[&_.icon-btn-ghost]:size-[var(--tam-icono-boton)]'}`}>
      {canAccessRoute('/settings', role)
        ? <button type="button" onClick={() => { onNavegar?.(); useAjustes.getState().abrir() }} className={clasePerfil} title={tr('Perfil y ajustes (⌘,)')} aria-label={tr('Perfil y ajustes')} aria-haspopup="dialog" aria-expanded={enAjustes}>{perfil}</button>
        : <div className={clasePerfil}>{perfil}</div>}
      {/* Edición cliente: sin biblioteca (su contenido describe la instalación del autor). En su lugar, el mismo libro es su
          Ayuda: el manual interactivo de SU cerebro (23 dic 2026), en el panel junto al chat. */}
      {esEdicionCliente() ? <button
        type="button"
        onClick={() => { onNavegar?.(); abrirManualCerebro() }}
        className={`icon-btn-ghost ${tactil ? 'size-9' : 'size-[var(--tam-icono-boton)]'}`}
        title={tr('Ayuda: cómo funciona tu cerebro')}
        aria-label={tr('Ayuda: cómo funciona tu cerebro')}
        data-ayuda-cerebro
      >
        <BookOpen className="size-[var(--tam-icono)]" />
      </button> : <button
        onClick={() => { useLayoutStore.getState().openLibrary(); onNavegar?.() }}
        className={`icon-btn-ghost ${tactil ? 'size-9' : 'size-[var(--tam-icono-boton)]'} ${libraryOpen ? 'text-primary' : ''}`}
        title="Manual y biblioteca"
        aria-label="Abrir el manual y la biblioteca"
      >
        <BookOpen className="size-[var(--tam-icono)]" />
      </button>}
      {/* Uso (24 nov 2026, referente: Usage de T3 Code): límites de cada suscripción y tokens de subagentes de hoy; ⌘U. */}
      <BotonUso tactil={tactil} />
      {/* Campana única (1 oct): lleva el contador de avisos; el botón del cajón en la cabecera del teléfono lleva un punto. */}
      {!esEdicionCliente() && <NotificationBell compact placement="top" ghost />}
      {/* Tema (dark<->light, ⌘⌥T): lo elegido a mano dura hasta el siguiente cambio de tramo y vuelve a «por hora». */}
      <ThemeToggle compact binary ghost />
    </div>
  )
}
