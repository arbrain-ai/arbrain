'use client'
/**
 * El anillo 1 (los siete orbes) y el anillo 2 (lo de cada pieza, desplegado y legible desde afuera) del panel del cerebro.
 * Todo el texto del dueño sale de `panel-cerebro.json` (vía /api/negocio/panel-cerebro); las cifras, de sus fuentes vivas.
 * Los bloques de la izquierda se alinean hacia el centro (a la derecha) y los de la derecha también (a la izquierda): la
 * simetría es de espejo, no de rejilla.
 */
import { CalendarDays, Compass, HeartPulse, LineChart, Megaphone, Wallet, type LucideIcon } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { CalendarMode } from '@/features/planning/types'
import { ORGANO as ORGANO_PULSO, type Organo, type Pulso } from '@/features/negocio/pulso'
import {
  arcoOnda, avanceMeta, BLOQUE, FOCO, PIEZA, PIEZAS, R_ORBE, SOL, tituloLimpio, type Hondo, type IdPieza, type Panel,
} from './modelo'
import { Botones, ConDestinos, irA, Sello, usePanel, useNivel, useVivo } from './contexto'
import c from './panel.module.css'

const ICONO: Partial<Record<IdPieza, LucideIcon>> = { principios: Compass, calendario: CalendarDays, marketing: Megaphone, numeros: LineChart, cuerpo: HeartPulse, dinero: Wallet }
/** De cerca, el orbe abre el panel real de su pieza. */
const HONDO_DE: Record<IdPieza, Hondo> = { para_que: 'terminos', principios: 'principios', calendario: 'calendario', marketing: 'nova', numeros: 'pulso', cuerpo: 'salud', dinero: 'finanzas' }
const NOMBRE_POR_OMISION: Record<IdPieza, string> = { para_que: 'Mi para qué', principios: 'Mis principios', calendario: 'Mi tiempo', marketing: 'Arquitectura de Marketing', numeros: 'Números', cuerpo: 'Cuerpo', dinero: 'Dinero' }

function nombreDe(p: Panel | null | undefined, id: IdPieza): { nombre: string; bajada: string | null } {
  if (!p) return { nombre: NOMBRE_POR_OMISION[id], bajada: null }
  switch (id) {
    case 'para_que': return { nombre: p.paraQue.nombre, bajada: p.paraQue.ondas.rotulo }
    case 'principios': return { nombre: p.principios.nombre, bajada: p.principios.bajada }
    case 'calendario': return { nombre: p.calendario.nombre, bajada: p.calendario.bajada }
    case 'marketing': return { nombre: p.marketing.nombre, bajada: p.marketing.bajada }
    case 'numeros': return { nombre: p.numeros.nombre, bajada: p.numeros.bajada }
    case 'cuerpo': return { nombre: p.cuerpo.nombre, bajada: p.cuerpo.bajada }
    case 'dinero': return { nombre: p.dinero.nombre, bajada: p.dinero.bajada }
  }
}

// ── El anillo 1 ──

export function Orbe({ data }: { data: { id: IdPieza } }) {
  const { datos, abrirPieza, hondo, enVivo } = usePanel()
  const nivel = useNivel()
  const def = PIEZA[data.id]
  const Icono = ICONO[data.id]
  const { nombre } = nombreDe(datos.r?.panel, data.id)
  const oculto = enVivo && !!def.privado
  return <div className={c.orbe} data-tono={def.tono} data-oculto={oculto || undefined} data-testid={`orbe-${data.id}`}>
    <button type="button" className={`${c.orbeBoton} nopan`} aria-label={`${nombre}${oculto ? ', oculto en Modo en vivo' : ''}. ${nivel === 'lejos' ? 'Acercar' : 'Abrir'}`}
      onClick={() => (nivel === 'lejos' ? abrirPieza(data.id) : !oculto && hondo({ tipo: HONDO_DE[data.id] }))}>
      <span className={c.aura} aria-hidden />
      <span className={c.anillo} aria-hidden />
      <span className={c.disco} aria-hidden>{Icono ? <Icono size={44} strokeWidth={1.7} /> : <span className={c.infinito}>∞</span>}</span>
    </button>
    <div className={c.rotulo} data-arriba={data.id === 'marketing' || data.id === 'numeros' || undefined} data-lado={def.lado}>
      <p className={c.nombre}>{nombre}</p>
      {oculto && <p className={c.bajada}>oculto en Modo en vivo</p>}
    </div>
  </div>
}

