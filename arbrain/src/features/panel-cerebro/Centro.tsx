'use client'
/**
 * El centro del panel del cerebro: el foco (videos largos publicados contra el piso firmado, la semana y el mes, el MRR
 * hacia la meta y el siguiente bloque «Grabar»), el vehículo de punta a punta debajo (las seis estaciones de `embudo.json`
 * con un número vivo cada una y el cuello, lo único que late de lejos) y el titular de lo que duele, el mismo de El pulso.
 * La gente corre por el embudo solo de cerca: casi toda se queda en el cuello.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cuelloDelRecorrido, type Estacion } from '@/features/negocio/recorrido'
import { ORGANO as ORGANO_PULSO, type Organo, type Pulso } from '@/features/negocio/pulso'
import { porcentaje } from '@/features/negocio/pulso-vivo'
import type { DatosCartelOrgano } from '@/features/canvas/islas/bloques/cartel'
import { EMBUDO, sonrisa, tituloLimpio, CLAVES_ESTACION } from './modelo'
import { ConDestinos, Ir, usePanel, useVivo, useNivel } from './contexto'
import c from './panel.module.css'

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const CDMX = 'America/Mexico_City'
const horaDe = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: CDMX, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const diaDe = (iso: string, hoy: string) => {
  const civil = new Date(iso).toLocaleDateString('en-CA', { timeZone: CDMX })
  if (civil === hoy) return 'hoy'
  const d = new Date(`${civil}T12:00:00Z`)
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}`
}

export const FOCO_NODO = { x: 0, y: -86, w: 380, h: 440 }

export function Foco() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const f = datos.foco.estado === 'listo' ? datos.foco.dato : null
  const nS = f?.semana.videos.length ?? 0, metaS = f?.semana.meta ?? 3
  const nM = f?.mes.videos.length ?? 0, metaM = f?.mes.meta ?? 12
  const arcos = Array.from({ length: metaS }, (_, i) => {
    const hueco = 0.07, paso = (Math.PI * 2) / metaS, r = 142
    const a0 = -Math.PI / 2 + i * paso + hueco, a1 = a0 + paso - hueco * 2
    const p = (a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`
    return { d: `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`, lleno: i < nS, siguiente: i === nS }
  })
  const marcas = Array.from({ length: metaM }, (_, i) => {
    const a = -Math.PI / 2 + (i + 0.5) * (Math.PI * 2) / metaM
    return { x: Math.cos(a) * 164, y: Math.sin(a) * 164, lleno: i < nM }
  })
  const g = datos.grabar
  const titulo = f ? `El foco: ${nS} de ${metaS} videos esta semana, ${nM} de ${metaM} en ${f.mes.nombre}` : 'El foco: leyendo el marcador'
  return <div className={c.foco} data-testid="foco">
    <ConDestinos ds={datos.r?.panel?.foco.destinos ?? []} lado="izq" titulo="El foco · ir a">
    <div className={c.focoAnillo}>
      <span className={c.focoAura} aria-hidden />
      <svg className={c.focoSvg} viewBox="-172 -172 344 344" aria-hidden>
        <circle r="124" className={c.focoFondo} />
        {arcos.map((a, i) => <path key={i} d={a.d} className={c.arco} data-lleno={a.lleno || undefined} data-siguiente={a.siguiente || undefined} />)}
        {marcas.map((m, i) => <circle key={i} cx={m.x} cy={m.y} r={m.lleno ? 7 : 4.6} className={c.marca} data-lleno={m.lleno || undefined} />)}
      </svg>
      <button type="button" className={`${c.focoBoton} nopan`} aria-label={`${titulo}. Abrir el marcador`}
        onClick={() => (nivel === 'lejos' ? abrirPieza('centro') : hondo({ tipo: 'foco' }))}>
        <span className={c.focoCeja}>El foco</span>
        <span className={c.focoCifra}><b>{f ? nS : '·'}</b><small>/{metaS}</small></span>
        <span className={c.focoUnidad}>videos largos esta semana</span>
        <span className={c.focoFila}>
          <span><b>{f ? nM : '·'}</b>/{metaM} {f?.mes.nombre ?? 'mes'}</span>
          <i aria-hidden />
          <span>{datos.mrr ? <><b data-sensible>{datos.mrr.replace(/\s*USD$/, '')}</b> MRR</> : datos.mrrOculto ? 'MRR oculto' : 'MRR …'}</span>
        </span>
      </button>
    </div>
    </ConDestinos>
    <p className={c.siguiente} data-testid="siguiente">
      <b>Lo siguiente</b>
      {g ? <span>{diaDe(g.start, datos.hoy)} · {horaDe(g.start)} · {tituloLimpio(g.title)}</span> : <span>sin bloque para grabar esta semana</span>}
    </p>
  </div>
}

// ── El vehículo: el embudo en sonrisa ──

export const EMBUDO_NODO = { x: 0, y: 300, w: 1080, h: 460 }
const X0 = EMBUDO_NODO.x - EMBUDO_NODO.w / 2, Y0 = EMBUDO_NODO.y - EMBUDO_NODO.h / 2

export function Embudo() {
  const { datos, abrirPieza, enVivo } = usePanel()
  const nivel = useNivel()
  const vivo = useVivo({ x: 0, y: 190, w: 960, h: 200 })
  const [abierta, setAbierta] = useState<number | null>(null)
  const { d, estaciones: puntos } = useMemo(() => sonrisa(6), [])
  const def = datos.r?.panel?.embudo
  const iCuello = datos.es.findIndex(s => s.cuello)
  const lazo = `M ${EMBUDO.x1} ${EMBUDO.y + 8} C ${EMBUDO.x1 + 120} 470, 330 534, 0 534 C -330 534, ${EMBUDO.x0 - 120} 470, ${EMBUDO.x0} ${EMBUDO.y + 8}`
  const kCuello = iCuello >= 0 ? (iCuello + 0.5) / 6 : 0.42
  // De lejos, un clic acerca al embudo; de cerca, cada casilla abre su ficha con sus destinos reales.
  const tocar = (i: number) => { if (nivel === 'lejos') abrirPieza('embudo'); else setAbierta(a => (a === i ? null : i)) }
  useEffect(() => { if (nivel === 'lejos') setAbierta(null) }, [nivel])
  const sel = abierta !== null ? { s: datos.es[abierta], k: CLAVES_ESTACION[abierta], p: puntos[abierta] } : null
  return <div style={{ position: 'relative', width: EMBUDO_NODO.w, height: EMBUDO_NODO.h }} data-testid="embudo" onMouseLeave={() => setAbierta(null)} data-ficha-abierta={sel ? true : undefined}>
    <svg className={c.embudo} width={EMBUDO_NODO.w} height={EMBUDO_NODO.h} viewBox={`${X0} ${Y0} ${EMBUDO_NODO.w} ${EMBUDO_NODO.h}`}>
      <defs>
        <linearGradient id="pc-embudo" x1={EMBUDO.x0} x2={EMBUDO.x1} y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8c27f1" /><stop offset="0.45" stopColor="#b25cf5" /><stop offset="0.62" stopColor="#ff9101" /><stop offset="1" stopColor="#cc7301" />
        </linearGradient>
      </defs>
      <path d={lazo} className={c.lazo} />
      {def?.lazo && <text x={0} y={524} textAnchor="middle" className={c.lazoTexto}>{def.lazo}</text>}
      <path d={d} className={c.embudoHalo} stroke="url(#pc-embudo)" />
      <path d={d} className={c.embudoLinea} stroke="url(#pc-embudo)" />
      {/* La gente que corre de marketing a lo recurrente: casi toda se queda en el cuello. Solo de cerca. */}
      {vivo && Array.from({ length: 12 }, (_, i) => {
        const pasa = i % 4 === 3
        const dur = pasa ? 9 : 5.2
        return <circle key={i} r={pasa ? 8 : 6.5} className={pasa ? c.genteOro : c.gente} opacity="0">
          <animateMotion dur={`${dur}s`} repeatCount="indefinite" begin={`${-(i * 0.83).toFixed(2)}s`} path={d} keyPoints={pasa ? '0;1' : `0;${kCuello.toFixed(3)}`} keyTimes="0;1" calcMode="linear" />
          <animate attributeName="opacity" dur={`${dur}s`} repeatCount="indefinite" begin={`${-(i * 0.83).toFixed(2)}s`} values={pasa ? '0;0.95;0.95;0' : '0;0.85;0.85;0'} keyTimes={pasa ? '0;0.06;0.9;1' : '0;0.08;0.8;1'} />
        </circle>
      })}
      {datos.es.map((s, i) => {
        const p = puntos[i], k = CLAVES_ESTACION[i], e = def?.estaciones[k]
        const n = datos.numeros[k]
        const enc = s.encendidas > 0
        return <g key={s.columna} className={`${c.estacion} nopan`} data-cuello={s.cuello || undefined} data-encendida={enc || undefined} data-abierta={abierta === i || undefined} data-testid={`estacion-${k}`}
          tabIndex={0} role="button" aria-label={`${e?.nombre ?? s.columna}: ${n ? `${n.valor} ${n.unidad}` : 'sin número todavía'}${s.cuello ? '. El cuello' : ''}`}
          onClick={() => tocar(i)} onMouseEnter={() => { if (nivel !== 'lejos') setAbierta(i) }} onKeyDown={ev => { if (ev.key === 'Enter') tocar(i) }}>
          <circle cx={p.x} cy={p.y} r={46} className={c.estacionHalo} />
          {s.cuello && <circle cx={p.x} cy={p.y} r={30} className={c.cuelloLatido} />}
          <circle cx={p.x} cy={p.y} r={s.cuello ? 19 : 14} className={c.estacionPunto} />
          {s.cuello && <text x={p.x} y={p.y - 84} textAnchor="middle" className={c.cuelloRotulo}>el cuello</text>}
          <text x={p.x} y={p.y - 34} textAnchor="middle" className={c.estacionCifra}>
            {enVivo && (n?.sensible || e?.numero === 'mrr') ? <tspan className={c.estacionUnidad} fontSize={20}>oculto en vivo</tspan>
              : n ? <tspan>{n.valor}</tspan> : <tspan className={c.estacionUnidad} fontSize={20}>sin número</tspan>}
          </text>
          <text x={p.x} y={p.y + 48} textAnchor="middle" className={c.estacionNombre}>{e?.nombre ?? s.columna}</text>
          <text x={p.x} y={p.y + 68} textAnchor="middle" className={c.estacionUnidad}>{n?.corta ?? (n ? '' : `${s.encendidas} de ${s.etapas.length} con número`)}</text>
        </g>
      })}
    </svg>
    {/* La ficha de una casilla: su número con su unidad, su etapa del embudo y sus destinos reales. */}
    {sel && <div className={`${c.casilla} nopan`} style={{ left: sel.p.x - X0, top: sel.p.y - Y0 + 66 }} data-testid={`casilla-${sel.k}`}>
      <p className={c.casillaTitulo}>{def?.estaciones[sel.k].nombre ?? sel.s.columna} <small>{sel.s.columna}</small></p>
      <p className={c.casillaDato} data-sensible={datos.numeros[sel.k]?.sensible || undefined}>{datos.numeros[sel.k] ? `${datos.numeros[sel.k]!.valor} ${datos.numeros[sel.k]!.unidad}` : `${sel.s.encendidas} de ${sel.s.etapas.length} etapas con número`}</p>
      {sel.s.cuello && <p className={c.casillaCuello}>el cuello: «{sel.s.etapas.find(x => x.cuello)?.nombre}»</p>}
      <div className={c.botones} data-alinear="centro">{(def?.estaciones[sel.k].destinos ?? []).map(dd => <Ir key={dd.texto} d={dd} />)}</div>
    </div>}
  </div>
}

