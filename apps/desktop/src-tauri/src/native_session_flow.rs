//! P03 session orchestration specification; test-only.
//! No real credentials or IPC. A real Rust adapter must establish owner, bind and
//! exchange the callback according to Account's protocol, and use an OS vault.
#![cfg(test)]

use std::sync::Arc;

const MAX_ATTEMPT_MS: u64 = 120_000;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Owner {
    account: u64,
    tenant: Option<u64>,
    device: u64,
}

impl Owner {
    fn valid(self) -> bool {
        self.account != 0 && self.tenant != Some(0) && self.device != 0
    }
}

#[derive(Clone)]
struct Attempt(Arc<()>);

impl Attempt {
    fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

struct Pending {
    binding: Attempt,
    owner: Owner,
    expires_at: u64,
}

#[derive(Clone)]
struct Lease(Arc<()>);

struct Active {
    owner: Owner,
    lease: Lease,
    expires_at: u64,
}

// This fixture carries no real secret. The analogous real value must be private,
// non-serializable and non-loggable. The flow never copies it into a view or lease.
struct CredentialFixture;

struct VerifiedOutcome {
    // Only an Account exchange adapter could author this outcome in production.
    // A well-formed loopback callback is not proof of owner identity or a sign-in.
    binding: Attempt,
    owner: Owner,
    decision: Decision,
}

enum Decision {
    Issued {
        credential: CredentialFixture,
        session_expires_at: u64,
    },
    Rejected,
}

// Dedicated owner-scoped storage. No reads/fallback in this specification.
// Erase is idempotent. An error from put or erase does not guarantee no effect.
trait OsVault {
    fn put(&mut self, owner: Owner, credential: CredentialFixture) -> Result<(), ()>;
    fn erase(&mut self, owner: Owner) -> Result<(), ()>;
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Denied {
    WrongOwner,
    NoOwner,
    AttemptStale,
    Expired,
    Rejected,
    AlreadySignedIn,
    VaultUnavailable,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum View {
    SignedOut,
    AwaitingBrowser,
    SignedIn,
    CredentialStoreUnavailable,
}

struct Session<V> {
    vault: V,
    owner: Option<Owner>,
    pending: Option<Pending>,
    active: Option<Active>,
    // Only to retry failed deletion; never accessible as an active credential.
    needs_erase: Option<Owner>,
    last_now: u64,
}

impl<V: OsVault> Session<V> {
    fn new(vault: V) -> Self {
        Self {
            vault,
            owner: None,
            pending: None,
            active: None,
            needs_erase: None,
            last_now: 0,
        }
    }

    fn erase(&mut self, owner: Owner) -> Result<(), Denied> {
        self.needs_erase = Some(owner);
        self.vault
            .erase(owner)
            .map_err(|()| Denied::VaultUnavailable)?;
        self.needs_erase = None;
        Ok(())
    }

    // Drop all authority before a potentially failing vault operation.
    fn invalidate(&mut self) -> Result<(), Denied> {
        self.pending = None;
        let slot = self.active.take().map(|a| a.owner).or(self.needs_erase);
        if let Some(owner) = slot {
            self.erase(owner)?;
        }
        Ok(())
    }

    fn switch(&mut self, selected: Owner) -> Result<(), Denied> {
        self.logout()?;
        if !selected.valid() {
            return Err(Denied::WrongOwner);
        }
        self.owner = Some(selected);
        Ok(())
    }

    fn logout(&mut self) -> Result<(), Denied> {
        self.owner = None;
        self.invalidate()
    }

    fn observe(&mut self, now: u64) -> Result<(), Denied> {
        if now < self.last_now {
            self.invalidate()?;
            return Err(Denied::Expired);
        }
        self.last_now = now;
        if self.active.as_ref().is_some_and(|a| now >= a.expires_at) {
            self.invalidate()?;
        }
        if self.needs_erase.is_some() {
            return Err(Denied::VaultUnavailable);
        }
        Ok(())
    }

    fn begin(&mut self, now: u64, expires_at: u64) -> Result<Attempt, Denied> {
        self.observe(now)?;
        let owner = self.owner.ok_or(Denied::NoOwner)?;
        if self.active.is_some() {
            return Err(Denied::AlreadySignedIn);
        }
        if now >= expires_at || expires_at - now > MAX_ATTEMPT_MS {
            return Err(Denied::Expired);
        }

        // Each Arc identity is unique while any earlier callback can still hold it.
        // It is not OAuth state, is never serialized, and is never minted by IPC.
        let binding = Attempt(Arc::new(()));
        self.pending = Some(Pending {
            binding: binding.clone(),
            owner,
            expires_at,
        });
        Ok(binding)
    }

    fn take_current(&mut self, binding: &Attempt, now: u64) -> Result<Pending, Denied> {
        self.observe(now)?;
        match &self.pending {
            Some(p) if p.binding.same(binding) => (),
            _ => return Err(Denied::AttemptStale),
        }
        let pending = self.pending.take().ok_or(Denied::AttemptStale)?;
        if now >= pending.expires_at {
            return Err(Denied::Expired);
        }
        Ok(pending)
    }

    fn cancel(&mut self, binding: &Attempt, now: u64) -> Result<(), Denied> {
        self.take_current(binding, now)?;
        Ok(())
    }

    fn commit(&mut self, outcome: VerifiedOutcome, now: u64) -> Result<Lease, Denied> {
        // Consume the matching attempt on any outcome, including rejection,
        // wrong owner, or failed persistence. Replays cannot retry a put.
        let pending = self.take_current(&outcome.binding, now)?;
        if self.owner != Some(pending.owner) || pending.owner != outcome.owner {
            return Err(Denied::WrongOwner);
        }
        let Decision::Issued {
            credential,
            session_expires_at,
        } = outcome.decision
        else {
            return Err(Denied::Rejected);
        };
        if now >= session_expires_at {
            return Err(Denied::Expired);
        }
        if self.vault.put(pending.owner, credential).is_err() {
            // put can have persisted even if its acknowledgement was lost.
            // On any uncertainty, prevent access and keep a deletion obligation.
            let _ = self.erase(pending.owner);
            return Err(Denied::VaultUnavailable);
        }
        let lease = Lease(Arc::new(()));
        self.active = Some(Active {
            owner: pending.owner,
            lease: lease.clone(),
            expires_at: session_expires_at,
        });
        Ok(lease)
    }

    // Stale consumers (profile view, subscriptions, history) must recheck this
    // lease for each access; no previously issued lease re-activates on sign-in.
    fn owner_for(&mut self, lease: &Lease, now: u64) -> Result<Owner, Denied> {
        self.observe(now)?;
        self.active
            .as_ref()
            .filter(|a| Arc::ptr_eq(&a.lease.0, &lease.0))
            .map(|a| a.owner)
            .ok_or(Denied::AttemptStale)
    }

    fn view(&mut self, now: u64) -> View {
        if let Err(error) = self.observe(now) {
            return if error == Denied::VaultUnavailable {
                View::CredentialStoreUnavailable
            } else {
                View::SignedOut
            };
        }
        if self.pending.as_ref().is_some_and(|p| now >= p.expires_at) {
            self.pending = None;
        }
        if self.active.is_some() {
            View::SignedIn
        } else if self.pending.is_some() {
            View::AwaitingBrowser
        } else {
            View::SignedOut
        }
    }
}

mod tests {
    use super::*;

    #[derive(Default)]
    struct FakeVault {
        stored_owner: Option<Owner>,
        put_count: u64,
        fail_put_after_write: bool,
        fail_erase: bool,
    }

    impl OsVault for FakeVault {
        fn put(&mut self, owner: Owner, _: CredentialFixture) -> Result<(), ()> {
            self.put_count += 1;
            self.stored_owner = Some(owner); // model lost acknowledgement after write
            if self.fail_put_after_write {
                Err(())
            } else {
                Ok(())
            }
        }

        fn erase(&mut self, owner: Owner) -> Result<(), ()> {
            if self.fail_erase {
                return Err(());
            }
            if self.stored_owner == Some(owner) {
                self.stored_owner = None;
            }
            Ok(())
        }
    }

    const OWNER: Owner = Owner {
        account: 1,
        tenant: Some(2),
        device: 3,
    };

    fn flow() -> Session<FakeVault> {
        let mut flow = Session::new(FakeVault::default());
        flow.switch(OWNER).unwrap();
        flow
    }

    fn issued(binding: &Attempt, owner: Owner, session_expires_at: u64) -> VerifiedOutcome {
        VerifiedOutcome {
            binding: binding.clone(),
            owner,
            decision: Decision::Issued {
                credential: CredentialFixture,
                session_expires_at,
            },
        }
    }

    #[test]
    fn exact_attempt_and_only_one_commit_even_for_same_owner() {
        let mut f = flow();
        let a = f.begin(1, 20).unwrap();
        let b = f.begin(2, 20).unwrap();
        let foreign = flow().begin(2, 20).unwrap();
        assert_eq!(f.view(3), View::AwaitingBrowser);
        for earlier in [a, foreign] {
            assert_eq!(
                f.commit(issued(&earlier, OWNER, 90), 3).err(),
                Some(Denied::AttemptStale)
            );
        }
        let lease = f.commit(issued(&b, OWNER, 90), 4).unwrap();
        assert_eq!(f.view(5), View::SignedIn);
        assert_eq!(f.owner_for(&lease, 5), Ok(OWNER));
        assert_eq!(f.vault.put_count, 1);
        assert_eq!(f.begin(5, 20).err(), Some(Denied::AlreadySignedIn));
        assert_eq!(
            f.commit(issued(&b, OWNER, 90), 6).err(),
            Some(Denied::AttemptStale)
        );
        assert_eq!(f.vault.put_count, 1);
    }

    #[test]
    fn owner_account_tenant_and_device_are_all_bound() {
        let mut f = flow();
        for other in [
            Owner {
                account: 5,
                ..OWNER
            },
            Owner {
                tenant: None,
                ..OWNER
            },
            Owner { device: 4, ..OWNER },
        ] {
            let a = f.begin(2, 20).unwrap();
            assert_eq!(
                f.commit(issued(&a, other, 90), 2).err(),
                Some(Denied::WrongOwner)
            );
            assert_eq!(
                f.commit(issued(&a, OWNER, 90), 2).err(),
                Some(Denied::AttemptStale)
            );
            assert_eq!(f.view(2), View::SignedOut);
        }
        assert_eq!(f.vault.put_count, 0);
    }

    #[test]
    fn expired_cancelled_and_rejected_attempts_cannot_be_replayed() {
        let mut f = flow();
        assert_eq!(f.begin(1, 2 + MAX_ATTEMPT_MS).err(), Some(Denied::Expired));
        let old = f.begin(1, 2).unwrap();
        assert_eq!(
            f.commit(issued(&old, OWNER, 90), 2).err(),
            Some(Denied::Expired)
        );
        let a = f.begin(2, 20).unwrap();
        assert_eq!(f.cancel(&old, 3), Err(Denied::AttemptStale));
        f.cancel(&a, 3).unwrap();
        assert_eq!(
            f.commit(issued(&a, OWNER, 90), 4).err(),
            Some(Denied::AttemptStale)
        );
        let b = f.begin(4, 20).unwrap();
        let rejected = VerifiedOutcome {
            binding: b.clone(),
            owner: OWNER,
            decision: Decision::Rejected,
        };
        assert_eq!(f.commit(rejected, 5).err(), Some(Denied::Rejected));
        assert_eq!(
            f.commit(issued(&b, OWNER, 90), 5).err(),
            Some(Denied::AttemptStale)
        );
        let c = f.begin(6, 20).unwrap();
        assert_eq!(
            f.commit(issued(&c, OWNER, 7), 7).err(),
            Some(Denied::Expired)
        );
        assert_eq!(f.view(8), View::SignedOut);
        assert_eq!(f.vault.put_count, 0);
    }

    #[test]
    fn switch_logout_and_rekey_invalidate_old_leases_even_when_owner_returns() {
        let mut f = flow();
        let a = f.begin(1, 20).unwrap();
        let old_lease = f.commit(issued(&a, OWNER, 90), 2).unwrap();
        let b = Owner {
            tenant: Some(4),
            ..OWNER
        };
        f.switch(b).unwrap();
        assert_eq!(f.vault.stored_owner, None);
        assert_eq!(f.owner_for(&old_lease, 3), Err(Denied::AttemptStale));
        let before_logout = f.begin(3, 20).unwrap();
        f.logout().unwrap();
        assert_eq!(f.begin(4, 20).err(), Some(Denied::NoOwner));
        assert_eq!(
            f.commit(issued(&before_logout, b, 90), 4).err(),
            Some(Denied::AttemptStale)
        );
        f.switch(OWNER).unwrap();
        let c = f.begin(5, 20).unwrap();
        let new_lease = f.commit(issued(&c, OWNER, 90), 6).unwrap();
        assert_eq!(f.owner_for(&old_lease, 6), Err(Denied::AttemptStale));
        assert_eq!(f.owner_for(&new_lease, 6), Ok(OWNER));
    }

    #[test]
    fn ambiguous_write_does_not_activate_and_cannot_be_retried_until_cleanup() {
        let mut f = flow();
        f.vault.fail_put_after_write = true;
        f.vault.fail_erase = true;
        let a = f.begin(1, 20).unwrap();
        assert_eq!(
            f.commit(issued(&a, OWNER, 90), 2).err(),
            Some(Denied::VaultUnavailable)
        );
        assert_eq!(f.vault.stored_owner, Some(OWNER));
        assert_eq!(f.view(2), View::CredentialStoreUnavailable);
        assert_eq!(f.begin(3, 20).err(), Some(Denied::VaultUnavailable));
        assert_eq!(
            f.commit(issued(&a, OWNER, 90), 3).err(),
            Some(Denied::VaultUnavailable)
        );
        assert_eq!(
            f.switch(Owner {
                account: 4,
                ..OWNER
            }),
            Err(Denied::VaultUnavailable)
        );
        assert_eq!(f.vault.put_count, 1);
        f.vault.fail_erase = false;
        f.logout().unwrap();
        assert_eq!(f.vault.stored_owner, None);
        assert_eq!(f.view(4), View::SignedOut);
        assert_eq!(
            f.commit(issued(&a, OWNER, 90), 4).err(),
            Some(Denied::AttemptStale)
        );
    }

    #[test]
    fn logout_and_expiry_fail_closed_even_if_vault_rejects_delete() {
        for logout in [true, false] {
            let mut f = flow();
            let a = f.begin(1, 20).unwrap();
            let lease = f.commit(issued(&a, OWNER, 10), 2).unwrap();
            f.vault.fail_erase = true;
            if logout {
                assert_eq!(f.logout(), Err(Denied::VaultUnavailable));
            }
            assert_eq!(f.view(10), View::CredentialStoreUnavailable);
            assert_eq!(f.owner_for(&lease, 10), Err(Denied::VaultUnavailable));
            f.vault.fail_erase = false;
            f.logout().unwrap();
            assert_eq!(f.owner_for(&lease, 11), Err(Denied::AttemptStale));
        }
    }

    #[test]
    fn clock_regression_revokes_active_access_and_clears_vault_slot() {
        let mut f = flow();
        let a = f.begin(2, 20).unwrap();
        let lease = f.commit(issued(&a, OWNER, 30), 3).unwrap();
        assert_eq!(f.view(5), View::SignedIn);
        assert_eq!(f.owner_for(&lease, 4), Err(Denied::Expired));
        assert_eq!(f.vault.stored_owner, None);
        assert_eq!(f.owner_for(&lease, 5), Err(Denied::AttemptStale));
        assert_eq!(f.view(5), View::SignedOut);
    }
}
