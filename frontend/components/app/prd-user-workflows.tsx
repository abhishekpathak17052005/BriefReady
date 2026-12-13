'use client'

import { useEffect, useMemo, useState } from 'react'
import { CircleHelp, FileText, Plus, ShieldCheck, Sparkles, Trash2, UserRound, Workflow as WorkflowIcon } from 'lucide-react'
import type {
  BriefUserRole,
  BriefUserWorkflow,
  WorkflowStatement,
} from '@/lib/clarification-api'

type RoleStatementListKey = 'responsibilities' | 'permissions' | 'actions' | 'relevant_features'

function newId(prefix: string) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
}

function newStatement(text = ''): WorkflowStatement {
  return {
    id: newId('client-statement'),
    text,
    evidence: [],
    support_status: 'client_edited',
    provenance: 'client_edited',
  }
}

function editStatement(statement: WorkflowStatement, text: string): WorkflowStatement {
  if (text === statement.text) return statement
  return { ...statement, text, evidence: [], support_status: 'client_edited', provenance: 'client_edited' }
}

function newRole(): BriefUserRole {
  const id = newId('client-role')
  return {
    id,
    name: 'New project role',
    description: newStatement('Describe this role in the context of the project.'),
    responsibilities: [],
    permissions: [],
    actions: [],
    relevant_features: [],
    evidence: [],
    source_status: 'client_edited',
    provenance: 'client_edited',
    workflows: [],
  }
}

function newWorkflow(roleId: string): BriefUserWorkflow {
  const workflowId = newId('client-workflow')
  return {
    id: workflowId,
    actor_role_id: roleId,
    title: 'New workflow',
    goal: newStatement('Describe the outcome this workflow should achieve.'),
    trigger: null,
    preconditions: [],
    steps: [{ id: newId('client-step'), action: newStatement('Describe the first user action.'), system_response: null }],
    expected_outcome: newStatement('Describe the expected outcome.'),
    alternatives: [],
    open_questions: [],
    grounding_status: 'suggested',
    provenance: 'client_edited',
  }
}

function SourceBadge({ status }: { status: 'supported' | 'suggested' | 'client_edited' | 'confirmed' | 'partially_supported' }) {
  const supported = status === 'supported' || status === 'confirmed'
  const edited = status === 'client_edited'
  const label = supported ? 'Supported by confirmed input' : edited ? 'Client edited' : status === 'partially_supported' ? 'Partially supported' : 'Suggestion · confirm with client'
  const Icon = supported ? ShieldCheck : edited ? FileText : Sparkles
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${supported ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : edited ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
      <Icon className="size-3" aria-hidden="true" />{label}
    </span>
  )
}

function EvidenceList({ items }: { items: BriefUserRole['evidence'] | WorkflowStatement['evidence'] }) {
  if (!items.length) return null
  return (
    <div className="mt-2 space-y-1.5">
      {items.map((item, index) => (
        <blockquote key={`${item.requirement_id}-${index}`} className="rounded-md border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-xs leading-5 text-slate-700">
          <div className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
            <span>{item.requirement_id}</span>
            <span>{item.information_source === 'client_answer' ? 'Client answer' : 'Original request'}</span>
            {item.question_id && <span>{item.question_id}</span>}
          </div>
          “{item.excerpt}”
        </blockquote>
      ))}
    </div>
  )
}

function StatementView({ statement }: { statement: WorkflowStatement }) {
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm leading-6 text-slate-800">{statement.text}</p>
        <SourceBadge status={statement.support_status} />
      </div>
      <EvidenceList items={statement.evidence} />
    </div>
  )
}

function StatementList({
  title,
  items,
  editing,
  onChange,
}: {
  title: string
  items: WorkflowStatement[]
  editing: boolean
  onChange: (items: WorkflowStatement[]) => void
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        {editing && <button type="button" onClick={() => onChange([...items, newStatement()])} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"><Plus className="size-3.5" />Add</button>}
      </div>
      {items.length ? (
        <div className="mt-2 space-y-2">
          {items.map((item, index) => editing ? (
            <div key={item.id} className="flex items-start gap-2">
              <textarea aria-label={`${title} ${index + 1}`} rows={2} value={item.text} onChange={(event) => onChange(items.map((current, itemIndex) => itemIndex === index ? editStatement(current, event.target.value) : current))} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
              <button type="button" aria-label={`Remove ${title.toLowerCase()} ${index + 1}`} onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))} className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-4" /></button>
            </div>
          ) : <div key={item.id} className="border-t border-slate-100 pt-2 first:border-0 first:pt-0"><StatementView statement={item} /></div>)}
        </div>
      ) : <p className="mt-2 text-sm text-slate-500">No {title.toLowerCase()} recorded.</p>}
    </section>
  )
}

