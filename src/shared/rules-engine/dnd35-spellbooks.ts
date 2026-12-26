import type { z } from "zod";
import type { wizardStateSchema } from "@/shared/schemas/dnd35-wizard";
type Wizard = z.infer<typeof wizardStateSchema>;
type Book = NonNullable<Wizard["books"]>[number];
type Entry = { spellId: string; level: number };
export const wizardBookItemId = "srd35-equipment-spellbook-wizard-s-blank";
export const wizardBookCapacity = 100;
export const wizardBookPriceCopper = 1500;
export const spellbookPages = (rank: number) => Math.max(1, rank);
export function bookPages(book: Book) {
  return book.entries.reduce((n, e) => n + spellbookPages(e.level), 0);
}
export function appendBookEntries(book: Book, entries: readonly Entry[]): Book | null {
  const result = [...book.entries, ...entries];
  if (
    new Set(result.map((e) => e.spellId)).size !== result.length ||
    result.reduce((n, e) => n + spellbookPages(e.level), 0) > wizardBookCapacity
  )
    return null;
  return { ...book, entries: result };
}
export function writeWizardBook(
  wizard: Wizard,
  entries: readonly Entry[],
  bookId?: string,
  ownedIds?: readonly string[],
): Wizard | null {
  if (!wizard.books) return wizard; // backward-compatible pure rules fixture; protected store requires registration
  const books = wizard.books,
    book = bookId
      ? books.find((b) => b.id === bookId)
      : books.find(
          (b) =>
            (!ownedIds || ownedIds.includes(b.id)) &&
            bookPages(b) + entries.reduce((n, e) => n + spellbookPages(e.level), 0) <=
              wizardBookCapacity,
        );
  if (!book || (ownedIds && !ownedIds.includes(book.id))) return null;
  const updated = appendBookEntries(book, entries);
  return updated ? { ...wizard, books: books.map((b) => (b.id === book.id ? updated : b)) } : null;
}
export function accessibleWizardSpell(
  wizard: Wizard,
  spellId: string,
  level: number,
  ownedIds?: readonly string[],
  withoutBook = false,
) {
  if (spellId === "read-magic" || wizard.spellMastery.includes(spellId)) return true;
  if (withoutBook) return false;
  return (
    !wizard.books ||
    wizard.books.some(
      (b) =>
        (!ownedIds || ownedIds.includes(b.id)) &&
        b.entries.some((e) => e.spellId === spellId && e.level === level),
    )
  );
}
