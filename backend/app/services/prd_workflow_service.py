"""Grounding and edit-preservation helpers for structured PRD workflows."""

import re
from typing import Any

from app.schemas.clarification_brief_schema import (
    BriefUserRole,
    BriefUserWorkflow,
    BriefWorkflowAlternative,
    BriefWorkflowOpenQuestion,
    BriefWorkflowStep,
    WorkflowEvidenceReference,
    WorkflowStatement,
)


def _as_dict(value: Any) -> dict[str, Any]:
    return value.model_dump() if hasattr(value, "model_dump") else dict(value or {})


def _slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")
    return (slug or "item")[:72]


def _words(value: str) -> set[str]:
    result = set()
    for word in re.findall(r"[a-z0-9]+", value.casefold()):
        if len(word) > 4 and word.endswith("ies"):
            word = word[:-3] + "y"
        elif len(word) > 5 and word.endswith("ed"):
            word = word[:-2]
        elif len(word) > 4 and word.endswith("s"):
            word = word[:-1]
        result.add(word)
    return result


_GENERIC_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
    "in", "is", "it", "of", "on", "or", "should", "that", "the", "their", "them",
    "this", "to", "via", "was", "we", "will", "with", "user", "system",
}


def _supports_statement(text: str, excerpt: str) -> bool:
    """Conservative claim check; uncertain semantic changes stay suggestions."""
    statement = text.casefold()
    evidence = excerpt.casefold()
    statement_words = _words(statement) - _GENERIC_WORDS
    evidence_words = _words(evidence) - _GENERIC_WORDS
    if not statement_words or not statement_words.issubset(evidence_words):
        return False

    # Preserve polarity and obligation. These checks intentionally prefer false
    # negatives over accepting an unsupported permission or requirement.
    negation = re.compile(r"\b(?:not|never|cannot|can't|mustn't|shouldn't|won't|without|prohibit\w*)\b")
    if bool(negation.search(statement)) != bool(negation.search(evidence)):
        return False
    modality = re.compile(r"\b(?:must|required|require|shall|need(?:s|ed)?|may|might|optional|optionally)\b")
    if set(modality.findall(statement)) != set(modality.findall(evidence)):
        return False

    # Numeric/date/duration constraints must be explicitly covered by evidence.
    values = re.compile(r"\b(?:\d+(?:[.,:]\d+)*%?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d+\s+(?:days?|weeks?|months?|years?|hours?|minutes?))\b")
    if set(values.findall(statement)) - set(values.findall(evidence)):
        return False

    # Conditions and exceptions are material scope. Require matching condition
    # markers and their content instead of allowing an unconditional rewrite.
    condition_markers = re.compile(r"\b(?:if|unless|only|after|before|when|until|except|provided)\b")
    if set(condition_markers.findall(statement)) != set(condition_markers.findall(evidence)):
        return False

    # A statement containing multiple permission/action verbs is supported only
    # when every such verb is present in the cited evidence.
    action_patterns = {
        "view": r"\b(?:view|see|read|access)\w*\b",
        "create": r"\b(?:create|add|submit|report|request|book)\w*\b",
        "edit": r"\b(?:edit|update|change|modify)\w*\b",
        "delete": r"\b(?:delete|remove|cancel)\w*\b",
        "approve": r"\b(?:approve|reject|accept|decline)\w*\b",
        "assign": r"\b(?:assign|allocate)\w*\b",
        "manage": r"\bmanage\w*\b",
        "pay": r"\b(?:pay|purchase|checkout)\w*\b",
    }
    statement_actions = {action for action, pattern in action_patterns.items() if re.search(pattern, statement)}
    evidence_actions = {action for action, pattern in action_patterns.items() if re.search(pattern, evidence)}
    if not statement_actions.issubset(evidence_actions):
        return False

    # Guard common role ownership swaps. If evidence explicitly associates an
    # action with a different actor, do not transfer it to the generated actor.
    actor_patterns = {
        "administrator": r"\b(?:admin(?:istrator)?s?)\b",
        "resident": r"\b(?:resident|tenant)s?\b",
        "committee": r"\b(?:society\s+)?committees?\b",
        "manager": r"\bmanagers?\b",
        "client": r"\bclients?\b",
        "freelancer": r"\bfreelancers?\b",
        "user": r"\busers?\b",
    }
    for action in statement_actions:
        pattern = action_patterns[action]
        # Compare actor/action pairs within clauses, not role/action presence in
        # unrelated parts of a compound quote.
        def actors_for_action(source: str) -> set[str]:
            found: set[str] = set()
            for clause in re.split(r"[.;!?]|\b(?:and|but)\b", source):
                if re.search(pattern, clause):
                    found.update(name for name, actor_pattern in actor_patterns.items() if re.search(actor_pattern, clause))
            return found
        statement_actors = actors_for_action(statement)
        evidence_actors = actors_for_action(evidence)
        if statement_actors and evidence_actors and not statement_actors.issubset(evidence_actors):
            return False

    return True


