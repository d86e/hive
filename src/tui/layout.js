/** Vertical budget: board is a preview (max 20 rows), queen keeps a floor. */
export const BOARD_MAX_ROWS = 20;
export const BOARD_MIN_ROWS = 3;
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

export function computeLayout({ height, eventsExpanded = false, chatCollapsed = false, fullBoard = false, taskCount = 20 }) {
  const events = eventsExpanded ? EVENTS_EXPANDED : EVENTS_COLLAPSED;
  const status = { y: 0, height: STATUS };
  const footer = { y: Math.max(0, height - FOOTER), height: FOOTER };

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
  let rows = clamp(Math.min(BOARD_MAX_ROWS, budget - CHAT_MIN_ROWS), BOARD_MIN_ROWS, BOARD_MAX_ROWS);
  let chat = height - STATUS - FOOTER - events - BOARD_CHROME - rows;
  const floor = chatCollapsed ? CHAT_CHROME + 2 : CHAT_MIN_ROWS;
  if (chat < floor) {
    rows = BOARD_MIN_ROWS;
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
