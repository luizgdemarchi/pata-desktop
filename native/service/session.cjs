const {spawn,execFile} = require("node:child_process");
const {join} = require("node:path");

// Keep the observer separate from the UI. The service must also pause when
// the computer sleeps while the webview is hidden.
function watchSession(pause) {
  let tick = Date.now(), child, closed = false, busy = false;
  const timer = setInterval(() => {
    const now = Date.now();
    if (now-tick > 4000 || now < tick) pause();
    tick = now;
    if (busy || process.platform === "win32") return;
    const mac = process.platform === "darwin";
    if (!mac && !process.env.XDG_SESSION_ID) return;
    busy = true;
    execFile(mac ? "/usr/sbin/ioreg" : "/usr/bin/loginctl",
      mac ? ["-n","Root","-d1"] : ["show-session",process.env.XDG_SESSION_ID,"-p","LockedHint","--value"],
      {timeout:1800}, (error,output) => {
        busy = false;
        if (!closed && (error || (mac ? /"CGSSessionScreenIsLocked"\s*=\s*Yes/.test(output) : output.trim()==="yes"))) pause();
      });
  },2000);
  if (process.platform === "win32") {
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      'Register-ObjectEvent ([Microsoft.Win32.SystemEvents]) SessionSwitch -Action { [Console]::WriteLine("pause") } | Out-Null',
      'Register-ObjectEvent ([Microsoft.Win32.SystemEvents]) PowerModeChanged -Action { [Console]::WriteLine("pause") } | Out-Null',
      'while (Get-Process -Id '+process.pid+' -ErrorAction SilentlyContinue) { Wait-Event -Timeout 1 | Out-Null }',
    ].join("\n");
    child = spawn(join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"),
      ["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true,stdio:["ignore","pipe","ignore"]});
    child.stdout.on("data",pause);
    child.on("error",()=>{if (!closed) pause();});
    child.on("exit",()=>{if (!closed) pause();});
  }
  return ()=>{closed=true;clearInterval(timer);child?.kill();};
}
module.exports = {watchSession};
