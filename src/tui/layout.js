/** Vertical budget: board is a preview (max 20 rows), queen keeps a floor. */
export const BOARD_MAX_ROWS = 20;
/** An empty project still gets a board of this height, so the layout is stable. */
export const BOARD_MIN_ROWS = 7;
export const CHAT_MIN_ROWS = 6;
const STATUS = 1;
const FOOTER = 4; // hint rule + a gap + the input line + the bottom border
const BOARD_CHROME = 3; // titled rule + counts row + "more" row
const CHAT_CHROME = 1; // titled rule of the queen pane
const EVENTS_COLLAPSED = 1;
const EVENTS_EXPANDED = 9;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** 0-based row of the prompt: hint rule, gap, prompt, bottom border. */
export function promptRow(height) {
  return Math.max(0, height - 2);
}

export function computeLayout({ height, eventsExpanded = false, chatCollapsed = false, fullBoard = false, subSession = false, taskCount = 20 }) {
  const events = eventsExpanded ? EVENTS_EXPANDED : EVENTS_COLLAPSED;
  const status = { y: 0, height: STATUS };
  const footer = { y: Math.max(0, height - FOOTER), height: FOOTER };

  // A task sub-session hides the board: the whole window belongs to the
  // conversation with that one card.
  if (subSession) {
    const chat = Math.max(3, footer.y - STATUS - events);
    return {
      status,
      board: { y: STATUS, height: 0, rows: 0 },
      chat: { y: STATUS, height: chat },
      events: { y: STATUS + chat, height: events },
      footer,
    };
  }

  if (fullBoard) {
    const rows = clamp(height - STATUS - FOOTER - BOARD_CHROME, BOARD_MIN_ROWS, BOARD_MAX_ROWS);
    return {
      status,
      board: { y: STATUS, height: BOARD_CHROME + rows, rows },
      chat: { y: STATUS + BOARD_CHROME + rows, height: 0 },
      events: { y: STATUS + BOARD_CHROME + rows, height: 0 },
      footer,
    };
  }

  // Board height follows the window (up to BOARD_MAX_ROWS), not the number of
  // cards: the pane is the preview budget, and a short board would jump around
  // every time a card finished.
  const budget = height - STATUS - FOOTER - events - BOARD_CHROME - CHAT_CHROME;
  // Never let the minimum board push the queen off a short window.
  const maxRows = Math.max(3, budget - CHAT_MIN_ROWS);
  const low = Math.min(BOARD_MIN_ROWS, maxRows);
  // The board keeps about 2/5 of the window: enough for a glance, never so tall
  // that the queen's conversation is squeezed out.
  const shareRows = Math.max(3, Math.floor(height * 0.4) - BOARD_CHROME);
  const cap = Math.min(BOARD_MAX_ROWS, shareRows, maxRows);
  let rows = clamp(Math.min(cap, maxRows), Math.min(low, cap), cap);
  let chat = height - STATUS - FOOTER - events - BOARD_CHROME - rows;
  const floor = chatCollapsed ? CHAT_CHROME + 2 : CHAT_MIN_ROWS;
  if (chat < floor) {
    rows = low;
    chat = Math.max(floor, height - STATUS - FOOTER - events - BOARD_CHROME - rows);
  }

  const board = { y: STATUS, height: BOARD_CHROME + rows, rows };
  const chatY = board.y + board.height;
  const eventsY = chatY + chat;
  return {
    status,
    board,
    chat: { y: chatY, height: chat },
    events: { y: Math.min(eventsY, footer.y - events), height: events },
    footer,
  };
}
