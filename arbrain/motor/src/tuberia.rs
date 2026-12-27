//! Windows: el mismo cable PROTO 1 por una tubería con nombre (`\\.\pipe\arbrain-motor-<hash>`) en vez del socket
//! Unix. El nombre sale de la ruta del socket (`ARBRAIN_MOTOR_SOCK`), así la app, la web y el motor llegan al mismo
//! sin acordar nada más. Solo el usuario que corre el motor la abre (DACL con su SID), nunca desde otra máquina
//! (`PIPE_REJECT_REMOTE_CLIENTS`), y la primera instancia es del motor (`FILE_FLAG_FIRST_PIPE_INSTANCE`): si el nombre
//! ya existe, el motor no escucha.
//!
//! E/S superpuesta: con un handle síncrono, un `ReadFile` bloqueado detiene el `WriteFile` de otro hilo sobre la misma
//! tubería, y el motor lee y escribe cada conexión desde dos hilos.

use sha2::{Digest, Sha256};
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_ACCESS_DENIED, ERROR_BROKEN_PIPE, ERROR_FILE_NOT_FOUND,
    ERROR_IO_PENDING, ERROR_NO_DATA, ERROR_OPERATION_ABORTED, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED,
    ERROR_PIPE_NOT_CONNECTED, GENERIC_READ, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, ReadFile, WriteFile, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, OPEN_EXISTING,
    PIPE_ACCESS_DUPLEX, SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT,
};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, WaitNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::{
    CreateEventW, GetCurrentProcess, OpenProcessToken, WaitForSingleObject, INFINITE,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};

pub const PREFIJO: &str = r"\\.\pipe\";
const BUFFER: u32 = 64 * 1024;

/// Nombre de la tubería para una ruta de socket. Una ruta que ya es `\\.\pipe\…` se usa tal cual.
pub fn nombre(sock: &Path) -> String {
    let s = sock.to_string_lossy();
    if s.starts_with(PREFIJO) {
        return s.to_string();
    }
    let hash = Sha256::digest(s.as_bytes());
    let corto: String = hash.iter().take(8).map(|b| format!("{b:02x}")).collect();
    format!("{PREFIJO}arbrain-motor-{corto}")
}

fn ancho(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn error_de(codigo: u32) -> io::Error {
    io::Error::from_raw_os_error(codigo as i32)
}

struct Handle {
    h: HANDLE,
    cerrada: AtomicBool,
    /// Plazo de lectura en ms (0 = sin plazo).
    plazo_ms: AtomicU32,
}

unsafe impl Send for Handle {}
unsafe impl Sync for Handle {}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.h) };
    }
}

/// Un extremo conectado (cliente o servidor). `try_clone` comparte el mismo handle.
pub struct Stream(Arc<Handle>);

impl Stream {
    fn de(h: HANDLE) -> Stream {
        Stream(Arc::new(Handle {
            h,
            cerrada: AtomicBool::new(false),
            plazo_ms: AtomicU32::new(0),
        }))
    }

    pub fn connect<P: AsRef<Path>>(sock: P) -> io::Result<Stream> {
        let nombre = ancho(&nombre(sock.as_ref()));
        let t0 = Instant::now();
        loop {
            let h = unsafe {
                CreateFileW(
                    nombre.as_ptr(),
                    GENERIC_READ | GENERIC_WRITE,
                    0,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                    std::ptr::null_mut(),
                )
            };
            if h != INVALID_HANDLE_VALUE {
                return Ok(Stream::de(h));
            }
            let e = unsafe { GetLastError() };
            if e != ERROR_PIPE_BUSY || t0.elapsed() > Duration::from_secs(5) {
                return Err(if e == ERROR_FILE_NOT_FOUND {
                    io::Error::new(io::ErrorKind::NotFound, "no hay motor en esa tubería")
                } else {
                    error_de(e)
                });
            }
            unsafe { WaitNamedPipeW(nombre.as_ptr(), 1000) };
        }
    }

    pub fn try_clone(&self) -> io::Result<Stream> {
        Ok(Stream(self.0.clone()))
    }

