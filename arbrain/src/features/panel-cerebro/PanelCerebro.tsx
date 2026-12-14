'use client'
/**
 * El panel del cerebro (30 nov 2026): Tu negocio entero desde afuera, en un solo lienzo. Sustituye a «Tu negocio · El pulso»
 * (El pulso y el lienzo completo pasan a ser uno: su titular y su embudo viven al centro) y deja al cerebro vivo como
 * favorito apagado. Sobre el motor del grafo de Tu negocio (React Flow), en anillos:
 *
 *  · Centro: el foco (videos de la semana y del mes, el MRR hacia la meta y el siguiente «Grabar»), el vehículo de punta a
 *    punta con su cuello (lo único que late de lejos) y el titular de lo que duele.
 *  · Anillo 1: siete piezas (Mi para qué, Mis principios, Mi tiempo, Arquitectura de Marketing, Números, Cuerpo, Dinero).
 *  · Anillo 2: lo de cada pieza desplegado y legible de lejos.
 *  · Afuera: el árbol del conocimiento abrazándolo todo.
 *
 * De lejos es una foto quieta, simétrica y completa sin clic. Al acercarse (rueda, pellizco, botones o clic en una pieza)
 * aparece el detalle y viven solo los mecanismos con razón: el sol y sus ondas, el embudo y el reloj de arena, la savia del
 * árbol. Clic = ir más hondo (la cámara vuela) o abrir el panel o sitio real. Modo en vivo oculta dinero y cifras sensibles.
 */
import {
  Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, useStore, type Node, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Maximize, Minus, Plus, Radio, Settings2 } from 'lucide-react'
import { useDirecto } from '@/shared/stores/modo-directo-store'
import { LLAVE_CEREBRO_VIVO, LLAVE_EN_VIVO, LLAVE_PANEL_ANTERIOR, ponerAjuste, useAjuste } from '@/features/sistema-nervioso/ajustes'
import { BLOQUE, encuadreDe, MUNDO, nivelZoom, PIEZAS, R_ORBE, TITULAR, zoomPara, type Caja, type Fruto, type IdBloque, type IdPieza } from './modelo'
import { Ctx, type CtxPanel, type PedidoHondo } from './contexto'
import { usePanelDatos } from './usePanelDatos'
import { Arbol } from './Arbol'
import { Embudo, EMBUDO_NODO, Foco, FOCO_NODO, Titular } from './Centro'
import { Cuerpo, Dinero, Juego, Marketing, Meta, Nervios, NERVIOS_NODO, Numeros, Orbe, Principios, Sol, SOL_NODO, Tiempo } from './Piezas'
import { Hondo } from './Hondo'
import c from './panel.module.css'

const Asas = () => <>
  <Handle type="target" position={Position.Top} className={c.asa} isConnectable={false} />
  <Handle type="source" position={Position.Bottom} className={c.asa} isConnectable={false} />
</>

/** Cada nodo es una pieza fija del mundo: no se arrastra ni se selecciona; sus botones recuperan los clics. */
const envolver = (C: ComponentType) => function Nodo(_: NodeProps) { return <><Asas /><C /></> }
const BLOQUES: Record<IdBloque, ComponentType> = { juego: Juego, meta: Meta, principios: Principios, calendario: Tiempo, marketing: Marketing, numeros: Numeros, cuerpo: Cuerpo, dinero: Dinero }
const TIPOS = {
  arbol: envolver(Arbol), nervios: envolver(Nervios), sol: envolver(Sol), foco: envolver(Foco), embudo: envolver(Embudo), titular: envolver(Titular),
  orbe: function NodoOrbe({ data }: NodeProps<Node<{ id: IdPieza }>>) { return <><Asas /><Orbe data={data} /></> },
  ...Object.fromEntries(Object.entries(BLOQUES).map(([k, C]) => [`bloque-${k}`, envolver(C)])),
}

const fijo = { draggable: false, selectable: false, focusable: false, connectable: false } as const
const nodo = (id: string, type: string, x: number, y: number, w: number, h: number, zIndex: number, extra: Partial<Node> = {}): Node =>
  ({ id, type, position: { x, y }, width: w, height: h, data: {}, zIndex, ...fijo, ...extra })

