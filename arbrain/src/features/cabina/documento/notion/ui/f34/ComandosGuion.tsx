'use client'
/**
 * Comandos del guion en el menú «/» (fase 4, 7 dic 2026), aparte del catálogo de bloques del núcleo:
 *  · `/cita`: busca una frase textual en el diario y las estrellas (`GET /api/cabina/guion/cita?q=`) e inserta
 *    `> «frase» · fuente (fecha)`. Nunca parafrasea: la frase llega del servidor tal cual.
 *  · `/dato`: elige una consulta del BI y su ventana (`GET /api/bi` da el catálogo) y trae el valor
 *    (`GET /api/cabina/guion/dato`). Inserta «valor unidad (ventana, fecha)»; si el servidor dice «sin dato», NO inserta
 *    nada y lo dice.
 * El menú «/» pide `comandosGuion(consulta)` y, al elegir, abre `<DialogoGuion tipo editor insertarMd cerrar />`. La
 * selección del editor se conserva mientras el diálogo está abierto: lo insertado cae donde estaba el «/».
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { BarChart3, Quote, Search, X } from 'lucide-react'
import { localeIntl, tr } from '@/shared/i18n'
import { esEdicionCliente } from '@/lib/edicion'
import { filtrarComandosGuion, mdCita, textoDato, type IdComandoGuion } from './logica'
import s from './f34.module.css'

export interface ComandoGuion { id: IdComandoGuion; nombre: string; ayuda: string; Icono: typeof Quote }

const comando = (id: IdComandoGuion): ComandoGuion => id === 'cita'
  ? { id, nombre: tr('Cita textual'), ayuda: tr('Una frase tuya, tal cual, con su fuente'), Icono: Quote }
  : { id, nombre: tr('Dato del negocio'), ayuda: tr('Un valor medido, con su fecha'), Icono: BarChart3 }

/** Los comandos del guion que casan con lo escrito tras «/» (para sumarlos al final del menú). En la edición cliente no
 *  hay ninguno (v0.2.32): `/api/cabina/guion/*` no viaja abierto (cita busca con `rg` en el diario del autor; dato, en su BI). */
export const comandosGuion = (consulta: string, cliente = esEdicionCliente()): ComandoGuion[] => cliente ? [] : filtrarComandosGuion(consulta).map(comando)

interface Cita { texto: string; fuente: string; fecha: string | null }
interface ConsultaBI { id: string; nombre: string; que: string; ventanas: number[]; conectada?: boolean }
interface Dato { valor: number; unidad: string; moneda?: string; como: 'total' | 'ultimo'; ventana: number; consulta: string; fuente: string; fecha: string }

export function DialogoGuion({ tipo, editor, insertarMd, cerrar }: {
  tipo: IdComandoGuion
  editor: Editor
  /** Inserta un trozo de .md donde está el cursor (en EditorNotion: `insertarNodos(editor, nucleo.fragmento(md, opciones))`). */
  insertarMd: (md: string) => void
  cerrar: () => void
}) {
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); cerrar() } }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [cerrar])
  const c = comando(tipo)
  return createPortal(<div className={s.hojaFondo} onPointerDown={ev => { if (ev.target === ev.currentTarget) cerrar() }}>
    <div className={`${s.hojaInferior} ${s.dialogo}`} role="dialog" aria-label={c.nombre} data-dialogo-guion={tipo}>
      <div className={s.hojaCabeza}><c.Icono size={15} aria-hidden className={s.icono} /><b>{c.nombre}</b>
        <button type="button" className={s.botonIcono} onClick={cerrar} aria-label={tr('Cerrar')}><X size={15} aria-hidden /></button></div>
      {tipo === 'cita'
        ? <BuscarCita alElegir={x => { insertarMd(mdCita(x.texto, x.fuente, x.fecha)); cerrar() }} />
        : <ElegirDato alTraer={t => { editor.chain().focus().insertContent(t).run(); cerrar() }} />}
    </div>
  </div>, document.body)
}

function BuscarCita({ alElegir }: { alElegir: (c: Cita) => void }) {
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState<{ citas: Cita[] } | { error: string } | 'buscando' | null>(null)
  const turno = useRef(0)
  useEffect(() => {
    const t = q.trim()
    if (t.length < 3) { setEstado(null); return }
    const n = ++turno.current
    const id = setTimeout(async () => {
      setEstado('buscando')
      try {
        const r = await fetch(`/api/cabina/guion/cita?q=${encodeURIComponent(t.slice(0, 200))}`, { cache: 'no-store' })
        const b = await r.json().catch(() => ({})) as { citas?: Cita[]; error?: string }
        if (n !== turno.current) return
        if (r.status === 423) setEstado({ error: tr('En directo el diario no se muestra.') })
        else if (!r.ok || !Array.isArray(b.citas)) setEstado({ error: b.error ?? tr('No se pudo buscar ({estado}).', { estado: r.status }) })
        else setEstado({ citas: b.citas })
      } catch { if (n === turno.current) setEstado({ error: tr('No se pudo buscar.') }) }
    }, 300)
    return () => clearTimeout(id)
  }, [q])
  return <div className={s.elegir}>
    <label className={s.buscarCaja}><Search size={14} aria-hidden className={s.icono} />
      <input autoFocus value={q} onChange={ev => setQ(ev.target.value)} placeholder={tr('Palabras de la frase (3 o más letras)')} aria-label={tr('Buscar la frase')} maxLength={200} />
    </label>
    {estado === 'buscando' && <p className={s.vacio}>{tr('Buscando en el diario y las estrellas…')}</p>}
    {estado && typeof estado === 'object' && 'error' in estado && <p className={s.error} role="alert">{estado.error}</p>}
    {estado && typeof estado === 'object' && 'citas' in estado && (estado.citas.length
      ? <ul className={s.lista}>{estado.citas.map(x => <li key={`${x.fuente}:${x.texto}`}>
          <button type="button" className={s.opcion} onClick={() => alElegir(x)} title={x.fuente}>
            <span className={s.opcionTexto}><span className={s.citaTexto}>«{x.texto}»</span><small>{x.fuente}{x.fecha ? ` · ${x.fecha.slice(0, 10)}` : ''}</small></span>
          </button></li>)}</ul>
      : <p className={s.sinDato}>{tr('Sin dato: no encontré esa frase textual. No se insertó nada.')}</p>)}
  </div>
}