/** Los nervios: del foco a cada pieza, punteados y quietos (dicen «esto se conecta», no se mueven). */
export const NERVIOS_NODO = { x: 0, y: 40, w: 1300, h: 1300 }
export function Nervios() {
  const { enVivo } = usePanel()
  const x0 = NERVIOS_NODO.x - NERVIOS_NODO.w / 2, y0 = NERVIOS_NODO.y - NERVIOS_NODO.h / 2
  const trazos = PIEZAS.filter(p => !(enVivo && p.privado)).map(p => {
    const dx = p.x - FOCO.x, dy = p.y - FOCO.y, l = Math.hypot(dx, dy)
    const a = { x: FOCO.x + dx / l * (FOCO.r + 26), y: FOCO.y + dy / l * (FOCO.r + 26) }, b = { x: p.x - dx / l * (R_ORBE + 26), y: p.y - dy / l * (R_ORBE + 26) }
    const m = { x: (a.x + b.x) / 2 - dy / l * 30, y: (a.y + b.y) / 2 + dx / l * 30 }
    return { id: p.id, d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${m.x.toFixed(1)} ${m.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}` }
  })
  return <svg className={c.nervios} width={NERVIOS_NODO.w} height={NERVIOS_NODO.h} viewBox={`${x0} ${y0} ${NERVIOS_NODO.w} ${NERVIOS_NODO.h}`} aria-hidden>
    {trazos.map(t => <path key={t.id} d={t.d} />)}
  </svg>
}

// ── Mi para qué: el sol y sus ondas ──

export const SOL_NODO = { x: 0, y: -640, w: 1000, h: 420 }
const PERIODO = 7.5, R_MIN = 60, R_MAX = 320

export function Sol() {
  const { datos } = usePanel()
  const ondas = datos.r?.panel?.paraQue.ondas
  const capas = ondas?.capas ?? []
  const vivo = useVivo({ x: 0, y: -640, w: 760, h: 360 })
  const o = PIEZA.para_que
  const x0 = SOL_NODO.x - SOL_NODO.w / 2, y0 = SOL_NODO.y - SOL_NODO.h / 2
  const arcos = capas.map((_, i) => arcoOnda(i))
  const tierraY = o.y
  return <svg className={c.sol} width={SOL_NODO.w} height={SOL_NODO.h} viewBox={`${x0} ${y0} ${SOL_NODO.w} ${SOL_NODO.h}`} data-testid="sol">
    <defs>
      <linearGradient id="pc-tierra" x1="-470" x2="470" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ff9101" stopOpacity="0" /><stop offset="0.2" stopColor="#ff9101" stopOpacity="0.85" />
        <stop offset="0.8" stopColor="#ff9101" stopOpacity="0.85" /><stop offset="1" stopColor="#ff9101" stopOpacity="0" />
      </linearGradient>
      <clipPath id="pc-cielo"><rect x={x0} y={y0} width={SOL_NODO.w} height={tierraY - y0} /></clipPath>
    </defs>
    {/* La tierra: la libertad, base y no motor. El sol nace de ella. */}
    <line x1={-470} x2={470} y1={tierraY} y2={tierraY} className={c.tierra} stroke="url(#pc-tierra)" />
    {/* Las ondas: el porqué que se propaga a sistemas cada vez más grandes. De cerca, la luz viaja por ellas. */}
    <g clipPath="url(#pc-cielo)">
      {arcos.map((a, i) => {
        const fase = ((a.r - R_MIN) / (R_MAX - R_MIN)) * PERIODO, ciclo = PERIODO / 3
        const begin = -(ciclo - (((fase - 0.25) % ciclo) + ciclo) % ciclo)
        return <path key={i} d={a.d} className={c.onda} stroke="#ff9101" strokeWidth={3.4 - i * 0.35} strokeOpacity={0.62 - i * 0.07}>
          {vivo && <animate attributeName="stroke-opacity" dur={`${ciclo}s`} begin={`${begin.toFixed(2)}s`} repeatCount="indefinite" values={`${0.5 - i * 0.06};1;${0.5 - i * 0.06};${0.5 - i * 0.06}`} keyTimes="0;0.1;0.32;1" />}
        </path>
      })}
      {vivo && [0, 1, 2].map(k => <circle key={k} cx={o.x} cy={o.y} r={R_MIN} fill="none" stroke="#ffb64d">
        <animate attributeName="r" dur={`${PERIODO}s`} begin={`${-(k * PERIODO / 3).toFixed(2)}s`} repeatCount="indefinite" values={`${R_MIN};${R_MAX}`} />
        <animate attributeName="stroke-opacity" dur={`${PERIODO}s`} begin={`${-(k * PERIODO / 3).toFixed(2)}s`} repeatCount="indefinite" values="0.9;0" />
        <animate attributeName="stroke-width" dur={`${PERIODO}s`} begin={`${-(k * PERIODO / 3).toFixed(2)}s`} repeatCount="indefinite" values="4;1" />
      </circle>)}
    </g>
    {/* El nombre de cada capa en la cima de su onda: de lejos se lee la escalera de sistemas. */}
    {arcos.map((a, i) => <g key={i}>
      <text x={0} y={a.cima.y + 7} textAnchor="middle" className={c.ondaRotulo}>{capas[i].nombre}</text>
      <text x={0} y={a.cima.y + 7} className={`${c.ondaGlosa} medio`} dx={capas[i].nombre.length * 7.6 + 16}>{capas[i].glosa}</text>
    </g>)}
    <text x={-460} y={tierraY + 30} className={c.tierraRotulo}>la tierra</text>
    {ondas?.tierra && <text x={-460} y={tierraY + 56} className={`${c.tierraCita} medio`}>{renglones(`«${ondas.tierra}»`, 30).map((r, i) => <tspan key={i} x={-460} dy={i ? 23 : 0}>{r}</tspan>)}</text>}
    <text x={460} y={tierraY + 30} textAnchor="end" className={c.tierraRotulo}>{ondas?.rotulo ?? 'Las ondas de mi porqué'}</text>
    {ondas?.cita && <text x={460} y={tierraY + 56} textAnchor="end" className={`${c.tierraCita} medio`}>{renglones(`«${ondas.cita}»`, 26).map((r, i) => <tspan key={i} x={460} dy={i ? 23 : 0}>{r}</tspan>)}</text>}
  </svg>
}

/** Parte un texto en renglones de hasta `n` letras (para SVG, que no ajusta solo). */
function renglones(t: string, n: number): string[] {
  const out: string[] = []
  let r = ''
  for (const p of t.split(' ')) { if (r && (r + ' ' + p).length > n) { out.push(r); r = p } else r = r ? `${r} ${p}` : p }
  if (r) out.push(r)
  return out
}

export function Juego() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const pq = datos.r?.panel?.paraQue
  const docs = (pq?.destinos ?? []).filter(d => d.tipo === 'doc')
  return <div className={c.bloque} data-alinear="der" style={{ width: BLOQUE.juego.w, height: BLOQUE.juego.h, justifyContent: 'flex-start', paddingTop: 26 }} data-testid="bloque-juego">
    <p className={c.ceja}>{pq?.juego?.rotulo ?? 'Mi juego infinito'} <span className="medio">{pq?.juego && <Sello estado={pq.juego.estado} texto={pq.juego.fecha} />}</span></p>
    <ConDestinos ds={docs} lado="izq" titulo="Tu porqué · ir a">
      <button type="button" className={`${c.parte} nopan`} data-testid="parte-juego" title="Abre tu porqué, completo"
        onClick={() => (nivel === 'lejos' ? abrirPieza('para_que') : docs[0] && irA(docs[0], hondo))}>
        {pq?.juego ? <p className={c.cita}>«{pq.juego.texto}»</p> : <p className={c.lineaTenue}>Leyendo…</p>}
      </button>
    </ConDestinos>
  </div>
}

const mayus = (s: string) => (s ? s[0].toLocaleUpperCase('es') + s.slice(1) : s)

export function Meta() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const pq = datos.r?.panel?.paraQue
  const m = pq?.meta
  const f = datos.foco.estado === 'listo' ? datos.foco.dato : null
  const avance = avanceMeta(datos.mrr, m?.objetivoUsd ?? null)
  const { month, week, day } = datos.plan
  return <div className={c.bloque} data-alinear="izq" style={{ width: BLOQUE.meta.w, height: BLOQUE.meta.h, justifyContent: 'flex-start', gap: 9 }} data-testid="bloque-meta">
    <p className={c.ceja}>{m?.rotulo ?? 'Mi meta finita'}{m?.cuando ? <small style={{ fontStyle: 'normal' }}>{m.cuando}</small> : null} <span className="medio">{m && <Sello estado={m.estado} texto={m.fecha} />}</span></p>
    {m && <p className={c.cifraGrande}>{m.cifra}</p>}
    {avance !== null && <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }} data-sensible>
      <div className={c.barraMeta}><i style={{ width: `${Math.max(1.5, avance * 100)}%` }} /></div>
      <span className={c.lineaTenue} style={{ whiteSpace: 'nowrap', fontSize: 18 }}>{(avance * 100).toFixed(1)} %</span>
    </div>}
    <ConDestinos ds={(pq?.destinos ?? []).filter(d => d.tipo !== 'doc')} lado="der">
    <button type="button" className={`${c.parte} nopan`} title={month ? `${mayus(f?.mes.nombre ?? 'el mes')}: ${month.title}` : 'Tus objetivos'}
      onClick={() => { const d = pq?.destinos.find(x => x.tipo === 'vista'); if (nivel === 'lejos') abrirPieza('para_que'); else if (d) irA(d, hondo) }}>
    <p className={c.ceja} style={{ fontSize: 17, marginTop: 4 }} data-tono="morado">Tus objetivos</p>
    <ol className={c.cascada} aria-label="De la meta a hoy">
      <li><b>{mayus(f?.mes.nombre ?? 'el mes')}</b><span>{f?.mes.meta ?? 12} videos largos</span></li>
      <li><b>Esta semana</b><span>{week?.title ?? `${f?.semana.meta ?? 3} videos, sin vender`}</span></li>
      <li><b>Hoy</b><span>{day ? tituloLimpio(day.title) : 'sin objetivo escrito para hoy'}</span></li>
    </ol>
    </button>
    </ConDestinos>
  </div>
}

// ── Mis principios ──

export function Principios() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const pr = datos.r?.panel?.principios
  return <div className={c.bloque} data-alinear="der" style={{ width: BLOQUE.principios.w, height: BLOQUE.principios.h, justifyContent: 'center' }} data-testid="bloque-principios">
    <ConDestinos ds={pr?.destinos ?? []} lado="izq">
    <button type="button" className={`${c.parte} nopan`} onClick={() => (nivel === 'lejos' ? abrirPieza('principios') : hondo({ tipo: 'principios' }))} title="Abre todos tus principios">
      <ol className={c.principios}>
        {(pr?.aLaVista ?? []).map(q => <li key={q.titulo} className={c.principio}>
          <p className={c.principioTitulo}><span>{q.titulo}</span></p>
          {q.ecuacion && <span className={c.ecuacion}>
            <span className={c.fraccion}><span>{q.ecuacion.arriba.join(' × ')}</span><span>{q.ecuacion.abajo.join(' × ')}</span></span>
            <span className="medio"><span className={c.barraValor} style={{ display: 'inline-block' }} /></span>
          </span>}
          <p className={`${c.principioDe} medio`} data-tuyo={/tuyo/i.test(q.de) || undefined}>{q.de}</p>
        </li>)}
      </ol>
      {pr?.algoritmo && <p className={c.algoritmo}><b>{pr.algoritmo.rotulo}</b>{pr.algoritmo.pasos.map((s, i) => <span key={s}>{i > 0 && <i>›</i>} {s}</span>)}</p>}
    </button>
    </ConDestinos>
  </div>
}

// ── Mi tiempo: la semana real, las escalas y la temporada ──

const ESCALAS: { modo: CalendarMode; letra: string; nombre: string }[] = [
  { modo: 'day', letra: 'D', nombre: 'Día' }, { modo: 'week', letra: 'S', nombre: 'Semana' }, { modo: 'month', letra: 'M', nombre: 'Mes' }, { modo: 'habits', letra: 'H', nombre: 'Hábitos' },
]
const INICIAL = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
const CDMX = 'America/Mexico_City'
const civil = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: CDMX })
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: CDMX, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const sumar = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

export function Tiempo() {
  const { datos, hondo } = usePanel()
  const ca = datos.r?.panel?.calendario
  const temporada = datos.r?.panel?.paraQue.temporada ?? []
  const marca = (ca?.marcaGrabar ?? 'grabar').toLowerCase()
  const eventos = useMemo(() => (datos.semana?.events ?? []).filter(e => !e.allDay), [datos.semana])
  const hoyEv = eventos.filter(e => civil(e.start) === datos.hoy).sort((a, b) => a.start.localeCompare(b.start))
  const lunes = sumar(datos.hoy, -((new Date(`${datos.hoy}T12:00:00Z`).getUTCDay() + 6) % 7))
  const dias = Array.from({ length: 7 }, (_, i) => sumar(lunes, i))
  const tieneGrabar = (d: string) => eventos.some(e => civil(e.start) === d && tituloLimpio(e.title).toLowerCase().includes(marca))
  const fecha = new Date(`${datos.hoy}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '')
  return <div className={c.bloque} data-alinear="izq" style={{ width: BLOQUE.calendario.w, height: BLOQUE.calendario.h, justifyContent: 'center', gap: 12 }} data-testid="bloque-calendario">
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, width: '100%', justifyContent: 'space-between' }}>
      <p className={c.ceja} data-tono="morado">{fecha}</p>
      <span className={`${c.escalas} nopan`} role="group" aria-label="Abrir el calendario en">
        {ESCALAS.map(e => <button key={e.modo} type="button" className={c.escala} data-h={e.modo === 'habits' || undefined} title={`Abrir el calendario: ${e.nombre}`} aria-label={`Calendario: ${e.nombre}`}
          onClick={ev => { ev.stopPropagation(); hondo({ tipo: 'calendario', modo: e.modo }) }} data-testid={`escala-${e.letra}`}>{e.letra}</button>)}
      </span>
    </div>
    <ConDestinos ds={ca?.destinos ?? []} lado="der">
    <ul className={c.hoy} aria-label="Hoy">
      {hoyEv.length ? hoyEv.filter(e => Date.parse(e.end) > datos.ahora).slice(0, 4).map(e => {
        const paso = Date.parse(e.end) <= datos.ahora, ahora = Date.parse(e.start) <= datos.ahora && !paso
        return <li key={e.id} data-paso={paso || undefined} data-ahora={ahora || undefined} data-grabar={tituloLimpio(e.title).toLowerCase().includes(marca) || undefined}>
          <time>{hora(e.start)}</time><span>{tituloLimpio(e.title)}</span>
        </li>
      }) : <li><span style={{ color: 'var(--tenue)' }}>{datos.semana ? 'Nada más en tu calendario hoy' : datos.errorSemana ?? 'Leyendo tu calendario…'}</span></li>}
    </ul>
    </ConDestinos>
    <div className={c.semanaTira} aria-label="La semana">
      {dias.map(d => <div key={d} className={c.dia} data-hoy={d === datos.hoy || undefined} data-grabar={tieneGrabar(d) || undefined}>
        <b>{INICIAL[new Date(`${d}T12:00:00Z`).getUTCDay()]}</b><span>{Number(d.slice(8))}</span><small>{tieneGrabar(d) ? 'grabar' : ''}</small>
      </div>)}
    </div>
    {temporada.length > 0 && <ul className={c.temporada} aria-label="Diciembre y enero">
      {temporada.slice(0, 3).map(t => <li key={`${t.cuando}-${t.carril}`} data-estado={t.estado}><b>{t.cuando}</b><span><em>{t.carril}:</em> {t.texto}</span></li>)}
    </ul>}
  </div>
}

