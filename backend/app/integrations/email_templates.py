"""Responsive HTML and plain-text transactional email templates for BriefReady."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
import html
from typing import Literal

from app.integrations.email_integration import public_app_url, support_contact_email

BRAND_NAME = "BriefReady"
BRAND_TAGLINE = "From unclear ideas to clear project agreements."


@dataclass(frozen=True, slots=True)
class RenderedEmail:
    subject: str
    preview_text: str
    text: str
    html: str


def _clean_single_line(value: str | None, *, max_length: int = 160) -> str:
    collapsed = " ".join(str(value or "").split())
    if len(collapsed) > max_length:
        return f"{collapsed[: max_length - 3].rstrip()}..."
    return collapsed


def _safe_http_url(url: str) -> str:
    cleaned = str(url or "").strip()
    if cleaned.startswith(("https://", "http://")):
        return cleaned
    return f"{public_app_url()}/dashboard"


def _format_deadline(value: datetime | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%d %b %Y, %H:%M UTC")
    return _clean_single_line(str(value), max_length=64) or None


def render_email_layout(
    *,
    subject: str,
    preview_text: str,
    eyebrow: str,
    heading: str,
    summary: str,
    cta_label: str,
    cta_url: str,
    context_rows: list[tuple[str, str]] | None = None,
    secondary_note: str | None = None,
) -> RenderedEmail:
    """Build accessible inline-CSS responsive HTML and matching plain-text email bodies."""
    clean_subject = _clean_single_line(subject, max_length=180)
    clean_preview = _clean_single_line(preview_text, max_length=180)
    clean_eyebrow = _clean_single_line(eyebrow, max_length=60)
    clean_heading = _clean_single_line(heading, max_length=160)
    clean_summary = str(summary or "").strip()
    clean_cta_label = _clean_single_line(cta_label, max_length=60) or "Open BriefReady"
    safe_url = _safe_http_url(cta_url)
    clean_rows = [
        (_clean_single_line(k, max_length=40), _clean_single_line(v, max_length=180))
        for k, v in (context_rows or [])
        if str(k).strip() and str(v).strip()
    ]
    clean_note = str(secondary_note or "").strip() if secondary_note else None

    support_email = support_contact_email()
    workspace_url = public_app_url()

    # Plain-text version
    text_lines: list[str] = [
        f"{BRAND_NAME} — {BRAND_TAGLINE}",
        "",
        clean_heading,
        clean_summary,
    ]
    if clean_rows:
        text_lines.append("")
        for label, value in clean_rows:
            text_lines.append(f"{label}: {value}")
    text_lines.extend(["", f"{clean_cta_label}: {safe_url}"])
    if clean_note:
        text_lines.extend(["", clean_note])
    text_lines.extend(["", "---", f"{BRAND_NAME} · {BRAND_TAGLINE}", f"Workspace: {workspace_url}"])
    if support_email:
        text_lines.append(f"Support: {support_email}")
    text_body = "\n".join(text_lines)

    # HTML context rows
    rows_html = ""
    if clean_rows:
        row_cells = []
        for idx, (label, value) in enumerate(clean_rows):
            border_top = "border-top:1px solid #e2ebe6;" if idx > 0 else ""
            row_cells.append(
                f"<tr>"
                f"<td style=\"padding:9px 12px;{border_top}font-size:13px;line-height:1.45;color:#475569;font-weight:600;width:36%;vertical-align:top;\">{html.escape(label)}</td>"
                f"<td style=\"padding:9px 12px;{border_top}font-size:13px;line-height:1.45;color:#0f172a;vertical-align:top;\">{html.escape(value)}</td>"
                f"</tr>"
            )
        rows_html = (
            "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" "
            "style=\"margin:20px 0 0 0;border-collapse:collapse;background-color:#f6faf8;border:1px solid #d9e6df;border-radius:8px;\">"
            + "".join(row_cells)
            + "</table>"
        )

    note_html = ""
    if clean_note:
        note_html = (
            f"<p style=\"margin:18px 0 0 0;font-size:13px;line-height:1.55;color:#475569;\">"
            f"{html.escape(clean_note)}"
            f"</p>"
        )

    support_footer_html = (
        f" &middot; Support: <a href=\"mailto:{html.escape(support_email, quote=True)}\" "
        f"style=\"color:#0b5d45;text-decoration:underline;\">{html.escape(support_email)}</a>"
        if support_email
        else ""
    )

    escaped_url = html.escape(safe_url, quote=True)
    escaped_display_url = html.escape(safe_url)

    html_body = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<title>{html.escape(clean_subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f6f3;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">{html.escape(clean_preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f6f3;padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border:1px solid #d9e6df;border-radius:12px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background-color:#0b5d45;color:#ffffff;">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;line-height:1.2;color:#ffffff;">{BRAND_NAME}</div>
            <div style="margin-top:4px;font-size:12px;line-height:1.4;color:#d6f0e5;">{BRAND_TAGLINE}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:28px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0b5d45;">{html.escape(clean_eyebrow)}</div>
            <h1 style="margin:8px 0 0 0;font-size:22px;line-height:1.3;font-weight:700;color:#0f172a;">{html.escape(clean_heading)}</h1>
            <p style="margin:12px 0 0 0;font-size:15px;line-height:1.6;color:#334155;">{html.escape(clean_summary)}</p>
            {rows_html}
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0 0;">
              <tr>
                <td align="center" style="border-radius:8px;background-color:#0b5d45;">
                  <a href="{escaped_url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:8px;">{html.escape(clean_cta_label)}</a>
                </td>
              </tr>
            </table>
            {note_html}
            <div style="margin:22px 0 0 0;padding:12px 14px;background-color:#f8faf9;border:1px solid #e2ebe6;border-radius:8px;">
              <div style="font-size:12px;font-weight:600;color:#475569;">Action link fallback</div>
              <div style="margin-top:4px;font-size:12px;line-height:1.5;word-break:break-all;color:#0f172a;">
                <a href="{escaped_url}" style="color:#0b5d45;text-decoration:underline;">{escaped_display_url}</a>
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px;background-color:#f8faf9;border-top:1px solid #e2ebe6;font-size:12px;line-height:1.55;color:#64748b;">
            Sent by <strong style="color:#0f172a;">{BRAND_NAME}</strong> &middot; <a href="{html.escape(workspace_url, quote=True)}" style="color:#0b5d45;text-decoration:underline;">Open Workspace</a>{support_footer_html}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>"""

    return RenderedEmail(
        subject=clean_subject,
        preview_text=clean_preview,
        text=text_body,
        html=html_body,
    )


