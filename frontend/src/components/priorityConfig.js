export const PRIORITY_OPTIONS = [
  { value: 'mendesak', label: 'Mendesak / Sangat Penting', shortLabel: 'Mendesak' },
  { value: 'penting', label: 'Penting', shortLabel: 'Penting' },
  { value: 'normal', label: 'Normal / Biasa', shortLabel: 'Normal' },
]

export function normalizePriorityKey(raw) {
  const key = String(raw || '').trim().toLowerCase()
  if (key === 'mendesak' || key === 'tinggi') return 'mendesak'
  if (key === 'penting' || key === 'sedang') return 'penting'
  return 'normal'
}

export function getPriorityMeta(raw) {
  const key = normalizePriorityKey(raw)
  if (key === 'mendesak') {
    return {
      key: 'mendesak',
      label: 'Mendesak',
      fullLabel: 'Mendesak / Sangat Penting',
      rank: 1,
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    }
  }
  if (key === 'penting') {
    return {
      key: 'penting',
      label: 'Penting',
      fullLabel: 'Penting',
      rank: 2,
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    }
  }
  return {
    key: 'normal',
    label: 'Normal',
    fullLabel: 'Normal / Biasa',
    rank: 3,
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
  }
}
