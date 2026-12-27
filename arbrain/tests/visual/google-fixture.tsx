import React from 'react'
import { createRoot } from 'react-dom/client'
import { SeccionGoogle } from '../../src/features/google/SeccionGoogle'
import { instalarDoble } from './google-doble'
import '../../src/app/globals.css'

// Ajustes › Google (16 dic 2026) con el doble local del servidor y de Google (google-doble.ts): ningún dato real, ninguna red.
// ?marca=<nombre>&color=<r,g,b> simula la marca blanca (`mi-marca/marca.json` y `tema.css`).
instalarDoble()
const q = new URLSearchParams(location.search)
// La app fija html/body a la ventana; aquí la página crece para que la captura salga entera.
const largo = document.createElement('style')
largo.textContent = 'html, body { height: auto !important; overflow: visible !important; }'
document.head.appendChild(largo)
const color = q.get('color')
if (color && /^\d{1,3},\d{1,3},\d{1,3}$/.test(color)) {
  const s = document.createElement('style')
  s.textContent = `:root, .dark { --brand: rgb(${color}); --brand-rgb: ${color}; --brand-ink: rgb(${color}); --primary: rgb(${color}); --primary-rgb: ${color}; --primary-hover: rgb(${color}); --l-halo-morado-rgb: ${color}; }`
  document.head.appendChild(s)
}
createRoot(document.getElementById('root')!).render(
  <main className="min-h-dvh bg-background p-8 text-foreground">
    <div className="mx-auto max-w-[720px]">
      <h2 className="font-sans text-xl font-semibold tracking-tight">Google</h2>
      <p className="mb-4 mt-0.5 text-xs text-muted">Calendar, Drive y Gmail: elige cada permiso y compruébalo al momento.</p>
      <SeccionGoogle />
    </div>
  </main>,
)
