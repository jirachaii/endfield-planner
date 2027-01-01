import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Pin,
  Share2,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import { OPERATORS_BY_ID, WEAPONS_BY_ID } from '../engine/optimizer';
import { computeMemberAlternativesAsync } from '../engine/workerClient';
import type {
  MemberAlternatives,
  MemberResult,
  OptimizerSettings,
  RotationStep,
  TeamResult,
} from '../types';
import {
  ELEMENT_STYLES,
  formatDeltaPct,
  formatDps,
  formatGearPieceStatPairs,
  RARITY_BAR_COLORS,
  RARITY_COLORS,
} from './constants';
import { EssenceIcon, GearIcon, WeaponIcon } from './components/ItemIcon';
import { OperatorPlate } from './components/OperatorPlate';
import { SectionHeader } from './components/SectionHeader';
import {
  ElementIcon,
  GearPartIcon,
  ProfessionIcon,
  WeaponTypeIcon,
} from './icons/EndfieldIcons';

interface TeamDetailProps {
  team: TeamResult;
  settings: OptimizerSettings;
  baselineDps?: number;
  baselineLabel?: string;
  onSetAsBaseline?: (team: TeamResult) => void;
  onShareTeam?: (team: TeamResult) => void;
  shareCopied?: boolean;
  onSelectPilot?: (opId: string) => void;
  onInspectKit?: (opId: string) => void;
}

const PHASE_BADGE: Record<RotationStep['phase'], { label: string; cls: string }> = {
  pilot_loop: {
    label: 'PILOT LOOP',
    cls: 'border-ef-yellow/60 bg-ef-yellow/15 text-ef-yellow',
  },
  setup_bs: {
    label: 'SETUP BS',
    cls: 'border-ef-cyan/50 bg-ef-cyan/12 text-ef-cyan',
  },
  sp_dump: {
    label: 'SP DUMP',
    cls: 'border-el-heat/50 bg-el-heat/12 text-el-heat',
  },
  combo_ult: {
    label: 'COMBO / ULT',
    cls: 'border-ef-ok/50 bg-ef-ok/12 text-ef-ok',
  },
};

function formatBuildSummaryMarkdown(team: TeamResult, settings: OptimizerSettings): string {
  const ordered = [...team.members].sort((a, b) =>
    a.isControlled ? -1 : b.isControlled ? 1 : b.dps.total - a.dps.total
  );
  const lvl = settings.levelPreset === 'lv80' ? 'Lv80/Sk9' : 'Lv90/Sk12';
  const tgt = settings.targetMode === 'aoe' ? '3T AoE' : '1T Boss';
  const art = settings.gearArtifice === 'max' ? 'Artifice 3/3' : 'Base 0/3';
  const lines: string[] = [
    `**ENDFIELD SQUAD BUILD** — **${formatDps(team.totalDps)} DPS** (${lvl} · ${tgt} · ${art})`,
    `SP +${team.synergy.spGeneratedPerSec}/s · Stagger ${Math.round(team.synergy.staggerUptime * 100)}%${team.synergy.hasSustain ? ' · Sustain' : ''}`,
    '',
  ];

  for (const m of ordered) {
    const role = m.isControlled ? '[PILOT]' : '[AI]';
    const share = team.totalDps > 0 ? ((m.dps.total / team.totalDps) * 100).toFixed(1) : '0.0';
    const suitName = m.gear.activeSuit ? `3pc ${m.gear.activeSuit.name}` : 'Flex Mix';
    const ess = [
      m.weapon.essenceTerms.attr,
      m.weapon.essenceTerms.secondary,
      m.weapon.essenceTerms.skill,
    ]
      .filter(Boolean)
      .join(' / ');
    lines.push(
      `• **${role} ${m.operator.name} (P${m.potential})** — ${formatDps(m.dps.total)} DPS (${share}%)`
    );
    lines.push(`  Weapon: ${m.weapon.name} (${m.weapon.rarity}★ P${m.weaponPotential}) | Essence: ${ess || 'N/A'}`);
    lines.push(
      `  Gear (${suitName}): ${m.gear.body.name} / ${m.gear.gloves.name} / ${m.gear.kit1.name} / ${m.gear.kit2.name}`
    );
  }
  return lines.join('\n');
}

function buildSettingsSignature(settings: OptimizerSettings): string {
  return [
    settings.weaponMode,
    settings.potentialMode,
    settings.weaponHasEssence ? '1' : '0',
    settings.gearArtifice,
    settings.enemyDef,
    settings.enemyRes,
    settings.uniqueSixStarWeapons === false ? '0' : '1',
    settings.targetMode || 'boss',
    settings.levelPreset || 'lv90',
    settings.ownedWeapons.length,
  ].join('|');
}

