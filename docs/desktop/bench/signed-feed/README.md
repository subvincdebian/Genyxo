# Checking a signed feed without installation

This is a Release/QA test environment, not an update mechanism of the installed Genyxo Desktop. It checks a real local NSIS, signs **a copy of it** with a one-time Tauri key and starts an HTTPS server only on `127.0.0.1` with a random port. Metadata and artifact are checked separately: static Tauri JSON is not signed by itself. The version from the verified package signature is compared with the version from the signed manifest. The verifier uses the same [minisign-verify](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/Cargo.toml) as the upstream Tauri plugin. This does not replace the Authenticode signature.

## Repeating on Windows

Node 24, Cargo, OpenSSL 3 with `-addext` support, the Tauri CLI from the Desktop lockfile and an already built local NSIS in `apps/desktop/src-tauri/target` are needed. Product keys are not needed. From the repository root, in PowerShell:

```powershell
$bench = 'docs/desktop/bench/signed-feed'
$manifest = "$bench/verifier/Cargo.toml"
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'genyxo-signed-feed-verifier-0.3.2'
cargo build --manifest-path $manifest --locked --release
if ($LASTEXITCODE -ne 0) { throw 'Verifier was not built' }
cargo test --manifest-path $manifest --locked
if ($LASTEXITCODE -ne 0) { throw 'Verifier tests failed' }
$verifier = Join-Path $env:CARGO_TARGET_DIR 'release/genyxo-test-signed-feed.exe'
$cli = (Resolve-Path 'apps/desktop/node_modules/@tauri-apps/cli/tauri.js').Path
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
# Choose a specific built package; do not take the first *.exe from another build.
$artifact = 'apps/desktop/src-tauri/target/windows-menu-navigation-f717d397/Genyxo Desktop Workspace_0.1.0_x64-setup.exe'
node "$bench/rehearse.mjs" $artifact $cli $openssl $verifier
if ($LASTEXITCODE -ne 0) { throw 'Signed feed check failed' }
```

If the Desktop dependencies are installed in an isolated copy of the checkout, set `$cli` to the absolute path of the **same pinned** CLI there. Do not pass working keys or external server addresses. The test environment creates temporary keys only in a separate profile folder; normally and on a check error it is removed. On forced termination, delete only the temporary `genyxo-feed-qa-…` directory created by this run, after checking the owner and path. No system trust, installed program or user sessions are changed. When there is no certificate, package or verifier, the result cannot be "no updates".

## Result of 22 December 2026

Windows x64, Node 24.19.0, Tauri CLI 2.13.1, OpenSSL 3.5.7, a separate Cargo.lock with one dependency `minisign-verify 0.3.2`. The SHA-256 of the real NSIS `0.1.0` matched before and after: `f717d39724bacc5c0e2f9a5ea3a1ea1af8c882ca5747e7d56548c8fc3984e3e7`.

| Check                                                             | Observation                                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Newer than the stated control version `0.0.0`                     | Manifest, its signature and the package received. Both signatures and the version verified. |
| Current `0.1.0` stated                                            | Only the manifest and signature checked. The package is not downloaded.                     |
| Manifest missing                                                  | Availability error, not "up to date".                                                       |
| Bytes of the signed manifest changed                              | Refusal before reading the package.                                                         |
| Bytes of the package changed                                      | Refusal at artifact check.                                                                  |
| Signed manifest version does not match the signed package version | Refusal; the version is not declared verified.                                              |
| No Windows x64                                                    | Incompatibility; the package was not read.                                                  |
| Client does not trust the test TLS certificate                    | No HTTPS session; the server received no HTTP request.                                      |

**Eight checks of the test environment passed.** The comparison with `0.0.0` does not mean that this version was ever installed. There is no released feed, release key, menu check of an installed client, N−1→N installation, Authenticode, rollback or macOS acceptance. Do not activate the production button on the basis of this result.

Before admitting an update, separately install QA N−1 into another directory/profile. Leave an ordinary valid draft in the main window and an open diff/transferred view in Code. Since [Tauri exits the application before installation on Windows](https://v2.tauri.app/plugin/updater/#windows-before-exit-hook), a check without installation must not close the windows. Installation may start only with confirmation and after a successful commit of the permitted state of both windows. Check restoration of permitted tabs without a temporary session, resending or reapplying a patch. A save error must keep the current version. No such acceptance was carried out.
