'use client'
/**
 * El Taller minimalista (5 oct 2026, Daniel: «quiero hacerlo lo más minimalista: quitar cosas que yo como dueño no debería
 * ver… que sea bonito, como el Calendario y la vista Salud»). La sala de máquinas responde en 3 segundos a
 * «¿qué está trabajando para mí y hay algo roto?»:
 *
 *  · Pulso      una frase arriba: cuántos agentes trabajan y, si algo pide atención, qué (pregunta, programas sin uso);
 *               una rutina o un servicio que falló es aviso, no peligro: una línea neutra con «Ver» (ronda 4, 27 oct 2026).
 *               Cada parte lleva a su pestaña. Solo late cuando algo trabaja.
 *  · Agentes    solo lo vivo, por conversación, con su nombre humano y su avance. Lo terminado y las terminales crudas,
 *               en pliegues discretos. Fuera el contador del motor.
 *  · Servidores arriba el semáforo de lo que usan tus miembros; abajo solo lo que tiene DUEÑO (agent-server
 *               `cabina/procesos.ts`): huérfanos con «Apagar» (se confirma y el Studio re-verifica), lo que levantó cada
 *               conversación, la Casa en una sola tarjeta y los servicios por área. Lo del sistema operativo no se ve.
 *  · Servicios  con falla arriba y explicada en español llano; corriendo por área con nombre humano; programados plegados.
 *
 * El movimiento es el de la casa (shared/movimiento): entra escalonado una vez, las cifras cuentan una vez, solo late lo vivo,
 * lo que se apaga se pliega.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import {
  AppWindow, ArrowUpRight, AudioLines, Bot, BrainCircuit, Check, GitBranch, ChevronRight, CircleAlert, CircleX, Database, Hand, HeartPulse,
  House, Info, LayoutGrid, Loader2, Plus, Power, Repeat, ScrollText, Server, Sparkles, SquareTerminal, Sunrise, Waypoints, type LucideIcon,
} from 'lucide-react'
import { Cifra, escalon, mov } from '@/shared/movimiento'
import { releer, useFuente } from '../datos'
import type { CronSnapshot } from '@/features/planning/types'
import { estado as estadoRutina } from '@/features/rutinas/model'
import { urlRutinas } from '../vistas/Rutinas'
import { useAbrirConversacion, useTituloConversacion } from '../conversaciones'
import { lineaLimpia } from '../trabajos-modelo'
import { abrirEnNavegador, accionLegible, esAgente, nombreTerminal, servicioCorto, urlPanel, type AreaServicio, type Proceso, type Servicio, type Terminal, type Trabajos } from './datos'
import { TableroAgentes, useDatosTaller } from './TableroAgentes'
import { armarTablero, cuentas, totalTablero } from '../tablero-modelo'
import { IconoTipo, estadoTerminal, tipoTerminal } from './Tipo'
import type { SegmentoTaller } from './taller-segmento'
import { VistaServidores } from '../vistas/Servidores'
import { RecursosTaller } from './RecursosTaller'
import { Reordenables } from './Reordenables'
import { useOrdenTaller } from './orden-taller'
import { arrastrarFila } from './arrastre-lista'
import { estimarTexto, modoPestanas, MEDIDAS_PESTANA, type ModoPestanas } from './taller-pestanas-modo'
import s from './panel.module.css'
import w from './taller.module.css'
import tb from './tablero.module.css'
import { capital, NOMBRE_DUENO } from '@/config'
import { esEdicionCliente } from '@/lib/edicion'
import { textoTallerVacio } from './taller-vacio'
import { ColaMemoriaTaller } from './ColaMemoriaTaller'
import { tr, trn, trNodos } from '@/shared/i18n'

// ── Íconos de las pestañas y de las áreas ──
export const ICONO_SEGMENTO: Record<SegmentoTaller, LucideIcon> = { terminales: Bot, historia: GitBranch, rutinas: Repeat, memoria: BrainCircuit, maquina: Server, registro: ScrollText, 'primer-dia': Sunrise }
const ICONO_AREA: Record<AreaServicio, LucideIcon> = { Levy: Sparkles, Arbrain: LayoutGrid, Casa: House, Voz: AudioLines, Salud: HeartPulse, 'Túneles': Waypoints, Datos: Database, Manos: Hand, Apps: AppWindow }
const ORDEN_AREAS: AreaServicio[] = ['Levy', 'Arbrain', 'Casa', 'Voz', 'Salud', 'Túneles', 'Datos', 'Manos', 'Apps']
const QUE_AREA: Record<AreaServicio, string> = {
  Levy: 'Su chat, sus crons y su agenda', Arbrain: 'La app, su motor y su mantenimiento', Casa: 'El set físico', Voz: 'Cómo hablan los agentes',
  Salud: 'Lo que llega de tu reloj', 'Túneles': 'Las salidas hacia internet', Datos: 'Bases y respaldos', Manos: 'Cómo Levy usa tu computadora', Apps: 'Apps independientes',
}

// ── Cuentas del Taller (una sola regla para el pulso y las pestañas) ──
export interface CuentasTaller { trabajando: number; /** De los que trabajan, cuántos todavía preparan su copia (preparando.ts). */ preparando: number; procesos: number; preguntan: number; espera: number; huerfanos: number; fallas: number; fallasMenores: number; servicios: number; rutinasFallidas: number }
export function cuentasTaller(d: Trabajos | undefined, rutinas?: CronSnapshot): CuentasTaller | null {
  if (!d) return null
  // Ronda 3 (crítico ciego, 27 oct): agentes, procesos y «te pregunta» salen de la MISMA cuenta que el tablero
  // (`cuentas(armarTablero)`): el encabezado no puede decir 2 donde la lista dice 5.
  const c = cuentas(armarTablero(d))
  const procs = d.procesos ?? []
  const fallas = d.servicios.filter(x => x.estado === 'falló')
  return {
    trabajando: c.trabajando, preparando: d.preparando?.length ?? 0, procesos: c.procesos, preguntan: c.preguntan, espera: c.espera, huerfanos: procs.filter(p => p.clase === 'huerfano').length,
    fallas: fallas.filter(x => !x.menor).length, fallasMenores: fallas.filter(x => x.menor).length,
    servicios: d.servicios.filter(x => x.estado === 'corriendo').length,
    rutinasFallidas: rutinasFallidas(rutinas),
  }
}

