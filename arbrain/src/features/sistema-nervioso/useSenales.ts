'use client'
/**
 * Lo vivo de cada órgano, leído de las fuentes que la app YA consulta (no se duplica ningún dato): el marcador del canal,
 * «Mis términos» y NOVA, el calendario de hoy, el pulso de marketing, el MRR de Polar, la Salud del reloj y las Finanzas.
 * Cada señal dice cuándo se alimentó su órgano por última vez: de ahí sale su brillo.
 */
import { useEffect, useMemo, useState } from 'react'
import { useFuente } from '@/features/cabina/datos'
import { hoyCivil } from '@/features/cabina/model'
import { urlCalendario } from '@/features/cabina/vistas/Calendario'
import { URL_SALUD } from '@/features/cabina/vistas/Salud'
import type { PlanningSnapshot } from '@/features/planning/types'
import type { DatosSalud } from '@/features/salud/modelo'
import { lectura } from '@/features/salud/modelo'
import type { FinancesPayload } from '@/features/finances/types/finances'
import { urlFinanzas, dinero as aMoneda } from '@/features/finances/lib/finanzas'
import { URL_MARCADOR, type RespuestaMarcador } from '@/features/negocio/marcador-levy'
import { URL_MARKETING, type RespuestaMarketing } from '@/features/negocio/marketing'
import { URL_MRR, type RespuestaMrr } from '@/features/negocio/mrr'
import { brillo, contarFoco, cuentaEstados, masReciente, ORGANO, type Brillo, type Foco, type IdOrgano } from './modelo'
import { URL_NORTE, type RespuestaNorte } from './nova'

export interface Linea { texto: string; sensible?: boolean }
export interface Senal {
  brillo: Brillo
  /** Cuándo se alimentó por última vez (epoch ms), o null. */
  cuando: number | null
  /** El estado en una línea (nivel medio). */
  estado: string
  /** Su número protagonista (nivel medio y cerca). */
  cifra?: { valor: string; unidad: string; sensible?: boolean }
  /** Lo que se ve de cerca (tres líneas como mucho). */
  detalle: Linea[]
  fuente: string
}
export interface Nucleo { foco: Foco | null; mrr: { cifra: string; leidoEn: string | null } | null; mrrOculto: boolean }

const CDMX = 'America/Mexico_City'
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: CDMX, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** El reloj de la vista: cada minuto, para que el brillo y la raya de «ahora» no se congelen. */
export function useAhora(cadaMs = 60_000) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), cadaMs); return () => clearInterval(t) }, [cadaMs])
  return ahora
}

const leyendo = (fuente: string): Senal => ({ brillo: 'leyendo', cuando: null, estado: 'Leyendo…', detalle: [], fuente })
const sinFuente = (fuente: string, estado: string): Senal => ({ brillo: 'apagado', cuando: null, estado, detalle: [], fuente })

