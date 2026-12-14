"""Payment verification, status/receipts, refunds, freelancer payout accounts & gateway webhooks."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Body, Depends, Header, Request

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.project_progress_schema import (
    FreelancerPayoutAccountPayload,
    FreelancerPayoutAccountResponse,
    PaymentTransactionItem,
    RefundPaymentPayload,
    VerifyPaymentPayload,
)
from app.security.authentication import current_user
from app.services.payment_service import (
    get_freelancer_payout_account,
    get_payment_status_and_receipt,
    process_gateway_webhook,
    refund_payment,
    upsert_freelancer_payout_account,
    verify_milestone_payment,
)

router = APIRouter(prefix="/payments", tags=["payments"])


@router.post("/verify", response_model=PaymentTransactionItem)
def verify_payment_route(
    payload: VerifyPaymentPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> PaymentTransactionItem:
    return verify_milestone_payment(payload, actor)


@router.get("/payout-account", response_model=FreelancerPayoutAccountResponse)
def get_payout_account_route(
    actor: AuthUser = Depends(current_user),
) -> FreelancerPayoutAccountResponse:
    return get_freelancer_payout_account(actor)


@router.put("/payout-account", response_model=FreelancerPayoutAccountResponse)
def upsert_payout_account_route(
    payload: FreelancerPayoutAccountPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> FreelancerPayoutAccountResponse:
    return upsert_freelancer_payout_account(payload, actor)


@router.get("/{payment_id}", response_model=dict[str, Any])
def get_payment_route(
    payment_id: str,
    actor: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    return get_payment_status_and_receipt(payment_id, actor)


@router.post("/{payment_id}/refund", response_model=PaymentTransactionItem)
def refund_payment_route(
    payment_id: str,
    payload: RefundPaymentPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> PaymentTransactionItem:
    return refund_payment(payment_id, payload, actor)


@router.post("/webhooks/{provider}", response_model=dict[str, Any])
async def gateway_webhook_route(
    provider: str,
    request: Request,
    x_razorpay_signature: str = Header(default=""),
    x_razorpay_event_id: str | None = Header(default=None),
) -> dict[str, Any]:
    raw_body = await request.body()
    payload = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    return process_gateway_webhook(
        provider=provider,
        raw_body=raw_body,
        signature=x_razorpay_signature,
        event_id=x_razorpay_event_id,
        payload=payload,
    )
