//! P06 durable state specification; only compiled in tests.
//! No executor, account client, cross-session recovery, queue, or billing. A future
//! trusted adapter must derive Scope and verify receipts, not accept them from IPC.
#![cfg(test)]

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::time::Duration;

const APP_ID: i64 = 0x474a_3036; // Dedicated GJ06 database; never reuse P01 or P03 data.

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Scope {
    account: i64,
    tenant: Option<i64>,
    // Stable logical session across process restarts, not an authentication token.
    session: i64,
}

impl Scope {
    fn validate(self) -> Result<(), Error> {
        if self.account <= 0 || self.tenant.is_some_and(|id| id <= 0) || self.session <= 0 {
            return Err(Error::Invalid);
        }
        Ok(())
    }

    fn coordinates(self) -> (i64, i64, i64) {
        (self.account, self.tenant.unwrap_or(0), self.session)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct RunKey {
    scope: Scope,
    run: i64,
}

impl RunKey {
    fn validate(self) -> Result<(), Error> {
        self.scope.validate()?;
        if self.run <= 0 {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Intent {
    key: RunKey,
    task: i64,
    project: i64,
    conversation: i64,
    request: i64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Error {
    Invalid,
    Schema,
    Storage,
    Missing,
    Conflict,
    Gap,
    BadTransition,
}

impl From<rusqlite::Error> for Error {
    fn from(_: rusqlite::Error) -> Self {
        Self::Storage
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(i64)]
enum State {
    Planned = 0,
    AwaitingConsent = 1,
    Running = 2,
    Paused = 3,
    Stopping = 4,
    Reconciling = 5,
    Review = 6,
    Completed = 7,
    Cancelled = 8,
    Failed = 9,
}

impl State {
    fn decode(value: i64) -> Result<Self, Error> {
        use State::*;
        match value {
            0 => Ok(Planned),
            1 => Ok(AwaitingConsent),
            2 => Ok(Running),
            3 => Ok(Paused),
            4 => Ok(Stopping),
            5 => Ok(Reconciling),
            6 => Ok(Review),
            7 => Ok(Completed),
            8 => Ok(Cancelled),
            9 => Ok(Failed),
            _ => Err(Error::Storage),
        }
    }
}

#[derive(Clone, Copy, Debug)]
#[repr(i64)]
enum Kind {
    ConsentRequested = 1,
    Started = 2,
    Paused = 3,
    Resumed = 4,
    StopRequested = 5,
    LostContact = 6,
    ReviewReady = 7,
    Completed = 8,
    Cancelled = 9,
    Failed = 10,
}

impl Kind {
    fn needs_receipt(self) -> bool {
        !matches!(
            self,
            Self::ConsentRequested | Self::StopRequested | Self::LostContact
        )
    }

    fn next(self, state: State) -> Result<State, Error> {
        use State::*;
        match (state, self) {
            (Planned, Self::ConsentRequested) => Ok(AwaitingConsent),
            (AwaitingConsent, Self::Started) | (Paused, Self::Resumed) => Ok(Running),
            (Running, Self::Paused) => Ok(Paused),
            (AwaitingConsent | Running | Paused | Reconciling | Review, Self::StopRequested) => {
                Ok(Stopping)
            }
            (Running | Paused | Stopping, Self::LostContact) => Ok(Reconciling),
            (Running | Reconciling, Self::ReviewReady) => Ok(Review),
            (Running | Review | Stopping | Reconciling, Self::Completed) => Ok(Completed),
            (Stopping | Reconciling, Self::Cancelled) => Ok(Cancelled),
            (Running | Paused | Stopping | Reconciling | Review, Self::Failed) => Ok(Failed),
            _ => Err(Error::BadTransition),
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Event {
    seq: i64,
    id: i64,
    kind: Kind,
    // Opaque receipt fixture. IDs alone are not proof in a real service.
    receipt: Option<i64>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Snapshot {
    seq: i64,
    state: State,
    last_confirmed: Option<(i64, State)>,
}

impl Snapshot {
    fn needs_reconciliation_after_restart(self) -> bool {
        matches!(
            self.state,
            State::Running | State::Paused | State::Stopping | State::Reconciling
        )
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Mutation {
    Applied,
    Duplicate,
}

struct Journal(Connection);

impl Journal {
    fn open(mut db: Connection) -> Result<Self, Error> {
        db.busy_timeout(Duration::from_secs(3))?;
        db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;")?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let app: i64 = tx.pragma_query_value(None, "application_id", |row| row.get(0))?;
        let version: i64 = tx.pragma_query_value(None, "user_version", |row| row.get(0))?;
        match (app, version) {
            (0, 0) => {
                let already_used: bool =
                    tx.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema)", [], |row| {
                        row.get(0)
                    })?;
                if already_used {
                    return Err(Error::Schema);
                }
                tx.execute_batch(
                    "CREATE TABLE journal_run (
                         account INTEGER NOT NULL CHECK (account > 0),
                         tenant INTEGER NOT NULL CHECK (tenant >= 0),
                         session INTEGER NOT NULL CHECK (session > 0),
                         run INTEGER NOT NULL CHECK (run > 0),
                         task INTEGER NOT NULL CHECK (task > 0),
                         project INTEGER NOT NULL CHECK (project > 0),
                         conversation INTEGER NOT NULL CHECK (conversation > 0),
                         request INTEGER NOT NULL CHECK (request > 0),
                         seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0),
                         state INTEGER NOT NULL DEFAULT 0 CHECK (state BETWEEN 0 AND 9),
                         confirmed_seq INTEGER,
                         confirmed_state INTEGER,
                         CHECK ((confirmed_seq IS NULL AND confirmed_state IS NULL)
                             OR (confirmed_seq IS NOT NULL AND confirmed_state IS NOT NULL
                                 AND confirmed_seq BETWEEN 1 AND seq AND confirmed_state BETWEEN 0 AND 9)),
                         PRIMARY KEY (account, tenant, session, run),
                         UNIQUE (account, tenant, session, request)
                     ) STRICT;
                     CREATE TABLE journal_event (
                         account INTEGER NOT NULL,
                         tenant INTEGER NOT NULL,
                         session INTEGER NOT NULL,
                         run INTEGER NOT NULL,
                         seq INTEGER NOT NULL CHECK (seq > 0),
                         event INTEGER NOT NULL CHECK (event > 0),
                         kind INTEGER NOT NULL CHECK (kind BETWEEN 1 AND 10),
                         receipt INTEGER CHECK (receipt > 0),
                         CHECK ((kind IN (1, 5, 6)) = (receipt IS NULL)),
                         PRIMARY KEY (account, tenant, session, run, seq),
                         UNIQUE (account, tenant, session, run, event),
                         UNIQUE (account, tenant, session, run, receipt),
                         FOREIGN KEY (account, tenant, session, run)
                             REFERENCES journal_run(account, tenant, session, run)
                     ) STRICT;",
                )?;
                tx.pragma_update(None, "application_id", APP_ID)?;
                tx.pragma_update(None, "user_version", 1)?;
            }
            (APP_ID, 1) => {
                // Fail before accepting a file that declares the version without both tables.
                tx.prepare(
                    "SELECT seq, state, confirmed_seq, confirmed_state, request FROM journal_run",
                )?;
                tx.prepare("SELECT seq, event, kind, receipt FROM journal_event")?;
            }
            _ => return Err(Error::Schema),
        }
        tx.commit()?;
        Ok(Self(db))
    }

    fn create(&mut self, intent: Intent) -> Result<Mutation, Error> {
        let Intent {
            key,
            task,
            project,
            conversation,
            request,
        } = intent;
        key.validate()?;
        if [task, project, conversation, request]
            .into_iter()
            .any(|id| id <= 0)
        {
            return Err(Error::Invalid);
        }
        let (a, t, s) = key.scope.coordinates();
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing = tx
            .query_row(
                "SELECT run, task, project, conversation, request FROM journal_run
             WHERE account=?1 AND tenant=?2 AND session=?3 AND (run=?4 OR request=?5)",
                params![a, t, s, key.run, request],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()?;
        if let Some(existing) = existing {
            if existing == (key.run, task, project, conversation, request) {
                return Ok(Mutation::Duplicate);
            }
            return Err(Error::Conflict);
        }
        tx.execute(
            "INSERT INTO journal_run(account,tenant,session,run,task,project,conversation,request)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![a, t, s, key.run, task, project, conversation, request],
        )?;
        tx.commit()?;
        Ok(Mutation::Applied)
    }

    fn read(&self, key: RunKey) -> Result<Snapshot, Error> {
        key.validate()?;
        Self::snapshot(&self.0, key)
    }

    fn snapshot(db: &Connection, key: RunKey) -> Result<Snapshot, Error> {
        let (a, t, s) = key.scope.coordinates();
        let row: Option<(i64, i64, Option<i64>, Option<i64>)> = db
            .query_row(
                "SELECT seq,state,confirmed_seq,confirmed_state FROM journal_run
                 WHERE account=?1 AND tenant=?2 AND session=?3 AND run=?4",
                params![a, t, s, key.run],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let (seq, state, last_seq, last_state) = row.ok_or(Error::Missing)?;
        let last_confirmed = match (last_seq, last_state) {
            (None, None) => None,
            (Some(n), Some(st)) if n > 0 && n <= seq => Some((n, State::decode(st)?)),
            _ => return Err(Error::Storage),
        };
        Ok(Snapshot {
            seq,
            state: State::decode(state)?,
            last_confirmed,
        })
    }

    fn append(&mut self, key: RunKey, event: Event) -> Result<Mutation, Error> {
        key.validate()?;
        if event.seq <= 0
            || event.id <= 0
            || event.receipt.is_some_and(|n| n <= 0)
            || event.kind.needs_receipt() != event.receipt.is_some()
        {
            return Err(Error::Invalid);
        }
        let (a, t, s) = key.scope.coordinates();
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let base = Self::snapshot(&tx, key)?;
        let conflicting: Option<(i64, i64, i64, Option<i64>)> = tx
            .query_row(
                "SELECT seq,event,kind,receipt FROM journal_event
             WHERE account=?1 AND tenant=?2 AND session=?3 AND run=?4
             AND (seq=?5 OR event=?6 OR receipt=?7)",
                params![a, t, s, key.run, event.seq, event.id, event.receipt],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let payload = (event.seq, event.id, event.kind as i64, event.receipt);
        if let Some(existing) = conflicting {
            if existing == payload && event.seq <= base.seq {
                return Ok(Mutation::Duplicate);
            }
            return Err(Error::Conflict);
        }
        if base.seq.checked_add(1) != Some(event.seq) {
            return Err(Error::Gap);
        }
        let next = event.kind.next(base.state)?;
        tx.execute(
            "INSERT INTO journal_event(account,tenant,session,run,seq,event,kind,receipt)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![a, t, s, key.run, payload.0, payload.1, payload.2, payload.3],
        )?;
        let confirmed = if event.receipt.is_some() {
            Some((event.seq, next))
        } else {
            base.last_confirmed
        };
        let changed = tx.execute(
            "UPDATE journal_run SET seq=?5,state=?6,confirmed_seq=?7,confirmed_state=?8
             WHERE account=?1 AND tenant=?2 AND session=?3 AND run=?4 AND seq=?9",
            params![
                a,
                t,
                s,
                key.run,
                event.seq,
                next as i64,
                confirmed.map(|p| p.0),
                confirmed.map(|p| p.1 as i64),
                base.seq
            ],
        )?;
        if changed != 1 {
            return Err(Error::Conflict);
        }
        tx.commit()?;
        Ok(Mutation::Applied)
    }
}

mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::{
        Barrier,
        atomic::{AtomicU32, Ordering},
    };
    use std::time::{SystemTime, UNIX_EPOCH};

    fn intent() -> Intent {
        Intent {
            key: RunKey {
                scope: Scope {
                    account: 1,
                    tenant: Some(2),
                    session: 3,
                },
                run: 4,
            },
            task: 5,
            project: 6,
            conversation: 7,
            request: 8,
        }
    }

    fn event(seq: i64, kind: Kind) -> Event {
        Event {
            seq,
            id: seq,
            kind,
            receipt: kind.needs_receipt().then_some(seq + 100),
        }
    }

    fn memory() -> Journal {
        Journal::open(Connection::open_in_memory().unwrap()).unwrap()
    }

    struct TempDb(PathBuf);

    impl TempDb {
        fn new() -> Self {
            static SEQ: AtomicU32 = AtomicU32::new(0);
            let n = SEQ.fetch_add(1, Ordering::Relaxed);
            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir =
                std::env::temp_dir().join(format!("genyxo-p06-{}-{ts}-{n}", std::process::id()));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }

        fn connect(&self) -> Journal {
            Journal::open(Connection::open(self.0.join("journal.sqlite3")).unwrap()).unwrap()
        }
    }

    impl Drop for TempDb {
        fn drop(&mut self) {
            for filename in [
                "journal.sqlite3",
                "journal.sqlite3-journal",
                "journal.sqlite3-wal",
                "journal.sqlite3-shm",
            ] {
                let _ = fs::remove_file(self.0.join(filename));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn restores_confirmed_step_and_an_uncertain_cancel_without_replay() {
        let db = TempDb::new();
        let i = intent();
        {
            let mut j = db.connect();
            j.create(i).unwrap();
            for e in [
                event(1, Kind::ConsentRequested),
                event(2, Kind::Started),
                event(3, Kind::StopRequested),
                event(4, Kind::LostContact),
            ] {
                j.append(i.key, e).unwrap();
            }
        }
        let mut reopened = db.connect();
        let persisted = Snapshot {
            seq: 4,
            state: State::Reconciling,
            last_confirmed: Some((2, State::Running)),
        };
        assert_eq!(reopened.read(i.key).unwrap(), persisted);
        assert!(persisted.needs_reconciliation_after_restart());
        assert_eq!(reopened.create(i), Ok(Mutation::Duplicate));
        assert_eq!(
            reopened.append(i.key, event(3, Kind::StopRequested)),
            Ok(Mutation::Duplicate)
        );
        assert_eq!(
            reopened.append(
                i.key,
                Event {
                    receipt: None,
                    ..event(5, Kind::Cancelled)
                }
            ),
            Err(Error::Invalid)
        );
        assert_eq!(reopened.read(i.key).unwrap(), persisted);
        reopened.append(i.key, event(5, Kind::Cancelled)).unwrap();
        let completed = reopened.read(i.key).unwrap();
        assert_eq!(completed.state, State::Cancelled);
        assert_eq!(completed.last_confirmed, Some((5, State::Cancelled)));
        assert!(!completed.needs_reconciliation_after_restart());
    }

    #[test]
    fn duplicate_gap_and_conflict_are_distinct_and_do_not_change_snapshot() {
        let mut j = memory();
        let i = intent();
        j.create(i).unwrap();
        assert_eq!(
            j.create(Intent {
                key: RunKey { run: 9, ..i.key },
                ..i
            }),
            Err(Error::Conflict)
        );
        assert_eq!(
            j.create(Intent {
                conversation: 42,
                ..i
            }),
            Err(Error::Conflict)
        );
        assert_eq!(j.append(i.key, event(2, Kind::Started)), Err(Error::Gap));
        assert_eq!(j.read(i.key).unwrap().seq, 0);
        assert_eq!(
            j.append(i.key, event(1, Kind::Started)),
            Err(Error::BadTransition)
        );
        let e = event(1, Kind::ConsentRequested);
        assert_eq!(j.append(i.key, e), Ok(Mutation::Applied));
        assert_eq!(j.append(i.key, e), Ok(Mutation::Duplicate));
        assert_eq!(j.append(i.key, Event { id: 4, ..e }), Err(Error::Conflict));
        assert_eq!(j.append(i.key, Event { seq: 2, ..e }), Err(Error::Conflict));
        let start = event(2, Kind::Started);
        j.append(i.key, start).unwrap();
        assert_eq!(
            j.append(
                i.key,
                Event {
                    receipt: start.receipt,
                    ..event(3, Kind::Paused)
                }
            ),
            Err(Error::Conflict)
        );
        assert_eq!(
            j.read(i.key).unwrap().last_confirmed,
            Some((2, State::Running))
        );
    }

    #[test]
    fn scope_and_run_ids_isolate_replays() {
        let mut j = memory();
        let i = intent();
        j.create(i).unwrap();
        j.append(i.key, event(1, Kind::ConsentRequested)).unwrap();
        for scope in [
            Scope {
                account: 9,
                ..i.key.scope
            },
            Scope {
                tenant: None,
                ..i.key.scope
            },
            Scope {
                session: 9,
                ..i.key.scope
            },
        ] {
            let key = RunKey { scope, ..i.key };
            assert_eq!(j.read(key), Err(Error::Missing));
            assert_eq!(j.append(key, event(2, Kind::Started)), Err(Error::Missing));
            j.create(Intent { key, ..i }).unwrap();
            assert_eq!(j.read(key).unwrap().seq, 0);
        }
        assert_eq!(j.read(i.key).unwrap().seq, 1);
    }

    #[test]
    fn receipts_control_pause_review_completion_and_failed_terminal() {
        let mut j = memory();
        let i = intent();
        j.create(i).unwrap();
        for (seq, kind) in [
            (1, Kind::ConsentRequested),
            (2, Kind::Started),
            (3, Kind::Paused),
            (4, Kind::Resumed),
            (5, Kind::ReviewReady),
            (6, Kind::StopRequested),
        ] {
            j.append(i.key, event(seq, kind)).unwrap();
        }
        assert_eq!(
            j.read(i.key).unwrap().last_confirmed,
            Some((5, State::Review))
        );
        j.append(i.key, event(7, Kind::Completed)).unwrap();
        assert_eq!(
            j.read(i.key).unwrap().last_confirmed,
            Some((7, State::Completed))
        );
        assert_eq!(
            j.append(i.key, event(8, Kind::Cancelled)),
            Err(Error::BadTransition)
        );
        let followup = Intent {
            key: RunKey { run: 9, ..i.key },
            request: 12,
            ..i
        };
        j.create(followup).unwrap();
        for (seq, kind) in [
            (1, Kind::ConsentRequested),
            (2, Kind::Started),
            (3, Kind::Failed),
        ] {
            j.append(followup.key, event(seq, kind)).unwrap();
        }
        assert_eq!(j.read(i.key).unwrap().state, State::Completed);
        assert_eq!(j.read(followup.key).unwrap().state, State::Failed);
    }

    #[test]
    fn two_independent_writers_apply_exactly_one_duplicate_event() {
        let db = TempDb::new();
        let i = intent();
        db.connect().create(i).unwrap();
        let start = Barrier::new(2);
        std::thread::scope(|scope| {
            let write = || {
                let mut j = db.connect();
                start.wait();
                j.append(i.key, event(1, Kind::ConsentRequested))
            };
            let a = scope.spawn(write);
            let b = scope.spawn(write);
            assert!(matches!(
                (a.join().unwrap(), b.join().unwrap()),
                (Ok(Mutation::Applied), Ok(Mutation::Duplicate))
                    | (Ok(Mutation::Duplicate), Ok(Mutation::Applied))
            ));
        });
        assert_eq!(db.connect().read(i.key).unwrap().seq, 1);
    }

    #[test]
    fn snapshot_write_failure_rolls_back_the_event() {
        let mut j = memory();
        let i = intent();
        j.create(i).unwrap();
        j.0.execute_batch(
            "CREATE TEMP TRIGGER fail_snapshot BEFORE UPDATE ON journal_run
             BEGIN SELECT RAISE(ABORT, 'fixture'); END;",
        )
        .unwrap();
        assert_eq!(
            j.append(i.key, event(1, Kind::ConsentRequested)),
            Err(Error::Storage)
        );
        assert_eq!(j.read(i.key).unwrap().seq, 0);
        j.0.execute_batch("DROP TRIGGER fail_snapshot;").unwrap();
        assert_eq!(
            j.append(i.key, event(1, Kind::ConsentRequested)),
            Ok(Mutation::Applied)
        );
        assert_eq!(j.read(i.key).unwrap().seq, 1);
    }

    #[test]
    fn unsupported_schema_is_not_migrated_or_replaced() {
        let db = TempDb::new();
        let stored = db.0.join("journal.sqlite3");
        {
            let j = db.connect();
            j.0.pragma_update(None, "user_version", 2).unwrap();
        }
        assert!(matches!(
            Journal::open(Connection::open(&stored).unwrap()),
            Err(Error::Schema)
        ));
        let untouched = Connection::open(&stored).unwrap();
        assert_eq!(
            untouched
                .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        let other = Connection::open_in_memory().unwrap();
        other
            .execute_batch("CREATE TABLE unrelated (id INTEGER);")
            .unwrap();
        assert!(matches!(Journal::open(other), Err(Error::Schema)));
    }
}
