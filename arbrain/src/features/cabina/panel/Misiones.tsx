'use client'
import { useState } from 'react'
import { ArrowUpRight, ChevronRight, FileText, GitBranch, Image as Imagen, Layers3, Scale, Users } from 'lucide-react'
import type { FilaTablero } from '../tablero-modelo'
import type { Participante, Seguimiento } from '../misiones'
import { autorDe, pasosHasta } from '../misiones'
import { abrirSeccion } from './Secciones'
import { VisorResultados, type PedidoVisor } from './VisorResultados'
import { tr, trn } from '@/shared/i18n'
import s from './misiones.module.css'

const estado = (a: Participante) => {
  if (a.fila) return a.fila.paso
  if (a.salida != null && a.salida !== 0) return a.turno && a.turno > 1 ? tr('Falló la reanudación') : tr('Falló el intento')
  return a.cerrado ? tr('Sesión cerrada') : tr('Sin señal del motor')
}
const modelo = (a: Participante) => (a.fila?.modelo ?? a.modelo ?? '').replace(/^gpt-([\d.]+)-([a-z]+)/, (_, numero, nombre) => 'GPT-' + numero + ' ' + nombre[0].toUpperCase() + nombre.slice(1)).replace(/^claude-/, '').replace(/-(\d)-(\d)$/, ' $1.$2').replace(/^./, x => x.toUpperCase())
const fallo = (a: Participante) => a.fila?.columna === 'falló' || a.fila?.columna === 'murió' || (!!a.cerrado && !!a.salida)
const activa = (a: Participante) => a.fila?.columna === 'trabajando'
const pregunta = (a: Participante) => a.fila?.columna === 'te-espera'
const juicio = { 'cumple': 'Cumple', 'no-cumple': 'A corrección', 'sin-dod': 'Sin criterio registrado', 'no-verificable': 'Sin verificar' }

function Reparto({ equipo, abrir }: { equipo: Participante[]; abrir: (f: FilaTablero) => void }) {
  const [campo, cambiar] = useState<'dirigidoPor'|'lanzadoPor'>('dirigidoPor')
  return <>
    <div className={s.selector}>
      <button type="button" aria-pressed={campo === 'dirigidoPor'} onClick={() => cambiar('dirigidoPor')}>{tr('Responsabilidad')}</button>
      <button type="button" aria-pressed={campo === 'lanzadoPor'} onClick={() => cambiar('lanzadoPor')}>{tr('Quién lanzó qué')}</button>
    </div>
    {equipo.map(a => {
      const ruta = pasosHasta(a, equipo, campo)
      return <div className={s.nodo} key={a.id}>
        <small>{['Levy', ...ruta.map(x => x.rol)].join(' → ')}</small>
        <b>{a.nombre}</b>
        <p>{[modelo(a), estado(a)].filter(Boolean).join(' · ')}</p>
        {a.fila && <button type="button" className={s.link} onClick={() => abrir(a.fila!)}>{tr('Abrir su conversación')} <ArrowUpRight size={14}/></button>}
        {a.fila?.hijos?.lista.map(h => <div className={s.hijo} key={h.id}><b>{h.descripcion}</b><p>{h.actividad || tr('Trabajando')}{h.propios ? ' · ' + trn(h.propios, '{n} subagente', '{n} subagentes') : ''}</p></div>)}
      </div>
    })}
  </>
}

