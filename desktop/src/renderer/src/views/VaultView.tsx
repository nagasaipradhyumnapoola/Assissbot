import { useEffect, useState } from 'react'
import { ArrowLeft, FileText, Folder, FolderPlus, Plus, Search, Trash2 } from 'lucide-react'
import type { VaultEntry } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const EXT_COLOR: Record<string, string> = {
  DIR: 'bg-raised text-foreground border-border',
  MD: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  TXT: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  JSON: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PDF: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
}

export function VaultView() {
  const [cwd, setCwd] = useState('')
  const [entries, setEntries] = useState<VaultEntry[]>([])
  const [rootPath, setRootPath] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<{ path: string; content: string } | null>(null)
  const [creating, setCreating] = useState<'folder' | 'file' | null>(null)
  const [newName, setNewName] = useState('')

  const load = (dir = cwd) => {
    void window.assissbot.vaultList(dir).then(setEntries)
  }

  useEffect(() => {
    void window.assissbot.vaultRoot().then(setRootPath)
    load('')
  }, [])

  const openDir = (relPath: string) => {
    setCwd(relPath)
    setSelected(null)
    load(relPath)
  }

  const openFile = async (relPath: string) => {
    const content = (await window.assissbot.vaultRead(relPath)) ?? ''
    setSelected({ path: relPath, content })
  }

  const saveSelected = async () => {
    if (!selected) return
    await window.assissbot.vaultWrite(selected.path, selected.content)
    load()
  }

  const create = async () => {
    const clean = newName.trim()
    if (!clean) return
    const target = cwd ? `${cwd}/${clean}` : clean
    if (creating === 'folder') {
      await window.assissbot.vaultCreateFolder(target)
    } else if (creating === 'file') {
      const fileName = /\.[a-z0-9]+$/i.test(target) ? target : `${target}.md`
      await window.assissbot.vaultWrite(fileName, `# ${clean}\n\n`)
      setSelected({ path: fileName, content: `# ${clean}\n\n` })
    }
    setNewName(''); setCreating(null)
    load()
  }

  const filtered = entries.filter((e) => !query.trim() || e.name.toLowerCase().includes(query.toLowerCase()))
  const folders = filtered.filter((e) => e.kind === 'folder')
  const files = filtered.filter((e) => e.kind === 'file')

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {cwd && (
              <Button variant="ghost" size="icon" className="size-7 rounded-[7px]" aria-label="Up one folder"
                onClick={() => openDir(cwd.split('/').slice(0, -1).join('/'))}>
                <ArrowLeft className="size-4" />
              </Button>
            )}
            <h1 className="truncate text-[20px] font-semibold tracking-[-0.03em]">
              {cwd ? `Vault / ${cwd}` : 'Personal Vault'}
            </h1>
          </div>
          <p className="truncate text-[11.5px] text-faint">{rootPath || 'Documents/Assissbot'}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setCreating('folder')}><FolderPlus className="size-3.5" />Create folder</Button>
          <Button onClick={() => setCreating('file')} className="bg-accent text-accent-foreground hover:opacity-90">
            <Plus className="size-4" />New note
          </Button>
        </div>
      </div>

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-faint" />
        <Input className="pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search personal files & folders…" aria-label="Search vault" />
      </div>

      {creating && (
        <div className="enter surface-highlight mb-4 flex items-center gap-2 rounded-[12px] border border-border bg-card p-3">
          <Input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={creating === 'folder' ? 'Folder name (e.g. Meetings)' : 'Note name (e.g. travel-plan.md)'}
            aria-label="New item name"
            onKeyDown={(e) => { if (e.key === 'Enter') void create() }}
          />
          <Button variant="secondary" onClick={() => setCreating(null)}>Cancel</Button>
          <Button onClick={create}>Create</Button>
        </div>
      )}

      {/* Folder cards inspired by Screenshots #1 & #2 */}
      {folders.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {folders.map((f) => (
            <div key={f.relPath} className="group surface-highlight relative rounded-[12px] border border-border bg-card p-3 transition-colors hover:bg-raised">
              <button type="button" onClick={() => openDir(f.relPath)} className="block w-full cursor-default text-left">
                <div className="mb-2.5 flex items-center justify-between">
                  <Folder className="size-7 text-muted group-hover:text-foreground" />
                  <span className="rounded-[5px] border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-faint">DIR</span>
                </div>
                <div className="truncate text-[13px] font-medium">{f.name}</div>
              </button>
              <button type="button" aria-label={`Delete folder ${f.name}`}
                onClick={() => void window.assissbot.vaultDelete(f.relPath).then(() => load())}
                className="absolute right-2 bottom-2 opacity-0 group-hover:opacity-100 text-faint hover:text-failed">
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* File table inspired by Screenshot #2 */}
      <div className="surface-highlight overflow-hidden rounded-[12px] border border-border bg-card">
        <div className="grid grid-cols-12 border-b border-border bg-raised/50 px-4 py-2 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
          <span className="col-span-6">File</span>
          <span className="col-span-3">Modified</span>
          <span className="col-span-2">Source</span>
          <span className="col-span-1 text-right"></span>
        </div>
        {files.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-faint">No files in this folder yet.</div>
        ) : (
          <div className="divide-y divide-border">
            {files.map((f) => (
              <div key={f.relPath} className="grid grid-cols-12 items-center px-4 py-2.5 text-[12.5px] hover:bg-raised/60">
                <button type="button" onClick={() => void openFile(f.relPath)} className="col-span-6 flex min-w-0 cursor-default items-center gap-2.5 text-left">
                  <span className={cn('grid size-7 shrink-0 place-items-center rounded-[7px] border text-[10px] font-semibold', EXT_COLOR[f.ext] ?? EXT_COLOR.TXT)}>
                    {f.ext.slice(0, 3)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-medium">{f.name}</div>
                    <div className="text-[11px] text-faint">{f.size} B</div>
                  </div>
                </button>
                <span className="col-span-3 truncate text-[11.5px] tabular-nums text-faint">
                  {new Date(f.updatedAt).toLocaleDateString()}
                </span>
                <span className="col-span-2 text-[11.5px] text-muted">{f.source}</span>
                <div className="col-span-1 flex justify-end">
                  <button type="button" aria-label={`Delete ${f.name}`} onClick={() => void window.assissbot.vaultDelete(f.relPath).then(() => load())}
                    className="rounded-[6px] p-1 text-faint hover:text-failed">
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <div className="enter surface-highlight mt-4 rounded-[12px] border border-border bg-card p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-medium">
              <FileText className="size-4 text-accent" />{selected.path}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSelected(null)}>Close</Button>
              <Button size="sm" onClick={saveSelected}>Save file</Button>
            </div>
          </div>
          <textarea
            value={selected.content}
            onChange={(e) => setSelected({ ...selected, content: e.target.value })}
            rows={8}
            aria-label={`Edit ${selected.path}`}
            className="w-full rounded-[10px] border border-border bg-background p-3 font-mono text-[12.5px] leading-5 text-foreground outline-none focus:border-foreground/70"
          />
        </div>
      )}
    </div>
  )
}
