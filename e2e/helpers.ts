import { expect, type Page } from '@playwright/test';

export const STORAGE_KEY_V2 = 'endfield-planner-state-v2';

/**
 * Realistic seeded account fixture mirroring a live SKPORT + Enka synced account
 * (22 owned operators, 20 owned weapons including 6★ copies/potentials, synced levels/gear/essence).
 */
export const SEEDED_ACCOUNT_STATE = {
  ownedOperators: [
    'chr_0013_aglina',
    'chr_0012_avywen',
    'chr_0007_ikut',
    'chr_0004_pelica',
    'chr_0029_pograni',
    'chr_0018_dapan',
    'chr_0019_karin',
    'chr_0005_chen',
    'chr_0003_endminf',
    'chr_0016_laevat',
    'chr_0026_lastrite',
    'chr_0011_seraph',
    'chr_0006_wolfgd',
    'chr_0022_bounda',
    'chr_0023_antal',
    'chr_0009_azrila',
    'chr_0020_meurs',
    'chr_0021_whiten',
    'chr_0024_deepfin',
    'chr_0025_ardelia',
    'chr_0039_mimino',
    'chr_0027_fluorite',
  ],
  ownedWeapons: [
    'wpn_funnel_0011', // Delivery Guaranteed
    'wpn_funnel_0009', // Oblivion
    'wpn_sword_0016', // Never Rest
    'wpn_claym_0006', // Former Finery
    'wpn_sword_0021', // Grand Vision
    'wpn_funnel_0010', // Chivalric Virtues
    'wpn_funnel_0013', // Dreams of the Starry Beach
    'wpn_lance_0010', // Valiant
    'wpn_pistol_0005', // Wedge
    'wpn_sword_0010', // Thermite Cutter
    'wpn_lance_0006', // Cohesive Traction
    'wpn_sword_0014', // OBJ Edge of Lightness
    'wpn_funnel_0006', // Wild Wanderer
    'wpn_sword_0005', // Sundering Steel
    'wpn_pistol_0013', // Star of Tomorrow
  ],
  operatorPotentials: {
    chr_0013_aglina: 0,
    chr_0012_avywen: 5,
    chr_0007_ikut: 5,
    chr_0004_pelica: 5,
    chr_0029_pograni: 5,
    chr_0005_chen: 5,
    chr_0003_endminf: 2,
    chr_0016_laevat: 1,
    chr_0025_ardelia: 1,
    chr_0039_mimino: 5,
  },
  weaponPotentials: {
    wpn_funnel_0009: 3,
    wpn_sword_0016: 1,
    wpn_lance_0006: 3,
    wpn_sword_0014: 5,
    wpn_pistol_0013: 5,
  },
  weaponCopies: {
    wpn_funnel_0013: 2,
    wpn_lance_0010: 2,
    wpn_pistol_0005: 3,
  },
  weaponCopyPotentials: {},
  operatorInvestments: {
    chr_0004_pelica: {
      level: 90,
      promotion: 4,
      potential: 5,
      skillLevels: { basic: 9, battle: 9, combo: 9, ultimate: 10 },
      equippedWeaponId: 'wpn_funnel_0009',
      equippedWeaponLevel: 90,
      equippedWeaponRefine: 3,
      essenceRanks: [6, 6, 3],
      equippedGearIds: {
        body: 'item_equip_t4_suit_pulse_cryst01_body_02',
        gloves: 'item_equip_t4_suit_pulse_cryst01_hand_01',
        kit1: 'item_equip_t4_suit_pulse_cryst01_edc_02',
        kit2: 'item_equip_t4_suit_pulse_cryst01_edc_02',
      },
      gearArtificeBySlot: { body: 3, gloves: 3, kit1: 3, kit2: 3 },
    },
    chr_0012_avywen: {
      level: 90,
      promotion: 4,
      potential: 5,
      skillLevels: { basic: 9, battle: 9, combo: 9, ultimate: 9 },
      equippedWeaponId: 'wpn_lance_0006',
      equippedWeaponLevel: 90,
      equippedWeaponRefine: 3,
      essenceRanks: [2, 2, 2],
      equippedGearIds: {
        body: 'item_equip_t4_suit_attri01_body_04',
        gloves: 'item_equip_t4_suit_atk02_hand_02',
        kit1: 'item_equip_t4_suit_attri01_edc_03',
        kit2: 'item_equip_t4_suit_attri01_edc_03',
      },
      gearArtificeBySlot: { body: 0, gloves: 0, kit1: 0, kit2: 0 },
    },
    chr_0007_ikut: {
      level: 90,
      promotion: 4,
      potential: 5,
      skillLevels: { basic: 9, battle: 9, combo: 9, ultimate: 9 },
      equippedWeaponId: 'wpn_sword_0014',
      equippedWeaponLevel: 90,
      equippedWeaponRefine: 5,
      essenceRanks: [2, 2, 2],
      equippedGearIds: {
        body: 'item_equip_t4_suit_atb01_body_04',
        gloves: 'item_equip_t4_suit_atk02_hand_02',
        kit1: 'item_equip_t4_suit_atb01_edc_04',
        kit2: 'item_equip_t4_suit_atb01_edc_04',
      },
      gearArtificeBySlot: { body: 0, gloves: 0, kit1: 0, kit2: 0 },
    },
    chr_0013_aglina: {
      level: 90,
      promotion: 4,
      potential: 0,
      skillLevels: { basic: 9, battle: 9, combo: 9, ultimate: 10 },
      equippedWeaponId: 'wpn_funnel_0011',
      equippedWeaponLevel: 90,
      equippedWeaponRefine: 0,
      essenceRanks: [3, 3, 1],
      equippedGearIds: {
        body: 'item_equip_t4_suit_burst01_body_01',
        gloves: 'item_equip_t4_suit_usp02_hand_02',
        kit1: 'item_equip_t4_suit_usp02_edc_03',
        kit2: 'item_equip_t4_suit_usp02_edc_03',
      },
      gearArtificeBySlot: { body: 0, gloves: 0, kit1: 0, kit2: 0 },
    },
    chr_0029_pograni: {
      level: 80,
      promotion: 3,
      potential: 5,
      skillLevels: { basic: 8, battle: 8, combo: 8, ultimate: 8 },
      equippedWeaponId: 'wpn_sword_0016',
      equippedWeaponLevel: 80,
      equippedWeaponRefine: 1,
      essenceRanks: [1, 1, 1],
    },
    chr_0005_chen: {
      level: 80,
      promotion: 3,
      potential: 5,
      skillLevels: { basic: 6, battle: 6, combo: 6, ultimate: 6 },
      equippedWeaponId: 'wpn_sword_0021',
      equippedWeaponLevel: 80,
      equippedWeaponRefine: 0,
    },
    chr_0039_mimino: {
      level: 80,
      promotion: 3,
      potential: 5,
      skillLevels: { basic: 6, battle: 6, combo: 6, ultimate: 6 },
      equippedWeaponId: 'wpn_pistol_0013',
      equippedWeaponLevel: 80,
      equippedWeaponRefine: 5,
    },
    chr_0025_ardelia: {
      level: 80,
      promotion: 3,
      potential: 1,
      skillLevels: { basic: 6, battle: 6, combo: 6, ultimate: 6 },
      equippedWeaponId: 'wpn_funnel_0010',
      equippedWeaponLevel: 80,
      equippedWeaponRefine: 0,
    },
  },
  useAccountInvestment: false,
  savedPresets: [],
  activePresetId: null,
  lastSyncProfile: {
    source: 'enka',
    playerName: 'Jirachai',
    uid: '6645092085',
    authorityLevel: 55,
    syncedAt: '2027-01-01T02:57:41.231Z',
  },
  baseline: {
    controlledId: 'chr_0004_pelica',
    teammateIds: ['chr_0012_avywen', 'chr_0007_ikut', 'chr_0013_aglina'],
    customWeapons: {},
    customGear: {},
  },
  controlledId: 'chr_0029_pograni',
  rosterMode: 'owned',
  weaponMode: 'owned',
  potentialMode: 'mine',
  weaponHasEssence: true,
  gearArtifice: 'max',
  requireSustain: false,
  enemyPreset: 'standard',
  uniqueSixStarWeapons: true,
  roleMode: 'pilot',
  targetMode: 'boss',
  levelPreset: 'lv90',
  lockedTeammates: [],
  excludedOperators: [],
};

