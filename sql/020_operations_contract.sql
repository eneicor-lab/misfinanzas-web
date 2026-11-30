-- Additive function update only. No financial rows/users deleted, no RLS/ACL weakening.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $ops$
DECLARE d text;old text;replacement text;
BEGIN
 SELECT pg_get_functiondef('mf_next.validate_book(jsonb)'::regprocedure) INTO d;
 IF position('''loan_restructure''' IN d)=0 THEN
  old:=$a$'loan_payment','card_payment','card_purchase','card_unify','schedule'$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Book validator version differs; no change applied';END IF;
  EXECUTE replace(d,old,$a$'loan_payment','card_payment','card_purchase','card_unify','loan_restructure','schedule'$a$);
 END IF;
 SELECT pg_get_functiondef('mf_next.validate_debt_replay(jsonb)'::regprocedure) INTO d;
 IF position('''loan_restructure''' IN d)=0 THEN
  old:=$a$ELSIF kind IN ('loan_payment','card_payment') THEN$a$;
  replacement:=$b$ELSIF kind='loan_restructure' THEN
   target:=p->>'loanId';
   IF target IS NULL OR NOT(loan_balances?target) OR p->'confirmed' IS DISTINCT FROM 'true'::jsonb OR coalesce(length(btrim(p->>'reason')),0)<15 THEN RAISE EXCEPTION 'Invalid loan agreement';END IF;
   SELECT value INTO l FROM jsonb_array_elements(debt->'loans') WHERE value->>'id'=target;
   before_amount:=(loan_balances->>target)::numeric;after_amount:=mf_next.book_int(p->'targetPrincipal',0,mf_next.book_int(l->'original',1));delta:=after_amount-before_amount;
   IF delta=0 OR abs(delta)<>amount OR mf_next.book_int(p->'before')<>before_amount OR mf_next.book_int(p->'difference',-999999999999)<>delta THEN RAISE EXCEPTION 'Loan agreement mismatch';END IF;
   loan_balances:=jsonb_set(loan_balances,ARRAY[target],to_jsonb(after_amount));
  ELSIF kind IN ('loan_payment','card_payment') THEN$b$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Debt replay version differs; no change applied';END IF;
  d:=replace(d,old,replacement);
  old:=$a$WHEN 'liability_loan' THEN IF kind<>'loan_payment' OR target IS DISTINCT FROM p->>'loanId' THEN RAISE EXCEPTION 'Invalid loan journal';END IF;expected_delta:=-capital;$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Loan journal validator differs';END IF;
  d:=replace(d,old,$a$WHEN 'liability_loan' THEN IF kind NOT IN ('loan_payment','loan_restructure') OR target IS DISTINCT FROM p->>'loanId' THEN RAISE EXCEPTION 'Invalid loan journal';END IF;expected_delta:=CASE WHEN kind='loan_payment' THEN -capital ELSE delta END;$a$);
  old:=$a$WHEN 'adjustment_negotiation' THEN IF kind<>'card_unify' OR target IS DISTINCT FROM purchase_id THEN RAISE EXCEPTION 'Invalid negotiation journal';END IF;expected_delta:=delta;$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Agreement journal validator differs';END IF;
  d:=replace(d,old,$a$WHEN 'adjustment_negotiation' THEN IF NOT(kind='card_unify' AND target IS NOT DISTINCT FROM purchase_id OR kind='loan_restructure' AND target IS NOT DISTINCT FROM p->>'loanId') THEN RAISE EXCEPTION 'Invalid negotiation journal';END IF;expected_delta:=delta;$a$);
  EXECUTE d;
 END IF;
END $ops$;
CREATE OR REPLACE FUNCTION mf_next.operations_contract() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT jsonb_build_object('version',1,'authorized',auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=auth.uid()),'loan_agreements',true) $$;
REVOKE ALL ON FUNCTION mf_next.operations_contract() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.operations_contract() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
