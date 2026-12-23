//! Read-only acceptance helper. Verifies with the same crate as Tauri v2.
use minisign_verify::{PublicKey, Signature};
use std::{error::Error, fs, path::Path};

fn canonical_version(v: &str) -> bool {
    let fields = v.split('.').collect::<Vec<_>>();
    fields.len() == 3
        && fields.iter().all(|s| {
            !s.is_empty()
                && s.len() <= 9
                && (s.len() == 1 || !s.starts_with('0'))
                && s.bytes().all(|b| b.is_ascii_digit())
        })
}

fn bounded(path: &Path, max: u64) -> Result<Vec<u8>, Box<dyn Error>> {
    let meta = fs::metadata(path)?;
    if !meta.is_file() || meta.len() > max {
        return Err("invalid input size".into());
    }
    let bytes = fs::read(path)?;
    if bytes.len() as u64 > max {
        return Err("invalid input size".into());
    }
    Ok(bytes)
}

fn run() -> Result<String, Box<dyn Error>> {
    let args = std::env::args_os().skip(1).collect::<Vec<_>>();
    if args.len() != 3 {
        return Err("expected key signature data".into());
    }
    let key = PublicKey::decode(std::str::from_utf8(&bounded(Path::new(&args[0]), 8192)?)?)?;
    let sig = Signature::decode(std::str::from_utf8(&bounded(Path::new(&args[1]), 16384)?)?)?;
    let bytes = bounded(Path::new(&args[2]), 32 * 1024 * 1024)?;
    key.verify(&bytes, &sig, false)?;
    // Only interpret the trusted comment after verification of both the signature
    // and its comment. Never accept an absent, ambiguous or noncanonical version.
    let mut versions = sig
        .trusted_comment()
        .split('\t')
        .filter_map(|s| s.strip_prefix("version:"));
    let v = versions
        .next()
        .filter(|v| canonical_version(v))
        .ok_or("missing signed version")?;
    if versions.next().is_some() {
        return Err("ambiguous signed version".into());
    }
    Ok(v.to_owned())
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(v) => {
            println!("{v}");
            std::process::ExitCode::SUCCESS
        }
        Err(_) => {
            eprintln!("Signature or signed version not verified.");
            std::process::ExitCode::FAILURE
        }
    }
}

#[test]
fn binds_canonical_triplets() {
    assert!(canonical_version("0.1.0"));
    for v in ["", "1.2", "v1.2.3", "01.2.3", "1.2.3\n", "1.2.3-beta"] {
        assert!(!canonical_version(v));
    }
}