// ── Pulso: la respuesta de 3 segundos ──
/** Rutinas cuya última corrida falló (las pausadas no cuentan): la misma regla que la vista Rutinas. */
export function rutinasFallidas(d: CronSnapshot | undefined) {
  return (d?.jobs ?? []).filter(j => estadoRutina(j, d?.runs ?? []).tono === 'error').length
}

export function PulsoTaller({ data: real, onIr }: { data: Trabajos | undefined; onIr: (v: SegmentoTaller) => void }) {
  const rutinas = useFuente<CronSnapshot>(urlRutinas()).data
  const { datos: data } = useDatosTaller(real)
  const n = cuentasTaller(data, rutinas)
  if (!n) return <div className={w.pulso} data-tono="cargando" aria-busy="true"><span className={w.pulsoLuz} /><div><p className={w.pulsoTitular}>{tr(esEdicionCliente() ? 'Mirando tu Arbrain…' : 'Mirando el Studio…')}</p></div></div>
  // Ronda 4 (crítico ciego, 27 oct): una rutina o un servicio que falló no es peligro, es aviso. Una sola línea neutra
  // con ícono y «Ver», sin rojo. Arriba solo va lo que te toca: cuántos trabajan y cuántos te esperan.
  const avisos: { texto: string; ir: SegmentoTaller }[] = []
  if (n.rutinasFallidas) avisos.push({ texto: trn(n.rutinasFallidas, '{n} rutina', '{n} rutinas'), ir: 'rutinas' })
  if (n.fallas) avisos.push({ texto: trn(n.fallas, '{n} servicio', '{n} servicios'), ir: 'maquina' })
  if (n.huerfanos) avisos.push({ texto: trn(n.huerfanos, '{n} programa abierto sin usar', '{n} programas abiertos sin usar'), ir: 'maquina' })
  if (n.fallasMenores) avisos.push({ texto: trn(n.fallasMenores, '{n} aviso menor', '{n} avisos menores'), ir: 'maquina' })
  const lista = avisos.map(a => a.texto)
  const enFrase = lista.length > 1 ? tr('{lista} y {ultimo}', { lista: lista.slice(0, -1).join(', '), ultimo: lista.at(-1) }) : lista[0]
  return <div className={`${w.pulso} ${tb.pulsoSobrio} ${mov.entra}`} style={escalon(0)} data-tono="ok" role="status">
    {/* 28 oct 2026: «regresa al morado… el icono estático». La luz morada no late; solo respiran los renglones. */}
    <span className={`${w.pulsoLuz} ${tb.luzSobria}`} data-vivo={n.trabajando > 0 || undefined} aria-hidden />
    <div className={w.pulsoTexto}>
      <p className={w.pulsoTitular}>
        {n.trabajando
          ? <button type="button" className={w.pulsoIr} onClick={() => onIr('terminales')} title={tr('Ver quién trabaja · Taller › Agentes')}>{(() => { const cifra = { n: <Cifra valor={n.trabajando} clave="taller-trabajando" formato={x => String(Math.round(x))} /> }; return n.trabajando === n.preparando ? (n.trabajando === 1 ? trNodos('{n} agente preparándose para ti', cifra) : trNodos('{n} agentes preparándose para ti', cifra)) : n.trabajando === 1 ? trNodos('{n} agente trabajando para ti', cifra) : trNodos('{n} agentes trabajando para ti', cifra) })()}</button>
          : tr('Nadie trabaja ahora')}
      </p>
      <p className={tb.pulsoNotas}>
        {n.espera
          ? <button type="button" className={tb.pulsoNota} onClick={() => onIr('terminales')} title={tr('Ver qué te toca · Taller › Agentes')}>{trn(n.espera, '{n} te espera', '{n} te esperan')}</button>
          : !avisos.length && <span><Check size={13} aria-hidden />{tr('Todo en orden · {n} servicios corriendo', { n: n.servicios })}</span>}
      </p>
      {avisos.length > 0 && <p className={tb.pulsoFalla}><Info size={13} aria-hidden />{trNodos('Para revisar: {lista} · {ver}', { lista: enFrase, ver: <button type="button" onClick={() => onIr(avisos[0].ir)}>{tr('Ver')}</button> })}</p>}
    </div>
  </div>
}

