import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Power,
  Radio,
  RefreshCw,
  Shield,
  Terminal,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CopilotActionLogEntry,
  CopilotConnectionStatus,
  CopilotPermissionMode,
} from '../../copilot/copilotTypes';
import { getFionaIconUrl } from '../assets';
import { isSfxEnabled, setSfxEnabled, subscribeSfxEnabled } from '../sfx/endfieldSfx';

export interface CopilotPopoverProps {
  status: CopilotConnectionStatus;
  pairToken: string | null;
  clientName: string | null;
  error: string | null;
  permissionMode: CopilotPermissionMode;
  actionLog: CopilotActionLogEntry[];
  canUndo: boolean;
  onStart: () => void;
  onStop: () => void;
  onRotateToken: () => void;
  onChangePermission: (mode: CopilotPermissionMode) => void;
  onUndo: (undoId?: string) => void;
  onTestFionaToast?: () => void;
}

type CopyFeedbackKey = 'prompt' | 'token' | 'mcp' | null;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy execCommand copy
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function maskPairToken(token: string): string {
  if (token.length <= 14) return token;
  const prefix = token.startsWith('ef_pair_') ? token.slice(0, 12) : token.slice(0, 8);
  const suffix = token.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

function formatActionTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatToolLabel(tool: CopilotActionLogEntry['tool']): string {
  return tool.replace(/_/g, ' ').toUpperCase();
}

export function CopilotPopover({
  status,
  pairToken,
  clientName,
  error,
  permissionMode,
  actionLog,
  canUndo,
  onStart,
  onStop,
  onRotateToken,
  onChangePermission,
  onUndo,
  onTestFionaToast,
}: CopilotPopoverProps) {
  const [open, setOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [tokenRevealed, setTokenRevealed] = useState(false);
  const [mcpDrawerOpen, setMcpDrawerOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<CopyFeedbackKey>(null);
  const [sfxOn, setSfxOn] = useState<boolean>(() => isSfxEnabled());

  useEffect(() => subscribeSfxEnabled(setSfxOn), []);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const fionaUrl = getFionaIconUrl();

  const mcpEndpointUrl = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/mcp`;
    }
    return 'https://endmin.dev/mcp';
  }, []);

  const mcpConfigJson = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            'endfield-planner': {
              url: mcpEndpointUrl,
            },
          },
        },
        null,
        2
      ),
    [mcpEndpointUrl]
  );

  const recentActions = useMemo(() => {
    if (!actionLog || actionLog.length === 0) return [];
    return [...actionLog]
      .sort((a, b) => {
        const ta = Date.parse(a.timestamp);
        const tb = Date.parse(b.timestamp);
        if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
        return tb - ta;
      })
      .slice(0, 5);
  }, [actionLog]);

  // Close popover on Escape or outside click
  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Clean up copy feedback timer on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Re-mask token whenever a fresh token is minted
  useEffect(() => {
    setTokenRevealed(false);
  }, [pairToken]);

  const handleCopy = async (key: Exclude<CopyFeedbackKey, null>, value: string) => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
      copyTimerRef.current = null;
    }, 1800);
  };

  const pairingPrompt = pairToken
    ? `Connect to my live Endfield Protocol Terminal using pair_session with token: ${pairToken}`
    : '';

  // Header status badge pill metadata
  const statusPill = (() => {
    switch (status) {
      case 'paired':
        return {
          label: 'PAIRED',
          classes: 'border-ef-ok/50 bg-ef-ok/15 text-ef-ok',
          dot: 'bg-ef-ok',
        };
      case 'waiting':
        return {
          label: 'PAIRING',
          classes: 'border-ef-yellow/50 bg-ef-yellow/15 text-ef-yellow',
          dot: 'ef-pulse-beacon bg-ef-yellow',
        };
      case 'connecting':
        return {
          label: 'LINKING',
          classes: 'border-ef-cyan/50 bg-ef-cyan/15 text-ef-cyan',
          dot: 'ef-pulse-beacon bg-ef-cyan',
        };
      case 'error':
        return {
          label: 'ERROR',
          classes: 'border-ef-danger/50 bg-ef-danger/15 text-ef-danger',
          dot: 'bg-ef-danger',
        };
      default:
        return {
          label: 'OFFLINE',
          classes: 'border-ef-border-hi bg-ef-well text-ef-muted',
          dot: 'bg-ef-dim',
        };
    }
  })();

  const triggerClasses = (() => {
    switch (status) {
      case 'paired':
        return 'border-ef-ok/60 bg-ef-ok/12 text-ef-ok hover:border-ef-ok hover:bg-ef-ok/20';
      case 'waiting':
        return 'border-ef-yellow/70 bg-ef-yellow/12 text-ef-yellow hover:bg-ef-yellow/20';
      case 'connecting':
        return 'border-ef-cyan/60 bg-ef-cyan/12 text-ef-cyan hover:bg-ef-cyan/20';
      case 'error':
        return 'border-ef-danger/60 bg-ef-danger/12 text-ef-danger hover:bg-ef-danger/20';
      default:
        return 'border-ef-border-hi bg-ef-panel text-ef-muted hover:border-ef-cyan/60 hover:text-ef-ink';
    }
  })();

  const isSessionActive = status === 'waiting' || status === 'paired';

  return (
    <div ref={containerRef} className="relative">
      {/* HEADER TRIGGER BUTTON */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Fiona Live AI Co-Pilot Control Hub"
        className={`ef-chamfer-sm inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition ${triggerClasses}`}
      >
        {status === 'paired' ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ef-ok shadow-[0_0_6px_rgba(44,229,155,0.85)]" />
            {fionaUrl && !imgFailed ? (
              <img
                src={fionaUrl}
                alt=""
                onError={() => setImgFailed(true)}
                className="h-[18px] w-[18px] shrink-0 rounded-xs border border-ef-cyan/40 bg-ef-void object-cover object-top"
              />
            ) : (
              <Radio className="h-3 w-3 shrink-0 text-ef-cyan" />
            )}
            <span className="max-w-[96px] truncate">
              AI · {clientName || 'LIVE'}
            </span>
          </>
        ) : status === 'waiting' ? (
          <>
            <span className="ef-pulse-beacon h-2 w-2 shrink-0 bg-ef-yellow" />
            <span>PAIRING...</span>
          </>
        ) : status === 'connecting' ? (
          <>
            <span className="ef-pulse-beacon h-2 w-2 shrink-0 bg-ef-cyan" />
            <span>LINKING...</span>
          </>
        ) : status === 'error' ? (
          <>
            <Radio className="h-3 w-3 shrink-0" />
            <span>AI · ERR</span>
          </>
        ) : (
          <>
            <Radio className="h-3 w-3 shrink-0 text-ef-cyan" />
            <span>AI CO-PILOT</span>
          </>
        )}
      </button>

      {/* ANCHORED ENDFIELD PROTOCOL TERMINAL POPOVER */}
      {open && (
        <div
          role="dialog"
          aria-label="Fiona Live AI Co-Pilot Control Hub"
          className="ef-frame fixed inset-x-3 top-[64px] z-50 w-auto border border-ef-border-hi bg-[#101216]/98 shadow-[0_24px_64px_rgba(0,0,0,0.88)] backdrop-blur-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] sm:max-w-[calc(100vw-24px)]"
        >
          {/* Top 2px Tactical Accent Line */}
          <div className="flex h-[2px] w-full">
            <div className="w-12 bg-ef-yellow" />
            <div className="w-10 bg-ef-cyan/70" />
            <div className="flex-1 bg-ef-border" />
          </div>

          {/* POPOVER HEADER */}
          <div className="flex items-center justify-between gap-2.5 border-b border-ef-border bg-ef-panel/90 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="relative h-9 w-9 shrink-0 overflow-hidden border border-ef-cyan/40 bg-ef-void">
                {fionaUrl && !imgFailed ? (
                  <img
                    src={fionaUrl}
                    alt="Fiona"
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-ef-cyan">
                    <Radio className="h-4 w-4" />
                  </div>
                )}
                <span
                  className={`absolute bottom-0.5 right-0.5 h-2 w-2 border border-ef-void ${statusPill.dot}`}
                />
              </div>
              <div className="min-w-0">
                <div className="truncate font-display text-xs font-bold uppercase tracking-[0.12em] text-ef-ink">
                  FIONA <span className="text-ef-cyan">//</span> LIVE AI CO-PILOT
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 border px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wider ${statusPill.classes}`}
                  >
                    <span className={`h-1.5 w-1.5 ${statusPill.dot}`} />
                    {statusPill.label}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-wider text-ef-dim">
                    LOCAL-FIRST MCP
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close AI Co-Pilot panel"
              className="flex h-6 w-6 shrink-0 items-center justify-center border border-ef-border bg-ef-well text-ef-muted transition hover:border-ef-border-hi hover:text-ef-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* POPOVER BODY */}
          <div className="max-h-[min(76vh,540px)] space-y-3 overflow-y-auto p-3">
            {/* ERROR / EXPIRED NOTICE BANNER */}
            {error && (
              <div
                className={`border px-2.5 py-2 font-mono text-[10.5px] leading-snug ${
                  status === 'error'
                    ? 'border-ef-danger/50 bg-ef-danger/10 text-ef-danger'
                    : 'border-ef-yellow/40 bg-ef-yellow/8 text-ef-yellow'
                }`}
              >
                <div className="font-bold uppercase tracking-wider">
                  {status === 'error' ? 'LINK ERROR' : 'SESSION EXPIRED'}
                </div>
                <div className="mt-0.5 text-ef-ink/90">{error}</div>
              </div>
            )}

            {/* STATE 1: OFFLINE / ERROR */}
            {(status === 'offline' || status === 'error') && (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-ef-muted">
                  Pair Antigravity, Claude, or ChatGPT to this tab. Your browser runs all
                  calculations locally — zero data stored in Cloudflare.
                </p>

                <button
                  type="button"
                  onClick={onStart}
                  className="ef-chamfer-sm flex w-full items-center justify-center gap-2 bg-ef-yellow px-3 py-2.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ef-void transition hover:bg-ef-yellow-hot"
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span>
                    {status === 'error'
                      ? 'RETRY LIVE AI CO-PILOT'
                      : 'ENABLE LIVE AI CO-PILOT'}
                  </span>
                </button>
              </div>
            )}

            {/* STATE 2: CONNECTING */}
            {status === 'connecting' && (
              <div className="space-y-2.5">
                <div className="ef-scanline border border-ef-cyan/40 bg-ef-cyan/10 px-3 py-2.5 font-mono text-[11px] text-ef-cyan">
                  <div className="flex items-center gap-2 font-bold uppercase tracking-wider">
                    <span className="ef-pulse-beacon h-2 w-2 bg-ef-cyan" />
                    ESTABLISHING RELAY CHANNEL...
                  </div>
                  <div className="mt-1 text-[10px] text-ef-muted">
                    Minting ephemeral 128-bit single-client pairing token.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onStop}
                  className="w-full border border-ef-border-hi bg-ef-panel py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-muted transition hover:border-ef-danger/60 hover:text-ef-danger"
                >
                  CANCEL
                </button>
              </div>
            )}

            {/* STATE 3: WAITING OR PAIRED */}
            {isSessionActive && (
              <>
                {/* SESSION STATUS BAR */}
                <div
                  className={`border px-2.5 py-2 ${
                    status === 'paired'
                      ? 'border-ef-ok/40 bg-ef-ok/8'
                      : 'border-ef-yellow/40 bg-ef-yellow/8'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 ${
                          status === 'paired'
                            ? 'rounded-full bg-ef-ok shadow-[0_0_6px_rgba(44,229,155,0.8)]'
                            : 'ef-pulse-beacon bg-ef-yellow'
                        }`}
                      />
                      <span
                        className={`truncate font-mono text-[10.5px] font-bold uppercase tracking-wider ${
                          status === 'paired' ? 'text-ef-ok' : 'text-ef-yellow'
                        }`}
                      >
                        {status === 'paired'
                          ? `LOCKED TO: ${clientName || 'AI AGENT'}`
                          : 'WAITING FOR AI AGENT'}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-ef-muted">
                    <Lock className="h-2.5 w-2.5 shrink-0 text-ef-cyan" />
                    <span>SINGLE-CLIENT LOCKED · 128-BIT</span>
                  </div>
                </div>

                {/* ONE-TIME PAIRING TOKEN BOX (when waiting with unburned pairToken) */}
                {status === 'waiting' && pairToken && (
                  <div className="space-y-2 border border-ef-border-hi bg-ef-well p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-muted">
                        ONE-TIME PAIRING TOKEN
                      </span>
                      <button
                        type="button"
                        onClick={() => setTokenRevealed((v) => !v)}
                        className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase text-ef-cyan hover:text-ef-ink"
                      >
                        {tokenRevealed ? (
                          <>
                            <EyeOff className="h-3 w-3" />
                            <span>HIDE</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" />
                            <span>REVEAL</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="select-all break-all border border-ef-border bg-ef-void px-2.5 py-1.5 font-mono text-[11px] text-ef-ink">
                      {tokenRevealed ? pairToken : maskPairToken(pairToken)}
                    </div>

                    {/* 2 One-Click Copy Buttons */}
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_auto]">
                      <button
                        type="button"
                        onClick={() => void handleCopy('prompt', pairingPrompt)}
                        className="ef-chamfer-sm inline-flex items-center justify-center gap-1.5 bg-ef-yellow px-2.5 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-void transition hover:bg-ef-yellow-hot"
                      >
                        {copiedKey === 'prompt' ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>PROMPT COPIED</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>COPY PAIRING PROMPT</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopy('token', pairToken)}
                        className="ef-chamfer-sm inline-flex items-center justify-center gap-1.5 border border-ef-border-hi bg-ef-panel px-2.5 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink transition hover:border-ef-cyan hover:text-ef-cyan"
                      >
                        {copiedKey === 'token' ? (
                          <>
                            <Check className="h-3 w-3 text-ef-ok" />
                            <span className="text-ef-ok">COPIED</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>COPY TOKEN</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Collapsible MCP SERVER CONFIG (ONE-TIME SETUP) Drawer */}
                    <div className="border-t border-ef-border pt-2">
                      <button
                        type="button"
                        onClick={() => setMcpDrawerOpen((v) => !v)}
                        className="flex w-full items-center justify-between gap-2 text-left font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-muted transition hover:text-ef-ink"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Terminal className="h-3 w-3 text-ef-cyan" />
                          <span>MCP SERVER CONFIG (ONE-TIME SETUP)</span>
                        </span>
                        {mcpDrawerOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                        )}
                      </button>

                      {mcpDrawerOpen && (
                        <div className="mt-2 space-y-2">
                          <div className="border border-ef-border bg-ef-void px-2 py-1.5 font-mono text-[10px] text-ef-cyan">
                            <div className="text-[9px] uppercase text-ef-dim">
                              REMOTE MCP ENDPOINT
                            </div>
                            <div className="mt-0.5 break-all select-all">
                              {mcpEndpointUrl}
                            </div>
                          </div>

                          <pre className="overflow-x-auto border border-ef-border bg-ef-void p-2 font-mono text-[10px] leading-relaxed text-ef-ink/90">
                            {mcpConfigJson}
                          </pre>

                          <button
                            type="button"
                            onClick={() => void handleCopy('mcp', mcpConfigJson)}
                            className="ef-chamfer-sm flex w-full items-center justify-center gap-1.5 border border-ef-cyan/50 bg-ef-cyan/10 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan transition hover:bg-ef-cyan hover:text-ef-void"
                          >
                            {copiedKey === 'mcp' ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>MCP CONFIG JSON COPIED</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>COPY MCP CONFIG JSON</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* PERMISSION MODE SEGMENTED CONTROL */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-muted">
                      <Shield className="h-3 w-3 text-ef-yellow" />
                      <span>AGENT PERMISSION</span>
                    </span>
                    <span className="font-mono text-[9px] uppercase text-ef-dim">
                      {permissionMode === 'view_edit'
                        ? 'WRITES SNAPSHOTTED'
                        : 'WRITES BLOCKED'}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="AI Co-Pilot permission mode"
                    className="grid grid-cols-2 border border-ef-border bg-ef-well p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => onChangePermission('view_edit')}
                      className={`px-2 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition ${
                        permissionMode === 'view_edit'
                          ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      VIEW + EDIT (AUTO-UNDO)
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangePermission('read_only')}
                      className={`px-2 py-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition ${
                        permissionMode === 'read_only'
                          ? 'ef-chamfer-sm bg-ef-cyan text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      READ-ONLY
                    </button>
                  </div>
                </div>

                {/* SESSION CONTROLS: ROTATE TOKEN & DISCONNECT */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onRotateToken}
                    title="Revoke current agent and mint a fresh 128-bit pairing token"
                    className="ef-chamfer-sm inline-flex items-center justify-center gap-1.5 border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>ROTATE TOKEN</span>
                  </button>

                  <button
                    type="button"
                    onClick={onStop}
                    title="Disconnect agent and close relay session"
                    className="ef-chamfer-sm inline-flex items-center justify-center gap-1.5 border border-ef-danger/55 bg-ef-danger/12 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
                  >
                    <Power className="h-3 w-3" />
                    <span>DISCONNECT</span>
                  </button>
                </div>

                {/* RECENT AI ACTIONS FEED (LAST 5 ENTRIES) */}
                <div className="space-y-1.5 border-t border-ef-border pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-muted">
                      RECENT AI ACTIONS ({recentActions.length})
                    </span>
                    {canUndo && (
                      <button
                        type="button"
                        onClick={() => onUndo()}
                        className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-yellow hover:text-ef-yellow-hot"
                      >
                        <Undo2 className="h-3 w-3" />
                        <span>UNDO LAST</span>
                      </button>
                    )}
                  </div>

                  {recentActions.length === 0 ? (
                    <div className="border border-ef-border/70 bg-ef-well/70 px-2.5 py-2 font-mono text-[10px] text-ef-dim">
                      No agent commands logged in this session yet.
                    </div>
                  ) : (
                    <ul className="space-y-1.5">
                      {recentActions.map((entry) => {
                        const canRevertEntry = Boolean(entry.undoId && !entry.reverted);
                        return (
                          <li
                            key={entry.id}
                            className="border border-ef-border bg-ef-well px-2.5 py-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-ef-dim">
                                  <span className="tabular-nums">
                                    {formatActionTime(entry.timestamp)}
                                  </span>
                                  <span>·</span>
                                  <span className="truncate text-ef-cyan/85">
                                    {formatToolLabel(entry.tool)}
                                  </span>
                                </div>
                                <p
                                  className={`mt-0.5 text-[11.5px] leading-snug ${
                                    entry.reverted
                                      ? 'text-ef-dim line-through'
                                      : 'text-ef-ink'
                                  }`}
                                >
                                  {entry.summary}
                                </p>
                              </div>

                              {canRevertEntry && entry.undoId ? (
                                <button
                                  type="button"
                                  onClick={() => onUndo(entry.undoId)}
                                  className="ef-chamfer-sm shrink-0 bg-ef-yellow/90 px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-void transition hover:bg-ef-yellow-hot"
                                >
                                  UNDO
                                </button>
                              ) : entry.reverted ? (
                                <span className="shrink-0 border border-ef-border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-ef-dim">
                                  REVERTED
                                </span>
                              ) : null}
                            </div>

                            {entry.diffs && entry.diffs.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {entry.diffs.slice(0, 3).map((d, idx) => (
                                  <span
                                    key={`${d.label}-${idx}`}
                                    className="border border-white/10 bg-white/[0.04] px-1 py-px font-mono text-[9px] text-ef-muted"
                                  >
                                    {d.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            )}

            {/* AUDIO SFX TOGGLE & FIONA HUD PREVIEW FOOTER */}
            <div className="flex items-center justify-between gap-2 border-t border-ef-border/70 pt-2">
              <button
                type="button"
                onClick={() => setSfxEnabled(!sfxOn)}
                title="Toggle optional Web Audio hardware micro-SFX (muted by default)"
                className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition ${
                  sfxOn
                    ? 'border-ef-yellow/60 bg-ef-yellow/12 text-ef-yellow'
                    : 'border-ef-border bg-ef-well text-ef-dim hover:text-ef-ink'
                }`}
              >
                {sfxOn ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                <span>SFX: {sfxOn ? 'ON' : 'OFF'}</span>
              </button>

              {onTestFionaToast && (
                <button
                  type="button"
                  onClick={onTestFionaToast}
                  className="font-mono text-[9.5px] uppercase tracking-wider text-ef-dim transition hover:text-ef-yellow"
                >
                  TEST FIONA COMMS HUD →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
