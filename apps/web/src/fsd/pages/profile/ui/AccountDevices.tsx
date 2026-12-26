"use client";
import { useState } from "react";
import { DeviceIcon, deviceDetails } from "@/shared/ui/DeviceIcon";
import { copyText } from "@/shared/lib/clipboard";
import { useAccountResource } from "../model/account";
import { runAll, send, type Device } from "../model/account-data";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { State, useAccountText } from "./account-ui";
import { useMoments } from "./list-parts";
import { RecordList } from "./RecordList";
import styles from "./RecordList.module.css";

const WEEK = 7 * 86_400_000;
const systems = [
  ["windows", "Windows", /windows/i],
  ["ios", "iPhone / iPad", /iphone|ipad/i],
  ["mac", "macOS", /mac os/i],
  ["android", "Android", /android/i],
  ["linux", "Linux", /linux/i],
] as const;
const systemOf = (agent: string) =>
  systems.find(([, , pattern]) => pattern.test(agent))?.[0] ?? "";

export function AccountDevices() {
  const { text } = useAccountText();
  const { ago, moment } = useMoments();
  const { notify, report } = useFeedback();
  const list = useAccountResource<readonly Device[]>("profile/data/devices");
  const [naming, setNaming] = useState<Device | null>(null);
  const nameOf = (item: Device) =>
    item.name || deviceDetails(item.userAgent).name;
  const recent = (item: Device) =>
    Date.now() - Date.parse(item.lastUsedAt) < WEEK;
  const here = text("current_session", "Current session");
  const end = text("sign_out", "Sign out");
  const rename = (item: Device, name: string) => {
    list.change((rows) =>
      rows.map((row) =>
        row.id === item.id ? { ...row, name: name || null } : row,
      ),
    );
    void send("profile/data/devices/name", "POST", { id: item.id, name }).catch(
      (error) => {
        report(error);
        list.reload();
      },
    );
  };
  const close = (items: readonly Device[]) => {
    const gone = new Set(items.map(({ id }) => id));
    list.change((rows) => rows.filter(({ id }) => !gone.has(id)));
    void runAll(items, ({ id }) =>
      send(`profile/sessions/${id}/revoke`, "POST"),
    ).then(
      () => notify(text("device_signed_out", "Signed out on the device")),
      (error) => {
        report(error);
        list.reload();
      },
    );
  };
  const used = systems.filter(([id]) =>
    list.data?.some((item) => systemOf(item.userAgent) === id),
  );
  return (
    <State loading={list.loading} error={list.error} retry={list.refresh}>
      {list.data && (
        <RecordList
          id="devices"
          label={text("devices", "Devices")}
          items={list.data}
          keyOf={(item) => item.id}
          nameOf={nameOf}
          textOf={(item) =>
            `${nameOf(item)} ${deviceDetails(item.userAgent).name} ${item.ip}`
          }
          columns={[
            {
              id: "name",
              label: text("device", "Device"),
              value: nameOf,
              show: (item) => (
                <span className={styles.cell}>
                  <DeviceIcon agent={item.userAgent} />
                  <span title={deviceDetails(item.userAgent).name}>
                    {nameOf(item)}
                  </span>
                  {item.current && <small>{here}</small>}
                </span>
              ),
              fixed: true,
            },
            { id: "ip", label: "IP", value: (item) => item.ip || "—" },
            {
              id: "active",
              label: text("device_active", "Active"),
              value: (item) => item.lastUsedAt,
              show: (item) => (
                <span title={moment(item.lastUsedAt)}>
                  {ago(item.lastUsedAt)}
                </span>
              ),
            },
            {
              id: "created",
              label: text("device_since", "Signed in"),
              value: (item) => item.createdAt,
              show: (item) => moment(item.createdAt),
            },
          ]}
          filters={[
            {
              id: "system",
              label: text("device_system", "System"),
              options: used.map(([id, label]) => ({
                id,
                label,
                match: (item: Device) => systemOf(item.userAgent) === id,
              })),
            },
            {
              id: "activity",
              label: text("activity", "Activity"),
              options: [
                {
                  id: "recent",
                  label: text("device_recent", "Used this week"),
                  match: recent,
                },
                {
                  id: "old",
                  label: text("device_old", "Not used for over a week"),
                  match: (item) => !recent(item),
                },
              ],
            },
          ]}
          initial={{ sort: "active", down: true, hidden: ["created"] }}
          exportName="genyxo-devices"
          onOpen={setNaming}
          menu={(item) => [
            {
              label: text("rename", "Rename"),
              icon: "edit",
              run: () => setNaming(item),
            },
            ...(item.name
              ? [
                  {
                    label: text("device_usual_name", "Restore the usual name"),
                    icon: "restore",
                    run: () => rename(item, ""),
                  },
                ]
              : []),
            ...(item.ip
              ? [
                  {
                    label: text("device_copy_ip", "Copy IP"),
                    icon: "copy",
                    run: () => void copyText(item.ip).catch(report),
                  },
                ]
              : []),
            ...(item.current
              ? []
              : [
                  {
                    label: end,
                    icon: "logout",
                    danger: true,
                    run: () => close([item]),
                  },
                ]),
          ]}
          bulk={[
            {
              label: end,
              icon: "logout",
              danger: true,
              allow: (item) => !item.current,
              run: close,
            },
          ]}
          empty={<p>{text("no_devices", "No signed-in devices.")}</p>}
        />
      )}
      {naming && (
        <TextDialog
          title={text("device_rename", "Device name")}
          label={text("device_rename", "Device name")}
          value={nameOf(naming)}
          maxLength={60}
          onSave={(name) => rename(naming, name)}
          onClose={() => setNaming(null)}
        />
      )}
    </State>
  );
}
