'use client'
import dynamic from 'next/dynamic'
import { useFuente } from '../datos'
import type { SeccionNegocio } from '../model'
import { rutaDe } from '../model'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { escucharPedido, EVENTO_ETAPA_NEGOCIO, LLAVE_ETAPA_NEGOCIO } from '@/shared/navigation/ir-a'
import { PanelEmbudo } from '@/features/negocio/PanelEmbudo'
import { ElPulso } from '@/features/negocio/ElPulso'
import { esEdicionCliente } from '@/lib/edicion'
import pv from '@/features/negocio/pulso.module.css'
import { ArrowLeft, BrainCircuit } from 'lucide-react'
import { CerebroVivo } from '@/features/sistema-nervioso/CerebroVivo'
import { LLAVE_CEREBRO_VIVO, LLAVE_PANEL_ANTERIOR, ponerAjuste, useAjuste } from '@/features/sistema-nervioso/ajustes'
import { PanelCerebro } from '@/features/panel-cerebro/PanelCerebro'
import { URL_EMBUDO, type RespuestaEmbudo } from '@/features/negocio/embudo'
import s from '../cabina.module.css'
import l from '@/features/rutinas/loops.module.css'
import { localeIntl, tr, trn } from '@/shared/i18n'

const MarkdownMessage = dynamic(() => import('@/features/chat/components/MarkdownMessage').then(m => m.MarkdownMessage), { loading: () => <p className={s.vacio}>…</p> })

export interface Fuente { etiqueta: string; ruta: string; titulo: string; titular: string; resumen: string; revisado: string | null; origenFecha: 'git' | 'local' | null; viejo: boolean; existe: boolean; texto?: string }
export interface Tarjeta { seccion: SeccionNegocio; titulo: string; fuentes: Fuente[]; lienzo?: { paginaId: string; nombre: string } }
export interface Datos { tarjetas: Tarjeta[]; indice: string; leidoEn: string }

export const urlNegocio = (texto?: boolean) => `/api/cabina/negocio${texto ? '?texto=1' : ''}`

