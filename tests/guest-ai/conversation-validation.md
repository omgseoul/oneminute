# Conversation-scope validation

Date: 2026-12-21 (Asia/Seoul). Model: gpt-6-luna.

The shared engine distinguishes new questions, substantive follow-ups and acknowledgments. Consecutive guest messages are presented together with indexed history. Prior host approval can justify a brief acknowledgment but cannot authorize a changed plan. Property facts remain grounded in scoped manual source IDs.

The existing language review also verifies repetition and reply scope. Handoffs with earlier host answers receive a scope review to catch unnecessary escalation. Valid normal answers still use two model calls; a contextual handoff can now use two instead of one. One correction is allowed, with at most four calls. Invalid output or a second failed review remains blocked from sending. No manual content or UI settings were changed.

## Final live run

19 anonymous multi-turn scenarios plus three repeat runs: 21/22 matched the expected route and content. All 10 acknowledgment runs omitted old instructions. Seven local regression suites passed.

One conservative deviation remains: a lift question combined with difficulty carrying a suitcase, followed by a separate thanks, was classified as a new question but handed to staff instead of giving the known no-lift answer. Its repeat run answered correctly. This is recorded as a deviation, not a pass.

Earlier iterations exposed missed guest turns, incorrect conversation references, repeated instructions, unnecessary handoffs and overly strict sentence limits; those findings drove the final changes. An earlier provider-format error was safely blocked. These finite stochastic runs do not guarantee future model behavior. Existing history window limits remain unchanged.

The live harness used synthetic generic manuals and conversations and the same production request/validation modules. It had no guest-message, To-do or notification writes. Access used an expiring test token; the harness is retired after validation. See conversation-live-results.json for exact guest-facing outputs and routes.
