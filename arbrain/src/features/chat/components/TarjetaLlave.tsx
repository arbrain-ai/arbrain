'use client'
/**
 * Tarjeta de llave segura (24 nov 2026; referente: SecretRequestCard de T3 Code). Levy la pide con
 * `mcp__cabina__pedir_llave` (lib/tarjeta-llave lee la llamada): un campo oculto y «Guardar de forma segura». El valor va
 * de este campo a /api/llave-segura → su servidor local → el .env del proyecto (600). Nunca entra al mensaje, al
 * historial ni a la memoria: tras enviarlo se borra del campo y a Levy solo le vuelve «Guardada en NOMBRE».
 */
import { Check, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { cuerpoGuardar, problemaDelValor, type TarjetaLlave as Tarjeta } from '../lib/tarjeta-llave'
import { tr } from '@/shared/i18n'

interface Props {
  tarjeta: Tarjeta
  /** La conversación donde Levy la pidió: el servidor busca ahí el pedido abierto. */
  conversacion: string | null | undefined
  /** Solo para la vista de pruebas: no llama a la red. */
  enviar?: (cuerpo: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>
}

const PROBLEMA: Record<string, string> = {
  vacio: 'Escribe o pega la llave.',
  lineas: 'La llave debe ir en una sola línea.',
  largo: 'La llave es demasiado larga.',
}

async function alServidor(cuerpo: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch('/api/llave-segura', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), cache: 'no-store' })
    const j = await r.json().catch(() => ({})) as { error?: string }
    return r.ok ? { ok: true } : { ok: false, error: j.error }
  } catch { return { ok: false } }
}

export function TarjetaLlave({ tarjeta, conversacion, enviar = alServidor }: Props) {
  const [valor, setValor] = useState('')
  const [ver, setVer] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [local, setLocal] = useState<'guardada' | 'no-guardada' | null>(null)
  const estado = local ?? tarjeta.estado

  const mandar = async (accion: 'guardar' | 'cancelar') => {
    if (!conversacion || enviando) return
    if (accion === 'guardar') {
      const p = problemaDelValor(valor)
      if (p) { setError(tr(PROBLEMA[p])); return }
    }
    setEnviando(true); setError(null)
    const cuerpo = accion === 'guardar' ? cuerpoGuardar(conversacion, tarjeta.nombre, valor) : { accion, conversacion, nombre: tarjeta.nombre }
    const r = await enviar(cuerpo)
    setEnviando(false)
    if (r.ok) { setValor(''); setVer(false); setLocal(accion === 'guardar' ? 'guardada' : 'no-guardada'); return }
    setError(r.error ? tr(r.error) : tr('No pude guardarla. Revisa que Arbrain siga abierto e intenta de nuevo.'))
  }

  return (
    <section aria-label={tr('Llave segura')} className="mt-3 rounded-xl border border-border-subtle bg-foreground/[0.03] px-4 py-3.5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand/[0.14] text-brand-ink" aria-hidden>
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[length:var(--tam-texto)] font-medium leading-snug text-foreground">{tarjeta.etiqueta}</p>
          {tarjeta.para && <p className="mt-0.5 text-[length:var(--tam-texto)] leading-relaxed text-muted">{tarjeta.para}</p>}
        </div>
      </div>

      {estado === 'guardada' ? (
        <p role="status" className="mt-3 flex items-center gap-2 text-[length:var(--tam-texto)] text-foreground">
          <Check className="size-4 shrink-0 text-brand-ink" aria-hidden />
          {tr('Guardada de forma segura en {nombre}. Levy no ve su valor.', { nombre: tarjeta.nombre })}
        </p>
      ) : estado === 'no-guardada' ? (
        <p role="status" className="mt-3 text-[length:var(--tam-texto)] text-muted">{tr('No se guardó ninguna llave.')}</p>
      ) : (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void mandar('guardar') }}>
          <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-background/60 px-3 py-2 focus-within:border-brand/50">
            <input
              type={ver ? 'text' : 'password'}
              value={valor}
              onChange={(e) => { setValor(e.target.value); if (error) setError(null) }}
              aria-label={tarjeta.etiqueta}
              placeholder={tr('Pega aquí tu llave')}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore
              disabled={enviando || !conversacion}
              className="min-w-0 flex-1 bg-transparent font-mono text-[length:var(--tam-texto)] text-foreground outline-none placeholder:font-sans placeholder:text-muted/70"
            />
            <button
              type="button"
              onClick={() => setVer(v => !v)}
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
              title={ver ? tr('Ocultar') : tr('Mostrar')}
              aria-label={ver ? tr('Ocultar') : tr('Mostrar')}
            >
              {ver ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            {tr('Se guarda en {archivo} de tu proyecto como {nombre}, solo para tu usuario. No queda en el chat ni en la memoria.', { archivo: tarjeta.archivo, nombre: tarjeta.nombre })}
            {estado === 'abierta' && <> {tr('Levy siguió con lo demás; cuando la guardes, le aviso.')}</>}
          </p>
          {error && <p role="alert" className="mt-2 text-[12px] text-error">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={enviando || !conversacion}
              className="inline-flex items-center gap-2 rounded-lg border border-brand/40 bg-brand/[0.14] px-3 py-1.5 text-[length:var(--tam-texto)] text-foreground transition-all duration-150 hover:bg-brand/[0.22] active:scale-[0.98] disabled:opacity-60"
            >
              {enviando ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <KeyRound className="size-3.5" aria-hidden />}
              {tr('Guardar de forma segura')}
            </button>
            <button
              type="button"
              onClick={() => void mandar('cancelar')}
              disabled={enviando || !conversacion}
              className="inline-flex items-center rounded-lg border border-border-subtle px-3 py-1.5 text-[length:var(--tam-texto)] text-foreground/90 transition-colors hover:bg-foreground/[0.06] disabled:opacity-60"
            >
              {tr('Ahora no')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
