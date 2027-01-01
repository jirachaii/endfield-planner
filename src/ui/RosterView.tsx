import { useMemo, useState } from 'react';
import { BookOpen, Check, Download, RefreshCw, RotateCcw, Search, Trash2, Upload, Wrench } from 'lucide-react';
import { GAME_DATA, WEAPONS_BY_ID } from '../engine/optimizer';
import type { Element, OperatorInvestment, WeaponType } from '../types';
import { ELEMENT_STYLES, RARITY_BAR_COLORS, RARITY_COLORS } from './constants';
import { EssenceIcon, WeaponIcon } from './components/ItemIcon';
import { OperatorPlate } from './components/OperatorPlate';
import { SectionHeader } from './components/SectionHeader';
import { ElementIcon, ProfessionIcon, WeaponTypeIcon } from './icons/EndfieldIcons';

interface RosterViewProps {
  ownedOperators: string[];
  ownedWeapons: string[];
  operatorPotentials: Record<string, number>;
  weaponPotentials: Record<string, number>;
  weaponCopies: Record<string, number>;
  weaponCopyPotentials: Record<string, number[]>;
  operatorInvestments?: Record<string, OperatorInvestment>;
  onChangeOperators: (ids: string[]) => void;
  onChangeWeapons: (ids: string[]) => void;
  onChangeOperatorPotential: (opId: string, pot: number) => void;
  onChangeWeaponPotential: (weaponId: string, pot: number) => void;
  onChangeWeaponCopies: (weaponId: string, copies: number) => void;
  onChangeWeaponCopyPotential: (weaponId: string, copyIndex: number, pot: number) => void;
  onInspectKit?: (opId: string) => void;
  onEditOperatorBuild?: (opId: string) => void;
  onInspectWeapon?: (weaponId: string) => void;
  onOpenSyncModal?: () => void;
  onResetLocalData?: () => void;
  onImportAll?: (data: {
    ownedOperators?: string[];
    ownedWeapons?: string[];
    operatorPotentials?: Record<string, number>;
    weaponPotentials?: Record<string, number>;
    weaponCopies?: Record<string, number>;
    weaponCopyPotentials?: Record<string, number[]>;
    operatorInvestments?: Record<string, OperatorInvestment>;
  }) => void;
}

interface BulkUndoSnapshot {
  kind: 'operators' | 'weapons';
  label: string;
  previousIds: string[];
}

const ELEMENTS: Array<'All' | Element> = ['All', 'Electric', 'Heat', 'Cryo', 'Nature', 'Physical'];
const WEAPON_TYPES: Array<'All' | WeaponType> = [
  'All',
  'Sword',
  'Arts Unit',
  'Great Sword',
  'Polearm',
  'Handcannon',
];
const POTS = [0, 1, 2, 3, 4, 5];

