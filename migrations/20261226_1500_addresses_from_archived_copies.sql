-- 20261226_1500_addresses_from_archived_copies.sql
--
-- Nine projects are listed twice: a current entry without a website, and an archived copy that has
-- it. A check of crewai.com therefore found only the archived copy. This copies the website over,
-- only where the current entry has none and both entries name the same GitHub repository.
--
-- Safe to re-run. Way back:
--   UPDATE agents SET website_url = NULL WHERE handle IN ('agentscope', 'crewai', 'flowise',
--     'agentpilot', 'langroid', 'taskweaver', 'openhands', 'agentgpt', 'superagi');

BEGIN;
SET LOCAL lock_timeout = '3s';

UPDATE agents c
SET website_url = a.website_url
FROM agents a, (VALUES
  ('agentscope_ai_agentscope',    'agentscope'),
  ('crewaiinc_crewai',            'crewai'),
  ('flowiseai_flowise',           'flowise'),
  ('jbexta_agentpilot',           'agentpilot'),
  ('langroid_langroid',           'langroid'),
  ('microsoft_taskweaver',        'taskweaver'),
  ('openhands_openhands',         'openhands'),
  ('reworkd_agentgpt',            'agentgpt'),
  ('transformeroptimus_superagi', 'superagi')
) AS pair (archived, current)
WHERE a.handle = pair.archived AND a.tier = 'archived'
  AND c.handle = pair.current AND c.tier <> 'archived'
  AND c.website_url IS NULL AND a.website_url IS NOT NULL
  AND lower(regexp_replace(rtrim(c.github_url, '/'), '\.git$', '')) = lower(regexp_replace(rtrim(a.github_url, '/'), '\.git$', ''));

COMMIT;
