//! Titlebar nativa que sigue el tema de la app (4 oct 2026, Daniel: «cuando cambio de claro a oscuro se queda
//! esa franja blanca, y al revés»). La web elige el tema; aquí se aplica a TODAS las ventanas:
//! `set_theme` (NSApp.appearance), la apariencia de cada NSWindow y el color de la barra de cada webview.
//! Va por un comando propio (permiso `allow-tema-nativo`) y no por `plugin:window|set_theme`: si el ACL del
//! plugin de ventana rechaza al origen remoto, aquella llamada fallaba en silencio y la barra se quedaba vieja.
//!
//! 17 dic 2026 (la franja seguía blanca en la principal con la app en oscuro): desde macOS 26 la franja de los
//! semáforos NO la pinta la apariencia de la ventana sino WebKit (el «top scroll pocket» de WKWebView), con el
//! color que muestrea del borde de los contenedores `position: fixed` de la página. El armazón de la app es uno de
//! ellos y cubre toda la ventana, y WebKit se queda con el color de cuando la página CARGÓ: un cambio de tema que solo
//! cambia colores no lo re-muestrea. Por eso la principal (cargada de día) quedaba clara de noche y la ventana
//! separada (cargada de noche) oscura. Medido en un banco Tauri aislado (`docs/builds/barra-nativa-tema-2026-12-17/`):
//! appearance correcta y franja vieja; ni reflujos, ni scroll, ni `_updateTopScrollPocketCaptureColor` la refrescan; solo
//! `_setOverrideTopScrollEdgeEffectColor:` con el fondo del tema la deja bien en cada vuelta. La web manda ese
//! fondo (`fondo`, el color de su `<body>`); sin él vale el del tema. En macOS anterior a 26 el selector no existe y
//! la barra la sigue pintando la apariencia (la ruta de antes).

use std::sync::Mutex;
use tauri::{AppHandle, Manager, Theme, WebviewWindow};

/// Fondo de la app por tema (`--background` de globals.css): el que usa la barra si la web no manda el suyo.
pub const FONDO_OSCURO: [u8; 3] = [0x09, 0x09, 0x0b];
pub const FONDO_CLARO: [u8; 3] = [0xf4, 0xf4, 0xf5];

/// Lo último que pidió la web (tema y fondo de la barra): lo hereda cada ventana que nace después.
static ULTIMO: Mutex<Option<(Theme, [u8; 3])>> = Mutex::new(None);

/// `#rrggbb` → bytes. Cualquier otra forma (o basura) es `None`: la web normaliza antes de mandar.
pub fn color_hex(s: &str) -> Option<[u8; 3]> {
    let h = s.trim().strip_prefix('#')?;
    if h.len() != 6 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let v = u32::from_str_radix(h, 16).ok()?;
    Some([(v >> 16) as u8, (v >> 8) as u8, v as u8])
}

/// El fondo de la barra: el que manda la web si es válido; si no, el del tema.
pub fn fondo_de(theme: Theme, fondo: Option<&str>) -> [u8; 3] {
    fondo.and_then(color_hex).unwrap_or(if theme == Theme::Dark { FONDO_OSCURO } else { FONDO_CLARO })
}

/// El tema con el que debe nacer una ventana nueva: el último que pidió la web (oscuro antes de saberlo).
/// El builder de tao lo aplica a NSApp: con `Theme::Dark` fijo, abrir una ventana en claro volteaba la app entera.
pub fn actual() -> Theme {
    ULTIMO.lock().ok().and_then(|g| g.map(|(t, _)| t)).unwrap_or(Theme::Dark)
}

#[tauri::command]
pub fn tema_nativo(app: AppHandle, tema: String, fondo: Option<String>) -> Result<(), String> {
    let theme = match tema.as_str() {
        "dark" => Theme::Dark,
        "light" => Theme::Light,
        otro => return Err(format!("tema desconocido: {otro}")),
    };
    let color = fondo_de(theme, fondo.as_deref());
    if let Ok(mut g) = ULTIMO.lock() {
        *g = Some((theme, color));
    }
    // Los comandos async corren fuera del hilo principal; AppKit exige hilo principal.
    let ventanas: Vec<_> = app.webview_windows().into_values().collect();
    app.run_on_main_thread(move || {
        for w in ventanas {
            aplicar(&w, theme, color);
        }
    })
    .map_err(|e| e.to_string())
}