// ── Arquitectura de Marketing: nicho, oferta y atención (el vehículo vive al centro) ──

export function Marketing() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const tocar = (h: Hondo) => (nivel === 'lejos' ? abrirPieza('marketing') : hondo({ tipo: h }))
  const mk = datos.r?.panel?.marketing
  const vivo = useVivo(BLOQUE.marketing)
  if (!mk) return <div className={c.bloque} style={{ width: BLOQUE.marketing.w, height: BLOQUE.marketing.h }} />
  const { nicho, oferta, atencion } = mk
  return <div className={c.bloque} data-alinear="der" style={{ width: BLOQUE.marketing.w, height: BLOQUE.marketing.h, justifyContent: 'space-between', gap: 18 }} data-testid="bloque-marketing">
    <ConDestinos ds={nicho.destinos} lado="izq" titulo="Nicho · ir a">
    <button type="button" className={`${c.parte} nopan`} onClick={() => tocar('nicho')} title="Abre los cinco perfiles" data-testid="parte-nicho">
      <span className={c.cabezaNova}><span className={c.letra}>N</span><span><h5>{nicho.titulo}</h5></span></span>
      <ul className={c.perfiles}>{(nicho.perfilesCortos.length ? nicho.perfilesCortos : nicho.perfiles).map(p => <li key={p}><i aria-hidden />{p}</li>)}</ul>
    </button>
    </ConDestinos>
    <ConDestinos ds={oferta.destinos} lado="izq" titulo="Oferta · ir a">
    <button type="button" className={`${c.parte} nopan`} onClick={() => tocar('oferta')} title="Abre los once campos de tu oferta" data-testid="parte-oferta">
      <span className={c.cabezaNova}><span className={c.letra} data-oro>O</span><span><h5>{oferta.producto}</h5><p>{oferta.productoNota ?? 'oferta'}</p></span></span>
      <Escalera escalones={oferta.escalera} />
    </button>
    </ConDestinos>
    <ConDestinos ds={[...atencion.destinos, ...mk.destinos.filter(d => !atencion.destinos.some(x => x.texto === d.texto))]} lado="izq" titulo="Atención · ir a">
    <button type="button" className={`${c.parte} nopan`} onClick={() => tocar('nova')} title="Abre NOVA con Contenido y Mercado" data-testid="parte-atencion">
      <span className={c.cabezaNova}><span className={c.letra}>A</span><span><h5>{atencion.show?.texto?.split(':')[0] ?? 'Atención'}</h5><p>{atencion.show?.texto?.split(':')[1]?.trim() ?? 'el reloj de arena'}</p></span></span>
      <span className={c.atencion}>
        <Reloj vivo={vivo} />
        <ul className={c.capas} style={{ height: 136 }}>{atencion.reloj.map(r => <li key={r.nombre} data-cuello={r.cuello || undefined}>
          <b title={r.formato ? `${r.sigla ? `${r.sigla} · ` : ''}${r.formato}` : undefined}>{r.nombre}{r.cuello ? ' · el cuello' : ''}</b>
        </li>)}</ul>
      </span>
    </button>
    </ConDestinos>
  </div>
}