def render_password_reset_email(*, reset_url: str, expires_minutes: int = 30) -> RenderedEmail:
    """Template A: Password reset notification with strict single-use link and fallback."""
    return render_email_layout(
        subject="Reset your BriefReady password",
        preview_text=f"Use your single-use password reset link within {expires_minutes} minutes.",
        eyebrow="Account Security",
        heading="Reset your BriefReady password",
        summary=(
            "We received a request to reset the password for your BriefReady account. "
            "Use the button below to choose a new password."
        ),
        cta_label="Choose a new password",
        cta_url=reset_url,
        context_rows=[
            ("Link validity", f"Single-use, expires in {expires_minutes} minutes"),
        ],
        secondary_note=(
            "If you did not request a password reset, you can safely ignore this email—your existing password "
            "will remain unchanged and active."
        ),
    )


def render_freelancer_invitation_email(
    *,
    project_title: str,
    client_name: str | None,
    invitation_message: str | None = None,
    status: str = "PENDING",
    expires_at: datetime | str | None = None,
    request_url: str,
) -> RenderedEmail:
    """Template B: Project invitation / work proposal sent to an invited freelancer."""
    rows: list[tuple[str, str]] = [
        ("Project", project_title),
        ("Invitation status", _clean_single_line(status, max_length=40)),
    ]
    if client_name:
        rows.append(("Client", client_name))
    formatted_deadline = _format_deadline(expires_at)
    if formatted_deadline:
        rows.append(("Response deadline", formatted_deadline))
    if invitation_message:
        excerpt = _clean_single_line(invitation_message, max_length=160)
        if excerpt:
            rows.append(("Client note", excerpt))

    return render_email_layout(
        subject="You\u2019ve been invited to review a BriefReady project",
        preview_text=f"Review project details and respond for {project_title}.",
        eyebrow="Project Invitation",
        heading="You\u2019ve been invited to review a project",
        summary=(
            "A client invited you to review the clarified scope, saved brief, feasibility assessment, "
            "and proposed terms before deciding whether to take on the project."
        ),
        cta_label="Review project invitation",
        cta_url=request_url,
        context_rows=rows,
        secondary_note="Sign in to BriefReady to accept, submit a counter-proposal, or decline this invitation.",
    )


def render_invitation_response_email(
    *,
    project_title: str,
    freelancer_name: str,
    accepted: bool,
    action_url: str,
    next_step: str | None = None,
) -> RenderedEmail:
    """Template C: Freelancer accepts or declines a project invitation/proposal."""
    verb = "accepted" if accepted else "declined"
    status_text = "Accepted — ready for project agreement" if accepted else "Declined by freelancer"
    summary = (
        f"{freelancer_name} accepted your invitation and terms for \"{project_title}\". "
        "You can review and proceed to the Project Services Agreement."
        if accepted
        else f"{freelancer_name} declined the invitation for \"{project_title}\". "
        "Open the workspace to invite or assign another freelancer."
    )
    rows = [
        ("Project", project_title),
        ("Freelancer", freelancer_name),
        ("Status", status_text),
    ]
    if next_step:
        rows.append(("Next step", next_step))

    return render_email_layout(
        subject=f"{freelancer_name} {verb} your BriefReady project request",
        preview_text=summary,
        eyebrow="Invitation Response",
        heading=f"Project invitation {verb}",
        summary=summary,
        cta_label="Open project proposal",
        cta_url=action_url,
        context_rows=rows,
    )


