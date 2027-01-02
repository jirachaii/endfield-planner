import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  attachWatchdog,
  assertCleanPage,
  assertViewportGeometry,
  seedAccount,
  waitForSolverIdle,
} from './helpers';

const GALLERY_DIR = path.resolve('test-results/ui-gallery');

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, checkSingleRowHeader: true },
  { name: 'compact-1024', width: 1024, height: 768, checkSingleRowHeader: true },
  { name: 'tablet-768', width: 768, height: 1024, checkSingleRowHeader: false },
  { name: 'mobile-390', width: 390, height: 844, checkSingleRowHeader: false },
] as const;

test.describe('Multi-Viewport Responsive UI & Geometry Matrix', () => {
  test.beforeAll(() => {
    fs.mkdirSync(GALLERY_DIR, { recursive: true });
  });

  for (const vp of VIEWPORTS) {
    test(`Viewport ${vp.name} (${vp.width}x${vp.height}) — all 5 tabs + key modals`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seedAccount(page);
      const wd = attachWatchdog(page);

      // 1. 01 OPTIMIZER
      await page.goto('/');
      await waitForSolverIdle(page);
      await assertCleanPage(page, wd, `${vp.name}:01-optimizer`);
      await assertViewportGeometry(page, `${vp.name}:01-optimizer`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-01-optimizer.png`) });

      // Open PARAMETERS drawer and verify geometry
      await page.getByRole('button', { name: /PARAMETERS/i }).click();
      await assertViewportGeometry(page, `${vp.name}:01-parameters`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.getByRole('button', { name: /PARAMETERS/i }).click();

      // 2. 02 MY SQUAD + Expanded Combat Timeline Simulator
      await page.getByRole('button', { name: /02 MY SQUAD/i }).click();
      await waitForSolverIdle(page);
      await assertCleanPage(page, wd, `${vp.name}:02-my-squad`);
      await assertViewportGeometry(page, `${vp.name}:02-my-squad`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-02-my-squad.png`) });

      // Expand Combat Timeline Simulator & verify responsive swimlane geometry + capture screenshot
      const timelineToggle = page.getByTestId('toggle-combat-timeline').first();
      await timelineToggle.click();
      const timelinePanel = page.getByTestId('combat-timeline-panel').first();
      await expect(timelinePanel.getByText(/SIMULATED 30S DPS/i)).toBeVisible();
      await assertCleanPage(page, wd, `${vp.name}:02-combat-timeline`);
      await assertViewportGeometry(page, `${vp.name}:02-combat-timeline`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await timelinePanel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-02-combat-timeline.png`) });
      await timelineToggle.click();

      // Verify sub-view switcher (BUILD DOSSIER + UPGRADE ROADMAP) fits cleanly without overflow
      const upgradeTab = page.getByRole('button', { name: /UPGRADE ROADMAP/i });
      await upgradeTab.click();
      await assertCleanPage(page, wd, `${vp.name}:02-upgrade-roadmap`);
      await assertViewportGeometry(page, `${vp.name}:02-upgrade-roadmap`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });

      // 3. 03 MANIFEST + OperatorBuildModal
      await page.getByRole('button', { name: /03 MANIFEST/i }).click();
      await waitForSolverIdle(page);
      await assertCleanPage(page, wd, `${vp.name}:03-manifest`);
      await assertViewportGeometry(page, `${vp.name}:03-manifest`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-03-manifest.png`) });

      // Open OperatorBuildModal & verify it fits inside viewport
      await page.getByRole('button', { name: /^BUILD$/i }).first().click();
      await expect(page.getByRole('button', { name: /SAVE BUILD/i })).toBeVisible();
      await assertViewportGeometry(page, `${vp.name}:03-build-modal`, vp.width);
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-03-build-modal.png`) });
      await page.getByLabel('Close build editor').click();

      // 4. 04 META
      await page.getByRole('button', { name: /04 META/i }).click();
      await expect(page.getByText('116,717').first()).toBeVisible();
      await assertCleanPage(page, wd, `${vp.name}:04-meta`);
      await assertViewportGeometry(page, `${vp.name}:04-meta`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-04-meta.png`) });

      // 04 META -> META DATA table overflow check
      await page.getByRole('button', { name: /META DATA/i }).click();
      await expect(page.getByText(/36-OPERATOR MATHEMATICAL TIER LIST/i)).toBeVisible();
      await assertCleanPage(page, wd, `${vp.name}:04-meta-data`);
      await assertViewportGeometry(page, `${vp.name}:04-meta-data`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });

      // 5. 05 BASE — OMV Dijiang Shifts + Outpost Liaisons
      await page.getByRole('button', { name: /05 BASE/i }).click();
      await expect(page.getByText(/DIJIANG PRIORITIES, ROOM TARGETS & TRUST LOCKS/i)).toBeVisible();
      await assertCleanPage(page, wd, `${vp.name}:05-base-dijiang`);
      await assertViewportGeometry(page, `${vp.name}:05-base-dijiang`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-05-base-dijiang.png`) });

      await page.getByRole('button', { name: /02 \/\/ OUTPOST LIAISONS/i }).click();
      await expect(page.getByText(/VALLEY IV OUTPOSTS/i)).toBeVisible();
      await assertCleanPage(page, wd, `${vp.name}:05-base-outposts`);
      await assertViewportGeometry(page, `${vp.name}:05-base-outposts`, vp.width, {
        checkHeaderSingleRow: vp.checkSingleRowHeader,
      });
      await page.screenshot({ path: path.join(GALLERY_DIR, `${vp.name}-05-base-outposts.png`) });
    });
  }
});
