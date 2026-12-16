//! Windows: el motor por tubería con nombre y ConPTY, con el BINARIO real y carpetas aisladas del
//! temporal. Mismo contrato que `tests/motor.rs` y `tests/token.rs` en Unix, salvo el relevo, que en Windows no existe.
#![cfg(windows)]

use arbrain_motor::canal::Stream;
use arbrain_motor::client::{ensure_con_token, Conn};
use arbrain_motor::proto::*;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, STILL_ACTIVE};
use windows_sys::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, GetSecurityInfo, SDDL_REVISION_1, SE_KERNEL_OBJECT,
};
use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};
use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

const BIN: &str = env!("CARGO_BIN_EXE_arbrain-motor");
const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn banco(nombre: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("arbrain-motor-win-{}-{nombre}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn vivo(pid: u32) -> bool {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return false;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(h, &mut code);
        CloseHandle(h);
        ok != 0 && code == STILL_ACTIVE as u32
    }
}

fn esperar(seg: u64, mut f: impl FnMut() -> bool) -> bool {
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(seg) {
        if f() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

struct Motor {
    sock: PathBuf,
    pid: u32,
    stdin: Option<std::process::ChildStdin>,
}
impl Drop for Motor {
    fn drop(&mut self) {
        if let Ok(mut c) = Conn::open_con(&self.sock, "prueba", Some(TOKEN)) {
            let _ = c.call(&Req::Shutdown);
        }
        drop(self.stdin.take());
        esperar(5, || !vivo(self.pid));
    }
}

fn motor(sock: &Path) -> Motor {
    let (pid, stdin) = ensure_con_token(sock, Path::new(BIN), &[], TOKEN).unwrap();
    Motor { sock: sock.to_path_buf(), pid, stdin: Some(stdin) }
}

fn app(sock: &Path) -> Conn {
    let c = Conn::open_con(sock, "app", Some(TOKEN)).unwrap();
    assert!(c.auth);
    c
}

fn spawn(c: &mut Conn, cwd: &Path, cmd: Option<&str>) -> (u32, u32) {
    match c
        .call(&Req::Spawn {
            cwd: Some(cwd.to_string_lossy().to_string()),
            cols: 100,
            rows: 30,
            scrollback: None,
            shell_integration: Some(false),
            colorfgbg: None,
            command: cmd.map(str::to_string),
        })
        .unwrap()
    {
        Res::Spawned { id, pid } => (id, pid),
        o => panic!("{o:?}"),
    }
}

fn pantalla(c: &mut Conn, id: u32) -> String {
    match c.call(&Req::Screen { id, lines: Some(60) }).unwrap() {
        Res::Screen { text, .. } => text,
        o => format!("{o:?}"),
    }
}

fn lista(c: &mut Conn) -> Vec<TermInfo> {
    match c.call(&Req::List).unwrap() {
        Res::List { terms } => terms,
        o => panic!("{o:?}"),
    }
}

fn linea_exacta(texto: &str, buscada: &str) -> bool {
    texto.lines().any(|l| l.trim() == buscada)
}

#[test]
fn abre_escribe_lee_redimensiona_y_cierra() {
    let d = banco("terminal");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let mut c = app(&sock);
    let (id, pid) = spawn(&mut c, &d, None);
    assert!(id >= 100_000 && vivo(pid));
    assert!(esperar(20, || pantalla(&mut c, id).contains("PS ")), "{}", pantalla(&mut c, id));

    // La web lee la salida en vivo por DATA (attach), como xterm.js.
    let mut vista = Stream::connect(&sock).unwrap();
    vista.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
    write_ctl(&mut vista, 1, &Req::Hello { proto: PROTO, client: "vista".into(), token: Some(TOKEN.into()) }).unwrap();
    write_ctl(&mut vista, 2, &Req::Attach { id }).unwrap();
    c.call(&Req::Write { id, data: "echo hola\r".into() }).unwrap();
    // ConPTY repinta con secuencias de cursor: lo que la vista ve se juzga por la pantalla que arma, no por bytes.
    let mut vt = vt100::Parser::new(30, 100, 0);
    let t0 = Instant::now();
    while !linea_exacta(&vt.screen().contents(), "hola") && t0.elapsed() < Duration::from_secs(20) {
        match read_frame(&mut vista).unwrap() {
            Some(f) if f.kind == KIND_DATA && f.id == id => vt.process(&f.payload),
            Some(_) => continue,
            None => break,
        }
    }
    assert!(linea_exacta(&vt.screen().contents(), "hola"), "{}", vt.screen().contents());
    assert!(esperar(10, || linea_exacta(&pantalla(&mut c, id), "hola")), "{}", pantalla(&mut c, id));

    // Redimensionar llega a la consola de verdad, no solo al espejo.
    assert!(matches!(c.call(&Req::Resize { id, cols: 120, rows: 40 }).unwrap(), Res::Ok));
    c.call(&Req::Write { id, data: "'ANCHO-' + $Host.UI.RawUI.WindowSize.Width\r".into() }).unwrap();
    assert!(esperar(10, || linea_exacta(&pantalla(&mut c, id), "ANCHO-120")), "{}", pantalla(&mut c, id));
    match c.call(&Req::Screen { id, lines: Some(5) }).unwrap() {
        Res::Screen { cols, rows, .. } => assert_eq!((cols, rows), (120, 40)),
        o => panic!("{o:?}"),
    }

    // Cerrar: sale de la lista, el shell muere y la vista recibe el aviso de fin.
    assert!(matches!(c.call(&Req::Kill { id, autoriza: None }).unwrap(), Res::Ok));
    assert!(!lista(&mut c).iter().any(|t| t.id == id));
    assert!(esperar(10, || !vivo(pid)), "el shell siguió vivo");
}

#[test]
fn el_shell_que_sale_solo_avisa_y_desaparece() {
    let d = banco("salida");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let mut c = app(&sock);
    let (id, pid) = spawn(&mut c, &d, Some("exit 3"));
    assert!(esperar(20, || !lista(&mut c).iter().any(|t| t.id == id)), "la terminal no se retiró");
    assert!(!vivo(pid));
}

#[test]
fn comando_inicial_y_primer_plano() {
    let d = banco("primer-plano");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let mut c = app(&sock);
    let (id, pid) = spawn(&mut c, &d, Some("Write-Output ('NODO-' + 'MOTOR'); ping -n 60 127.0.0.1"));
    assert!(esperar(20, || pantalla(&mut c, id).contains("NODO-MOTOR")), "{}", pantalla(&mut c, id));
    let fg = esperar(10, || match c.call(&Req::FgPgid { id }).unwrap() {
        Res::Pgid { pgid, .. } => pgid > 0 && pgid as u32 != pid,
        _ => false,
    });
    assert!(fg, "el primer plano no bajó del shell");
    let ping = match c.call(&Req::Info).unwrap() {
        Res::Info { terms, .. } => terms.into_iter().find(|t| t.id == id).and_then(|t| t.fg).unwrap(),
        o => panic!("{o:?}"),
    };
    assert_eq!(ping.name.to_lowercase(), "ping");
    assert_eq!(ping.cwd.as_deref().map(|p| p.trim_end_matches('\\').to_lowercase()), Some(d.to_string_lossy().to_lowercase()));
    // Cerrar mata también lo que corría dentro.
    c.call(&Req::Kill { id, autoriza: None }).unwrap();
    assert!(esperar(10, || !vivo(ping.pid) && !vivo(pid)), "ping o el shell siguieron vivos");
}

#[test]
fn sin_token_o_con_otro_no_entra_nadie() {
    let d = banco("saludo");
    let sock = d.join("motor.sock");
    let m = motor(&sock);
    assert!(Conn::open(&sock, "intruso").is_err(), "sin token entró");
    assert!(Conn::open_con(&sock, "intruso", Some(&"f".repeat(64))).is_err(), "con otro token entró");
    assert!(Conn::open_con(&sock, "intruso", Some(&TOKEN[..63])).is_err(), "con un prefijo entró");
    assert_eq!(app(&sock).hello.0, m.pid);
    let mut s = Stream::connect(&sock).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
    write_ctl(&mut s, 1, &Req::Info).unwrap();
    let f = read_frame(&mut s).unwrap().expect("respuesta");
    let r: Res = serde_json::from_slice(&f.payload).unwrap();
    assert!(matches!(r, Res::Err { .. }), "{r:?}");
}

#[test]
fn bytes_sin_saludo_no_llegan_a_la_terminal() {
    let d = banco("datos");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let mut c = app(&sock);
    let (id, _) = spawn(&mut c, &d, None);
    assert!(esperar(20, || pantalla(&mut c, id).contains("PS ")));
    let marca = d.join("escrito");
    let cmd = format!("New-Item -ItemType File '{}'\r", marca.display());
    let mut s = Stream::connect(&sock).unwrap();
    let mut marco = vec![KIND_DATA];
    marco.extend_from_slice(&id.to_le_bytes());
    marco.extend_from_slice(&(cmd.len() as u32).to_le_bytes());
    marco.extend_from_slice(cmd.as_bytes());
    s.write_all(&marco).unwrap();
    write_ctl(&mut s, 1, &Req::Hello { proto: PROTO, client: "x".into(), token: Some("mal".into()) }).unwrap();
    let _ = s.write_all(&marco);
    std::thread::sleep(Duration::from_millis(1500));
    assert!(!marca.exists(), "el intruso tecleó en la terminal");
    c.call(&Req::Write { id, data: cmd }).unwrap();
    assert!(esperar(15, || marca.exists()), "la app no pudo escribir");
}

/// La DACL de la tubería solo tiene al usuario que corre el motor.
#[test]
fn la_tuberia_solo_deja_al_usuario() {
    let d = banco("dacl");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let s = Stream::connect(&sock).unwrap();
    let sddl = unsafe {
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        let r = GetSecurityInfo(
            s.raw_handle(),
            SE_KERNEL_OBJECT,
            DACL_SECURITY_INFORMATION,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut sd,
        );
        assert_eq!(r, 0);
        let mut texto: *mut u16 = std::ptr::null_mut();
        let ok = ConvertSecurityDescriptorToStringSecurityDescriptorW(
            sd,
            SDDL_REVISION_1,
            DACL_SECURITY_INFORMATION,
            &mut texto,
            std::ptr::null_mut(),
        );
        assert_ne!(ok, 0);
        let mut n = 0;
        while *texto.add(n) != 0 {
            n += 1;
        }
        let t = String::from_utf16_lossy(std::slice::from_raw_parts(texto, n));
        LocalFree(texto as _);
        LocalFree(sd as _);
        t
    };
    let sid = arbrain_motor::tuberia::sid_actual().unwrap();
    assert!(sddl.starts_with("D:P"), "{sddl}");
    assert_eq!(sddl.matches("(A;").count(), 1, "{sddl}");
    assert!(sddl.contains(&format!(";;;{sid})")), "{sddl}");
}

#[test]
fn nadie_mas_toma_el_nombre_ni_arranca_otro_motor() {
    let d = banco("primera");
    let sock = d.join("motor.sock");
    let m = motor(&sock);
    let e = arbrain_motor::canal::Listener::bind(&sock).err().expect("dos instancias del mismo nombre");
    assert_eq!(e.kind(), std::io::ErrorKind::AddrInUse);
    let mut otro = std::process::Command::new(BIN).env("ARBRAIN_MOTOR_SOCK", &sock).spawn().unwrap();
    assert!(esperar(10, || matches!(otro.try_wait(), Ok(Some(_)))), "el segundo motor no salió");
    assert_eq!(app(&sock).hello.0, m.pid);
}

#[test]
fn se_apaga_cuando_la_app_suelta_su_stdin() {
    let d = banco("vigia");
    let sock = d.join("motor.sock");
    let mut m = motor(&sock);
    let mut c = app(&sock);
    let (_, hijo) = spawn(&mut c, &d, Some("ping -n 300 127.0.0.1"));
    drop(c);
    drop(m.stdin.take());
    assert!(esperar(10, || !vivo(m.pid)), "el motor siguió vivo sin la app");
    assert!(esperar(10, || !vivo(hijo)), "su terminal siguió viva");
}

#[test]
fn sin_linea_de_token_no_escucha() {
    let d = banco("sin-linea");
    let sock = d.join("motor.sock");
    let mut hijo = std::process::Command::new(BIN)
        .env("ARBRAIN_MOTOR_SOCK", &sock)
        .env("ARBRAIN_MOTOR_SECRETOS", "stdin")
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    hijo.stdin.take().unwrap().write_all(b"{}\n").unwrap();
    let fin = esperar(10, || matches!(hijo.try_wait(), Ok(Some(_))));
    if !fin {
        let _ = hijo.kill();
    }
    let _ = hijo.wait();
    assert!(fin, "el motor siguió sin token");
    assert!(Stream::connect(&sock).is_err());
}

#[test]
fn el_relevo_no_existe_en_windows() {
    let d = banco("relevo");
    let sock = d.join("motor.sock");
    let _m = motor(&sock);
    let st = std::process::Command::new(BIN)
        .arg("--relevo")
        .env("ARBRAIN_MOTOR_SOCK", &sock)
        .stderr(std::process::Stdio::null())
        .status()
        .unwrap();
    assert!(!st.success());
    let mut c = app(&sock);
    match c.call(&Req::Handoff).unwrap() {
        Res::Err { msg } => assert!(msg.contains("Windows"), "{msg}"),
        o => panic!("{o:?}"),
    }
}
