import AppKit
import ScreenCaptureKit
import Vision

/// Ojos de reserva: captura de una ventana con ScreenCaptureKit y OCR con Vision
/// (nada AGPL: es del sistema). Solo cuando el árbol AX no alcanza o se pide.
enum Captura {
    static let fondo = CGColor(srgbRed: 0.11, green: 0.10, blue: 0.13, alpha: 1)
    static func imagen(_ wid: CGWindowID) -> CGImage? {
        let listo = DispatchSemaphore(value: 0)
        var resultado: CGImage?
        Task.detached {
            defer { listo.signal() }
            guard let contenido = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false),
                  let ventana = contenido.windows.first(where: { $0.windowID == wid }) else { return }
            let filtro = SCContentFilter(desktopIndependentWindow: ventana)
            let cfg = SCStreamConfiguration()
            let escala = CGFloat(filtro.pointPixelScale)
            cfg.width = Int(filtro.contentRect.width * escala)
            cfg.height = Int(filtro.contentRect.height * escala)
            cfg.showsCursor = false
            resultado = try? await SCScreenshotManager.captureImage(contentFilter: filtro, configuration: cfg)
        }
        _ = listo.wait(timeout: .now() + 5)
        return resultado
    }

    /// Guarda un PNG; devuelve el error en texto o nil.
    static func ventana(_ wid: CGWindowID, _ ruta: String) -> String? {
        guard let img = imagen(wid) else { return "sin captura (¿permiso de Grabación de pantalla?)" }
        let rep = NSBitmapImageRep(cgImage: img)
        guard let png = rep.representation(using: .png, properties: [:]) else { return "no se pudo codificar PNG" }
        do { try png.write(to: URL(fileURLWithPath: ruta)) } catch { return "no se pudo escribir: \(error.localizedDescription)" }
        return nil
    }

    /// Escena compuesta (batería de UX, 3 nov): SOLO las ventanas pedidas (las propias, el Halo y el borde), como se ven
    /// en su pantalla y sin nada más de Daniel. `recorte`: encuadra esa ventana (con margen); sin él, la pantalla entera.
    static func escena(_ ids: [CGWindowID], _ ruta: String, recorte: CGWindowID?, escala: Double) -> String? {
        let listo = DispatchSemaphore(value: 0)
        var img: CGImage?
        var falla: String?
        Task.detached {
            defer { listo.signal() }
            do {
                let c = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
                let ws = c.windows.filter { ids.contains($0.windowID) }
                guard let base = ws.first(where: { $0.windowID == (recorte ?? ids.first) }) ?? ws.first else { falla = "ninguna de las ventanas existe"; return }
                let centro = CGPoint(x: base.frame.midX, y: base.frame.midY)
                guard let d = c.displays.first(where: { $0.frame.contains(centro) }) ?? c.displays.first else { falla = "sin pantalla"; return }
                let filtro = SCContentFilter(display: d, including: ws)
                let cfg = SCStreamConfiguration()
                var r = CGRect(origin: .zero, size: d.frame.size)
                if recorte != nil { r = base.frame.offsetBy(dx: -d.frame.minX, dy: -d.frame.minY).insetBy(dx: -40, dy: -40).intersection(r) }
                cfg.sourceRect = r
                let k = CGFloat(filtro.pointPixelScale) * CGFloat(max(0.25, min(2, escala)))
                cfg.width = Int(r.width * k)
                cfg.height = Int(r.height * k)
                cfg.showsCursor = false
                cfg.backgroundColor = Captura.fondo
                img = try await SCScreenshotManager.captureImage(contentFilter: filtro, configuration: cfg)
            } catch { falla = "\(error)" }
        }
        _ = listo.wait(timeout: .now() + 6)
        guard let img else { return falla ?? "sin captura (¿permiso de Grabación de pantalla?)" }
        guard let png = NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:]) else { return "no se pudo codificar PNG" }
        do { try png.write(to: URL(fileURLWithPath: ruta)) } catch { return "no se pudo escribir: \(error.localizedDescription)" }
        return nil
    }

    static func ocr(_ wid: CGWindowID) -> String? {
        guard let img = imagen(wid) else { return nil }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.recognitionLanguages = ["es-MX", "en-US"]
        try? VNImageRequestHandler(cgImage: img).perform([req])
        return (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }
}

enum Permisos {
    /// Con la sesión bloqueada casi nada gráfico responde (AX lento o vacío): se dice en vez de fallar raro.
    static func sesionBloqueada() -> Bool {
        guard let d = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
        return (d["CGSSessionScreenIsLocked"] as? Bool) == true
    }

    static func estado() -> [String: Any] {
        let ax = AXIsProcessTrusted()
        let pantalla = CGPreflightScreenCaptureAccess()
        return ["accesibilidad": ax, "grabacion_pantalla": pantalla, "ok": ax && pantalla, "sesion_bloqueada": sesionBloqueada(),
                "identidad": Bundle.main.bundleIdentifier ?? "(sin bundle: corre fuera de ArbrainManos.app)",
                "ruta": Bundle.main.bundlePath]
    }

    /// Lo que dicen las manos cuando macOS no le da Accesibilidad a ESTE binario (14 dic 2026). Antes, sin permiso, el
    /// árbol salía vacío y se leía «la app no tiene ventanas abiertas»: Levy creía que la app estaba cerrada.
    static let mensajeSinAccesibilidad = "SIN_PERMISO (accesibilidad): macOS no le da Accesibilidad a ArbrainManos (la pieza de Arbrain que mueve las manos). Pasa sobre todo tras actualizar Arbrain: macOS ata el permiso a la versión anterior y el interruptor de Ajustes del Sistema se ve encendido sin valer. Arreglo: Ajustes del Sistema › Privacidad y seguridad › Accesibilidad › enciende «ArbrainManos» (si ya se ve encendida, quítala con «−» y vuelve a encender computer use en Arbrain)."

    /// Edición cliente: la firma ad-hoc cambia la huella (cdhash) en cada versión, y macOS ata Accesibilidad y Grabación de
    /// pantalla a esa huella. Tras actualizar, la entrada vieja sigue «permitida» en Ajustes del Sistema pero no vale para
    /// este binario y macOS NO vuelve a preguntar. Se borra SOLO la entrada de este mismo bundle id (nunca la de otra app)
    /// y SOLO cuando el permiso no vale ahora, para que el aviso de macOS salga otra vez. Un permiso vigente nunca se toca.
    static func limpiarCaducado(_ servicio: String) -> Bool {
        guard Edicion.cliente, let id = Bundle.main.bundleIdentifier, id.hasPrefix("ai.arbrain.manos") else { return false }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/tccutil")
        p.arguments = ["reset", servicio, id]
        p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        do { try p.run(); p.waitUntilExit(); return p.terminationStatus == 0 } catch { return false }
    }

    /// Registra la app en las listas de Privacidad y abre el panel exacto que falta.
    static func pedir() -> [String: Any] {
        var e = estado()
        var abierto: [String] = []
        var limpiados: [String] = []
        if e["accesibilidad"] as? Bool != true {
            if limpiarCaducado("Accessibility") { limpiados.append("Accesibilidad") }
            _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
            abierto.append("Accesibilidad")
        }
        if e["grabacion_pantalla"] as? Bool != true {
            if limpiarCaducado("ScreenCapture") { limpiados.append("Grabación de pantalla") }
            _ = CGRequestScreenCaptureAccess()
            if abierto.isEmpty { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")!) }
            abierto.append("Grabación de pantalla")
        }
        e["paneles_abiertos"] = abierto
        e["caducados_limpiados"] = limpiados
        return e
    }
}