/** El mundo: siempre el mismo (la geometría vive en modelo.ts); los datos llegan por contexto. */
const NODOS: Node[] = [
  nodo('arbol', 'arbol', 0, 0, MUNDO.w, MUNDO.h, 0, { style: { pointerEvents: 'none' } }),
  nodo('nervios', 'nervios', NERVIOS_NODO.x, NERVIOS_NODO.y, NERVIOS_NODO.w, NERVIOS_NODO.h, 1, { style: { pointerEvents: 'none' } }),
  nodo('sol', 'sol', SOL_NODO.x, SOL_NODO.y, SOL_NODO.w, SOL_NODO.h, 1, { style: { pointerEvents: 'none' } }),
  ...(Object.keys(BLOQUE) as IdBloque[]).map(k => nodo(`bloque-${k}`, `bloque-${k}`, BLOQUE[k].x, BLOQUE[k].y, BLOQUE[k].w, BLOQUE[k].h, 2)),
  nodo('embudo', 'embudo', EMBUDO_NODO.x, EMBUDO_NODO.y, EMBUDO_NODO.w, EMBUDO_NODO.h, 2),
  nodo('titular', 'titular', TITULAR.x, TITULAR.y, TITULAR.w, TITULAR.h, 3),
  nodo('foco', 'foco', FOCO_NODO.x, FOCO_NODO.y, FOCO_NODO.w, FOCO_NODO.h, 4),
  ...PIEZAS.map(p => nodo(`orbe-${p.id}`, 'orbe', p.x, p.y, R_ORBE * 2, R_ORBE * 2, 5, { data: { id: p.id } })),
]

function useReducirMovimiento() {
  const [r, setR] = useState(false)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    const f = () => setR(m.matches); f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return r
}

export function PanelCerebro({ grande }: { grande?: boolean }) {
  return <ReactFlowProvider><Lienzo grande={grande} /></ReactFlowProvider>
}

