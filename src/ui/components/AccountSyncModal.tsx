import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { OPERATORS_BY_ID, WEAPONS_BY_ID } from '../../engine/optimizer';
import {
  fetchEnkaUid,
  fetchSkportAccount,
  parseEnkaProfile,
  parseSkportCard,
  type SyncMergeMode,
} from '../../sync/accountSync';
import {
  createTransferCode,
  formatTransferCodeInput,
  redeemTransferCode,
} from '../../sync/shareState';
import type {
  AccountSyncProfile,
  BaselineSquad,
  OperatorInvestment,
  SavedSquadPreset,
} from '../../types';
import { RARITY_COLORS } from '../constants';
import { EssenceIcon, WeaponIcon } from './ItemIcon';
import { OperatorPlate } from './OperatorPlate';
import { SectionHeader } from './SectionHeader';

export type AccountSyncTab = 'enka' | 'skport' | 'transfer';

export interface AccountSyncApplyOptions {
  profile: AccountSyncProfile;
  mergeMode: SyncMergeMode;
  /** When true, also sets `suggestedBaseline` (if present) as Benchmark squad & enables `useAccountInvestment` */
  applyToBenchmark: boolean;
}

export interface ManifestImportPayload {
  ownedOperators?: string[];
  ownedWeapons?: string[];
  operatorPotentials?: Record<string, number>;
  weaponPotentials?: Record<string, number>;
  weaponCopies?: Record<string, number>;
  weaponCopyPotentials?: Record<string, number[]>;
  operatorInvestments?: Record<string, OperatorInvestment>;
  useAccountInvestment?: boolean;
  baseline?: BaselineSquad;
  savedPresets?: SavedSquadPreset[];
  /** Raw parsed JSON object when restoring a complete PC <-> Phone state snapshot */
  rawState?: Record<string, unknown>;
}

export interface AccountSyncModalProps {
  /** Supports both `open` and `isOpen` (defaults to true when conditionally mounted) */
  open?: boolean;
  isOpen?: boolean;
  initialTab?: AccountSyncTab;
  lastSyncProfile?: AccountSyncProfile | null;
  onClose: () => void;
  onApplySync: (options: AccountSyncApplyOptions) => void;
  /** Builds full planner state snapshot for PC -> Phone 15-min transfer code or JSON backup */
  getTransferPayload?: () => unknown;
  /** Applies an imported transfer code payload or `skport-manifest.json` / `endfield-manifest-backup.json` */
  onImportTransferOrFile?: (payload: ManifestImportPayload) => void;
}

const LAST_UID_STORAGE_KEY = 'endfield-last-enka-uid';
const SKPORT_TOKEN_URL = 'https://web-api.skport.com/cookie_store/account_token';
const SKPORT_HOME_URL = 'https://www.skport.com/';
const CLI_CMD = 'node scripts/sync-skport.mjs';

