'use client'
/**
 * El panel vivo de un órgano (30 nov 2026): se abre ahí mismo, donde la cámara acaba de volar, y pinta las vistas de
 * siempre (no se duplica un dato): el calendario de hoy, Salud, Finanzas, Business Intelligence, Estrategia, Contenido, El
 * pulso de Tu negocio y el marcador del canal. Mi norte y la Arquitectura de Marketing (NOVA) son piezas propias, leídas de
 * «Mis términos» y de `nova.json`. En Modo en vivo, las cifras sensibles del panel se velan (`useVeloCifras`).
 */
import dynamic from 'next/dynamic'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useFuente } from '@/features/cabina/datos'
import { URL_EMBUDO, type RespuestaEmbudo } from '@/features/negocio/embudo'
import { altoCielo, cielo, cuentaEstados, filaCielo, esCifraSensible, hace, ORGANO, type EstadoTermino, type IdOrgano, type Termino } from './modelo'
import type { Nucleo, Senal } from './useSenales'
import type { RespuestaNorte, EstadoNova } from './nova'
import { ICONO_ORGANO } from './iconos'
import { RUTA_CAMPOS, type EstadoCampo } from './campos'
import c from './cerebro.module.css'

const espera = () => <div className={c.panelEspera} aria-busy="true"><span /><span /><span /></div>
const VistaCalendario = dynamic(() => import('@/features/cabina/vistas/Calendario').then(m => m.VistaCalendario), { loading: espera })
const VistaSalud = dynamic(() => import('@/features/cabina/vistas/Salud').then(m => m.VistaSalud), { loading: espera })
const VistaFinanzas = dynamic(() => import('@/features/cabina/vistas/Finanzas').then(m => m.VistaFinanzas), { loading: espera })
const VistaBI = dynamic(() => import('@/features/cabina/vistas/BI').then(m => m.VistaBI), { loading: espera })
const VistaEstrategia = dynamic(() => import('@/features/cabina/vistas/Estrategia').then(m => m.VistaEstrategia), { loading: espera })
const VistaContenido = dynamic(() => import('@/features/cabina/vistas/Contenido').then(m => m.VistaContenido), { loading: espera })
const ElPulso = dynamic(() => import('@/features/negocio/ElPulso').then(m => m.ElPulso), { loading: espera })
const PanelEmbudo = dynamic(() => import('@/features/negocio/PanelEmbudo').then(m => m.PanelEmbudo), { loading: espera })
const CanalLevy = dynamic(() => import('@/features/negocio/CanalLevy').then(m => m.CanalLevy), { loading: espera })

type Norte = Extract<RespuestaNorte, { activo: true }>

interface Pestana { id: string; nombre: string; cuerpo: () => ReactNode }

/**
 * Modo en vivo: vela (desenfoca) cada elemento cuyo texto propio trae una cifra sensible. Recorre el panel al abrir y cada
 * vez que cambia (las vistas llegan solas); al apagarlo, quita el velo. No toca lo que no es texto.
 */
export function useVeloCifras(raiz: React.RefObject<HTMLElement | null>, activo: boolean) {
  useEffect(() => {
    const el = raiz.current
    if (!el) return
    const ATR = 'data-cerebro-velado'
    const limpiar = () => el.querySelectorAll(`[${ATR}]`).forEach(x => x.removeAttribute(ATR))
    if (!activo) { limpiar(); return }
    let cuadro = 0
    const pasar = () => {
      cuadro = 0
      const marcados = new Set<Element>()
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const p = n.parentElement
        if (!p || marcados.has(p) || p.closest('[data-velo-libre]')) continue
        if (esCifraSensible(n.textContent ?? '')) marcados.add(p)
      }
      el.querySelectorAll(`[${ATR}]`).forEach(x => { if (!marcados.has(x)) x.removeAttribute(ATR) })
      marcados.forEach(x => x.setAttribute(ATR, ''))
    }
    pasar()
    const obs = new MutationObserver(() => { if (!cuadro) cuadro = requestAnimationFrame(pasar) })
    obs.observe(el, { subtree: true, childList: true, characterData: true })
    return () => { obs.disconnect(); if (cuadro) cancelAnimationFrame(cuadro); limpiar() }
  }, [raiz, activo])
}

const BRILLO: Record<Senal['brillo'], string> = { vivo: 'dato reciente', tibio: 'dato viejo', apagado: 'nadie lo alimenta', leyendo: 'leyendo', oculto: 'oculto en vivo' }

