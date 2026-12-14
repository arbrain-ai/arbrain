'use client'
// «Ver tu cerebro › Campos» (6 dic 2026): la hoja de un campo. Clic en una neurona ancla = sus memorias, lo reciente
// primero; cada una abre su panel como en «Memorias» (NodePanel) y al cerrarlo vuelves aquí.
import { X } from 'lucide-react'
import { COLOR_ESTADO, LOBULO, type CampoModelo, type ModeloCampos } from '../campos/modelo'
import { TYPE_META } from '../types'
import { tr, trn } from '@/shared/i18n'
import c from './campos.module.css'

export function CampoPanel({ campo, modelo, onMemoria, onCampo, onClose }: {
  campo: CampoModelo
  modelo: ModeloCampos
  onMemoria: (id: string) => void
  onCampo: (id: string) => void
  onClose: () => void
}) {
  const color = COLOR_ESTADO[campo.campo.estado]
  const rama = modelo.ramas.find((r) => r.n === campo.campo.rama)
  const hermanos = modelo.lazos
    .filter((l) => l.a === campo.campo.id || l.b === campo.campo.id)
    .map((l) => ({ id: l.a === campo.campo.id ? l.b : l.a, peso: l.peso }))
    .slice(0, 6)
  return <div className={c.panel} style={{ ['--campo' as string]: color.hex }}>
    <header className={c.panelCabeza}>
      <div className={c.panelTitulo}>
        <span className={c.estado} data-estado={campo.campo.estado}><i aria-hidden />{tr(color.etiqueta)}</span>
        <h2>{campo.campo.nombre}</h2>
        {rama && <p className={c.rama}>{rama.pregunta} · {tr(LOBULO[rama.n]?.nombre ?? rama.disciplina)}</p>}
      </div>
      <button className={c.cerrar} onClick={onClose} aria-label={tr('Cerrar')} title={tr('Cerrar')}><X size={15} /></button>
    </header>
    <div className={c.panelCuerpo}>
      <p className={c.cifras}>
        <b>{campo.memorias.length}</b> {trn(campo.memorias.length, 'memoria lo alimenta', 'memorias lo alimentan')}
        {campo.recientes > 0 && <span className={c.reciente}> · {trn(campo.recientes, '{n} cambió en 48 h', '{n} cambiaron en 48 h')}</span>}
      </p>
      {campo.campo.nota && <blockquote className={c.nota}>{campo.campo.nota}</blockquote>}
      {hermanos.length > 0 && <div className={c.hermanos}>
        <span>{tr('Comparte memorias con')}</span>
        {hermanos.map((h) => {
          const o = modelo.porId.get(h.id)
          return o ? <button key={h.id} onClick={() => onCampo(h.id)} style={{ ['--campo' as string]: COLOR_ESTADO[o.campo.estado].hex }}>
            <i aria-hidden />{o.campo.nombre}<small>{h.peso}</small>
          </button> : null
        })}
      </div>}
      {campo.memorias.length === 0 && <p className={c.vacio}>{tr('Ninguna memoria habla todavía de este campo. Cuando una lo haga, se engancha sola.')}</p>}
      <ol className={c.lista}>
        {campo.memorias.map((m) => {
          const otro = m.campos.find((x) => x !== campo.campo.id)
          const otroNombre = otro ? modelo.porId.get(otro)?.campo.nombre : null
          return <li key={m.node.id}>
            <button onClick={() => onMemoria(m.node.id)} data-ahora={m.ahora || undefined}>
              <span className={c.punto} style={{ background: TYPE_META[m.node.type].color }} aria-hidden />
              <span className={c.memTitulo}>{m.node.title}</span>
              <span className={c.memMeta}>
                {tr(TYPE_META[m.node.type].label)}
                {m.node.date && <> · {m.node.date}</>}
                {otroNombre && <> · {tr('también {campo}', { campo: otroNombre })}</>}
                {m.ahora && <b> · {tr('cambió en 48 h')}</b>}
              </span>
            </button>
          </li>
        })}
      </ol>
    </div>
  </div>
}
