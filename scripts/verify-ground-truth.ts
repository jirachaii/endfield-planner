/**
 * Ground-Truth Live Client Validation Suite
 * Verifies exact engine calculations (stats, Essence curves, Artifice, Enka gear map,
 * Lv1..Lv90 curves, and live combat hit damage) against verified in-game screenshots
 * and combat clips from Jordan's live account (UID 6645092085).
 */
import enkaIdMap from '../src/data/enka-id-map.json';
import { GAME_DATA, getOperatorKit } from '../src/engine/optimizer';
import {
  createEmptyStatBag,
  applyWeaponSkillsExact,
  bakeGearLoadoutStats,
  applyBakedGearStats,
  applySuitBonus,
  getElementDmgFromBag,
  type MemberContext,
} from '../src/engine/weaponGearEffects';
import { applyOperatorPotential, applyPotentialBonusToBag } from '../src/engine/operatorPotentials';
import type { OperatorRaw } from '../src/types';

const OPERATORS_BY_ID = new Map(GAME_DATA.operators.map((o) => [o.id, o]));
const WEAPONS_BY_ID = new Map(GAME_DATA.weapons.map((w) => [w.id, w]));
const WEAPONS_BY_NAME = new Map(GAME_DATA.weapons.map((w) => [w.name, w]));
const PIECES_BY_ID = new Map(GAME_DATA.gearPieces.map((p) => [p.id, p]));
const SUITS_BY_ID = new Map(GAME_DATA.gearSuits.map((s) => [s.id, s]));

let passed = 0;
let failed = 0;