function formatCountdown(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function countEquippedT4Pieces(inv: OperatorInvestment | undefined): number {
  if (!inv?.equippedGear) return 0;
  const g = inv.equippedGear;
  return [g.bodyId, g.glovesId, g.kit1Id, g.kit2Id].filter(Boolean).length;
}

function computeAvgArtifice(inv: OperatorInvestment | undefined): number | null {
  if (!inv?.gearArtificeBySlot) return null;
  const s = inv.gearArtificeBySlot;
  const vals = [s.body ?? 0, s.gloves ?? 0, s.kit1 ?? 0, s.kit2 ?? 0];
  const avg = vals.reduce((acc, v) => acc + v, 0) / 4;
  return Math.round(avg * 10) / 10;
}

function isAccountSyncProfileLike(obj: Record<string, unknown>): boolean {
  return (
    (obj.source === 'enka' || obj.source === 'skport') &&
    typeof obj.playerName === 'string' &&
    Array.isArray(obj.ownedOperators) &&
    typeof obj.operatorInvestments === 'object' &&
    obj.operatorInvestments !== null
  );
}

function extractManifestPayload(parsed: unknown):
  | { kind: 'profile'; profile: AccountSyncProfile }
  | { kind: 'manifest'; manifest: ManifestImportPayload; summary: string } {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object.');
  }
  const obj = parsed as Record<string, unknown>;

  // 1. Direct AccountSyncProfile snapshot
  if (isAccountSyncProfileLike(obj)) {
    return { kind: 'profile', profile: obj as unknown as AccountSyncProfile };
  }

  // 2. Raw Enka `/api/ef/uid/:uid` JSON dump
  if (obj.playerInfo && typeof obj.playerInfo === 'object') {
    return { kind: 'profile', profile: parseEnkaProfile(obj) };
  }

  // 3. Raw SKPORT `/api/skport` or `card/detail` JSON dump
  const dataRec =
    obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>)
      : null;
  if (
    (obj.detail && typeof obj.detail === 'object') ||
    (dataRec?.detail && typeof dataRec.detail === 'object')
  ) {
    return { kind: 'profile', profile: parseSkportCard(obj) };
  }

  // 4. `skport-manifest.json`, `endfield-manifest-backup.json`, or full PC <-> Phone state payload
  const hasKnownKeys =
    Array.isArray(obj.ownedOperators) ||
    Array.isArray(obj.ownedWeapons) ||
    (obj.operatorPotentials && typeof obj.operatorPotentials === 'object') ||
    (obj.weaponPotentials && typeof obj.weaponPotentials === 'object') ||
    (obj.operatorInvestments && typeof obj.operatorInvestments === 'object') ||
    (obj.baseline && typeof obj.baseline === 'object');

  if (!hasKnownKeys) {
    throw new Error(
      'Unrecognized JSON format. Expected skport-manifest.json, endfield-manifest-backup.json, or a transfer snapshot.'
    );
  }

  const manifest: ManifestImportPayload = {
    ownedOperators: Array.isArray(obj.ownedOperators)
      ? (obj.ownedOperators as string[]).filter(
          (id) => typeof id === 'string' && OPERATORS_BY_ID.has(id)
        )
      : undefined,
    ownedWeapons: Array.isArray(obj.ownedWeapons)
      ? (obj.ownedWeapons as string[]).filter(
          (id) => typeof id === 'string' && WEAPONS_BY_ID.has(id)
        )
      : undefined,
    operatorPotentials:
      obj.operatorPotentials && typeof obj.operatorPotentials === 'object'
        ? (obj.operatorPotentials as Record<string, number>)
        : undefined,
    weaponPotentials:
      obj.weaponPotentials && typeof obj.weaponPotentials === 'object'
        ? (obj.weaponPotentials as Record<string, number>)
        : undefined,
    weaponCopies:
      obj.weaponCopies && typeof obj.weaponCopies === 'object'
        ? (obj.weaponCopies as Record<string, number>)
        : undefined,
    weaponCopyPotentials:
      obj.weaponCopyPotentials && typeof obj.weaponCopyPotentials === 'object'
        ? (obj.weaponCopyPotentials as Record<string, number[]>)
        : undefined,
    operatorInvestments:
      obj.operatorInvestments && typeof obj.operatorInvestments === 'object'
        ? (obj.operatorInvestments as Record<string, OperatorInvestment>)
        : undefined,
    useAccountInvestment:
      typeof obj.useAccountInvestment === 'boolean'
        ? obj.useAccountInvestment
        : undefined,
    baseline:
      obj.baseline && typeof obj.baseline === 'object'
        ? (obj.baseline as BaselineSquad)
        : undefined,
    savedPresets: Array.isArray(obj.savedPresets)
      ? (obj.savedPresets as SavedSquadPreset[])
      : undefined,
    rawState: obj,
  };

  const opCount = manifest.ownedOperators?.length ?? 0;
  const wpnCount = manifest.ownedWeapons?.length ?? 0;
  const invCount = manifest.operatorInvestments
    ? Object.keys(manifest.operatorInvestments).length
    : 0;

  const parts: string[] = [];
  if (opCount > 0) parts.push(`${opCount} operators`);
  if (wpnCount > 0) parts.push(`${wpnCount} weapons`);
  if (invCount > 0) parts.push(`${invCount} investment snapshots`);
  if (manifest.baseline) parts.push('benchmark squad');

  return {
    kind: 'manifest',
    manifest,
    summary:
      parts.length > 0
        ? `Imported ${parts.join(', ')}.`
        : 'Imported manifest data.',
  };
}

