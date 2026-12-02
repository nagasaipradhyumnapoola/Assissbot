import { useEffect, useMemo, useState } from 'react'
import { BellRing, Check, CheckSquare, Clock, Plus, Trash2 } from 'lucide-react'
import type { PlannerTask, ReminderItem, TaskStatus } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'

type ViewMode = 'board' | 'list' | 'timeline' | 'due'

const COLUMNS: { id: TaskStatus; label: string; bar: string }[] = [
  { id: 'todo', label: 'To do', bar: 'bg-sky-400' },
  { id: 'in_progress', label: 'In progress', bar: 'bg-awaiting' },
  { id: 'done', label: 'Done', bar: 'bg-verified' }
]

const TAG_TONE: Record<string, string> = {
  Mail: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  Calendar: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Meeting: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Agent: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Task: 'bg-raised text-muted border-border'
}

export function Planner() {
  const [view, setView] = useState<ViewMode>('board')
  const [tasks, setTasks] = useState<PlannerTask[]>([])
  const [reminders, setReminders] = useState<ReminderItem[]>([])
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [dueInput, setDueInput] = useState('')
  const [tag, setTag] = useState('Task')
  const [remText, setRemText] = useState('')
  const [remMins, setRemMins] = useState('15')

  const refresh = () => {
    void window.assissbot.plannerList().then(setTasks)
    void window.assissbot.remindersList().then(setReminders)
  }

  useEffect(() => {
    refresh()
    return window.assissbot.onReminderFired(() => refresh())
  }, [])

  const createTask = async () => {
    if (!title.trim()) return
    const dueAt = dueInput ? Date.parse(dueInput) : undefined
    await window.assissbot.plannerAdd({
      title: title.trim(),
      description: desc.trim(),
      dueAt: Number.isFinite(dueAt) ? dueAt : undefined,
      tags: [tag]
    })
    setTitle(''); setDesc(''); setDueInput(''); setAdding(false)
    refresh()
  }

  const move = async (id: string, status: TaskStatus) => {
    await window.assissbot.plannerUpdate(id, { status })
    refresh()
  }

  const remove = async (id: string) => {
    await window.assissbot.plannerDelete(id)
    refresh()
  }

  const addReminder = async () => {
    const mins = Math.max(1, Number(remMins) || 15)
    if (!remText.trim()) return
    await window.assissbot.remindersAdd(remText.trim(), Date.now() + mins * 60_000)
    setRemText('')
    refresh()
  }

  const dueTasks = useMemo(() => tasks.filter((t) => t.status !== 'done' && !!t.dueAt), [tasks])

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.03em]">Planner</h1>
          <p className="text-[12px] text-faint">Tasks from you, Mail, Calendar, and Assissbot — with on-time reminders.</p>
        </div>
        <Button onClick={() => setAdding((v) => !v)} className="bg-accent text-accent-foreground hover:opacity-90">
          <Plus className="size-4" />New task
        </Button>
      </div>

      <Segmented
        className="mb-4 max-w-[440px]"
        value={view}
        onChange={setView}
        options={[['board', 'Board'], ['list', 'List'], ['timeline', 'Timeline'], ['due', 'Due tasks']]}
      />

      {adding && (
        <div className="enter surface-highlight mb-4 space-y-2.5 rounded-[12px] border border-border bg-card p-3.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task title (e.g. Submit assignment)" aria-label="Task title" />
            <Input type="datetime-local" value={dueInput} onChange={(e) => setDueInput(e.target.value)} aria-label="Due date and time" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input className="flex-1 min-w-[180px]" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Notes (optional)" aria-label="Task notes" />
            <select
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              aria-label="Task category"
              className="h-9 rounded-[10px] border border-border bg-background px-2.5 text-[12.5px] text-foreground outline-none"
            >
              {['Task', 'Mail', 'Calendar', 'Meeting', 'Personal'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button onClick={createTask}>Save task</Button>
          </div>
        </div>
      )}

      {view === 'board' && (
        <div className="grid min-h-[260px] grid-cols-1 gap-3 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const items = tasks.filter((t) => t.status === col.id)
            return (
              <div key={col.id} className="flex flex-col rounded-[12px] border border-border bg-card/70 p-3">
                <div className="mb-3 flex items-center gap-2">
                  <span className={cn('h-3.5 w-[3px] rounded-[2px]', col.bar)} aria-hidden />
                  <span className="text-[13px] font-semibold">{col.label}</span>
                  <span className="rounded-[5px] bg-raised px-1.5 py-0.5 text-[11px] tabular-nums text-muted">{items.length}</span>
                  <button
                    type="button"
                    aria-label={`Add task to ${col.label}`}
                    onClick={() => setAdding(true)}
                    className="ml-auto grid size-6 cursor-default place-items-center rounded-[6px] text-faint hover:bg-raised hover:text-foreground"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>
                <div className="space-y-2.5">
                  {items.length === 0 && (
                    <div className="rounded-[10px] border border-dashed border-border/80 px-3 py-5 text-center text-[11.5px] text-faint">
                      No {col.label.toLowerCase()} tasks
                    </div>
                  )}
                  {items.map((t) => (
                    <TaskCard key={t.id} task={t} onMove={move} onDelete={remove} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {(view === 'list' || view === 'timeline' || view === 'due') && (
        <div className="surface-highlight divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-card">
          {(view === 'due' ? dueTasks : tasks).length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-faint">
              {view === 'due' ? 'No tasks with due dates yet.' : 'No tasks in Planner yet. Add one above or ask Assissbot.'}
            </div>
          ) : (
            (view === 'due' ? dueTasks : tasks).map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  aria-label={t.status === 'done' ? `Reopen ${t.title}` : `Complete ${t.title}`}
                  onClick={() => void move(t.id, t.status === 'done' ? 'todo' : 'done')}
                  className={cn(
                    'grid size-5 shrink-0 cursor-default place-items-center rounded-[6px] border',
                    t.status === 'done' ? 'border-verified bg-verified text-black' : 'border-border bg-background hover:border-foreground'
                  )}
                >
                  {t.status === 'done' && <Check className="size-3" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate text-[13px] font-medium', t.status === 'done' && 'line-through text-faint')}>{t.title}</div>
                  {t.description && <div className="truncate text-[11.5px] text-muted">{t.description}</div>}
                </div>
                {t.dueAt && (
                  <span className="flex items-center gap-1 text-[11.5px] tabular-nums text-faint">
                    <Clock className="size-3" />
                    {new Date(t.dueAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
                <Button variant="ghost" size="icon" className="size-7 rounded-[7px] text-faint hover:text-failed" aria-label={`Delete ${t.title}`} onClick={() => void remove(t.id)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Quick On-Time Reminders strip */}
      <div className="mt-5">
        <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
          <BellRing className="size-3.5" /> On-time Reminders ({reminders.length})
        </div>
        <div className="surface-highlight rounded-[12px] border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input className="flex-1 min-w-[180px]" value={remText} onChange={(e) => setRemText(e.target.value)} placeholder="Remind me to…" aria-label="Reminder text" />
            <Input className="w-20" type="number" min={1} max={1440} value={remMins} onChange={(e) => setRemMins(e.target.value)} aria-label="Minutes from now" />
            <span className="text-[12px] text-faint">min</span>
            <Button variant="secondary" onClick={addReminder}>Schedule</Button>
          </div>
          {reminders.length > 0 && (
            <div className="mt-2.5 divide-y divide-border/70 border-t border-border/70 pt-2">
              {reminders.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-1.5 text-[12.5px]">
                  <span className="truncate">{r.text}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-[11.5px] text-faint">{new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                    <button type="button" aria-label={`Cancel reminder ${r.text}`} onClick={() => void window.assissbot.remindersCancel(r.id).then(refresh)}
                      className="text-faint hover:text-failed">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function TaskCard({ task: t, onMove, onDelete }: { task: PlannerTask; onMove: (id: string, s: TaskStatus) => void; onDelete: (id: string) => void }) {
  const nextStatus: TaskStatus = t.status === 'todo' ? 'in_progress' : t.status === 'in_progress' ? 'done' : 'todo'
  const nextLabel = t.status === 'todo' ? 'Start' : t.status === 'in_progress' ? 'Finish' : 'Reopen'
  const doneCount = t.checklist.filter((c) => c.done).length
  return (
    <div className="surface-highlight rounded-[10px] border border-border bg-raised/70 p-3 transition-colors hover:border-foreground/30">
      {t.dueAt && (
        <div className="mb-1.5 flex items-center gap-1 text-[11px] tabular-nums text-faint">
          <Clock className="size-3" />
          <span>{new Date(t.dueAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      )}
      <div className="text-[13px] font-medium leading-snug">{t.title}</div>
      {t.description && <p className="mt-1 line-clamp-2 text-[11.5px] text-muted">{t.description}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {t.tags.map((tg) => (
          <span key={tg} className={cn('rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium', TAG_TONE[tg] ?? TAG_TONE.Task)}>
            {tg}
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2 text-[11px] text-faint">
        <span className="flex items-center gap-1">
          <CheckSquare className="size-3" />
          {t.checklist.length ? `${doneCount}/${t.checklist.length}` : t.source}
        </span>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onMove(t.id, nextStatus)}
            className="rounded-[5px] border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-background">
            {nextLabel}
          </button>
          <button type="button" aria-label={`Delete ${t.title}`} onClick={() => onDelete(t.id)}
            className="rounded-[5px] p-1 text-faint hover:text-failed">
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>
    </div>
  )
}
