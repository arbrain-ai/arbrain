'use client'
/**
 * El marcador del modelo del mundo (etapa 2, 2 dic 2026; CONTRATO etapa 2 §4). Un solo componente: la pestaña `marcador`
 * del panel, la sección /mundo/marcador y `mostrar {vista:"marcador"}` en el hilo.
 *
 * En 3 segundos, quién va ganando (o cuándo llega la primera calificación) y las tres apuestas en una carrera. Debajo, el
 * calendario de lo que falta, las 14 preguntas con las tres probabilidades sobre una misma regla y, al resolver, la verdad y
 * el Brier de cada condición; y la prueba del sello, verificada con git en esta lectura. Oro para lo que importa (quién va
 * ganando, la próxima fecha, el sello que cuadra); penumbra violeta para lo demás; rojo solo si algo real está roto.
 * Lógica pura en ./modelo.ts; los datos, de /api/mundo-marcador (./servidor.ts).
 */
import { useState } from 'react'
import { RefreshCw, ShieldCheck, ShieldAlert, ExternalLink } from 'lucide-react'
import { mov, escalon, Cifra } from '@/shared/movimiento'
import { useFuente, releer } from '@/features/cabina/datos'
import { useAhora } from '@/features/cabina/useAhora'
import { SeccionCabecera } from '@/shared/components/SeccionCabecera'
import {
  CONDICIONES, CORTE_CON_SENTIDO, CORTO_CONDICION, QUIEN_ES, UMBRAL_RUIDO,
  cuantoFalta, fechaCorta, fmtBrier, porcentaje, quienes,
  type Condicion, type Corte, type FilaMarcador, type Marcador,
} from './modelo'
import type { LecturaMarcador, Sello } from './servidor'
import s from './marcador.module.css'

export const URL_MARCADOR = '/api/mundo-marcador'

const lista = (ids: string[]) => ids.length <= 1 ? (ids[0] ?? '') : `${ids.slice(0, -1).join(', ')} y ${ids.at(-1)}`
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false })
const fechaHora = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '')}, ${hora(iso)}`
}
const haceCuanto = (iso: string, ahora: number) => {
  const s = Math.max(0, Math.round((ahora - Date.parse(iso)) / 1000))
  if (s < 60) return 'hace un momento'
  const m = Math.round(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`
}

/** Resumen de una línea (tarjeta colapsada del hilo). */
export function resumenMarcador(x: LecturaMarcador | undefined): string | null {
  const m = x?.marcador
  if (!m) return null
  if (!m.resueltas) return `${m.total} preguntas, ninguna resuelta${m.proxima ? `; la primera, el ${fechaCorta(m.proxima.fecha)}` : ''}`
  return `${m.resueltas} de ${m.total} resueltas · ${m.lider.length === 1 ? `va ganando ${quienes(m.lider)}` : `empate: ${quienes(m.lider)}`}`
}

function Cargando() { return <div className={s.cargando} aria-label="Leyendo el marcador"><span /><span /><span /><span /></div> }

function Tarjeta({ ceja, extra, i, children, className, testid }: { ceja: React.ReactNode; extra?: React.ReactNode; i: number; children: React.ReactNode; className?: string; testid?: string }) {
  return <section className={`${s.tarjeta} ${mov.entra}${className ? ` ${className}` : ''}`} style={escalon(i)} data-testid={testid}>
    <header className={s.ceja}><span>{ceja}</span>{extra}</header>
    {children}
  </section>
}

// ── La figura de cada condición: forma, no solo color (se distingue en gris y con daltonismo) ──
function Marca({ c, className, oro }: { c: Condicion; className?: string; oro?: boolean }) {
  return <i className={`${s.marca}${className ? ` ${className}` : ''}`} data-c={c} data-oro={oro || undefined} aria-hidden />
}