/**
 * La escalera de valor, en peldaños: cada uno una línea (nombre y precio) sobre su huella, que sube hacia afuera; el
 * escalón ancho (el que se empuja) es el más largo y va en oro. Lo dicho va punteado; la idea, apenas un contorno.
 */
function Escalera({ escalones }: { escalones: Panel['marketing']['oferta']['escalera'] }) {
  const W = 510, paso = 40, n = escalones.length
  const H = n * paso + 8
  return <svg className={c.escalera} width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-label="La escalera de valor">
    {escalones.map((e, i) => {
      const y = H - 6 - (n - 1 - i) * paso, sangria = i * 44
      const oro = e.ancho, tenue = e.estado === 'idea'
      const color = oro ? '#ff9101' : tenue ? '#8d8496' : '#8c27f1'
      const largo = oro ? 250 : 150
      // Del centro hacia afuera: el regalo junto al centro (derecha) y la continuidad afuera (izquierda), cada vez más alto.
      const x1 = W - sangria, x0 = x1 - largo
      return <g key={e.nombre}>
        <rect x={x0} y={y - 6} width={largo} height={8} rx={4} fill={color} fillOpacity={oro ? 0.95 : tenue ? 0.35 : 0.6} />
        {i < n - 1 && <path d={`M ${x0} ${y - 2} L ${x0} ${y - paso + 2}`} stroke={color} strokeOpacity={0.4} strokeWidth={2} />}
        <text x={x1} y={y - 13} textAnchor="end" className={c.escalonNombre} opacity={tenue ? 0.6 : 1}>{e.nombre} <tspan className={c.escalonPrecio}>· {e.precio}</tspan></text>
      </g>
    })}
  </svg>
}

