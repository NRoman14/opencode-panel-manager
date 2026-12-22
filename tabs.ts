export function activePanelID(items: readonly { id: string }[], preferred?: string) {
  return items.find(item => item.id === preferred)?.id ?? items[0]?.id;
}
