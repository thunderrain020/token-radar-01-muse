// A token-radar-01 entry (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), fits the
// two-part model in lib/model.ts from the snapshot itself, writes the ranked board to
// /output/board.json, writes the dashboard's data into /output/data.js, copies this repository's
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json with the vendored
// make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html,
// dashboard/app.css and dashboard/app.js read /output/data.js, which this program writes from the
// same board, and the page re-fits the model in the browser to verify the board it shows.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, fnv1a, namesInCode, namesInCodeHits, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own limits (reference/gate.json): the text limit shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
// The names-in-code count is computed over the dashboard source plus this model and this
// program: the dashboard shows it live as a verification pill, so it must be a build-time fact.
const codeSource = [
  readFileSync(join(here, 'dashboard', 'index.html'), 'utf8'),
  readFileSync(join(here, 'dashboard', 'app.css'), 'utf8'),
  readFileSync(join(here, 'dashboard', 'app.js'), 'utf8'),
  readFileSync(join(here, 'lib', 'model.ts'), 'utf8'),
  readFileSync(join(here, 'main.ts'), 'utf8'),
].join('\n');
// The seal: a deterministic checksum of this program + the model, so the dashboard's
// verification bar ties the numbers to the exact code that produced them.
radar.seal = fnv1a(readFileSync(join(here, 'main.ts'), 'utf8') + readFileSync(join(here, 'lib', 'model.ts'), 'utf8')).slice(0, 8);
radar.names_in_code = namesInCode(codeSource, snapshot);
const nameHits = namesInCodeHits(codeSource, snapshot);
if (nameHits.length > 0) process.stderr.write(`token radar: names in code (${nameHits.length}): ${nameHits.join(', ')}\n`);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 4) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 4: the board, a detail view, a filtered view and the tests view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
  const bytes = readFileSync(join(here, 'screenshots', name));
  const isPng = PNG_MAGIC.every((b, i) => bytes[i] === b);
  const isJpeg = JPEG_MAGIC.every((b, i) => bytes[i] === b);
  if (!isPng && !isJpeg) {
    process.stderr.write(`token radar: screenshots/${name} is neither a PNG nor a JPEG\n`);
    process.exit(1);
  }
  if (bytes.length > SCREENSHOT_CAPS.max_bytes) {
    process.stderr.write(`token radar: screenshots/${name} is ${bytes.length} bytes, over the ${SCREENSHOT_CAPS.max_bytes} limit\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.accounting.early} early, ${radar.accounting.off_list} off-list, ${radar.accounting.priced_comp} priced comps, ${radar.accounting.no_usable_cap} no usable market value, ${radar.accounting.out_exchange} exchange, ${radar.accounting.out_bridge} bridge, ${radar.accounting.out_liquid} liquid, ${radar.accounting.out_versioned} versioned, ${radar.accounting.out_wrapped} wrapped)\n` +
    `token radar: value LOO x${radar.value.final.loo} WF x${radar.value.final.walk_forward} (flat x${radar.value.flat.loo} / x${radar.value.flat.walk_forward}); odds Brier 10-fold ${radar.odds.final.brier_10fold} WF ${radar.odds.final.brier_walk_forward} (base ${radar.odds.base.brier_10fold} / ${radar.odds.base.brier_walk_forward})\n` +
    `token radar: verdicts FARM ${radar.verdict_counts.farm} / MARGINAL ${radar.verdict_counts.marginal} / SKIP ${radar.verdict_counts.skip}; seal ${radar.seal}\n` +
    `token radar: names in code ${radar.names_in_code} of ${snapshot.protocols.length}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
