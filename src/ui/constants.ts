import type { Element, GearPieceRaw, GearArtifice } from '../types';

export interface ElementStyleTokens {
  badge: string;
  text: string;
  border: string;
  bg: string;
  dot: string;
  hex: string;
}

export const ELEMENT_STYLES: Record<Element, ElementStyleTokens> = {
  Electric: {
    badge: 'bg-el-electric/12 text-el-electric border-el-electric/40',
    text: 'text-el-electric',
    border: 'border-el-electric/40',
    bg: 'bg-el-electric/10',
    dot: 'bg-el-electric',
    hex: '#F5C400',
  },
  Heat: {
    badge: 'bg-el-heat/12 text-el-heat border-el-heat/40',
    text: 'text-el-heat',
    border: 'border-el-heat/40',
    bg: 'bg-el-heat/10',
    dot: 'bg-el-heat',
    hex: '#FF5733',
  },
  Cryo: {
    badge: 'bg-el-cryo/12 text-el-cryo border-el-cryo/40',
    text: 'text-el-cryo',
    border: 'border-el-cryo/40',
    bg: 'bg-el-cryo/10',
    dot: 'bg-el-cryo',
    hex: '#38D4F5',
  },
  Nature: {
    badge: 'bg-el-nature/12 text-el-nature border-el-nature/40',
    text: 'text-el-nature',
    border: 'border-el-nature/40',
    bg: 'bg-el-nature/10',
    dot: 'bg-el-nature',
    hex: '#3DDC84',
  },
  Physical: {
    badge: 'bg-el-physical/12 text-el-physical border-el-physical/40',
    text: 'text-el-physical',
    border: 'border-el-physical/40',
    bg: 'bg-el-physical/10',
    dot: 'bg-el-physical',
    hex: '#C8CDD5',
  },
};

export const RARITY_COLORS: Record<number, string> = {
  6: 'text-rar-6',
  5: 'text-rar-5',
  4: 'text-rar-4',
  3: 'text-rar-3',
};

export const RARITY_BAR_COLORS: Record<number, string> = {
  6: 'bg-rar-6',
  5: 'bg-rar-5',
  4: 'bg-rar-4',
  3: 'bg-rar-3',
};

export const RARITY_HEX: Record<number, string> = {
  6: '#FF7A2F',
  5: '#E8C547',
  4: '#A78BFA',
  3: '#60A5FA',
};

const STAT_LABELS: Record<string, { label: string; isPct?: boolean }> = {
  Str: { label: 'STR' },
  Agi: { label: 'AGI' },
  Wisd: { label: 'INT' },
  Will: { label: 'WIL' },
  Main: { label: 'Main Attr', isPct: true },
  Sub: { label: 'Sub Attr', isPct: true },
  CriticalRate: { label: 'Crit Rate', isPct: true },
  PhysicalAndSpellInflictionEnhance: { label: 'Arts Intensity' },
  UltimateSpGainScalar: { label: 'Ult Gain', isPct: true },
  NormalAttackDamageIncrease: { label: 'Basic DMG', isPct: true },
  NormalSkillDamageIncrease: { label: 'Battle Skill DMG', isPct: true },
  ComboSkillDamageIncrease: { label: 'Combo DMG', isPct: true },
  UltimateSkillDamageIncrease: { label: 'Ult DMG', isPct: true },
  AllSkillDamageIncrease: { label: 'All Skill DMG', isPct: true },
  PhysicalDamageIncrease: { label: 'Physical DMG', isPct: true },
  CrystAndPulseDamageIncrease: { label: 'Cryo/Electric DMG', isPct: true },
  FireAndNaturalDamageIncrease: { label: 'Heat/Nature DMG', isPct: true },
  DamageToBrokenUnitIncrease: { label: 'DMG vs Staggered', isPct: true },
  HealOutputIncrease: { label: 'Heal Eff', isPct: true },
  MaxHp: { label: 'Max HP', isPct: true },
  AllDamageTakenScalar: { label: 'DMG Taken' },
};

export function formatGearPieceStatPairs(
  piece: GearPieceRaw,
  artifice: GearArtifice
): { label: string; value: string }[] {
  const stats = artifice === 'max' ? piece.statsMax : piece.statsBase;
  return Object.entries(stats).map(([k, v]) => {
    const info = STAT_LABELS[k] || { label: k };
    if (info.isPct) {
      return { label: info.label, value: `+${(v * 100).toFixed(1)}%` };
    }
    if (k === 'AllDamageTakenScalar') {
      return { label: 'DMG Taken', value: `×${v.toFixed(2)}` };
    }
    return { label: info.label, value: `+${Math.round(v * 10) / 10}` };
  });
}

export function formatGearPieceStats(piece: GearPieceRaw, artifice: GearArtifice): string[] {
  return formatGearPieceStatPairs(piece, artifice).map(({ label, value }) => `${label} ${value}`);
}

export function formatDps(n: number): string {
  return Math.round(n).toLocaleString();
}

export function formatDeltaPct(
  newDps: number,
  baseDps: number
): { text: string; positive: boolean; neutral: boolean } {
  if (!baseDps || baseDps <= 0) return { text: '—', positive: false, neutral: true };
  const pct = ((newDps - baseDps) / baseDps) * 100;
  if (Math.abs(pct) < 0.2) return { text: '0.0%', positive: false, neutral: true };
  return {
    text: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
    positive: pct > 0,
    neutral: false,
  };
}
