import fs from "node:fs";
import path from "node:path";

/**
 * The router's own text: usage, errors, init/doctor lines.
 *
 * Machine tokens stay English (command names, flags, JSON keys, event kinds,
 * task states); only sentences the user reads are translated. A missing key
 * falls back to English, so a half-translated catalogue never breaks output.
 */

const FALLBACK = "en";
const SUPPORTED = ["en", "zh-CN"];

/** Explicit language first, then the OS locale; English otherwise. */
export function pickLanguage({ env = process.env, override } = {}) {
  const explicit = override || env.HIVE_LANG;
  if (explicit) return /^zh/i.test(explicit) ? "zh-CN" : "en";
  const system = env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
  return /^zh/i.test(system) ? "zh-CN" : "en";
}

const cache = new Map();

function catalogue(lang) {
  if (cache.has(lang)) return cache.get(lang);
  let values = {};
  try {
    const file = path.join(import.meta.dirname, "..", "locales", lang + ".json");
    values = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    values = {};
  }
  cache.set(lang, values);
  return values;
}

/** Translate one key; {name} placeholders are filled from vars. */
export function t(lang, key, vars = {}) {
  const table = SUPPORTED.includes(lang) ? catalogue(lang) : {};
  const fallback = catalogue(FALLBACK);
  const template = table[key] ?? fallback[key];
  if (typeof template !== "string") return key;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match);
}

/** A translator bound to one language. */
export function translator(lang) {
  return (key, vars) => t(lang, key, vars);
}
