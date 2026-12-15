// Stops dev, test and build on a machine that hasn't been set up. See AGENTS.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = 'AGENTS.local.md';
const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const localRules = join(projectDir, FILE);

// The setup repo is cloned next to this folder and keeps the file under setup/.
function findSource() {
  const parent = dirname(projectDir);
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => join(parent, entry.name, 'setup', FILE))
      .find(path => existsSync(path)) ?? null;
  } catch {
    return null;
  }
}

function sameText(a, b) {
  const read = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trim();
  return read(a) === read(b);
}

function say(lines) {
  console.error(['', ...lines, ''].join('\n'));
}

// GitHub's own runs can't have the file, so they skip the check.
if (!process.env.CI) {
  const source = findSource();
  const copyCommand = source && (process.platform === 'win32'
    ? `  copy "${source}" "${localRules}"`
    : `  cp "${source}" "${localRules}"`);

  if (!existsSync(localRules)) {
    say(source
      ? [
          `Setup needed: ${FILE} is missing from this folder.`,
          'It holds rules for working on this project that are not published.',
          '',
          'Copy it across, then run this again:',
          copyCommand,
        ]
      : [
          `Setup needed: ${FILE} is missing from this folder.`,
          'It holds rules for working on this project that are not published.',
          '',
          '1. Clone the setup repo Alex shared with you into:',
          `     ${dirname(projectDir)}`,
          '   so it sits next to this folder. Ask Alex if you don\'t have the link.',
          '2. Run this again. It will show the command that copies the file across.',
        ]);
    process.exit(1);
  }

  if (source && !sameText(source, localRules)) {
    say([
      `Note: ${FILE} here is different from the one in the setup repo.`,
      'Pull the setup repo, then copy the latest across:',
      copyCommand,
    ]);
  }
}