// ── Pestañas con ícono ──
export function SegmentosTaller({ vista, elegir, data, segmentos: base }: { vista: SegmentoTaller; elegir: (v: SegmentoTaller) => void; data: Trabajos | undefined; segmentos: { id: SegmentoTaller; etiqueta: string; pregunta: string }[] }) {
  const n = cuentasTaller(useDatosTaller(data).datos, useFuente<CronSnapshot>(urlRutinas()).data)
  // Las pestañas también se acomodan (15 oct 2026): arrastrar una pestaña o Alt + ←/→ con el foco en ella.
  const { orden, mover } = useOrdenTaller('pestanas', base.map(t => t.id))
  const segmentos = orden.map(id => base.find(t => t.id === id)!).filter(Boolean)
  const fila = useRef<HTMLDivElement>(null)
  // Solo cuenta lo que trabaja: cuántos puertos o servicios hay no le dice nada al dueño (los puntos sí: algo pide atención).
  const cuenta = (id: SegmentoTaller) => !n ? null : id === 'terminales' ? n.trabajando || null : null
  // Ronda 4: sin puntos rojos por una rutina o un servicio (eso es aviso, vive en el pulso). Solo «Agentes» lleva punto, y solo si algo te espera.
  const alerta = (id: SegmentoTaller) => !n ? undefined : id === 'terminales' && n.espera ? 'oro' : undefined
  // Nombre entero o solo ícono, nunca «Age… His…» (24 nov 2026, el dueño: «mira como se parte y se rompe»). La barra mide su
  // ancho y el de cada nombre con la fuente real, y la regla pura (taller-pestanas-modo.ts) decide; la activa siempre se nombra.
  const textos = segmentos.map(t => { const k = cuenta(t.id); return { nombre: tr(t.etiqueta), cuenta: k == null ? '' : String(k) } })
  const clave = textos.map(t => `${t.nombre}·${t.cuenta}`).join('|')
  const modo = useModoPestanas(fila, textos, clave)
  const enfocarSel = (e: React.KeyboardEvent) => requestAnimationFrame(() => (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  // ← → (y Inicio/Fin) con el foco en las pestañas: el patrón de una lista de pestañas, en la hoja de atajos. Con Alt, la mueve.
  const teclas = (e: React.KeyboardEvent) => {
    const i = segmentos.findIndex(t => t.id === vista), k = segmentos.length
    if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const a = i + (e.key === 'ArrowRight' ? 1 : -1)
      e.preventDefault()
      if (i >= 0 && a >= 0 && a < k) { mover(vista, a); enfocarSel(e) }
      return
    }
    const a = e.key === 'ArrowRight' ? (i + 1) % k : e.key === 'ArrowLeft' ? (i - 1 + k) % k : e.key === 'Home' ? 0 : e.key === 'End' ? k - 1 : null
    if (a == null) return
    e.preventDefault(); elegir(segmentos[a].id)
    enfocarSel(e)
  }
  return <div ref={fila} className={w.segmentos} data-modo={modo} role="tablist" aria-label={tr('Taller')} onKeyDown={teclas}>
    {segmentos.map((t, i) => {
      const Icono = ICONO_SEGMENTO[t.id], k = cuenta(t.id), a = alerta(t.id), activa = vista === t.id
      // Solo ícono: el nombre (y cuántos trabajan) viaja en aria-label; el tooltip lo dice con su pregunta.
      const nombrada = modo === 'nombres' || activa
      return <button key={t.id} role="tab" aria-selected={activa} tabIndex={activa ? 0 : -1} className={w.segmento} data-solo-icono={nombrada ? undefined : ''} onClick={() => elegir(t.id)} title={tr('{etiqueta} · {pregunta} (arrástrala para moverla)', { etiqueta: tr(t.etiqueta), pregunta: tr(t.pregunta) })}
        aria-label={nombrada ? undefined : k != null ? tr('{etiqueta}, {n} trabajando', { etiqueta: tr(t.etiqueta), n: k }) : tr(t.etiqueta)}
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
        onPointerDown={e => { if (fila.current && e.pointerType !== 'touch') arrastrarFila(e, { lista: fila.current, selector: ':scope > [role="tab"]', desde: i, eje: 'x', alSoltar: d => mover(t.id, d) }) }}>
        <span className={w.segIcono}><Icono size={15} aria-hidden />{a && <i className={w.segAlerta} data-tono={a} aria-label={tr('pide atención')} />}</span>
        {nombrada && <span className={w.segEtiqueta} data-etiqueta>{tr(t.etiqueta)}</span>}
        {nombrada && k != null && <small className={w.segCuenta}>{k}</small>}
      </button>
    })}
  </div>
}

/**
 * Mide la barra y los nombres y devuelve el modo. Antes de medir (primer pintado del servidor) dice `nombres`; la medida
 * corre en useLayoutEffect, antes de que el ojo vea el cuadro. Vuelve a medir si cambia el ancho, la fuente o los nombres.
 */
function useModoPestanas(fila: React.RefObject<HTMLDivElement | null>, textos: { nombre: string; cuenta: string }[], clave: string): ModoPestanas {
  const [modo, setModo] = useState<ModoPestanas>('nombres')
  const textosRef = useRef(textos); textosRef.current = textos
  useLayoutEffect(() => {
    const el = fila.current
    if (!el) return
    let lienzo: CanvasRenderingContext2D | null = null
    const medir = () => {
      const tab = el.querySelector<HTMLElement>('[role="tab"]')
      const cs = tab ? getComputedStyle(tab) : null
      lienzo ??= document.createElement('canvas').getContext('2d')
      const texto = (s: string, font?: string) => { if (!lienzo || !font) return estimarTexto(s); lienzo.font = font; return lienzo.measureText(s).width }
      // La fuente por partes: en WebKit (la app de escritorio) el atajo `font` computado puede venir vacío.
      const fuente = cs ? `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}` : undefined
      const fuenteCuenta = cs ? `500 11px ${cs.fontFamily}` : undefined
      const anchos = textosRef.current.map(t => texto(t.nombre, fuente) + (t.cuenta ? MEDIDAS_PESTANA.huecoNombre + texto(t.cuenta, fuenteCuenta) : 0))
      setModo(modoPestanas(el.clientWidth, anchos))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    document.fonts?.ready.then(medir).catch(() => {})
    return () => ro.disconnect()
  }, [fila, clave])
  return modo
}

// ── Agentes: un solo tablero ──
const harness = (t: Terminal) => t.proc.toLowerCase() === 'claude' ? 'Claude' : t.proc.toLowerCase() === 'codex' ? 'Codex' : t.proc

/**
 * Ronda 3 (crítico ciego, 27 oct): un solo diseño. Las tarjetas por conversación, «Abiertas por ti» y el pliegue
 * «Terminados hoy» (otra forma y otra cuenta: «Hecho 5» junto a «Terminados hoy 82») se retiraron; todo lo que es un
 * agente vive en el tablero con la misma cuenta que el encabezado. Aquí solo quedan las terminales de comandos (no son
 * agentes), plegadas.
 */
export function AgentesTaller({ data: real, onAbrir, onAbrirInterna }: { data: Trabajos; onAbrir: (id: number) => void; onAbrirInterna: (id: string) => void }) {
  const { datos, demo } = useDatosTaller(real)
  const data = datos ?? real
  const shells = (data.terminales ?? []).filter(t => !esAgente(t) && !t.subagente)
  const hay = totalTablero(armarTablero(data)) > 0
  const vacio = textoTallerVacio(esEdicionCliente(), data)
  return <div className={w.vista}>
    <div className={w.cabecera}>
      <h3 className={w.ceja}>{tr('Trabajando para ti')}</h3>
      <NuevoAgente />
    </div>
    {/* Cola por memoria (5 nov 2026): lo que espera aire para salir, arriba de lo que ya trabaja. Solo si algo espera. */}
    <ColaMemoriaTaller />
    <TableroAgentes data={data} onAbrir={onAbrir} onAbrirInterna={onAbrirInterna} demo={demo} />
    {!hay && <div className={`${w.calma} ${mov.entra}`} style={escalon(1)}>
      <Bot size={22} aria-hidden />
      <p><b>{vacio.titulo}</b> {vacio.cuerpo}</p>
    </div>}
    {shells.length > 0 && <details className={w.pliegue}>
      <summary><ChevronRight size={12} aria-hidden /><SquareTerminal size={12} aria-hidden />{tr('Terminales')}<small>{shells.length}</small></summary>
      <div className={s.lista}>{shells.map(t => <FilaTerminal key={t.id} t={t} onAbrir={onAbrir} />)}</div>
    </details>}
  </div>
}

function FilaTerminal({ t, onAbrir }: { t: Terminal; onAbrir: (id: number) => void }) {
  const linea = lineaLimpia(accionLegible(t.ultimaAccion)) ?? (t.estado === 'terminal' ? t.ultimas.at(-1) ?? null : null)
  return (
    <button className={s.fila} data-estado={t.estado} onClick={() => onAbrir(t.id)} title={tr('Ver su terminal')}>
      <span className={s.marca}><IconoTipo tipo={tipoTerminal(t)} estado={estadoTerminal(t)} /></span>
      <span className={s.filaTexto}>
        <span className={s.filaNombre}>{nombreTerminal(t)}</span>
        <span className={s.filaMeta}>{harness(t)} · {t.cwd.split('/').filter(Boolean).at(-1) ?? t.cwd}</span>
        {linea && <span className={s.filaMono}>{linea}</span>}
      </span>
      <ChevronRight size={14} className={s.flecha} aria-hidden />
    </button>
  )
}

/** «Nuevo agente»: Daniel describe la tarea y Levy la recibe en el chat; el botón no lanza nada por su cuenta. */
function NuevoAgente() {
  const router = useRouter()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [enviado, setEnviado] = useState(false)
  const caja = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (abierto) caja.current?.focus() }, [abierto])
  const pasar = () => {
    const tarea = texto.trim(); if (!tarea) return
    const mensaje = `${capital(NOMBRE_DUENO())} quiere un agente para: ${tarea}`
    if (window.location.pathname.startsWith('/chat')) window.dispatchEvent(new CustomEvent('cabina:enviar', { detail: { texto: mensaje } }))
    else { try { sessionStorage.setItem('cabina:pendiente', mensaje) } catch { /* sin almacenamiento */ } router.push('/chat') }
    setTexto(''); setAbierto(false); setEnviado(true)
    setTimeout(() => setEnviado(false), 6000)
  }
  if (!abierto) return enviado
    ? <span className={`${w.nuevoListo} ${mov.aparece}`}><Check size={12} aria-hidden />{tr('Levy lo recibió en el chat')}</span>
    : <button className={w.nuevo} onClick={() => { setAbierto(true); setEnviado(false) }}><Plus size={13} aria-hidden />{tr('Nuevo agente')}</button>
  return <form className={`${s.nuevoCaja} ${w.nuevoCaja} ${mov.aparece}`} onSubmit={e => { e.preventDefault(); pasar() }}>
    <label htmlFor="nuevo-agente">{tr('¿Qué quieres que haga?')}</label>
    <textarea id="nuevo-agente" ref={caja} value={texto} onChange={e => setTexto(e.target.value)} rows={3}
      placeholder={tr('Ej.: revisa los comentarios de YouTube de esta semana y dime cuáles contestar')}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); pasar() } if (e.key === 'Escape') { e.preventDefault(); setAbierto(false) } }} />
    <p>{tr('Se lo pasas a Levy en el chat. Él arma el encargo y lanza el agente.')}</p>
    <div className={s.nuevoAcciones}>
      <button type="button" className={s.nuevoCancelar} onClick={() => setAbierto(false)}>{tr('Cancelar')}</button>
      <button type="submit" className={s.nuevoEnviar} disabled={!texto.trim()}>{tr('Pasárselo a Levy')}</button>
    </div>
  </form>
}

