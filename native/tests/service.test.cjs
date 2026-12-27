const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawn} = require("node:child_process");
const fs = require("node:fs");
const {join} = require("node:path");
const {tmpdir} = require("node:os");
const {createInterface} = require("node:readline");
const {once} = require("node:events");
const runtime = join(__dirname,"../desktop/runtime");
const {nativeImage} = require("../service/images.cjs");
const {redact} = require("../../desktop/privacy.cjs");
const {createDelta} = require("../../desktop/feedback-delta.cjs");

test("PNG masks and incremental captures share filtered pixels",()=>{
  const image = nativeImage.createFromBitmap(Buffer.alloc(400,255),{width:10,height:10});
  const original = {notes:[],details:"private",image:{mimeType:"image/png",data:image.toPNG().toString("base64")}};
  const result = redact(original,{nativeImage,regions:[{x:0,y:0,width:50,height:100}]});
  assert.equal(result.details,undefined);
  const pixels = nativeImage.createFromBuffer(Buffer.from(result.image.data,"base64")).toBitmap();
  assert.deepEqual([...pixels.subarray(0,4)],[0,0,0,255]);
  assert.deepEqual([...pixels.subarray(20,24)],[255,255,255,255]);
  const frames = createDelta(nativeImage), session = {};
  assert.ok(frames.delta(result,session).image);
  assert.equal(frames.delta(result,session).image,undefined);
  assert.ok(frames.delta(result,{}).image);
  frames.reset();
});

test("bundled service revokes a pending grant and stops on host disconnect",{timeout:20000},async t=>{
  const home = fs.mkdtempSync(join(tmpdir(),"pata-host-"));
  const root = join(home,".pata");
  fs.mkdirSync(root);
  fs.writeFileSync(join(root,"trusted-local.pub"),"test-key");
  const node=join(runtime,process.platform==="win32"?"node.exe":"node");
  const proc=spawn(node,[join(runtime,"start.cjs"),"registered"],{env:{...process.env,HOME:home,USERPROFILE:home,XDG_SESSION_ID:""},stdio:["pipe","pipe","inherit"]});
  const exit = once(proc,"exit");
  t.after(()=>{proc.kill();fs.rmSync(home,{recursive:true,force:true});});
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  async function until(condition) {
    for (;;) {
      const {value,done}=await lines.next();
      assert.equal(done,false);
      const packet=JSON.parse(value);
      if (condition(packet)) return packet;
    }
  }
  const send = event => proc.stdin.write(JSON.stringify(event)+"\n");
  const first=await until(s=>s.revision);
  assert.equal(first.shortcut,true);
  assert.ok(fs.existsSync(join(root,"session.json")));
  const access = first.items.find(i=>i.label.startsWith("Acesso local"));
  assert.ok(Number.isInteger(access.action));
  send({type:"action",revision:first.revision,action:access.action});
  const pending=await until(s=>s.prompt);
  send({type:"stop"});
  await until(s=>!s.prompt && !s.active);
  send({type:"answer",id:pending.prompt.id,allow:true});
  send({type:"stop"});
  assert.equal((await until(s=>s.revision)).active,false);
  proc.stdin.end();
  assert.equal((await exit)[0],0);
  assert.equal(fs.existsSync(join(root,"session.json")),false);
});
