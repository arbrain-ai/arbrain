'use client'
import { useEffect, useRef } from 'react'
import { LogoArnes } from '@/shared/components/LogoArnes'
import { X } from 'lucide-react'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { useAuth } from '@/hooks/useAuth'
import { cuentasUso, useLecturasUso } from './useLecturasUso'
import { tr } from '@/shared/i18n'
import { CUENTAS_USO, motorDeCuenta, resumenDeTarjeta, tarjetaDeUso, type FilaUso, type TarjetaUso } from './vista-uso'
import { textoPct } from '../chat/lib/contexto-conversacion'
import { anclaUso, useUso } from './uso-store'

// La vista «Uso» (24 nov 2026): sobria, una tarjeta por cuenta con suscripción y, si el Taller tiene la cifra, los
// tokens de subagentes de hoy. Escritorio: popover sobre el botón. Teléfono: hoja inferior (PopoverAnclado).

const BARRA = { ok: 'bg-brand', aviso: 'bg-amber-500', alto: 'bg-red-500', 'sin-dato': '' } as const

function Barra({ fila, etiqueta }: { fila: { pct: number | null; ancho: number; nivel: FilaUso['nivel'] }; etiqueta: string }) {
  if (fila.pct == null) return null
  return <div role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fila.pct} className="h-1.5 min-w-0 overflow-hidden rounded-full bg-foreground/10">
    <div className={`h-full rounded-full ${BARRA[fila.nivel]}`} style={{ width: `${fila.ancho}%` }} />
  </div>
}

const TINTA = { ok: 'text-foreground', aviso: 'text-amber-600 dark:text-amber-400', alto: 'text-red-600 dark:text-red-400', 'sin-dato': 'text-muted' } as const

// 20 dic 2026 (estudio de Uso): glifo y alias arriba, el límite más alto a la derecha, UNA fila por límite con su barra
// alineada, el reinicio una sola vez si coincide y lo que el proveedor no reportó aparte, sin barra y nunca como cero.
export function Tarjeta({ t }: { t: TarjetaUso }) {
  const r = resumenDeTarjeta(t)
  const nombre = [t.titulo, t.detalle].filter(Boolean).join(' · ')
  return <section data-uso-cuenta={t.id} className="rounded-xl border border-border-subtle bg-foreground/[0.02] p-3">
    <h3 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
      {CUENTAS_USO.some(id => id === t.id) && <LogoArnes arnes={motorDeCuenta(t.id)} tamano={20} />}
      <span className="max-w-[62%] shrink-0 truncate" title={t.titulo}>{t.titulo}</span>
      {t.detalle && <span data-uso-alias className="min-w-0 truncate rounded-md border border-border-subtle px-1.5 text-[11px] font-normal leading-5 text-muted" title={t.detalle}>{t.detalle}</span>}
      {t.consultando ? <span role="status" className="ml-auto shrink-0 text-[11px] font-normal text-muted">{tr('Consultando…')}</span>
        : r.peor && <span data-uso-peor data-nivel={r.peor.nivel} className={`ml-auto shrink-0 text-[17px] font-semibold leading-none tabular-nums ${TINTA[r.peor.nivel]}`}
          aria-label={tr('El más alto: {limite}, {valor}', { limite: r.peor.etiqueta, valor: r.peor.valor })}>{textoPct(r.peor.pct!)}</span>}
    </h3>
    {t.compartida && <p className="mt-1 text-xs text-muted">{t.compartida}</p>}
    {t.alcanzado && <p role="alert" className="mt-1 text-[11px] text-red-600 dark:text-red-400">{t.alcanzado}</p>}
    {!t.consultando && <ul className="mt-2.5 space-y-1.5">
      {r.medidas.map(f => {
        const cerca = r.cerca === f.id
        return <li key={f.id} data-uso-fila data-uso-pct={String(f.pct)} data-uso-cerca={cerca || undefined}>
          <div className="grid grid-cols-[minmax(4.5rem,38%)_minmax(2.5rem,1fr)_3.2rem] items-center gap-2.5 text-[13px]">
            <span className={`min-w-0 [overflow-wrap:anywhere] leading-tight ${cerca ? `font-medium ${TINTA[f.nivel]}` : 'text-muted'}`}>{f.etiqueta}</span>
            <Barra fila={f} etiqueta={`${nombre} · ${f.etiqueta}`} />
            <span className={`text-right tabular-nums ${cerca ? `font-semibold ${TINTA[f.nivel]}` : 'text-foreground'}`} title={f.valor}>{textoPct(f.pct!)}{/* «usado» sigue en el texto (lectores de pantalla, copiar, pruebas) sin ocupar ancho en la columna. */}<span className="text-[0px]"> {tr('usado')}</span></span>
          </div>
          {!r.reinicioComun && f.reinicio && <p className="mt-0.5 text-[11px] tabular-nums text-muted">{tr(f.reinicio)}</p>}
        </li>
      })}
      {r.reinicioComun && <li data-uso-reinicio className="pt-0.5 text-[11px] tabular-nums text-muted">{tr(r.reinicioComun)}</li>}
      {r.faltantes.map(f => <li key={f.id} data-uso-fila data-uso-pct="" className="flex items-baseline justify-between gap-3 text-[12px] text-muted">
        <span className="min-w-0 [overflow-wrap:anywhere]">{f.etiqueta}</span><span className="shrink-0 italic">{f.valor}</span>
      </li>)}
    </ul>}
    {t.nota && <p className="mt-2 text-[11px] text-muted">{t.nota}</p>}
    {t.actualizado && <p className="mt-1.5 text-[11px] text-muted">{tr(t.actualizado)}</p>}
  </section>
}