type Props = { m: Seguimiento; encargo?: number; abrir: (f: FilaTablero) => void }
export function TarjetaMision({ m, abrir, encargo }: Props) {
  const [vista, setVista] = useState<'equipo'|'versiones'|'juicio'|null>('juicio')
  const [id, elegir] = useState(encargo)
  const [visor, mostrar] = useState<PedidoVisor|null>(null)
  const equipo = m.miembros
  const autores = equipo.filter(x => !x.evalua)
  const entregas = [...autores].sort((a,b) => b.creado.localeCompare(a.creado))
  const a = id != null ? autorDe(m, id) : entregas.find(x => x.entrega?.piezas.length) ?? entregas.find(x => x.entrega) ?? entregas[0]
  if (!a) return <p role="status">{tr('La entrega evaluada ya no está en el registro.')}</p>
  const evaluadores = equipo.filter(x => x.evalua === a.id)
  const criterio = evaluadores.find(x => x.dictamen)?.dictamen
  const dictamen = criterio?.resultado ?? (evaluadores.some(activa) ? tr('En evaluación') : a.juicio ? tr(juicio[a.juicio.veredicto]) : tr('Sin dictamen'))
  const primera = a.entrega?.piezas[0]
  const ver = (ruta: string, titulo: string) => abrirSeccion({ vista: 'documento', ruta, titulo })
  const evidencia = (p: Participante) => mostrar({ agente:p.id, nombre:p.nombre, cwd:p.fila?.cwd ?? '', fila:p.fila, respuesta:p.fila?.respuesta })
  const pendiente = [a, ...evaluadores].find(pregunta)
  const actual = pendiente ?? [a, ...evaluadores].find(activa)
  const resumen = actual?.evalua ? tr('Evaluación independiente') + ' · ' + estado(actual) : actual ? estado(actual) : a.entrega?.resumen ?? estado(a)
  const fila = a.fila
  return <article className={s.tarjeta} data-mision={m.id}>
    <header className={s.portada}>
      <svg className={s.astro} viewBox="0 0 146 75" fill="none" aria-hidden="true">
        <path d="M6 15 38 31 74 8 104 41 140 33M38 31 64 60 104 41 117 70" stroke="currentColor" strokeOpacity=".38"/>
        {[[6,15],[38,31],[74,8],[140,33],[64,60],[117,70]].map(([x,y]) => <circle key={x} cx={x} cy={y} r={2.2} fill="currentColor"/>)}
        <path fill="currentColor" d="M104 18Q105 40 128 41Q105 42 104 64Q103 42 80 41Q103 40 104 18Z"/>
      </svg>
      <h3>{m.titulo}</h3>
      <span className={s.dueno}><i>{(modelo(a) || a.rol).slice(0,1)}</i>{[modelo(a),a.rol].filter(Boolean).join(' · ')}</span>
      {m.objetivo && <p>{m.objetivo}</p>}
      <div className={s.estado} data-activo={!!actual}><span/>{resumen}</div>
    </header>
    <div className={s.cuerpo}>
      {entregas.length>1 && <div className={s.selector} aria-label={tr('Versiones')}>{entregas.map(x =>
        <button type="button" key={x.id} aria-pressed={x.id === a.id} onClick={() => elegir(x.id)}>{x.version ?? x.rol} · {x.nombre}</button>)}</div>}
      {(a.entrega || a.juicio || evaluadores.length > 0) && <>
        <div className={s.linea}><strong>{a.version ?? tr('Encargo')}{a.entrega && ' · '+tr('Entrega registrada')}</strong>
          <span className={s.badge}><Scale size={13}/>{dictamen}</span></div>
        {a.entrega && actual && <p>{a.entrega.resumen}</p>}
      </>}
      <div className={s.acciones}>
        {pendiente?.fila ? <button type="button" className={s.boton} onClick={() => abrir(pendiente.fila!)}>{tr('Ver pregunta')}</button>
        : primera ? <button type="button" className={s.boton} onClick={() => ver(primera.ruta, primera.nombre)}><Imagen size={15}/>{primera.nombre}</button>
        : fila && fila.columna !== 'listo' ? <button type="button" className={s.boton} onClick={() => abrir(fila)}><ArrowUpRight size={15}/>{tr('Ver trabajo')}</button>
        : <button type="button" className={s.boton} onClick={() => evidencia(a)}><FileText size={15}/>{tr('Ver resultados')}</button>}
        <button type="button" className={s.link} aria-expanded={vista==='juicio'} onClick={() => setVista(vista==='juicio'?null:'juicio')}>{tr('Evaluación')}<ChevronRight size={14}/></button>
      </div>
      {vista==='juicio' && <section className={s.detalle}>
        {evaluadores.map(j => <div key={j.id}>
          <b>{[j.nombre, j.rol, modelo(j)].filter(Boolean).join(' · ')}</b>
          <p>{j.dictamen ? [j.dictamen.resultado, j.dictamen.motivo].join(' · ') : estado(j)}</p>
          {j.fila && <button type="button" className={s.link} onClick={() => abrir(j.fila!)}>{tr('Inspeccionar evaluación')}</button>}
          {j.cerrado && <button type="button" className={s.link} onClick={() => evidencia(j)}>{tr('Consultar revisión')}</button>}
        </div>)}
        {a.juicio && <div><b>{tr('Evaluación automática')}{a.juicio.turno ? ' · '+tr('Turno {n}',{n:a.juicio.turno}):''}</b>
          <p>{tr(juicio[a.juicio.veredicto])} · {a.juicio.razon}</p></div>}
        {!a.juicio && !evaluadores.length && <p>{tr('Todavía no hay una evaluación registrada para esta entrega.')}</p>}
        {a.entrega?.piezas.slice(pendiente ? 0 : 1).map(p => <button type="button" key={p.ruta} className={s.link} onClick={() => ver(p.ruta,p.nombre)}><FileText size={14}/>{p.nombre}</button>)}
      </section>}
    </div>
    <button type="button" className={s.fila} aria-expanded={vista==='equipo'} onClick={() => setVista(vista==='equipo'?null:'equipo')}><Users size={16}/>{tr('Responsables y delegación')}<ChevronRight size={16}/></button>
    {vista==='equipo' && <section className={s.detalle}><Reparto equipo={equipo} abrir={abrir}/></section>}
    <button type="button" className={s.fila} aria-expanded={vista==='versiones'} onClick={() => setVista(vista==='versiones'?null:'versiones')}><Layers3 size={16}/>{tr('Ejecución y versiones')}<ChevronRight size={16}/></button>
    {vista==='versiones' && <section className={s.detalle}>
      {autores.map(x => <div className={s.nodo} key={x.id}>
        <b>{x.version ?? x.rol} · {x.nombre}</b>
        {x.entrega && <p>{tr('Turno {n}',{n:x.entrega.turno})} · {x.entrega.resumen}</p>}
        <p>{x.turno ? tr('Turno {n}',{n:x.turno})+' · ':''}{estado(x)}</p>
        {fallo(x) && x.entrega && <p>{tr('Se conserva la entrega anterior.')}</p>}
        {x.entrega?.piezas.map(p => <button type="button" key={p.ruta} className={s.link} onClick={() => ver(p.ruta,p.nombre)}>{p.nombre}<ArrowUpRight size={14}/></button>)}
        {(x.cerrado || x.fila?.columna==='listo') && <button type="button" className={s.link} onClick={() => evidencia(x)}><GitBranch size={14}/>{tr('Inspeccionar resultados')}</button>}
      </div>)}
    </section>}
    {visor && <VisorResultados pedido={visor} onCerrar={() => mostrar(null)}/>}
  </article>
}


export function HistorialMisiones({ recientes, abrir }: { recientes: Seguimiento[]; abrir: Props['abrir'] }) {
  const [abierta, elegir] = useState<string | null>(null)
  if (!recientes.length) return null
  return <section className={s.historial}>
    <h4>{tr('Misiones recientes')}</h4>
    {recientes.map(m => <div key={m.id}>
      <button type="button" aria-expanded={abierta === m.id} onClick={() => elegir(abierta === m.id ? null : m.id)}>
        <ChevronRight size={14} aria-hidden />{m.titulo}
      </button>
      {abierta !== m.id && m.miembros.map(a => a.entrega?.piezas.map(p =>
        <button key={a.id + ':' + p.ruta} type="button" className={s.evidencia}
          onClick={() => abrirSeccion({ vista: 'documento', ruta: p.ruta, titulo: p.nombre })}>
          <FileText size={13} aria-hidden />{[a.version, p.nombre].filter(Boolean).join(' · ')}
        </button>))}
      {abierta === m.id && <TarjetaMision m={m} abrir={abrir} />}
    </div>)}
  </section>
}
