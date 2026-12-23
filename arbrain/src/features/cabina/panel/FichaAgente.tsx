'use client'
/**
 * La ficha de un agente (20 dic 2026, ronda 2; Daniel: al tocar una tarjeta «se abre un detalle humano, sin terminal por
 * defecto»). Antes tocar un renglón abría directo su terminal viva. Ahora responde, en este orden, lo que un dueño
 * pregunta: qué le pedí, qué hace ahora y con qué herramienta, qué me pregunta o qué entregó, quién trabaja para él y
 * quién lo revisó. La terminal y la actividad técnica siguen ahí, detrás de un pliegue que se abre a voluntad (y solo
 * entonces se montan). Nunca pinta el razonamiento del agente: solo su encargo, su paso en una frase, su pregunta y su
 * respuesta final. Las acciones de seguridad (detener, cerrar) quedan a la vista, con confirmación.
 * 21 dic 2026 (Daniel: «el ochenta veinte de la información»): arriba el resumen de dueño (objetivo en una línea, alerta,
 * paso vigente, inicio, tiempo, tokens y modelo); el rastro público de pasos; el equipo navegable (padre, hijos, jueces)
 * y, plegado, el encargo original con los datos técnicos. Lógica pura en ficha-modelo.ts.
 */
import { LogoArnes } from '@/shared/components/LogoArnes'
import { useEffect, useId, useState } from 'react'
import { ArrowLeft, ArrowUpLeft, ChevronRight, CircleAlert, FileText, Images, MessageCircleQuestionMark, Scale, Square, SquareTerminal, Users } from 'lucide-react'
import { lecturaEnCache, useFuente } from '../datos'
import { nombreDeJuez } from './titulo-humano'
import { TiempoEncargo } from './TiempoEncargo'
import { arnesDeFila, VEREDICTO, modeloCorto, actividadTaller, duracion, esfuerzoEnPalabras, laten, latidoEnPalabras, relojEncargo, terminoSuEncargo, type FilaTablero } from '../tablero-modelo'
import { seguimientoTaller } from '../misiones'
import { lineaLimpia, preguntaAlgo, preguntaSuelta, ultimaRespuesta } from '../trabajos-modelo'
import { accionLegible, esAgente, nombreTerminal, urlPanel, type Terminal, type Trabajos } from './datos'
import { ActividadViva } from './ActividadViva'
import { TerminalViva } from './TerminalViva'
import { ResponderAgente } from './ResponderAgente'
import { FichaConsumo } from './GastoAgente'
import { consumoDe } from './consumo'
import { nombreEsfuerzo } from '@/shared/lib/uso-modelo'
import { equipoFicha, objetivoBreve, sinSensibles, tokensEquipo, type Pariente } from './ficha-modelo'
import { RastroFicha } from './RastroFicha'
import { TarjetaMision } from './Misiones'
import { VisorResultados } from './VisorResultados'
import { ListaHijos, accionAgente, pasarALevy } from './TableroAgentes'
import { firmaRevision, usePendientes } from './pendientes'
import { IconoTipo, estadoTerminal, tipoTerminal } from './Tipo'
import { useAhora } from '../useAhora'
import s from './panel.module.css'
import f from './ficha-agente.module.css'
import { localeIntl, tr, trn } from '@/shared/i18n'

/** «claude-opus-5-5» → «Opus 5.5»; los ids de otros proveedores, como los publica su CLI. */
export const modeloLegible = (m: string | null | undefined) => !m ? null
  : /^claude-/.test(m) ? m.replace(/^claude-/, '').replace(/-(\d)-(\d)$/, ' $1.$2').replace(/^./, c => c.toUpperCase()) : m

/** Todas las filas del tablero (cualquier columna y lo terminado), para encontrar la de un agente y a su juez. */
export function filasDe(data: Trabajos | undefined, ahora: number): FilaTablero[] {
  const { actual, terminados } = actividadTaller(data, ahora)
  return [...Object.values(actual).filter(Array.isArray).flat() as FilaTablero[], ...terminados]
}

