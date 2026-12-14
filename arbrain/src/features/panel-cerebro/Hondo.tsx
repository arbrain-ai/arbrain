'use client'
/**
 * La capa honda del panel del cerebro: el panel REAL de cada pieza, encima del lienzo, sin escalar (se lee y se usa igual
 * que en su sección): todos los principios y Mis términos, los cinco perfiles, los once campos de la oferta, el marcador
 * del foco, el calendario real en Día, Semana, Mes o Hábitos, El pulso completo, NOVA con Contenido y Mercado, Salud,
 * Finanzas y el estante de libros de cada rama del árbol. No duplica datos: monta las vistas de siempre.
 */
import dynamic from 'next/dynamic'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { useFuente } from '@/features/cabina/datos'
import { abrirSeccion } from '@/features/cabina/panel/Secciones'
import type { CalendarMode } from '@/features/planning/types'
import type { LibFile, LibFolder } from '@/features/library/server'
import { Constelacion, Neuronas, PanelFoco, PanelNova, PulsoNegocio, useVeloCifras } from '@/features/sistema-nervioso/PanelOrgano'
import { Botones, Sello, usePanel, type PedidoHondo } from './contexto'
import { visibles } from './modelo'
import c from './panel.module.css'

const espera = () => <div className={c.espera} aria-busy="true"><span /><span /><span /></div>
const PlanningCalendar = dynamic(() => import('@/features/planning/PlanningCalendar').then(m => m.PlanningCalendar), { ssr: false, loading: espera })
const VistaSalud = dynamic(() => import('@/features/cabina/vistas/Salud').then(m => m.VistaSalud), { loading: espera })
const VistaFinanzas = dynamic(() => import('@/features/cabina/vistas/Finanzas').then(m => m.VistaFinanzas), { loading: espera })
const VistaContenido = dynamic(() => import('@/features/cabina/vistas/Contenido').then(m => m.VistaContenido), { loading: espera })
const VistaEstrategia = dynamic(() => import('@/features/cabina/vistas/Estrategia').then(m => m.VistaEstrategia), { loading: espera })
const CanalLevy = dynamic(() => import('@/features/negocio/CanalLevy').then(m => m.CanalLevy), { loading: espera })
const MarkdownMessage = dynamic(() => import('@/features/chat/components/MarkdownMessage').then(m => m.MarkdownMessage), { loading: espera })
const EpubReader = dynamic(() => import('@/features/library/EpubReader').then(m => m.EpubReader), { ssr: false, loading: espera })

interface Pestana { id: string; nombre: string; h?: boolean; lleno?: boolean; cuerpo: () => ReactNode }

export function Hondo({ pedido, cerrar }: { pedido: PedidoHondo; cerrar: () => void }) {
  const { datos, enVivo } = usePanel()
  const { titulo, bajada, pestanas } = useMemo(() => armar(pedido, datos), [pedido, datos])
  const inicial = pedido.tipo === 'calendario' ? (pedido.modo ?? 'week') : pestanas[0]?.id
  const [activa, setActiva] = useState(inicial)
  useEffect(() => setActiva(inicial), [inicial])
  const actual = pestanas.find(p => p.id === activa) ?? pestanas[0]
  const cuerpo = useRef<HTMLDivElement>(null)
  useVeloCifras(cuerpo, enVivo && (pedido.tipo === 'pulso' || pedido.tipo === 'foco' || pedido.tipo === 'nova'))
  const h = useRef<HTMLHeadingElement>(null)
  useEffect(() => { h.current?.focus({ preventScroll: true }) }, [pedido])
  return <div className={c.velo} onClick={e => { if (e.target === e.currentTarget) cerrar() }} data-testid="hondo-velo">
    <section className={c.hondo} role="dialog" aria-modal="false" aria-labelledby="hondo-titulo" data-testid={`hondo-${pedido.tipo === 'estante' ? `estante-${pedido.rama}` : pedido.tipo}`}>
      <header className={c.hondoCabeza}>
        <button type="button" className={c.volver} onClick={cerrar} data-testid="cerrar-hondo"><ArrowLeft size={15} aria-hidden />El panel</button>
        <div className={c.hondoTitulo}><h4 id="hondo-titulo" ref={h} tabIndex={-1}>{titulo}</h4>{bajada && <p>{bajada}</p>}</div>
        {pestanas.length > 1 && <nav className={c.pestanas} role="tablist" aria-label={`Dentro de ${titulo}`}>
          {pestanas.map(p => <button key={p.id} type="button" role="tab" aria-selected={p.id === actual?.id} data-h={p.h || undefined} onClick={() => setActiva(p.id)} data-testid={`pestana-${p.id}`}>{p.nombre}</button>)}
        </nav>}
      </header>
      <div className={c.hondoCuerpo} ref={cuerpo} data-lleno={actual?.lleno || undefined}>{actual?.cuerpo()}</div>
    </section>
  </div>
}

