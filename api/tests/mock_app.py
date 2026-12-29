"""Test-only ASGI app for Playwright E2E: always uses the deterministic MockProvider."""

from app.deps import ProviderFactory
from app.main import create_app
from app.providers.base import Provider
from app.providers.mock import MockProvider


class MockProviderFactory:
    """ProviderFactory that returns MockProvider regardless of the saved connection."""

    def __call__(
        self,
        provider_id: str,
        *,
        api_key: str,
        model: str | None = None,
        account_id: str | None = None,
        base_url: str | None = None,
        session_id: str | None = None,
        timeout: float = 45.0,
    ) -> Provider:
        del provider_id, api_key, model, account_id, base_url, session_id, timeout
        return MockProvider()


_factory: ProviderFactory = MockProviderFactory()
app = create_app(provider_factory=_factory)