export function PanelOrgano({ id, senal, nucleo, norte, enVivo, ahora, cerrar }: {
  id: IdOrgano; senal: Senal; nucleo: Nucleo; norte: Norte | null; enVivo: boolean; ahora: number; cerrar: () => void
}) {
  const def = ORGANO[id]
  const Icono = ICONO_ORGANO[id]
  const pestanas = useMemo(() => pestanasDe(id, { nucleo, norte }), [id, nucleo, norte])
  const [activa, setActiva] = useState(pestanas[0].id)
  useEffect(() => setActiva(pestanas[0].id), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const actual = pestanas.find(p => p.id === activa) ?? pestanas[0]
  const cuerpo = useRef<HTMLDivElement>(null)
  // Dinero ni se abre en vivo; Salud, el calendario y el norte no traen cifras de negocio.
  useVeloCifras(cuerpo, enVivo && (id === 'numeros' || id === 'marketing' || id === 'foco'))
  const cuando = hace(senal.cuando, ahora)
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus({ preventScroll: true }) }, [id])

  return <div className={c.velo} onClick={e => { if (e.target === e.currentTarget) cerrar() }} data-testid="panel-organo-velo">
    <section className={c.panel} data-acento={def.acento} data-brillo={senal.brillo} role="dialog" aria-modal="false" aria-labelledby={`panel-${id}`} data-testid={`panel-${id}`}>
      <header className={c.panelCabeza}>
        <button type="button" className={c.volver} onClick={cerrar} data-testid="cerrar-panel"><ArrowLeft size={15} aria-hidden />El cerebro</button>
        <span className={c.panelDisco} aria-hidden><Icono size={20} strokeWidth={1.8} /></span>
        <div className={c.panelQuien}>
          <h4 id={`panel-${id}`} ref={titulo} tabIndex={-1}>{def.nombre}</h4>
          <p>{def.pregunta}</p>
        </div>
        <p className={c.panelSello}><i aria-hidden />{BRILLO[senal.brillo]}{cuando ? ` · ${cuando}` : ''} · {senal.fuente}</p>
      </header>
      {pestanas.length > 1 && <nav className={c.pestanas} role="tablist" aria-label={`Dentro de ${def.nombre}`}>
        {pestanas.map(p => <button key={p.id} type="button" role="tab" aria-selected={p.id === actual.id} onClick={() => setActiva(p.id)} data-testid={`pestana-${p.id}`}>{p.nombre}</button>)}
      </nav>}
      <div className={c.panelCuerpo} ref={cuerpo} data-en-vivo={enVivo || undefined}>
        {actual.cuerpo()}
      </div>
    </section>
  </div>
}

function pestanasDe(id: IdOrgano, d: { nucleo: Nucleo; norte: Norte | null }): Pestana[] {
  switch (id) {
    case 'foco': return [
      { id: 'marcador', nombre: 'El marcador', cuerpo: () => <PanelFoco nucleo={d.nucleo} /> },
      { id: 'por-video', nombre: 'Por video', cuerpo: () => <CanalLevy grande volver={() => {}} /> },
    ]
    case 'norte': return [
      { id: 'constelacion', nombre: 'Constelación', cuerpo: () => <Constelacion norte={d.norte} /> },
      { id: 'neuronas', nombre: 'Tus neuronas', cuerpo: () => <Neuronas norte={d.norte} /> },
    ]
    case 'dia': return [
      { id: 'hoy', nombre: 'Hoy', cuerpo: () => <VistaCalendario alcance="dia" grande /> },
      { id: 'semana', nombre: 'La semana', cuerpo: () => <VistaCalendario alcance="semana" grande /> },
    ]
    case 'marketing': return [
      { id: 'nova', nombre: 'NOVA', cuerpo: () => <PanelNova norte={d.norte} /> },
      { id: 'contenido', nombre: 'Contenido', cuerpo: () => <VistaContenido grande sinCeja /> },
      { id: 'mercado', nombre: 'Mercado y competencia', cuerpo: () => <VistaEstrategia grande /> },
    ]
    case 'numeros': return [
      { id: 'pulso', nombre: 'El pulso', cuerpo: () => <PulsoNegocio /> },
      { id: 'bi', nombre: 'Business Intelligence', cuerpo: () => <VistaBI grande /> },
      { id: 'etapas', nombre: 'Etapas del embudo', cuerpo: () => <EtapasNegocio /> },
    ]
    case 'cuerpo': return [{ id: 'salud', nombre: 'Salud', cuerpo: () => <VistaSalud grande /> }]
    case 'dinero': return [{ id: 'finanzas', nombre: 'Finanzas', cuerpo: () => <VistaFinanzas grande /> }]
  }
}

