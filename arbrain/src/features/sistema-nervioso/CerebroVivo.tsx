'use client'
/**
 * Sistema nervioso del cerebro (30 nov 2026). Firmado por el dueño el 30 nov 06:19: «sí de acuerdo, confío en ti y en tu
 * criterio». La página de nueve cajas iguales del lienzo le pareció «muy cuadrada»: un tablero, no un sistema. Esto es un
 * cerebro que se recorre como un mapa, sobre el mismo motor del grafo de «Tu negocio» (React Flow):
 *
 *  · De lejos: siete órganos, sus nervios y tres números en el núcleo (videos de la semana, del mes y el MRR de la meta).
 *  · Al acercar (rueda, pellizco o los botones): cada órgano enseña su número y su estado; más cerca, su detalle.
 *  · Clic en un órgano: la cámara vuela a él y lo abre ahí mismo como panel vivo (las vistas de siempre: calendario, Salud,
 *    Finanzas, BI, Estrategia, Contenido, el marcador del canal), sin duplicar un solo dato.
 *  · Vivo: cada órgano brilla si su dato es reciente, se entibia si se hizo viejo y se apaga si nadie lo alimenta. Por los
 *    nervios viajan pulsos que salen solo de órganos vivos.
 *  · Ajustes: «Modo en vivo» oculta Dinero y vela las cifras sensibles; el panel anterior de Tu negocio sigue a un clic.
 * Modelo puro en ./modelo.ts; las señales en ./useSenales.ts; los paneles en ./PanelOrgano.tsx.
 */
import {
  Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, useStore,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Maximize, Minus, Plus, Radio, Settings2 } from 'lucide-react'
import { useDirecto } from '@/shared/stores/modo-directo-store'
import { etiquetaDia } from '@/features/cabina/model'
import { conexionesVisibles, hace, nivelZoom, ORGANO, organosVisibles, trazoNervio, type Brillo, type Conexion, type DefOrgano, type IdOrgano, type Nivel } from './modelo'
import { LLAVE_CEREBRO_VIVO, LLAVE_EN_VIVO, LLAVE_PANEL_ANTERIOR, ponerAjuste, useAjuste } from './ajustes'
import { useSenales, type Nucleo, type Senal } from './useSenales'
import { acomodarCampos, malla, munon, OVALO, sinapsis, type NeuronaCampo } from './campos'
import { PanelOrgano } from './PanelOrgano'
import { ICONO_ORGANO } from './iconos'
import c from './cerebro.module.css'


/** Radios en unidades del lienzo: el núcleo y cada órgano (los nervios nacen en su borde). */
const R_NUCLEO = 205
const R_ORGANO = 84
const radio = (id: IdOrgano) => (id === 'foco' ? R_NUCLEO : R_ORGANO)
const ZOOM_ABIERTO = 1.55
/** La red: el óvalo de las neuronas con aire para sus nombres y los rótulos de los dos hemisferios. */
const RED = { w: 2440, h: 1420, cx: -70, cy: -40 }
const MALLA = malla()

type NodoOrgano = Node<{ def: DefOrgano; senal: Senal }, 'organo'>
type NodoNucleo = Node<{ senal: Senal; nucleo: Nucleo }, 'nucleo'>
type NodoRed = Node<{ neuronas: NeuronaCampo[]; periodo: string | null; vivos: string; hoy: string; enVivo: boolean }, 'red'>
type AristaNervio = Edge<{ con: Conexion; brillo: Brillo }, 'nervio'>

const Ctx = createContext<{ abrir: (id: IdOrgano) => void; abierto: IdOrgano | null; quieto: boolean; ahora: number; setCampo: (n: NeuronaCampo | null) => void }>({ abrir: () => {}, abierto: null, quieto: false, ahora: 0, setCampo: () => {} })

const useNivel = (): Nivel => useStore(s => nivelZoom(s.transform[2]))

/** Las asas: una sola al centro (los nervios se dibujan por su cuenta desde `modelo.ts`; React Flow solo necesita saber que existen). */
function Asas() {
  return <>
    <Handle type="target" position={Position.Top} className={c.asa} isConnectable={false} />
    <Handle type="source" position={Position.Bottom} className={c.asa} isConnectable={false} />
  </>
}

