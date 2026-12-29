import base64

import pytest

from app.crypto import (
    KEY_BYTES,
    NONCE_BYTES,
    ConnectionCipher,
    DecryptionError,
    EncryptedSecret,
    EncryptionConfigError,
    connection_aad,
    decode_master_key,
)

MASTER = bytes(range(32))
SECRET = "sk-test-super-secret-key-wxyz"
AAD = connection_aad(
    user_id="user-1",
    connection_id="conn-1",
    provider="openai",
)


def test_decode_master_key_accepts_base64_hex_and_urlsafe() -> None:
    base64_key = base64.b64encode(MASTER).decode("ascii")
    urlsafe_key = base64.urlsafe_b64encode(MASTER).rstrip(b"=").decode("ascii")
    hex_key = MASTER.hex()

    assert decode_master_key(base64_key) == MASTER
    assert decode_master_key(hex_key) == MASTER
    assert decode_master_key(hex_key.upper()) == MASTER
    assert decode_master_key(urlsafe_key) == MASTER


@pytest.mark.parametrize(
    "encoded",
    [
        "",
        "   ",
        "not-base64-at-all!!",
        base64.b64encode(b"too-short").decode("ascii"),
        base64.b64encode(b"x" * 33).decode("ascii"),
    ],
)
def test_decode_master_key_rejects_bad_values(encoded: str) -> None:
    with pytest.raises(EncryptionConfigError) as exc_info:
        decode_master_key(encoded)
    assert "CONNECTIONS_ENCRYPTION_KEY" in str(exc_info.value) or "32 bytes" in str(exc_info.value)


def test_cipher_requires_exactly_32_key_bytes() -> None:
    with pytest.raises(EncryptionConfigError):
        ConnectionCipher(b"short-key")


def test_encrypt_decrypt_round_trip_uses_random_nonce() -> None:
    cipher = ConnectionCipher(MASTER)

    first = cipher.encrypt(SECRET, aad=AAD)
    second = cipher.encrypt(SECRET, aad=AAD)

    assert len(first.nonce) == NONCE_BYTES
    assert len(second.nonce) == NONCE_BYTES
    assert first.nonce != second.nonce
    assert first.ciphertext != second.ciphertext
    assert SECRET.encode() not in first.ciphertext
    assert cipher.decrypt(first, aad=AAD) == SECRET
    assert cipher.decrypt(second, aad=AAD) == SECRET


def test_decrypt_rejects_wrong_aad_wrong_key_and_tampering() -> None:
    cipher = ConnectionCipher(MASTER)
    encrypted = cipher.encrypt(SECRET, aad=AAD)

    wrong_user = connection_aad(
        user_id="user-2",
        connection_id="conn-1",
        provider="openai",
    )
    wrong_provider = connection_aad(
        user_id="user-1",
        connection_id="conn-1",
        provider="anthropic",
    )
    with pytest.raises(DecryptionError):
        cipher.decrypt(encrypted, aad=wrong_user)
    with pytest.raises(DecryptionError):
        cipher.decrypt(encrypted, aad=wrong_provider)
    with pytest.raises(DecryptionError):
        ConnectionCipher(b"\x01" * KEY_BYTES).decrypt(encrypted, aad=AAD)

    tampered = bytearray(encrypted.ciphertext)
    tampered[0] ^= 0xFF
    with pytest.raises(DecryptionError):
        cipher.decrypt(
            EncryptedSecret(ciphertext=bytes(tampered), nonce=encrypted.nonce),
            aad=AAD,
        )
    with pytest.raises(DecryptionError):
        cipher.decrypt(
            EncryptedSecret(ciphertext=encrypted.ciphertext, nonce=b"short"),
            aad=AAD,
        )


def test_cipher_repr_does_not_leak_material() -> None:
    cipher = ConnectionCipher(MASTER)
    assert repr(cipher) == "ConnectionCipher(<redacted>)"
    assert MASTER.hex() not in repr(cipher)
