import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { getOperatorKit, WEAPONS_BY_ID } from '../../engine/optimizer';
import type { AttributeKey, LevelPreset, OperatorRaw } from '../../types';
import { ELEMENT_STYLES, RARITY_BAR_COLORS, RARITY_COLORS } from '../constants';
import { ElementIcon, ProfessionIcon, WeaponTypeIcon } from '../icons/EndfieldIcons';
import { WeaponIcon } from './ItemIcon';
import { OperatorPlate } from './OperatorPlate';
import { SectionHeader } from './SectionHeader';

interface KitInspectorModalProps {
  operator: OperatorRaw | null;
  potential: number;
  levelPreset: LevelPreset;
  ownedWeaponIds?: Set<string>;
  onClose: () => void;
}

const ATTR_LABELS: Record<AttributeKey, string> = {
  str: 'STR',
  agi: 'AGI',
  int: 'INT',
  wil: 'WIL',
};

/**
 * Cleanly interpolates Endfield raw description placeholders like `{poise:0}` or `{atk_scale:0%}`
 * using the skill's blackboard values, falling back gracefully when absent.
 */
function formatSkillDesc(
  rawDesc: string | undefined,
  bb: Record<string, number> | undefined,
  fallbackExtras?: Record<string, number | undefined>
): string {
  if (!rawDesc || !rawDesc.trim()) return 'No tactical description recorded in protocol manifest.';
  const merged: Record<string, number | undefined> = { ...(fallbackExtras || {}), ...(bb || {}) };
  return rawDesc.replace(/\{([a-zA-Z0-9_]+)(?:([+-]\d+(?:\.\d+)?))?(?::([^}]+))?\}/g, (_match, key: string, offsetStr?: string, fmt?: string) => {
    const base = merged[key];
    if (typeof base !== 'number' || Number.isNaN(base)) {
      return key.replace(/_/g, ' ');
    }
    const val = offsetStr ? base + Number(offsetStr) : base;
    if (fmt && fmt.includes('%')) {
      const decimals = fmt.includes('.0') ? 1 : 0;
      return `${(val * 100).toFixed(decimals)}%`;
    }
    if (fmt && fmt.includes('.0')) {
      return val.toFixed(1);
    }
    return Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
  });
}

