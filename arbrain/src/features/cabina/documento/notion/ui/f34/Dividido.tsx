'use client'
/**
 * Pantalla dividida (fase 3, 7 dic 2026): el editor a la izquierda y, a la derecha, otro documento o un transcript (.md,
 * .srt, .txt: la vista existente `VistaDocumento`, importada tal cual) o la radiografía de un referente contra los 8
 * tiempos del guion. Con menos de 900 px el panel va abajo. El editor sigue siendo el mismo: esto solo lo envuelve.
 */
import { useRef, useState } from 'react'
import { Columns2, FileText, ScanLine, Search, X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { VistaDocumento } from '../../../../vistas/Documento'
import { buscarNotas, type NotaBuscada } from './Enlaces'
import { EXT_LADO } from './logica'
import { Radiografia } from './Radiografia'
import s from './f34.module.css'

export type LadoDerecho = { tipo: 'documento'; ruta: string | null } | { tipo: 'radiografia' }

export function Dividido({ children, lado, setLado, texto }: {
  children: React.ReactNode
  /** null = sin dividir. */
  lado: LadoDerecho | null
  setLado: (l: LadoDerecho | null) => void
  /** El .md del guion (la radiografía lo parte en sus tiempos). */
  texto: string
}) {
  // Siempre el mismo árbol (div › div › editor): abrir o cerrar el panel no vuelve a montar el editor (perdería deshacer y plegados).
  return <div className={lado ? s.dividido : s.sinDividir} data-dividido={lado ? '' : undefined}>
    <div className={lado ? s.divIzq : s.sinDividir}>{children}</div>
    {lado && <aside className={s.divDer} aria-label={tr('Panel de referencia')}>
      <div className={s.divBarra}>
        <button type="button" className={s.pestana} aria-pressed={lado.tipo === 'documento'} onClick={() => setLado({ tipo: 'documento', ruta: lado.tipo === 'documento' ? lado.ruta : null })}>
          <FileText size={13} aria-hidden />{tr('Documento')}
        </button>
        <button type="button" className={s.pestana} aria-pressed={lado.tipo === 'radiografia'} onClick={() => setLado({ tipo: 'radiografia' })} data-dividido-radiografia>
          <ScanLine size={13} aria-hidden />{tr('Referente')}
        </button>
        <button type="button" className={s.botonIcono} onClick={() => setLado(null)} aria-label={tr('Cerrar el panel')}><X size={14} aria-hidden /></button>
      </div>
      <div className={s.divCuerpo}>
        {lado.tipo === 'radiografia'
          ? <Radiografia texto={texto} />
          : lado.ruta
            ? <div className={s.divDoc}>
                <p className={s.divRuta}><span title={lado.ruta}>{lado.ruta.split('/').pop()}</span>
                  <button type="button" className={s.botonFantasma} onClick={() => setLado({ tipo: 'documento', ruta: null })}>{tr('Cambiar')}</button></p>
                <VistaDocumento input={{ vista: 'documento', ruta: lado.ruta }} />
              </div>
            : <ElegirNota alElegir={n => setLado({ tipo: 'documento', ruta: n.ruta })} />}
      </div>
    </aside>}
  </div>
}

/** Botón para la barra: abre o cierra la división. */
export function BotonDividir({ lado, setLado, className }: { lado: LadoDerecho | null; setLado: (l: LadoDerecho | null) => void; className?: string }) {
  return <button type="button" className={className ?? s.botonBarra} aria-pressed={!!lado} onClick={() => setLado(lado ? null : { tipo: 'documento', ruta: null })} data-dividir title={tr('Pantalla dividida')}>
    <Columns2 size={13} aria-hidden /><span className={s.textoBarra}>{tr('Dividir')}</span>
  </button>
}

function ElegirNota({ alElegir }: { alElegir: (n: NotaBuscada) => void }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<NotaBuscada[] | null>(null)
  const turno = useRef(0)
  const buscar = async (t: string) => {
    setQ(t)
    const n = ++turno.current   // solo cuenta la última búsqueda (las respuestas pueden llegar en desorden)
    const r = t.trim().length >= 2 ? await buscarNotas(t, EXT_LADO) : null
    if (n === turno.current) setRes(r)
  }
  return <div className={s.elegir}>
    <label className={s.buscarCaja}><Search size={14} aria-hidden className={s.icono} />
      <input autoFocus value={q} placeholder={tr('Busca una nota o un transcript para tenerlo al lado')} aria-label={tr('Buscar nota')} onChange={ev => void buscar(ev.target.value)} />
    </label>
    {res && (res.length ? <ul className={s.lista}>{res.map(n => <li key={n.ruta}><button type="button" className={s.opcion} onClick={() => alElegir(n)} title={n.ruta}>
      <FileText size={15} aria-hidden className={s.icono} /><span className={s.opcionTexto}><b>{n.nombre}</b><small>{n.ruta.split('/').slice(-3, -1).join('/')}</small></span>
    </button></li>)}</ul> : <p className={s.vacio}>{tr('Ninguna nota con ese nombre')}</p>)}
  </div>
}
