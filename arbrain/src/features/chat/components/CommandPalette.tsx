'use client'
import { tr } from '@/shared/i18n'
import { Fragment, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import {
  Trash2, Minimize2, Activity, CheckSquare, Bot, BarChart2, HelpCircle, Cpu,
  Sparkles, Brain, Plug, ListTodo, Gauge, Zap, Network, Coins, Target, Repeat,
  SlidersHorizontal, Terminal, Puzzle, Users, Square, GitFork, ScanSearch, Undo2,
  type LucideIcon,
} from 'lucide-react'
import { ETIQUETA_SECCION, etiquetaDisponibilidad, type ComandoCatalogo, type SeccionComando } from '../lib/command-catalog'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import s from './comandos.module.css'
import { Hilo } from './CompactSeparator'

interface IconoDef { icon: LucideIcon; iconClass: string }

// Iconos de los comandos de siempre; el resto usa el genérico de su sección.
const ICONOS: Record<string, IconoDef> = {
  '/clear':   { icon: Trash2,      iconClass: 'bg-red-500/15 text-red-400' },
  '/compact': { icon: Minimize2,   iconClass: 'bg-brand/10 text-brand-ink' },
  '/status':  { icon: Activity,    iconClass: 'bg-emerald-500/15 text-emerald-400' },
  '/skills':  { icon: Sparkles,    iconClass: 'bg-pink-500/15 text-pink-400' },
  '/memory':  { icon: Brain,       iconClass: 'bg-fuchsia-500/15 text-fuchsia-400' },
  '/mcp':     { icon: Plug,        iconClass: 'bg-teal-500/15 text-teal-400' },
  '/todos':   { icon: ListTodo,    iconClass: 'bg-lime-500/15 text-lime-400' },
  '/tasks':   { icon: CheckSquare, iconClass: 'bg-blue-500/15 text-blue-400' },
  '/agents':  { icon: Bot,         iconClass: 'bg-violet-500/15 text-violet-400' },
  '/context': { icon: BarChart2,   iconClass: 'bg-amber-500/15 text-amber-400' },
  '/model':   { icon: Cpu,         iconClass: 'bg-cyan-500/15 text-cyan-400' },
  '/effort':  { icon: Gauge,       iconClass: 'bg-amber-500/15 text-amber-400' },
  '/fast':    { icon: Zap,         iconClass: 'bg-yellow-500/15 text-yellow-400' },
  '/ultracode': { icon: Network,   iconClass: 'bg-violet-500/15 text-violet-400' },
  '/usage':   { icon: Coins,       iconClass: 'bg-emerald-500/15 text-emerald-400' },
  '/help':    { icon: HelpCircle,  iconClass: 'bg-card-active text-muted' },
  '/goal':    { icon: Target,      iconClass: 'bg-rose-500/15 text-rose-400' },
  '/loop':    { icon: Repeat,      iconClass: 'bg-indigo-500/15 text-indigo-400' },
  '/stop':    { icon: Square,      iconClass: 'bg-red-500/15 text-red-400' },
  '/fork':    { icon: GitFork,     iconClass: 'bg-sky-500/15 text-sky-400' },
  '/review':  { icon: ScanSearch,  iconClass: 'bg-emerald-500/15 text-emerald-400' },
  '/rewind':  { icon: Undo2,       iconClass: 'bg-amber-500/15 text-amber-400' },
}

const ICONO_SECCION: Record<SeccionComando, IconoDef> = {
  modos:   { icon: SlidersHorizontal, iconClass: 'bg-sky-500/15 text-sky-400' },
  arbrain: { icon: Sparkles,          iconClass: 'bg-card-active text-muted' },
  nativos: { icon: Terminal,          iconClass: 'bg-orange-500/15 text-orange-400' },
  skills:  { icon: Puzzle,            iconClass: 'bg-pink-500/15 text-pink-400' },
  agentes: { icon: Users,             iconClass: 'bg-violet-500/15 text-violet-400' },
}

export function iconoDeComando(c: Pick<ComandoCatalogo, 'name' | 'section'>): IconoDef {
  return ICONOS[c.name] ?? ICONO_SECCION[c.section]
}

interface Props {
  /** Ya filtrados con `filtrarComandos`: el mismo arreglo que usa el teclado. */
  comandos: ComandoCatalogo[]
  listaId: string
  filtrando: boolean
  selectedIndex: number
  onSelect: (cmd: string) => void
  onClose: () => void
  /** La caja de escribir: la paleta toma su ancho y se pega a su borde (1 nov 2026, primitiva de la barra). */
  ancla?: RefObject<HTMLElement | null>
}

export function CommandPalette({ listaId, filtrando, comandos, selectedIndex, onSelect, onClose, ancla }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  // Close on click outside
  useEffect(() => {
    const handler = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', handler)
    return () => document.removeEventListener('pointerdown', handler)
  }, [onClose])

  // Desplazar únicamente la lista. scrollIntoView también mueve los antecesores.
  useLayoutEffect(() => {
    const lista = listRef.current
    const opcion = lista?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!lista || !opcion) return
    if (!selectedIndex) { lista.scrollTop = 0; return }
    const y = opcion.offsetTop
    if (y < lista.scrollTop || opcion.offsetHeight > lista.clientHeight) lista.scrollTop = y
    else if (y + opcion.offsetHeight > lista.scrollTop + lista.clientHeight)
      lista.scrollTop = Math.max(y + opcion.offsetHeight - lista.clientHeight, 0)
  }, [selectedIndex, comandos, filtrando])

  const conteo = new Map<SeccionComando, number>()
  for (const c of comandos) conteo.set(c.section, (conteo.get(c.section) ?? 0) + 1)

  return (
    // Sin hoja en el teléfono: se escribe con la paleta abierta y la hoja taparía la caja.
    <PopoverAnclado
      ancla={ancla}
      panelRef={ref}
      ancho="ancla"
      altoMax={filtrando ? 144 : 344}
      hojaEnMovil={false}
      data-paleta-comandos
      data-filtrando={filtrando || undefined}
      className={s.panel}
    >
      {!filtrando && <div className={s.cabecera}>
        <span>{tr('Comandos')} · {comandos.length}</span>
        <span className="hidden sm:block">↑↓ · Tab/Enter · Esc</span>
      </div>}
      <ul ref={listRef} id={listaId} role="listbox" aria-label={tr('Comandos de Levy')}
        data-popover-scroll className={s.lista}>
        {!comandos.length && <li role="presentation" className={s.vacio}><span role="status">{tr('Sin coincidencias')}</span></li>}
        {comandos.map((cmd, i) => {
          const { icon: Icon } = iconoDeComando(cmd)
          const active = i === selectedIndex
          const primero = i === 0 || comandos[i - 1].section !== cmd.section
          const etiqueta = etiquetaDisponibilidad(cmd.disponibilidad)
          const nota = cmd.disponibilidad?.nota
          return (
            <Fragment key={cmd.name}>
              {!filtrando && primero && <li role="presentation" className={s.seccion}>
                {ETIQUETA_SECCION[cmd.section]} · {conteo.get(cmd.section)}
              </li>}
              <li data-cmd role="option" id={`${listaId}-${i}`} aria-selected={active}
                title={nota ? tr(nota) : undefined}
                onMouseDown={e => e.preventDefault()} onClick={() => onSelect(cmd.name)}>
                <span data-icono-comando className={s.icono} aria-hidden>
                  {cmd.name === '/compact' ? <Hilo /> : <Icon size={16} strokeWidth={1.75} />}
                </span>
                <span className={s.texto}>
                  <span className={s.nombre}>
                    <strong className="truncate">{cmd.name}</strong>
                    {cmd.argumentHint && <span className="truncate">{tr(cmd.argumentHint)}</span>}
                    {etiqueta && <span className="shrink-0" data-disponibilidad={cmd.disponibilidad?.soporte}>{etiqueta}</span>}
                  </span>
                  {cmd.description && <span className="truncate">{cmd.name === '/compact' ? tr('Resume el contexto para seguir en este hilo') : tr(cmd.description)}</span>}
                  {etiqueta && active && nota && <span className={s.nota}>{tr(nota)}</span>}
                </span>
                {active && <kbd aria-hidden className={s.tecla}>↵</kbd>}
                <span className="sr-only">{ETIQUETA_SECCION[cmd.section]}</span>
              </li>
            </Fragment>
          )
        })}
      </ul>
    </PopoverAnclado>
  )
}
