"""Provider-agnostic payment gateway adapter with Razorpay / Razorpay Route support."""

from __future__ import annotations

from abc import ABC, abstractmethod
import base64
from dataclasses import dataclass
import hashlib
import hmac
import json
import logging
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import get_settings

logger = logging.getLogger("briefready")


class PaymentGatewayUnavailable(RuntimeError):
    """Raised when the payment gateway is not configured or unreachable."""


class PaymentGatewayRejected(RuntimeError):
    """Raised when the gateway rejects an order, transfer, refund, or signature."""


@dataclass(frozen=True)
class GatewayOrderResult:
    gateway_name: str
    gateway_order_id: str
    amount_minor: int
    currency: str
    status: str
    key_id: str
    raw_response: dict[str, Any]


@dataclass(frozen=True)
class GatewayTransferResult:
    gateway_transfer_id: str
    status: str
    amount_minor: int
    currency: str
    settlement_reference: str | None
    raw_response: dict[str, Any]


@dataclass(frozen=True)
class GatewayRefundResult:
    gateway_refund_id: str
    status: str
    amount_minor: int
    currency: str
    raw_response: dict[str, Any]


class PaymentGatewayAdapter(ABC):
    """Business logic depends only on this interface, never on provider-specific SDKs."""

    @property
    @abstractmethod
    def provider_name(self) -> str: ...

    @abstractmethod
    def create_payment_order(
        self,
        *,
        amount_minor: int,
        currency: str,
        receipt: str,
        notes: dict[str, str] | None = None,
    ) -> GatewayOrderResult: ...

    @abstractmethod
    def verify_payment(
        self,
        *,
        gateway_order_id: str,
        gateway_payment_id: str,
        gateway_signature: str,
    ) -> bool: ...

    @abstractmethod
    def create_transfer(
        self,
        *,
        gateway_payment_id: str,
        linked_account_id: str,
        amount_minor: int,
        currency: str,
        notes: dict[str, str] | None = None,
    ) -> GatewayTransferResult: ...

    @abstractmethod
    def get_payment_status(self, gateway_payment_id: str) -> dict[str, Any]: ...

    @abstractmethod
    def get_transfer_status(self, gateway_transfer_id: str) -> dict[str, Any]: ...

    @abstractmethod
    def create_refund(
        self,
        *,
        gateway_payment_id: str,
        amount_minor: int,
        notes: dict[str, str] | None = None,
    ) -> GatewayRefundResult: ...

    @abstractmethod
    def verify_webhook(self, *, raw_body: bytes, signature: str) -> bool: ...

    @abstractmethod
    def get_receipt(
        self,
        *,
        internal_transaction_id: str,
        gateway_order_id: str | None,
        gateway_payment_id: str | None,
        amount_minor: int,
        currency: str,
        status: str,
    ) -> dict[str, Any]: ...


