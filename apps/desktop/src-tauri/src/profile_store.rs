//! P03 local-only profile isolation. Not wired to IPC, account login, OS secrets or task execution.
//! A future verified Rust session must own this adapter and invalidate cached UI before switching.
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::sync::Arc;

#[derive(Debug)]
pub(super) enum ProfileError {
    InvalidInput,
    Inactive,
    Stale,
    Storage,
}
impl From<rusqlite::Error> for ProfileError {
    fn from(_: rusqlite::Error) -> Self {
        Self::Storage // SQLite errors can contain local paths. Never return them to a caller.
    }
}
type Result<T> = std::result::Result<T, ProfileError>;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Locale {
    En,
    Ru,
}
impl Locale {
    fn name(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Ru => "ru",
        }
    }
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum TaskState {
    Pending,
    Ready,
    Failed,
}
impl TaskState {
    fn name(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Ready => "ready",
            Self::Failed => "failed",
        }
    }
}
/// An in-process capability: no serialization and no caller-constructed profile identifier.
pub(super) struct Lease {
    profile: i64,
    generation: Arc<()>,
}
pub(super) struct Profiles {
    db: Connection,
    active: Option<Lease>,
}
impl Profiles {
    /// The caller must supply a dedicated profile DB, not P01's window geometry DB.
    pub(super) fn initialize(mut db: Connection) -> Result<Self> {
        db.execute_batch("PRAGMA foreign_keys=ON")?;
        let transaction = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        match transaction.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))? {
            0 => transaction.execute_batch(
                "CREATE TABLE local_profile (
                   profile INTEGER PRIMARY KEY,
                   account INTEGER NOT NULL CHECK (account > 0),
                   tenant INTEGER NOT NULL CHECK (tenant >= 0),
                   device TEXT NOT NULL,
                   locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ru')),
                   UNIQUE(account,tenant,device));
                 CREATE TABLE local_task_snapshot (
                   profile INTEGER NOT NULL REFERENCES local_profile(profile) ON DELETE CASCADE,
                   task TEXT NOT NULL,
                   seq INTEGER NOT NULL CHECK (seq > 0),
                   state TEXT NOT NULL CHECK (state IN ('pending','ready','failed')),
                   PRIMARY KEY(profile,task));
                 PRAGMA user_version=1;",
            )?,
            1 => (),
            _ => return Err(ProfileError::Storage),
        }
        transaction.commit()?;
        Ok(Self { db, active: None })
    }

    /// Input is shape-checked here; the future caller must first obtain account and tenant from
    /// a verified backend session and device from the local host, never from a WebView request.
    pub(super) fn activate(
        &mut self,
        account: i64,
        tenant: Option<i64>,
        device: &str,
    ) -> Result<Lease> {
        self.logout(); // Invalidate prior scope even if validation or persistent storage fails.
        if account <= 0 || tenant.is_some_and(|id| id <= 0) || !identifier(device, 16) {
            return Err(ProfileError::InvalidInput);
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let tenant = tenant.unwrap_or(0);
        tx.execute(
            "INSERT INTO local_profile(account,tenant,device) VALUES(?1,?2,?3)
             ON CONFLICT(account,tenant,device) DO NOTHING",
            params![account, tenant, device],
        )?;
        let profile = tx.query_row(
            "SELECT profile FROM local_profile WHERE account=?1 AND tenant=?2 AND device=?3",
            params![account, tenant, device],
            |row| row.get(0),
        )?;
        tx.commit()?;
        let generation = Arc::new(());
        self.active = Some(Lease {
            profile,
            generation: Arc::clone(&generation),
        });
        Ok(Lease {
            profile,
            generation,
        })
    }

    pub(super) fn logout(&mut self) {
        self.active = None;
    }

    fn authorize(&self, lease: &Lease) -> Result<i64> {
        match &self.active {
            Some(active)
                if active.profile == lease.profile
                    && Arc::ptr_eq(&active.generation, &lease.generation) =>
            {
                Ok(active.profile)
            }
            _ => Err(ProfileError::Inactive),
        }
    }

    pub(super) fn locale(&self, lease: &Lease) -> Result<Locale> {
        let profile = self.authorize(lease)?;
        let value: String = self.db.query_row(
            "SELECT locale FROM local_profile WHERE profile=?1",
            [profile],
            |r| r.get(0),
        )?;
        match value.as_str() {
            "en" => Ok(Locale::En),
            "ru" => Ok(Locale::Ru),
            _ => Err(ProfileError::Storage),
        }
    }

    pub(super) fn set_locale(&mut self, lease: &Lease, locale: Locale) -> Result<()> {
        let profile = self.authorize(lease)?;
        self.db.execute(
            "UPDATE local_profile SET locale=?1 WHERE profile=?2",
            params![locale.name(), profile],
        )?;
        Ok(())
    }

    pub(super) fn record(
        &mut self,
        lease: &Lease,
        task: &str,
        seq: i64,
        state: TaskState,
    ) -> Result<()> {
        let profile = self.authorize(lease)?;
        if !identifier(task, 1) || seq <= 0 {
            return Err(ProfileError::InvalidInput);
        }
        let changed = self.db.execute(
            "INSERT INTO local_task_snapshot(profile,task,seq,state) VALUES(?1,?2,?3,?4)
             ON CONFLICT(profile,task) DO UPDATE SET seq=excluded.seq, state=excluded.state
             WHERE excluded.seq>local_task_snapshot.seq AND local_task_snapshot.state='pending'",
            params![profile, task, seq, state.name()],
        )?;
        if changed == 1 {
            Ok(())
        } else {
            Err(ProfileError::Stale)
        }
    }

    pub(super) fn snapshot(&self, lease: &Lease, task: &str) -> Result<Option<(i64, TaskState)>> {
        let profile = self.authorize(lease)?;
        if !identifier(task, 1) {
            return Err(ProfileError::InvalidInput);
        }
        let value: Option<(i64, String)> = self
            .db
            .query_row(
                "SELECT seq,state FROM local_task_snapshot WHERE profile=?1 AND task=?2",
                params![profile, task],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        match value {
            None => Ok(None),
            Some((seq, state)) => {
                let state = match state.as_str() {
                    "pending" => TaskState::Pending,
                    "ready" => TaskState::Ready,
                    "failed" => TaskState::Failed,
                    _ => return Err(ProfileError::Storage),
                };
                Ok(Some((seq, state)))
            }
        }
    }
}
fn identifier(value: &str, min: usize) -> bool {
    (min..=64).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

#[cfg(test)]
mod tests {
    use super::*;
    const DEVICE: &str = "fixture-device-one";
    fn profiles() -> Profiles {
        Profiles::initialize(Connection::open_in_memory().unwrap()).unwrap()
    }

    #[test]
    fn leases_do_not_cross_account_tenant_device_or_logout() {
        let mut store = profiles();
        let a = store.activate(1, None, DEVICE).unwrap();
        store.set_locale(&a, Locale::Ru).unwrap();
        store
            .record(&a, "same-task", 1, TaskState::Pending)
            .unwrap();
        for (account, tenant, device) in [
            (2, None, DEVICE),
            (1, Some(1), DEVICE),
            (1, None, "fixture-device-two"),
        ] {
            let b = store.activate(account, tenant, device).unwrap();
            assert_eq!(store.locale(&b).unwrap(), Locale::En);
            assert_eq!(store.snapshot(&b, "same-task").unwrap(), None);
            assert!(matches!(
                store.snapshot(&a, "same-task"),
                Err(ProfileError::Inactive)
            ));
        }
        let new_a = store.activate(1, None, DEVICE).unwrap();
        assert_eq!(store.locale(&new_a).unwrap(), Locale::Ru);
        assert_eq!(
            store.snapshot(&new_a, "same-task").unwrap(),
            Some((1, TaskState::Pending))
        );
        assert!(matches!(store.locale(&a), Err(ProfileError::Inactive)));
        store.logout();
        assert!(matches!(store.locale(&new_a), Err(ProfileError::Inactive)));
    }

    #[test]
    fn no_typed_snapshot_regression_or_write_after_failed_activation() {
        let mut store = profiles();
        let a = store.activate(1, None, DEVICE).unwrap();
        store.record(&a, "task", 2, TaskState::Pending).unwrap();
        assert!(matches!(
            store.record(&a, "task", 1, TaskState::Ready),
            Err(ProfileError::Stale)
        ));
        store.record(&a, "task", 3, TaskState::Ready).unwrap();
        assert!(matches!(
            store.record(&a, "task", 4, TaskState::Failed),
            Err(ProfileError::Stale)
        ));
        assert_eq!(
            store.snapshot(&a, "task").unwrap(),
            Some((3, TaskState::Ready))
        );
        assert!(matches!(
            store.activate(1, Some(0), DEVICE),
            Err(ProfileError::InvalidInput)
        ));
        assert!(matches!(
            store.record(&a, "other", 1, TaskState::Ready),
            Err(ProfileError::Inactive)
        ));
    }

    #[test]
    fn migration_is_idempotent_refuses_future_and_invalid_store_handles() {
        let store = profiles();
        let db = store.db;
        let store = Profiles::initialize(db).unwrap();
        let db = store.db;
        db.execute_batch("PRAGMA user_version=2").unwrap();
        assert!(matches!(
            Profiles::initialize(db),
            Err(ProfileError::Storage)
        ));
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA query_only=ON").unwrap();
        assert!(matches!(
            Profiles::initialize(db),
            Err(ProfileError::Storage)
        ));
        let mut one = profiles();
        let mut two = profiles();
        let a = one.activate(1, None, DEVICE).unwrap();
        let _b = two.activate(1, None, DEVICE).unwrap();
        assert!(matches!(two.locale(&a), Err(ProfileError::Inactive)));
    }
}