// ── Héroe: quién va ganando y la carrera ──
function Heroe({ m }: { m: Marcador }) {
  const hay = m.resueltas > 0
  const titular = !hay ? 'Nadie va ganando todavía' : m.lider.length === 1 ? `Va ganando ${quienes(m.lider)}` : `Empate: ${quienes(m.lider)}`
  const otros = m.orden.filter(c => !m.lider.includes(c) && m.brier[c] != null)
  return <header className={s.heroe} data-estado={hay ? 'calificando' : 'espera'} data-testid="marcador-heroe">
    <p className={`${s.cejaHeroe} ${mov.entra}`} style={escalon(0)}>Marcador · <b>fase 1</b> · {m.resueltas} de {m.total} {m.resueltas === 1 ? 'calificada' : 'calificadas'}</p>
    <h3 className={`${s.titular} ${mov.entra}`} style={escalon(1)}>{titular}</h3>
    <p className={`${s.bajada} ${mov.entra}`} style={escalon(2)}>
      {!hay
        ? <>Tres apuestas sobre lo que pasará en el mundo, selladas el 2 dic. La realidad califica la primera tanda el <b>{m.proxima ? fechaCorta(m.proxima.fecha) : '—'}</b>{m.proxima ? <> ({lista(m.proxima.ids)})</> : null}.</>
        : <>Con {m.resueltas} de {m.total} resueltas, su error promedio es <b>{fmtBrier(m.brier[m.lider[0]])}</b>{otros.length ? <> contra {otros.map((c, k) => <span key={c}>{k ? ' y ' : ''}{fmtBrier(m.brier[c])} de {quienes([c])}</span>)}</> : null}. {m.ruido
          ? <>Todavía puede ser suerte: {m.resueltas < CORTE_CON_SENTIDO ? `el primer corte con sentido llega con ${CORTE_CON_SENTIDO} resueltas` : `una diferencia menor a ${UMBRAL_RUIDO} no distingue nada`}.</>
          : <>La diferencia ya es mayor que el ruido.</>}</>}
    </p>
    {m.proxima && <div className={`${s.proxima} ${mov.entra}`} style={escalon(3)} data-testid="marcador-proxima">
      <span className={s.proximaFecha}>{fechaCorta(m.proxima.fecha)}</span>
      <span className={s.proximaTexto}>
        <b>{m.proxima.dias > 0 ? cuantoFalta(m.proxima.dias) : 'esperando al mercado'}</b>
        <small>{m.proxima.dias > 0 ? 'para la siguiente calificación' : `llegó la fecha; falta su resolución oficial`} · {lista(m.proxima.ids)}</small>
      </span>
    </div>}
    <Carrera m={m} />
  </header>
}

/** Las tres condiciones como carriles: con resultados, el error (Brier, más corto es mejor); sin ellos, qué tanto apuesta cada una a que el mundo cambie. */
function Carrera({ m }: { m: Marcador }) {
  const hay = m.resueltas > 0
  const ESCALA = 0.5
  return <div className={s.carrera} role="list" aria-label={hay ? 'Error promedio (Brier) de cada condición' : 'Qué apuesta cada condición'}>
    {(hay ? m.orden : CONDICIONES).map((c, k) => {
      const b = m.brier[c], lider = hay && m.lider.includes(c), prom = m.promedio[c]
      return <div key={c} role="listitem" className={`${s.carril} ${mov.entra}`} style={escalon(4 + k)} data-lider={lider || undefined} data-sin={!hay || b == null || undefined}>
        <span className={s.carrilNombre}><Marca c={c} oro={lider} /><b>{CORTO_CONDICION[c]}</b>{lider && <em>va ganando</em>}<small>{QUIEN_ES[c]}</small></span>
        {hay && b != null ? <>
          <span className={s.pista} aria-hidden>
            <span className={s.moneda} style={{ left: `${(0.25 / ESCALA) * 100}%` }} title="0.25: decir siempre 50 %" />
            <span className={`${s.barra} ${mov.llena}`} style={{ ...escalon(5 + k), width: `${Math.max(1.5, Math.min(1, b / ESCALA) * 100)}%` }} />
          </span>
          <span className={s.valor}><Cifra valor={b} clave={`marcador-brier-${c}-${m.resueltas}`} formato={v => v.toFixed(3)} /><small>error</small></span>
        </> : <>
          <span className={s.pista} aria-hidden>
            {prom != null && <span className={`${s.barra} ${s.barraApuesta} ${mov.llena}`} style={{ ...escalon(5 + k), width: `${prom * 100}%` }} />}
          </span>
          <span className={s.valor}>{prom == null ? '—' : porcentaje(prom)}<small>apuesta a que sí</small></span>
        </>}
      </div>
    })}
    <p className={s.leyendaCarrera}>{hay
      ? <>Error = Brier, el promedio de (probabilidad − resultado)². <b>0 es perfecto</b>; la rayita es 0.25, lo que saca quien siempre dice 50 %. Menos es mejor.{CONDICIONES.some(c => m.log[c] != null) && <> Log-score: {CONDICIONES.map(c => `${CORTO_CONDICION[c]} ${m.log[c]?.toFixed(3) ?? '—'}`).join(' · ')}.</>}</>
      : <>Promedio de lo que cada una le da al «sí» en las {m.total} preguntas: cuánto espera que el mundo cambie. Cuando resuelvan, aquí se ve su error.</>}</p>
  </div>
}

