// El arnés de siempre (vite.config.mts) servido también como `maquina.ejemplo.ts.net` (el Host del teléfono por
// Tailscale): la hoja de instalación y los avisos no aparecen en 127.0.0.1, que es «la computadora».
import base from './vite.config.mts'
export default { ...base, server: { ...base.server, allowedHosts: true } }