/** Números › El pulso: el panel de órganos de Tu negocio, tal cual (absorbe BI y estrategia). */
export function PulsoNegocio() {
  const { data, error } = useFuente<RespuestaEmbudo>(URL_EMBUDO)
  const [etapas, setEtapas] = useState(false)
  if (!data) return error ? <p className={c.panelAviso}>No se pudo leer: {error}</p> : espera()
  if (!data.activo) return <p className={c.panelAviso}>Tu negocio está apagado en esta instalación.</p>
  if (etapas) return <div className={c.pila}>
    <button type="button" className={c.volver} onClick={() => setEtapas(false)}><ArrowLeft size={14} aria-hidden />El pulso</button>
    <PanelEmbudo datos={data} grande />
  </div>
  return <ElPulso embudo={data.embudo} launchd={data.launchd} grande verEtapas={() => setEtapas(true)} />
}

function EtapasNegocio() {
  const { data, error } = useFuente<RespuestaEmbudo>(URL_EMBUDO)
  if (!data) return error ? <p className={c.panelAviso}>No se pudo leer: {error}</p> : espera()
  if (!data.activo) return <p className={c.panelAviso}>Tu negocio está apagado en esta instalación.</p>
  return <PanelEmbudo datos={data} grande />
}

// ── El foco: el marcador de la semana y del mes ──

const DIAS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']
const corto = (f: string) => { const d = new Date(`${f}T12:00:00Z`); return `${DIAS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()}` }

export function PanelFoco({ nucleo }: { nucleo: Nucleo }) {
  const f = nucleo.foco
  if (!f) return <p className={c.panelAviso}>El marcador del canal todavía no responde: sin él no se cuenta ningún video (nada se inventa).</p>
  const lugaresS = Array.from({ length: f.semana.meta }, (_, i) => f.semana.videos[i] ?? null)
  const lugaresM = Array.from({ length: Math.max(f.mes.meta, f.mes.videos.length) }, (_, i) => f.mes.videos[i] ?? null)
  const nS = f.semana.videos.length
  return <div className={c.foco} data-testid="panel-foco">
    <section className={c.focoBloque} aria-label="Esta semana">
      <p className={c.focoCeja}>Esta semana <small>{corto(f.semana.desde)} a {corto(f.semana.hasta)}</small></p>
      <p className={c.focoCifra}><b>{nS}</b><small>/{f.semana.meta}</small><span>videos largos publicados</span></p>
      <ol className={c.lugares}>
        {lugaresS.map((v, i) => <li key={i} data-lleno={!!v || undefined} data-siguiente={!v && i === nS || undefined}>
          <span className={c.lugarN}>{i + 1}</span>
          {v ? <><b>{v.titulo}</b><small>{corto(v.publicado)}</small></> : <em>{i === nS ? 'el siguiente' : 'por publicar'}</em>}
        </li>)}
      </ol>
    </section>
    <section className={c.focoBloque} aria-label={`En ${f.mes.nombre}`}>
      <p className={c.focoCeja}>En {f.mes.nombre}</p>
      <p className={c.focoCifra}><b>{f.mes.videos.length}</b><small>/{f.mes.meta}</small><span>el piso de tres por semana</span></p>
      <ol className={c.lugaresMes}>
        {lugaresM.map((v, i) => <li key={i} data-lleno={!!v || undefined} title={v ? `${v.titulo} · ${corto(v.publicado)}` : undefined}><span>{i + 1}</span></li>)}
      </ol>
      <p className={c.focoNota}>Cuenta solo videos largos ya públicos en el canal (un corto o uno programado no llena un lugar). Fuente: el marcador diario del canal.</p>
    </section>
  </div>
}

// ── Mi norte: la constelación ──

const ESTADO_TERMINO: Record<EstadoTermino, string> = { firmado: 'firmado', dicho: 'dicho', adoptado: 'lectura adoptada', lectura: 'lectura de Levy', revision: 'en revisión' }

