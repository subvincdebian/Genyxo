"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useFilters,
  useFormat,
  useStaff,
  useStaffQuery,
  useWords,
  withQuery,
  type PageOf,
  type UserRow,
} from "@/features/admin";
import {
  Badge,
  DataTable,
  Loaded,
  PageHead,
  Pager,
  Panel,
  portalStyles as styles,
  RowButton,
  SearchField,
} from "@/widgets/admin";
import { Select } from "@/shared/ui/Select";
import { Gift } from "./UserCard";

const CONTACT_KEYS = ["q"] as const;
const KEYS = [
  "q",
  "role",
  "verified",
  "paying",
  "blocked",
  "activeDays",
  "minBalance",
  "sort",
] as const;

const CHOICES: readonly {
  key: Exclude<(typeof KEYS)[number], "q">;
  options: readonly [string, string][];
}[] = [
  {
    key: "role",
    options: [
      ["user", "filter_role_user"],
      ["staff", "filter_role_staff"],
    ],
  },
  {
    key: "verified",
    options: [
      ["true", "filter_verified"],
      ["false", "filter_not_verified"],
    ],
  },
  {
    key: "paying",
    options: [
      ["true", "filter_paying"],
      ["false", "filter_not_paying"],
    ],
  },
  { key: "blocked", options: [["true", "filter_blocked"]] },
  {
    key: "activeDays",
    options: [
      ["1", "filter_active_1"],
      ["7", "filter_active_7"],
      ["28", "filter_active_28"],
    ],
  },
  {
    key: "minBalance",
    options: [
      ["1", "filter_balance_1"],
      ["1000", "filter_balance_1000"],
      ["10000", "filter_balance_10000"],
    ],
  },
  {
    key: "sort",
    options: [
      ["oldest", "sort_oldest"],
      ["balance", "sort_balance"],
      ["name", "sort_name"],
    ],
  },
];

interface Contact {
  id: number;
  email: string;
  name: string | null;
}

function Contacts() {
  const w = useWords();
  const { can } = useStaff();
  const { values, page, change } = useFilters(CONTACT_KEYS);
  const search = useCallback((q: string) => change({ q }), [change]);
  const [chosen, setChosen] = useState<Contact | null>(null);
  const people = useStaffQuery<PageOf<Contact>>(
    withQuery("contacts", { q: values.q, page, limit: 25 }),
  );
  return (
    <>
      <PageHead title={w("nav_users")} />
      <div className={styles.filters}>
        <SearchField
          value={values.q}
          label={w("search_users")}
          onChange={search}
        />
      </div>
      <Panel>
        <Loaded query={people}>
          {({ data, meta }) => (
            <div>
              <DataTable
                label={w("nav_users")}
                empty={w("nothing_found")}
                rows={data}
                id={(row) => row.id}
                columns={[
                  {
                    name: w("person"),
                    wide: true,
                    cell: (row) => (
                      <>
                        {row.name || row.email}
                        {row.name && <small>{row.email}</small>}
                      </>
                    ),
                  },
                  { name: "ID", number: true, cell: (row) => row.id },
                  {
                    name: w("credits"),
                    cell: (row) =>
                      can("credits.give") && (
                        <RowButton onClick={() => setChosen(row)}>
                          {w("give_credits")}
                        </RowButton>
                      ),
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
      {chosen && <Gift user={chosen} onClose={() => setChosen(null)} />}
    </>
  );
}

export function Users() {
  return useStaff().can("users.read") ? <People /> : <Contacts />;
}

function People() {
  const w = useWords();
  const format = useFormat();
  const router = useRouter();
  const { href } = useStaff();
  const { values, page, change } = useFilters(KEYS);
  const search = useCallback((q: string) => change({ q }), [change]);
  const users = useStaffQuery<PageOf<UserRow>>(
    withQuery("users", { ...values, page, limit: 25 }),
  );
  return (
    <>
      <PageHead title={w("nav_users")} note={w("users_note")} />
      <div className={styles.filters}>
        <SearchField
          value={values.q}
          label={w("search_users")}
          onChange={search}
        />
        {CHOICES.map(({ key, options }) => (
          <Select
            key={key}
            aria-label={w(`filter_${key}`)}
            value={values[key]}
            onChange={(event) => change({ [key]: event.target.value })}
          >
            <option value="">
              {w(key === "sort" ? "sort_newest" : `filter_${key}`)}
            </option>
            {options.map(([value, label]) => (
              <option key={value} value={value}>
                {w(label)}
              </option>
            ))}
          </Select>
        ))}
      </div>
      <Panel>
        <Loaded query={users}>
          {({ data, meta }) => (
            <div>
              <DataTable
                label={w("nav_users")}
                empty={w("nothing_found")}
                rows={data}
                id={(row) => row.id}
                open={(row) => router.push(href(`/users/${row.id}`))}
                columns={[
                  {
                    name: w("person"),
                    wide: true,
                    cell: (row) => (
                      <Link href={href(`/users/${row.id}`)} prefetch={false}>
                        {row.name || row.email}
                        {row.name && <small>{row.email}</small>}
                      </Link>
                    ),
                  },
                  { name: "ID", number: true, cell: (row) => row.id },
                  {
                    name: w("status"),
                    cell: (row) => (
                      <Badge
                        tone={
                          row.blocked ? "bad" : row.verified ? "good" : "calm"
                        }
                      >
                        {w(
                          row.blocked
                            ? "blocked"
                            : row.verified
                              ? "verified"
                              : "not_verified",
                        )}
                      </Badge>
                    ),
                  },
                  {
                    name: w("balance"),
                    number: true,
                    cell: (row) => format.count(row.credits),
                  },
                  {
                    name: w("joined"),
                    number: true,
                    cell: (row) =>
                      row.createdAt
                        ? format.longDay(row.createdAt)
                        : w("before_tracking"),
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
    </>
  );
}
