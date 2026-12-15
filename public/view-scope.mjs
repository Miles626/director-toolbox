// The index belongs to media browsing/settings, never to another creative tool.
export function isMediaView(view) {
  return ["home", "library", "search", "basket", "settings"].includes(view);
}