type Datos = ReturnType<typeof usePanel>['datos']

function armar(p: PedidoHondo, d: Datos): { titulo: string; bajada?: string; pestanas: Pestana[] } {
  const panel = d.r?.panel
  const norte = d.norte
  switch (p.tipo) {
    case 'principios': return {
      titulo: panel?.principios.nombre ?? 'Mis principios', bajada: panel?.principios.bajada ?? undefined,
      pestanas: [
        { id: 'todos', nombre: 'Todos', cuerpo: () => <TodosPrincipios /> },
        { id: 'terminos', nombre: 'Mis términos', cuerpo: () => <Constelacion norte={norte} /> },
      ],
    }
    case 'terminos': return {
      titulo: 'Mis términos', bajada: 'Las palabras que definimos juntos, para volver a ellas cuando dudes',
      pestanas: [
        { id: 'constelacion', nombre: 'Constelación', cuerpo: () => <Constelacion norte={norte} /> },
        { id: 'neuronas', nombre: 'Tus campos', cuerpo: () => <Neuronas norte={norte} /> },
      ],
    }
    case 'nicho': return { titulo: panel?.marketing.nicho.titulo ?? 'Nicho', bajada: 'N · a quién le hablas', pestanas: [{ id: 'perfiles', nombre: 'Perfiles', cuerpo: () => <Nicho /> }] }
    case 'oferta': return { titulo: panel?.marketing.oferta.producto ?? 'Tu oferta', bajada: 'O · los once campos de tu oferta', pestanas: [{ id: 'campos', nombre: 'Los once campos', cuerpo: () => <Oferta /> }] }
    case 'nova': return {
      titulo: panel?.marketing.nombre ?? 'Arquitectura de Marketing', bajada: 'NOVA: nicho, oferta, vehículo y atención',
      pestanas: [
        { id: 'nova', nombre: 'NOVA', cuerpo: () => <PanelNova norte={norte} /> },
        { id: 'contenido', nombre: 'Contenido', cuerpo: () => <VistaContenido grande sinCeja /> },
        { id: 'mercado', nombre: 'Mercado y competencia', cuerpo: () => <VistaEstrategia grande /> },
      ],
    }
    case 'foco': return {
      titulo: 'El foco', bajada: 'Videos largos publicados contra el piso de tres por semana',
      pestanas: [
        { id: 'marcador', nombre: 'El marcador', cuerpo: () => <PanelFoco nucleo={{ foco: d.foco.estado === 'listo' ? d.foco.dato : null, mrr: d.mrr ? { cifra: d.mrr, leidoEn: null } : null, mrrOculto: d.mrrOculto }} /> },
        { id: 'por-video', nombre: 'Por video', cuerpo: () => <CanalLevy grande volver={() => {}} /> },
      ],
    }
    case 'calendario': return {
      titulo: panel?.calendario.nombre ?? 'Mi tiempo', bajada: 'Tu calendario real: Día, Semana, Mes y Hábitos',
      pestanas: (['day', 'week', 'month', 'habits'] as CalendarMode[]).map(m => ({
        id: m, nombre: { day: 'D · Día', week: 'S · Semana', month: 'M · Mes', habits: 'H · Hábitos' }[m as 'day'] ?? m, h: m === 'habits', lleno: true,
        cuerpo: () => <CalendarioReal key={m} modo={m} />,
      })),
    }
    case 'pulso': return { titulo: 'El pulso', bajada: 'Tu negocio órgano por órgano, con el recorrido y el cuello', pestanas: [{ id: 'pulso', nombre: 'El pulso', cuerpo: () => <PulsoNegocio /> }] }
    case 'salud': return { titulo: panel?.cuerpo.nombre ?? 'Cuerpo', bajada: 'Tu cuerpo hoy, desde el reloj', pestanas: [{ id: 'salud', nombre: 'Salud', cuerpo: () => <VistaSalud grande /> }] }
    case 'finanzas': return { titulo: panel?.dinero.nombre ?? 'Dinero', bajada: 'Lo que entró, lo que salió y lo que tienes', pestanas: [{ id: 'finanzas', nombre: 'Finanzas', cuerpo: () => <FinanzasSiNoEnVivo /> }] }
    case 'estante': {
      const rama = d.r?.arbol?.ramas.find(r => r.n === p.rama)
      return { titulo: rama ? `${rama.n} · ${rama.pregunta}` : 'El estante', bajada: rama ? `${rama.disciplina} · ${rama.familia}: los libros de su estante` : undefined, pestanas: [{ id: 'libros', nombre: 'Libros', lleno: true, cuerpo: () => <Estante n={p.rama} /> }] }
    }
  }
}