export function Constelacion({ norte }: { norte: Norte | null }) {
  const n = norte?.norte
  const estrellas = useMemo(() => (n ? cielo(n.terminos, n.grupos) : []), [n])
  const [sel, setSel] = useState<Termino | null>(null)
  const [fija, setFija] = useState<Termino | null>(null)
  const ver = fija ?? sel
  if (!n) return <p className={c.panelAviso}>No se encontró «Mis términos».{norte?.errores?.length ? ` ${norte.errores.join(' ')}` : ''}</p>
  const cuenta = cuentaEstados(n.terminos)
  const centros = [[0.24, 0.3], [0.74, 0.28], [0.27, 0.74], [0.75, 0.73]]
  // Las líneas de cada constelación: cada estrella con la siguiente de su grupo.
  const lineas: { x1: number; y1: number; x2: number; y2: number }[] = []
  for (const g of n.grupos) {
    const de = estrellas.filter(s => s.t.grupo === g)
    for (let i = 1; i < de.length; i++) lineas.push({ x1: de[i - 1].x, y1: de[i - 1].y, x2: de[i].x, y2: de[i].y })
  }
  // Los puentes entre grupos (`#9` en la línea de estado): punteados, para que se lean como conexión y no como constelación.
  const puentes: { x1: number; y1: number; x2: number; y2: number; de: number; a: number }[] = []
  for (const s of estrellas) for (const m of s.t.conecta) {
    const o = estrellas.find(e => e.t.n === m)
    if (o) puentes.push({ x1: s.x, y1: s.y, x2: o.x, y2: o.y, de: s.t.n, a: m })
  }
  const nombreDe = (k: number) => n.terminos.find(t => t.n === k)?.nombre.replace(/\s*\(.*\)$/, '')
  const H = altoCielo(n.grupos.length)
  return <div className={c.norte} data-testid="constelacion">
    <div className={c.cieloNorte} onMouseLeave={() => setSel(null)}>
      <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Constelación de tus términos">
        {lineas.map((l, i) => <line key={i} x1={l.x1 * 1000} y1={l.y1 * H} x2={l.x2 * 1000} y2={l.y2 * H} className={c.trazoEstrella} />)}
        {puentes.map(l => <line key={`${l.de}-${l.a}`} x1={l.x1 * 1000} y1={l.y1 * H} x2={l.x2 * 1000} y2={l.y2 * H} className={c.puenteEstrella}
          data-activo={ver && (ver.n === l.de || ver.n === l.a) || undefined} />)}
        {/* El nombre de cada constelación, encima de su nube (arriba en las de arriba, entre las dos filas en las de abajo). */}
        {n.grupos.slice(0, 4).map((g, i) => <text key={g} x={centros[i][0] * 1000} y={i < 2 ? 44 : 318} textAnchor="middle" className={c.grupoEstrella}>{g}</text>)}
        {/* Del quinto grupo en adelante, una fila con su nombre y, si no nació del dueño, de quién es. */}
        {n.grupos.slice(4).map((g, k) => <text key={g} x={500} y={filaCielo(k).rotulo} textAnchor="middle" data-testid="grupo-fila">
          <tspan className={c.grupoEstrella}>{g}</tspan>
          {n.atribuciones[g] && <tspan x={500} dy={20} className={c.atribucionEstrella}>{n.atribuciones[g]}</tspan>}
        </text>)}
        {estrellas.map(({ t, x, y }) => {
          const r = t.estado === 'firmado' ? 9 : t.estado === 'dicho' || t.estado === 'adoptado' ? 7 : 5.5
          const elegida = ver?.n === t.n
          return <g key={t.n} className={c.estrella} data-estado={t.estado} data-elegida={elegida || undefined} transform={`translate(${x * 1000} ${y * H})`}
            tabIndex={0} role="button" aria-label={`${t.nombre}, ${ESTADO_TERMINO[t.estado]}`} aria-pressed={fija?.n === t.n}
            onMouseEnter={() => setSel(t)} onFocus={() => setSel(t)} onClick={() => setFija(fija?.n === t.n ? null : t)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFija(fija?.n === t.n ? null : t) } }}>
            <circle r={r * 3.2} className={c.estrellaHalo} />
            <circle r={r} className={c.estrellaPunto} />
            <text y={r + 18} textAnchor="middle" className={c.estrellaNombre}>{t.nombre.replace(/\s*\(.*\)$/, '')}</text>
          </g>
        })}
      </svg>
    </div>
    <aside className={c.ficha} aria-live="polite">
      {ver ? <>
        <p className={c.fichaCeja} data-estado={ver.estado}><i aria-hidden />{ver.nota || ESTADO_TERMINO[ver.estado]}{ver.estado === 'lectura' && !/levy/i.test(ver.nota) ? ' · lectura de Levy' : ''}</p>
        <h5>{ver.nombre}</h5>
        <p className={c.fichaDef}>{ver.definicion}</p>
        {ver.citas.map((q, i) => <blockquote key={i}>«{q}»</blockquote>)}
        {n.atribuciones[ver.grupo] && <p className={c.fichaGrupo}>{n.atribuciones[ver.grupo]}</p>}
        {ver.conecta.length > 0 && <p className={c.fichaGrupo}>Conecta con {ver.conecta.map(nombreDe).filter(Boolean).join(' y ')}</p>}
        <p className={c.fichaGrupo}>{ver.grupo}</p>
      </> : <>
        <p className={c.fichaCeja}>Tus {n.terminos.length} términos</p>
        <h5>Pasa por una estrella</h5>
        <p className={c.fichaDef}>Oro pleno: firmado ({cuenta.firmado}). Media luz: dicho ({cuenta.dicho}){cuenta.adoptado ? ` o adoptado (${cuenta.adoptado})` : ''}. Tenue: lectura de Levy ({cuenta.lectura}). Punteado: en revisión ({cuenta.revision}). Clic para dejarla fija.</p>
        {n.dudas.length > 0 && <div className={c.dudas}>
          <p className={c.fichaCeja}>Cuando dudes de ti</p>
          {n.dudas.slice(0, 3).map((q, i) => <blockquote key={i}>«{q}»</blockquote>)}
        </div>}
      </>}
      <p className={c.fichaFuente}>{norte?.norteRuta ?? 'Mis términos'}</p>
    </aside>
  </div>
}

