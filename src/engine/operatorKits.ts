import type {
  ComboTrigger,
  Element,
  OperatorKit,
  OperatorRaw,
  SkillGroupRaw,
  StatusTag,
} from '../types';

/**
 * Structured combat kit definitions for all 36 playable Arknights: Endfield operators.
 * Multipliers, CDs, SP costs/returns, and talent values are sourced directly from
 * TableCfg (SkillPatchTable Lv12, CharGrowthTable, PotentialTalentEffectTable).
 */
export const OPERATOR_KITS: Record<string, OperatorKit> = {
  chr_0004_pelica: {
    id: 'chr_0004_pelica',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 4.0,
      element: 'Electric',
      poise: 10,
      minRecastSec: 4,
      priority: 8,
      inflicts: ['electric_inflict'],
    },
    combo: {
      cd: 19,
      trigger: 'controlled_final_strike',
      triggerLabel: 'Controlled Final Strike',
      mult: 1.8,
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['electrification'],
    },
    ultimate: {
      energyCost: 80,
      cd: 10,
      mult: 10.0,
      element: 'Electric',
      poise: 20,
      spReturn: 0,
      inflicts: [],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'staggerDmgPct', value: 0.3, label: 'Obliteration Protocol (+30% vs Staggered)' },
      ],
      summary: '+30% DMG to Staggered enemies; Combo forcibly applies Electrification on Final Strike.',
    },
  },

  chr_0007_ikut: {
    id: 'chr_0007_ikut',
    basicCycleSec: 2.2,
    battle: {
      spCost: 100,
      spReturn: 40,
      mult: 2.02,
      bonusMult: 4.05,
      bonusCondition: ['electrification'],
      element: 'Electric',
      poise: 10,
      minRecastSec: 5,
      priority: 8,
      inflicts: ['sp_recover'],
      consumes: ['electrification'],
      buffs: [
        {
          target: 'team',
          stat: 'electricDmgPct',
          value: 0,
          scaleAttr: 'int',
          scalePerPoint: 0.0008,
          scaleMax: 0.5,
          durationSec: 15,
          label: 'Wildland Trekker (INT → Team Electric DMG)',
        },
      ],
    },
    combo: {
      cd: 3,
      trigger: 'on_electrification_or_consume',
      triggerLabel: 'Electrification applied/consumed',
      mult: 3.5,
      element: 'Physical',
      poise: 5,
      spReturn: 10,
      uspGain: 5,
      inflicts: ['sp_recover'],
    },
    ultimate: {
      energyCost: 90,
      cd: 15,
      mult: 9.0,
      element: 'Electric',
      poise: 20,
      spReturn: 0,
      inflicts: ['electric_inflict', 'electrification'],
    },
    talents: {
      summary: '3s CD Combo recovers SP on Electrification; Battle Skill consumes Electrification for +40 SP & INT-scaling Team Electric DMG.',
    },
  },

  chr_0012_avywen: {
    id: 'chr_0012_avywen',
    basicCycleSec: 2.45,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 1.5,
      bonusMult: 5.04, // pulling back 3 Thunderlances (3 × 1.68)
      bonusCondition: ['electric_inflict', 'electrification'],
      element: 'Electric',
      poise: 20,
      minRecastSec: 8,
      priority: 9,
      inflicts: ['electric_inflict'],
    },
    combo: {
      cd: 12,
      trigger: 'controlled_final_strike_on_electric',
      triggerLabel: 'Final Strike on Electric target',
      mult: 3.8,
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      uspGain: 22, // 10 base + 3 lances × 4 USP talent
      inflicts: [],
    },
    ultimate: {
      energyCost: 100,
      cd: 10,
      mult: 9.5 + 4.32, // throw + recall Thunderlance EX
      element: 'Electric',
      poise: 30,
      spReturn: 0,
      inflicts: ['electric_inflict', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscElectric', value: 0.1, durationSec: 10, label: 'Tactful Approach (+10% Electric Susc)' },
      ],
    },
    talents: {
      extraUspPerCycle: 16,
      summary: 'Throws 3 Thunderlances on Controlled Final Strike vs Electric targets; Ult applies +10% Electric Susceptibility.',
    },
  },

  chr_0023_antal: {
    id: 'chr_0023_antal',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 2.0,
      element: 'Electric',
      poise: 10,
      minRecastSec: 30, // Focus lasts 60s
      priority: 7,
      inflicts: ['susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscElectric', value: 0.1, durationSec: 60, label: 'Focus (+10% Electric Susc)' },
        { target: 'enemy', stat: 'suscHeat', value: 0.1, durationSec: 60, label: 'Focus (+10% Heat Susc)' },
      ],
    },
    combo: {
      cd: 24,
      trigger: 'on_arts_infliction',
      triggerLabel: 'Arts Infliction / Phys Status on Focused target',
      mult: 3.4,
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['electric_inflict'],
    },
    ultimate: {
      energyCost: 100,
      cd: 20,
      mult: 0,
      element: 'Electric',
      poise: 0,
      spReturn: 0,
      inflicts: ['amp', 'heal'],
      buffs: [
        { target: 'team', stat: 'ampElectric', value: 0.2, durationSec: 12, label: 'Overclocked Moment (+20% Electric Amp)' },
        { target: 'team', stat: 'ampHeat', value: 0.2, durationSec: 12, label: 'Overclocked Moment (+20% Heat Amp)' },
      ],
    },
    talents: {
      summary: '60s Focus debuff (+10% Electric/Heat Susc) + Ult grants +20% Team Electric/Heat Amp + light Amp healing.',
    },
  },

  chr_0035_liino: {
    id: 'chr_0035_liino',
    basicCycleSec: 2.4,
    battle: {
      spCost: 25,
      spReturn: 0,
      mult: 2.4,
      element: 'Electric',
      poise: 3,
      minRecastSec: 30, // Vocalist Stance lasts 60s
      priority: 9,
      inflicts: ['heal', 'protection'],
      dotMultPerSec: 0.12, // 1.2x every 10s (atk_trigger: 10 in SkillPatchTable)
      buffs: [
        { target: 'team', stat: 'atkPct', value: 0.1, durationSec: 60, label: 'Vocalist Stance (+10% Team ATK)' },
      ],
    },
    combo: {
      cd: 8,
      trigger: 'on_arts_reaction',
      triggerLabel: 'Arts Reaction applied/consumed (in Stance)',
      mult: 3.6,
      element: 'Electric',
      poise: 5,
      spReturn: 10, // Talent 2 refunds 10 SP on next Electric/Nature BS
      uspGain: 20,
      inflicts: ['heal', 'sp_recover'],
    },
    ultimate: {
      energyCost: 160,
      cd: 20,
      mult: 13.0, // 3.2 pyrotechnics + 6.4 extravaganza + 10 beats×0.16 + 1.8 finale
      element: 'Electric',
      poise: 20,
      spReturn: 0,
      inflicts: ['electrification', 'amp', 'heal'],
      buffs: [
        {
          target: 'team',
          stat: 'ampElectric',
          value: 0,
          scaleAttr: 'wil',
          scalePerPoint: 0.0004,
          scaleMax: 0.6,
          durationSec: 15,
          label: 'Cosmovoice (Will → Team Electric Amp)',
        },
        {
          target: 'team',
          stat: 'ampNature',
          value: 0,
          scaleAttr: 'wil',
          scalePerPoint: 0.0004,
          scaleMax: 0.6,
          durationSec: 15,
          label: 'Cosmovoice (Will → Team Nature Amp)',
        },
      ],
    },
    talents: {
      summary: '25 SP Vocalist Stance (+10% Team ATK + HoT), 8s Combo refunds 10 SP on Reactions, Ult gives huge Will-scaling Electric/Nature Amp & Electrification.',
    },
  },

  chr_0030_zhuangfy: {
    id: 'chr_0030_zhuangfy',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.4, // Sunderblades base
      bonusMult: 3.2, // extra Sunderblades when consuming Electrification
      bonusCondition: ['electrification'],
      element: 'Electric',
      poise: 15,
      minRecastSec: 7,
      priority: 9,
      inflicts: ['electric_inflict'],
      consumes: ['electrification'],
      buffs: [
        { target: 'self', stat: 'ampElectric', value: 0.24, durationSec: 5, label: 'Force of Nature (+24% Electric Amp)' },
      ],
    },
    combo: {
      cd: 17,
      trigger: 'controlled_final_strike_on_electric',
      triggerLabel: 'Final Strike on Electric Infliction',
      mult: 3.6,
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      uspGain: 20,
      inflicts: ['electrification'],
      consumes: ['electric_inflict'],
    },
    ultimate: {
      energyCost: 240,
      cd: 15,
      mult: 4.5, // enhanced BS + faster combo
      pilotBonusMult: 16.0, // 25s enhanced BATK (1.5+2.1+3.0=6.6x) ONLY when controlled!
      element: 'Electric',
      poise: 25,
      spReturn: 50, // first BS free during 25s Ult
      inflicts: ['electric_inflict'],
    },
    talents: {
      summary: 'Consumes Electrification for Sunderblades + self Electric Amp; massive 25s Ult basic attack mode when piloted.',
    },
  },

  chr_0037_minghe: {
    id: 'chr_0037_minghe',
    basicCycleSec: 2.3,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.5,
      bonusMult: 3.5, // Bolt Rush ONLY after Combo (7.0x total)
      bonusCondition: ['electric_inflict'],
      element: 'Electric',
      poise: 10,
      minRecastSec: 7,
      priority: 8,
      inflicts: ['lift', 'vulnerability', 'electrification'],
      consumes: ['electric_inflict'],
      buffs: [
        { target: 'team', stat: 'artsIntensity', value: 45, durationSec: 20, label: 'Springvolt Galore (+45 Team Arts Intensity)' },
        { target: 'enemy', stat: 'suscAll', value: 0.12, durationSec: 12, label: 'Zenith Electrification (+All DMG Taken)' },
      ],
    },
    combo: {
      cd: 18,
      trigger: 'on_vulnerability',
      triggerLabel: 'Enemy becomes Vulnerable',
      mult: 3.6,
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['electric_inflict'],
    },
    ultimate: {
      energyCost: 80,
      cd: 15,
      mult: 12.75, // 0.25 + 5.0 + 7.5 (charge ends early on non-weak boss)
      element: 'Electric',
      poise: 10,
      spReturn: 0,
      inflicts: ['electric_inflict', 'crush'],
      consumes: ['vulnerability'],
    },
    talents: {
      summary: 'Electrification + Sunderization detonated by Crush; Bolt Rush after Combo grants +45 Team Arts Intensity & universal DMG Taken debuff.',
    },
  },

  chr_0013_aglina: {
    id: 'chr_0013_aglina',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.49,
      element: 'Nature',
      poise: 10,
      minRecastSec: 10,
      priority: 6,
      inflicts: ['nature_inflict', 'heal'],
    },
    combo: {
      cd: 19,
      trigger: 'on_arts_reaction',
      triggerLabel: 'Arts Reaction applied',
      mult: 3.15,
      element: 'Nature',
      poise: 5,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['lift', 'vulnerability', 'heal'],
    },
    ultimate: {
      energyCost: 90,
      cd: 20,
      mult: 7.5,
      element: 'Nature',
      poise: 20,
      spReturn: 0,
      inflicts: ['nature_inflict', 'slow', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscArts', value: 0.34, durationSec: 8, label: 'Gravity Field (+34% Arts Susc)' },
      ],
    },
    talents: {
      passiveBuffs: [
        {
          target: 'team',
          stat: 'ultGainEff',
          value: 0.07,
          professions: ['Guard', 'Caster', 'Supporter'],
          label: "Messenger's Song (+7% Ult Gain for Guard/Caster/Supporter)",
        },
      ],
      summary: 'Ult applies huge +30–42% Arts Susceptibility; triggers Lift off Arts Reactions; +7% Ult Gain for Casters/Supporters/Guards.',
    },
  },

  chr_0025_ardelia: {
    id: 'chr_0025_ardelia',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.2,
      bonusMult: 1.6,
      bonusCondition: ['corrosion'],
      element: 'Nature',
      poise: 10,
      minRecastSec: 18, // 30s Susceptibility duration
      priority: 7,
      inflicts: ['susceptibility', 'heal'],
      consumes: ['corrosion'],
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.24, durationSec: 30, label: 'Dolly Rush (+24% Physical Susc)' },
        { target: 'enemy', stat: 'suscArts', value: 0.24, durationSec: 30, label: 'Dolly Rush (+24% Arts Susc)' },
      ],
    },
    combo: {
      cd: 17,
      trigger: 'controlled_final_strike_on_clean',
      triggerLabel: 'Final Strike (applies Corrosion)',
      mult: 3.5,
      element: 'Nature',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['corrosion'],
    },
    ultimate: {
      energyCost: 90,
      cd: 15,
      mult: 9.9, // ~6 hits × 1.65
      element: 'Nature',
      poise: 18,
      spReturn: 0,
      inflicts: ['heal'],
    },
    talents: {
      summary: 'Applies Corrosion on Final Strike, consumes it with Battle Skill for 30s Physical + Arts Susceptibility (+20–40%) & healing shadows.',
    },
  },

  chr_0032_lizhiyan: {
    id: 'chr_0032_lizhiyan',
    basicCycleSec: 2.4,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 5.0,
      element: 'Nature',
      poise: 10,
      minRecastSec: 6,
      priority: 8,
      inflicts: ['nature_inflict'],
    },
    combo: {
      cd: 18,
      trigger: 'controlled_final_strike',
      triggerLabel: 'Controlled Final Strike / Array',
      mult: 5.0,
      element: 'Nature',
      poise: 10,
      spReturn: 30,
      uspGain: 10,
      inflicts: ['sp_recover', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscArts', value: 0.08, durationSec: 6, label: 'Yinglung Stance (+8% Arts Susc)' },
      ],
    },
    ultimate: {
      energyCost: 100,
      cd: 20,
      mult: 19.8, // 1.8 + 3.6 + 14.4 (Cluster Strikes triggered by Controlled Final Strikes!)
      element: 'Nature',
      poise: 20,
      spReturn: 0,
      inflicts: ['susceptibility'],
      buffs: [
        { target: 'self', stat: 'ampArts', value: 0.24, durationSec: 15, label: 'Array Arcana INT (+24% Arts Amp)' },
        { target: 'enemy', stat: 'suscNature', value: 0.1, durationSec: 10, label: 'Array Arcana (+Nature/Cryo Susc)' },
        { target: 'enemy', stat: 'suscCryo', value: 0.1, durationSec: 10, label: 'Array Arcana (+Nature/Cryo Susc)' },
      ],
    },
    talents: {
      summary: 'Strong Nature Caster; Controlled Final Strikes trigger Ult Cluster Strikes + enhanced Corrosion Shred (+10s & 1.1×).',
    },
  },

  chr_0034_typhoea: {
    id: 'chr_0034_typhoea',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 23, // 5th ABATK is Final Strike when piloted
      mult: 0.5, // Hovering leap (floating_start = 0.5x; the 5 Hovering ABATKs are Basic Attack DMG + Nature Bursts!)
      bonusMult: 2.7, // Off-field / Hunting Arrow plunge bonus
      bonusCondition: ['nature_inflict'],
      element: 'Nature',
      poise: 20,
      minRecastSec: 7,
      priority: 10,
      inflicts: ['arts_burst'],
      consumes: ['nature_inflict'],
    },
    combo: {
      cd: 19,
      trigger: 'on_nature_burst_signs',
      triggerLabel: 'Max Signs from Nature Bursts',
      mult: 8.0, // 2 + 6s × 1
      element: 'Nature',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['slow'],
      buffs: [
        { target: 'enemy', stat: 'suscNature', value: 0.1, durationSec: 6, label: 'Barrage Array (+10% Nature Burst Taken)' },
      ],
    },
    ultimate: {
      energyCost: 200,
      cd: 20,
      mult: 8.0, // Imbued Arrow explosion; Hovering 5 ABATKs + Hail of Arrows are in pilotBonusMult!
      pilotBonusMult: 10.5,
      element: 'Nature',
      poise: 20,
      spReturn: 0,
      inflicts: ['arts_burst'],
    },
    talents: {
      summary: 'Nature Burst Striker; Hovering unleashes 5 Aerial Basic Attacks (ABATKs) that consume Hunting Arrows & Nature Inflictions for 1.3× Nature Bursts.',
    },
  },

  chr_0040_sweetpie: {
    id: 'chr_0040_sweetpie',
    basicCycleSec: 2.45,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.0,
      bonusMult: 3.0, // 3 Hot Edgy Naives stacks
      bonusCondition: ['nature_inflict', 'arts_burst'],
      element: 'Nature',
      poise: 10,
      minRecastSec: 8,
      priority: 7,
      inflicts: ['nature_inflict', 'combustion'],
    },
    combo: {
      cd: 6,
      trigger: 'on_nature_or_burst',
      triggerLabel: 'Nature Infliction or Arts Burst',
      mult: 0.7,
      element: 'Nature',
      poise: 5,
      spReturn: 12,
      uspGain: 5,
      inflicts: ['arts_burst', 'sp_recover'],
      buffs: [
        { target: 'team', stat: 'artsDmgPct', value: 0.045, durationSec: 15, label: 'Bottomless Arsenal (+4.5% Team Arts DMG)' },
        { target: 'team', stat: 'natureDmgPct', value: 0.045, durationSec: 15, label: 'Bottomless Arsenal (+4.5% Team Nature DMG)' },
      ],
    },
    ultimate: {
      energyCost: 150,
      cd: 20,
      mult: 6.0,
      element: 'Nature',
      poise: 20,
      spReturn: 50, // 30 base + 2 snacks × 10
      inflicts: ['nature_inflict', 'sp_recover', 'heal'],
    },
    talents: {
      summary: '6s CD Combo triggers off ANY Arts Burst for SP + Nature Burst + Team Arts/Nature DMG + Picnic Snack heals/SP.',
    },
  },

  chr_0022_bounda: {
    id: 'chr_0022_bounda',
    basicCycleSec: 2.3,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 4.2,
      element: 'Nature',
      poise: 10,
      minRecastSec: 7,
      priority: 7,
      inflicts: ['nature_inflict', 'slow'],
    },
    combo: {
      cd: 38,
      trigger: 'on_cryo_or_nature_stacks_2',
      triggerLabel: '2+ Cryo or Nature Infliction stacks',
      mult: 7.0,
      element: 'Nature',
      poise: 10,
      spReturn: 10,
      uspGain: 10,
      inflicts: ['nature_inflict', 'sp_recover'],
    },
    ultimate: {
      energyCost: 100,
      cd: 10,
      mult: 10.0,
      element: 'Nature',
      poise: 20,
      spReturn: 0,
      inflicts: ['nature_inflict'],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'allDmgPct', value: 0.16, label: 'Love the Stab (+20% vs Slowed, ~80% up)' },
      ],
      summary: 'High-ratio Nature basic attack chain (5.91x); slows enemies for +20% DMG and adds extra Cryo/Nature stacks.',
    },
  },

  chr_0016_laevat: {
    id: 'chr_0016_laevat',
    basicCycleSec: 2.25,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 2.1,
      bonusMult: 7.7, // 4 Melting Flame stacks -> big blast + Combustion + 100 USP
      bonusCondition: ['heat_inflict'],
      element: 'Heat',
      poise: 20,
      minRecastSec: 7,
      priority: 10,
      inflicts: ['combustion'],
      consumes: ['heat_inflict'],
    },
    combo: {
      cd: 9,
      trigger: 'on_combustion_or_corrosion',
      triggerLabel: 'Combustion or Corrosion applied',
      mult: 5.4,
      element: 'Heat',
      poise: 10,
      spReturn: 0,
      uspGain: 25,
      inflicts: [],
    },
    ultimate: {
      energyCost: 300,
      cd: 10,
      mult: 6.08,
      pilotBonusMult: 22.0, // 15s Twilight enhanced BATK (10.44x/chain) when controlled!
      element: 'Heat',
      poise: 24,
      spReturn: 0,
      inflicts: ['heat_inflict'],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'resIgnoreSelf', value: 20, label: 'Scorching Heart (Ignore 20 Heat RES)' },
      ],
      summary: 'Top Heat Striker; absorbs Heat Inflictions on Final Strikes for Melting Flame (+100 USP at 4 stacks) & 20 Heat RES Ignore; massive Ult when piloted.',
    },
  },

  chr_0006_wolfgd: {
    id: 'chr_0006_wolfgd',
    basicCycleSec: 2.3,
    battle: {
      spCost: 100,
      spReturn: 10, // Talent 2 refunds 10 SP on Reaction consume
      mult: 3.11,
      bonusMult: 7.7, // Consumes Combustion or Electrification for massive shot!
      bonusCondition: ['combustion', 'electrification'],
      element: 'Heat',
      poise: 10,
      minRecastSec: 6,
      priority: 9,
      inflicts: ['heat_inflict'],
      consumes: ['combustion', 'electrification'],
    },
    combo: {
      cd: 19,
      trigger: 'on_arts_infliction',
      triggerLabel: 'Any Arts Infliction applied',
      mult: 1.35,
      element: 'Heat',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['heat_inflict'],
    },
    ultimate: {
      energyCost: 90,
      cd: 10,
      mult: 3.6,
      element: 'Heat',
      poise: 15,
      spReturn: 0,
      inflicts: ['combustion'],
      buffs: [
        { target: 'self', stat: 'heatDmgPct', value: 0.3, durationSec: 10, label: 'Scorching Fangs (+30% Heat DMG)' },
      ],
    },
    talents: {
      summary: 'Triggers Heat Infliction off ANY Arts Infliction; Battle Skill consumes Combustion OR Electrification for huge Heat burst.',
    },
  },

  chr_0033_camille: {
    id: 'chr_0033_camille',
    basicCycleSec: 2.4,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.0,
      element: 'Heat',
      poise: 10,
      minRecastSec: 15,
      priority: 8,
      inflicts: ['heat_inflict', 'weakness', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscHeat', value: 0.07, durationSec: 45, label: 'Vesperwings (+7% Heat Susc)' },
      ],
    },
    combo: {
      cd: 18,
      trigger: 'on_heat_consume',
      triggerLabel: 'Heat Infliction consumed/absorbed',
      mult: 5.0,
      element: 'Heat',
      poise: 15,
      spReturn: 20,
      uspGain: 10,
      inflicts: ['sp_recover', 'link', 'heal'],
      buffs: [
        { target: 'self', stat: 'heatDmgPct', value: 0.2, durationSec: 40, label: 'Bloodfount Revival (+20% Heat DMG)' },
        { target: 'other_teammates', stat: 'heatDmgPct', value: 0.05, durationSec: 40, label: 'Bloodfount Revival (+5% Team Heat DMG)' },
        { target: 'team', stat: 'link', value: 0.2, durationSec: 15, label: 'Hunter of Transgression (Link)' },
      ],
    },
    ultimate: {
      energyCost: 130,
      cd: 20,
      mult: 11.0, // 6.0 + free Hunter Pursuit 5.0
      element: 'Heat',
      poise: 25,
      spReturn: 60, // 40 + 20 Pursuit
      inflicts: ['heat_inflict', 'sp_recover'],
    },
    talents: {
      summary: 'Heat Vanguard SP battery (+60 SP Ult, +20 SP Combo); grants 45s Heat Susceptibility, Link, and Team Heat DMG.',
    },
  },

  chr_0019_karin: {
    id: 'chr_0019_karin',
    basicCycleSec: 2.2,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.2,
      element: 'Heat',
      poise: 10,
      minRecastSec: 12,
      priority: 5,
      inflicts: ['heat_inflict'],
    },
    combo: {
      cd: 9,
      trigger: 'on_stagger',
      triggerLabel: 'Enemy Staggered / Stagger Node',
      mult: 3.6,
      element: 'Physical',
      poise: 10,
      spReturn: 22, // 15 base × INT scaling
      uspGain: 5,
      inflicts: ['sp_recover'],
    },
    ultimate: {
      energyCost: 120,
      cd: 20,
      mult: 0,
      element: 'Heat',
      poise: 0,
      spReturn: 80,
      inflicts: ['sp_recover', 'link'],
      buffs: [
        { target: 'team', stat: 'link', value: 0.2, durationSec: 15, label: 'Staying in the Zone (Link)' },
      ],
    },
    talents: {
      summary: 'Universal SP Battery Vanguard (+80 SP & Link on Ult, SP recovery on Stagger).',
    },
  },

  chr_0009_azrila: {
    id: 'chr_0009_azrila',
    basicCycleSec: 2.85,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.9,
      element: 'Heat',
      poise: 20,
      minRecastSec: 10,
      priority: 5,
      inflicts: ['knockdown', 'vulnerability', 'protection'],
    },
    combo: {
      cd: 18,
      trigger: 'on_controlled_hit',
      triggerLabel: 'Controlled Operator attacked',
      mult: 2.3,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['knockdown', 'vulnerability', 'heal'],
    },
    ultimate: {
      energyCost: 100,
      cd: 20,
      mult: 6.5,
      element: 'Heat',
      poise: 25,
      spReturn: 0,
      inflicts: ['shield'],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'atkPct', value: 0.135, label: 'Pay the Ferric Price (~1.5 stacks ATK)' },
      ],
      summary: 'Defender providing Shields, Healing, high Stagger, and Knock Down (Vulnerability).',
    },
  },

  chr_0017_yvonne: {
    id: 'chr_0017_yvonne',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 4.0,
      bonusMult: 4.0, // consuming Cryo/Nature Inflictions -> Solidification
      bonusCondition: ['cryo_inflict', 'nature_inflict'],
      element: 'Cryo',
      poise: 10,
      minRecastSec: 6,
      priority: 10,
      inflicts: ['solidification'],
      consumes: ['cryo_inflict', 'nature_inflict'],
    },
    combo: {
      cd: 18,
      trigger: 'controlled_final_strike_on_solidification',
      triggerLabel: 'Final Strike on Solidified enemy',
      mult: 6.0, // 4×1 + 2 boom
      element: 'Cryo',
      poise: 10,
      spReturn: 0,
      uspGain: 20,
      inflicts: ['solidification'],
    },
    ultimate: {
      energyCost: 220,
      cd: 10,
      mult: 9.0,
      pilotBonusMult: 16.0, // 7s Tink-a-Bella rapid enhanced BATKs + Crit stacking when piloted
      element: 'Cryo',
      poise: 20,
      spReturn: 0,
      inflicts: [],
      consumes: ['solidification'],
      buffs: [
        { target: 'self', stat: 'critRate', value: 0.3, durationSec: 7, label: 'Cryoblasting Pistolier (+Crit Rate)' },
      ],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'critDmg', value: 0.32, label: 'Freezing Point (+20–40% Crit DMG vs Cryo/Solid)' },
      ],
      summary: 'Premier Cryo Striker; turns Cryo/Nature Inflictions into Solidification (+40 USP); huge Crit stacking Ult when piloted.',
    },
  },

  chr_0026_lastrite: {
    id: 'chr_0026_lastrite',
    basicCycleSec: 2.95,
    battle: {
      spCost: 100,
      spReturn: 30,
      mult: 3.2,
      element: 'Cryo',
      poise: 10,
      minRecastSec: 6,
      priority: 9,
      inflicts: ['cryo_inflict', 'sp_recover'],
    },
    combo: {
      cd: 8,
      trigger: 'on_cryo_stacks_3',
      triggerLabel: '3+ Cryo Infliction stacks',
      mult: 7.2, // consumes 3-4 stacks
      element: 'Cryo',
      poise: 15,
      spReturn: 0,
      uspGain: 85, // 40 + 3×15
      inflicts: ['susceptibility'],
      consumes: ['cryo_inflict'],
      buffs: [
        { target: 'enemy', stat: 'suscCryo', value: 0.14, durationSec: 15, label: 'Hypothermia (+12–16% Cryo Susc)' },
      ],
    },
    ultimate: {
      energyCost: 240,
      cd: 20,
      mult: 20.0, // 4+4+8 × Cryo Susc boost
      element: 'Cryo',
      poise: 20,
      spReturn: 0,
      inflicts: [],
      selfEnergyOnly: true,
    },
    talents: {
      summary: 'Heavy Cryo Striker; Battle Skill buffs Controlled Final Strike & returns 30 SP; Combo consumes 3+ Cryo stacks for massive nuke & Cryo Susceptibility.',
    },
  },

  chr_0027_tangtang: {
    id: 'chr_0027_tangtang',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 30,
      mult: 4.8,
      element: 'Cryo',
      poise: 10,
      minRecastSec: 6,
      priority: 8,
      inflicts: ['cryo_inflict', 'susceptibility', 'sp_recover'],
      buffs: [
        { target: 'enemy', stat: 'suscArts', value: 0.1, durationSec: 15, label: 'Waterspout (+10% Arts Susc)' },
      ],
    },
    combo: {
      cd: 12,
      trigger: 'on_cryo_or_burst',
      triggerLabel: 'Cryo Infliction or Arts Burst',
      mult: 2.4,
      element: 'Cryo',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['slow'],
    },
    ultimate: {
      energyCost: 90,
      cd: 20,
      mult: 10.2,
      element: 'Cryo',
      poise: 20,
      spReturn: 0,
      inflicts: ['immobilization', 'cryo_inflict'],
    },
    talents: {
      summary: 'Triggers Whirlpools off ANY Arts Burst or Cryo Infliction; Battle Skill refunds 20–40 SP & applies +10% Arts Susceptibility.',
    },
  },

  chr_0036_jsspsi: {
    id: 'chr_0036_jsspsi',
    basicCycleSec: 2.8,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 2.5,
      element: 'Cryo',
      poise: 10,
      minRecastSec: 18, // Artful Intent 20s duration
      priority: 8,
      inflicts: ['cryo_inflict', 'immobilization'],
      buffs: [
        { target: 'enemy', stat: 'suscAll', value: 0.13, durationSec: 20, label: 'Artful Intent (+13% Recorded DMG Burst)' },
      ],
    },
    combo: {
      cd: 15,
      trigger: 'on_cryo_or_heat_consume',
      triggerLabel: 'Cryo or Heat Infliction consumed',
      mult: 7.5,
      element: 'Cryo',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: [],
    },
    ultimate: {
      energyCost: 80,
      cd: 30,
      mult: 5.0,
      element: 'Cryo',
      poise: 20,
      spReturn: 0,
      inflicts: ['amp'],
      buffs: [
        { target: 'team', stat: 'ampCryo', value: 0.36, durationSec: 12, label: 'Giant Ink Lung (+36% Cryo Amp)' },
        { target: 'team', stat: 'ampHeat', value: 0.36, durationSec: 12, label: 'Giant Ink Lung (+36% Heat Amp)' },
      ],
    },
    talents: {
      passiveBuffs: [
        { target: 'controlled', stat: 'comboCdr', value: 0.18, label: "Proxy's Patronage (Pilot Combo CD cut on Ult)" },
      ],
      summary: 'Artful Intent adds +13% total DMG burst on any team; Ult grants +36% Cryo/Heat Amp & cuts Controlled Operator Combo CD.',
    },
  },

  chr_0011_seraph: {
    id: 'chr_0011_seraph',
    basicCycleSec: 2.4,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 0,
      element: 'Cryo',
      poise: 0,
      minRecastSec: 16,
      priority: 7,
      inflicts: ['heal', 'amp'],
      buffs: [
        { target: 'controlled', stat: 'ampArts', value: 0.15, durationSec: 25, label: 'Auxiliary Crystal (+15% Pilot Arts Amp)' },
      ],
    },
    combo: {
      cd: 7,
      trigger: 'on_own_battle_setup',
      triggerLabel: 'Controlled Final Strikes use Crystal',
      mult: 4.5,
      element: 'Cryo',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['cryo_inflict', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscCryo', value: 0.1, durationSec: 5, label: 'Execute Process (+10% Cryo DMG Taken)' },
      ],
    },
    ultimate: {
      energyCost: 80,
      cd: 20,
      mult: 0,
      element: 'Cryo',
      poise: 0,
      spReturn: 0,
      inflicts: ['amp'],
      buffs: [
        {
          target: 'team',
          stat: 'ampCryo',
          value: 0.24,
          scaleAttr: 'int',
          scalePerPoint: 0.0003,
          scaleMax: 0.36,
          durationSec: 12,
          label: 'Stack Overflow (INT → Team Cryo Amp)',
        },
        {
          target: 'team',
          stat: 'ampNature',
          value: 0.24,
          scaleAttr: 'int',
          scalePerPoint: 0.0003,
          scaleMax: 0.36,
          durationSec: 12,
          label: 'Stack Overflow (INT → Team Nature Amp)',
        },
      ],
    },
    talents: {
      summary: 'Healer/Supporter: grants Controlled Operator +15% Arts Amp for 25s + INT-scaling Team Cryo/Nature Amp on Ult.',
    },
  },

  chr_0024_deepfin: {
    id: 'chr_0024_deepfin',
    basicCycleSec: 2.3,
    battle: {
      spCost: 100,
      spReturn: 25,
      mult: 4.5,
      element: 'Physical',
      poise: 10,
      minRecastSec: 8,
      priority: 6,
      inflicts: ['solidification', 'sp_recover'],
      consumes: ['cryo_inflict'],
    },
    combo: {
      cd: 8,
      trigger: 'on_reaction_consume',
      triggerLabel: 'Arts Reaction or Crystal consumed',
      mult: 3.4,
      element: 'Physical',
      poise: 10,
      spReturn: 17,
      uspGain: 10,
      inflicts: ['sp_recover'],
    },
    ultimate: {
      energyCost: 100,
      cd: 20,
      mult: 9.8,
      element: 'Cryo',
      poise: 20,
      spReturn: 25,
      inflicts: ['cryo_inflict', 'sp_recover'],
    },
    talents: {
      summary: 'Cryo Vanguard SP generator; Combo triggers off ANY Arts Reaction consumption (+17 SP) and Ult deals 9.8x Cryo +25 SP.',
    },
  },

  chr_0014_aurora: {
    id: 'chr_0014_aurora',
    basicCycleSec: 2.9,
    battle: {
      spCost: 100,
      spReturn: 30,
      mult: 4.5,
      element: 'Cryo',
      poise: 20,
      minRecastSec: 12,
      priority: 4,
      inflicts: ['cryo_inflict', 'protection', 'sp_recover'],
    },
    combo: {
      cd: 23,
      trigger: 'on_controlled_hit',
      triggerLabel: 'Controlled Operator <60% HP',
      mult: 0,
      element: 'Cryo',
      poise: 0,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['heal'],
    },
    ultimate: {
      energyCost: 80,
      cd: 20,
      mult: 11.0, // 4.5 + 10 ticks × 0.65
      element: 'Cryo',
      poise: 20,
      spReturn: 0,
      inflicts: ['solidification'],
    },
    talents: {
      summary: 'Cryo Defender with emergency healing, 30 SP shield counter, and Solidification Snow Zone Ult.',
    },
  },

  chr_0021_whiten: {
    id: 'chr_0021_whiten',
    basicCycleSec: 2.45,
    battle: {
      spCost: 100,
      spReturn: 10,
      mult: 3.5,
      element: 'Cryo',
      poise: 10,
      minRecastSec: 8,
      priority: 6,
      inflicts: ['cryo_inflict'],
    },
    combo: {
      cd: 17,
      trigger: 'on_solidification',
      triggerLabel: 'Enemy suffers Solidification',
      mult: 6.3,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['lift', 'vulnerability', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.15, durationSec: 6, label: 'Distortion (+15% Physical Susc)' },
      ],
    },
    ultimate: {
      energyCost: 70,
      cd: 10,
      mult: 11.0,
      element: 'Physical',
      poise: 20,
      spReturn: 0,
      inflicts: ['lift', 'vulnerability'],
    },
    talents: {
      summary: 'Cryo/Physical Shatter Guard; triggers Lift + 15% Physical Susceptibility on Solidification; fast 70-cost 11x Physical Ult.',
    },
  },

  chr_0003_endminf: {
    id: 'chr_0003_endminf',
    basicCycleSec: 2.35,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.5,
      bonusMult: 4.0, // Shatters attached Originium Crystal during BS for +4.0x Physical DMG!
      bonusCondition: ['originium_crystal'],
      element: 'Physical',
      poise: 10,
      minRecastSec: 6,
      priority: 9,
      inflicts: ['crush'],
      consumes: ['vulnerability', 'originium_crystal'],
      buffs: [
        { target: 'self', stat: 'atkPct', value: 0.3, durationSec: 15, label: 'Essence Disintegration (+30% ATK on Shatter)' },
      ],
    },
    combo: {
      cd: 15,
      trigger: 'on_teammate_combo',
      triggerLabel: 'Another teammate deals Combo DMG',
      mult: 1.0, // 1.0x seal dash; 4.0x/6.0x Crystal Shatter triggers during BS/Ult!
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['originium_crystal'],
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.2, durationSec: 8, label: 'Realspace Stasis (+20% Phys DMG Taken)' },
      ],
    },
    ultimate: {
      energyCost: 80,
      cd: 10,
      mult: 14.0, // 8.0 + 6.0 crystal shatter
      element: 'Physical',
      poise: 25,
      spReturn: 0,
      inflicts: [],
      consumes: ['originium_crystal'],
    },
    talents: {
      summary: 'Triggers Originium Crystals off ANY teammate Combo Skill for +20% Physical DMG Taken, +30% ATK on Shatter, & 14x Ult shatter.',
    },
  },

  chr_0005_chen: {
    id: 'chr_0005_chen',
    basicCycleSec: 2.2,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.8,
      element: 'Physical',
      poise: 10,
      minRecastSec: 6,
      priority: 8,
      inflicts: ['lift', 'vulnerability'],
    },
    combo: {
      cd: 15,
      trigger: 'on_vulnerability',
      triggerLabel: 'Enemy becomes Vulnerable',
      mult: 2.7,
      element: 'Physical',
      poise: 5,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['lift', 'vulnerability'],
    },
    ultimate: {
      energyCost: 70,
      cd: 10,
      mult: 15.09, // 6×0.81 + 10.23
      element: 'Physical',
      poise: 35,
      spReturn: 0,
      inflicts: [],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'atkPct', value: 0.24, label: 'Slashing Edge (~3 stacks ATK +24%)' },
      ],
      summary: 'Fast Vulnerability stacker (Lift on BS & Combo) with 70-cost 15x Physical Ult & up to +40% self ATK.',
    },
  },

  chr_0015_lifeng: {
    id: 'chr_0015_lifeng',
    basicCycleSec: 2.45,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 5.4, // 2×0.86 + 2.68 + 1.0 Knock Down talent
      element: 'Physical',
      poise: 10,
      minRecastSec: 8,
      priority: 9,
      inflicts: ['knockdown', 'vulnerability', 'susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.12, durationSec: 12, label: 'Turbid Avatar (+12% Physical Susc)' },
      ],
    },
    combo: {
      cd: 15,
      trigger: 'controlled_final_strike_on_phys_debuff',
      triggerLabel: 'Final Strike on Phys Susc / Breach target',
      mult: 4.8,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['link'],
      buffs: [
        { target: 'team', stat: 'link', value: 0.2, durationSec: 20, label: 'Aspect of Wrath (Link)' },
      ],
    },
    ultimate: {
      energyCost: 90,
      cd: 15,
      mult: 16.0, // 4 + 4 + 6 (Link) + 2×1.0 KD talent
      element: 'Physical',
      poise: 15,
      spReturn: 0,
      inflicts: ['knockdown', 'vulnerability'],
    },
    talents: {
      passiveBuffs: [
        { target: 'self', stat: 'atkPct', value: 0, scaleAttr: 'int', scalePerPoint: 0.0015, label: 'Illumination (INT → ATK%)' },
        { target: 'self', stat: 'atkPct', value: 0, scaleAttr: 'wil', scalePerPoint: 0.0015, label: 'Illumination (WIL → ATK%)' },
      ],
      summary: 'Premier Physical Guard; applies Physical Susceptibility + Knock Down, grants team Link on Final Strike, huge 16x Ult.',
    },
  },

  chr_0029_pograni: {
    id: 'chr_0029_pograni',
    basicCycleSec: 2.25,
    battle: {
      spCost: 100,
      spReturn: 25,
      mult: 4.3,
      element: 'Physical',
      poise: 10,
      minRecastSec: 7,
      priority: 8,
      inflicts: ['breach', 'sp_recover', 'susceptibility'],
      consumes: ['vulnerability'],
    },
    combo: {
      cd: 17,
      trigger: 'on_crush_or_breach',
      triggerLabel: 'Crush or Breach consumes Vulnerability',
      mult: 5.14,
      element: 'Physical',
      poise: 10,
      spReturn: 23,
      uspGain: 10,
      inflicts: ['sp_recover'],
    },
    ultimate: {
      energyCost: 90,
      cd: 10,
      mult: 11.5, // 3 + 4×1 + 4.5
      element: 'Physical',
      poise: 25,
      spReturn: 80, // 4×10 + 40
      inflicts: ['sp_recover'],
      buffs: [
        { target: 'team', stat: 'atkPct', value: 0.16, durationSec: 15, label: 'Fervent Morale (~2 stacks Team ATK +16%)' },
        { target: 'team', stat: 'artsIntensity', value: 16, durationSec: 15, label: 'Fervent Morale (+16 Arts Intensity)' },
      ],
    },
    talents: {
      summary: 'Physical Vanguard powerhouse; applies Breach, refunds massive SP (+80 Ult, +25 BS, +23 Combo), grants Team Fervent Morale ATK%.',
    },
  },

  chr_0028_wulfa: {
    id: 'chr_0028_wulfa',
    basicCycleSec: 2.25,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 1.92,
      bonusMult: 2.88,
      bonusCondition: ['vulnerability'],
      element: 'Physical',
      poise: 20,
      minRecastSec: 7,
      priority: 9,
      inflicts: ['lift', 'vulnerability', 'susceptibility'],
      dotMultPerSec: 0.3, // Razor Clawmark 30% ATK/s Physical bleed
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.12, durationSec: 25, label: 'Razor Clawmark (+12% Physical Taken)' },
        { target: 'enemy', stat: 'suscHeat', value: 0.12, durationSec: 25, label: 'Razor Clawmark (+12% Heat Taken)' },
      ],
    },
    combo: {
      cd: 14,
      trigger: 'on_vulnerability_and_arts',
      triggerLabel: 'Enemy has Vulnerability + Arts Infliction',
      mult: 6.3, // 1.5 + 3.0 + 1.8 (1 Arts Infliction stack; +1.8 extra when >=2 stacks consumed)
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 20,
      inflicts: ['lift', 'vulnerability'],
      consumes: ['heat_inflict', 'electric_inflict', 'cryo_inflict', 'nature_inflict'],
      buffs: [
        { target: 'self', stat: 'critRate', value: 0.25, durationSec: 15, label: 'Blazing Shadow (+25% Crit Rate)' },
        { target: 'self', stat: 'critDmg', value: 0.5, durationSec: 15, label: 'Blazing Shadow (+50% Crit DMG)' },
      ],
    },
    ultimate: {
      energyCost: 110,
      cd: 10,
      mult: 15.0, // ~5 + 2.5 + 7.5 Heat
      element: 'Heat',
      poise: 25,
      spReturn: 0,
      inflicts: ['heat_inflict'],
    },
    talents: {
      summary: 'Hybrid Physical/Heat Crit Guard; Razor Clawmark adds 25s bleed + 12% Phys/Heat DMG Taken; massive self Crit buff.',
    },
  },

  chr_0031_mifu: {
    id: 'chr_0031_mifu',
    basicCycleSec: 2.8,
    battle: {
      spCost: 50,
      spReturn: 0,
      mult: 3.5,
      bonusMult: 6.0, // World Splitter Crush when consuming 3+ Vuln
      bonusCondition: ['vulnerability'],
      element: 'Physical',
      poise: 10,
      minRecastSec: 6,
      priority: 10,
      inflicts: ['crush'],
      consumes: ['vulnerability'],
    },
    combo: {
      cd: 19,
      trigger: 'on_vulnerability_3plus',
      triggerLabel: '3+ Vulnerability stacks',
      mult: 2.5,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['susceptibility', 'shield'],
      buffs: [
        { target: 'enemy', stat: 'suscPhysical', value: 0.05, durationSec: 16, label: 'Fists of No Regrets (+5% Phys Susc)' },
      ],
    },
    ultimate: {
      energyCost: 80,
      cd: 15,
      mult: 7.0,
      element: 'Physical',
      poise: 20,
      spReturn: 0,
      inflicts: ['lift', 'vulnerability'],
    },
    talents: {
      summary: '50 SP Crush specialist; World Splitter explodes for massive Physical Crush DMG on 3+ Vulnerability stacks.',
    },
  },

  chr_0018_dapan: {
    id: 'chr_0018_dapan',
    basicCycleSec: 2.85,
    battle: {
      spCost: 100,
      spReturn: 0,
      mult: 3.0,
      element: 'Physical',
      poise: 10,
      minRecastSec: 8,
      priority: 7,
      inflicts: ['lift', 'vulnerability'],
    },
    combo: {
      cd: 19,
      trigger: 'on_vulnerability_4',
      triggerLabel: '4 Vulnerability stacks',
      mult: 7.8, // 6.5 × 1.2 Crush bonus
      element: 'Physical',
      poise: 15,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['crush'],
      consumes: ['vulnerability'],
      buffs: [
        { target: 'self', stat: 'physDmgPct', value: 0.24, durationSec: 10, label: 'Reduce and Thicken (+24% Phys DMG)' },
      ],
    },
    ultimate: {
      energyCost: 90,
      cd: 15,
      mult: 7.0, // 6×0.5 + 4.0
      element: 'Physical',
      poise: 20,
      spReturn: 0,
      inflicts: ['lift', 'knockdown', 'vulnerability'],
    },
    talents: {
      summary: 'Physical Striker; double-stacks Vulnerability with Ult (Lift + KD) and nukes 4-stack Crush on Combo.',
    },
  },

  chr_0039_mimino: {
    id: 'chr_0039_mimino',
    basicCycleSec: 2.3,
    battle: {
      spCost: 50, // 100 - 50 return
      spReturn: 0,
      mult: 2.0,
      element: 'Physical',
      poise: 10,
      minRecastSec: 12,
      priority: 7,
      inflicts: ['vulnerability', 'protection', 'amp'],
      buffs: [
        { target: 'team', stat: 'ampPhysical', value: 0.1, durationSec: 15, label: 'Armed DEF-Zone (+10% Physical Amp)' },
      ],
    },
    combo: {
      cd: 21,
      trigger: 'on_cc_on_marked',
      triggerLabel: 'Lift / KD / Solidification / Immobilization on marked target',
      mult: 4.2,
      element: 'Physical',
      poise: 15,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['vulnerability'],
    },
    ultimate: {
      energyCost: 130,
      cd: 20,
      mult: 13.2,
      element: 'Physical',
      poise: 15,
      spReturn: 0,
      inflicts: ['lift', 'vulnerability', 'susceptibility'],
      buffs: [
        {
          target: 'enemy',
          stat: 'suscPhysical',
          value: 0.1,
          scaleAttr: 'wil',
          scalePerPoint: 0.0002,
          scaleMax: 0.12,
          durationSec: 12,
          label: 'Direct LoS Firing (Will → Physical Susc)',
        },
      ],
    },
    talents: {
      summary: 'Physical Supporter; 50 SP zone grants +10% Physical Amp & Protection; Ult deals 13.2x + Will-scaling Physical Susceptibility.',
    },
  },

  chr_0020_meurs: {
    id: 'chr_0020_meurs',
    basicCycleSec: 2.85,
    battle: {
      spCost: 100,
      spReturn: 30,
      mult: 4.0,
      element: 'Physical',
      poise: 20,
      minRecastSec: 12,
      priority: 4,
      inflicts: ['vulnerability', 'protection', 'sp_recover'],
    },
    combo: {
      cd: 33,
      trigger: 'on_controlled_hit',
      triggerLabel: 'Enemy charges skill or Pilot <40% HP',
      mult: 2.8,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['shield'],
    },
    ultimate: {
      energyCost: 80,
      cd: 15,
      mult: 10.05, // 2 + 2.7 + 4 + 3×0.45 shockwaves
      element: 'Physical',
      poise: 20,
      spReturn: 0,
      inflicts: ['weakness', 'knockdown', 'vulnerability'],
    },
    talents: {
      summary: 'Physical Defender; Shields + Weakness + Knock Down + Vulnerability counter.',
    },
  },

  chr_0038_purrche: {
    id: 'chr_0038_purrche',
    basicCycleSec: 2.45,
    battle: {
      spCost: 100,
      spReturn: 40,
      mult: 4.0,
      element: 'Nature',
      poise: 20,
      minRecastSec: 12,
      priority: 5,
      inflicts: ['nature_inflict', 'protection', 'sp_recover'],
    },
    combo: {
      cd: 22,
      trigger: 'on_controlled_hit',
      triggerLabel: 'Controlled Operator attacked',
      mult: 1.5,
      element: 'Physical',
      poise: 10,
      spReturn: 0,
      uspGain: 10,
      inflicts: ['heal'],
    },
    ultimate: {
      energyCost: 100,
      cd: 20,
      mult: 9.0,
      element: 'Physical',
      poise: 30,
      spReturn: 0,
      inflicts: ['susceptibility'],
      buffs: [
        { target: 'enemy', stat: 'suscArts', value: 0.05, durationSec: 8, label: "Ambassador's Special (+Arts Susc)" },
      ],
    },
    talents: {
      summary: 'Defender/Healer; 40 SP block counter applies Nature Infliction, high Stagger & light Arts Susceptibility on Ult.',
    },
  },
};

