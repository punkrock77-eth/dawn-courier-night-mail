// Dawn Courier — Night Mail edition, entrypoint (Node 22, stdlib only).
// Five contracts plus free flight over the Ember Isles: dynamic weather,
// PAPI/REIL approach lights, tower radio with traffic, photo mode, and
// the Storm Rescue run to the drifting fishing boat Maren.
// Copies the static game and its screenshots into the output directory and
// writes dossier.json with the vendored make.fun library, so the judge sees
// exactly the files in this repository. Locally, MAKEFUN_OUTPUT_DIR stands
// in for the grader's /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import {
  cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(repoRoot, 'screenshots'))) {
  cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

// The same caps the sealed gate enforces: dossier text, screenshot count and
// size, and the game tree's file/byte/path limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// The sealed dossier cap for this bounty; the summary below fails the
// local run loudly instead of letting an oversized entry reach the gate.
const DOSSIER_CAP_BYTES = 1_572_864;

function summariseDossier(dossier: string): void {
  const shotsDir = join(outputDir, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((name) => name.endsWith('.jpg'))
    : [];
  const shotBytes = shots.reduce(
    (total, name) => total + statSync(join(shotsDir, name)).size, 0);
  const headroom = DOSSIER_CAP_BYTES - dossier.length;
  console.log(
    `dawn-courier: ${shots.length} screenshots (${shotBytes} bytes), `
    + `dossier ${dossier.length} of ${DOSSIER_CAP_BYTES} bytes `
    + `(${headroom} bytes headroom)`);
  for (const name of shots.sort()) {
    const size = statSync(join(shotsDir, name)).size;
    console.log(`dawn-courier:   screenshots/${name} — ${size} bytes`);
  }
  if (headroom < 0) {
    throw new DossierError(
      `dossier exceeds the ${DOSSIER_CAP_BYTES}-byte cap `
      + `by ${-headroom} bytes`);
  }
}

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`dawn-courier: dossier.json written (${dossier.length} bytes)`);
  summariseDossier(dossier);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`dawn-courier: buildDossier refused this entry: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
