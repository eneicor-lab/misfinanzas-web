import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {readVerifiedBackup, writeVerifiedBackup} from '../../supabase/functions/_shared/personal-backup.mjs';

const container = process.env.MF_QA_CONTAINER;
assert.match(container ?? '', /^[a-f0-9]{64}$/);
const database = 'mf_recovery_qa';
const source = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

function sql(statement) {
  const guard = `DO $$ BEGIN
    IF current_database() <> '${database}' OR session_user <> '${database}'
       OR inet_server_addr() IS NOT NULL OR current_setting('server_version_num')::int / 10000 <> 17
    THEN RAISE EXCEPTION 'Unexpected recovery destination'; END IF;
  END $$;`;
  return execFileSync('docker', ['exec', '-i', container, 'psql', '-XqAt',
    '-h', '/var/run/postgresql', '-U', database, '-d', database, '-v', 'ON_ERROR_STOP=1'],
  {input: guard + '\n' + statement, encoding: 'utf8'}).trim();
}

function asOwner(owner, statement) {
  return sql(`SET ROLE authenticated; SET request.jwt.claim.sub = '${owner}'; ${statement}`);
}

console.log('Isolated PostgreSQL 17 container:', container, 'database:', database, 'transport: local socket');
for (const file of ['tests/database/bootstrap.sql', 'sql/001_ledger_isolated.sql', 'sql/004_module_state.sql']) {
  sql(readFileSync(file, 'utf8'));
}

const records = {budgets: [{category: 'QA sintética', amount: 12500}]};
const revision = Number(asOwner(source, `SELECT mf_next.put_module_state('planning', 0, '${JSON.stringify(records)}');`));
assert.equal(revision, 1);
const readPlanning = owner => asOwner(owner, "SELECT payload FROM mf_next.get_module_state('planning');");
assert.equal(readPlanning(other), '');
const snapshot = {owner: source, revision, modules: {planning: JSON.parse(readPlanning(source))}};
let ciphertext;
const storage = {
  upload: async bytes => { ciphertext = bytes.slice(); return 'qa-synthetic'; },
  download: async id => { assert.equal(id, 'qa-synthetic'); return ciphertext.slice(); },
};
const key = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
const receipt = await writeVerifiedBackup({owner: source, revision, snapshot, key, storage, acknowledge: async () => true});
await assert.rejects(readVerifiedBackup({owner: other, receipt, key, storage}), /receipt/);
const recovered = await readVerifiedBackup({owner: source, receipt, key, storage});
const payload = JSON.stringify(recovered.modules.planning);
assert.deepEqual(recovered, snapshot);
assert.equal(asOwner(source, "SELECT mf_next.put_module_state('planning', 1, '{}');"), '2');
assert.equal(asOwner(source, `SELECT mf_next.put_module_state('planning', 2, '${payload}');`), '3');
assert.deepEqual(JSON.parse(readPlanning(source)), records);
assert.equal(readPlanning(other), '');
console.log('PASS synthetic encrypted round trip, durable PostgreSQL recovery and RLS denial. SHA-256:', receipt.sha256);
