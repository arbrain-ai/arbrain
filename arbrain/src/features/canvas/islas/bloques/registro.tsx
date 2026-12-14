'use client'
/**
 * Mapa v16 · el REGISTRO de bloques vivos (14 nov 2026): el componente React de cada tipo. Mismo `tipo` que su esquema
 * (`esquemas.ts`) y su dibujo ligero (`pintar.ts`). Los datos llegan del almacén de la app (`useDato`), los botones van por
 * `ir` (la lista blanca de la Pizarra) y `vivo` dice si la isla está despierta (al dormir, todo se pausa).
 *
 * Diseño: el de BI «En calma», Finanzas y Estrategia (bloques.module.css). Gráfica de tendencia: `monotono` del BI.
 */
import { Component, Suspense, createContext, useContext, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { agendaDe, anilloFoco, enAnillo, focoDe } from './v21'
import { arcoCentrado, cuelloDe, decisionDe, palancaDelCuello, estadoHip, fechaCorta, modeloDe, perillasDe } from './v22'
import { altoBarra, cifraPaso, embudoDe, entrePasos, geometriaEmbudo, pieEmbudo } from './embudo'
import { monotono } from '@/features/bi/Graficas'
import { ORGANO } from '@/features/negocio/pulso'
import type { AlmacenFuentes } from '../almacen'
import { useDato } from '../almacen'
import { campo, llenar } from '../receta'
import type { IslaLista } from '../modelo'
import { serieDe } from '../modelo'
import type { LecturaFuente } from '../fuentes'
import type { PropsDe, TipoBloque, BotonP } from './esquemas'
import b from './bloques.module.css'
import { COMPONENTES_ISLAS, ContextoMapa } from '@/features/mapa/motor'
import { Diagrama } from './diagrama/Diagrama'
import { BloqueDiagrama, ContextoDiagrama } from './diagrama/contexto'

export interface CtxIsla { almacen: AlmacenFuentes | null; ir: (destino: string) => void; vivo: boolean }
const Ctx = createContext<CtxIsla>({ almacen: null, ir: () => {}, vivo: false })
const useIsla = () => useContext(Ctx)
/** La caja del bloque en px de la receta (la misma que usa su dibujo ligero): para los bloques que reparten su espacio. */
const CajaBloque = createContext<{ w: number; h: number }>({ w: 0, h: 0 })

/** Texto con huecos `{fuente.campo}` llenos con datos vivos (se suscribe a cada fuente que nombra). */
function useTexto(t: string | undefined, sin = 'sin dato'): string {
  const { almacen } = useIsla()
  const fuentes = t ? [...t.matchAll(/\{([a-z][a-z0-9-]{0,31}(?::[a-z0-9_-]{1,40})?)/g)].map(m => m[1]) : []
  // Un hook por fuente posible: los textos de una receta tienen pocas; se fija un máximo para no romper el orden de hooks.
  const l0 = useDato(almacen, fuentes[0]), l1 = useDato(almacen, fuentes[1]), l2 = useDato(almacen, fuentes[2]), l3 = useDato(almacen, fuentes[3])
  if (!t) return ''
  const mapa = new Map<string, LecturaFuente | undefined>(fuentes.slice(0, 4).map((f, i) => [f, [l0, l1, l2, l3][i]]))
  return llenar(t, f => mapa.get(f) ?? almacen?.get(f), sin)
}

const sinValor = (l: LecturaFuente | undefined, v: unknown) => !l || l.estado !== 'ok' || v === null || v === undefined || v === ''
const estadoDe = (l: LecturaFuente | undefined, v: unknown) => (!l ? 'leyendo' : l.estado === 'ok' && sinValor(l, v) ? 'sin-dato' : l.estado)
const textoSin = (l: LecturaFuente | undefined, sin: string) => (!l || l.estado === 'leyendo' ? '…' : l.estado === 'oculto' ? 'oculto' : sin)

function Titulo({ p }: { p: PropsDe['titulo'] }) {
  const texto = useTexto(p.texto), ceja = useTexto(p.ceja)
  return <div className={p.alinear === 'centro' ? b.centro : undefined}>
    {ceja && <p className={b.ceja}>{ceja}</p>}
    <h2 className={b.titulo} data-tam={p.tamano}>{texto}</h2>
  </div>
}

function Texto({ p }: { p: PropsDe['texto'] }) {
  const t = useTexto(p.texto)
  return <p className={`${b.texto} ${p.alinear === 'centro' ? b.centro : p.alinear === 'der' ? b.der : ''}`} data-estilo={p.estilo}>{t}</p>
}

function Cita({ p }: { p: PropsDe['cita'] }) {
  const t = useTexto(p.texto)
  return <blockquote className={b.cita}><p>«{t}»</p>{p.autor && <footer>— {p.autor}</footer>}</blockquote>
}

/** La línea de tendencia: los puntos de la fuente, con su «ahora» en oro. */
function Serie({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null
  const W = 600, H = 72, min = Math.min(...valores), max = Math.max(...valores), span = max - min || 1
  const pts = valores.map((v, i) => [(i / (valores.length - 1)) * W, H - 6 - ((v - min) / span) * (H - 12)] as [number, number])
  const d = monotono(pts)
  const [ux, uy] = pts[pts.length - 1]
  return <svg className={b.serie} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
    <path className={b.area} d={`${d} L${W},${H} L0,${H} Z`} /><path d={d} vectorEffect="non-scaling-stroke" /><circle cx={ux} cy={uy} r={6} />
  </svg>
}

function Numero({ p }: { p: PropsDe['numero'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const lt = useDato(almacen, p.tendencia?.fuente)
  const v = l?.estado === 'ok' ? campo(l.valor, p.campo) : null
  const etiqueta = useTexto(p.etiqueta), unidad = useTexto(p.unidad, ''), detalle = useTexto(p.detalle, '')
  const estado = estadoDe(l, v)
  const serie = p.tendencia && lt?.estado === 'ok' ? serieDe(campo(lt.valor, p.tendencia.campo)) : []
  return <div className={p.alinear === 'centro' ? b.centro : undefined} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
    {etiqueta && <p className={b.etiqueta}>{etiqueta}</p>}
    <div className={b.cifraFila}>
      <span className={b.cifra} data-estado={estado} title={l?.error}>{estado === 'ok' ? String(v) : textoSin(l, p.sin)}</span>
      {estado === 'ok' && unidad && unidad !== 'sin dato' && <span className={b.unidad}>{unidad}</span>}
    </div>
    {detalle && detalle !== 'sin dato' && <p className={b.detalle}>{detalle}</p>}
    {serie.length > 1 && <Serie valores={serie} />}
  </div>
}

function Boton({ p }: { p: BotonP }) {
  const { ir } = useIsla()
  const [yendo, setYendo] = useState(false)
  return <button type="button" className={b.boton} data-estilo={p.estilo} data-control="" {...(yendo ? { 'data-yendo': '' } : {})}
    onClick={e => { e.stopPropagation(); setYendo(true); setTimeout(() => setYendo(false), 420); ir(p.destino) }}>{p.texto}</button>
}

function Organo({ p }: { p: PropsDe['organo'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const pulso = (l?.estado === 'ok' || l?.estado === 'sin-dato' ? l.valor : null) as { cifra?: string; unidad?: string; detalle?: string[]; falta?: string; senal?: { tono?: string } } | null
  const conocido = (ORGANO as Record<string, { nombre: string; pregunta: string }>)[p.organo]
  const dolor = pulso?.senal?.tono === 'dolor'
  const estado = dolor ? 'dolor' : estadoDe(l, pulso?.cifra)
  return <div className={b.organo} data-dolor={dolor ? 'true' : undefined}>
    <div className={b.orgCabeza}><h3 className={b.orgNombre}>{p.nombre ?? conocido?.nombre ?? p.organo}</h3><i className={b.punto} data-estado={estado} /></div>
    <p className={b.orgPregunta}>{p.pregunta ?? conocido?.pregunta ?? ''}</p>
    {l?.estado === 'ok' && pulso?.cifra
      ? <><div className={b.cifraFila}><span className={b.cifra}>{pulso.cifra}</span>{pulso.unidad && <span className={b.unidad}>{pulso.unidad}</span>}</div>
          {!!pulso.detalle?.length && <p className={b.detalle}>{pulso.detalle.join(' · ')}</p>}</>
      : <p className={b.falta}>{!l || l.estado === 'leyendo' ? 'Leyendo…' : l.estado === 'oculto' ? 'Oculto en modo directo.' : l.estado === 'error' ? `La fuente no respondió (no es cero). ${l.error ?? ''}` : pulso?.falta ?? 'Sin dato todavía.'}</p>}
    {!!p.botones.length && <div className={b.orgBotones}>{p.botones.map((x, i) => <Boton key={i} p={x} />)}</div>}
  </div>
}

function Progreso({ p }: { p: PropsDe['progreso'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const num = (x: number | string) => (typeof x === 'number' ? x : l?.estado === 'ok' ? Number(campo(l.valor, x)) : NaN)
  const v = num(p.valor), t = num(p.total)
  const ok = Number.isFinite(v) && Number.isFinite(t) && t > 0
  const etiqueta = useTexto(p.etiqueta)
  return <div>
    <div className={b.progFila}><span>{etiqueta}</span><span>{ok ? `${v} de ${t}` : textoSin(l, 'sin dato')}</span></div>
    <div className={b.barra}><i style={{ width: ok ? `${Math.max(0, Math.min(100, (v / t) * 100))}%` : 0 }} /></div>
    {p.nota && <p className={b.detalle}>{p.nota}</p>}
  </div>
}

/** El círculo NOVA de adentro hacia afuera: el centro (por qué y para qué) y un anillo por capa, con su nombre en el arco. */
function Nova({ p }: { p: PropsDe['nova'] }) {
  const S = 1000, c = S / 2, n = p.anillos.length, r0 = 150, paso = (c - 30 - r0) / Math.max(1, n)
  return <div style={{ position: 'relative', height: '100%' }}>
    <svg className={b.nova} viewBox={`0 0 ${S} ${S}`} preserveAspectRatio="xMidYMid meet">
      <defs>{p.anillos.map((_, i) => { const r = r0 + paso * (i + 1) - 18; return <path key={i} id={`arco-${i}`} d={`M ${c - r},${c} A ${r},${r} 0 0 1 ${c + r},${c}`} /> })}</defs>
      {p.anillos.map((a, i) => <g key={i}>
        <circle className={b.anillo} data-i={i} cx={c} cy={c} r={r0 + paso * (i + 1)} />
        <text className={b.nombre} textAnchor="middle"><textPath href={`#arco-${i}`} startOffset="50%">{a.nombre}</textPath></text>
      </g>)}
      <circle className={b.nucleo} cx={c} cy={c} r={r0} />
      <foreignObject x={c - r0 + 16} y={c - r0 + 16} width={(r0 - 16) * 2} height={(r0 - 16) * 2}>
        <div style={{ height: '100%', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
          <div><div className={b.centroTexto} style={{ fontFamily: 'var(--serif-ui, serif)', fontSize: 28, fontWeight: 600, lineHeight: 1.15 }}>{p.centro.texto}</div>
            {p.centro.sub && <div style={{ marginTop: 8, fontSize: 17, color: 'var(--muted)', lineHeight: 1.3 }}>{p.centro.sub}</div>}</div>
        </div>
      </foreignObject>
    </svg>
  </div>
}

function Escalera({ p }: { p: PropsDe['escalera'] }) {
  const n = p.peldanos.length
  return <div className={b.escalera} style={{ position: 'relative', paddingTop: p.titulo ? 34 : 8 }}>
    {p.titulo && <h4>{p.titulo}</h4>}
    {p.peldanos.map((x, i) => <Peldano key={i} x={x} alto={`${40 + (60 * (i + 1)) / n}%`} />)}
  </div>
}
function Peldano({ x, alto }: { x: PropsDe['escalera']['peldanos'][number]; alto: string }) {
  const nombre = useTexto(x.nombre), precio = useTexto(x.precio, '')
  const marca = x.estado === 'abierto' ? 'Abierto' : x.estado === 'por-firmar' ? 'Por firmar' : x.estado === 'hueco' ? 'El hueco' : x.estado === 'tu' ? 'Aquí estás' : null
  return <div className={b.peldano} data-estado={x.estado} style={{ height: alto }}>
    {marca && <small className={b.marca}>{marca}</small>}
    {precio && <span>{precio}</span>}<b>{nombre}</b>{x.nota && <small>{x.nota}</small>}
  </div>
}

function LineaTiempo({ p }: { p: PropsDe['linea-tiempo'] }) {
  return <div className={b.linea}>{p.hitos.map((h, i) => <div key={i} className={b.hito} data-estado={h.estado}><i />{h.fecha && <small>{h.fecha}</small>}<span>{h.texto}</span></div>)}</div>
}

function Lista({ p }: { p: PropsDe['lista'] }) {
  return p.estilo === 'chips'
    ? <div className={b.chips}>{p.items.map((t, i) => <Item key={i} t={t} chip />)}</div>
    : <ul className={b.lista}>{p.items.map((t, i) => <Item key={i} t={t} />)}</ul>
}
function Item({ t, chip }: { t: string; chip?: boolean }) { const x = useTexto(t); return chip ? <span>{x}</span> : <li>{x}</li> }

function Separador({ p }: { p: PropsDe['separador'] }) {
  return <div className={b.separador} {...(p.etiqueta ? { 'data-etiqueta': '' } : {})}>{p.etiqueta}</div>
}

// ── v21 «Sistema nervioso» (30 nov 2026): el foco y el calendario real ──

/** El foco: el anillo de la semana (3 arcos) y del mes (12 marcas), con la cifra al centro. Misma geometría que su dibujo. */
function Foco({ p }: { p: PropsDe['foco'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const f = focoDe(l)
  const { arcos, marcas } = anilloFoco(f)
  const S = 1000, c = S / 2, R = 460, rM = R * 0.93, rA = R * 0.8, rD = R * 0.68, g = R * 0.075
  const arco = (a0: number, a1: number) => { const u = enAnillo(c, c, rA, a0), v = enAnillo(c, c, rA, a1); return `M ${u.x.toFixed(1)} ${u.y.toFixed(1)} A ${rA} ${rA} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${v.x.toFixed(1)} ${v.y.toFixed(1)}` }
  const sin = !l || l.estado === 'leyendo' ? '…' : 'sin dato'
  return <div className={b.foco}>
    <svg className={b.focoSvg} viewBox={`0 0 ${S} ${S}`} aria-hidden>
      <circle cx={c} cy={c} r={rD} className={b.focoDisco} />
      {arcos.map((a, i) => <path key={i} d={arco(a.a0, a.a1)} className={b.focoArco} strokeWidth={g} data-lleno={a.lleno || undefined} data-siguiente={a.siguiente || undefined} />)}
      {marcas.map((m, i) => { const q = enAnillo(c, c, rM, m.a); return <circle key={i} cx={q.x} cy={q.y} r={m.lleno ? 13 : 8} className={b.focoMarca} data-lleno={m.lleno || undefined} /> })}
    </svg>
    <div className={b.focoCentro} title={l?.error}>
      <span className={b.focoCeja}>{p.titulo ?? 'El foco'}</span>
      <span className={b.focoCifra}><b>{f ? f.semana.hechos : sin}</b>{f && <small>/{f.semana.meta}</small>}</span>
      <span className={b.focoUnidad}>videos largos esta semana</span>
      <span className={b.focoMes}><b>{f ? f.mes.hechos : '·'}</b>/{f?.mes.meta ?? 12} en {f?.mes.nombre ?? 'el mes'}</span>
    </div>
    {!!p.botones.length && <div className={b.focoBotones}>{p.botones.map((x, i) => <Boton key={i} p={x} />)}</div>}
  </div>
}

const espera = () => <div className={b.calEspera}>Abriendo tu calendario…</div>

/** Si el calendario falla (un trozo de código que no carga, un error adentro), falla SOLO su caja: el lienzo sigue vivo. */
class BarreraCalendario extends Component<{ children: ReactNode; ir: (d: string) => void }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) } }
  render() {
    if (!this.state.error) return this.props.children
    return <div className={b.calEspera} style={{ flexDirection: 'column', gap: 16, textAlign: 'center', padding: 32 }}>
      <span>El calendario no cargó aquí. Tu calendario sigue a un toque.</span>
      <button type="button" className={b.boton} data-estilo="oro" data-control="" onClick={e => { e.stopPropagation(); this.props.ir('panel:calendario') }}>Abrir el calendario completo</button>
      <button type="button" className={b.boton} data-estilo="fantasma" data-control="" onClick={e => { e.stopPropagation(); this.setState({ error: null }) }}>Reintentar</button>
    </div>
  }
}
const PlanningCalendar = dynamic(() => import('@/features/planning/PlanningCalendar').then(m => m.PlanningCalendar), { ssr: false, loading: espera })

/**
 * El calendario REAL de la app (el mismo de la sección Calendario y del panel del cerebro), con su selector Día · Semana ·
 * Mes · Hábitos. Dentro del lienzo: los toques no mueven la cámara (`data-control`) y la rueda desplaza el calendario
 * (`data-canvas-scroll`). Dormido, no se monta: de lejos lo dibuja `pintar.ts` con la semana de `agenda`.
 */
function Calendario({ p }: { p: PropsDe['calendario'] }) {
  const { vivo, almacen, ir } = useIsla()
  const l = useDato(almacen, p.fuente)
  const a = agendaDe(l)
  const fecha = a ? new Date(`${a.hoy}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''
  return <div className={b.cal}>
    <div className={b.calCabeza}>
      <div className={b.calTitulos}><p className={b.ceja}>{fecha || 'Tu calendario real'}</p>{p.titulo && <h3 className={b.calTitulo}>{p.titulo}</h3>}</div>
      {p.boton && <div className={b.calBoton}><Boton p={p.boton} /></div>}
    </div>
    <div className={b.calCuerpo} data-control="" data-canvas-scroll="">
      {/* Suspense LOCAL (1 dic 2026): el calendario carga trozos de código con `lazy`; sin este límite, su primera carga
          suspendía hasta un límite por ENCIMA del lienzo, React ocultaba la Pizarra un instante, soltaba la referencia del host
          de piezas (usePiezas › registrar) y el host quedaba «no listo»: ninguna pieza volvía a fotografiarse ni a despertar. */}
      <BarreraCalendario ir={ir}><Suspense fallback={espera()}>{vivo ? <PlanningCalendar donde="panel" inicio={{ modo: p.modo }} /> : espera()}</Suspense></BarreraCalendario>
    </div>
  </div>
}

// ── v22 «el modelo vivo» (4 dic 2026): el cuello, qué perilla mueve qué y la decisión abierta, leídos de hipotesis.json ──

/** Por qué no hay modelo, en palabras (nunca un cuello inventado). */
const faltaModelo = (l: LecturaFuente | undefined) => (!l || l.estado === 'leyendo' ? 'Leyendo el modelo del negocio…'
  : l.estado === 'error' ? `El archivo de hipótesis no se pudo leer (no es «sin cuello»). ${l.error ?? ''}` : `Sin dato. ${l.error ?? 'No hay archivo de hipótesis.'}`)

/** El cuello actual: su etapa, su frase y el día en que Levy lo leyó. Antes era texto fijo en la pieza. */
function Cuello({ p }: { p: PropsDe['cuello'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const m = modeloDe(l), c = cuelloDe(l), h = palancaDelCuello(l)
  const e = h ? estadoHip(h.estado) : null
  return <div className={b.cuello} title={l?.error}>
    <div className={b.cuelloFila}>
      <div className={b.cuelloMain}>
        <p className={b.cuelloCeja}>{p.titulo ?? 'El cuello, hoy'}{c ? <> · <span>{c.nombre}</span></> : null}</p>
        <p className={b.cuelloTexto} data-sin={c ? undefined : ''}>{c ? c.texto : m ? 'Sin cuello escrito en el modelo (sin dato).' : faltaModelo(l)}</p>
        {c && <div className={b.cuelloPie}>
          <span className={b.sello}>lectura de Levy · {fechaCorta(c.fecha)}</span>
          {c.evidencia && <span>evidencia: {c.evidencia}</span>}
        </div>}
      </div>
      {/* Lo que se cree que lo mueve: la hipótesis cuya perilla es el cuello (la misma fila de «Qué perilla mueve qué»). */}
      {h && e && <div className={b.cuelloPalanca}>
        <p className={b.cuelloCeja}>Lo que creo que lo mueve</p>
        <p className={b.cuelloPalTexto}>{h.texto}</p>
        <p className={b.cuelloPalRuta}>{h.perillaNombre} → {h.mueveNombre}</p>
        <div className={b.cuelloPie}><span className={b.sello} data-tono={e.tono}>{e.texto}</span><span>desde {fechaCorta(h.fecha)}</span></div>
      </div>}
    </div>
    {!!m?.avisos.length && <p className={b.aviso}>{m.avisos.slice(0, 2).join(' · ')}</p>}
    {!!p.botones.length && <div className={b.cuelloBotones}>{p.botones.map((x, i) => <Boton key={i} p={x} />)}</div>}
  </div>
}

/** «Qué perilla mueve qué»: una columna por hipótesis (perilla → lo que mueve), con su estado y su fecha. */
function Perillas({ p }: { p: PropsDe['perillas'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const r = perillasDe(l, p.max)
  return <div className={b.perillas} title={l?.error}>
    <p className={b.perNota}>{p.titulo ?? 'Lecturas de Levy, no decisiones tuyas: se prueban con el número de su etapa.'}{r?.mas ? ` · y ${r.mas} más en el archivo` : ''}</p>
    {!r ? <p className={b.perFalta}>{faltaModelo(l)}</p> : !r.lista.length ? <p className={b.perFalta}>Sin hipótesis escritas todavía (sin dato).</p>
      : <div className={b.perCols}>{r.lista.map(h => { const e = estadoHip(h.estado); return <div key={h.id} className={b.perCol}>
        <span className={b.chip}>{h.perillaNombre}</span>
        <svg className={b.perFlecha} viewBox="0 0 30 84" aria-hidden><path d="M15 3 V76 M5 64 L15 78 L25 64" /></svg>
        <span className={b.chip} data-mueve="">{h.mueveNombre}</span>
        <p className={b.perTexto}>{h.texto}</p>
        <div className={b.perPie}><span className={b.sello} data-tono={e.tono}>{e.texto}</span><span>desde {fechaCorta(h.fecha)}</span></div>
      </div> })}</div>}
  </div>
}

/** Una decisión ABIERTA de Daniel: la pregunta, su frase y las opciones en un arco, sin elegir hasta que él firme. */
function Juegos({ p }: { p: PropsDe['juegos'] }) {
  const { almacen } = useIsla()
  const l = useDato(almacen, p.fuente)
  const d = decisionDe(l, p.decision)
  const IZQ = 900, W = 1900, H = 736, PIE = 120
  const orbes = d ? arcoCentrado(d.opciones.length, W, H, PIE, IZQ, 0) : []
  return <div className={b.juegos} title={l?.error}>
    <div className={b.jgPregunta} style={{ width: IZQ - 60 }}>
      {d ? <>
        <span className={b.sello} data-tono={d.estado === 'decidida' ? 'oro' : undefined}>{d.estado === 'decidida' ? `decidida · ${fechaCorta(d.fecha)}` : `abierta · sin elegir · ${fechaCorta(d.fecha)}`}</span>
        <p className={b.jgQ}>{p.titulo ?? d.pregunta}</p>
        {d.cita && <p className={b.jgCita}>«{d.cita}»<span className={b.jgQuien}> · tú, {fechaCorta(d.fecha)}</span></p>}
        {d.filtro && <p className={b.jgFiltro}>{d.filtro}</p>}
      </> : <p className={b.perFalta}>{modeloDe(l) ? 'Sin decisiones abiertas en el modelo (sin dato).' : faltaModelo(l)}</p>}
    </div>
    {d && d.opciones.map((o, i) => { const q = orbes[i]; const elegida = d.elegida === o.id; return <div key={o.id}>
      <div className={b.jgOrbe} {...(elegida ? { 'data-elegida': '' } : d.elegida ? { 'data-otra': '' } : {})}
        style={{ left: q.x - q.r, top: q.y - q.r, width: q.r * 2, height: q.r * 2 }}><span className={b.jgNombre}>{o.nombre}</span></div>
      {o.texto && <p className={b.jgTexto} style={{ left: q.x - q.r - 34, top: q.y + q.r + 18, width: q.r * 2 + 68 }}>{o.texto}</p>}
    </div> })}
    {/* Sin opciones (válido desde el 6 dic): la pregunta sigue abierta y sus caminos aún no se escriben; no se inventan. */}
    {d && !d.opciones.length && <div className={b.jgSinOpciones} style={{ left: IZQ, top: H * 0.3, width: W, height: H * 0.4 }}>
      <span>Sin opciones escritas todavía</span><small>la pregunta está abierta; los caminos se escriben cuando los veas</small></div>}
  </div>
}

// ── v22 · el embudo del BI (6 dic 2026): los pasos tal cual, «sin medir» nunca es 0, los «aparte» sin porcentaje ──

/** Un embudo del BI (`bi:embudo-web`): cada paso con su gente, cuánto pasa entre pasos encadenados y dónde más se cae. */
function Embudo({ p }: { p: PropsDe['embudo'] }) {
  const { almacen } = useIsla()
  const caja = useContext(CajaBloque)
  const l = useDato(almacen, p.fuente)
  const e = embudoDe(l)
  const w = caja.w || 3200, h = caja.h || 810
  if (!e) return <div className={b.emFalta} title={l?.error}><p>{!l || l.estado === 'leyendo' ? 'Leyendo el embudo…'
    : l.estado === 'error' ? `El embudo no se pudo leer (no es cero). ${l.error ?? ''}` : l.estado === 'oculto' ? 'oculto' : `Sin dato: esta fuente no trae pasos. ${l.error ?? ''}`}</p></div>
  const g = geometriaEmbudo(e.cadena.length, e.aparte.length, w, h)
  const primero = e.cadena[0]?.valor ?? null
  const [b0, b1] = g.filas.barras, medio = (b0 + b1) / 2, max = b1 - b0
  const altos = e.cadena.map(x => altoBarra(x.valor, primero, max))
  return <div className={b.embudo} title={l?.error}>
    <p className={b.emFrase} style={{ left: g.cabeza.x, top: g.cabeza.y, width: g.cabeza.w }}>{p.titulo ? <b>{p.titulo} · </b> : null}{e.frase}</p>
    <svg className={b.emSvg} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {e.cadena.map((x, k) => {
        if (k === 0) return null
        const a = g.columnas[k - 1], c = g.columnas[k], ha = altos[k - 1], hb = altos[k]
        const xa = a.cx + a.barraW / 2, xb = c.cx - c.barraW / 2
        if (ha === null || hb === null) return <line key={`c${k}`} className={b.emSinPuente} x1={xa} y1={medio} x2={xb} y2={medio} />
        return <path key={`c${k}`} className={b.emPuente} data-peor={k === e.peor || undefined}
          d={`M${xa} ${medio - ha / 2} L${xb} ${medio - hb / 2} L${xb} ${medio + hb / 2} L${xa} ${medio + ha / 2} Z`} />
      })}
      {e.cadena.map((x, k) => {
        const c = g.columnas[k], a = altos[k]
        return a === null
          ? <rect key={`b${k}`} className={b.emHueco} x={c.cx - c.barraW / 2} y={b0} width={c.barraW} height={max} rx={18} />
          : <rect key={`b${k}`} className={b.emBarra} data-peor={k === e.peor || undefined} x={c.cx - c.barraW / 2} y={medio - a / 2} width={c.barraW} height={a} rx={Math.min(18, a / 2)} />
      })}
      {g.aparte && <line className={b.emSeparador} x1={g.aparte.x - 48} y1={g.filas.etiqueta} x2={g.aparte.x - 48} y2={g.filas.fin} />}
    </svg>
    {e.cadena.map((x, k) => { const c = g.columnas[k]; return <div key={x.i}>
      <p className={b.emEtiqueta} style={{ left: c.x + 18, width: c.w - 36, top: g.filas.etiqueta }}>{x.etiqueta}</p>
      {altos[k] === null && <p className={b.emHuecoTexto} style={{ left: c.cx - 100, width: 200, top: (b0 + b1) / 2 - 20 }}>?</p>}
      <p className={b.emNumero} data-sin={x.valor === null || undefined} style={{ left: c.x + 18, width: c.w - 36, top: g.filas.numero }}>{cifraPaso(x)}</p>
      {x.nota && <p className={b.emNota} style={{ left: c.x + 24, width: c.w - 48, top: g.filas.nota }}>{x.nota}</p>}
      {k > 0 && <div className={b.emPaso} data-peor={k === e.peor || undefined}
        style={{ left: (g.columnas[k - 1].cx + c.cx) / 2 - 150, width: 300, top: medio - (k === e.peor ? 62 : 26) }}>
        {k === e.peor && <span className={b.emCae}>aquí se cae</span>}
        <span className={b.emPct}>{entrePasos(x)}</span>
      </div>}
    </div> })}
    {g.aparte && <>
      <p className={b.emApTitulo} style={{ left: g.aparte.x, width: g.aparte.w, top: g.aparte.titulo }}>Aparte · otra fuente, sin porcentaje</p>
      {e.aparte.map((x, k) => { const t = g.aparte!.tarjetas[k]; return <div key={x.i} className={b.emTarjeta} style={{ left: g.aparte!.x, width: g.aparte!.w, top: t.y, height: t.h }}>
        <div className={b.emTarFila}><p className={b.emEtiqueta} data-aparte="">{x.etiqueta}</p><p className={b.emNumero} data-aparte="" data-sin={x.valor === null || undefined}>{cifraPaso(x)}</p></div>
        {(x.nota || x.fuente) && <p className={b.emNota} data-aparte="">{[x.fuente && x.fuente !== e.fuente ? x.fuente : null, x.nota].filter(Boolean).join(' · ')}</p>}
      </div> })}
    </>}
    <p className={b.emPie} style={{ left: g.pie.x, top: g.pie.y, width: g.pie.w }}>{pieEmbudo(e)}</p>
  </div>
}

/** El componente de cada tipo (mismo `tipo` que su esquema y su dibujo). */
export const COMPONENTES: { [T in TipoBloque]: (props: { p: PropsDe[T] }) => ReactNode } = {
  titulo: Titulo, texto: Texto, cita: Cita, numero: Numero, organo: Organo, boton: Boton, progreso: Progreso,
  nova: Nova, escalera: Escalera, 'linea-tiempo': LineaTiempo, lista: Lista, separador: Separador, foco: Foco, calendario: Calendario,
  cuello: Cuello, perillas: Perillas, juegos: Juegos, embudo: Embudo, diagrama: Diagrama,
}

/**
 * Una isla NATIVA viva: la receta lista, sus bloques en sus cajas (las mismas que dibuja el canvas de lejos). Se posiciona
 * con un solo `transform` (la Pizarra le pasa traslado y escala); `vivo` false = montada pero dormida (oculta y en pausa).
 */
export function IslaNativa({ isla, almacen, ir, vivo, estilo, enlace, mano, editar, candado }: {
  isla: IslaLista; almacen: AlmacenFuentes; ir: (d: string) => void; vivo: boolean; estilo: CSSProperties
  /** 11 dic 2026, el bloque `diagrama`: sus enlaces de nodo (regla de los enlaces del lienzo), la mano del elemento
   *  (`islaMano`), cómo guardarla y si el elemento tiene candado. Sin `enlace`, los nodos usan `ir` (la lista blanca). */
  enlace?: (d: string) => void; mano?: unknown; editar?: (mano: unknown) => void; candado?: boolean
}) {
  const r = isla.receta
  const hostDiagrama = useMemo(() => ({ almacen, vivo, enlace: enlace ?? ir, mano, editar, candado }), [almacen, vivo, enlace, ir, mano, editar, candado])
  // Los bloques del agente ISLAS (features/mapa) leen su modo e `ir` de ContextoMapa; el tema, del de la app.
  return <Ctx.Provider value={{ almacen, ir, vivo }}><ContextoMapa.Provider value={{ ir, modo: vivo ? 'cerca' : 'lejos' }}><ContextoDiagrama.Provider value={hostDiagrama}>
    <div data-isla-nativa={r.id} style={{ ...estilo, width: isla.ancho, height: isla.alto }}>
      <div className={b.isla} data-variante={r.variante} data-animacion={r.animacion} data-vivo={vivo ? 'true' : 'false'} {...(r.placa === false ? { 'data-placa': 'no' } : {})}>
        {isla.bloques.map((x, i) => {
          const C = x.ok ? (COMPONENTES[x.tipo as TipoBloque] ?? COMPONENTES_ISLAS[x.tipo]) as (props: { p: unknown }) => ReactNode : null
          return <div key={`${i}-${x.tipo}-${x.id ?? ''}`} className={b.bloque} data-tipo={x.tipo} data-bloque={x.id}
            data-variante={x.variante} {...(x.destino ? { 'data-destino': '', 'data-control': '', onClick: () => ir(x.destino!) } : {})}
            style={{ left: x.caja.x, top: x.caja.y, width: x.caja.w, height: x.caja.h, ['--i' as string]: i } as CSSProperties}>
            {C && x.ok ? <CajaBloque.Provider value={{ w: x.caja.w, h: x.caja.h }}><BloqueDiagrama.Provider value={{ clave: x.id ?? `#${i}`, w: x.caja.w, h: x.caja.h }}><C p={x.p} /></BloqueDiagrama.Provider></CajaBloque.Provider> : <div className={b.roto}>{!x.ok && <span>Bloque <b>{x.tipo}</b>: {x.motivo}</span>}</div>}
          </div>
        })}
        {isla.errores.length > 0 && <div className={b.errores}>{isla.errores.slice(0, 3).join(' · ')}{isla.errores.length > 3 ? ` · y ${isla.errores.length - 3} más` : ''}</div>}
      </div>
    </div>
  </ContextoDiagrama.Provider></ContextoMapa.Provider></Ctx.Provider>
}
