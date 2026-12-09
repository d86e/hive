/** Tiny catalogue: machine tokens stay English, only rendered text is translated. */
const EN = {
  tasks: "Tasks",
  queen: "Queen",
  you: "you",
  events: "Events",
  pending: "PENDING",
  claimed: "CLAIMED",
  failed: "FAILED",
  done: "DONE",
  more: (n) => "… and " + n + " more · press b for all",
  input: "> ",
  inputCursor: "_",
  thinking: (s, n) => "▸ thinking " + s + "s · " + n + " segments (enter to expand)",
  hint: "tab focus · b all tasks · e events · c chat · q quit",
  unknownTitle: "(no title)",
  thinkingLive: "▸ queen thinking…",
  noAdapter: "no claude/codex/dsh adapter found · install one or set HIVE_CLAUDE_BIN / HIVE_CODEX_BIN",
  busy: "the queen is still working on the previous message",
  demoHint: "demo mode: no adapter is called",
  welcome: (c) => "Here. " + (c.pending + c.claimed) + " open (" + c.failed + " failed, " + c.done + " done). What should we do?",
};

const ZH = {
  tasks: "看板",
  queen: "女王",
  you: "你",
  events: "事件",
  pending: "待办",
  claimed: "进行",
  failed: "失败",
  done: "完成",
  more: (n) => "… 还有 " + n + " 条 · 按 b 看全部",
  input: "> ",
  inputCursor: "_",
  thinking: (s, n) => "▸ 思考 " + s + "s · " + n + " 段（enter 展开）",
  hint: "tab 焦点 · b 全部任务 · e 事件 · c 对话 · q 退出",
  unknownTitle: "(无标题)",
  thinkingLive: "▸ 女王思考中…",
  noAdapter: "没找到 claude/codex/dsh · 安装一个，或设置 HIVE_CLAUDE_BIN / HIVE_CODEX_BIN",
  busy: "女王还在处理上一条消息",
  demoHint: "演示模式：不调用 adapter",
  welcome: (c) => "在。待办 " + c.pending + " · 进行 " + c.claimed + " · 失败 " + c.failed + " · 完成 " + c.done + "。要做什么？",
};

const CATALOGUES = { en: EN, "zh-CN": ZH };

/** Explicit language wins; otherwise the OS locale decides once, at start. */
export function pickLanguage({ env = process.env, override } = {}) {
  const explicit = override || env.HIVE_LANG;
  if (explicit) return explicit.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
  const system = env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
  return /^zh/i.test(system) ? "zh-CN" : "en";
}

export function messages(lang) {
  return CATALOGUES[lang] || EN;
}
