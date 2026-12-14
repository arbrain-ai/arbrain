'use client'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { CHAT_ACCOUNTS } from '@/features/chat/stores/account-store'
import { limitesDeRespuesta } from '@/features/chat/lib/limites-plan'
import { urlTrabajos } from '@/features/cabina/trabajos-modelo'
import { esEdicionCliente } from '@/lib/edicion'
import { tr } from '@/shared/i18n'
import { CUENTAS_USO, tarjetaDeUso, tokensDeSubagentes, type FilaUso, type LecturaUso, type TarjetaUso } from './vista-uso'
import { anclaUso, useUso } from './uso-store'

// La vista «Uso» (24 nov 2026): sobria, una tarjeta por cuenta con suscripción y, si el Taller tiene la cifra, los
// tokens de subagentes de hoy. Escritorio: popover sobre el botón. Teléfono: hoja inferior (PopoverAnclado).

const BARRA = { ok: 'bg-brand', aviso: 'bg-amber-500', alto: 'bg-red-500', 'sin-dato': '' } as const

async function leerCuenta(id: string, signal: AbortSignal): Promise<LecturaUso> {
  try {
    const r = await fetch(`/api/chat/limits?${new URLSearchParams({ account: id })}`, { signal, cache: 'no-store' })
    const data = await r.json().catch(() => null)
    if (r.status === 403) return { oculto: true }
    if (!r.ok) return { error: data?.error ? tr(data.error) : tr('No se pudieron consultar los límites.') }
    return { limits: limitesDeRespuesta(data) }
  } catch (e) {
    if (signal.aborted) throw e
    return { error: e instanceof Error ? e.message : tr('No hubo respuesta.') }
  }
}

function Barra({ fila, etiqueta }: { fila: { pct: number | null; ancho: number; nivel: FilaUso['nivel'] }; etiqueta: string }) {
  if (fila.pct == null) return <div className="mt-1 h-1.5 rounded-full bg-foreground/[0.06]" aria-hidden />
  return <div role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fila.pct)} className="mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/10">
    <div className={`h-full rounded-full ${BARRA[fila.nivel]}`} style={{ width: `${fila.ancho}%` }} />
  </div>
}

function Tarjeta({ t }: { t: TarjetaUso }) {
  return <section data-uso-cuenta={t.id} className="rounded-xl border border-border-subtle bg-foreground/[0.02] p-3">
    <h3 className="flex items-baseline gap-1.5 text-[13px] font-semibold text-foreground">
      <span className="truncate">{t.titulo}</span>
      {t.detalle && <span className="truncate text-[12px] font-normal text-muted">· {t.detalle}</span>}
      {t.consultando && <span role="status" className="ml-auto shrink-0 text-[11px] font-normal text-muted">{tr('Consultando…')}</span>}
    </h3>
    {t.alcanzado && <p role="alert" className="mt-1 text-[11px] text-red-400">{t.alcanzado}</p>}
    <ul className="mt-2 space-y-2.5">
      {t.filas.map(f => <li key={f.id} data-uso-fila data-uso-pct={f.pct == null ? '' : String(f.pct)}>
        <div className="flex items-baseline justify-between gap-3 text-[13px]">
          <span className="truncate text-muted">{f.etiqueta}</span>
          <span className={`shrink-0 tabular-nums ${f.pct == null ? 'text-muted' : 'text-foreground'}`}>{f.valor}</span>
        </div>
        <Barra fila={f} etiqueta={f.etiqueta} />
        {f.reinicio && <p className="mt-0.5 text-[11px] tabular-nums text-muted">{tr(f.reinicio)}</p>}
      </li>)}
    </ul>
    {t.nota && <p className="mt-2 text-[11px] text-muted/80">{t.nota}</p>}
    {t.actualizado && <p className="mt-1.5 text-[11px] text-muted/70">{tr(t.actualizado)}</p>}
  </section>
}

export function VistaUso() {
  const abierto = useUso((s) => s.abierto)
  return abierto ? <VistaUsoAbierta /> : null
}

function VistaUsoAbierta() {
  const cerrar = useUso((s) => s.cerrar)
  const ref = useRef<HTMLDivElement>(null)
  // El botón a la vista al abrir; sin él (barra escondida), sin ancla.
  const ancla = useRef<HTMLElement | null>(anclaUso.current?.isConnected ? anclaUso.current : null)
  const cuentas = CUENTAS_USO.flatMap(id => { const c = CHAT_ACCOUNTS.find(a => a.id === id); return c ? [c] : [] })
  const [lecturas, setLecturas] = useState<Record<string, LecturaUso>>({})
  const [topes, setTopes] = useState<unknown>(null)
  const [ahora, setAhora] = useState(() => new Date())

  useEffect(() => {
    const ac = new AbortController()
    for (const c of cuentas) void leerCuenta(c.id, ac.signal).then(l => setLecturas(prev => ({ ...prev, [c.id]: l }))).catch(() => {})
    // Tokens de subagentes de hoy: la misma cifra que el Taller. La edición cliente no lanza subagentes.
    if (!esEdicionCliente()) void fetch(urlTrabajos(1), { signal: ac.signal, cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null)).then(d => setTopes(d?.topes ?? null)).catch(() => {})
    const reloj = setInterval(() => setAhora(new Date()), 30_000)
    return () => { ac.abort(); clearInterval(reloj) }
    // Una lectura por apertura; el daemon guarda cada cuenta 60 s.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const fuera = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('[data-boton-uso]') && ref.current && !ref.current.contains(t)) cerrar()
    }
    document.addEventListener('pointerdown', fuera)
    ref.current?.focus()
    return () => document.removeEventListener('pointerdown', fuera)
  }, [cerrar])

  const tarjetas = cuentas.flatMap(c => { const t = tarjetaDeUso(c, lecturas[c.id] ?? null, ahora); return t ? [t] : [] })
  const sub = tokensDeSubagentes(topes)

  return <PopoverAnclado ancla={ancla} panelRef={ref} ancho={340} altoMax={560} role="dialog" aria-label={tr('Uso')} tabIndex={-1} data-vista-uso
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cerrar() } }}
    className="flex flex-col overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-4 shadow-xl outline-none">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold">{tr('Uso')}</h2>
      <button type="button" aria-label={tr('Cerrar')} onClick={cerrar} className="-mr-2 -mt-2 flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-foreground/5"><X size={18} /></button>
    </div>
    <p className="-mt-1 text-[12px] text-muted">{tr('Lo que llevas de cada suscripción y cuándo se reinicia.')}</p>
    <div className="mt-3 space-y-2.5">
      {tarjetas.map(t => <Tarjeta key={t.id} t={t} />)}
      {tarjetas.length === 0 && Object.keys(lecturas).length >= cuentas.length && <p className="text-[13px] text-muted">{tr('Los límites del plan son de la cuenta personal.')}</p>}
      {sub && <section data-uso-subagentes className="rounded-xl border border-border-subtle bg-foreground/[0.02] p-3">
        <div className="flex items-baseline justify-between gap-3 text-[13px]">
          <span className="truncate text-muted">{tr('Tokens de subagentes hoy')}</span>
          <span className="shrink-0 tabular-nums text-foreground">{sub.valor}</span>
        </div>
        <Barra fila={sub} etiqueta={tr('Tokens de subagentes hoy')} />
        {sub.sinMedir && <p className="mt-0.5 text-[11px] text-muted">{sub.sinMedir}</p>}
      </section>}
    </div>
  </PopoverAnclado>
}
