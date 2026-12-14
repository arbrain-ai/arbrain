import test from 'node:test'
import assert from 'node:assert/strict'
import { causaParaDueno } from '../../src/features/chat/components/SaludServidorAviso.tsx'

test('la barra solo sube la causa que necesita al dueño; lo que el agente arregla no se pinta', () => {
  const login = { id: 'claude-sin-sesion', quien: 'dueno' as const, titulo: 't', detalle: 'd', accion: 'login_claude' as const }
  const rutinas = { id: 'rutinas', quien: 'agente' as const, titulo: 'r', detalle: 'd' }
  assert.equal(causaParaDueno({ estado: 'dueno', causas: [rutinas, login] }), login)
  assert.equal(causaParaDueno({ estado: 'agente', causas: [rutinas] }), null)
  assert.equal(causaParaDueno({ estado: 'bien', causas: [] }), null)
  assert.equal(causaParaDueno(null), null)
})
