//! P05 proof of local consent semantics; not wired to IPC, files, model providers, or network.
//! Callers must establish identity and source revision at the trusted OS/backend boundary.
//! The eventual sender must validate/consume immediately before transmitting the reviewed bytes.
#[derive(Clone, Debug, Eq, PartialEq)]
struct Scope {
    account: u64,
    tenant: Option<u64>,
    project: u64,
    // Rust-owned session generation; not an ID accepted from the renderer.
    session: u64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct Preview {
    scope: Scope,
    source: u64,
    // Opaque revisions computed by the dedicated reading component from the exact immutable inputs.
    revision: [u8; 32],
    excerpt: [u8; 32],
    recipient: String,
    model: String,
    max_credits: u64,
    expires_at: u64,
}

#[derive(Debug, Eq, PartialEq)]
enum Denied {
    BadPreview,
    ConsentMissing,
    Expired,
    Changed,
    Revoked,
    AlreadyUsed,
}

struct TransferConsent {
    preview: Preview,
    approved_at: u64,
    status: State,
}

enum State {
    Approved,
    Used,
    Revoked,
}

impl TransferConsent {
    /// Must only be called by the trusted confirmation controller. A preview does not grant access.
    fn approve(preview: Preview, now: u64, explicitly_confirmed: bool) -> Result<Self, Denied> {
        if !explicitly_confirmed {
            return Err(Denied::ConsentMissing);
        }
        if preview.scope.account == 0
            || preview.scope.tenant == Some(0)
            || preview.scope.project == 0
            || preview.scope.session == 0
            || preview.source == 0
            || !token(&preview.recipient)
            || !token(&preview.model)
        {
            return Err(Denied::BadPreview);
        }
        // Timestamp is from a monotonic, process-local clock. Sessions invalidate on restart.
        if now >= preview.expires_at || preview.expires_at - now > 120_000 {
            return Err(Denied::Expired);
        }
        Ok(Self {
            preview,
            approved_at: now,
            status: State::Approved,
        })
    }

    fn revoke(&mut self) {
        self.status = State::Revoked;
    }

    /// Shared check for a queued job before source access; never a substitute for OS path validation.
    fn check(&self, current: &Preview, now: u64, quoted_credits: u64) -> Result<(), Denied> {
        match self.status {
            State::Revoked => return Err(Denied::Revoked),
            State::Used => return Err(Denied::AlreadyUsed),
            State::Approved => (),
        }
        if now < self.approved_at || now >= self.preview.expires_at {
            return Err(Denied::Expired);
        }
        if current != &self.preview || quoted_credits > self.preview.max_credits {
            return Err(Denied::Changed);
        }
        Ok(())
    }

    /// Single use. An uncertain network result cannot reopen this permission for another dispatch.
    fn consume(&mut self, current: &Preview, now: u64, quoted_credits: u64) -> Result<(), Denied> {
        self.check(current, now, quoted_credits)?;
        self.status = State::Used;
        Ok(())
    }
}

fn token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 96
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'_' | b'-' | b'.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Preview {
        Preview {
            scope: Scope {
                account: 17,
                tenant: Some(1),
                project: 3,
                session: 9,
            },
            source: 12,
            revision: [1; 32],
            excerpt: [2; 32],
            recipient: "fixture-provider".into(),
            model: "fixture-model".into(),
            max_credits: 5,
            expires_at: 3000,
        }
    }

    #[test]
    fn denies_without_decision_and_expired_or_invalid_groups() {
        let p = sample();
        assert!(matches!(
            TransferConsent::approve(p.clone(), 100, false),
            Err(Denied::ConsentMissing)
        ));
        assert!(matches!(
            TransferConsent::approve(p.clone(), 3000, true),
            Err(Denied::Expired)
        ));
        let mut wrong = p.clone();
        wrong.scope.tenant = Some(0);
        assert!(matches!(
            TransferConsent::approve(wrong, 100, true),
            Err(Denied::BadPreview)
        ));
        let g = TransferConsent::approve(p.clone(), 100, true).unwrap();
        assert_eq!(g.check(&p, 99, 5), Err(Denied::Expired));
        assert_eq!(g.check(&p, 3000, 5), Err(Denied::Expired));
    }

    #[test]
    fn changes_in_scope_bytes_recipient_or_price_require_new_confirmation() {
        let p = sample();
        let g = TransferConsent::approve(p.clone(), 100, true).unwrap();
        let mut candidates = Vec::new();
        let mut q = p.clone();
        q.scope.session += 1;
        candidates.push(q);
        let mut q = p.clone();
        q.scope.project += 1;
        candidates.push(q);
        let mut q = p.clone();
        q.scope.tenant = None;
        candidates.push(q);
        let mut q = p.clone();
        q.scope.account += 1;
        candidates.push(q);
        let mut q = p.clone();
        q.revision = [3; 32];
        candidates.push(q);
        let mut q = p.clone();
        q.excerpt = [3; 32];
        candidates.push(q);
        let mut q = p.clone();
        q.recipient = "fallback-provider".into();
        candidates.push(q);
        let mut q = p.clone();
        q.model = "different-model".into();
        candidates.push(q);
        for q in candidates {
            assert_eq!(g.check(&q, 150, 5), Err(Denied::Changed));
        }
        assert_eq!(g.check(&p, 150, 6), Err(Denied::Changed));
        assert_eq!(g.check(&p, 150, 5), Ok(()));
    }

    #[test]
    fn revoke_after_queue_read_and_no_implicit_resend() {
        let p = sample();
        let mut g = TransferConsent::approve(p.clone(), 100, true).unwrap();
        assert_eq!(g.check(&p, 150, 4), Ok(()));
        g.revoke();
        assert_eq!(g.consume(&p, 151, 4), Err(Denied::Revoked));
        let mut fresh = TransferConsent::approve(p.clone(), 200, true).unwrap();
        assert_eq!(fresh.consume(&p, 201, 3), Ok(()));
        assert_eq!(fresh.consume(&p, 202, 3), Err(Denied::AlreadyUsed));
    }
}