// ── Lo que falta: los cortes del calendario ──
function Calendario({ m, sellado, i }: { m: Marcador; sellado: string | null; i: number }) {
  const inicio = sellado ?? m.hoy, fin = m.cortes.at(-1)?.fecha ?? m.hoy
  const total = Math.max(1, (Date.parse(fin) - Date.parse(inicio)) / 864e5)
  const pos = (f: string) => `${Math.max(0, Math.min(100, ((Date.parse(f) - Date.parse(inicio)) / 864e5 / total) * 100))}%`
  return <Tarjeta i={i} ceja={<>Lo que falta · <b>{m.pendientes} de {m.total}</b></>} testid="marcador-calendario">
    <div className={s.linea} aria-hidden>
      <span className={s.lineaBase} />
      <span className={`${s.lineaHecha} ${mov.llena}`} style={{ width: pos(m.hoy) }} />
      <span className={s.hoy} style={{ left: pos(m.hoy) }}><i /><small>hoy</small></span>
      {m.cortes.map(c => <span key={c.fecha} className={s.nodo} style={{ left: pos(c.fecha) }} data-proximo={c.proximo || undefined} data-hecho={c.resueltas === c.ids.length || undefined} />)}
    </div>
    <ol className={s.cortes}>
      {m.cortes.map((c, k) => <CorteFila key={c.fecha} c={c} k={k} hoy={m.hoy} total={m.total} i={i + 1 + k} />)}
    </ol>
  </Tarjeta>
}

function CorteFila({ c, k, hoy, total, i }: { c: Corte; k: number; hoy: string; total: number; i: number }) {
  const hecho = c.resueltas === c.ids.length
  const dias = Math.round((Date.parse(c.fecha) - Date.parse(hoy)) / 864e5)
  return <li className={`${s.corte} ${mov.entra}`} style={escalon(i)} data-proximo={c.proximo || undefined} data-hecho={hecho || undefined}>
    <b className={s.corteFecha}>{fechaCorta(c.fecha, true)}</b>
    <span className={s.corteQue}>
      <span>{c.ids.length} {c.ids.length === 1 ? 'pregunta' : 'preguntas'} · {c.acumuladas} de {total}{k === 1 ? ' · primer corte con sentido' : k === 2 ? ' · marcador final' : ''}</span>
      <small>{c.ids.join(' · ')}</small>
    </span>
    <span className={s.corteEstado}>{hecho ? 'calificadas' : c.resueltas ? `${c.resueltas} de ${c.ids.length}` : dias > 0 ? cuantoFalta(dias) : 'esperando'}</span>
  </li>
}

