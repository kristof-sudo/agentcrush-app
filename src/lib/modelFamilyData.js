// The ranking of model families (Qwen, Gemini, Llama and so on) ended on this day.
// Its addresses stay and give this answer, so nobody who asks gets a dead link or old numbers.
// The entries themselves stay in our records and can still be looked up.
export const MODEL_FAMILY_RANKING_ENDED = {
  status: 'ended',
  ended_on: '2027-01-01',
  reason:
    'This ranking has ended. Its sources stopped updating in mid-May 2026, so its order was months old. A model family is also not an agent or tool that an AI can call, and those are what we check. We do not plan to bring it back.',
  entries_note: 'The entries of these model families stay in our records, without a category rank or score.',
  correction_url: 'https://agentcrush.xyz/corrections#model-family-ranking-2026',
  instead: 'https://agentcrush.xyz/rankings',
}
export const MODEL_FAMILY_ENDED_NOTE = `${MODEL_FAMILY_RANKING_ENDED.reason} ${MODEL_FAMILY_RANKING_ENDED.correction_url}`
