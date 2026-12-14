// Stops dev, test and build on a machine that hasn't been set up. See AGENTS.md.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const localRules = fileURLToPath(new URL('../AGENTS.local.md', import.meta.url));

// GitHub's own runs can't have the file, so they skip the check.
if (!process.env.CI && !existsSync(localRules)) {
  console.error([
    '',
    'Setup needed: AGENTS.local.md is missing from this folder.',
    'It holds rules for working on this project that are not published.',
    'Ask Alex for it, put it next to AGENTS.md, then run this again.',
    '',
  ].join('\n'));
  process.exit(1);
}
