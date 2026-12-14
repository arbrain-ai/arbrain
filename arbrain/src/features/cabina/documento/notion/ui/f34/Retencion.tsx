'use client'
/**
 * Retención sobre el guion (fase 4, 7 dic 2026): con el id del video (o `video:` del frontmatter) trae la curva
 * (`/api/cabina/guion/retencion`) y el transcript (`/api/cabina/guion/transcript`), alinea los párrafos de la voz del
 * dueño con lo dicho (`alinear`) y pinta en el margen de cada párrafo una barra con la retención al entrar y al salir,
 * de color por la caída por minuto. Si el backend dice «sin dato», se dice «sin dato»: nunca se inventa una curva.
 */
import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { Decoration } from '@tiptap/pm/view'
import { Activity, X } from 'lucide-react'
import { localeIntl, tr } from '@/shared/i18n'
import { textoLimpio } from '../../../limpio'
import { leerPropiedades } from '../../frontmatter-props'
import { alinear, type Segmento } from '../../guion/alinear'
import { bloquesDe, ponerCapa, textoDe } from './capas'
import { emparejarParrafos, idVideo, mmss, retencionPorParrafo, type PuntoRetencion, type RetencionParrafo } from './logica'
import s from './f34.module.css'

type Estado = { fase: 'pidiendo' } | { fase: 'leyendo' } | { fase: 'sin dato'; que: string } | { fase: 'error'; mensaje: string }
  | { fase: 'lista'; porBloque: Map<string, RetencionParrafo>; alineados: number; total: number; leidoEn: string; duracion: number }

const pct = (x: number) => `${Math.round(x * 100)} %`
const claveBloque = (mdId: string | null, i: number) => mdId ?? `#${i}`

async function json<T>(url: string): Promise<T | { error: string }> {
  const r = await fetch(url, { cache: 'no-store' })
  return await r.json().catch(() => ({ error: tr('Respuesta inválida ({estado}).', { estado: r.status }) })) as T | { error: string }
}

export function Retencion({ editor, texto, cerrar }: { editor: Editor | null; texto: string; cerrar: () => void }) {
  const delFrontmatter = useMemo(() => { const v = leerPropiedades(texto).find(p => p.clave === 'video'); return v ? idVideo(String(v.valor)) : null }, [texto])
  const [entrada, setEntrada] = useState(delFrontmatter ?? '')
  const [estado, setEstado] = useState<Estado>({ fase: 'pidiendo' })

  const cargar = async (id: string) => {
    if (!editor) return
    setEstado({ fase: 'leyendo' })
    try {
      const [ret, tra] = await Promise.all([
        json<{ puntos: PuntoRetencion[]; leidoEn: string }>(`/api/cabina/guion/retencion?video=${id}`),
        json<{ segmentos: Segmento[] }>(`/api/cabina/guion/transcript?video=${id}`),
      ])
      if ('error' in ret) { setEstado(ret.error === 'sin dato' ? { fase: 'sin dato', que: tr('No hay curva de retención de ese video.') } : { fase: 'error', mensaje: ret.error }); return }
      if ('error' in tra) { setEstado(tra.error === 'sin dato' ? { fase: 'sin dato', que: tr('No hay transcript de ese video para saber qué párrafo sonaba.') } : { fase: 'error', mensaje: tra.error }); return }
      const parrafos = textoLimpio(texto).split('\n\n').filter(Boolean)
      const alineados = alinear(parrafos, tra.segmentos)
      const duracion = Math.max(0, ...tra.segmentos.map(x => x.fin))
      const porParrafo = retencionPorParrafo(ret.puntos, duracion, alineados)
      const bloques = bloquesDe(editor.state.doc)
      const pares = emparejarParrafos(parrafos, bloques.map(b => (b.nodo.isTextblock ? textoDe(b.nodo) : '')))
      const porBloque = new Map<string, RetencionParrafo>()
      pares.forEach((j, k) => { const r = porParrafo[k]; if (j != null && r) porBloque.set(claveBloque(bloques[j].mdId, j), r) })
      setEstado({ fase: 'lista', porBloque, alineados: porParrafo.filter(Boolean).length, total: parrafos.length, leidoEn: ret.leidoEn, duracion })
    } catch (e) { setEstado({ fase: 'error', mensaje: e instanceof Error ? e.message : tr('No se pudo leer la retención.') }) }
  }

  useEffect(() => { if (delFrontmatter && estado.fase === 'pidiendo' && editor) void cargar(delFrontmatter) }, [delFrontmatter, editor])

  useEffect(() => {
    if (!editor) return
    if (estado.fase !== 'lista') { ponerCapa(editor, 'retencion', null); return }
    ponerCapa(editor, 'retencion', {
      construir: doc => bloquesDe(doc).flatMap(b => {
        const r = estado.porBloque.get(claveBloque(b.mdId, b.i))
        if (!r) return []
        return [Decoration.node(b.pos, b.pos + b.nodo.nodeSize, {
          class: s.ret, 'data-ret': r.color, 'data-etiqueta': `${pct(r.entra)} → ${pct(r.sale)}`,
          title: tr('{a}–{b}: entra {entra}, sale {sale} (cae {caida} pts)', { a: mmss(r.inicio), b: mmss(r.fin), entra: pct(r.entra), sale: pct(r.sale), caida: r.caida.toFixed(1) }),
        })]
      }),
    })
  }, [editor, estado])
  useEffect(() => () => ponerCapa(editor, 'retencion', null), [editor])

  const id = idVideo(entrada)
  return <div className={s.panel} data-retencion>
    <div className={s.panelCabeza}><Activity size={14} aria-hidden /><b>{tr('Retención sobre el guion')}</b>
      <button type="button" className={s.botonIcono} onClick={cerrar} aria-label={tr('Cerrar')}><X size={14} aria-hidden /></button></div>
    <form className={s.fila} onSubmit={ev => { ev.preventDefault(); if (id) void cargar(id) }}>
      <input className={s.propEntrada} value={entrada} onChange={ev => setEntrada(ev.target.value)} placeholder={tr('Id o enlace del video')} aria-label={tr('Video')} spellCheck={false} />
      <button type="submit" className={s.boton} disabled={!id || estado.fase === 'leyendo'}>{tr('Traer')}</button>
    </form>
    {estado.fase === 'leyendo' && <p className={s.vacio}>{tr('Leyendo la curva y el transcript…')}</p>}
    {estado.fase === 'sin dato' && <p className={s.sinDato} data-sin-dato>{tr('Sin dato')}: {estado.que}</p>}
    {estado.fase === 'error' && <p className={s.error} role="alert">{estado.mensaje}</p>}
    {estado.fase === 'lista' && <>
      <p className={s.nota}>{tr('{n} de {total} párrafos alineados · {dura} · curva leída {fecha}', {
        n: estado.alineados, total: estado.total, dura: mmss(estado.duracion),
        fecha: Number.isFinite(Date.parse(estado.leidoEn)) ? new Date(estado.leidoEn).toLocaleString(localeIntl(), { dateStyle: 'medium', timeStyle: 'short' }) : estado.leidoEn,
      })}</p>
      <p className={s.leyenda}>
        <span data-ret="buena">{tr('cae poco')}</span><span data-ret="media">{tr('cae')}</span><span data-ret="mala">{tr('cae mucho')}</span>
      </p>
    </>}
  </div>
}
