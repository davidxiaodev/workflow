import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { addFeature, CONFIG, cleanup, evidenceText, gate, gateOutput, makeProject, node, read, verify, write } from "./helpers.mjs";

// The backend lane plus a slow "look" check that only runs in the final stage. It writes a marker
// so the tests can tell whether it ran.
const STAGED = {
  ...CONFIG,
  lanes: {
    backend: {
      ...CONFIG.lanes.backend,
      checks: [...CONFIG.lanes.backend.checks, { name: "look", stage: "final", run: 'node -e "require(\'fs\').writeFileSync(process.env.VERIFY_RUN_DIR + \'/looked\', \'1\')"' }],
    },
  },
};

const roots = [];
const project = () => {
  const r = makeProject({ config: STAGED });
  roots.push(r);
  return r;
};
after(() => roots.forEach(cleanup));
const lastRun = (root) => JSON.parse(read(root, ".verify/last-run.json"));

describe("fast and final stages", () => {
  it("run-verify --fast skips final checks and records the lane as fast; a full run records pass", () => {
    const root = project();
    addFeature(root);
    const r = node("run-verify.mjs", ["--fast"], { cwd: root });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /backend\/look … not run \(stage final/);
    assert.match(r.stdout, /run run-verify\.mjs without --fast/);
    const fast = lastRun(root).lanes.backend;
    assert.equal(fast.result, "fast");
    assert.deepEqual(fast.checks.find((c) => c.name === "look"), { ...fast.checks.find((c) => c.name === "look"), skipped: true, stage: "final" });

    const full = node("run-verify.mjs", [], { cwd: root });
    assert.equal(full.code, 0, full.stdout);
    assert.equal(lastRun(root).lanes.backend.result, "pass");
    // runDir is the real path (on macOS /var is /private/var), so read it as recorded.
    assert.equal(readFileSync(join(lastRun(root).runDir, "looked"), "utf8"), "1");
  });

  it("the default gate lets a turn end on fast checks and tells the person what the final verification lacks", () => {
    const root = project();
    addFeature(root);
    node("run-verify.mjs", ["--fast"], { cwd: root });
    const out = gateOutput(root);
    assert.equal(out.decision, undefined);
    assert.match(out.systemMessage, /fast checks pass; final verification still to do/);
    assert.match(out.systemMessage, /final checks have not run \(look\)/);
    assert.equal(JSON.parse(read(root, ".verify/gate.log").trim().split("\n").at(-1)).decision, "final-pending");
  });

  it("the default gate still blocks a turn whose fast checks are stale or failing", () => {
    const root = project();
    addFeature(root);
    node("run-verify.mjs", ["--fast"], { cwd: root });
    write(root, { "src/math.mjs": read(root, "src/math.mjs") + "// later edit\n" });
    const out = gateOutput(root);
    assert.equal(out.decision, "block");
    assert.match(out.reason, /files changed since the last run-verify/);
    assert.match(out.reason, /run-verify\.mjs --fast/);
    assert.doesNotMatch(out.reason, /review-backend\.md is missing/);

    write(root, { "src/math.mjs": "export const add = (a, b) => a - b;\nexport const sub = (a, b) => a - b;\n" });
    node("run-verify.mjs", ["--fast"], { cwd: root });
    assert.match(gateOutput(root).reason, /result is "fail"/);
  });

  it("full mode blocks a fast-only run until the final checks and the review are done", () => {
    const root = project();
    addFeature(root);
    node("run-verify.mjs", ["--fast"], { cwd: root });
    assert.match(gate(root).reason, /final checks have not run \(look\)/);
    const { evidence } = verify(root);
    assert.equal(evidence.code, 0, evidence.stderr);
    assert.equal(gate(root), null);
    assert.equal(gateOutput(root, {}, { DX_WORKFLOW_GATE: "enforce" }), null, "nothing left to report");
  });

  it("a fast-only run is not ready to merge, and the review waits for the final checks", () => {
    const root = project();
    addFeature(root);
    node("run-verify.mjs", ["--fast"], { cwd: root });
    const brief = node("review-brief.mjs", ["--lane", "backend", "--request", "add sub"], { cwd: root });
    assert.equal(brief.code, 2);
    assert.match(brief.stderr, /only the fast checks ran/);

    write(root, { ".verify/acceptance.md": "# Acceptance\n## Criteria\n- A1 sub works · proof: test/run.mjs\n" });
    node("make-evidence.mjs", [], { cwd: root });
    assert.match(evidenceText(root), /Merge tier: not ready/);
    assert.match(evidenceText(root), /only the fast checks ran/);
  });
});
