const {invoke} = window.__TAURI__.core;
const $ = selector => document.querySelector(selector);
const dialog = $("dialog");
let revision = 0, promptId;
function send(type, data = {}) {
  return invoke("dispatch",{event:{type,...data}});
}
function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}
function draw(items, version, expanded) {
  return items.map(item => {
    if (item.type === "separator") return element("hr");
    if (item.submenu) {
      const group = element("details");
      group.open = expanded.has(item.label);
      group.append(element("summary",item.label));
      if (item.enabled !== false) group.append(...draw(item.submenu,version,expanded));
      return group;
    }
    const button = element("button", item.label);
    if (item.type) button.setAttribute("aria-pressed",String(!!item.checked));
    button.disabled = item.action == null;
    button.onclick = () => send("action",{revision:version,action:item.action});
    return button;
  });
}
function answer(allow) {
  const id = promptId;
  dialog.close();
  send("answer",{id,allow,file:$("input").value});
}
dialog.oncancel = event => {event.preventDefault();answer(false);};
$("#no").onclick = () => answer(false);
$("#yes").onclick = () => answer(true);
$("#stop").onclick = () => send("stop");
$("#quit").onclick = () => send("quit");
function showPrompt(request) {
  if (promptId === request?.id) return;
  promptId = request?.id;
  dialog.close();
  $("input").value = "";
  if (!request) return;
  $("h2").textContent = request.message || request.title;
  $("dialog p").textContent = request.detail || "";
  $("input").hidden = !request.file;
  $("#no").textContent = request.buttons?.[0] || "Fechar";
  $("#yes").hidden = !request.buttons?.[1];
  $("#yes").textContent = request.buttons?.[1] || "";
  $("#copy").hidden = !request.copy;
  $("#copy").onclick = async () => {
    await navigator.clipboard.writeText(request.copy);
    if (request.id === promptId) answer(false);
  };
  dialog.showModal();
  $("#no").focus();
}
function render(state) {
  revision = state.revision;
  $("#version").textContent = state.version;
  $("#status").classList.toggle("active",state.active);
  $("h1").textContent = state.status;
  $("#status p").textContent = "Modo "+state.mode+" · "+(state.shortcut ? "Parar com Ctrl ou ⌘ + Shift + F12" : "Atalho indisponível");
  const voice = $("#voice");
  voice.hidden = !state.voice;
  voice.replaceChildren();
  if (state.voice) {
    const {status,question,answer,access,history,phrases} = state.voice;
    const cancel = element("button","Encerrar voz");
    cancel.onclick = () => send("voiceEnd");
    voice.append(element("h2",status),element("p",question),element("p",answer),element("small",access),cancel);
    const more = element("details");
    more.append(element("summary","Histórico e comandos"),element("p",phrases.join(" · ")));
    for (const turn of history) more.append(element("p",turn.question+"\n"+turn.answer));
    voice.append(more);
  }
  const expanded = new Set([...document.querySelectorAll("nav details[open] summary")].map(s=>s.textContent));
  $("nav").replaceChildren(...draw(state.items,revision,expanded));
  showPrompt(state.prompt);
}
function setUnavailable() {
  dialog.close();
  $("h1").textContent = "Serviço indisponível";
  $("nav").replaceChildren();
  revision = 0;
  promptId = undefined;
}
async function init() {
  try {
    const {listen} = window.__TAURI__.event;
    await listen("pata://state", ({payload}) => {
      if (payload && payload.revision > revision) render(payload);
    });
    await listen("pata://unavailable", setUnavailable);
    const initial = await invoke("state",{revision});
    if (initial && initial.revision > revision) render(initial);
  } catch {
    setUnavailable();
  }
}
init();
