import { mkdtempSync, readlinkSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
// @ts-expect-error Plain CommonJS module.
import { clients } from "../../desktop/clients.cjs";

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "pata-clients-")); writeFileSync(join(root, "relay.cjs"), "code"); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("runs the relay with the installed application, so Windows and macOS need no Node.js", () => {
  const [claude, codex, other] = clients({ root, resources: root, platform: "win32", program: "C:\\Apps\\Pata\\runtime\\node.exe" });
  const start = `-- "C:\\Apps\\Pata\\runtime\\node.exe" "${join(root, "relay.cjs")}" desktop`;
  expect(claude.text).toBe("claude mcp add --scope user pata-desktop " + start);
  expect(codex.text).toBe("codex mcp add pata-desktop " + start);
  expect(JSON.parse(other.text).mcpServers["pata-desktop"]).toEqual({ command: "C:\\Apps\\Pata\\runtime\\node.exe",
    args: [join(root, "relay.cjs"), "desktop"] });
});

it.skipIf(process.platform === "win32")("copies the relay out of an AppImage, whose own path changes at every start", () => {
  const data = mkdtempSync(join(tmpdir(), "it's "));
  try {
    const runtime = join(data, "pata-runtime");
    const quoted = runtime.replace("'", "'\\''");
    const program = "/tmp/mount-A/pata-desktop";
    const [claude, codex, other] = clients({ root: data, resources: root, platform: "linux", program });
    expect(claude.text).toBe(`claude mcp add --scope user pata-desktop -- '${quoted}' '${join(data, "relay.cjs").replace("'", "'\\''")}' desktop`);
    expect(codex.text).toContain("codex mcp add pata-desktop -- '" + quoted + "'");
    expect(JSON.parse(other.text).mcpServers["pata-desktop"]).toEqual({
      command: runtime, args: [join(data, "relay.cjs"), "desktop"]
    });
    expect(readlinkSync(runtime)).toBe(program);
    const [next] = clients({ root: data, resources: root, platform: "linux", program: "/tmp/mount-B/pata-desktop" });
    expect(next.text).toBe(claude.text);
    expect(readlinkSync(runtime)).toBe("/tmp/mount-B/pata-desktop");
    expect(readFileSync(join(data, "relay.cjs"), "utf8")).toBe("code");
  } finally { rmSync(data, { recursive: true, force: true }); }
});
