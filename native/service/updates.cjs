const {spawn} = require("node:child_process");
const {tmpdir} = require("node:os");
const {checkUpdates} = require("./desktop/check-updates.cjs");
const {install} = require("./desktop/install-update.cjs");

function launch(file, args = []) {
  return new Promise((resolve,reject)=>{
    const child = spawn(file,args,{stdio:"ignore",detached:true,shell:false});
    child.once("error",reject);
    child.once("spawn",()=>{child.unref();resolve();});
  });
}
function updates({version,autoLocal,ask,pause,close,changed}) {
  let label;
  return () => ({label:label || "Verificar atualizações",enabled:!label,async click(){
    if (label) return;
    label="Verificando…";
    changed();
    try {
      const next = await checkUpdates({version,autoLocal});
      if (!next) return await ask({message:"O Pata está atualizado."});
      if (next.manualOnly || (process.platform==="linux" && !process.env.APPIMAGE))
        return await ask({message:"Versão "+next.version+" disponível",detail:next.url,copy:next.url});
      pause();
      const choice = await ask({message:"Instalar a versão "+next.version+"?",
        detail:"O Pata vai conferir o arquivo, encerrar a sessão e abrir a atualização.",
        buttons:["Cancelar","Baixar e instalar"]});
      if (!choice.response) return;
      let relaunch;
      const app = {
        getPath:()=>tmpdir(),
        relaunch:({execPath})=>{relaunch=execPath;},
        quit(){
          if (!relaunch) return close();
          // Let the current single-instance host finish before restarting.
          const child=spawn(process.execPath,["-e",
            'setTimeout(()=>require("node:child_process").spawn(process.argv[1],[],{detached:true,stdio:"ignore"}).unref(),2000)',
            relaunch],{detached:true,stdio:"ignore"});
          child.unref();
          close();
        },
      };
      await install(next,{app,shell:{openPath:file=>process.platform==="darwin" ? launch("/usr/bin/open",[file]) : launch(file)},
        progress(percent){label="Baixando · "+percent+"%";changed();}});
    } catch {
      await ask({message:"Não foi possível conferir ou instalar a atualização."});
    } finally {label=undefined;changed();}
  }});
}
module.exports={updates};
