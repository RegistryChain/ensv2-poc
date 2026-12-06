/** "Minara AI" → "MA", "Agent #1120" → "AG": words that start with a letter or digit only. */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((word) => /^[\p{L}\d]/u.test(word))
  const letters = words.length === 1 ? words[0].slice(0, 2) : words.slice(0, 2).map((word) => word[0]).join('')
  return letters.toUpperCase() || '?'
}