    pub fn set_read_timeout(&self, plazo: Option<Duration>) -> io::Result<()> {
        let ms = plazo.map_or(0, |d| d.as_millis().clamp(1, u32::MAX as u128) as u32);
        self.0.plazo_ms.store(ms, Ordering::SeqCst);
        Ok(())
    }

    /// Corta la conexión: cancela la E/S en curso (el hilo que lee ve fin) y ninguna operación nueva pasa.
    pub fn shutdown(&self, _como: std::net::Shutdown) -> io::Result<()> {
        self.0.cerrada.store(true, Ordering::SeqCst);
        unsafe { CancelIoEx(self.0.h, std::ptr::null()) };
        Ok(())
    }

    pub fn raw_handle(&self) -> HANDLE {
        self.0.h
    }

    fn io(&self, leer: bool, ptr: *mut u8, len: usize) -> io::Result<usize> {
        let h = &self.0;
        if h.cerrada.load(Ordering::SeqCst) {
            return if leer {
                Ok(0)
            } else {
                Err(io::ErrorKind::BrokenPipe.into())
            };
        }
        let evento = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
        if evento.is_null() {
            return Err(io::Error::last_os_error());
        }
        let mut ov: OVERLAPPED = unsafe { std::mem::zeroed() };
        ov.hEvent = evento;
        let len = len.min(u32::MAX as usize) as u32;
        let ok = unsafe {
            if leer {
                ReadFile(h.h, ptr, len, std::ptr::null_mut(), &mut ov)
            } else {
                WriteFile(h.h, ptr, len, std::ptr::null_mut(), &mut ov)
            }
        };
        let mut codigo = 0;
        if ok == 0 {
            codigo = unsafe { GetLastError() };
        }
        let mut hecho = 0u32;
        let r = if ok != 0 || codigo == ERROR_IO_PENDING {
            let plazo = h.plazo_ms.load(Ordering::SeqCst);
            let espera = if leer && plazo > 0 { plazo } else { INFINITE };
            let w = unsafe { WaitForSingleObject(evento, espera) };
            if w == WAIT_TIMEOUT {
                unsafe {
                    CancelIoEx(h.h, &ov);
                    GetOverlappedResult(h.h, &ov, &mut hecho, 1);
                }
                Err(io::Error::new(io::ErrorKind::TimedOut, "el motor no respondió a tiempo"))
            } else if w != WAIT_OBJECT_0 {
                Err(io::Error::last_os_error())
            } else if unsafe { GetOverlappedResult(h.h, &ov, &mut hecho, 1) } != 0 {
                Ok(hecho as usize)
            } else {
                Err(error_de(unsafe { GetLastError() }))
            }
        } else {
            Err(error_de(codigo))
        };
        unsafe { CloseHandle(evento) };
        match r {
            Err(e) if leer && fin_de_tuberia(&e) => Ok(0),
            Err(e) if fin_de_tuberia(&e) => Err(io::Error::new(io::ErrorKind::BrokenPipe, e)),
            otro => otro,
        }
    }
}

fn fin_de_tuberia(e: &io::Error) -> bool {
    matches!(
        e.raw_os_error().map(|c| c as u32),
        Some(ERROR_BROKEN_PIPE | ERROR_PIPE_NOT_CONNECTED | ERROR_NO_DATA | ERROR_OPERATION_ABORTED)
    )
}

impl io::Read for Stream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.io(true, buf.as_mut_ptr(), buf.len())
    }
}

impl io::Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.io(false, buf.as_ptr() as *mut u8, buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// DACL protegida que solo deja entrar al usuario que corre el proceso (SDDL `D:P(A;;GA;;;<SID>)`).
struct Seguridad(PSECURITY_DESCRIPTOR);

impl Seguridad {
    fn solo_usuario() -> io::Result<Seguridad> {
        let sid = sid_actual()?;
        let sddl = ancho(&format!("D:P(A;;GA;;;{sid})"));
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        let ok = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &mut sd,
                std::ptr::null_mut(),
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Seguridad(sd))
    }
}

impl Drop for Seguridad {
    fn drop(&mut self) {
        unsafe { LocalFree(self.0 as _) };
    }
}