// ── Las 14 preguntas ──
function Regla({ f }: { f: FilaMarcador }) {
  const verdad = f.resultado === 1 ? 100 : f.resultado === 0 ? 0 : null
  return <span className={s.regla} aria-hidden>
    <span className={s.reglaBase} />
    <span className={s.reglaMitad} />
    {verdad != null && <span className={s.verdad} style={{ left: `${verdad}%` }} />}
    {/* Un renglón por condición: las tres se leen aunque digan casi lo mismo, y la distancia entre ellas es el desacuerdo. */}
    {CONDICIONES.map((c, k) => <span key={c} className={s.pos} data-fila={k} style={{ left: `${f.p[c] * 100}%` }}><Marca c={c} oro={f.mejores.includes(c)} /></span>)}
  </span>
}

function Estado({ f }: { f: FilaMarcador }) {
  if (f.resultado === 1 || f.resultado === 0) return <span className={s.estado} data-resuelta><b>{f.resultado ? 'SÍ' : 'NO'}</b><small>mejor: {f.mejores.map(c => CORTO_CONDICION[c]).join(' y ')}</small></span>
  if (f.resultado === 'anulada') return <span className={s.estado} data-anulada><b>anulada</b><small>no cuenta</small></span>
  if (f.revision) return <span className={s.estado} data-revision><b>en revisión</b><small>{fechaCorta(f.fecha)}</small></span>
  return <span className={s.estado}><b>{fechaCorta(f.fecha)}</b><small>{f.dias != null ? (f.dias > 0 ? cuantoFalta(f.dias) : 'esperando al mercado') : ''}</small></span>
}

function Pregunta({ f, i }: { f: FilaMarcador; i: number }) {
  const resuelta = f.resultado === 1 || f.resultado === 0
  return <li className={`${s.pregunta} ${mov.entra}`} style={escalon(i)} data-resuelta={resuelta || undefined} data-id={f.id}>
    <details>
      <summary className={s.preguntaFila} aria-label={`${f.id}: ${f.etiqueta}. ${CONDICIONES.map(c => `${CORTO_CONDICION[c]} ${porcentaje(f.p[c])}`).join(', ')}.`}>
        <span className={s.pid}>{f.id}</span>
        <span className={s.ptexto}><b>{f.etiqueta}</b><small>{f.teatro}{f.liquidezBaja ? ' · mercado con poca liquidez' : ''}</small></span>
        <Estado f={f} />
        <Regla f={f} />
      </summary>
      <div className={s.detalle}>
        <p className={s.completa}>{f.pregunta}</p>
        <dl className={s.tres}>
          {CONDICIONES.map(c => <div key={c} data-mejor={f.mejores.includes(c) || undefined}>
            <dt><Marca c={c} oro={f.mejores.includes(c)} />{CORTO_CONDICION[c]}</dt>
            <dd>{porcentaje(f.p[c])}{c === 'simulacion' && f.simK != null && f.simN != null && <small>{f.simK} de {f.simN} partidas dijeron sí</small>}
              {f.brier && <small>Brier {fmtBrier(f.brier[c])}</small>}</dd>
          </div>)}
        </dl>
        {f.revision && <p className={s.aviso}>{f.revision}</p>}
        <p className={s.contrato}>
          Contrato: «{f.original}» · resuelve el {fechaCorta(f.fecha, true)}{f.resultado != null && f.fechaResultado ? ` · resolvió el ${fechaCorta(f.fechaResultado, true)}` : ''}
          {f.url && <> · <a href={f.url} target="_blank" rel="noreferrer">Polymarket <ExternalLink size={11} aria-hidden /></a></>}
          {f.resultado != null && f.fuente && f.fuente !== f.url && <> · <a href={f.fuente} target="_blank" rel="noreferrer">fuente de la resolución <ExternalLink size={11} aria-hidden /></a></>}
        </p>
      </div>
    </details>
  </li>
}