function EditableStatement({
  label,
  statement,
  editing,
  onChange,
  optional = false,
}: {
  label: string
  statement: WorkflowStatement | null
  editing: boolean
  onChange: (statement: WorkflowStatement | null) => void
  optional?: boolean
}) {
  if (editing) {
    return (
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}{optional ? ' · optional' : ''}</span>
        <textarea rows={2} value={statement?.text ?? ''} onChange={(event) => onChange(statement ? editStatement(statement, event.target.value) : newStatement(event.target.value))} placeholder={optional ? 'Add only if this detail is known' : 'Add a brief project-specific description'} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
        {optional && statement && <button type="button" onClick={() => onChange(null)} className="mt-1 text-xs font-semibold text-slate-600 underline">Remove optional detail</button>}
      </label>
    )
  }
  if (!statement) return null
  return <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h4><StatementView statement={statement} /></div>
}

function RoleWorkflowDetail({
  role,
  editing,
  onRoleChange,
}: {
  role: BriefUserRole
  editing: boolean
  onRoleChange: (next: BriefUserRole) => void
}) {
  const [workflowId, setWorkflowId] = useState(role.workflows[0]?.id ?? '')
  useEffect(() => {
    if (!role.workflows.some((workflow) => workflow.id === workflowId)) setWorkflowId(role.workflows[0]?.id ?? '')
  }, [role.workflows, workflowId])

  const workflow = role.workflows.find((item) => item.id === workflowId) ?? role.workflows[0] ?? null
  const changeRole = (patch: Partial<BriefUserRole>) => onRoleChange({ ...role, ...patch, provenance: 'client_edited' })
  const changeWorkflow = (workflowIdToUpdate: string, patch: Partial<BriefUserWorkflow>) => {
    changeRole({ workflows: role.workflows.map((item) => item.id === workflowIdToUpdate ? { ...item, ...patch, provenance: 'client_edited' } : item) })
  }

  return (
    <div className="min-w-0 space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-800"><UserRound className="size-5" /></span>
            <div className="min-w-0 flex-1">
              {editing ? <input aria-label="Role name" value={role.name} onChange={(event) => changeRole({ name: event.target.value, evidence: [], source_status: 'client_edited' })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-semibold text-slate-900 outline-none focus:border-emerald-600" /> : <h3 className="text-lg font-semibold text-slate-950">{role.name}</h3>}
              {editing ? <textarea aria-label="Role description" rows={2} value={role.description.text} onChange={(event) => changeRole({ description: editStatement(role.description, event.target.value) })} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-6 outline-none focus:border-emerald-600" /> : <p className="mt-1 text-sm leading-6 text-slate-600">{role.description.text}</p>}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-1.5">
            <SourceBadge status={role.source_status} />
            {role.provenance === 'client_edited' && <SourceBadge status="client_edited" />}
          </div>
        </div>
        <EvidenceList items={role.evidence} />
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        {([
          ['responsibilities', 'Responsibilities'],
          ['permissions', 'Permissions'],
          ['actions', 'Key actions'],
          ['relevant_features', 'Related features'],
        ] as Array<[RoleStatementListKey, string]>).map(([key, title]) => (
          <StatementList key={key} title={title} items={role[key]} editing={editing} onChange={(items) => changeRole({ [key]: items } as Pick<BriefUserRole, typeof key>)} />
        ))}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><WorkflowIcon className="size-4 text-emerald-800" /><h3 className="text-base font-semibold text-slate-900">Workflows</h3><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{role.workflows.length}</span></div>
          {editing && <button type="button" onClick={() => { const next = newWorkflow(role.id); changeRole({ workflows: [...role.workflows, next] }); setWorkflowId(next.id) }} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-900"><Plus className="size-3.5" />Add workflow</button>}
        </div>
        {!role.workflows.length ? <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">No workflow is supported by the available inputs. Add one only when its details are known.</p> : (
          <>
            <div className="mt-3 flex flex-wrap gap-2">
              {role.workflows.map((item) => <button key={item.id} type="button" onClick={() => setWorkflowId(item.id)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${workflow?.id === item.id ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'}`}>{item.title || 'Untitled workflow'}</button>)}
            </div>
            {workflow && <WorkflowDetail actorName={role.name} workflow={workflow} editing={editing} onChange={(patch) => changeWorkflow(workflow.id, patch)} onRemove={() => { changeRole({ workflows: role.workflows.filter((item) => item.id !== workflow.id) }); setWorkflowId(role.workflows.find((item) => item.id !== workflow.id)?.id ?? '') }} />}
          </>
        )}
      </section>
    </div>
  )
}

function WorkflowDetail({
  actorName,
  workflow,
  editing,
  onChange,
  onRemove,
}: {
  actorName: string
  workflow: BriefUserWorkflow
  editing: boolean
  onChange: (patch: Partial<BriefUserWorkflow>) => void
  onRemove: () => void
}) {
  const relatedRequirementIds = Array.from(new Set([
    ...workflow.goal.evidence,
    ...(workflow.trigger?.evidence ?? []),
    ...workflow.preconditions.flatMap((item) => item.evidence),
    ...workflow.steps.flatMap((step) => [...step.action.evidence, ...(step.system_response?.evidence ?? [])]),
    ...workflow.expected_outcome.evidence,
    ...workflow.alternatives.flatMap((item) => [
      ...item.condition.evidence,
      ...item.steps.flatMap((step) => [...step.action.evidence, ...(step.system_response?.evidence ?? [])]),
      ...item.expected_outcome.evidence,
    ]),
  ].map((reference) => reference.requirement_id)))
  const updateStep = (id: string, patch: Partial<BriefUserWorkflow['steps'][number]>) => onChange({ steps: workflow.steps.map((step) => step.id === id ? { ...step, ...patch } : step) })
  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {editing ? <input aria-label="Workflow title" value={workflow.title} onChange={(event) => onChange({ title: event.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold outline-none focus:border-emerald-600" /> : <h4 className="text-base font-semibold text-slate-900">{workflow.title}</h4>}
          <div className="mt-2 flex flex-wrap gap-1.5"><SourceBadge status={workflow.grounding_status} />{workflow.provenance === 'client_edited' && <SourceBadge status="client_edited" />}</div>
          <p className="mt-2 text-xs text-slate-600"><span className="font-semibold text-slate-700">Actor:</span> {actorName}</p>
          {relatedRequirementIds.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Related requirements</span>{relatedRequirementIds.map((id) => <span key={id} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">{id}</span>)}</div>}
        </div>
        {editing && <button type="button" onClick={onRemove} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 className="size-3.5" />Remove workflow</button>}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <EditableStatement label="Goal" statement={workflow.goal} editing={editing} onChange={(goal) => goal && onChange({ goal })} />
        <EditableStatement label="Trigger" statement={workflow.trigger} optional editing={editing} onChange={(trigger) => onChange({ trigger })} />
      </div>
      <div className="mt-4">
        <StatementList title="Preconditions" items={workflow.preconditions} editing={editing} onChange={(preconditions) => onChange({ preconditions })} />
      </div>

      <section className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-sm font-semibold text-slate-900">Main path</h5>
          {editing && <button type="button" onClick={() => onChange({ steps: [...workflow.steps, { id: newId('client-step'), action: newStatement(), system_response: null }] })} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-semibold text-emerald-800"><Plus className="size-3.5" />Add step</button>}
        </div>
        <ol className="mt-3 space-y-3">
          {workflow.steps.map((step, index) => (
            <li key={step.id} className="relative flex gap-3">
              <div className="flex w-7 shrink-0 flex-col items-center"><span className="flex size-7 items-center justify-center rounded-full border border-emerald-200 bg-white text-xs font-bold text-emerald-800">{index + 1}</span>{index < workflow.steps.length - 1 && <span className="mt-1 h-full min-h-4 w-px bg-emerald-200" />}</div>
              <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <EditableStatement label={`User action · step ${index + 1}`} statement={step.action} editing={editing} onChange={(action) => action && updateStep(step.id, { action })} />
                  {editing && workflow.steps.length > 1 && <button type="button" aria-label={`Remove step ${index + 1}`} onClick={() => onChange({ steps: workflow.steps.filter((item) => item.id !== step.id) })} className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-4" /></button>}
                </div>
                <div className="mt-3 border-t border-slate-100 pt-3"><EditableStatement label="System response" statement={step.system_response} optional editing={editing} onChange={(system_response) => updateStep(step.id, { system_response })} /></div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4"><EditableStatement label="Expected outcome" statement={workflow.expected_outcome} editing={editing} onChange={(expected_outcome) => expected_outcome && onChange({ expected_outcome })} /></div>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <AlternativesEditor workflow={workflow} editing={editing} onChange={onChange} />
        <OpenQuestionsEditor workflow={workflow} editing={editing} onChange={onChange} />
      </div>
    </div>
  )
}

function AlternativesEditor({ workflow, editing, onChange }: { workflow: BriefUserWorkflow; editing: boolean; onChange: (patch: Partial<BriefUserWorkflow>) => void }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2"><h5 className="text-sm font-semibold text-slate-900">Alternative paths</h5>{editing && <button type="button" onClick={() => onChange({ alternatives: [...workflow.alternatives, { id: newId('client-alternative'), label: 'Alternative path', condition: newStatement(''), steps: [{ id: newId('client-step'), action: newStatement(''), system_response: null }], expected_outcome: newStatement('') }] })} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800"><Plus className="size-3.5" />Add</button>}</div>
      {!workflow.alternatives.length ? <p className="mt-2 text-sm text-slate-500">No alternative paths recorded.</p> : <div className="mt-3 space-y-3">{workflow.alternatives.map((alternative, index) => (
        <div key={alternative.id} className="rounded-lg border border-slate-200 p-3">
          <div className="flex items-start justify-between gap-2">{editing ? <input aria-label={`Alternative path ${index + 1} label`} value={alternative.label} onChange={(event) => onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, label: event.target.value } : item) })} className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm font-semibold" /> : <h6 className="text-sm font-semibold text-slate-800">{alternative.label}</h6>}{editing && <button type="button" aria-label="Remove alternative path" onClick={() => onChange({ alternatives: workflow.alternatives.filter((item) => item.id !== alternative.id) })} className="p-1 text-slate-500 hover:text-red-700"><Trash2 className="size-4" /></button>}</div>
          <div className="mt-3"><EditableStatement label="Condition" statement={alternative.condition} editing={editing} onChange={(condition) => condition && onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, condition } : item) })} /></div>
          <div className="mt-3 space-y-2">{alternative.steps.map((step, stepIndex) => <div key={step.id} className="rounded-md bg-slate-50 p-2"><EditableStatement label={`Alternative action ${stepIndex + 1}`} statement={step.action} editing={editing} onChange={(action) => action && onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, steps: item.steps.map((current) => current.id === step.id ? { ...current, action } : current) } : item) })} />{editing && <button type="button" onClick={() => onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, steps: item.steps.length > 1 ? item.steps.filter((current) => current.id !== step.id) : item.steps } : item) })} className="mt-1 text-xs text-red-700">Remove action</button>}</div>)}</div>
          {editing && <button type="button" onClick={() => onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, steps: [...item.steps, { id: newId('client-step'), action: newStatement(''), system_response: null }] } : item) })} className="mt-2 text-xs font-semibold text-emerald-800">+ Add alternative action</button>}
          <div className="mt-3 border-t border-slate-100 pt-3"><EditableStatement label="Expected outcome" statement={alternative.expected_outcome} editing={editing} onChange={(expected_outcome) => expected_outcome && onChange({ alternatives: workflow.alternatives.map((item) => item.id === alternative.id ? { ...item, expected_outcome } : item) })} /></div>
        </div>
      ))}</div>}
    </section>
  )
}

