"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import {
  Button,
  Modal,
  staffApi,
  useFilters,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  withQuery,
  type PageOf,
  type TicketRow,
  type TicketThread,
} from "@/features/admin";
import {
  DataTable,
  Loaded,
  PageHead,
  Pager,
  Panel,
  portalStyles as styles,
  RowButton,
  SearchField,
} from "@/widgets/admin";
import {
  AttachButton,
  AttachedFiles,
  readUploads,
  type Upload,
} from "@/shared/ui/SupportFiles";
import { Select } from "@/shared/ui/Select";
import { PRIORITIES, TICKET_STATUSES, TicketBadge } from "./labels";

const KEYS = [
  "q",
  "status",
  "priority",
  "assignee",
  "sort",
  "ticket",
] as const;

function Thread({ ticket }: { ticket: TicketThread }) {
  const w = useWords();
  const format = useFormat();
  const { can, href, session, tell } = useStaff();
  const { act, busy } = useStaffAction();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  const write = can("tickets.write");
  const change = (patch: Record<string, unknown>) =>
    void act(
      "change",
      () => staffApi(`tickets/${ticket.id}`, { method: "PATCH", body: patch }),
      w("saved"),
    );
  const answer = (close: boolean) =>
    void act(
      close ? "close" : "send",
      () =>
        staffApi(`tickets/${ticket.id}/messages`, {
          method: "POST",
          body: { message: text.trim(), close, files },
        }),
      w("answer_sent"),
    ).then((done) => {
      if (done === null) return;
      setText("");
      setFiles([]);
    });
  return (
    <div className={styles.stack}>
      <div className={styles.filters}>
        <TicketBadge status={ticket.status} />
        {can("users.read") ? (
          <Link href={href(`/users/${ticket.userId}`)} prefetch={false}>
            {ticket.user?.email ?? `#${ticket.userId}`}
          </Link>
        ) : (
          <span>{ticket.user?.email}</span>
        )}
      </div>
      {write && (
        <div className={styles.filters}>
          <Select
            aria-label={w("status")}
            value={ticket.status}
            disabled={busy !== null}
            onChange={(event) => change({ status: event.target.value })}
          >
            {TICKET_STATUSES.map((status) => (
              <option key={status} value={status}>
                {w(`ticket_${status}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={w("priority")}
            value={ticket.priority}
            disabled={busy !== null}
            onChange={(event) => change({ priority: event.target.value })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {w(`priority_${priority}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={w("assignee")}
            value={ticket.assigneeId ?? ""}
            disabled={busy !== null}
            onChange={(event) =>
              change({ assigneeId: Number(event.target.value) || null })
            }
          >
            <option value="">{w("nobody")}</option>
            {ticket.assignees.map(({ id, name }) => (
              <option key={id} value={String(id)}>
                {id === session.userId ? w("me", { name }) : name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <ul className={styles.thread}>
        {ticket.messages.map((message) => (
          <li
            key={message.id}
            data-mine={message.author === "staff" || undefined}
          >
            <header>
              <strong>
                {message.author === "staff"
                  ? (message.authorName ?? w("nav_team"))
                  : ticket.user?.name || ticket.user?.email}
              </strong>
              <time dateTime={message.createdAt}>
                {format.moment(message.createdAt)}
              </time>
            </header>
            <p>{message.body}</p>
            {message.files.length > 0 && (
              <div className={styles.files}>
                {message.files.map((file) => (
                  <a
                    key={file.id}
                    href={`/api/staff-api/tickets/files/${file.id}`}
                    download={file.name}
                  >
                    {file.name}
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {write && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            answer(false);
          }}
        >
          <label>
            {w("answer")}
            <textarea
              className={styles.input}
              rows={4}
              maxLength={5000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <AttachedFiles
            files={files}
            remove={(name) =>
              setFiles(files.filter((file) => file.name !== name))
            }
          />
          <div className={styles.actions}>
            <Button
              type="submit"
              tone="main"
              disabled={!text.trim() || busy !== null}
              busy={busy === "send"}
            >
              {w("send_answer")}
            </Button>
            <Button
              disabled={!text.trim() || busy !== null}
              busy={busy === "close"}
              onClick={() => answer(true)}
            >
              {w("send_and_close")}
            </Button>
            <AttachButton
              onPick={(list) =>
                void readUploads(files, list).then(setFiles, () =>
                  tell(w("error_files"), "bad"),
                )
              }
            />
          </div>
        </form>
      )}
    </div>
  );
}

export function Support() {
  const w = useWords();
  const format = useFormat();
  const { values, page, change } = useFilters(KEYS);
  const { ticket: opened, ...filters } = values;
  const search = useCallback((q: string) => change({ q }), [change]);
  const show = (ticket: string) => change({ ticket, page: String(page) });
  const tickets = useStaffQuery<PageOf<TicketRow>>(
    withQuery("tickets", { ...filters, page, limit: 25 }),
  );
  const thread = useStaffQuery<TicketThread>(
    /^\d+$/.test(opened) ? `tickets/${opened}` : null,
  );
  const current =
    thread.data && String(thread.data.id) === opened ? thread.data : null;
  return (
    <>
      <PageHead title={w("nav_support")} />
      <div className={styles.filters}>
        <SearchField
          value={values.q}
          label={w("search_tickets")}
          onChange={search}
        />
        <Select
          aria-label={w("status")}
          value={values.status}
          onChange={(event) => change({ status: event.target.value })}
        >
          <option value="">{w("any_status")}</option>
          {TICKET_STATUSES.map((status) => (
            <option key={status} value={status}>
              {w(`ticket_${status}`)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={w("priority")}
          value={values.priority}
          onChange={(event) => change({ priority: event.target.value })}
        >
          <option value="">{w("any_priority")}</option>
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {w(`priority_${priority}`)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={w("assignee")}
          value={values.assignee}
          onChange={(event) => change({ assignee: event.target.value })}
        >
          <option value="">{w("any_assignee")}</option>
          <option value="me">{w("mine")}</option>
          <option value="none">{w("nobody")}</option>
        </Select>
        <Select
          aria-label={w("filter_sort")}
          value={values.sort}
          onChange={(event) => change({ sort: event.target.value })}
        >
          <option value="">{w("sort_updated")}</option>
          <option value="newest">{w("sort_newest")}</option>
          <option value="oldest">{w("sort_oldest")}</option>
          <option value="priority">{w("sort_priority")}</option>
        </Select>
      </div>
      <Panel>
        <Loaded query={tickets}>
          {({ data, meta }) => (
            <div>
              <DataTable
                label={w("nav_support")}
                empty={w("nothing_found")}
                rows={data}
                id={(row) => row.id}
                open={(row) => show(String(row.id))}
                columns={[
                  {
                    name: w("subject"),
                    wide: true,
                    cell: (row) => (
                      <>
                        <RowButton onClick={() => show(String(row.id))}>
                          {row.subject}
                        </RowButton>
                        <small>
                          #{row.id} · {row.user?.email}
                        </small>
                      </>
                    ),
                  },
                  {
                    name: w("status"),
                    cell: (row) => <TicketBadge status={row.status} />,
                  },
                  {
                    name: w("priority"),
                    cell: (row) => w(`priority_${row.priority}`),
                  },
                  {
                    name: w("assignee"),
                    cell: (row) => row.assigneeName ?? w("nobody"),
                  },
                  {
                    name: w("updated"),
                    number: true,
                    cell: (row) =>
                      format.moment(row.updatedAt ?? row.createdAt),
                  },
                ]}
              />
              <Pager
                page={meta.page}
                last={meta.lastPage}
                total={meta.total}
                go={(next) => change({ page: String(next) })}
              />
            </div>
          )}
        </Loaded>
      </Panel>
      {opened && (
        <Modal
          wide
          title={current ? `#${current.id} ${current.subject}` : `#${opened}`}
          onClose={() => show("")}
        >
          <Loaded
            query={{
              ...thread,
              data: current ?? undefined,
              isPlaceholderData: false,
            }}
            rows={3}
          >
            {(data) => <Thread key={data.id} ticket={data} />}
          </Loaded>
        </Modal>
      )}
    </>
  );
}