// ── Servidores: el semáforo de los miembros y, debajo, solo lo que tiene dueño ──
const nombreServicio = (x: Servicio) => x.nombre ?? servicioCorto(x.label)
const areaServicio = (x: Servicio): AreaServicio => x.area ?? 'Arbrain'

/**
 * Máquina · ¿está todo prendido? (5 oct 2026, fusión de Servidores y de lo «corriendo / con falla» de Servicios).
 * Arriba el semáforo de los miembros; luego lo roto (servicios con falla, explicados) y los huérfanos; después lo que
 * levantó cada conversación, la Casa y el sistema por área. Un servicio que ya se ve como proceso con puerto no se
 * repite; los que corren sin puerto (Vigía de OBS, Despliegue automático…) se suman a su área como una línea.
 */
export function MaquinaTaller({ data, onRegistro }: { data: Trabajos | undefined; onRegistro: () => void }) {
  const procs = data?.procesos
  const [apagados, setApagados] = useState<Set<string>>(() => new Set())
  const visibles = useMemo(() => (procs ?? []).filter(p => p.clase !== 'oculto' && !apagados.has(p.firma)), [procs, apagados])
  const huerfanos = visibles.filter(p => p.clase === 'huerfano')
  const deConversaciones = visibles.filter(p => p.clase === 'conversacion')
  const casa = visibles.filter(p => p.clase === 'casa'), sistema = visibles.filter(p => p.clase === 'sistema')
  const porDueno = useMemo(() => {
    const m = new Map<string, Proceso[]>()
    for (const p of deConversaciones) { const k = p.dueno?.conversacion ?? p.dueno?.sesion ?? p.dueno?.nombre ?? '?'; m.set(k, [...(m.get(k) ?? []), p]) }
    return [...m.values()]
  }, [deConversaciones])
  const servicios = data?.servicios ?? []
  const fallaron = servicios.filter(x => x.estado === 'falló').sort((p, q) => Number(!!p.menor) - Number(!!q.menor))
  const conPuerto = new Set((procs ?? []).map(p => p.pid))
  const sinPuerto = servicios.filter(x => x.estado === 'corriendo' && x.pid != null && !conPuerto.has(x.pid))
  const casaSinPuerto = sinPuerto.filter(x => areaServicio(x) === 'Casa')
  const porArea = ORDEN_AREAS.filter(a => a !== 'Casa').map(a => ({ area: a, lista: sistema.filter(p => (p.area ?? 'Arbrain') === a), solos: sinPuerto.filter(x => areaServicio(x) === a) })).filter(x => x.lista.length || x.solos.length)
  const nSistema = porArea.reduce((n, x) => n + x.lista.length + x.solos.length, 0)
  const marcar = (firma: string) => setApagados(prev => new Set(prev).add(firma))
  let i = 2
  // Las secciones se acomodan a gusto del dueño (15 oct 2026): «El taller hoy» arriba por defecto; cada una con su manija.
  const cargando = <div className={s.cargando} aria-busy><span className={s.brillo} /><span className={s.brillo} /></div>
  return <div className={w.vista}>
    <Reordenables lista="maquina" items={[
      { id: 'taller', nombre: 'El taller hoy', nodo: <RecursosTaller /> },
      { id: 'miembros', nombre: 'Lo que usan tus miembros', nodo: <div className={w.semaforo}><VistaServidores grande soloMiembros /></div> },
      { id: 'encendido', nombre: 'Encendido en el Studio', nodo: !data ? cargando : <>
        <h3 className={w.titular}>Encendido en el Studio</h3>
        {fallaron.map(x => <FallaServicio key={x.label} x={x} i={i++} />)}
        {!procs && <p className={w.nota}>El Studio todavía no sabe de quién es cada puerto (su servidor es de antes del 5 oct). Se verá al desplegarse.</p>}
        {huerfanos.length > 0 && <Huerfanos lista={huerfanos} onApagado={marcar} i={i++} />}
        {porDueno.map(l => <TarjetaDueno key={l[0].firma} lista={l} i={i++} />)}
        {!fallaron.length && !huerfanos.length && !porDueno.length && <p className={w.nota}>Ninguna conversación tiene nada encendido ahora.</p>}
      </> },
      { id: 'casa', nombre: 'La Casa', nodo: data && (casa.length > 0 || casaSinPuerto.length > 0) ? <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i++)} aria-label="La Casa">
        <div className={w.tarjetaCabeza}><span className={w.areaIcono} data-area="Casa"><House size={14} aria-hidden /></span><span className={w.tarjetaTitulo}>La Casa</span><span className={w.tarjetaCuenta}>{casa.length + casaSinPuerto.length} encendidos</span></div>
        <div className={w.chips}>
          {casa.map(p => <Chip key={p.firma} p={p} />)}
          {casaSinPuerto.map(x => <span key={x.label} className={w.chip} title={x.label}><i className={w.chipLuz} aria-hidden /><span>{nombreServicio(x)}</span></span>)}
        </div>
      </section> : null },
      { id: 'sistema', nombre: 'Del sistema', nodo: data && porArea.length > 0 ? <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i++)} aria-label="Servicios del sistema">
        <div className={w.tarjetaCabeza}><span className={w.tarjetaTitulo}>Del sistema</span><span className={w.tarjetaCuenta}>{nSistema} corriendo</span></div>
        <div className={w.areas}>{porArea.map(({ area, lista, solos }) => {
          const Icono = ICONO_AREA[area]
          return <div key={area} className={w.area}>
            <p className={w.areaNombre}><span className={w.areaIcono} data-area={area}><Icono size={13} aria-hidden /></span>{area}</p>
            {lista.map(p => <FilaProceso key={p.firma} p={p} />)}
            {solos.length > 0 && <ul className={w.solos}>{solos.map(x => <li key={x.label} title={`${x.label} · pid ${x.pid}`}><i aria-hidden />{nombreServicio(x)}</li>)}</ul>}
          </div>
        })}</div>
      </section> : null },
    ]} />
    {data && <p className={w.nota}>Solo se muestra lo que tiene dueño: una conversación, un agente, la Casa o un servicio. Lo del sistema operativo queda fuera. Acomoda las secciones con su manija (a la izquierda, al pasar el cursor). <button className={w.enlace} onClick={onRegistro}>Registro de turnos y errores</button></p>}
  </div>
}

