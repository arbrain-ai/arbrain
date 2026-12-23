'use client'
/**
 * El rastro de la ficha (21 dic 2026): lo que el agente HIZO, como el «Trabajó 12 min · 34 pasos» del chat. Plegado por
 * defecto; al abrirlo, sus herramientas públicas en orden, agrupadas por intención, con estado y tiempo si el CLI lo
 * mandó. Lee la misma bitácora que «Ver su actividad técnica» (`/api/cabina/actividad?agente=<id>`: el servidor resuelve
 * el archivo por el id del registro, nunca por una ruta del cliente). No pinta comandos, rutas, salidas ni razonamiento:
 * eso sigue detrás del control técnico. Solo sondea mientras está abierto.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, CircleAlert, Check, MessageSquareText } from 'lucide-react'
import { aplicar, duracion, urlActividad, vacia, type Actividad, type Lectura } from './actividad-modelo'
import { pasosDe, rastroFicha, type PasoRastro } from './ficha-modelo'
import f from './ficha-agente.module.css'
import s from './panel.module.css'
import { tr, trn } from '@/shared/i18n'

const VIVO_MS = 2000, QUIETO_MS = 8000

function useActividad(agente: number, activo: boolean) {
  const [act, setAct] = useState<Actividad>(vacia)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef(act); ref.current = act
  useEffect(() => {
    if (!activo) return
    let vivo = true, t: ReturnType<typeof setTimeout> | undefined
    const ciclo = async () => {
      if (!vivo) return
      if (document.visibilityState === 'visible') {
        try {
          const r = await fetch(urlActividad(agente, ref.current), { cache: 'no-store' })
          const j = await r.json() as Lectura & { error?: string }
          if (!vivo) return
          if (!r.ok) setError(tr('No se pudo leer su actividad.'))
          else { setError(null); setAct(prev => aplicar(prev, j)) }
        } catch { if (vivo) setError(tr('Sin conexión con el Studio.')) }
      }
      if (vivo) t = setTimeout(ciclo, ref.current.corriendo ? VIVO_MS : QUIETO_MS)
    }
    void ciclo()
    return () => { vivo = false; clearTimeout(t) }
  }, [agente, activo])
  return { act, error, cargando: act.offset == null && !error }
}


function Renglon({ p }: { p: PasoRastro }) {
  // Lo que corre lleva el mismo punto ámbar que respira en la cabecera; nada gira ni destella.
  const Icono = p.tipo === 'avance' ? MessageSquareText : p.estado === 'error' ? CircleAlert : Check
  return <li className={f.rastroPaso} data-tipo={p.tipo} data-estado={p.estado}>
    {p.estado === 'corriendo' ? <i className={`${s.puntoVivo} ${f.rastroPunto}`} aria-hidden /> : <Icono size={13} aria-hidden />}
    <span>{p.tipo === 'avance' ? <><b>{tr('Dijo')}</b> {p.texto}</> : p.texto}</span>
    {p.seg != null && p.seg >= 1 && <small>{duracion(p.seg)}</small>}
  </li>
}

export function RastroFicha({ agente }: { agente: number }) {
  const [abierto, setAbierto] = useState(false)
  const id = useId()
  const { act, error, cargando } = useActividad(agente, abierto)
  const pasos = rastroFicha(act)
  const n = pasosDe(pasos, act)
  // El tiempo y el estado ya están arriba. Al plegar se conserva la última
  // cuenta conocida sin sondear una bitácora cerrada.
  const resumen = [tr('Paso a paso'), n ? trn(n, '{n} paso', '{n} pasos') : null].filter(Boolean).join(' · ')
  return <section data-ficha-rastro>
    <button type="button" className={f.pliegue} aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto(x => !x)} data-ficha-abrir-rastro>
      <ChevronRight size={13} aria-hidden /><span className={f.rastroResumen}>{resumen}</span>
    </button>
    {abierto && <div id={id} className={f.rastro} role="region" aria-label={tr('Lo que hizo, paso a paso')}>
      {cargando && <p className={f.nota}>{tr('Leyendo lo que hizo…')}</p>}
      {!cargando && !pasos.length && !error && <p className={f.nota}>{tr('Todavía no hay pasos públicos en su bitácora.')}</p>}
      {act.recortado && <p className={f.nota}>{tr('Sus pasos más recientes. Lo anterior sigue en su bitácora.')}</p>}
      {pasos.length > 0 && <ol className={f.rastroLista}>{pasos.map(p => <Renglon key={p.clave} p={p} />)}</ol>}
      {error && <p className={f.nota} data-error>{error}</p>}
    </div>}
  </section>
}
