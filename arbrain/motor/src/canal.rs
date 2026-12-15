//! Transporte del cable PROTO 1: socket Unix en macOS y Linux, tubería con nombre en Windows (`tuberia`).
//! Los dos exponen `Stream::connect`, `Listener::bind`, `incoming`, `try_clone`, `set_read_timeout` y `shutdown`.

#[cfg(windows)]
pub use crate::tuberia::{Listener, Stream};
#[cfg(unix)]
pub use std::os::unix::net::{UnixListener as Listener, UnixStream as Stream};
