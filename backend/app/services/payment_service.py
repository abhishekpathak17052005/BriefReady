"""Milestone-Based Payment Ledger, Gateway Verification, Route Transfers, Refunds & Webhooks."""

from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any
from uuid import uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.config import get_settings
from app.database.mongodb import (
    freelancer_payout_accounts_collection,
    payment_gateway_events_collection,
    payment_transactions_collection,
    payment_transfers_collection,
    project_milestones_collection,
    project_payment_obligations_collection,
)
from app.integrations.payment_gateway import (
    PaymentGatewayRejected,
    PaymentGatewayUnavailable,
    get_payment_gateway_adapter,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.project_progress_schema import (
    CheckoutSessionResponse,
    FreelancerPayoutAccountPayload,
    FreelancerPayoutAccountResponse,
    PaymentObligationDetail,
    PaymentTransactionItem,
    PaymentTransferItem,
    ProjectPaymentsOverview,
    RefundPaymentPayload,
    VerifyPaymentPayload,
)
from app.security.resource_access import SessionIdentifier
from app.services.notification_service import create_notification
from app.services.project_progress_service import _load_authorized_execution, _safe_float
from app.utils.exceptions import (
    ConflictError,
    DatabaseError,
    ForbiddenError,
    InvalidInputError,
    NotFoundError,
)

logger = logging.getLogger("briefready")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _to_txn_item(doc: dict) -> PaymentTransactionItem:
    return PaymentTransactionItem(
        internal_transaction_id=str(doc["internal_transaction_id"]),
        payment_obligation_id=str(doc["payment_obligation_id"]),
        gateway_name=str(doc.get("gateway_name") or "razorpay"),
        gateway_order_id=doc.get("gateway_order_id"),
        gateway_payment_id=doc.get("gateway_payment_id"),
        transaction_amount=_safe_float(doc.get("transaction_amount")),
        currency=str(doc.get("currency") or "INR"),
        payment_status=doc.get("payment_status") or "CHECKOUT_CREATED",
        failure_reason=doc.get("failure_reason"),
        provider_event_reference=doc.get("provider_event_reference"),
        verified_at=doc.get("verified_at"),
        created_at=doc["created_at"],
    )


def _to_transfer_item(doc: dict) -> PaymentTransferItem:
    return PaymentTransferItem(
        transfer_id=str(doc["transfer_id"]),
        payment_transaction_id=str(doc["payment_transaction_id"]),
        payee_id=str(doc["payee_id"]),
        gateway_transfer_id=doc.get("gateway_transfer_id"),
        amount=_safe_float(doc.get("amount")),
        currency=str(doc.get("currency") or "INR"),
        transfer_status=doc.get("transfer_status") or "PENDING",
        settlement_reference=doc.get("settlement_reference"),
        failure_reason=doc.get("failure_reason"),
        settled_at=doc.get("settled_at"),
        created_at=doc["created_at"],
    )


def get_project_payments_overview(session_id: SessionIdentifier, actor: AuthUser) -> ProjectPaymentsOverview:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    sid = str(exec_doc["session_id"])

    obl_col = project_payment_obligations_collection()
    txn_col = payment_transactions_collection()
    trf_col = payment_transfers_collection()
    payout_col = freelancer_payout_accounts_collection()
    if obl_col is None:
        raise DatabaseError("Payment storage is unavailable")

    obligations_raw = list(obl_col.find({"session_id": sid}).sort("created_at", 1))
    obl_ids = [str(o["payment_obligation_id"]) for o in obligations_raw]

    txns_raw = (
        list(txn_col.find({"payment_obligation_id": {"$in": obl_ids}}).sort("created_at", -1))
        if (txn_col is not None and obl_ids)
        else []
    )
    txn_ids = [str(t["internal_transaction_id"]) for t in txns_raw]
    transfers_raw = (
        list(trf_col.find({"payment_transaction_id": {"$in": txn_ids}}).sort("created_at", -1))
        if (trf_col is not None and txn_ids)
        else []
    )

    latest_txn_by_obl: dict[str, PaymentTransactionItem] = {}
    for t in txns_raw:
        oid = str(t["payment_obligation_id"])
        if oid not in latest_txn_by_obl:
            latest_txn_by_obl[oid] = _to_txn_item(t)

    latest_trf_by_txn: dict[str, PaymentTransferItem] = {}
    for tr in transfers_raw:
        tid = str(tr["payment_transaction_id"])
        if tid not in latest_trf_by_txn:
            latest_trf_by_txn[tid] = _to_transfer_item(tr)

    obligations: list[PaymentObligationDetail] = []
    for o in obligations_raw:
        oid = str(o["payment_obligation_id"])
        ltxn = latest_txn_by_obl.get(oid)
        ltrf = latest_trf_by_txn.get(ltxn.internal_transaction_id) if ltxn else None
        obligations.append(
            PaymentObligationDetail(
                payment_obligation_id=oid,
                execution_id=str(o["execution_id"]),
                session_id=sid,
                milestone_id=str(o["milestone_id"]),
                milestone_title=str(o["milestone_title"]),
                linked_phase_id=o.get("linked_phase_id"),
                due_condition=str(o.get("due_condition") or ""),
                due_date=o.get("due_date"),
                payer_id=str(o["payer_id"]),
                payee_id=str(o["payee_id"]),
                gross_amount=_safe_float(o.get("gross_amount")),
                currency=str(o.get("currency") or "INR"),
                platform_fee=_safe_float(o.get("platform_fee")),
                net_amount=_safe_float(o.get("net_amount")),
                status=o.get("status") or "NOT_DUE",
                transfer_status=o.get("transfer_status") or "NOT_ELIGIBLE",
                agreement_reference=o.get("agreement_reference"),
                latest_transaction=ltxn,
                latest_transfer=ltrf,
                created_at=o["created_at"],
                updated_at=o["updated_at"],
            )
        )

    total_agreed = round(_safe_float(exec_doc.get("total_agreed_amount")), 2) or round(
        sum(o.gross_amount for o in obligations), 2
    )
    amount_paid = round(sum(o.gross_amount for o in obligations if o.status == "PAID"), 2)
    amount_refunded = round(sum(o.gross_amount for o in obligations if o.status in {"REFUNDED", "PARTIALLY_REFUNDED"}), 2)
    amount_pending = round(max(0.0, total_agreed - amount_paid), 2)
    failed_count = sum(1 for t in txns_raw if t.get("payment_status") == "FAILED")
    total_transferred = round(
        sum(_safe_float(tr.get("amount")) for tr in transfers_raw if tr.get("transfer_status") == "TRANSFERRED"), 2
    )

    payout_status = "NOT_CONFIGURED"
    if payout_col is not None:
        pa = payout_col.find_one({"freelancer_id": str(exec_doc.get("freelancer_id") or "")})
        if pa:
            payout_status = str(pa.get("kyc_status") or "PENDING_VERIFICATION")

    upcoming = next((o for o in obligations if o.status == "DUE"), None) or next(
        (o for o in obligations if o.status == "NOT_DUE"), None
    )

    return ProjectPaymentsOverview(
        session_id=sid,
        execution_id=str(exec_doc["execution_id"]),
        agreement_reference=exec_doc.get("agreement_reference"),
        currency=str(exec_doc.get("currency") or "INR"),
        total_agreed_amount=total_agreed,
        amount_paid=amount_paid,
        amount_pending=amount_pending,
        amount_refunded=amount_refunded,
        failed_payments_count=failed_count,
        total_transferred_to_freelancer=total_transferred,
        platform_fee_percent=_safe_float(get_settings().platform_fee_percent),
        payout_account_status=payout_status,
        upcoming_milestone=upcoming,
        obligations=obligations,
        transactions=[_to_txn_item(t) for t in txns_raw],
        transfers=[_to_transfer_item(tr) for tr in transfers_raw],
    )


def get_milestone_payment_detail(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser,
) -> PaymentObligationDetail:
    overview = get_project_payments_overview(session_id, actor)
    found = next((o for o in overview.obligations if o.milestone_id == milestone_id), None)
    if found is None:
        raise NotFoundError("Milestone payment obligation was not found")
    return found


def create_milestone_checkout(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser,
) -> CheckoutSessionResponse:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    if actor.role != "CLIENT" or str(exec_doc.get("client_id")) != actor.id:
        raise ForbiddenError("Only the project client can initiate milestone payments.")

    sid = str(exec_doc["session_id"])
    obl_col = project_payment_obligations_collection()
    ms_col = project_milestones_collection()
    txn_col = payment_transactions_collection()
    if obl_col is None or txn_col is None:
        raise DatabaseError("Payment storage is unavailable")

    obl = obl_col.find_one({"session_id": sid, "milestone_id": milestone_id})
    if obl is None:
        raise NotFoundError("Milestone payment obligation was not found")

    if obl.get("status") == "PAID":
        raise ConflictError("This milestone has already been paid.")
    if obl.get("status") not in {"DUE", "CHECKOUT_CREATED", "FAILED", "CANCELLED"}:
        raise ConflictError(
            f"Milestone \"{obl.get('milestone_title')}\" is currently {obl.get('status')} and not yet due for payment."
        )

    gross_amount = round(_safe_float(obl.get("gross_amount")), 2)
    if gross_amount <= 0:
        raise InvalidInputError("Agreed milestone amount must be greater than zero.")
    amount_minor = int(round(gross_amount * 100))
    currency = str(obl.get("currency") or "INR").upper()

    internal_txn_id = f"TXN-{uuid4().hex[:12].upper()}"
    adapter = get_payment_gateway_adapter()
    try:
        order = adapter.create_payment_order(
            amount_minor=amount_minor,
            currency=currency,
            receipt=internal_txn_id,
            notes={
                "session_id": sid,
                "execution_id": str(exec_doc["execution_id"]),
                "milestone_id": milestone_id,
                "payment_obligation_id": str(obl["payment_obligation_id"]),
            },
        )
    except (PaymentGatewayUnavailable, PaymentGatewayRejected) as exc:
        raise ConflictError(str(exc)) from exc

    now = _now()
    txn_doc = {
        "_id": internal_txn_id,
        "internal_transaction_id": internal_txn_id,
        "payment_obligation_id": str(obl["payment_obligation_id"]),
        "session_id": sid,
        "gateway_name": order.gateway_name,
        "gateway_order_id": order.gateway_order_id,
        "gateway_payment_id": None,
        "transaction_amount": gross_amount,
        "currency": currency,
        "payment_status": "CHECKOUT_CREATED",
        "failure_reason": None,
        "provider_event_reference": None,
        "verified_at": None,
        "created_at": now,
    }
    txn_col.insert_one(txn_doc)

    obl_col.update_one(
        {"payment_obligation_id": obl["payment_obligation_id"]},
        {"$set": {"status": "CHECKOUT_CREATED", "updated_at": now}},
    )
    if ms_col is not None:
        ms_col.update_one(
            {"session_id": sid, "milestone_id": milestone_id},
            {"$set": {"status": "CHECKOUT_CREATED", "updated_at": now}},
        )

    create_notification(
        recipient_id=actor.id,
        notification_type="PAYMENT_INITIATED",
        title=f"Checkout initiated for {obl['milestone_title']}",
        message=f"Payment order {order.gateway_order_id} created for {currency} {gross_amount:,.2f}.",
        related_session_id=sid,
        link=f"/dashboard/project-progress/{sid}?tab=payments",
    )

    return CheckoutSessionResponse(
        internal_transaction_id=internal_txn_id,
        payment_obligation_id=str(obl["payment_obligation_id"]),
        milestone_id=milestone_id,
        milestone_title=str(obl["milestone_title"]),
        gateway_name=order.gateway_name,
        gateway_key_id=order.key_id,
        gateway_order_id=order.gateway_order_id,
        amount_minor=order.amount_minor,
        amount=gross_amount,
        currency=currency,
        status="CHECKOUT_CREATED",
    )


def _attempt_freelancer_transfer(obl: dict, txn: dict) -> None:
    """Trigger gateway transfer if Route is enabled and freelancer has an active linked account."""
    trf_col = payment_transfers_collection()
    obl_col = project_payment_obligations_collection()
    payout_col = freelancer_payout_accounts_collection()
    if trf_col is None or obl_col is None:
        return

    now = _now()
    payee_id = str(obl["payee_id"])
    net_amount = round(_safe_float(obl.get("net_amount")), 2)
    currency = str(obl.get("currency") or "INR").upper()
    txn_id = str(txn["internal_transaction_id"])

    existing_trf = trf_col.find_one({"payment_transaction_id": txn_id})
    if existing_trf is not None:
        return

    settings = get_settings()
    payout_acc = payout_col.find_one({"freelancer_id": payee_id}) if payout_col is not None else None
    linked_id = (payout_acc or {}).get("linked_account_id")
    is_active = (payout_acc or {}).get("kyc_status") == "ACTIVE"

    if not settings.razorpay_route_enabled or not linked_id or not is_active:
        transfer_id = f"TRF-{uuid4().hex[:12].upper()}"
        trf_status = "NOT_ELIGIBLE" if not linked_id or not is_active else "PENDING"
        trf_col.insert_one(
            {
                "_id": transfer_id,
                "transfer_id": transfer_id,
                "payment_transaction_id": txn_id,
                "payee_id": payee_id,
                "gateway_transfer_id": None,
                "amount": net_amount,
                "currency": currency,
                "transfer_status": trf_status,
                "settlement_reference": None,
                "failure_reason": (
                    "Freelancer linked payout account is not active yet."
                    if trf_status == "NOT_ELIGIBLE"
                    else "Awaiting Razorpay Route transfer processing."
                ),
                "settled_at": None,
                "created_at": now,
            }
        )
        obl_col.update_one(
            {"payment_obligation_id": obl["payment_obligation_id"]},
            {"$set": {"transfer_status": trf_status, "updated_at": now}},
        )
        create_notification(
            recipient_id=payee_id,
            notification_type="FREELANCER_TRANSFER_PENDING",
            title=f"Client payment received for {obl['milestone_title']}",
            message=(
                f"Client paid {currency} {_safe_float(obl.get('gross_amount')):,.2f}. "
                + (
                    "Complete linked payout account onboarding to enable automatic transfers."
                    if trf_status == "NOT_ELIGIBLE"
                    else "Payout transfer is pending settlement."
                )
            ),
            related_session_id=str(obl["session_id"]),
            link=f"/dashboard/project-progress/{obl['session_id']}?tab=payments",
        )
        return

    adapter = get_payment_gateway_adapter()
    transfer_id = f"TRF-{uuid4().hex[:12].upper()}"
    try:
        res = adapter.create_transfer(
            gateway_payment_id=str(txn["gateway_payment_id"]),
            linked_account_id=str(linked_id),
            amount_minor=int(round(net_amount * 100)),
            currency=currency,
            notes={"payment_obligation_id": str(obl["payment_obligation_id"])},
        )
        t_status = "TRANSFERRED" if res.status in {"processed", "settled"} else "PROCESSING"
        trf_col.insert_one(
            {
                "_id": transfer_id,
                "transfer_id": transfer_id,
                "payment_transaction_id": txn_id,
                "payee_id": payee_id,
                "gateway_transfer_id": res.gateway_transfer_id,
                "amount": net_amount,
                "currency": currency,
                "transfer_status": t_status,
                "settlement_reference": res.settlement_reference,
                "failure_reason": None,
                "settled_at": now if t_status == "TRANSFERRED" else None,
                "created_at": now,
            }
        )
        obl_col.update_one(
            {"payment_obligation_id": obl["payment_obligation_id"]},
            {"$set": {"transfer_status": t_status, "updated_at": now}},
        )
        create_notification(
            recipient_id=payee_id,
            notification_type="FREELANCER_TRANSFER_SUCCESSFUL" if t_status == "TRANSFERRED" else "FREELANCER_TRANSFER_PENDING",
            title=f"Transfer initiated for {obl['milestone_title']}",
            message=f"Payout transfer of {currency} {net_amount:,.2f} is {t_status.lower()}.",
            related_session_id=str(obl["session_id"]),
            link=f"/dashboard/project-progress/{obl['session_id']}?tab=payments",
        )
    except (PaymentGatewayUnavailable, PaymentGatewayRejected) as exc:
        logger.warning("Gateway transfer failed for txn %s: %s", txn_id, exc)
        trf_col.insert_one(
            {
                "_id": transfer_id,
                "transfer_id": transfer_id,
                "payment_transaction_id": txn_id,
                "payee_id": payee_id,
                "gateway_transfer_id": None,
                "amount": net_amount,
                "currency": currency,
                "transfer_status": "FAILED",
                "settlement_reference": None,
                "failure_reason": str(exc),
                "settled_at": None,
                "created_at": now,
            }
        )
        obl_col.update_one(
            {"payment_obligation_id": obl["payment_obligation_id"]},
            {"$set": {"transfer_status": "FAILED", "updated_at": now}},
        )


def verify_milestone_payment(payload: VerifyPaymentPayload, actor: AuthUser) -> PaymentTransactionItem:
    txn_col = payment_transactions_collection()
    obl_col = project_payment_obligations_collection()
    ms_col = project_milestones_collection()
    if txn_col is None or obl_col is None:
        raise DatabaseError("Payment storage is unavailable")

    txn = txn_col.find_one({"internal_transaction_id": payload.internal_transaction_id})
    if txn is None:
        raise NotFoundError("Payment transaction was not found")

    obl = obl_col.find_one({"payment_obligation_id": txn["payment_obligation_id"]})
    if obl is None:
        raise NotFoundError("Payment obligation was not found")

    if actor.role != "ADMIN" and str(obl["payer_id"]) != actor.id:
        raise ForbiddenError("Only the project client can verify this milestone payment.")

    if txn.get("payment_status") == "PAID":
        return _to_txn_item(txn)

    if str(txn.get("gateway_order_id") or "") != payload.gateway_order_id:
        raise ConflictError("Gateway order ID does not match this payment transaction.")

    adapter = get_payment_gateway_adapter()
    if not adapter.verify_payment(
        gateway_order_id=payload.gateway_order_id,
        gateway_payment_id=payload.gateway_payment_id,
        gateway_signature=payload.gateway_signature,
    ):
        now = _now()
        txn_col.update_one(
            {"internal_transaction_id": txn["internal_transaction_id"]},
            {"$set": {"payment_status": "FAILED", "failure_reason": "Gateway signature verification failed."}},
        )
        obl_col.update_one(
            {"payment_obligation_id": obl["payment_obligation_id"]},
            {"$set": {"status": "FAILED", "updated_at": now}},
        )
        create_notification(
            recipient_id=str(obl["payer_id"]),
            notification_type="PAYMENT_FAILED",
            title=f"Payment verification failed for {obl['milestone_title']}",
            message="The payment signature could not be verified. You can retry checkout safely.",
            related_session_id=str(obl["session_id"]),
            link=f"/dashboard/project-progress/{obl['session_id']}?tab=payments",
        )
        raise ConflictError("Payment signature verification failed.")

    now = _now()
    updated_txn = txn_col.find_one_and_update(
        {"internal_transaction_id": txn["internal_transaction_id"], "payment_status": {"$ne": "PAID"}},
        {
            "$set": {
                "gateway_payment_id": payload.gateway_payment_id,
                "payment_status": "PAID",
                "verified_at": now,
                "failure_reason": None,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated_txn is None:
        existing = txn_col.find_one({"internal_transaction_id": txn["internal_transaction_id"]})
        return _to_txn_item(existing or txn)

    obl_col.update_one(
        {"payment_obligation_id": obl["payment_obligation_id"]},
        {"$set": {"status": "PAID", "updated_at": now}},
    )
    if ms_col is not None:
        ms_col.update_one(
            {"session_id": obl["session_id"], "milestone_id": obl["milestone_id"]},
            {"$set": {"status": "PAID", "updated_at": now}},
        )

    create_notification(
        recipient_id=str(obl["payer_id"]),
        notification_type="PAYMENT_SUCCESSFUL",
        title=f"Payment confirmed: {obl['milestone_title']}",
        message=f"Your payment of {obl['currency']} {_safe_float(obl['gross_amount']):,.2f} is verified.",
        related_session_id=str(obl["session_id"]),
        link=f"/dashboard/project-progress/{obl['session_id']}?tab=payments",
    )

    _attempt_freelancer_transfer(obl, updated_txn)
    return _to_txn_item(updated_txn)


def process_gateway_webhook(
    provider: str,
    raw_body: bytes,
    signature: str,
    event_id: str | None,
    payload: dict[str, Any],
) -> dict[str, Any]:
    adapter = get_payment_gateway_adapter()
    if provider != adapter.provider_name:
        raise InvalidInputError(f"Unsupported payment provider: {provider}")
    if not adapter.verify_webhook(raw_body=raw_body, signature=signature):
        raise ForbiddenError("Invalid webhook signature.")

    events_col = payment_gateway_events_collection()
    txn_col = payment_transactions_collection()
    obl_col = project_payment_obligations_collection()
    ms_col = project_milestones_collection()
    trf_col = payment_transfers_collection()
    if events_col is None or txn_col is None or obl_col is None:
        raise DatabaseError("Webhook storage is unavailable")

    ev_id = (event_id or payload.get("id") or f"ev-{hash(raw_body)}").strip()
    now = _now()
    try:
        events_col.insert_one(
            {
                "_id": f"{provider}:{ev_id}",
                "provider": provider,
                "provider_event_id": ev_id,
                "event_type": payload.get("event"),
                "received_at": now,
            }
        )
    except DuplicateKeyError:
        return {"status": "ignored_duplicate", "event_id": ev_id}

    event_type = str(payload.get("event") or "")
    entity = (((payload.get("payload") or {}).get("payment") or {}).get("entity") or {})
    order_id = entity.get("order_id")
    payment_id = entity.get("id")

    if event_type == "payment.captured" and order_id:
        txn = txn_col.find_one({"gateway_order_id": order_id})
        if txn and txn.get("payment_status") != "PAID":
            updated_txn = txn_col.find_one_and_update(
                {"internal_transaction_id": txn["internal_transaction_id"], "payment_status": {"$ne": "PAID"}},
                {
                    "$set": {
                        "gateway_payment_id": payment_id,
                        "payment_status": "PAID",
                        "provider_event_reference": ev_id,
                        "verified_at": now,
                    }
                },
                return_document=ReturnDocument.AFTER,
            )
            obl = obl_col.find_one({"payment_obligation_id": txn["payment_obligation_id"]})
            if obl and updated_txn:
                obl_col.update_one(
                    {"payment_obligation_id": obl["payment_obligation_id"]},
                    {"$set": {"status": "PAID", "updated_at": now}},
                )
                if ms_col is not None:
                    ms_col.update_one(
                        {"session_id": obl["session_id"], "milestone_id": obl["milestone_id"]},
                        {"$set": {"status": "PAID", "updated_at": now}},
                    )
                _attempt_freelancer_transfer(obl, updated_txn)
    elif event_type == "payment.failed" and order_id:
        txn = txn_col.find_one({"gateway_order_id": order_id})
        if txn and txn.get("payment_status") != "PAID":
            txn_col.update_one(
                {"internal_transaction_id": txn["internal_transaction_id"]},
                {
                    "$set": {
                        "payment_status": "FAILED",
                        "failure_reason": entity.get("error_description") or "Payment failed at gateway.",
                        "provider_event_reference": ev_id,
                    }
                },
            )
            obl_col.update_one(
                {"payment_obligation_id": txn["payment_obligation_id"]},
                {"$set": {"status": "FAILED", "updated_at": now}},
            )
    elif event_type in {"transfer.processed", "transfer.failed"} and trf_col is not None:
        trf_entity = (((payload.get("payload") or {}).get("transfer") or {}).get("entity") or {})
        gw_trf_id = trf_entity.get("id")
        if gw_trf_id:
            new_t_status = "TRANSFERRED" if event_type == "transfer.processed" else "FAILED"
            trf_col.update_one(
                {"gateway_transfer_id": gw_trf_id},
                {
                    "$set": {
                        "transfer_status": new_t_status,
                        "settled_at": now if new_t_status == "TRANSFERRED" else None,
                    }
                },
            )

    return {"status": "processed", "event_id": ev_id, "event_type": event_type}


def refund_payment(payment_id: str, payload: RefundPaymentPayload, actor: AuthUser) -> PaymentTransactionItem:
    txn_col = payment_transactions_collection()
    obl_col = project_payment_obligations_collection()
    ms_col = project_milestones_collection()
    if txn_col is None or obl_col is None:
        raise DatabaseError("Payment storage is unavailable")

    txn = txn_col.find_one({"internal_transaction_id": payment_id})
    if txn is None:
        raise NotFoundError("Payment transaction was not found")
    obl = obl_col.find_one({"payment_obligation_id": txn["payment_obligation_id"]})
    if obl is None:
        raise NotFoundError("Payment obligation was not found")
    if actor.role != "ADMIN" and str(obl["payer_id"]) != actor.id:
        raise ForbiddenError("Only an administrator or the paying client can initiate a refund.")
    if txn.get("payment_status") != "PAID" or not txn.get("gateway_payment_id"):
        raise ConflictError("Only verified paid transactions can be refunded.")

    max_amt = _safe_float(txn.get("transaction_amount"))
    refund_amt = round(payload.amount if payload.amount is not None else max_amt, 2)
    if refund_amt <= 0 or refund_amt > max_amt:
        raise InvalidInputError(f"Refund amount must be between 0.01 and {max_amt:.2f}.")

    adapter = get_payment_gateway_adapter()
    try:
        adapter.create_refund(
            gateway_payment_id=str(txn["gateway_payment_id"]),
            amount_minor=int(round(refund_amt * 100)),
            notes={"reason": payload.reason, "internal_transaction_id": payment_id},
        )
    except (PaymentGatewayUnavailable, PaymentGatewayRejected) as exc:
        raise ConflictError(str(exc)) from exc

    new_status = "REFUNDED" if refund_amt >= max_amt else "PARTIALLY_REFUNDED"
    now = _now()
    updated_txn = txn_col.find_one_and_update(
        {"internal_transaction_id": payment_id},
        {"$set": {"payment_status": new_status}},
        return_document=ReturnDocument.AFTER,
    )
    obl_col.update_one(
        {"payment_obligation_id": obl["payment_obligation_id"]},
        {"$set": {"status": new_status, "updated_at": now}},
    )
    if ms_col is not None:
        ms_col.update_one(
            {"session_id": obl["session_id"], "milestone_id": obl["milestone_id"]},
            {"$set": {"status": new_status, "updated_at": now}},
        )
    create_notification(
        recipient_id=str(obl["payer_id"]),
        notification_type="REFUND_COMPLETED",
        title=f"Refund processed for {obl['milestone_title']}",
        message=f"Refund of {obl['currency']} {refund_amt:,.2f} recorded.",
        related_session_id=str(obl["session_id"]),
        link=f"/dashboard/project-progress/{obl['session_id']}?tab=payments",
    )
    return _to_txn_item(updated_txn or txn)


def get_payment_status_and_receipt(payment_id: str, actor: AuthUser) -> dict[str, Any]:
    txn_col = payment_transactions_collection()
    obl_col = project_payment_obligations_collection()
    if txn_col is None or obl_col is None:
        raise DatabaseError("Payment storage is unavailable")

    txn = txn_col.find_one({"internal_transaction_id": payment_id})
    if txn is None:
        raise NotFoundError("Payment transaction was not found")
    obl = obl_col.find_one({"payment_obligation_id": txn["payment_obligation_id"]})
    if obl is None:
        raise NotFoundError("Payment obligation was not found")
    if actor.role != "ADMIN" and actor.id not in {str(obl["payer_id"]), str(obl["payee_id"])}:
        raise ForbiddenError("You do not have access to this payment record.")

    adapter = get_payment_gateway_adapter()
    receipt = adapter.get_receipt(
        internal_transaction_id=str(txn["internal_transaction_id"]),
        gateway_order_id=txn.get("gateway_order_id"),
        gateway_payment_id=txn.get("gateway_payment_id"),
        amount_minor=int(round(_safe_float(txn.get("transaction_amount")) * 100)),
        currency=str(txn.get("currency") or "INR"),
        status=str(txn.get("payment_status") or "CHECKOUT_CREATED"),
    )
    return {
        "transaction": _to_txn_item(txn).model_dump(mode="json"),
        "receipt": receipt,
        "milestone_title": obl.get("milestone_title"),
        "agreement_reference": obl.get("agreement_reference"),
    }


def get_freelancer_payout_account(actor: AuthUser) -> FreelancerPayoutAccountResponse:
    payout_col = freelancer_payout_accounts_collection()
    if payout_col is None:
        return FreelancerPayoutAccountResponse(freelancer_id=actor.id, provider="razorpay")
    doc = payout_col.find_one({"freelancer_id": actor.id})
    if doc is None:
        return FreelancerPayoutAccountResponse(freelancer_id=actor.id, provider="razorpay")
    return FreelancerPayoutAccountResponse(
        freelancer_id=actor.id,
        provider=str(doc.get("provider") or "razorpay"),
        linked_account_id=doc.get("linked_account_id"),
        account_label=doc.get("account_label"),
        kyc_status=doc.get("kyc_status") or "PENDING_VERIFICATION",
        updated_at=doc.get("updated_at"),
    )


def upsert_freelancer_payout_account(
    payload: FreelancerPayoutAccountPayload,
    actor: AuthUser,
) -> FreelancerPayoutAccountResponse:
    if actor.role != "FREELANCER":
        raise ForbiddenError("Only freelancers can configure linked payout accounts.")
    payout_col = freelancer_payout_accounts_collection()
    if payout_col is None:
        raise DatabaseError("Payout account storage is unavailable")
    now = _now()
    kyc_status = "ACTIVE" if payload.linked_account_id.startswith("acc_") else "PENDING_VERIFICATION"
    payout_col.update_one(
        {"freelancer_id": actor.id},
        {
            "$set": {
                "freelancer_id": actor.id,
                "provider": get_settings().payment_provider,
                "linked_account_id": payload.linked_account_id.strip(),
                "account_label": payload.account_label,
                "kyc_status": kyc_status,
                "updated_at": now,
            }
        },
        upsert=True,
    )
    return FreelancerPayoutAccountResponse(
        freelancer_id=actor.id,
        provider=get_settings().payment_provider,
        linked_account_id=payload.linked_account_id.strip(),
        account_label=payload.account_label,
        kyc_status=kyc_status,
        updated_at=now,
    )