function FinanzasSiNoEnVivo() {
  const { enVivo } = usePanel()
  return enVivo ? <p className={c.hondoAviso}>Oculto en Modo en vivo.</p> : <VistaFinanzas grande />
}

function CalendarioReal({ modo }: { modo: CalendarMode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
    <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 16px 0' }}>
      <button type="button" className={c.volver} onClick={() => abrirSeccion({ vista: 'calendario', alcance: modo === 'day' ? 'dia' : modo === 'month' ? 'mes' : 'semana' })} data-testid="abrir-calendario-completo">
        Abrir el calendario completo
      </button>
    </div>
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }} data-testid={`calendario-${modo}`}><PlanningCalendar donde="panel" inicio={{ modo }} /></div>
  </div>
}

function TodosPrincipios() {
  const { datos } = usePanel()
  const pr = datos.r?.panel?.principios
  if (!pr) return <p className={c.hondoAviso}>Falta panel-cerebro.json: sin él, tus principios no se inventan.</p>
  return <div>
    {pr.cita && <blockquote className={c.citaHonda}>«{pr.cita.texto}»<small>{pr.cita.de}</small></blockquote>}
    <section className={c.grupoHondo}>
      <h5>A la vista en tu panel</h5>
      <ol>{pr.aLaVista.map(q => <li key={q.titulo}><b>{q.titulo}</b>{q.ecuacion ? `: ${q.ecuacion.arriba.join(' × ')} ÷ ${q.ecuacion.abajo.join(' × ')}` : ''}{q.linea ? `. ${q.linea}` : ''} <small style={{ color: 'var(--suave)' }}>({q.de})</small></li>)}</ol>
    </section>
    {pr.todos.map(g => <section key={g.grupo} className={c.grupoHondo}><h5>{g.grupo}</h5><ol>{g.lineas.map((l, i) => <li key={i}>{l}</li>)}</ol></section>)}
    <Botones ds={pr.destinos.filter(x => x.tipo !== 'hondo' || x.hondo !== 'principios')} />
  </div>
}

function Nicho() {
  const { datos, enVivo } = usePanel()
  const n = datos.r?.panel?.marketing.nicho
  if (!n) return <p className={c.hondoAviso}>Falta panel-cerebro.json.</p>
  return <div>
    {n.cita && <blockquote className={c.citaHonda}>«{n.cita}»</blockquote>}
    <ul className={c.perfilesHondos}>{n.perfiles.map((p, i) => <li key={p}><span>{i + 1}</span>{p}</li>)}</ul>
    {n.une && <section className={c.grupoHondo}><h5>Lo que los une <Sello estado={n.une.estado} texto={n.une.fecha} /></h5><blockquote className={c.citaHonda} style={{ margin: 0 }}>«{n.une.texto}»</blockquote></section>}
    {n.no.length > 0 && <section className={c.grupoHondo}><h5>A quién no</h5><ul>{n.no.map(x => <li key={x}>«{x}»</li>)}</ul></section>}
    <Botones ds={visibles(n.destinos, enVivo)} />
  </div>
}