function OpenQuestionsEditor({ workflow, editing, onChange }: { workflow: BriefUserWorkflow; editing: boolean; onChange: (patch: Partial<BriefUserWorkflow>) => void }) {
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
      <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><CircleHelp className="size-4 text-amber-800" /><h5 className="text-sm font-semibold text-slate-900">Open decisions</h5></div>{editing && <button type="button" onClick={() => onChange({ open_questions: [...workflow.open_questions, { id: newId('client-question'), decision: 'Workflow decision', question: 'What should happen in this situation?', related_requirement_id: null, question_id: null, status: 'suggested' }] })} className="inline-flex items-center gap-1 text-xs font-semibold text-amber-900"><Plus className="size-3.5" />Add</button>}</div>
      {!workflow.open_questions.length ? <p className="mt-2 text-sm text-slate-600">No open decisions recorded.</p> : <div className="mt-3 space-y-3">{workflow.open_questions.map((item, index) => <div key={item.id} className="rounded-lg border border-amber-200 bg-white p-3">
        {editing ? <>
          <div className="flex gap-2"><input aria-label={`Decision ${index + 1}`} value={item.decision} onChange={(event) => onChange({ open_questions: workflow.open_questions.map((current) => current.id === item.id ? { ...current, decision: event.target.value } : current) })} className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm font-semibold" /><button type="button" aria-label="Remove open decision" onClick={() => onChange({ open_questions: workflow.open_questions.filter((current) => current.id !== item.id) })} className="p-1 text-slate-500 hover:text-red-700"><Trash2 className="size-4" /></button></div>
          <textarea aria-label={`Open question ${index + 1}`} rows={2} value={item.question} onChange={(event) => onChange({ open_questions: workflow.open_questions.map((current) => current.id === item.id ? { ...current, question: event.target.value, related_requirement_id: null, status: 'suggested' } : current) })} className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          <input aria-label="Related unresolved requirement id" value={item.related_requirement_id ?? ''} onChange={(event) => onChange({ open_questions: workflow.open_questions.map((current) => current.id === item.id ? { ...current, related_requirement_id: event.target.value || null } : current) })} placeholder="Related unresolved requirement ID (optional)" className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs" />
        </> : <><p className="text-xs font-semibold uppercase tracking-wide text-amber-900">{item.decision} · {item.status === 'unresolved' ? 'Unresolved requirement' : 'Suggested question'}</p><p className="mt-1 text-sm leading-6 text-slate-800">{item.question}</p>{item.related_requirement_id && <p className="mt-1 font-mono text-xs text-slate-500">{item.related_requirement_id}</p>}</>}
      </div>)}</div>}
    </section>
  )
}

