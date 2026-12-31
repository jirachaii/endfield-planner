import type { BuffEffect, OperatorKit, OperatorRaw, TargetMode } from '../types';
import { tagsToMask, type StatBag } from './weaponGearEffects';

export interface PotentialAdjustedKit {
  kit: OperatorKit;
  pot: number;
  hasHeatSuscBuff: boolean;
  /** Extra unconditional self stats granted by P1..P5 */
  bonusStats: Partial<StatBag>;
  /** Extra ultimate-only crit rate (e.g. Perlica P5) */
  ultExtraCritRate: number;
  /** Extra ultimate-only crit dmg (e.g. Rossi P5) */
  ultExtraCritDmg: number;
  /** Multiplier on team Electrification debuff if this operator applies it (e.g. Perlica P4 1.33x) */
  electrificationDebuffScale: number;
  /** Multiplier on Electrification duration (e.g. Perlica P1) */
  electrificationDurationScale: number;
  /** Multiplier on Corrosion RES shred cap (e.g. Arcane Talent 1.1x, P3 1.3x) */
  corrosionCapMult: number;
  /** Extra seconds added to Corrosion duration (e.g. Arcane Talent +10s, P3 +15s) */
  corrosionExtraDurSec: number;
  /** Extra Pilot Final Strike bonus multiplier (e.g. Last Rite P1) */
  pilotFinalStrikeBonus: number;
  /** Extra Pilot Final Strike flat stagger (e.g. Last Rite P1 +5) */
  pilotFinalStrikeExtraPoise: number;
  /** Additive reaction/burst damage boost in (1 + AI/100 + reactBoost) */
  reactBoost: number;
  /** Multiplier on Combustion DoT (e.g. Laevatain P3 1.5x) */
  combustionDotScale: number;
  /** Precomputed StatusTag bitmasks for zero-allocation team evaluation */
  battleInflictMask: number;
  battleConsumeMask: number;
  comboInflictMask: number;
  comboConsumeMask: number;
  ultInflictMask: number;
  ultConsumeMask: number;
  /** Readable summary of active potentials */
  activeNotes: string[];
}

/** Monomorphic bonus applier so V8 never transitions StatBag to slow dictionary properties */
export function applyPotentialBonusToBag(bag: StatBag, b: Partial<StatBag>): void {
  if (b.str) bag.str += b.str;
  if (b.agi) bag.agi += b.agi;
  if (b.int) bag.int += b.int;
  if (b.wil) bag.wil += b.wil;
  if (b.atkPct) bag.atkPct += b.atkPct;
  if (b.critRate) bag.critRate += b.critRate;
  if (b.critDmg) bag.critDmg += b.critDmg;
  if (b.artsIntensity) bag.artsIntensity += b.artsIntensity;
  if (b.allDmgPct) bag.allDmgPct += b.allDmgPct;
  if (b.basicDmgPct) bag.basicDmgPct += b.basicDmgPct;
  if (b.battleDmgPct) bag.battleDmgPct += b.battleDmgPct;
  if (b.physDmgPct) bag.physDmgPct += b.physDmgPct;
  if (b.heatDmgPct) bag.heatDmgPct += b.heatDmgPct;
  if (b.electricDmgPct) bag.electricDmgPct += b.electricDmgPct;
  if (b.cryoDmgPct) bag.cryoDmgPct += b.cryoDmgPct;
  if (b.natureDmgPct) bag.natureDmgPct += b.natureDmgPct;
  if (b.healOutPct) bag.healOutPct += b.healOutPct;
  if (b.physProcMultPer30s) bag.physProcMultPer30s += b.physProcMultPer30s;
  if (b.extraPoisePer30s) bag.extraPoisePer30s += b.extraPoisePer30s;
}