function revision(f: Fuente) {
  if (!f.revisado) return tr('sin fecha de revisión')
  const d = new Date(f.revisado), dias = Math.floor((Date.now() - d.getTime()) / 86400_000)
  const fecha = d.toLocaleDateString(localeIntl(), { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' })
  return `${tr('revisado {fecha}', { fecha })}${dias > 0 ? ` · ${trn(dias, 'hace {n} día', 'hace {n} días')}` : ` · ${tr('hoy')}`}${f.origenFecha === 'local' ? ` ${tr('(sin commit)')}` : ''}`
}

/**
 * Tu negocio. Con ARBRAIN_PANEL_NEGOCIO=1 (prototipo del 4 nov 2026) la vista es «El pulso» (7 nov, features/negocio/ElPulso):
 * seis órganos con su número vivo, la Mente del comprador como órgano y el botón al lienzo del sistema nervioso. El libro ya
 * no se le muestra al dueño (Daniel, 7 nov: «el libro no debería verlo… luce aburrido»): su texto sigue en /api/cabina/negocio
 * para Levy. Las etapas y skills del embudo (PanelEmbudo) se abren desde el pie del pulso o cuando Habilidades pide una etapa.
 * Apagado, la API responde { activo: false } y la vista es el libro, igual que siempre.
 */
export function VistaNegocio({ seccion, grande }: { seccion?: SeccionNegocio; grande?: boolean }) {
  const lectura = useFuente<RespuestaEmbudo>(URL_EMBUDO), sistema = lectura.data
  const [parte, setParte] = useState<'pulso' | 'etapas'>(seccion === 'embudo' ? 'etapas' : 'pulso')
  const panelAnterior = useAjuste(LLAVE_PANEL_ANTERIOR)
  const cerebroVivo = useAjuste(LLAVE_CEREBRO_VIVO)
  // Habilidades › «Ver en tu negocio» pide una etapa: se ve en las etapas (PanelEmbudo toma el pedido y enfoca).
  useEffect(() => {
    try { if (localStorage.getItem(LLAVE_ETAPA_NEGOCIO)) setParte('etapas') } catch { /* sin almacenamiento */ }
    return escucharPedido(EVENTO_ETAPA_NEGOCIO, () => setParte('etapas'))
  }, [])
  // Mientras llega el interruptor no se asoma el libro (antes parpadeaba un instante antes del panel).
  if (!sistema && !lectura.error) return <div className={s.cargando} aria-busy="true">{tr('Abriendo tu negocio…')}</div>
  // En la edición del alumno no existe el libro del autor: apagado (ARBRAIN_PANEL_NEGOCIO=0), lo dice y ya.
  if (!sistema?.activo) return esEdicionCliente() ? <p className={s.aviso}>{tr('Tu negocio está apagado en esta instalación (ARBRAIN_PANEL_NEGOCIO=0).')}</p> : <LibroNegocio seccion={seccion} grande={grande} />
  // El panel del cerebro (30 nov 2026): en la instalación original, Tu negocio abre el negocio entero desde afuera (El pulso
  // y el lienzo completo, uno solo). El cerebro vivo queda como favorito detrás de su ajuste y El pulso de antes detrás del
  // suyo; El pulso se sigue abriendo cuando Levy pide una sección concreta (avatar, embudo, canal de Levy) o Habilidades
  // pide una etapa.
  if (!esEdicionCliente() && !panelAnterior && !seccion && parte === 'pulso') return cerebroVivo ? <CerebroVivo grande={grande} /> : <PanelCerebro grande={grande} />
  const alCerebro = !esEdicionCliente() && panelAnterior
    ? <button type="button" className={pv.volver} onClick={() => ponerAjuste(LLAVE_PANEL_ANTERIOR, false)} style={{ alignSelf: 'flex-start', marginBottom: 10 }} data-testid="volver-al-cerebro"><BrainCircuit size={14} aria-hidden />Volver al cerebro</button>
    : null
  if (parte === 'pulso') return <>{alCerebro}<ElPulso embudo={sistema.embudo} launchd={sistema.launchd} grande={grande} inicio={seccion === 'avatar' ? 'comprador' : seccion === 'canal-levy' ? 'canal-levy' : undefined} verEtapas={() => setParte('etapas')} /></>
  return <div className={l.loops}>
    <button type="button" className={pv.volver} onClick={() => setParte('pulso')} style={{ alignSelf: 'flex-start' }}><ArrowLeft size={14} aria-hidden />{tr('El pulso')}</button>
    <PanelEmbudo datos={sistema} grande={grande} />
  </div>
}

/** El libro del negocio: avatar, oferta, embudo y sistema, cada uno con su canónico y su fecha. */
function LibroNegocio({ seccion, grande }: { seccion?: SeccionNegocio; grande?: boolean }) {
  const { data, error } = useFuente<Datos>(urlNegocio(grande))
  if (!data) return <div className={s.cargando} aria-busy="true">{error ? <p className={s.aviso}>{error}</p> : tr('Abriendo el libro del negocio…')}</div>
  const orden = seccion ? [...data.tarjetas].sort((a, b) => Number(b.seccion === seccion) - Number(a.seccion === seccion)) : data.tarjetas
  return <div className={`${s.negocio} ${grande ? s.negocioGrande : ''}`}>
    {orden.map(t => <section key={t.seccion} className={`${s.tarjetaNegocio} ${t.seccion === seccion ? s.enfocada : ''}`} aria-label={t.titulo}>
      <h4>{t.titulo}</h4>
      {t.fuentes.map(f => <div key={f.ruta} className={s.fuenteNegocio}>
        {t.fuentes.length > 1 && <span className={s.etiquetaFuente}>{f.etiqueta}</span>}
        {!f.existe ? <p className={s.aviso}>{tr('Falta el documento ({ruta}).', { ruta: f.ruta })}</p> : <>
          {f.titular && <p className={s.titularNegocio}>{f.titular}</p>}
          <p className={s.resumenNegocio}>{f.resumen || f.titulo}</p>
          <p className={s.revision}>
            <span className={f.viejo ? s.viejo : ''}>{f.viejo ? `${tr('Por revisar')} · ` : ''}{revision(f)}</span>
            <code title={f.ruta}>{f.ruta.split('/').pop()}</code>
          </p>
          {grande && f.texto && <details className={s.canonico}><summary>{tr('Leer completo')}</summary><MarkdownMessage content={f.texto} /></details>}
        </>}
      </div>)}
      {t.lienzo && <p className={s.revision}>
        <Link className={s.accionSec} href={rutaDe({ destino: 'lienzo', paginaId: t.lienzo.paginaId })}>{tr('Mapa «{nombre}»', { nombre: t.lienzo.nombre })}</Link>
      </p>}
    </section>)}
    <p className={s.fuente}>{tr('Índice: {indice}. Cada tarjeta lee su documento al abrirse; «por revisar» = más de 21 días sin cambios.', { indice: data.indice })}</p>
  </div>
}

export function resumenNegocio(d: Datos | undefined) {
  if (!d) return null
  const viejos = d.tarjetas.flatMap(t => t.fuentes).filter(f => f.viejo).length
  return viejos ? trn(viejos, '{n} documento por revisar', '{n} documentos por revisar') : tr('todo revisado')
}
