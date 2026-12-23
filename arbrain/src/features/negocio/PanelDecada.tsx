'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, BookOpen, ChevronRight, Compass, Layers, UserRound, X } from 'lucide-react'
import { useDirecto, useModoDirecto } from '@/shared/stores/modo-directo-store'
import { useFuente } from '@/features/cabina/datos'
import { urlConsulta } from '../bi/fuente'
import type { RespuestaConsulta } from '../bi/modelo'
import { URL_ESTRATEGIA } from './estrategia'
import type { Decada, Pacto } from './decada-servidor'
import { cierre, fechaCorta } from './decada'
import { HorizonteDecada } from './HorizonteDecada'
import { LibroDecada } from './LibroDecada'
import d from './decada.module.css'

const usd = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const cifra = new Intl.NumberFormat('es-MX')
const secciones = {
  jugador: ['El jugador', UserRound],
  sistema: ['Sistema viable', Layers],
  embudo: ['Embudo', ArrowUpRight],
  reglas: ['Reglas de exploración', Compass],
  libro: ['Decisiones y aprendizajes', BookOpen],
} as const
type Seccion = keyof typeof secciones
const estado = (p: Pick<Pacto, 'estado'> & { fecha?: string }) =>
  [p.estado === 'FIRMADO' ? 'Firmado' : p.estado, p.fecha ? fechaCorta(p.fecha) : 'Sin fecha'].join(' · ')

function Dialogo({ titulo, cerrar, children }: { titulo: string; cerrar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialogo = ref.current!
    dialogo.showModal()
    return () => dialogo.close()
  }, [])
  useEffect(() => {
    ref.current?.scrollTo(0, 0)
    ref.current?.querySelector('button')?.focus()
  }, [titulo])
  function salir() {
    ref.current?.close()
    cerrar()
  }
  return <dialog ref={ref} aria-labelledby="detalle-estrategia" className={d.dialogo} onCancel={e => { e.preventDefault(); salir() }}>
    <header><h2 id="detalle-estrategia">{titulo}</h2>
      <button aria-label="Cerrar detalle" onClick={salir}><X aria-hidden size={20} /></button>
    </header>
    <div>{children}</div>
  </dialog>
}

function Jugador({ propuesta: p }: Decada) {
  return <>
    <h3>{p.jugador} · {p.aspiracion}</h3>
    <p>Aspiración de oficio · Seis capacidades para entrenar</p>
    <ol>{p.capacidades.map(([nombre, accion, pregunta]) => <li key={nombre}>
      <b>{nombre}</b> · {accion}<p>{pregunta}</p>
    </li>)}</ol>
    <small>{p.origen}</small>
  </>
}

function Acuerdo({ pacto }: { pacto: Omit<Pacto, 'fecha'> & { fecha?: string } }) {
  return <div className={d.acuerdo}><p>{pacto.texto}</p><small>{estado(pacto)} · {pacto.fuente}</small></div>
}

function Sistema({ gobierno: g }: Decada) {
  if (!g) return <p>Falta la definición del sistema viable o está incompleta.</p>
  return <>
    <h3>S5 · Identidad y rumbo</h3>
    {[g.s5.juego_infinito, g.s5.sistema_en_foco, g.s5.meta, g.s5.vehiculo].map(p => <Acuerdo key={p.texto} pacto={p} />)}
    <h3>S4 · Mirar afuera</h3><Acuerdo pacto={g.s4.regla} />
    <h3>S3 · Revisar y corregir</h3><Acuerdo pacto={g.s3.revision} />
    <h3>S2 · Coordinar</h3>
    {g.s2.reglas.map(p => <Acuerdo key={p.texto} pacto={p} />)}
    <h3>S1 · Operar</h3>
    {g.s1.map(u => <div key={u.id}><b>{u.nombre} · {u.opera}</b><Acuerdo pacto={u.meta} /></div>)}
  </>
}

function useCierre(id: string) {
  const { data, error } = useFuente<RespuestaConsulta>(urlConsulta(id, 7), 300_000)
  const lectura = error ? null : cierre(data, id)
  const nota = error ? 'Fuente no disponible' : !data ? 'Consultando BI…' : data.simulado ? 'Simulación omitida' :
    lectura ? fechaCorta(lectura.fecha) : 'Sin corte válido'
  return { ...lectura, nota }
}

