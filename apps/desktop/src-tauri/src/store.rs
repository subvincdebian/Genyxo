use rusqlite::{Connection, OptionalExtension, params};
use std::path::Path;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

impl Rect {
    pub fn fits(self, area: Self) -> bool {
        self.w >= 320
            && self.h >= 240
            && self.x >= area.x
            && self.y >= area.y
            && i64::from(self.x) + i64::from(self.w) <= i64::from(area.x) + i64::from(area.w)
            && i64::from(self.y) + i64::from(self.h) <= i64::from(area.y) + i64::from(area.h)
    }
}

// Only window geometry. No credentials, account/chat data, external paths or remote settings.
pub fn open(path: &Path) -> Option<Connection> {
    let db = Connection::open(path).ok()?;
    initialize(&db).ok()?;
    Some(db)
}

fn initialize(db: &Connection) -> rusqlite::Result<()> {
    match db.pragma_query_value(None, "user_version", |r| r.get::<_, i32>(0))? {
        0 => db.execute_batch(
            "BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS shell_window (
             id INTEGER PRIMARY KEY CHECK (id=1), x INTEGER NOT NULL, y INTEGER NOT NULL,
             w INTEGER NOT NULL, h INTEGER NOT NULL);
             PRAGMA user_version=1; COMMIT;",
        ),
        1 => Ok(()),
        _ => Err(rusqlite::Error::InvalidQuery),
    }
}

pub fn read(db: &Connection) -> rusqlite::Result<Option<Rect>> {
    db.query_row("SELECT x,y,w,h FROM shell_window WHERE id=1", [], |r| {
        Ok(Rect {
            x: r.get(0)?,
            y: r.get(1)?,
            w: r.get(2)?,
            h: r.get(3)?,
        })
    })
    .optional()
}

pub fn save(db: &Connection, rect: Rect) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO shell_window(id,x,y,w,h) VALUES(1,?1,?2,?3,?4)
         ON CONFLICT(id) DO UPDATE SET x=excluded.x,y=excluded.y,w=excluded.w,h=excluded.h",
        params![rect.x, rect.y, rect.w, rect.h],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundled_db_round_trip_and_no_future_downgrade() {
        let db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        assert_eq!(read(&db).unwrap(), None);
        let r = Rect {
            x: -800,
            y: 20,
            w: 700,
            h: 500,
        };
        save(&db, r).unwrap();
        initialize(&db).unwrap();
        assert_eq!(read(&db).unwrap(), Some(r));
        db.execute_batch("PRAGMA user_version=2").unwrap();
        assert!(initialize(&db).is_err());
        assert_eq!(read(&db).unwrap(), Some(r));
    }
    #[test]
    fn removed_display_and_overflow_are_not_restored() {
        let left = Rect {
            x: -1920,
            y: 0,
            w: 1920,
            h: 1040,
        };
        let r = Rect {
            x: -800,
            y: 20,
            w: 700,
            h: 500,
        };
        assert!(r.fits(left));
        assert!(!r.fits(Rect { x: 0, ..left }));
        assert!(
            !Rect {
                x: i32::MAX,
                w: u32::MAX,
                ..r
            }
            .fits(left)
        );
        assert!(!Rect { h: 1, ..r }.fits(left));
    }
}
