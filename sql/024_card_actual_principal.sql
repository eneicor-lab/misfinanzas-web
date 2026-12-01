BEGIN;
SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE d text; before_text text;
BEGIN
 SELECT pg_get_functiondef('mf_next.validate_debt_replay(jsonb)'::regprocedure) INTO d;
 IF position('actualPrincipal' IN d)=0 THEN
  before_text:=$old$before_amount:=before_amount+(plan->>'amount')::numeric-floor((plan->>'amount')::numeric*(plan->>'paid')::numeric/(plan->>'terms')::numeric);$old$;
  IF position(before_text IN d)=0 THEN RAISE EXCEPTION 'Validator differs from migration baseline'; END IF;
  d:=replace(d,before_text,$new$before_amount:=before_amount+(plan->>'amount')::numeric-coalesce((plan->>'principalPaid')::numeric,floor((plan->>'amount')::numeric*(plan->>'paid')::numeric/(plan->>'terms')::numeric));$new$);
  before_text:=$old$     IF mf_next.book_int(a->'capital')<>before_amount-after_amount THEN RAISE EXCEPTION 'Installment allocation mismatch';END IF;allocated:=allocated+before_amount-after_amount;plans:=jsonb_set(plans,ARRAY[card_id,target,'paid'],to_jsonb(paid));$old$;
  IF position(before_text IN d)=0 THEN RAISE EXCEPTION 'Validator differs from migration baseline'; END IF;
  d:=replace(d,before_text,$new$     IF a->'actualPrincipal'='true'::jsonb THEN
      before_amount:=(plan->>'amount')::numeric-coalesce((plan->>'principalPaid')::numeric,floor((plan->>'amount')::numeric*previous_paid/terms));
      after_amount:=before_amount-mf_next.book_int(a->'capital',0,before_amount::bigint);
      IF paid=terms AND after_amount<>0 THEN RAISE EXCEPTION 'Capital remains after last installment'; END IF;
      plans:=jsonb_set(plans,ARRAY[card_id,target,'principalPaid'],to_jsonb((plan->>'amount')::numeric-after_amount),true);
     ELSIF plan?'principalPaid' OR mf_next.book_int(a->'capital')<>before_amount-after_amount THEN
      RAISE EXCEPTION 'Installment allocation mismatch';
     END IF;
     allocated:=allocated+before_amount-after_amount;
     plans:=jsonb_set(plans,ARRAY[card_id,target,'paid'],to_jsonb(paid));$new$);
  before_text:=$old$OR plan->'paid' IS DISTINCT FROM actual_plan->'paid'$old$;
  IF position(before_text IN d)=0 THEN RAISE EXCEPTION 'Validator differs from migration baseline'; END IF;
  d:=replace(d,before_text,$new$OR plan->'principalPaid' IS DISTINCT FROM actual_plan->'principalPaid' OR plan->'paid' IS DISTINCT FROM actual_plan->'paid'$new$);
  EXECUTE d;
 END IF;
 SELECT pg_get_functiondef('mf_next.validate_book(jsonb)'::regprocedure) INTO d;
 IF position('principalPaid' IN d)=0 THEN
  before_text:=$old$actual:=actual+amount-floor(amount::numeric*paid/terms);$old$;
  IF position(before_text IN d)=0 THEN RAISE EXCEPTION 'Validator differs from migration baseline'; END IF;
  d:=replace(d,before_text,$new$actual:=actual+amount-CASE WHEN purchase?'principalPaid' THEN mf_next.book_int(purchase->'principalPaid',0,amount) ELSE floor(amount::numeric*paid/terms) END;$new$);
  EXECUTE d;
 END IF;
END $migration$;
CREATE OR REPLACE FUNCTION mf_next.operations_contract() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('version',2,'authorized',auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=auth.uid()),'loan_agreements',true,'card_actual_principal',true)
$$;
NOTIFY pgrst,'reload schema';
COMMIT;