function Indicador({ id, nombre, unidad }: { id: string; nombre: string; unidad: string }) {
  const { valor, nota, aviso } = useCierre(id)
  return <li><b>{nombre}</b><p>{valor == null ? 'Sin dato' : cifra.format(valor)} · {unidad}</p>
    <small>BI · {nota}{aviso && ' · ' + aviso}</small></li>
}

function Embudo({ mapa, propuesta, escuela, corte }: Decada) {
  return <>
    <h3>Del show a la escuela</h3>
    {mapa ? <>
      <p>{mapa.etapas.filter(t => t.id.startsWith('lt.')).map(t => t.nombre).join(' → ') || 'Faltan las etapas del embudo.'}</p>
      <small>Embudo · {fechaCorta(mapa.generado)}</small>
    </> : <p>Sin mapa del embudo.</p>}
    <p>{propuesta.abierto}</p><small>{propuesta.fuenteAbierto}</small>
    <h3>Señales independientes</h3>
    <p>Cada fila muestra su último día cerrado. No siguen a las mismas personas ni permiten calcular una tasa entre filas.</p>
    <ol>
      <Indicador id="vistas-canal" nombre="Alcance" unidad="vistas del canal en YouTube" />
      <Indicador id="visitas" nombre="Página de venta" unidad="visitantes distintos" />
      <Indicador id="clics" nombre="Intención" unidad="personas que pulsaron comprar" />
      <Indicador id="lecciones" nombre="Entrega" unidad="lecciones completadas" />
    </ol>
    <h3>Adquisición y permanencia</h3>
    {escuela && corte ? <>
      <p>{escuela.altas ?? 'Sin dato'} {escuela.altas === 1 ? 'alta' : 'altas'} · {escuela.bajas ?? 'Sin dato'} bajas · {escuela.neto ?? 'Sin dato'} netas</p>
      <small>Polar · {escuela.semana} · Lectura del {fechaCorta(corte)}</small>
    </> : <p>Sin cierre semanal de Polar.</p>}
    <h3>Huecos de medición</h3>
    {propuesta.limites.map(t => <p key={t}>{t}</p>)}<small>{propuesta.auditoria}</small>
    <footer><a href="/bi">Abrir BI ↗</a><a href="/negocio">Tu negocio ↗</a>
      {mapa?.lienzo_sistema && <a href={'/lienzo?p=' + mapa.lienzo_sistema}>Abrir mapa ↗</a>}</footer>
  </>
}

function Marcador({ datos, abrir }: { datos: Decada; abrir: (seccion: Seccion) => void }) {
  const { gobierno, show, escuela, corte } = datos
  const meta = gobierno?.s5.meta
  const mrr = useCierre('mrr')
  const fecha = corte && fechaCorta(corte)
  return <section className={d.marcador} aria-label="Marcadores del negocio">
    <button aria-haspopup="dialog" onClick={() => abrir('sistema')}>
      <span>MRR recurrente · USD</span>
      <b>{mrr.valor == null ? 'Sin dato' : usd.format(mrr.valor)}</b>
      {meta && <p>{meta.estado === 'FIRMADO' ? 'Meta firmada' : meta.estado} · {usd.format(meta.usd_mrr)} al {fechaCorta(meta.fecha_meta)}</p>}
      <small>BI · Polar · {mrr.nota}</small>
    </button>
    <button aria-haspopup="dialog" onClick={() => abrir('embudo')}>
      <span>Largos publicados</span>
      <b>{show?.largos_semana ?? 'Sin dato'}{show?.piso != null && <em> / {show.piso}</em>}</b>
      <p>Racha · {show?.racha == null ? 'Sin dato' : show.racha === 1 ? '1 semana' : show.racha + ' semanas'}</p>
      <small>YouTube · {show ? <>{show.semana} <span className={d.corte}>· Corte {fecha}</span></> : 'Sin lectura semanal'}</small>
    </button>
    <button aria-haspopup="dialog" onClick={() => abrir('embudo')}>
      <span>Altas netas</span>
      <b>{escuela?.neto == null ? 'Sin dato' : (escuela.neto > 0 ? '+' : '') + escuela.neto}</b>
      <p>{escuela ? (escuela.altas ?? 'Sin dato') + (escuela.altas === 1 ? ' alta · ' : ' altas · ') + (escuela.bajas ?? 'Sin dato') + ' bajas' : 'Sin cierre semanal'}</p>
      <small>Polar · {escuela ? <>{escuela.semana} <span className={d.corte}>· Corte {fecha}</span></> : 'Sin dato'}</small>
    </button>
  </section>
}

