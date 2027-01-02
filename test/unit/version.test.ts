import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const { version } = read("package.json");

it.each([
  "package-lock.json",
  "native/service/package.json",
  "native/service/package-lock.json",
  "integrations/texugueiro/.claude-plugin/plugin.json",
  "integrations/texugueiro/.codex-plugin/plugin.json",
  "integrations/texugueiro-ssh/.claude-plugin/plugin.json",
])("%s has the version of the application", file => {
  const manifest = read(file);
  expect(manifest.version, `${file} must be ${version}; bump every manifest together`).toBe(version);
  if (manifest.packages) expect(manifest.packages[""].version).toBe(version);
});

it("native/desktop/Cargo.toml has the version of the application", () => {
  const cargo = readFileSync("native/desktop/Cargo.toml", "utf8");
  const match = cargo.match(/^version\s*=\s*"([^"]+)"/m);
  expect(match?.[1], `native/desktop/Cargo.toml must be ${version}; bump every manifest together`).toBe(version);
});
