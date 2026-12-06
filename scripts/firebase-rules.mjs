// Prints the Firebase database rules with the group's sync key filled in, ready to paste
// into the Firebase console (Realtime Database > Rules). The filled-in copy is also saved
// as firebase-rules.local, which git ignores, because the key must stay out of the repo.
//
// usage: node scripts/firebase-rules.mjs            (asks for the group code)
//        node scripts/firebase-rules.mjs <code>
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { isGroupCode, syncKeyFor } from '../src/groupCode.js';

const root = new URL('../', import.meta.url);

let code = process.argv[2];
if (!code) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  code = await rl.question('Group code: ');
  rl.close();
}

if (!(await isGroupCode(code))) {
  console.error("That isn't the group code. Nothing was written.");
  process.exit(1);
}

const template = readFileSync(new URL('firebase/database.rules.json', root), 'utf8');
const rules = template.replaceAll('__SYNC_KEY__', await syncKeyFor(code));
writeFileSync(new URL('firebase-rules.local', root), rules);

const copied = process.platform === 'win32'
  && spawnSync('clip', { input: rules }).status === 0;

console.log(rules);
console.log(copied
  ? 'The rules above are on your clipboard. Paste them into Firebase: Realtime Database > Rules, then Publish.'
  : 'Copy the rules above into Firebase: Realtime Database > Rules, then Publish.');