export function AccountSyncModal({
  open,
  isOpen,
  initialTab = 'enka',
  lastSyncProfile,
  onClose,
  onApplySync,
  getTransferPayload,
  onImportTransferOrFile,
}: AccountSyncModalProps) {
  const visible = open ?? isOpen ?? true;

  const [activeTab, setActiveTab] = useState<AccountSyncTab>(initialTab);
  const [mergeMode, setMergeMode] = useState<SyncMergeMode>('merge');

  // Tab 01 — Enka UID state
  const [uidInput, setUidInput] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_UID_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Tab 02 — SKPORT token state (never persisted!)
  const [skportInput, setSkportInput] = useState<string>('');
  const [copiedCli, setCopiedCli] = useState<boolean>(false);

  // Tab 03 — PC <-> Phone Transfer & File state
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [expiresRemainingSec, setExpiresRemainingSec] = useState<number>(0);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [redeemInput, setRedeemInput] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Shared status & Sync Preview state
  const [loadingAction, setLoadingAction] = useState<
    'enka' | 'skport' | 'create_code' | 'redeem_code' | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewProfile, setPreviewProfile] =
    useState<AccountSyncProfile | null>(null);

  useEffect(() => {
    if (!visible) {
      // Wipe transient token immediately when modal closes
      setSkportInput('');
      setErrorMsg(null);
      setSuccessMsg(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose]);

  // Live countdown for generated 15-min transfer code
  useEffect(() => {
    if (!generatedCode || expiresRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setExpiresRemainingSec((prev) => {
        if (prev <= 1) {
          setGeneratedCode(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generatedCode, expiresRemainingSec]);

  const previewOperators = useMemo(() => {
    if (!previewProfile) return [];
    const showcaseIds = previewProfile.suggestedBaseline
      ? [
          previewProfile.suggestedBaseline.controlledId,
          ...previewProfile.suggestedBaseline.teammateIds,
        ]
      : [];
    const showcaseOrder = new Map<string, number>(
      showcaseIds.map((id, idx) => [id, idx])
    );

    return previewProfile.ownedOperators
      .map((id) => OPERATORS_BY_ID.get(id))
      .filter((op): op is NonNullable<typeof op> => Boolean(op))
      .sort((a, b) => {
        const sa = showcaseOrder.get(a.id);
        const sb = showcaseOrder.get(b.id);
        if (sa !== undefined && sb !== undefined) return sa - sb;
        if (sa !== undefined) return -1;
        if (sb !== undefined) return 1;
        const lvA = previewProfile.operatorInvestments[a.id]?.level ?? 0;
        const lvB = previewProfile.operatorInvestments[b.id]?.level ?? 0;
        return lvB - lvA || b.rarity - a.rarity || a.name.localeCompare(b.name);
      });
  }, [previewProfile]);

  if (!visible) return null;

  const switchTab = (next: AccountSyncTab) => {
    setActiveTab(next);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleFetchEnka = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = uidInput.trim();
    if (!cleaned) {
      setErrorMsg('Enter your Endfield UID (e.g. 6645092085).');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoadingAction('enka');
    try {
      const profile = await fetchEnkaUid(cleaned);
      try {
        localStorage.setItem(LAST_UID_STORAGE_KEY, cleaned);
      } catch {
        // Ignore private browsing quota errors
      }
      setPreviewProfile(profile);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to fetch Enka showcase.'
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSyncSkport = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const tokenSnapshot = skportInput.trim();
    if (!tokenSnapshot) {
      setErrorMsg(
        'Paste the JSON or "content" token from web-api.skport.com/cookie_store/account_token.'
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoadingAction('skport');
    try {
      const profile = await fetchSkportAccount(tokenSnapshot);
      // Immediately scrub token from memory on success
      setSkportInput('');
      setPreviewProfile(profile);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'SKPORT full-box sync failed.'
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleApplyPreview = (applyToBenchmark: boolean) => {
    if (!previewProfile) return;
    onApplySync({
      profile: previewProfile,
      mergeMode,
      applyToBenchmark,
    });
    setPreviewProfile(null);
    onClose();
  };

  const handleGenerateTransferCode = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const payload = getTransferPayload
      ? getTransferPayload()
      : lastSyncProfile ?? null;

    if (!payload) {
      setErrorMsg(
        'No planner state available to transfer yet. Configure or sync your roster first.'
      );
      return;
    }

    setLoadingAction('create_code');
    try {
      const { code, expiresInSec } = await createTransferCode(payload);
      setGeneratedCode(code);
      setExpiresRemainingSec(expiresInSec);
      setCopiedCode(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to generate transfer code.'
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleCopyTransferCode = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(CLI_CMD);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleRedeemTransferCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!redeemInput.trim()) {
      setErrorMsg('Enter the 6-character transfer code from your other device.');
      return;
    }

    setLoadingAction('redeem_code');
    try {
      const payload = await redeemTransferCode(redeemInput);
      const extracted = extractManifestPayload(payload);
      setRedeemInput('');
      if (extracted.kind === 'profile') {
        setPreviewProfile(extracted.profile);
        setSuccessMsg('Transfer code verified. Review synced profile below.');
      } else {
        if (!onImportTransferOrFile) {
          throw new Error('Import handler is not wired on this view.');
        }
        onImportTransferOrFile(extracted.manifest);
        setSuccessMsg(`Transfer complete — ${extracted.summary}`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to redeem transfer code.'
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const extracted = extractManifestPayload(parsed);
        if (extracted.kind === 'profile') {
          setPreviewProfile(extracted.profile);
          setSuccessMsg(`Loaded ${file.name} — review profile preview below.`);
        } else {
          if (!onImportTransferOrFile) {
            throw new Error('Manifest import handler is not wired on this view.');
          }
          onImportTransferOrFile(extracted.manifest);
          setSuccessMsg(`${file.name}: ${extracted.summary}`);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `Failed to read ${file.name}: ${err.message}`
            : `Failed to parse ${file.name}.`
        );
      }
    };
    reader.onerror = () => {
      setErrorMsg(`Unable to read file ${file.name}.`);
    };
    reader.readAsText(file);
  };

  const handleExportBackupJson = () => {
    const payload = getTransferPayload
      ? getTransferPayload()
      : lastSyncProfile;
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'endfield-manifest-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderMergeToggle = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-ef-border bg-ef-void/70 px-3 py-2">
      <div className="flex flex-col">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ef-muted">
          ROSTER SYNC STRATEGY
        </span>
        <span className="text-[11px] text-ef-dim">
          {mergeMode === 'merge'
            ? 'Keeps existing owned ops/weapons & accumulates showcase investments + max potentials.'
            : 'Replaces owned operators with this sync list (preserves all <=5★ baseline weapons).'}
        </span>
      </div>
      <div className="inline-flex shrink-0 border border-ef-border-hi bg-ef-well p-0.5 font-mono text-[10px] uppercase tracking-[0.1em]">
        <button
          type="button"
          onClick={() => setMergeMode('merge')}
          className={`px-2.5 py-1 transition ${
            mergeMode === 'merge'
              ? 'bg-ef-yellow font-bold text-ef-void'
              : 'text-ef-muted hover:text-ef-ink'
          }`}
        >
          MERGE
        </button>
        <button
          type="button"
          onClick={() => setMergeMode('replace')}
          className={`px-2.5 py-1 transition ${
            mergeMode === 'replace'
              ? 'bg-rar-6 font-bold text-ef-void'
              : 'text-ef-muted hover:text-ef-ink'
          }`}
        >
          REPLACE
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ef-void/85 p-3 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Account Sync & Device Link"
    >
      <div className="ef-frame flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden border border-ef-border-hi bg-ef-panel shadow-[0_24px_64px_rgba(0,0,0,0.85)]">
        {/* Top Protocol Hazard Accent */}
        <div className="ef-hazard-bar h-1.5 w-full shrink-0" />

        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ef-border bg-ef-well px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ef-yellow">
              <span>// PROTOCOL TERMINAL</span>
              <span className="text-ef-dim">·</span>
              <span className="text-ef-cyan">TELEMETRY LINK</span>
            </div>
            <h2 className="font-display text-base font-bold uppercase tracking-[0.1em] text-ef-ink sm:text-lg">
              ACCOUNT SYNC &amp; DEVICE TRANSFER
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {lastSyncProfile && (
              <div className="hidden items-center gap-1.5 border border-ef-ok/35 bg-ef-ok/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ef-ok sm:flex">
                <span className="h-1.5 w-1.5 bg-ef-ok" />
                <span>
                  LINKED: {lastSyncProfile.playerName} ({lastSyncProfile.source.toUpperCase()})
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center border border-ef-border-hi bg-ef-panel text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
              aria-label="Close Account Sync Modal"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 3 Chamfered Protocol Tabs */}
        <div className="grid shrink-0 grid-cols-1 gap-1.5 border-b border-ef-border bg-ef-void/90 p-2 sm:grid-cols-3 sm:px-5">
          {(
            [
              {
                id: 'enka',
                num: '01',
                label: 'ENKA UID',
                sub: 'ZERO LOGIN',
              },
              {
                id: 'skport',
                num: '02',
                label: 'SKPORT FULL BOX',
                sub: 'ALL OPERATORS',
              },
              {
                id: 'transfer',
                num: '03',
                label: 'PHONE SYNC & FILE',
                sub: 'CODE / JSON',
              },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`ef-chamfer-sm flex items-center justify-between border px-3 py-2 text-left transition ${
                  active
                    ? 'border-ef-yellow bg-ef-yellow text-ef-void shadow-[0_0_16px_rgba(255,230,0,0.18)]'
                    : 'border-ef-border bg-ef-panel text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono text-[10px] font-bold ${
                      active ? 'text-ef-void/80' : 'text-ef-yellow'
                    }`}
                  >
                    {t.num} //
                  </span>
                  <span className="font-display text-xs font-bold uppercase tracking-[0.08em]">
                    {t.label}
                  </span>
                </div>
                <span
                  className={`font-mono text-[9px] uppercase tracking-[0.1em] ${
                    active ? 'font-bold text-ef-void/85' : 'text-ef-dim'
                  }`}
                >
                  {t.sub}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Status Alerts */}
          {errorMsg && (
            <div className="flex items-start gap-2.5 border border-ef-danger/50 bg-ef-danger/10 px-3.5 py-2.5 text-xs text-ef-danger">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <div className="flex-1 font-mono text-[11px] leading-relaxed">
                {errorMsg}
              </div>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 border border-ef-ok/45 bg-ef-ok/10 px-3.5 py-2.5 text-xs text-ef-ok">
              <Check size={15} className="mt-0.5 shrink-0" />
              <div className="flex-1 font-mono text-[11px] leading-relaxed">
                {successMsg}
              </div>
            </div>
          )}

          {/* TAB 01 // ENKA UID (ZERO LOGIN) */}
          {activeTab === 'enka' && (
            <div className="space-y-3.5">
              <SectionHeader
                index="01"
                title="ENKA.NETWORK SHOWCASE TELEMETRY"
                subtitle="PUBLIC UID · ZERO CREDENTIALS"
              />

              <form
                onSubmit={handleFetchEnka}
                className="space-y-3 border border-ef-border bg-ef-well p-3.5"
              >
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <label
                      htmlFor="ef-enka-uid"
                      className="mb-1 block font-mono text-[10px] uppercase tracking-[0.12em] text-ef-muted"
                    >
                      ENDFIELD PLAYER UID
                    </label>
                    <input
                      id="ef-enka-uid"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="e.g. 6645092085"
                      value={uidInput}
                      onChange={(e) =>
                        setUidInput(e.target.value.replace(/[^\d]/g, '').slice(0, 15))
                      }
                      className="w-full border border-ef-border-hi bg-ef-void px-3 py-2 font-mono text-sm tracking-[0.08em] text-ef-ink placeholder:text-ef-dim focus:border-ef-yellow focus:outline-none"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={loadingAction === 'enka' || uidInput.trim().length < 6}
                      className={`ef-chamfer-sm inline-flex h-[38px] w-full items-center justify-center gap-2 px-5 font-display text-xs font-bold uppercase tracking-[0.12em] transition sm:w-auto ${
                        loadingAction === 'enka'
                          ? 'ef-scanline border border-ef-yellow bg-ef-yellow/20 text-ef-yellow'
                          : 'bg-ef-yellow text-ef-void hover:bg-ef-yellow-hot disabled:cursor-not-allowed disabled:bg-ef-border disabled:text-ef-dim'
                      }`}
                    >
                      {loadingAction === 'enka' ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>QUERYING ENKA...</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw size={14} />
                          <span>FETCH SHOWCASE</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {renderMergeToggle()}
              </form>

              <div className="grid gap-2.5 border border-ef-border bg-ef-void/60 p-3.5 text-xs text-ef-muted sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ef-cyan">
                    DEEP SHOWCASE EXTRACTION (4 SLOTS)
                  </div>
                  <p className="leading-relaxed text-[11px]">
                    Enka reads the <strong className="text-ef-ink">4 operators</strong> on
                    your in-game Business Card with exact{' '}
                    <strong className="text-ef-ink">Skill Ranks (1–12)</strong>, slotted{' '}
                    <strong className="text-ef-ink">Weapon Essences</strong>, and per-stat{' '}
                    <strong className="text-ef-ink">T4 Gear Artifice (0–3)</strong>.
                  </p>
                </div>
                <div className="space-y-1 border-t border-ef-border pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ef-yellow">
                    ROTATE &amp; MERGE WORKFLOW
                  </div>
                  <p className="leading-relaxed text-[11px]">
                    Keep <strong className="text-ef-yellow">MERGE</strong> selected, swap
                    4 new operators onto your Business Card in-game, wait ~60s for cache
                    refresh, and click <strong className="text-ef-ink">FETCH SHOWCASE</strong>{' '}
                    again to accumulate your entire roster!
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 02 // SKPORT FULL BOX */}
          {activeTab === 'skport' && (
            <div className="space-y-3.5">
              <SectionHeader
                index="02"
                title="SKPORT ACCOUNT MANIFEST"
                right={
                  <span className="inline-flex items-center gap-1 border border-ef-ok/40 bg-ef-ok/10 px-2 py-0.5 font-mono text-[9px] font-semibold tracking-[0.08em] text-ef-ok">
                    <ShieldCheck size={11} />
                    STATELESS · NEVER STORED OR LOGGED · OPEN SOURCE
                  </span>
                }
              />

              {/* Step 1 Card */}
              <div className="space-y-2.5 border border-ef-border bg-ef-well p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="bg-ef-cyan/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ef-cyan">
                      STEP 01
                    </span>
                    <span className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-ef-ink">
                      COPY SKPORT ACCOUNT TOKEN JSON
                    </span>
                  </div>
                  <a
                    href={SKPORT_HOME_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-ef-muted underline decoration-ef-border-hi underline-offset-2 hover:text-ef-cyan"
                  >
                    <span>Open skport.com login</span>
                    <ExternalLink size={10} />
                  </a>
                </div>

                <p className="text-[11px] leading-relaxed text-ef-muted">
                  Sign in at <strong className="text-ef-ink">skport.com</strong> first in
                  your browser, then click the button below and copy the entire{' '}
                  <code className="border border-ef-border bg-ef-void px-1 py-0.5 text-[10px] text-ef-yellow">
                    {`{"code":0,"data":{"content":"..."}}`}
                  </code>{' '}
                  JSON from that page.
                </p>

                <a
                  href={SKPORT_TOKEN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ef-chamfer-sm inline-flex items-center gap-2 border border-ef-cyan/50 bg-ef-cyan/10 px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ef-cyan transition hover:border-ef-cyan hover:bg-ef-cyan/20"
                >
                  <span>OPEN SKPORT ACCOUNT_TOKEN ENDPOINT</span>
                  <ExternalLink size={13} />
                </a>
              </div>

              {/* Step 2 Card */}
              <form
                onSubmit={handleSyncSkport}
                className="space-y-3 border border-ef-border bg-ef-well p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="bg-ef-yellow/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ef-yellow">
                      STEP 02
                    </span>
                    <label
                      htmlFor="ef-skport-token"
                      className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-ef-ink"
                    >
                      PASTE JSON &amp; SYNC ALL OPERATORS
                    </label>
                  </div>
                  <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ef-ok">
                    SCRUBBED FROM MEMORY AFTER EXCHANGE
                  </span>
                </div>

                <textarea
                  id="ef-skport-token"
                  rows={3}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder='Paste {"code":0,"data":{"content":"..."}} or raw token string here...'
                  value={skportInput}
                  onChange={(e) => setSkportInput(e.target.value)}
                  className="w-full resize-none border border-ef-border-hi bg-ef-void p-2.5 font-mono text-xs text-ef-ink placeholder:text-ef-dim focus:border-ef-yellow focus:outline-none"
                />

                {renderMergeToggle()}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex items-center gap-1.5 font-mono text-[10px] text-ef-ok sm:hidden">
                    <ShieldCheck size={12} />
                    <span>STATELESS · NEVER STORED OR LOGGED</span>
                  </div>
                  <button
                    type="submit"
                    disabled={loadingAction === 'skport' || !skportInput.trim()}
                    className={`ef-chamfer-sm ml-auto inline-flex h-[38px] items-center justify-center gap-2 px-5 font-display text-xs font-bold uppercase tracking-[0.12em] transition ${
                      loadingAction === 'skport'
                        ? 'ef-scanline border border-ef-yellow bg-ef-yellow/20 text-ef-yellow'
                        : 'bg-ef-yellow text-ef-void hover:bg-ef-yellow-hot disabled:cursor-not-allowed disabled:bg-ef-border disabled:text-ef-dim'
                    }`}
                  >
                    {loadingAction === 'skport' ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>EXCHANGING &amp; SYNCING...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw size={14} />
                        <span>SYNC ALL OPERATORS</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Offline Local CLI Fallback */}
              <div className="flex flex-wrap items-center justify-between gap-2 border border-ef-border bg-ef-void/60 px-3.5 py-2.5 text-[11px] text-ef-muted">
                <div className="flex items-center gap-2">
                  <Terminal size={14} className="shrink-0 text-ef-muted" />
                  <span>
                    Prefer 100% local offline export? Run{' '}
                    <code className="border border-ef-border bg-ef-panel px-1.5 py-0.5 font-mono text-[10px] text-ef-ink">
                      {CLI_CMD}
                    </code>{' '}
                    to write a token-free <code className="text-ef-cyan">skport-manifest.json</code>, then upload in Tab 03.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCli}
                  className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-panel px-2 py-1 font-mono text-[10px] uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  {copiedCli ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedCli ? 'COPIED' : 'COPY CMD'}</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 03 // PHONE SYNC & FILE */}
          {activeTab === 'transfer' && (
            <div className="space-y-4">
              <SectionHeader
                index="03"
                title="PC <-> PHONE RELAY & MANIFEST FILE"
                subtitle="15-MIN EPHEMERAL CODE OR DIRECT JSON"
              />

              <div className="grid gap-3.5 sm:grid-cols-2">
                {/* Send: Generate 15-min Code */}
                <div className="flex flex-col justify-between space-y-3 border border-ef-border bg-ef-well p-3.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ef-yellow">
                      <Smartphone size={13} />
                      <span>SEND TO PHONE / TABLET</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-ef-muted">
                      Packs your current roster, synced operator investments, and
                      Benchmark squad into an encrypted-in-transit 6-character relay
                      code that auto-expires in <strong className="text-ef-ink">15 minutes</strong>.
                    </p>
                  </div>

                  {generatedCode ? (
                    <div className="space-y-2 border border-ef-yellow/50 bg-ef-void p-3">
                      <div className="flex items-center justify-between font-mono text-[10px] text-ef-muted">
                        <span>ACTIVE RELAY CODE</span>
                        <span className="text-ef-yellow">
                          TTL {formatCountdown(expiresRemainingSec)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-2xl font-bold tracking-[0.18em] text-ef-yellow">
                          {generatedCode}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyTransferCode}
                          className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow bg-ef-yellow/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
                        >
                          {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedCode ? 'COPIED' : 'COPY'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={loadingAction === 'create_code'}
                      onClick={handleGenerateTransferCode}
                      className="ef-chamfer-sm inline-flex h-[38px] w-full items-center justify-center gap-2 bg-ef-yellow px-4 font-display text-xs font-bold uppercase tracking-[0.12em] text-ef-void transition hover:bg-ef-yellow-hot disabled:cursor-not-allowed disabled:bg-ef-border disabled:text-ef-dim"
                    >
                      {loadingAction === 'create_code' ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>GENERATING...</span>
                        </>
                      ) : (
                        <>
                          <Smartphone size={14} />
                          <span>GENERATE 15-MIN CODE</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Receive: Redeem 6-char Code */}
                <form
                  onSubmit={handleRedeemTransferCode}
                  className="flex flex-col justify-between space-y-3 border border-ef-border bg-ef-well p-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ef-cyan">
                      <Download size={13} />
                      <span>ENTER CODE TO IMPORT</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-ef-muted">
                      On your phone or second browser, type the 6-character code shown on
                      your PC to pull your full manifest immediately.
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="K7P-492"
                      value={redeemInput}
                      onChange={(e) =>
                        setRedeemInput(formatTransferCodeInput(e.target.value))
                      }
                      className="w-full flex-1 border border-ef-border-hi bg-ef-void px-3 py-2 text-center font-mono text-base font-bold uppercase tracking-[0.18em] text-ef-ink placeholder:text-ef-dim focus:border-ef-cyan focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={
                        loadingAction === 'redeem_code' ||
                        redeemInput.replace(/[^A-Z0-9]/gi, '').length !== 6
                      }
                      className="ef-chamfer-sm inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 border border-ef-cyan bg-ef-cyan/15 px-4 font-display text-xs font-bold uppercase tracking-[0.1em] text-ef-cyan transition hover:bg-ef-cyan hover:text-ef-void disabled:cursor-not-allowed disabled:border-ef-border disabled:bg-ef-border disabled:text-ef-dim"
                    >
                      {loadingAction === 'redeem_code' ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <span>IMPORT</span>
                      )}
                    </button>
                  </div>
                </form>
              </div>

              {/* Direct JSON Upload & Backup */}
              <div className="flex flex-col justify-between gap-3 border border-ef-border bg-ef-well p-3.5 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ef-ink">
                    <FileJson size={13} className="text-ef-yellow" />
                    <span>LOCAL MANIFEST JSON IMPORT / BACKUP</span>
                  </div>
                  <p className="text-[11px] text-ef-muted">
                    Supports{' '}
                    <code className="text-ef-cyan">skport-manifest.json</code>,{' '}
                    <code className="text-ef-cyan">endfield-manifest-backup.json</code>,
                    or saved Enka/SKPORT JSON responses.
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/10 px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
                  >
                    <Upload size={13} />
                    <span>UPLOAD JSON</span>
                  </button>

                  {(getTransferPayload || lastSyncProfile) && (
                    <button
                      type="button"
                      onClick={handleExportBackupJson}
                      className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-border-hi bg-ef-panel px-3 py-2 font-mono text-[11px] uppercase tracking-[0.08em] text-ef-muted transition hover:border-ef-ink hover:text-ef-ink"
                    >
                      <Download size={13} />
                      <span>EXPORT JSON</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SYNC PREVIEW PANEL */}
          {previewProfile && (
            <div className="ef-frame space-y-3.5 border border-ef-yellow/55 bg-ef-void/95 p-4 shadow-[0_0_24px_rgba(255,230,0,0.08)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="bg-ef-yellow px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-ef-void">
                      {previewProfile.source === 'enka'
                        ? 'ENKA SHOWCASE VERIFIED'
                        : 'SKPORT FULL BOX VERIFIED'}
                    </span>
                    <span className="font-display text-base font-bold tracking-[0.06em] text-ef-ink">
                      {previewProfile.playerName}
                    </span>
                    {previewProfile.uid && (
                      <span className="font-mono text-[11px] text-ef-muted">
                        UID {previewProfile.uid}
                      </span>
                    )}
                    {previewProfile.region && (
                      <span className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.5 font-mono text-[10px] text-ef-cyan">
                        {previewProfile.region}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ef-muted">
                    {previewProfile.authorityLevel !== undefined && (
                      <span>
                        AUTH LV{' '}
                        <strong className="text-ef-ink">
                          {previewProfile.authorityLevel}
                        </strong>
                      </span>
                    )}
                    {previewProfile.worldLevel !== undefined && (
                      <span>
                        WORLD LV{' '}
                        <strong className="text-ef-ink">
                          {previewProfile.worldLevel}
                        </strong>
                      </span>
                    )}
                    <span>
                      OPERATORS{' '}
                      <strong className="text-ef-yellow">
                        {previewProfile.ownedOperators.length}
                      </strong>
                      {previewProfile.reportedOperatorCount
                        ? ` / ${previewProfile.reportedOperatorCount} TOTAL`
                        : ''}
                    </span>
                    <span>
                      EQUIPPED WPNS{' '}
                      <strong className="text-ef-cyan">
                        {previewProfile.ownedWeapons.length}
                      </strong>
                    </span>
                    {previewProfile.stamina && (
                      <span>
                        SANITY{' '}
                        <strong className="text-ef-ok">
                          {previewProfile.stamina.current}/{previewProfile.stamina.max}
                        </strong>
                      </span>
                    )}
                    {Object.keys(previewProfile.weaponCopies).length > 0 && (
                      <span className="text-rar-6">
                        MULTI-6★ COPIES DETECTED
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewProfile(null)}
                  className="font-mono text-[10px] uppercase text-ef-dim hover:text-ef-muted"
                >
                  DISMISS
                </button>
              </div>

              {/* Operator Face Strips */}
              <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {previewOperators.map((op) => {
                  const inv = previewProfile.operatorInvestments[op.id];
                  const pot = previewProfile.operatorPotentials[op.id] ?? 0;
                  const wpn = inv?.equippedWeaponId
                    ? WEAPONS_BY_ID.get(inv.equippedWeaponId)
                    : undefined;
                  const wPot =
                    inv?.equippedWeaponRefine ??
                    (wpn ? previewProfile.weaponPotentials[wpn.id] : undefined) ??
                    0;
                  const avgArt = computeAvgArtifice(inv);
                  const gearCount = countEquippedT4Pieces(inv);
                  const isShowcasePilot =
                    previewProfile.suggestedBaseline?.controlledId === op.id;
                  const isShowcaseMember =
                    isShowcasePilot ||
                    Boolean(
                      previewProfile.suggestedBaseline?.teammateIds.includes(op.id)
                    );

                  return (
                    <div
                      key={op.id}
                      className={`flex items-center gap-2.5 border p-2 ${
                        isShowcasePilot
                          ? 'border-ef-yellow/60 bg-ef-elevated'
                          : isShowcaseMember
                            ? 'border-ef-border-hi bg-ef-panel'
                            : 'border-ef-border bg-ef-panel/75'
                      }`}
                    >
                      <OperatorPlate
                        operator={op}
                        size="sm"
                        isPilot={isShowcasePilot}
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`truncate font-display text-xs font-bold ${
                              RARITY_COLORS[op.rarity] ?? 'text-ef-ink'
                            }`}
                          >
                            {op.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                            {inv && (
                              <span className="text-ef-ink">LV{inv.level}</span>
                            )}
                            <span
                              className={`px-1 py-0.2 font-bold ${
                                pot >= 5
                                  ? 'bg-rar-6/20 text-rar-6'
                                  : pot > 0
                                    ? 'bg-ef-yellow/20 text-ef-yellow'
                                    : 'bg-ef-void text-ef-muted'
                              }`}
                            >
                              P{pot}
                            </span>
                          </div>
                        </div>

                        {inv && (
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.04em] text-ef-muted">
                            <span>
                              SK {inv.skillLevels.basic}/{inv.skillLevels.battle}/
                              {inv.skillLevels.combo}/{inv.skillLevels.ultimate}
                            </span>
                            {avgArt !== null ? (
                              <span
                                className={`border px-1 ${
                                  avgArt >= 3
                                    ? 'border-ef-ok/40 bg-ef-ok/10 text-ef-ok'
                                    : avgArt > 0
                                      ? 'border-ef-cyan/40 bg-ef-cyan/10 text-ef-cyan'
                                      : 'border-ef-border text-ef-dim'
                                }`}
                              >
                                ART {avgArt}/3
                              </span>
                            ) : (
                              gearCount > 0 && (
                                <span className="border border-ef-border px-1 text-ef-muted">
                                  {gearCount}/4 T4
                                </span>
                              )
                            )}
                            {inv.essenceRanks && (
                              <span className="inline-flex items-center gap-0.5 border border-ef-yellow/35 bg-ef-yellow/10 px-1 text-ef-yellow">
                                <EssenceIcon size={11} />
                                {inv.essenceRanks.join('·')}
                              </span>
                            )}
                          </div>
                        )}

                        {wpn && (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <WeaponIcon weapon={wpn} size="xs" />
                            <span className="truncate font-mono text-[10px] text-ef-ink/90">
                              {wpn.name}
                            </span>
                            <span className="shrink-0 font-mono text-[9px] text-ef-muted">
                              {inv?.equippedWeaponLevel
                                ? `LV${inv.equippedWeaponLevel} · `
                                : ''}
                              R{wPot}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Action Buttons */}
              <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => handleApplyPreview(true)}
                  className="ef-chamfer-sm flex flex-col items-center justify-center bg-ef-yellow px-4 py-2.5 text-ef-void transition hover:bg-ef-yellow-hot"
                >
                  <span className="font-display text-xs font-bold uppercase tracking-[0.12em]">
                    {previewProfile.suggestedBaseline
                      ? 'APPLY TO ROSTER & BENCHMARK'
                      : 'APPLY TO ROSTER'}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.06em] text-ef-void/80">
                    {previewProfile.suggestedBaseline
                      ? `${mergeMode.toUpperCase()} ROSTER & STATS · SET BENCHMARK TO 4 SHOWCASE OPS`
                      : `${mergeMode.toUpperCase()} OWNED ROSTER, LEVELS, SKILLS & GEAR`}
                  </span>
                </button>

                {previewProfile.suggestedBaseline && (
                  <button
                    type="button"
                    onClick={() => handleApplyPreview(false)}
                    className="ef-chamfer-sm flex flex-col items-center justify-center border border-ef-border-hi bg-ef-panel px-4 py-2.5 text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
                  >
                    <span className="font-display text-xs font-bold uppercase tracking-[0.12em]">
                      APPLY TO ROSTER ONLY
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.06em] text-ef-muted">
                      {mergeMode.toUpperCase()} ROSTER &amp; STATS · KEEP CURRENT BENCHMARK
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
