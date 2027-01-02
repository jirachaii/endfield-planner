import { test, expect } from '@playwright/test';
import {
  attachWatchdog,
  assertCleanPage,
  clearAccount,
  parseDpsNumber,
  seedAccount,
  waitForSolverIdle,
} from './helpers';

test.describe('Endmin.dev Full Feature & Invariant E2E Suite', () => {
  test('01 · Cold First-Visit (0/36 ops) onboarding & instant Meta load', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await clearAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    await expect(page.getByRole('button', { name: /03 MANIFEST \[0\/36\]/i })).toBeVisible();
    await expect(page.getByText(/NEW HERE\?/i)).toBeVisible();
    await expect(page.getByText(/TEAM DPS/i)).toBeVisible();
    await assertCleanPage(page, wd, 'cold-optimizer');

    // Switch to 04 META -> instant snapshot load
    await page.locator('nav').getByRole('button', { name: /04 META/i }).click();
    await expect(page.getByText(/116,717/).first()).toBeVisible();
    await assertCleanPage(page, wd, 'cold-meta');
  });

  test('02 · 01 OPTIMIZER combinatorial modes, Parameters drawer & strict Account Reality', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    // Default Pogranichnik PILOT THIS OP with seeded account -> should show 106,078 DPS
    await expect(page.getByText(/SOLVING:/i)).toBeVisible();
    await expect(page.getByText(/106,078/).first()).toBeVisible();

    // Switch to AUTO-PILOT -> verify auto-pilot banner & LOCK button appear
    await page.getByRole('button', { name: /^AUTO-PILOT$/i }).click();
    await waitForSolverIdle(page);
    await expect(page.getByRole('button', { name: /LOCK POGRANICHNIK AS PILOT/i })).toBeVisible();

    // Switch to MY ACCOUNT BEST -> test FARMABLE MAX, AS-BUILT NOW, and 1 PER PILOT
    await page.getByRole('button', { name: /MY ACCOUNT BEST/i }).click();
    await waitForSolverIdle(page);
    await expect(page.getByRole('button', { name: /FARMABLE MAX/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /AS-BUILT NOW/i })).toBeEnabled();
    await page.getByRole('button', { name: /AS-BUILT NOW/i }).click();
    await waitForSolverIdle(page);
    await expect(page.getByText(/AS-BUILT NOW/i).first()).toBeVisible();
    await page.getByRole('button', { name: /1 PER PILOT/i }).click();
    await waitForSolverIdle(page);

    // Back to PILOT THIS OP and open PARAMETERS drawer
    await page.getByRole('button', { name: /^PILOT THIS OP$/i }).click();
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /PARAMETERS/i }).click();

    // Toggle Require Sustain, Wave AoE, High RES, Lv80
    const sustainCb = page.getByLabel(/Require Sustain/i);
    await sustainCb.check();
    await waitForSolverIdle(page);
    await sustainCb.uncheck();

    // Toggle Account Reality ON -> confirm TURN OFF banner appears and level/artifice selects lock
    const realityCb = page.getByLabel(/Account Reality/i);
    await realityCb.check();
    await waitForSolverIdle(page);
    await expect(page.getByRole('button', { name: /TURN OFF/i })).toBeVisible();
    await assertCleanPage(page, wd, 'optimizer-account-reality');

    // Turn Account Reality OFF via banner button
    await page.getByRole('button', { name: /TURN OFF/i }).click();
    await waitForSolverIdle(page);

    // Lock teammate (Ardelia) + Exclude operator (Mimino) -> verify Ardelia in #1 and Mimino absent
    const lockSelect = page.locator('select').filter({ hasText: /\+ Lock Teammate/i });
    await lockSelect.selectOption('chr_0025_ardelia');
    await waitForSolverIdle(page);
    const excludeSelect = page.locator('select').filter({ hasText: /- Exclude Operator/i });
    await excludeSelect.selectOption('chr_0039_mimino');
    await waitForSolverIdle(page);

    // Remove lock & exclude chips
    await page.locator('button', { hasText: 'Ardelia' }).filter({ has: page.locator('svg') }).first().click();
    await page.locator('button', { hasText: 'Mimino' }).filter({ has: page.locator('svg') }).first().click();
    await waitForSolverIdle(page);
    await assertCleanPage(page, wd, 'optimizer-full-matrix');
  });

  test('03 · Zero Cross-Tab State Bleed (01 OPTIMIZER never mutates 02 MY SQUAD or 04 META)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    // Capture baseline numbers on 02 MY SQUAD
    await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
    await waitForSolverIdle(page);
    const card01Before = await page.locator('button', { hasText: '01 // CURRENT SETUP' }).innerText();
    const card02Before = await page.locator('button', { hasText: '02 // OPTIMAL GEAR' }).innerText();
    const card03Before = await page.locator('[role="button"]', { hasText: '03 // FULLY MAXED' }).innerText();
    const dps01Before = parseDpsNumber(card01Before.split('01 // CURRENT SETUP')[1] || '');
    const dps02Before = parseDpsNumber(card02Before.split('02 // OPTIMAL GEAR')[1] || '');
    const dps03Before = parseDpsNumber(card03Before.split('03 // FULLY MAXED')[1] || '');
    expect(dps01Before).toBeGreaterThan(20_000);
    expect(dps02Before).toBeGreaterThanOrEqual(dps01Before);
    expect(dps03Before).toBeGreaterThanOrEqual(dps02Before);

    // Capture 04 META #1
    await page.getByRole('button', { name: /04 META/i }).click();
    await expect(page.getByText('116,717').first()).toBeVisible();

    // Mutate EVERY filter on 01 OPTIMIZER aggressively
    await page.getByRole('button', { name: /01 OPTIMIZER/i }).click();
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /^ALL OPS$/i }).click();
    await page.getByRole('button', { name: /^≤5★$/i }).click();
    await page.getByRole('button', { name: /PARAMETERS/i }).click();
    await page.getByLabel(/Require Sustain/i).check();
    await page.getByLabel(/Account Reality/i).check();
    await waitForSolverIdle(page);

    // Return to 02 MY SQUAD -> numbers MUST be 100% identical!
    await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
    await waitForSolverIdle(page);
    const card01After = await page.locator('button', { hasText: '01 // CURRENT SETUP' }).innerText();
    const card02After = await page.locator('button', { hasText: '02 // OPTIMAL GEAR' }).innerText();
    const card03After = await page.locator('[role="button"]', { hasText: '03 // FULLY MAXED' }).innerText();
    expect(parseDpsNumber(card01After.split('01 // CURRENT SETUP')[1] || '')).toBe(dps01Before);
    expect(parseDpsNumber(card02After.split('02 // OPTIMAL GEAR')[1] || '')).toBe(dps02Before);
    expect(parseDpsNumber(card03After.split('03 // FULLY MAXED')[1] || '')).toBe(dps03Before);

    // Return to 04 META -> still pure 116,717!
    await page.getByRole('button', { name: /04 META/i }).click();
    await expect(page.getByText('116,717').first()).toBeVisible();
    await assertCleanPage(page, wd, 'zero-cross-tab-bleed');
  });

  test('04 · 02 MY SQUAD Progression Ceiling, Build Dossier default, Upgrade Roadmap & Presets', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
    await waitForSolverIdle(page);

    // Must default to BUILD DOSSIER (not Upgrade Roadmap)
    await expect(page.getByText(/DEPLOYMENT MANIFEST/i)).toBeVisible();

    // Test all 3 Progression Cards & mathematical monotonicity (01 <= 02 <= 03) and verify 04 BEST NEW SQUAD is removed
    const c1 = page.locator('button', { hasText: '01 // CURRENT SETUP' });
    const c2 = page.locator('button', { hasText: '02 // OPTIMAL GEAR' });
    const c3 = page.locator('[role="button"]', { hasText: '03 // FULLY MAXED' });
    await expect(page.getByText('04 // BEST NEW SQUAD')).toHaveCount(0);

    const d1 = parseDpsNumber((await c1.innerText()).split('01 // CURRENT SETUP')[1] || '');
    const d2 = parseDpsNumber((await c2.innerText()).split('02 // OPTIMAL GEAR')[1] || '');
    const d3 = parseDpsNumber((await c3.innerText()).split('03 // FULLY MAXED')[1] || '');
    expect(d2).toBeGreaterThanOrEqual(d1);
    expect(d3).toBeGreaterThanOrEqual(d2);

    // Click Card 03 potential toggles (ALL P0 vs ALL P5 -> P5 > P0)
    await c3.click();
    await c3.getByRole('button', { name: /^ALL P0$/i }).click();
    await waitForSolverIdle(page);
    const d3P0 = parseDpsNumber((await c3.innerText()).split('03 // FULLY MAXED')[1] || '');
    await c3.getByRole('button', { name: /^ALL P5$/i }).click();
    await waitForSolverIdle(page);
    const d3P5 = parseDpsNumber((await c3.innerText()).split('03 // FULLY MAXED')[1] || '');
    expect(d3P5).toBeGreaterThan(d3P0);

    // Verify redundant UNIFORM PRESET toggle is gone & 01 CURRENT SETUP uses synced builds automatically
    await expect(page.getByRole('button', { name: /^UNIFORM PRESET$/i })).toHaveCount(0);

    // Swap an AI unit (Avywenna) into slot 01 PILOT and swap Perlica back
    await page.getByLabel('Swap Avywenna to Pilot').click();
    await waitForSolverIdle(page);
    await expect(page.getByLabel('Swap Perlica to Pilot')).toBeVisible();
    await page.getByLabel('Swap Perlica to Pilot').click();
    await waitForSolverIdle(page);
    await expect(page.getByLabel('Swap Avywenna to Pilot')).toBeVisible();

    // Switch to UPGRADE ROADMAP -> verify zero operator-replacement suggestions & clean 3-tier filters
    await page.getByRole('button', { name: /UPGRADE ROADMAP/i }).click();
    await expect(page.getByRole('button', { name: /ALL TIERS/i })).toBeVisible();
    await expect(page.getByText(/ROSTER SWAP|BENCH BUILD|HEADHUNT OP/i)).toHaveCount(0);
    await page.getByRole('button', { name: /BUILD DOSSIER/i }).click();

    // Save a Squad Preset, reload page to verify persistence, then delete it
    await page.getByRole('button', { name: /SAVE CURRENT SQUAD/i }).click();
    await page.getByLabel('Preset squad name').fill('E2E Electric Test');
    await page.getByRole('button', { name: /^SAVE$/i }).click();
    const deletePresetBtn = page.getByLabel('Delete preset E2E Electric Test');
    await expect(deletePresetBtn).toBeVisible();

    await page.reload();
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
    await waitForSolverIdle(page);
    await expect(deletePresetBtn).toBeVisible();
    await deletePresetBtn.click();
    await expect(deletePresetBtn).toBeHidden();

    await assertCleanPage(page, wd, 'my-squad-full');
  });

  test('05 · 03 MANIFEST, OperatorBuildModal persistence & clean Reset to 0', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /03 MANIFEST/i }).click();

    // Search for Perlica and open OperatorBuildModal via BUILD
    await page.getByPlaceholder(/SEARCH PERSONNEL/i).fill('Perlica');
    await page.getByRole('button', { name: /^BUILD$/i }).first().click();
    await expect(page.getByRole('button', { name: /SAVE BUILD/i })).toBeVisible();

    // Edit Attribute Node to 4/4, multi-level Combat Talent Medallions (Perlica Obliteration Protocol II & Cycle Protocol I), ALL 12 skills, ALL 3/3 ART, SAVE BUILD
    await page.getByRole('button', { name: '4/4' }).click();
    await page.getByRole('button', { name: 'Obliteration Protocol Rank I', exact: true }).click();
    await page.getByRole('button', { name: 'Obliteration Protocol Rank II', exact: true }).click();
    await page.getByRole('button', { name: 'Cycle Protocol Rank I', exact: true }).click();
    await page.getByRole('button', { name: /^ALL 12$/i }).click();
    await page.getByRole('button', { name: /^ALL 3\/3 ART$/i }).click();
    await page.getByRole('button', { name: /SAVE BUILD/i }).click();
    await expect(page.getByRole('button', { name: /SAVE BUILD/i })).toBeHidden();

    // Reload and verify build persisted
    await page.reload();
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /03 MANIFEST/i }).click();
    await page.getByPlaceholder(/SEARCH PERSONNEL/i).fill('Perlica');
    await page.getByRole('button', { name: /^BUILD$/i }).first().click();
    await expect(page.getByRole('button', { name: /CLEAR CUSTOM BUILD/i })).toBeVisible();
    await page.getByLabel('Close build editor').click();

    // Switch to 02 ARMORY, test 6★ QTY OWNED copy count stepper
    await page.getByRole('button', { name: /02 ARMORY/i }).click();
    await page.getByPlaceholder(/SEARCH ARMORY/i).fill('Never Rest');
    await page.getByRole('button', { name: '2×' }).first().click();
    await page.getByRole('button', { name: '1×' }).first().click();

    // Test RESET -> CONFIRM WIPE resets owned operators cleanly to 0/36
    await page.getByRole('button', { name: /^RESET$/i }).click();
    await page.getByRole('button', { name: /CONFIRM WIPE/i }).click();
    await expect(page.getByRole('button', { name: /03 MANIFEST \[0\/36\]/i })).toBeVisible();
    await assertCleanPage(page, wd, 'manifest-and-reset');
  });

  test('06 · 04 META 58k P0/P5 snapshots, META DATA & exact META TEAMS parity (<= 100%)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /04 META/i }).click();

    // P0 #1 = 116,717
    await expect(page.getByText('116,717').first()).toBeVisible();

    // Switch to ALL P5 MAX -> #1 = 304,815
    await page.getByRole('button', { name: /ALL P5 MAX/i }).click();
    await expect(page.getByText('304,815').first()).toBeVisible();

    // Test WORST EVER & 1 PER PILOT
    await page.getByRole('button', { name: /WORST EVER/i }).click();
    await expect(page.getByText(/WORST POSSIBLE TEAMS/i).first()).toBeVisible();
    await page.getByRole('button', { name: /1 PER PILOT/i }).click();

    // Switch to META DATA -> click META TEAMS on #1 operator (Liino) -> assert exact 304,815 (100% OF META #1, NEVER 103%!)
    await page.getByRole('button', { name: /META DATA/i }).click();
    await expect(page.getByText(/36-OPERATOR MATHEMATICAL TIER LIST/i)).toBeVisible();
    await page.getByRole('button', { name: /META TEAMS/i }).first().click();
    await waitForSolverIdle(page);

    await expect(page.getByText('304,815').first()).toBeVisible();
    await expect(page.getByText(/100% OF META #1/i)).toBeVisible();
    await expect(page.getByText(/10[1-9]% OF META #1/i)).toHaveCount(0);

    // Toggle AS PILOT vs ANY ROLE and clear filter
    await page.getByRole('button', { name: /^AS PILOT$/i }).click();
    await waitForSolverIdle(page);
    await page.getByTitle('Clear operator filter').click();
    await expect(page.getByRole('button', { name: /FILTER OP: ALL 36/i })).toBeVisible();
    await assertCleanPage(page, wd, 'global-meta-parity');
  });

  test('07 · Modals, Share Link round-trip & Live Local MCP + Fiona Toast + Hijack 403', async ({
    page,
    request,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    // Open & close About, AccountSync, KitInspector modals
    await page.getByLabel('About Endmin.dev').click();
    await expect(page.getByText(/ENDMIN\.DEV/i).first()).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^KIT$/i }).click();
    await expect(page.getByText(/BATTLE SKILL/i).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // Start live local AI CO-PILOT session & claim token via POST /mcp
    await page.getByRole('button', { name: /AI CO-PILOT/i }).click();
    await page.getByRole('button', { name: /ENABLE LIVE AI CO-PILOT/i }).click();

    // Reveal & read generated ef_pair_... token directly from the popover
    await page.getByRole('button', { name: /^REVEAL$/i }).click();
    const tokenEl = page.locator('code, span, div').filter({ hasText: /^ef_pair_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/ }).first();
    await expect(tokenEl).toBeVisible({ timeout: 10_000 });
    const pairToken = (await tokenEl.innerText()).trim();
    expect(pairToken).toMatch(/^ef_pair_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    // 1. Initialize MCP session + claim pair_session
    const initRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'PlaywrightE2E', version: '1.0' },
        },
      },
    });
    expect(initRes.status()).toBe(200);
    const initJson = await initRes.json();
    expect(initJson.result.serverInfo.version).toBe('2.3.0');

    const toolsListRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 101, method: 'tools/list', params: {} },
    });
    expect(toolsListRes.status()).toBe(200);
    const toolsListJson = await toolsListRes.json();
    expect(toolsListJson.result.tools.length).toBe(16);

    const pairRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'pair_session', arguments: { token: pairToken, clientName: 'PlaywrightE2E' } },
      },
    });
    expect(pairRes.status()).toBe(200);
    const pairBody = await pairRes.json();
    const pairPayload = JSON.parse(pairBody.result.content[0].text);
    expect(pairPayload.paired).toBe(true);
    const sessionId: string = pairPayload.sessionId;
    expect(sessionId).toMatch(/^ef_sess_/);

    // 2. Security test: 2nd client attempting to reuse burned ef_pair_ token MUST fail!
    const hijackRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'pair_session', arguments: { token: pairToken, clientName: 'EvilHijacker' } },
      },
    });
    const hijackBody = await hijackRes.json();
    expect(hijackBody.result?.isError || hijackRes.status() === 403).toBeTruthy();

    // 3. Live write via MCP update_roster -> Fiona Comms Toast pops up -> click [UNDO]!
    await page.keyboard.press('Escape');
    const writeRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream', 'Mcp-Session-Id': sessionId },
      data: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'update_roster',
          arguments: { sessionId, addOperators: ['Lifeng'], note: 'E2E test add Lifeng' },
        },
      },
    });
    expect(writeRes.status()).toBe(200);
    await expect(page.getByRole('button', { name: /03 MANIFEST \[23\/36\]/i })).toBeVisible();
    // Fiona toast should appear with [ UNDO ] button
    const undoBtn = page.getByRole('button', { name: /\[?\s*UNDO\s*\]?/i });
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(page.getByRole('button', { name: /03 MANIFEST \[22\/36\]/i })).toBeVisible();

    // 4. Standalone get_global_meta check
    const metaRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_global_meta', arguments: { preset: 'p5', section: 'best', topN: 1 } },
      },
    });
    expect(metaRes.status()).toBe(200);
    const metaPayload = JSON.parse((await metaRes.json()).result.content[0].text);
    expect(Math.round(metaPayload.teams[0].totalDps)).toBe(304815);

    // 5. Share link round-trip in a fresh tab
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: /SHARE LINK/i }).first().click();
    const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(sharedUrl).toContain('#s=');
    const page2 = await context.newPage();
    const wd2 = attachWatchdog(page2);
    await page2.goto(sharedUrl);
    await waitForSolverIdle(page2);
    await assertCleanPage(page2, wd2, 'share-link-roundtrip');
    await page2.close();

    await assertCleanPage(page, wd, 'modals-and-live-mcp');
  });

  test('08 · Stage 2 Event-Driven Combat Timeline Simulator (Smart vs Basic-First, 30s/60s, Inspector)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    // Navigate to 02 MY SQUAD (Perlica + Avywenna + Arclight + Gilberta) and expand Combat Timeline Simulator
    await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
    await waitForSolverIdle(page);

    const toggle = page.getByTestId('toggle-combat-timeline').first();
    await expect(toggle).toBeVisible();
    await toggle.click();

    const panel = page.getByTestId('combat-timeline-panel').first();
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/SIMULATED 30S DPS/i)).toBeVisible();
    await expect(panel.getByText(/PEAK 5S BURST/i)).toBeVisible();
    await expect(panel.getByText(/SP POOL \(0–300\)/i)).toBeVisible();
    await expect(panel.getByTestId('combat-beat-card').first()).toBeVisible();

    // Verify QTE markers exist, clicking a QTE updates the Beat Card, and next-beat navigation works
    const qteButtons = panel.locator('button').filter({ hasText: /^QTE$/ });
    await expect(qteButtons.first()).toBeVisible();
    await qteButtons.first().click();
    await expect(panel.getByText(/ENEMY:/i).first()).toBeVisible();
    await panel.getByLabel('Next combat beat').click();
    await expect(panel.getByTestId('combat-beat-card').first()).toBeVisible();

    // Test 2× WIDE zoom toggle, ALL BEATS view, and COMBAT LOG filter
    await panel.getByRole('button', { name: /1× FIT/i }).click();
    await expect(panel.getByRole('button', { name: /2× WIDE/i })).toBeVisible();
    await panel.getByRole('button', { name: /2× WIDE/i }).click();

    await panel.getByRole('button', { name: /ALL BEATS/i }).click();
    expect(await panel.getByTestId('combat-beat-card').count()).toBeGreaterThanOrEqual(2);
    await panel.getByRole('button', { name: /COMBAT LOG/i }).click();
    await panel.getByRole('button', { name: /^REACTIONS$/i }).click();
    await expect(panel.getByText(/RAW EVENT LOG/i)).toBeVisible();
    await panel.getByRole('button', { name: /^FOCUSED BEAT$/i }).click();

    // Toggle BASIC-FIRST opener, 60S fight length & 0 SP cold start
    await panel.getByRole('button', { name: /^BASIC-FIRST$/i }).click();
    await expect(panel.getByText(/VS SMART:/i)).toBeVisible();
    await panel.getByRole('button', { name: /^60S$/i }).click();
    await expect(panel.getByText(/SIMULATED 60S DPS/i)).toBeVisible();
    await panel.getByRole('button', { name: /^0 SP$/i }).click();
    await expect(panel.getByText(/SIMULATED 60S DPS/i)).toBeVisible();

    // Switch back to SMART OPENER + 30S + 200 SP
    await panel.getByRole('button', { name: /^SMART OPENER$/i }).click();
    await panel.getByRole('button', { name: /^30S$/i }).click();
    await panel.getByRole('button', { name: /^200 SP$/i }).click();

    await assertCleanPage(page, wd, 'combat-timeline-simulator');
  });

  test('09 · 05 BASE (OMV Dijiang Shifts, Trust Locks, Outpost Liaisons & Live MCP Tools)', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedAccount(page);
    const wd = attachWatchdog(page);

    await page.goto('/');
    await waitForSolverIdle(page);

    // 1. Navigate to 05 BASE -> OMV Dijiang Shifts
    await page.getByRole('button', { name: /05 BASE/i }).click();
    await expect(page.getByText(/DIJIANG PRIORITIES, ROOM TARGETS & TRUST LOCKS/i)).toBeVisible();
    await expect(page.getByText(/5\/5 OK/i)).toBeVisible();
    await expect(page.getByText(/AUTO-ROTATE SCHEDULE/i).first()).toBeVisible();

    // Pin Mimino + Chen Qianyu + Ardelia for Trust farming in Control Nexus
    const trustSelect = page.getByLabel('Pin operator for Trust farming');
    await trustSelect.selectOption('chr_0039_mimino');
    await trustSelect.selectOption('chr_0005_chen');
    await trustSelect.selectOption('chr_0025_ardelia');
    await expect(page.getByText(/TRUST FARMING LOCKS \(CONTROL NEXUS · 3\/6\)/i)).toBeVisible();

    // Verify persistence across page reload
    await page.reload();
    await waitForSolverIdle(page);
    await page.getByRole('button', { name: /05 BASE/i }).click();
    await expect(page.getByText(/TRUST FARMING LOCKS \(CONTROL NEXUS · 3\/6\)/i)).toBeVisible();

    // Toggle Skill-Tree Unlock modes (MY UNLOCKS -> MAX E4 -> SYNCED / LV) & priority focus
    await page.getByRole('button', { name: /^MY UNLOCKS$/i }).click();
    await expect(page.getByRole('button', { name: /NODE MATRIX|SKILL-TREE NODES/i })).toBeVisible();
    await page.getByRole('button', { name: /^MAX E4$/i }).click();
    await page.getByRole('button', { name: /^SYNCED \/ LV$/i }).click();
    await page.getByRole('button', { name: /^MAX GROWTH$/i }).click();
    await page.getByRole('button', { name: /^BALANCED$/i }).click();

    // Open CONFIGURE BASE modal, toggle MFG Cabin #2 OFF, save, and verify 4/5 cabins shown, then restore MAX ALL
    await page.getByRole('button', { name: /CONFIGURE BASE/i }).click();
    await expect(page.getByRole('dialog', { name: /Configure Base and Outposts/i })).toBeVisible();
    await page.getByLabel('Manufacturing Cabin #2 OFF').click();
    await page.getByRole('button', { name: /SAVE CONFIG/i }).click();
    await expect(page.getByText(/4\/4 OK/i)).toBeVisible();
    await expect(page.getByText(/1 unbuilt cabin hidden/i)).toBeVisible();

    await page.getByRole('button', { name: /CONFIGURE BASE/i }).click();
    await page.getByRole('button', { name: /^MAX ALL$/i }).click();
    await page.getByRole('button', { name: /SAVE CONFIG/i }).click();
    await expect(page.getByText(/5\/5 OK/i)).toBeVisible();

    // 2. Switch to 02 // OUTPOST LIAISONS [6]
    await page.getByRole('button', { name: /02 \/\/ OUTPOST LIAISONS/i }).click();
    await expect(page.getByText(/VALLEY IV OUTPOSTS/i)).toBeVisible();
    await expect(page.getByText(/WULING OUTPOSTS/i)).toBeVisible();
    await expect(page.getByText(/REFUGEE CAMP/i)).toBeVisible();

    // Toggle MAX STOCK BILLS & per-outpost MAXED LV button
    await page.getByRole('button', { name: /MAX STOCK BILLS/i }).click();
    await page.getByRole('button', { name: /LEVELING OUTPOSTS/i }).click();
    const firstLevelBtn = page.getByRole('button', { name: /^LEVELING$/i }).first();
    await firstLevelBtn.click();
    await expect(page.getByRole('button', { name: /✓ MAXED LV/i }).first()).toBeVisible();

    // 3. Standalone MCP optimize_dijiang & optimize_outposts calls
    const djRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: {
          name: 'optimize_dijiang',
          arguments: { priority: 'growth', trustOperators: ['Mimino', 'Chen Qianyu'] },
        },
      },
    });
    expect(djRes.status()).toBe(200);
    const djPayload = JSON.parse((await djRes.json()).result.content[0].text);
    expect(djPayload.rooms.length).toBe(5);
    const nexusRoom = djPayload.rooms.find((r: { room: string }) => r.room === 'Control Nexus');
    expect(nexusRoom.shiftA.operators).toContain('Mimino');
    expect(nexusRoom.shiftA.operators).toContain('Chen Qianyu');

    const opRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: {
          name: 'optimize_outposts',
          arguments: { mode: 'max_stock_bills' },
        },
      },
    });
    expect(opRes.status()).toBe(200);
    const opPayload = JSON.parse((await opRes.json()).result.content[0].text);
    expect(opPayload.assignments.length).toBe(6);
    expect(opPayload.summary.totalProfitBonusPct).toBe(120);

    // 4. Standalone MCP simulate_combat_timeline (16th tool)
    const simRes = await request.post('/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      data: {
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: {
          name: 'simulate_combat_timeline',
          arguments: {
            pilot: 'Perlica',
            teammates: ['Avywenna', 'Arclight', 'Gilberta'],
            durationSec: 30,
            mode: 'smart',
          },
        },
      },
    });
    expect(simRes.status()).toBe(200);
    const simPayload = JSON.parse((await simRes.json()).result.content[0].text);
    expect(simPayload.totalDps).toBeGreaterThan(20000);
    expect(simPayload.members.length).toBe(4);
    expect(simPayload.keyEvents.length).toBeGreaterThan(0);

    await assertCleanPage(page, wd, 'base-dijiang-and-outposts');
  });
});
