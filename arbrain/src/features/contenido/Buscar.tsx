'use client'
/**
 * Buscar un canal (24 nov 2026). El dueño: «me encantaría un buscador para poder buscar cualquier canal desde esta
 * interfaz… ahora que tengo YouTube bloqueado». CUALQUIER canal de YouTube, no solo su universo: se escribe el nombre,
 * el @usuario o se pega el enlace; cada resultado abre la MISMA ficha de canal del cuartel (sus últimos largos con
 * vistas, fecha, duración y ×N sobre lo normal de su canal), y cada video se ve en la sala, se guarda o va a «ver
 * después» como cualquier otro. Los de su universo salen de la base; los demás se traen en vivo (`cu_buscar.py`).
 * Buscar por nombre gasta 100 unidades de cuota de YouTube; por @usuario o enlace, 1. Lo ya buscado no gasta: caché.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Loader2, Search, X } from 'lucide-react'
import { compacto, NOMBRE_CAPA } from './modelo'
import { useCuartel, Vacio } from './piezas'
import { recordarBusqueda, textoValido } from './buscar-modelo'
import type { CanalEncontrado, ResultadoBusqueda } from './tipos'
import s from './cuartel.module.css'

const LLAVE = 'contenido:busquedas'

export function Buscar() {
  const { irCanal } = useCuartel()
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<{ leyendo?: boolean; error?: string | null; r?: ResultadoBusqueda | null }>({})
  const [recientes, setRecientes] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { try { setRecientes(JSON.parse(localStorage.getItem(LLAVE) ?? '[]').filter((x: unknown) => typeof x === 'string').slice(0, 6)) } catch { /* sin almacenamiento */ } }, [])
  useEffect(() => { input.current?.focus() }, [])

  const buscar = useCallback(async (q: string) => {
    const t = textoValido(q)
    if (!t) { setEstado({ error: 'Escribe al menos dos letras del canal.' }); return }
    setTexto(t)
    setEstado({ leyendo: true })
    try {
      const r = await fetch(`/api/contenido/buscar-canal?q=${encodeURIComponent(t)}`, { cache: 'no-store', signal: AbortSignal.timeout(40000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error((j as { error?: string }).error ?? `El Studio respondió ${r.status}.`)
      const res = j as ResultadoBusqueda
      setEstado({ r: res })
      setRecientes(xs => { const n = recordarBusqueda(xs, t); try { localStorage.setItem(LLAVE, JSON.stringify(n)) } catch { /* */ } return n })
      // Un @usuario o un enlace es UN canal: se abre directo.
      if (res.tipo !== 'nombre' && res.canales.length === 1) irCanal(res.canales[0].channel_id)
    } catch (e) {
      const m = (e as Error).message
      setEstado({ error: /abort|timed? ?out/i.test(m) ? 'YouTube tardó demasiado. Intenta de nuevo.' : /load failed|failed to fetch/i.test(m) ? 'Sin conexión con el Studio.' : m })
    }
  }, [irCanal])

  const { r } = estado
  return <div className={s.buscarCanal} data-testid="buscar-canal">
    <form className={s.barraFiltro} onSubmit={e => { e.preventDefault(); void buscar(texto) }} role="search">
      <div className={s.filtroCampo} onClick={() => input.current?.focus()}>
        <Search size={15} aria-hidden />
        <input ref={input} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Busca cualquier canal: nombre, @usuario o enlace"
          aria-label="Buscar un canal de YouTube" data-testid="buscar-campo" enterKeyHint="search" autoComplete="off" spellCheck={false} />
        {texto && !estado.leyendo && <button type="button" className={s.filtroLimpiar} onClick={e => { e.stopPropagation(); setTexto(''); setEstado({}); input.current?.focus() }} aria-label="Borrar"><X size={13} /></button>}
        <button type="submit" className={s.buscarIr} disabled={estado.leyendo || !textoValido(texto)} data-testid="buscar-ir">
          {estado.leyendo ? <Loader2 size={14} className={s.gira} /> : <ArrowRight size={14} />} Buscar</button>
      </div>
      {!r && !estado.leyendo && recientes.length > 0 && <p className={s.buscarRecientes}>Hace poco: {recientes.map(q =>
        <button key={q} type="button" onClick={() => void buscar(q)}>{q}</button>)}</p>}
    </form>

    {estado.error && <p className={s.avisoChico} role="alert">{estado.error}</p>}
    {estado.leyendo && <p className={s.pensando}><Loader2 size={13} className={s.gira} /> Buscando en YouTube…</p>}
    {r && <section className={s.bloque}>
      <header className={s.bloqueCabeza}>
        <h3><Search size={14} /> Canales <b className={s.cuenta}>{r.canales.length}</b></h3>
        <small>{r.canales.length ? 'Toca uno para ver sus videos aquí, sin abrir YouTube.' : ''}</small>
      </header>
      {r.canales.length ? <ul className={s.buscarLista} data-testid="buscar-resultados">{r.canales.map((c, i) => <Resultado key={c.channel_id} c={c} i={i} abrir={() => irCanal(c.channel_id)} />)}</ul>
        : <Vacio>YouTube no encontró un canal con «{r.q}». Prueba con su @usuario o pega el enlace de su canal.</Vacio>}
    </section>}
    {!r && !estado.leyendo && !estado.error && <Vacio>Escribe el nombre de un canal, su @usuario o pega el enlace. Lo ves aquí con sus videos recientes y cuánto rinde cada uno sobre lo normal de su canal.</Vacio>}
  </div>
}

function Resultado({ c, i, abrir }: { c: CanalEncontrado; i: number; abrir: () => void }) {
  return <li className="mov-entra" style={{ ['--i' as string]: Math.min(i, 14) }}>
    <button type="button" className={s.buscarCanalFila} onClick={abrir} data-capa={c.en_universo ? c.capa : undefined} data-testid="buscar-resultado" title={`Ver el canal de ${c.nombre}`}>
      {c.miniatura_url ? <img src={c.miniatura_url} alt="" loading="lazy" /> : <i aria-hidden>{c.nombre.slice(0, 1)}</i>}
      <span className={s.buscarCanalTexto}>
        <b>{c.nombre}{c.en_universo && <em className={s.buscarSello}>{NOMBRE_CAPA[c.capa] ?? 'en tu universo'}</em>}</b>
        <small>{[c.handle, c.suscriptores != null ? `${compacto(c.suscriptores)} suscriptores` : 'suscriptores ocultos', c.videos_totales != null ? `${compacto(c.videos_totales)} videos` : null].filter(Boolean).join(' · ')}</small>
        {c.descripcion ? <small className={s.buscarDescripcion}>{c.descripcion}</small> : null}
      </span>
      <ArrowRight size={15} aria-hidden className={s.buscarFlecha} />
    </button>
  </li>
}
