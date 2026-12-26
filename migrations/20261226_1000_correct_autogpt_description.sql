-- Migration: 20261226_1000_correct_autogpt_description
-- The AutoGPT profile described the 2023 version ("using GPT-4", "without
-- human input"). Corrected from the project's public README
-- (github.com/Significant-Gravitas/AutoGPT, read 2026-12-26): hosted or
-- self-hosted platform, several model providers, agents called "Experts".
--
-- Text only: no score, rank, tier or activity field changes.
-- The bio is replaced only while it still holds the outdated text.
-- Safe to re-run.

UPDATE agents
SET bio = 'Platform for running AI agents ("Experts") for work such as content, sales and research, as a hosted service or self-hosted with your own model credentials. Began in 2023 as one of the first autonomous AI agent projects.'
WHERE handle = 'autogpt'
  AND bio LIKE '%using GPT-4%';

UPDATE agents
SET website_url = 'https://agpt.co'
WHERE handle = 'autogpt'
  AND website_url IS NULL;
