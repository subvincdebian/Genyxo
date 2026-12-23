//! P03 browser callback envelope. Parsing validates only transport metadata, not identity.
use std::net::{IpAddr, Ipv4Addr};

#[cfg(any(
    test,
    all(
        windows,
        any(feature = "native-account", feature = "native-account-lab")
    )
))]
#[path = "native_loopback.rs"]
pub(crate) mod native_loopback;

#[derive(Debug, Eq, PartialEq)]
enum CallbackError {
    WrongRequest,
    Malformed,
}

// Intentionally not Debug or Serialize: the authorization code and state are short-lived secrets.
struct Callback<'a> {
    code: &'a str,
    state: &'a str,
}

struct Request<'a> {
    peer: IpAddr,
    authority: &'a str,
    method: &'a str,
    target: &'a str,
    origin: &'a str,
    content_type: &'a str,
    body: &'a [u8],
}

fn read_callback<'a>(
    req: Request<'a>,
    port: u16,
    expected_origin: &str,
) -> Result<Callback<'a>, CallbackError> {
    // The listener itself must bind 127.0.0.1. Never accept a forwarded address/host.
    if port < 1024
        || req.peer != IpAddr::V4(Ipv4Addr::LOCALHOST)
        || req.authority != format!("127.0.0.1:{port}")
        || req.method != "POST"
        || req.target != "/oauth/native/callback"
        || expected_origin.is_empty()
        || expected_origin == "null"
        || req.origin != expected_origin
        || !req
            .content_type
            .eq_ignore_ascii_case("application/x-www-form-urlencoded")
    {
        return Err(CallbackError::WrongRequest);
    }
    if req.body.len() > 128 {
        return Err(CallbackError::Malformed);
    }
    let body = std::str::from_utf8(req.body).map_err(|_| CallbackError::Malformed)?;
    let mut code = None;
    let mut state = None;
    for item in body.split('&') {
        let (key, value) = item.split_once('=').ok_or(CallbackError::Malformed)?;
        if value.len() != 43
            || !value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        {
            return Err(CallbackError::Malformed);
        }
        match key {
            "code" if code.is_none() => code = Some(value),
            "state" if state.is_none() => state = Some(value),
            _ => return Err(CallbackError::Malformed),
        }
    }
    Ok(Callback {
        code: code.ok_or(CallbackError::Malformed)?,
        state: state.ok_or(CallbackError::Malformed)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "https://account.fixture.invalid";
    const CODE: &str = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
    const STATE: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefg";
    fn request(body: &[u8]) -> Request<'_> {
        Request {
            peer: IpAddr::V4(Ipv4Addr::LOCALHOST),
            authority: "127.0.0.1:54321",
            method: "POST",
            target: "/oauth/native/callback",
            origin: ORIGIN,
            content_type: "application/x-www-form-urlencoded",
            body,
        }
    }
    #[test]
    fn post_envelope_agrees_with_server_form_in_any_order() {
        let sample = format!("state={STATE}&code={CODE}");
        let result = read_callback(request(sample.as_bytes()), 54321, ORIGIN).unwrap();
        assert!(result.code == CODE && result.state == STATE);
    }
    #[test]
    fn refuses_other_authorities_origins_methods_or_query_carriage() {
        let make = || request(b"");
        for req in [
            Request {
                authority: "localhost:54321",
                ..make()
            },
            Request {
                authority: "127.0.0.1:54322",
                ..make()
            },
            Request {
                method: "GET",
                ..make()
            },
            Request {
                target: "/oauth/native/callback?ignored",
                ..make()
            },
            Request {
                peer: IpAddr::V4(Ipv4Addr::new(192, 0, 2, 1)),
                ..make()
            },
            Request {
                origin: "null",
                ..make()
            },
            Request {
                content_type: "application/json",
                ..make()
            },
        ] {
            assert!(matches!(
                read_callback(req, 54321, ORIGIN),
                Err(CallbackError::WrongRequest)
            ));
        }
    }
    #[test]
    fn refuses_missing_duplicate_extra_or_oversized_values() {
        for body in [
            format!("code={CODE}"),
            format!("code={CODE}&code={CODE}"),
            format!("x={CODE}&state={STATE}"),
            format!("code=%{CODE}&state={STATE}"),
            format!("code={CODE}&state={STATE}&unknown={CODE}"),
        ] {
            assert!(matches!(
                read_callback(request(body.as_bytes()), 54321, ORIGIN),
                Err(CallbackError::Malformed)
            ));
        }
    }
}
