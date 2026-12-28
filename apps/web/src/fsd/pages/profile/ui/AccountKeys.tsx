"use client";
import { useState } from "react";
import {
  announceOwnKeys,
  freeProvider,
  isCustomProvider,
  OWN_KEYS_PATH,
  OWN_PROVIDERS,
  ownKeyProblem,
  type OwnKeys,
  type OwnProviderId,
} from "@/entities/own-keys";
import { useLanguage } from "@/shared/i18n";
import { SafeImage } from "@/shared/ui/SafeImage";
import { WorkspaceDialog, WorkspaceIcon } from "@/shared/ui/workspace";
import { hasLists, useAccountResource } from "../model/account";
import { send } from "../model/account-data";
import { fill } from "../model/files";
import { useFeedback } from "./AccountFeedback";
import { Action, Row, State, useAccountText } from "./account-ui";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

type Provider = Readonly<{
  id: OwnProviderId;
  name: string;
  icon: string | null;
  link?: string;
  address?: string;
}>;

export function AccountKeys() {
  const { text, lang } = useAccountText();
  const { t } = useLanguage();
  const { notify, report, confirm } = useFeedback();
  const source = useAccountResource<OwnKeys>(
    OWN_KEYS_PATH,
    hasLists("items", "models"),
  );
  const [adding, setAdding] = useState<Provider | null>(null);
  const [busy, setBusy] = useState("");
  const free = source.data ? freeProvider(source.data) : undefined;
  const providers: readonly Provider[] = [
    ...OWN_PROVIDERS,
    ...(source.data?.items ?? [])
      .filter((item) => isCustomProvider(item.provider))
      .map((item) => ({
        id: item.provider,
        name: item.name ?? item.provider,
        icon: null,
        address: item.address,
      })),
    ...(free
      ? [{ id: free, name: text("own_key_other", "Another service"), icon: null }]
      : []),
  ];
  const accept = (keys: OwnKeys) => {
    source.change(() => keys);
    announceOwnKeys(keys);
  };
  const run = async (provider: Provider, path: string, method: string, done: string) => {
    setBusy(provider.id);
    try {
      accept(await send<OwnKeys>(`${OWN_KEYS_PATH}/${provider.id}${path}`, method));
      notify(done);
    } catch (error) {
      report(error instanceof Error ? new Error(ownKeyProblem(error.message, t)) : error);
    } finally {
      setBusy("");
    }
  };
  return (
    <State loading={source.loading} error={source.error} retry={source.refresh}>
      {source.data && (
        <div className={styles.stack}>
          <div className={page.group}>
            {providers.map((provider) => {
              const key = source.data?.items.find((item) => item.provider === provider.id);
              const models = source.data?.models.filter((item) => item.provider === provider.id).length ?? 0;
              return (
                <Row
                  key={provider.id}
                  title={provider.name}
                  leading={
                    provider.icon ? (
                      <SafeImage src={provider.icon} alt="" width={18} height={18} className={provider.id === "openai" ? styles.keyMark : undefined} />
                    ) : (
                      <WorkspaceIcon name={isCustomProvider(provider.id) ? "globe" : "branch"} size={18} />
                    )
                  }
                  description={
                    key
                      ? fill(text("own_key_connected", "Key …{hint} · models: {count}"), {
                          hint: key.hint,
                          count: models.toLocaleString(lang),
                        })
                      : isCustomProvider(provider.id)
                        ? text("own_key_other_help", "Any service with an OpenAI-compatible API")
                        : text("own_key_none", "Not connected")
                  }
                >
                  <span className={styles.buttons}>
                    {key && (
                      <>
                        <Action
                          label={`${provider.name}: ${text("own_key_refresh", "Update models")}`}
                          busy={busy === provider.id}
                          onClick={() =>
                            void run(provider, "/refresh", "POST", text("own_key_refreshed", "The model list is up to date"))
                          }
                        >
                          {text("own_key_refresh", "Update models")}
                        </Action>
                        <Action
                          danger
                          label={`${provider.name}: ${text("remove", "Remove")}`}
                          disabled={busy === provider.id}
                          onClick={() =>
                            confirm({
                              title: fill(text("own_key_remove_title", "Remove the {name} key?"), { name: provider.name }),
                              body: text(
                                "own_key_remove_help",
                                "Its models disappear from Genyxo on every device. Your chats stay. The key itself keeps working at the provider until you revoke it there.",
                              ),
                              action: text("remove", "Remove"),
                              onConfirm: () => void run(provider, "", "DELETE", text("removed", "Removed")),
                            })
                          }
                        >
                          {text("remove", "Remove")}
                        </Action>
                      </>
                    )}
                    <Action
                      label={`${provider.name}: ${key ? text("own_key_replace", "Replace") : text("own_key_add", "Add key")}`}
                      disabled={busy === provider.id}
                      onClick={() => setAdding(provider)}
                    >
                      {key ? text("own_key_replace", "Replace") : text("own_key_add", "Add key")}
                    </Action>
                  </span>
                </Row>
              );
            })}
          </div>
          <p className={page.footnote}>
            <WorkspaceIcon name="lock" size={14} />
            <span className={styles.keyNote}>
              {text(
                "own_key_note",
                "Answers from these models are paid from your account at the provider and spend no Genyxo credits. The key is stored encrypted and is never shown again. Chat names and summaries of long chats in these chats use the same model. Voice, pictures, video and scheduled tasks still use Genyxo models.",
              )}
            </span>
          </p>
          {adding && (
            <KeyDialog
              provider={adding}
              onClose={() => setAdding(null)}
              onSaved={(keys) => {
                accept(keys);
                setAdding(null);
                notify(
                  isCustomProvider(adding.id)
                    ? text("own_key_other_saved", "The service is added. Its models are in the model list.")
                    : text("own_key_saved", "The key works. Its models are in the model list."),
                );
              }}
            />
          )}
        </div>
      )}
    </State>
  );
}

