import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiResponse } from '../../../../interfaces';
import { http, HttpError } from '../../../../utility/http';
import {
  getPasskeyCapabilities,
  parseCreationOptions,
  serializeCredential,
  signalAllAcceptedCredentials,
  signalCurrentUserDetails,
  signalUnknownCredential,
} from '../../../../utility/webauthn';
import classes from './AccountSecurity.module.css';

interface PasskeyRecord {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  aaguid: string;
  createdAt: number;
  lastUsedAt: number | null;
}

interface SecurityState {
  username: string | null;
  email: string | null;
  emailFromEnv: boolean;
  totpEnabled: boolean;
  recoveryCodesRemaining: number;
  passkeys: PasskeyRecord[];
  rpId: string;
  passkeyUserId: string;
}

interface TotpSetupState {
  secret: string;
  otpauthUri: string;
  qrSvg: string;
  qrDataUri: string;
}

const formatEpochDate = (epochMs: number | null): string => {
  if (!epochMs) return 'Never';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const getErrorMessage = (err: unknown, fallback: string): string => {
  const httpErr = err as HttpError<{ error?: string }>;
  const serverMsg = httpErr?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) return serverMsg;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export const AccountSecurity = (): JSX.Element => {
  const [state, setState] = useState<SecurityState | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  const [passkeySupported, setPasskeySupported] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState('');
  const [addingPasskey, setAddingPasskey] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const [totpSetup, setTotpSetup] = useState<TotpSetupState | null>(null);
  const [totpConfirmCode, setTotpConfirmCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSecurity = useCallback(async (syncSignal = false) => {
    setLoading(true);
    try {
      const res = await http.get<ApiResponse<SecurityState>>(
        '/api/auth/security'
      );
      const data = res.data.data;
      setState(data);
      setEmailInput(data.email ?? '');
      if (syncSignal) {
        void signalAllAcceptedCredentials(
          data.rpId,
          data.passkeyUserId,
          data.passkeys.map((p) => p.id)
        );
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to load account security settings.'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSecurity(true);
    void getPasskeyCapabilities().then((caps) =>
      setPasskeySupported(caps.supported)
    );
  }, [loadSecurity]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(
        () => setCopiedKey((cur) => (cur === key ? null : cur)),
        2000
      );
    } catch {
      setNotice({ kind: 'err', text: 'Clipboard access was denied.' });
    }
  };

  const handleSaveEmail = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSavingEmail(true);
    try {
      const res = await http.put<
        ApiResponse<{
          username: string | null;
          email: string | null;
          emailFromEnv: boolean;
          rpId: string;
          passkeyUserId: string;
        }>
      >('/api/auth/security/email', { email: emailInput.trim() });

      const updated = res.data.data;
      setState((prev) =>
        prev
          ? {
              ...prev,
              email: updated.email,
              emailFromEnv: updated.emailFromEnv,
              rpId: updated.rpId,
              passkeyUserId: updated.passkeyUserId,
            }
          : prev
      );
      setEmailInput(updated.email ?? '');

      if (state && state.passkeys.length > 0) {
        const accountName = updated.email || updated.username || 'admin';
        const displayName = updated.username || updated.email || 'Ignis Admin';
        void signalCurrentUserDetails(
          updated.rpId,
          updated.passkeyUserId,
          accountName,
          displayName
        );
      }

      setNotice({
        kind: 'ok',
        text: updated.email
          ? 'Login email alias saved.'
          : 'Login email alias cleared.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Failed to save email alias.'),
      });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleAddPasskey = async () => {
    setNotice(null);
    setAddingPasskey(true);
    let rpId: string | undefined;
    let challengeId: string | undefined;
    let credential: Credential | null = null;

    try {
      const optRes = await http.post<
        ApiResponse<{
          options: Record<string, unknown>;
          challengeId: string;
          rpId: string;
        }>
      >('/api/auth/security/passkeys/register/options');
      rpId = optRes.data.data.rpId;
      challengeId = optRes.data.data.challengeId;
      const publicKey = parseCreationOptions(optRes.data.data.options);
      credential = await navigator.credentials.create({ publicKey });
    } catch (err: unknown) {
      setAddingPasskey(false);
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError')
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === 'InvalidStateError') {
        setNotice({
          kind: 'err',
          text: 'This authenticator already has a passkey registered for Ignis.',
        });
        return;
      }
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Passkey registration failed.'),
      });
      return;
    }

    if (!credential || !challengeId) {
      setAddingPasskey(false);
      return;
    }

    const encoded = serializeCredential(credential);
    try {
      const verifyRes = await http.post<
        ApiResponse<{
          passkeys: PasskeyRecord[];
          rpId: string;
          passkeyUserId: string;
        }>
      >('/api/auth/security/passkeys/register/verify', {
        challengeId,
        credential: encoded,
        name: newPasskeyName.trim() || 'Passkey',
      });
      const data = verifyRes.data.data;
      setState((prev) =>
        prev
          ? {
              ...prev,
              passkeys: data.passkeys,
              rpId: data.rpId,
              passkeyUserId: data.passkeyUserId,
            }
          : prev
      );
      setNewPasskeyName('');
      setNotice({ kind: 'ok', text: 'Passkey registered.' });
    } catch (verifyErr) {
      await signalUnknownCredential(rpId, encoded.id);
      setNotice({
        kind: 'err',
        text: getErrorMessage(verifyErr, 'Passkey verification failed.'),
      });
    } finally {
      setAddingPasskey(false);
    }
  };

  const handleRenamePasskey = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const res = await http.put<ApiResponse<{ passkeys: PasskeyRecord[] }>>(
        `/api/auth/security/passkeys/${encodeURIComponent(id)}`,
        { name: trimmed }
      );
      setState((prev) =>
        prev ? { ...prev, passkeys: res.data.data.passkeys } : prev
      );
      setEditingId(null);
      setEditingName('');
      setNotice({ kind: 'ok', text: 'Passkey renamed.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to rename passkey.'),
      });
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setNotice(null);
    try {
      const res = await http.delete<
        ApiResponse<{
          passkeys: PasskeyRecord[];
          rpId: string;
          passkeyUserId: string;
        }>
      >(`/api/auth/security/passkeys/${encodeURIComponent(id)}`);
      const data = res.data.data;
      setState((prev) =>
        prev
          ? {
              ...prev,
              passkeys: data.passkeys,
              rpId: data.rpId,
              passkeyUserId: data.passkeyUserId,
            }
          : prev
      );
      await signalAllAcceptedCredentials(
        data.rpId,
        data.passkeyUserId,
        data.passkeys.map((p) => p.id)
      );
      setNotice({ kind: 'ok', text: 'Passkey removed.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to delete passkey.'),
      });
    }
  };

  const handleTotpStart = async () => {
    setNotice(null);
    setRecoveryCodes(null);
    setTotpBusy(true);
    try {
      const res = await http.post<ApiResponse<TotpSetupState>>(
        '/api/auth/security/totp/start'
      );
      setTotpSetup(res.data.data);
      setTotpConfirmCode('');
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to start 2FA setup.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleTotpConfirm = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setTotpBusy(true);
    try {
      const res = await http.post<
        ApiResponse<{
          totpEnabled: boolean;
          recoveryCodes: string[];
          recoveryCodesRemaining: number;
        }>
      >('/api/auth/security/totp/confirm', { code: totpConfirmCode.trim() });
      const data = res.data.data;
      setTotpSetup(null);
      setTotpConfirmCode('');
      setRecoveryCodes(data.recoveryCodes);
      setState((prev) =>
        prev
          ? {
              ...prev,
              totpEnabled: true,
              recoveryCodesRemaining: data.recoveryCodesRemaining,
            }
          : prev
      );
      setNotice({
        kind: 'ok',
        text: 'Two-factor authentication enabled. Save your recovery codes now.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to confirm 2FA code.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleTotpDisable = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setTotpBusy(true);
    try {
      await http.post('/api/auth/security/totp/disable', {
        password: disablePassword,
      });
      setDisablePassword('');
      setRecoveryCodes(null);
      setState((prev) =>
        prev
          ? { ...prev, totpEnabled: false, recoveryCodesRemaining: 0 }
          : prev
      );
      setNotice({ kind: 'ok', text: 'Two-factor authentication disabled.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: getErrorMessage(err, 'Unable to disable 2FA.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  return (
    <section
      className={classes.Card}
      aria-labelledby="ignis-account-security-heading"
    >
      <div className={classes.Header}>
        <div>
          <h2 id="ignis-account-security-heading" className={classes.HeaderTitle}>
            Account Security
          </h2>
          <p className={classes.HeaderSubtitle}>
            Manage your optional login email alias, WebAuthn Passkeys, and
            optional 2FA TOTP authenticator.
          </p>
        </div>
        {state && (
          <span
            className={`${classes.StatusBadge} ${
              state.totpEnabled ? classes.StatusBadgeEnabled : ''
            }`}
          >
            {state.totpEnabled ? '2FA Enabled' : '2FA Optional (Off)'}
          </span>
        )}
      </div>

      {notice && (
        <div
          role={notice.kind === 'err' ? 'alert' : 'status'}
          className={`${classes.Notice} ${
            notice.kind === 'err' ? classes.NoticeErr : classes.NoticeOk
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading && !state ? (
        <p className={classes.PanelHint}>Loading security settings</p>
      ) : (
        <div className={classes.Grid}>
          {/* 1. Email Login Alias */}
          <div className={classes.Panel}>
            <h3 className={classes.PanelTitle}>Email Login Alias</h3>
            <p className={classes.PanelHint}>
              Sign in with either your configured username or this email
              address. Leave empty to remove the saved alias.
            </p>
            {state?.username && (
              <p className={classes.MetaLine}>
                Username: <strong>{state.username}</strong>
              </p>
            )}
            <form onSubmit={handleSaveEmail} className={classes.Form}>
              <input
                type="email"
                aria-label="Login email alias"
                placeholder="name@example.com"
                spellCheck={false}
                autoCapitalize="none"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className={classes.Input}
              />
              <button
                type="submit"
                disabled={savingEmail}
                className={classes.PrimaryButton}
              >
                {savingEmail ? 'Saving' : 'Save email alias'}
              </button>
            </form>
          </div>

          {/* 2. Passkeys (WebAuthn) */}
          <div className={classes.Panel}>
            <h3 className={classes.PanelTitle}>Passkeys (WebAuthn)</h3>
            <p className={classes.PanelHint}>
              Passwordless sign-in with Touch ID, Face ID, Windows Hello, or
              hardware security keys.
            </p>

            {(state?.passkeys ?? []).length === 0 ? (
              <p className={classes.PanelHint}>No passkeys registered yet.</p>
            ) : (
              <ul className={classes.PasskeyList}>
                {(state?.passkeys ?? []).map((pk) => (
                  <li key={pk.id} className={classes.PasskeyItem}>
                    {editingId === pk.id ? (
                      <div className={classes.InlineRow}>
                        <input
                          type="text"
                          aria-label="Passkey name"
                          maxLength={80}
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className={classes.Input}
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenamePasskey(pk.id)}
                          className={classes.SmallButton}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditingName('');
                          }}
                          className={classes.SmallButton}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className={classes.PasskeyRow}>
                        <div className={classes.PasskeyInfo}>
                          <div className={classes.PasskeyName}>{pk.name}</div>
                          <div className={classes.PasskeyDates}>
                            Added: {formatEpochDate(pk.createdAt)} / Used:{' '}
                            {formatEpochDate(pk.lastUsedAt)}
                          </div>
                        </div>
                        <div className={classes.PasskeyActions}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(pk.id);
                              setEditingName(pk.name);
                            }}
                            className={classes.SmallButton}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePasskey(pk.id)}
                            className={`${classes.SmallButton} ${classes.SmallDangerButton}`}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {passkeySupported ? (
              <div className={classes.Form}>
                <input
                  type="text"
                  maxLength={80}
                  aria-label="New passkey nickname"
                  placeholder="Device nickname (e.g. MacBook Touch ID)"
                  value={newPasskeyName}
                  onChange={(e) => setNewPasskeyName(e.target.value)}
                  className={classes.Input}
                />
                <button
                  type="button"
                  onClick={() => void handleAddPasskey()}
                  disabled={addingPasskey}
                  className={classes.PrimaryButton}
                >
                  {addingPasskey ? 'Registering' : 'Register passkey'}
                </button>
              </div>
            ) : (
              <p className={classes.PanelHint}>
                Passkeys require HTTPS (or localhost) and a WebAuthn-capable
                browser.
              </p>
            )}
          </div>

          {/* 3. Optional 2FA TOTP */}
          <div className={classes.Panel}>
            <h3 className={classes.PanelTitle}>Two-Factor Auth (TOTP)</h3>
            <p className={classes.PanelHint}>
              {state?.totpEnabled
                ? `Active. ${state.recoveryCodesRemaining} unused recovery codes remaining.`
                : '100% optional. Enable to require a 6-digit authenticator code after password sign-in.'}
            </p>

            {!state?.totpEnabled && !totpSetup && (
              <button
                type="button"
                onClick={() => void handleTotpStart()}
                disabled={totpBusy}
                className={classes.PrimaryButton}
              >
                {totpBusy ? 'Preparing' : 'Set up 2FA TOTP'}
              </button>
            )}

            {totpSetup && (
              <form onSubmit={handleTotpConfirm} className={classes.Form}>
                <p className={classes.PanelHint}>
                  Scan this QR code with your authenticator app or enter the
                  manual key below, then enter a 6-digit code to activate.
                </p>
                <div className={classes.QrWrap}>
                  <img
                    src={totpSetup.qrDataUri}
                    alt="TOTP authenticator setup QR code"
                    width={176}
                    height={176}
                    className={classes.QrImage}
                  />
                </div>
                <div className={classes.SecretBox}>
                  <code className={classes.SecretCode}>{totpSetup.secret}</code>
                  <button
                    type="button"
                    onClick={() => void copyText('secret', totpSetup.secret)}
                    className={classes.SecondaryButton}
                  >
                    {copiedKey === 'secret' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className={classes.InlineRow}>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    aria-label="6-digit verification code"
                    placeholder="123456"
                    required
                    value={totpConfirmCode}
                    onChange={(e) => setTotpConfirmCode(e.target.value)}
                    className={`${classes.Input} ${classes.MonoInput}`}
                  />
                  <button
                    type="submit"
                    disabled={totpBusy}
                    className={classes.PrimaryButton}
                  >
                    Confirm
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTotpSetup(null);
                    setTotpConfirmCode('');
                  }}
                  className={classes.SecondaryButton}
                >
                  Cancel setup
                </button>
              </form>
            )}

            {recoveryCodes && (
              <div className={classes.RecoveryBox}>
                <div className={classes.RecoveryHeader}>
                  <span>One-time recovery codes</span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText('recovery', recoveryCodes.join('\n'))
                    }
                    className={classes.SmallButton}
                  >
                    {copiedKey === 'recovery' ? 'Copied' : 'Copy all'}
                  </button>
                </div>
                <p className={classes.PanelHint}>
                  Store these codes safely. Each code works once and will not be
                  shown again.
                </p>
                <div className={classes.RecoveryGrid}>
                  {recoveryCodes.map((code) => (
                    <code key={code} className={classes.RecoveryCode}>
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            )}

            {state?.totpEnabled && (
              <form onSubmit={handleTotpDisable} className={classes.Form}>
                <hr className={classes.Divider} />
                <p className={classes.PanelHint}>
                  Enter your current password to disable 2FA TOTP.
                </p>
                <input
                  type="password"
                  autoComplete="current-password"
                  aria-label="Current password to disable 2FA"
                  placeholder="Current password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  className={classes.Input}
                />
                <button
                  type="submit"
                  disabled={totpBusy || !disablePassword}
                  className={classes.DangerButton}
                >
                  {totpBusy ? 'Disabling' : 'Disable 2FA'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
