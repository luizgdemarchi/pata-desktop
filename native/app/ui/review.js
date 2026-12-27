const {invoke} = window.__TAURI__.core;
const select = selector => document.querySelector(selector);
const main = select("main");
const footer = select("footer");
const allow = select("#allow");
let seen = 0;

function clear() {
  seen = 0;
  main.replaceChildren();
  footer.hidden = true;
  select("h1").textContent = "Aguardando o cliente MCP";
  select("p").textContent = "Feche a janela para encerrar a sessão.";
}

function enableAfterReview(id) {
  setTimeout(() => { if (seen === id) allow.disabled = false; }, 750);
}

function show({id, preview}) {
  clear();
  seen = id;
  const local = preview.type === "request";
  select("h1").textContent = local
    ? (preview.window == null ? "Listar aplicativos abertos?" : "Capturar a janela " + preview.window + "?")
    : "Enviar este conteúdo ao cliente MCP?";
  select("p").textContent = local
    ? "A prévia fica neste computador até você autorizar o envio."
    : "Confira os dados privados. O cliente que abriu o Pata receberá somente o conteúdo abaixo.";
  allow.textContent = local ? "Gerar prévia" : "Enviar uma vez";
  footer.hidden = false;
  allow.disabled = true;
  if (preview.type === "image") {
    const img = document.createElement("img");
    img.onload = () => { if (seen === id) enableAfterReview(id); };
    img.onclick = () => img.classList.toggle("full");
    img.src = "data:image/png;base64," + preview.data;
    main.append(img);
  } else {
    main.textContent = preview.text || "";
    enableAfterReview(id);
  }
  select("#deny").focus();
}

async function answer(allow) {
  const id = seen;
  clear();
  await invoke("decide", {id,allow});
}
select("#deny").onclick = () => answer(false);
allow.onclick = () => answer(true);
document.addEventListener("keydown", e => {
  if (seen && e.key === "Escape") answer(false);
});

async function poll() {
  const previous = seen;
  try {
    const request = await invoke("pending", {seen});
    if (previous === seen && request) {
      if (request.id) show(request);
      else clear();
    }
  } catch { clear(); }
  setTimeout(poll, 400);
}
poll();
