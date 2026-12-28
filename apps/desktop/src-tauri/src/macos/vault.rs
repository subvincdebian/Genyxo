use crate::native_windows_auth::{Check, Scope, valid_bearer};
use security_framework::passwords::{
    delete_generic_password, get_generic_password, set_generic_password,
};
use std::sync::Mutex;

#[cfg(not(feature = "native-account-dev"))]
const SERVICE: &str = "Genyxo Desktop";
#[cfg(feature = "native-account-dev")]
const SERVICE: &str = "Genyxo Desktop Dev";
const ACCOUNT: &str = "Workspace";
const MISSING: i32 = -25300;

pub(crate) struct Vault(Place);

enum Place {
    Keychain(&'static str),
    Memory(Mutex<Option<String>>),
}

impl Vault {
    pub(crate) fn remembered() -> Self {
        Self(Place::Keychain(SERVICE))
    }

    pub(crate) fn create(_: Scope) -> Check<Self> {
        Ok(Self(Place::Memory(Mutex::default())))
    }

    pub(crate) fn save(&mut self, value: &str) -> Check<()> {
        if !valid_bearer(value) {
            return Err(());
        }
        match &self.0 {
            Place::Keychain(service) => {
                let set = || set_generic_password(service, ACCOUNT, value.as_bytes());
                set()
                    .or_else(|_| delete_generic_password(service, ACCOUNT).and_then(|()| set()))
                    .map_err(|_| ())
            }
            Place::Memory(kept) => {
                *kept.lock().map_err(|_| ())? = Some(value.to_owned());
                Ok(())
            }
        }
    }

    pub(crate) fn read(&self) -> Check<String> {
        match &self.0 {
            Place::Keychain(service) => get_generic_password(service, ACCOUNT)
                .ok()
                .and_then(|raw| String::from_utf8(raw).ok()),
            Place::Memory(kept) => kept.lock().map_err(|_| ())?.clone(),
        }
        .filter(|value| valid_bearer(value))
        .ok_or(())
    }

    pub(crate) fn erase(&self) -> Check<()> {
        match &self.0 {
            Place::Keychain(service) => match delete_generic_password(service, ACCOUNT) {
                Err(error) if error.code() != MISSING => Err(()),
                _ => Ok(()),
            },
            Place::Memory(kept) => {
                *kept.lock().map_err(|_| ())? = None;
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round(mut vault: Vault) {
        assert!(vault.read().is_err());
        assert!(vault.save("a b").is_err());
        vault.save("fixture-one").unwrap();
        vault.save("fixture-two").unwrap();
        assert_eq!(vault.read().as_deref(), Ok("fixture-two"));
        vault.erase().unwrap();
        vault.erase().unwrap();
        assert!(vault.read().is_err());
    }

    #[test]
    fn a_session_is_replaced_read_and_erased() {
        round(Vault::create(Scope::Account).unwrap());
        if std::env::var_os("CI").is_some() {
            round(Vault(Place::Keychain("Genyxo Desktop Test")));
        }
    }
}
