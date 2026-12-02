export function needsRedrawConfirmation(
  visibleDate: string | undefined, drawDate: string, tagsChanged: boolean, draft: string | null,
) {
  return visibleDate !== undefined && visibleDate !== drawDate && (tagsChanged || draft !== null);
}

export function canAutoCloseCard(inBox: boolean, tagsChanged: boolean, draft: string | null) {
  return draft === null && (inBox || !tagsChanged);
}
