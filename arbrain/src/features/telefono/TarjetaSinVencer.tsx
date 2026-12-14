'use client'
/**
 * Ajustes › Teléfono › Por Tailscale: que nada se caiga solo (27 nov 2026, Daniel: «deberia el usuario el link de
 * tailscale configurarlo para que dure para siempre… no 30 dias, porque añade fricción»).
 *
 *   1. «Que la conexión no caduque»: Tailscale le pone a cada equipo una llave que vence a los 180 días. Muestra si esta
 *      computadora y los teléfonos de la persona todavía la tienen (lo lee el supervisor de `tailscale status --json`) y
 *      cómo apagarla en su panel: ⋯ › «Disable key expiry». Sin llaves de API: lo hace la persona en dos toques.
 *   2. «Cerrar sesión en todos los teléfonos y navegadores»: la sesión de Arbrain ya no vence sola (400 días que se
 *      renuevan con el uso), así que cortarla está a un toque. Solo desde la computadora; al terminar vuelve a entrar aquí
 *      con un pase de un solo uso, sin pedir la contraseña.
 */
import { useState } from 'react'
import { CheckCircle2, Clock, ExternalLink, Loader2, LogOut, Smartphone, Laptop } from 'lucide-react'
import { Aviso } from '@/features/primer-arranque/components/PanelLlaves'
import { estadoLlave, faltaDesactivar, PANEL_MAQUINAS, urlRegreso, type LlavesTailscale } from './sin-vencer'
import { tr, trNodos } from '@/shared/i18n'

function Fila({ icono, nombre, vence }: { icono: React.ReactNode; nombre: string; vence: string | null }) {
  const e = estadoLlave(vence)
  return (
    <li className="flex items-center gap-2 text-[12.5px]" data-llave={e.tono}>
      <span className="text-muted">{icono}</span>
      <span className="min-w-0 flex-1 break-words font-medium text-foreground/90">{nombre}</span>
      <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium ${e.tono === 'ok' ? 'bg-success/12 text-success' : e.tono === 'pronto' ? 'bg-gold/15 text-gold' : 'bg-surface text-foreground/75'}`}>
        {e.tono === 'ok' ? <CheckCircle2 className="size-3" aria-hidden /> : <Clock className="size-3" aria-hidden />} {e.texto}
      </span>
    </li>
  )
}

export function ConexionSinVencer({ llaves }: { llaves: LlavesTailscale | null | undefined }) {
  const falta = faltaDesactivar(llaves)
  return (
    <section className="mt-4 rounded-xl border border-border-subtle bg-surface/70 px-3 py-3" aria-labelledby="sin-vencer-titulo" data-sin-vencer={llaves ? (falta ? 'falta' : 'listo') : 'sin-dato'}>
      <h4 id="sin-vencer-titulo" className="text-[13px] font-semibold text-foreground">{tr('Que la conexión no caduque')}</h4>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
        {tr('Tailscale apaga cada equipo a los 180 días hasta que vuelvas a iniciar sesión. Apágale ese vencimiento a esta computadora y a tu teléfono, una sola vez:')}
      </p>
      <ol className="mt-2 space-y-1 text-[12.5px] leading-relaxed text-foreground/90">
        <li className="flex gap-2"><span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-brand/12 text-[11px] font-semibold text-brand-ink">1</span>
          <span>{trNodos('Abre el panel de {maquinas} de Tailscale (con tu misma cuenta).', { maquinas: <a className="font-medium text-brand-ink underline-offset-2 hover:underline" href={PANEL_MAQUINAS} target="_blank" rel="noreferrer">{tr('Máquinas')} <ExternalLink className="-mt-0.5 inline size-3" aria-hidden /></a> })}</span></li>
        <li className="flex gap-2"><span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-brand/12 text-[11px] font-semibold text-brand-ink">2</span>
          <span>{trNodos('En esta computadora toca {menu} › {opcion}.', { menu: <strong>⋯</strong>, opcion: <strong>Disable key expiry</strong> })}</span></li>
        <li className="flex gap-2"><span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-brand/12 text-[11px] font-semibold text-brand-ink">3</span>
          <span>{tr('Haz lo mismo en tu teléfono. Listo: ya no se desconecta solo.')}</span></li>
      </ol>
      {llaves && (
        <ul className="mt-3 space-y-1.5 border-t border-border-subtle pt-2.5" aria-label={tr('Vencimiento de cada equipo')}>
          <Fila icono={<Laptop className="size-3.5" aria-hidden />} nombre={tr('Esta computadora')} vence={llaves.computadora} />
          {llaves.telefonos.map((t, i) => <Fila key={`${t.nombre}-${i}`} icono={<Smartphone className="size-3.5" aria-hidden />} nombre={`${t.nombre} · ${t.os}`} vence={t.vence} />)}
          {llaves.telefonos.length === 0 && <li className="text-[12px] text-muted">{tr('Tu teléfono aparece aquí en cuanto entres a Tailscale con él.')}</li>}
        </ul>
      )}
      {llaves && !falta && <p className="mt-2 text-[12px] text-success">{tr('Todo listo: ningún equipo tuyo caduca.')}</p>}
    </section>
  )
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function CerrarSesiones() {
  const [confirmar, setConfirmar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cerrar = async () => {
    setOcupado(true); setError(null)
    try {
      const r = await fetch('/api/telefono', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'cerrar-sesiones' }) })
      const j = await r.json().catch(() => ({})) as { pase?: string; error?: string }
      if (!r.ok) throw new Error(j.error || tr('Arbrain respondió {estado}.', { estado: r.status }))
      const regreso = urlRegreso(j.pase)
      // La web se relanza con la generación nueva: primero se espera a que se apague (si se entrara antes, la web vieja
      // gastaría el pase con la generación vieja) y luego a que vuelva; ahí se entra con el pase (2 minutos, un uso).
      const viva = async () => { try { return (await fetch('/api/version', { cache: 'no-store' })).ok } catch { return false } }
      for (let i = 0; i < 24 && (await viva()); i++) await dormir(500)
      for (let i = 0; i < 60 && !(await viva()); i++) await dormir(1500)
      window.location.href = regreso ?? '/sin-sesion'
    } catch (e) {
      setError(e instanceof Error ? tr(e.message) : tr('No pude cerrar las sesiones.'))
      setOcupado(false); setConfirmar(false)
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-border-subtle bg-surface/70 px-3 py-2.5" data-cerrar-sesiones>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-foreground">{tr('Tu sesión no vence')}</p>
          <p className="text-[12px] text-muted">{tr('Tu teléfono entra una vez con el código y se queda dentro mientras lo uses. Si pierdes uno, ciérrala aquí.')}</p>
        </div>
        {confirmar && !ocupado && <button type="button" className="btn-secondary !px-2.5 !py-1 text-[12px]" onClick={() => setConfirmar(false)}>{tr('Cancelar')}</button>}
        <button type="button" className="btn-secondary !px-2.5 !py-1 text-[12px] text-danger" disabled={ocupado} onClick={() => (confirmar ? void cerrar() : setConfirmar(true))}>
          {ocupado ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <LogOut className="size-3.5" aria-hidden />}
          {ocupado ? tr('Cerrando…') : confirmar ? tr('¿Cerrar sesión en todos?') : tr('Cerrar sesión en todos los teléfonos y navegadores')}
        </button>
      </div>
      {error && <Aviso tono="alerta" className="mt-2">{error}</Aviso>}
    </div>
  )
}