export function useSenales({ enVivo, directo }: { enVivo: boolean; directo: boolean }) {
  const ahora = useAhora()
  const hoy = hoyCivil(new Date(ahora))
  const marcador = useFuente<RespuestaMarcador>(URL_MARCADOR, 5 * 60_000)
  const norte = useFuente<RespuestaNorte>(URL_NORTE)
  const cal = useFuente<PlanningSnapshot>(urlCalendario('dia', hoy), 2 * 60_000)
  const marketing = useFuente<RespuestaMarketing>(URL_MARKETING)
  const mrr = useFuente<RespuestaMrr>(directo ? null : URL_MRR)
  const salud = useFuente<DatosSalud>(URL_SALUD, 5 * 60_000)
  // Dinero no se pide en vivo ni en directo: su ruta está vetada y el órgano ni se pinta.
  const finanzas = useFuente<FinancesPayload>(enVivo || directo ? null : urlFinanzas('30d'))

  return useMemo(() => {
    const s = {} as Record<IdOrgano, Senal>
    let foco: Foco | null = null

    // ── El foco: el marcador del canal ──
    const m = marcador.data
    if (!m) s.foco = marcador.error ? sinFuente('Marcador del canal', marcador.error) : leyendo('Marcador del canal')
    else if (!m.activo) s.foco = sinFuente('Marcador del canal', 'El marcador del canal está apagado aquí.')
    else {
      foco = contarFoco(m.videos, hoy)
      const n = foco.semana.videos.length, falta = foco.semana.meta - n
      const ultimos = [...foco.mes.videos].reverse().slice(0, 2)
      s.foco = {
        brillo: brillo(m.generado, ahora, ORGANO.foco), cuando: masReciente([m.generado]),
        estado: falta > 0 ? (falta === 1 ? 'Falta 1 video esta semana' : `Faltan ${falta} videos esta semana`) : 'Semana cumplida',
        cifra: { valor: `${n}/${foco.semana.meta}`, unidad: 'esta semana' },
        detalle: [
          { texto: `${foco.mes.videos.length} de ${foco.mes.meta} en ${foco.mes.nombre}` },
          ...(ultimos.length ? ultimos.map(v => ({ texto: v.titulo })) : [{ texto: 'Sin video largo publicado todavía' }]),
        ],
        fuente: 'Marcador del canal',
      }
    }

    // ── Mi norte: «Mis términos» ──
    const nt = norte.data
    if (!nt) s.norte = norte.error ? sinFuente('Mis términos', norte.error) : leyendo('Mis términos')
    else if (!nt.activo || !nt.norte) s.norte = sinFuente('Mis términos', 'No se encontró «Mis términos».')
    else {
      const c = cuentaEstados(nt.norte.terminos), total = nt.norte.terminos.length
      s.norte = {
        brillo: brillo(nt.norteEn, ahora, ORGANO.norte), cuando: masReciente([nt.norteEn]),
        estado: `${total} términos · ${c.dicho} dichos · ${c.lectura} lecturas`,
        cifra: { valor: String(c.firmado), unidad: `firmados de ${total}` },
        detalle: nt.norte.terminos.filter(t => t.estado === 'firmado').slice(0, 3).map(t => ({ texto: t.nombre })),
        fuente: 'Mis términos',
      }
    }

    // ── Mi día: el calendario de hoy ──
    const cd = cal.data
    if (!cd) s.dia = cal.error ? sinFuente('Calendario', cal.error) : leyendo('Calendario')
    else {
      const buenas = cd.health.filter(h => h.state === 'fresh').map(h => h.checkedAt)
      const cuando = buenas.length ? masReciente([cd.loadedAt, ...buenas]) : masReciente(cd.health.map(h => h.checkedAt))
      const eventos = cd.events.filter(e => !e.allDay && e.start.slice(0, 10) <= hoy).sort((a, b) => a.start.localeCompare(b.start))
      const ahoraEv = eventos.find(e => Date.parse(e.start) <= ahora && Date.parse(e.end) > ahora)
      const siguientes = eventos.filter(e => Date.parse(e.start) > ahora)
      s.dia = {
        brillo: buenas.length ? brillo(cuando, ahora, ORGANO.dia) : 'tibio', cuando,
        estado: ahoraEv ? `Ahora: ${ahoraEv.title}` : siguientes[0] ? `Sigue ${hora(siguientes[0].start)} · ${siguientes[0].title}` : 'Nada más en el calendario hoy',
        cifra: { valor: String(eventos.length), unidad: eventos.length === 1 ? 'bloque hoy' : 'bloques hoy' },
        detalle: siguientes.slice(0, 3).map(e => ({ texto: `${hora(e.start)} · ${e.title}` })),
        fuente: 'Calendario',
      }
    }

    // ── Arquitectura de Marketing: el pulso del canal ──
    const mk = marketing.data
    if (!mk) s.marketing = marketing.error ? sinFuente('Pulso de marketing', marketing.error) : leyendo('Pulso de marketing')
    else if (!mk.activo) s.marketing = sinFuente('Pulso de marketing', 'El pulso de marketing está apagado aquí.')
    else {
      const canal = mk.canales.find(c => c.clave === 'principal') ?? mk.canales[0]
      const cifras = (canal?.cifras ?? []).filter(c => c.valor !== null)
      const primera = cifras[0]
      s.marketing = {
        brillo: brillo(mk.generado, ahora, ORGANO.marketing), cuando: masReciente([mk.generado]),
        estado: canal ? `${canal.nombre}${canal.estado === 'numero' ? ', últimos 7 días' : canal.estado === 'esperando' ? ', esperando primer dato' : ''}` : 'Sin canal medido',
        cifra: primera ? { valor: primera.valor!, unidad: primera.etiqueta.toLowerCase(), sensible: true } : undefined,
        detalle: cifras.slice(1, 4).map(c => ({ texto: `${c.etiqueta}: ${c.valor}${c.cambio ? ` (${c.cambio})` : ''}`, sensible: true })),
        fuente: 'Pulso de marketing',
      }
    }

    // ── Números: el MRR de la meta (Polar en vivo) ──
    let nucleoMrr: Nucleo['mrr'] = null, mrrOculto = directo
    const r = mrr.data
    if (directo) s.numeros = { brillo: 'oculto', cuando: null, estado: 'Oculto en directo', detalle: [], fuente: 'Polar' }
    else if (!r) s.numeros = mrr.error ? sinFuente('Polar', mrr.error) : leyendo('Polar')
    else if (!r.activo) s.numeros = sinFuente('Polar', 'El MRR no se lee en esta instalación.')
    else if ('oculto' in r && r.oculto) { mrrOculto = true; s.numeros = { brillo: 'oculto', cuando: null, estado: 'Oculto en directo', detalle: [], fuente: 'Polar' } }
    else if ('error' in r && r.error) s.numeros = sinFuente('Polar', r.error)
    else if ('recurrente' in r) {
      nucleoMrr = { cifra: r.recurrente.cifra, leidoEn: r.leidoEn }
      s.numeros = {
        brillo: brillo(r.leidoEn, ahora, ORGANO.numeros), cuando: masReciente([r.leidoEn]),
        estado: 'MRR recurrente, hacia la meta',
        cifra: { valor: r.recurrente.cifra.replace(/\s*USD$/, ''), unidad: 'MRR hacia la meta', sensible: true },
        detalle: [
          { texto: `${r.recurrente.vivas} suscripciones que se renuevan`, sensible: true },
          ...(r.cuotas.texto ? [{ texto: r.cuotas.texto, sensible: true }] : []),
        ],
        fuente: 'Polar',
      }
    } else s.numeros = sinFuente('Polar', 'Respuesta de Polar sin cifra.')

    // ── Cuerpo: el reloj ──
    const sd = salud.data
    if (!sd) s.cuerpo = salud.error ? sinFuente('Salud', salud.error) : leyendo('Salud')
    else {
      const l = lectura(sd.dias, sd.hoy, sd.prioridad)
      s.cuerpo = {
        brillo: brillo(sd.ultimoEnvio, ahora, ORGANO.cuerpo), cuando: masReciente([sd.ultimoEnvio]),
        estado: l.palabra,
        detalle: l.senales.filter(x => !x.sinMedir).slice(0, 3).map(x => ({ texto: x.texto })),
        fuente: 'Salud',
      }
    }

    // ── Dinero: las finanzas ──
    const fz = finanzas.data
    if (enVivo || directo) s.dinero = { brillo: 'oculto', cuando: null, estado: 'Oculto en vivo', detalle: [], fuente: 'Finanzas' }
    else if (!fz) s.dinero = finanzas.error ? sinFuente('Finanzas', finanzas.error) : leyendo('Finanzas')
    else {
      const cuando = masReciente([...fz.movements.map(x => x.date), fz.tienes?.cierre])
      s.dinero = {
        brillo: brillo(cuando, ahora, ORGANO.dinero), cuando,
        estado: fz.tienes ? (fz.tienes.al_dia ? 'Lo que tienes hoy' : 'Lo que tenías en la última foto de saldos') : 'Sin foto de saldos todavía',
        cifra: fz.tienes ? { valor: aMoneda(fz.tienes.mxn), unidad: 'MXN', sensible: true } : undefined,
        detalle: [
          { texto: `Entró ${aMoneda(fz.summary.income_range_mxn)} en 30 días`, sensible: true },
          { texto: `Salió ${aMoneda(fz.summary.burn_range_mxn)} en 30 días`, sensible: true },
        ],
        fuente: 'Finanzas',
      }
    }

    const nucleo: Nucleo = { foco, mrr: nucleoMrr, mrrOculto }
    return { senales: s, nucleo, ahora, norte: nt && nt.activo ? nt : null, hoy }
  }, [marcador.data, marcador.error, norte.data, norte.error, cal.data, cal.error, marketing.data, marketing.error, mrr.data, mrr.error, salud.data, salud.error, finanzas.data, finanzas.error, ahora, hoy, enVivo, directo])
}
