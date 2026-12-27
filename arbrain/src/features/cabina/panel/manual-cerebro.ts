'use client'
/**
 * El manual interactivo del cerebro del alumno (23 dic 2026): «Anatomía de un Cerebro Artificial», un HTML autocontenido que
 * viaja en su cerebro (`arbrain/cerebro/manuales/`), sin red ni datos suyos. Tres puertas al mismo archivo: el libro de
 * Ayuda al pie de la barra (AccionesBarra), su capítulo del recorrido (`mostrar: manual`) y Levy con `mostrar`, que además
 * lo enseña (`manuales/anatomia.md`). tests/edicion/manual-cerebro.test.ts vigila que las tres digan la misma ruta.
 */
import { abrirSeccion } from './Secciones'

export const RUTA_MANUAL_CEREBRO = 'arbrain/cerebro/manuales/anatomia.html'
/** El título del propio documento: está en español en las dos ediciones. */
export const TITULO_MANUAL_CEREBRO = 'Anatomía de un Cerebro Artificial'

/** Abre el manual como pestaña del panel, o trae al frente la que ya está. */
export const abrirManualCerebro = () => abrirSeccion({ vista: 'documento', ruta: RUTA_MANUAL_CEREBRO, titulo: TITULO_MANUAL_CEREBRO })
