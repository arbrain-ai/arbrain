'use client'
/**
 * Lo vivo del panel del cerebro (30 nov 2026), leído de las fuentes que la app YA consulta: no se duplica un solo dato.
 * El marcador del canal (el foco), el calendario de la semana (Mi tiempo y el siguiente «Grabar»), los objetivos (la cascada
 * mes → semana → hoy), el embudo (`embudo.json`: estaciones y cuello), los seis órganos de El pulso (marketing, venta, mente
 * del comprador, entrega, sistemas y su receta viva para el titular de lo que duele), el MRR de Polar, la Salud y las
 * Finanzas. En Modo en vivo y en modo directo no se piden ni Finanzas ni el MRR; las cifras sensibles se velan en la vista.
 */
import { useMemo } from 'react'
import { useFuente } from '@/features/cabina/datos'
import { hoyCivil } from '@/features/cabina/model'
import { urlCalendario } from '@/features/cabina/vistas/Calendario'
import { URL_SALUD } from '@/features/cabina/vistas/Salud'
import { urlRutinas } from '@/features/cabina/vistas/Rutinas'
import { urlTrabajos, type Trabajos } from '@/features/cabina/trabajos-modelo'
import type { CronSnapshot, PlanningSnapshot } from '@/features/planning/types'
import type { GoalSnapshot } from '@/features/goals/model'
import { lectura, type DatosSalud } from '@/features/salud/modelo'
import type { FinancesPayload } from '@/features/finances/types/finances'
import { urlFinanzas, dinero as aMoneda } from '@/features/finances/lib/finanzas'
import { URL_MARCADOR, type RespuestaMarcador } from '@/features/negocio/marcador-levy'
import { URL_MARKETING, type RespuestaMarketing } from '@/features/negocio/marketing'
import { URL_MRR, type RespuestaMrr } from '@/features/negocio/mrr'
import { URL_EMBUDO, type RespuestaEmbudo } from '@/features/negocio/embudo'
import { estaciones, type Estacion } from '@/features/negocio/recorrido'
import { pulsoComprador, pulsoEntrega, pulsoFinanzas, pulsoMarketing, pulsoSistemas, pulsoVenta, URL_COMPRADOR, type CohortePulso, type Pulso, type RespuestaComprador } from '@/features/negocio/pulso'
import { sinFirmar, URL_ESTRATEGIA, type RespuestaEstrategia } from '@/features/negocio/estrategia'
import { listaDe } from '@/features/negocio/competidores'
import { usePulsoVivo } from '@/features/negocio/usePulsoVivo'
import { contarFoco, type Foco } from '@/features/sistema-nervioso/modelo'
import { URL_NORTE, type RespuestaNorte } from '@/features/sistema-nervioso/nova'
import { useAhora } from '@/features/sistema-nervioso/useSenales'
import { cascada, CLAVES_ESTACION, siguienteCon, URL_PANEL, type ClaveEstacion, type MetaPlan, type RespuestaPanel } from './modelo'

export interface NumeroVivo { valor: string; unidad: string; corta?: string; detalle?: string; sensible: boolean }
export type Lectura<T> = { estado: 'leyendo' } | { estado: 'error'; error: string } | { estado: 'listo'; dato: T }

const leyendo = <T,>(l: { data?: T; error?: string }): Lectura<T> => (l.data !== undefined ? { estado: 'listo', dato: l.data } : l.error ? { estado: 'error', error: l.error } : { estado: 'leyendo' })

