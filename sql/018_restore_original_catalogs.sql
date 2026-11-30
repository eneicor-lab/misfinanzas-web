-- Recuperar23categorías+83subcategorías originales y6entradas aprobadas FIN-01 (Carro/Casa/Afiliaciones y asociaciones).
-- Aditivo, idempotente, titular único verificado, respaldo del catálogo antes de cambiar.
-- No modifica cuentas, movimientos, saldos, usuarios, permisos ni RLS.
-- Cierra sesión en web/Android antes de ejecutar; después vuelve a iniciar sesión.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='20s';
DO $restore_catalog$
DECLARE owner uuid; old_payload jsonb; v jsonb; cats jsonb; revision_before integer;
 standard jsonb := $original${"Gasto":{"Vivienda y hogar":["Arriendo","Administración","Seguro de hogar","Mantenimiento","Impuesto predial","Muebles"],"Vehículos":["Combustible","SOAT","Seguro todo riesgo","Taller","Impuesto vehicular","Peajes","Parqueadero"],"Servicios públicos":["Energía","Agua","Gas","Aseo"],"Comunicaciones":["Celular","Internet","Televisión","Suscripciones digitales"],"Alimentación":["Mercado","Restaurantes","Domicilios"],"Salud":["Medicina prepagada","Consultas","Medicamentos","Odontología"],"Educación":["Colegio","Universidad","Idiomas","Útiles","Uniformes","Transporte escolar"],"Transporte":["Transporte público","Taxi y aplicaciones"],"Vestuario y cuidado":["Ropa","Calzado","Peluquería"],"Familia y dependientes":["Mesadas","Cuidado infantil","Apoyo familiar","Actividades"],"Mascotas":["Alimentación","Veterinaria","Medicamentos","Vacunas","Peluquería","Accesorios"],"Viajes":["Pasajes","Hospedaje","Excursiones"],"Entretenimiento":["Cine","Deportes","Eventos","Streaming"],"Seguros y protección":["Seguro de vida","Exequial","Otros seguros"],"Gastos financieros":["Intereses","Comisiones","Cuota de manejo"],"Afiliaciones e impuestos":["Cuota de asociado","Afiliaciones","Impuestos personales"],"Regalos e imprevistos":["Regalos","Donaciones","Emergencias"],"Carro":["Seguro"],"Casa":["Seguro"],"Afiliaciones y asociaciones":["Cuota de asociado"]},"Ingreso":{"Ingresos laborales":["Salario","Honorarios","Bonificaciones","Comisiones"],"Negocios":["Ventas","Servicios"],"Inversiones":["Intereses recibidos","Dividendos"],"Arrendamientos":["Vivienda","Local"],"Pensiones":["Pensión","Prestaciones"],"Extraordinarios":["Premios","Regalos recibidos","Indemnizaciones"]}}$original$::jsonb;
 kind record; grp record; child text; parent_id text; item_id text; added integer:=0;
BEGIN
 IF (SELECT count(*) FROM mf_next.app_owner)<>1 THEN RAISE EXCEPTION 'Se requiere un único titular; no se modificó nada';END IF;
 SELECT a.owner_id INTO STRICT owner FROM mf_next.app_owner a
 JOIN auth.users u ON u.id=a.owner_id AND u.email_confirmed_at IS NOT NULL;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text||':catalogs',0));
 SELECT m.payload,m.revision INTO old_payload,revision_before FROM mf_next.module_state m WHERE m.owner_id=owner AND m.module='catalogs' FOR UPDATE;
 old_payload:=coalesce(old_payload,'{"categories":[],"people":[],"bills":[]}'::jsonb);revision_before:=coalesce(revision_before,0);
 IF jsonb_typeof(old_payload->'categories') IS DISTINCT FROM 'array' OR jsonb_typeof(old_payload->'people') IS DISTINCT FROM 'array' OR jsonb_typeof(old_payload->'bills') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Catálogo existente inválido; no se reemplazará';END IF;
 cats:=old_payload->'categories';
 FOR kind IN SELECT * FROM jsonb_each(standard) LOOP
  FOR grp IN SELECT * FROM jsonb_each(kind.value) LOOP
   SELECT c->>'id' INTO parent_id FROM jsonb_array_elements(cats) c
    WHERE lower(btrim(c->>'name'))=lower(grp.key) AND c->>'parent' IS NULL AND coalesce(c->>'type',kind.key)=kind.key LIMIT 1;
   IF parent_id IS NULL THEN
    parent_id:=md5('misfinanzas:original:'||kind.key||':'||grp.key)::uuid::text;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(cats)c WHERE c->>'id'=parent_id) THEN
     IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cats)c WHERE c->>'id'=parent_id AND c->>'parent' IS NULL AND c->>'type'=kind.key) THEN RAISE EXCEPTION 'Identificador ocupado por otro grupo; no se modificó nada';END IF;
    ELSE
     cats:=cats||jsonb_build_array(jsonb_build_object('id',parent_id,'type',kind.key,'name',grp.key,'parent',NULL,'active',true));added:=added+1;
    END IF;
   END IF;
   FOR child IN SELECT jsonb_array_elements_text(grp.value) LOOP
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cats)c WHERE lower(btrim(c->>'name'))=lower(child) AND c->>'parent'=parent_id AND coalesce(c->>'type',kind.key)=kind.key) THEN
     item_id:=md5('misfinanzas:original:'||kind.key||':'||grp.key||':'||child)::uuid::text;
     IF EXISTS(SELECT 1 FROM jsonb_array_elements(cats)c WHERE c->>'id'=item_id) THEN
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cats)c WHERE c->>'id'=item_id AND c->>'parent'=parent_id AND c->>'type'=kind.key) THEN RAISE EXCEPTION 'Identificador ocupado por otra subcategoría; no se modificó nada';END IF;
     ELSE
      cats:=cats||jsonb_build_array(jsonb_build_object('id',item_id,'type',kind.key,'name',child,'parent',parent_id,'active',true));added:=added+1;
     END IF;
    END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 IF added>0 THEN
  v:=jsonb_set(old_payload,'{categories}',cats);
  IF NOT old_payload?'original_catalog_restore_backup' THEN
   v:=v||jsonb_build_object('original_catalog_restore_backup',jsonb_build_object('before_revision',revision_before,'after_revision',revision_before+1,'created_at',now(),'payload',old_payload));
  END IF;
  IF octet_length(v::text)>1048576 OR revision_before=2147483647 THEN RAISE EXCEPTION 'Límite de catálogo o revisión; no se modificó nada';END IF;
  INSERT INTO mf_next.module_state(owner_id,module,revision,payload) VALUES(owner,'catalogs',revision_before+1,v)
  ON CONFLICT(owner_id,module) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now();
 END IF;
 RAISE NOTICE 'Restauración completada. Categorías/subcategorías añadidas: %. Cuentas, movimientos y usuarios intactos.',added;
END $restore_catalog$;
SELECT jsonb_build_object('categorias_y_subcategorias',jsonb_array_length(m.payload->'categories'),'respaldo_previo_conservado',m.payload?'original_catalog_restore_backup','revision',m.revision) AS resultado_catalogos
FROM mf_next.module_state m JOIN mf_next.app_owner a ON a.owner_id=m.owner_id WHERE m.module='catalogs';
COMMIT;