// ── El titular: lo que duele (el de El pulso) ──

export function Titular() {
  const { datos, hondo, enVivo } = usePanel()
  // En Modo en vivo no viajan cifras: solo el cuello (sus palabras, sin número).
  const partes: ReactNode[] = useMemo(() => {
    if (!enVivo) return titularLimpio(datos.pulsos, datos.vivos, datos.es)
    const cu = cuelloDelRecorrido(datos.es)
    return cu ? [`El cuello está en «${cu.etapa.nombre}».`] : ['Tu embudo, de punta a punta.']
  }, [datos.pulsos, datos.vivos, datos.es, enVivo])
  const duele = !enVivo && datos.pulsos.some(p => datos.vivos[p.organo]?.estado === 'duele')
  return <button type="button" className={`${c.titular} nopan`} onClick={() => hondo({ tipo: 'pulso' })} data-testid="titular" title="Abre El pulso completo">
    <span className={c.titularCeja} style={duele ? undefined : { color: 'var(--oro-tinta)' }}><i aria-hidden style={duele ? undefined : { background: 'var(--oro)' }} />{duele ? 'Lo que duele' : 'Cómo va'}</span>
    <p className={c.titularTexto}>{partes.map((x, i) => <span key={i}>{x}{i < partes.length - 1 ? ' ' : ''}</span>)}</p>
  </button>
}

