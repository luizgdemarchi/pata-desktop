import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {chmodSync, closeSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, writeFileSync, writeSync} from "node:fs";
import {join} from "node:path";

// Official AppImage type 2 launcher. Use the webview and GTK installed by
// the distribution, without rewriting the bundled Node or Cua executables.
const launchers = {
  x64:["x86_64","2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d"],
  arm64:["aarch64","00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444"],
};

export async function appImage({desktop,app,runtime,version}) {
  const [cpu,hash] = launchers[process.arch];
  const response = await fetch("https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-"+cpu,
    {signal:AbortSignal.timeout(120000)});
  if (!response.ok) throw Error("Runtime AppImage indisponível: "+response.status);
  const launcher = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(launcher).digest("hex") !== hash) throw Error("Runtime AppImage inválido");
  const dist = join(desktop,"dist");
  mkdirSync(dist,{recursive:true});
  const tmp = mkdtempSync(join(dist,".appimage-"));
  try {
    const dir = join(tmp,"AppDir");
    const binary = join(dir,"usr","bin");
    mkdirSync(binary,{recursive:true});
    copyFileSync(join(app,"target","release","pata-desktop"),join(binary,"pata-desktop"));
    cpSync(runtime,join(binary,"runtime"),{recursive:true});
    copyFileSync(join(desktop,"build","linux","256x256.png"),join(dir,"pata-desktop.png"));
    writeFileSync(join(dir,"pata-desktop.desktop"),[
      "[Desktop Entry]","Type=Application","Name=Pata Desktop","Exec=pata-desktop",
      "Icon=pata-desktop","Categories=Utility;","Terminal=false",""
    ].join("\n"));
    writeFileSync(join(dir,"AppRun"),'#!/bin/sh\nexec "$(dirname "$0")/usr/bin/pata-desktop" "$@"\n',{mode:0o755});
    const image = join(tmp,"pata.AppImage");
    execFileSync("mksquashfs",[dir,image,"-noappend","-all-root","-comp","xz","-offset",String(launcher.length)],{stdio:"inherit"});
    const fd = openSync(image,"r+");
    try {
      if (writeSync(fd,launcher,0,launcher.length,0)!==launcher.length) throw Error("Gravação incompleta");
    } finally {closeSync(fd);}
    chmodSync(image,0o755);
    renameSync(image,join(dist,"Pata-"+version+"-Linux-"+process.arch+".AppImage"));
  } finally {rmSync(tmp,{recursive:true,force:true});}
}
