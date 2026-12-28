const { tools, operatingRules, validate } = require("./tools.cjs");
const { compose } = require("./privacy.cjs");

const allowed = new Set(["list_windows", "screenshot", "open_app", "click", "type_text", "set_value", "scroll"]);
const catalog = tools.filter(t => allowed.has(t.name)).map(({ name, inputSchema }) =>
  [name, Object.keys(inputSchema.properties).filter(k => k !== "foreground" && k !== "display"), inputSchema.required]);
const system = [
  operatingRules,
  "Responda em JSON com uma ação por vez: {\"name\":\"screenshot\",\"args\":{\"window\":1}}.",
  "Ferramentas [nome, parâmetros, obrigatórios]: " + JSON.stringify(catalog),
  "click exige element ou x e y. open_app exige name ou url. Nunca use foreground.",
  "Ao verificar o resultado use {\"name\":\"done\",\"summary\":\"resultado observado\"}.",
  "Em dúvida ou antes de ações sensíveis use {\"name\":\"stop\",\"summary\":\"motivo\"}.",
].join("\n");

async function api(path, signal, body) {
  const response = await fetch("http://127.0.0.1:11434/api/" + path, {
    signal, redirect: "error", method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("Ollama");
  return response.json();
}

const validModel = name => typeof name === "string" && /^[\w.][\w.:/-]{0,199}$/.test(name) && !/cloud/i.test(name);
async function visionModels(signal, selected = "", first = false) {
  const { models } = await api("tags", signal);
  const result = [];
  for (const { name } of models) {
    if (!validModel(name) || (selected && selected !== name)) continue;
    try {
      const info = await api("show", signal, { model: name });
      if (info.remote_model || info.remote_host || !info.capabilities?.includes("vision")) continue;
      result.push(name);
      if (first) break;
    } catch { signal.throwIfAborted(); }
  }
  return result;
}

async function runTask(goal, selected, signal, execute) {
  const history = [];
  const stop = reason => ({ error: "TASK_STOPPED", notes: [reason,
    history.length ? "Confira o estado antes de continuar. Etapas iniciadas: " + history.map(step => step.name).join(", ") : "Nenhuma ação iniciada."] });
  try {
    const [model] = await visionModels(signal, selected, true);
    if (!model) return stop("Modelo visual local indisponível. Use as ferramentas individuais.");
    let observation = {};
    for (let step = 0; step < 12; step++) {
      signal.throwIfAborted();
      const { message } = await api("chat", signal, {
        model, stream: false, format: "json", options: { temperature: 0, num_predict: 1024 },
        messages: [{ role: "system", content: system },
          { role: "user", content: JSON.stringify({ goal, history, screen: observation.text }), images: observation.images }],
      });
      signal.throwIfAborted();
      const { name, args = {}, summary } = JSON.parse(message.content);
      if (["done", "stop"].includes(name) && typeof summary === "string" && summary.trim()) {
        if (name === "stop") return stop(summary.slice(0, 2000));
        if (!observation.images) return stop("Resultado sem confirmação visual.");
        return { notes: [model + " · " + summary.slice(0, 2000)] };
      }
      if (!allowed.has(name) || validate(name, args) || args.foreground || args.display ||
          (args.view !== undefined && args.view !== observation.view))
        return stop("Ação inválida ou requer intervenção.");
      history.push({ name, args });
      const reply = await execute({ name, args });
      if (!reply || reply.error) return stop("Etapa interrompida: " + name);
      const { content } = compose(reply);
      observation = { view: reply.view, text: content.find(c => c.type === "text")?.text?.slice(0, 16000),
        images: reply.image ? [reply.image.data] : undefined };
    }
    return stop("Limite de etapas atingido.");
  } catch {
    return stop(signal.aborted ? "Tarefa cancelada ou tempo esgotado." :
      "Ollama local indisponível ou resposta inválida. Use as ferramentas individuais.");
  }
}
module.exports = { validModel, visionModels, runTask };