function Lienzo({ grande }: { grande?: boolean }) {
  const directo = useDirecto()
  const enVivoLocal = useAjuste(LLAVE_EN_VIVO)
  const enVivo = enVivoLocal || directo
  const quieto = useReducirMovimiento()
  const datos = usePanelDatos({ enVivo, directo })
  const rf = useReactFlow()
  const raiz = useRef<HTMLDivElement>(null)
  const [hondo, setHondo] = useState<PedidoHondo | null>(null)
  const [ajustes, setAjustes] = useState(false)
  const [ficha, setFicha] = useState<{ fruto: Fruto; x: number; y: number } | null>(null)
  const ancho = useStore(s => s.width), alto = useStore(s => s.height)
  // El encuadre de lejos: el mundo entero, calculado (la geometría es fija).
  const zEncuadre = ancho && alto ? Math.min(ancho / MUNDO.w, alto / MUNDO.h) * 0.985 : 0.4
  const nivel = useStore(s => nivelZoom(s.transform[2], zEncuadre))

  const encuadrar = useCallback((duracion = quieto ? 0 : 700) => {
    if (!ancho || !alto) return
    void rf.setViewport({ x: ancho / 2, y: alto / 2, zoom: zEncuadre }, { duration: duracion })
  }, [rf, ancho, alto, zEncuadre, quieto])
  // Al abrir y si cambia el tamaño (otro monitor, el panel), se vuelve a encuadrar.
  useEffect(() => { if (ancho && alto && !hondo) encuadrar(0) }, [ancho, alto]) // eslint-disable-line react-hooks/exhaustive-deps

  const volarA = useCallback((cj: Caja) => {
    if (!ancho || !alto) return
    const zoom = Math.min(zEncuadre * 2.8, zoomPara(cj, ancho, alto, 0.82))
    void rf.setCenter(cj.x, cj.y, { zoom, duration: quieto ? 0 : 720 })
  }, [rf, ancho, alto, zEncuadre, quieto])

  const abrirPieza = useCallback((id: IdPieza | 'centro' | 'embudo') => {
    setAjustes(false)
    if (id === 'centro') volarA({ x: 0, y: 90, w: 1500, h: 1000 })
    else if (id === 'embudo') volarA({ x: 0, y: 330, w: 1350, h: 560 })
    else volarA(encuadreDe(id))
  }, [volarA])

  const abrirHondo = useCallback((p: PedidoHondo) => { setAjustes(false); setFicha(null); setHondo(p) }, [])
  // Escape: cierra la capa honda o los ajustes; si no hay nada abierto, vuelve a la foto completa.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (ajustes) setAjustes(false)
      else if (hondo) setHondo(null)
      else encuadrar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [ajustes, hondo, encuadrar])
  // En Modo en vivo, Finanzas no se abre.
  useEffect(() => { if (enVivo && hondo?.tipo === 'finanzas') setHondo(null) }, [enVivo, hondo])

  const ctx = useMemo<CtxPanel>(() => ({ abrirPieza, hondo: abrirHondo, enVivo, quieto, zEncuadre, datos, setFicha }), [abrirPieza, abrirHondo, enVivo, quieto, zEncuadre, datos])
  const fecha = new Date(`${datos.hoy}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

  return <Ctx.Provider value={ctx}>
    <div ref={raiz} className={`${c.panel} ${grande ? c.grande : ''}`} data-nivel={nivel} data-en-vivo={enVivo || undefined} data-testid="panel-cerebro">
      <div className={c.luz} aria-hidden />
      <ReactFlow
        nodes={NODOS} edges={[]} nodeTypes={TIPOS} nodeOrigin={[0.5, 0.5]}
        minZoom={0.12} maxZoom={3} defaultViewport={{ x: 0, y: 0, zoom: 0.4 }}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }} aria-label="El panel del cerebro"
      />

      <h3 className={c.soloLector}>El panel del cerebro: tu negocio desde afuera, {fecha}{enVivo ? ', Modo en vivo' : ''}</h3>
      {datos.errorPanel && <p className={c.aviso}>No se pudo leer el panel: {datos.errorPanel}</p>}
      {datos.r && datos.r.errores.length > 0 && <p className={c.aviso} data-testid="panel-errores">{datos.r.errores.join(' ')}</p>}
      {enVivo && <p className={c.enVivoChip}><Radio size={13} aria-hidden />Modo en vivo</p>}

      <div className={c.esquina}>
        <div className={c.zoom} role="group" aria-label="Cámara">
          <button type="button" className={c.boton} aria-label="Acercar" onClick={() => void rf.zoomIn({ duration: quieto ? 0 : 260 })}><Plus size={16} aria-hidden /></button>
          <button type="button" className={c.boton} aria-label="Alejar" onClick={() => void rf.zoomOut({ duration: quieto ? 0 : 260 })}><Minus size={16} aria-hidden /></button>
          <button type="button" className={c.boton} aria-label="Ver todo el panel" onClick={() => encuadrar()} data-testid="ver-todo"><Maximize size={15} aria-hidden /></button>
        </div>
        <button type="button" className={c.boton} aria-label="Ajustes del panel" aria-expanded={ajustes} aria-haspopup="dialog" onClick={() => setAjustes(v => !v)} data-testid="panel-ajustes"><Settings2 size={17} aria-hidden /></button>
        {ajustes && <div className={c.ajustes} role="dialog" aria-label="Ajustes del panel" data-testid="panel-ajustes-menu">
          <button type="button" role="switch" aria-checked={enVivo} disabled={directo} className={c.opcion} onClick={() => ponerAjuste(LLAVE_EN_VIVO, !enVivo)} data-testid="modo-en-vivo">
            <span><b>Modo en vivo</b><small>{directo ? 'Prendido por el modo directo de la app.' : 'Para enseñarlo en YouTube o a tus alumnos: oculta dinero, MRR, cobros y métricas sensibles.'}</small></span>
            <span className={c.palanca} aria-hidden><i /></span>
          </button>
          <button type="button" className={c.opcion} onClick={() => { ponerAjuste(LLAVE_CEREBRO_VIVO, true); setAjustes(false) }} data-testid="ver-cerebro-vivo">
            <span><b>Ver el cerebro vivo</b><small>El sistema nervioso con sus neuronas (favorito). Se vuelve aquí desde sus ajustes.</small></span>
          </button>
          <button type="button" className={c.opcion} onClick={() => { ponerAjuste(LLAVE_PANEL_ANTERIOR, true); setAjustes(false) }} data-testid="ver-panel-anterior">
            <span><b>Ver El pulso como estaba</b><small>El panel anterior de Tu negocio, con «Volver».</small></span>
          </button>
        </div>}
      </div>

      <p className={c.leyenda} aria-label="Cómo leer el panel" data-nivel={nivel}>
        <span><i data-l="estudia" aria-hidden />árbol en oro: lo que estudias</span>
        <span><i data-l="en-levy" aria-hidden />tenue: lo guarda tu cerebro artificial</span>
        <span><i data-l="podado" aria-hidden />punteado: podado por ahora</span>
        <span><i data-l="cuello" aria-hidden />el cuello late</span>
        <span><i data-l="duele" aria-hidden />rojo: lo que duele</span>
        <em>{nivel === 'lejos' ? 'Clic en una pieza para acercarte' : 'Pasa el ratón: a dónde lleva · clic: su panel real · Esc: la foto completa'}</em>
      </p>

      {ficha && !hondo && <Ficha f={ficha} raiz={raiz.current} />}
      {hondo && <Hondo pedido={hondo} cerrar={() => setHondo(null)} />}
    </div>
  </Ctx.Provider>
}

const ESTADO_FRUTO: Record<Fruto['estado'], string> = { estudia: 'lo estudias ahora', 'en-levy': 'lo guarda tu cerebro artificial', mapa: 'parte del mapa', podado: 'podado por este periodo' }

function Ficha({ f, raiz }: { f: { fruto: Fruto; x: number; y: number }; raiz: HTMLDivElement | null }) {
  const r = raiz?.getBoundingClientRect()
  if (!r) return null
  const x = f.x - r.left, y = f.y - r.top
  const derecha = x > r.width / 2
  return <div className={c.ficha} role="tooltip" data-testid="ficha-fruto"
    style={{ left: derecha ? undefined : x + 22, right: derecha ? r.width - x + 22 : undefined, top: Math.min(Math.max(12, y - 30), r.height - 170) }}>
    <p>{ESTADO_FRUTO[f.fruto.estado]}{f.fruto.firma === 'lectura' ? ' · lectura de Levy' : ''}</p>
    <b>{f.fruto.nombre}</b>
    {f.fruto.nota && <span>{f.fruto.nota}</span>}
    <small>Rama {f.fruto.rama} · clic: los libros de su estante</small>
  </div>
}

