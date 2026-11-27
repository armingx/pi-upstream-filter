"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const piDir = process.env.PI_TEST_PACKAGE_DIR;
const {createJiti} = piDir ? require(require.resolve("jiti", {paths: [piDir]})) : require("jiti");

for (const source of ["PI_CODING_AGENT_DIR", "HOME", "USERPROFILE"]) {
  test(`${source}：按当前平台路径读取配置、保存开关和写入日志`, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-filter-config-path-"));
    const keys = ["PI_CODING_AGENT_DIR", "HOME", "USERPROFILE", "PI_FILTER_DEBUG"];
    const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    t.after(() => {
      for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      assert.match(path.basename(root), /^pi-filter-config-path-/);
      fs.rmSync(root, {recursive: true, force: true});
    });

    delete process.env.PI_CODING_AGENT_DIR;
    delete process.env.USERPROFILE;
    process.env.HOME = path.join(root, "home");
    process.env.PI_FILTER_DEBUG = "1";
    let agentDir;
    if (source === "PI_CODING_AGENT_DIR") {
      agentDir = path.join(root, "custom-agent");
      process.env.PI_CODING_AGENT_DIR = agentDir;
    } else if (source === "USERPROFILE") {
      process.env.USERPROFILE = path.join(root, "profile");
      agentDir = path.join(process.env.USERPROFILE, ".pi", "agent");
    } else {
      agentDir = path.join(process.env.HOME, ".pi", "agent");
    }
    fs.mkdirSync(agentDir, {recursive: true});
    const configFile = path.join(agentDir, "pi-upstream-filter.json");
    fs.writeFileSync(configFile, JSON.stringify({responses: false, anthropic: false, sticky: false}));

    const factory = await createJiti(__filename, {moduleCache: false, fsCache: false})
      .import(path.resolve(__dirname, "../index.ts"), {default: true});
    const handlers = new Map();
    const commands = new Map();
    const notices = [];
    const ctx = {
      model: {baseUrl: "https://agentrouter.org/v1", provider: "test", id: "test", api: "openai-responses"},
      ui: {notify: message => notices.push(message)},
      hasPendingMessages: () => false,
      isIdle: () => true,
    };
    await factory({
      on: (name, handler) => {handlers.set(name, handler); return () => {};},
      registerCommand: (name, command) => commands.set(name, command),
      sendUserMessage: () => assert.fail("路径验证不得发送用户消息"),
    });

    await commands.get("filter").handler("", ctx);
    assert.match(notices.at(-1), /responses=off\s+anthropic=off/);
    assert.match(notices.at(-1), /sticky）：off/);
    await commands.get("filter").handler("responses on", ctx);
    assert.deepEqual(JSON.parse(fs.readFileSync(configFile, "utf8")), {
      responses: true, anthropic: false, sticky: false,
    });
    const result = await handlers.get("before_provider_request")({payload: {input: []}}, ctx);
    assert.equal(result, undefined);
    const logFile = path.join(agentDir, "pi-upstream-filter.log");
    const records = fs.readFileSync(logFile, "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.equal(records.at(-1).action, "pass");
    assert.deepEqual(fs.readdirSync(agentDir).sort(), ["pi-upstream-filter.json", "pi-upstream-filter.log"]);
  });
}
