// Deterministic, offline command recognition. Simple unambiguous commands run instantly with
// no AI call. Whole-utterance matches only — never hijacks a longer objective.

export type LocalCommand =
  | { kind: 'stop' } | { kind: 'repeat' } | { kind: 'back' } | { kind: 'home' }
  | { kind: 'changed' } | { kind: 'skipped' } | { kind: 'readAll' } | { kind: 'actions' }
  | { kind: 'open'; app: string } | { kind: 'focus'; window: string } | { kind: 'undo' } | { kind: 'look' }
  | { kind: 'resume' } | { kind: 'discard' } | { kind: 'handoff' }
  | { kind: 'readDocument' }
  | { kind: 'teachStart'; name: string } | { kind: 'teachStop' } | { kind: 'teachCancel' } | { kind: 'listWorkflows' }


const norm = (s: string) =>
  s.toLowerCase()
    .replace(/[.!?,।]+/g, ' ')
    .replace(/^(?:hey|ok|okay|hello)\s+(?:assissbot|bot)\b/i, ' ')
    .replace(/\b(please|pls|plz|assissbot|hey|ok|okay|now|just|kripya|zara)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const STOP = /^(stop|stop bot|bot stop|cancel bot|cancel|stop it|cancel it|stop that|abort|quit|ruko|ruk jao|band karo|bas|rukiye|aapu|aagu|niruthu|aapandi)$/
const REPEAT = /^(repeat|repeat that|say that again|again|phir se bolo|dobara bolo|fir se|malli cheppu|marupadiyum sollu)$/
const BACK = /^(go back|back|wapas|peeche|wapas jao|venakki|pinnadi)$/
const HOME = /^(go home|home|show desktop|desktop|go to desktop|minimize everything)$/
const UNDO = /^(undo|undo that|undo it|undo the last thing|revert that|take that back|reverse that|undo karo|ulta karo)$/
const LOOK = /^(what do you see|describe the screen|describe this|look at the screen|look at this|what's on the screen|whats on the screen|screen pe kya hai|kya dikh raha hai)$/
const CHANGED = /^(what changed|what's changed|what has changed|kya badla|kya change hua|emi maarindi)$/
const SKIPPED = /^(what did you skip|what did you miss|what was skipped|what else|aur kya hai)$/
const READ_ALL = /^(read everything|read all|read the screen|read the whole screen|read full screen|sab padho|poora padho|screen padho)$/
const RESUME = /^(continue|resume|carry on|keep going|continue the task|continue where you left off|pick up where you left off|continue karo|jaari rakho|aage badho|konasaginchu)$/
const DISCARD = /^(forget it|forget that|forget the task|forget that task|drop it|drop the task|chhodo|chhod do|rehne do|vaddu)$/
const HANDOFF = /^(get help|ask for help|i need help|i need someone|call for help|send for help|ask my helper|madad chahiye|madad bulao|sahayam kavali)$/
const TEACH_START = /^(watch me|learn this|learn how|teach you|start teaching|watch and learn|record this|record a workflow|seekho|dekho aur seekho)(?:\s+(?:as|called|named|for))?(?:\s+(.{2,60}))?$/
const TEACH_STOP = /^(done teaching|stop teaching|finished teaching|i'm done teaching|im done teaching|stop recording|save the workflow|save that workflow|ho gaya)$/
const TEACH_CANCEL = /^(cancel teaching|cancel recording|don't save that|dont save that|discard the recording)$/
const LIST_WORKFLOWS = /^(what have you learned|what did you learn|list my workflows|my workflows|what workflows do you know|show my workflows)$/
const RUN_WORKFLOW = /^(run|do|replay|play|start)\s+(?:my\s+|the\s+)?(.{2,60}?)(?:\s+(?:workflow|routine))?$/
const READ_DOC = /^(read this|read this (letter|document|page|paper|bill|label|form|note)|read the (letter|document|page|paper|bill|label|form)|what does this (letter|document|page|paper|bill|label) say|scan this( document| page)?|ye padho|yeh kya likha hai|ee letter chaduvu)$/
const ACTIONS = /^(what can i do|what actions are available|what can i click|what are my options|kya kar sakta hoon)$/
const OPEN = /^(open|launch|start|kholo|khol do|open karo|teruvu)\s+(.{2,40})$/
const OPEN_SUFFIX = /^(.{2,40})\s+(kholo|khol do|open karo|kholiye|teruvu|open)$/
const FOCUS = /^(switch to|go to|bring up|show me)\s+(.{2,40})$/
const OBJECTIVE = /\b(and|then|aur|phir|to|send|message|call|search|pay|book|order|write|type|reply|email|find)\b/

function cleanName(raw: string): string | null {
  const c = raw.replace(/^the /, '').replace(/ (app|window)$/, '').trim()
  if (OBJECTIVE.test(c) || c.split(' ').length > 3) return null
  return c.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/** "run morning news" → "morning news" (the caller checks it is a saved workflow). */
export function workflowName(utterance: string): string | null {
  const m = norm(utterance).match(RUN_WORKFLOW)
  return m ? m[2].trim() : null
}

export function match(utterance: string): LocalCommand | null {
  const t = norm(utterance)
  if (!t) return null
  if (STOP.test(t)) return { kind: 'stop' }
  if (REPEAT.test(t)) return { kind: 'repeat' }
  if (UNDO.test(t)) return { kind: 'undo' }
  if (LOOK.test(t)) return { kind: 'look' }
  if (BACK.test(t)) return { kind: 'back' }
  if (HOME.test(t)) return { kind: 'home' }
  if (CHANGED.test(t)) return { kind: 'changed' }
  if (SKIPPED.test(t)) return { kind: 'skipped' }
  if (READ_ALL.test(t)) return { kind: 'readAll' }
  if (ACTIONS.test(t)) return { kind: 'actions' }
  if (READ_DOC.test(t)) return { kind: 'readDocument' }
  if (TEACH_STOP.test(t)) return { kind: 'teachStop' }
  if (TEACH_CANCEL.test(t)) return { kind: 'teachCancel' }
  if (LIST_WORKFLOWS.test(t)) return { kind: 'listWorkflows' }
  const ts = t.match(TEACH_START)
  if (ts) return { kind: 'teachStart', name: (ts[2] ?? '').trim() }
  if (RESUME.test(t)) return { kind: 'resume' }
  if (HANDOFF.test(t)) return { kind: 'handoff' }
  if (DISCARD.test(t)) return { kind: 'discard' }
  const f = FOCUS.exec(t)
  if (f) {
    const name = cleanName(f[2])
    return name ? { kind: 'focus', window: name } : null
  }
  const o = OPEN.exec(t)?.[2] ?? OPEN_SUFFIX.exec(t)?.[1]
  if (o) {
    const name = cleanName(o)
    return name ? { kind: 'open', app: name } : null
  }
  return null
}
