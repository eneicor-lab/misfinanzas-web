#!/usr/bin/env python3
"""One-time protected financial/Auth archive. Never emits identity data or secrets."""
import hashlib
import json
import os
import pathlib
import subprocess
import tarfile
import tempfile
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone

def http(url, data=None, headers=None):
    req=urllib.request.Request(url,data=data,headers=headers or {})
    with urllib.request.urlopen(req,timeout=120) as response:
        return response.read()

def main():
    for name in ("PGCLIENT_CONTAINER","PGPASSWORD","MF_BACKUP_ENCRYPTION_KEY",
                 "GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REFRESH_TOKEN"):
        if not os.environ.get(name):
            raise RuntimeError("Required private configuration missing: "+name)
    if len(os.environ["MF_BACKUP_ENCRYPTION_KEY"])<32:
        raise RuntimeError("Backup encryption key length not accepted")
    with tempfile.TemporaryDirectory(prefix="mf-protected-auth-",dir=os.environ["RUNNER_TEMP"]) as temp:
        base=pathlib.Path(temp)
        bundle=base/"bundle"
        subprocess.run(["python3","tools/backup_snapshot.py",str(bundle)],check=True,timeout=900)
        manifest=json.loads((bundle/"MANIFEST.json").read_text())
        identity=json.loads((bundle/"auth-source.json").read_text())
        users=identity.get("tables",{}).get("users",[])
        entities=identity.get("tables",{}).get("identities",[])
        if identity.get("format")!=1 or len(users)!=1 or not entities:
            raise RuntimeError("Protected Auth snapshot does not contain the expected original identity")
        owner=identity["owner_id"]
        if users[0].get("id")!=owner or any(item.get("user_id")!=owner for item in entities):
            raise RuntimeError("Protected Auth identity linkage inconsistent")
        if not users[0].get("encrypted_password") or not identity.get("mfa_enrollment_excluded"):
            raise RuntimeError("Auth password recovery scope must be reviewed")
        for filename,receipt in manifest.get("files",{}).items():
            raw=(bundle/filename).read_bytes()
            if hashlib.sha256(raw).hexdigest()!=receipt["sha256"] or len(raw)!=receipt["bytes"]:
                raise RuntimeError("Source snapshot SHA-256 validation failed")
        archive=base/"protected-auth-financial.tar.gz"
        with tarfile.open(archive,"w:gz") as target:
            for item in sorted(bundle.iterdir()):
                target.add(item,arcname=item.name,recursive=False)
        encrypted=base/"protected-auth-financial.tar.gz.gpg"
        key=os.environ["MF_BACKUP_ENCRYPTION_KEY"]
        subprocess.run(["gpg","--batch","--yes","--pinentry-mode","loopback",
                        "--passphrase-fd","0","--symmetric","--cipher-algo","AES256",
                        "--output",str(encrypted),str(archive)],
                       input=key+"\n",text=True,check=True,stdout=subprocess.DEVNULL)
        digest=hashlib.sha256(encrypted.read_bytes()).hexdigest()
        archive.unlink()
        for item in bundle.iterdir():
            item.unlink()
        bundle.rmdir()
        form=urllib.parse.urlencode({
            "client_id":os.environ["GOOGLE_CLIENT_ID"],
            "client_secret":os.environ["GOOGLE_CLIENT_SECRET"],
            "refresh_token":os.environ["GOOGLE_REFRESH_TOKEN"],
            "grant_type":"refresh_token",
        }).encode()
        token=json.loads(http("https://oauth2.googleapis.com/token",form))["access_token"]
        auth={"Authorization":"Bearer "+token}
        api="https://www.googleapis.com/drive/v3/files"
        query=urllib.parse.urlencode({
            "q":"trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = 'MisFinanzas - Auth Protegido' and appProperties has { key='application' and value='MisFinanzas' } and appProperties has { key='purpose' and value='protected-auth' }",
            "fields":"files(id),nextPageToken","pageSize":100,
        })
        found=json.loads(http(api+"?"+query,headers=auth))
        if len(found.get("files",[]))>1 or found.get("nextPageToken"):
            raise RuntimeError("Ambiguous protected Auth backup destination")
        if found["files"]:
            parent=found["files"][0]["id"]
        else:
            folder={"name":"MisFinanzas - Auth Protegido",
                    "mimeType":"application/vnd.google-apps.folder",
                    "appProperties":{"application":"MisFinanzas","purpose":"protected-auth"}}
            parent=json.loads(http(api+"?fields=id",json.dumps(folder).encode(),
                {**auth,"Content-Type":"application/json"}))["id"]
        name="MisFinanzas_Auth_"+datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")+".tar.gz.gpg"
        metadata={"name":name,"mimeType":"application/octet-stream","parents":[parent],
                  "appProperties":{"application":"MisFinanzas","type":"encrypted-auth-backup",
                                   "format":"financial-auth-v1"}}
        boundary=uuid.uuid4().hex
        content=encrypted.read_bytes()
        body=(("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n").encode()
              +json.dumps(metadata).encode()
              +("\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n").encode()
              +content+("\r\n--"+boundary+"--\r\n").encode())
        receipt=json.loads(http("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size",
            body,{**auth,"Content-Type":"multipart/related; boundary="+boundary}))
        restored=http(api+"/"+receipt["id"]+"?alt=media",headers=auth)
        if hashlib.sha256(restored).hexdigest()!=digest or len(restored)!=len(content):
            raise RuntimeError("Drive encrypted/Auth archive does not match SHA-256")
        returned=base/"verified-returned.gpg"
        returned.write_bytes(restored)
        recovered=base/"verified-returned.tar.gz"
        subprocess.run(["gpg","--batch","--yes","--pinentry-mode","loopback",
                        "--passphrase-fd","0","--decrypt","--output",str(recovered),str(returned)],
                       input=key+"\n",text=True,check=True,stdout=subprocess.DEVNULL)
        with tarfile.open(recovered,"r:gz") as recovered_tar:
            files={entry.name:recovered_tar.extractfile(entry).read()
                   for entry in recovered_tar.getmembers() if entry.isfile()}
        recovered_manifest=json.loads(files["MANIFEST.json"])
        for filename,record in recovered_manifest["files"].items():
            payload=files[filename]
            if hashlib.sha256(payload).hexdigest()!=record["sha256"] or len(payload)!=record["bytes"]:
                raise RuntimeError("Recovered financial/Auth file manifest mismatch")
        if json.loads(files["auth-source.json"])!=identity:
            raise RuntimeError("Recovered Auth identity mismatch")
        print("PASS encrypted financial/Auth snapshot from one consistent source snapshot")
        print("PASS remote Google Drive byte-for-byte SHA-256, decrypt and source-manifest round-trip")
        print("Auth protected copy is not a certification of a complete hosted GoTrue recovery")
        print("Encrypted archive SHA-256:",digest)
        print("Private Drive receipt ID:",receipt["id"])

if __name__=="__main__":
    main()
