ALTER TABLE public.ai_subsystems
 ADD COLUMN IF NOT EXISTS execution_strategy text NOT NULL DEFAULT 'sequential_all';
DO $x$ BEGIN
 ALTER TABLE public.ai_subsystems ADD CONSTRAINT ai_subsystems_execution_strategy_check
 CHECK(execution_strategy IN('sequential_all','first_success'));
EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
UPDATE public.ai_subsystems SET execution_strategy='sequential_all' WHERE key IN('test_interpret','ai_counsel');
UPDATE public.ai_subsystems SET execution_strategy='first_success' WHERE key='assistant';
