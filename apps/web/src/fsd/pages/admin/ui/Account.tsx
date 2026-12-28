"use client";
import { useState } from "react";
import {
  Button,
  Modal,
  RecoveryCodes,
  staffApi,
  useFormat,
  useStaff,
  useStaffAction,
  useWords,
} from "@/features/admin";
import {
  Facts,
  PageHead,
  Panel,
  portalStyles as styles,
  SignOutButton,
} from "@/widgets/admin";

export function Account() {
  const w = useWords();
  const format = useFormat();
  const { session } = useStaff();
  const { act, busy } = useStaffAction();
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <>
      <PageHead title={w("nav_account")} note={session.email}>
        <SignOutButton />
      </PageHead>
      <Panel title={w(`role_${session.role}`)}>
        <div className={styles.stack}>
          <p>{w(`role_${session.role}_text`)}</p>
          {session.openUntil !== null && (
            <Facts
              rows={[
                {
                  name: w("open_until"),
                  value: format.moment(session.openUntil),
                },
              ]}
            />
          )}
        </div>
      </Panel>
      <Panel
        title={w("recovery_title")}
        note={w("recovery_renew_text")}
        actions={
          <Button
            busy={busy === "codes"}
            onClick={() =>
              void act("codes", () =>
                staffApi<{ recoveryCodes: string[] }>(
                  "second-step/recovery-codes",
                  { method: "POST", body: {} },
                ),
              ).then((result) => result && setCodes(result.recoveryCodes))
            }
          >
            {w("recovery_renew")}
          </Button>
        }
      >
        {null}
      </Panel>
      {codes && (
        <Modal title={w("recovery_title")} onClose={() => setCodes(null)}>
          <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
        </Modal>
      )}
    </>
  );
}