def render_project_assignment_email(
    *,
    project_title: str,
    recipient_role: Literal["FREELANCER", "CLIENT"],
    counterpart_name: str | None,
    workspace_url: str,
    activated_by_agreement: bool = False,
) -> RenderedEmail:
    """Template D: Freelancer assigned to a project (distinct copies for freelancer vs client)."""
    if recipient_role == "FREELANCER":
        subject = f"You\u2019ve been assigned to \"{project_title}\""
        heading = "You now have access to this project"
        summary = (
            "The project agreement is executed and your project workspace is now active."
            if activated_by_agreement
            else "You have been assigned to a BriefReady project and can now access the shared workspace."
        )
        rows = [("Project", project_title), ("Your access", "Active collaborator")]
        if counterpart_name:
            rows.append(("Client", counterpart_name))
        cta_label = "Open project workspace"
    else:
        subject = f"Freelancer assigned to \"{project_title}\""
        heading = "Project assignment confirmed"
        summary = (
            "The executed agreement unlocked the shared project workspace for delivery."
            if activated_by_agreement
            else "A freelancer assignment for your BriefReady project has been saved."
        )
        rows = [("Project", project_title), ("Assignment status", "Active")]
        if counterpart_name:
            rows.append(("Assigned freelancer", counterpart_name))
        cta_label = "View project workspace"

    return render_email_layout(
        subject=subject,
        preview_text=summary,
        eyebrow="Project Assignment",
        heading=heading,
        summary=summary,
        cta_label=cta_label,
        cta_url=workspace_url,
        context_rows=rows,
    )


def render_requirements_or_prd_ready_email(
    *,
    kind: Literal["requirements", "prd"],
    project_title: str,
    action_url: str,
    version: int | None = None,
    actor_needed: str = "Project owner & assigned collaborators",
) -> RenderedEmail:
    """Template E: Clarified requirements or PRD brief draft ready for review."""
    if kind == "requirements":
        subject = f"Project requirements ready for review: {project_title}"
        heading = "Project requirements are ready for review"
        summary = (
            "All required clarification decisions are recorded. Review the confirmed project requirements "
            "before generating the brief and feasibility report."
        )
        rows = [
            ("Project", project_title),
            ("Who needs to act", actor_needed),
            ("Next step", "Review confirmed requirements"),
        ]
        cta_label = "Review requirements"
    else:
        version_text = f"v{version}" if version else "Latest draft"
        subject = f"Project brief {version_text} ready for review: {project_title}"
        heading = "Project brief draft is ready for review"
        summary = (
            "A structured project brief draft has been prepared from the confirmed session decisions. "
            "Sign in to inspect sections and approve scope."
        )
        rows = [
            ("Project", project_title),
            ("Brief version", version_text),
            ("Who needs to act", actor_needed),
        ]
        cta_label = "Review project brief"

    return render_email_layout(
        subject=subject,
        preview_text=summary,
        eyebrow="Requirements & Brief",
        heading=heading,
        summary=summary,
        cta_label=cta_label,
        cta_url=action_url,
        context_rows=rows,
        secondary_note="Full brief documents remain protected inside your authenticated BriefReady workspace.",
    )


def render_feasibility_report_email(
    *,
    project_title: str,
    report_version: int,
    status_label: str,
    action_url: str,
    revised: bool = False,
) -> RenderedEmail:
    """Template F: Feasibility report generated or revised."""
    if revised:
        subject = f"Feasibility report v{report_version} revised: {project_title}"
        heading = f"Feasibility report v{report_version} updated"
        summary = "The feasibility assessment for this project was updated. Review the latest report status in BriefReady."
    else:
        subject = f"Feasibility report v{report_version} ready: {project_title}"
        heading = f"Feasibility report v{report_version} is ready"
        summary = "A new feasibility assessment is available for review, including effort, timeline, risks, and approval status."

    return render_email_layout(
        subject=subject,
        preview_text=summary,
        eyebrow="Feasibility Assessment",
        heading=heading,
        summary=summary,
        cta_label="Review feasibility report",
        cta_url=action_url,
        context_rows=[
            ("Project", project_title),
            ("Report version", f"v{report_version}"),
            ("High-level status", status_label),
        ],
        secondary_note="Plan approval requires sign-in review and is tracked separately per collaborator role.",
    )


def render_approval_or_revision_email(
    *,
    subject: str,
    heading: str,
    summary: str,
    project_title: str,
    who_needs_to_act: str,
    approval_state: str,
    action_url: str,
    version_label: str | None = None,
    cta_label: str = "Open review page",
) -> RenderedEmail:
    """Template G: Approval state transition or revision request update."""
    rows: list[tuple[str, str]] = [
        ("Project", project_title),
        ("Approval state", approval_state),
        ("Action required from", who_needs_to_act),
    ]
    if version_label:
        rows.append(("Version", version_label))

    return render_email_layout(
        subject=subject,
        preview_text=summary,
        eyebrow="Review & Approval Update",
        heading=heading,
        summary=summary,
        cta_label=cta_label,
        cta_url=action_url,
        context_rows=rows,
        secondary_note="Detailed revision notes and scope specifics are visible only after signing in to BriefReady.",
    )