function FallaServicio({ x, i }: { x: Servicio; i: number }) {
  return <section className={`${w.tarjeta} ${w.falla} ${mov.entra}`} style={escalon(i)} data-menor={x.menor || undefined} aria-label={`${nombreServicio(x)} con falla`}>
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-tono={x.menor ? 'atencion' : 'falla'}><CircleAlert size={14} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>{nombreServicio(x)}</span>
      <span className={w.fallaEtiqueta}>{x.menor ? 'Aviso menor' : 'Con falla'} · {areaServicio(x)}</span>
    </div>
    <p className={w.explicacion}>{x.explicacion ?? (x.codigo != null ? `Terminó con el código ${x.codigo}.` : 'Se detuvo.')}</p>
    <details className={w.tecnico}>
      <summary><ChevronRight size={11} aria-hidden />Detalle técnico</summary>
      <dl><div><dt>servicio</dt><dd>{x.label}</dd></div><div><dt>salida</dt><dd>{x.codigo ?? '—'}</dd></div>{x.detalle && <div><dt>último log</dt><dd>{x.detalle}</dd></div>}</dl>
    </details>
  </section>
}

const puertos = (p: Proceso) => p.puertos.map(x => `:${x}`).join(' ')
const abrir = (p: Proceso) => void abrirEnNavegador(`http://127.0.0.1:${p.puertos[0]}`)

