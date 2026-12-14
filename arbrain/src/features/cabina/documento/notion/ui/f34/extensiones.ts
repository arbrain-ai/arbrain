/**
 * Las extensiones de TipTap de las fases 3 y 4, listas para el editor (7 dic 2026). Van DESPUÉS de las del núcleo y de
 * la interfaz de la fase 2, en este orden: capas (enlaces, crítico, retención, ensayo pintan sobre ella) y plegado. El
 * buscador de `[[` no está aquí: es por instancia (`useBuscadorWikilinks().extension`).
 */
import { tr } from '@/shared/i18n'
import { extensionCapas } from './capas'
import { crearExtensionPlegado } from './plegado'
import s from './f34.module.css'

export const extensionPlegado = crearExtensionPlegado({ titulo: s.titulo, oculto: s.oculto, triangulo: s.triangulo },
  plegado => (plegado ? tr('Desplegar sección') : tr('Plegar sección')))

export const extensionesF34 = [extensionCapas, extensionPlegado]
