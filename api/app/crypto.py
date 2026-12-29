import base64
import json
import os
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY_BYTES = 32
NONCE_BYTES = 12


class EncryptionConfigError(ValueError):
    """Raised when CONNECTIONS_ENCRYPTION_KEY is missing or malformed."""


class DecryptionError(Exception):
    """Raised when a stored secret cannot be decrypted or authenticated."""


@dataclass(frozen=True)
class EncryptedSecret:
    ciphertext: bytes
    nonce: bytes


def connection_aad(
    *,
    user_id: str,
    connection_id: str,
    provider: str,
    version: int = 1,
) -> bytes:
    """Bind ciphertext to its owner and row so copied/moved records fail to decrypt."""
    return json.dumps(
        ["connection", version, user_id, connection_id, provider],
        separators=(",", ":"),
    ).encode("utf-8")


def decode_master_key(encoded: str) -> bytes:
    value = encoded.strip()
    if not value:
        raise EncryptionConfigError("CONNECTIONS_ENCRYPTION_KEY is not set.")
    if len(value) == KEY_BYTES * 2 and all(char in "0123456789abcdefABCDEF" for char in value):
        try:
            key = bytes.fromhex(value)
        except ValueError:
            raise EncryptionConfigError(
                "CONNECTIONS_ENCRYPTION_KEY must be a 64-char hex or base64-encoded 32-byte key."
            ) from None
    else:
        padded = value + "=" * (-len(value) % 4)
        try:
            key = base64.b64decode(padded.encode("ascii"), altchars=b"-_", validate=True)
        except (ValueError, UnicodeEncodeError):
            raise EncryptionConfigError(
                "CONNECTIONS_ENCRYPTION_KEY must be a base64-encoded 32-byte key."
            ) from None
    if len(key) != KEY_BYTES:
        raise EncryptionConfigError("CONNECTIONS_ENCRYPTION_KEY must decode to exactly 32 bytes.")
    return key


class ConnectionCipher:
    """AES-256-GCM encryption bound to each connection row via AAD."""

    def __init__(self, master_key: bytes) -> None:
        if len(master_key) != KEY_BYTES:
            raise EncryptionConfigError("Encryption key must be exactly 32 bytes.")
        self._aesgcm = AESGCM(master_key)

    @classmethod
    def from_encoded(cls, encoded: str) -> "ConnectionCipher":
        return cls(decode_master_key(encoded))

    def __repr__(self) -> str:
        return "ConnectionCipher(<redacted>)"

    def encrypt(self, secret: str, *, aad: bytes) -> EncryptedSecret:
        nonce = os.urandom(NONCE_BYTES)
        ciphertext = self._aesgcm.encrypt(nonce, secret.encode("utf-8"), aad)
        return EncryptedSecret(ciphertext=ciphertext, nonce=nonce)

    def decrypt(self, secret: EncryptedSecret, *, aad: bytes) -> str:
        try:
            plaintext = self._aesgcm.decrypt(secret.nonce, secret.ciphertext, aad)
            return plaintext.decode("utf-8")
        except (InvalidTag, ValueError, UnicodeDecodeError):
            raise DecryptionError("Stored API key could not be decrypted.") from None