export function RosterView({
  ownedOperators,
  ownedWeapons,
  operatorPotentials,
  weaponPotentials,
  weaponCopies,
  weaponCopyPotentials,
  operatorInvestments = {},
  onChangeOperators,
  onChangeWeapons,
  onChangeOperatorPotential,
  onChangeWeaponPotential,
  onChangeWeaponCopies,
  onChangeWeaponCopyPotential,
  onInspectKit,
  onEditOperatorBuild,
  onInspectWeapon,
  onOpenSyncModal,
  onResetLocalData,
  onImportAll,
}: RosterViewProps) {
  const [subTab, setSubTab] = useState<'operators' | 'weapons'>('operators');
  const [opQuery, setOpQuery] = useState('');
  const [wpnQuery, setWpnQuery] = useState('');
  const [elFilter, setElFilter] = useState<'All' | Element>('All');
  const [wpnFilter, setWpnFilter] = useState<'All' | WeaponType>('All');
  const [undoSnap, setUndoSnap] = useState<BulkUndoSnapshot | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const ownedOpSet = useMemo(() => new Set(ownedOperators), [ownedOperators]);
  const ownedWpnSet = useMemo(() => new Set(ownedWeapons), [ownedWeapons]);

  const filteredOps = useMemo(() => {
    const q = opQuery.trim().toLowerCase();
    return GAME_DATA.operators
      .filter((o) => {
        if (elFilter !== 'All' && o.element !== elFilter) return false;
        if (
          q &&
          !o.name.toLowerCase().includes(q) &&
          !o.profession.toLowerCase().includes(q) &&
          !o.element.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [opQuery, elFilter]);

  const filteredWpns = useMemo(() => {
    const q = wpnQuery.trim().toLowerCase();
    return GAME_DATA.weapons
      .filter((w) => {
        if (wpnFilter !== 'All' && w.weaponType !== wpnFilter) return false;
        if (
          q &&
          !w.name.toLowerCase().includes(q) &&
          !w.weaponType.toLowerCase().includes(q) &&
          !w.essenceTerms.skill.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [wpnQuery, wpnFilter]);

  const toggleOp = (id: string) => {
    setUndoSnap(null);
    if (ownedOpSet.has(id)) onChangeOperators(ownedOperators.filter((x) => x !== id));
    else onChangeOperators([...ownedOperators, id]);
  };

  const toggleWpn = (id: string) => {
    setUndoSnap(null);
    if (ownedWpnSet.has(id)) onChangeWeapons(ownedWeapons.filter((x) => x !== id));
    else onChangeWeapons([...ownedWeapons, id]);
  };

  const applyBulkOps = (label: string, nextIds: string[]) => {
    setUndoSnap({ kind: 'operators', label, previousIds: [...ownedOperators] });
    onChangeOperators(nextIds);
  };

  const applyBulkWpns = (label: string, nextIds: string[]) => {
    setUndoSnap({ kind: 'weapons', label, previousIds: [...ownedWeapons] });
    onChangeWeapons(nextIds);
  };

  const handleUndoBulk = () => {
    if (!undoSnap) return;
    if (undoSnap.kind === 'operators') onChangeOperators(undoSnap.previousIds);
    else onChangeWeapons(undoSnap.previousIds);
    setUndoSnap(null);
  };

  const isOpFiltered = elFilter !== 'All' || opQuery.trim().length > 0;
  const isWpnFiltered = wpnFilter !== 'All' || wpnQuery.trim().length > 0;

  const handleExport = () => {
    const payload = JSON.stringify(
      {
        ownedOperators,
        ownedWeapons,
        operatorPotentials,
        weaponPotentials,
        weaponCopies,
        weaponCopyPotentials,
        operatorInvestments,
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'endfield-manifest-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Expected a JSON object');
        }
        if (
          !('ownedOperators' in parsed) &&
          !('ownedWeapons' in parsed) &&
          !('operatorPotentials' in parsed) &&
          !('weaponPotentials' in parsed) &&
          !('weaponCopies' in parsed)
        ) {
          throw new Error('Missing manifest fields');
        }
        if (onImportAll) onImportAll(parsed);
        setImportStatus('MANIFEST IMPORTED SUCCESSFULLY');
        window.setTimeout(() => setImportStatus(null), 2600);
      } catch {
        setImportStatus('IMPORT FAILED: INVALID MANIFEST JSON');
        window.setTimeout(() => setImportStatus(null), 3200);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Top Manifest Command Bar */}
      <div className="ef-frame border border-ef-border bg-ef-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setSubTab('operators')}
              className={`px-3.5 py-2 font-mono text-xs font-bold uppercase tracking-wider transition ${
                subTab === 'operators'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'border border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
              }`}
            >
              01 PERSONNEL [{ownedOperators.length}/{GAME_DATA.operators.length}]
            </button>
            <button
              onClick={() => setSubTab('weapons')}
              className={`px-3.5 py-2 font-mono text-xs font-bold uppercase tracking-wider transition ${
                subTab === 'weapons'
                  ? 'ef-chamfer-tr bg-ef-yellow text-ef-void'
                  : 'border border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
              }`}
            >
              02 ARMORY [{ownedWeapons.length}/{GAME_DATA.weapons.length}]
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {importStatus && (
              <span className="border border-ef-yellow/50 bg-ef-yellow/10 px-2 py-1 font-mono text-[10px] font-bold text-ef-yellow">
                {importStatus}
              </span>
            )}
            {onOpenSyncModal && (
              <button
                onClick={onOpenSyncModal}
                className="ef-chamfer-sm inline-flex items-center gap-1.5 bg-ef-yellow px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-void transition hover:bg-ef-yellow-hot"
              >
                <RefreshCw className="h-3.5 w-3.5" /> SYNC UID / SKPORT
              </button>
            )}
            <button
              onClick={handleExport}
              className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-border-hi bg-ef-well px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
            >
              <Download className="h-3.5 w-3.5" /> EXPORT JSON
            </button>
            <label className="ef-chamfer-sm inline-flex cursor-pointer items-center gap-1.5 border border-ef-border-hi bg-ef-well px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow">
              <Upload className="h-3.5 w-3.5" /> IMPORT JSON
              <input type="file" accept=".json" className="hidden" onChange={handleImport} />
            </label>
            {onResetLocalData &&
              (!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  title="Clear all saved operators, weapons, synced stats, presets, and settings from this browser"
                  className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-danger/45 bg-ef-danger/10 px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
                >
                  <Trash2 className="h-3.5 w-3.5" /> RESET
                </button>
              ) : (
                <div className="inline-flex items-center gap-1 border border-ef-danger bg-ef-danger/15 p-0.5 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetLocalData();
                      setImportStatus('WIPED TO 0 ✓');
                      window.setTimeout(() => setImportStatus(null), 3000);
                    }}
                    className="bg-ef-danger px-2 py-1 font-bold uppercase text-ef-void hover:brightness-110"
                  >
                    CONFIRM WIPE
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2 py-1 font-bold uppercase text-ef-ink hover:text-ef-yellow"
                  >
                    CANCEL
                  </button>
                </div>
              ))}
          </div>
        </div>

        {/* Search, Type Filters, and Filter-Scoped Bulk Actions */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-ef-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ef-dim" />
              <input
                type="text"
                value={subTab === 'operators' ? opQuery : wpnQuery}
                onChange={(e) =>
                  subTab === 'operators'
                    ? setOpQuery(e.target.value)
                    : setWpnQuery(e.target.value)
                }
                placeholder={
                  subTab === 'operators' ? 'SEARCH PERSONNEL...' : 'SEARCH ARMORY...'
                }
                className="w-48 border border-ef-border bg-ef-well py-1.5 pl-8 pr-2.5 font-mono text-xs text-ef-ink placeholder:text-ef-dim focus:border-ef-yellow focus:outline-none"
              />
            </div>

            {subTab === 'operators'
              ? ELEMENTS.map((el) => {
                  const active = elFilter === el;
                  const style = el === 'All' ? null : ELEMENT_STYLES[el];
                  return (
                    <button
                      key={el}
                      onClick={() => setElFilter(el)}
                      className={`inline-flex items-center gap-1 border px-2 py-1 font-mono text-[11px] font-semibold uppercase transition ${
                        active
                          ? 'ef-chamfer-sm border-ef-yellow bg-ef-yellow text-ef-void'
                          : 'border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                      }`}
                    >
                      {el !== 'All' && (
                        <ElementIcon
                          element={el}
                          size={11}
                          className={active ? 'text-ef-void' : style?.text}
                        />
                      )}
                      {el}
                    </button>
                  );
                })
              : WEAPON_TYPES.map((wt) => {
                  const active = wpnFilter === wt;
                  return (
                    <button
                      key={wt}
                      onClick={() => setWpnFilter(wt)}
                      className={`inline-flex items-center gap-1 border px-2 py-1 font-mono text-[11px] font-semibold uppercase transition ${
                        active
                          ? 'ef-chamfer-sm border-ef-yellow bg-ef-yellow text-ef-void'
                          : 'border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                      }`}
                    >
                      {wt !== 'All' && (
                        <WeaponTypeIcon
                          weaponType={wt}
                          size={11}
                          className={active ? 'text-ef-void' : 'text-ef-muted'}
                        />
                      )}
                      {wt}
                    </button>
                  );
                })}
          </div>

          {/* Filter-Scoped Bulk Controls */}
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            {subTab === 'operators' ? (
              <>
                <button
                  onClick={() => {
                    const merged = new Set(ownedOperators);
                    for (const o of filteredOps) merged.add(o.id);
                    applyBulkOps(
                      isOpFiltered
                        ? `Checked ${filteredOps.length} visible operators`
                        : 'Checked all operators',
                      [...merged]
                    );
                  }}
                  className="border border-ef-border-hi bg-ef-well px-2.5 py-1 font-bold uppercase text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  {isOpFiltered ? `CHECK VISIBLE (${filteredOps.length})` : 'CHECK ALL'}
                </button>
                <button
                  onClick={() => {
                    const next = GAME_DATA.operators
                      .filter((o) => o.rarity <= 5)
                      .map((o) => o.id);
                    applyBulkOps('Set 4★ & 5★ operators only', next);
                  }}
                  className="border border-ef-border-hi bg-ef-well px-2.5 py-1 font-bold uppercase text-ef-muted transition hover:border-ef-border-hi hover:text-ef-ink"
                >
                  ≤5★ ONLY
                </button>
                <button
                  onClick={() => {
                    if (isOpFiltered) {
                      const vis = new Set(filteredOps.map((o) => o.id));
                      applyBulkOps(
                        `Unchecked ${filteredOps.length} visible operators`,
                        ownedOperators.filter((id) => !vis.has(id))
                      );
                    } else {
                      applyBulkOps('Cleared all owned operators', []);
                    }
                  }}
                  className="border border-ef-danger/40 bg-ef-danger/10 px-2.5 py-1 font-bold uppercase text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
                >
                  {isOpFiltered ? `UNCHECK VISIBLE` : 'CLEAR ALL'}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    const merged = new Set(ownedWeapons);
                    for (const w of filteredWpns) merged.add(w.id);
                    applyBulkWpns(
                      isWpnFiltered
                        ? `Checked ${filteredWpns.length} visible weapons`
                        : 'Checked all weapons',
                      [...merged]
                    );
                  }}
                  className="border border-ef-border-hi bg-ef-well px-2.5 py-1 font-bold uppercase text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
                >
                  {isWpnFiltered ? `CHECK VISIBLE (${filteredWpns.length})` : 'CHECK ALL'}
                </button>
                <button
                  onClick={() => {
                    const next = GAME_DATA.weapons
                      .filter((w) => w.rarity <= 5)
                      .map((w) => w.id);
                    applyBulkWpns('Set 3★–5★ weapons only', next);
                  }}
                  className="border border-ef-border-hi bg-ef-well px-2.5 py-1 font-bold uppercase text-ef-muted transition hover:text-ef-ink"
                >
                  ≤5★ ONLY
                </button>
                <button
                  onClick={() => {
                    if (isWpnFiltered) {
                      const vis = new Set(filteredWpns.map((w) => w.id));
                      applyBulkWpns(
                        `Unchecked ${filteredWpns.length} visible weapons`,
                        ownedWeapons.filter((id) => !vis.has(id))
                      );
                    } else {
                      applyBulkWpns('Cleared all owned weapons', []);
                    }
                  }}
                  className="border border-ef-danger/40 bg-ef-danger/10 px-2.5 py-1 font-bold uppercase text-ef-danger transition hover:bg-ef-danger hover:text-ef-void"
                >
                  {isWpnFiltered ? 'UNCHECK VISIBLE' : 'CLEAR ALL'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline Undo Last Bulk Change Banner */}
        {undoSnap && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-ef-yellow/60 bg-ef-elevated px-3 py-2 font-mono text-xs">
            <span className="text-ef-ink">
              <strong className="text-ef-yellow">BULK UPDATE:</strong> {undoSnap.label}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleUndoBulk}
                className="inline-flex items-center gap-1 bg-ef-yellow px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase text-ef-void transition hover:bg-ef-yellow-hot"
              >
                <RotateCcw className="h-3 w-3" /> UNDO LAST BULK CHANGE
              </button>
              <button
                onClick={() => setUndoSnap(null)}
                className="text-[10px] uppercase text-ef-dim hover:text-ef-ink"
              >
                DISMISS
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section Title */}
      <SectionHeader
        index={subTab === 'operators' ? '01' : '02'}
        title={subTab === 'operators' ? 'PERSONNEL MANIFEST' : 'ARMORY MANIFEST'}
        right={
          <span className="tabular-nums">
            SHOWING {subTab === 'operators' ? filteredOps.length : filteredWpns.length} ENTRIES
          </span>
        }
      />

      {/* OPERATORS GRID */}
      {subTab === 'operators' ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {filteredOps.map((op) => {
            const owned = ownedOpSet.has(op.id);
            const pot = operatorPotentials[op.id] ?? 0;
            const el = ELEMENT_STYLES[op.element];
            const rarityBar = RARITY_BAR_COLORS[op.rarity] ?? 'bg-ef-muted';

            return (
              <div
                key={op.id}
                className={`relative overflow-hidden border transition ${
                  owned
                    ? 'border-ef-border-hi bg-ef-panel'
                    : 'border-dashed border-ef-border bg-ef-well/70 opacity-75 hover:opacity-100'
                }`}
              >
                {/* Solid 3px left rarity stripe when owned */}
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] ${
                    owned ? rarityBar : 'bg-ef-border'
                  }`}
                />

                <div className="py-2.5 pl-3.5 pr-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => toggleOp(op.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <OperatorPlate operator={op} size="sm" unowned={!owned} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`font-mono text-[10px] font-bold ${RARITY_COLORS[op.rarity]}`}>
                            {op.rarity}★
                          </span>
                          <span
                            className={`truncate font-display text-sm font-bold ${
                              owned ? 'text-ef-ink' : 'text-ef-muted'
                            }`}
                          >
                            {op.name}
                          </span>
                        </div>
                        <div className="mt-0.5 flex min-w-0 items-center gap-1 font-mono text-[10px]">
                          <span className={`inline-flex shrink-0 items-center gap-0.5 ${owned ? el.text : 'text-ef-dim'}`}>
                            <ElementIcon element={op.element} size={10} />
                            {op.element}
                          </span>
                          <span className="shrink-0 text-ef-dim">·</span>
                          <span className="inline-flex min-w-0 items-center gap-0.5 truncate text-ef-muted">
                            <ProfessionIcon profession={op.profession} size={10} className="shrink-0" />
                            <span className="truncate">{op.profession}</span>
                          </span>
                        </div>
                        {operatorInvestments[op.id] && (() => {
                          const inv = operatorInvestments[op.id];
                          const slots = inv.gearArtificeBySlot;
                          const totalArt =
                            (slots?.body ?? 0) +
                            (slots?.gloves ?? 0) +
                            (slots?.kit1 ?? 0) +
                            (slots?.kit2 ?? 0);
                          const artTag =
                            totalArt >= 12 ? '3/3' : totalArt === 0 ? '0/3' : `${totalArt}/12`;
                          const eqWpn = inv.equippedWeaponId
                            ? WEAPONS_BY_ID.get(inv.equippedWeaponId)?.name
                            : null;
                          return (
                            <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[9px] tabular-nums">
                              <span className="inline-flex items-center gap-1 border border-ef-cyan/35 bg-ef-cyan/10 px-1.5 py-0.2 text-ef-cyan">
                                <span>LV{inv.level}</span>
                                <span>·</span>
                                <span>
                                  {inv.skillLevels.basic}/{inv.skillLevels.battle}/
                                  {inv.skillLevels.combo}/{inv.skillLevels.ultimate}
                                </span>
                                <span>·</span>
                                <span>{artTag} ART</span>
                              </span>
                              {eqWpn && (
                                <span
                                  className="max-w-[110px] truncate text-ef-dim"
                                  title={eqWpn}
                                >
                                  {eqWpn}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <button
                        onClick={() => toggleOp(op.id)}
                        title={owned ? 'Mark Unowned' : 'Mark Owned'}
                        className={`flex h-5 w-5 items-center justify-center border transition ${
                          owned
                            ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                            : 'border-ef-border-hi bg-ef-void text-transparent hover:border-ef-yellow/60'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </button>
                      <div className="flex items-center gap-1">
                        {onEditOperatorBuild && (
                          <button
                            onClick={() => onEditOperatorBuild(op.id)}
                            title={`Edit ${op.name}'s gear, artifice, weapon, skills & talents`}
                            className="inline-flex items-center gap-0.5 border border-ef-cyan/50 bg-ef-cyan/10 px-1 py-0.5 font-mono text-[8.5px] font-bold uppercase text-ef-cyan transition hover:bg-ef-cyan hover:text-ef-void"
                          >
                            <Wrench className="h-2.5 w-2.5" />
                            BUILD
                          </button>
                        )}
                        {onInspectKit && (
                          <button
                            onClick={() => onInspectKit(op.id)}
                            title={`Inspect ${op.name} Kit`}
                            className="border border-ef-border bg-ef-well p-0.5 text-ef-dim transition hover:border-ef-yellow hover:text-ef-yellow"
                          >
                            <BookOpen className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Per-Operator Potential P0..P5 */}
                  <div className="mt-2.5 flex items-center gap-1 border-t border-ef-border/80 pt-2">
                    {POTS.map((lv) => {
                      const potInfo = op.potentials?.find((p) => p.level === lv);
                      const title =
                        lv === 0
                          ? 'Base Potential (P0)'
                          : potInfo
                            ? `P${lv} ${potInfo.name}: ${potInfo.desc}`
                            : `Potential ${lv}`;
                      const active = owned && pot === lv;
                      return (
                        <button
                          key={lv}
                          title={title}
                          onClick={() => {
                            onChangeOperatorPotential(op.id, lv);
                            if (!owned) onChangeOperators([...ownedOperators, op.id]);
                          }}
                          className={`flex-1 py-0.5 font-mono text-[10px] font-bold transition ${
                            active
                              ? lv > 0
                                ? 'bg-ef-yellow text-ef-void'
                                : 'border border-ef-border-hi bg-ef-elevated text-ef-ink'
                              : 'bg-ef-void/70 text-ef-dim hover:bg-ef-elevated hover:text-ef-ink'
                          }`}
                        >
                          P{lv}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* WEAPONS GRID */
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredWpns.map((w) => {
            const owned = ownedWpnSet.has(w.id);
            const pot = weaponPotentials[w.id] ?? 0;
            const copies = Math.max(1, Math.min(4, weaponCopies[w.id] ?? 1));
            const copyPots =
              copies > 1
                ? Array.from({ length: copies }, (_, i) => {
                    const existing = weaponCopyPotentials[w.id];
                    if (Array.isArray(existing) && existing[i] !== undefined) {
                      return existing[i];
                    }
                    return i === 0 ? pot : 0;
                  })
                : [pot];
            const rarityBar = RARITY_BAR_COLORS[w.rarity] ?? 'bg-ef-muted';

            return (
              <div
                key={w.id}
                className={`relative overflow-hidden border transition ${
                  owned
                    ? 'border-ef-border-hi bg-ef-panel'
                    : 'border-dashed border-ef-border bg-ef-well/70 opacity-75 hover:opacity-100'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-[3px] ${
                    owned ? rarityBar : 'bg-ef-border'
                  }`}
                />

                <div className="py-2.5 pl-3.5 pr-2.5">
                  <button onClick={() => toggleWpn(w.id)} className="w-full text-left">
                    <div className="flex items-start gap-2.5">
                      <WeaponIcon weapon={w} size="md" dimmed={!owned} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <WeaponTypeIcon
                              weaponType={w.weaponType}
                              size={11}
                              className={owned ? 'text-ef-yellow' : 'text-ef-dim'}
                            />
                            <span className={`font-bold ${RARITY_COLORS[w.rarity]}`}>{w.rarity}★</span>
                            <span className="truncate text-ef-muted">{w.weaponType}</span>
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {onInspectWeapon && (
                              <span
                                role="button"
                                tabIndex={0}
                                title={`Inspect ${w.name} passive, Essence domains & Best Users`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onInspectWeapon(w.id);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onInspectWeapon(w.id);
                                  }
                                }}
                                className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-well px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                              >
                                <BookOpen className="h-2.5 w-2.5" />
                                INFO
                              </span>
                            )}
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center border ${
                                owned
                                  ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                                  : 'border-ef-border-hi bg-ef-void text-transparent'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5 stroke-[3]" />
                            </span>
                          </div>
                        </div>

                        <div
                          className={`mt-1 truncate font-display text-sm font-bold ${
                            owned ? 'text-ef-ink' : 'text-ef-muted'
                          }`}
                        >
                          {w.name}
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-ef-ink">
                            ATK {w.baseAtkLv90}
                          </span>
                          <span
                            className="inline-flex min-w-0 items-center gap-1 truncate text-ef-dim"
                            title={[w.essenceTerms.attr, w.essenceTerms.secondary, w.essenceTerms.skill]
                              .filter(Boolean)
                              .join(' / ')}
                          >
                            <EssenceIcon rarity={5} size={12} />
                            <span className="truncate">
                              {[w.essenceTerms.attr, w.essenceTerms.secondary, w.essenceTerms.skill]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Per-Weapon Potential P0..P5 (single row for 1×, per-copy rows for 2×–4×) */}
                  {copies === 1 || !owned ? (
                    <div className="mt-2.5 flex items-center gap-1 border-t border-ef-border/80 pt-2">
                      <span className="mr-0.5 shrink-0 font-mono text-[9px] font-bold uppercase text-ef-dim">
                        POT
                      </span>
                      {POTS.map((lv) => {
                        const active = owned && pot === lv;
                        return (
                          <button
                            key={lv}
                            title={`Weapon Potential P${lv} (Skill 3 Lv ${4 + lv} w/ Max Essence)`}
                            onClick={() => {
                              onChangeWeaponPotential(w.id, lv);
                              if (!owned) onChangeWeapons([...ownedWeapons, w.id]);
                            }}
                            className={`flex-1 py-0.5 font-mono text-[10px] font-bold transition ${
                              active
                                ? lv > 0
                                  ? 'bg-ef-cyan text-ef-void'
                                  : 'border border-ef-border-hi bg-ef-elevated text-ef-ink'
                                : 'bg-ef-void/70 text-ef-dim hover:bg-ef-elevated hover:text-ef-ink'
                            }`}
                          >
                            P{lv}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-1 border-t border-ef-border/80 pt-2">
                      {copyPots.map((cPot, copyIdx) => (
                        <div key={copyIdx} className="flex items-center gap-1">
                          <span className="w-10 shrink-0 font-mono text-[9px] font-bold uppercase text-ef-muted">
                            #{copyIdx + 1}
                          </span>
                          {POTS.map((lv) => {
                            const active = cPot === lv;
                            return (
                              <button
                                key={lv}
                                title={`Copy #${copyIdx + 1} Potential P${lv}`}
                                onClick={() =>
                                  onChangeWeaponCopyPotential(w.id, copyIdx, lv)
                                }
                                className={`flex-1 py-0.5 font-mono text-[10px] font-bold transition ${
                                  active
                                    ? lv > 0
                                      ? 'bg-ef-cyan text-ef-void'
                                      : 'border border-ef-border-hi bg-ef-elevated text-ef-ink'
                                    : 'bg-ef-void/70 text-ef-dim hover:bg-ef-elevated hover:text-ef-ink'
                                }`}
                              >
                                P{lv}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Owned 6★ Copy Count Stepper (1× - 4×) */}
                  {owned && w.rarity === 6 && (
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-ef-border/60 pt-1.5 font-mono text-[10px]">
                      <span className="shrink-0 whitespace-nowrap text-[9px] font-bold uppercase tracking-wider text-ef-yellow">
                        QTY OWNED
                      </span>
                      <div className="inline-flex items-center gap-1">
                        {[1, 2, 3, 4].map((cnt) => (
                          <button
                            key={cnt}
                            title={`Own ${cnt} separate cop${cnt === 1 ? 'y' : 'ies'} of ${w.name}`}
                            onClick={() => onChangeWeaponCopies(w.id, cnt)}
                            className={`px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums transition ${
                              copies === cnt
                                ? 'border border-ef-yellow bg-ef-yellow text-ef-void'
                                : 'border border-ef-border bg-ef-well text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                            }`}
                          >
                            {cnt}×
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