function Oferta() {
  const { datos, enVivo } = usePanel()
  const o = datos.r?.panel?.marketing.oferta
  const campos = datos.r?.oferta?.campos ?? []
  return <div>
    {o && <>
      {o.pregunta && <blockquote className={c.citaHonda}>{o.pregunta}<small>la pregunta ancla · <Sello estado={o.preguntaEstado} /></small></blockquote>}
      {o.promesa && <section className={c.grupoHondo}><h5>La promesa <Sello estado={o.promesa.estado} texto={o.promesa.fecha} /></h5><p style={{ margin: 0, fontFamily: 'var(--serif)', fontSize: 24, fontStyle: 'italic' }}>«{o.promesa.texto}»</p></section>}
      {(o.afuera || o.adentro) && <div className={c.lados} style={{ marginBottom: 22 }}>
        {[o.afuera, o.adentro].map(l => l && <div key={l.rotulo}><h6>{l.rotulo}</h6><p style={{ color: 'var(--tenue)', fontStyle: 'italic' }}>{l.bajada}</p>{l.lineas.map(x => <p key={x}>{x}</p>)}</div>)}
      </div>}
      <section className={c.grupoHondo}><h5>La escalera de valor</h5><ol>{o.escalera.map(e => <li key={e.nombre}><b>{e.nombre}</b>: {e.que} · {e.precio} <Sello estado={e.estado} /></li>)}</ol></section>
      <div style={{ marginBottom: 22 }}><Botones ds={visibles(o.destinos.filter(x => x.tipo !== 'hondo'), enVivo)} /></div>
    </>}
    <section className={c.grupoHondo}>
      <h5>Los once campos · {datos.r?.oferta?.titulo ?? '02-oferta.md'}</h5>
      {campos.length ? <div className={c.camposOferta}>{campos.map(k => <article key={k.n} className={c.campoOferta} data-testid={`campo-oferta-${k.n}`}>
        <header><b>{k.n}</b><h6>{k.titulo}</h6>{k.estado && <small>{k.estado}</small>}</header>
        <MarkdownMessage content={k.cuerpo} />
      </article>)}</div> : <p className={c.hondoAviso}>No se pudo leer 02-oferta.md.</p>}
    </section>
  </div>
}

function Estante({ n }: { n: number }) {
  const { datos } = usePanel()
  const rama = datos.r?.arbol?.ramas.find(r => r.n === n)
  const { data, error } = useFuente<{ available: boolean; folders: LibFolder[] }>('/api/biblioteca')
  const [libro, setLibro] = useState<LibFile | null>(null)
  if (libro) {
    const url = `/api/biblioteca/file?path=${encodeURIComponent(libro.rel)}`
    return <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '10px 16px', display: 'flex', gap: 12, alignItems: 'center', borderBottom: '1px solid var(--placa-borde)' }}>
        <button type="button" className={c.volver} onClick={() => setLibro(null)}><ArrowLeft size={14} aria-hidden />El estante</button>
        <b style={{ fontSize: 14 }}>{libro.title}</b><small style={{ color: 'var(--tenue)' }}>{libro.author}</small>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{libro.ext === 'pdf' ? <iframe className={c.lector} src={url} title={libro.title} /> : <EpubReader url={url} />}</div>
    </div>
  }
  if (!data) return error ? <p className={c.hondoAviso} style={{ margin: 20 }}>No se pudo leer tu biblioteca: {error}</p> : espera()
  if (!data.available) return <p className={c.hondoAviso} style={{ margin: 20 }}>Tu biblioteca no está en esta máquina.</p>
  const estantes = (rama?.estantes ?? []).map(k => data.folders.find(f => f.key === k)).filter((f): f is LibFolder => !!f)
  return <div className={c.estantes} style={{ padding: '18px 22px', overflow: 'auto' }}>
    {!estantes.length && <p className={c.hondoAviso}>Esta rama todavía no tiene estante con libros (se elige en «estantes» de campos-del-conocimiento.json).</p>}
    {estantes.map(f => <section key={f.key} className={c.estante}>
      <h5>{f.label} · {f.files.length} {f.files.length === 1 ? 'libro' : 'libros'}</h5>
      <div className={c.libros}>{f.files.map(b => <button key={b.rel} type="button" className={c.libro} onClick={() => setLibro(b)} data-testid="libro">
        <b><BookOpen size={13} aria-hidden style={{ marginRight: 6, verticalAlign: -1, color: 'var(--oro-tinta)' }} />{b.title}</b><small>{b.author} · {b.ext.toUpperCase()}</small>
      </button>)}</div>
    </section>)}
  </div>
}
