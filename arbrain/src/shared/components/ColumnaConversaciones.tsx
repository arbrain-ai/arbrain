'use client'
import { History, Plus } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { RecientesNav } from '@/features/chat/components/RecientesNav'
import { useNuevoChat } from '@/shared/hooks/useNuevoChat'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { AccionesBarra } from '@/shared/components/AccionesBarra'
import { tr } from '@/shared/i18n'

interface Props {
  /** Se llama al elegir algo (conversación, «Nuevo chat», «Ver todas»): el cajón del teléfono se cierra con esto. */
  onElegir?: () => void
  /** Teléfono: blancos táctiles de 44 px, texto de 15 px y filas de dos líneas con su hora. */
  tactil?: boolean
}

/**
 * La barra lateral única (4 oct 2026: las secciones viven como pestañas del panel derecho): arriba «Nuevo chat» y
 * «Ver todas»; debajo Rutinas, Fijadas y los días (RecientesNav); al pie el perfil (lleva a ajustes) con Manual,
 * avisos y tema. Es la columna del escritorio y el cajón del teléfono: un solo componente para los dos.
 * Rediseño premium del 4 oct 2026, 21:08 (Daniel: «nota cómo luce barata la interfaz»): sin «Recientes» como
 * rótulo suelto, encabezados discretos, filas legibles y el pie integrado.
 */
export function ColumnaConversaciones({ onElegir, tactil = false }: Props) {
  const nuevoChat = useNuevoChat()
  const pathname = usePathname()
  const router = useRouter()
  // Escritorio: la escala del chat (--tam-* en globals.css, 11 nov 2026).
  const alto = tactil ? 'min-h-11 text-[15px]' : 'min-h-[var(--tam-fila)] text-[length:var(--tam-texto)]'

  const verTodas = () => {
    onElegir?.()
    useLayoutStore.setState({ chatSessionsPanelOpen: true })
    if (pathname !== '/chat') router.push('/chat')
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`shrink-0 px-3 ${tactil ? 'pb-2 pt-3' : 'pb-1.5 pt-3'}`}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => { onElegir?.(); nuevoChat() }}
            className={`${alto} flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-foreground/[0.05] px-3 font-medium text-foreground transition-colors hover:bg-foreground/[0.08] active:bg-foreground/[0.11] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand`}
            title={tr('Nuevo chat con Levy')}
            aria-label={tr('Crear')}
          >
            {/* «+ Crear» (23 nov 2026, el dueño: «Nuevo chat» no se sentía profesional; el referente es el «Crear» de la
                app de Claude): fila rellena, signo simple, sin el cuadro de color. */}
            <Plus className="size-[18px] shrink-0 text-muted" aria-hidden />
            <span className="truncate">{tr('Crear')}</span>
          </button>
          <button
            type="button"
            onClick={verTodas}
            className={`grid shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand ${tactil ? 'size-11' : 'size-[var(--tam-fila)]'}`}
            title={tr('Ver todas las conversaciones')}
            aria-label={tr('Ver todas las conversaciones')}
          >
            <History className="size-[var(--tam-icono)]" aria-hidden />
          </button>
        </div>
        {/* Loops · Habilidades · Artefactos salieron de aquí (5 nov 2026, el dueño: «me importan las conversaciones. todo va en
            los paneles, como en el taller»): viven en Taller › Rutinas, Taller › Memoria › Habilidades y «+ › Guardadas». */}
        {/* Perro y Casa viven en «Entorno físico», al pie del «+» del panel (27 oct 2026): un solo lugar, sin duplicar. */}
        {/* Buscar se quitó (2 oct 2026, el dueño: «ni la uso; si ocupo buscar algo te pregunto a ti por el chat»). */}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <RecientesNav onElegir={onElegir ?? (() => {})} tactil={tactil} />
      </div>

      <div
        className={`shrink-0 border-t border-border-subtle px-3 ${tactil ? 'columna-pie-tactil' : ''}`}
        style={tactil ? undefined : { paddingBottom: '0.375rem' }}
      >
        <AccionesBarra onNavegar={onElegir} tactil={tactil} />
      </div>
    </div>
  )
}

