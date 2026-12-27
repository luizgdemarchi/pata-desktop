// Starts the packaged application with an already paired client and speaks MCP
// through the relay that ships with it. Only for disposable CI machines.
const { spawn } = require("node:child_process");
const { createHash, generateKeyPairSync } = require("node:crypto");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");

assert.equal(process.env.GITHUB_ACTIONS, "true", "Este teste usa o mouse e o teclado. Rode apenas no CI.");

function installation(auto) {
  const {cpSync,globSync} = require("node:fs");
  const windows = process.platform === "win32";
  const original = windows ? "desktop/dist/installed" : "squashfs-root";
  let directory = resolve(original);
  if (auto) {
    directory = mkdtempSync(join(tmpdir(),"pata-app-"));
    cpSync(original,directory,{recursive:true,verbatimSymlinks:true});
  }
  const program = join(directory,windows ? "pata-desktop.exe" : "AppRun");
  const [entry] = globSync("**/runtime/start.cjs",{cwd:directory});
  assert.ok(entry && existsSync(program),"Aplicativo Tauri ausente");
  const resources = resolve(directory,entry,"..");
  const node = join(resources,windows ? "node.exe" : "node");
  for (const asset of ["driver/entry.txt","relay.cjs","desktop/broker.cjs","desktop/pairing.cjs"])
    assert.ok(readFileSync(join(resources,asset)).length,"Recurso ausente: "+asset);
  assert.ok(existsSync(node));
  const manifest = join(resources,"desktop/package.json");
  if (auto) writeFileSync(manifest,JSON.stringify({...JSON.parse(readFileSync(manifest)),pataAutoLocal:true}));
  return {program,resources,node};
}

async function open({ auto }) {
  const {program,resources,node} = installation(auto);
  // Windows applications read the real profile, so only Linux gets another home.
  const home = process.platform === "win32" ? homedir() : mkdtempSync(join(tmpdir(), "pata-home-"));
  const root = join(home, ".pata");
  mkdirSync(root, { mode: 0o700 }); // Never replace an existing profile.
  mkdirSync(join(root, "clients"), { recursive: true, mode: 0o700 });
  // Exercise the stable Linux runtime link and the actual tray command.
  const config = require("../../desktop/clients.cjs").clients({ root, resources, program:node, standalone:true })[2];
  const server = JSON.parse(config.text).mcpServers["pata-desktop"];
  const relay = server.args[0];
  const keys = generateKeyPairSync("ed25519");
  const id = createHash("sha256").update(realpathSync(relay)).digest("hex");
  writeFileSync(join(root, "clients", "local-" + id + ".pem"), keys.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(join(root, "trusted-local.pub"), keys.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
  const env = { ...process.env, HOME: home, SSH_CONNECTION: "" };
  const app = spawn(program, [], { env, stdio: "inherit" });
  for (let i = 0; i < 200 && !existsSync(join(root, "session.json")); i++) {
    assert.equal(app.exitCode, null, "O aplicativo fechou ao iniciar");
    await delay(150);
  }
  // The installed executable runs the relay. No Node.js from the machine.
  const client = spawn(server.command, server.args, { env: { ...env, ...server.env }, stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map();
  let next = 0;
  createInterface({ input: client.stdout }).on("line", line => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  function request(method, params) {
    const id = ++next;
    client.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return Promise.race([new Promise(done => waiting.set(id, done)),
      delay(90000, undefined, { ref: false }).then(() => { throw Error("Sem resposta de " + method + " " + (params?.name ?? "")); })]);
  }
  const hello = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pata-ci", version: "1" } });
  assert.match(hello.result.instructions, /segundo plano/);
  client.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  // Flattens a tool result into what an agent reads.
  async function call(name, args = {}) {
    const { result, error } = await request("tools/call", { name, arguments: args });
    if (error) return { code: String(error.code), text: error.message };
    const text = result.content.filter(item => item.type === "text").map(item => item.text).join("\n");
    const image = result.content.find(item => item.type === "image");
    return { text, image, code: /^\[([A-Z_]+)\]/.exec(text)?.[1], view: Number(/^view (\d+)/m.exec(text)?.[1]) || undefined };
  }
  return { request, call, app, root, async close() {
    client.kill();
    app.kill();
    await delay(1000);
  } };
}
module.exports = { open, delay, assert };
