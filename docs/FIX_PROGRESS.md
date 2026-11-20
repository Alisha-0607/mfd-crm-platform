# FIX_PROGRESS.md

| Fix | Description | Status |
|-----|------------|--------|
| FIX 1 | WhatsApp simulator: matched field names (from_number/text/interactive_id), show bot replies/images/interactive buttons, typing indicator, inline+toast errors with HTTP status, load history on select+send, holdings panel calls portfolio-summary endpoint with total value, added Vitest test (4 cases pass) | ✅ Done |
| FIX 2 | Import page: matched backend field names (auto_applied/queued/duplicates_in_file/duplicates_existing/rows_failed/status/time_budget_hit/ai_unavailable_rows), zero values render as "0" not blank, clear status pill (Completed/Partial/Failed), "All rows already imported" note, duplicate breakdown card, review queue link when queued>0, error state with backend message, added Vitest test (3 cases: zero values, typical values, all-duplicates) | ✅ Done |
| FIX 3 | Command Center: render real orchestrator final_output as answer, render tool results as readable tables/lists (clients, review items, opportunities, search matches, portfolio), expandable step traces with tool/outcome/duration_ms, helpful fallback listing capabilities for unroutable requests, replaced quick prompts with tool-matching prompts, confirmation cards working, added backend test (5 prompt chips routing to supported tools) and Vitest test (4 test cases pass) | ✅ Done |
| FIX 4 | AI Builder: removed all hard-coded/sample proposals, fabricated PR links and check badges; loads real proposals from GET /v1/agents/developer/proposals with real backend status names, real check results, PR link only when pr_url exists, submitting progress state with visible 90s timeout notice, display clear errors and rejection reasons, new proposal at top, updated explanatory text to match AST/CI reality, added 3 example prompt chips, added Vitest tests for empty state and rejected proposal (4 test cases pass) | ✅ Done |
| FIX 5 | Remove fake numbers everywhere: removed hard-coded "+4.2% vs last calendar month" AUM increase from Dashboard, removed fabricated "Autonomous Agents Status: All 5 Active" badge, replaced hard-coded "Confidence score < 92%" review subtitle with "Requires advisor intervention", replaced static mock opportunities cards with dynamic count and status message from API, replaced top-bar title "Executive Workspace" fallback with dynamic route-derived real page titles across all routes | ✅ Done |
| FIX 6 | Capital gains request draft messages: removed false claims ('official', 'prepared', 'attached', tax advice), updated suggested message to indicative-only wording ("Hello {name}, I have noted your request for a capital gains statement. I will share the statement with you shortly. Any figures shown so far are indicative only."), updated response text & opportunity prompt constraints against claims of attachments or guaranteed outcomes, updated existing tests and added test asserting absence of 'official' and 'attached' in generated drafts (all 44 tests pass) | ✅ Done |
| FIX 7 | Brand update: renamed app to "Anvesh" and tagline to "AI-Native Wealth & Enterprise Support Hub" in src/config/brand.ts, updated sidebar logo letter to "A", updated layout page title and landing.html title/brand constants, updated PWA manifest name/short_name/description, updated desktop productName in desktop/package.json, eliminated all remaining "Your App Name" and "MFD CRM Platform" occurrences across repository | ✅ Done |
| FIX 8 | Slow imports: added "timings" object to auditor run summary recording duration (seconds) and db_round_trips per graph node, logged node timings via logger.info, eliminated unneeded commission rules query and commission recalculation when applied_rows is empty (0 DB calls in commissions for duplicates), skipped review_queue queries in persist when queued_rows is empty, verified with mocked benchmark (34/34 tests pass) | ✅ Done |
| FIX 9 | Speed: non-blocking thread-pool execution for sync routes/auth, in-memory 60s API key cache with throttled last_used_at, 20s advisor-scoped TTL cache for dashboard & commission totals with write invalidation, Server-Timing/X-Process-Time headers + GZip + query counter, parallelized queries in ThreadPoolExecutor, 12_perf.sql function and 12_perf_indexes.sql idempotent indexes, frontend SWR cache in api.ts with deduplication + token caching, code-split recharts via next/dynamic (dashboard 342 kB -> 183 kB), sidebar hover prefetching, all 243 backend tests pass, vitest cache tests pass | ✅ Done |

## Performance Benchmarks (FIX 9)

### DB Round Trips per Endpoint
| Endpoint | Before | After (Cold) | After (Cached) |
|---|---|---|---|
| GET /v1/dashboard/summary | 7 serial | 2 concurrent | 0 (TTL hit) |
| GET /v1/commissions | 2-3 queries | 1 query | 1 query (totals cached) |
| GET /v1/clients | 1 blocking | 1 thread-pool | 1 thread-pool |
| GET /v1/review-queue | 1 blocking | 1 thread-pool | 1 thread-pool |
| GET /v1/whatsapp/conversations | 2 blocking | 1-2 thread-pool | 1-2 thread-pool |

### Route First-Load JS Sizes
| Route | Before (Monolithic recharts) | After (Dynamic ssr:false) | Reduction |
|---|---|---|---|
| /dashboard | ~342 kB | 183 kB | -159 kB (~46%) |
| /commissions | ~343 kB | 184 kB | -159 kB (~46%) |
| /clients | ~184 kB | 184 kB | Baseline |
| /clients/detail | ~295 kB | 295 kB | Baseline |
| /review | ~183 kB | 183 kB | Baseline |
| /import | ~183 kB | 183 kB | Baseline |
| /whatsapp | ~184 kB | 184 kB | Baseline |
| /command-center | ~184 kB | 184 kB | Baseline |
| /ai-builder | ~184 kB | 184 kB | Baseline |
| /settings | ~183 kB | 183 kB | Baseline |