function Preguntas({ m, i }: { m: Marcador; i: number }) {
  return <Tarjeta i={i} ceja={<>Las <b>{m.total} preguntas</b></>} testid="marcador-preguntas"
    extra={<span className={s.leyenda}>{CONDICIONES.map(c => <span key={c}><Marca c={c} />{CORTO_CONDICION[c]}</span>)}</span>}>
    <p className={s.ayuda}>Cada figura es la probabilidad que esa condición le dio al «sí», de 0 a 100 %. Cuando resuelve, la línea de oro marca la verdad y la figura más cercana se enciende.</p>
    <ol className={s.preguntas}>{m.filas.map((f, k) => <Pregunta key={f.id} f={f} i={i + 1 + k} />)}</ol>
  </Tarjeta>
}

// ── La prueba del sello ──
type Chequeo = { ok: boolean | null; titulo: string; detalle: React.ReactNode }
function chequeos(x: Sello): Chequeo[] {
  const r = x.remoto
  return [
    { ok: x.existe && x.enHistoria !== false, titulo: `El commit ${x.commit} existe`, detalle: x.existe ? <>«{x.mensaje}» · {x.fecha ? fechaHora(x.fecha) : '—'}{x.enHistoria === false ? ' · ya NO está en la historia de la rama' : ' · sigue en la historia de la rama'}</> : 'No está en el repo del laboratorio.' },
    { ok: x.shaSellado != null, titulo: `SHA-256 de ${x.archivo} en ese commit`, detalle: <code>{x.shaSellado ?? 'no se pudo calcular'}</code> },
    { ok: x.coincide, titulo: 'El archivo de hoy', detalle: <><code>{x.shaActual ?? 'no se pudo leer'}</code> {x.coincide === true ? 'idéntico, byte por byte' : x.coincide === false ? 'DISTINTO al sellado' : ''}</> },
    { ok: x.coincideAnunciado, titulo: 'Es el que se anunció el día del sello', detalle: <code>{x.shaAnunciado}</code> },
    { ok: x.cambiosDespues.length === 0 && x.sinCommitear === false, titulo: 'Nadie lo tocó después', detalle: x.cambiosDespues.length ? `Commits posteriores que lo tocaron: ${x.cambiosDespues.join(', ')}.` : x.sinCommitear ? 'Tiene cambios sin commit.' : x.sinCommitear == null ? 'No pude revisar el estado del archivo.' : 'Ningún commit posterior tocó el archivo y no hay cambios sin guardar.' },
    { ok: r.tieneCommit, titulo: r.repo ? `GitHub privado · ${r.repo}` : 'Repositorio remoto', detalle: <>{r.detalle}{r.ultimoContacto ? ` Último contacto: ${fechaHora(r.ultimoContacto)}.` : ''}</> },
  ]
}

function ElSello({ x, i, ahora, lab }: { x: Sello; i: number; ahora: number; lab: string }) {
  const filas = chequeos(x)
  const roto = filas.some(f => f.ok === false)
  return <Tarjeta i={i} className={s.sello} ceja={<>La prueba del <b>sello</b></>} testid="marcador-sello"
    extra={<small className={s.ayudaCeja}>verificado {haceCuanto(x.verificado, ahora)}</small>}>
    <p className={s.veredicto} data-estado={x.intacto ? 'intacto' : roto ? 'roto' : 'incompleto'}>
      {x.intacto ? <ShieldCheck size={18} aria-hidden /> : <ShieldAlert size={18} aria-hidden />}
      <span>{x.intacto
        ? <>Nadie ha editado las predicciones desde el <b>{x.fecha ? fechaHora(x.fecha) : x.commit}</b>.</>
        : roto ? <>El sello no cuadra: revisa lo marcado abajo.</> : <>No pude verificarlo todo: lo que falta se dice abajo.</>}</span>
    </p>
    <ul className={s.chequeos}>
      {filas.map((f, k) => <li key={k} className={`${mov.entra}`} style={escalon(i + 1 + k)} data-ok={f.ok === true ? 'si' : f.ok === false ? 'no' : 'nose'}>
        <i aria-hidden />
        <span><b>{f.titulo}</b><small>{f.detalle}</small></span>
      </li>)}
    </ul>
    {x.errores.length > 0 && <p className={s.aviso}>{x.errores.join(' ')}</p>}
    <details className={s.compruebalo}>
      <summary>Compruébalo tú</summary>
      <pre>{`cd ${lab}\ngit log --oneline -- ${x.archivo}\ngit show ${x.commit}:${x.archivo} | shasum -a 256\nshasum -a 256 ${x.archivo}`}</pre>
      <p>Los dos SHA-256 deben ser <code>{x.shaAnunciado.slice(0, 12)}…</code>. La hora de un commit la pone la máquina que lo hizo; la de un tercero la da el repositorio privado en GitHub, que se puede abrir cuando salga el marcador.</p>
    </details>
  </Tarjeta>
}