function FilaProceso({ p, lado }: { p: Proceso; lado?: ReactNode }) {
  const cuerpo = <>
    <span className={w.procTexto}>
      <span className={w.procNombre}>{p.nombre}{p.publicado && <i className={w.publico} title="Lo publica Tailscale hacia afuera">público</i>}</span>
      {p.que && <span className={w.procQue}>{p.que}</span>}
    </span>
    <code className={w.puerto}>{puertos(p)}</code>
    {p.web ? <ArrowUpRight size={14} className={w.procFlecha} aria-hidden /> : <span className={w.procFlechaVacia} />}
  </>
  if (lado) return <div className={w.proc} data-estatico>
    {p.web ? <button className={w.procAbrir} onClick={() => abrir(p)} title={`Verlo antes: abrir http://127.0.0.1:${p.puertos[0]}`}>
      <span className={w.procTexto}><span className={w.procNombre}>{p.nombre}</span>{p.que && <span className={w.procQue}>{p.que}</span>}</span>
      <code className={w.puerto}>{puertos(p)}</code>
    </button> : <><span className={w.procTexto}><span className={w.procNombre}>{p.nombre}</span>{p.que && <span className={w.procQue}>{p.que}</span>}</span><code className={w.puerto}>{puertos(p)}</code></>}
    {lado}
  </div>
  return p.web
    ? <button className={w.proc} onClick={() => abrir(p)} title={`Abrir http://127.0.0.1:${p.puertos[0]} en el navegador`}>{cuerpo}</button>
    : <div className={w.proc} data-estatico>{cuerpo}</div>
}

