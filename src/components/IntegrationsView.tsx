import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, Info, Loader2, Mail, Plus, Unlink } from "./icons";
import { Button } from "./ui/button";
import { BIDI_VALUE_TOKEN, BidiInterpolatedText } from "./ui/BidiInterpolatedText";
import { Chip } from "@heroui/react";
import { SettingsPanel, SettingsPanelRow, SettingsRow } from "./ui/SettingsSection";
import { Toggle } from "./ui/toggle";
import { AlertDialog, ConfirmDialog } from "./ui/dialog";
import { useToast } from "./ui/useToast";
import { useSettingsStore } from "../stores/settingsStore";
import { runInBackground } from "../stores/noteStore";
import CalendarSyncWarning from "./CalendarSyncWarning";
import { useCalendarSyncStatus } from "../hooks/useCalendarSyncStatus";
import type { CalendarSyncStatus } from "../contracts/calendar";
import type { CalendarAccount } from "../contracts/calendar";
import googleCalendarIcon from "../assets/icons/google-calendar.svg";
import microsoftCalendarIcon from "../assets/icons/microsoft-calendar.svg";
import appleCalendarIcon from "../assets/icons/apple-calendar.svg";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}

interface ProviderRowProps {
  icon: string;
  i18nKey: string;
  connected: boolean;
  isConnecting: boolean;
  onConnect: () => void;
  configured?: boolean;
  sync?: CalendarSyncStatus;
}

function ProviderRow({
  icon,
  i18nKey,
  connected,
  isConnecting,
  onConnect,
  configured = true,
  sync,
}: ProviderRowProps) {
  const { t } = useTranslation();

  return (
    <SettingsPanelRow>
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-secondary">
          <img src={icon} alt="" className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">{t(`${i18nKey}.title`)}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t(`${i18nKey}.description`)}
          </p>
          {configured === false && (
            <p className="mt-1 text-xs text-muted">{t(`${i18nKey}.notConfigured`)}</p>
          )}
        </div>
        {connected && sync?.state === "error" ? (
          <Chip size="sm" variant="soft" color="warning" className="shrink-0">
            {t(
              sync.requiresReconnect
                ? "integrations.sync.reconnectRequired"
                : "integrations.sync.outOfSync"
            )}
          </Chip>
        ) : connected && sync?.state === "pending" ? (
          <Chip size="sm" variant="soft" className="shrink-0" role="status">
            <span className="flex items-center gap-1.5">
              <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden="true" />
              {t("integrations.sync.checking")}
            </span>
          </Chip>
        ) : configured === false ? (
          <Chip size="sm" variant="soft" color="warning" className="shrink-0">
            {t("integrations.status.notConfigured")}
          </Chip>
        ) : connected ? (
          <Chip size="sm" variant="soft" color="success" className="shrink-0">
            {t(`${i18nKey}.connected`)}
          </Chip>
        ) : (
          <Button size="sm" onClick={onConnect} disabled={isConnecting} className="shrink-0">
            {isConnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t(`${i18nKey}.connect`)}
          </Button>
        )}
      </div>
    </SettingsPanelRow>
  );
}

interface CalendarAccountRowsProps {
  i18nKey: string;
  accounts: CalendarAccount[];
  disconnectingEmail: string | null;
  onUnlink: (email: string) => void;
  primaryOnly: boolean;
  onPrimaryOnlyChange: (value: boolean) => void;
  isConnecting: boolean;
  onAddAnother: () => void;
}

