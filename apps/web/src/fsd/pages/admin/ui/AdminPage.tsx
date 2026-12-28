"use client";
import { useEffect, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useStaff } from "@/features/admin";
import { homeOf, Loading, mayOpen } from "@/widgets/admin";

const screen = (load: () => Promise<ComponentType>) =>
  dynamic(load, { loading: () => <Loading /> });

const SCREENS: Readonly<Record<string, ComponentType>> = {
  overview: screen(() => import("./Overview").then((m) => m.Overview)),
  growth: screen(() => import("./Growth").then((m) => m.Growth)),
  revenue: screen(() => import("./Revenue").then((m) => m.Revenue)),
  prices: screen(() => import("./Prices").then((m) => m.Prices)),
  ai: screen(() => import("./AiUsage").then((m) => m.AiUsage)),
  board: screen(() => import("./Board").then((m) => m.Board)),
  users: screen(() => import("./Users").then((m) => m.Users)),
  payments: screen(() => import("./Payments").then((m) => m.Payments)),
  support: screen(() => import("./Support").then((m) => m.Support)),
  team: screen(() => import("./Team").then((m) => m.Team)),
  audit: screen(() => import("./Audit").then((m) => m.Audit)),
  system: screen(() => import("./System").then((m) => m.System)),
  account: screen(() => import("./Account").then((m) => m.Account)),
};
const UserCard = dynamic(() => import("./UserCard").then((m) => m.UserCard), {
  loading: () => <Loading />,
});

export function AdminPage({ section, id }: { section: string; id?: number }) {
  const router = useRouter();
  const { session, can, href } = useStaff();
  const allowed =
    section === "account" ||
    (id === undefined ? mayOpen(section, can) : can("users.read"));
  const home = href(`/${homeOf(session.role)}`);
  useEffect(() => {
    if (!allowed) router.replace(home);
  }, [allowed, home, router]);
  if (!allowed) return <Loading />;
  if (section === "users" && id) return <UserCard id={id} />;
  const Screen = SCREENS[section];
  return <Screen />;
}