export function VistaUso() {
  const abierto = useUso((s) => s.abierto)
  return abierto ? <VistaUsoAbierta /> : null
}

function VistaUsoAbierta() {
  const cerrar = useUso((s) => s.cerrar)
  const ref = useRef<HTMLDivElement>(null)
  const lista = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const ancla = useRef(anclaUso.current?.isConnected ? anclaUso.current : null)
  const { profile, user, isOwner, rolConfirmado, loading } = useAuth()
  const dueno = !loading && rolConfirmado && isOwner && profile && (!user || user.id === profile.id) ? profile.id : null

  useEffect(() => {
    const anterior = document.activeElement
    const fuera = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('[data-boton-uso]') && ref.current && !ref.current.contains(t)) cerrar()
    }
    document.addEventListener('pointerdown', fuera)
    lista.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', fuera)
      if (document.activeElement === document.body) {
        const destino = anterior instanceof HTMLElement && anterior !== document.body && anterior.isConnected ? anterior : ancla.current
        destino?.focus({ preventScroll: true })
      }
    }
  }, [cerrar])

  return <PopoverAnclado ancla={ancla} panelRef={ref} ancho={360} altoMax={560} role="dialog" aria-label={tr('Uso')} data-vista-uso
    onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); cerrar() }
      if (e.key === 'Tab') {
        e.preventDefault()
        const otro = e.target === lista.current ? boton.current : lista.current
        otro?.focus({ preventScroll: true })
      }
    }}
    className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-xl">
    <div className="flex shrink-0 items-center justify-between gap-3">
      <h2 className="text-sm font-semibold">{tr('Uso')}</h2>
      <button ref={boton} type="button" aria-label={tr('Cerrar')} onClick={cerrar} className="-mr-2 -mt-2 flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-foreground/5"><X size={18} /></button>
    </div>
    <div ref={lista} data-popover-scroll tabIndex={0} role="region" aria-label={tr('Uso')}
      className="min-h-0 space-y-2.5 overflow-y-auto overscroll-contain rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand/50">
      {dueno ? <Suscripciones key={dueno} /> : <p role="status" className="text-[13px] text-muted">
        {loading || !rolConfirmado ? tr('Consultando…') : tr('Los límites del plan son de la cuenta personal.')}
      </p>}
    </div>
  </PopoverAnclado>
}

function Suscripciones() {
  const { lecturas, ahora, autorizado, catalogo, sub } = useLecturasUso()
  const pendientes = cuentasUso.some(c => !lecturas[c.id])
  const tarjetas = cuentasUso.flatMap(c => {
    const t = tarjetaDeUso(c, lecturas[c.id] ?? null, ahora, undefined, catalogo?.identidades[c.id])
    return t ? [t] : []
  })
  if (!autorizado && pendientes) return <p role="status" className="text-[13px] text-muted">{tr('Consultando…')}</p>
  if (!autorizado && cuentasUso.some(c => {
    const l = lecturas[c.id]
    return l && 'oculto' in l
  })) return <p className="text-[13px] text-muted">{tr('Los límites del plan son de la cuenta personal.')}</p>

  return <>
    <p className="text-[12px] text-muted">{tr('Lo que llevas de cada suscripción y cuándo se reinicia.')}</p>
    {tarjetas.map(t => <Tarjeta key={t.id} t={t} />)}
    {catalogo?.antigravity && <section data-uso-cuenta="antigravity" className="rounded-xl border border-border-subtle bg-foreground/[0.02] p-3">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold"><LogoArnes arnes="antigravity" tamano={20} />Antigravity</h3>
      <p className="mt-1 text-xs text-muted">{catalogo.antigravity.restante
        ? `${catalogo.antigravity.restante} · ${tr('disponibles')}` : tr('Sin dato')}</p>
    </section>}
    {sub && <section data-uso-subagentes className="rounded-xl border border-border-subtle bg-foreground/[0.02] p-3">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0 text-muted">{tr('Tokens de subagentes hoy')}</span>
        <span className="shrink-0 tabular-nums text-foreground">{sub.valor}</span>
      </div>
      <div className="mt-1.5"><Barra fila={sub} etiqueta={tr('Tokens de subagentes hoy')} /></div>
      {sub.sinMedir && <p className="mt-0.5 text-[11px] text-muted">{sub.sinMedir}</p>}
    </section>}
  </>
}