function CalendarAccountRows({
  i18nKey,
  accounts,
  disconnectingEmail,
  onUnlink,
  primaryOnly,
  onPrimaryOnlyChange,
  isConnecting,
  onAddAnother,
}: CalendarAccountRowsProps) {
  const { t } = useTranslation();

  if (accounts.length === 0) return null;

  return (
    <>
      {accounts.map((account) => (
        <SettingsPanelRow key={account.email}>
          <div className="group flex items-center gap-3 ps-12">
            <Mail className="h-3.5 w-3.5 text-muted shrink-0" />
            <span className="text-xs text-muted-foreground truncate flex-1">
              <bdi dir="ltr">{account.email}</bdi>
            </span>
            <button
              onClick={() => onUnlink(account.email)}
              disabled={disconnectingEmail === account.email}
              className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-danger hover:bg-danger/10 transition-all disabled:opacity-50"
              aria-label={t(`${i18nKey}.disconnect`)}
            >
              {disconnectingEmail === account.email ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Unlink className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </SettingsPanelRow>
      ))}

      <SettingsPanelRow>
        <SettingsRow
          label={t(`${i18nKey}.primaryOnly`)}
          description={t(`${i18nKey}.primaryOnlyDescription`)}
        >
          <Toggle checked={primaryOnly} onChange={onPrimaryOnlyChange} />
        </SettingsRow>
      </SettingsPanelRow>

      <SettingsPanelRow>
        <button
          onClick={onAddAnother}
          disabled={isConnecting}
          className="flex items-center gap-2 ps-12 text-xs text-primary hover:text-primary/80 transition-colors disabled:opacity-50"
        >
          {isConnecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {t(`${i18nKey}.addAnother`)}
        </button>
      </SettingsPanelRow>
    </>
  );
}

export default function IntegrationsView() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const sync = useCalendarSyncStatus();

  const {
    gcalAccounts,
    setGcalAccounts,
    gcalPrimaryOnly,
    setGcalPrimaryOnly,
    mcalAccounts,
    setMcalAccounts,
    mcalPrimaryOnly,
    setMcalPrimaryOnly,
    appleCalendarConnected,
    setAppleCalendarConnected,
  } = useSettingsStore();

  const [retrying, setRetrying] = useState({ google: false, microsoft: false });
  const [isConnecting, setIsConnecting] = useState(false);
  const [disconnectingEmail, setDisconnectingEmail] = useState<string | null>(null);
  const [confirmDisconnectEmail, setConfirmDisconnectEmail] = useState<string | null>(null);
  const [isMsConnecting, setIsMsConnecting] = useState(false);
  const [msDisconnectingEmail, setMsDisconnectingEmail] = useState<string | null>(null);
  const [confirmMsDisconnectEmail, setConfirmMsDisconnectEmail] = useState<string | null>(null);
  const [isAppleConnecting, setIsAppleConnecting] = useState(false);
  const [appleSourceNames, setAppleSourceNames] = useState<string[]>([]);
  const [confirmAppleDisconnect, setConfirmAppleDisconnect] = useState(false);
  const [appleConnectError, setAppleConnectError] = useState<"denied" | "failed" | null>(null);
  const [disconnectFailed, setDisconnectFailed] = useState(false);
  // i18n prefix of the provider whose OAuth flow failed, e.g. "integrations.googleCalendar"
  const [oauthErrorKey, setOauthErrorKey] = useState<string | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  // Accounts connected before names and photos were requested.
  const [peopleAccessMissing, setPeopleAccessMissing] = useState<string[]>([]);
  const [microsoftConfigured, setMicrosoftConfigured] = useState(false);
  const hasAccounts = gcalAccounts.length > 0;
  const isMac = window.electronAPI?.getPlatform?.() === "darwin";

  const startOAuth = useCallback(async () => {
    setIsConnecting(true);

    try {
      const result = await window.electronAPI?.gcalStartOAuth?.();

      if (result?.success && result.email) {
        const current = useSettingsStore.getState().gcalAccounts;
        setGcalAccounts([
          ...current.filter((a) => a.email !== result.email),
          { email: result.email },
        ]);
      } else if (!(result?.success === false && result.error?.includes("access_denied"))) {
        // access_denied means the user cancelled on the consent screen
        setOauthErrorKey("integrations.googleCalendar");
      }
    } catch {
      setOauthErrorKey("integrations.googleCalendar");
    } finally {
      setIsConnecting(false);
    }
  }, [setGcalAccounts]);

  const startMicrosoftOAuth = useCallback(async () => {
    setIsMsConnecting(true);

    try {
      const result = await window.electronAPI?.mcalStartOAuth?.();

      if (result?.success && result.email) {
        const current = useSettingsStore.getState().mcalAccounts;
        setMcalAccounts([
          ...current.filter((a) => a.email !== result.email),
          { email: result.email },
        ]);
      } else if (!(result?.success === false && result.error?.includes("access_denied"))) {
        setOauthErrorKey("integrations.microsoftCalendar");
      }
    } catch {
      setOauthErrorKey("integrations.microsoftCalendar");
    } finally {
      setIsMsConnecting(false);
    }
  }, [setMcalAccounts]);

  const retrySync = async (provider: "google" | "microsoft") => {
    setRetrying((current) => ({ ...current, [provider]: true }));

    const title = t("integrations.sync.retryFailed", {
      provider: t(`integrations.${provider}Calendar.title`),
    });

    try {
      const result = await (provider === "google"
        ? window.electronAPI.gcalSyncEvents()
        : window.electronAPI.mcalSyncEvents());

      if (!result.success || result.partial) {
        toast({
          title,
          description: result.success ? undefined : result.error,
          variant: "destructive",
        });
      }
    } catch {
      toast({ title, variant: "destructive" });
    } finally {
      setRetrying((current) => ({ ...current, [provider]: false }));
    }
  };

  const connectAppleCalendar = useCallback(async () => {
    setIsAppleConnecting(true);

    try {
      const result = await window.electronAPI?.acalConnect?.();

      if (result?.success) {
        setAppleCalendarConnected(true);
      } else {
        // Only send the user to Privacy settings when access was actually
        // denied; helper-missing/snapshot-failed are not permission problems.
        setAppleConnectError(
          result?.success === false && result.reason === "denied" ? "denied" : "failed"
        );
      }
    } finally {
      setIsAppleConnecting(false);
    }
  }, [setAppleCalendarConnected]);

  const handleAppleDisconnect = useCallback(async () => {
    try {
      const result = await window.electronAPI?.acalDisconnect?.();

      if (result?.success) {
        setAppleCalendarConnected(false);
        setAppleSourceNames([]);
      } else {
        setDisconnectFailed(true);
      }
    } catch {
      setDisconnectFailed(true);
    }
  }, [setAppleCalendarConnected, setAppleSourceNames]);

  const handleDisconnect = useCallback(
    async (email: string) => {
      setDisconnectingEmail(email);

      try {
        const result = await window.electronAPI?.gcalDisconnect?.(email);

        if (result?.success) {
          setGcalAccounts(
            useSettingsStore.getState().gcalAccounts.filter((a) => a.email !== email)
          );
        } else {
          setDisconnectFailed(true);
        }
      } catch {
        setDisconnectFailed(true);
      } finally {
        setDisconnectingEmail(null);
      }
    },
    [setGcalAccounts]
  );

  const handleMicrosoftDisconnect = useCallback(
    async (email: string) => {
      setMsDisconnectingEmail(email);

      try {
        const result = await window.electronAPI?.mcalDisconnect?.(email);

        if (result?.success) {
          setMcalAccounts(
            useSettingsStore.getState().mcalAccounts.filter((a) => a.email !== email)
          );
        } else {
          setDisconnectFailed(true);
        }
      } catch {
        setDisconnectFailed(true);
      } finally {
        setMsDisconnectingEmail(null);
      }
    },
    [setMcalAccounts]
  );

  useEffect(() => {
    const refreshGoogleStatus = () =>
      runInBackground(
        window.electronAPI?.gcalGetConnectionStatus().then((status) => {
          setGoogleConfigured(Boolean(status.configured));
          setPeopleAccessMissing(status.peopleAccessMissing ?? []);
        }) ?? Promise.resolve(),
        "Google calendar status refresh failed"
      );

    refreshGoogleStatus();
    runInBackground(
      window.electronAPI?.mcalGetConnectionStatus().then((status) => {
        setMicrosoftConfigured(Boolean(status.configured));
      }) ?? Promise.resolve(),
      "Microsoft calendar status refresh failed"
    );

    // The typed gcal-connection-changed event always carries the full
    // account list; the legacy no-accounts payload shape no longer exists.
    const unsub = window.electronAPI?.onGcalConnectionChanged((data) => {
      setGcalAccounts(data.accounts);
      refreshGoogleStatus();
    });

    return () => unsub?.();
  }, [setGcalAccounts]);

  useEffect(() => {
    const unsub = window.electronAPI?.onMcalConnectionChanged((data) => {
      setMcalAccounts(data.accounts);
    });

    return () => unsub?.();
  }, [setMcalAccounts]);

  useEffect(() => {
    if (!isMac) return;
    runInBackground(
      window.electronAPI?.acalGetConnectionStatus().then((status) => {
        if (status) {
          setAppleCalendarConnected(status.connected);
          setAppleSourceNames(status.sourceNames);
        }
      }) ?? Promise.resolve(),
      "Apple calendar status refresh failed"
    );

    const unsub = window.electronAPI?.onAcalConnectionChanged((data) => {
      setAppleCalendarConnected(data.connected);
      setAppleSourceNames(data.sourceNames);
    });

    return () => unsub?.();
  }, [isMac, setAppleCalendarConnected]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-6 py-6">
      <p className="text-sm text-muted-foreground">{t("integrations.description")}</p>

      <div>
        <SectionLabel>{t("integrations.sections.calendar")}</SectionLabel>
        <SettingsPanel>
          <ProviderRow
            icon={googleCalendarIcon}
            i18nKey="integrations.googleCalendar"
            connected={hasAccounts}
            configured={googleConfigured}
            sync={sync.google}
            isConnecting={isConnecting}
            onConnect={() => void startOAuth()}
          />
          {hasAccounts && sync.google.state === "error" && (
            <SettingsPanelRow>
              <CalendarSyncWarning
                provider="google"
                sync={sync.google}
                action={sync.google.requiresReconnect ? "reconnect" : "retry"}
                disabled={isConnecting}
                retrying={retrying.google}
                onAction={() =>
                  void (sync.google.requiresReconnect ? startOAuth() : retrySync("google"))
                }
              />
            </SettingsPanelRow>
          )}
          <CalendarAccountRows
            i18nKey="integrations.googleCalendar"
            accounts={gcalAccounts}
            disconnectingEmail={disconnectingEmail}
            onUnlink={setConfirmDisconnectEmail}
            primaryOnly={gcalPrimaryOnly}
            onPrimaryOnlyChange={setGcalPrimaryOnly}
            isConnecting={isConnecting}
            onAddAnother={() => void startOAuth()}
          />
          {peopleAccessMissing.length > 0 && !sync.google.requiresReconnect && (
            <div className="flex items-center gap-3 px-4 py-2.5">
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                {t("integrations.googleCalendar.peopleAccessMissing", {
                  emails: peopleAccessMissing.join(", "),
                })}
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={isConnecting}
                onClick={() => void startOAuth()}
              >
                {t("integrations.googleCalendar.reconnect")}
              </Button>
            </div>
          )}

          <ProviderRow
            icon={microsoftCalendarIcon}
            i18nKey="integrations.microsoftCalendar"
            connected={mcalAccounts.length > 0}
            configured={microsoftConfigured}
            sync={sync.microsoft}
            isConnecting={isMsConnecting}
            onConnect={() => void startMicrosoftOAuth()}
          />
          {mcalAccounts.length > 0 && sync.microsoft.state === "error" && (
            <SettingsPanelRow>
              <CalendarSyncWarning
                provider="microsoft"
                sync={sync.microsoft}
                action={sync.microsoft.requiresReconnect ? "reconnect" : "retry"}
                disabled={isMsConnecting}
                retrying={retrying.microsoft}
                onAction={() =>
                  void (sync.microsoft.requiresReconnect
                    ? startMicrosoftOAuth()
                    : retrySync("microsoft"))
                }
              />
            </SettingsPanelRow>
          )}
          <CalendarAccountRows
            i18nKey="integrations.microsoftCalendar"
            accounts={mcalAccounts}
            disconnectingEmail={msDisconnectingEmail}
            onUnlink={setConfirmMsDisconnectEmail}
            primaryOnly={mcalPrimaryOnly}
            onPrimaryOnlyChange={setMcalPrimaryOnly}
            isConnecting={isMsConnecting}
            onAddAnother={() => void startMicrosoftOAuth()}
          />

          {isMac && (
            <ProviderRow
              icon={appleCalendarIcon}
              i18nKey="integrations.appleCalendar"
              connected={appleCalendarConnected}
              isConnecting={isAppleConnecting}
              onConnect={() => void connectAppleCalendar()}
            />
          )}

          {isMac && appleCalendarConnected && (
            <SettingsPanelRow>
              <div className="group flex items-center gap-3 ps-12">
                <CalendarDays className="h-3.5 w-3.5 text-muted shrink-0" />
                <span className="text-xs text-muted-foreground truncate flex-1">
                  {appleSourceNames.join(" · ")}
                </span>
                <button
                  onClick={() => setConfirmAppleDisconnect(true)}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-danger hover:bg-danger/10 transition-all"
                  aria-label={t("integrations.appleCalendar.disconnect")}
                >
                  <Unlink className="h-3.5 w-3.5" />
                </button>
              </div>
            </SettingsPanelRow>
          )}
        </SettingsPanel>
      </div>

      {!hasAccounts && (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-subtle p-4">
          <Info size={16} className="mt-0.5 shrink-0 text-primary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">{t("integrations.notABot.title")}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {t("integrations.notABot.description")}
            </p>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDisconnectEmail}
        onOpenChange={(open) => {
          if (!open) setConfirmDisconnectEmail(null);
        }}
        title={
          <BidiInterpolatedText
            text={t("integrations.googleCalendar.disconnectConfirm", {
              email: BIDI_VALUE_TOKEN,
            })}
            value={confirmDisconnectEmail}
          />
        }
        description={t("integrations.googleCalendar.disconnectDescription")}
        confirmText={t("integrations.googleCalendar.disconnect")}
        variant="destructive"
        onConfirm={() => {
          if (confirmDisconnectEmail)
            runInBackground(
              handleDisconnect(confirmDisconnectEmail),
              "Google account disconnect failed"
            );
        }}
      />

      <ConfirmDialog
        open={!!confirmMsDisconnectEmail}
        onOpenChange={(open) => {
          if (!open) setConfirmMsDisconnectEmail(null);
        }}
        title={
          <BidiInterpolatedText
            text={t("integrations.microsoftCalendar.disconnectConfirm", {
              email: BIDI_VALUE_TOKEN,
            })}
            value={confirmMsDisconnectEmail}
          />
        }
        description={t("integrations.microsoftCalendar.disconnectDescription")}
        confirmText={t("integrations.microsoftCalendar.disconnect")}
        variant="destructive"
        onConfirm={() => {
          if (confirmMsDisconnectEmail)
            runInBackground(
              handleMicrosoftDisconnect(confirmMsDisconnectEmail),
              "Microsoft account disconnect failed"
            );
        }}
      />

      <ConfirmDialog
        open={confirmAppleDisconnect}
        onOpenChange={setConfirmAppleDisconnect}
        title={t("integrations.appleCalendar.disconnectConfirm")}
        description={t("integrations.appleCalendar.disconnectDescription")}
        confirmText={t("integrations.appleCalendar.disconnect")}
        variant="destructive"
        onConfirm={() => void handleAppleDisconnect()}
      />

      <ConfirmDialog
        open={appleConnectError === "denied"}
        onOpenChange={(open) => !open && setAppleConnectError(null)}
        title={t("integrations.appleCalendar.permissionDenied")}
        description={t("integrations.appleCalendar.permissionDeniedDescription")}
        confirmText={t("integrations.appleCalendar.openSettings")}
        onConfirm={() => void window.electronAPI?.openCalendarPrivacySettings?.()}
      />

      <AlertDialog
        open={appleConnectError === "failed"}
        onOpenChange={(open) => !open && setAppleConnectError(null)}
        title={t("integrations.appleCalendar.connectFailed")}
        description={t("integrations.appleCalendar.connectFailedDescription")}
        onOk={() => {}}
      />

      <AlertDialog
        open={!!oauthErrorKey}
        onOpenChange={(open) => !open && setOauthErrorKey(null)}
        title={oauthErrorKey ? t(`${oauthErrorKey}.connectFailed`) : ""}
        description={oauthErrorKey ? t(`${oauthErrorKey}.connectFailedDescription`) : ""}
        onOk={() => {}}
      />

      <AlertDialog
        open={disconnectFailed}
        onOpenChange={(open) => !open && setDisconnectFailed(false)}
        title={t("integrations.disconnectFailed")}
        description={t("integrations.disconnectFailedDescription")}
        onOk={() => {}}
      />
    </div>
  );
}
