from app.api.dependencies import (
    require_assigned_freelancer_or_admin,
    require_client_or_admin,
    require_csrf,
    require_project_owner_or_admin,
    require_project_read_access,
)
from app.schemas.auth_schema import AuthUser

TEST_CLIENT = AuthUser(
    id="test-client", full_name="Test Client", email="client@example.com", role="CLIENT", status="ACTIVE"
)
TEST_OTHER_CLIENT = AuthUser(
    id="other-client", full_name="Other Client", email="other@example.com", role="CLIENT", status="ACTIVE"
)
TEST_FREELANCER = AuthUser(
    id="test-freelancer", full_name="Test Freelancer", email="freelancer@example.com", role="FREELANCER", status="ACTIVE"
)
TEST_ADMIN = AuthUser(
    id="test-admin", full_name="Test Admin", email="admin@example.com", role="ADMIN", status="ACTIVE"
)


def override_route_auth(actor: AuthUser = TEST_CLIENT) -> None:
    from app.main import app

    app.dependency_overrides[require_client_or_admin] = lambda: actor
    app.dependency_overrides[require_project_owner_or_admin] = lambda: actor
    app.dependency_overrides[require_project_read_access] = lambda: actor
    app.dependency_overrides[require_assigned_freelancer_or_admin] = lambda: actor
    app.dependency_overrides[require_csrf] = lambda: None


def clear_route_auth_overrides() -> None:
    from app.main import app

    for dependency in (
        require_client_or_admin,
        require_project_owner_or_admin,
        require_project_read_access,
        require_assigned_freelancer_or_admin,
        require_csrf,
    ):
        app.dependency_overrides.pop(dependency, None)