def _confirmed_source(
    requirement_id: str,
    requirements_by_id: dict[str, dict[str, Any]],
) -> tuple[str, str] | None:
    requirement = requirements_by_id.get(requirement_id)
    if not requirement or requirement.get("status") != "confirmed":
        return None
    source = requirement.get("information_source")
    if source == "original_request":
        if not (requirement.get("evidence") or {}).get("verified", False):
            return None
        text = requirement.get("source_quote") or ""
    elif source == "client_answer":
        text = requirement.get("client_answer") or ""
    else:
        return None
    return (source, text) if text.strip() else None


def _validated_references(
    refs: list[Any],
    requirements_by_id: dict[str, dict[str, Any]],
    questions_by_requirement: dict[str, dict[str, Any]],
) -> list[WorkflowEvidenceReference]:
    validated: list[WorkflowEvidenceReference] = []
    seen: set[tuple[str, str]] = set()
    for raw_ref in refs:
        ref = _as_dict(raw_ref)
        requirement_id = str(ref.get("requirement_id") or "").strip()
        excerpt = str(ref.get("excerpt") or "").strip()
        source = _confirmed_source(requirement_id, requirements_by_id)
        if source is None or not excerpt or excerpt not in source[1]:
            continue
        identity = (requirement_id, excerpt.casefold())
        if identity in seen:
            continue
        seen.add(identity)
        question = questions_by_requirement.get(requirement_id)
        validated.append(
            WorkflowEvidenceReference(
                requirement_id=requirement_id,
                information_source=source[0],
                excerpt=excerpt,
                question_id=question.get("id") if question and source[0] == "client_answer" else None,
            )
        )
    return validated


def _statement(
    raw: Any,
    *,
    statement_id: str,
    requirements_by_id: dict[str, dict[str, Any]],
    questions_by_requirement: dict[str, dict[str, Any]],
) -> WorkflowStatement:
    value = _as_dict(raw)
    text = str(value.get("text") or "").strip()
    references = _validated_references(
        value.get("evidence") or [], requirements_by_id, questions_by_requirement
    )
    is_supported = bool(references) and _supports_statement(
        text,
        " ".join(reference.excerpt for reference in references),
    )
    return WorkflowStatement(
        id=statement_id,
        text=text,
        evidence=references,
        support_status="supported" if is_supported else "suggested",
        provenance="ai_generated",
    )


def _workflow_question(
    raw: Any,
    *,
    question_id: str,
    unresolved_ids: set[str],
    questions_by_requirement: dict[str, dict[str, Any]],
) -> BriefWorkflowOpenQuestion:
    value = _as_dict(raw)
    related_id = value.get("related_requirement_id")
    related_id = str(related_id).strip() if related_id else None
    if related_id not in unresolved_ids:
        related_id = None
    return BriefWorkflowOpenQuestion(
        id=question_id,
        decision=str(value.get("decision") or "Workflow detail").strip(),
        question=str(value.get("question") or "Please clarify this workflow detail.").strip(),
        related_requirement_id=related_id,
        question_id=(questions_by_requirement.get(related_id) or {}).get("id") if related_id else None,
        status="unresolved" if related_id else "suggested",
    )


