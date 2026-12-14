'use client'
/**
 * Salud del servidor en el chat (23–24 nov 2026). El dueño, tras una noche con el chat mudo y once líneas de alerta:
 * «ayúdame a crear una UI para cuando este error vuelva a ocurrir… prefiero que tú te encargues». Metas hacia abajo,
 * excepciones hacia arriba: esta barra SOLO aparece cuando una causa necesita su toque (hoy: la sesión de Claude se
 * cerró) y trae UN botón. Lo que se arregla solo no se pinta. Fuente: GET /api/servidor/salud (server/src/salud).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { tr } from '@/shared/i18n'
import { tocaLeerAhora } from '@/shared/lib/reposo'

interface Causa { id: string; quien: 'dueno' | 'agente'; titulo: string; detalle: string; accion?: 'login_claude' }
interface EstadoLogin { estado: 'esperando' | 'listo' | 'fallo'; desde: string; mensaje?: string }
interface Diagnostico { estado: 'bien' | 'agente' | 'dueno'; causas: Causa[]; login?: EstadoLogin }

const CADA_MS = 60_000
const CADA_ESPERANDO_MS = 4_000

/** La causa que sube al dueño, o null. Pura: la prueba vive en tests/chat. */
export function causaParaDueno(d: Pick<Diagnostico, 'estado' | 'causas'> | null): Causa | null {
  if (!d || d.estado !== 'dueno') return null
  return d.causas.find(c => c.quien === 'dueno') ?? null
}

export function SaludServidorAviso({ refrescar }: { refrescar?: unknown }) {
  const [diag, setDiag] = useState<Diagnostico | null>(null)
  const [enviando, setEnviando] = useState(false)
  const leidoEn = useRef(0)
  const leer = useCallback(async (fresco = false) => {
    leidoEn.current = Date.now()
    try {
      const res = await fetch(`/api/servidor/salud${fresco ? '?fresco=1' : ''}`, { cache: 'no-store' })
      if (!res.ok) return // sin daemon o sin permiso: la barra de conexión ya lo dice; aquí no se inventa una causa
      setDiag(await res.json() as Diagnostico)
    } catch { /* sin red: se conserva lo último */ }
  }, [])
  const esperando = diag?.login?.estado === 'esperando'
  useEffect(() => {
    void leer()
    const cada = esperando ? CADA_ESPERANDO_MS : CADA_MS
    const iv = setInterval(() => { if (esperando || tocaLeerAhora(cada, leidoEn.current)) void leer(esperando) }, cada)
    return () => clearInterval(iv)
  }, [leer, esperando, refrescar])

  const causa = causaParaDueno(diag)
  if (!causa) return null

  const entrar = async () => {
    setEnviando(true)
    try {
      const res = await fetch('/api/servidor/salud/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const json = await res.json().catch(() => null) as { login?: EstadoLogin } | null
      if (json?.login) setDiag(d => (d ? { ...d, login: json.login } : d))
    } finally { setEnviando(false) }
  }
  const login = diag?.login
  const nota = login?.estado === 'esperando' || login?.estado === 'fallo' ? login.mensaje : null

  return (
    <div role="alert" data-salud={causa.id} className="shrink-0 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2.5 text-[12px] text-rose-100">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="size-1.5 shrink-0 rounded-full bg-rose-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-rose-50">{causa.titulo}</p>
          <p className="text-rose-100/80">{nota ?? causa.detalle}</p>
        </div>
        {causa.accion === 'login_claude' && (
          <button
            type="button"
            onClick={entrar}
            disabled={enviando || esperando}
            className="shrink-0 rounded-lg border border-rose-300/40 px-3 py-1 font-medium text-rose-50 transition-colors hover:bg-rose-500/20 disabled:opacity-60"
          >
            {esperando ? tr('Esperando tu navegador…') : tr('Volver a entrar a Claude')}
          </button>
        )}
      </div>
    </div>
  )
}
