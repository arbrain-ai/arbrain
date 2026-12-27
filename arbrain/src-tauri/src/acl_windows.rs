//! Carpetas privadas en Windows: solo el usuario actual y SYSTEM, sin herencia (el equivalente del `0o700` de Unix).
//! Siempre por SID, nunca por nombre: «Administradores», «SYSTEM» y el propio usuario se traducen según el idioma.
//! El helper de Node hace lo mismo con `icacls` (`server/src/privado.ts`).

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::null_mut;
use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, ERROR_SUCCESS, HANDLE};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SetNamedSecurityInfoW,
    SDDL_REVISION_1, SE_FILE_OBJECT,
};
use windows_sys::Win32::Security::{
    GetSecurityDescriptorDacl, GetTokenInformation, TokenUser, ACL, DACL_SECURITY_INFORMATION,
    PROTECTED_DACL_SECURITY_INFORMATION, TOKEN_QUERY, TOKEN_USER,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

fn ancho(texto: &OsStr) -> Vec<u16> {
    texto.encode_wide().chain(std::iter::once(0)).collect()
}

unsafe fn texto_de(p: *const u16) -> String {
    let mut n = 0;
    while *p.add(n) != 0 {
        n += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(p, n))
}

/// SID del usuario del proceso, en texto (`S-1-5-21-…`).
fn sid_del_usuario() -> Option<String> {
    unsafe {
        let mut token: HANDLE = null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return None;
        }
        let mut largo = 0u32;
        GetTokenInformation(token, TokenUser, null_mut(), 0, &mut largo);
        // u64 y no u8: TOKEN_USER lleva punteros y se lee alineado.
        let mut buf = vec![0u64; (largo as usize).div_ceil(8).max(1)];
        let leido = GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), largo, &mut largo) != 0;
        CloseHandle(token);
        if !leido {
            return None;
        }
        let usuario = &*(buf.as_ptr() as *const TOKEN_USER);
        let mut texto: *mut u16 = null_mut();
        if ConvertSidToStringSidW(usuario.User.Sid, &mut texto) == 0 {
            return None;
        }
        let sid = texto_de(texto);
        LocalFree(texto.cast());
        Some(sid)
    }
}

/// DACL de solo-usuario-y-SYSTEM, protegido (sin heredar de la carpeta madre) y heredable por lo que nazca dentro.
pub fn solo_usuario(carpeta: &Path) -> bool {
    let Some(sid) = sid_del_usuario() else { return false };
    let sddl = ancho(OsStr::new(&format!("D:P(A;OICI;FA;;;{sid})(A;OICI;FA;;;SY)")));
    let ruta = ancho(carpeta.as_os_str());
    unsafe {
        let mut descriptor = null_mut();
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), SDDL_REVISION_1, &mut descriptor, null_mut()) == 0 {
            return false;
        }
        let (mut presente, mut por_omision) = (0, 0);
        let mut dacl: *mut ACL = null_mut();
        let obtenido = GetSecurityDescriptorDacl(descriptor, &mut presente, &mut dacl, &mut por_omision) != 0 && presente != 0;
        let ok = obtenido
            && SetNamedSecurityInfoW(
                ruta.as_ptr().cast_mut(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                dacl,
                null_mut(),
            ) == ERROR_SUCCESS;
        LocalFree(descriptor);
        ok
    }
}

/// Para las pruebas de otros módulos: ¿la ACL de `ruta` es protegida y concede solo al usuario y a SYSTEM?
#[cfg(test)]
pub(crate) fn es_solo_usuario_y_system(ruta: &Path) -> bool {
    let sddl = tests::sddl_de(ruta);
    let mut sids = tests::concedidos(&sddl);
    sids.sort();
    let mut esperados = vec![sid_del_usuario().unwrap(), "SY".to_string()];
    esperados.sort();
    sddl.starts_with("D:P") && sids == esperados
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Security::Authorization::{
        ConvertSecurityDescriptorToStringSecurityDescriptorW, GetNamedSecurityInfoW,
    };

    /// DACL de `ruta` en SDDL, tal como lo guarda Windows.
    pub(super) fn sddl_de(ruta: &Path) -> String {
        let ruta = ancho(ruta.as_os_str());
        unsafe {
            let mut descriptor = null_mut();
            let r = GetNamedSecurityInfoW(
                ruta.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                &mut descriptor,
            );
            assert_eq!(r, ERROR_SUCCESS, "no se pudo leer la ACL");
            let mut texto: *mut u16 = null_mut();
            assert!(
                ConvertSecurityDescriptorToStringSecurityDescriptorW(descriptor, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &mut texto, null_mut()) != 0
            );
            let sddl = texto_de(texto);
            LocalFree(texto.cast());
            LocalFree(descriptor);
            sddl
        }
    }

    /// Los SID de cada ACE concedida (`(A;…;…;;;<sid>)`) de un SDDL.
    pub(super) fn concedidos(sddl: &str) -> Vec<String> {
        let usuario = sid_del_usuario().unwrap();
        sddl.split('(')
            .skip(1)
            .map(|a| a.trim_end_matches(')').split(';').collect::<Vec<_>>())
            .inspect(|campos| assert_eq!(campos[0], "A", "solo se concede: {campos:?}"))
            // SDDL abrevia al administrador integrado (RID 500) como LA.
            .map(|campos| if campos[5] == "LA" && usuario.ends_with("-500") { usuario.clone() } else { campos[5].to_string() })
            .collect()
    }

    #[test]
    fn carpeta_queda_solo_para_el_usuario_y_system() {
        let dir = std::env::temp_dir().join(format!("arbrain-acl-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let antes = concedidos(&sddl_de(&dir));
        assert!(antes.len() > 2, "la carpeta de prueba debía nacer con permisos heredados más amplios: {antes:?}");

        assert!(solo_usuario(&dir));

        let usuario = sid_del_usuario().unwrap();
        let sddl = sddl_de(&dir);
        assert!(sddl.starts_with("D:P"), "sin herencia (protegida): {sddl}");
        let mut sids = concedidos(&sddl);
        sids.sort();
        let mut esperados = vec![usuario.clone(), "SY".to_string()];
        esperados.sort();
        assert_eq!(sids, esperados, "solo el usuario y SYSTEM: {sddl}");

        // Lo que nace dentro hereda lo mismo.
        let hijo = dir.join("secreto.txt");
        std::fs::write(&hijo, "x").unwrap();
        let mut sids_hijo = concedidos(&sddl_de(&hijo));
        sids_hijo.sort();
        assert_eq!(sids_hijo, esperados, "el archivo hereda solo usuario y SYSTEM");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ruta_inexistente_no_se_da_por_privada() {
        assert!(!solo_usuario(Path::new(r"C:\dev\no-existe-arbrain-acl\x")));
    }
}
