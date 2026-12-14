//! Barra de título fundida con las pestañas (13 dic 2026). Daniel, presentando una landing en llamada: «arriba hay mucho
//! espacio vacío horizontal debajo y encima de las pestañas»; eligió que las pestañas suban a la franja de los botones de
//! la ventana, como Chrome o Safari.
//!
//! Solo en la pantalla completa del panel: la web lo pide al entrar (`barra_fundida(true, centro, x)`) y lo suelta al
//! salir. Fundida, la barra nativa se vuelve transparente (Overlay: la web dibuja hasta arriba), el título se oculta y
//! los tres botones bajan al centro de la tira de pestañas. Suelta, la ventana vuelve exactamente a como estaba
//! (Visible, título visible y los botones y su contenedor en sus marcos originales, guardados al fundir).
//!
//! AppKit recoloca los botones en cada relayout del marco de la ventana (redimensionar, enfoque, tema); por eso la
//! posición pedida se guarda por ventana y se vuelve a aplicar desde `al_evento` (on_window_event de lib.rs, hilo
//! principal) y un instante después de cambiar el estilo. El candado solo se toma para leer o escribir la posición,
//! nunca mientras se espera al hilo principal (el congelamiento del 4 oct vino de eso).
//!
//! Fuera de macOS no hace nada y responde `false`: la web solo corre la tira cuando la respuesta es `true`.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Semaforos {
    /// Borde izquierdo del primer botón, en puntos desde el borde de la ventana.
    pub x: f64,
    /// Centro vertical de los botones, en puntos desde arriba (el de la tira de pestañas).
    pub centro: f64,
}

/// Lo que la web pide, acotado: nunca fuera de la franja razonable de una cabecera.
pub fn acotar(centro: Option<f64>, x: Option<f64>) -> Semaforos {
    let num = |v: Option<f64>, def: f64| v.filter(|n| n.is_finite()).unwrap_or(def);
    Semaforos { x: num(x, 16.0).clamp(6.0, 40.0), centro: num(centro, 22.0).clamp(10.0, 48.0) }
}

static FUNDIDAS: LazyLock<Mutex<HashMap<String, Semaforos>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn posicion(etiqueta: &str) -> Option<Semaforos> {
    FUNDIDAS.lock().ok().and_then(|m| m.get(etiqueta).copied())
}

#[tauri::command]
pub fn barra_fundida(window: tauri::WebviewWindow, fundida: bool, centro: Option<f64>, x: Option<f64>) -> Result<bool, String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, fundida, centro, x);
        Ok(false)
    }
    #[cfg(target_os = "macos")]
    {
        use std::{thread, time::Duration};
        use tauri::{Manager, TitleBarStyle};
        let etiqueta = window.label().to_string();
        let pos = acotar(centro, x);
        if let Ok(mut m) = FUNDIDAS.lock() {
            if fundida { m.insert(etiqueta.clone(), pos); } else { m.remove(&etiqueta); }
        }
        window
            .set_title_bar_style(if fundida { TitleBarStyle::Overlay } else { TitleBarStyle::Visible })
            .map_err(|e| e.to_string())?;
        let w = window.clone();
        window
            .run_on_main_thread(move || mac::aplicar(w.ns_window().ok(), w.label(), fundida.then_some(pos)))
            .map_err(|e| e.to_string())?;
        // AppKit termina de rehacer la barra después del cambio de estilo: se repite un instante después (solo si sigue
        // en el mismo estado; si la web ya la soltó, no se vuelve a fundir).
        let app = window.app_handle().clone();
        thread::spawn(move || {
            for ms in [80, 320] {
                thread::sleep(Duration::from_millis(ms));
                let Some(w) = app.get_webview_window(&etiqueta) else { return };
                let ahora = posicion(&etiqueta);
                if ahora.is_some() != fundida { return; }
                let w2 = w.clone();
                let _ = w.run_on_main_thread(move || mac::aplicar(w2.ns_window().ok(), w2.label(), ahora));
            }
        });
        Ok(true)
    }
}

/// Desde on_window_event (hilo principal): tras cada relayout del marco, los botones vuelven a su lugar pedido.
pub fn al_evento(window: &tauri::Window, event: &tauri::WindowEvent) {
    #[cfg(target_os = "macos")]
    {
        use tauri::WindowEvent as E;
        if !matches!(event, E::Resized(_) | E::Focused(_) | E::ThemeChanged(_) | E::ScaleFactorChanged { .. }) { return; }
        if let Some(pos) = posicion(window.label()) { mac::aplicar(window.ns_window().ok(), window.label(), Some(pos)); }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, event);
}