function cloneKit(k: OperatorKit): OperatorKit {
  return {
    ...k,
    battle: {
      ...k.battle,
      inflicts: [...k.battle.inflicts],
      consumes: k.battle.consumes ? [...k.battle.consumes] : undefined,
      buffs: k.battle.buffs ? k.battle.buffs.map((b) => ({ ...b })) : [],
    },
    combo: {
      ...k.combo,
      inflicts: [...k.combo.inflicts],
      consumes: k.combo.consumes ? [...k.combo.consumes] : undefined,
      buffs: k.combo.buffs ? k.combo.buffs.map((b) => ({ ...b })) : [],
    },
    ultimate: {
      ...k.ultimate,
      inflicts: [...k.ultimate.inflicts],
      consumes: k.ultimate.consumes ? [...k.ultimate.consumes] : undefined,
      buffs: k.ultimate.buffs ? k.ultimate.buffs.map((b) => ({ ...b })) : [],
    },
    talents: {
      ...k.talents,
      passiveBuffs: k.talents.passiveBuffs ? k.talents.passiveBuffs.map((b) => ({ ...b })) : [],
    },
  };
}

/**
 * Applies exact P0..P5 potential upgrades for any of the 36 operators, combining
 * automatic blackboard stat/energy/CD modifiers from CharacterPotentialTable with
 * exact per-operator mechanical upgrades and targetMode ('boss' vs 'aoe') conditionals.
 */
