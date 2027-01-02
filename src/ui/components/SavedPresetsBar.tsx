import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bookmark, Check, Link2, Plus, X } from 'lucide-react';
import { OPERATORS_BY_ID } from '../../engine/optimizer';
import type { OperatorRaw, SavedSquadPreset } from '../../types';
import { getOperatorIconUrl } from '../assets';
import { RARITY_BAR_COLORS } from '../constants';
import { getOperatorCallsign } from './OperatorPlate';

export interface SavedPresetsBarProps {
  presets: SavedSquadPreset[];
  activePresetId: string | null;
  onLoadPreset: (preset: SavedSquadPreset) => void;
  onSaveCurrent: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onCopyShareLink: () => void;
  shareCopied?: boolean;
}

function MiniOperatorThumb({
  operator,
  isPilot,
}: {
  operator: OperatorRaw;
  isPilot: boolean;
}) {
  const src = getOperatorIconUrl(operator.id);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [operator.id]);

  const callsign = getOperatorCallsign(operator);
  const rarityBar = RARITY_BAR_COLORS[operator.rarity] ?? 'bg-ef-muted';

  return (
    <span
      title={`${operator.name}${isPilot ? ' [PILOT]' : ''}`}
      className={`relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center overflow-hidden bg-ef-void ${
        isPilot
          ? 'border border-ef-yellow ring-1 ring-ef-yellow/40'
          : 'border border-ef-border-hi'
      }`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={operator.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <span
          className={`font-display text-[8px] font-bold leading-none ${
            isPilot ? 'text-ef-yellow' : 'text-ef-muted'
          }`}
        >
          {callsign}
        </span>
      )}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] ${
          isPilot ? 'bg-ef-yellow' : rarityBar
        }`}
      />
    </span>
  );
}

export function SavedPresetsBar({
  presets,
  activePresetId,
  onLoadPreset,
  onSaveCurrent,
  onDeletePreset,
  onCopyShareLink,
  shareCopied,
}: SavedPresetsBarProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [localCopied, setLocalCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isSaving) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isSaving]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isCopied = shareCopied !== undefined ? shareCopied : localCopied;

  const handleOpenSave = () => {
    const active = presets.find((p) => p.id === activePresetId);
    setDraftName(active ? `${active.name} II` : `SQUAD ${String(presets.length + 1).padStart(2, '0')}`);
    setIsSaving(true);
  };

  const handleCancelSave = () => {
    setIsSaving(false);
    setDraftName('');
  };

  const handleSubmitSave = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    onSaveCurrent(trimmed);
    setIsSaving(false);
    setDraftName('');
  };

  const handleShareClick = () => {
    onCopyShareLink();
    if (shareCopied === undefined) {
      setLocalCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setLocalCopied(false);
      }, 2000);
    }
  };

  return (
    <div className="ef-frame border border-ef-border bg-ef-panel px-3 py-2">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* Left + Center: Label & Horizontal Preset Chip Strip */}
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em]">
              <Bookmark className="h-3 w-3 text-ef-yellow" aria-hidden="true" />
              <span className="text-ef-dim">[</span>
              <span className="font-bold text-ef-yellow">//</span>
              <span className="font-display text-[11px] font-semibold tracking-[0.11em] text-ef-ink">
                SQUAD PRESETS
              </span>
              <span className="text-ef-muted">[{presets.length}]</span>
              <span className="text-ef-dim">]</span>
            </div>

            {/* Compact Share Button on narrow phones so top row feels balanced */}
            <button
              type="button"
              onClick={handleShareClick}
              className={`ef-chamfer-sm inline-flex shrink-0 items-center gap-1.5 border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition sm:hidden ${
                isCopied
                  ? 'border-ef-ok/60 bg-ef-ok/15 text-ef-ok'
                  : 'border-ef-border-hi bg-ef-well text-ef-ink hover:border-ef-cyan hover:text-ef-cyan'
              }`}
            >
              {isCopied ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" />
                  COPIED ✓
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                  SHARE LINK
                </>
              )}
            </button>
          </div>

          {/* Scrollable Saved Presets Strip (oldest first so 01, 02, 03 stay in natural order) */}
          {presets.length > 0 ? (
            <div className="ef-scroll-x flex min-w-0 flex-1 items-center gap-1.5 py-0.5">
              {[...presets]
                .sort((a, b) =>
                  a.createdAt && b.createdAt
                    ? a.createdAt.localeCompare(b.createdAt)
                    : a.name.localeCompare(b.name, undefined, { numeric: true })
                )
                .map((preset) => {
                const isActive = preset.id === activePresetId;
                const slotIds = [preset.controlledId, ...preset.teammateIds.slice(0, 3)];
                const ops = slotIds
                  .map((id) => OPERATORS_BY_ID.get(id))
                  .filter((op): op is OperatorRaw => Boolean(op));
                const opTooltip = ops
                  .map((op, i) => `${op.name}${i === 0 ? ' (Pilot)' : ''}`)
                  .join(' · ');
                const customCount =
                  Object.keys(preset.customWeapons || {}).length +
                  Object.keys(preset.customGear || {}).length;

                return (
                  <div
                    key={preset.id}
                    className={`ef-chamfer-sm group relative inline-flex shrink-0 items-stretch overflow-hidden border transition ${
                      isActive
                        ? 'border-ef-yellow bg-ef-yellow/14 text-ef-ink shadow-[0_0_12px_rgba(255,230,0,0.12)]'
                        : 'border-ef-border-hi bg-ef-well text-ef-muted hover:border-ef-yellow/60 hover:bg-ef-elevated hover:text-ef-ink'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-ef-yellow"
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => onLoadPreset(preset)}
                      title={`${preset.name} — ${opTooltip}`}
                      className="inline-flex items-center gap-2 py-1 pl-2.5 pr-2 text-left"
                    >
                      {/* Mini 4-Operator Portraits */}
                      <span className="inline-flex items-center gap-0.5">
                        {ops.map((op, idx) => (
                          <MiniOperatorThumb
                            key={`${preset.id}-${op.id}-${idx}`}
                            operator={op}
                            isPilot={idx === 0}
                          />
                        ))}
                      </span>

                      <span className="max-w-[130px] truncate font-display text-xs font-bold uppercase tracking-wider sm:max-w-[170px]">
                        {preset.name}
                      </span>

                      {customCount > 0 && (
                        <span
                          title={`${customCount} custom weapon/gear override(s)`}
                          className="border border-ef-cyan/40 bg-ef-cyan/12 px-1 py-0.2 font-mono text-[9px] font-semibold uppercase text-ef-cyan"
                        >
                          +{customCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePreset(preset.id);
                      }}
                      title={`Delete preset "${preset.name}"`}
                      aria-label={`Delete preset ${preset.name}`}
                      className="inline-flex items-center justify-center border-l border-ef-border/70 px-1.5 text-ef-dim transition hover:bg-ef-danger/15 hover:text-ef-danger"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="truncate font-mono text-[10px] uppercase tracking-wider text-ef-dim">
              NO SAVED PRESETS · SNAPSHOT CURRENT 4-OP LOADOUT FOR INSTANT A/B SWAPS
            </div>
          )}
        </div>

        {/* Right: Save Current Squad Inline Form/Trigger + Share Link */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {isSaving ? (
            <form
              onSubmit={handleSubmitSave}
              className="flex w-full items-center gap-1 sm:w-auto"
            >
              <input
                ref={inputRef}
                type="text"
                value={draftName}
                maxLength={36}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    handleCancelSave();
                  }
                }}
                placeholder="Preset squad name..."
                aria-label="Preset squad name"
                className="min-w-0 flex-1 border border-ef-yellow/70 bg-ef-void px-2.5 py-1 font-mono text-[11px] text-ef-ink placeholder:text-ef-dim focus:border-ef-yellow focus:outline-none sm:w-44"
              />
              <button
                type="submit"
                disabled={!draftName.trim()}
                className="ef-chamfer-sm shrink-0 bg-ef-yellow px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-void transition hover:bg-ef-yellow-hot disabled:cursor-not-allowed disabled:opacity-40"
              >
                SAVE
              </button>
              <button
                type="button"
                onClick={handleCancelSave}
                title="Cancel saving preset"
                aria-label="Cancel saving preset"
                className="inline-flex shrink-0 items-center justify-center border border-ef-border bg-ef-well px-1.5 py-1 text-ef-muted transition hover:border-ef-border-hi hover:text-ef-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={handleOpenSave}
              className="ef-chamfer-sm inline-flex w-full items-center justify-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void sm:w-auto"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>SAVE CURRENT SQUAD</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleShareClick}
            className={`ef-chamfer-sm hidden shrink-0 items-center gap-1.5 border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition sm:inline-flex ${
              isCopied
                ? 'border-ef-ok/60 bg-ef-ok/15 text-ef-ok'
                : 'border-ef-border-hi bg-ef-well text-ef-ink hover:border-ef-cyan hover:text-ef-cyan'
            }`}
          >
            {isCopied ? (
              <>
                <Check className="h-3 w-3" aria-hidden="true" />
                COPIED ✓
              </>
            ) : (
              <>
                <Link2 className="h-3 w-3" aria-hidden="true" />
                SHARE LINK
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
