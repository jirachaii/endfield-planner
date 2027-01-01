import { useEffect, useMemo } from 'react';
import { ArrowRight, BookOpen, Check, Compass, Sparkles, X } from 'lucide-react';
import { GAME_DATA, WEAPONS_BY_ID } from '../../engine/optimizer';
import type { AttributeKey, Element, OperatorRaw, WeaponRaw } from '../../types';
import { ELEMENT_STYLES, RARITY_BAR_COLORS, RARITY_COLORS } from '../constants';
import { ElementIcon, ProfessionIcon, WeaponTypeIcon } from '../icons/EndfieldIcons';
import { EssenceIcon, WeaponIcon } from './ItemIcon';
import { OperatorPlate } from './OperatorPlate';

export interface WeaponInspectorModalProps {
  weapon: WeaponRaw | null;
  owned: boolean;
  copyPotentials: number[];
  ownedOperatorIds: Set<string>;
  onClose: () => void;
  onSelectPilot?: (opId: string) => void;
  onInspectOperatorKit?: (opId: string) => void;
}

const ATTR_TERM_MAP: Record<AttributeKey, string[]> = {
  str: ['strength'],
  agi: ['agility'],
  int: ['intellect'],
  wil: ['will'],
};

const ELEMENT_KEYWORDS: Record<Element, string[]> = {
  Physical: ['physical', 'vulnerability', 'breach', 'crush', 'knockdown', 'lift'],
  Heat: ['heat', 'combustion', 'melting', 'pyro'],
  Electric: ['electric', 'electrification'],
  Cryo: ['cryo', 'solidification', 'shatter'],
  Nature: ['nature', 'corrosion'],
};

function stripAlluviumPrefix(name: string): string {
  return name.replace(/^Energy Alluvium:\s*/i, '').trim();
}

interface RankedUser {
  operator: OperatorRaw;
  isOfficialRec: boolean;
  reasons: string[];
  score: number;
}

function rankBestUsersForWeapon(weapon: WeaponRaw): RankedUser[] {
  const compatible = GAME_DATA.operators.filter(
    (op) => op.weaponType === weapon.weaponType
  );
  const attrTerm = (weapon.essenceTerms.attr || '').toLowerCase();
  const fullText = [
    weapon.essenceTerms.attr,
    weapon.essenceTerms.secondary,
    weapon.essenceTerms.skill,
    ...weapon.skills.map((s) => `${s.name} ${s.desc}`),
  ]
    .join(' ')
    .toLowerCase();

  const ranked: RankedUser[] = compatible.map((op) => {
    const isOfficialRec = op.recommendedWeaponIds.includes(weapon.id);
    const reasons: string[] = [];
    let score = 0;

    if (isOfficialRec) {
      score += 120;
      reasons.push('Official Recommended');
    }

    if (ATTR_TERM_MAP[op.mainAttr].some((k) => attrTerm.includes(k))) {
      score += 36;
      reasons.push(`Main Attr (${op.mainAttr.toUpperCase()})`);
    } else if (ATTR_TERM_MAP[op.subAttr].some((k) => attrTerm.includes(k))) {
      score += 18;
      reasons.push(`Sub Attr (${op.subAttr.toUpperCase()})`);
    } else if (attrTerm.includes('main attribute')) {
      score += 24;
      reasons.push('Universal Main Attr');
    }

    const elWords = ELEMENT_KEYWORDS[op.element];
    if (elWords.some((k) => fullText.includes(k))) {
      score += 30;
      reasons.push(`${op.element} Synergy`);
    } else if (
      op.element !== 'Physical' &&
      (fullText.includes('arts dmg') ||
        fullText.includes('arts intensity') ||
        fullText.includes('arts infliction'))
    ) {
      score += 20;
      reasons.push('Arts Synergy');
    }

    if (fullText.includes('atk +') || fullText.includes('critical')) {
      score += 8;
    }

    score += op.rarity * 2;
    return { operator: op, isOfficialRec, reasons, score };
  });

  ranked.sort((a, b) => {
    if (a.isOfficialRec !== b.isOfficialRec) return a.isOfficialRec ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.operator.name.localeCompare(b.operator.name);
  });

  return ranked;
}