function Pie({ x, ahora, cargando }: { x: LecturaMarcador; ahora: number; cargando: boolean }) {
  const [ocupado, setOcupado] = useState(false)
  async function actualizar() { setOcupado(true); try { await releer(URL_MARCADOR) } finally { setOcupado(false) } }
  const r = x.revision
  const pendRev = r ? Object.values(r.preguntas).filter(p => p.estado === 'revisar').length : 0
  return <footer className={s.pie}>
    <span>Leído a las {hora(x.leido)} · {x.lab.dir} · {r ? <>la rutina revisó {haceCuanto(r.revisado, ahora)}{pendRev ? `, ${pendRev} para revisar a mano` : ''}</> : 'la rutina de resoluciones aún no corre en esta máquina'}</span>
    <button className={s.enlace} onClick={() => void actualizar()} disabled={ocupado || cargando}><RefreshCw size={12} className={ocupado ? 'animate-spin' : undefined} aria-hidden /> Actualizar</button>
  </footer>
}

export function VistaMarcador({ grande }: { grande?: boolean }) {
  const lect = useFuente<LecturaMarcador>(URL_MARCADOR)
  const ahora = useAhora()
  const x = lect.data
  if (!x) return <div className={s.marcador}>{lect.error ? <p className={s.aviso}>{lect.error}</p> : <Cargando />}</div>
  const m = x.marcador
  return <div className={s.marcador} data-grande={grande || undefined} data-testid="marcador">
    {x.errores.length > 0 && <p className={s.aviso}>{x.errores.join(' ')}</p>}
    {m ? <div className={s.rejilla}>
      <div className={s.columna}>
        <div className={s.o1}><Heroe m={m} /></div>
        <div className={s.o2}><Calendario m={m} sellado={x.sello?.fecha?.slice(0, 10) ?? null} i={8} /></div>
        {x.sello && <div className={s.o4}><ElSello x={x.sello} i={12} ahora={ahora} lab={x.lab.dir} /></div>}
      </div>
      <div className={s.columna}>
        <div className={s.o3}><Preguntas m={m} i={6} /></div>
      </div>
    </div> : x.sello ? <ElSello x={x.sello} i={0} ahora={ahora} lab={x.lab.dir} /> : null}
    <Pie x={x} ahora={ahora} cargando={lect.cargando} />
  </div>
}

/** La sección /mundo/marcador: la misma vista, a lo ancho. */
export function MarcadorSeccion() {
  return <main className={s.pagina}>
    <div className={s.paginaScroll}>
      <SeccionCabecera ceja={<>Mundo · <b>marcador</b></>} titulo="¿Quién predice mejor el mundo?"
        descripcion="El mercado, la IA directa y una simulación de agentes apostaron a 14 preguntas el 2 dic. La realidad las califica." />
      <VistaMarcador grande />
    </div>
  </main>
}

export function CargaMarcador() {
  return <main className={s.pagina}><div className={s.paginaScroll}><Cargando /></div></main>
}