export function KitInspectorModal({
  operator,
  potential,
  levelPreset,
  ownedWeaponIds,
  onClose,
}: KitInspectorModalProps) {
  const [statTier, setStatTier] = useState<LevelPreset>(levelPreset);

  useEffect(() => {
    setStatTier(levelPreset);
  }, [levelPreset, operator?.id]);

  useEffect(() => {
    if (!operator) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [operator, onClose]);

  if (!operator) return null;

  const kit = getOperatorKit(operator.id);
  const el = ELEMENT_STYLES[operator.element];
  const stats = statTier === 'lv80' ? operator.statsLv80 : operator.statsLv90;
  const recommendedWeapons = operator.recommendedWeaponIds
    .map((id) => WEAPONS_BY_ID.get(id))
    .filter((w): w is NonNullable<typeof w> => Boolean(w));

  const skillEntries = [
    {
      idx: '01',
      tag: 'BASIC ATTACK',
      group: operator.skills.basic,
      meta: `${operator.basicChain.hits} HITS · ${(
        (statTier === 'lv80'
          ? operator.basicChain.totalMultLv9 ?? operator.basicChain.totalMult * 0.8
          : operator.basicChain.totalMult) * 100
      ).toFixed(0)}% TOTAL · +${operator.basicChain.finalStrikeSp} SP`,
      extras: {
        poise: operator.basicChain.finalStrikeStagger,
        atb: operator.basicChain.finalStrikeSp,
      },
    },
    {
      idx: '02',
      tag: 'BATTLE SKILL',
      group: operator.skills.battle,
      meta: `COST ${kit.battle.spCost} SP · ${(kit.battle.mult * 100).toFixed(0)}% MULT · POISE ${kit.battle.poise}`,
      extras: { poise: kit.battle.poise },
    },
    {
      idx: '03',
      tag: 'COMBO SKILL',
      group: operator.skills.combo,
      meta: `CD ${kit.combo.cd}s · TRIGGER: ${kit.combo.triggerLabel.toUpperCase()}`,
      extras: { poise: kit.combo.poise, usp: kit.combo.uspGain },
    },
    {
      idx: '04',
      tag: 'ULTIMATE',
      group: operator.skills.ultimate,
      meta: `ENERGY ${kit.ultimate.energyCost} · CD ${kit.ultimate.cd}s · ${(kit.ultimate.mult * 100).toFixed(0)}% MULT`,
      extras: { poise: kit.ultimate.poise },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ef-void/85 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${operator.name} Tactical Kit Dossier`}
    >
      <div
        className="ef-frame relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden border border-ef-border-hi bg-ef-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top 3px Endfield hazard accent */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className="ef-hazard-bar w-24 shrink-0" />
          <div className="flex-1 bg-ef-border" />
        </div>

        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ef-border bg-ef-well px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <OperatorPlate operator={operator} size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold uppercase tracking-wide text-ef-ink">
                  {operator.name}
                </h2>
                <span className={`font-mono text-xs font-bold ${RARITY_COLORS[operator.rarity]}`}>
                  {'★'.repeat(operator.rarity)}
                </span>
                <span className="border border-ef-yellow/50 bg-ef-yellow/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-ef-yellow">
                  P{potential}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase">
                <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 ${el.badge}`}>
                  <ElementIcon element={operator.element} size={11} />
                  {operator.element}
                </span>
                <span className="inline-flex items-center gap-1 border border-ef-border bg-ef-panel px-1.5 py-0.5 text-ef-muted">
                  <ProfessionIcon profession={operator.profession} size={11} />
                  {operator.profession}
                </span>
                <span className="inline-flex items-center gap-1 border border-ef-border bg-ef-panel px-1.5 py-0.5 text-ef-muted">
                  <WeaponTypeIcon weaponType={operator.weaponType} size={11} />
                  {operator.weaponType}
                </span>
                <span className="text-ef-dim">
                  MAIN <strong className="text-ef-yellow">{ATTR_LABELS[operator.mainAttr]}</strong> · SUB{' '}
                  <strong className="text-ef-cyan">{ATTR_LABELS[operator.subAttr]}</strong>
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="inline-flex items-center gap-1.5 border border-ef-border-hi bg-ef-panel px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
          >
            <span>ESC</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Scrollable Dossier Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {/* 01 · Base Combat Parameters */}
          <section className="space-y-2.5">
            <SectionHeader
              index="01"
              title="COMBAT ATTRIBUTES"
              right={
                <div className="inline-flex border border-ef-border bg-ef-well p-0.5">
                  {(['lv90', 'lv80'] as const).map((tier) => (
                    <button
                      key={tier}
                      onClick={() => setStatTier(tier)}
                      className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase transition ${
                        statTier === tier
                          ? 'bg-ef-yellow text-ef-void'
                          : 'text-ef-muted hover:text-ef-ink'
                      }`}
                    >
                      {tier === 'lv90' ? 'LV90 · SK12' : 'LV80 · SK9'}
                    </button>
                  ))}
                </div>
              }
            />

            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
              {[
                { k: 'HP', v: stats.hp.toLocaleString(), hi: '' },
                { k: 'ATK', v: stats.atk.toLocaleString(), hi: '' },
                {
                  k: 'STR',
                  v: String(stats.str),
                  hi: operator.mainAttr === 'str' ? 'main' : operator.subAttr === 'str' ? 'sub' : '',
                },
                {
                  k: 'AGI',
                  v: String(stats.agi),
                  hi: operator.mainAttr === 'agi' ? 'main' : operator.subAttr === 'agi' ? 'sub' : '',
                },
                {
                  k: 'INT',
                  v: String(stats.int),
                  hi: operator.mainAttr === 'int' ? 'main' : operator.subAttr === 'int' ? 'sub' : '',
                },
                {
                  k: 'WIL',
                  v: String(stats.wil),
                  hi: operator.mainAttr === 'wil' ? 'main' : operator.subAttr === 'wil' ? 'sub' : '',
                },
                { k: 'CRIT', v: `${Math.round(stats.critRate * 100)}%`, hi: '' },
                { k: 'CDMG', v: `+${Math.round(stats.critDmg * 100)}%`, hi: '' },
              ].map((s) => (
                <div
                  key={s.k}
                  className={`border px-2.5 py-2 ${
                    s.hi === 'main'
                      ? 'border-ef-yellow/60 bg-ef-yellow/[0.07]'
                      : s.hi === 'sub'
                        ? 'border-ef-cyan/45 bg-ef-cyan/[0.05]'
                        : 'border-ef-border bg-ef-well'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase text-ef-dim">
                    <span>{s.k}</span>
                    {s.hi === 'main' && <span className="text-[9px] font-bold text-ef-yellow">MAIN</span>}
                    {s.hi === 'sub' && <span className="text-[9px] font-bold text-ef-cyan">SUB</span>}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ef-ink">
                    {s.v}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 02 · Combat Skills */}
          <section className="space-y-2.5">
            <SectionHeader index="02" title="SKILL PROTOCOLS" />
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {skillEntries.map((entry) => {
                const sub = entry.group?.skills?.[0];
                const bb = statTier === 'lv80' ? sub?.bbLv9 : sub?.bbLv12;
                return (
                  <div
                    key={entry.idx}
                    className="border border-ef-border bg-ef-well p-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 border-b border-ef-border pb-1.5">
                      <span className="shrink-0 whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-wider text-ef-yellow">
                        {entry.idx} // {entry.tag}
                      </span>
                      <span className="text-right font-mono text-[10px] leading-snug tabular-nums text-ef-muted">
                        {entry.meta}
                      </span>
                    </div>
                    <div className="mt-2 font-display text-sm font-bold text-ef-ink">
                      {entry.group?.name || entry.tag}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ef-muted">
                      {formatSkillDesc(entry.group?.desc, bb, entry.extras)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 03 · Talents */}
          <section className="space-y-2.5">
            <SectionHeader
              index="03"
              title="PASSIVE TALENTS"
              right={<span className="text-[10px] text-ef-cyan">{kit.talents.summary}</span>}
            />
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {operator.talents.map((t, i) => (
                <div key={t.id} className="border border-ef-border bg-ef-well p-3">
                  <div className="flex items-center gap-2">
                    <span className="bg-ef-elevated px-1.5 py-0.5 font-mono text-[10px] font-bold text-ef-cyan">
                      T{i + 1}
                    </span>
                    <span className="font-display text-sm font-bold text-ef-ink">{t.name}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ef-muted">
                    {formatSkillDesc(t.desc, t.bb)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 04 · Potentials (P1 - P5) */}
          <section className="space-y-2.5">
            <SectionHeader
              index="04"
              title="POTENTIAL MATRIX"
              right={<span className="text-[10px] text-ef-yellow">CURRENTLY P{potential}</span>}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {operator.potentials.map((p) => {
                const unlocked = p.level <= potential;
                return (
                  <div
                    key={p.level}
                    className={`border p-2.5 transition ${
                      unlocked
                        ? 'border-ef-yellow/60 bg-ef-yellow/[0.06]'
                        : 'border-ef-border bg-ef-well/70 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`font-mono text-xs font-bold ${
                          unlocked ? 'text-ef-yellow' : 'text-ef-dim'
                        }`}
                      >
                        P{p.level}
                      </span>
                      {unlocked && (
                        <span className="bg-ef-yellow px-1 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-void">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-display text-xs font-bold text-ef-ink">
                      {p.name}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-ef-muted">
                      {formatSkillDesc(p.desc, p.bb)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 05 · Official Recommended Weapons */}
          {recommendedWeapons.length > 0 && (
            <section className="space-y-2.5">
              <SectionHeader
                index="05"
                title="OFFICIAL RECOMMENDED WEAPONS"
                accent="cyan"
                right={
                  <span className="text-[10px] text-ef-muted">
                    {recommendedWeapons.length} PRESETS
                  </span>
                }
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {recommendedWeapons.map((w, idx) => {
                  const owned = ownedWeaponIds ? ownedWeaponIds.has(w.id) : false;
                  const rarityBar = RARITY_BAR_COLORS[w.rarity] ?? 'bg-ef-muted';
                  return (
                    <div
                      key={w.id}
                      className="relative overflow-hidden border border-ef-border bg-ef-well py-2.5 pl-3.5 pr-3"
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute inset-y-0 left-0 w-[3px] ${rarityBar}`}
                      />
                      <div className="flex items-start gap-2.5">
                        <WeaponIcon weapon={w} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-ef-dim">
                              REC 0{idx + 1} ·{' '}
                              <span className={`font-bold ${RARITY_COLORS[w.rarity]}`}>{w.rarity}★</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] tabular-nums text-ef-muted">
                                ATK {statTier === 'lv80' ? w.baseAtkLv80 : w.baseAtkLv90}
                              </span>
                              {owned && (
                                <span
                                  title="Owned in Manifest"
                                  className="inline-flex items-center gap-0.5 bg-ef-ok/15 px-1 py-0.2 font-mono text-[9px] font-bold text-ef-ok"
                                >
                                  <Check className="h-2.5 w-2.5" /> OWN
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-1 truncate font-display text-sm font-bold text-ef-ink">
                            {w.name}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {[w.essenceTerms.attr, w.essenceTerms.secondary, w.essenceTerms.skill]
                              .filter(Boolean)
                              .map((term) => (
                                <span
                                  key={term}
                                  className="border border-ef-border bg-ef-panel px-1.5 py-0.2 font-mono text-[9px] text-ef-muted"
                                >
                                  {term}
                                </span>
                              ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