/** Lo que el agente preguntó: el diálogo abierto o el último párrafo de su mensaje (donde cierra con «?»). */
const textoPregunta = (t: Terminal): string | null => {
  const dicha = t.subagente?.pregunta?.texto ?? ultimaRespuesta(t)?.texto ?? null
  if (!dicha) return null
  return dicha.trim().split(/\n\s*\n/).at(-1)!.replace(/\s+/g, ' ').trim().slice(-500) || null
}

/** Hora local corta («07:02»), con fecha si no es de hoy. Sin segundos: no se mueve mientras se lee. */
const horaLocal = (t: number, ahora: number) => new Date(t).toLocaleString(localeIntl(), {
  ...(new Date(t).toDateString() !== new Date(ahora).toDateString() && { day: 'numeric', month: 'short' }),
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

const ESTADO_PARIENTE: Record<FilaTablero['columna'], string> = { trabajando: 'Trabajando', 'te-espera': 'Pregunta algo', detenido: 'Detenido', listo: 'Terminó', 'falló': 'No terminó', 'murió': 'Se detuvo' }

export function FichaAgente({ id, onVolver, onAbrir, onAbrirInterna, revisionInicial = false, anterior }: {
  id: number; onVolver: () => void; onAbrir: (id: number, revision: boolean) => void
  /** Hijos que son tareas internas de un turno: abren su propio detalle. Sin esta función se muestran sin enlace. */
  onAbrirInterna?: (id: string, revision: boolean) => void
  revisionInicial?: boolean
  /** Hay una ficha anterior en la pila (el padre): «Volver» lleva a ella y no a la lista. */
  anterior?: boolean
}) {
  const lectura = useFuente<Trabajos>(urlPanel(false), 4000)
  const data = lectura.data ?? lecturaEnCache<Trabajos>(urlPanel(false))
  const ahora = useAhora()
  const t = data?.terminales?.find(x => x.id === id)
  const filas = filasDe(data, ahora)
  const fila = filas.find(x => x.id === id && !x.evaluacionDe) ?? filas.find(x => x.id === id)
  const seguimiento = seguimientoTaller(data?.misiones ?? [], filas)
  // Solo una misión REGISTRADA (reparto real con versiones o juez) abre la sección de revisión; el agrupado implícito no.
  const seguida = fila ? seguimiento.porFila.get(fila) : undefined
  const mision = seguida && (data?.misiones ?? []).some(x => x.id === seguida.id) ? seguida : undefined
  // Padre, hijos y jueces del MISMO árbol de la lista: mismo hilo, mismo turno, sin ciclos (equipo-taller.ts).
  const equipo = equipoFicha(filas, seguimiento.porFila, id)
  const { jueces } = equipo
  const evaluado = fila?.nombreEvaluado ?? (fila?.evaluacionDe ? equipo.padre?.nombre : null)
  const [soloLectura, setSoloLectura] = useState(false)
  const [tecnico, setTecnico] = useState(false)
  const [verDetalle, setVerDetalle] = useState(false)
  const [verOperadores, setVerOperadores] = useState(false)
  const [verRevision, setVerRevision] = useState(revisionInicial)
  const [visor, setVisor] = useState(false)
  const [confirma, setConfirma] = useState<'detener' | 'cerrar' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [nota, setNota] = useState<{ texto: string; error?: boolean } | null>(null)
  const idOperadores = useId(), idRevision = useId(), idDetalle = useId()
  const { marcarRevisado } = usePendientes()
  useEffect(() => {
    // Esc vuelve, salvo con el foco en la terminal: ahí Esc es del agente (interrumpir, cerrar menús).
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement | null)?.closest?.('.xterm')) { e.preventDefault(); onVolver() } }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [onVolver])
  // «Te espera» lo decide el tablero (la misma regla que la lista); la terminal sola no siempre lo marca.
  const pregunta = !!t && (preguntaAlgo(t) || fila?.columna === 'te-espera')
  // La de un subagente es de Levy (23 dic 2026); si ninguna conversación suya la tiene, se la pasas tú.
  const conLevy = pregunta && !!t?.subagente, hayPregunta = !!t && preguntaAlgo(t)
  const suelta = !!t && preguntaSuelta(t)
  const estado = !t ? (data ? tr('Este agente ya se cerró.') : tr('Leyendo…'))
    : suelta ? tr('Pregunta sin atender')
    : conLevy ? (hayPregunta ? tr('Le preguntó a Levy') : tr('Con Levy'))
    : pregunta ? tr('Te pregunta algo')
    : fila?.columna === 'detenido' ? tr('Detenido por Levy')
    : fila?.columna === 'falló' ? tr('No pudo terminar')
    : fila?.columna === 'murió' ? tr('Se detuvo sin terminar')
    : t.estado === 'trabajando' ? tr('Trabajando')
    : t.estado === 'esperando' ? tr('Terminó') : tr('Lista')
  const nombre = t ? nombreTerminal(t) : tr('Agente')
  const sub = t?.subagente
  const objetivo = objetivoBreve(sub?.encargo, nombre)
  const corto = fila ? modeloCorto(fila) : null
  const modelo = corto?.texto ?? modeloLegible(sub?.modelo ?? t?.conversacion?.modelo)
  // Arriba solo el esfuerzo MEDIDO; el pedido sin medir vive en el detalle, con su aclaración, una sola vez.
  const esfuerzoMedido = fila?.coherencia?.esfuerzo && fila.coherencia.esfuerzo.estado !== 'sin-medir' ? esfuerzoEnPalabras(fila.coherencia) : null
  const esfuerzoDetalle = esfuerzoEnPalabras(fila?.coherencia ?? null)
    ?? (t?.conversacion?.esfuerzo ? nombreEsfuerzo(t.conversacion.esfuerzo) : null)
  const trabaja = t?.estado === 'trabajando' && (!fila || fila.columna === 'trabajando')
  const reloj = fila?.tipo === 'encargo' ? relojEncargo(fila, ahora) : null
  const inicio = reloj ? reloj.inicio : fila ? fila.desde : null
  const transcurrido = reloj ? reloj.total : fila ? (trabaja ? duracion(Math.max(0, ahora - fila.desde)) : fila.fin > fila.desde ? duracion(fila.fin - fila.desde) : null) : null
  // Fuera de la actividad, fila.paso puede ser la misma pregunta o cierre que ya tiene su sección.
  const herramienta = t ? lineaLimpia(accionLegible(t.ultimaAccion)) : null
  const ultimaAccion = sinSensibles(herramienta ?? (trabaja ? fila?.paso : null) ?? '')
  const atascado = !!fila && fila.columna === 'trabajando' && !!fila.latido && !laten(fila, ahora) ? latidoEnPalabras(fila, ahora) : null
  const alerta = pregunta && !conLevy ? { tipo: 'decision' as const, texto: tr('Requiere tu decisión') }
    : suelta ? { tipo: 'decision' as const, texto: tr('Ninguna conversación de Levy tiene su pregunta') }
    : conLevy && hayPregunta ? { tipo: 'levy' as const, texto: tr('Le preguntó a Levy; él la contesta') }
    : fila && (fila.columna === 'falló' || fila.columna === 'murió') ? { tipo: 'falla' as const, texto: sinSensibles(fila.motivo) || tr('Error sin detalle') }
    : atascado ? { tipo: 'atascado' as const, texto: tr('Puede estar atascado: {senal}', { senal: atascado }) } : null
  // Tokens: los suyos (su conversación o el registro de Levy) y, aparte, los de su equipo con cifra propia.
  const propios = t ? consumoDe(t) : null
  const tokensDe = (p: Pariente): number | null => typeof p.id === 'number'
    ? (() => { const x = data?.terminales?.find(y => y.id === p.id); return x ? consumoDe(x).tokens : null })()
    : data?.internas?.find(y => y.id === p.id)?.tokens ?? null
  const deEquipo = tokensEquipo(equipo.hijos.map(h => ({ id: h.id, tokens: tokensDe(h) })))
  const respuesta = t && !pregunta ? (fila?.respuesta ?? ultimaRespuesta(t)?.texto ?? null) : null
  const termino = !!fila && terminoSuEncargo(fila)
  const correr = async (que: 'detener' | 'cerrar') => {
    setOcupado(true); setNota(null)
    try { setNota({ texto: await accionAgente(que, id) }); setConfirma(null); if (que === 'cerrar') onVolver() }
    catch (e) { setNota({ texto: e instanceof Error ? e.message : tr('No se pudo.'), error: true }) }
    finally { setOcupado(false) }
  }
  const abrirPariente = (p: Pariente) => typeof p.id === 'number' ? onAbrir(p.id, verRevision) : onAbrirInterna?.(p.id, verRevision)
  const abrible = (p: Pariente) => typeof p.id === 'number' ? !!data?.terminales?.some(x => x.id === p.id) : !!onAbrirInterna
  const fmt = (n: number) => n.toLocaleString(localeIntl())

  // Función que pinta, no componente: un componente definido aquí se remontaría en cada tic y perdería el foco.
  const pariente = (p: Pariente, rol: 'padre' | 'hijo' | 'juez', key?: string) => {
    const tiempo = p.columna === 'trabajando' ? duracion(Math.max(0, ahora - p.desde)) : null
    const contenido = <>
      {rol === 'padre' ? <ArrowUpLeft size={13} aria-hidden /> : rol === 'juez' ? <Scale size={13} aria-hidden /> : <i className={p.columna === 'trabajando' ? s.puntoVivo : f.puntoQuieto} data-columna={p.columna} aria-hidden />}
      <span>{rol === 'juez' ? nombreDeJuez(p.nombre, tr('Juez')) : p.nombre}</span>
      <small>{[tr(ESTADO_PARIENTE[p.columna]), tiempo].filter(Boolean).join(' · ')}</small>
    </>
    return abrible(p)
      ? <button key={key} type="button" className={f.juez} data-ficha-pariente={String(p.id)} data-rol={rol} data-ficha-juez={rol === 'juez' ? p.id : undefined} onClick={() => abrirPariente(p)}
        aria-label={tr('Abrir la ficha de {nombre}', { nombre: p.nombre })}>{contenido}</button>
      : <div key={key} className={f.juez} data-ficha-pariente={String(p.id)} data-rol={rol} data-sin-ficha title={tr('Sin ficha propia: el motor solo reporta su estado y su tiempo.')}>{contenido}</div>
  }

  return <div className={`${s.detalle} ${f.ficha}`} data-ficha-agente={id} data-estado={fila?.columna ?? t?.estado}>
    <div className={s.fijadaCabecera}>
      <button className={s.icono} onClick={onVolver} aria-label={anterior ? tr('Volver a la ficha anterior') : tr('Volver a la lista de agentes')} title={tr('Volver (Esc)')} data-ficha-volver><ArrowLeft size={15} /></button>
      {t && <IconoTipo tipo={tipoTerminal(t)} estado={estadoTerminal(t)} grande />}
      <div className={f.titulo}>
        <h3 data-ficha-nombre>{nombre}</h3>
        <span data-ficha-estado>{estado}</span>
      </div>
    </div>
    <div className={f.cuerpo}>
      {/* El 80/20 (21 dic 2026): qué le pedí, cómo va, cuándo empezó, cuánto lleva y cuánto consumió. Sin leer el prompt. */}
      {t && <section className={f.resumen} data-ficha-resumen>
        {objetivo.sintetizado && objetivo.texto !== nombre && <p className={f.objetivo} data-ficha-objetivo-breve>{objetivo.texto}</p>}
        {alerta && <p className={f.alerta} data-alerta={alerta.tipo} data-ficha-alerta role={alerta.tipo === 'decision' ? 'status' : undefined}>
          {alerta.tipo === 'decision' || alerta.tipo === 'levy' ? <MessageCircleQuestionMark size={14} aria-hidden /> : <CircleAlert size={14} aria-hidden />}{alerta.texto}
        </p>}
        {ultimaAccion && <p className={f.accion} data-ficha-ahora={trabaja || undefined} data-ficha-ultimo={!trabaja || undefined}><span>{trabaja ? tr('Ahora') : tr('Último paso')}</span>{ultimaAccion}</p>}
        <dl className={f.cifras}>
          <div><dt>{tr('Empezó')}</dt><dd data-ficha-inicio>{inicio != null ? horaLocal(inicio, ahora) : tr('Sin dato')}</dd></div>
          <div><dt>{trabaja ? tr('Lleva') : tr('Duró')}</dt><dd data-ficha-tiempo title={reloj && transcurrido ? (reloj.activo ? tr('Tiempo transcurrido, incluidas las pausas.') : tr('Hasta la última señal, incluidas las pausas.')) : undefined}>{transcurrido ?? tr('Sin dato')}</dd></div>
          <div><dt>{tr('Tokens')}</dt><dd data-ficha-tokens title={propios?.tokens != null ? tr('Propios, toda la sesión, según el último reporte de su CLI') : tr('Su CLI todavía no reporta consumo creíble')}>
            {propios?.tokens != null ? fmt(propios.tokens) : tr('Sin dato')}
            {deEquipo.total > 0 && <small data-ficha-tokens-equipo>{deEquipo.tokens != null
              ? tr('+{n} de su equipo ({m} de {total} con cifra)', { n: fmt(deEquipo.tokens), m: deEquipo.medidos, total: deEquipo.total })
              : tr('equipo sin cifra')}</small>}
          </dd></div>
          {modelo && <div><dt>{tr('Modelo')}</dt><dd data-ficha-modelo><LogoArnes arnes={fila && arnesDeFila(fila)} className="mr-1" />{[modelo, esfuerzoMedido].filter(Boolean).join(' · ')}</dd></div>}
          {evaluado && <div><dt>{tr('Evalúa')}</dt><dd>{evaluado}</dd></div>}
        </dl>
      </section>}
      {sub?.entrega && sub.entrega !== 'entregado' && <p className={s.aviso}>{sub.entrega === 'pendiente' ? tr('El encargo se está entregando: el CLI aún arrancaba.') : tr('El encargo no se confirmó ({nota}). Pídele a Levy que lo retome.', { nota: sub.entregaNota ?? tr('sin detalle') })}</p>}

      {t && pregunta && (hayPregunta || !conLevy) && <section data-ficha-pregunta>
        <h4>{conLevy ? tr('Su pregunta') : tr('Te pregunta')}</h4>
        {conLevy ? <>
          {textoPregunta(t) && <p className={f.texto}>{textoPregunta(t)}</p>}
          <p className={f.nota}>{suelta ? tr('Pásasela a Levy en este chat: la contesta y se queda con el encargo.') : tr('Levy la contesta en su conversación. Si la decisión es tuya, te la pregunta ahí.')}</p>
          {suelta && <button type="button" className={f.boton} onClick={() => pasarALevy(t.id, nombre)} data-ficha-pasar><MessageCircleQuestionMark size={13} aria-hidden />{tr('Pasársela a Levy')}</button>}
        </> : <ResponderAgente id={t.id} pregunta={textoPregunta(t)} puedeEscribir={!soloLectura && t.origen !== 'sin-pantalla'} dialogo={sub?.pregunta?.tipo === 'dialogo'} onVisto={() => marcarRevisado(firmaRevision(t))} />}
      </section>}
      {fila?.columna === 'detenido' && <section data-ficha-detenido>
        <h4>{tr('Qué pasó')}</h4>
        <p>{fila.motivo}</p>
      </section>}

      {respuesta && termino && fila?.columna !== 'detenido' && <section data-ficha-resultado>
        <h4>{tr('Resultado')}</h4>
        <p className={f.texto}>{respuesta}</p>
        <button type="button" className={f.boton} onClick={() => setVisor(true)} data-ficha-ver-resultados><Images size={13} aria-hidden />{tr('Ver resultados')}</button>
      </section>}

      {fila?.juicio && <section data-ficha-juicio data-veredicto={fila.juicio.veredicto}>
        <h4>{[tr('Veredicto'), modeloLegible(fila.juicio.modelo)].filter(Boolean).join(' · ')}</h4>
        <p className={f.juicio} data-veredicto={fila.juicio.veredicto}><Scale size={13} aria-hidden />{tr(VEREDICTO[fila.juicio.veredicto])} · {fila.juicio.razon}</p>
      </section>}

      {t?.origen === 'sin-pantalla'
        ? <RastroFicha agente={t.id} />
        : t && <p className={f.nota} data-ficha-sin-rastro>{tr('Su historial de pasos no se registra: es una terminal con pantalla. Ábrela abajo para verla.')}</p>}

      {(equipo.padre || equipo.hijos.length > 0 || jueces.length > 0 || fila?.hijos) && <section data-ficha-equipo>
        <h4>{tr('Equipo')}</h4>
        {equipo.padre && pariente(equipo.padre, 'padre')}
        {equipo.hijos.map(h => pariente(h, 'hijo', String(h.id)))}
        {equipo.nietos > 0 && <p className={f.nota}>{trn(equipo.nietos, 'Uno de ellos dirige a {n} agente más: ábrelo para verlo.', 'Sus agentes dirigen a {n} agentes más: ábrelos para verlos.')}</p>}
        {jueces.map(j => pariente(j, 'juez', `j${String(j.id)}`))}
        {jueces.length > 0 && <p className={f.nota}>{tr('El juez revisa la entrega; no cuenta como agente que produce.')}</p>}
        {fila?.hijos && <>
          <button type="button" className={f.pliegue} aria-expanded={verOperadores} aria-controls={idOperadores} onClick={() => setVerOperadores(x => !x)} data-ficha-hijos={fila.hijos.trabajando}>
            <ChevronRight size={13} aria-hidden /><Users size={13} aria-hidden />{trn(fila.hijos.trabajando, '{n} operador interno de su CLI', '{n} operadores internos de su CLI')}
          </button>
          {verOperadores && <>
            <ListaHijos id={idOperadores} h={fila.hijos} nombre={nombre} ahora={ahora} />
            <p className={f.nota}>{tr('Sin ficha propia: su CLI solo reporta nombre, actividad y tiempo de estos operadores, no sus tokens.')}</p>
          </>}
        </>}
      </section>}

      {mision && <section data-ficha-revision>
        <button type="button" className={f.pliegue} aria-expanded={verRevision} aria-controls={idRevision} onClick={() => setVerRevision(x => !x)} data-ficha-versiones>
          <ChevronRight size={13} aria-hidden /><Scale size={13} aria-hidden />{tr('Evaluación, responsables y versiones')}
        </button>
        {verRevision && <div id={idRevision}><TarjetaMision m={mision} encargo={id} abrir={x => typeof x.id === 'number' && onAbrir(x.id, verRevision)} /></div>}
      </section>}

      {t && fila && (fila.puedeDetener || termino) && <section className={f.seguridad} data-ficha-seguridad>
        {confirma ? <div role="group" aria-label={confirma === 'detener' ? tr('Confirmar detener') : tr('Confirmar cerrar')} className={f.confirma}>
          <span>{confirma === 'detener' ? tr('¿Lo detengo? Su sesión sigue y un mensaje lo reanuda.') : tr('¿Lo cierro? Sale de la lista y libera su lugar. Su conversación y sus archivos quedan en disco; no se borra nada.')}</span>
          <button type="button" className={f.boton} onClick={() => setConfirma(null)} disabled={ocupado}>{tr('No')}</button>
          <button type="button" className={f.boton} data-peligro onClick={() => void correr(confirma)} disabled={ocupado} data-ficha-confirmar>{confirma === 'detener' ? tr('Sí, detener') : tr('Sí, cerrarlo')}</button>
        </div> : <>
          {fila.puedeDetener && <button type="button" className={f.boton} data-peligro onClick={() => setConfirma('detener')} data-ficha-detener><Square size={12} aria-hidden />{tr('Detener este paso')}</button>}
          {termino && <button type="button" className={f.boton} onClick={() => setConfirma('cerrar')} data-ficha-cerrar>{tr('Cerrarlo')}</button>}
        </>}
      </section>}
      {nota && <p className={f.nota} data-error={nota.error || undefined} role="status">{nota.texto}</p>}

      {/* Lo secundario, a voluntad: el encargo tal como se escribió y los datos técnicos. */}
      {t && <section data-ficha-detalle>
        <button type="button" className={f.pliegue} aria-expanded={verDetalle} aria-controls={idDetalle} onClick={() => setVerDetalle(x => !x)} data-ficha-abrir-detalle>
          <ChevronRight size={13} aria-hidden /><FileText size={13} aria-hidden />{tr('Encargo completo y datos técnicos')}
        </button>
        {verDetalle && <div id={idDetalle} className={f.detalle}>
          {sub?.encargo && <div data-ficha-objetivo><h4>{tr('Encargo original')}</h4><p className={f.texto}>{sub.encargo}</p></div>}
          <dl className={f.datos}>
            {fila?.tipo === 'encargo' && <TiempoEncargo f={fila} ahora={ahora} conTotal={false} />}
            {esfuerzoDetalle && esfuerzoDetalle !== esfuerzoMedido && <div><dt>{tr('Esfuerzo')}</dt><dd>{esfuerzoDetalle}</dd></div>}
            {corto && !corto.medido && <div><dt>{tr('Modelo')}</dt><dd>{tr('{modelo}, pedido: su CLI aún no lo confirma', { modelo: corto.texto })}</dd></div>}
            <div><dt>{tr('Origen')}</dt><dd>{sub ? tr('Encargo de Levy') : esAgente(t) ? tr('Sesión abierta por ti') : tr('Terminal tuya')}</dd></div>
          </dl>
          {esAgente(t) && <FichaConsumo t={t} soloContexto />}
        </div>}
      </section>}

      {/* La terminal es voluntaria: no se monta (ni pide nada al motor) hasta que se abre. */}
      {(t || !data) && <section data-ficha-tecnico>
        <button type="button" className={f.pliegue} aria-expanded={tecnico} onClick={() => setTecnico(x => !x)} data-ficha-abrir-terminal>
          <ChevronRight size={13} aria-hidden /><SquareTerminal size={13} aria-hidden />{t?.origen === 'sin-pantalla' ? tr('Ver su actividad técnica') : tr('Ver su terminal')}
        </button>
        {tecnico && (t?.origen === 'sin-pantalla' ? <div data-ficha-actividad>
          <ActividadViva agente={t.id} cwd={t.cwd} />
          {t.conversacion?.error && <p className={s.aviso}>{t.conversacion.error}</p>}
        </div> : <div data-ficha-terminal>
          <TerminalViva id={id} onEstado={e => setSoloLectura(!!e.soloLectura)} />
          <p className={s.vivaPie}><span>{soloLectura ? tr('Solo lectura: esta terminal no acepta escritura desde aquí.') : tr('En vivo desde el motor de Arbrain. Escribe directo en la terminal.')}</span></p>
        </div>)}
      </section>}
    </div>
    {visor && fila && <VisorResultados pedido={{ agente: id, cwd: fila.cwd, nombre: fila.nombre, respuesta: fila.respuesta, fila }} onCerrar={() => setVisor(false)} recibido />}
  </div>
}
