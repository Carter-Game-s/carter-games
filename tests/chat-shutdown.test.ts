// @vitest-environment node
import { expect, it } from "vitest";
import { spawn } from "node:child_process";
import path from "node:path";

it("drains an open player stream on SIGTERM without waiting for its four-minute lifetime", async () => {
  const script = `
    import {session,subscribe,connected} from ${JSON.stringify(path.resolve("src/lib/player-chat/server.ts"))};
    process.env.PLAYER_CHAT_DB=":memory:";
    const user=session("");
    const response=subscribe(user,new Request("http://localhost/api/player-chat"));
    const reader=response.body.getReader();
    console.log("ready");
    for(;;){const {done}=await reader.read();if(done)break;}
    if(connected()!==0)throw new Error("Connection was not removed");
    if(subscribe(user,new Request("http://localhost/api/player-chat")).status!==503)
      throw new Error("New stream accepted during shutdown");
    console.log("drained");
  `;
  const child = spawn("bun", ["--eval", script], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "",
    errors = "",
    signaled = false;
  child.stdout.on("data", (chunk) => {
    output += chunk;
    if (output.includes("ready") && !signaled) {
      signaled = true;
      child.kill("SIGTERM");
    }
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const result = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Shutdown timed out. " + errors));
    }, 5000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  expect(result, errors).toBe(0);
  expect(output).toContain("drained");
}, 10000);

it("leaves normal signal termination intact when no chat stream was opened", async () => {
  const script = `await import(${JSON.stringify(path.resolve("src/lib/player-chat/server.ts"))});console.log("idle");setInterval(()=>{},1000);`;
  const child = spawn("bun", ["--eval", script], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    if (String(chunk).includes("idle")) child.kill("SIGTERM");
  });
  const result = await new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Import-only process ignored SIGTERM"));
    }, 5000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
  expect(result.signal === "SIGTERM" || result.code === 143).toBe(true);
}, 10000);
