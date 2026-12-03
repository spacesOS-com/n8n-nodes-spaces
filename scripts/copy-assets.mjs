// Copies icons and codex files next to the compiled nodes (tsc copies only .ts and imported .json).
import { cpSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(svg|png)$/.test(name) || name.endsWith('.node.json')) cpSync(p, join('dist', p));
  }
}
walk('nodes');
walk('credentials');
