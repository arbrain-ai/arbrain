'use client'
/**
 * Propiedades del frontmatter arriba del documento, como en Notion (fase 3, 7 dic 2026): `clave · valor` con su tipo
 * (texto, número, fecha, lista, sí/no), editables en línea, y «Añadir propiedad». Nunca toca el cuerpo: cada cambio va por
 * `frontmatter-props` (reescribe solo la línea de esa clave) y sale entero por `onCambiar(frontmatterNuevo)`.
 * `frontmatter` es el bloque crudo con sus `---` ('' si no hay).
 */
import { useMemo, useState } from 'react'
import { Calendar, CheckSquare, Hash, List, Plus, Type, X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { leerPropiedades, ponerPropiedad, quitarPropiedad, renombrarPropiedad, type Propiedad, type TipoPropiedad, type ValorPropiedad } from '../../frontmatter-props'
import { valorDeEntrada, valorInicial } from './logica'
import s from './f34.module.css'

const ICONO: Record<TipoPropiedad, typeof Type> = { texto: Type, numero: Hash, fecha: Calendar, lista: List, booleano: CheckSquare }
const nombreTipo = (t: TipoPropiedad): string => ({ texto: tr('Texto'), numero: tr('Número'), fecha: tr('Fecha'), lista: tr('Lista'), booleano: tr('Sí / no') })[t]
const TIPOS: TipoPropiedad[] = ['texto', 'numero', 'fecha', 'lista', 'booleano']
const CLAVE_OK = /^[A-Za-z_][\w.-]*$/
const hoy = () => new Date().toISOString().slice(0, 10)

export function Propiedades({ frontmatter, onCambiar, soloLectura }: { frontmatter: string; onCambiar: (frontmatterNuevo: string) => void; soloLectura?: boolean }) {
  const props = useMemo(() => leerPropiedades(frontmatter), [frontmatter])
  const [nueva, setNueva] = useState<{ clave: string; tipo: TipoPropiedad } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const aplicar = (f: () => string) => {
    try { const r = f(); setError(null); if (r !== frontmatter) onCambiar(r) }
    catch (e) { setError(e instanceof Error ? e.message : tr('No se pudo cambiar la propiedad.')) }
  }
  const poner = (p: Propiedad, v: ValorPropiedad) => aplicar(() => ponerPropiedad(frontmatter, p.clave, v, p.tipo))
  const renombrar = (p: Propiedad, clave: string) => {
    const c = clave.trim()
    if (!c || c === p.clave) return
    if (!CLAVE_OK.test(c)) { setError(tr('Una clave lleva letras, números, «_», «-» o «.», y empieza con letra.')); return }
    if (props.some(x => x.clave === c)) { setError(tr('Ya hay una propiedad «{clave}».', { clave: c })); return }
    aplicar(() => renombrarPropiedad(frontmatter, p.clave, c))
  }
  const anadir = () => {
    if (!nueva) return
    const c = nueva.clave.trim()
    if (!CLAVE_OK.test(c)) { setError(tr('Una clave lleva letras, números, «_», «-» o «.», y empieza con letra.')); return }
    if (props.some(x => x.clave === c)) { setError(tr('Ya hay una propiedad «{clave}».', { clave: c })); return }
    aplicar(() => ponerPropiedad(frontmatter, c, valorInicial(nueva.tipo, hoy()), nueva.tipo))
    setNueva(null)
  }

  if (!props.length && soloLectura) return null
  return <section className={s.propiedades} data-propiedades aria-label={tr('Propiedades')}>
    {props.map(p => {
      const Icono = ICONO[p.tipo]
      return <div key={`${p.clave}:${p.linea}`} className={s.propFila} data-propiedad={p.clave}>
        <label className={s.propClave} title={nombreTipo(p.tipo)}>
          <Icono size={14} aria-hidden className={s.icono} />
          <input defaultValue={p.clave} disabled={soloLectura} aria-label={tr('Nombre de la propiedad')} spellCheck={false}
            onBlur={ev => renombrar(p, ev.currentTarget.value)} onKeyDown={ev => { if (ev.key === 'Enter') ev.currentTarget.blur() }} />
        </label>
        <div className={s.propValor}><Valor p={p} poner={v => poner(p, v)} soloLectura={soloLectura} /></div>
        {!soloLectura && <button type="button" className={s.propQuitar} aria-label={tr('Quitar la propiedad {clave}', { clave: p.clave })} title={tr('Quitar')}
          onClick={() => aplicar(() => quitarPropiedad(frontmatter, p.clave))}><X size={13} aria-hidden /></button>}
      </div>
    })}
    {!soloLectura && (nueva
      ? <div className={s.propFila} data-propiedad-nueva>
          <input className={s.propEntrada} autoFocus placeholder={tr('nombre')} value={nueva.clave} spellCheck={false} aria-label={tr('Nombre de la propiedad')}
            onChange={ev => setNueva({ ...nueva, clave: ev.target.value })} onKeyDown={ev => { if (ev.key === 'Enter') anadir(); if (ev.key === 'Escape') setNueva(null) }} />
          <select className={s.propEntrada} value={nueva.tipo} aria-label={tr('Tipo')} onChange={ev => setNueva({ ...nueva, tipo: ev.target.value as TipoPropiedad })}>
            {TIPOS.map(t => <option key={t} value={t}>{nombreTipo(t)}</option>)}
          </select>
          <span className={s.propAcciones}>
            <button type="button" className={s.boton} onClick={anadir} disabled={!nueva.clave.trim()}>{tr('Añadir')}</button>
            <button type="button" className={s.botonFantasma} onClick={() => setNueva(null)}>{tr('Cancelar')}</button>
          </span>
        </div>
      : <button type="button" className={s.propAnadir} onClick={() => { setNueva({ clave: '', tipo: 'texto' }); setError(null) }}><Plus size={14} aria-hidden />{tr('Añadir propiedad')}</button>)}
    {error && <p className={s.error} role="alert">{error}</p>}
  </section>
}

function Valor({ p, poner, soloLectura }: { p: Propiedad; poner: (v: ValorPropiedad) => void; soloLectura?: boolean }) {
  const confirmar = (texto: string) => {
    const v = valorDeEntrada(p.tipo, texto)
    if (v === null) return
    if (JSON.stringify(v) !== JSON.stringify(p.valor)) poner(v)
  }
  const alTeclear = (ev: React.KeyboardEvent<HTMLInputElement>) => { if (ev.key === 'Enter') ev.currentTarget.blur(); if (ev.key === 'Escape') { ev.currentTarget.value = String(p.valor); ev.currentTarget.blur() } }
  if (p.tipo === 'booleano') return <input type="checkbox" className={s.propCasilla} checked={p.valor === true} disabled={soloLectura} aria-label={p.clave} onChange={ev => poner(ev.target.checked)} />
  if (p.tipo === 'lista') return <Lista p={p} poner={poner} soloLectura={soloLectura} />
  const fechaCorta = p.tipo === 'fecha' && /^\d{4}-\d{2}-\d{2}$/.test(String(p.valor))
  return <input key={String(p.valor)} className={s.propEntrada} type={fechaCorta ? 'date' : p.tipo === 'numero' ? 'number' : 'text'} inputMode={p.tipo === 'numero' ? 'decimal' : undefined}
    defaultValue={String(p.valor)} disabled={soloLectura} aria-label={p.clave} placeholder={tr('Vacío')}
    onBlur={ev => confirmar(ev.currentTarget.value)} onKeyDown={alTeclear} onChange={fechaCorta ? ev => confirmar(ev.currentTarget.value) : undefined} />
}

function Lista({ p, poner, soloLectura }: { p: Propiedad; poner: (v: ValorPropiedad) => void; soloLectura?: boolean }) {
  const items = Array.isArray(p.valor) ? p.valor : []
  const [texto, setTexto] = useState('')
  const sumar = () => { const t = texto.trim(); if (t && !items.includes(t)) poner([...items, t]); setTexto('') }
  return <div className={s.chips}>
    {items.map(x => <span key={x} className={s.chip}>{x}{!soloLectura && <button type="button" aria-label={tr('Quitar {x}', { x })} onClick={() => poner(items.filter(y => y !== x))}><X size={11} aria-hidden /></button>}</span>)}
    {!soloLectura && <input className={s.chipEntrada} value={texto} placeholder={items.length ? '' : tr('Añadir…')} aria-label={tr('Añadir a {clave}', { clave: p.clave })}
      onChange={ev => setTexto(ev.target.value)} onBlur={sumar}
      onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ',') { ev.preventDefault(); sumar() } if (ev.key === 'Backspace' && !texto && items.length) poner(items.slice(0, -1)) }} />}
  </div>
}
