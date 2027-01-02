import { useEffect, useState } from 'react';
import { Building2, Check, Lock, MapPin, Save, SlidersHorizontal, X } from 'lucide-react';
import { BASE_DATA } from '../../engine/dijiangOptimizer';
import type { DijiangRoomLevels, DijiangSettings, OutpostSettings } from '../../types';
import { playSfx } from '../sfx/endfieldSfx';

interface BaseConfigModalProps {
  open: boolean;
  dijiangSettings: DijiangSettings;
  outpostSettings: OutpostSettings;
  onSave: (next: {
    roomLevels: DijiangRoomLevels;
    unlockedRegions: string[];
    unlockedOutpostIds: string[] | undefined;
    maxedOutpostIds: string[];
  }) => void;
  onClose: () => void;
}

const CABIN_ROWS: Array<{
  key: keyof DijiangRoomLevels;
  label: string;
  desc: string;
  levels: number[];
}> = [
  {
    key: 'control_nexus',
    label: 'Control Nexus',
    desc: 'Global Mood Regen + Trust Farming (Lv1–5 · up to 3 slots/shift)',
    levels: [1, 2, 3, 4, 5],
  },
  {
    key: 'mfg_1',
    label: 'Manufacturing Cabin #1',
    desc: 'Operator EXP or Weapon EXP production',
    levels: [0, 1, 2, 3],
  },
  {
    key: 'mfg_2',
    label: 'Manufacturing Cabin #2',
    desc: 'Second EXP cabin (set OFF if not built yet)',
    levels: [0, 1, 2, 3],
  },
  {
    key: 'growth',
    label: 'Growth Chamber',
    desc: 'Fungi / Plants / Rare Minerals cultivation',
    levels: [0, 1, 2, 3],
  },
  {
    key: 'reception',
    label: 'Reception Room',
    desc: 'Clue collecting & Clue 1–7 Rate-UP',
    levels: [0, 1, 2, 3],
  },
];

function computeInitialUnlockedIds(outpostSettings: OutpostSettings): string[] {
  if (outpostSettings.unlockedOutpostIds && outpostSettings.unlockedOutpostIds.length > 0) {
    return [...outpostSettings.unlockedOutpostIds];
  }
  const regionSet = new Set(outpostSettings.unlockedRegions);
  return BASE_DATA.outposts.filter((o) => regionSet.has(o.region)).map((o) => o.id);
}

