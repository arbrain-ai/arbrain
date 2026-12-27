# Desarrollar Arbrain solo desde Windows

Lo que necesita una persona que programa este repo sin Mac. Versiones medidas en una PC con Windows 10 Pro 22H2 el
2026-12-15, con las que pasan todas las pruebas de Windows. Windows 11 no se ha probado.

## Prerrequisitos

| Herramienta | Versión probada | Para qué |
|---|---|---|
| Git for Windows | 2.53 | El repo fija LF en `.gitattributes`; no hace falta tocar `core.autocrlf` |
| Node.js | 24.14 (npm 11.19) | Web, daemon y scripts |
| Rust (rustup, toolchain MSVC) | 1.97.1 | Shell Tauri y motor |
| Visual Studio Build Tools 2022 | carga "Desarrollo para el escritorio con C++" | Enlazador de Rust |
| WebView2 Runtime | 159 (viene con Windows 11) | La ventana de la app |
| .NET Framework 4 (`csc.exe`) | 4.0.30319 (viene con Windows) | Ayudantes `manos-windows` y `sayd.exe`; no hace falta el SDK de .NET |

## Primera vez

```powershell
git clone <tu remoto> arbrain-windows
cd arbrain-windows\arbrain
npm ci
cd server; npm ci; cd ..
```

`node_modules` tiene que ser una carpeta real: si es un enlace (junction) el instalador NSIS no empaqueta bien.

## El ciclo diario

Desde `arbrain\`:

| Qué | Comando |
|---|---|
| Tipos | `npx tsc --noEmit` y `cd server; npx tsc --noEmit` |
| Pruebas web | `npm test` |
| Pruebas del daemon | `cd server; npx vitest run` |
| Pruebas de plataforma | `node --test tests/plataforma/` |
| Rust | `cd src-tauri; cargo test --locked` |
| App en modo desarrollo | `npm run desktop:dev` |
| Instalador del alumno (NSIS) | `npm run desktop:app:cliente` (sale en `src-tauri\target-cliente\release\bundle\nsis\`) |
| Abrir la app instalada | `npm run desktop:open` |
| Ver la bitácora del daemon | `npm run desktop:logs` (`%APPDATA%\ai.arbrain.app\logs\daemon.log`) |

## Lo que Windows no trae y cómo se cubre

- **Sandbox de comandos de Claude Code:** solo existe en macOS, Linux y WSL2. Quien quiera el aislamiento de comandos
  corre Claude Code dentro de WSL2; la app funciona igual sin él, con los candados de permisos de Arbrain.
- **Firma de código (Authenticode):** el instalador sale sin firmar y Windows SmartScreen lo advierte. Firmarlo pide
  un certificado de firma de código.

## Trampas conocidas

- Instalar voces u OCR (`Add-WindowsCapability`) pide administrador; la app lo pide con la ventana de UAC.
