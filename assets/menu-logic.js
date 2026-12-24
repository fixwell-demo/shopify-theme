// Pure navigation logic for <mega-menu>, imported as @theme/menu-logic.

/** Index to focus after a key press on a row of `count` items, or null when the key does not move. */
export function nextIndex(current, count, key) {
  if (current < 0 || current >= count) return null;
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

export function shouldCloseOnFocusOut(panelContains, buttonIsTarget) {
  return !panelContains && !buttonIsTarget;
}
