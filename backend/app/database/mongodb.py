from pymongo import MongoClient
from pymongo.collection import Collection
import certifi

from app.core.config import get_settings

_client: MongoClient | None = None
_status = "disconnected"
_database_name: str | None = None
_indexes_created = False


def connect() -> None:
    global _client, _status, _database_name, _indexes_created
    uri = get_settings().mongodb_uri
    if not uri:
        _status = "disconnected"
        raise RuntimeError("MONGODB_URI is not configured")
    _client = MongoClient(
        uri,
        serverSelectionTimeoutMS=3000,  # Reduced from 5000ms
        connectTimeoutMS=3000,  # Reduced from 5000ms
        maxPoolSize=50,  # Increased from 20 for better concurrency
        minPoolSize=10,  # Added min pool to keep connections ready
        maxIdleTimeMS=60000,  # Keep idle connections for 1 minute
        retryWrites=True,
        tlsCAFile=certifi.where(),
    )
    _client.admin.command("ping")
    _database_name = get_settings().mongodb_database
    
    # Only create indexes once per server lifetime (not on every connection)
    if not _indexes_created:
        _create_indexes()
        _indexes_created = True
    
    _status = "connected"


def _create_indexes() -> None:
    """Create all required indexes in the background."""
    database = _client[get_settings().mongodb_database]
    
    # Users collection - critical for auth performance
    database["users"].create_index("email", unique=True, background=True)
    database["users"].create_index([("role", 1), ("status", 1)], background=True)
    
    # Auth sessions - critical for login speed
    database["auth_sessions"].create_index("expires_at", expireAfterSeconds=0, background=True)
    database["auth_sessions"].create_index("user_id", background=True)

    # Password reset tokens expire automatically and are consumed once.
    database["password_reset_tokens"].create_index("expires_at", expireAfterSeconds=0, background=True)
    database["password_reset_tokens"].create_index("user_id", background=True)

    # MFA Email OTP challenges expire automatically and are single-use.
    database["mfa_challenges"].create_index("expires_at", expireAfterSeconds=0, background=True)
    database["mfa_challenges"].create_index("user_id", background=True)
    
    # Clarification sessions
    database["clarification_sessions"].create_index("owner_id", background=True)
    database["clarification_sessions"].create_index("assigned_freelancer_ids", background=True)
    database["clarification_sessions"].create_index([("owner_id", 1), ("updated_at", -1)], background=True)
    database["clarification_sessions"].create_index([("assigned_freelancer_ids", 1), ("updated_at", -1)], background=True)
    database["clarification_sessions"].create_index([("status", 1), ("updated_at", -1)], background=True)
    
    # Briefs
    database["briefs"].create_index("owner_id", background=True)
    database["briefs"].create_index([("clarification_session_id", 1), ("brief_id", 1)], background=True)
    
    # Feasibility reports
    database["feasibility_reports"].create_index("session_id", background=True)
    database["feasibility_reports"].create_index([("session_id", 1), ("report_version", -1)], background=True)

    # Implementation plans are immutable versioned proposals linked to session roots.
    database["implementation_plans"].create_index(
        [("session_id", 1), ("version", 1)], unique=True, background=True
    )
    database["implementation_plans"].create_index(
        [("session_id", 1), ("created_at", -1)], background=True
    )

    # Freelancer cost proposals are immutable versions tied to a feasibility report.
    database["project_cost_proposals"].create_index(
        [("session_id", 1), ("version", 1)], unique=True, background=True
    )
    database["project_cost_proposals"].create_index(
        [("session_id", 1), ("created_at", -1)], background=True
    )
    
    # Audit logs
    database["assignment_audit_logs"].create_index([("session_id", 1), ("timestamp", -1)], background=True)
    database["assignment_audit_logs"].create_index([("actor_id", 1), ("timestamp", -1)], background=True)
    database["admin_audit_logs"].create_index([("timestamp", -1)], background=True)
    database["admin_audit_logs"].create_index([("target_user_id", 1), ("timestamp", -1)], background=True)
    database["admin_audit_logs"].create_index([("session_id", 1), ("timestamp", -1)], background=True)
    
    # Profiles
    database["freelancer_profiles"].create_index("user_id", unique=True, background=True)
    database["freelancer_profiles"].create_index("availability_status", background=True)
    database["freelancer_profiles"].create_index([("availability_status", 1), ("updated_at", -1)], background=True)
    database["client_profiles"].create_index("user_id", unique=True, background=True)
    
    # Notifications
    database["notifications"].create_index([("recipient_id", 1), ("is_read", 1), ("created_at", -1)], background=True)
    database["notifications"].create_index([("recipient_id", 1), ("created_at", -1)], background=True)

    # Project chat messages
    database["project_messages"].create_index([("session_id", 1), ("created_at", 1)], background=True)
    database["project_messages"].create_index(
        [("idempotency_key", 1)],
        unique=True,
        partialFilterExpression={"idempotency_key": {"$type": "string"}},
        background=True,
    )

    # One client rating per project and final phase completer.
    database["project_reviews"].create_index(
        [("session_id", 1), ("client_id", 1)], unique=True, background=True
    )
    database["project_reviews"].create_index(
        [("freelancer_id", 1), ("created_at", -1)], background=True
    )
    database["project_messages"].create_index([("session_id", 1), ("read_by_user_ids", 1)], background=True)

    # Project agreements
    database["project_agreements"].create_index("session_id", unique=True, background=True)

    # Project assignment requests, negotiation offers, and pre-acceptance request messages
    database["project_assignment_requests"].create_index("request_id", unique=True, background=True)
    database["project_assignment_requests"].create_index(
        [("session_id", 1), ("freelancer_id", 1), ("status", 1)], background=True
    )
    database["project_assignment_requests"].create_index(
        [("freelancer_id", 1), ("status", 1), ("requested_at", -1)], background=True
    )
    database["project_assignment_requests"].create_index(
        [("client_id", 1), ("status", 1), ("requested_at", -1)], background=True
    )
    database["project_request_offers"].create_index(
        [("request_id", 1), ("version", 1)], unique=True, background=True
    )
    database["project_request_offers"].create_index(
        [("request_id", 1), ("created_at", -1)], background=True
    )
    database["project_request_messages"].create_index(
        [("request_id", 1), ("created_at", 1)], background=True
    )
    database["project_request_messages"].create_index(
        [("request_id", 1), ("read_by_user_ids", 1)], background=True
    )
    database["project_request_messages"].create_index(
        [("request_id", 1), ("idempotency_key", 1)],
        unique=True,
        partialFilterExpression={"idempotency_key": {"$type": "string"}},
        background=True,
    )
    database["project_input_files"].create_index("file_id", unique=True, background=True)
    database["project_input_files"].create_index([("owner_id", 1), ("created_at", -1)], background=True)
    database["project_request_meetings"].create_index(
        [("request_id", 1), ("scheduled_start", 1)], background=True
    )
    database["project_agreement_versions"].create_index(
        [("agreement_id", 1), ("version", 1)], unique=True, background=True
    )
    database["project_agreement_signatures"].create_index(
        [("agreement_id", 1), ("agreement_version", 1), ("signer_id", 1)], unique=True, background=True
    )
    database["project_agreement_events"].create_index(
        [("agreement_id", 1), ("timestamp", 1)], background=True
    )
    database["project_agreement_amendments"].create_index(
        [("original_agreement_id", 1), ("amendment_version", 1)], unique=True, background=True
    )
    database["project_activations"].create_index("session_id", unique=True, background=True)
    database["project_execution_records"].create_index("execution_id", unique=True, background=True)
    database["project_execution_records"].create_index("session_id", unique=True, background=True)
    database["project_execution_records"].create_index([("client_id", 1), ("updated_at", -1)], background=True)
    database["project_execution_records"].create_index([("freelancer_id", 1), ("updated_at", -1)], background=True)
    database["project_milestones"].create_index([("execution_id", 1), ("milestone_id", 1)], unique=True, background=True)
    database["project_milestones"].create_index([("session_id", 1), ("order", 1)], background=True)
    database["project_payment_obligations"].create_index("payment_obligation_id", unique=True, background=True)
    database["project_payment_obligations"].create_index([("execution_id", 1), ("milestone_id", 1)], unique=True, background=True)
    database["payment_transactions"].create_index("internal_transaction_id", unique=True, background=True)
    database["payment_transactions"].create_index("gateway_order_id", unique=True, sparse=True, background=True)
    database["payment_transactions"].create_index([("payment_obligation_id", 1), ("created_at", -1)], background=True)
    database["payment_transfers"].create_index("transfer_id", unique=True, background=True)
    database["payment_transfers"].create_index("gateway_transfer_id", unique=True, sparse=True, background=True)
    database["payment_transfers"].create_index([("payment_transaction_id", 1), ("created_at", -1)], background=True)
    database["project_deliverable_submissions"].create_index("submission_id", unique=True, background=True)
    database["project_deliverable_submissions"].create_index([("session_id", 1), ("phase_id", 1), ("version", -1)], background=True)
    database["payment_gateway_events"].create_index([("provider", 1), ("provider_event_id", 1)], unique=True, background=True)
    database["freelancer_payout_accounts"].create_index("freelancer_id", unique=True, background=True)
    database["project_milestone_proposals"].create_index("proposal_id", unique=True, background=True)
    database["project_milestone_proposals"].create_index([("request_id", 1), ("version", 1)], unique=True, background=True)
    database["project_milestone_proposals"].create_index([("session_id", 1), ("status", 1)], background=True)
    database["milestone_submissions"].create_index("submission_id", unique=True, background=True)
    database["milestone_submissions"].create_index([("milestone_id", 1), ("version", -1)], background=True)
    database["milestone_change_requests"].create_index("change_request_id", unique=True, background=True)
    database["milestone_change_requests"].create_index([("milestone_id", 1), ("created_at", -1)], background=True)
    database["milestone_disputes"].create_index("dispute_id", unique=True, background=True)
    database["milestone_disputes"].create_index([("milestone_id", 1), ("created_at", -1)], background=True)
    database["project_deletion_jobs"].create_index("job_id", unique=True, background=True)
    database["project_deletion_jobs"].create_index("session_id", unique=True, background=True)
    database["project_execution_operations"].create_index("operation_id", unique=True, background=True)
    database["project_execution_operations"].create_index([("session_id", 1), ("created_at", -1)], background=True)