/// Una ventana que acaba de nacer toma ya el tema vigente (sin esperar a que su página cargue y lo pida).
pub fn heredar(w: &WebviewWindow) {
    let Some((theme, color)) = ULTIMO.lock().ok().and_then(|g| *g) else { return };
    let w2 = w.clone();
    let _ = w.run_on_main_thread(move || aplicar(&w2, theme, color));
}

/// Hilo principal.
fn aplicar(w: &WebviewWindow, theme: Theme, color: [u8; 3]) {
    let _ = w.set_theme(Some(theme));
    #[cfg(target_os = "macos")]
    {
        mac::apariencia_ventana(w, theme == Theme::Dark);
        // Solo ventanas con barra: el fantasma del arrastre (sin bordes, transparente) no lleva franja que pintar.
        if w.is_decorated().unwrap_or(false) {
            let _ = w.with_webview(move |pw| mac::color_barra(pw.inner(), color));
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = color;
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject, Sel};
    use objc2::ffi::nil;
    use std::ffi::{c_void, CStr};

    pub fn apariencia_ventana(w: &tauri::WebviewWindow, oscuro: bool) {
        let Ok(ptr) = w.ns_window() else { return };
        if ptr.is_null() { return; }
        unsafe {
            let ventana = &*(ptr as *const AnyObject);
            let Some(clase) = AnyClass::get(CStr::from_bytes_with_nul(b"NSAppearance\0").unwrap()) else { return };
            let nombre = if oscuro { "NSAppearanceNameDarkAqua" } else { "NSAppearanceNameAqua" };
            let ns_nombre = nsstring(nombre);
            let apariencia: *mut AnyObject = msg_send![clase, appearanceNamed: ns_nombre];
            let _: () = msg_send![ventana, setAppearance: apariencia];
            // La barra de título se repinta sola al cambiar la apariencia, pero a veces espera al siguiente
            // evento de la ventana (se veía «un paso atrás»): se fuerza ya.
            let vista: *mut AnyObject = msg_send![ventana, contentView];
            if vista != nil as *mut AnyObject {
                let marco: *mut AnyObject = msg_send![vista, superview];
                if marco != nil as *mut AnyObject {
                    let _: () = msg_send![marco, setNeedsDisplay: true];
                    let _: () = msg_send![marco, displayIfNeeded];
                }
            }
            let _: () = msg_send![ventana, invalidateShadow];
        }
    }

    /// macOS 26+: la franja de los semáforos la pinta el WKWebView con este color (ver el encabezado del módulo).
    /// Selector privado de WebKit: si no existe (macOS anterior), no se hace nada.
    pub fn color_barra(webview: *mut c_void, [r, g, b]: [u8; 3]) {
        if webview.is_null() { return; }
        unsafe {
            let wv = &*(webview as *const AnyObject);
            let sel = Sel::register(c"_setOverrideTopScrollEdgeEffectColor:");
            let responde: bool = msg_send![wv, respondsToSelector: sel];
            if !responde { return; }
            let Some(clase) = AnyClass::get(c"NSColor") else { return };
            let f = |v: u8| v as f64 / 255.0;
            let color: *mut AnyObject = msg_send![clase, colorWithSRGBRed: f(r), green: f(g), blue: f(b), alpha: 1.0f64];
            let _: () = msg_send![wv, _setOverrideTopScrollEdgeEffectColor: color];
        }
    }

    unsafe fn nsstring(s: &str) -> *mut AnyObject {
        let clase = AnyClass::get(CStr::from_bytes_with_nul(b"NSString\0").unwrap()).unwrap();
        let c = std::ffi::CString::new(s).unwrap();
        msg_send![clase, stringWithUTF8String: c.as_ptr()]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lee_solo_hex_de_seis() {
        assert_eq!(color_hex("#09090b"), Some([9, 9, 11]));
        assert_eq!(color_hex(" #F4F4F5 "), Some([0xf4, 0xf4, 0xf5]));
        assert_eq!(color_hex("09090b"), None);
        assert_eq!(color_hex("#fff"), None);
        assert_eq!(color_hex("rgb(9, 9, 11)"), None);
        assert_eq!(color_hex("#gggggg"), None);
    }

    #[test]
    fn sin_fondo_valido_usa_el_del_tema() {
        assert_eq!(fondo_de(Theme::Dark, None), FONDO_OSCURO);
        assert_eq!(fondo_de(Theme::Light, Some("basura")), FONDO_CLARO);
        assert_eq!(fondo_de(Theme::Light, Some("#123456")), [0x12, 0x34, 0x56]);
    }
}
