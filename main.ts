// Emberdeep hand-in program.
//
// The grader runs this with the repository read-only and a writable
// /output. It copies the static game and its screenshots across, then
// writes dossier.json with the kit library so the judge's copy of the
// entry matches the files byte for byte. Locally, MAKEFUN_OUTPUT_DIR
// stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Caps from the competition rules: a small static game, 3-4 screenshots,
// and a dossier the judge can read whole.
const caps = {
  text_max_bytes: 160 * 1024,
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
};

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, "game"), join(outputDir, "game"), { recursive: true });
// Only the screenshots themselves go across: placeholder dotfiles such as
// .gitkeep stay in the repository and out of the grader's output folder.
cpSync(join(repoRoot, "screenshots"), join(outputDir, "screenshots"), {
  recursive: true,
  filter: (source) => !source.split(/[\\/]/).pop()?.startsWith("."),
});

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, "dossier.json"), dossier);
  console.log(
    `emberdeep: game/ and screenshots/ copied, dossier.json written (${dossier.length} bytes)`,
  );
} catch (error) {
  console.error(`emberdeep: no dossier.json written: ${(error as Error).message}`);
  process.exit(1);
}
