"use client";
import { useState } from "react";
import {
  Button,
  Modal,
  STAFF_ROLES,
  staffApi,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  type StaffRole,
  type TeamMember,
} from "@/features/admin";
import {
  Badge,
  DataTable,
  Loaded,
  PageHead,
  Panel,
  portalStyles as styles,
  RowButton,
} from "@/widgets/admin";
import { Select } from "@/shared/ui/Select";
import { Confirm } from "./UserCard";

function useManaged() {
  const { session, can } = useStaff();
  return (role: StaffRole) =>
    can("team.manage") &&
    (session.role === "owner" || (role !== "owner" && role !== "admin"));
}

function RoleChoice({
  value,
  onChange,
}: {
  value: StaffRole;
  onChange: (role: StaffRole) => void;
}) {
  const w = useWords();
  const manages = useManaged();
  return (
    <div className={styles.label}>
      <span>{w("role")}</span>
      <Select
        aria-label={w("role")}
        value={value}
        onChange={(event) => onChange(event.target.value as StaffRole)}
      >
        {STAFF_ROLES.filter((role) => role === value || manages(role)).map(
          (role) => (
            <option key={role} value={role}>
              {w(`role_${role}`)}
            </option>
          ),
        )}
      </Select>
      <span className={styles.hint}>{w(`role_${value}_text`)}</span>
    </div>
  );
}

function Add({ onClose }: { onClose: () => void }) {
  const w = useWords();
  const { act, busy } = useStaffAction();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("support");
  return (
    <Modal title={w("team_add")} onClose={onClose}>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void act(
            "add",
            () =>
              staffApi("team", {
                method: "POST",
                body: { email: email.trim(), role },
              }),
            w("team_added"),
          ).then((done) => done !== null && onClose());
        }}
      >
        <label>
          {w("email")}
          <input
            className={styles.input}
            type="email"
            required
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <span className={styles.hint}>{w("team_add_text")}</span>
        </label>
        <RoleChoice value={role} onChange={setRole} />
        <div className={styles.actions}>
          <Button type="submit" tone="main" busy={busy === "add"}>
            {w("team_add")}
          </Button>
          <Button onClick={onClose}>{w("cancel")}</Button>
        </div>
      </form>
    </Modal>
  );
}

type Question = "suspend" | "remove" | "reset";

function Member({
  member,
  onClose,
}: {
  member: TeamMember;
  onClose: () => void;
}) {
  const w = useWords();
  const { session } = useStaff();
  const { act, busy } = useStaffAction();
  const [role, setRole] = useState(member.role);
  const [question, setQuestion] = useState<Question | null>(null);
  const path = `team/${member.userId}`;
  const send = (
    name: string,
    to: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: object,
  ) =>
    void act(name, () => staffApi(to, { method, body }), w("saved")).then(
      (done) => done !== null && onClose(),
    );
  if (question)
    return (
      <Confirm
        title={w(`team_${question}`)}
        text={w(`team_${question}_text`, { name: member.name || member.email })}
        action={w(`team_${question}`)}
        busy={busy === question}
        onClose={() => setQuestion(null)}
        run={() =>
          question === "remove"
            ? send("remove", path, "DELETE")
            : send(
                question,
                `${path}/${question === "reset" ? "reset-second-step" : "suspend"}`,
                "POST",
                {},
              )
        }
      />
    );
  return (
    <Modal title={member.name || member.email} onClose={onClose}>
      <div className={styles.form}>
        <RoleChoice value={role} onChange={setRole} />
        <div className={styles.actions}>
          <Button
            tone="main"
            disabled={role === member.role}
            busy={busy === "role"}
            onClick={() => send("role", path, "PATCH", { role })}
          >
            {w("save")}
          </Button>
          {member.status === "active" ? (
            <Button onClick={() => setQuestion("suspend")}>
              {w("team_suspend")}
            </Button>
          ) : (
            <Button
              busy={busy === "restore"}
              onClick={() => send("restore", `${path}/restore`, "POST", {})}
            >
              {w("team_restore")}
            </Button>
          )}
          {session.role === "owner" &&
            member.secondStep &&
            member.userId !== session.userId && (
              <Button onClick={() => setQuestion("reset")}>
                {w("team_reset")}
              </Button>
            )}
          <Button tone="danger" onClick={() => setQuestion("remove")}>
            {w("team_remove")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function Team() {
  const w = useWords();
  const format = useFormat();
  const manages = useManaged();
  const team = useStaffQuery<{ items: TeamMember[] }>("team");
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<TeamMember | null>(null);
  return (
    <>
      <PageHead title={w("nav_team")}>
        <Button tone="main" onClick={() => setAdding(true)}>
          {w("team_add")}
        </Button>
      </PageHead>
      <Panel>
        <Loaded query={team} rows={3}>
          {({ items }) => (
            <DataTable
              label={w("nav_team")}
              empty={w("nothing_found")}
              rows={items}
              id={(row) => row.id}
              open={(row) => manages(row.role) && setOpened(row)}
              columns={[
                {
                  name: w("person"),
                  wide: true,
                  cell: (row) => (
                    <>
                      {manages(row.role) ? (
                        <RowButton onClick={() => setOpened(row)}>
                          {row.name || row.email}
                        </RowButton>
                      ) : (
                        row.name || row.email
                      )}
                      {row.name && <small>{row.email}</small>}
                    </>
                  ),
                },
                { name: w("role"), cell: (row) => w(`role_${row.role}`) },
                {
                  name: w("status"),
                  cell: (row) => (
                    <Badge tone={row.status === "active" ? "good" : "bad"}>
                      {w(`member_${row.status}`)}
                    </Badge>
                  ),
                },
                {
                  name: w("second_step"),
                  cell: (row) => (
                    <Badge tone={row.secondStep ? "good" : "warn"}>
                      {w(row.secondStep ? "second_step_on" : "second_step_off")}
                    </Badge>
                  ),
                },
                {
                  name: w("last_seen"),
                  number: true,
                  cell: (row) =>
                    row.lastSeenAt ? format.moment(row.lastSeenAt) : "–",
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title={w("roles_title")}>
        <ul className={styles.lines}>
          {STAFF_ROLES.map((role) => (
            <li key={role}>
              <span>
                {w(`role_${role}`)}
                <br />
                <small>{w(`role_${role}_text`)}</small>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      {adding && <Add onClose={() => setAdding(false)} />}
      {opened && <Member member={opened} onClose={() => setOpened(null)} />}
    </>
  );
}
