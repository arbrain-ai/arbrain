'use client'
/**
 * Ajustes › Privacidad › «Conectar con arbrain.ai (opcional)» (puente de seguimiento, 21 oct 2026).
 * Apagado por defecto. Se conecta de un clic (1 nov 2026): «Conectar con arbrain.ai» abre el navegador con un código
 * corto, el alumno lo confirma con su sesión y el token viaja de arbrain.ai al daemon sin pasar por la pantalla. Si
 * arbrain.ai todavía no ofrece el vínculo, queda la vía de pegar el token de «Conectar mi cerebro» (perfil). Se ve
 * EXACTAMENTE la señal que saldría (la arma el daemon), se prueba con «Enviar ahora» y se desconecta cuando se quiera.
 * La dirección es configurable: el código es abierto y no queda atado a arbrain.ai.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Loader2, Lock } from 'lucide-react'
import { Interruptor } from '@/features/configuracion/components/Interruptor'
import { Aviso } from './PanelLlaves'
import { abrirEnNavegador } from '@/lib/navegador'
import { localeIntl, tr, trMarcas } from '@/shared/i18n'
import { trNodos } from '@/shared/i18n'

interface Estado {
  conectado: boolean
  url: string
  pista: string | null
  compartir_texto: boolean
  manual: { semana: string; ofertas: number | null; conversaciones_venta: number | null } | null
  ultimo_envio: number | null
  ultimo_resultado: string | null
  expediente?: { ultimo: number | null; resultado: string | null }
  camino?: { ultimo: number | null; resultado: string | null }
  vinculo?: { estado: 'esperando' | 'conectado' | 'expirado' | 'rechazado'; codigo: string; url: string; expira: number; detalle?: string } | null
  vista_previa: Record<string, unknown>
  resultado?: string
  detalle?: string
}

const SE_ENVIA = trMarcas(['Que tu Arbrain está instalado y su versión', 'Si tienes meta del mes, la semana y el día (el texto solo si lo permites)', 'Tus hábitos activos y cuántos días los cumpliste en 7 días', 'Cuántas conversaciones tuviste con Levy en 7 días (solo el número)', 'Cuántos eventos tiene tu calendario', 'Ofertas y conversaciones de venta, si las anotas abajo'])
const NUNCA = trMarcas(['El texto de tus conversaciones', 'Tu memoria ni tus archivos', 'Nombres o datos de tus clientes', 'Tus llaves'])

async function pedir(cuerpo?: Record<string, unknown>): Promise<Estado> {
  const r = await fetch('/api/progreso', cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : { cache: 'no-store' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? tr('No pude hablar con tu Arbrain local.'))
  return j as Estado
}

export function PanelConexionArbrain() {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [token, setToken] = useState('')
  const [url, setUrl] = useState('')
  const [verUrl, setVerUrl] = useState(false)
  const [verJson, setVerJson] = useState(false)
  const [ofertas, setOfertas] = useState('')
  const [convs, setConvs] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [conToken, setConToken] = useState(false)
  const sondeo = useRef<ReturnType<typeof setInterval> | null>(null)

  const aplicar = useCallback((e: Estado) => {
    setEstado(e)
    setUrl(u => u || e.url)
    setOfertas(e.manual?.ofertas?.toString() ?? '')
    setConvs(e.manual?.conversaciones_venta?.toString() ?? '')
  }, [])
  useEffect(() => { pedir().then(aplicar, e => setError(e instanceof Error ? e.message : String(e))) }, [aplicar])
  useEffect(() => () => { if (sondeo.current) clearInterval(sondeo.current) }, [])

  // Mientras el vínculo espera, se pregunta al daemon cada 3 s; él es quien habla con arbrain.ai.
  const esperarVinculo = useCallback(() => {
    if (sondeo.current) clearInterval(sondeo.current)
    sondeo.current = setInterval(() => {
      pedir().then(e => {
        aplicar(e)
        if (e.vinculo?.estado === 'esperando' && !e.conectado) return
        if (sondeo.current) clearInterval(sondeo.current)
        sondeo.current = null
        if (e.conectado) setAviso(tr('Conectado. Tu expediente y tu camino ya vienen en camino a la memoria de tu Levy.'))
        else if (e.vinculo?.estado === 'rechazado') setError(e.vinculo.detalle ? tr('arbrain.ai no confirmó la conexión: {detalle}.', { detalle: e.vinculo.detalle }) : tr('arbrain.ai no confirmó la conexión.'))
        else if (e.vinculo?.estado === 'expirado') setError(tr('El código venció. Toca «Conectar con arbrain.ai» otra vez.'))
      }, () => {})
    }, 3_000)
  }, [aplicar])

  const vincular = async () => {
    setOcupado(true); setError(null); setAviso(null)
    try {
      const e = await pedir({ accion: 'vincular', url: url.trim() || undefined })
      aplicar(e)
      if (e.resultado === 'esperando' && e.vinculo) {
        void abrirEnNavegador(e.vinculo.url).catch(() => {})
        esperarVinculo()
      } else if (e.resultado === 'sin_ruta') {
        setConToken(true)
        setAviso(tr('arbrain.ai todavía no ofrece la conexión de un clic. Por ahora, conecta con tu token (abajo).'))
      } else setError(tr('No pude pedir la conexión: {detalle}', { detalle: e.detalle ?? e.resultado ?? '' }))
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setOcupado(false) }
  }

  const accion = async (cuerpo: Record<string, unknown>, ok?: (e: Estado) => string | null) => {
    setOcupado(true); setError(null); setAviso(null)
    try { const e = await pedir(cuerpo); aplicar(e); setAviso(ok?.(e) ?? null) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setOcupado(false) }
  }
  const resultadoEnvio = (e: Estado) => e.resultado === 'enviado' ? tr('Listo: arbrain.ai recibió tu señal.') : e.resultado === 'rechazado' ? tr('arbrain.ai rechazó el token: {detalle}. Genera uno nuevo en tu perfil.', { detalle: e.detalle ?? '' }) : tr('No se pudo enviar: {detalle}', { detalle: e.detalle ?? e.resultado ?? '' })

  const conectado = !!estado?.conectado
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Lista titulo={tr('Qué se envía')} items={SE_ENVIA} tono="si" />
        <Lista titulo={tr('Qué nunca sale')} items={NUNCA} tono="no" />
      </div>
      <p className="text-[12.5px] leading-snug text-muted">{tr('De vuelta llegan solo tu expediente de arbrain.ai (tu meta y tus respuestas) y tu camino en el programa (en qué día y etapa vas, tus casillas y tu siguiente paso): se guardan en la memoria de tu Levy, en tu computadora, para que te conozca y te guíe sin preguntarte de nuevo. Si editas esos archivos a mano, ya no se reescriben.')}</p>

      {!conectado ? (
        <div className="space-y-3 rounded-2xl border border-border-subtle bg-surface/70 p-4">
          <p className="text-[13px] leading-snug text-muted">{tr('Apagado: no sale nada. Toca «Conectar con arbrain.ai»: se abre tu navegador, confirmas el código con tu sesión y listo. No copias ni pegas nada.')}</p>
          {estado?.vinculo?.estado === 'esperando' ? (
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
              <p className="text-[13px] text-foreground/90">{tr('En tu navegador, confirma que ves este código:')}</p>
              <p className="mt-1 font-mono text-[20px] font-semibold tracking-[0.18em] text-foreground">{estado.vinculo.codigo}</p>
              <p className="mt-1 inline-flex items-center gap-2 text-[12px] text-muted"><Loader2 className="size-3.5 animate-spin" aria-hidden /> {tr('Esperando tu confirmación…')}
                <button type="button" onClick={() => void abrirEnNavegador(estado.vinculo!.url).catch(() => {})} className="underline-offset-2 hover:underline">{tr('Abrir otra vez')}</button></p>
            </div>
          ) : (
            <button type="button" disabled={ocupado} onClick={() => void vincular()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-medium text-white disabled:opacity-50">
              {ocupado && <Loader2 className="size-3.5 animate-spin" aria-hidden />} {tr('Conectar con arbrain.ai')}
            </button>
          )}
          <button type="button" onClick={() => setConToken(v => !v)} className="block text-[12px] text-muted underline-offset-2 hover:underline">{conToken ? tr('Ocultar la vía del token') : tr('Prefiero pegar un token')}</button>
          {conToken && <>
          <p className="text-[12.5px] leading-snug text-muted">{tr('En tu perfil de arbrain.ai, toca «Generar mi token» en «Conectar mi cerebro» y pégalo aquí (nunca en el chat).')}</p>
          <label className="block text-[12.5px] font-medium text-foreground/90">{tr('Token')}
            <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={e => setToken(e.target.value)} placeholder="arb_…"
              className="mt-1 block w-full rounded-lg border border-border-subtle bg-background px-3 py-2 font-mono text-[13px] text-foreground focus-visible:outline-2 focus-visible:outline-brand" />
          </label>
          <button type="button" onClick={() => setVerUrl(v => !v)} className="text-[12px] text-muted underline-offset-2 hover:underline">{verUrl ? tr('Ocultar dirección') : tr('Cambiar la dirección (avanzado)')}</button>
          {verUrl && (
            <label className="block text-[12.5px] font-medium text-foreground/90">{tr('Dirección del receptor')}
              <input type="url" value={url} onChange={e => setUrl(e.target.value)} className="mt-1 block w-full rounded-lg border border-border-subtle bg-background px-3 py-2 font-mono text-[12.5px] text-foreground" />
            </label>
          )}
          <button type="button" disabled={ocupado || !token.trim()} onClick={() => accion({ accion: 'conectar', token: token.trim(), url: url.trim() || undefined }, () => { setToken(''); return tr('Conectado. Toca «Enviar ahora» para probar y traer tu expediente a tu memoria.') })}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-medium text-white disabled:opacity-50">
            {ocupado && <Loader2 className="size-3.5 animate-spin" aria-hidden />} {tr('Conectar')}
          </button>
          </>}
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-border-subtle bg-surface/70 p-4">
          <p className="text-[13px] text-foreground/90">
            {trNodos('Conectado con {pista} a {url}. Se envía una vez al día mientras Arbrain está abierto.', { pista: <span className="font-mono">{estado!.pista}…</span>, url: <span className="font-mono text-[12px]">{estado!.url}</span> })}
          </p>
          <p className="text-[12.5px] text-muted">
            {estado!.ultimo_envio ? tr('Último envío: {fecha}.', { fecha: new Date(estado!.ultimo_envio).toLocaleString(localeIntl(), { dateStyle: 'medium', timeStyle: 'short' }) }) : tr('Todavía no se ha enviado nada.')}
            {estado!.ultimo_resultado && estado!.ultimo_resultado !== 'enviado' ? ` ${tr('Último intento: {resultado}', { resultado: estado!.ultimo_resultado })}` : ''}
            {textoExpediente(estado!.expediente)}
            {textoCamino(estado!.camino)}
          </p>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0"><p className="text-[13px] font-semibold text-foreground">{tr('Compartir el texto de mis metas y el nombre de mis hábitos')}</p>
              <p className="text-[12px] text-muted">{estado!.compartir_texto ? tr('Activado: tu acompañamiento en arbrain.ai ve qué metas y hábitos tienes.') : tr('Apagado: solo se dice si existen y cuántos días cumpliste.')}</p></div>
            <Interruptor activo={estado!.compartir_texto} disabled={ocupado} etiqueta={tr('Compartir el texto de mis metas')} onCambio={v => accion({ accion: 'ajustes', compartir_texto: v })} />
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-[12.5px] text-foreground/90">{tr('Ofertas hechas esta semana')}
              <input inputMode="numeric" value={ofertas} onChange={e => setOfertas(e.target.value.replace(/\D/g, ''))} className="mt-1 block w-full rounded-lg border border-border-subtle bg-background px-3 py-2 text-[13px]" /></label>
            <label className="text-[12.5px] text-foreground/90">{tr('Conversaciones de venta esta semana')}
              <input inputMode="numeric" value={convs} onChange={e => setConvs(e.target.value.replace(/\D/g, ''))} className="mt-1 block w-full rounded-lg border border-border-subtle bg-background px-3 py-2 text-[13px]" /></label>
            <button type="button" disabled={ocupado} onClick={() => accion({ accion: 'ajustes', manual: { ofertas: ofertas === '' ? null : Number(ofertas), conversaciones_venta: convs === '' ? null : Number(convs) } }, () => tr('Guardado.'))}
              className="min-h-10 rounded-lg border border-border-subtle px-3 text-[13px] hover:bg-foreground/[0.04] disabled:opacity-50">{tr('Guardar')}</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={ocupado} onClick={() => accion({ accion: 'enviar' }, resultadoEnvio)}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-medium text-white disabled:opacity-50">
              {ocupado && <Loader2 className="size-3.5 animate-spin" aria-hidden />} {tr('Enviar ahora')}
            </button>
            <button type="button" disabled={ocupado} onClick={() => accion({ accion: 'desconectar' }, () => tr('Desconectado. Ya no sale nada.'))}
              className="min-h-10 rounded-lg border border-border-subtle px-4 text-[13px] hover:bg-foreground/[0.04] disabled:opacity-50">{tr('Desconectar')}</button>
          </div>
          <p className="text-[12px] text-muted">{tr('«Enviar ahora» manda tu avance y, de paso, vuelve a traer de arbrain.ai tu expediente (tu meta a 90 días) y tu camino en el programa a la memoria de tu Levy. Si editaste esos archivos a mano, no se tocan. También llega solo al conectar, al abrir Arbrain y una vez al día.')}</p>
        </div>
      )}

      <div className="rounded-2xl border border-border-subtle">
        <button type="button" onClick={() => setVerJson(v => !v)} aria-expanded={verJson}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl px-4 text-left text-[13px] font-medium text-foreground/90 hover:bg-foreground/[0.03]">
          <span className="inline-flex items-center gap-2"><Lock className="size-3.5 text-brand-ink" aria-hidden /> {tr('Ver exactamente qué se envía')}</span>
          <ChevronDown className={`size-4 text-muted transition-transform ${verJson ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {verJson && (<>
          {/* Regla de la hoguera (6 dic 2026): de un hábito privado no sale nada; la vista previa ya lo omite (progreso.ts). */}
          <p className="border-t border-border-subtle px-4 py-2 text-[12px] text-muted">{tr('Los hábitos que marcaste como privados no salen: ni su nombre, ni cuántos días los cumpliste, ni que existen. Si quieres compartir uno, desmárcalo.')}</p>
          <pre className="max-h-72 overflow-auto border-t border-border-subtle bg-foreground/[0.04] p-3 font-mono text-[11.5px] leading-relaxed text-foreground/80">
            {estado ? JSON.stringify(estado.vista_previa, null, 2) : tr('Armando la vista previa…')}
          </pre>
        </>)}
      </div>
      {aviso && <Aviso tono="info">{aviso}</Aviso>}
      {error && <Aviso tono="alerta">{tr(error)}</Aviso>}
    </div>
  )
}

