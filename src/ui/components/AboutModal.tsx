import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Info,
  Lock,
  Radio,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import { GAME_DATA } from '../../engine/optimizer';
import { EndfieldLogoMark } from '../icons/EndfieldIcons';

export type AboutModalTab = 'overview' | 'privacy' | 'mcp' | 'credits';

export interface AboutModalProps {
  open: boolean;
  initialTab?: AboutModalTab;
  onClose: () => void;
  onOpenCopilot?: () => void;
}

const MCP_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      'endmin-dev': {
        url: 'https://endmin.dev/mcp',
      },
    },
  },
  null,
  2
);

export function AboutModal({
  open,
  initialTab = 'overview',
  onClose,
}: AboutModalProps) {
  const [tab, setTab] = useState<AboutModalTab>(initialTab);
  const [copiedMcp, setCopiedMcp] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SNIPPET);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = MCP_SNIPPET;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedMcp(true);
    window.setTimeout(() => setCopiedMcp(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-3 backdrop-blur-sm sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="About Endmin.dev Protocol Terminal"
        className="ef-frame flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden border border-ef-border-hi bg-ef-panel shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
      >
        {/* Top Accent Line */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className="ef-hazard-bar w-16 shrink-0" />
          <div className="w-14 bg-ef-cyan/70" />
          <div className="flex-1 bg-ef-border" />
        </div>

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-ef-border bg-ef-void/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="ef-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-ef-yellow text-ef-void">
              <EndfieldLogoMark size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-bold uppercase tracking-[0.12em] text-ef-ink sm:text-base">
                ENDMIN.DEV <span className="text-ef-yellow">//</span> PROTOCOL BRIEFING
              </h2>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ef-muted">
                ARKNIGHTS: ENDFIELD ZERO-SWAP SOLVER · {GAME_DATA.meta.operatorCount} OPS ·{' '}
                {GAME_DATA.meta.weaponCount} WEAPONS
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close briefing"
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-panel text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="ef-scroll-x flex shrink-0 items-center gap-1 border-b border-ef-border bg-ef-well/90 px-4 py-2 font-mono text-[10.5px]">
          {(
            [
              { id: 'overview', label: '01 HOW IT WORKS', icon: Cpu },
              { id: 'privacy', label: '02 PRIVACY & DATA', icon: Shield },
              { id: 'mcp', label: '03 AI CO-PILOT (MCP)', icon: Radio },
              { id: 'credits', label: '04 CREDITS & FAQ', icon: Info },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 font-bold uppercase tracking-wider transition ${
                  active
                    ? 'ef-chamfer-sm bg-ef-yellow text-ef-void'
                    : 'text-ef-muted hover:bg-ef-elevated hover:text-ef-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm leading-relaxed text-ef-muted">
          {tab === 'overview' && (
            <>
              <div className="border-l-2 border-ef-yellow bg-ef-well/80 px-4 py-3">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                  BUILT FOR ZERO-SWAP CONTROLLED PILOTS
                </div>
                <p className="mt-1 text-ef-ink">
                  Most online tier lists assume sweaty 4-character quick-swap rotations where
                  support characters only appear off-field. <strong>Endmin.dev</strong> lets you
                  lock <em>any</em> operator you actually enjoy piloting on-field and mathematically
                  solves their best 3 AI teammates, weapons, Essences, and 3+1 Gold T4 gear sets
                  around that pilot.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan">
                    01 · SQUAD &amp; GEAR SOLVER
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Runs a 30-second combat simulation in a local Web Worker modeling SP generation
                    vs. spend, Arts Reactions &amp; Physical Vulnerability/Crush stacks, Combo QTE
                    triggers, Stagger uptime, P0–P5 potentials, and exact 3+1 Gold T4 gear + Flex
                    stat-stick optimization.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ok">
                    02 · DPS-PER-EFFORT UPGRADE LADDER
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Sync your public Enka Business Card UID (or SKPORT manifest) to turn on{' '}
                    <strong className="text-ef-ink">Account Reality</strong>, then rank every
                    possible upgrade from 0-sanity re-equips and AIC Artifice to Energy Alluvium
                    Essence etching and 80-pull headhunting banners.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                    03 · AUTO-PILOT &amp; BENCHMARKING
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Toggle <strong className="text-ef-ink">AUTO-PILOT</strong> to see where an
                    operator fits best even as an AI sub-DPS/buffer, or pin your current in-game
                    squad in <strong className="text-ef-ink">02 BENCHMARK</strong> to measure exact
                    percentage DPS gains before spending sanity or pulls.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink">
                    04 · AUTOMATED PATCH TRACKING
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Game tables sync automatically from public live-patch data with Day-1
                    provisional kit fallback so newly released operators and weapons work
                    immediately without waiting for manual updates.
                  </p>
                </div>
              </div>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <div className="border-l-2 border-ef-ok bg-ef-ok/8 px-4 py-3">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ok">
                  <Lock className="h-3.5 w-3.5" />
                  100% LOCAL-FIRST · ZERO PERMANENT USER DATABASE
                </div>
                <p className="mt-1 text-ef-ink">
                  Endmin.dev does not have user accounts, cookies, ad trackers, or a cloud database
                  of your roster. Everything you configure lives inside your own browser&apos;s{' '}
                  <code>localStorage</code>.
                </p>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink">
                    ENKA.NETWORK UID SYNC
                  </div>
                  <p className="mt-1">
                    Only fetches your public Endfield Business Card showcase via Enka.Network using
                    your numeric UID. No login or credentials are used.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink">
                    SKPORT ROSTER SYNC (STATELESS PROXY)
                  </div>
                  <p className="mt-1">
                    If you opt into SKPORT sync, your token is sent over HTTPS to a stateless
                    Cloudflare Worker strictly to bypass browser CORS and fetch your operator card.
                    It is <strong>never logged, never stored in KV/D1/Durable Objects</strong>, and
                    never exposed to the AI Co-Pilot MCP server.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink">
                    PHONE TRANSFER CODES &amp; LIVE AI CO-PILOT
                  </div>
                  <p className="mt-1">
                    6-character Phone Transfer snapshots auto-expire from Cloudflare KV after{' '}
                    <strong>15 minutes</strong>. Live AI Co-Pilot rooms use ephemeral,
                    single-client-locked 128-bit tokens that burn on first claim, auto-expire after
                    2 hours (or immediately on Disconnect), and never write your roster to disk on
                    the server.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ink">
                    OPEN SOURCE &amp; AUDITABLE
                  </div>
                  <p className="mt-1">
                    The complete frontend, DPS engine, and Cloudflare Worker source code is public
                    on{' '}
                    <a
                      href="https://github.com/jirachaii/endfield-planner"
                      target="_blank"
                      rel="noreferrer"
                      className="text-ef-yellow underline decoration-ef-yellow/40 hover:text-ef-yellow-hot"
                    >
                      GitHub (jirachaii/endfield-planner) ↗
                    </a>{' '}
                    so you can inspect every network call yourself.
                  </p>
                </div>
              </div>
            </>
          )}

          {tab === 'mcp' && (
            <>
              <div className="border-l-2 border-ef-cyan bg-ef-cyan/8 px-4 py-3">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan">
                  <Terminal className="h-3.5 w-3.5" />
                  TALK TO YOUR PLANNER FROM CLAUDE, ANTIGRAVITY, CURSOR &amp; MORE
                </div>
                <p className="mt-1 text-ef-ink">
                  Connect any Streamable HTTP MCP client to{' '}
                  <code className="text-ef-cyan">https://endmin.dev/mcp</code>. Your AI can read
                  your live roster, run exact Web Worker math in your open browser tab, update your
                  gear/skills from post-grind screenshots, and notify you through Fiona&apos;s
                  in-game Comms HUD with 1-click Undo.
                </p>
              </div>

              <div className="bg-ef-void p-3.5 font-mono text-xs">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ef-muted">
                    MCP SERVER CONFIGURATION
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyMcp()}
                    className={`ef-chamfer-sm inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase transition ${
                      copiedMcp
                        ? 'bg-ef-ok text-ef-void'
                        : 'bg-ef-yellow text-ef-void hover:bg-ef-yellow-hot'
                    }`}
                  >
                    {copiedMcp ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedMcp ? 'COPIED ✓' : 'COPY JSON'}
                  </button>
                </div>
                <pre className="overflow-x-auto text-[11px] leading-relaxed text-ef-ink">
                  {MCP_SNIPPET}
                </pre>
              </div>

              <ol className="space-y-2 text-xs">
                <li className="flex gap-2.5 bg-ef-well/70 p-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-ef-yellow font-mono text-[10px] font-bold text-ef-void">
                    1
                  </span>
                  <span>
                    Add the JSON block above to your AI client&apos;s MCP settings (standalone
                    catalog &amp; Enka UID lookup tools work immediately even with no browser tab
                    open).
                  </span>
                </li>
                <li className="flex gap-2.5 bg-ef-well/70 p-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-ef-yellow font-mono text-[10px] font-bold text-ef-void">
                    2
                  </span>
                  <span>
                    Click <strong className="text-ef-ink">AI CO-PILOT → ENABLE LIVE AI CO-PILOT</strong>{' '}
                    in the top header, then click <strong className="text-ef-ink">COPY PAIRING PROMPT</strong>{' '}
                    and paste it into your AI chat.
                  </span>
                </li>
                <li className="flex gap-2.5 bg-ef-well/70 p-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-ef-yellow font-mono text-[10px] font-bold text-ef-void">
                    3
                  </span>
                  <span>
                    Switch between <strong className="text-ef-yellow">VIEW + EDIT (AUTO-UNDO)</strong>{' '}
                    and <strong className="text-ef-cyan">READ-ONLY</strong> anytime. Every AI edit
                    snapshots your prior state so you can revert with one click inside Fiona&apos;s
                    notification bar.
                  </span>
                </li>
              </ol>
            </>
          )}

          {tab === 'credits' && (
            <>
              <div className="space-y-2.5 text-xs">
                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                    UNOFFICIAL FAN PROJECT DISCLAIMER
                  </div>
                  <p className="mt-1 text-ef-ink">
                    <strong>Endmin.dev</strong> is an independent, non-commercial fan-made theorycraft
                    and squad planning tool for <em>Arknights: Endfield</em>. It is not affiliated
                    with, endorsed by, or sponsored by Hypergryph, Mountain Contour, or Gryphline.
                    All game names, character icons, weapon icons, and trademarks belong to their
                    respective owners.
                  </p>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan">
                    DATA &amp; COMMUNITY CREDITS
                  </div>
                  <ul className="mt-1.5 space-y-1.5">
                    <li>
                      •{' '}
                      <a
                        href="https://github.com/rmxlinux/EndfieldData"
                        target="_blank"
                        rel="noreferrer"
                        className="text-ef-ink underline decoration-ef-border-hi hover:text-ef-yellow"
                      >
                        EndfieldData
                      </a>{' '}
                      — Structured live-patch operator, weapon, gear, and essence tables.
                    </li>
                    <li>
                      •{' '}
                      <a
                        href="https://enka.network"
                        target="_blank"
                        rel="noreferrer"
                        className="text-ef-ink underline decoration-ef-border-hi hover:text-ef-yellow"
                      >
                        Enka.Network
                      </a>{' '}
                      — Public Business Card showcase API for 1-click UID syncing.
                    </li>
                  </ul>
                </div>

                <div className="bg-ef-well/70 p-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-ok">
                    FOUND A MATH BUG OR MISSING KIT DETAIL?
                  </div>
                  <p className="mt-1">
                    Simulations are deterministic approximations — real fights depend on enemy
                    aggression, positioning, and dodge timing. If you spot a kit scaling error or
                    want to suggest a feature, open an issue on GitHub:
                  </p>
                  <a
                    href="https://github.com/jirachaii/endfield-planner/issues"
                    target="_blank"
                    rel="noreferrer"
                    className="ef-chamfer-sm mt-2.5 inline-flex items-center gap-1.5 border border-ef-border-hi bg-ef-panel px-3 py-1.5 font-mono text-[10.5px] font-bold uppercase text-ef-yellow transition hover:border-ef-yellow hover:bg-ef-yellow hover:text-ef-void"
                  >
                    REPORT ISSUE ON GITHUB
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