// ── Arquitectura de Marketing: NOVA ──

const ESTADO_NOVA: Record<EstadoNova, string> = { firmado: 'firmado', dicho: 'dicho', revision: 'en revisión', opera: 'opera hoy', abierto: 'abierto', lectura: 'lectura de Levy' }

export function PanelNova({ norte }: { norte: Norte | null }) {
  const nova = norte?.nova
  if (!nova) return <p className={c.panelAviso}>Falta `nova.json` en mi-negocio: sin él, esta parte no se inventa.</p>
  return <div className={c.nova} data-testid="nova">
    <ol className={c.novaLetras}>
      {nova.letras.map((l, i) => <li key={l.letra} className={c.novaLetra} data-velo-libre>
        {i > 0 && <ChevronRight className={c.novaFlecha} size={22} aria-hidden />}
        <p className={c.novaInicial} aria-hidden>{l.letra}</p>
        <h5>{l.nombre}</h5>
        <p className={c.novaPregunta}>{l.pregunta}</p>
        <ul>{l.items.map((it, j) => <li key={j} data-estado={it.estado}>
          <span className={c.novaChip}>{it.rotulo || ESTADO_NOVA[it.estado]}</span>
          <span className={it.cita ? c.novaCita : undefined}>{it.cita ? `«${it.texto}»` : it.texto}</span>
        </li>)}</ul>
      </li>)}
    </ol>
    <p className={c.focoNota}>Nicho, oferta, vehículo y atención, en ese orden causal. Contenido y el mercado (con su competencia) están en las otras pestañas. Fuente: mi-negocio/nova.json{nova.actualizado ? `, ${nova.actualizado}` : ''}.</p>
  </div>
}

// ── Mi norte › Tus neuronas: qué estudias, qué vive en Levy y qué podaste ──

const GRUPO_CAMPO: { estado: EstadoCampo; titulo: string; bajada: string }[] = [
  { estado: 'estudia', titulo: 'Lo que estudias', bajada: 'Tu cerebro biológico: estas brillan y se refuerzan.' },
  { estado: 'en-levy', titulo: 'En tu cerebro artificial', bajada: 'Levy te lo trae cuando preguntas.' },
  { estado: 'podado', titulo: 'Podado por este periodo', bajada: 'Existe, pero no conduce: entender el macro para descartar.' },
]

export function Neuronas({ norte }: { norte: Norte | null }) {
  const cs = norte?.campos
  if (!cs) return <p className={c.panelAviso}>Falta {RUTA_CAMPOS}: sin él, las neuronas no se inventan.</p>
  return <div className={c.neuronas} data-testid="lista-neuronas">
    {GRUPO_CAMPO.map(g => {
      const lista = cs.campos.filter(x => x.estado === g.estado)
      return <section key={g.estado} className={c.grupoNeuronas} data-estado={g.estado}>
        <p className={c.focoCeja}>{g.titulo} <small>{lista.length}</small></p>
        <p className={c.focoNota}>{g.bajada}</p>
        <ul>{lista.map(x => <li key={x.id} data-estado={x.estado}>
          <i aria-hidden />
          <span><b>{x.nombre}</b>{x.nota && <small>{x.nota}</small>}</span>
          <em>{ORGANO[x.organo].nombre}{x.firma === 'lectura' ? ' · lectura de Levy' : ''}</em>
        </li>)}</ul>
      </section>
    })}
    <p className={c.focoNota}>Se edita a mano en {RUTA_CAMPOS}{cs.periodo ? ` (periodo: ${cs.periodo})` : ''}: cambia «estado» a estudia, en-levy o podado y el cerebro lo pinta al abrirse.</p>
  </div>
}
