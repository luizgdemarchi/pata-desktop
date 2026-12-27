import { accessSync, chmodSync, copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../",import.meta.url));
const app = join(root,"native","desktop");
const service = join(root,"native","service");
const desktop = join(root,"desktop");
const runtime = join(app,"runtime");
const win = process.platform === "win32";
const driver = join(desktop,"driver");
const entry = readFileSync(join(driver,"entry.txt"),"utf8").trim();
if (!entry || !resolve(driver,entry).startsWith(driver+ (win ? "\\" : "/"))) throw Error("Motor inválido");
accessSync(join(driver,entry));
accessSync(join(service,"node_modules","pngjs"));
const pkg = JSON.parse(readFileSync(join(desktop,"package.json")));
const version = process.env.PATA_VERSION || pkg.version;
if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version)) throw Error("Versão inválida");
rmSync(runtime,{recursive:true,force:true});
mkdirSync(join(runtime,"desktop"),{recursive:true});
for (const name of readdirSync(desktop)) {
  if (name.endsWith(".cjs") && !["live-panel.cjs","panel-preload.cjs","probe.cjs"].includes(name))
    copyFileSync(join(desktop,name),join(runtime,"desktop",name));
}
writeFileSync(join(runtime,"desktop","package.json"),JSON.stringify({
  version,pataAutoLocal:win && process.env.COMMUNITY==="true",
}));
for (const name of readdirSync(service)) {
  if (name.endsWith(".cjs") || name==="node_modules")
    cpSync(join(service,name),join(runtime,name),{recursive:true,dereference:true});
}
cpSync(driver,join(runtime,"driver"),{recursive:true});
copyFileSync(join(root,"integrations","texugueiro","relay.cjs"),join(runtime,"relay.cjs"));
const node = join(runtime,win?"node.exe":"node");
copyFileSync(process.execPath,node);
chmodSync(node,0o755);
if(process.argv.includes("--stage")) process.exit(0);
const dev = process.argv.includes("--dev");
const bundle = {win32:"nsis",linux:"appimage",darwin:"app"}[process.platform];
const config = {version};
if (!process.env.APPLE_CERTIFICATE) {
  delete process.env.APPLE_CERTIFICATE;
  delete process.env.APPLE_CERTIFICATE_PASSWORD;
  if (process.platform === "darwin") config.bundle = {macOS:{signingIdentity:"-"}};
}
if (win && process.env.PATA_THUMBPRINT) config.bundle = {windows:{
  certificateThumbprint:process.env.PATA_THUMBPRINT, digestAlgorithm:"sha256", timestampUrl:"http://timestamp.digicert.com",
}};
const args = dev ? ["dev","--no-watch"] : bundle === "appimage" ? ["build","--no-bundle"] : ["build","--bundles",bundle];
execFileSync(process.execPath,[join(root,"node_modules","@tauri-apps","cli","tauri.js"),...args,
  "--config",JSON.stringify(config)],{cwd:app,stdio:"inherit"});
if (!dev) {
  if (bundle === "appimage") {
    const {appImage} = await import("./appimage.mjs");
    await appImage({desktop,app,runtime,version});
    process.exit(0);
  }
  if (bundle === "app") {
    const product = join(app,"target","release","bundle","macos","pata-desktop.app");
    if (!process.env.APPLE_CERTIFICATE) {
      execFileSync("codesign",["--force","--deep","--sign","-",product],{stdio:"inherit"});
    }
    execFileSync("codesign",["--verify","--strict","--deep",product],{stdio:"inherit"});
    mkdirSync(join(desktop,"dist"),{recursive:true});
    const file = join(desktop,"dist","Pata-"+version+"-macOS-"+process.arch+".dmg");
    execFileSync("hdiutil",["create","-ov","-volname","pata-desktop","-srcfolder",product,"-format","UDZO",file],{stdio:"inherit"});
    process.exit(0);
  }
  const directory = join(app,"target","release","bundle",bundle);
  const extension = {win32:"exe",linux:"AppImage",darwin:"dmg"}[process.platform];
  const files = readdirSync(directory).filter(f=>f.endsWith("."+extension));
  if (files.length!==1) throw Error("Confira os instaladores em "+directory);
  const os = {win32:"Windows",linux:"Linux",darwin:"macOS"}[process.platform];
  mkdirSync(join(desktop,"dist"),{recursive:true});
  copyFileSync(join(directory,files[0]),join(desktop,"dist","Pata-"+version+"-"+os+"-"+process.arch+"."+extension));
}