export function isProvisionalOperator(opId: string): boolean {
  return !(opId in OPERATOR_KITS);
}

function extractGroupElement(group: SkillGroupRaw | undefined, fallback: Element): Element {
  const desc = group?.desc || '';
  if (/Heat DMG/i.test(desc)) return 'Heat';
  if (/Electric DMG/i.test(desc)) return 'Electric';
  if (/Cryo DMG/i.test(desc)) return 'Cryo';
  if (/Nature DMG/i.test(desc)) return 'Nature';
  if (/Physical DMG/i.test(desc)) return 'Physical';
  return fallback;
}

function extractGroupInflicts(group: SkillGroupRaw | undefined): StatusTag[] {
  const desc = group?.desc || '';
  if (!desc) return [];
  const tags: StatusTag[] = [];
  const add = (t: StatusTag) => {
    if (!tags.includes(t)) tags.push(t);
  };
  if (/Electric Infliction/i.test(desc)) add('electric_inflict');
  if (/Heat Infliction/i.test(desc)) add('heat_inflict');
  if (/Cryo Infliction/i.test(desc)) add('cryo_inflict');
  if (/Nature Infliction/i.test(desc)) add('nature_inflict');
  if (/Electrification/i.test(desc)) add('electrification');
  if (/Combustion/i.test(desc)) add('combustion');
  if (/Solidification/i.test(desc)) add('solidification');
  if (/Corrosion/i.test(desc)) add('corrosion');
  if (/Arts Burst/i.test(desc)) add('arts_burst');
  if (/\bLift\b/i.test(desc)) add('lift');
  if (/Knock\s*Down/i.test(desc)) add('knockdown');
  if (/\bCrush\b/i.test(desc)) add('crush');
  if (/\bBreach\b/i.test(desc)) add('breach');
  if (/Vulnerability/i.test(desc)) add('vulnerability');
  if (/Susceptibility/i.test(desc)) add('susceptibility');
  if (/\bAmp\b/i.test(desc)) add('amp');
  if (/\bShield\b/i.test(desc)) add('shield');
  if (/restores?\s+.*HP|\bheals?\b/i.test(desc)) add('heal');
  if (/recovers?\s+.*SP/i.test(desc)) add('sp_recover');
  return tags;
}