function KeyDialog({
  provider,
  onSaved,
  onClose,
}: {
  provider: Provider;
  onSaved: (keys: OwnKeys) => void;
  onClose: () => void;
}) {
  const { text } = useAccountText();
  const { t } = useLanguage();
  const custom = isCustomProvider(provider.id);
  const [value, setValue] = useState("");
  const [address, setAddress] = useState(provider.address ?? "");
  const [models, setModels] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const apiKey = value.trim();
    if (!apiKey || (custom && !address.trim())) {
      setProblem(text("field_required", "Fill in this field."));
      return;
    }
    setBusy(true);
    setProblem("");
    try {
      onSaved(await send<OwnKeys>(`${OWN_KEYS_PATH}/${provider.id}`, "POST", {
        apiKey,
        ...(custom
          ? {
              address: address.trim(),
              models: models.split(/[\n,]/).map((name) => name.trim()).filter(Boolean),
            }
          : {}),
      }));
    } catch (error) {
      setProblem(
        error instanceof Error
          ? ownKeyProblem(error.message, t)
          : text("save_error", "Your changes couldn’t be saved. Try again."),
      );
      setBusy(false);
    }
  };
  return (
    <WorkspaceDialog
      title={
        custom
          ? provider.name
          : fill(text("own_key_title", "{name} key"), { name: provider.name })
      }
      className={page.dialog}
      onClose={onClose}
    >
      <form
        className={page.form}
        noValidate
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void save();
        }}
      >
        {custom && (
          <label className={page.field}>
            {text("own_key_address", "API address")}
            <input
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
              maxLength={300}
              placeholder="https://api.example.com/v1"
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                setProblem("");
              }}
            />
          </label>
        )}
        <label className={page.field}>
          {text("own_key_field", "API key")}
          <input
            type="password"
            name="provider-api-key"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={!custom}
            maxLength={500}
            value={value}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "own-key-problem" : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setProblem("");
            }}
          />
        </label>
        {custom && (
          <label className={page.field}>
            {text("own_key_models", "Models, separated by commas (optional)")}
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={models}
              onChange={(event) => {
                setModels(event.target.value);
                setProblem("");
              }}
            />
            <small className={page.dialogDescription}>
              {text("own_key_models_help", "Leave this empty to load the list from the service. The key and your messages are sent to this address, so add only a service you trust.")}
            </small>
          </label>
        )}
        {provider.link && <a className={styles.keyLink} href={provider.link} target="_blank" rel="noopener noreferrer">
          {fill(text("own_key_where", "Get a key at {name}"), { name: provider.name })}
        </a>}
        {problem && (
          <p id="own-key-problem" role="alert" className={page.error}>
            {problem}
          </p>
        )}
        <div className={page.formFooter}>
          <Action onClick={onClose}>{text("cancel", "Cancel")}</Action>
          <Action primary type="submit" busy={busy}>
            {busy ? text("own_key_checking", "Checking…") : text("own_key_connect", "Check and save")}
          </Action>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