/** El reloj de arena: arriba te descubren, en el cuello compran, abajo reciben. De cerca cae la arena; casi toda se va de lado. */
function Reloj({ vivo }: { vivo: boolean }) {
  const W = 96, H = 136, cx = 48, hw = 42, nk = 4
  const forma = (u: number) => nk + (hw - nk) * (1 - Math.pow(1 - u, 2.1))
  const pared = (lado: number) => { const ps: string[] = []; for (let y = 8; y <= H - 8; y += 4) { const yy = y < H / 2 ? forma((H / 2 - y) / (H / 2 - 8)) : forma((y - H / 2) / (H / 2 - 8)); ps.push(`${(cx + lado * yy).toFixed(1)} ${y}`) } return `M ${ps.join(' L ')}` }
  return <svg className={c.reloj} width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
    <path d={pared(-1)} fill="none" stroke="#8c27f1" strokeWidth={3} strokeOpacity={0.85} />
    <path d={pared(1)} fill="none" stroke="#8c27f1" strokeWidth={3} strokeOpacity={0.85} />
    <rect x={cx - hw - 10} y={0} width={2 * hw + 20} height={7} rx={3.5} fill="#8d8496" fillOpacity={0.5} />
    <rect x={cx - hw - 10} y={H - 7} width={2 * hw + 20} height={7} rx={3.5} fill="#8d8496" fillOpacity={0.5} />
    <circle cx={cx} cy={H / 2} r={11} fill="none" stroke="#ff9101" strokeWidth={2.4} strokeDasharray="3 4" />
    <path d={`M ${cx - 33} ${H - 15} Q ${cx} ${H - 28} ${cx + 33} ${H - 15} L ${cx + 38} ${H - 9} L ${cx - 38} ${H - 9} Z`} fill="#ff9101" fillOpacity={0.35} />
    <path d={`M ${cx - 38} 12 L ${cx + 38} 12 Q ${cx} 40 ${cx - 38} 12 Z`} fill="#8c27f1" fillOpacity={0.18} />
    {vivo && Array.from({ length: 14 }, (_, i) => {
      const pasa = i % 5 === 0, dx = ((i * 37) % 44) - 22
      const camino = pasa ? `M ${cx + dx * 0.8} 16 L ${cx} ${H / 2} L ${cx + dx * 0.5} ${H - 20}` : `M ${cx + dx * 0.8} 16 L ${cx + dx * 0.2} ${H / 2 - 16} L ${cx - 46 - (i % 3) * 8} ${H / 2 - 8}`
      const dur = pasa ? 4.4 : 3.2
      return <circle key={i} r={pasa ? 3.4 : 2.8} fill={pasa ? '#ff9101' : '#8c27f1'} opacity="0">
        <animateMotion dur={`${dur}s`} begin={`${-(i * 0.41).toFixed(2)}s`} repeatCount="indefinite" path={camino} />
        <animate attributeName="opacity" dur={`${dur}s`} begin={`${-(i * 0.41).toFixed(2)}s`} repeatCount="indefinite" values="0;0.9;0.9;0" keyTimes="0;0.1;0.75;1" />
      </circle>
    })}
  </svg>
}