function textoExpediente(e: Estado['expediente']): string {
  const r = e?.resultado ?? ''
  if (r.startsWith('sembrado') && e?.ultimo) return ` ${tr('Tu expediente llegó a tu memoria: {fecha}.', { fecha: new Date(e.ultimo).toLocaleString(localeIntl(), { dateStyle: 'medium', timeStyle: 'short' }) })}`
  if (r === 'sin_expediente') return ` ${tr('Todavía no hay expediente en arbrain.ai para traer.')}`
  if (r === 'sin_ruta') return ` ${tr('arbrain.ai todavía no entrega tu expediente a tu cerebro; tu Levy lo traerá en cuanto lo haga.')}`
  return r ? ` ${tr('Tu expediente no llegó: {motivo}.', { motivo: r })}` : ''
}

function textoCamino(e: Estado['camino']): string {
  const r = e?.resultado ?? ''
  if (r === 'escrito: editado_a_mano') return ` ${tr('Editaste a mano tu camino (mi-camino.md): ya no se reescribe.')}`
  if (r.startsWith('escrito') && e?.ultimo) return ` ${tr('Tu camino llegó a tu memoria: {fecha}.', { fecha: new Date(e.ultimo).toLocaleString(localeIntl(), { dateStyle: 'medium', timeStyle: 'short' }) })}`
  if (r === 'sin_camino') return ` ${tr('arbrain.ai todavía no tiene tu camino para traer.')}`
  return r ? ` ${tr('Tu camino no llegó ({motivo}); tu Levy usa el último que guardó.', { motivo: r })}` : ''
}

function Lista({ titulo, items, tono }: { titulo: string; items: string[]; tono: 'si' | 'no' }) {
  return (
    <div className="rounded-2xl border border-border-subtle bg-surface/70 p-4">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">{titulo}</p>
      <ul className="mt-2 space-y-1.5">
        {items.map(i => (
          <li key={i} className="flex items-start gap-2 text-[13px] leading-snug text-foreground/90">
            <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tono === 'si' ? 'bg-brand' : 'bg-foreground/30'}`} aria-hidden />{tr(i)}
          </li>
        ))}
      </ul>
    </div>
  )
}
