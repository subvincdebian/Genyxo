//! Random identifiers and the token format shared by the product and the lab.
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};

pub(crate) use crate::os::vault::Vault;
pub(crate) type Check<T> = Result<T, ()>;
pub(crate) const MAX_TOKEN: usize = 2_048;

pub(crate) enum Scope {
    #[cfg(feature = "native-account")]
    Account,
    #[cfg(feature = "native-account-lab")]
    SyntheticLab,
}

pub(crate) fn random() -> Check<String> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(|_| ())?;
    Ok(URL_SAFE_NO_PAD.encode(random))
}

pub(crate) fn valid_bearer(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= MAX_TOKEN
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-' | b'~'))
}