function Chip({ p }: { p: Proceso }) {
  const contenido = <><i className={w.chipLuz} aria-hidden /><span>{p.nombre}</span><code>{puertos(p)}</code></>
  return p.web
    ? <button className={w.chip} onClick={() => abrir(p)} title={`${p.que ?? p.nombre} · abrir en el navegador`}>{contenido}</button>
    : <span className={w.chip} title={p.que}>{contenido}</span>
}

function TarjetaDueno({ lista, i }: { lista: Proceso[]; i: number }) {
  const d = lista[0].dueno!
  // Una conversación de Levy se nombra con su título vivo; una sesión de Claude Code, con el título que leyó el Studio.
  const titulo = useTituloConversacion(d.conversacion ?? (d.tipo === 'levy' ? d.sesion ?? '' : ''))
  const nombre = d.conversacion || (d.tipo === 'levy' && d.sesion) ? titulo : d.nombre
  const abrirConv = useAbrirConversacion()
  const tipo = d.tipo === 'agente' ? 'Agente' : d.tipo === 'levy' ? 'Levy' : d.tipo === 'worktree' ? 'Worktree' : d.tipo === 'terminal' ? 'Terminal' : 'Sesión'
  return <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i)} aria-label={nombre}>
    <div className={w.tarjetaCabeza}>
      <span className={w.duenoVivo} aria-hidden />
      {d.conversacion
        ? <button className={w.tarjetaTituloBoton} onClick={() => abrirConv(d.conversacion!)} title={`Abrir «${nombre}» en el chat`}>{nombre}</button>
        : <span className={w.tarjetaTitulo} title={nombre}>{nombre}</span>}
      <span className={w.duenoTipo}>{tipo}{d.tipo === 'agente' && d.conversacion && d.nombre !== nombre ? ` · ${d.nombre}` : ''}</span>
    </div>
    <div className={s.lista}>{lista.map(p => <FilaProceso key={p.firma} p={p} />)}</div>
  </section>
}

type Fase = { tipo: 'preguntando' } | { tipo: 'apagando' } | { tipo: 'apagado' } | { tipo: 'error'; texto: string }

