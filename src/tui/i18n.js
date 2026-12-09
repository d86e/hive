/** Tiny catalogue: machine tokens stay English, only rendered text is translated. */
const EN = {
  tasks: "Tasks",
  queen: "Queen",
  you: "you",
  events: "Events",
  // Lane labels are the DSH panel's strings (dsh-hive-panel messages).
  pending: "pending",
  claimed: "In progress",
  failed: "failed",
  done: "done",
  more: (n) => "… and " + n + " more · /board for all",
  input: "> ",
  inputCursor: "_",
  thinking: (s, n) => "▸ thinking " + s + "s · " + n + " segments (enter to expand)",
  boardAll: "all",
  stateRunning: "running",
  stateIdle: "idle",
  gateBase: "base work",
  gateGroup: "group gates",
  gateOverall: "overall gate",
  gateReleased: "ready to release",
  supervisorLabel: "supervisor",
  commands: {
    help: "list the commands",
    board: "toggle the full board",
    events: "expand the event log",
    collapse: "collapse the queen pane",
    think: "expand the thinking blocks",
    adapter: "set the executor binary",
    install: "install an executor CLI with npm -g (claude / codex / dsh)",
    quit: "leave the TUI",
  },
  cards: (n) => n + (n === 1 ? " task" : " tasks"),
  oldest: (d) => "oldest " + d,
  duration: (ms) => {
    const m = Math.floor(ms / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min";
    const h = Math.floor(m / 60);
    return h < 24 ? h + (h === 1 ? " hr" : " hrs") : Math.floor(h / 24) + " d";
  },
  gateNoOverall: "no overall gate",
  adapterLabel: "executor",
  anomaly: (n) => n + " anomaly",
  rolesLabel: (coder, tester) => "coder " + coder + " · tester " + tester,
  emptyBoard: "no tasks yet — tell the queen what you want",
  hint: "/ commands · tab focus · enter send · ctrl-c quit",
  help: "commands: /help /board /events /collapse /think /adapter /install /quit | tab cycles focus | enter sends | ctrl-c quits",
  adapterHelp: "No claude / codex / dsh found. 1) point at a binary: /adapter claude /path/to/claude  2) let me install it: /install claude  (or export HIVE_CLAUDE_BIN). The board and commands work without one.",
  adapterUsage: "usage: /adapter <claude|codex|dsh> <path-to-binary>",
  adapterBad: (p) => "not an executable file: " + p,
  adapterSet: (a, p) => "adapter set: " + a + " -> " + p,
  installUsage: "usage: /install <claude|codex|dsh>",
  installStart: (p) => "installing " + p + " with npm -g…",
  installDone: (a) => "installed. adapter: " + a,
  installFail: (r) => "install failed: " + r,
  unknownCommand: (name) => "unknown command: /" + name + " (try /help)",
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
  // Lane labels are the DSH panel's strings (dsh-hive-panel messages).
  pending: "待办",
  claimed: "进行中",
  failed: "失败",
  done: "已完成",
  more: (n) => "… 还有 " + n + " 条 · 按 /board 看全部",
  input: "> ",
  inputCursor: "_",
  thinking: (s, n) => "▸ 思考 " + s + "s · " + n + " 段（enter 展开）",
  boardAll: "全部",
  stateRunning: "运行中",
  stateIdle: "空闲",
  gateBase: "基础任务进行中",
  gateGroup: "分组验收中",
  gateOverall: "整体验收中",
  gateReleased: "可以发布",
  supervisorLabel: "监视器",
  commands: {
    help: "列出所有命令",
    board: "全屏看板",
    events: "展开事件",
    collapse: "折叠女王对话",
    think: "展开思考内容",
    adapter: "设置执行器路径",
    install: "用 npm -g 安装执行器（claude / codex / dsh）",
    quit: "退出 TUI",
  },
  cards: (n) => n + " 个任务",
  oldest: (d) => "最久待办 " + d,
  duration: (ms) => {
    const m = Math.floor(ms / 60000);
    if (m < 1) return "刚刚";
    if (m < 60) return m + " 分钟";
    const h = Math.floor(m / 60);
    return h < 24 ? h + " 小时" : Math.floor(h / 24) + " 天";
  },
  gateNoOverall: "缺少整体门禁",
  adapterLabel: "执行器",
  anomaly: (n) => n + " 个异常",
  rolesLabel: (coder, tester) => "coder " + coder + " · tester " + tester,
  emptyBoard: "还没有任务 · 跟女王说个目标",
  hint: "/ 命令 · tab 焦点 · enter 发送 · ctrl-c 退出",
  help: "命令：/help /board /events /collapse /think /adapter /install /quit ｜ tab 切换焦点 ｜ enter 发送 ｜ ctrl-c 退出",
  adapterHelp: "没找到 claude / codex / dsh。1) 指定路径：/adapter claude /path/to/claude  2) 让我装：/install claude（或 export HIVE_CLAUDE_BIN）。没有 adapter 也能看看板和敲命令。",
  adapterUsage: "用法：/adapter <claude|codex|dsh> <可执行文件路径>",
  adapterBad: (p) => "不是可执行文件：" + p,
  adapterSet: (a, p) => "已设置 adapter：" + a + " -> " + p,
  installUsage: "用法：/install <claude|codex|dsh>",
  installStart: (p) => "正在用 npm -g 安装 " + p + "…",
  installDone: (a) => "安装完成，adapter：" + a,
  installFail: (r) => "安装失败：" + r,
  unknownCommand: (name) => "未知命令：/" + name + "（试试 /help）",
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
