"use client";
import { useCallback, useState } from "react";
import {
  Button,
  Modal,
  staffDownload,
  useFilters,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  withQuery,
  type AuditPage,
  type AuditRow,
} from "@/features/admin";
import {
  Badge,
  DataTable,
  DateField,
  Facts,
  Loaded,
  PageHead,
  Pager,
  Panel,
  portalStyles as styles,
  RowButton,
  SearchField,
} from "@/widgets/admin";
import { Select } from "@/shared/ui/Select";

const KEYS = ["q", "action", "actorId", "from", "to"] as const;
const ACTIONS = [
  "STAFF_ENTERED",
  "STAFF_CODE_REJECTED",
  "STAFF_RECOVERY_CODE_USED",
  "STAFF_ADDED",
  "STAFF_ROLE_CHANGED",
  "STAFF_SUSPENDED",
  "STAFF_RESTORED",
  "STAFF_REMOVED",
  "STAFF_SECOND_STEP_SET",
  "STAFF_SECOND_STEP_RESET",
  "USER_BLOCKED",
  "USER_UNBLOCKED",
  "USER_SIGNED_OUT",
  "CREDITS_MANUAL_ADD",
  "TRANSACTION_APPROVED",
  "TRANSACTION_DECLINED",
  "TICKET_ANSWERED",
  "TICKET_RESOLVED",
  "TICKET_UPDATED",
  "SPEND_LIMIT_CHANGED",
  "DATA_EXPORTED",
  "ALERT_TESTED",
] as const;

function Change({
  row,
  person,
  onClose,
}: {
  row: AuditRow;
  person: (id: number | null) => string;
  onClose: () => void;
}) {
  const w = useWords();
  const format = useFormat();
  return (
    <Modal wide title={row.action} onClose={onClose}>
      <Facts
        rows={[
          { name: w("date"), value: format.moment(row.createdAt) },
          { name: w("who"), value: person(row.actorId) },
          { name: w("about"), value: person(row.userId) },
          {
            name: w("object"),
            value: `${row.resource}${row.resourceId ? ` #${row.resourceId}` : ""}`,
          },
          { name: "IP", value: row.ipAddress ?? "–" },
        ]}
      />
      {(["oldValues", "newValues"] as const).map(
        (key) =>
          row[key] && (
            <div key={key} className={styles.label}>
              {w(key === "oldValues" ? "before_change" : "after_change")}
              <pre className={styles.values} tabIndex={0}>
                {JSON.stringify(row[key], null, 2)}
              </pre>
            </div>
          ),
      )}
    </Modal>
  );
}

export function Audit() {
  const w = useWords();
  const format = useFormat();
  const { can } = useStaff();
  const { act, busy } = useStaffAction();
  const { values, page, change } = useFilters(KEYS);
  const search = useCallback((q: string) => change({ q }), [change]);
  const [opened, setOpened] = useState<AuditRow | null>(null);
  const log = useStaffQuery<AuditPage>(
    withQuery("audit-logs", { ...values, page, limit: 25 }),
  );
  const people = log.data?.people ?? {};
  const person = (id: number | null) =>
    id === null ? w("service") : (people[id] ?? `#${id}`);
  return (
    <>
      <PageHead title={w("nav_audit")} note={w("audit_note")}>
        {can("audit.export") && (
          <Button
            busy={busy === "file"}
            onClick={() =>
              void act("file", async () => {
                await staffDownload(
                  withQuery("audit-logs/export", values),
                  "audit-log.csv",
                );
                return true;
              })
            }
          >
            CSV
          </Button>
        )}
      </PageHead>
      <div className={styles.filters}>
        <SearchField
          value={values.q}
          label={w("search_audit")}
          onChange={search}
        />
        <Select
          aria-label={w("action")}
          value={values.action}
          onChange={(event) => change({ action: event.target.value })}
        >
          <option value="">{w("any_action")}</option>
          {ACTIONS.map((action) => (
            <option key={action} value={action}>
              {action}
            </option>
          ))}
        </Select>
        <DateField
          label={w("from")}
          value={values.from}
          onChange={(from) => change({ from })}
        />
        <DateField
          label={w("to")}
          value={values.to}
          onChange={(to) => change({ to })}
        />
        {values.actorId && (
          <Button onClick={() => change({ actorId: "" })}>
            {w("only_person", { name: person(Number(values.actorId)) })}
          </Button>
        )}
      </div>
      <Panel>
        <Loaded query={log}>
          {({ items, page: current, totalPages, total }) => (
            <div>
              <DataTable
                label={w("nav_audit")}
                empty={w("nothing_found")}
                rows={items}
                id={(row) => row.id}
                open={setOpened}
                columns={[
                  {
                    name: w("date"),
                    cell: (row) => format.moment(row.createdAt),
                  },
                  {
                    name: w("action"),
                    wide: true,
                    cell: (row) => (
                      <RowButton onClick={() => setOpened(row)}>
                        {row.action}
                      </RowButton>
                    ),
                  },
                  {
                    name: w("who"),
                    wide: true,
                    cell: (row) =>
                      row.actorId === null ? (
                        person(null)
                      ) : (
                        <RowButton
                          onClick={() =>
                            change({ actorId: String(row.actorId) })
                          }
                        >
                          {person(row.actorId)}
                        </RowButton>
                      ),
                  },
                  {
                    name: w("about"),
                    cell: (row) =>
                      row.userId === null ? "–" : person(row.userId),
                  },
                  {
                    name: w("status"),
                    cell: (row) => (
                      <Badge tone={row.status === "SUCCESS" ? "good" : "bad"}>
                        {w(row.status === "SUCCESS" ? "done" : "failed")}
                      </Badge>
                    ),
                  },
                ]}
              />
              <Pager
                page={current}
                last={Math.max(1, totalPages)}
                total={total}
                go={(next) => change({ page: String(next) })}
              />
            </div>
          )}
        </Loaded>
      </Panel>
      {opened && (
        <Change row={opened} person={person} onClose={() => setOpened(null)} />
      )}
    </>
  );
}