export interface WatchdogReport {
  consoleErrors: string[];
  pageErrors: string[];
  failedAssets: string[];
}

export function attachWatchdog(page: Page): WatchdogReport {
  const report: WatchdogReport = {
    consoleErrors: [],
    pageErrors: [],
    failedAssets: [],
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Ignore intentional 403/404 network test noise only if flagged, otherwise record all
      report.consoleErrors.push(txt);
    }
  });

  page.on('pageerror', (err) => {
    report.pageErrors.push(err.message || String(err));
  });

  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && url.startsWith('http://127.0.0.1') && !url.includes('/mcp') && !url.includes('/api/')) {
      report.failedAssets.push(`${res.status()} ${url}`);
    }
  });

  return report;
}

export async function seedAccount(page: Page, state: Record<string, unknown> = SEEDED_ACCOUNT_STATE) {
  await page.addInitScript(
    ({ key, payload }) => {
      if (window.sessionStorage.getItem('__e2e_seeded')) return;
      window.localStorage.clear();
      window.localStorage.setItem(key, JSON.stringify(payload));
      window.sessionStorage.setItem('__e2e_seeded', '1');
    },
    { key: STORAGE_KEY_V2, payload: state }
  );
}

export async function clearAccount(page: Page) {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('__e2e_cleared')) return;
    window.localStorage.clear();
    window.sessionStorage.setItem('__e2e_cleared', '1');
  });
}

