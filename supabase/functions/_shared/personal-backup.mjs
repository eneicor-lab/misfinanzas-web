const encoder = new TextEncoder();
const decoder = new TextDecoder();
const modules = new Set(['book', 'catalogs', 'planning', 'reminders', 'preferences']);
const mime = 'application/octet-stream';

function validateScope(owner, revision) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(owner) ||
      !Number.isSafeInteger(revision) || revision < 1) throw Error('Invalid backup scope');
}

function validateSnapshot(snapshot, owner, revision) {
  validateScope(owner, revision);
  if (snapshot?.owner !== owner || snapshot.revision !== revision ||
      !snapshot.modules || typeof snapshot.modules !== 'object' || Array.isArray(snapshot.modules) ||
      Object.keys(snapshot.modules).some(name => !modules.has(name))) throw Error('Invalid backup snapshot');
}

const scope = (owner, revision) => encoder.encode(JSON.stringify(['MisFinanzas personal backup', 1, owner, revision]));

async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    value => value.toString(16).padStart(2, '0')).join('');
}

export function personalDrive(accessToken, request = fetch) {
  async function download(id) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw Error('Invalid Drive file reference');
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media';
    const response = await request(url, {headers:{Authorization:'Bearer '+accessToken}, redirect:'error'});
    if (!response.ok) throw Error('Drive backup could not be read');
    return new Uint8Array(await response.arrayBuffer());
  }
  async function upload(bytes) {
    const boundary = 'misfinanzas-' + crypto.randomUUID();
    const metadata = JSON.stringify({name:'MisFinanzas-respaldo.cifrado', parents:['appDataFolder'], mimeType:mime});
    const body = new Blob([
      '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+metadata+'\r\n',
      '--'+boundary+'\r\nContent-Type: '+mime+'\r\n\r\n', bytes, '\r\n--'+boundary+'--\r\n',
    ]);
    const response = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method:'POST', headers:{Authorization:'Bearer '+accessToken, 'Content-Type':'multipart/related; boundary='+boundary},
      body, redirect:'error',
    });
    if (!response.ok) throw Error('Drive backup could not be written');
    const {id} = await response.json();
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) throw Error('Drive did not return a file reference');
    return id;
  }
  return {upload, download};
}

export async function writeVerifiedBackup({owner, revision, snapshot, key, storage, acknowledge}) {
  validateSnapshot(snapshot, owner, revision);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {name:'AES-GCM', iv, additionalData:scope(owner,revision)}, key, encoder.encode(JSON.stringify(snapshot)));
  const bytes = new Uint8Array(iv.byteLength+ciphertext.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(ciphertext), iv.byteLength);
  const sha256 = await digest(bytes);
  const objectId = await storage.upload(bytes);
  const receipt = {owner, revision, objectId, sha256};
  await readVerifiedBackup({owner, receipt, key, storage});
  if (await acknowledge(receipt) !== true) throw Error('The verified backup revision could not be acknowledged');
  return receipt;
}

export async function readVerifiedBackup({owner, receipt, key, storage}) {
  if (receipt?.owner !== owner || !/^[0-9a-f]{64}$/.test(receipt.sha256)) throw Error('Invalid backup receipt');
  const {revision, objectId, sha256} = receipt;
  validateScope(owner, revision);
  const bytes = await storage.download(objectId);
  if (bytes.byteLength < 28 || await digest(bytes) !== sha256) throw Error('Drive backup digest does not match');
  const clear = await crypto.subtle.decrypt(
    {name:'AES-GCM', iv:bytes.subarray(0,12), additionalData:scope(owner,revision)}, key, bytes.subarray(12));
  const snapshot = JSON.parse(decoder.decode(clear));
  validateSnapshot(snapshot, owner, revision);
  return snapshot;
}

// Use the internal pending-snapshot RPC so active owners without changes do not touch Drive.
export async function backupIfChanged({owner, loadPending, key, storage, acknowledge}) {
  const snapshot = await loadPending(owner);
  if (snapshot === null) return {status:'unchanged'};
  const receipt = await writeVerifiedBackup({owner, revision:snapshot.revision, snapshot, key, storage, acknowledge});
  return {status:'verified', receipt};
}