function MemberDossier({
  team,
  member,
  settings,
  alternativesCache,
  onSelectPilot,
  onInspectKit,
}: {
  team: TeamResult;
  member: MemberResult;
  settings: OptimizerSettings;
  alternativesCache: React.MutableRefObject<Map<string, MemberAlternatives>>;
  onSelectPilot?: (opId: string) => void;
  onInspectKit?: (opId: string) => void;
}) {
  const [altOpen, setAltOpen] = useState(false);
  const [altData, setAltData] = useState<MemberAlternatives | null>(null);
  const [altLoading, setAltLoading] = useState(false);

  const settingsSig = useMemo(() => buildSettingsSignature(settings), [settings]);
  const cacheKey = `${team.id}::${member.operator.id}::${settingsSig}`;

  useEffect(() => {
    const cached = alternativesCache.current.get(cacheKey) || null;
    setAltData(cached);
    setAltLoading(false);
  }, [cacheKey, alternativesCache]);

  useEffect(() => {
    if (!altOpen) return;
    const cached = alternativesCache.current.get(cacheKey);
    if (cached) {
      setAltData(cached);
      setAltLoading(false);
      return;
    }
    let cancelled = false;
    setAltLoading(true);
    computeMemberAlternativesAsync(team, member.operator.id, settings)
      .then((res) => {
        if (cancelled || !res) return;
        alternativesCache.current.set(cacheKey, res);
        setAltData(res);
        setAltLoading(false);
      })
      .catch(() => {
        if (!cancelled) setAltLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [altOpen, cacheKey, team, member.operator.id, settings, alternativesCache]);

  const el = ELEMENT_STYLES[member.operator.element];
  const dpsShare = team.totalDps > 0 ? (member.dps.total / team.totalDps) * 100 : 0;
  const suitId = member.gear.activeSuit?.id || '';
  const isOfficialRec = member.operator.recommendedWeaponIds.includes(member.weapon.id);
  const weaponAtk =
    settings.levelPreset === 'lv80' ? member.weapon.baseAtkLv80 : member.weapon.baseAtkLv90;
  const weaponRarityBar = RARITY_BAR_COLORS[member.weapon.rarity] ?? 'bg-ef-muted';

  const dpsParts = [
    { key: 'BASIC', value: member.dps.basic, color: 'bg-ef-yellow' },
    { key: 'BATTLE', value: member.dps.battle, color: 'bg-ef-cyan' },
    { key: 'COMBO', value: member.dps.combo, color: 'bg-rar-4' },
    { key: 'ULT', value: member.dps.ultimate, color: 'bg-el-heat' },
    { key: 'STATUS/REACT', value: member.dps.reactions, color: 'bg-ef-ok' },
  ];

  const slots = [
    { code: '01 // BODY', part: 'body' as const, piece: member.gear.body },
    { code: '02 // GLOVES', part: 'gloves' as const, piece: member.gear.gloves },
    { code: '03 // KIT I', part: 'kit1' as const, piece: member.gear.kit1 },
    { code: '04 // KIT II', part: 'kit2' as const, piece: member.gear.kit2 },
  ];

  const essencePills = [
    { role: 'ATTR', label: member.weapon.essenceTerms.attr },
    { role: 'STAT', label: member.weapon.essenceTerms.secondary },
    { role: 'SKILL', label: member.weapon.essenceTerms.skill },
  ].filter((p) => Boolean(p.label));

  return (
    <div className="ef-frame border border-ef-border bg-ef-panel p-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN (5/12): Identity, DPS Split, Weapon + Essence, Combat Stats */}
        <div className="space-y-3.5 lg:col-span-5">
          {/* Operator Header */}
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ef-border pb-3">
            <div className="flex items-center gap-3">
              <OperatorPlate operator={member.operator} size="md" isPilot={member.isControlled} />
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                      member.isControlled
                        ? 'bg-ef-yellow text-ef-void ef-chamfer-sm'
                        : 'border border-ef-border bg-ef-well text-ef-muted'
                    }`}
                  >
                    {member.isControlled ? 'PILOT' : 'AI UNIT'}
                  </span>
                  <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] ${el.badge}`}>
                    <ElementIcon element={member.operator.element} size={10} />
                    {member.operator.element}
                  </span>
                  <span className="inline-flex items-center gap-1 border border-ef-border bg-ef-well px-1.5 py-0.5 font-mono text-[10px] text-ef-muted">
                    <ProfessionIcon profession={member.operator.profession} size={10} />
                    {member.operator.profession}
                  </span>
                  {member.isProvisional && (
                    <span
                      title="Auto-extracted Day-1 provisional kit from official game tables — bespoke passives pending."
                      className="border border-ef-warn/60 bg-ef-warn/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ef-warn"
                    >
                      PROVISIONAL KIT
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <h3 className="font-display text-lg font-bold uppercase tracking-wide text-ef-ink">
                    {member.operator.name}
                  </h3>
                  <span
                    className={`px-1.5 py-0.2 font-mono text-[11px] font-bold ${
                      member.potential > 0
                        ? 'border border-ef-yellow/50 bg-ef-yellow/15 text-ef-yellow'
                        : 'border border-ef-border bg-ef-well text-ef-muted'
                    }`}
                  >
                    P{member.potential}
                  </span>
                  <span className={`font-mono text-xs font-bold ${RARITY_COLORS[member.operator.rarity]}`}>
                    {'★'.repeat(member.operator.rarity)}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-xl font-bold tabular-nums text-ef-ink">
                {formatDps(member.dps.total)}
              </div>
              <div className="font-mono text-[11px] font-semibold tabular-nums text-ef-yellow">
                {dpsShare.toFixed(1)}% SHARE
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {onInspectKit && (
              <button
                onClick={() => onInspectKit(member.operator.id)}
                className="inline-flex items-center gap-1.5 border border-ef-border-hi bg-ef-well px-2.5 py-1 font-mono text-[11px] font-semibold uppercase text-ef-ink transition hover:border-ef-yellow hover:text-ef-yellow"
              >
                <BookOpen className="h-3 w-3" /> Inspect Kit
              </button>
            )}
            {!member.isControlled && onSelectPilot && (
              <button
                onClick={() => onSelectPilot(member.operator.id)}
                className="inline-flex items-center gap-1 border border-ef-yellow/50 bg-ef-yellow/10 px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
              >
                Pilot This Op →
              </button>
            )}
          </div>

          {/* DPS Split Stacked Bar + Aligned Mono Table */}
          <div className="border border-ef-border bg-ef-well p-3">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-ef-muted">
              <span>[ // DPS DISTRIBUTION ]</span>
              <span className="tabular-nums text-ef-dim">30s SIM CYCLE</span>
            </div>
            <div className="mt-2 flex h-2.5 w-full overflow-hidden bg-ef-void">
              {dpsParts.map((p) => {
                const w = member.dps.total > 0 ? (p.value / member.dps.total) * 100 : 0;
                if (w < 0.4) return null;
                return (
                  <div
                    key={p.key}
                    style={{ width: `${w}%` }}
                    className={`${p.color} border-r border-ef-void last:border-r-0`}
                    title={`${p.key}: ${formatDps(p.value)}/s (${w.toFixed(1)}%)`}
                  />
                );
              })}
            </div>
            <div className="mt-2.5 space-y-1 font-mono text-[11px] tabular-nums">
              {dpsParts.map((p) => {
                const pct = member.dps.total > 0 ? (p.value / member.dps.total) * 100 : 0;
                return (
                  <div key={p.key} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ef-muted">
                      <span className={`h-2 w-2 shrink-0 ${p.color}`} />
                      {p.key}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span className="text-ef-ink">{formatDps(p.value)}</span>
                      <span className="w-10 text-right text-[10px] text-ef-dim">
                        {pct.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Weapon Protocol Module + Official Essence Pre-Engraving */}
          <div className="relative overflow-hidden border border-ef-border bg-ef-well py-3 pl-3.5 pr-3">
            <span
              aria-hidden="true"
              className={`absolute inset-y-0 left-0 w-[3px] ${weaponRarityBar}`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ef-muted">
                <WeaponTypeIcon weaponType={member.weapon.weaponType} size={13} className="text-ef-yellow" />
                [ // WEAPON PROTOCOL ]
              </span>
              <div className="flex items-center gap-1.5">
                {isOfficialRec && (
                  <span className="bg-ef-yellow px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-void">
                    OFFICIAL REC
                  </span>
                )}
                <span className={`font-mono text-[11px] font-bold ${RARITY_COLORS[member.weapon.rarity]}`}>
                  {member.weapon.rarity}★
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ef-muted">
                  ATK {weaponAtk}
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-3">
              <WeaponIcon weapon={member.weapon} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-base font-bold leading-tight text-ef-ink">
                    {member.weapon.name}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 font-mono text-[10px] font-bold ${
                      member.weaponPotential > 0
                        ? 'border border-ef-cyan/50 bg-ef-cyan/15 text-ef-cyan'
                        : 'border border-ef-border bg-ef-panel text-ef-muted'
                    }`}
                  >
                    P{member.weaponPotential}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] uppercase text-ef-muted">
                  {member.weapon.weaponType} · BASE ATK{' '}
                  <strong className="tabular-nums text-ef-ink">{weaponAtk}</strong>
                </div>
              </div>
            </div>

            {/* Official Essence Pre-Engraving */}
            <div className="mt-2.5 border-t border-ef-border/80 pt-2">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ef-dim">
                <EssenceIcon rarity={5} size={16} />
                <span>ESSENCE PRE-ENGRAVING</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {essencePills.length > 0 ? (
                  essencePills.map((pill) => (
                    <span
                      key={`${pill.role}-${pill.label}`}
                      className="ef-chamfer-sm inline-flex items-center gap-1 border border-ef-border-hi bg-ef-panel px-2 py-0.5 font-mono text-[10px]"
                    >
                      <span className="text-ef-dim">{pill.role}</span>
                      <span className="font-semibold text-ef-yellow">{pill.label}</span>
                    </span>
                  ))
                ) : (
                  member.essenceTargets.map((et) => (
                    <span
                      key={et}
                      className="ef-chamfer-sm border border-ef-border-hi bg-ef-panel px-2 py-0.5 font-mono text-[10px] text-ef-yellow"
                    >
                      {et}
                    </span>
                  ))
                )}
              </div>

              {member.weapon.essenceDomains.length > 0 && (
                <div className="mt-2 text-[11px] leading-snug text-ef-muted">
                  <span className="font-mono text-[10px] uppercase text-ef-dim">DOMAINS: </span>
                  {member.weapon.essenceDomains
                    .map((d) => d.name.replace(/^Energy Alluvium:\s*/i, ''))
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (7/12): 2x2 Hardware Gear Matrix + Combat Telemetry + Alternatives */}
        <div className="flex flex-col space-y-3 lg:col-span-7">
          <div className="space-y-2.5">
            <SectionHeader
              title="3+1 T4 GEAR MATRIX"
              accent="cyan"
              right={
                <span className="border border-ef-cyan/40 bg-ef-cyan/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-cyan">
                  {member.gear.activeSuit ? `3PC ${member.gear.activeSuit.name}` : 'RAW STAT MIX'}
                </span>
              }
            />

            {/* Active 3-Piece Set Bonus Plate */}
            {member.gear.activeSuit && (
              <div className="border border-ef-border-hi bg-ef-well px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ef-cyan">
                    ACTIVE 3-PIECE PROTOCOL · {member.gear.activeSuit.name}
                  </span>
                  <span className="font-mono text-[10px] text-ef-dim">
                    {settings.gearArtifice === 'max' ? 'ARTIFICE 3/3' : 'BASE 0/3'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ef-muted">
                  {member.gear.activeSuit.desc}
                </p>
              </div>
            )}

            {/* 2x2 Hardware Gear Matrix */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {slots.map(({ code, part, piece }) => {
                const isFlex = Boolean(suitId && piece.suitId !== suitId);
                const statPairs = formatGearPieceStatPairs(piece, settings.gearArtifice);

                return (
                  <div
                    key={code}
                    className={`flex flex-col overflow-hidden border transition ${
                      isFlex
                        ? 'border-ef-yellow/55 bg-ef-elevated/80'
                        : 'border-ef-border bg-ef-well'
                    }`}
                  >
                    {/* Top Slot Strip */}
                    <div
                      className={`flex items-center justify-between gap-2 border-b px-2.5 py-1.5 ${
                        isFlex
                          ? 'ef-hazard-subtle border-ef-yellow/35'
                          : 'border-ef-border bg-ef-panel/60'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-muted">
                        <GearPartIcon
                          part={part}
                          size={12}
                          className={isFlex ? 'text-ef-yellow' : 'text-ef-cyan'}
                        />
                        {code}
                      </span>
                      {isFlex ? (
                        <span className="bg-ef-yellow px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-void">
                          FLEX STAT-STICK
                        </span>
                      ) : (
                        <span className="truncate font-mono text-[9px] uppercase text-ef-dim">
                          {piece.suitName || 'IN-SET'}
                        </span>
                      )}
                    </div>

                    {/* Piece Body */}
                    <div className="flex-1 p-2.5">
                      <div className="flex items-center gap-2.5">
                        <GearIcon piece={piece} partSlot={part} isFlex={isFlex} size="md" />
                        <div
                          className="min-w-0 flex-1 font-display text-sm font-bold leading-snug text-ef-ink"
                          title={piece.name}
                        >
                          {piece.name}
                        </div>
                      </div>
                      <div className="mt-2 space-y-1 font-mono text-[11px]">
                        {statPairs.map((sp) => (
                          <div
                            key={sp.label}
                            className="flex items-center justify-between gap-2 border-b border-ef-border/40 pb-0.5 last:border-b-0 last:pb-0"
                          >
                            <span className="text-ef-muted">{sp.label}</span>
                            <span className="font-semibold tabular-nums text-ef-ink">
                              {sp.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4-Column Combat Telemetry Strip + Combo & Buff Status */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] sm:grid-cols-4">
              <div className="border border-ef-border bg-ef-well px-2.5 py-2">
                <div className="text-[9px] uppercase text-ef-dim">FINAL ATK</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-ef-ink">
                  {member.stats.finalAtk.toLocaleString()}
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well px-2.5 py-2">
                <div className="text-[9px] uppercase text-ef-dim">CRIT / ARTS INT</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-ef-ink">
                  {Math.round(member.stats.critRate * 100)}% / {member.stats.artsIntensity}
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well px-2.5 py-2">
                <div className="text-[9px] uppercase text-ef-dim">DMG / AMP / SUSC</div>
                <div className="mt-0.5 text-[11px] font-bold tabular-nums text-ef-ink">
                  +{Math.round(member.stats.dmgBonusTotal * 100)}% / +{Math.round(member.stats.ampTotal * 100)}% / +
                  {Math.round(member.stats.suscTotal * 100)}%
                </div>
              </div>
              <div className="border border-ef-border bg-ef-well px-2.5 py-2">
                <div className="text-[9px] uppercase text-ef-dim">CASTS / 30s</div>
                <div className="mt-0.5 text-[11px] font-bold tabular-nums text-ef-ink">
                  BS {member.castsPer30s.battle} · CB {member.castsPer30s.combo} · U {member.castsPer30s.ultimate}
                </div>
              </div>
            </div>

            <div className="border border-ef-border bg-ef-well px-2.5 py-2">
              <div className="flex items-start gap-2 text-xs">
                <span
                  className={`mt-0.5 shrink-0 px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase ${
                    member.comboTriggered
                      ? 'bg-ef-ok/15 text-ef-ok'
                      : 'bg-ef-danger/15 text-ef-danger'
                  }`}
                >
                  {member.comboTriggered ? 'PASS' : 'FAIL'}
                </span>
                <span className={member.comboTriggered ? 'text-ef-muted' : 'text-ef-danger'}>
                  {member.comboTriggerReason}
                </span>
              </div>

              {member.activeBuffsProvided.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-ef-border/70 pt-2">
                  {member.activeBuffsProvided.map((b, bIdx) => (
                    <span
                      key={`${b}-${bIdx}`}
                      className="border border-ef-ok/35 bg-ef-ok/10 px-1.5 py-0.5 font-mono text-[10px] text-ef-ok"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Expandable Top 3 Alternative Weapons & Gear Sets Tray */}
          <div className="border border-ef-border bg-ef-well">
            <button
              onClick={() => setAltOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-ef-elevated"
            >
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ef-ink">
                [ // TOP 3 ALTERNATIVE WEAPONS & GEAR SETS ]
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-ef-yellow">
                {altOpen ? 'HIDE' : 'COMPUTE'}
                {altOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </span>
            </button>

            {altOpen && (
              <div className="border-t border-ef-border p-3">
                {altLoading && !altData ? (
                  <div className="ef-scanline border border-ef-border bg-ef-panel px-3 py-4 text-center font-mono text-[11px] uppercase tracking-wider text-ef-yellow">
                    COMPUTING RUNNER-UP WEAPONS & 3PC GEAR MATRICES...
                  </div>
                ) : altData ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {/* Runner-Up Weapons */}
                    <div>
                      <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                        RUNNER-UP WEAPONS
                      </div>
                      {altData.weapons.length === 0 ? (
                        <div className="border border-ef-border bg-ef-panel p-2.5 font-mono text-[11px] text-ef-dim">
                          No alternate weapons in current pool.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {altData.weapons.slice(0, 3).map((alt, i) => {
                            const teamDelta = alt.teamDpsDeltaPct * 100;
                            const selfDelta = alt.personalDpsDeltaPct * 100;
                            const rBar = RARITY_BAR_COLORS[alt.weapon.rarity] ?? 'bg-ef-muted';
                            return (
                              <div
                                key={`${alt.weapon.id}-${i}`}
                                className="relative overflow-hidden border border-ef-border bg-ef-panel py-2 pl-3 pr-2.5"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`absolute inset-y-0 left-0 w-[3px] ${rBar}`}
                                />
                                <div className="flex items-center gap-2">
                                  <WeaponIcon weapon={alt.weapon} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1">
                                      <div className="flex min-w-0 items-center gap-1.5">
                                        <span className={`shrink-0 font-mono text-[10px] font-bold ${RARITY_COLORS[alt.weapon.rarity]}`}>
                                          {alt.weapon.rarity}★
                                        </span>
                                        <span className="font-display text-xs font-bold leading-snug text-ef-ink">
                                          {alt.weapon.name}
                                        </span>
                                        <span className="shrink-0 font-mono text-[9px] text-ef-dim">
                                          P{alt.weaponPotential}
                                        </span>
                                      </div>
                                      {alt.isBudgetChoice && (
                                        <span className="shrink-0 border border-ef-cyan/50 bg-ef-cyan/15 px-1 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-cyan">
                                          ≤5★ BUDGET
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums">
                                      <span className="text-ef-muted">
                                        TEAM{' '}
                                        <strong className={teamDelta >= 0 ? 'text-ef-ok' : 'text-ef-danger'}>
                                          {teamDelta >= 0 ? '+' : ''}
                                          {teamDelta.toFixed(1)}%
                                        </strong>
                                      </span>
                                      <span className="text-ef-dim">
                                        SELF{' '}
                                        <strong className={selfDelta >= 0 ? 'text-ef-ok' : 'text-ef-muted'}>
                                          {selfDelta >= 0 ? '+' : ''}
                                          {selfDelta.toFixed(1)}%
                                        </strong>
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Runner-Up 3pc Gear Suits */}
                    <div>
                      <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ef-dim">
                        RUNNER-UP 3PC GEAR SUITS
                      </div>
                      {altData.gearSuits.length === 0 ? (
                        <div className="border border-ef-border bg-ef-panel p-2.5 font-mono text-[11px] text-ef-dim">
                          No alternate 3pc suits evaluated.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {altData.gearSuits.slice(0, 3).map((alt, i) => {
                            const teamDelta = alt.teamDpsDeltaPct * 100;
                            const selfDelta = alt.personalDpsDeltaPct * 100;
                            return (
                              <div
                                key={`${alt.suit?.id || 'flex'}-${i}`}
                                className="flex items-center gap-2 border border-ef-border bg-ef-panel px-2.5 py-2"
                              >
                                <GearIcon piece={alt.gear.body} partSlot="body" size="sm" />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-display text-xs font-bold text-ef-ink">
                                    {alt.suit ? `3pc ${alt.suit.name}` : 'Raw Stat Flex Mix'}
                                  </div>
                                  <div className="mt-0.5 truncate font-mono text-[9px] text-ef-dim">
                                    {alt.gear.body.name} · {alt.gear.gloves.name}
                                  </div>
                                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums">
                                    <span className="text-ef-muted">
                                      TEAM{' '}
                                      <strong className={teamDelta >= 0 ? 'text-ef-ok' : 'text-ef-danger'}>
                                        {teamDelta >= 0 ? '+' : ''}
                                        {teamDelta.toFixed(1)}%
                                      </strong>
                                    </span>
                                    <span className="text-ef-dim">
                                      SELF{' '}
                                      <strong className={selfDelta >= 0 ? 'text-ef-ok' : 'text-ef-muted'}>
                                        {selfDelta >= 0 ? '+' : ''}
                                        {selfDelta.toFixed(1)}%
                                      </strong>
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="font-mono text-[11px] text-ef-dim">
                    No alternative data available.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TeamDetail({
  team,
  settings,
  baselineDps,
  baselineLabel,
  onSetAsBaseline,
  onShareTeam,
  shareCopied = false,
  onSelectPilot,
  onInspectKit,
}: TeamDetailProps) {
  const orderedMembers = useMemo(
    () =>
      [...team.members].sort((a, b) =>
        a.isControlled ? -1 : b.isControlled ? 1 : b.dps.total - a.dps.total
      ),
    [team.members]
  );

  const [focusedOpId, setFocusedOpId] = useState<string>(team.controlledId);
  const [viewAll4, setViewAll4] = useState<boolean>(false);
  const [rotationOpen, setRotationOpen] = useState<boolean>(false);
  const [essenceRouteOpen, setEssenceRouteOpen] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const alternativesCache = useRef<Map<string, MemberAlternatives>>(new Map());

  useEffect(() => {
    if (!team.memberIds.includes(focusedOpId)) {
      setFocusedOpId(team.controlledId);
    }
  }, [team.id, team.controlledId, team.memberIds, focusedOpId]);

  const focusedMember =
    orderedMembers.find((m) => m.operator.id === focusedOpId) || orderedMembers[0];

  const delta = baselineDps ? formatDeltaPct(team.totalDps, baselineDps) : null;

  // Group all 4 squad weapons by Energy Alluvium farming domain + detect exact shared essence keys
  const essenceFarmingSummary = useMemo(() => {
    const byDomain = new Map<
      string,
      { domainId: string; domainName: string; entries: { opName: string; weaponName: string; weaponId: string }[] }
    >();
    const squadWeaponIds = new Set(orderedMembers.map((m) => m.weapon.id));
    const exactSharedPairs: string[] = [];

    for (const m of orderedMembers) {
      for (const dom of m.weapon.essenceDomains) {
        const existing = byDomain.get(dom.id) || {
          domainId: dom.id,
          domainName: dom.name,
          entries: [],
        };
        existing.entries.push({
          opName: m.operator.name,
          weaponName: m.weapon.name,
          weaponId: m.weapon.id,
        });
        byDomain.set(dom.id, existing);
      }

      for (const sharedId of m.weapon.sharedEssenceWeaponIds || []) {
        if (squadWeaponIds.has(sharedId) && m.weapon.id < sharedId) {
          const other = WEAPONS_BY_ID.get(sharedId);
          if (other) {
            exactSharedPairs.push(`${m.weapon.name} ↔ ${other.name}`);
          }
        }
      }
    }

    const domains = [...byDomain.values()].sort(
      (a, b) => b.entries.length - a.entries.length || a.domainName.localeCompare(b.domainName)
    );
    const sharedDomainCount = domains.filter((d) => d.entries.length >= 2).length;

    return { domains, sharedDomainCount, exactSharedPairs };
  }, [orderedMembers]);

  const handleCopySummary = async () => {
    const text = formatBuildSummaryMarkdown(team, settings);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="space-y-4">
      {/* TOP SQUAD TELEMETRY BANNER */}
      <div className="ef-frame border border-ef-border bg-ef-panel p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-ef-yellow">
                [ // 03 · TACTICAL SQUAD DOSSIER ]
              </span>
              {team.synergy.hasSustain && (
                <span className="inline-flex items-center gap-1 border border-ef-ok/40 bg-ef-ok/12 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-ef-ok">
                  <Shield className="h-3 w-3" /> SUSTAIN
                </span>
              )}
              <span className="border border-ef-border bg-ef-well px-1.5 py-0.5 font-mono text-[10px] uppercase text-ef-muted">
                {settings.levelPreset === 'lv80' ? 'LV80/SK9' : 'LV90/SK12'} ·{' '}
                {settings.targetMode === 'aoe' ? '3T AOE' : '1T BOSS'}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <div className="font-mono text-3xl font-bold tracking-tight tabular-nums text-ef-ink">
                {formatDps(team.totalDps)}
                <span className="ml-1.5 font-mono text-xs font-normal uppercase text-ef-muted">
                  TEAM DPS
                </span>
              </div>
              {delta && !delta.neutral && (
                <span
                  className={`ef-chamfer-sm px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                    delta.positive
                      ? 'bg-ef-ok/15 text-ef-ok'
                      : 'bg-ef-danger/15 text-ef-danger'
                  }`}
                >
                  {delta.text} VS {baselineLabel ? baselineLabel.toUpperCase() : 'BASELINE'}
                </span>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleCopySummary}
              className={`ef-chamfer-sm inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-[11px] font-bold uppercase transition ${
                copied
                  ? 'border-ef-ok bg-ef-ok text-ef-void'
                  : 'border-ef-border-hi bg-ef-well text-ef-ink hover:border-ef-yellow hover:text-ef-yellow'
              }`}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'COPIED ✓' : 'COPY SUMMARY'}
            </button>

            {onShareTeam && (
              <button
                onClick={() => onShareTeam(team)}
                className={`ef-chamfer-sm inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-[11px] font-bold uppercase transition ${
                  shareCopied
                    ? 'border-ef-ok bg-ef-ok text-ef-void'
                    : 'border-ef-cyan/50 bg-ef-cyan/10 text-ef-cyan hover:bg-ef-cyan hover:text-ef-void'
                }`}
              >
                {shareCopied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                {shareCopied ? 'LINK COPIED ✓' : 'SHARE LINK'}
              </button>
            )}

            {onSetAsBaseline && (
              <button
                onClick={() => onSetAsBaseline(team)}
                className="ef-chamfer-sm inline-flex items-center gap-1.5 border border-ef-yellow/60 bg-ef-yellow/12 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-ef-yellow transition hover:bg-ef-yellow hover:text-ef-void"
              >
                <Pin className="h-3.5 w-3.5" /> PIN BASELINE
              </button>
            )}
          </div>
        </div>

        {/* 4-Column Telemetry Strip */}
        <div className="mt-3.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="border border-ef-border bg-ef-well px-3 py-2">
            <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ef-dim">
              <Zap className="h-3 w-3 text-ef-yellow" /> SP FLOW
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ef-ink">
              +{team.synergy.spGeneratedPerSec}/s
              <span className="ml-1.5 text-[10px] font-normal text-ef-dim">
                / -{team.synergy.spSpentPerSec}/s
              </span>
            </div>
          </div>

          <div className="border border-ef-border bg-ef-well px-3 py-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ef-dim">
              STAGGER UPTIME
            </div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-ef-ink">
              {Math.round(team.synergy.staggerUptime * 100)}%
              <span className="ml-1 text-[10px] font-normal text-ef-dim">BROKEN</span>
            </div>
          </div>

          <div className="border border-ef-border bg-ef-well px-3 py-2">
            <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ef-dim">
              <Sparkles className="h-3 w-3 text-ef-cyan" /> ACTIVE REACTIONS
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {team.synergy.reactionsTriggered.length > 0 ? (
                team.synergy.reactionsTriggered.slice(0, 4).map((r) => (
                  <span
                    key={r}
                    className="border border-ef-border-hi bg-ef-panel px-1.5 py-0.2 font-mono text-[10px] text-ef-ink"
                  >
                    {r}
                  </span>
                ))
              ) : (
                <span className="font-mono text-[11px] text-ef-dim">DIRECT DMG</span>
              )}
            </div>
          </div>

          <div className="border border-ef-border bg-ef-well px-3 py-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ef-dim">
              SQUAD BUFFS ({team.synergy.teamBuffSummary.length})
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {team.synergy.teamBuffSummary.length > 0 ? (
                team.synergy.teamBuffSummary.slice(0, 3).map((b, bIdx) => (
                  <span
                    key={`${b}-${bIdx}`}
                    className="border border-ef-ok/30 bg-ef-ok/10 px-1.5 py-0.5 font-mono text-[9.5px] leading-tight text-ef-ok"
                    title={b}
                  >
                    {b}
                  </span>
                ))
              ) : (
                <span className="font-mono text-[11px] text-ef-dim">NONE</span>
              )}
              {team.synergy.teamBuffSummary.length > 3 && (
                <span
                  className="font-mono text-[10px] text-ef-dim"
                  title={team.synergy.teamBuffSummary.slice(3).join(' · ')}
                >
                  +{team.synergy.teamBuffSummary.length - 3}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width Segmented 4-Operator DPS Share Bar */}
        <div className="mt-3.5">
          <div className="flex h-3 w-full overflow-hidden border border-ef-border bg-ef-void">
            {orderedMembers.map((m) => {
              const pct = team.totalDps > 0 ? (m.dps.total / team.totalDps) * 100 : 25;
              const el = ELEMENT_STYLES[m.operator.element];
              return (
                <button
                  key={m.operator.id}
                  onClick={() => setFocusedOpId(m.operator.id)}
                  style={{ width: `${pct}%`, backgroundColor: el.hex }}
                  className="h-full border-r-2 border-ef-void opacity-85 transition hover:opacity-100 last:border-r-0"
                  title={`${m.operator.name}: ${formatDps(m.dps.total)} DPS (${pct.toFixed(1)}%)`}
                />
              );
            })}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-mono text-[11px]">
            {orderedMembers.map((m) => {
              const pct = team.totalDps > 0 ? (m.dps.total / team.totalDps) * 100 : 0;
              const el = ELEMENT_STYLES[m.operator.element];
              return (
                <button
                  key={m.operator.id}
                  onClick={() => setFocusedOpId(m.operator.id)}
                  className="inline-flex items-center gap-1.5 text-ef-muted transition hover:text-ef-ink"
                >
                  <span className={`h-2 w-2 ${el.dot}`} />
                  <span className={m.isControlled ? 'font-bold text-ef-yellow' : 'text-ef-ink'}>
                    {m.operator.name}
                  </span>
                  <span className="tabular-nums text-ef-dim">{pct.toFixed(1)}%</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Drawers: Rotation Guide + Essence Farming Route */}
        <div className="mt-3.5 grid grid-cols-1 gap-2 border-t border-ef-border pt-3 sm:grid-cols-2">
          {/* Rotation Guide Toggle */}
          <div className="border border-ef-border bg-ef-well">
            <button
              onClick={() => setRotationOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-ef-elevated"
            >
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ef-ink">
                HOW TO PLAY · ZERO-SWAP ROTATION ({team.rotationGuide.length})
              </span>
              {rotationOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-ef-yellow" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-ef-muted" />
              )}
            </button>
            {rotationOpen && (
              <div className="space-y-2 border-t border-ef-border p-3">
                {team.rotationGuide.map((step) => {
                  const badge = PHASE_BADGE[step.phase];
                  return (
                    <div
                      key={step.step}
                      className="border border-ef-border bg-ef-panel p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className="bg-ef-yellow px-1.5 py-0.2 font-mono text-[10px] font-bold tabular-nums text-ef-void">
                            {String(step.step).padStart(2, '0')}
                          </span>
                          <span className={`border px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="font-display text-xs font-bold text-ef-ink">
                            {step.title}
                          </span>
                        </div>
                        {step.operatorsInvolved.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {step.operatorsInvolved.map((opId, opIdx) => {
                              const op = OPERATORS_BY_ID.get(opId);
                              return (
                                <span
                                  key={`${step.step}-${opId}-${opIdx}`}
                                  className="border border-ef-border-hi bg-ef-well px-1.5 py-0.2 font-mono text-[9px] text-ef-muted"
                                >
                                  {op ? op.name : opId}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-ef-muted">
                        {step.instruction}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Squad Essence Farming Route Toggle */}
          <div className="border border-ef-border bg-ef-well">
            <button
              onClick={() => setEssenceRouteOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-ef-elevated"
            >
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-ef-ink">
                <EssenceIcon rarity={5} size={16} />
                <span>SQUAD ESSENCE FARMING ROUTE</span>
                {essenceFarmingSummary.sharedDomainCount > 0 && (
                  <span className="bg-ef-yellow px-1.5 py-0.2 font-mono text-[9px] font-bold text-ef-void">
                    {essenceFarmingSummary.sharedDomainCount} SHARED
                  </span>
                )}
              </span>
              {essenceRouteOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-ef-yellow" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-ef-muted" />
              )}
            </button>
            {essenceRouteOpen && (
              <div className="space-y-2 border-t border-ef-border p-3">
                {essenceFarmingSummary.exactSharedPairs.length > 0 && (
                  <div className="border border-ef-yellow/50 bg-ef-yellow/10 px-2.5 py-1.5 font-mono text-[10px] text-ef-yellow">
                    EXACT ESSENCE MATCH: {essenceFarmingSummary.exactSharedPairs.join(' · ')}
                  </div>
                )}

                {essenceFarmingSummary.domains.length === 0 ? (
                  <div className="font-mono text-[11px] text-ef-dim">
                    No Energy Alluvium domain data for equipped weapons.
                  </div>
                ) : (
                  essenceFarmingSummary.domains.map((dom) => {
                    const isShared = dom.entries.length >= 2;
                    return (
                      <div
                        key={dom.domainId}
                        className={`border p-2 ${
                          isShared
                            ? 'border-ef-yellow/50 bg-ef-yellow/[0.05]'
                            : 'border-ef-border bg-ef-panel'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-xs font-bold text-ef-ink">
                            {dom.domainName}
                          </span>
                          {isShared && (
                            <span className="shrink-0 bg-ef-yellow px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase text-ef-void">
                              SHARED FARM · {dom.entries.length}×
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10px] text-ef-muted">
                          {dom.entries.map((e, idx) => (
                            <span
                              key={`${e.weaponId}-${idx}`}
                              className="border border-ef-border bg-ef-well px-1.5 py-0.2"
                            >
                              <strong className="text-ef-ink">{e.opName}</strong>: {e.weaponName}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* INTERACTIVE 4-UNIT DEPLOYMENT SELECTOR */}
      <div className="space-y-2.5">
        <SectionHeader
          index="04"
          title="DEPLOYMENT MANIFEST"
          right={
            <button
              onClick={() => setViewAll4((v) => !v)}
              className={`border px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition ${
                viewAll4
                  ? 'border-ef-yellow bg-ef-yellow text-ef-void ef-chamfer-sm'
                  : 'border-ef-border-hi bg-ef-panel text-ef-muted hover:border-ef-yellow hover:text-ef-ink'
              }`}
            >
              {viewAll4 ? 'SINGLE FOCUS VIEW' : 'VIEW ALL 4'}
            </button>
          }
        />

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {orderedMembers.map((m, idx) => {
            const active = !viewAll4 && focusedMember?.operator.id === m.operator.id;
            const share = team.totalDps > 0 ? (m.dps.total / team.totalDps) * 100 : 0;
            return (
              <button
                key={m.operator.id}
                onClick={() => {
                  setFocusedOpId(m.operator.id);
                  if (viewAll4) setViewAll4(false);
                }}
                className={`relative border p-2.5 text-left transition ${
                  active
                    ? 'border-ef-yellow bg-ef-elevated ef-chamfer-tr'
                    : 'border-ef-border bg-ef-panel hover:border-ef-border-hi hover:bg-ef-elevated/60'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-[2px] bg-ef-yellow"
                  />
                )}
                <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase">
                  <span className={m.isControlled ? 'font-bold text-ef-yellow' : 'text-ef-dim'}>
                    0{idx + 1} {m.isControlled ? 'PILOT' : 'AI'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`h-1.5 w-1.5 ${
                        m.comboTriggered ? 'bg-ef-ok' : 'bg-ef-danger'
                      }`}
                      title={m.comboTriggerReason}
                    />
                    <span className="text-ef-muted">P{m.potential}</span>
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <OperatorPlate operator={m.operator} size="sm" isPilot={m.isControlled} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-display text-sm font-bold text-ef-ink">
                      {m.operator.name}
                    </div>
                    <div className="font-mono text-xs font-bold tabular-nums text-ef-ink">
                      {formatDps(m.dps.total)}
                      <span className="ml-1 text-[10px] font-normal text-ef-yellow">
                        {share.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex items-center gap-2 border-t border-ef-border/70 pt-1.5 font-mono text-[10px]">
                  <WeaponIcon weapon={m.weapon} size="xs" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="truncate text-ef-ink" title={m.weapon.name}>
                      {m.weapon.name}
                    </div>
                    <div className="truncate text-[9.5px] text-ef-muted" title={m.gear.activeSuit?.name || 'Flex'}>
                      {m.gear.activeSuit ? `3pc ${m.gear.activeSuit.name}` : 'Flex Stat-Stick'}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* FOCUSED OPERATOR DOSSIER (OR ALL 4) */}
      {viewAll4 ? (
        <div className="space-y-4">
          {orderedMembers.map((m) => (
            <MemberDossier
              key={m.operator.id}
              team={team}
              member={m}
              settings={settings}
              alternativesCache={alternativesCache}
              onSelectPilot={onSelectPilot}
              onInspectKit={onInspectKit}
            />
          ))}
        </div>
      ) : (
        focusedMember && (
          <MemberDossier
            team={team}
            member={focusedMember}
            settings={settings}
            alternativesCache={alternativesCache}
            onSelectPilot={onSelectPilot}
            onInspectKit={onInspectKit}
          />
        )
      )}
    </div>
  );
}
