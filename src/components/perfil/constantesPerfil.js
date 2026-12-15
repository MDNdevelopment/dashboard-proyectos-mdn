const PALETTE = [
  '#8B4A2B',
  '#2F6F6A',
  '#3B6FE0',
  '#6B4FA3',
  '#D98E04',
  '#B03A66',
  '#2F8F4E',
  '#4F46E5',
]

/** Color estable por texto (para las marcas sin logo). */
export function colorFor(text = '') {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export function initialsOf(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export const fmtDate = (key) => (key ? key.split('-').reverse().join('/') : '—')
