from app.common.enums import EnvironmentEnum
from app.config.setting import Settings


def test_production_http_keeps_host_validation():
    settings = Settings(_env_file=None, ENVIRONMENT=EnvironmentEnum.PROD, HTTPS_REDIRECT_ENABLE=False)
    assert "app.core.middlewares.CustomHTTPSRedirectMiddleware" not in settings.MIDDLEWARE_LIST
    assert "app.core.middlewares.CustomTrustedHostMiddleware" in settings.MIDDLEWARE_LIST


def test_production_defaults_to_https():
    settings = Settings(_env_file=None, ENVIRONMENT=EnvironmentEnum.PROD)
    assert "app.core.middlewares.CustomHTTPSRedirectMiddleware" in settings.MIDDLEWARE_LIST