export function applyOperatorPotential(
  baseKit: OperatorKit,
  op: OperatorRaw,
  pot: number,
  targetMode: TargetMode = 'boss'
): PotentialAdjustedKit {
  const clampedPot = Math.max(0, Math.min(5, Math.floor(pot || 0)));
  const kit = cloneKit(baseKit);
  const bonusStats: Partial<StatBag> = {};
  const addStat = (k: keyof StatBag, v: number) => {
    (bonusStats as Record<string, number>)[k] = ((bonusStats as Record<string, number>)[k] || 0) + v;
  };

  let ultExtraCritRate = 0;
  let ultExtraCritDmg = 0;
  let electrificationDebuffScale = 1;
  let electrificationDurationScale = 1;
  let corrosionCapMult = op.id === 'chr_0032_lizhiyan' ? 1.1 : 1.0;
  let corrosionExtraDurSec = op.id === 'chr_0032_lizhiyan' ? 10 : 0;
  let pilotFinalStrikeBonus = 0;
  let pilotFinalStrikeExtraPoise = 0;
  let reactBoost = 0;
  let combustionDotScale = 1;
  const activeNotes: string[] = [];

  // Target-mode baseline kit adjustments (e.g. Endmin Talent 1 CD reduction on 2+ targets, Laevatain Combo AoE USP)
  if (targetMode === 'aoe') {
    if (op.id === 'chr_0003_endminf') {
      kit.combo.cd = Math.max(5, kit.combo.cd - 3);
    }
    if (op.id === 'chr_0016_laevat') {
      kit.combo.uspGain = 35; // usp_3_display on 3 enemies
    }
  }

  if (clampedPot > 0) {
    // 1. Automatic universal modifiers from compiled PotentialRaw blackboards (P1..clampedPot)
    for (const p of op.potentials || []) {
      if (p.level > clampedPot) continue;
      const bb = p.bb || {};
      if (bb.attr_39) addStat('str', bb.attr_39);
      if (bb.attr_40) addStat('agi', bb.attr_40);
      if (bb.attr_41) addStat('int', bb.attr_41);
      if (bb.attr_42) addStat('wil', bb.attr_42);
      if (bb.attr_9) addStat('critRate', bb.attr_9);
      if (bb.attr_17) addStat('basicDmgPct', bb.attr_17);
      if (bb.attr_29) addStat('healOutPct', bb.attr_29);
      if (bb.attr_32) addStat('battleDmgPct', bb.attr_32);
      if (bb.attr_50) addStat('physDmgPct', bb.attr_50);
      if (bb.attr_51) addStat('heatDmgPct', bb.attr_51);
      if (bb.attr_52) addStat('electricDmgPct', bb.attr_52);
      if (bb.attr_53) addStat('cryoDmgPct', bb.attr_53);
      if (bb.attr_54) addStat('natureDmgPct', bb.attr_54);
      if (bb.attr_87) addStat('artsIntensity', bb.attr_87);
      // Universal Ult Energy cost multiplier (e.g. 0.85 = -15% Ult cost)
      if (bb.param_t1_m2 && bb.param_t1_m2 > 0 && bb.param_t1_m2 < 1) {
        kit.ultimate.energyCost = Math.round(kit.ultimate.energyCost * bb.param_t1_m2 * 10) / 10;
      }
      // Universal Combo Skill flat CD reduction (e.g. -2s, -3s)
      if (bb.param_t2_m1 && bb.param_t2_m1 < 0) {
        kit.combo.cd = Math.max(2, kit.combo.cd + bb.param_t2_m1);
      }
      activeNotes.push(`P${p.level} ${p.name}`);
    }

    const pushBuff = (arr: BuffEffect[] | undefined, b: BuffEffect) => {
      if (arr) arr.push(b);
    };

    // 2. Operator-specific mechanical Potential upgrades
    switch (op.id) {
      case 'chr_0029_pograni': // Pogranichnik
        // Note: Pogranichnik P1 (+15 SP on 2+ targets in AoE, +5 SP conservative adds avg on Boss) is applied in effectiveBsSpReturn
        if (clampedPot >= 3) {
          const fm = kit.ultimate.buffs?.find((b) => b.stat === 'atkPct');
          if (fm) {
            fm.value = 0.24; // ~3 stacks team avg
            fm.label = 'P3 Fervent Morale (Team ATK +24% avg)';
          }
          const fmAi = kit.ultimate.buffs?.find((b) => b.stat === 'artsIntensity');
          if (fmAi) fmAi.value = 24;
          // Self maintains up to 5 stacks (+40% ATK, +40 AI -> extra +16% over team)
          addStat('atkPct', 0.14);
          addStat('artsIntensity', 14);
        }
        if (clampedPot >= 5) {
          kit.combo.spReturn = Math.round(kit.combo.spReturn * 1.2 * 10) / 10;
        }
        break;

      case 'chr_0004_pelica': // Perlica
        if (clampedPot >= 1) electrificationDurationScale = 1.35; // +75% forced Electrification duration
        if (clampedPot >= 3) {
          pushBuff(kit.combo.buffs, {
            target: 'self',
            stat: 'atkPct',
            value: 0.28,
            durationSec: 10,
            label: 'P3 Supervisory Duties (+28% ATK)',
          });
        }
        if (clampedPot >= 4) electrificationDebuffScale = 1.33;
        if (clampedPot >= 5) ultExtraCritRate += 0.3;
        break;

      case 'chr_0007_ikut': // Arclight
        if (clampedPot >= 1) kit.battle.spReturn += 10;
        if (clampedPot >= 3) {
          const wt = kit.battle.buffs?.find((b) => b.scaleAttr === 'int');
          if (wt && wt.scalePerPoint) {
            wt.scalePerPoint *= 1.3;
            wt.scaleMax = (wt.scaleMax || 0.5) * 1.3;
            wt.label = 'P3 Wildland Trekker (1.3× INT → Team Electric DMG)';
          }
        }
        if (clampedPot >= 5) {
          const wt = kit.battle.buffs?.find((b) => b.scaleAttr === 'int');
          if (wt && wt.durationSec) wt.durationSec = 22;
        }
        break;

      case 'chr_0012_avywen': // Avywenna
        if (clampedPot >= 1) {
          kit.combo.uspGain += 6;
          kit.talents.extraUspPerCycle = (kit.talents.extraUspPerCycle || 0) + 8;
        }
        if (clampedPot >= 5) {
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.15;
          kit.ultimate.mult *= 1.05;
        }
        break;

      case 'chr_0023_antal': // Antal
        if (clampedPot >= 1) {
          for (const b of kit.ultimate.buffs || []) b.value *= 1.1;
        }
        if (clampedPot >= 3) kit.battle.spReturn += 5;
        if (clampedPot >= 5) {
          for (const b of kit.battle.buffs || []) b.value += 0.04;
        }
        break;

      case 'chr_0035_liino': // Liino
        if (clampedPot >= 1) {
          kit.battle.spReturn += 12;
          const atkB = kit.battle.buffs?.find((b) => b.stat === 'atkPct');
          if (atkB) {
            atkB.value += 0.06;
            atkB.label = 'P1 Vocalist Stance (+16% Team ATK)';
          }
        }
        if (clampedPot >= 3) kit.combo.mult *= 1.4;
        if (clampedPot >= 5) {
          kit.battle.mult *= 1.2;
          if (kit.battle.dotMultPerSec) kit.battle.dotMultPerSec *= 1.2;
          kit.ultimate.mult *= 1.2;
          for (const b of kit.ultimate.buffs || []) {
            if (b.scalePerPoint) b.scalePerPoint *= 1.2;
            if (b.scaleMax) b.scaleMax *= 1.2;
          }
        }
        break;

      case 'chr_0030_zhuangfy': // Zhuang Fangyi
        if (clampedPot >= 1) {
          kit.battle.mult *= 1.15;
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.15;
        }
        if (clampedPot >= 3) kit.battle.spReturn += 10;
        if (clampedPot >= 5) {
          pushBuff(kit.talents.passiveBuffs, {
            target: 'self',
            stat: 'resIgnoreSelf',
            value: 15,
            label: 'P5 Storm of Transformation (Ignore 15 Electric RES)',
          });
        }
        break;

      case 'chr_0037_minghe': // Argent Flow
        if (clampedPot >= 1) {
          kit.ultimate.mult *= 1.15;
          reactBoost += 0.2;
        }
        if (clampedPot >= 3) {
          pushBuff(kit.battle.buffs, {
            target: 'self',
            stat: 'electricDmgPct',
            value: 0.24,
            durationSec: 25,
            label: 'P3 Storm Blitz (+24% Electric DMG)',
          });
        }
        if (clampedPot >= 5) {
          const aiB = kit.battle.buffs?.find((b) => b.stat === 'artsIntensity');
          if (aiB) {
            aiB.value += 15;
            aiB.label = 'P5 Springvolt Galore (+60 Team Arts Intensity)';
          }
          kit.ultimate.mult *= 1.1;
        }
        break;

      case 'chr_0016_laevat': // Laevatain
        if (clampedPot >= 1) {
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.2;
          kit.battle.spReturn += 20;
        }
        if (clampedPot >= 3) {
          combustionDotScale = 1.5; // Exact 1.5x Combustion DoT at P3!
        }
        if (clampedPot >= 5 && kit.ultimate.pilotBonusMult) {
          kit.ultimate.pilotBonusMult *= 1.2; // Exact 1.2x enhanced BATK at P5 (+ longer duration in AoE!)
          if (targetMode === 'aoe') kit.ultimate.pilotBonusMult *= 1.15;
        }
        break;

      case 'chr_0006_wolfgd': // Wulfgard
        if (clampedPot >= 2) kit.battle.spReturn += 10;
        if (clampedPot >= 3) {
          pushBuff(kit.ultimate.buffs, {
            target: 'other_teammates',
            stat: 'heatDmgPct',
            value: 0.15,
            durationSec: 15,
            label: 'P3 Hunting Hour (+15% Teammates Heat DMG)',
          });
        }
        if (clampedPot >= 5) kit.combo.cd = Math.max(10, kit.combo.cd - 5);
        break;

      case 'chr_0033_camille': // Camille
        if (clampedPot >= 1) {
          const s = kit.battle.buffs?.find((b) => b.stat === 'suscHeat');
          if (s) {
            s.value += 0.05;
            s.label = 'P1 Vesperwings (+12% Heat Susc)';
          }
        }
        if (clampedPot >= 3) {
          kit.combo.mult *= 1.3;
          kit.combo.spReturn = Math.round(kit.combo.spReturn * 1.15 * 10) / 10;
        }
        if (clampedPot >= 5) {
          const selfH = kit.combo.buffs?.find((b) => b.target === 'self' && b.stat === 'heatDmgPct');
          if (selfH) selfH.value += 0.3;
          const teamH = kit.combo.buffs?.find((b) => b.target === 'other_teammates' && b.stat === 'heatDmgPct');
          if (teamH) teamH.value += 0.075;
        }
        break;

      case 'chr_0017_yvonne': // Yvonne
        if (clampedPot >= 1) {
          kit.combo.mult *= 1.33;
          kit.combo.uspGain += 15;
        }
        if (clampedPot >= 3) addStat('critDmg', 0.18); // +10% vs Cryo, +20% vs Solidified
        if (clampedPot >= 4 && targetMode === 'boss') {
          kit.battle.spReturn += 10; // Single-target 10 SP refund!
        }
        if (clampedPot >= 5) {
          pushBuff(kit.ultimate.buffs, { target: 'self', stat: 'atkPct', value: 0.1, durationSec: 10, label: 'P5 (+10% ATK)' });
          pushBuff(kit.ultimate.buffs, { target: 'self', stat: 'critDmg', value: 0.3, durationSec: 10, label: 'P5 (+30% Crit DMG)' });
        }
        break;

      case 'chr_0026_lastrite': // Last Rite
        if (clampedPot >= 1) {
          pilotFinalStrikeBonus += 0.2;
          pilotFinalStrikeExtraPoise += 5;
        }
        if (clampedPot >= 3) {
          kit.combo.mult *= 1.15;
          kit.ultimate.mult *= 1.15;
        }
        if (clampedPot >= 5) {
          kit.battle.spReturn += 5;
          kit.battle.mult *= 1.2;
        }
        break;

      case 'chr_0027_tangtang': // Tangtang
        if (clampedPot >= 1) {
          kit.combo.mult *= 1.2;
          kit.battle.spReturn += 10;
        }
        if (clampedPot >= 3) {
          kit.battle.mult *= 1.1;
          const s = kit.battle.buffs?.find((b) => b.stat === 'suscArts');
          if (s) {
            s.value += 0.05;
            s.label = 'P3 Waterspout (+15% Arts Susc)';
          }
        }
        if (clampedPot >= 5) kit.ultimate.mult *= 1.2;
        break;

      case 'chr_0036_jsspsi': // Si
        if (clampedPot >= 1) {
          const s = kit.battle.buffs?.find((b) => b.stat === 'suscAll');
          if (s) {
            s.value += 0.07;
            s.label = 'P1 Artful Intent (+20% Recorded DMG Burst)';
          }
        }
        if (clampedPot >= 2) {
          pushBuff(kit.combo.buffs, { target: 'self', stat: 'atkPct', value: 0.14, durationSec: 10, label: 'P2 (+14% ATK)' });
        }
        if (clampedPot >= 3) {
          kit.ultimate.mult *= 1.2;
          for (const b of kit.ultimate.buffs || []) b.value *= 1.2;
        }
        if (clampedPot >= 5) kit.combo.mult *= 1.15;
        break;

      case 'chr_0011_seraph': // Xaihi
        if (clampedPot >= 1) {
          const b = kit.battle.buffs?.find((x) => x.stat === 'ampArts');
          if (b) {
            b.value += 0.05;
            b.label = 'P1 Auxiliary Crystal (+20% Pilot Arts Amp)';
          }
        }
        if (clampedPot >= 5) {
          for (const b of kit.ultimate.buffs || []) {
            b.value *= 1.1;
            if (b.scalePerPoint) b.scalePerPoint *= 1.1;
            if (b.scaleMax) b.scaleMax *= 1.1;
          }
        }
        break;

      case 'chr_0024_deepfin': // Alesh
        if (clampedPot >= 1) kit.battle.spReturn += 10;
        if (clampedPot >= 3) {
          pushBuff(kit.combo.buffs, {
            target: 'team',
            stat: 'atkPct',
            value: 0.075,
            durationSec: 10,
            label: 'P3 May the Willing Bite (+Team ATK)',
          });
        }
        if (clampedPot >= 5) kit.ultimate.mult *= 1.25;
        break;

      case 'chr_0013_aglina': // Gilberta
        if (clampedPot >= 2) {
          const s = kit.ultimate.buffs?.find((b) => b.stat === 'suscArts');
          if (s) {
            s.value += 0.1;
            s.label = 'P2 Gravity Field (+44% Arts Susc)';
          }
        }
        if (clampedPot >= 3) {
          const ms = kit.talents.passiveBuffs?.find((b) => b.stat === 'ultGainEff');
          if (ms) ms.value += 0.05;
        }
        if (clampedPot >= 5) kit.combo.mult *= 1.3;
        break;

      case 'chr_0025_ardelia': // Ardelia
        if (clampedPot >= 1) {
          for (const b of kit.battle.buffs || []) {
            if (b.stat === 'suscPhysical' || b.stat === 'suscArts') b.value += 0.08;
          }
        }
        if (clampedPot >= 3) kit.ultimate.mult *= 1.2;
        if (clampedPot >= 5) kit.combo.mult *= 1.2;
        break;

      case 'chr_0032_lizhiyan': // Arcane
        if (clampedPot >= 1) {
          kit.combo.mult *= 1.3;
          kit.battle.spReturn += 10;
        }
        if (clampedPot >= 3) {
          corrosionCapMult += 0.2; // 1.1 -> 1.3x Max RES shred
          corrosionExtraDurSec += 5; // +10s -> +15s Corrosion duration
        }
        if (clampedPot >= 5) {
          kit.ultimate.mult *= 1.22;
          kit.combo.cd *= 0.85;
          const amp = kit.ultimate.buffs?.find((b) => b.stat === 'ampArts');
          if (amp) amp.value += 0.16;
        }
        break;

      case 'chr_0034_typhoea': // Typhoeus
        if (clampedPot >= 1) {
          addStat('atkPct', 0.15);
          kit.battle.mult *= 1.2;
        }
        if (clampedPot >= 3) {
          const s = kit.combo.buffs?.find((b) => b.stat === 'suscNature');
          if (s) s.value += 0.06;
        }
        if (clampedPot >= 5) {
          kit.ultimate.mult *= 1.2;
          reactBoost += 0.1;
        }
        break;

      case 'chr_0040_sweetpie': // Kay
        if (clampedPot >= 1) {
          for (const b of kit.combo.buffs || []) {
            if (b.stat === 'artsDmgPct' || b.stat === 'natureDmgPct') {
              b.value += 0.06;
              b.durationSec = 25;
            }
          }
        }
        if (clampedPot >= 3) {
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.2;
          kit.ultimate.mult *= 1.2;
        }
        if (clampedPot >= 5) {
          kit.combo.mult *= 1.2;
          kit.combo.spReturn = Math.round(kit.combo.spReturn * 1.3 * 10) / 10;
        }
        break;

      case 'chr_0003_endminf': // Endministrator
        if (clampedPot >= 1) kit.battle.spReturn += 50;
        if (clampedPot >= 2) {
          pushBuff(kit.battle.buffs, {
            target: 'other_teammates',
            stat: 'atkPct',
            value: 0.15,
            durationSec: 15,
            label: 'P2 Reflection of Authority (+15% Teammates ATK)',
          });
        }
        if (clampedPot >= 3) kit.talents.extraUspPerCycle = (kit.talents.extraUspPerCycle || 0) + 15;
        if (clampedPot >= 4) kit.ultimate.mult *= 1.2;
        if (clampedPot >= 5) kit.combo.cd = Math.max(5, kit.combo.cd - 2);
        break;

      case 'chr_0015_lifeng': // Lifeng
        if (clampedPot >= 1) {
          const s = kit.battle.buffs?.find((b) => b.stat === 'suscPhysical');
          if (s) {
            s.value += 0.05;
            s.label = 'P1 Turbid Avatar (+17% Physical Susc)';
          }
        }
        if (clampedPot >= 3) {
          for (const b of kit.talents.passiveBuffs || []) {
            if (b.scalePerPoint) b.scalePerPoint += 0.0005;
          }
        }
        if (clampedPot >= 5) {
          addStat('physProcMultPer30s', 5.0); // +250% ATK proc every 15s (2 procs / 30s)
          addStat('extraPoisePer30s', 10); // +5 Stagger every 15s
        }
        break;

      case 'chr_0005_chen': // Chen Qianyu
        if (clampedPot >= 1) addStat('allDmgPct', 0.1);
        if (clampedPot >= 3) {
          kit.battle.mult *= 1.1;
          kit.combo.mult *= 1.1;
          kit.ultimate.mult *= 1.1;
        }
        break;

      case 'chr_0028_wulfa': // Rossi
        if (clampedPot >= 1) {
          kit.battle.mult *= 1.15;
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.15;
          kit.combo.mult *= 1.15;
          kit.battle.spReturn += 10;
        }
        if (clampedPot >= 3 && kit.battle.dotMultPerSec) kit.battle.dotMultPerSec += 0.08;
        if (clampedPot >= 5) {
          kit.ultimate.mult *= 1.1;
          ultExtraCritDmg += 0.3;
        }
        break;

      case 'chr_0031_mifu': // Mi Fu
        if (clampedPot >= 1) {
          const s = kit.combo.buffs?.find((b) => b.stat === 'suscPhysical');
          if (s) {
            s.value += 0.05;
            s.durationSec = 20;
          }
        }
        if (clampedPot >= 3) addStat('atkPct', 0.06);
        if (clampedPot >= 5) {
          kit.battle.mult *= 1.1;
          if (kit.battle.bonusMult) kit.battle.bonusMult *= 1.1;
        }
        break;

      case 'chr_0018_dapan': // Da Pan
        if (clampedPot >= 1) addStat('physDmgPct', 0.15);
        break;

      case 'chr_0039_mimino': // Mimino
        if (clampedPot >= 3) kit.combo.mult *= 1.25;
        if (clampedPot >= 5) {
          kit.ultimate.mult *= 1.1;
          for (const b of kit.ultimate.buffs || []) {
            b.value *= 1.1;
            if (b.scalePerPoint) b.scalePerPoint *= 1.1;
            if (b.scaleMax) b.scaleMax *= 1.1;
          }
        }
        break;

      case 'chr_0019_karin': // Akekuri
        if (clampedPot >= 1) addStat('atkPct', 0.25);
        if (clampedPot >= 3) {
          pushBuff(kit.ultimate.buffs, {
            target: 'team',
            stat: 'atkPct',
            value: 0.1,
            durationSec: 12,
            label: 'P3 Committed Team Player (+10% Team ATK)',
          });
        }
        break;

      case 'chr_0009_azrila': // Ember
        if (clampedPot >= 5) {
          pushBuff(kit.ultimate.buffs, {
            target: 'team',
            stat: 'atkPct',
            value: 0.1,
            durationSec: 10,
            label: 'P5 The Steel Oath (+10% Team ATK w/ Shield)',
          });
        }
        break;

      case 'chr_0014_aurora': // Snowshine
        if (clampedPot >= 5) kit.battle.spReturn += 10;
        break;

      case 'chr_0020_meurs': // Catcher
        if (clampedPot >= 5) kit.battle.spReturn += 10;
        break;

      case 'chr_0021_whiten': // Estella
        if (clampedPot >= 1) {
          const s = kit.combo.buffs?.find((b) => b.stat === 'suscPhysical');
          if (s && s.durationSec) s.durationSec += 3;
        }
        if (clampedPot >= 3) kit.battle.mult *= 1.4;
        if (clampedPot >= 5) kit.talents.extraUspPerCycle = (kit.talents.extraUspPerCycle || 0) + 10;
        break;

      case 'chr_0022_bounda': // Fluorite
        if (clampedPot >= 5) kit.combo.cd = Math.max(20, kit.combo.cd - 6);
        break;

      case 'chr_0038_purrche': // Purrchena
        if (clampedPot >= 3) kit.combo.mult *= 1.2;
        if (clampedPot >= 5) {
          kit.ultimate.mult *= 1.2;
          const s = kit.ultimate.buffs?.find((b) => b.stat === 'suscArts');
          if (s) s.value *= 1.2;
        }
        break;
    }
  }

  const hasHeatSuscBuff =
    [kit.battle.buffs, kit.combo.buffs, kit.ultimate.buffs].some((bl) =>
      bl?.some((b) => b.stat === 'suscHeat' || b.stat === 'suscArts' || b.stat === 'suscAll')
    );

  return {
    kit,
    pot: clampedPot,
    hasHeatSuscBuff,
    bonusStats,
    ultExtraCritRate,
    ultExtraCritDmg,
    electrificationDebuffScale,
    electrificationDurationScale,
    corrosionCapMult,
    corrosionExtraDurSec,
    pilotFinalStrikeBonus,
    pilotFinalStrikeExtraPoise,
    reactBoost,
    combustionDotScale,
    battleInflictMask: tagsToMask(kit.battle.inflicts),
    battleConsumeMask: tagsToMask(kit.battle.consumes),
    comboInflictMask: tagsToMask(kit.combo.inflicts),
    comboConsumeMask: tagsToMask(kit.combo.consumes),
    ultInflictMask: tagsToMask(kit.ultimate.inflicts),
    ultConsumeMask: tagsToMask(kit.ultimate.consumes),
    activeNotes,
  };
}
