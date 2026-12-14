'use client'
/**
 * El modo partida del globo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2, nodo REPRODUCTOR).
 *
 * Reproduce, paso a paso y turno por turno, una partida de la fase 1 sobre el mismo globo de la etapa 1: el jugador que mueve
 * en ORO y lo demás en penumbra (Luminorphism), sus declaraciones con arcos hacia quien le escribe, sus decisiones, cada tirada
 * del dado en su lugar con su p contra el d100 (LAVANDA), lo que el árbitro narra por fecha (MARFIL) y, al cierre de cada
 * turno, cómo quedó cada pregunta. Formas que se leen sin leer: ● jugador · ◆ dado · ■ árbitro.
 *
 * `usePartida` vive dentro de Globo.tsx: agrega sus capas (luz lavanda y arcos) sobre las del globo, pinta los pines en un
 * lienzo de DOM encima, mueve la cámara y presta la luz dorada del globo (iluminar). Al salir quita lo suyo y le devuelve al
 * globo su año, su luz y su cámara. Lo que decide (qué se enciende, a dónde mirar, el reloj) es puro: partida.ts.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Map as MapaML, GeoJSONSource, LayerSpecification, ExpressionSpecification } from 'maplibre-gl'
import { Dices, X, ChevronDown, Play, Pause, SkipBack, SkipForward, ChevronLeft, ChevronRight } from 'lucide-react'
import { tr, enIngles } from '@/shared/i18n'
import { leerJson, absoluta } from './datos'
import { coincide } from './estilo'
import { resolverIdPartida, type JuegoMontado } from './control'
import * as P from './partida'
import s from './partida.module.css'

// ── Las capas del modo partida (encima de las del globo; se agregan al entrar y se quitan al salir) ──

const LAVANDA = '#b49cff', LAVANDA_FUERTE = '#c9b8ff', ORO = '#ff9101', ORO_CLARO = '#ffac3d'
const FUENTE_ARCOS = 'partida-arcos'
const CAPAS_PARTIDA = ['partida-toca', 'partida-toca-borde', 'partida-arcos-halo', 'partida-arcos'] as const
function capaPartida(id: typeof CAPAS_PARTIDA[number]): LayerSpecification {
  const z = (...p: number[]) => ['interpolate', ['exponential', 1.4], ['zoom'], ...p] as unknown as ExpressionSpecification
  switch (id) {
    // Lo que toca el dado o el árbitro: un velo lavanda tenue y su contorno.
    case 'partida-toca': return { id, type: 'fill', source: 'paises', paint: { 'fill-color': LAVANDA, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 500 } } }
    case 'partida-toca-borde': return { id, type: 'line', source: 'paises', layout: { 'line-join': 'round' }, paint: { 'line-color': LAVANDA_FUERTE, 'line-width': z(1, 0.9, 5, 1.6, 8, 2.2), 'line-opacity': 0, 'line-opacity-transition': { duration: 500 } } }
    // Los mensajes privados: arcos de oro de quien habla hacia quien recibe.
    case 'partida-arcos-halo': return { id, type: 'line', source: FUENTE_ARCOS, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ORO, 'line-width': z(1, 5, 5, 9), 'line-blur': z(1, 4, 5, 7), 'line-opacity': 0.22 } }
    case 'partida-arcos': return { id, type: 'line', source: FUENTE_ARCOS, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ORO_CLARO, 'line-width': z(1, 1.3, 5, 2.2), 'line-opacity': 0.92 } }
  }
}
/** Dónde va cada capa: el velo lavanda bajo las fronteras; su borde y los arcos bajo los puntos de las ciudades. */
const ANTES: Record<typeof CAPAS_PARTIDA[number], string[]> = {
  'partida-toca': ['fronteras', 'paises-hover', 'ciudades'],
  'partida-toca-borde': ['paises-hover', 'ciudades'],
  'partida-arcos-halo': ['ciudades'],
  'partida-arcos': ['ciudades'],
}
function instalarCapas(m: MapaML): boolean {
  if (!m.getSource('paises')) return false
  try {
    if (!m.getSource(FUENTE_ARCOS)) m.addSource(FUENTE_ARCOS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    for (const id of CAPAS_PARTIDA) if (!m.getLayer(id)) m.addLayer(capaPartida(id), ANTES[id].find(x => m.getLayer(x)))
    return true
  } catch (e) { console.warn('[mundo] capas de la partida', e); return false }
}
function quitarCapas(m: MapaML) {
  try {
    for (const id of [...CAPAS_PARTIDA].reverse()) if (m.getLayer(id)) m.removeLayer(id)
    if (m.getSource(FUENTE_ARCOS)) m.removeSource(FUENTE_ARCOS)
  } catch { /* el mapa ya se fue */ }
}

// ── El hook ──

export interface OpcionesPartida {
  donde: 'seccion' | 'panel'
  mapa: RefObject<MapaML | null>
  listo: boolean
  /** El punto del nombre de un país de hoy (lo sabe el globo). */
  centroPais: (iso: string) => P.Punto | null
  /** El zoom al que `grados` caben en el espacio libre, y el del mundo entero. */
  zoomPara: (grados: number) => number
  zoomMundo: () => number
  /** El globo guarda su estado y pasa a «hoy»; al salir lo devuelve. */
  alEntrar: () => void
  alSalir: () => void
  /** La luz dorada del globo (sus `iluminados`); `suave`: solo el contorno se nota. */
  ponerLuz: (claves: string[], suave?: boolean) => void
  /** Ya cambió lo que se pinta encima (el globo vuelve a medir su encuadre y dónde no rotular). */
  alCambiarForma: () => void
  /** Desde la URL (?partida=…&turno=…&paso=…). */
  inicial?: { id: string; turno?: number; paso?: number } | null
  /** Si un punto queda detrás del planeta (en el globo; en el plano, nunca). La misma regla que los nombres del globo. */
  oculto: (lon: number, lat: number) => boolean
}

export function usePartida(o: OpcionesPartida) {
  const [indice, setIndice] = useState<P.IndicePartidas | null>(null)
  const [partida, setPartida] = useState<P.Partida | null>(null)
  const [pos, setPos] = useState<P.Pos>({ t: 0, p: 0 })
  const [reproduciendo, setReproduciendo] = useState(false)
  const [verLista, setVerLista] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const vivo = useRef({ partida: null as P.Partida | null, pos: { t: 0, p: 0 } as P.Pos, reproduciendo: false, capas: false })
  vivo.current.partida = partida; vivo.current.pos = pos; vivo.current.reproduciendo = reproduciendo
  const opts = useRef(o)
  opts.current = o
  const lienzoPines = useRef<HTMLDivElement>(null)

  const leerIndice = useCallback(async (): Promise<P.IndicePartidas | null> => {
    // La fase 1 y los motores v2/v3 en un solo índice (partida-globo.ts).
    const i = await P.leerIndicePartidas().catch(() => null)
    setIndice(i)
    return i
  }, [])

  // ── Entrar, moverse, salir ──
  const cargar = useCallback(async (consulta: string, donde?: { turno?: number; paso?: number }): Promise<{ ok: boolean; detalle: string }> => {
    setCargando(true); setError(null)
    try {
      const i = indice ?? await leerIndice()
      const lista = i?.partidas ?? []
      const id = resolverIdPartida(consulta, lista.map(p => ({ id: p.id, titulo: p.titulo, numero: p.numero })))
      const e = lista.find(p => p.id === id)
      if (!e) return { ok: false, detalle: lista.length ? `No encontré la partida "${consulta}".` : 'No hay partidas en este equipo (node arbrain/scripts/mundo/partidas.mjs).' }
      const pt = vivo.current.partida?.id === e.id ? vivo.current.partida : P.normalizarPartida(await leerJson<unknown>(absoluta(e.archivo)), e.numero)
      if (!pt) return { ok: false, detalle: `No pude leer la partida ${e.id}.` }
      if (!vivo.current.partida) opts.current.alEntrar()
      const nueva = P.acotar(pt, { t: (donde?.turno ?? 1) - 1, p: (donde?.paso ?? 1) - 1 })
      vivo.current.partida = pt; vivo.current.pos = nueva
      setPartida(pt); setPos(nueva); setReproduciendo(false); setVerLista(false)
      const est = P.estadoDe(pt, nueva, false)
      return { ok: true, detalle: `Partida «${pt.titulo}» cargada: turno ${est.turno} de ${est.turnos}, paso ${est.paso} de ${est.pasos}. ${P.describirPaso(pt, P.pasoDe(pt, nueva))}` }
    } catch (err) {
      const d = err instanceof Error ? err.message : String(err)
      setError(d)
      return { ok: false, detalle: `No pude cargar la partida: ${d}` }
    } finally { setCargando(false) }
  }, [indice, leerIndice])

  const salir = useCallback(async () => {
    const m = opts.current.mapa.current
    setReproduciendo(false)
    if (!vivo.current.partida) return
    vivo.current.partida = null
    setPartida(null)
    if (m) quitarCapas(m)
    vivo.current.capas = false
    opts.current.alSalir()
  }, [])

  const ir = useCallback((d: P.Pos) => { const pt = vivo.current.partida; if (pt) { const n = P.acotar(pt, d); vivo.current.pos = n; setPos(n) } }, [])
  const paso = (d: 1 | -1) => { const pt = vivo.current.partida; if (pt) { setReproduciendo(false); ir(P.moverPaso(pt, vivo.current.pos, d)) } }
  const turno = (d: 1 | -1) => { const pt = vivo.current.partida; if (pt) { setReproduciendo(false); ir(P.moverTurno(pt, vivo.current.pos, d)) } }
  const alternar = () => {
    const pt = vivo.current.partida
    if (!pt) return
    if (!reproduciendo && P.esUltimo(pt, vivo.current.pos)) ir({ t: 0, p: 0 })
    setReproduciendo(r => !r)
  }

  // La URL (?partida=…): una vez, cuando el globo ya tiene sus países.
  const inicialHecho = useRef(false)
  useEffect(() => {
    if (inicialHecho.current || !o.listo || !o.inicial?.id) return
    const m = o.mapa.current
    if (!m) return
    const intentar = () => {
      if (inicialHecho.current || !m.getSource('paises')) return
      inicialHecho.current = true
      void cargar(o.inicial!.id, { turno: o.inicial!.turno, paso: o.inicial!.paso })
    }
    intentar()
    if (!inicialHecho.current) { m.on('idle', intentar); return () => { m.off('idle', intentar) } }
  }, [o.listo, o.inicial, o.mapa, cargar])

  // ── Lo que se ve en el globo en cada paso ──
  const foco = useMemo(() => partida ? P.focoDe(partida, pos, iso => opts.current.centroPais(iso)) : null, [partida, pos])
  useEffect(() => {
    const m = o.mapa.current
    if (!m || !o.listo || !partida || !foco) return
    let vigente = true
    const aplicar = () => {
      if (!vigente) return
      if (!vivo.current.capas) vivo.current.capas = instalarCapas(m)
      if (!vivo.current.capas) return
      m.off('idle', aplicar)
      opts.current.ponerLuz(foco.oro, foco.oroSuave)
      if (m.getLayer('partida-toca')) {
        m.setPaintProperty('partida-toca', 'fill-opacity', coincide(foco.tocados, 0.13, 0))
        m.setPaintProperty('partida-toca-borde', 'line-opacity', coincide(foco.tocados, 0.8, 0))
      }
      ;(m.getSource(FUENTE_ARCOS) as GeoJSONSource | undefined)?.setData(P.arcosGeo(foco.arcos))
      // La cámara: lo que importa en este paso, en el espacio libre entre la cabecera y la tarjeta.
      const e = P.encuadre(foco.mirar, foco.grados)
      const reducir = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (e) {
        const zoom = Math.max(opts.current.zoomMundo(), Math.min(5.4, opts.current.zoomPara(e.grados)))
        m.flyTo({ center: [e.lon, Math.max(-70, Math.min(75, e.lat))], zoom, pitch: 0, bearing: 0, duration: reducir ? 0 : 1300, curve: 1.25, essential: true })
      } else {
        const c = foco.pines.length ? P.encuadre(foco.pines.map(x => [x.lon, x.lat] as P.Punto), 40) : null
        m.flyTo({ center: [c?.lon ?? m.getCenter().lng, c ? Math.max(-30, Math.min(45, c.lat)) : 22], zoom: opts.current.zoomMundo(), pitch: 0, bearing: 0, duration: reducir ? 0 : 1500, essential: true })
      }
      m.triggerRepaint()
    }
    aplicar()
    if (!vivo.current.capas) m.on('idle', aplicar)
    return () => { vigente = false; m.off('idle', aplicar) }
  }, [foco, partida, o.listo, o.mapa])

  // ── Reproducir: cada paso dura lo que se tarda en leerlo mirando ──
  useEffect(() => {
    if (!reproduciendo || !partida) return
    const actual = P.pasoDe(partida, pos)
    const id = setTimeout(() => {
      if (P.esUltimo(partida, pos)) { setReproduciendo(false); return }
      ir(P.moverPaso(partida, pos, 1))
    }, P.duracionPaso(actual))
    return () => clearTimeout(id)
  }, [reproduciendo, partida, pos, ir])

  // ── Los pines siguen al globo en cada cuadro (y se esconden detrás del planeta) ──
  useEffect(() => {
    const m = o.mapa.current
    if (!m || !o.listo || !partida) return
    const posicionar = () => {
      const capa = lienzoPines.current
      if (!capa) return
      capa.querySelectorAll<HTMLElement>('[data-lon]').forEach(el => {
        const lon = Number(el.dataset.lon), lat = Number(el.dataset.lat)
        const oculto = opts.current.oculto(lon, lat)
        const q = m.project([lon, lat])
        if (oculto || !Number.isFinite(q.x) || !Number.isFinite(q.y)) { el.setAttribute('data-oculto', ''); return }
        el.removeAttribute('data-oculto')
        el.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`
      })
    }
    // Al quedar quieta la cámara, el globo vuelve a medir dónde no rotular (los rótulos de los pines llevan data-veta).
    const remedir = () => opts.current.alCambiarForma()
    m.on('render', posicionar)
    m.on('moveend', remedir)
    posicionar()
    return () => { m.off('render', posicionar); m.off('moveend', remedir) }
  }, [o.listo, o.mapa, partida, foco])

  // Al desmontar el globo con una partida puesta, las capas se van con el mapa; nada que limpiar aquí.

  // ── Para Levy (control.ts) ──
  const juego: JuegoMontado = useMemo(() => ({
    cargar: (id, d) => cargar(id, d),
    ir: async (t, p) => { setReproduciendo(false); ir({ t: t - 1, p: (p ?? 1) - 1 }) },
    reproducir: () => { const pt = vivo.current.partida; if (!pt) return; if (P.esUltimo(pt, vivo.current.pos)) ir({ t: 0, p: 0 }); setReproduciendo(true) },
    pausar: () => setReproduciendo(false),
    salir,
    estado: () => vivo.current.partida ? P.estadoDe(vivo.current.partida, vivo.current.pos, vivo.current.reproduciendo) : null,
    describir: () => { const pt = vivo.current.partida; return pt ? P.describirPartida(P.estadoDe(pt, vivo.current.pos, vivo.current.reproduciendo), pt) : null },
  }), [cargar, ir, salir])

  const forma = `${partida?.id ?? ''}|${pos.t}|${pos.p}|${verLista}|${error ?? ''}`
  useLayoutEffect(() => { o.alCambiarForma() }, [forma]) // eslint-disable-line react-hooks/exhaustive-deps

  const actual = partida ? P.pasoDe(partida, pos) : null
  const ui = {
    cabecera: partida && actual ? <Cabecera partida={partida} pos={pos} paso={actual} /> : null,
    abajo: partida && actual ? <div className={s.abajo} data-veta data-encuadre-abajo>
      <Tarjeta partida={partida} paso={actual} pos={pos} />
      <Controles partida={partida} pos={pos} reproduciendo={reproduciendo} onPaso={paso} onTurno={turno} onAlternar={alternar}
        onIr={(t, p) => { setReproduciendo(false); ir({ t, p }) }} donde={o.donde} />
    </div> : null,
    herramientas: <Herramientas activa={partida} indice={indice} verLista={verLista} cargando={cargando} error={error}
      onAbrir={() => { setVerLista(v => !v); if (!indice) void leerIndice() }} onElegir={id => void cargar(id)} onSalir={() => void salir()} />,
    pines: partida && foco ? <div ref={lienzoPines} className={s.pines} aria-hidden>
      {foco.pines.map(x => <span key={x.id} className={s.pin} data-lon={x.lon} data-lat={x.lat} data-tipo={x.tipo} data-pasa={x.ocurre || undefined} data-actual={x.actual || undefined}>
        <i />{x.actual && x.tipo === 'dado' && <b>{x.valor}</b>}{x.actual && <span data-veta>{x.nombre}</span>}
      </span>)}
      {actual?.tipo === 'declaracion' && actorSede(partida, actual.actor) && (() => { const a = actorSede(partida, actual.actor)!; return <span className={s.pin} data-lon={a.lon} data-lat={a.lat} data-tipo="origen" data-actual><i /></span> })()}
      {foco.destinos.map(d => <span key={`d-${d.nombre}`} className={s.pin} data-lon={d.lon} data-lat={d.lat} data-tipo="destino" data-actual><i /><span data-veta>{d.nombre}</span></span>)}
    </div> : null,
  }
  return { activa: !!partida, partida, pos, reproduciendo, juego, ui, forma, clase: s.raiz }
}

const actorSede = (pt: P.Partida, id: string) => { const a = P.actorDe(pt, id); return a?.sede ? { lon: a.sede.lon, lat: a.sede.lat } : null }
const idioma = () => (enIngles() ? 'en' : 'es') as 'es' | 'en'

// ── Lo que se ve encima ──

function Cabecera({ partida, pos, paso }: { partida: P.Partida; pos: P.Pos; paso: P.Paso }) {
  const r = P.relojDe(partida.turnos[pos.t], paso, idioma())
  return <header className={s.cabecera}>
    <p className={s.ceja} data-veta>{tr('Partida {n}', { n: partida.numero })} · <b>{tr('turno {t} de {n}', { t: pos.t + 1, n: partida.turnos.length })}</b></p>
    <h1 className={s.reloj} data-veta data-encuadre-arriba data-periodo={r.periodo || undefined} aria-live="polite"><em>{r.grande}</em> {r.resto}</h1>
    <p className={s.subtitulo} data-veta>{partida.titulo}</p>
  </header>
}

/** «Israel habla», «Israel decide», «El dado», «Lo que pasó», «Cierre del turno». */
function Quien({ partida, paso, pos }: { partida: P.Partida; paso: P.Paso; pos: P.Pos }) {
  const a = P.actorDe(partida, paso.actor)
  const texto = paso.tipo === 'declaracion' ? tr('{actor} habla', { actor: a?.corto ?? paso.actor ?? '' })
    : paso.tipo === 'acciones' ? tr('{actor} decide', { actor: a?.corto ?? paso.actor ?? '' })
      : paso.tipo === 'evento' ? tr('El dado · {d}', { d: paso.dado })
        : paso.tipo === 'hecho' ? tr('Lo que pasó · {fecha}', { fecha: P.fechaCorta(paso.fecha, idioma()) })
          : tr('Cierre del turno {t}', { t: pos.t + 1 })
  return <p className={s.quien}>
    <i className={s.forma} data-de={paso.decide} data-vacio={paso.tipo === 'evento' && !paso.ocurre ? '' : undefined} aria-hidden />
    <strong>{texto}</strong>
    <small>{tr('paso {p} de {n}', { p: pos.p + 1, n: partida.turnos[pos.t].pasos.length })}</small>
  </p>
}

function Tarjeta({ partida, paso, pos }: { partida: P.Partida; paso: P.Paso; pos: P.Pos }) {
  return <section key={paso.id} className={`${s.tarjeta} ${s.vidrio}`} data-decide={paso.decide} data-tipo={paso.tipo} data-entra aria-live="polite"
    aria-label={P.describirPaso(partida, paso)}>
    <Quien partida={partida} paso={paso} pos={pos} />
    {paso.tipo === 'declaracion' && <>
      <p className={s.cita} title={paso.declaracion}>«{P.primeraFrase(paso.declaracion, 170)}»</p>
      {paso.mensajes.length > 0 && <p className={s.nota}><b>{tr('Mensajes privados')}</b>
        {paso.mensajes.map(m => <span key={m.para} className={s.para} title={m.texto}>→ {P.actorDe(partida, m.para)?.corto ?? m.para}</span>)}</p>}
    </>}
    {paso.tipo === 'acciones' && <ul className={s.decisiones}>
      {paso.decisiones.slice(0, 3).map((d, i) => <li key={i} title={[d.accion, d.cuando && `${tr('Cuándo')}: ${d.cuando}`, d.condicion && `${tr('Condición')}: ${d.condicion}`].filter(Boolean).join('\n')}>
        <span>{P.clausula(d.accion, 92)}{d.condicion ? <em>{tr('con condición')}</em> : null}</span>
      </li>)}
      {paso.decisiones.length > 3 && <li className={s.mas}><span>{tr('y {n} decisiones más', { n: paso.decisiones.length - 3 })}</span></li>}
    </ul>}
    {paso.tipo === 'evento' && <Dado partida={partida} paso={paso} />}
    {paso.tipo === 'hecho' && <p className={s.dice} title={paso.texto}>{P.primeraFrase(paso.texto, 190)}</p>}
    {paso.tipo === 'cierre' && <Cierre partida={partida} paso={paso} />}
  </section>
}

/** El dado: el evento, la barra de 1 a 100 con la zona donde pasa (≤ 100·p), dónde cayó y, si un jugador decidió algo, eso. */
function Dado({ partida, paso }: { partida: P.Partida; paso: P.PasoEvento }) {
  const j = paso.jugador
  const a = j ? P.actorDe(partida, j.actor) : null
  const umbral = Math.max(0, Math.min(100, paso.umbral))
  return <>
    <p className={s.dice} title={paso.texto}>{P.primeraFrase(paso.texto.replace(/\s*\(P\d{2}(?:[,;]\s*P\d{2})*\)\s*$/, ''), 170)}</p>
    <div className={s.dado}>
      <div className={s.barra} role="img" aria-label={tr('Probabilidad {p}; el dado sacó {v} de 100', { p: P.porcentaje(paso.p), v: paso.valor })}>
        {/* El rótulo de la zona: junto a su borde, sin salirse de la barra en los extremos (p muy chica o muy grande). */}
        <span className={s.zonaRotulo} style={umbral < 18 ? { left: 0 } : umbral > 82 ? { right: 0 } : { left: `${umbral}%`, transform: 'translateX(-50%)' }}>
          {tr('pasa si sale ≤ {u}', { u: Number.isInteger(umbral) ? umbral : umbral.toFixed(1) })}</span>
        <span className={s.pista}><span className={s.zona} style={{ width: `${umbral}%` }} /></span>
        <span key={paso.id} className={s.cae} data-pasa={paso.ocurre || undefined} data-entra style={{ left: `${Math.max(2.5, Math.min(97.5, paso.valor))}%` }}><i /><b>{paso.valor}</b></span>
        <span className={s.extremos} aria-hidden><span>1</span><span>100</span></span>
      </div>
      <div className={s.veredicto} data-pasa={paso.ocurre || undefined}>
        <strong>{paso.ocurre ? tr('Pasa') : tr('No pasa')}</strong>
        <small>{tr('p {p} · salió {v}', { p: P.porcentaje(paso.p), v: paso.valor })}</small>
      </div>
    </div>
    {j && a && <p className={s.contra} data-encima={j.encima || undefined}>
      <i className={s.forma} data-de="jugador" aria-hidden />
      <span><b>{a.corto}</b> {j.sentido === 'en_contra' ? tr('había decidido') : tr('quería')} <q>{P.recortar(j.cita, 120)}</q>
        <em>{j.encima ? tr('el dado le pasó por encima') : tr('el dado le dio la razón')}</em></span>
    </p>}
  </>
}

function Cierre({ partida, paso }: { partida: P.Partida; paso: P.PasoCierre }) {
  const { vencen, resto } = P.resolucionesDelCierre(paso)
  const q = (id: string) => partida.preguntas.find(x => x.id === id)
  return <>
    {vencen.length > 0 ? <ul className={s.vencen}>
      {vencen.slice(0, 6).map(r => <li key={r.id} data-estado={r.estado} title={r.explicacion}>
        <b>{r.id}</b><span>{q(r.id)?.corta ?? P.recortar(q(r.id)?.pregunta ?? r.id, 70)}</span>
        <strong>{r.estado === 'si' ? tr('sí') : r.estado === 'no' ? tr('no') : tr('abierta')}</strong>
      </li>)}
    </ul> : <p className={s.dice}>{tr('Ninguna pregunta vence en este turno.')}</p>}
    {resto.length > 0 && <p className={s.chips} aria-label={tr('Preguntas que siguen abiertas')}>
      {resto.map(r => <span key={r.id} data-estado={r.estado} title={`${q(r.id)?.corta ?? r.id}: ${r.explicacion}`}>{r.id}</span>)}
    </p>}
  </>
}

function Controles({ partida, pos, reproduciendo, onPaso, onTurno, onAlternar, onIr, donde }: {
  partida: P.Partida; pos: P.Pos; reproduciendo: boolean; onPaso: (d: 1 | -1) => void; onTurno: (d: 1 | -1) => void; onAlternar: () => void
  onIr: (t: number, p: number) => void; donde: 'seccion' | 'panel'
}) {
  const primero = pos.t === 0 && pos.p === 0, ultimo = P.esUltimo(partida, pos)
  const columnas = partida.turnos.map(t => `${t.pasos.length}fr`).join(' ')
  const meses = (t: P.TurnoPartida) => {
    const a = P.partesFecha(t.desde, idioma()), b = P.partesFecha(t.hasta, idioma())
    if (!a || !b) return t.id
    return a.mes === b.mes ? `${a.mes} ${a.anio}` : `${a.mes}–${b.mes} ${b.anio}`
  }
  return <div className={`${s.controles} ${s.vidrio}`}>
    <div className={s.botones}>
      <button type="button" onClick={() => onTurno(-1)} disabled={primero} aria-label={tr('Turno anterior')} title={tr('Turno anterior')}><SkipBack size={14} aria-hidden /></button>
      <button type="button" onClick={() => onPaso(-1)} disabled={primero} aria-label={tr('Paso anterior')} title={tr('Paso anterior')}><ChevronLeft size={16} aria-hidden /></button>
      <button type="button" className={s.play} onClick={onAlternar} aria-pressed={reproduciendo} aria-label={reproduciendo ? tr('Pausar la partida') : tr('Reproducir la partida')}
        title={reproduciendo ? tr('Pausar') : tr('Reproducir')}>{reproduciendo ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}</button>
      <button type="button" onClick={() => onPaso(1)} disabled={ultimo} aria-label={tr('Paso siguiente')} title={tr('Paso siguiente')}><ChevronRight size={16} aria-hidden /></button>
      <button type="button" onClick={() => onTurno(1)} disabled={ultimo} aria-label={tr('Turno siguiente')} title={tr('Turno siguiente')}><SkipForward size={14} aria-hidden /></button>
    </div>
    <div className={s.linea}>
      <div className={s.turnos} style={{ gridTemplateColumns: columnas }}>
        {partida.turnos.map((t, ti) => <button key={t.id} type="button" className={s.turno} aria-label={tr('Turno {t}: ir a un paso', { t: ti + 1 })}
          onClick={e => { const r = e.currentTarget.getBoundingClientRect(); onIr(ti, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * t.pasos.length)) }}>
          {t.pasos.map((x, pi) => <i key={x.id} data-de={x.decide} data-hecho={ti < pos.t || (ti === pos.t && pi < pos.p) ? '' : undefined} data-ahora={ti === pos.t && pi === pos.p ? '' : undefined} />)}
        </button>)}
      </div>
      <div className={s.pie}>
        <div className={s.rotulos} style={{ gridTemplateColumns: columnas, flex: 1 }}>
          {partida.turnos.map((t, ti) => <span key={t.id} data-ahora={ti === pos.t ? '' : undefined}>{donde === 'panel' ? `T${ti + 1}` : `${tr('Turno {t}', { t: ti + 1 })} · ${meses(t)}`}</span>)}
        </div>
        <span className={s.leyenda} aria-label={tr('Quién decide')}>
          <span><i className={s.forma} data-de="jugador" aria-hidden />{tr('jugador')}</span>
          <span><i className={s.forma} data-de="dado" aria-hidden />{tr('dado')}</span>
          <span><i className={s.forma} data-de="arbitro" aria-hidden />{tr('árbitro')}</span>
        </span>
      </div>
    </div>
  </div>
}

function Herramientas({ activa, indice, verLista, cargando, error, onAbrir, onElegir, onSalir }: {
  activa: P.Partida | null; indice: P.IndicePartidas | null; verLista: boolean; cargando: boolean; error: string | null
  onAbrir: () => void; onElegir: (id: string) => void; onSalir: () => void
}): ReactNode {
  return <>
    <button type="button" className={s.elegir} data-activa={activa ? '' : undefined} aria-expanded={verLista} aria-haspopup="menu"
      title={activa ? tr('Cambiar de partida') : tr('Ver jugar una partida sobre el globo')} onClick={onAbrir}>
      <Dices size={15} aria-hidden /><span>{activa ? tr('Partida {n}', { n: activa.numero }) : tr('Partidas')}</span><ChevronDown size={12} aria-hidden />
    </button>
    {activa && <button type="button" className={s.salir} onClick={onSalir} aria-label={tr('Salir de la partida')} title={tr('Salir de la partida: el globo vuelve a como estaba')}><X size={15} aria-hidden /></button>}
    {verLista && <div className={s.lista} role="menu" aria-label={tr('Partidas')} data-veta>
      <p>{tr('Partidas para ver jugar')}</p>
      {!indice ? <p className={s.vacia}>{cargando ? tr('Leyendo…') : error ?? tr('Leyendo las partidas…')}</p>
        : !indice.partidas.length ? <p className={s.vacia}>{tr('No hay partidas en este equipo. Se generan con node arbrain/scripts/mundo/partidas.mjs.')}</p>
          : indice.partidas.map(p => <button key={p.id} type="button" role="menuitem" aria-current={activa?.id === p.id || undefined} onClick={() => onElegir(p.id)}>
            <b>{p.numero}</b><span>{p.titulo}</span><small>{p.origen === 'fase-1' ? tr('fase 1') : p.origen === 'motor-v3' ? tr('motor v3') : p.origen === 'motor-v2' ? tr('motor v2') : p.origen} · {p.pasos > 0 ? tr('{t} turnos · {n} pasos', { t: p.turnos, n: p.pasos }) : tr('{t} turnos', { t: p.turnos })}</small>
          </button>)}
    </div>}
  </>
}
