"""Encrypt and verify a suspended test account snapshot using private Drive storage."""
import hashlib
import json
import os
import sys
import uuid

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from private_drive import Drive

PURPOSE = 'test-reset-v1'
HEADER = b'MFTEST1'


def validate(snapshot, expected_owner, expected_revision):
    uuid.UUID(expected_owner)
    if snapshot.get('format') != 'mf-test-module-snapshot-v1':
        raise ValueError('Unsupported test snapshot format')
    revision = snapshot.get('dataRevision')
    if (snapshot.get('owner') != expected_owner or type(revision) is not int
            or revision < 1 or revision != expected_revision):
        raise ValueError('Test identity or snapshot revision mismatch')
    modules = snapshot.get('modules')
    if not isinstance(modules, list) or not modules:
        raise ValueError('No module state to archive')
    seen = set()
    for row in modules:
        name = row.get('module')
        if (name not in {'book', 'catalogs', 'planning', 'reminders', 'preferences', 'notifications'}
                or name in seen or type(row.get('revision')) is not int
                or row['revision'] < 1 or not isinstance(row.get('payload'), (dict, list))):
            raise ValueError('Invalid snapshot module')
        seen.add(name)


def key_for(secret, salt):
    return hashlib.scrypt(secret.encode(), salt=salt, n=2**17, r=8, p=1,
                          maxmem=256*1024*1024, dklen=32)


def recover(envelope, secret, expected_owner, expected_revision):
    if not envelope.startswith(HEADER) or len(envelope) < len(HEADER)+44:
        raise ValueError('Invalid test archive')
    offset = len(HEADER)
    salt, nonce = envelope[offset:offset+16], envelope[offset+16:offset+28]
    raw = AESGCM(key_for(secret, salt)).decrypt(nonce, envelope[offset+28:], HEADER)
    validate(json.loads(raw), expected_owner, expected_revision)
    return raw


def archive(snapshot, expected_owner, expected_revision, secret, drive):
    validate(snapshot, expected_owner, expected_revision)
    if len(secret) < 24 or '\n' in secret or '\r' in secret:
        raise ValueError('Test archive encryption key is unsuitable')
    raw = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, allow_nan=False,
                     separators=(',', ':')).encode()
    salt, nonce = os.urandom(16), os.urandom(12)
    encrypted = HEADER + salt + nonce + AESGCM(key_for(secret, salt)).encrypt(nonce, raw, HEADER)
    folder = drive.private_folder('MisFinanzas - Respaldo de pruebas', PURPOSE)
    item = drive.put_new(folder, f'MisFinanzas_test_reset_{uuid.uuid4().hex}.mfb',
                         encrypted, PURPOSE)
    fetched = drive.download(item)
    if recover(fetched, secret, expected_owner, expected_revision) != raw:
        raise RuntimeError('Restored snapshot differs from the original')
    return {'owner': expected_owner, 'revision': expected_revision,
            'object_id': item['id'], 'sha256': hashlib.sha256(fetched).hexdigest()}


def main():
    owner, revision, receipt = sys.argv[1:]
    snapshot = json.load(sys.stdin)
    verified = archive(snapshot, owner, int(revision), os.environ['MF_TEST_BACKUP_KEY'], Drive())
    fd = os.open(receipt, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as output:
        json.dump(verified, output)
    print('PASS encrypted test archive downloaded and decrypted with exact content')


if __name__ == '__main__':
    main()
