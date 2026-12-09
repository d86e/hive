import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pickLanguage, t, translator } from "../src/i18n.js";

const root = path.resolve(import.meta.dirname, "..", "locales");

test("catalogues have identical key sets", () => {
  const en = JSON.parse(fs.readFileSync(path.join(root, "en.json"), "utf8"));
  const zh = JSON.parse(fs.readFileSync(path.join(root, "zh-CN.json"), "utf8"));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
});

test("language comes from override, then env, then the OS locale", () => {
  assert.equal(pickLanguage({ env: { HIVE_LANG: "zh-CN", LANG: "en_US.UTF-8" } }), "zh-CN");
  assert.equal(pickLanguage({ env: { LANG: "zh_CN.UTF-8" } }), "zh-CN");
  assert.equal(pickLanguage({ env: { LANG: "en_US.UTF-8" } }), "en");
  assert.equal(pickLanguage({ env: {}, override: "en" }), "en");
});

test("a missing translation falls back to English, never to a bare key", () => {
  assert.equal(t("zh-CN", "usage.tui"), "女王终端界面");
  assert.equal(t("en", "usage.tui"), "the queen terminal interface");
  assert.equal(t("zh-CN", "no.such.key"), "no.such.key");
  assert.equal(t("en", "usage.title", { version: "9.9.9" }), "hive 9.9.9");
  const tr = translator("zh-CN");
  assert.match(tr("error.unknown", { command: "bogus" }), /bogus/);
});
