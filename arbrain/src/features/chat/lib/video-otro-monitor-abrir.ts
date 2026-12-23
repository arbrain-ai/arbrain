'use client'
/**
 * «Ver en el otro monitor», parte que ejecuta (la que decide es video-otro-monitor.ts). Reutiliza lo que ya existe: la pestaña
 * `documento` del visor único, la tienda de pestañas, las ventanas desprendidas (`abrir_ventana`) y la medición de «Dónde abre Levy».
 * Nunca lanza: si algo falla, la pestaña queda en el panel de al lado del chat (o no se crea) y el enlace del chat sigue intacto.
 */
import { tr } from '@/shared/i18n'
import { usePanelAjustes } from '@/features/cabina/panel/panel-ajustes'
import { usePanelFijadas, ventanaPropia } from '@/features/cabina/panel/fijadas'
import { comprobarNativo, medirVentanas, mostrarPanel, sacarAVentanaNueva, useVentanas } from '@/features/cabina/panel/ventanas'
import { nombreVentana, PRINCIPAL, ventanaDe } from '@/features/cabina/panel/pestanas-fuera'
import { monitoresLogicos } from '@/features/editor/ventana'
import { inputVideo, planVideo } from './video-otro-monitor'

/** ok indica que hay una pestaña a la vista, incluso si hubo que usar el panel lateral. */
export interface Resultado { ok: boolean; texto: string }

/** Solo la copia del chat; se pausa después de encontrar o crear la pestaña. */
function videoEnChat(url: string): HTMLVideoElement | undefined {
  const abs = new URL(url, window.location.origin).href
  for (const v of Array.from(document.querySelectorAll<HTMLVideoElement>('.chat-area video'))) {
    if (v.currentSrc !== abs && v.src !== abs) continue
    return v
  }
  return undefined
}

export async function abrirVideoEnOtroMonitor(a: { ruta: string; nombre: string; url: string }): Promise<Resultado> {
  try {
    await comprobarNativo()
    if (!useVentanas.getState().nativo) return { ok: false, texto: tr('Esta versión de la app aún no abre ventanas aparte. El enlace sigue aquí.') }
    usePanelFijadas.getState().cargar()
    const propia = ventanaPropia()
    const [medidas, g] = await Promise.all([medirVentanas(), monitoresLogicos()])
    const plan = planVideo({
      ruta: a.ruta, pestanas: usePanelFijadas.getState().fijadas, propia, donde: usePanelAjustes.getState().ajustes.donde, medidas,
      monitores: g?.monitores ?? null, centro: g?.centro ?? null,
    })
    const video = videoEnChat(a.url)
    if (plan.tipo === 'traer') {
      video?.pause()
      mostrarPanel(plan.id)
      return { ok: true, texto: tr('Ya estaba abierto en {ventana}: lo traje al frente.', { ventana: nombreVentana(ventanaDe(usePanelFijadas.getState().enVentana, plan.id)) }) }
    }
    const tiempo = video?.currentTime
    const destino = plan.tipo === 'ventana' ? plan.ventana : PRINCIPAL
    const id = usePanelFijadas.getState().fijar(`mano-video-${Date.now().toString(36)}`, inputVideo(a.ruta, a.nombre, tiempo), true, { ventana: destino })
    if (!id) return { ok: false, texto: tr('No se pudo abrir en el otro monitor. El enlace sigue aquí.') }
    video?.pause()
    if (plan.tipo === 'nueva') {
      // sacarAVentanaNueva ya devuelve la pestaña a su origen (el panel de al lado) si la app no abre la ventana.
      const ok = await sacarAVentanaNueva(id, plan.punto, plan.tamano)
      mostrarPanel(id)
      return ok
        ? { ok: true, texto: tr('Abierto en una ventana nueva, en el otro monitor.') }
        : { ok: true, texto: tr('No se pudo abrir la ventana en el otro monitor: lo dejé en el panel de al lado.') }
    }
    mostrarPanel(id)
    const real = ventanaDe(usePanelFijadas.getState().enVentana, id)
    if (plan.tipo === 'aqui') {
      return { ok: true, texto: plan.motivo === 'un-monitor' ? tr('Solo hay un monitor: lo dejé en el panel de al lado del chat.') : tr('No pude leer los monitores: lo dejé en el panel de al lado del chat.') }
    }
    return real === destino
      ? { ok: true, texto: tr('Abierto en {ventana}.', { ventana: nombreVentana(real) }) }
      : { ok: true, texto: tr('No llegó a {ventana}: quedó en {real}.', { ventana: nombreVentana(destino), real: nombreVentana(real) }) }
  } catch {
    return { ok: false, texto: tr('No se pudo abrir en el otro monitor. El enlace sigue aquí.') }
  }
}
