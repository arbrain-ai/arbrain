# ManosWindows

Las manos de Arbrain en Windows: el adaptador `windows` de `src/manos/adaptadores/windows.ts` habla con este helper
por JSON en líneas (el mismo protocolo de ArbrainManos en macOS).

- `src/ManosWindows.cs`: UIA3 por COM, acciones de fondo (`BN_CLICKED`, `EM_REPLACESEL`, `WM_COMMAND` del menú,
  `WM_VSCROLL`, `TDM_CLICK_BUTTON`, patrones UIA), PrintWindow y el Halo. Está en C# 5 a propósito: lo compila el
  `csc.exe` de .NET Framework 4.x que trae Windows 10/11.
- `src/GenerarInterop.cs`: saca `Interop.UIAutomationClient.dll` del typelib de `UIAutomationCore.dll`.
- `src/OcrWindows.cs`: OCR local con `Windows.Media.Ocr` (WinRT por los `.winmd` de `System32\WinMetadata`, sin SDK). Lo usan
  `observar` con `ocr: true` (agrega las líneas al `texto`), `ojos` (ventana + textos con caja y centro, como en macOS) y
  `ocr_archivo` (una imagen en disco). Elige el idioma con OCR instalado: el pedido, luego es, luego en. Agranda x2 las
  imágenes chicas antes de leer. Requiere un idioma con "Reconocimiento de texto" en Windows; si no hay, el error dice cómo instalarlo.
- `src/SaydWindows.cs`: la voz del host (SAPI, `System.Speech`) con el mismo protocolo de tuberías que `sayd` de macOS
  (`server/src/live/speech.ts`): PCM de 16 bits a 22,05 kHz y marcas de palabra. Lee con los idiomas de voz que la persona
  eligió en el asistente de idioma y voz (`ARBRAIN_VOZ_IDIOMAS`, que `speech.ts` toma de `idiomas-voz.json`; primero el locale
  exacto, luego el mismo idioma); sin preferencia, una voz es-MX, luego es-US y es-CO, y cae a la predeterminada;
  `ARBRAIN_VOZ` fuerza una por nombre. `speech.ts` lo compila una vez en `store\live-voice`.
  El dictado (voz a texto) no depende de macOS: la app graba con MediaRecorder y el daemon transcribe con Groq o LemonFox
  por llave. La palabra de activación (`useWakeWord`) usa SpeechRecognition del navegador (sin verificar en WebView2); si el
  WebView no la trae, el hook ya degrada a pulsar para hablar.
- `pruebas/`: ventanas de prueba, workflow E2E y `sincronizar.sh` (copia al repo privado `manos-windows-pruebas`).

Compilar: no hace falta. `asegurarBinario()` lo compila la primera vez en `%LOCALAPPDATA%\Arbrain\manos-windows\<huella>`;
`MANOS_WINDOWS_EXE` apunta a uno ya compilado y firmado.

Paridad, corridas y decisiones: `docs/builds/manos-windows-2026-10-17/`.