class RazorpayGatewayAdapter(PaymentGatewayAdapter):
    """Razorpay + Razorpay Route HTTP adapter using standard-library HTTPS requests."""

    BASE_URL = "https://api.razorpay.com/v1"

    def __init__(self) -> None:
        settings = get_settings()
        self._key_id = (settings.razorpay_key_id or "").strip()
        self._key_secret = (
            settings.razorpay_key_secret.get_secret_value().strip()
            if settings.razorpay_key_secret
            else ""
        )
        self._webhook_secret = (
            settings.razorpay_webhook_secret.get_secret_value().strip()
            if settings.razorpay_webhook_secret
            else ""
        )

    @property
    def provider_name(self) -> str:
        return "razorpay"

    def _require_credentials(self) -> None:
        if not self._key_id or not self._key_secret:
            raise PaymentGatewayUnavailable(
                "Razorpay credentials are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env."
            )

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        self._require_credentials()
        token = base64.b64encode(f"{self._key_id}:{self._key_secret}".encode("utf-8")).decode("ascii")
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = Request(
            f"{self.BASE_URL}{path}",
            data=data,
            method=method,
            headers={
                "Authorization": f"Basic {token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with urlopen(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except HTTPError as exc:
            body_text = exc.read().decode("utf-8", errors="replace")
            logger.warning("Razorpay HTTP error %s on %s: %s", exc.code, path, body_text[:300])
            raise PaymentGatewayRejected(f"Payment gateway rejected request ({exc.code}).") from exc
        except URLError as exc:
            logger.warning("Razorpay network error on %s: %s", path, exc.reason)
            raise PaymentGatewayUnavailable("Payment gateway is temporarily unreachable.") from exc

    def create_payment_order(
        self,
        *,
        amount_minor: int,
        currency: str,
        receipt: str,
        notes: dict[str, str] | None = None,
    ) -> GatewayOrderResult:
        res = self._request(
            "POST",
            "/orders",
            {
                "amount": int(amount_minor),
                "currency": currency.upper(),
                "receipt": receipt[:40],
                "notes": notes or {},
            },
        )
        order_id = str(res.get("id") or "").strip()
        if not order_id:
            raise PaymentGatewayRejected("Gateway did not return an order ID.")
        return GatewayOrderResult(
            gateway_name=self.provider_name,
            gateway_order_id=order_id,
            amount_minor=int(res.get("amount") or amount_minor),
            currency=str(res.get("currency") or currency).upper(),
            status=str(res.get("status") or "created"),
            key_id=self._key_id,
            raw_response=res,
        )

    def verify_payment(
        self,
        *,
        gateway_order_id: str,
        gateway_payment_id: str,
        gateway_signature: str,
    ) -> bool:
        self._require_credentials()
        if not gateway_order_id or not gateway_payment_id or not gateway_signature:
            return False
        message = f"{gateway_order_id}|{gateway_payment_id}".encode("utf-8")
        expected = hmac.new(
            self._key_secret.encode("utf-8"),
            message,
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(expected, gateway_signature.strip())

    def create_transfer(
        self,
        *,
        gateway_payment_id: str,
        linked_account_id: str,
        amount_minor: int,
        currency: str,
        notes: dict[str, str] | None = None,
    ) -> GatewayTransferResult:
        res = self._request(
            "POST",
            f"/payments/{gateway_payment_id}/transfers",
            {
                "transfers": [
                    {
                        "account": linked_account_id,
                        "amount": int(amount_minor),
                        "currency": currency.upper(),
                        "notes": notes or {},
                    }
                ]
            },
        )
        items = res.get("items") or []
        first = items[0] if items else res
        transfer_id = str(first.get("id") or "").strip()
        if not transfer_id:
            raise PaymentGatewayRejected("Gateway did not return a transfer ID.")
        return GatewayTransferResult(
            gateway_transfer_id=transfer_id,
            status=str(first.get("status") or "pending"),
            amount_minor=int(first.get("amount") or amount_minor),
            currency=str(first.get("currency") or currency).upper(),
            settlement_reference=first.get("settlement_id"),
            raw_response=res,
        )

    def get_payment_status(self, gateway_payment_id: str) -> dict[str, Any]:
        return self._request("GET", f"/payments/{gateway_payment_id}")

    def get_transfer_status(self, gateway_transfer_id: str) -> dict[str, Any]:
        return self._request("GET", f"/transfers/{gateway_transfer_id}")

    def create_refund(
        self,
        *,
        gateway_payment_id: str,
        amount_minor: int,
        notes: dict[str, str] | None = None,
    ) -> GatewayRefundResult:
        res = self._request(
            "POST",
            f"/payments/{gateway_payment_id}/refund",
            {
                "amount": int(amount_minor),
                "notes": notes or {},
            },
        )
        refund_id = str(res.get("id") or "").strip()
        if not refund_id:
            raise PaymentGatewayRejected("Gateway did not return a refund ID.")
        return GatewayRefundResult(
            gateway_refund_id=refund_id,
            status=str(res.get("status") or "processed"),
            amount_minor=int(res.get("amount") or amount_minor),
            currency=str(res.get("currency") or "INR").upper(),
            raw_response=res,
        )

    def verify_webhook(self, *, raw_body: bytes, signature: str) -> bool:
        if not self._webhook_secret or not signature:
            return False
        expected = hmac.new(
            self._webhook_secret.encode("utf-8"),
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(expected, signature.strip())

    def get_receipt(
        self,
        *,
        internal_transaction_id: str,
        gateway_order_id: str | None,
        gateway_payment_id: str | None,
        amount_minor: int,
        currency: str,
        status: str,
    ) -> dict[str, Any]:
        return {
            "receipt_number": internal_transaction_id,
            "provider": self.provider_name,
            "gateway_order_id": gateway_order_id,
            "gateway_payment_id": gateway_payment_id,
            "amount": round(amount_minor / 100.0, 2),
            "currency": currency.upper(),
            "status": status,
        }


def get_payment_gateway_adapter() -> PaymentGatewayAdapter:
    settings = get_settings()
    if settings.payment_provider == "razorpay":
        return RazorpayGatewayAdapter()
    return RazorpayGatewayAdapter()
