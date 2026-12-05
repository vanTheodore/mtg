import { defineConfig } from '@playwright/test';
import base from '../../playwright.config';

// Deliberately separate from the sharded, time-budgeted regression suite.
export default defineConfig(base, {
  testDir: '.',
  testMatch: 'campaign.spec.ts',
  timeout: 1_200_000,
  workers: 1,
  outputDir: '../../test-results/campaign',
});
