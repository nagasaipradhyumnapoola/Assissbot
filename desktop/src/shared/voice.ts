// Spoken confirmation of a pending action. Strict: the whole utterance must be exactly
// "<verb> <code>", where the code is the card's 3-digit number (digits or digit words).

const VERBS = /^(confirm|confirmed|yes confirm|approve|haan|avunu|aamaa)$/
const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9'
}

export type SpokenAnswer = 'approve' | 'wrong-code' | 'none'

/** Classify an utterance against a pending card. A confirm verb with a wrong/missing code = 'wrong-code'. */
export function spokenAnswer(utterance: string, code: string): SpokenAnswer {
  const n = utterance.toLowerCase().replace(/[.!?,।]+/g, ' ').replace(/\s+/g, ' ').trim()
  const m = /^(confirm|confirmed|yes confirm|approve|haan|avunu|aamaa)\b ?(.*)$/.exec(n)
  if (!m || !VERBS.test(m[1])) return 'none'
  const rest = m[2].trim()
  let digits = ''
  if (/^\d{3}$/.test(rest)) digits = rest
  else if (rest) {
    const words = rest.split(' ')
    if (words.every((w) => w in DIGIT_WORDS)) digits = words.map((w) => DIGIT_WORDS[w]).join('')
  }
  return digits === code ? 'approve' : 'wrong-code'
}

/** Back-compat helper used by tests. */
export const spokenApproval = (utterance: string, code: string) => spokenAnswer(utterance, code) === 'approve'
