from functools import lru_cache
from typing import Literal, Self

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DEV_SECRET_KEY = "change-this-super-secret-jwt-key-in-production"


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "SOS Animal API"
    APP_VERSION: str = "0.1.0"
    API_V1_PREFIX: str = "/api/v1"
    ENVIRONMENT: Literal["development", "staging", "production"] = "development"

    DATABASE_URL: str = (
        "postgresql+psycopg://sos_animal:sos_animal_dev_password@localhost:5432/sos_animal_db"
    )

    SECRET_KEY: str = DEFAULT_DEV_SECRET_KEY
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    MINIO_ENDPOINT: str = "http://localhost:9000"
    MINIO_PUBLIC_ENDPOINT: str = "http://localhost:9000"
    MINIO_ROOT_USER: str = "minioadmin"
    MINIO_ROOT_PASSWORD: str = "minioadmin_dev_password"
    MINIO_ACCESS_KEY: str = ""
    MINIO_SECRET_KEY: str = ""
    MINIO_BUCKET_EVIDENCES: str = "sos-evidences"
    MINIO_BUCKET_DOCUMENTS: str = "sos-documents"
    MINIO_USE_SSL: bool = False
    MAX_UPLOAD_SIZE_BYTES: int = 5 * 1024 * 1024
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_STORAGE_URI: str = "memory://"

    CORS_ORIGINS: list[str] = ["http://localhost:4321"]

    @model_validator(mode="after")
    def validate_security_and_limits(self) -> Self:
        """Reject empty or insecure JWT secrets and invalid bounds."""
        if not self.SECRET_KEY.strip():
            raise ValueError("SECRET_KEY must not be empty.")
        if self.ENVIRONMENT in {"staging", "production"} and (
            self.SECRET_KEY == DEFAULT_DEV_SECRET_KEY or len(self.SECRET_KEY.strip()) < 32
        ):
            raise ValueError(
                "SECRET_KEY must be overridden with at least 32 characters in staging/production."
            )
        if self.ACCESS_TOKEN_EXPIRE_MINUTES <= 0:
            raise ValueError("ACCESS_TOKEN_EXPIRE_MINUTES must be greater than 0.")
        if self.MAX_UPLOAD_SIZE_BYTES <= 0:
            raise ValueError("MAX_UPLOAD_SIZE_BYTES must be greater than 0.")
        if not self.RATE_LIMIT_STORAGE_URI.strip():
            raise ValueError("RATE_LIMIT_STORAGE_URI must not be empty.")
        return self

    @property
    def minio_access_key(self) -> str:
        """Return scoped S3 service access key, falling back to root user in local dev."""
        return self.MINIO_ACCESS_KEY.strip() or self.MINIO_ROOT_USER

    @property
    def minio_secret_key(self) -> str:
        """Return scoped S3 service secret key, falling back to root password in local dev."""
        return self.MINIO_SECRET_KEY.strip() or self.MINIO_ROOT_PASSWORD


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings: Settings = get_settings()