function extractSkillMultiplier(group: SkillGroupRaw | undefined, fallbackMult: number): number {
  const sub = group?.skills?.[0];
  const bb = sub?.bbLv12;
  const desc = group?.desc || '';
  const mentionsDmg = /DMG|damage/i.test(desc);
  if (!bb) return mentionsDmg ? fallbackMult : 0;

  const entries = Object.entries(bb);
  const displayScales = entries.filter(
    ([k, v]) =>
      (k.startsWith('display_atk_scale') || k.startsWith('atk_scale_display')) &&
      !k.includes('_per_') &&
      typeof v === 'number' &&
      v > 0 &&
      v <= 30
  );
  if (displayScales.length > 0) {
    return Math.round(displayScales.reduce((s, [, v]) => s + v, 0) * 100) / 100;
  }

  const rawScales = entries.filter(
    ([k, v]) =>
      (k.startsWith('atk_scale') || k.startsWith('dmg_rate') || k.startsWith('damage_scale')) &&
      !k.includes('display') &&
      !k.includes('_per_') &&
      typeof v === 'number' &&
      v > 0 &&
      v <= 30
  );

  if (rawScales.length > 0) {
    let sum = rawScales.reduce((s, [, v]) => s + v, 0);
    if (
      rawScales.length === 1 &&
      typeof bb.duration === 'number' &&
      typeof bb.interval === 'number' &&
      bb.interval > 0 &&
      bb.duration > bb.interval
    ) {
      const ticks = Math.min(12, Math.max(1, Math.round(bb.duration / bb.interval)));
      sum *= ticks;
    }
    return Math.round(Math.min(25, sum) * 100) / 100;
  }

  return mentionsDmg ? fallbackMult : 0;
}