export function usePanelDatos({ enVivo, directo }: { enVivo: boolean; directo: boolean }) {
  const ahora = useAhora()
  const hoy = hoyCivil(new Date(ahora))
  const panel = useFuente<RespuestaPanel>(URL_PANEL)
  const norte = useFuente<RespuestaNorte>(URL_NORTE)
  const marcador = useFuente<RespuestaMarcador>(URL_MARCADOR, 5 * 60_000)
  const semana = useFuente<PlanningSnapshot>(urlCalendario('semana', hoy), 2 * 60_000)
  const objetivos = useFuente<GoalSnapshot>('/api/planning/objectives', 5 * 60_000)
  const embudo = useFuente<RespuestaEmbudo>(URL_EMBUDO)
  const marketing = useFuente<RespuestaMarketing>(URL_MARKETING)
  const cohorte = useFuente<CohortePulso>(directo ? null : '/api/cohorte')
  const comprador = useFuente<RespuestaComprador>(URL_COMPRADOR)
  const crons = useFuente<CronSnapshot>(urlRutinas())
  const trabajos = useFuente<Trabajos>(urlTrabajos(6))
  const mrr = useFuente<RespuestaMrr>(directo || enVivo ? null : URL_MRR)
  const salud = useFuente<DatosSalud>(URL_SALUD, 5 * 60_000)
  const finanzas = useFuente<FinancesPayload>(directo || enVivo ? null : urlFinanzas('30d'))
  const estrategia = useFuente<RespuestaEstrategia>(URL_ESTRATEGIA)

  // Los órganos de El pulso, tal cual (sus funciones puras): el titular y el embudo los leen igual que el panel anterior.
  const pulsos: Pulso[] = useMemo(() => [
    pulsoMarketing(marketing), pulsoVenta(cohorte, directo), pulsoComprador(comprador), pulsoEntrega(cohorte, directo), pulsoFinanzas(finanzas, directo || enVivo), pulsoSistemas(crons, trabajos),
  ], [marketing, cohorte, comprador, crons, trabajos, finanzas, directo, enVivo])
  const vivos = usePulsoVivo(pulsos, { directo, cliente: false })

  return useMemo(() => {
    const r = panel.data && panel.data.activo ? panel.data : null
    const nt = norte.data && norte.data.activo ? norte.data : null
    // El foco: videos largos públicos contra el piso firmado.
    let foco: Lectura<Foco>
    const m = marcador.data
    if (!m) foco = marcador.error ? { estado: 'error', error: marcador.error } : { estado: 'leyendo' }
    else if (!m.activo) foco = { estado: 'error', error: 'El marcador del canal está apagado aquí.' }
    else foco = { estado: 'listo', dato: contarFoco(m.videos, hoy) }

    const eventos = (semana.data?.events ?? []).filter(e => !e.allDay)
    const grabar = siguienteCon(eventos, r?.panel?.calendario.marcaGrabar ?? 'grabar', ahora)
    const gym = siguienteCon(eventos.filter(e => e.start.slice(0, 10) === hoy), r?.panel?.cuerpo.marcaGym ?? 'gym', ahora - 12 * 3_600_000)
    const metas: MetaPlan[] = (objetivos.data?.goals ?? []).map(g => ({ scope: g.scope, start: g.start, end: g.end, title: g.title, status: g.status }))
    const plan = cascada(metas, hoy)

    // El embudo: las seis estaciones de `embudo.json` (con su cuello) y un número vivo por estación.
    const em = embudo.data && embudo.data.activo ? embudo.data.embudo : null
    const es: Estacion[] = estaciones(em)
    const porOrgano = Object.fromEntries(pulsos.map(p => [p.organo, p]))
    const principal = marketing.data && marketing.data.activo ? marketing.data.canales.find(c => c.cifras.some(x => x.id === 'vistas' && x.valor !== null)) : undefined
    const subs = principal?.cifras.find(x => x.id === 'subs')
    const r0 = mrr.data
    const mrrCifra = r0 && r0.activo && 'recurrente' in r0 ? r0.recurrente.cifra : null
    const numero = (clave: ClaveEstacion, i: number): NumeroVivo | null => {
      const cual = r?.panel?.embudo.estaciones[clave].numero
      const de = (p?: Pulso, sensible = true): NumeroVivo | null => (p?.estado === 'numero' && p.cifra ? { valor: p.cifra, unidad: p.unidad ?? '', detalle: p.detalle?.[0], sensible } : null)
      switch (cual) {
        case 'vistas': { const n = de(porOrgano.marketing); return n && { ...n, corta: 'vistas · 7 días' } }
        case 'suscriptores': return subs?.valor ? { valor: subs.valor, unidad: 'suscriptores nuevos en 7 días', corta: 'suscriptores · 7 días', sensible: true } : null
        case 'venta': { const n = de(porOrgano.venta); return n && { ...n, corta: 'pagaron · Polar' } }
        case 'cerebros': { const n = de(porOrgano.entrega, false); return n && { ...n, corta: 'cerebros conectados' } }
        case 'etapas': { const s = es[i]; return s && s.etapas.length ? { valor: `${s.encendidas} de ${s.etapas.length}`, unidad: 'etapas con número', corta: 'etapas con número', sensible: false } : null }
        case 'mrr': return mrrCifra ? { valor: mrrCifra.replace(/\s*USD$/, ''), unidad: 'MRR recurrente', corta: 'MRR recurrente', sensible: true } : null
        default: return null
      }
    }
    const numeros = Object.fromEntries(CLAVES_ESTACION.map((k, i) => [k, numero(k, i)])) as Record<ClaveEstacion, NumeroVivo | null>

    // Cuerpo y dinero: la lectura de Salud y la foto de Finanzas (Dinero ni se pide en vivo).
    const sd = salud.data
    const cuerpo = sd ? lectura(sd.dias, sd.hoy, sd.prioridad) : null
    const fz = finanzas.data
    const dinero = fz ? {
      tienes: fz.tienes ? aMoneda(fz.tienes.mxn) : null, alDia: !!fz.tienes?.al_dia,
      entro: aMoneda(fz.summary.income_range_mxn), salio: aMoneda(fz.summary.burn_range_mxn),
    } : null

    // Estrategia (mercado.json): lo que El pulso ponía en su columna: quién compra, contra quién, hacia dónde y lo que decides.
    const ed = estrategia.data && estrategia.data.activo ? estrategia.data.datos : null
    const mercado = ed ? {
      segmentos: ed.quien_compra ? ed.quien_compra.escalones.reduce((s, x) => s + x.segmentos.length, 0) : null,
      competidores: listaDe(ed)?.lista.length ?? null,
      tendencias: ed.hacia_donde ? ed.hacia_donde.tendencias.length : null,
      sinFirmar: ed.lo_que_decides ? sinFirmar(ed.lo_que_decides) : null,
    } : null
    // El canal de Levy (el otro canal del pulso de marketing): lo que el embudo no enseña.
    const levy = marketing.data && marketing.data.activo ? marketing.data.canales.find(c => c !== principal && c.cifras.some(x => x.valor !== null)) ?? null : null

    return {
      ahora, hoy, r, errorPanel: panel.error ?? null, norte: nt, mercado, levy,
      foco, mrr: mrrCifra, mrrOculto: directo || enVivo,
      semana: semana.data ?? null, errorSemana: semana.error ?? null, grabar, gym, plan,
      embudo: em, launchd: embudo.data && embudo.data.activo ? embudo.data.launchd : undefined, es, numeros,
      pulsos, vivos, cuerpo, ultimoEnvio: sd?.ultimoEnvio ?? null, dinero,
      cargando: { panel: !panel.data && !panel.error, salud: !sd && !salud.error, finanzas: !fz && !finanzas.error && !(directo || enVivo) },
    }
  }, [estrategia.data, panel.data, panel.error, norte.data, marcador.data, marcador.error, semana.data, semana.error, objetivos.data, embudo.data, marketing.data,
    mrr.data, salud.data, salud.error, finanzas.data, finanzas.error, pulsos, vivos, ahora, hoy, directo, enVivo])
}

export type DatosPanel = ReturnType<typeof usePanelDatos>
