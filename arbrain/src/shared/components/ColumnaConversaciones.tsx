'use client'
import { useRef, useState, type ReactNode } from 'react'
import { History, Plus, X } from 'lucide-react'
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
  /** El botón de mostrar/esconder la barra (BotonBarraLateral), a la izquierda de «+ Crear»: en el mismo punto que su
   *  gemelo con la barra cerrada (escritorio) o que el de la cabecera (teléfono). */
  boton?: ReactNode
}

/** «Ver todas las conversaciones» (el reloj junto a «+ Crear») se esconde desde el 15 dic 2026 (Daniel: «el botón que
 *  permite ver las conversaciones a través del tiempo… vamos a ocultarlo»). Su función sigue viva: volver a true lo muestra. */
const MOSTRAR_HISTORIAL = false

/**
 * La barra lateral única (4 oct 2026: las secciones viven como pestañas del panel derecho): arriba «Nuevo chat» y
 * «Ver todas»; debajo Rutinas, Fijadas y los días (RecientesNav); al pie el perfil (lleva a ajustes) con Manual,
 * avisos y tema. Es la columna del escritorio y el cajón del teléfono: un solo componente para los dos.
 * Rediseño premium del 4 oct 2026, 21:08 (Daniel: «nota cómo luce barata la interfaz»): sin «Recientes» como
 * rótulo suelto, encabezados discretos, filas legibles y el pie integrado.
 */
export function ColumnaConversaciones({ onElegir, tactil = false, boton }: Props) {
  const nuevoChat = useNuevoChat()
  const pathname = usePathname()
  const router = useRouter()
  // Escritorio: la escala del chat (--tam-* en globals.css, 11 nov 2026).
  const alto = tactil ? 'min-h-11 text-[15px]' : 'min-h-[var(--tam-fila)] text-[length:var(--tam-texto)]'

  // Buscar por título solo entre las filas ya cargadas. «/» es local a la columna,
  // nunca intercepta el compositor, el atajo del navegador ni los menús en portales.
  const [consulta, filtrar] = useState<string | null>(null)
  const origen = useRef<HTMLElement | null>(null)
  const crear = useRef<HTMLButtonElement>(null)
  const salir = () => {
    filtrar(null)
    requestAnimationFrame(() => (origen.current?.isConnected ? origen.current : crear.current)?.focus())
  }

  const verTodas = () => {
    onElegir?.()
    useLayoutStore.setState({ chatSessionsPanelOpen: true })
    if (pathname !== '/chat') router.push('/chat')
  }

  const arrastre = useLayoutStore(st => st.barraFundida) && !tactil ? '' : undefined
  return (
    <div data-columna-chats className="flex h-full min-h-0 flex-col" aria-keyshortcuts="/"
      onKeyDown={e => {
        const t = e.target as HTMLElement
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing || !e.currentTarget.contains(t)) return
        if (e.key === 'Escape' && consulta !== null && (t.matches('input[type=search],button') || t === e.currentTarget)) {
          e.preventDefault()
          e.stopPropagation()
          salir()
        } else if (e.key === '/' && consulta === null && t.matches('button')) {
          e.preventDefault()
          e.stopPropagation()
          origen.current = t
          filtrar('')
        }
      }}>
      {/* Con el botón de la barra en el teléfono, la fila se alinea con la cabecera (mismo blanco de 44 px): el gemelo cae justo encima del botón de la cabecera. */}
      <div data-fila-conversaciones data-tauri-drag-region={arrastre} className={`shrink-0 ${tactil ? (boton ? 'pb-2 pl-1.5 pr-3 pt-0.5' : 'px-3 pb-2 pt-3') : 'px-3 pb-1.5 pt-3'}`}>
        <div data-tauri-drag-region={arrastre} className={`flex items-center ${boton && tactil ? 'gap-2' : 'gap-1'}`}>
          {boton}
          <button
            type="button"
            ref={crear} data-crear-chat onClick={() => { filtrar(null); onElegir?.(); nuevoChat() }}
            className={`${alto} flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-foreground/[0.05] px-3 font-medium text-foreground transition-colors hover:bg-foreground/[0.08] active:bg-foreground/[0.11] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand`}
            title={tr('Nuevo chat con Levy')}
            aria-label={tr('Crear')}
          >
            {/* «+ Crear» (23 nov 2026, el dueño: «Nuevo chat» no se sentía profesional; el referente es el «Crear» de la
                app de Claude): fila rellena, signo simple, sin el cuadro de color. */}
            <Plus className="size-[18px] shrink-0 text-muted" aria-hidden />
            <span className="truncate">{tr('Crear')}</span>
          </button>
          {MOSTRAR_HISTORIAL && <button
            type="button"
            onClick={verTodas}
            className={`grid shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand ${tactil ? 'size-11' : 'size-[var(--tam-fila)]'}`}
            title={tr('Ver todas las conversaciones')}
            aria-label={tr('Ver todas las conversaciones')}
          >
            <History className="size-[var(--tam-icono)]" aria-hidden />
          </button>}
        </div>
        {/* Loops · Habilidades · Artefactos salieron de aquí (5 nov 2026, el dueño: «me importan las conversaciones. todo va en
            los paneles, como en el taller»): viven en Taller › Rutinas, Taller › Memoria › Habilidades y «+ › Guardadas». */}
        {/* Perro y Casa viven en «Entorno físico», al pie del «+» del panel (27 oct 2026): un solo lugar, sin duplicar. */}
        {consulta !== null && <div className="relative mt-2">
          <input autoFocus type="search" value={consulta} onChange={e => filtrar(e.target.value)}
            aria-label={tr('Filtrar conversaciones recientes')} placeholder={tr('Filtrar por título')}
            onKeyDown={e => {
              if (!consulta.trim() || e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return
              const fila = e.currentTarget.closest('[data-columna-chats]')?.querySelector<HTMLButtonElement>('[data-coincidencias] button.nav-item')
              if (!fila) return
              e.preventDefault()
              if (e.key === 'Enter') fila.click()
              else fila.focus()
            }}
            className="input-field w-full !pr-10 text-sm" />
          <button type="button" onClick={salir} aria-label={tr('Cerrar filtro')}
            className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-lg text-muted"><X size={16} /></button>
        </div>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <RecientesNav consulta={consulta} onElegir={() => { filtrar(null); onElegir?.() }} tactil={tactil} />
      </div>

      <div data-pie-chats
        className={`shrink-0 border-t border-border-subtle px-3 ${tactil ? 'columna-pie-tactil' : ''}`}
        style={tactil ? undefined : { paddingBottom: '0.375rem' }}
      >
        <AccionesBarra onNavegar={onElegir} tactil={tactil} />
      </div>
    </div>
  )
}

