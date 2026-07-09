import { Game } from './game';

// Map keyboard to game tokens. Movement keys always send direction tokens;
// the game interprets them per state (move vs. menu navigation).
export function attachInput(game: Game, onFirstInput: () => void) {
  let first = false;
  const map: Record<string, string> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
    Space: 'space', Enter: 'enter',
    ShiftLeft: 'shift', ShiftRight: 'shift',
    Escape: 'esc', KeyP: 'esc',
  };
  window.addEventListener('keydown', (e) => {
    const tok = map[e.code];
    if (!tok) return;
    e.preventDefault();
    if (!first) { first = true; onFirstInput(); }
    game.press(tok);
  });
}
