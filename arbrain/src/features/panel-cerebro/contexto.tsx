'use client'
/**
 * Lo que comparten las piezas del panel del cerebro: abrir una pieza (la cámara vuela a ella), abrir la capa honda (el panel
 * real encima del lienzo), el Modo en vivo, el encuadre de lejos (para el zoom semántico) y los datos vivos. Y `Ir`, el botón
 * a un destino real: un sitio (fuera de la app), una sección de Arbrain, El pulso en una sección, un archivo del cerebro, el
 * Taller o un panel de este lienzo.
 */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { useStore } from '@xyflow/react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { abrirCasa, abrirSeccion } from '@/features/cabina/panel/Secciones'
import { pedirSegmentoTaller } from '@/features/cabina/panel/taller-segmento'
import { abrirEnNavegador } from '@/lib/navegador'
import type { CalendarMode } from '@/features/planning/types'
import { enVista, nivelZoom, visibles, type Caja, type Destino, type Fruto, type Hondo, type IdPieza, type Nivel } from './modelo'
import type { DatosPanel } from './usePanelDatos'
import c from './panel.module.css'

/** Lo que muestra la capa honda: un panel propio, el estante de una rama o el calendario real en una escala. */
export type PedidoHondo = { tipo: Hondo; modo?: CalendarMode } | { tipo: 'estante'; rama: number }

export interface CtxPanel {
  abrirPieza: (id: IdPieza | 'centro' | 'embudo') => void
  hondo: (p: PedidoHondo) => void
  enVivo: boolean
  quieto: boolean
  zEncuadre: number
  datos: DatosPanel
  setFicha: (f: { fruto: Fruto; x: number; y: number } | null) => void
}

export const Ctx = createContext<CtxPanel | null>(null)
export function usePanel(): CtxPanel {
  const v = useContext(Ctx)
  if (!v) throw new Error('Fuera del panel del cerebro')
  return v
}

/** El nivel de detalle según el zoom (relativo al encuadre completo). */
export function useNivel(): Nivel {
  const { zEncuadre } = usePanel()
  return useStore(s => nivelZoom(s.transform[2], zEncuadre))
}

/**
 * ¿Esta parte vive ahora? Solo de cerca (medio o cerca), con la parte a la vista y sin «reducir movimiento». De lejos el
 * panel es una foto quieta; el movimiento vive en el detalle.
 */
export function useVivo(caja: Caja): boolean {
  const { zEncuadre, quieto } = usePanel()
  return useStore(s => !quieto && nivelZoom(s.transform[2], zEncuadre) !== 'lejos' && enVista(caja, s.transform, s.width, s.height))
}

const titulo = (d: Destino) => {
  switch (d.tipo) {
    case 'url': return `Abre ${d.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}`
    case 'vista': return 'Abre su sección en Arbrain'
    case 'negocio': return 'Abre El pulso en esa parte'
    case 'doc': return `Abre ${d.ruta.split('/').pop()}`
    case 'hondo': return 'Lo abre aquí mismo'
    case 'casa': return 'Abre el Taller'
  }
}

export function irA(d: Destino, hondo: CtxPanel['hondo']) {
  switch (d.tipo) {
    case 'url': void abrirEnNavegador(d.url); break
    // Calendario y Objetivos son una sola vista (fijadas.ts la normaliza).
    case 'vista': abrirSeccion({ vista: d.vista }); break
    case 'negocio': abrirSeccion({ vista: 'negocio', seccion: d.seccion }); break
    case 'doc': abrirSeccion({ vista: 'documento', ruta: d.ruta, titulo: d.texto }); break
    case 'hondo': hondo({ tipo: d.hondo }); break
    case 'casa': pedirSegmentoTaller('rutinas'); abrirCasa(d.casa); break
  }
}

/** El botón a un destino real. En Modo en vivo, los privados (dinero, cobros) no existen. */
export function Ir({ d, grande }: { d: Destino; grande?: boolean }) {
  const { hondo, enVivo } = usePanel()
  if (enVivo && d.privado) return null
  const Flecha = d.tipo === 'url' ? ArrowUpRight : ArrowRight
  return <button type="button" className={`${c.ir} ${grande ? c.irGrande : ''} nopan nodrag`} data-tipo={d.tipo} title={titulo(d)}
    onClick={e => { e.stopPropagation(); irA(d, hondo) }} data-testid={`ir-${d.texto}`}>
    {d.texto}<Flecha size={grande ? 20 : 17} strokeWidth={2.4} aria-hidden />
  </button>
}

export function Botones({ ds, alinear = 'izq', grande }: { ds: readonly Destino[]; alinear?: 'izq' | 'der' | 'centro'; grande?: boolean }) {
  const { enVivo } = usePanel()
  const ver = ds.filter(d => !(enVivo && d.privado))
  if (!ver.length) return null
  return <div className={c.botones} data-alinear={alinear}>{ver.map(d => <Ir key={`${d.tipo}-${d.texto}`} d={d} grande={grande} />)}</div>
}

/** El sello de estado de una afirmación (firmado, dicho, abierto…). */
export function Sello({ estado, texto }: { estado: string; texto?: string | null }) {
  const NOMBRE: Record<string, string> = { firmado: 'firmado', dicho: 'dicho', revision: 'en revisión', opera: 'opera', abierto: 'abierto', propuesta: 'propuesta', adoptado: 'adoptado', idea: 'idea' }
  return <span className={c.sello} data-estado={estado}>{texto ? `${NOMBRE[estado] ?? estado} ${texto}` : NOMBRE[estado] ?? estado}</span>
}

/**
 * Una parte del anillo 2 con sus destinos reales. De lejos no se ven (la foto no cambia); de cerca, al pasar el ratón,
 * aparece su ficha hacia el centro con un botón por destino. `lado`: de qué lado del panel vive la parte (la ficha sale
 * hacia el otro).
 */
export function ConDestinos({ ds, lado, titulo = 'Ir a', children }: { ds: readonly Destino[]; lado: 'izq' | 'der'; titulo?: string; children: ReactNode }) {
  const { enVivo } = usePanel()
  const nivel = useNivel()
  const [ver, setVer] = useState(false)
  const lista = visibles(ds, enVivo)
  const abierta = ver && nivel !== 'lejos' && lista.length > 0
  return <div className={c.conDestinos} onMouseEnter={() => setVer(true)} onMouseLeave={() => setVer(false)} data-ficha-abierta={abierta || undefined}>
    {children}
    {abierta && <div className={`${c.destinosFicha} nopan`} data-lado={lado} data-testid="ficha-destinos">
      <p>{titulo}</p>
      {lista.map(d => <Ir key={`${d.tipo}-${d.texto}`} d={d} />)}
    </div>}
  </div>
}
