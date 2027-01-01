/** A handbook reply may update the tutor only for the concept and request that started it. */
export function handbookCallbackIsCurrent(input: {
  requestId: number;
  activeRequestId: number;
  requestConceptId: string;
  currentConceptId: string;
}): boolean {
  return input.requestId === input.activeRequestId && input.requestConceptId === input.currentConceptId;
}
