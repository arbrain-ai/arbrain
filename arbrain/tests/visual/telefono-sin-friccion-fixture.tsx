import './cliente-shim'
import './dirname-shim'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronLeft, X } from 'lucide-react'
import { HojaInstalar } from '../../src/features/telefono/HojaInstalar'
import { SeccionTelefono } from '../../src/features/telefono/SeccionTelefono'
import '../../src/app/globals.css'

// Teléfono sin fricción (27 nov 2026; docs/builds/telefono-sin-friccion-2026-11-27/REPORTE.md). `?vista=`:
//   instalar   iPhone en Safari, sin instalar: la hoja de siempre + «te pido los avisos con un toque»
//   avisos     iPhone desde el ícono: «Último paso: que Levy te avise» → (toque) → «Avisos activados» con la prueba
//   ajustes    Ajustes › Teléfono › Por Tailscale encendido: «Que la conexión no caduque» y «Tu sesión no vence»
// `&tema=oscuro`. Sin servidor: fetch, permiso, service worker y push son falsos (lo que haría el teléfono de verdad).
const q = new URLSearchParams(location.search)
const vista = q.get('vista') ?? 'avisos'
if (q.get('tema') === 'oscuro') document.documentElement.classList.add('dark')
try { localStorage.clear() } catch { /* */ }

const instalada = vista === 'avisos'
Object.defineProperty(navigator, 'standalone', { value: instalada, configurable: true })
const mm = window.matchMedia.bind(window)
window.matchMedia = (m: string) => (m.includes('display-mode') ? { ...mm(m), matches: instalada && m.includes('standalone') } : mm(m))

// Si el navegador del arnés no los trae (contexto no seguro), se ponen falsos: lo que tiene un iPhone 16.4+ desde el ícono.
const w = window as unknown as Record<string, unknown>
if (!('Notification' in window)) w.Notification = function Notification() {}
if (!('PushManager' in window)) w.PushManager = function PushManager() {}
if (!('serviceWorker' in navigator)) Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true })
let permiso: NotificationPermission = 'default'
Object.defineProperty(Notification, 'permission', { get: () => permiso, configurable: true })
Object.defineProperty(Notification, 'requestPermission', { value: async () => { (window as { __pedido?: number }).__pedido = Date.now(); permiso = 'granted'; return permiso }, configurable: true })
const endpoint = 'https://web.push.apple.com/falso-fixture'
let suscrito = false
const sub = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => true, options: {} }
const reg = { pushManager: { getSubscription: async () => (suscrito ? sub : null), subscribe: async () => { suscrito = true; return sub } } }
Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => reg, configurable: true })
Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg), configurable: true })
const CLAVE = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'

const llaves = { computadora: '2027-05-26T18:40:57Z', telefonos: [{ nombre: 'iPhone', os: 'iOS', vence: null }] }
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), location.href)
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } })
  if (url.pathname === '/api/notifications/subscribe') {
    if (init?.method === 'POST') return json({ ok: true })
    return json({ clave: CLAVE, registrada: suscrito && url.searchParams.get('endpoint') === endpoint, dispositivos: suscrito ? 1 : 0 })
  }
  if (url.pathname === '/api/notifications/prueba') { (window as { __prueba?: boolean }).__prueba = true; return json({ enviadas: 1, fallidas: 0, dispositivos: 1 }) }
  if (url.pathname === '/api/telefono') return json({ estado: 'encendido', host: 'maquina.ejemplo.ts.net', url: 'https://maquina.ejemplo.ts.net', llaves, desdeTelefono: false })
  if (url.pathname === '/api/conectar') return json({ estado: 'apagado' })
  return json({ ok: true })
}

function Ajustes() {
  return <main className="min-h-dvh bg-surface text-foreground">
    <header className="flex items-start gap-2 px-4 pb-3 pt-3">
      <span className="icon-btn-ghost -ml-2 grid size-11 shrink-0 place-items-center"><ChevronLeft className="size-5" aria-hidden /></span>
      <div className="min-w-0 flex-1 pt-1.5">
        <h2 className="font-sans text-lg font-semibold tracking-tight text-foreground">Teléfono</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">Tu Levy en tu celular</p>
      </div>
      <span className="icon-btn-ghost grid size-11 shrink-0 place-items-center"><X className="size-5" aria-hidden /></span>
    </header>
    <div className="px-4 pb-24 pt-2"><SeccionTelefono /></div>
  </main>
}

function Chat() {
  return <main className="min-h-dvh bg-surface px-4 pt-6 text-foreground">
    <p className="text-sm font-semibold">Tu Arbrain</p>
    <div className="mt-4 max-w-[85%] rounded-2xl bg-card px-4 py-3 text-[14px] leading-relaxed">¿Qué hacemos hoy? Tu plan de la mañana ya está listo.</div>
    <HojaInstalar />
  </main>
}

createRoot(document.getElementById('root')!).render(vista === 'ajustes' ? <Ajustes /> : <Chat />)
