"use strict";
const fs = require("node:fs");
const {join, resolve, relative, isAbsolute} = require("node:path");
const {homedir} = require("node:os");
const {createInterface} = require("node:readline");
const resources = __dirname;
const root = join(homedir(), ".pata");
const {broker} = require("./desktop/broker.cjs");
const {createControls} = require("./desktop/tray-controls.cjs");
const {createDriver} = require("./desktop/driver.cjs");
const {createComputer} = require("./desktop/computer.cjs");
const {createDisplays} = require("./desktop/displays.cjs");
const {createDelta} = require("./desktop/feedback-delta.cjs");
const {clients} = require("./desktop/clients.cjs");
const {checkUpdates} = require("./desktop/check-updates.cjs");
const {version, pataAutoLocal} = require("./desktop/package.json");
const images = require("./images.cjs");
const autoLocal = pataAutoLocal === true;
const shortcut = process.argv[2] === "registered";
const send = packet => process.stdout.write(JSON.stringify(packet)+"\n");
let revision = 0, epoch = 0, serial = 0, panel, prompt, ready = false, closing = false;
let actions = [], control, settings, stopWatching;

function ask(options) {
  if (prompt || closing) return Promise.resolve({response:0,canceled:true});
  return new Promise(finish => {
    const id = ++serial;
    const timer = setTimeout(() => answer(id, false), 60000);
    prompt = {id, options, finish, timer};
    changed();
  });
}
function answer(id, yes, file) {
  if (!prompt || prompt.id !== id) return;
  const {finish, timer} = prompt;
  clearTimeout(timer);
  prompt = undefined;
  finish({response:yes ? 1 : 0,canceled:!yes,filePaths:[file]});
  changed();
}
const dialog = {
  showMessageBox: ask,
  showOpenDialog: options => ask({...options,message:"Caminho completo do executável .exe",file:true,buttons:["Cancelar","Adicionar"]}),
  showErrorBox: (title,message) => ask({title,message}),
};
function pause() {
  epoch++;
  if (prompt) answer(prompt.id,false);
  control.stop();
}
function peerItems(source) {
  const local = source === "local";
  const name = local ? "local" : "SSH";
  const key = source+"/desktop";
  const code = control.pending(source);
  const paired = control.paired(source);
  return [
    {label:"Parear cliente "+name+(code ? " · pedido recebido" : ""),enabled:settings.enabled(key),async click(){
      if (!code || code !== control.pending(source)) return ask({message:"Conecte o cliente e volte em até dois minutos."});
      const before = epoch;
      const result = await ask({message:"Parear cliente "+name+" · "+code+"?",detail:"Confira o código em "+join(root,"clients",source+"-codigo.txt")+
        (local && settings.continuous() ? "\nO acesso local será automático ao iniciar." : ""),buttons:["Cancelar","Parear"]});
      if (result.response && epoch === before && !control.approve(source,code)) await ask({message:"Pedido expirado."});
    }},
    {label:"Acesso "+name+(local && settings.continuous() ? " · até pausar" : " · 10 minutos"),
      type:"checkbox",checked:control.allowed(key),enabled:paired && settings.enabled(key),async click(){
        if (control.allowed(key)) return control.stop(key);
        const before = epoch;
        const mode = settings.hooks.mode();
        const result = await ask({message:"Permitir acesso "+name+"?",detail:mode === "assistant" ?
          "O cliente poderá observar sua tela." : "O cliente poderá ver sua tela e operar aplicativos com suas permissões.",
          buttons:["Cancelar","Permitir"]});
        if (result.response && epoch === before && mode === settings.hooks.mode()) control.allow(key);
      }},
    ...(paired ? [{label:"Revogar acesso "+name,click:()=>control.forget(source)}] : []),
  ];
}
function changed() {
  if (!ready || closing) return;
  actions = [];
  function describe(item) {
    const {click,submenu,...rest} = item;
    if (submenu) rest.submenu = submenu.map(describe);
    if (click && item.enabled !== false) rest.action = actions.push(click)-1;
    return rest;
  }
  const items = [
    {label:"Conectar um cliente",submenu:clients({root,resources,standalone:true}).map(({name,detail,text}) =>
      ({label:name,click:()=>ask({message:name,detail:detail+"\n\n"+text,copy:text})}))},
    ...peerItems("local"),...peerItems("remote"),...settings.items(),
    {label:"Histórico local",submenu:[...control.history().slice(-15).reverse().map(({time,event}) =>
      ({label:new Date(time).toLocaleString()+" · "+event,enabled:false})),{label:"Limpar histórico",click:()=>control.clear()}]},
    {label:"Verificar atualizações",async click(){
      const next = await checkUpdates({version,autoLocal});
      await ask(next ? {message:"Versão "+next.version+" disponível",detail:next.url,copy:next.url} : {message:"O Pata está atualizado."});
    }},
  ];
  send({revision:++revision,version,status:settings.status(),mode:settings.modeName(),shortcut,
    active:["local/desktop","remote/desktop"].some(control.allowed),items:items.map(describe),
    prompt:prompt && {id:prompt.id,...prompt.options},voice:panel?.state});
}
function openPanel(_host,phrases,cancel,stop,_resources,access) {
  const current = panel = {cancel,state:{status:"Preparando microfone…",phrases,access:access(),history:[]}};
  changed();
  return {
    update(status,question,answer,remember){
      if (panel !== current) return;
      const history = current.state.history;
      if (remember) history.unshift({question,answer});
      current.state = {status,question,answer,access:access(),history:history.slice(0,8),phrases};
      changed();
    },
    close(){if (panel === current) {panel = undefined;changed();}},
  };
}
function close() {
  if (closing) return;
  closing = true;
  ready = false;
  if (prompt) answer(prompt.id,false);
  stopWatching?.();
  control?.close();
  settings?.close();
  process.exit(0);
}
async function main() {
  const folder = join(resources,"driver");
  const driver = resolve(folder,fs.readFileSync(join(folder,"entry.txt"),"utf8").trim());
  const entry = relative(folder,driver);
  if (entry.startsWith("..") || isAbsolute(entry)) throw Error("Motor inválido");
  fs.accessSync(driver,fs.constants.X_OK);
  const displays = createDisplays(images);
  const frames = createDelta(images.nativeImage);
  settings = createControls({root,resources,electron:{...images,dialog},changed,autoLocal},{
    openPanel,feedback:{...frames,close:frames.reset,show:({background})=>{if (!background) send({activity:true});}},
  });
  control = broker({root,autoLocal,changed,hooks:settings.hooks,connect:()=>createComputer({
    displays,driver:createDriver({program:driver}),ownPid:process.ppid,
  })});
  settings.init(control,shortcut);
  await control.start();
  ready = true;
  changed();
  stopWatching = require("./session.cjs").watchSession(pause);
  const input = createInterface({input:process.stdin});
  input.on("close",close);
  input.on("line",async line=>{
    try {
      const event = JSON.parse(line);
      if (event.type === "quit") return close();
      if (event.type === "stop") return pause();
      if (event.type === "hide") {
        if (prompt) answer(prompt.id,false);
        panel?.cancel();
        return;
      }
      if (event.type === "answer") return answer(event.id,event.allow === true,event.file);
      if (event.type === "voiceEnd") return panel?.cancel();
      if (event.type === "action" && !prompt && event.revision === revision && Number.isInteger(event.action)) {
        await actions[event.action]?.();
        changed();
      }
    } catch {pause();dialog.showErrorBox("Pata","Não foi possível concluir. Acesso pausado.");}
  });
}
process.on("SIGTERM",close);
process.stdout.on("error",close);
main().catch(()=>{console.error("Falha ao iniciar o serviço do Pata.");close();});