function ElegirDato({ alTraer }: { alTraer: (texto: string) => void }) {
  const [catalogo, setCatalogo] = useState<ConsultaBI[] | 'apagado' | null>(null)
  const [q, setQ] = useState('')
  const [elegida, setElegida] = useState<ConsultaBI | null>(null)
  const [ventana, setVentana] = useState(30)
  const [estado, setEstado] = useState<'trayendo' | { aviso: string; error?: boolean } | null>(null)

  useEffect(() => {
    let vivo = true
    fetch('/api/bi', { cache: 'no-store' }).then(r => r.json()).then((b: { activo?: boolean; catalogo?: ConsultaBI[] }) => {
      if (!vivo) return
      setCatalogo(b.activo === false || !Array.isArray(b.catalogo) ? 'apagado' : b.catalogo.filter(c => c.conectada !== false))
    }).catch(() => { if (vivo) setCatalogo('apagado') })
    return () => { vivo = false }
  }, [])

  const lista = useMemo(() => {
    if (!Array.isArray(catalogo)) return []
    const t = q.trim().toLowerCase()
    return t ? catalogo.filter(c => `${c.nombre} ${c.que} ${c.id}`.toLowerCase().includes(t)) : catalogo
  }, [catalogo, q])

  const traer = async (c: ConsultaBI, v: number) => {
    setEstado('trayendo')
    try {
      const r = await fetch(`/api/cabina/guion/dato?id=${encodeURIComponent(c.id)}&ventana=${v}`, { cache: 'no-store' })
      const b = await r.json().catch(() => ({ error: 'sin dato' })) as Dato | { error: string }
      if (r.status === 423) { setEstado({ aviso: tr('En directo las cifras de dinero no se muestran. No se insertó nada.') }); return }
      if ('error' in b) { setEstado({ aviso: b.error === 'sin dato' ? tr('Sin dato: esa consulta no tiene días medidos en esa ventana. No se insertó nada.') : b.error, error: b.error !== 'sin dato' }); return }
      alTraer(textoDato(b, localeIntl()))
    } catch { setEstado({ aviso: tr('No se pudo traer el dato. No se insertó nada.'), error: true }) }
  }

  if (catalogo === null) return <p className={s.vacio}>{tr('Cargando las consultas del negocio…')}</p>
  if (catalogo === 'apagado') return <p className={s.sinDato}>{tr('Sin dato: el panel del negocio no está encendido aquí. No se insertó nada.')}</p>
  return <div className={s.elegir}>
    {!elegida && <>
      <label className={s.buscarCaja}><Search size={14} aria-hidden className={s.icono} />
        <input autoFocus value={q} onChange={ev => setQ(ev.target.value)} placeholder={tr('Qué cifra (ventas, altas, vistas…)')} aria-label={tr('Buscar la consulta')} />
      </label>
      {lista.length
        ? <ul className={s.lista}>{lista.slice(0, 30).map(c => <li key={c.id}><button type="button" className={s.opcion}
            onClick={() => { setElegida(c); setEstado(null); setVentana(c.ventanas.includes(30) ? 30 : c.ventanas[0] ?? 30) }}>
            <span className={s.opcionTexto}><b>{c.nombre}</b><small>{c.que}</small></span></button></li>)}</ul>
        : <p className={s.vacio}>{tr('Ninguna consulta con ese nombre')}</p>}
    </>}
    {elegida && <>
      <p className={s.nota}><b>{elegida.nombre}</b> · {elegida.que}</p>
      <div className={s.fila} role="group" aria-label={tr('Ventana')}>
        {elegida.ventanas.map(v => <button key={v} type="button" className={s.pestana} aria-pressed={v === ventana} onClick={() => setVentana(v)}>{tr('{n} días', { n: v })}</button>)}
      </div>
      <div className={s.fila}>
        <button type="button" className={s.boton} disabled={estado === 'trayendo'} onClick={() => void traer(elegida, ventana)} data-dato-insertar>{tr('Insertar el dato')}</button>
        <button type="button" className={s.botonFantasma} onClick={() => { setElegida(null); setEstado(null) }}>{tr('Otra consulta')}</button>
      </div>
      {estado === 'trayendo' && <p className={s.vacio}>{tr('Leyendo el dato…')}</p>}
      {estado && typeof estado === 'object' && <p className={estado.error ? s.error : s.sinDato} role="status" data-sin-dato>{estado.aviso}</p>}
    </>}
  </div>
}
