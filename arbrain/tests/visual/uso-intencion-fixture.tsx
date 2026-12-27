import React from 'react'
import { createRoot } from 'react-dom/client'
import { Tarjeta } from '../../src/features/uso/VistaUso'
import { tarjetaDeUso, type LecturaUso } from '../../src/features/uso/vista-uso'
import { limitesDeRespuesta } from '../../src/features/chat/lib/limites-plan'
import '../../src/app/globals.css'

// Uso según el estudio (20 dic 2026). Datos FICTICIOS con la forma real de GET /limits; pasan por `tarjetaDeUso`, la
// misma lógica de la vista. `?ancho=` es el ancho de la superficie (popover 360, panel 409 y 520, hoja del teléfono).
const q = new URLSearchParams(location.search)
if (q.get('tema') === 'oscuro') document.documentElement.className = 'dark'
const ancho = Number(q.get('ancho')) || 360
const ahora = new Date()
const en = (min: number) => new Date(ahora.getTime() + min * 60_000).toISOString()
const limites = (account: string, engine: string, plan: string, windows: unknown[], extra: object = {}) =>
  ({ limits: limitesDeRespuesta({ account, engine, plan, reached: null, observedAt: ahora.toISOString(), source: 'fixture', available: true, reason: null, windows, ...extra }) }) as LecturaUso
const casos: [{ id: string; label: string }, LecturaUso, { alias: string | null; compartida: null | 'default' }][] = [
  [{ id: 'default', label: 'Tú' }, limites('default', 'claude', 'Max', [
    { id: 'session', label: 'Ventana de 5 h', percent: null, resetsAt: null, windowMinutes: 300 },
    { id: 'weekly_all', label: 'Semanal', percent: 96, resetsAt: en(370), windowMinutes: 10080 },
    { id: 'weekly_big', label: 'Semanal · Modelo grande', percent: 20, resetsAt: en(370), windowMinutes: 10080 },
  ]), { alias: 'cuenta-a', compartida: null }],
  [{ id: 'codex', label: 'codex' }, limites('codex', 'codex', 'Pro', [
    { id: 'session', label: 'Ventana de 5 h', percent: 74, resetsAt: en(95), windowMinutes: 300 },
    { id: 'weekly_all', label: 'Semanal', percent: 31, resetsAt: en(4 * 24 * 60), windowMinutes: 10080 },
  ]), { alias: 'cuenta-c', compartida: null }],
  [{ id: 'yt', label: 'yt' }, limites('yt', 'codex', 'Pro', [
    { id: 'session', label: 'Ventana de 5 h', percent: 0, resetsAt: en(200), windowMinutes: 300 },
    { id: 'weekly_all', label: 'Semanal', percent: 8, resetsAt: en(3 * 24 * 60), windowMinutes: 10080 },
  ]), { alias: 'canal', compartida: null }],
  [{ id: 'bro', label: 'Segunda' }, limites('bro', 'claude', 'Max', []), { alias: null, compartida: 'default' }],
]
const tarjetas = casos.flatMap(([c, l, i]) => { const t = tarjetaDeUso(c, l, ahora, undefined, i); return t ? [t] : [] })
const consultando = tarjetaDeUso({ id: 'bro', label: 'Segunda' }, null, ahora)!

createRoot(document.getElementById('root')!).render(
  <div className="min-h-dvh bg-background p-3 text-foreground">
    <div data-vista-uso role="dialog" aria-label="Uso" style={{ width: Math.min(ancho, innerWidth - 24) }} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-xl">
      <h2 className="text-sm font-semibold">Uso</h2>
      <div className="mt-2 space-y-2.5">
        <p className="text-[12px] text-muted">Lo que llevas de cada suscripción y cuándo se reinicia. Datos ficticios.</p>
        {tarjetas.map(t => <Tarjeta key={t.id} t={t} />)}
        <Tarjeta t={{ ...consultando, id: 'consultando' }} />
      </div>
    </div>
  </div>)