def normalize_generated_user_roles(
    drafts: list[Any],
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Validate model evidence, attach stable ids, and label unsupported content as suggested."""
    requirements_by_id = {
        str(item.get("id")): item for item in requirements if item.get("id")
    }
    questions_by_requirement = {
        str(item.get("requirement_id")): item
        for item in questions
        if item.get("requirement_id")
    }
    unresolved_ids = {
        requirement_id
        for requirement_id, item in requirements_by_id.items()
        if item.get("status") in {"unclear", "missing"}
    }

    roles: list[BriefUserRole] = []
    seen_roles: set[str] = set()
    for role_draft in drafts[:12]:
        role = _as_dict(role_draft)
        name = str(role.get("name") or "").strip()
        name_key = name.casefold()
        if not name or name_key in seen_roles:
            continue
        seen_roles.add(name_key)
        role_id = f"role-{_slug(name)}-{len(roles) + 1}"
        role_evidence = _validated_references(
            role.get("evidence") or [], requirements_by_id, questions_by_requirement
        )
        role_words = _words(name)
        role_evidence = [
            ref for ref in role_evidence
            if role_words and role_words.issubset(_words(ref.excerpt))
        ]

        def statement_list(field: str) -> list[WorkflowStatement]:
            return [
                _statement(
                    item,
                    statement_id=f"{role_id}-{field}-{index + 1}",
                    requirements_by_id=requirements_by_id,
                    questions_by_requirement=questions_by_requirement,
                )
                for index, item in enumerate(role.get(field) or [])
                if str(_as_dict(item).get("text") or "").strip()
            ]

        workflows: list[BriefUserWorkflow] = []
        seen_workflows: set[str] = set()
        for workflow_index, raw_workflow in enumerate(role.get("workflows") or []):
            workflow = _as_dict(raw_workflow)
            title = str(workflow.get("title") or "").strip()
            title_key = title.casefold()
            if not title or title_key in seen_workflows:
                continue
            seen_workflows.add(title_key)
            workflow_id = f"workflow-{_slug(title)}-{workflow_index + 1}"

            def make_statement(raw: Any, field: str) -> WorkflowStatement:
                return _statement(
                    raw,
                    statement_id=f"{workflow_id}-{field}",
                    requirements_by_id=requirements_by_id,
                    questions_by_requirement=questions_by_requirement,
                )

            steps = [
                BriefWorkflowStep(
                    id=f"{workflow_id}-step-{step_index + 1}",
                    action=make_statement(step.get("action"), f"step-{step_index + 1}-action"),
                    system_response=(
                        make_statement(step["system_response"], f"step-{step_index + 1}-response")
                        if step.get("system_response") else None
                    ),
                )
                for step_index, step in enumerate(map(_as_dict, workflow.get("steps") or []))
                if str(_as_dict(step.get("action")).get("text") or "").strip()
            ]
            if not steps:
                continue

            alternatives: list[BriefWorkflowAlternative] = []
            seen_alternatives: set[str] = set()
            for alternative_index, raw_alternative in enumerate(workflow.get("alternatives") or []):
                alternative = _as_dict(raw_alternative)
                label = str(alternative.get("label") or "").strip()
                if not label or label.casefold() in seen_alternatives:
                    continue
                seen_alternatives.add(label.casefold())
                alt_id = f"{workflow_id}-alternative-{_slug(label)}-{alternative_index + 1}"
                alt_steps = [
                    BriefWorkflowStep(
                        id=f"{alt_id}-step-{step_index + 1}",
                        action=_statement(
                            step.get("action"), statement_id=f"{alt_id}-step-{step_index + 1}-action",
                            requirements_by_id=requirements_by_id,
                            questions_by_requirement=questions_by_requirement,
                        ),
                        system_response=(
                            _statement(
                                step["system_response"],
                                statement_id=f"{alt_id}-step-{step_index + 1}-response",
                                requirements_by_id=requirements_by_id,
                                questions_by_requirement=questions_by_requirement,
                            ) if step.get("system_response") else None
                        ),
                    )
                    for step_index, step in enumerate(map(_as_dict, alternative.get("steps") or []))
                    if str(_as_dict(step.get("action")).get("text") or "").strip()
                ]
                if not alt_steps:
                    continue
                alternatives.append(
                    BriefWorkflowAlternative(
                        id=alt_id,
                        label=label,
                        condition=_statement(
                            alternative.get("condition"), statement_id=f"{alt_id}-condition",
                            requirements_by_id=requirements_by_id,
                            questions_by_requirement=questions_by_requirement,
                        ),
                        steps=alt_steps,
                        expected_outcome=_statement(
                            alternative.get("expected_outcome"), statement_id=f"{alt_id}-outcome",
                            requirements_by_id=requirements_by_id,
                            questions_by_requirement=questions_by_requirement,
                        ),
                    )
                )

            open_questions = [
                _workflow_question(
                    item,
                    question_id=f"{workflow_id}-question-{index + 1}",
                    unresolved_ids=unresolved_ids,
                    questions_by_requirement=questions_by_requirement,
                )
                for index, item in enumerate(workflow.get("open_questions") or [])
                if str(_as_dict(item).get("question") or "").strip()
            ]
            core_statements = [make_statement(workflow.get("goal"), f"workflow-{workflow_index + 1}-goal")]
            core_statements.extend(step.action for step in steps)
            core_statements.append(make_statement(workflow.get("expected_outcome"), f"workflow-{workflow_index + 1}-outcome"))
            if workflow.get("trigger"):
                core_statements.append(make_statement(workflow["trigger"], f"workflow-{workflow_index + 1}-trigger"))
            core_statements.extend(
                make_statement(item, f"workflow-{workflow_index + 1}-precondition-{index + 1}")
                for index, item in enumerate(workflow.get("preconditions") or [])
            )
            core_statements.extend(step.system_response for step in steps if step.system_response)
            core_statements.extend(
                statement
                for alternative in alternatives
                for statement in [alternative.condition, alternative.expected_outcome]
            )
            core_statements.extend(
                step.action
                for alternative in alternatives
                for step in alternative.steps
            )
            if all(item.support_status == "supported" for item in core_statements):
                grounding_status = "supported"
            elif any(item.support_status == "supported" for item in core_statements):
                grounding_status = "partially_supported"
            else:
                grounding_status = "suggested"
            workflows.append(
                BriefUserWorkflow(
                    id=workflow_id,
                    actor_role_id=role_id,
                    title=title,
                    goal=make_statement(workflow.get("goal"), f"workflow-{workflow_index + 1}-goal"),
                    trigger=(
                        make_statement(workflow["trigger"], f"workflow-{workflow_index + 1}-trigger")
                        if workflow.get("trigger") else None
                    ),
                    preconditions=[
                        make_statement(item, f"workflow-{workflow_index + 1}-precondition-{index + 1}")
                        for index, item in enumerate(workflow.get("preconditions") or [])
                        if str(_as_dict(item).get("text") or "").strip()
                    ],
                    steps=steps,
                    expected_outcome=make_statement(
                        workflow.get("expected_outcome"), f"workflow-{workflow_index + 1}-outcome"
                    ),
                    alternatives=alternatives,
                    open_questions=open_questions,
                    grounding_status=grounding_status,
                )
            )

        roles.append(
            BriefUserRole(
                id=role_id,
                name=name,
                description=_statement(
                    role.get("description"), statement_id=f"{role_id}-description",
                    requirements_by_id=requirements_by_id,
                    questions_by_requirement=questions_by_requirement,
                ),
                responsibilities=statement_list("responsibilities"),
                permissions=statement_list("permissions"),
                actions=statement_list("actions"),
                relevant_features=statement_list("relevant_features"),
                evidence=role_evidence,
                source_status="confirmed" if role_evidence else "suggested",
                workflows=workflows,
            )
        )
    return [role.model_dump() for role in roles]


def _reconcile_statement(new: WorkflowStatement, old: WorkflowStatement | None) -> WorkflowStatement:
    if old is not None and new.text == old.text:
        return old
    return new.model_copy(update={
        "evidence": [],
        "support_status": "client_edited",
        "provenance": "client_edited",
    })


def _reconcile_step(new: BriefWorkflowStep, old: BriefWorkflowStep | None) -> BriefWorkflowStep:
    old_response = old.system_response if old else None
    response = None
    if new.system_response is not None:
        response = _reconcile_statement(new.system_response, old_response)
    return BriefWorkflowStep(
        id=new.id,
        action=_reconcile_statement(new.action, old.action if old else None),
        system_response=response,
    )


def _reconcile_workflow(new: BriefUserWorkflow, old: BriefUserWorkflow | None) -> BriefUserWorkflow:
    old_steps = {step.id: step for step in old.steps} if old else {}
    old_preconditions = {item.id: item for item in old.preconditions} if old else {}
    old_alternatives = {item.id: item for item in old.alternatives} if old else {}
    steps = [_reconcile_step(step, old_steps.get(step.id)) for step in new.steps]
    alternatives = []
    for alt in new.alternatives:
        old_alt = old_alternatives.get(alt.id)
        old_alt_steps = {step.id: step for step in old_alt.steps} if old_alt else {}
        alternatives.append(BriefWorkflowAlternative(
            id=alt.id,
            label=alt.label,
            condition=_reconcile_statement(alt.condition, old_alt.condition if old_alt else None),
            steps=[_reconcile_step(step, old_alt_steps.get(step.id)) for step in alt.steps],
            expected_outcome=_reconcile_statement(
                alt.expected_outcome, old_alt.expected_outcome if old_alt else None
            ),
        ))
    old_question_ids = {item.id: item for item in old.open_questions} if old else {}
    open_questions = []
    for item in new.open_questions:
        previous = old_question_ids.get(item.id)
        if previous and (
            item.question,
            item.decision,
            item.related_requirement_id,
        ) == (
            previous.question,
            previous.decision,
            previous.related_requirement_id,
        ):
            open_questions.append(previous)
        else:
            open_questions.append(item.model_copy(update={"status": "suggested"}))
    def signature(flow: BriefUserWorkflow) -> tuple[Any, ...]:
        return (
            flow.title,
            flow.goal.text,
            flow.trigger.text if flow.trigger else None,
            tuple(item.text for item in flow.preconditions),
            tuple((step.action.text, step.system_response.text if step.system_response else None) for step in flow.steps),
            flow.expected_outcome.text,
            tuple((
                alt.label,
                alt.condition.text,
                tuple((step.action.text, step.system_response.text if step.system_response else None) for step in alt.steps),
                alt.expected_outcome.text,
            ) for alt in flow.alternatives),
            tuple((item.decision, item.question, item.related_requirement_id) for item in flow.open_questions),
        )

    workflow_changed = old is None or signature(new) != signature(old)
    goal = _reconcile_statement(new.goal, old.goal if old else None)
    trigger = (
        _reconcile_statement(new.trigger, old.trigger if old and old.trigger else None)
        if new.trigger else None
    )
    preconditions = [
        _reconcile_statement(item, old_preconditions.get(item.id)) for item in new.preconditions
    ]
    expected_outcome = _reconcile_statement(
        new.expected_outcome, old.expected_outcome if old else None
    )
    support_statements = [goal, expected_outcome, *(step.action for step in steps)]
    support_statements.extend(item for item in [trigger] if item)
    support_statements.extend(preconditions)
    support_statements.extend(step.system_response for step in steps if step.system_response)
    support_statements.extend(
        statement
        for alternative in alternatives
        for statement in [alternative.condition, alternative.expected_outcome]
    )
    support_statements.extend(
        step.action
        for alternative in alternatives
        for step in alternative.steps
    )
    if all(item.support_status == "supported" for item in support_statements):
        next_grounding_status = "supported"
    elif any(item.support_status == "supported" for item in support_statements):
        next_grounding_status = "partially_supported"
    else:
        next_grounding_status = "suggested"
    return BriefUserWorkflow(
        id=new.id,
        actor_role_id=new.actor_role_id,
        title=new.title,
        goal=goal,
        trigger=trigger,
        preconditions=preconditions,
        steps=steps,
        expected_outcome=expected_outcome,
        alternatives=alternatives,
        open_questions=open_questions,
        grounding_status=old.grounding_status if old and not workflow_changed else next_grounding_status,
        provenance=("client_edited" if workflow_changed else old.provenance if old else "client_edited"),
    )


def reconcile_client_user_roles(
    incoming: list[BriefUserRole],
    existing_roles: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Preserve evidence only for unchanged text; mark newly entered content as client-edited."""
    previous_roles = {
        str(item.get("id")): BriefUserRole.model_validate(item)
        for item in existing_roles
        if item.get("id")
    }
    result: list[BriefUserRole] = []
    for role in incoming:
        old = previous_roles.get(role.id)
        name_changed = old is None or role.name != old.name
        old_workflows = {workflow.id: workflow for workflow in old.workflows} if old else {}
        workflows = [
            _reconcile_workflow(workflow, old_workflows.get(workflow.id))
            for workflow in role.workflows
        ]
        old_lists = {
            "responsibilities": {item.id: item for item in old.responsibilities} if old else {},
            "permissions": {item.id: item for item in old.permissions} if old else {},
            "actions": {item.id: item for item in old.actions} if old else {},
            "relevant_features": {item.id: item for item in old.relevant_features} if old else {},
        }
        reconciled_lists = {
            field: [_reconcile_statement(item, old_lists[field].get(item.id)) for item in getattr(role, field)]
            for field in old_lists
        }
        description = _reconcile_statement(role.description, old.description if old else None)
        changed = old is None or name_changed or description.text != old.description.text or any(
            [item.text for item in reconciled_lists[field]]
            != [item.text for item in getattr(old, field)]
            for field in reconciled_lists
        ) or [
            (workflow.title, workflow.goal.text, tuple(step.action.text for step in workflow.steps))
            for workflow in workflows
        ] != [
            (workflow.title, workflow.goal.text, tuple(step.action.text for step in workflow.steps))
            for workflow in old.workflows
        ] or any(workflow.provenance == "client_edited" for workflow in workflows)
        evidence = [] if name_changed else old.evidence
        source_status = "client_edited" if name_changed else old.source_status
        result.append(BriefUserRole(
            id=role.id,
            name=role.name,
            description=description,
            responsibilities=reconciled_lists["responsibilities"],
            permissions=reconciled_lists["permissions"],
            actions=reconciled_lists["actions"],
            relevant_features=reconciled_lists["relevant_features"],
            evidence=evidence,
            source_status=source_status,
            provenance=("client_edited" if changed else old.provenance if old else "client_edited"),
            workflows=workflows,
        ))
    return [role.model_dump() for role in result]


def validate_open_question_links(
    roles: list[dict[str, Any]],
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Keep workflow questions linked only to real unresolved session decisions."""
    unresolved_ids = {
        str(item.get("id"))
        for item in requirements
        if item.get("id") and item.get("status") in {"unclear", "missing"}
    }
    question_by_requirement = {
        str(item.get("requirement_id")): item
        for item in questions
        if item.get("id") and item.get("requirement_id") and item.get("active", True)
    }
    safe_roles = []
    for raw_role in roles:
        role = dict(raw_role)
        safe_workflows = []
        for raw_workflow in role.get("workflows", []):
            workflow = dict(raw_workflow)
            safe_questions = []
            for raw_question in workflow.get("open_questions", []):
                item = dict(raw_question)
                related_id = item.get("related_requirement_id")
                linked_question = question_by_requirement.get(str(related_id)) if related_id else None
                if str(related_id) not in unresolved_ids or linked_question is None:
                    item.update(related_requirement_id=None, question_id=None, status="suggested")
                else:
                    item.update(
                        related_requirement_id=str(related_id),
                        question_id=str(linked_question["id"]),
                        status="unresolved",
                    )
                safe_questions.append(item)
            workflow["open_questions"] = safe_questions
            safe_workflows.append(workflow)
        role["workflows"] = safe_workflows
        safe_roles.append(role)
    return safe_roles


def revalidate_preserved_user_roles(
    roles: list[dict[str, Any]],
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Keep authored content across brief versions while refreshing its evidence status."""
    requirements_by_id = {str(item.get("id")): item for item in requirements if item.get("id")}
    questions_by_requirement = {
        str(item.get("requirement_id")): item
        for item in questions
        if item.get("requirement_id") and item.get("active", True)
    }

    def statement(raw: Any) -> WorkflowStatement:
        value = WorkflowStatement.model_validate(raw)
        if value.provenance == "client_edited":
            return value.model_copy(update={"evidence": [], "support_status": "client_edited"})
        references = _validated_references(value.evidence, requirements_by_id, questions_by_requirement)
        references = [ref for ref in references if _supports_statement(value.text, ref.excerpt)]
        return value.model_copy(update={
            "evidence": references,
            "support_status": "supported" if references else "suggested",
        })

    output: list[dict[str, Any]] = []
    for raw_role in roles:
        role = BriefUserRole.model_validate(raw_role)
        evidence = [
            ref for ref in _validated_references(role.evidence, requirements_by_id, questions_by_requirement)
            if _words(role.name) and _words(role.name).issubset(_words(ref.excerpt))
        ]
        workflows: list[BriefUserWorkflow] = []
        for workflow in role.workflows:
            steps = [BriefWorkflowStep(
                id=step.id,
                action=statement(step.action),
                system_response=statement(step.system_response) if step.system_response else None,
            ) for step in workflow.steps]
            alternatives = [BriefWorkflowAlternative(
                id=alternative.id,
                label=alternative.label,
                condition=statement(alternative.condition),
                steps=[BriefWorkflowStep(
                    id=step.id,
                    action=statement(step.action),
                    system_response=statement(step.system_response) if step.system_response else None,
                ) for step in alternative.steps],
                expected_outcome=statement(alternative.expected_outcome),
            ) for alternative in workflow.alternatives]
            core = [statement(workflow.goal), statement(workflow.expected_outcome)]
            if workflow.trigger:
                core.append(statement(workflow.trigger))
            core.extend(statement(item) for item in workflow.preconditions)
            core.extend(step.action for step in steps)
            core.extend(step.system_response for step in steps if step.system_response)
            core.extend(value for alternative in alternatives for value in [alternative.condition, alternative.expected_outcome])
            core.extend(step.action for alternative in alternatives for step in alternative.steps)
            if all(item.support_status == "supported" for item in core):
                grounding_status = "supported"
            elif any(item.support_status == "supported" for item in core):
                grounding_status = "partially_supported"
            else:
                grounding_status = "suggested"
            workflows.append(BriefUserWorkflow(
                id=workflow.id,
                actor_role_id=role.id,
                title=workflow.title,
                goal=statement(workflow.goal),
                trigger=statement(workflow.trigger) if workflow.trigger else None,
                preconditions=[statement(item) for item in workflow.preconditions],
                steps=steps,
                expected_outcome=statement(workflow.expected_outcome),
                alternatives=alternatives,
                open_questions=workflow.open_questions,
                grounding_status=grounding_status,
                provenance=workflow.provenance,
            ))
        source_status = "confirmed" if evidence else (
            "client_edited" if role.source_status == "client_edited" or role.provenance == "client_edited" else "suggested"
        )
        output.append(BriefUserRole(
            id=role.id,
            name=role.name,
            description=statement(role.description),
            responsibilities=[statement(item) for item in role.responsibilities],
            permissions=[statement(item) for item in role.permissions],
            actions=[statement(item) for item in role.actions],
            relevant_features=[statement(item) for item in role.relevant_features],
            evidence=evidence,
            source_status=source_status,
            provenance=role.provenance,
            workflows=workflows,
        ))
    return validate_open_question_links(
        [role.model_dump() for role in output], requirements, questions
    )
