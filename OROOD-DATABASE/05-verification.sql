-- Read-only verification
select to_regclass('public.stores'),to_regclass('public.offers'),to_regprocedure('public.update_merchant_store(text,text,text,text,text,text,boolean,time,time,text)');