/// Una página que (re)carga empieza sin pantalla completa (un despliegue o ⌘R a media pantalla completa): si su ventana
/// estaba fundida, vuelve a la barra normal; si la pantalla completa se restaura, la web la vuelve a pedir.
pub fn al_cargar(window: &tauri::Window) {
    #[cfg(target_os = "macos")]
    {
        let estaba = FUNDIDAS.lock().ok().and_then(|mut m| m.remove(window.label())).is_some();
        if !estaba { return; }
        let _ = window.set_title_bar_style(tauri::TitleBarStyle::Visible);
        let w = window.clone();
        let _ = window.run_on_main_thread(move || mac::aplicar(w.ns_window().ok(), w.label(), None));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

#[cfg(target_os = "macos")]
mod mac {
    use super::Semaforos;
    use objc2::encode::{Encode, Encoding};
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::sync::{LazyLock, Mutex};

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct Punto { x: f64, y: f64 }
    unsafe impl Encode for Punto { const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]); }
    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct Tamano { ancho: f64, alto: f64 }
    unsafe impl Encode for Tamano { const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]); }
    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct Marco { origen: Punto, tamano: Tamano }
    unsafe impl Encode for Marco { const ENCODING: Encoding = Encoding::Struct("CGRect", &[Punto::ENCODING, Tamano::ENCODING]); }

    /// Los rectángulos originales de cada ventana (contenedor de la barra y los tres botones), guardados la primera vez que se
    /// funde: soltar la barra los devuelve tal cual. Solo se usa desde el hilo principal.
    #[derive(Clone, Copy)]
    struct Originales { contenedor: Marco, botones: [Marco; 3] }
    static ORIGINALES: LazyLock<Mutex<HashMap<String, Originales>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

    /// Fundida (`Some`): título oculto y botones en su lugar pedido. Suelta (`None`): título visible y marcos originales.
    pub fn aplicar(ptr: Option<*mut c_void>, etiqueta: &str, pos: Option<Semaforos>) {
        unsafe {
            let Some(v) = ptr.and_then(|p| ventana(p)) else { return };
            // NSWindowTitleVisibility: 0 visible, 1 oculto. Fundida, el título no se pinta encima de las pestañas.
            let _: () = msg_send![v, setTitleVisibility: if pos.is_some() { 1isize } else { 0isize }];
            match pos {
                Some(p) => colocar(v, etiqueta, p),
                None => restaurar(v, etiqueta),
            }
        }
    }

    unsafe fn ventana<'a>(ptr: *mut c_void) -> Option<&'a AnyObject> {
        (!ptr.is_null()).then(|| &*(ptr as *const AnyObject))
    }

    unsafe fn padre<'a>(o: &AnyObject) -> Option<&'a AnyObject> {
        let p: *mut AnyObject = msg_send![o, superview];
        (!p.is_null()).then(|| &*p)
    }

    unsafe fn marco(o: &AnyObject) -> Marco { msg_send![o, frame] }

    /// Los tres botones (cerrar, minimizar, zoom) y el contenedor de la barra (abuelo del de cerrar, como en tao y wry).
    unsafe fn piezas<'a>(v: &AnyObject) -> Option<([&'a AnyObject; 3], &'a AnyObject)> {
        let boton = |i: usize| -> Option<&'a AnyObject> {
            let p: *mut AnyObject = msg_send![v, standardWindowButton: i];
            (!p.is_null()).then(|| &*p)
        };
        let botones = [boton(0)?, boton(1)?, boton(2)?];
        let contenedor = padre(padre(botones[0])?)?;
        Some((botones, contenedor))
    }

    unsafe fn colocar(v: &AnyObject, etiqueta: &str, p: Semaforos) {
        let Some((botones, contenedor)) = piezas(v) else { return };
        let orig = {
            let mut m = ORIGINALES.lock().unwrap_or_else(|e| e.into_inner());
            *m.entry(etiqueta.to_string()).or_insert_with(|| Originales {
                contenedor: marco(contenedor),
                botones: [marco(botones[0]), marco(botones[1]), marco(botones[2])],
            })
        };
        let alto_boton = orig.botones[0].tamano.alto;
        // El contenedor crece justo hasta abajo de los botones, no más: lo que queda debajo de él es de la web.
        let alto = (p.centro + alto_boton / 2.0 + 2.0).max(orig.contenedor.tamano.alto);
        let mut c = marco(contenedor);
        c.tamano.alto = alto;
        c.origen.y = marco(v).tamano.alto - alto;
        let _: () = msg_send![contenedor, setFrame: c];
        let paso = orig.botones[1].origen.x - orig.botones[0].origen.x;
        let arriba = p.centro - alto_boton / 2.0;
        for (i, b) in botones.iter().enumerate() {
            let Some(vista) = padre(b) else { continue };
            let volteado: bool = msg_send![vista, isFlipped];
            let y = if volteado { arriba } else { marco(vista).tamano.alto - arriba - alto_boton };
            let _: () = msg_send![*b, setFrameOrigin: Punto { x: p.x + i as f64 * paso, y }];
        }
    }

    unsafe fn restaurar(v: &AnyObject, etiqueta: &str) {
        let Some(orig) = ORIGINALES.lock().unwrap_or_else(|e| e.into_inner()).get(etiqueta).copied() else { return };
        let Some((botones, contenedor)) = piezas(v) else { return };
        // Solo el alto original: el ancho es el de hoy (la ventana pudo cambiar de tamaño mientras estaba fundida).
        let mut c = marco(contenedor);
        c.tamano.alto = orig.contenedor.tamano.alto;
        c.origen.y = marco(v).tamano.alto - c.tamano.alto;
        let _: () = msg_send![contenedor, setFrame: c];
        for (b, m) in botones.iter().zip(orig.botones.iter()) {
            let _: () = msg_send![*b, setFrameOrigin: m.origen];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acota_lo_que_pide_la_web() {
        assert_eq!(acotar(None, None), Semaforos { x: 16.0, centro: 22.0 });
        assert_eq!(acotar(Some(29.25), Some(16.0)), Semaforos { x: 16.0, centro: 29.25 });
        assert_eq!(acotar(Some(f64::NAN), Some(f64::INFINITY)), Semaforos { x: 16.0, centro: 22.0 });
        assert_eq!(acotar(Some(500.0), Some(-3.0)), Semaforos { x: 6.0, centro: 48.0 });
    }
}