def close() -> None:
    global _client, _status, _database_name
    if _client is not None:
        _client.close()
        _client = None
    _status = "disconnected"
    _database_name = None


def status() -> str:
    return _status


def briefs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["briefs"]


def clarification_sessions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["clarification_sessions"]


def feasibility_reports_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["feasibility_reports"]


def implementation_plans_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["implementation_plans"]


def project_cost_proposals_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_cost_proposals"]


def users_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["users"]


def auth_sessions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["auth_sessions"]


def password_reset_tokens_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["password_reset_tokens"]


def mfa_challenges_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["mfa_challenges"]


def assignment_audit_logs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["assignment_audit_logs"]


def admin_audit_logs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["admin_audit_logs"]


def freelancer_profiles_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["freelancer_profiles"]


def client_profiles_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["client_profiles"]


def notifications_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["notifications"]


def project_messages_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_messages"]


def project_agreements_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_agreements"]


def project_reviews_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_reviews"]


def project_assignment_requests_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_assignment_requests"]


def project_request_offers_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_request_offers"]


def project_request_messages_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_request_messages"]


def project_input_files_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_input_files"]


def project_request_meetings_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_request_meetings"]


def project_agreement_versions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_agreement_versions"]


def project_agreement_signatures_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_agreement_signatures"]


def project_agreement_events_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_agreement_events"]


def project_agreement_amendments_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_agreement_amendments"]


def project_activations_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_activations"]


def project_execution_records_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_execution_records"]


def project_milestones_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_milestones"]


def project_payment_obligations_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_payment_obligations"]


def payment_transactions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["payment_transactions"]


def payment_transfers_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["payment_transfers"]


def project_deliverable_submissions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_deliverable_submissions"]


def payment_gateway_events_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["payment_gateway_events"]


def freelancer_payout_accounts_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["freelancer_payout_accounts"]


def project_milestone_proposals_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_milestone_proposals"]


def milestone_submissions_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["milestone_submissions"]


def milestone_change_requests_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["milestone_change_requests"]


def milestone_disputes_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["milestone_disputes"]


def project_deletion_jobs_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_deletion_jobs"]


def project_execution_operations_collection() -> Collection | None:
    if _client is None:
        return None
    return _client[get_settings().mongodb_database]["project_execution_operations"]