/// SID del usuario del proceso, en texto (`S-1-5-21-…`).
pub fn sid_actual() -> io::Result<String> {
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut largo = 0u32;
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut largo);
        let mut buf = vec![0u64; (largo as usize).div_ceil(8)];
        let ok = GetTokenInformation(token, TokenUser, buf.as_mut_ptr() as *mut _, largo, &mut largo);
        CloseHandle(token);
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        let usuario = &*(buf.as_ptr() as *const TOKEN_USER);
        let mut texto: *mut u16 = std::ptr::null_mut();
        if ConvertSidToStringSidW(usuario.User.Sid, &mut texto) == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut n = 0;
        while *texto.add(n) != 0 {
            n += 1;
        }
        let sid = String::from_utf16_lossy(std::slice::from_raw_parts(texto, n));
        LocalFree(texto as _);
        Ok(sid)
    }
}

/// El lado del motor: siempre deja una instancia esperando para que un cliente nuevo no encuentre la tubería vacía.
pub struct Listener {
    nombre: Vec<u16>,
    seguridad: Seguridad,
    siguiente: Mutex<HANDLE>,
}

unsafe impl Send for Listener {}
unsafe impl Sync for Listener {}

impl Listener {
    pub fn bind<P: AsRef<Path>>(sock: P) -> io::Result<Listener> {
        let nombre = ancho(&nombre(sock.as_ref()));
        let seguridad = Seguridad::solo_usuario()?;
        let h = instancia(&nombre, &seguridad, true)?;
        Ok(Listener {
            nombre,
            seguridad,
            siguiente: Mutex::new(h),
        })
    }

    pub fn accept(&self) -> io::Result<Stream> {
        let mut siguiente = self.siguiente.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let h = *siguiente;
        let evento = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
        if evento.is_null() {
            return Err(io::Error::last_os_error());
        }
        let mut ov: OVERLAPPED = unsafe { std::mem::zeroed() };
        ov.hEvent = evento;
        let mut hecho = 0u32;
        let conectado = unsafe { ConnectNamedPipe(h, &mut ov) } != 0 || {
            let e = unsafe { GetLastError() };
            e == ERROR_PIPE_CONNECTED
                || (e == ERROR_IO_PENDING && unsafe { GetOverlappedResult(h, &ov, &mut hecho, 1) } != 0)
        };
        let fallo = io::Error::last_os_error();
        unsafe { CloseHandle(evento) };
        *siguiente = instancia(&self.nombre, &self.seguridad, false)?;
        if conectado {
            Ok(Stream::de(h))
        } else {
            unsafe { CloseHandle(h) };
            Err(fallo)
        }
    }

    pub fn incoming(&self) -> impl Iterator<Item = io::Result<Stream>> + '_ {
        std::iter::repeat_with(move || self.accept())
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        let h = *self.siguiente.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        unsafe { CloseHandle(h) };
    }
}

fn instancia(nombre: &[u16], seguridad: &Seguridad, primera: bool) -> io::Result<HANDLE> {
    let sa = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: seguridad.0,
        bInheritHandle: 0,
    };
    let primera = if primera { FILE_FLAG_FIRST_PIPE_INSTANCE } else { 0 };
    let h = unsafe {
        CreateNamedPipeW(
            nombre.as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | primera,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            BUFFER,
            BUFFER,
            0,
            &sa,
        )
    };
    if h == INVALID_HANDLE_VALUE {
        let e = unsafe { GetLastError() };
        return Err(if e == ERROR_ACCESS_DENIED {
            io::Error::new(io::ErrorKind::AddrInUse, "la tubería del motor ya existe")
        } else {
            error_de(e)
        });
    }
    Ok(h)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nombre_estable_y_corto() {
        assert_eq!(
            nombre(Path::new(r"C:\x\config\motor.sock")),
            nombre(Path::new(r"C:\x\config\motor.sock"))
        );
        assert_eq!(
            nombre(Path::new(r"C:\x\config\motor.sock")),
            r"\\.\pipe\arbrain-motor-e5e58cf456963bbd"
        );
        assert_eq!(nombre(Path::new(r"\\.\pipe\propia")), r"\\.\pipe\propia");
    }
}
