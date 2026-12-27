'use client'
/** Lo que gasta un agente, en la fila y en la ficha del Taller (2 oct 2026). Sin fuente real, no se pinta. */
import { consumoDe, contextoEnPalabras, tokensCortos, ventanaCorta } from './consumo'
import { nombreEsfuerzo } from '@/shared/lib/uso-modelo'
import type { Terminal } from '../trabajos-modelo'
import c from './consumo.module.css'
import { localeIntl, tr } from '@/shared/i18n'

function Barra({ pct }: { pct: number }) {
  return <span className={c.barra} data-alto={pct >= 70 || undefined} aria-hidden><i style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} /></span>
}

/** «[Sonnet 5.5] 168 K tokens · ▬ 19 % de 1M» bajo el nombre del agente. */
export function LineaConsumo({ t }: { t: Terminal }) {
  const k = consumoDe(t)
  if (!k.modelo && k.tokens == null && k.ctxPct == null) return null
  // Mismo orden que el chat (formato único, 2 oct 2026): modelo · esfuerzo · tokens · contexto.
  const partes = [nombreEsfuerzo(k.esfuerzo), k.tokens != null ? `${tokensCortos(k.tokens)} tokens` : null].filter((p): p is string => !!p)
  return <span className={c.linea} data-consumo aria-label={[k.modelo, ...partes, contextoEnPalabras(k)].filter(Boolean).join(', ')}>
    {k.modelo && <span className={c.modelo}>{k.modelo}</span>}
    {partes.map(p => <span key={p}>{p}</span>)}
    {k.ctxPct != null && <>{partes.length > 0 && <span className={c.sep}>·</span>}<Barra pct={k.ctxPct} /><span>{contextoEnPalabras(k)}</span></>}
  </span>
}

/** Ficha: Modelo · Tokens · Contexto, cada uno solo si su fuente lo dice. */
export function FichaConsumo({ t, soloContexto = false }: { t: Terminal; soloContexto?: boolean }) {
  const k = consumoDe(t)
  if (!k.modelo && k.tokens == null && k.ctxPct == null) return null
  if (soloContexto && k.ctxPct == null) return null
  return <dl className={c.ficha} data-consumo>
    {!soloContexto && k.modelo && <div><dt>{tr('Modelo')}</dt><dd><span className={c.modelo}>{k.modelo}</span></dd></div>}
    {!soloContexto && k.esfuerzo && <div><dt>{tr('Esfuerzo')}</dt><dd>{nombreEsfuerzo(k.esfuerzo)}</dd></div>}
    {!soloContexto && k.tokens != null && <div><dt>{tr('Tokens consumidos')}</dt><dd>{k.tokens.toLocaleString(localeIntl())}</dd></div>}
    {k.ctxPct != null && <div><dt>{tr('Contexto usado')}</dt><dd><Barra pct={k.ctxPct} />{k.ctxPct} %{k.ventana && <small>{tr('de {ventana}', { ventana: ventanaCorta(k.ventana) })}</small>}</dd></div>}
  </dl>
}