export async function waitForSolverIdle(page: Page) {
  // Give the Web Worker a moment to finish any queued compute and flush React state
  await page.waitForTimeout(350);
  const computing = page.getByText(/COMPUTING|SOLVING SQUADS/i);
  if ((await computing.count()) > 0) {
    await expect(computing.first()).toBeHidden({ timeout: 15_000 });
  }
}

export async function assertCleanPage(page: Page, report: WatchdogReport, contextLabel: string) {
  expect(report.pageErrors, `[${contextLabel}] Uncaught page errors`).toEqual([]);
  expect(report.consoleErrors, `[${contextLabel}] Console errors`).toEqual([]);
  expect(report.failedAssets, `[${contextLabel}] Failed local asset requests`).toEqual([]);

  const domAudit = await page.evaluate(() => {
    const bodyText = document.body.innerText || '';
    const badTokens: string[] = [];
    if (/\bNaN\b/.test(bodyText)) badTokens.push('NaN');
    if (/\bInfinity\b/.test(bodyText)) badTokens.push('Infinity');
    if (/\bundefined\b/.test(bodyText)) badTokens.push('undefined');

    const brokenImgs: string[] = [];
    for (const img of Array.from(document.querySelectorAll('img'))) {
      const style = window.getComputedStyle(img);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (img.complete && img.naturalWidth === 0) {
        brokenImgs.push(img.getAttribute('src') || img.alt || '(unknown img)');
      }
    }

    const overflowPx = Math.round(document.documentElement.scrollWidth - window.innerWidth);
    return { badTokens, brokenImgs, overflowPx };
  });

  expect(domAudit.badTokens, `[${contextLabel}] Invalid numeric/undefined tokens rendered in DOM`).toEqual([]);
  expect(domAudit.brokenImgs, `[${contextLabel}] Broken images with naturalWidth === 0`).toEqual([]);
  expect(
    domAudit.overflowPx,
    `[${contextLabel}] Horizontal page overflow detected (${domAudit.overflowPx}px)`
  ).toBeLessThanOrEqual(2);
}

export async function assertViewportGeometry(
  page: Page,
  contextLabel: string,
  viewportWidth: number,
  opts?: { checkHeaderSingleRow?: boolean }
) {
  const geo = await page.evaluate((vw) => {
    const header = document.querySelector('header');
    const headerRect = header ? header.getBoundingClientRect() : null;

    // Check header buttons for overlaps or right-edge clipping (outside ef-scroll-x containers)
    const headerIssues: string[] = [];
    if (header) {
      const btns = Array.from(header.querySelectorAll('button')).filter((b) => {
        const s = window.getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      for (let i = 0; i < btns.length; i++) {
        const a = btns[i].getBoundingClientRect();
        const inScroll = Boolean(btns[i].closest('.ef-scroll-x'));
        if (!inScroll && a.right > vw + 2) {
          headerIssues.push(`Clipped header button "${btns[i].innerText.trim()}" right=${Math.round(a.right)} > vw=${vw}`);
        }
        for (let j = i + 1; j < btns.length; j++) {
          const b = btns[j].getBoundingClientRect();
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) {
            headerIssues.push(
              `Overlapping header buttons: "${btns[i].innerText.trim()}" & "${btns[j].innerText.trim()}" (${Math.round(ox)}x${Math.round(oy)}px)`
            );
          }
        }
      }
    }

    // Check visible modals fit inside viewport horizontally
    const modalIssues: string[] = [];
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .fixed.inset-0 > div')).filter((el) => {
      const s = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 120 && r.height > 80;
    });
    for (const dlg of dialogs) {
      const r = dlg.getBoundingClientRect();
      if (r.left < -2 || r.right > vw + 2) {
        modalIssues.push(`Modal overflows viewport: left=${Math.round(r.left)}, right=${Math.round(r.right)}, vw=${vw}`);
      }
    }

    return {
      overflowPx: Math.round(document.documentElement.scrollWidth - window.innerWidth),
      headerHeight: headerRect ? Math.round(headerRect.height) : 0,
      headerIssues,
      modalIssues,
    };
  }, viewportWidth);

  expect(geo.overflowPx, `[${contextLabel}] Horizontal overflow`).toBeLessThanOrEqual(2);
  expect(geo.headerIssues, `[${contextLabel}] Header geometry issues`).toEqual([]);
  expect(geo.modalIssues, `[${contextLabel}] Modal geometry issues`).toEqual([]);

  if (opts?.checkHeaderSingleRow && viewportWidth >= 1024) {
    // A crisp single-row desktop/compact header should stay <= 68px tall (not double-wrapped to ~96px!)
    expect(
      geo.headerHeight,
      `[${contextLabel}] Header wrapped into multiple rows at ${viewportWidth}px (height=${geo.headerHeight}px, expected <= 68px)`
    ).toBeLessThanOrEqual(68);
  }
}

export function parseDpsNumber(text: string): number {
  const m = text.replace(/,/g, '').match(/(\d{4,7})/);
  return m ? Number(m[1]) : 0;
}