export function BaseConfigModal({
  open,
  dijiangSettings,
  outpostSettings,
  onSave,
  onClose,
}: BaseConfigModalProps) {
  const [rooms, setRooms] = useState<DijiangRoomLevels>({ ...dijiangSettings.roomLevels });
  const [unlockedIds, setUnlockedIds] = useState<string[]>(() =>
    computeInitialUnlockedIds(outpostSettings)
  );
  const [maxedIds, setMaxedIds] = useState<string[]>([...outpostSettings.maxedOutpostIds]);

  useEffect(() => {
    if (!open) return;
    setRooms({ ...dijiangSettings.roomLevels });
    setUnlockedIds(computeInitialUnlockedIds(outpostSettings));
    setMaxedIds([...outpostSettings.maxedOutpostIds]);
  }, [open, dijiangSettings, outpostSettings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const allOutpostIds = BASE_DATA.outposts.map((o) => o.id);
  const valleyIds = BASE_DATA.outposts
    .filter((o) => o.region === 'Valley IV')
    .map((o) => o.id);

  const toggleUnlocked = (id: string) => {
    playSfx('tick');
    setUnlockedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // keep at least 1 outpost active
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const toggleMaxed = (id: string) => {
    playSfx('tick');
    setMaxedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSave = () => {
    const unlockedSet = new Set(unlockedIds);
    const derivedRegions: string[] = [];
    for (const o of BASE_DATA.outposts) {
      if (unlockedSet.has(o.id) && !derivedRegions.includes(o.region)) {
        derivedRegions.push(o.region);
      }
    }
    const allUnlocked = unlockedIds.length >= allOutpostIds.length;
    playSfx('lock');
    onSave({
      roomLevels: { ...rooms },
      unlockedRegions: derivedRegions.length > 0 ? derivedRegions : ['Valley IV'],
      unlockedOutpostIds: allUnlocked ? undefined : [...unlockedIds],
      maxedOutpostIds: maxedIds.filter((id) => unlockedSet.has(id)),
    });
    onClose();
  };

  const builtCount = Object.values(rooms).filter((lv) => lv > 0).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configure Base and Outposts"
        className="ef-frame flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden border border-ef-yellow/55 bg-ef-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Bar */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className="ef-hazard-bar w-20 shrink-0" />
          <div className="flex-1 bg-ef-yellow/35" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-ef-border bg-ef-void/90 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>[ // BASE &amp; OUTPOST CONFIGURATION ]</span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-lg font-bold uppercase tracking-wide text-ef-ink">
              OMV Dijiang Cabins &amp; Regional Outposts
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close base configuration"
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-well text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* 01 // OMV DIJIANG CABIN LEVELS */}
          <div className="space-y-2.5 border border-ef-border bg-ef-well/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-2 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-ef-yellow">
                <Building2 className="h-3.5 w-3.5" /> 01 // OMV DIJIANG CABINS ({builtCount}/5 BUILT)
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tick');
                    setRooms({
                      control_nexus: 5,
                      mfg_1: 3,
                      mfg_2: 3,
                      growth: 3,
                      reception: 3,
                    });
                  }}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  MAX ALL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tick');
                    setRooms({
                      control_nexus: 3,
                      mfg_1: 2,
                      mfg_2: 0,
                      growth: 1,
                      reception: 1,
                    });
                  }}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  EARLY SHIP
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {CABIN_ROWS.map((row) => {
                const cur = rooms[row.key];
                const isOff = cur <= 0;
                return (
                  <div
                    key={row.key}
                    className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-2 font-mono transition ${
                      isOff
                        ? 'border-ef-border/70 bg-ef-panel/50 text-ef-dim'
                        : 'border-ef-border-hi bg-ef-panel/90 text-ef-ink'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-xs font-bold uppercase tracking-wide">
                          {row.label}
                        </span>
                        <span
                          className={`text-[9.5px] font-bold uppercase ${
                            isOff ? 'text-ef-dim' : 'text-ef-yellow'
                          }`}
                        >
                          {isOff ? 'UNBUILT (HIDDEN)' : `LV ${cur}`}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[9.5px] text-ef-muted">{row.desc}</div>
                    </div>

                    <div className="flex shrink-0 gap-1">
                      {row.levels.map((lv) => {
                        const active = cur === lv;
                        return (
                          <button
                            key={lv}
                            type="button"
                            aria-label={`${row.label} ${lv === 0 ? 'OFF' : `Level ${lv}`}`}
                            onClick={() => {
                              playSfx('tick');
                              setRooms((prev) => ({ ...prev, [row.key]: lv }));
                            }}
                            className={`border px-2 py-1 text-[10px] font-bold uppercase transition ${
                              active
                                ? lv === 0
                                  ? 'border-ef-border-hi bg-ef-elevated text-ef-ink'
                                  : 'border-ef-yellow bg-ef-yellow text-ef-void'
                                : 'border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                            }`}
                          >
                            {lv === 0 ? 'OFF' : `LV${lv}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 02 // REGIONAL OUTPOSTS */}
          <div className="space-y-2.5 border border-ef-border bg-ef-well/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ef-border pb-2 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-ef-yellow">
                <MapPin className="h-3.5 w-3.5" /> 02 // REGIONAL OUTPOSTS ({unlockedIds.length}/
                {BASE_DATA.outposts.length} UNLOCKED)
              </span>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tick');
                    setUnlockedIds([...allOutpostIds]);
                  }}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  UNLOCK ALL 6
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tick');
                    setUnlockedIds([...valleyIds]);
                  }}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  VALLEY IV ONLY
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tick');
                    setMaxedIds((prev) => [...new Set([...prev, ...valleyIds])]);
                  }}
                  className="border border-ef-border-hi bg-ef-panel px-2 py-0.5 text-[9.5px] font-bold uppercase text-ef-muted transition hover:border-ef-ok hover:text-ef-ok"
                >
                  VALLEY IV MAXED
                </button>
              </div>
            </div>

            {(['Valley IV', 'Wuling'] as const).map((region) => {
              const regionOutposts = BASE_DATA.outposts.filter((o) => o.region === region);
              return (
                <div key={region} className="space-y-1.5">
                  <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ef-cyan">
                    // {region}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {regionOutposts.map((op) => {
                      const isUnlocked = unlockedIds.includes(op.id);
                      const isMaxed = maxedIds.includes(op.id);
                      return (
                        <div
                          key={op.id}
                          className={`flex items-center justify-between gap-2 border px-2.5 py-2 font-mono transition ${
                            isUnlocked
                              ? 'border-ef-border-hi bg-ef-panel/90'
                              : 'border-ef-border/60 bg-ef-panel/45 opacity-70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-display text-xs font-bold uppercase text-ef-ink">
                              {op.name}
                            </div>
                            <div className="text-[9px] text-ef-muted">
                              {isUnlocked
                                ? isMaxed
                                  ? 'Maxed · Focus Stock Bills & Speed'
                                  : 'Leveling · All 3 tag slots active'
                                : 'Locked · Hidden from optimizer'}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Toggle ${op.name} unlocked`}
                              onClick={() => toggleUnlocked(op.id)}
                              className={`inline-flex items-center gap-1 border px-2 py-1 text-[9.5px] font-bold uppercase transition ${
                                isUnlocked
                                  ? 'border-ef-cyan/60 bg-ef-cyan/15 text-ef-cyan'
                                  : 'border-ef-border bg-ef-well text-ef-dim hover:text-ef-ink'
                              }`}
                            >
                              {isUnlocked ? (
                                <>
                                  <Check className="h-3 w-3" /> OPEN
                                </>
                              ) : (
                                <>
                                  <Lock className="h-2.5 w-2.5" /> LOCKED
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={!isUnlocked}
                              aria-label={`Toggle ${op.name} max level`}
                              onClick={() => toggleMaxed(op.id)}
                              className={`border px-2 py-1 text-[9.5px] font-bold uppercase transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                isMaxed && isUnlocked
                                  ? 'border-ef-ok/60 bg-ef-ok/15 text-ef-ok'
                                  : 'border-ef-border bg-ef-well text-ef-muted hover:border-ef-yellow hover:text-ef-ink'
                              }`}
                            >
                              {isMaxed ? 'MAX LV' : 'LVL'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-ef-border bg-ef-void/95 px-4 py-3">
          <span className="hidden font-mono text-[10px] text-ef-muted sm:inline">
            Unbuilt cabins (OFF) &amp; locked outposts stay hidden from your 05 BASE workspace.
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-ef-border-hi bg-ef-well px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-muted transition hover:text-ef-ink"
            >
              CANCEL
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="ef-chamfer-tr inline-flex items-center gap-1.5 bg-ef-yellow px-4 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-void transition hover:brightness-110"
            >
              <Save className="h-3.5 w-3.5" /> SAVE CONFIG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