function extractPoise(group: SkillGroupRaw | undefined, fallbackPoise: number): number {
  const bb = group?.skills?.[0]?.bbLv12;
  if (!bb) return fallbackPoise;
  const val = bb.poise ?? bb.attack_poise ?? bb.poise_1;
  return typeof val === 'number' && val >= 0 ? val : fallbackPoise;
}

function inferComboTrigger(group: SkillGroupRaw | undefined): {
  trigger: ComboTrigger;
  label: string;
} {
  const desc = group?.desc || '';
  if (/Final Strike/i.test(desc)) {
    return { trigger: 'controlled_final_strike', label: 'Controlled Final Strike' };
  }
  if (/Arts Reaction|Electrification|Combustion|Solidification|Corrosion/i.test(desc)) {
    return { trigger: 'on_arts_reaction', label: 'Squad Arts Reaction' };
  }
  if (/Infliction/i.test(desc)) {
    return { trigger: 'on_arts_infliction', label: 'Squad Arts Infliction' };
  }
  if (/Vulnerability|Lift|Knock\s*Down/i.test(desc)) {
    return { trigger: 'on_vulnerability', label: 'Vulnerability applied' };
  }
  if (/Stagger/i.test(desc)) {
    return { trigger: 'on_stagger', label: 'Enemy Stagger' };
  }
  return { trigger: 'controlled_final_strike', label: 'Auto-detected Combo Trigger' };
}