// ── Números: lo que el embudo no enseña (El pulso: mente del comprador, estrategia, el canal de Levy y sistemas) ──

export function Numeros() {
  const { datos, hondo, abrirPieza } = usePanel()
  const nivel = useNivel()
  const nu = datos.r?.panel?.numeros
  const por = Object.fromEntries(datos.pulsos.map(p => [p.organo, p])) as Partial<Record<Organo, Pulso>>
  const tocar = (accion: () => void) => (nivel === 'lejos' ? abrirPieza('numeros') : accion())
  const fila = (clave: string, nombre: string, cifra: ReactNode, detalle: ReactNode, accion: () => void, extra: { duele?: boolean; sin?: boolean } = {}) =>
    <li key={clave}><button type="button" className={`${c.organoFila} nopan`} data-duele={extra.duele || undefined} data-sin={extra.sin || undefined} onClick={() => tocar(accion)} data-testid={`numero-${clave}`}>
      <span className={c.organoNombre}><i aria-hidden />{nombre}</span>
      <span className={c.organoCifra}>{cifra}</span>
      {detalle && <span className={c.organoDetalle}>{detalle}</span>}
    </button></li>
  const cifraDe = (p?: Pulso, sensible = true) => p?.estado === 'numero' && p.cifra
    ? <><b data-sensible={sensible || undefined}>{p.cifra}</b><span>{p.unidad}</span></>
    : <em>{p?.estado === 'oculto' ? 'oculto' : p?.estado === 'leyendo' || !p ? 'leyendo' : 'sin dato'}</em>
  const cm = por.comprador, si = por.sistemas
  const m = datos.mercado
  const levyVistas = datos.levy?.cifras.find(x => x.id === 'vistas'), levySubs = datos.levy?.cifras.find(x => x.id === 'subs')
  const abrirEstr = () => { const d = nu?.destinos.find(x => x.tipo === 'vista' && x.vista === 'estrategia'); if (d) irA(d, hondo) }
  const abrirLevy = () => { const d = nu?.destinos.find(x => x.tipo === 'negocio' && x.seccion === 'canal-levy'); if (d) irA(d, hondo) }
  const abrirTaller = () => { const d = nu?.destinos.find(x => x.tipo === 'casa'); if (d) irA(d, hondo) }
  return <div className={c.bloque} data-alinear="izq" style={{ width: BLOQUE.numeros.w, height: BLOQUE.numeros.h, justifyContent: 'center', gap: 16 }} data-testid="bloque-numeros">
    <ConDestinos ds={nu?.destinos ?? []} lado="der">
    <ul className={c.organos}>
      {fila('comprador', ORGANO_PULSO.comprador.nombre, cifraDe(cm, false), cm?.detalle?.[0], () => hondo({ tipo: 'pulso' }), { sin: cm?.estado !== 'numero' })}
      {fila('mercado', 'Tu mercado', m ? <span className={c.mercado}>
        {m.segmentos !== null && <span><b>{m.segmentos}</b> segmentos</span>}{m.competidores !== null && <span><b>{m.competidores}</b> competidores</span>}
        {m.tendencias !== null && <span><b>{m.tendencias}</b> tendencias</span>}</span> : <em>leyendo</em>,
        m?.sinFirmar ? <span style={{ color: 'var(--oro-tinta)' }}>{m.sinFirmar} decisiones sin firmar</span> : null, abrirEstr, { sin: !m })}
      {fila('levy', 'Canal de Levy', levyVistas?.valor ? <><b data-sensible>{levyVistas.valor}</b><span>vistas en 7 días</span></> : <em>{datos.levy ? 'esperando dato' : 'leyendo'}</em>,
        levySubs?.valor ? <span data-sensible>{levySubs.valor} suscriptores nuevos</span> : null, abrirLevy, { sin: !levyVistas?.valor })}
      {fila('sistemas', ORGANO_PULSO.sistemas.nombre, cifraDe(si, false), si?.detalle?.[0], abrirTaller, { sin: si?.estado !== 'numero' })}
    </ul>
    </ConDestinos>
  </div>
}

