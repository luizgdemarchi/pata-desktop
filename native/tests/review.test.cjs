const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

test("review requires an explicit answer for each stage and clears expired previews", async () => {
  const elements = {};
  const answers = [];
  let poll, enable, request, escape;
  const document = {
    querySelector(name) {
      return elements[name] ??= {
        focus() {},
        replaceChildren() { this.textContent = ""; }
      };
    },
    addEventListener(_, callback) { escape = callback; }
  };
  async function invoke(command, args) {
    if (command === "pending") return request;
    assert.equal(command, "decide");
    answers.push([args.id, args.allow]);
  }
  runInNewContext(readFileSync(join(__dirname, "../app/ui/review.js"), "utf8"), {
    window: { __TAURI__: { core: { invoke } } },
    document,
    setTimeout(callback, delay) {
      if (delay === 400) poll = callback;
      else enable = callback;
    }
  });
  await new Promise(resolve => setImmediate(resolve));
  request = { id: 1, preview: { type: "request", window: null } };
  await poll();
  assert.equal(elements["#allow"].disabled, true);
  enable();
  await elements["#allow"].onclick();
  request = { id: 2, preview: { type: "text", text: "Editor" } };
  await poll();
  assert.equal(elements.main.textContent, "Editor");
  assert.deepEqual(answers, [[1, true]]);
  escape({ key: "Escape" });
  assert.deepEqual(answers, [[1, true], [2, false]]);
  assert.equal(elements.main.textContent, "");
  request = { id: 3, preview: { type: "text", text: "Privado" } };
  await poll();
  request = {};
  await poll();
  assert.equal(elements.main.textContent, "");
  assert.equal(elements.footer.hidden, true);
  assert.equal(answers.length, 2);
});