/** Las dendritas de un núcleo: ramas cortas que salen del orbe y se bifurcan (deterministas por órgano). */
const DENDRITAS = new Map<IdOrgano, string[]>()
function dendritasDe(id: IdOrgano): string[] {
  const ya = DENDRITAS.get(id); if (ya) return ya
  let s = [...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)
  const azar = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }
  const out: string[] = []
  const n = 7
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + azar() * 0.5
    const r0 = 86, r1 = 128 + azar() * 30
    const p = (r: number, ang: number) => `${(Math.cos(ang) * r).toFixed(1)} ${(Math.sin(ang) * r).toFixed(1)}`
    const ramas = 0.22 + azar() * 0.12
    out.push(`M ${p(r0, a)} Q ${p((r0 + r1) / 2, a + 0.08)} ${p(r1, a)} M ${p(r1 - 14, a + 0.02)} L ${p(r1 + 14, a + ramas)} M ${p(r1 - 14, a + 0.02)} L ${p(r1 + 10, a - ramas)}`)
  }
  DENDRITAS.set(id, out)
  return out
}

const PALABRA: Record<Brillo, string> = { vivo: 'dato reciente', tibio: 'dato viejo', apagado: 'nadie lo alimenta', leyendo: 'leyendo', oculto: 'oculto en vivo' }

function VistaOrgano({ data }: NodeProps<NodoOrgano>) {
  const { def, senal } = data
  const { abrir, abierto, ahora } = useContext(Ctx)
  const nivel = useNivel()
  const Icono = ICONO_ORGANO[def.id]
  const cuando = hace(senal.cuando, ahora)
  return <div className={c.organo} data-acento={def.acento} data-brillo={senal.brillo} data-nivel={nivel} data-abierto={abierto === def.id || undefined}
    data-testid={`organo-${def.id}`} style={{ '--fase': `${(def.x * 7 + def.y * 3) % 2400}ms` } as CSSProperties}>
    <Asas />
    <svg className={c.dendritas} viewBox="-180 -180 360 360" aria-hidden>{dendritasDe(def.id).map((d, i) => <path key={i} d={d} />)}</svg>
    <button type="button" className={c.orbe} onClick={() => abrir(def.id)}
      aria-label={`${def.nombre}: ${senal.estado}. ${PALABRA[senal.brillo]}${cuando ? `, ${cuando}` : ''}. Abrir`}>
      <span className={c.aura} aria-hidden />
      <span className={c.anillo} aria-hidden />
      <span className={c.disco} aria-hidden><Icono size={nivel === 'lejos' ? 52 : 44} strokeWidth={1.6} /></span>
    </button>
    <div className={c.rotulo}>
      <p className={c.nombre}>{def.nombre}</p>
      {nivel !== 'lejos' && <>
        {senal.cifra && <p className={c.cifra}><b data-sensible={senal.cifra.sensible || undefined}>{senal.cifra.valor}</b><span>{senal.cifra.unidad}</span></p>}
        <p className={c.estado}>{senal.estado}</p>
      </>}
      {nivel === 'cerca' && <>
        {senal.detalle.length > 0 && <ul className={c.detalle}>{senal.detalle.map((d, i) => <li key={i} data-sensible={d.sensible || undefined}>{d.texto}</li>)}</ul>}
        <p className={c.sello}><i aria-hidden />{PALABRA[senal.brillo]}{cuando ? ` · ${cuando}` : ''} · {senal.fuente}</p>
      </>}
    </div>
  </div>
}