/**
 * El titular de El pulso, con la misma regla (lo que duele, cuánto de su meta, y el cuello) y el texto limpio: el «porqué»
 * de cada órgano ya trae su punto final y su fecha con dos puntos, así que se une con punto y no se le añade otro.
 */
export function titularLimpio(pulsos: Pulso[], vivos: Partial<Record<Organo, DatosCartelOrgano>>, es: Estacion[]): ReactNode[] {
  const partes: ReactNode[] = []
  for (const p of pulsos) {
    const v = vivos[p.organo]
    if (v?.estado !== 'duele') continue
    const nombre = ORGANO_PULSO[p.organo].nombre
    partes.push(v.meta && v.meta.fraccion !== null
      ? <span key={p.organo}>{nombre} duele: va en el <em>{porcentaje(v.meta.fraccion)}</em> de tu meta de {v.meta.texto}.</span>
      : <span key={p.organo}>{nombre} duele. {(v.porque || 'duele').replace(/\.+\s*$/, '')}.</span>)
  }
  const cu = cuelloDelRecorrido(es)
  if (cu) partes.push(<span key="cuello">{cu.etapa.encendida ? `El cuello está en «${cu.etapa.nombre}».` : `El cuello, «${cu.etapa.nombre}», todavía no tiene número.`}</span>)
  if (!partes.length) partes.push(<span key="calma">Nada duele hoy.</span>)
  return partes
}
