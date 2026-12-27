const fs = require("node:fs");
const { join } = require("node:path");

// The AppImage mount changes on every launch. Keep the relay identity stable
// across mounts and updates. Point clients at the current tray runtime.
function connection({ root, resources, platform = process.platform, program = process.execPath }) {
  const packaged = join(resources, "relay.cjs");
  if (platform !== "linux") return { command: program, args: [packaged, "desktop"] };
  const relay = join(root, "relay.cjs");
  const code = fs.readFileSync(packaged);
  if (!fs.existsSync(relay) || !fs.readFileSync(relay).equals(code)) fs.writeFileSync(relay, code, { mode: 0o600 });
  const runtime = join(root, "pata-runtime");
  let current;
  try { current = fs.readlinkSync(runtime); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (current !== program) {
    const temp = runtime + "." + require("node:crypto").randomUUID();
    fs.symlinkSync(program, temp);
    fs.renameSync(temp, runtime);
  }
  return { command: runtime, args: [relay, "desktop"] };
}
const quote = (value, platform) => platform === "win32" ? '"' + value + '"' : "'" + value.replaceAll("'", "'\\''") + "'";

function clients(options) {
  const { platform = process.platform } = options;
  const { command, args } = connection(options);
  const [relay, channel] = args;
  const start = [quote(command, platform), quote(relay, platform), channel].join(" ");
  return [
    { name: "Claude Code", detail: "Execute no terminal e abra uma conversa nova.",
      text: "claude mcp add --scope user pata-desktop -- " + start },
    { name: "Codex", detail: "Execute no terminal e abra uma conversa nova.",
      text: "codex mcp add pata-desktop -- " + start },
    { name: "outro cliente MCP", detail: "Adicione à configuração de servidores MCP do cliente.",
      text: JSON.stringify({ mcpServers: { "pata-desktop": { command, args } } }, null, 2) },
  ];
}
module.exports = { clients };
