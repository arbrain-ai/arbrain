'use client'
/**
 * La píldora junto a «Levy» en el encabezado del chat (4 oct 2026; simplificada el 5 oct, Daniel: «súper simple»).
 *   · Cuenta la actividad de la conversación abierta, sus evaluaciones y las
 *     tareas internas de sus turnos. Punto ámbar que respira (solo opacidad, 21 dic 2026) mientras alguno trabaja. Clic: Taller › Agentes.
 *   · Las decisiones de la bandeja («N te esperan») ya NO van aquí (4 nov 2026, 19:31, Daniel: «quita eso de 5 te esperan… debería solo
 *     aparecer en la vista de mi hoy»): un número, un solo lugar, la línea de la tarjeta HOY del Día. El push lleva a ella.
 *   · Las preguntas de los subagentes tampoco: las contesta Levy y, si la decisión es del dueño, se la pregunta en el chat (23 dic
 *     2026). Su estado se ve en Taller › Agentes. Los avisos que piden un sí/no viven en la campana (3 dic 2026).
 * Reemplaza la fila de píldoras que vivía sobre el cuerpo del panel. Misma fuente que el panel (`urlPanel`, una sola
 * lectura compartida por URL en datos.ts), cero fuentes nuevas. Sin nada que decir no pinta nada.
 */
import { useConversacionActiva } from '../conversaciones'
import { trabajosDelHilo } from '../origen-trabajos'
import { usePendientes } from './pendientes'
import { abrirCasa } from './Secciones'
import { pedirSegmentoTaller } from './taller-segmento'
import s from './panel.module.css'
import { actividadTaller, cuentas } from '../tablero-modelo'
import { tr, trn } from '@/shared/i18n'

/** Lleva a Taller › Agentes. Antes solo escribía el recuerdo del segmento: con el Taller ya abierto en otra pestaña (Máquina)
 *  no pasaba nada (15 oct 2026). Ahora cambia el segmento vivo, aquí y en la ventana que tenga el Taller, y luego lo abre. */
function irAAgentes() {
  pedirSegmentoTaller('terminales')
  abrirCasa('taller')
}

export function AgentesTrabajando({ compacta = false }: { compacta?: boolean }) {
  const { trabajos } = usePendientes()
  const activa = useConversacionActiva()
  const datos = trabajos.data && trabajosDelHilo(trabajos.data, activa)
  const { actual: tablero } = actividadTaller(datos)
  const n = cuentas(tablero).trabajando
  // Los cierres y las preguntas se consultan en el Taller. Aquí solo cuenta el trabajo.
  const evaluaciones = tablero.trabajando.length - n
  const cantidad = n + evaluaciones
  if (!cantidad) return null

  const produccion = n ? trn(n, '{n} subagente trabajando', '{n} subagentes trabajando')
    : ''
  const revision = evaluaciones ? trn(evaluaciones, '{n} evaluación', '{n} evaluaciones') : ''
  const actividad = [produccion, revision].filter(Boolean).join(' · ')
  const etiqueta = tr('{estado} en el Taller. Abrir el Taller', { estado: actividad })

  return <span className={s.agentesVivos} data-compacta={compacta || undefined}>
    <button type="button" onClick={irAAgentes} aria-label={etiqueta} title={etiqueta}
      data-revision={!!n && !!evaluaciones || undefined}>
      <span data-testid="agentes-trabajando" data-trabajo>
        <i className={s.puntoVivo} aria-hidden />
        <span data-largo>{actividad}</span>
        <span data-breve>{n ? tr('{n} trabajando', { n: cantidad }) : actividad}</span>
        <span data-cifra>{cantidad}</span>
      </span>
    </button>
  </span>
}
