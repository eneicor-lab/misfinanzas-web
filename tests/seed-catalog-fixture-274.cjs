const fs=require('fs'),p=require('path');const value=fs.readFileSync(p.join(__dirname,'catalog-restored-274.json'),'utf8');
fs.writeFileSync(p.join(process.env.RUNNER_TEMP,'catalog-fixture.sql'),"INSERT INTO mf_next.module_state(owner_id,module,revision,payload) SELECT owner_id,'catalogs',2,'"+value.replaceAll("'","''")+"'::jsonb FROM mf_next.app_owner;");