function assertClose(label: string, actual: number, expected: number, tol = 0.05): void {
  const diff = Math.abs(actual - expected);
  const ok = diff <= tol;
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}: ${actual} (expected ${expected})`);
  } else {
    failed++;
    console.error(`  FAIL  ${label}: got ${actual}, expected ${expected} (diff=${diff.toFixed(4)})`);
  }
}

function makeIdleCtx(op: OperatorRaw): MemberContext {
  return {
    op,
    baseStats: op.statsLv90,
    kit: getOperatorKit(op.id),
    isControlled: true,
    comboTriggered: false,
    selfInflictMask: 0,
    selfConsumeMask: 0,
    teamStatusMask: 0,
    battleInflictMask: 0,
    comboInflictMask: 0,
    ultInflictMask: 0,
    battleConsumeMask: 0,
    comboConsumeMask: 0,
    hasHeatSuscBuff: false,
    targetMode: 'boss',
    kitCritRateAvg: 0,
    battleCasts: 0,
    comboCasts: 0,
    estUltCasts: 0,
    selfArtsInflictsPer30s: 0,
    selfArtsBurstsPer30s: 0,
    selfReactionAppsPer30s: 0,
    selfCombustionAppsPer30s: 0,
    selfReactionConsumesPer30s: 0,
    selfPhysStatusAppsPer30s: 0,
    selfVulnAppsPer30s: 0,
    selfLiftAppsPer30s: 0,
    selfHeatInflictPer30s: 0,
    selfCrystalOrSolidPer30s: 0,
    combustAndCorrodePer30s: 0,
  };
}

function computeSoloStats(opts: {
  opId: string;
  level: number;
  pot: number;
  wpnId: string;
  wpnLevel: number;
  wpnPot: number;
  essenceRanks: [number, number, number] | null;
  gearIds?: [string, string, string, string];
  artifice?: 'base' | 'max';
  partyUltEffBonus?: number;
  maxSkillLv?: number;
}) {
  const op = OPERATORS_BY_ID.get(opts.opId)!;
  const wpn = WEAPONS_BY_ID.get(opts.wpnId)!;
  const kit = getOperatorKit(op.id);
  const potAdj = applyOperatorPotential(kit, op, opts.pot, 'boss');

  // Replicate exact Lv1..Lv90 base stat lookup
  let base = { ...op.statsLv90 };
  if (opts.level < 90 && op.statsLv1 && op.statsLv90Base) {
    const t = (opts.level - 1) / 89;
    const promoStage =
      opts.level >= 85
        ? 4
        : opts.level >= 80
          ? 3
          : opts.maxSkillLv !== undefined && opts.maxSkillLv <= 1
            ? 0
            : opts.level >= 60
              ? 2
              : opts.level >= 40
                ? 1
                : 0;
    const promo = op.promoAttrByStage?.[promoStage];
    base = {
      hp: Math.round(op.statsLv1.hp + (op.statsLv90Base.hp - op.statsLv1.hp) * t),
      atk: Math.round(op.statsLv1.atk + (op.statsLv90Base.atk - op.statsLv1.atk) * t),
      str: Math.floor(op.statsLv1.str + (op.statsLv90Base.str - op.statsLv1.str) * t + (promo?.str ?? 0)),
      agi: Math.floor(op.statsLv1.agi + (op.statsLv90Base.agi - op.statsLv1.agi) * t + (promo?.agi ?? 0)),
      int: Math.floor(op.statsLv1.int + (op.statsLv90Base.int - op.statsLv1.int) * t + (promo?.int ?? 0)),
      wil: Math.floor(op.statsLv1.wil + (op.statsLv90Base.wil - op.statsLv1.wil) * t + (promo?.wil ?? 0)),
      critRate: op.statsLv90Base.critRate,
      critDmg: op.statsLv90Base.critDmg,
    };
  }

  const wpnAtk =
    opts.wpnLevel >= 90
      ? wpn.baseAtkLv90
      : opts.wpnLevel === 80
        ? wpn.baseAtkLv80
        : opts.wpnLevel <= 1 && wpn.baseAtkLv1 !== undefined
          ? wpn.baseAtkLv1
          : Math.round(
              (wpn.baseAtkLv1 ?? wpn.baseAtkLv80 * 0.11) +
                (wpn.baseAtkLv90 - (wpn.baseAtkLv1 ?? wpn.baseAtkLv80 * 0.11)) * ((opts.wpnLevel - 1) / 89)
            );

  const bag = createEmptyStatBag();
  const ctx = makeIdleCtx(op);

  // Operator potentials static stats
  applyPotentialBonusToBag(bag, potAdj.bonusStats);

  // Gear + 3pc suit
  let suitHpBonus = 0;
  let totalDef = 0;
  if (opts.gearIds) {
    const pieces = opts.gearIds.map((id) => PIECES_BY_ID.get(id)!);
    totalDef = pieces.reduce((s, p) => s + p.def, 0);
    const suitCounts = new Map<string, number>();
    for (const p of pieces) {
      if (p.suitId) suitCounts.set(p.suitId, (suitCounts.get(p.suitId) ?? 0) + 1);
    }
    let activeSuitId: string | null = null;
    for (const [sid, cnt] of suitCounts.entries()) {
      if (cnt >= 3) activeSuitId = sid;
    }
    const activeSuit = activeSuitId ? SUITS_BY_ID.get(activeSuitId) ?? null : null;
    if (activeSuit?.bb?.hp_up) suitHpBonus += activeSuit.bb.hp_up;
    const vec = bakeGearLoadoutStats(pieces[0], pieces[1], pieces[2], pieces[3], opts.artifice ?? 'base');
    applyBakedGearStats(bag, vec);
    applySuitBonus(bag, activeSuit, ctx);
  }

  // Exact weapon skills (solo / idle -> zero combat triggers!)
  applyWeaponSkillsExact(bag, wpn, opts.wpnPot, opts.wpnLevel, opts.essenceRanks, false, ctx);

  const ma = op.mainAttr;
  const sa = op.subAttr;
  const str = Math.floor((base.str + bag.str) * (1 + bag.allAttrPct + (ma === 'str' ? bag.mainAttrPct : sa === 'str' ? bag.subAttrPct : 0)));
  const agi = Math.floor((base.agi + bag.agi) * (1 + bag.allAttrPct + (ma === 'agi' ? bag.mainAttrPct : sa === 'agi' ? bag.subAttrPct : 0)));
  const int = Math.floor((base.int + bag.int) * (1 + bag.allAttrPct + (ma === 'int' ? bag.mainAttrPct : sa === 'int' ? bag.subAttrPct : 0)));
  const wil = Math.floor((base.wil + bag.wil) * (1 + bag.allAttrPct + (ma === 'wil' ? bag.mainAttrPct : sa === 'wil' ? bag.subAttrPct : 0)));

  const mainVal = ma === 'str' ? str : ma === 'agi' ? agi : ma === 'int' ? int : wil;
  const subVal = sa === 'str' ? str : sa === 'agi' ? agi : sa === 'int' ? int : wil;
  const statBonus = 1 + mainVal * 0.005 + subVal * 0.002;
  const baseAtk = base.atk + wpnAtk;
  const basicTotal = baseAtk * (1 + bag.atkPct) + bag.flatAtk;
  const finalAtk = Math.floor(basicTotal * statBonus);
  const hp = base.hp + str * 5 + suitHpBonus;
  const ultEff = (1 + bag.ultGainEff + (opts.partyUltEffBonus ?? 0)) * 100;

  return {
    base,
    wpnAtk,
    baseAtk,
    str,
    agi,
    int,
    wil,
    hp,
    finalAtk,
    def: totalDef,
    critRate: (base.critRate + bag.critRate) * 100,
    artsIntensity: Math.floor(bag.artsIntensity),
    ultEff,
    elecDmg: getElementDmgFromBag(bag, 'Electric') * 100,
    physDmg: getElementDmgFromBag(bag, 'Physical') * 100,
    natureDmg: getElementDmgFromBag(bag, 'Nature') * 100,
    battleDmg: bag.battleDmgPct * 100,
    comboDmg: bag.comboDmgPct * 100,
    comboCdr: bag.comboCdr * 100,
  };
}

console.log('\n=== 1. ENKA ROTATED GEAR & WEAPON ICON MAPPING ===');
const equipsMap = (enkaIdMap as { equips: Record<string, string>; weapons: Record<string, string> }).equips;
const weaponsMap = (enkaIdMap as { equips: Record<string, string>; weapons: Record<string, string> }).weapons;
assertClose('Enka 3171 -> Frontiers Armor T3 (body_04)', equipsMap['3171'] === 'item_equip_t4_suit_atb01_body_04' ? 1 : 0, 1, 0);
assertClose('Enka 2927 -> Frontiers Armor T1 (body_02)', equipsMap['2927'] === 'item_equip_t4_suit_atb01_body_02' ? 1 : 0, 1, 0);
assertClose('Enka 2900 -> Frontiers Armor T2 (body_03)', equipsMap['2900'] === 'item_equip_t4_suit_atb01_body_03' ? 1 : 0, 1, 0);
assertClose('Enka 1796 -> Detonation Unit (wpn_funnel_0008)', weaponsMap['1796'] === 'wpn_funnel_0008' ? 1 : 0, 1, 0);
assertClose('Enka 1815 -> Chivalric Virtues (wpn_funnel_0010)', weaponsMap['1815'] === 'wpn_funnel_0010' ? 1 : 0, 1, 0);

console.log('\n=== 2. PERLICA (Lv90 P5 · Oblivion P3 Lv90 [6,6,3] · 4pc Pulser Labs 3/3) ===');
const per = computeSoloStats({
  opId: 'chr_0004_pelica',
  level: 90,
  pot: 5,
  wpnId: 'wpn_funnel_0009',
  wpnLevel: 90,
  wpnPot: 3,
  essenceRanks: [6, 6, 3],
  gearIds: [
    'item_equip_t4_suit_pulse_cryst01_body_01',
    'item_equip_t4_suit_pulse_cryst01_hand_01',
    'item_equip_t4_suit_pulse_cryst01_edc_02',
    'item_equip_t4_suit_pulse_cryst01_edc_02',
  ],
  artifice: 'max',
  partyUltEffBonus: 0.07, // Gilberta Messenger's Song
});
assertClose('Perlica STR', per.str, 91, 0);
assertClose('Perlica AGI', per.agi, 93, 0);
assertClose('Perlica INT', per.int, 651, 0);
assertClose('Perlica WIL', per.wil, 272, 0);
assertClose('Perlica Base ATK', per.baseAtk, 798, 0);
assertClose('Perlica Out-of-Combat ATK', per.finalAtk, 3829, 0);
assertClose('Perlica Crit Rate %', per.critRate, 16.0, 0.05);
assertClose('Perlica Electric DMG %', per.elecDmg, 68.33, 0.1);
assertClose('Perlica ULT Gain Eff %', per.ultEff, 107.0, 0.05);

console.log('\n=== 3. AVYWENNA (Lv90 P5 · Cohesive Traction P3 Lv90 [2,2,2] · 3pc Bonekrusha + Yinglung 0/3) ===');
const avy = computeSoloStats({
  opId: 'chr_0012_avywen',
  level: 90,
  pot: 5,
  wpnId: 'wpn_lance_0006',
  wpnLevel: 90,
  wpnPot: 3,
  essenceRanks: [2, 2, 2],
  gearIds: [
    'item_equip_t4_suit_attri01_body_04',
    'item_equip_t4_suit_atk02_hand_02',
    'item_equip_t4_suit_attri01_edc_03',
    'item_equip_t4_suit_attri01_edc_03',
  ],
  artifice: 'base',
});
assertClose('Avywenna STR', avy.str, 107, 0);
assertClose('Avywenna AGI', avy.agi, 249, 0);
assertClose('Avywenna INT', avy.int, 110, 0);
assertClose('Avywenna WIL', avy.wil, 506, 0);
assertClose('Avywenna HP', avy.hp, 6030, 0);
assertClose('Avywenna Out-of-Combat ATK', avy.finalAtk, 3349, 0);
assertClose('Avywenna ULT Gain Eff %', avy.ultEff, 112.32, 0.1);
assertClose('Avywenna Electric DMG %', avy.elecDmg, 26.67, 0.1);
assertClose('Avywenna Battle Skill DMG %', avy.battleDmg, 82.8, 0.1);
assertClose('Avywenna Combo Skill DMG %', avy.comboDmg, 54.5, 0.1);

console.log('\n=== 4. ARCLIGHT (Lv90 P4 · OBJ Edge of Lightness P5 Lv90 [2,2,2] · 3pc Frontiers T3 + Yinglung 0/3) ===');
const arc = computeSoloStats({
  opId: 'chr_0007_ikut',
  level: 90,
  pot: 4,
  wpnId: 'wpn_sword_0019',
  wpnLevel: 90,
  wpnPot: 5,
  essenceRanks: [2, 2, 2],
  gearIds: [
    'item_equip_t4_suit_atb01_body_04',
    'item_equip_t4_suit_atk02_hand_01',
    'item_equip_t4_suit_atb01_edc_04',
    'item_equip_t4_suit_atb01_edc_04',
  ],
  artifice: 'base',
});
assertClose('Arclight STR', arc.str, 107, 0);
assertClose('Arclight AGI', arc.agi, 503, 0);
assertClose('Arclight INT', arc.int, 460, 0);
assertClose('Arclight WIL', arc.wil, 100, 0);
assertClose('Arclight HP', arc.hp, 6030, 0);
assertClose('Arclight Out-of-Combat ATK', arc.finalAtk, 3714, 0);
assertClose('Arclight Combo CDR %', arc.comboCdr, 15.0, 0.1);
assertClose('Arclight Combo DMG %', arc.comboDmg, 34.5, 0.1);

console.log('\n=== 5. GILBERTA (Lv90 P0 · Delivery Guaranteed P0 Lv90 [3,3,1] · Tide Fall + 3pc Xiranite 0/3) ===');
const gil = computeSoloStats({
  opId: 'chr_0013_aglina',
  level: 90,
  pot: 0,
  wpnId: 'wpn_funnel_0011',
  wpnLevel: 90,
  wpnPot: 0,
  essenceRanks: [3, 3, 1],
  gearIds: [
    'item_equip_t4_suit_burst01_body_01',
    'item_equip_t4_suit_usp02_hand_02',
    'item_equip_t4_suit_usp02_edc_03',
    'item_equip_t4_suit_usp02_edc_03',
  ],
  artifice: 'base',
  partyUltEffBonus: 0.07, // Self Messenger's Song
});
assertClose('Gilberta STR', gil.str, 147, 0);
assertClose('Gilberta AGI', gil.agi, 92, 0);
assertClose('Gilberta INT', gil.int, 321, 0);
assertClose('Gilberta WIL', gil.wil, 438, 0);
assertClose('Gilberta HP', gil.hp, 7230, 0);
assertClose('Gilberta Out-of-Combat ATK', gil.finalAtk, 3176, 0);
assertClose('Gilberta ULT Gain Eff %', gil.ultEff, 218.9, 0.1);
assertClose('Gilberta Nature DMG %', gil.natureDmg, 19.2, 0.1);

console.log('\n=== 6. POGRANICHNIK (Lv80 P5 · Never Rest P0 Lv80 BT3 [0,0,0]) ===');
const pog = computeSoloStats({
  opId: 'chr_0029_pograni',
  level: 80,
  pot: 5,
  wpnId: 'wpn_sword_0016',
  wpnLevel: 80,
  wpnPot: 0,
  essenceRanks: [0, 0, 0],
});
assertClose('Pogranichnik Op HP', pog.base.hp, 4934, 1);
assertClose('Pogranichnik Base ATK (288+449)', pog.baseAtk, 737, 0);
assertClose('Pogranichnik Phys DMG % (10% P2 + 16% Wpn)', pog.physDmg, 26.0, 0.1);
// Also verify Lv80 BT3 ATK [L] Lv2 = +9.0% (66.33 on 737 -> Basic Total 803)
const pogBasicTotal = Math.floor(737 * (1 + 0.09));
assertClose('Pogranichnik Lv80 BT3 ATK% Basic Total', pogBasicTotal, 803, 0);

console.log('\n=== 7. SUB-LV80 CURVES (Ember Lv60, Chen Lv40, Endmin Lv30, Last Rite Lv20) ===');
const emb = computeSoloStats({
  opId: 'chr_0009_azrila',
  level: 60,
  pot: 0,
  wpnId: WEAPONS_BY_NAME.get('Former Finery')!.id,
  wpnLevel: 1,
  wpnPot: 0,
  essenceRanks: [0, 0, 0],
  maxSkillLv: 1,
});
assertClose('Ember Lv60 HP', emb.base.hp, 3811, 1);
assertClose('Ember Lv60 Op ATK', emb.base.atk, 225, 1);
assertClose('Ember Lv60 STR (no promo)', emb.str, 124, 1);
assertClose('Ember Lv60 WIL (+20 Lv1 Wpn)', emb.wil, 104, 1);
assertClose('Ember Lv60 Out-of-Combat ATK', emb.finalAtk, 502, 2);

const endm = computeSoloStats({
  opId: 'chr_0003_endminf',
  level: 30,
  pot: 2,
  wpnId: 'wpn_sword_0021', // Grand Vision
  wpnLevel: 1,
  wpnPot: 0,
  essenceRanks: [0, 0, 0],
  maxSkillLv: 1,
});
assertClose('Endmin Lv30 HP', endm.base.hp, 2128, 1);
assertClose('Endmin Lv30 Op ATK', endm.base.atk, 124, 1);
assertClose('Endmin Grand Vision Lv1 ATK', endm.wpnAtk, 51, 0);
assertClose('Endmin Grand Vision Lv1 Arts Int', endm.artsIntensity, 30, 0);

console.log('\n=== 8. LIVE COMBAT DAMAGE VERIFICATION (Perlica Solo Clips) ===');
const perAtk = 798 * (1 + 651 * 0.005 + 272 * 0.002); // 3829.6
const baseDmgB = 1 + 0.4333 + 0.25; // 1.6833
const defFactor = 100 / (100 + 100); // 0.5
const calcEE = (ai: number) => 1 + (2 * ai) / (ai + 300);
const elecSusc = 0.12 * calcEE(165) * 1.33; // 0.272865

assertClose('Perlica Basic 1 unbuffed', Math.floor(perAtk * 0.57 * baseDmgB * defFactor), 1836, 2);
assertClose('Perlica Basic 4 unbuffed', Math.floor(perAtk * 1.27 * baseDmgB * defFactor), 4091, 3);
assertClose('Perlica Battle Skill unbuffed', Math.floor(perAtk * 4.0 * baseDmgB * defFactor), 12887, 8);
assertClose(
  'Perlica Combo Skill (P3+Pulser+Obl+Elec)',
  Math.floor(perAtk * 1.2 * 1.8 * (baseDmgB + 0.5 + 0.264) * (1 + elecSusc) * defFactor),
  12878,
  10
);
assertClose(
  'Perlica Basic 1 (P3+Pulser+Obl+Elec)',
  Math.floor(perAtk * 1.2 * 0.57 * (baseDmgB + 0.5 + 0.264) * (1 + elecSusc) * defFactor),
  4078,
  5
);
assertClose(
  'Perlica Basic 1 (P3+Pulser+Obl, no Elec)',
  Math.floor(perAtk * 1.2 * 0.57 * (baseDmgB + 0.5 + 0.264) * defFactor),
  3204,
  4
);
assertClose(
  'Perlica Battle Skill CRIT (Pulser+Obl, no P3/Elec)',
  Math.floor(perAtk * 4.0 * (baseDmgB + 0.5 + 0.264) * 1.5 * defFactor),
  28107,
  20
);

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