/** El núcleo: el foco. Tres números (semana, mes y el MRR de la meta); el anillo de la semana se llena con cada video. */
function VistaNucleo({ data }: NodeProps<NodoNucleo>) {
  const { senal, nucleo } = data
  const { abrir, ahora } = useContext(Ctx)
  const nivel = useNivel()
  const f = nucleo.foco
  const nS = f?.semana.videos.length ?? 0, metaS = f?.semana.meta ?? 3
  const nM = f?.mes.videos.length ?? 0, metaM = f?.mes.meta ?? 12
  const cuando = hace(senal.cuando, ahora)
  // El anillo de la semana: un arco por video que pide el piso; los llenos en oro.
  const arcos = Array.from({ length: metaS }, (_, i) => {
    const hueco = 0.06, paso = (Math.PI * 2) / metaS
    const a0 = -Math.PI / 2 + i * paso + hueco, a1 = a0 + paso - hueco * 2, r = 150
    const p = (a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`
    return { d: `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`, lleno: i < nS, siguiente: i === nS }
  })
  const marcas = Array.from({ length: metaM }, (_, i) => {
    const a = -Math.PI / 2 + (i + 0.5) * (Math.PI * 2) / metaM
    return { x: Math.cos(a) * 166, y: Math.sin(a) * 166, lleno: i < nM }
  })
  return <div className={c.nucleo} data-brillo={senal.brillo} data-nivel={nivel} data-testid="nucleo">
    <Asas />
    <span className={c.nucleoAura} aria-hidden />
    <svg className={c.nucleoAnillos} viewBox="-180 -180 360 360" aria-hidden>
      <circle r="132" className={c.nucleoFondo} />
      {arcos.map((a, i) => <path key={i} d={a.d} className={c.arco} data-lleno={a.lleno || undefined} data-siguiente={a.siguiente || undefined} />)}
      {marcas.map((m, i) => <circle key={i} cx={m.x} cy={m.y} r={m.lleno ? 5.5 : 3.6} className={c.marca} data-lleno={m.lleno || undefined} />)}
    </svg>
    <button type="button" className={c.nucleoBoton} onClick={() => abrir('foco')}
      aria-label={`El foco: ${nS} de ${metaS} videos esta semana, ${nM} de ${metaM} en ${f?.mes.nombre ?? 'el mes'}. Abrir`}>
      <span className={c.nucleoCeja}>El foco</span>
      <span className={c.nucleoCifra}><b>{nS}</b><small>/{metaS}</small></span>
      <span className={c.nucleoUnidad}>videos esta semana</span>
      <span className={c.nucleoFila}>
        <span><b>{nM}</b>/{metaM} <em>{f?.mes.nombre ?? 'mes'}</em></span>
        <span className={c.nucleoSep} aria-hidden />
        <span title="MRR recurrente de Polar, de 100K USD de la meta">
          {nucleo.mrr ? <><b data-sensible>{nucleo.mrr.cifra.replace(/\s*USD$/, '')}</b> <em>MRR</em></> : <em>{nucleo.mrrOculto ? 'MRR oculto' : 'MRR …'}</em>}
        </span>
      </span>
      {nivel === 'cerca' && <span className={c.nucleoSello}>{PALABRA[senal.brillo]}{cuando ? ` · ${cuando}` : ''}</span>}
    </button>
  </div>
}

const ESTADO_CAMPO = { estudia: 'lo estudias ahora', 'en-levy': 'vive en tu cerebro artificial', podado: 'podado por este periodo' } as const

/**
 * La red neuronal (30 nov 2026, 06:40): «más que un árbol sean neuronas, redes neuronales, sinapsis que directamente decido
 * descartar». Dos hemisferios: el biológico (izquierda, lo que estudias) y el artificial (derecha, lo que Levy te trae). Cada
 * campo del conocimiento es una neurona: la que estudias brilla y su sinapsis al órgano que alimenta lleva pulso; la que vive
 * en Levy tiene luz media; la podada queda suelta, con su sinapsis cortada. Debajo, una malla tenue de neuronas sin nombre.
 */
function VistaRed({ data }: NodeProps<NodoRed>) {
  const nivel = useNivel()
  const { quieto, setCampo } = useContext(Ctx)
  const { neuronas, periodo, vivos, hoy, enVivo } = data
  // Dendritas entre vecinas vivas del mismo hemisferio: la red, no una lista.
  const vecinas = useMemo(() => {
    const vivas = neuronas.filter(n => n.c.estado !== 'podado')
    const out: [NeuronaCampo, NeuronaCampo][] = []
    const ya = new Set<string>()
    for (const a of vivas) {
      const b = vivas.filter(x => x !== a && x.c.lado === a.c.lado).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0]
      if (!b) continue
      const k = [a.c.id, b.c.id].sort().join('|')
      if (!ya.has(k)) { ya.add(k); out.push([a, b]) }
    }
    return out
  }, [neuronas])
  return <svg className={c.red} viewBox={`${RED.cx - RED.w / 2} ${RED.cy - RED.h / 2} ${RED.w} ${RED.h}`} width={RED.w} height={RED.h} data-nivel={nivel} data-testid="red-neuronal">
    <g className={c.malla} aria-hidden>
      {MALLA.lineas.map(([a, b], i) => <line key={i} x1={MALLA.puntos[a].x} y1={MALLA.puntos[a].y} x2={MALLA.puntos[b].x} y2={MALLA.puntos[b].y} />)}
      {MALLA.puntos.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.r} />)}
    </g>
    <line className={c.lineaMedia} x1={0} y1={-OVALO.ry - 60} x2={0} y2={OVALO.ry + 60} aria-hidden />
    {/* La cabeza vive en el mundo (no flota encima): título al centro y un hemisferio a cada lado, en la misma fila. */}
    <g className={c.hemisferios}>
      <text x={0} y={-RED.h / 2 + RED.cy + 64} textAnchor="middle" className={c.tituloMundo}>Sistema nervioso <tspan className={c.tituloMundoEm}>del cerebro</tspan></text>
      <text x={0} y={-RED.h / 2 + RED.cy + 104} textAnchor="middle" className={c.bajadaMundo} data-testid="cerebro-bajada">{vivos} · {hoy}{enVivo ? ' · Modo en vivo' : ''}</text>
      <text x={-OVALO.rx * 0.9} y={-RED.h / 2 + RED.cy + 60} textAnchor="middle" className={c.hemisferio}>Tu cerebro biológico</text>
      <text x={-OVALO.rx * 0.9} y={-RED.h / 2 + RED.cy + 96} textAnchor="middle" className={c.hemisferioSub}>lo que estudias{periodo ? ` en ${periodo}` : ''}</text>
      <text x={OVALO.rx * 0.9} y={-RED.h / 2 + RED.cy + 60} textAnchor="middle" className={c.hemisferio}>Tu cerebro artificial</text>
      <text x={OVALO.rx * 0.9} y={-RED.h / 2 + RED.cy + 96} textAnchor="middle" className={c.hemisferioSub}>lo que Levy te trae cuando preguntas</text>
    </g>
    <g aria-hidden>{vecinas.map(([a, b]) => <path key={`${a.c.id}-${b.c.id}`} className={c.dendrita} d={sinapsis(a, b, b.r + 4, 0.18)} />)}</g>
    {neuronas.map(n => {
      const o = ORGANO[n.c.organo]
      const r0 = n.c.organo === 'foco' ? R_NUCLEO : R_ORGANO
      const d = n.c.estado === 'podado' ? munon(n, o) : sinapsis(n, o, r0 + 8, n.c.lado === 'biologico' ? 0.1 : -0.1)
      const nombre = n.c.estado === 'estudia' || nivel !== 'lejos'
      return <g key={n.c.id} className={c.campo} data-estado={n.c.estado} data-lado={n.c.lado} data-testid={`campo-${n.c.id}`}
        onMouseEnter={() => setCampo(n)} onMouseLeave={() => setCampo(null)}
        tabIndex={0} role="img" aria-label={`${n.c.nombre}: ${ESTADO_CAMPO[n.c.estado]}`} onFocus={() => setCampo(n)} onBlur={() => setCampo(null)}>
        <path className={c.sinapsis} d={d} />
        {n.c.estado === 'estudia' && !quieto && <circle r={6} className={c.pulsoCampo}>
          <animateMotion dur="3.8s" repeatCount="indefinite" begin={`-${(n.x * 0.013 + n.y * 0.007) % 3.8 + 3.8}s`} path={d} />
        </circle>}
        {n.c.estado !== 'podado' && <circle cx={n.x} cy={n.y} r={n.r * 2.6} className={c.campoHalo} />}
        <circle cx={n.x} cy={n.y} r={n.r} className={c.soma} />
        {/* El nombre hacia afuera (lejos de los órganos): a la izquierda en el biológico, a la derecha en el artificial. */}
        {nombre && <text x={n.x + (n.c.lado === 'biologico' ? -1 : 1) * (n.r + 14)} y={n.y} dominantBaseline="central" textAnchor={n.c.lado === 'biologico' ? 'end' : 'start'} className={c.campoNombre}>{n.c.nombre}</text>}
      </g>
    })}
  </svg>
}

/** Un nervio: la curva entre dos órganos y, si su origen está vivo, los pulsos que viajan por ella. */
function VistaNervio({ data }: EdgeProps<AristaNervio>) {
  const { quieto } = useContext(Ctx)
  const nivel = useNivel()
  const { con, brillo } = data!
  const a = ORGANO[con.desde], b = ORGANO[con.hacia]
  const { d, medio } = trazoNervio(a, b, con.curva, radio(con.desde) + 6, radio(con.hacia) + 10, con.t)
  const pulsos = quieto ? 0 : brillo === 'vivo' ? 2 : brillo === 'tibio' ? 1 : 0
  const dur = brillo === 'vivo' ? 3.4 : 6
  const desfase = (con.id.length * 0.37) % dur
  return <g className={c.nervio} data-brillo={brillo} data-testid={`nervio-${con.id}`}>
    <path className={c.nervioHalo} d={d} />
    <path className={c.nervioLinea} d={d} />
    {Array.from({ length: pulsos }, (_, i) => <circle key={i} r={brillo === 'vivo' ? 7 : 5} className={c.pulso}>
      <animateMotion dur={`${dur}s`} repeatCount="indefinite" begin={`-${(desfase + i * dur / pulsos).toFixed(2)}s`} path={d} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" />
    </circle>)}
    {nivel === 'cerca' && <text className={c.verbo} x={medio.x} y={medio.y} textAnchor="middle" dominantBaseline="central">{con.verbo}</text>}
  </g>
}

const TIPOS_NODO = { organo: VistaOrgano, nucleo: VistaNucleo, red: VistaRed }
const TIPOS_ARISTA = { nervio: VistaNervio }

const asas = (r: number) => [
  { type: 'target' as const, position: Position.Top, x: r, y: r, width: 1, height: 1 },
  { type: 'source' as const, position: Position.Bottom, x: r, y: r, width: 1, height: 1 },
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

export function CerebroVivo({ grande }: { grande?: boolean }) {
  return <ReactFlowProvider><Cerebro grande={grande} /></ReactFlowProvider>
}

function Cerebro({ grande }: { grande?: boolean }) {
  const directo = useDirecto()
  const enVivoLocal = useAjuste(LLAVE_EN_VIVO)
  const enVivo = enVivoLocal || directo
  const quieto = useReducirMovimiento()
  const { senales, nucleo, ahora, norte, hoy } = useSenales({ enVivo, directo })
  const rf = useReactFlow()
  const [abierto, setAbierto] = useState<IdOrgano | null>(null)
  const [ajustes, setAjustes] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  const visibles = useMemo(() => organosVisibles(enVivo), [enVivo])
  // De lejos manda el núcleo: se encuadra la red entera (órganos y neuronas) y el foco queda al centro.
  const idsEncuadre = useMemo(() => [{ id: 'red' }, ...visibles.map(o => ({ id: o.id }))], [visibles])
  // Las neuronas: en Modo en vivo, las que alimentan a Dinero se quedan, pero su sinapsis va al núcleo (Dinero no se pinta).
  const neuronas = useMemo(() => acomodarCampos((norte?.campos?.campos ?? []).map(x => (enVivo && x.organo === 'dinero' ? { ...x, organo: 'foco' as const } : x))), [norte, enVivo])

  const vivos = visibles.filter(o => senales[o.id].brillo === 'vivo').length
  const textoVivos = `${vivos} de ${visibles.length} órganos con dato reciente`
  const hoyTexto = etiquetaDia(hoy, { weekday: 'long', day: 'numeric', month: 'long' })
  const nodos = useMemo<Node[]>(() => {
    const red: NodoRed = { id: 'red', type: 'red', position: { x: RED.cx, y: RED.cy }, data: { neuronas, periodo: norte?.campos?.periodo ?? null, vivos: textoVivos, hoy: hoyTexto, enVivo }, width: RED.w, height: RED.h,
      draggable: false, selectable: false, focusable: false, zIndex: 0, style: { pointerEvents: 'none' } }
    const nucleoNodo: NodoNucleo = { id: 'foco', type: 'nucleo', position: { x: 0, y: 0 }, data: { senal: senales.foco, nucleo },
      width: R_NUCLEO * 2, height: R_NUCLEO * 2, draggable: false, selectable: false, focusable: false, zIndex: 3, handles: asas(R_NUCLEO) }
    const organos: NodoOrgano[] = visibles.filter(o => o.id !== 'foco').map(o => ({
      id: o.id, type: 'organo', position: { x: o.x, y: o.y }, data: { def: o, senal: senales[o.id] },
      width: R_ORGANO * 2, height: R_ORGANO * 2, draggable: false, selectable: false, focusable: false, zIndex: 2, handles: asas(R_ORGANO),
    }))
    return [red, nucleoNodo, ...organos]
  }, [visibles, senales, nucleo, neuronas, norte, textoVivos, hoyTexto, enVivo])

  const aristas = useMemo<AristaNervio[]>(() => conexionesVisibles(enVivo).map(con => ({
    id: con.id, source: con.desde, target: con.hacia, type: 'nervio', data: { con, brillo: senales[con.desde].brillo },
    selectable: false, focusable: false, zIndex: 1,
  })), [enVivo, senales])

  // El cerebro entero, calculado (la geometría es fija): `fitView` de esta versión espera a que los nodos cambien y,
  // con nodos controlados que no cambian, a veces no llega a encuadrar.
  const ancho = useStore(st => st.width), alto = useStore(st => st.height)
  const encuadrar = useCallback((duracion = quieto ? 0 : 700) => {
    if (!ancho || !alto) { void rf.fitView({ nodes: idsEncuadre, padding: 0.02, duration: duracion, maxZoom: 1.1 }); return }
    const zoom = Math.min(ancho / RED.w, alto / RED.h) * 0.98
    void rf.setViewport({ x: ancho / 2 - RED.cx * zoom, y: alto / 2 - RED.cy * zoom, zoom }, { duration: duracion })
  }, [rf, idsEncuadre, quieto, ancho, alto])
  // Si cambia el tamaño del lienzo (otro monitor, el panel) y no hay nada abierto, se vuelve a encuadrar.
  useEffect(() => { if (ancho && alto && !abierto) encuadrar(0) }, [ancho, alto]) // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = useCallback((id: IdOrgano) => {
    const o = ORGANO[id]
    setAjustes(false)
    if (temporizador.current) clearTimeout(temporizador.current)
    void rf.setCenter(o.x, o.y, { zoom: ZOOM_ABIERTO, duration: quieto ? 0 : 620 })
    temporizador.current = setTimeout(() => setAbierto(id), quieto ? 0 : 430)
  }, [rf, quieto])

  const cerrar = useCallback(() => { setAbierto(null); encuadrar() }, [encuadrar])

  useEffect(() => () => { if (temporizador.current) clearTimeout(temporizador.current) }, [])
  // Escape cierra el panel (o los ajustes).
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (ajustes) setAjustes(false); else if (abierto) cerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [abierto, ajustes, cerrar])
  // Si el órgano abierto desaparece (Dinero al prender el Modo en vivo), se cierra.
  useEffect(() => { if (abierto && !visibles.some(o => o.id === abierto)) cerrar() }, [abierto, visibles, cerrar])
  // Al entrar o salir del Modo en vivo cambia el encuadre (Dinero se va o vuelve).
  const primera = useRef(true)
  useEffect(() => { if (primera.current) { primera.current = false; return } if (!abierto) encuadrar() }, [enVivo]) // eslint-disable-line react-hooks/exhaustive-deps

  const [campo, setCampo] = useState<NeuronaCampo | null>(null)
  const ctx = useMemo(() => ({ abrir, abierto, quieto, ahora, setCampo }), [abrir, abierto, quieto, ahora])

  return <Ctx.Provider value={ctx}>
    <div className={`${c.cerebro} ${grande ? c.grande : ''}`} data-en-vivo={enVivo || undefined} data-abierto={abierto ?? undefined} data-testid="cerebro-vivo">
      <div className={c.cielo} aria-hidden />
      <ReactFlow
        nodes={nodos} edges={aristas} nodeTypes={TIPOS_NODO} edgeTypes={TIPOS_ARISTA} nodeOrigin={[0.5, 0.5]}
        fitView fitViewOptions={{ nodes: idsEncuadre, padding: 0.02, maxZoom: 1.1 }} minZoom={0.3} maxZoom={2.6}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }} aria-label="Sistema nervioso del cerebro"
      />

      <h3 className={c.soloLector}>Sistema nervioso del cerebro: {textoVivos}, {hoyTexto}{enVivo ? ', Modo en vivo' : ''}</h3>
      {enVivo && <p className={c.enVivoChip}><Radio size={12} aria-hidden />Modo en vivo</p>}

      <div className={c.esquina}>
        <button type="button" className={c.boton} aria-label="Ajustes del cerebro" aria-expanded={ajustes} aria-haspopup="dialog"
          onClick={() => setAjustes(v => !v)} data-testid="cerebro-ajustes"><Settings2 size={17} aria-hidden /></button>
        {ajustes && <Ajustes enVivo={enVivo} forzado={directo} cerrar={() => setAjustes(false)} />}
      </div>

      <div className={c.zoom} role="group" aria-label="Cámara">
        <button type="button" className={c.boton} aria-label="Acercar" onClick={() => void rf.zoomIn({ duration: quieto ? 0 : 260 })}><Plus size={16} aria-hidden /></button>
        <button type="button" className={c.boton} aria-label="Alejar" onClick={() => void rf.zoomOut({ duration: quieto ? 0 : 260 })}><Minus size={16} aria-hidden /></button>
        <button type="button" className={c.boton} aria-label="Ver el cerebro entero" onClick={() => encuadrar()}><Maximize size={15} aria-hidden /></button>
      </div>

      <p className={c.leyenda}>
        <span><i data-brillo="vivo" aria-hidden />órgano que brilla: dato reciente</span>
        <span><i data-brillo="tibio" aria-hidden />tenue: dato viejo</span>
        <span><i data-brillo="apagado" aria-hidden />apagado: nadie lo alimenta</span>
        <span><i data-campo="estudia" aria-hidden />neurona con pulso: lo que estudias</span>
        <span><i data-campo="podado" aria-hidden />suelta: podada por este periodo</span>
        <span className={c.pista}>Acerca para ver más; clic en un órgano para abrirlo</span>
      </p>

      {campo && !abierto && <FichaCampo n={campo} />}

      {abierto && <PanelOrgano id={abierto} senal={senales[abierto]} nucleo={nucleo} norte={norte} enVivo={enVivo} ahora={ahora} cerrar={cerrar} />}
    </div>
  </Ctx.Provider>
}

/** La ficha de una neurona al pasar el ratón: HTML encima del lienzo (letra de lectura a cualquier zoom), junto a la neurona. */
function FichaCampo({ n }: { n: NeuronaCampo }) {
  const [tx, ty, z] = useStore(st => st.transform)
  const x = n.x * z + tx, y = n.y * z + ty
  const derecha = n.x > 0
  return <div className={c.fichaCampo} data-estado={n.c.estado} data-testid="ficha-campo" role="tooltip"
    style={{ left: derecha ? undefined : x + 22, right: derecha ? `calc(100% - ${x - 22}px)` : undefined, top: Math.max(12, y - 30) }}>
    <p><i aria-hidden />{ESTADO_CAMPO[n.c.estado]}{n.c.firma === 'lectura' ? ' · lectura de Levy' : ''}</p>
    <b>{n.c.nombre}</b>
    {n.c.nota && <span>{n.c.nota}</span>}
    <small>Alimenta a {ORGANO[n.c.organo].nombre}</small>
  </div>
}

function Ajustes({ enVivo, forzado, cerrar }: { enVivo: boolean; forzado: boolean; cerrar: () => void }) {
  return <div className={c.ajustes} role="dialog" aria-label="Ajustes del cerebro" data-testid="cerebro-ajustes-panel">
    <button type="button" role="switch" aria-checked={enVivo} disabled={forzado} className={c.interruptor}
      onClick={() => ponerAjuste(LLAVE_EN_VIVO, !enVivo)} data-testid="modo-en-vivo">
      <span className={c.interruptorTexto}>
        <b>Modo en vivo</b>
        <small>{forzado ? 'Prendido por el modo directo de la app.' : 'Oculta Dinero y vela las cifras sensibles (MRR, cobros, métricas).'}</small>
      </span>
      <span className={c.palanca} aria-hidden><i /></span>
    </button>
    <button type="button" className={c.opcion} onClick={() => { ponerAjuste(LLAVE_CEREBRO_VIVO, false); cerrar() }} data-testid="volver-panel-cerebro">
      <b>Volver al panel del cerebro</b>
      <small>Tu negocio desde afuera: el foco, sus siete piezas y el árbol. El cerebro vivo queda aquí como favorito.</small>
    </button>
    <button type="button" className={c.opcion} onClick={() => { ponerAjuste(LLAVE_PANEL_ANTERIOR, true); cerrar() }} data-testid="ver-panel-anterior">
      <b>Ver el panel anterior</b>
      <small>El pulso de Tu negocio, como estaba. Se vuelve al cerebro desde ahí.</small>
    </button>
  </div>
}