// ── Cuerpo y dinero ──

export function Cuerpo() {
  const { datos } = usePanel()
  const cu = datos.r?.panel?.cuerpo
  const l = datos.cuerpo
  const gym = datos.gym
  return <div className={c.bloque} data-alinear="der" style={{ width: BLOQUE.cuerpo.w, height: BLOQUE.cuerpo.h, justifyContent: 'center', gap: 8 }} data-testid="bloque-cuerpo">
    {l && l.estado !== 'sin-lectura' ? <p className={c.palabra}>{mayus(l.palabra)}</p> : <p className={c.ausencia}>{datos.cargando.salud ? 'leyendo el reloj…' : 'sin lectura del reloj anoche'}</p>}
    {l && l.senales.filter(s => !s.sinMedir).length > 0 && <p className={c.senales}>{l.senales.filter(s => !s.sinMedir).slice(0, 2).map(s => s.texto).join(' · ')}</p>}
    {gym && <p className={c.senales}><b style={{ color: 'var(--oro-tinta)' }}>{hora(gym.start)}</b> {tituloLimpio(gym.title)}</p>}
    <div className="medio"><Botones ds={cu?.destinos ?? []} alinear="der" /></div>
  </div>
}

export function Dinero() {
  const { datos, enVivo } = usePanel()
  const di = datos.r?.panel?.dinero
  const d = datos.dinero
  return <div className={c.bloque} data-alinear="izq" style={{ width: BLOQUE.dinero.w, height: BLOQUE.dinero.h, justifyContent: 'center', gap: 8 }} data-testid="bloque-dinero">
    {enVivo || datos.mrrOculto ? <p className={c.ausencia}>oculto en Modo en vivo</p> : <>
      {d?.tienes ? <p className={c.palabra} data-sensible>{d.tienes} MXN</p> : <p className={c.ausencia}>{datos.cargando.finanzas ? 'leyendo finanzas…' : 'sin foto de saldos'}</p>}
      {d && <p className={c.senales} data-sensible>Entró {d.entro} · salió {d.salio} en 30 días</p>}
    </>}
    <div className="medio"><Botones ds={di?.destinos ?? []} /></div>
  </div>
}

