import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {accessSync, chmodSync, constants, copyFileSync, cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

// Official AppImage type 2 launcher. Use the webview and GTK installed by
// the distribution, without rewriting the bundled Node or Cua executables.
const launchers = {
  x64:["x86_64","2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d",
    "ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0"],
  arm64:["aarch64","00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444",
    "f0837e7448a0c1e4e650a93bb3e85802546e60654ef287576f46c71c126a9158"],
};

async function verified(url,hash) {
  const response = await fetch(url,{signal:AbortSignal.timeout(120000)});
  if (!response.ok) throw Error("Componente AppImage indisponível: "+response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Componente AppImage inválido");
  return bytes;
}

export async function appImage({desktop,app,runtime,version}) {
  const [cpu,hash,toolHash] = launchers[process.arch];
  const [launcher,tool] = await Promise.all([
    verified("https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-"+cpu,hash),
    verified("https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-"+cpu+".AppImage",toolHash),
  ]);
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
    const executable = join(tmp,"appimagetool");
    const stub = join(tmp,"runtime");
    writeFileSync(executable,tool,{mode:0o755});
    writeFileSync(stub,launcher,{mode:0o755});
    execFileSync(executable,["--appimage-extract-and-run","--no-appstream","--runtime-file",stub,dir,image],
      {stdio:"inherit",env:{...process.env,ARCH:cpu}});
    chmodSync(image,0o755);
    execFileSync(image,["--appimage-extract"],{cwd:tmp,stdio:["ignore","ignore","inherit"]});
    for (const file of ["AppRun","usr/bin/pata-desktop","usr/bin/runtime/node"]) {
      accessSync(join(tmp,"squashfs-root",file),constants.X_OK);
    }
    renameSync(image,join(dist,"Pata-"+version+"-Linux-"+process.arch+".AppImage"));
  } finally {rmSync(tmp,{recursive:true,force:true});}
}
