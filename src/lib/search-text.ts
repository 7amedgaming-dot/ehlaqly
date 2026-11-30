/** Normalize common Arabic spelling variants while keeping Latin shop names searchable. */
export function normalizeSearch(text: string): string {
  return text.toLowerCase().normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function matchesSearch(text: string, query: string): boolean {
  const search = normalizeSearch(query);
  const value = normalizeSearch(text);
  return !search || search.split(' ').every((word) => value.includes(word));
}
