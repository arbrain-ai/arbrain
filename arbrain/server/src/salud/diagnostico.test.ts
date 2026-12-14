import { describe, it, expect } from 'vitest'
import { diagnosticar } from './diagnostico.js'

// Foto real del centinela del 23 nov 2026, 05:28: once líneas por una sola causa (sesión de Claude cerrada).
const NOCHE_DEL_23 = [
  'com.claudeclaw.auto-deploy: exit 1',
  'daemon: HTTP 503 en :3099/model',
  'Claude Code SIN sesión en el servidor: chat y crons de Levy fallan. Abre Claude Code en el Studio y corre /login',
  'cron laboratorios-vigilante: ultima corrida registrada fallo',
  'cron cuartel-juego: ultima corrida registrada fallo',
  'cron custom-rutina-diaria-video-del-mvvcobkh: ultima corrida registrada fallo',
  'cron cuartel-cerebro: ultima corrida registrada fallo',
  'cron polar-sync: ultima corrida registrada fallo',
  'cron hipocampo: ultima corrida registrada fallo',
  'cron business-council: ultima corrida registrada fallo',
  'software: requiere atencion sfcast:local_changes, sfmap:local_changes',
]

describe('diagnosticar', () => {
  it('la noche del 23 nov: una sola causa para la persona, con el botón de entrar', () => {
    const d = diagnosticar({ claudeSesion: false, problemas: NOCHE_DEL_23 }, 'Levy')
    expect(d.estado).toBe('dueno')
    const suyas = d.causas.filter(c => c.quien === 'dueno')
    expect(suyas).toHaveLength(1)
    expect(suyas[0]).toMatchObject({ id: 'claude-sin-sesion', accion: 'login_claude' })
    expect(d.causas[0].id).toBe('claude-sin-sesion')
    // Las rutinas y el 503 son consecuencia: no salen como causas propias.
    expect(d.causas.map(c => c.id)).not.toContain('rutinas')
    expect(d.causas.map(c => c.id)).not.toContain('daemon')
    expect(d.sintomas).toBe(NOCHE_DEL_23.length)
  })

  it('la sesión medida en vivo manda sobre la foto vieja del centinela', () => {
    const d = diagnosticar({ claudeSesion: true, problemas: NOCHE_DEL_23 }, 'Levy')
    expect(d.estado).toBe('agente')
    expect(d.causas.some(c => c.quien === 'dueno')).toBe(false)
    expect(d.causas.find(c => c.id === 'rutinas')?.titulo).toBe('7 rutinas fallaron')
  })

  it('sin medición en vivo, se fía de la línea del centinela', () => {
    expect(diagnosticar({ claudeSesion: null, problemas: NOCHE_DEL_23 }, 'Levy').estado).toBe('dueno')
  })

  it('todo bien = nada que mostrar', () => {
    expect(diagnosticar({ claudeSesion: true, problemas: [] }, 'Levy')).toMatchObject({ estado: 'bien', causas: [], sintomas: 0 })
  })

  it('usa el nombre del agente, nunca uno fijo', () => {
    const d = diagnosticar({ claudeSesion: false, problemas: [] }, 'Tu cerebro')
    expect(d.causas[0].detalle).toContain('Tu cerebro')
    expect(d.causas[0].detalle).not.toContain('Levy')
  })

  it('lo desconocido no se pierde: cae en «detalles más»', () => {
    const d = diagnosticar({ claudeSesion: true, problemas: ['vps: disco al 95 %'] }, 'Levy')
    expect(d.causas).toEqual([expect.objectContaining({ id: 'otros', quien: 'agente' })])
  })
})