/**
 * Day-1 Provisional Kit Auto-Fallback: extracts real multipliers, SP/Ultimate energy costs,
 * cooldowns, stagger, and status tags directly from compiled official game tables whenever a
 * brand-new patch operator lands before bespoke passive modeling is added.
 */
export function buildProvisionalKit(op: OperatorRaw): OperatorKit {
  const bsGroup = op.skills.battle;
  const cbGroup = op.skills.combo;
  const ultGroup = op.skills.ultimate;

  const bsSub = bsGroup?.skills?.[0];
  const cbSub = cbGroup?.skills?.[0];
  const ultSub = ultGroup?.skills?.[0];

  const spCost = bsSub?.cost && bsSub.cost > 0 ? bsSub.cost : 100;
  const bsBb = bsSub?.bbLv12 || {};
  const spReturn =
    typeof bsBb.atb_return === 'number' && bsBb.atb_return > 0
      ? bsBb.atb_return
      : typeof bsBb.atb === 'number' && bsBb.atb > 0
        ? bsBb.atb
        : 0;

  const cbCd = cbSub?.cd && cbSub.cd > 0 ? cbSub.cd : 18;
  const cbBb = cbSub?.bbLv12 || {};
  const cbUsp =
    typeof cbBb.usp === 'number' && cbBb.usp > 0
      ? cbBb.usp
      : typeof cbBb.usp_1_display === 'number' && cbBb.usp_1_display > 0
        ? cbBb.usp_1_display
        : 10;
  const cbTrigger = inferComboTrigger(cbGroup);

  const rawUltCost = ultSub?.cost && ultSub.cost > 0 ? ultSub.cost : 90;
  const ultEnergyCost = Math.max(70, Math.min(140, rawUltCost));
  const ultCd = ultSub?.cd && ultSub.cd > 0 ? ultSub.cd : 15;

  const priorityByProf: Record<string, number> = {
    Striker: 8,
    Caster: 8,
    Guard: 7,
    Vanguard: 7,
    Supporter: 6,
    Defender: 5,
  };

  return {
    id: op.id,
    basicCycleSec: 2.4,
    battle: {
      spCost,
      spReturn,
      mult: extractSkillMultiplier(bsGroup, 3.6),
      element: extractGroupElement(bsGroup, op.element),
      poise: extractPoise(bsGroup, 10),
      minRecastSec: bsSub?.cd && bsSub.cd > 0 ? Math.max(4, bsSub.cd) : 6,
      priority: priorityByProf[op.profession] ?? 7,
      inflicts: extractGroupInflicts(bsGroup),
    },
    combo: {
      cd: cbCd,
      trigger: cbTrigger.trigger,
      triggerLabel: cbTrigger.label,
      mult: extractSkillMultiplier(cbGroup, 2.8),
      element: extractGroupElement(cbGroup, op.element),
      poise: extractPoise(cbGroup, 10),
      spReturn: typeof cbBb.atb_return === 'number' && cbBb.atb_return > 0 ? cbBb.atb_return : 0,
      uspGain: cbUsp,
      inflicts: extractGroupInflicts(cbGroup),
    },
    ultimate: {
      energyCost: ultEnergyCost,
      cd: ultCd,
      mult: extractSkillMultiplier(ultGroup, 9.0),
      element: extractGroupElement(ultGroup, op.element),
      poise: extractPoise(ultGroup, 20),
      spReturn: 0,
      inflicts: extractGroupInflicts(ultGroup),
    },
    talents: {
      summary:
        'Auto-extracted Day-1 provisional kit from official game tables — bespoke passives pending.',
    },
    isProvisional: true,
  };
}