function Mapa({ datos }: { datos: Decada }) {
  const [detalle, abrir] = useState<Seccion | null>(null)
  const { propuesta: p, gobierno: g } = datos
  const juego = g?.s5.juego_infinito
  const opciones: Record<Seccion, string> = {
    jugador: p.jugador + ' · ' + p.capacidades.length + ' capacidades',
    sistema: 'Del propósito a la operación',
    embudo: 'Fuentes y huecos de medición',
    reglas: 'Mis reglas y cómo probar una idea',
    libro: 'Antes y después · Piloto de videos',
  }
  return <div className={d.mapa} data-testid="estrategia-decada">
    <header className={d.norte}>
      <div className={d.ceja}>Estrategia · Juego infinito {juego && <span>{estado(juego)}</span>}</div>
      <h1>{juego ? juego.texto[0].toUpperCase() + juego.texto.slice(1) + '.' : 'Sin definición del juego infinito'}</h1>
    </header>
    <HorizonteDecada propuesta={p} />
    <Marcador datos={datos} abrir={abrir} />
    <div className={d.indice}>
      {(Object.keys(secciones) as Seccion[]).map(k => {
        const [titulo, Icono] = secciones[k]
        return <button key={k} onClick={() => abrir(k)} aria-haspopup="dialog">
          <Icono size={19} aria-hidden /><span>{titulo}<small>{opciones[k]}</small></span><ChevronRight size={16} aria-hidden />
        </button>
      })}
    </div>
    {detalle && <Dialogo titulo={secciones[detalle][0]} cerrar={() => abrir(null)}>
      {detalle === 'jugador' && <Jugador {...datos} />}
      {detalle === 'sistema' && <Sistema {...datos} />}
      {detalle === 'embudo' && <Embudo {...datos} />}
      {detalle === 'reglas' && <>
        <LibroDecada reglas />
        <h3>Cómo explorar una apuesta</h3>
        <small>Propuesta de Levy · {fechaCorta(p.fecha)} · {p.origen}</small>
        <ol>{p.reglas.map(([nombre, texto]) => <li key={nombre}><b>{nombre}</b><p>{texto}</p></li>)}</ol>
        <button className={d.primary} onClick={() => abrir('libro')}>Registrar una decisión</button>
      </>}
      {detalle === 'libro' && <LibroDecada />}
    </Dialogo>}
  </div>
}

export function PanelDecada() {
  const directo = useDirecto()
  const confirmado = useModoDirecto(s => s.confirmado)
  const errorDirecto = useModoDirecto(s => s.error)
  const [datos, guardar] = useState<Decada | null>()
  const oculto = directo || !confirmado || !!errorDirecto
  useEffect(() => {
    guardar(undefined)
    if (oculto) return
    const abort = new AbortController()
    fetch(URL_ESTRATEGIA + '?vista=decada', { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]), cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(r => { if (!abort.signal.aborted) guardar(r?.activo ? r.datos ?? null : null) })
      .catch(() => { if (!abort.signal.aborted) guardar(null) })
    return () => abort.abort()
  }, [oculto])
  if (directo) return <p>Vista privada oculta en directo.</p>
  if (errorDirecto) return <p>No se pudo confirmar el modo privado.</p>
  if (oculto || datos === undefined) return <p role="status">Leyendo estrategia…</p>
  return datos ? <Mapa datos={datos} /> : <p role="alert">No se pudo leer la propuesta de la década en esta instalación.</p>
}