export function PrdUserWorkflows({
  roles,
  legacySummaries,
  editing,
  onChange,
}: {
  roles: BriefUserRole[]
  legacySummaries: string[]
  editing: boolean
  onChange: (roles: BriefUserRole[]) => void
}) {
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '')
  const activeRole = useMemo(() => roles.find((role) => role.id === roleId) ?? roles[0] ?? null, [roles, roleId])
  useEffect(() => {
    if (!roles.some((role) => role.id === roleId)) setRoleId(roles[0]?.id ?? '')
  }, [roles, roleId])

  const updateRole = (next: BriefUserRole) => onChange(roles.map((role) => role.id === next.id ? next : role))
  const addRole = () => { const next = newRole(); onChange([...roles, next]); setRoleId(next.id) }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-100 bg-gradient-to-r from-emerald-50/80 to-white p-4">
        <div><p className="text-sm font-semibold text-slate-900">Project roles and user journeys</p><p className="mt-1 max-w-3xl text-xs leading-5 text-slate-600">Each supported detail links to a confirmed requirement or client answer. Suggestions and unresolved decisions stay visibly separate.</p></div>
        {editing && <button type="button" onClick={addRole} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-900"><Plus className="size-3.5" />Add role</button>}
      </div>

      {!roles.length ? (
        legacySummaries.length ? <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4"><p className="text-sm font-semibold text-slate-800">Earlier role summaries</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">{legacySummaries.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul><p className="mt-3 text-xs text-slate-500">This saved brief predates structured workflows. Add roles and workflows to organize the section.</p>{editing && <button type="button" onClick={addRole} className="mt-3 inline-flex items-center gap-1 rounded-md border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800"><Plus className="size-3.5" />Add a structured role</button>}</div> : <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center"><UserRound className="mx-auto size-7 text-slate-400" /><p className="mt-2 text-sm font-semibold text-slate-800">No roles or workflows are supported by the saved inputs yet.</p><p className="mt-1 text-sm text-slate-600">Add a role when the client has confirmed who uses the project and what they need to do.</p>{editing && <button type="button" onClick={addRole} className="mt-4 inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white"><Plus className="size-3.5" />Add role</button>}</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="rounded-xl border border-slate-200 bg-white p-3">
            <h3 className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Project roles</h3>
            <div className="space-y-1.5">{roles.map((role) => <div key={role.id} className={`flex items-start gap-1 rounded-lg border p-2 ${activeRole?.id === role.id ? 'border-emerald-200 bg-emerald-50/70' : 'border-transparent hover:bg-slate-50'}`}>
              <button type="button" onClick={() => setRoleId(role.id)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold text-slate-900">{role.name || 'Untitled role'}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{role.workflows.length} workflow{role.workflows.length === 1 ? '' : 's'}</span>
                <span className="mt-1 line-clamp-2 block text-xs leading-4 text-slate-600">{role.description.text}</span>
                {role.responsibilities[0] && <span className="mt-1 block text-[11px] leading-4 text-slate-600"><span className="font-semibold">Responsibility: </span>{role.responsibilities[0].text}</span>}
                {role.permissions[0] && <span className="mt-1 block text-[11px] leading-4 text-slate-600"><span className="font-semibold">Access: </span>{role.permissions[0].text}</span>}
              </button>
              {editing && <button type="button" aria-label={`Remove ${role.name || 'role'}`} onClick={() => { const next = roles.filter((item) => item.id !== role.id); onChange(next); if (roleId === role.id) setRoleId(next[0]?.id ?? '') }} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"><Trash2 className="size-3.5" /></button>}
            </div>)}</div>
          </aside>
          {activeRole && <RoleWorkflowDetail role={activeRole} editing={editing} onRoleChange={updateRole} />}
        </div>
      )}
    </div>
  )
}