async function apagarProceso(firma: string): Promise<string | null> {
  try {
    const r = await fetch('/api/cabina/apagar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firma }), cache: 'no-store' })
    if (r.ok) return null
    return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `El Studio respondió ${r.status}.`
  } catch (e) { return e instanceof Error ? e.message : 'No se pudo llegar al Studio.' }
}

/** Huérfanos iguales (mismo programa, mismo dueño) van en una sola fila: cinco «Chrome invisible» de una misma prueba son uno. */
function juntar(lista: Proceso[]): Proceso[][] {
  const m = new Map<string, Proceso[]>()
  for (const p of lista) { const k = `${p.nombre}|${p.que ?? ''}|${p.dueno?.tipo}:${p.dueno?.nombre}`; m.set(k, [...(m.get(k) ?? []), p]) }
  return [...m.values()]
}

function Huerfanos({ lista, onApagado, i }: { lista: Proceso[]; onApagado: (firma: string) => void; i: number }) {
  const [todos, setTodos] = useState<'no' | 'preguntando' | 'apagando'>('no')
  const [fallos, setFallos] = useState<string[]>([])
  const [fases, setFases] = useState<Record<string, Fase>>({})
  const grupos = juntar(lista)
  const fijar = (k: string, f: Fase | null) => setFases(prev => { const n = { ...prev }; if (f) n[k] = f; else delete n[k]; return n })
  /** Apaga un grupo proceso por proceso; el Studio re-verifica cada uno. Devuelve cuántos no se pudieron. */
  const apagarGrupo = async (g: Proceso[]) => {
    const k = g[0].firma
    fijar(k, { tipo: 'apagando' })
    const errores: string[] = []
    for (const p of g) { const e = await apagarProceso(p.firma); if (e) errores.push(e); else onApagadoLuego(p.firma) }
    if (errores.length) { fijar(k, { tipo: 'error', texto: errores[0] }); return false }
    fijar(k, { tipo: 'apagado' })
    return true
  }
  // Se pliega (380 ms) y después sale del árbol; la relectura confirma que ya no escucha.
  const onApagadoLuego = (firma: string) => setTimeout(() => { onApagado(firma); void releer(urlPanel(false)) }, 420)
  const apagarTodos = async () => {
    setTodos('apagando'); setFallos([])
    const malos: string[] = []
    for (const g of grupos) if (!(await apagarGrupo(g))) malos.push(g[0].nombre)
    setFallos(malos); setTodos('no')
  }
  return <section className={`${w.tarjeta} ${w.huerfanos} ${mov.entra}`} style={escalon(i)} aria-label="Huérfanos">
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-tono="atencion"><Power size={13} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>Huérfanos</span>
      <span className={w.tarjetaCuenta}>{lista.length} sin dueño</span>
      {lista.length > 1 && todos === 'no' && <button className={w.apagarTodos} onClick={() => setTodos('preguntando')}>Apagar los {lista.length}</button>}
    </div>
    <p className={w.huerfanosNota}>Quien los encendió ya cerró. Apagarlos no afecta a nada vivo: el Studio vuelve a comprobarlo antes de cada uno.</p>
    {todos !== 'no' && <div className={`${w.confirmar} ${mov.aparece}`} role="alertdialog" aria-label="Confirmar apagar todos">
      <span>{todos === 'apagando' ? 'Apagando uno por uno…' : `¿Apagar los ${lista.length} huérfanos?`}</span>
      {todos === 'preguntando' && <><button className={w.confirmarSi} onClick={() => void apagarTodos()}>Sí, apagarlos</button><button className={w.confirmarNo} onClick={() => setTodos('no')}>Cancelar</button></>}
      {todos === 'apagando' && <Loader2 size={14} className={w.gira} aria-hidden />}
    </div>}
    {fallos.length > 0 && <p className={w.error}>No se apagaron: {fallos.join(', ')}. Mira la razón en cada uno.</p>}
    <div className={s.lista}>{grupos.map(g => {
      const p = g[0], f = fases[p.firma], varios = g.length > 1
      const fila: Proceso = varios ? { ...p, nombre: `${p.nombre} ×${g.length}`, puertos: g.flatMap(x => x.puertos) } : p
      return <div key={p.firma} className={mov.pliega} data-plegada={f?.tipo === 'apagado' || undefined}>
        <div className={w.huerfano}>
          <FilaProceso p={fila} lado={
            f?.tipo === 'preguntando' ? <span className={w.confirmarFila}>
              <button className={w.confirmarSi} onClick={() => void apagarGrupo(g)} autoFocus>{varios ? `Apagar ${g.length}` : 'Apagar'}</button>
              <button className={w.confirmarNo} onClick={() => fijar(p.firma, null)}>Cancelar</button>
            </span>
            : f?.tipo === 'apagando' || todos === 'apagando' ? <span className={w.apagando}><Loader2 size={13} className={w.gira} aria-hidden />Apagando</span>
            : <button className={w.apagar} onClick={() => fijar(p.firma, { tipo: 'preguntando' })} disabled={todos !== 'no'} title={`Apagar ${fila.nombre} (${puertos(fila)})`}><Power size={12} aria-hidden />Apagar</button>
          } />
          <p className={w.razon}>{p.razon}</p>
          {f?.tipo === 'error' && <p className={w.error}>{f.texto}</p>}
        </div>
      </div>
    })}</div>
  </section>
}

// ── Rutinas del Studio: lo de launchd que espera su hora (los «programados» de Servicios, 5 oct 2026) ──
export function ProgramadosStudio({ lista }: { lista: Servicio[] }) {
  const programados = lista.filter(x => x.estado === 'programado')
  if (!programados.length) return null
  const porArea = ORDEN_AREAS.map(a => ({ area: a, lista: programados.filter(x => areaServicio(x) === a).sort((p, q) => nombreServicio(p).localeCompare(nombreServicio(q), 'es')) })).filter(x => x.lista.length)
  return <details className={w.pliegue}>
    <summary><ChevronRight size={12} aria-hidden />Tareas programadas del Studio<small>{programados.length}</small><span className={w.pliegueNota}>esperan su hora, no están caídas</span></summary>
    <div className={w.rejillaAreas}>{porArea.map(({ area: a, lista: l }) => <TarjetaArea key={a} area={a} lista={l} nombre={nombreServicio} quieto />)}</div>
  </details>
}

function TarjetaArea({ area, lista, nombre, i, quieto }: { area: AreaServicio; lista: Servicio[]; nombre: (x: Servicio) => string; i?: number; quieto?: boolean }) {
  const Icono = ICONO_AREA[area]
  return <section className={`${w.tarjeta} ${w.tarjetaArea}${i != null ? ` ${mov.entra}` : ''}`} style={i != null ? escalon(i) : undefined} aria-label={area}>
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-area={area}><Icono size={13} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>{area}</span>
      <span className={w.tarjetaCuenta}>{lista.length}</span>
    </div>
    {!quieto && <p className={w.areaQue}>{QUE_AREA[area]}</p>}
    <ul className={w.servicios}>{lista.map(x => <li key={x.label} data-quieto={quieto || undefined} title={`${x.label}${x.pid ? ` · pid ${x.pid}` : ''}`}><i aria-hidden />{nombre(x)}</li>)}</ul>
  </section>
}