export function WeaponInspectorModal({
  weapon,
  owned,
  copyPotentials,
  ownedOperatorIds,
  onClose,
  onSelectPilot,
  onInspectOperatorKit,
}: WeaponInspectorModalProps) {
  useEffect(() => {
    if (!weapon) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [weapon, onClose]);

  const rankedUsers = useMemo(
    () => (weapon ? rankBestUsersForWeapon(weapon) : []),
    [weapon]
  );

  const sharedWeapons = useMemo(() => {
    if (!weapon) return [];
    return (weapon.sharedEssenceWeaponIds || [])
      .filter((id) => id !== weapon.id)
      .map((id) => WEAPONS_BY_ID.get(id))
      .filter((w): w is WeaponRaw => Boolean(w))
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [weapon]);

  if (!weapon) return null;

  const rarityBar = RARITY_BAR_COLORS[weapon.rarity] ?? 'bg-ef-muted';
  const essencePills = [
    { role: 'ATTR', label: weapon.essenceTerms.attr },
    { role: 'STAT', label: weapon.essenceTerms.secondary },
    { role: 'SKILL', label: weapon.essenceTerms.skill },
  ].filter((p) => Boolean(p.label));

  const domains = (weapon.essenceDomains || []).map((d) =>
    stripAlluviumPrefix(d.name)
  );

  const officialUsers = rankedUsers.filter((u) => u.isOfficialRec);
  const otherBestUsers = rankedUsers.filter((u) => !u.isOfficialRec).slice(0, 6);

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
        aria-label={`${weapon.name} Weapon Details`}
        className="ef-frame flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden border border-ef-border-hi bg-ef-panel shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
      >
        {/* Top Rarity Bar */}
        <div className="flex h-[3px] w-full shrink-0">
          <div className={`w-24 shrink-0 ${rarityBar}`} />
          <div className="flex-1 bg-ef-border" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-ef-border bg-ef-void/90 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3.5">
            <WeaponIcon weapon={weapon} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
                <span className="inline-flex items-center gap-1 text-ef-yellow">
                  <WeaponTypeIcon weaponType={weapon.weaponType} size={11} />
                  {weapon.weaponType}
                </span>
                <span className={`font-bold ${RARITY_COLORS[weapon.rarity]}`}>
                  {'★'.repeat(weapon.rarity)}
                </span>
                {owned ? (
                  <span className="inline-flex items-center gap-1 bg-ef-ok/15 px-1.5 py-0.5 font-bold text-ef-ok">
                    <Check className="h-2.5 w-2.5" />
                    OWNED
                    {copyPotentials.length > 1
                      ? ` (${copyPotentials.map((p) => `P${p}`).join(' · ')})`
                      : ` (P${copyPotentials[0] ?? 0})`}
                  </span>
                ) : (
                  <span className="bg-ef-well px-1.5 py-0.5 text-ef-dim">UNOWNED</span>
                )}
              </div>

              <h2 className="mt-1 truncate font-display text-lg font-bold uppercase tracking-wide text-ef-ink">
                {weapon.name}
              </h2>

              <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] text-ef-muted">
                <span>
                  LV90 ATK <strong className="tabular-nums text-ef-ink">{weapon.baseAtkLv90}</strong>
                </span>
                <span className="text-ef-border-hi">·</span>
                <span>
                  LV80 ATK <strong className="tabular-nums text-ef-ink">{weapon.baseAtkLv80}</strong>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close weapon details"
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-ef-border-hi bg-ef-panel text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* 1. WEAPON STATS & SIGNATURE PASSIVE */}
          <section>
            <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-ef-yellow">
              <Sparkles className="h-3.5 w-3.5" />
              <span>WEAPON STATS &amp; PASSIVE SKILLS (MAX ESSENCE)</span>
            </div>

            <div className="space-y-2.5 bg-ef-well/75 p-4">
              {weapon.skills.slice(0, 2).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {weapon.skills.slice(0, 2).map((sk) => (
                    <div
                      key={sk.id}
                      className="flex items-center gap-2 bg-ef-panel px-3 py-1.5 font-mono text-xs"
                    >
                      <span className="text-[10px] uppercase text-ef-dim">{sk.name}</span>
                      <span className="font-bold text-ef-ink">{sk.desc}</span>
                    </div>
                  ))}
                </div>
              )}

              {weapon.skills[2] ? (
                <div className="border-t border-ef-border/50 pt-3">
                  <div className="font-mono text-xs font-bold uppercase tracking-wide text-ef-cyan">
                    {weapon.skills[2].name}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-ef-ink/90">
                    {weapon.skills[2].desc}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-ef-dim">No passive skill description recorded.</p>
              )}
            </div>
          </section>

          {/* 2. ESSENCE PRE-ENGRAVING & FARMING DOMAINS */}
          <section>
            <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-ef-cyan">
              <Compass className="h-3.5 w-3.5" />
              <span>ESSENCE TARGETS &amp; ENERGY ALLUVIUM DOMAINS</span>
            </div>

            <div className="space-y-3 bg-ef-well/75 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <EssenceIcon rarity={5} size={18} />
                {essencePills.map((pill) => (
                  <span
                    key={`${pill.role}-${pill.label}`}
                    className="inline-flex items-center gap-1.5 bg-ef-panel px-2.5 py-1 font-mono text-[11px]"
                  >
                    <span className="text-ef-dim">{pill.role}</span>
                    <span className="font-bold text-ef-yellow">{pill.label}</span>
                  </span>
                ))}
              </div>

              {domains.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ef-dim">
                    DROP DOMAINS ({domains.length})
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {domains.map((d) => (
                      <span
                        key={d}
                        className="bg-ef-panel px-2.5 py-1 font-mono text-[11px] text-ef-ink"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {sharedWeapons.length > 0 && (
                <div className="border-t border-ef-border/50 pt-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ef-dim">
                    SHARES EXACT ESSENCE POOL WITH ({sharedWeapons.length})
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {sharedWeapons.map((sw) => (
                      <span
                        key={sw.id}
                        className="inline-flex items-center gap-1.5 bg-ef-panel px-2 py-1 font-mono text-[10.5px] text-ef-muted"
                      >
                        <span className={`font-bold ${RARITY_COLORS[sw.rarity]}`}>
                          {sw.rarity}★
                        </span>
                        <span className="text-ef-ink">{sw.name}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 3. BEST OPERATORS FOR THIS WEAPON */}
          <section>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-ef-ok">
                BEST USERS ({weapon.weaponType.toUpperCase()} OPERATORS)
              </span>
              <span className="font-mono text-[10px] text-ef-dim">
                {rankedUsers.length} COMPATIBLE
              </span>
            </div>

            <div className="space-y-2">
              {[...officialUsers, ...otherBestUsers].map((entry) => {
                const op = entry.operator;
                const el = ELEMENT_STYLES[op.element];
                const isOpOwned = ownedOperatorIds.has(op.id);
                return (
                  <div
                    key={op.id}
                    className={`flex flex-wrap items-center justify-between gap-3 p-3 ${
                      entry.isOfficialRec
                        ? 'border-l-2 border-ef-yellow bg-ef-yellow/[0.06]'
                        : 'bg-ef-well/75'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <OperatorPlate operator={op} size="sm" unowned={!isOpOwned} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold uppercase text-ef-ink">
                            {op.name}
                          </span>
                          <span className={`font-mono text-[10px] font-bold ${RARITY_COLORS[op.rarity]}`}>
                            {op.rarity}★
                          </span>
                          {entry.isOfficialRec && (
                            <span className="bg-ef-yellow/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-yellow">
                              BEST MATCH · OFFICIAL REC
                            </span>
                          )}
                          {isOpOwned && (
                            <span className="bg-ef-ok/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-ok">
                              OWNED
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-ef-muted">
                          <span className={`inline-flex items-center gap-1 ${el.text}`}>
                            <ElementIcon element={op.element} size={10} />
                            {op.element}
                          </span>
                          <span className="text-ef-border-hi">·</span>
                          <span className="inline-flex items-center gap-1">
                            <ProfessionIcon profession={op.profession} size={10} />
                            {op.profession}
                          </span>
                          {entry.reasons.filter((r) => r !== 'Official Recommended').length > 0 && (
                            <>
                              <span className="text-ef-border-hi">·</span>
                              <span className="text-ef-cyan">
                                {entry.reasons
                                  .filter((r) => r !== 'Official Recommended')
                                  .join(' · ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {onInspectOperatorKit && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onInspectOperatorKit(op.id);
                          }}
                          className="inline-flex items-center gap-1 border border-ef-border-hi bg-ef-panel px-2 py-1 font-mono text-[10px] font-bold uppercase text-ef-muted transition hover:border-ef-yellow hover:text-ef-yellow"
                        >
                          <BookOpen className="h-3 w-3" /> KIT
                        </button>
                      )}
                      {onSelectPilot && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectPilot(op.id);
                          }}
                          className="ef-chamfer-sm inline-flex items-center gap-1 bg-ef-yellow/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
                        >
                          OPTIMIZE <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
