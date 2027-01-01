import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { GAME_DATA } from '../../engine/optimizer';
import type { Element, RosterPoolMode } from '../../types';
import { ELEMENT_STYLES, RARITY_COLORS } from '../constants';
import { ElementIcon, ProfessionIcon } from '../icons/EndfieldIcons';
import { OperatorPlate } from './OperatorPlate';
import { SectionHeader } from './SectionHeader';

interface PilotSelectorModalProps {
  open: boolean;
  selectedId: string;
  rosterMode: RosterPoolMode;
  ownedOperators: string[];
  operatorPotentials: Record<string, number>;
  title?: string;
  hidePotentials?: boolean;
  allowClear?: { label: string; onClear: () => void };
  onSelect: (opId: string) => void;
  onClose: () => void;
}

const ELEMENTS: Array<'All' | Element> = ['All', 'Electric', 'Heat', 'Cryo', 'Nature', 'Physical'];

export function PilotSelectorModal({
  open,
  selectedId,
  rosterMode,
  ownedOperators,
  operatorPotentials,
  title = 'FOCUS OPERATOR MATRIX',
  hidePotentials = false,
  allowClear,
  onSelect,
  onClose,
}: PilotSelectorModalProps) {
  const [query, setQuery] = useState('');
  const [elFilter, setElFilter] = useState<'All' | Element>('All');
  const [showUnownedInOwnedMode, setShowUnownedInOwnedMode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const ownedSet = useMemo(() => new Set(ownedOperators), [ownedOperators]);

  const filteredOps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAME_DATA.operators
      .filter((o) => {
        if (
          rosterMode === 'owned' &&
          !showUnownedInOwnedMode &&
          !ownedSet.has(o.id) &&
          o.id !== selectedId
        ) {
          return false;
        }
        if (elFilter !== 'All' && o.element !== elFilter) return false;
        if (
          q &&
          !o.name.toLowerCase().includes(q) &&
          !o.element.toLowerCase().includes(q) &&
          !o.profession.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.id === selectedId) return -1;
        if (b.id === selectedId) return 1;
        if (b.rarity !== a.rarity) return b.rarity - a.rarity;
        return a.name.localeCompare(b.name);
      });
  }, [query, elFilter, rosterMode, showUnownedInOwnedMode, ownedSet, selectedId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-ef-void/85 p-3 pt-10 backdrop-blur-sm sm:p-6 sm:pt-14"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Select Focus Operator"
    >
      <div
        className="ef-frame relative flex max-h-[82vh] w-full max-w-4xl flex-col overflow-hidden border border-ef-border-hi bg-ef-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top 3px accent bar */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className="ef-hazard-bar w-20 shrink-0" />
          <div className="flex-1 bg-ef-border" />
        </div>

        {/* Header */}
        <div className="border-b border-ef-border bg-ef-well px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <SectionHeader
              index="01"
              title={title}
              right={
                <span className="font-mono text-[11px] tabular-nums text-ef-muted">
                  {filteredOps.length} / {GAME_DATA.operators.length} OPS
                </span>
              }
              className="flex-1"
            />
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  allowClear.onClear();
                  onClose();
                }}
                className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition ${
                  !selectedId
                    ? 'border-ef-yellow bg-ef-yellow text-ef-void'
                    : 'border-ef-yellow/60 bg-ef-yellow/12 text-ef-yellow hover:bg-ef-yellow hover:text-ef-void'
                }`}
              >
                {allowClear.label}
              </button>
            )}
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-panel px-2 py-1 font-mono text-[10px] font-semibold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
            >
              <span>ESC</span>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Search + Element Filters */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ef-dim" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="SEARCH NAME / ELEMENT / CLASS..."
                className="w-full border border-ef-border bg-ef-panel py-1.5 pl-8 pr-2.5 font-mono text-xs text-ef-ink placeholder:text-ef-dim focus:border-ef-yellow focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {ELEMENTS.map((el) => {
                const active = elFilter === el;
                const style = el === 'All' ? null : ELEMENT_STYLES[el];
                return (
                  <button
                    key={el}
                    onClick={() => setElFilter(el)}
                    className={`inline-flex items-center gap-1 border px-2 py-1 font-mono text-[11px] font-semibold uppercase transition ${
                      active
                        ? 'border-ef-yellow bg-ef-yellow text-ef-void ef-chamfer-sm'
                        : 'border-ef-border bg-ef-panel text-ef-muted hover:border-ef-border-hi hover:text-ef-ink'
                    }`}
                  >
                    {el !== 'All' && (
                      <ElementIcon
                        element={el}
                        size={11}
                        className={active ? 'text-ef-void' : style?.text}
                      />
                    )}
                    <span>{el}</span>
                  </button>
                );
              })}
            </div>

            {rosterMode === 'owned' && (
              <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 font-mono text-[10px] uppercase text-ef-muted">
                <input
                  type="checkbox"
                  checked={showUnownedInOwnedMode}
                  onChange={(e) => setShowUnownedInOwnedMode(e.target.checked)}
                  className="accent-ef-yellow"
                />
                Show Unowned
              </label>
            )}
          </div>
        </div>

        {/* Compact Operator Grid */}
        <div className="flex-1 overflow-y-auto p-3.5">
          {filteredOps.length === 0 ? (
            <div className="border border-dashed border-ef-border bg-ef-well p-8 text-center font-mono text-xs text-ef-muted">
              NO MATCHING OPERATORS IN CURRENT FILTER.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {filteredOps.map((op) => {
                const isSelected = op.id === selectedId;
                const isOwned = ownedSet.has(op.id);
                const pot = operatorPotentials[op.id] ?? 0;
                const el = ELEMENT_STYLES[op.element];

                return (
                  <button
                    key={op.id}
                    onClick={() => {
                      onSelect(op.id);
                      onClose();
                    }}
                    className={`group flex items-center gap-2.5 border p-2 text-left transition ${
                      isSelected
                        ? 'border-ef-yellow bg-ef-yellow/[0.1] ef-chamfer-tr'
                        : isOwned || rosterMode === 'all'
                          ? 'border-ef-border bg-ef-well hover:border-ef-border-hi hover:bg-ef-elevated'
                          : 'border-dashed border-ef-border bg-ef-void/60 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <OperatorPlate
                      operator={op}
                      size="sm"
                      isPilot={isSelected}
                      unowned={rosterMode === 'owned' && !isOwned}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`truncate font-display text-sm font-bold ${
                            isSelected ? 'text-ef-yellow' : 'text-ef-ink'
                          }`}
                        >
                          {op.name}
                        </span>
                        <span className={`shrink-0 font-mono text-[10px] font-bold ${RARITY_COLORS[op.rarity]}`}>
                          {op.rarity}★
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px]">
                        <span className="inline-flex items-center gap-1 truncate text-ef-muted">
                          <ElementIcon element={op.element} size={10} className={el.text} />
                          <ProfessionIcon profession={op.profession} size={10} className="text-ef-dim" />
                          <span className="truncate">{op.profession}</span>
                        </span>
                        {!hidePotentials && (
                          <span
                            className={`shrink-0 px-1 font-mono text-[9px] font-bold ${
                              pot > 0
                                ? 'bg-ef-yellow/15 text-ef-yellow'
                                : 'text-ef-dim'
                            }`}
                          >
                            P{pot}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
