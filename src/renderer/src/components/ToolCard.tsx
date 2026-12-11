import { useState } from 'react'
import type { ToolResult } from '../chatState'

/* eslint-disable @typescript-eslint/no-explicit-any */

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v))

const norm = (p: string): string => p.replace(/[\\/]+/g, '/').replace(/\/$/, '')

/** Shows a path relative to the project folder when it is inside it. */
export function relPath(p: string, cwd?: string): string {
  if (!cwd || !p) return p
  const np = norm(p)
  const nc = norm(cwd)
  return np.toLowerCase().startsWith(nc.toLowerCase() + '/') ? np.slice(nc.length + 1) : p
}

/** One-line description of what a tool call does. */
export function toolSummary(name: string, input: Record<string, any>, cwd?: string): string {
  const s = toolSummaryRaw(name, input)
  return name === 'Bash' ? s : relPath(s, cwd)
}

function toolSummaryRaw(name: string, input: Record<string, any>): string {
  switch (name) {
    case 'Bash':
      return str(input.description) || str(input.command)
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return str(input.file_path ?? input.notebook_path)
    case 'Glob':
      return str(input.pattern)
    case 'Grep':
      return `${str(input.pattern)}${input.path ? `  in ${str(input.path)}` : ''}`
    case 'WebFetch':
      return str(input.url)
    case 'WebSearch':
      return str(input.query)
    case 'Task':
    case 'Agent':
      return str(input.description)
    case 'TodoWrite':
      return `${(input.todos ?? []).length} tasks`
    default:
      return Object.values(input).map(str).find((s) => s && s.length < 120) ?? ''
  }
}

function Diff({ oldText, newText }: { oldText: string; newText: string }): React.JSX.Element {
  return (
    <pre className="diff">
      {oldText.split('\n').map((l, i) => (
        <div key={`o${i}`} className="del">
          - {l}
        </div>
      ))}
      {newText.split('\n').map((l, i) => (
        <div key={`n${i}`} className="add">
          + {l}
        </div>
      ))}
    </pre>
  )
}

function ToolBody({ name, input }: { name: string; input: Record<string, any> }): React.JSX.Element {
  if (name === 'Edit') return <Diff oldText={str(input.old_string)} newText={str(input.new_string)} />
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    return (
      <>
        {input.edits.map((e: any, i: number) => (
          <Diff key={i} oldText={str(e.old_string)} newText={str(e.new_string)} />
        ))}
      </>
    )
  }
  if (name === 'Write') return <pre className="code">{str(input.content)}</pre>
  if (name === 'Bash') return <pre className="code">$ {str(input.command)}</pre>
  if (name === 'TodoWrite' && Array.isArray(input.todos)) {
    return (
      <ul className="todos">
        {input.todos.map((t: any, i: number) => (
          <li key={i} className={t.status}>
            <span className="todo-box">{t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '◐' : '○'}</span>
            {str(t.content)}
          </li>
        ))}
      </ul>
    )
  }
  return <pre className="code">{JSON.stringify(input, null, 2)}</pre>
}

const MAX_RESULT = 4000

export function ToolCard(props: {
  name: string
  input: Record<string, any>
  result?: ToolResult
  cwd?: string
}): React.JSX.Element {
  const { name, input, result, cwd } = props
  // Edits and todo lists are worth seeing without a click.
  const [open, setOpen] = useState(name === 'Edit' || name === 'MultiEdit' || name === 'TodoWrite')
  const [showResult, setShowResult] = useState(false)
  const state = !result ? 'running' : result.isError ? 'failed' : 'done'
  const text = result?.text ?? ''

  return (
    <div className={`tool ${state}`}>
      <div className="tool-head" onClick={() => setOpen(!open)}>
        <span className={`tool-state ${state}`} />
        <span className="tool-name">{name}</span>
        <span className="tool-summary">{toolSummary(name, input, cwd)}</span>
        <span className="chev">{open ? '▾' : '▸'}</span>
      </div>
      {open && (
        <div className="tool-body">
          <ToolBody name={name} input={input} />
          {result && (
            <div className="tool-result">
              <button className="link" onClick={() => setShowResult(!showResult)}>
                {showResult ? 'Hide output' : `Show output${text ? ` (${text.split('\n').length} lines)` : ''}`}
              </button>
              {showResult && (
                <pre className={`code ${result.isError ? 'err' : ''}`}>
                  {text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n… (${text.length - MAX_RESULT} more characters)` : text || '(no output)'}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
