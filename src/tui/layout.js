/** Vertical budget: board is a preview (max 20 rows), queen keeps a floor. */
export const BOARD_MAX_ROWS = 20;
export const BOARD_MIN_ROWS = 3;
export const CHAT_MIN_ROWS = 7;
const STATUS = 1;
const FOOTER = 1;
const BOARD_CHROME = 3; // titled rule + counts row + "more" row
const CHAT_CHROME = 3; // titled rule + input row + spare
const EVENTS_COLLAPSED = 1;
const EVENTS_EXPANDED = 9;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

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

  const budget = height - STATUS - FOOTER - events - BOARD_CHROME - CHAT_CHROME;
  const wanted = Math.max(BOARD_MIN_ROWS, Math.min(BOARD_MAX_ROWS, taskCount));
  let rows = clamp(Math.min(wanted, budget - CHAT_MIN_ROWS), BOARD_MIN_ROWS, BOARD_MAX_ROWS);
  let chat = height - STATUS - FOOTER - events - BOARD_CHROME - rows;
  if (chat < (chatCollapsed ? CHAT_CHROME + 1 : CHAT_MIN_ROWS)) {
    rows = BOARD_MIN_ROWS;
    chat = height - STATUS - FOOTER - events - BOARD_CHROME - rows;
  }
  if (chatCollapsed) chat = Math.min(chat, CHAT_CHROME + 1);
  chat = Math.max(chat, CHAT_CHROME + 1);

  const board = { y: STATUS, height: BOARD_CHROME + rows, rows };
  const chatY = board.y + board.height;
  const eventsY = chatY + chat;
  return {
    status,
    board,
    chat: { y: chatY, height: chat },
    events: { y: Math.min(eventsY, height - FOOTER - events), height: events },
    footer,
  };
}
