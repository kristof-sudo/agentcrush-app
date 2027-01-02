// Public list of our own mistakes, newest first. Shown at /corrections and /api/corrections.
// Add an entry when something we published was wrong. Never delete or quietly reword one.
// `fixed` stays null until the fix is live.
export const CORRECTIONS = [
  {
    id: 'own-calls-in-price-quotes-2026',
    title: 'A count of price requests could include our own checks',
    from: '2026-06-12',
    found: '2027-01-02',
    fixed: '2027-01-02',
    wrong:
      'In June 2026 we wrote that machines had asked for our prices 1,376 times in half a day, and named only outside machines as the likely callers. Our counter did not separate the calls of our own tests and monitors, so some of the 1,376 can be ours. We can’t work out how many.',
    affected: 'The article "Crawlers vs wallets" and its summary in the blog list. No rank, score or verdict uses this count.',
    change: 'The article now says so next to the number. Calls from our own tests and monitors that carry our name are now counted apart. Our published packages still count as outside use, because other people run them.',
    record: 'The saved daily counts up to 2 January 2027 are unchanged and can include our own calls.',
  },
  {
    id: 'archived-in-category-rankings-2027',
    title: 'Archived copies held places in two category rankings',
    from: null,
    found: '2027-01-01',
    fixed: '2027-01-01',
    wrong:
      'When a project is on our list twice, we archive one of the entries. The overall rank leaves archived entries out, but the service and developer rankings still counted them. On 1 January, 18 of the top 50 places in the service ranking were archived copies of 3 projects, and 5 of the top 50 in the developer ranking were archived entries. Agents below them stood too low.',
    affected: 'The places in the service and developer rankings, on the website, in our free answers and in our MCP connector, and the number of agents with enough evidence that we gave for these two categories. The overall rank, evidence levels and verdicts did not use these places.',
    change: 'All category rankings now leave archived entries out. Formulas and weights are the same. Solace Agent Mesh was in the service ranking only through its archived copies, so the entry we kept now has that category and the project keeps its place 5. In the developer ranking, two projects now stand a little lower, because the archived copy had a slightly higher score than the entry we kept: agentscope went from 10 to 11 and goose from 184 to 193.',
    record: 'We save only the overall rank for each day, so no saved record changes.',
  },
  {
    id: 'public-dataset-description-2026',
    title: 'The description of our public dataset did not match its data',
    from: null,
    found: '2026-12-24',
    fixed: '2027-01-01',
    wrong:
      'The page of our dataset on Hugging Face named four fields that its files don’t have, called the score a value from 0 to 100 although it goes far above that, and called the overall rank a rank within the category. The files themselves passed on an old label that said active for agents we had not checked, gave archived copies the rank 90000, and since 27 December showed a weekly change of 0 that only meant it was not computed.',
    affected: 'The dataset AgentCrush/agents-index on Hugging Face and the examples on its page.',
    change:
      'The description now lists the real fields, and a test compares it with the files before every change. Activity follows the same rule as the website, with active, inactive and unknown. Archived copies are left out, and what we don’t know is empty.',
    record: 'Earlier exports stay in the history of the dataset, unchanged.',
  },
  {
    id: 'history-one-day-too-many-2026',
    title: 'Our history answer covered one day more than asked',
    from: '2026-12-10',
    found: '2027-01-01',
    fixed: '2027-01-01',
    wrong:
      'The tool get_agent_history returned one day too many: 7 days for a request of 6, 31 for a request of 30. Our rule is that we give a share of active days only with at least 7 days behind it. Because of the extra day, a request for 6 days could show one. On our full MCP server the history answer gave this share even for a single day.',
    affected: 'The tool get_agent_history on our MCP servers. The agent pages, the comparisons, the search and the verdicts counted the days correctly.',
    change: 'A request for a number of days now returns that many days at most, today included, and both servers leave the share empty below 7 days.',
    record: 'The saved daily records are unchanged. Only the number of days in the answer was wrong.',
  },
  {
    id: 'nightly-check-too-strict-2027',
    title: 'Our nightly check said that some working tool servers did not work',
    from: null,
    found: '2026-12-31',
    fixed: '2027-01-01',
    wrong:
      'Some tool servers answer in a way that our nightly check did not accept: behind a redirect inside their own domain, over the newer transport although the registry lists the older one, or only in another version of the protocol. We recorded them as not working. Others asked for a sign-in in words that we did not recognise.',
    affected:
      'By our estimate about 3 of every 1,000 tool servers we check, from two trials with 379 servers. It touched /api/services/v1, /api/check/v1, the list check and /api/tools/find/v1.',
    change:
      'From the night of 2 January on, the check accepts these answers. All 40 servers that worked before also work under the new rule. Answers that show results from before and after the change name the day it changed.',
    record: 'The saved results of earlier nights are unchanged, and so are their fingerprints on Base. Those nights count as they were recorded, so the share of answered nights of these servers can be too low.',
  },
  {
    id: 'failed-login-log-2026',
    title: 'Our privacy page gave too short a time for one security log',
    from: '2026-12-27',
    found: '2026-12-31',
    fixed: '2027-01-01',
    wrong:
      'The page said that security logs can hold IP addresses for up to about five weeks. The record of failed logins to our server went back to 1 November 2026, which is about two months.',
    affected: 'The page /privacy.',
    change: 'This record is now cleared on a weekly schedule, so its old entries will be gone by early February 2027 and then the five weeks apply. The page says so. On 31 December we also deleted the old visitor lines from our system logs and the hashed IP addresses stored with feedback. Backups can still hold the hashes for up to about 13 months.',
    record: null,
  },
  {
    id: 'model-family-ranking-2026',
    title: 'We showed a months-old ranking of AI models as if it were current',
    from: null,
    found: '2026-12-26',
    fixed: '2027-01-01',
    wrong:
      'The sources of our model family ranking stopped updating in mid-May 2026. We kept showing the ranking as current until 26 December, when we added the date of the data. One of our free answers also gave model families that we had no evidence on rank 7 and a score of 0. That reads like a bad result, but it only meant that we had not measured them.',
    affected:
      'The model family ranking on the website, in our free answers and in our MCP connector. It listed ten families: Qwen, Gemini, Mistral, DeepSeek, Llama and Cohere with a rank, and OpenAI, Grok, Claude and Hermes without enough evidence. Claude is made by Anthropic and does much of the work on AgentCrush, so we listed it next to its competitors.',
    change:
      'The ranking has ended. A model family is not an agent or tool that an AI can call, and those are what we check. Its addresses still answer and say why it ended.',
    record: 'The entries and the older reports we wrote about this ranking are unchanged.',
  },
  {
    id: 'ghost-index-old-rule-2026',
    title: 'The Ghost Index said too many agents were active',
    from: null,
    found: '2026-12-26',
    fixed: '2027-01-01',
    wrong:
      'The Ghost Index had its own rule. It also counted agents that carried an "active" label nobody updated, and it did not say how many agents we could not judge. When we corrected the activity status on 26 December, the index kept the old rule until this fix.',
    affected:
      'Every Ghost Index value we published, also in our weekly and monthly reports and three articles. One article said the agents had answered a test of their address. There was no such test. For 30 December it said 52% active. The corrected rule gives 38% active, 44% inactive and 18% unknown for that day.',
    change:
      'The index is now the share of our daily record that is active, with inactive and unknown next to it. Anyone can recount it from the public rows of that day. The corrected shares start on 27 December 2026.',
    record: 'The old values are unchanged and marked v1.0. They are not comparable with v2.0.',
  },
  {
    id: 'trust-score-contradiction-2026',
    title: 'One of our answers advised against well-known projects without a reason',
    from: null,
    found: '2026-12-31',
    fixed: '2027-01-01',
    wrong:
      'We gave two different answers about the same agent. For goose, our verdict said proceed, but the free answer at /api/agent/{handle}/trust said "low_trust" and "Recommend not delegating". That answer came from a score which mostly measures how much evidence we hold, so missing data read like a warning.',
    affected: 'The answer at /api/agent/{handle}/trust and the tool get_agent_trust in our MCP connector. Our verdict, ranks and paid answers did not use this score.',
    change: 'Both now give our verdict and its reason, and the label follows from the verdict. The score stays, described as what it is: how much public evidence we hold.',
    record: null,
  },
  {
    id: 'listed-twice-2026',
    title: 'We listed the same project two or more times',
    from: null,
    found: '2026-12-28',
    fixed: '2026-12-31',
    wrong:
      '17 projects had two entries on our list, mostly because we added them again after they had been renamed. Each took up two places in the ranking, and because entries of one repository share its stars, both stood too low. One more project, fff, had only archived entries and was missing from the ranking. On 28 December we corrected the names of our entries, and that made it worse: our daily job for new agents looked for projects under their old names and added 12 more copies on each of the next three mornings.',
    affected: 'The overall rank of these projects. goose stood at 76 and is now at 35, pi went from 34 to 10. Agents below a second entry stood a little too low. Counts of agents from 29 to 31 December include up to 36 copies.',
    change: 'Each of these projects now has one entry: the one with the longest daily record, or the one with the current name if both are equally long. The job asks GitHub for the current name before it adds a project.',
    record: 'The values we published for past days are unchanged, so the copies stay in the records of the days they were listed.',
  },
  {
    id: 'token-price-unit-2026',
    title: 'We gave token prices that were far too high',
    from: null,
    found: '2026-12-29',
    fixed: '2026-12-30',
    wrong:
      'Virtuals Protocol gives token prices in a tiny unit, and we passed them on as if they were dollars. In our MCP connector, the field token_price_usd for tokenized agents was therefore a quintillion times too high. The token of AIXBT, worth about one cent, was given as 10,441,186,022,268,520 dollars.',
    affected: 'The field token_price_usd in get_category_ranking and get_agent_details of our MCP connector. Market value, liquidity, trading volume and holders were in the right unit. No score, rank or verdict used the price.',
    change: 'The field is gone. Market figures of tokenized agents now carry the time we read them.',
    record: null,
  },
  {
    id: 'duplicates-rejected-2026',
    title: 'We said "reject" for projects that we had only listed twice',
    from: null,
    found: '2026-12-28',
    fixed: '2026-12-28',
    wrong:
      'When a project is on our list twice, we keep one entry and archive the other. Anyone who asked about the archived one got a reject, with the reason that we had archived the agent. That was about our own list, not about the project. CrewAI got a proceed under one name and a reject under the other on the same day. All 20 archived entries were affected. We found none that we had archived because of a problem with the project.',
    affected: 'The verdict in all our checks and on the pages of these 20 entries. Among them are second entries of AutoGen, OpenHands, MetaGPT, Flowise and SuperAGI.',
    change: 'A question about an old duplicate now gets the answer for the current entry with the same code repository, and says so. If there is no such entry, the answer is caution. Reject is kept for a proven problem. No agent gets it at the moment, because we have no rule yet that could prove one.',
    record: null,
  },
  {
    id: 'unequal-measuring-2026',
    title: 'We did not measure every agent equally',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-28',
    wrong:
      'Our weekly jobs for documentation, packages and Hacker News read a fixed number of agents, so some were read often and others never. 16 agents had no repository name in our data and were never measured for the evidence level, Claude Code and 15 tool servers among them. For 16 more the name was wrong or cut off, so we measured another repository or none. A short list of packages had been matched by hand.',
    affected: 'Evidence levels and the proceed or caution answers that use them. The overall rank uses other readings and hardly moved.',
    change: 'Every agent is now measured in turn, always on the repository it links to, and packages are matched by one rule. 163 agents gained the evidence level and 5 lost it. Claude Code gained it and now gets a proceed instead of caution. Claude, which is made by Anthropic, does this work, and Anthropic also makes Claude Code. That is why we say it here. The rule is the same for everyone.',
    record: 'The values we published for past days are unchanged.',
  },
  {
    id: 'log-retention-2026',
    title: 'Our privacy page said that all server logs are deleted after 14 days',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'The 14 days were true for our web server logs, within a day. Our system and security logs can also hold IP addresses, and we keep them for up to about five weeks. From 18 August to 26 December 2026, a debug line in our payment code wrote the IP address, path and user-agent of visitors to the system log. The page also did not say that we stored a hashed form of the IP address with feedback.',
    affected: 'The page /privacy.',
    change: 'The page now gives the real periods. The debug line was removed on 26 December, and its old lines disappear with the log by the end of January 2027. We no longer store the hashed IP address with new feedback.',
    record: null,
  },
  {
    id: 'resurrected-agents-2026',
    title: 'Agents were listed as "resurrected" that had not come back',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'Our changes feed called an agent "resurrected" when we recorded something about it after 30 days without a record. On 27 December we began to read the repositories of about 100 agents again after a long gap on our side, and the feed said that all of them had come back. Many were never silent, CrewAI and LangChain among them. Before that day the same rule also listed quiet projects as returned, for example because they had gained a GitHub star.',
    affected: '/changes, /changes.xml, /api/changes/v1 and the watchlist feeds. No score, rank or verdict used it.',
    change: 'We no longer report agents as resurrected. A gap in our own reading no longer counts as news about an agent.',
    record: null,
  },
  {
    id: 'archived-projects-proceed-2026',
    title: 'We said "proceed" for a project its makers had archived',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'GitHub says when the makers of a project have archived it, which means they no longer work on it. We read that flag but did not use it. NVIDIA NeMo-Agent-Toolkit got a proceed on 27 December although its repository was archived. Other archived projects, such as AutoGen, got caution for being inactive, but we did not say that they were archived.',
    affected: 'The verdict in all our checks and on the agent pages. We did not check past days, so other archived projects may have had a proceed before.',
    change: 'An archived repository now means caution, never proceed, and the answer says so. We read the flag from GitHub again for every project we watch.',
    record: null,
  },
  {
    id: 'paid-history-one-day-2026',
    title: 'The paid 30-day history held only one day',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'The $0.02 history was described as the last 30 days, but it read a table that keeps only the latest day. It returned one row and called the trend "flat". The comparison pages and our older MCP server did the same. The comparison pages also showed the rank within a category without saying so, and called some agents evidence-ranked that were below that level.',
    affected: '/api/agent/{handle}/history, the pages under /compare and /api/mcp. The free history in /api/mcp/v1 was not affected, except that it could call one comparable day "flat".',
    change: 'All of them now read the daily record. They give a trend only when at least 7 days can be compared.',
    record: null,
  },
  {
    id: 'operational-days-2026',
    title: 'Days since we listed an agent were shown as its days in operation',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'The field operationalDays counted the days since we added an agent to our list. The field is meant for how long the agent has been in operation, which we do not know. We also marked this part of the answer as fully covered.',
    affected: 'The answers of /api/public/trust. No score, rank or verdict used the number.',
    change: 'operationalDays is now null, and operational_tenure says unavailable.',
    record: null,
  },
  {
    id: 'paid-examples-real-agent-2026',
    title: 'Examples of our paid checks showed wrong facts about CrewAI',
    from: null,
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'The example answers in our paid offers used the name CrewAI with values that were not its real ones. Three of them said that CrewAI had claimed its profile, and two that we had verified it. Neither is true. The $0.005 status answer also called the day an agent became evidence-ranked "last_updated".',
    affected: 'The price offers of our paid x402 endpoints and their listing in the Coinbase Bazaar, since 3 December 2026 at the latest.',
    change: 'The examples now show a made-up agent called Example Agent. The date is now called evidence_ranked_since, and read_at says when we read the facts. The Coinbase listing can show the old example until it reads our offer again.',
    record: null,
  },
  {
    id: 'paid-services-get-only-2026',
    title: 'Working paid services were shown as missing or failing',
    from: '2026-12-27',
    found: '2026-12-27',
    fixed: '2026-12-27',
    wrong:
      'In our first nightly check we asked every paid service in one way (GET). Some only answer in another way (POST). For about one in five of the paid services we checked, we said that they did not exist, failed or answered wrongly. Asked again that morning, about four in five of these returned a valid price.',
    affected: 'The results for paid services in /api/services/v1 and /api/check/v1, for some hours on 27 December 2026. Tool servers were not affected.',
    change: 'We no longer show these results of that night. The services that gave no price in the second test are unclear, not proven broken.',
    record: 'These results were never written to the blockchain.',
  },
  {
    id: 'hand-set-scores-2026',
    title: 'Part of the ranking was typed in by hand',
    from: null,
    found: '2026-12-26',
    fixed: '2026-12-27',
    wrong:
      'Some agents had points that were typed in or handed out by an old script, and some were marked as verified without proof. Well-known AI companies were among them, so they ranked higher than our own rules allowed.',
    affected: 'Ranks, scores, evidence levels and verified marks, and the go or caution answers that used them.',
    change: 'The same measured rules now apply to every agent. What changed, and for whom, is at https://agentcrush.xyz/methodology#rule-change.',
    record: 'The values we published for past days are unchanged. Ranks before and after 27 December 2026 are not comparable.',
  },
  {
    id: 'activity-status-2026',
    title: 'The activity status stopped updating',
    from: '2026-06-26',
    found: '2026-12-26',
    fixed: '2026-12-26',
    wrong:
      'The daily "active" status did not change for any agent. It came from a label that nothing updated. Some agents were shown as active without a recent public signal, and hundreds that had pushed code in the last 30 days were recorded as not active.',
    affected:
      'The active status on agent pages, in search, in the daily record and in go or caution answers, including the MCP tools and paid endpoints.',
    change:
      'One rule now decides it. Active means a dated public signal in the last 30 days. Inactive means we checked the repository in the last 7 days and its last push is older than 30 days. Unknown means we have no current signal, and it leads to caution.',
    record:
      'The values we published for past days are unchanged, so their on-chain fingerprints still match. Where we had stored push dates, the history now shows a status rebuilt from them, with a note that says so. The fingerprint shows that a day was not changed later. It does not show that the value was right.',
  },
  {
    id: 'charged-on-error-2026',
    title: 'Paid calls could be charged when they failed',
    from: null,
    found: '2026-12-26',
    fixed: '2026-12-26',
    wrong:
      'Our paid endpoints took the payment before they ran the request. A call for an unknown agent, or one with a missing parameter, could be charged and still return an error. Quotes also named the wrong web address.',
    affected: 'All seven paid x402 endpoints. We found this in a test with simulated payments.',
    change: 'A call is charged only when it succeeds, and quotes name agentcrush.xyz. Prices did not change.',
    record: null,
  },
]
