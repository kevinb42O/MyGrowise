# Agenda audit and delivery plan

MyGrowise · 12 December 2026 · Practitioner and organisation calendars

**Make “Vervolgafspraak plannen” the centre of the redesign.** Keep the client and eligible therapist selected, compare suitable times beside the calendar and confirm the next appointment before the client leaves. For an administrator, the first priority is identifying who is occupied at 10.00 without opening four events.

## Audit health

| Dimension | Score | Main evidence |
|---|---:|---|
| Accessibility | 3/4 | Keyboard selection, Escape and focus return work in the tested paths. Dense labels still need a readable equivalent in context. |
| Performance | 2/4 | Aborted reads and hidden-tab pause help. The outage timing test intermittently makes an extra read. |
| Theming | 2/4 | Shared admin colours coexist with several local event styles. Visual priority shifts with the chosen treatment colour. |
| Responsive design | 2/4 | Good phone day default. Week crops the selected day. Simultaneous bookings can be impossible to read. |
| Implementation integrity | 3/4 | Client selection, week boundaries, month headers and slot handoff improved in the retest. Navigation between tasks is still fragmented. |
| **Total** | **12/20** | **Acceptable, with significant work needed** |

**Integrity verdict · Pass for the shared foundation.** Keep the existing calendar engine. The clearest gaps are how the app handles crowded schedules and how it guides the next action. This is a review score, not a compliance certificate or an estimate of incident frequency.

**9 open findings** · 0 blocking, 3 major, 5 minor, 1 polish. The three priorities are readable team scheduling, follow-ups with the calendar in view and guided conflict resolution. The intermittent refresh result is a separate verification task.

## Major findings

### 01 · P1 · Iedereen obscures who is occupied
**Admin workflow.** At 1280 × 720 the initial four simultaneous 10.00 bookings became unreadable strips. The latest retest shows two names and a narrow +2 control. One name is cut off and the professionals are still invisible in the grid. These can be different therapists working normally. Calling this a conflict would be misleading.

**Fix** — Offer a team day view with professionals as columns. In Week, use a measured width threshold to replace unreadable clusters with one accessible “4 afspraken · 10.00” entry that opens a list grouped by therapist. Keep a single-professional week one action away. Preserve anonymous Bezet blocks across views. Prototype the group list first using the current data and free components.

`src/components/admin/UnifiedAgenda.tsx:92–97,573–575,626–628` · `src/lib/adminAgenda.ts:57–85` · $impeccable layout

### 02 · P1 · The calendar disappears during follow-up planning
**Continuity.** The appointment and record links pass a client to a separate form. The appointment link omits the known therapist. Practice rescheduling replaces the detail dialog with a date field. The user has to remember which gaps work.

**Fix** — Use one scheduling panel for create, follow-up and move. Recheck access on entry and save, preselect the known practitioner when eligible, show the original time while moving and keep the week visible. Preserve the full details page for mail history and internal registration. This implements the follow-up direction already described in `docs/PRAKTIJK-EXTRAS-BOUWPLAN.md`.

`src/components/records/ClientRecord.astro:48` · `src/components/practice/AppointmentDetail.astro:42` · `src/components/admin/UnifiedAgenda.tsx:375–379,694,736` · $impeccable shape

### 03 · P1 · An overlap warning leaves the user to find both events
**Decision support.** The banner gives no time or jump target. Details repeat that something overlaps. Warning text competes with the name inside narrow blocks. An editable item opens directly into editing. Changing the suggested 60-minute Intake to 90-minute Coaching correctly triggered an overlap warning for the 14.15 appointment. The form then left the user to find another time.

**Fix** — Show a compact, actionable summary such as “1 overlap · wo 10.30” and “1 na 17.00”. Selecting a warning reveals the time and both permitted entries, the conflicting interval and the next valid action. Keep imported records read-only and use the existing safe source link. Offer the next three eligible alternatives without losing the client, offer or original booking. Treat unknown sync coverage separately from a confirmed overlap.

`src/lib/practiceAgenda.ts:70–77` · `src/components/admin/UnifiedAgenda.tsx:90,375–378,613–616,679,747–756` · $impeccable clarify

## Minor findings and polish

### 04 · P2 · Phone Week loses the time axis
**Responsive design.** On a 390 px phone, the 640 px grid now centres Wednesday correctly. The hour labels scroll out of sight, both conflict labels shrink to “Ov…” and three notice rows occupy the space above the grid. Retain the single-day default. Add a seven-day strip with counts and a readable day list. For the optional wide grid, reveal the selected day on entry, keep hour labels visible and support tap navigation. Verify physical touch and enlarged text. The 30–34 px navigation widths alone do not prove an AA failure.

`src/styles/agenda-workspace.css:100,113–114,133–136` · `src/components/admin/UnifiedAgenda.tsx:479–492,531–533` · $impeccable adapt

### 05 · P2 · Search and visibility settings can make busy time look empty
**Findability.** Search filters the loaded period in memory and removes nonmatching events. The updated filter warning and reset are helpful, yet a search for the Saturday client still shows a completely empty weekday grid over a busy week. The new date jump helps when the date is known. A client search cannot locate a booking outside the current period.

**Fix** — Label local search “Zoek in deze week” and dim unrelated busy time or anonymise it as Bezet. Retain the reset, name active restrictions and reveal outside-hours matches. Keep free text out of URLs and persistent browser storage. Offer a separate authorised next-appointment lookup if needed.

`src/components/admin/UnifiedAgenda.tsx:301–323,534,576,606–616` · $impeccable clarify

### 06 · P2 · Long status text still crowds out identity
**Accessibility and visual hierarchy.** The short-event fix works. Longer events still break when their available width or height shrinks. At 320 px a warning prefix took most of the name line. At 1280 × 720 the bottom of a pending client name was cut off. The now line also crosses text.

**Fix** — Size content from the rendered space. Give the name and start time the first complete line, keep a textual status in the accessible label, then show type and location where room allows. Stop the now line at event boundaries. Offer the full text on tap or keyboard focus. Test text resizing and reflow against WCAG 1.4.4 and 1.4.10 with an equivalent list. No formal failure is claimed from a screenshot.

`src/components/admin/UnifiedAgenda.tsx:83–98,628,636–640` · `src/styles/admin.css:1429–1444` · `src/styles/agenda-workspace.css:20–24,180–184` · $impeccable adapt

### 07 · P2 · The simulated outage sometimes produces an extra read
**Reliability.** In three runs on the final 774-line snapshot of the refresh browser test, two passed and one recorded seven reads where six were expected during backoff. The extra request is to the agenda API. It does not prove that the external source was polled or that production has a timing fault.

**Fix** — Log the trigger for each synthetic read, separate focus and visibility events from timer ticks, and ensure the test clock advances after the backoff deadline has been installed. Repeat with a slow response, hidden tab and in-progress draft. Resolve any extra timer-driven read before changing polling policy.

`tests/agenda-active-refresh-browser.mjs:53–57` · `src/components/admin/UnifiedAgenda.tsx:272–299` · `src/lib/agendaRefresh.ts:5–13` · $impeccable harden

### 08 · P2 · Range processing needs a realistic performance baseline
**Performance risk from source review.** Each practice read calculates availability. Imported events are compared against every scheduled event. Search reconstructs event arrays and repeats conversions. A 42-day month has more work than a day. No production slowdown was established.

**Fix** — Profile busy months with synthetic 100, 500 and 2,000 event sets, recording API time separately from render and search. Cache derived times per response and isolate availability from search. Only replace overlap matching with a sorted interval scan if the profile warrants it. Preserve polling deadlines, cancellation and stale-data warnings.

`src/lib/practiceAgenda.ts:38–50,70–81` · `src/components/admin/UnifiedAgenda.tsx:314–341,493` · $impeccable optimize

### 09 · P3 · Colour carries too many meanings
**Theming.** Treatment colours, full fills, tinted imports, pale availability and red outlines compete. Keep existing category colours as edge accents with a softly tinted surface. Use one ink colour for names, a patterned block for unavailable time and text for status. Keep the current contrast-aware fallback for saturated custom colours. Validate the final palette in browser.

`src/components/admin/UnifiedAgenda.tsx:74–80,331–338` · `src/styles/admin.css:1408–1414,1770–1775` · $impeccable colorize

## Closed during the review

Concurrent working-tree updates changed these behaviours. I reproduced each earlier issue and rechecked the newer implementation. Keep these cases in regression coverage.

| Area | Earlier behaviour | Latest local result |
|---|---|---|
| Client identity | After selecting Lina and typing Pieter the mock request still carried Lina’s ID. | The selection becomes a separate panel. Wijzig clears the selection. Submitting a new search without choosing a result fails validation and sent no booking request. |
| Weekend | Saturday was outside the default week request. | The practitioner request covers the logical seven days. The hidden Saturday booking now produces a reveal action, even during search. |
| Month | December 2026 showed January column headings. | December and January both show weekday-only labels. |
| Short appointments | All five half-hour admin bookings lost their names at 1280 × 720. | Compact cards now show start and client on one line. Finding 01 covers the remaining crowding. |
| Suggested time | A 13.00 Intake lost its type in the next step. | The unique match is preselected and a longer conflicting choice shows a warning. |
| Navigation | The first-free menu overflowed. Date navigation was period by period. | The time wraps on mobile and the heading includes a date picker. |

Relevant code includes `src/components/admin/AgendaClientPicker.tsx:21–33,52–61,77–86`, `src/components/admin/UnifiedAgenda.tsx:93–97,380–382,457–463,518–524,619–627,657–659,745–756` and `src/styles/agenda-workspace.css:147–184`.

## What to preserve

- The shared FullCalendar engine, Belgian local time handling and explicit errors for skipped and repeated times.
- The practitioner’s imported calendar, safe source links, private occupancy boundaries, server revision checks and the distinction between booking success and mail status.
- The new date jump and wrapping first-free menu, both added in concurrent workspace changes. The viewport-sized grid, phone day default, list alternative, status messages, dirty-form guard and focus restoration. The keyboard test opened a short appointment with Enter and returned focus after Escape.
- Deadline-aware refresh, hidden-tab pause, stale-read recovery and draft preservation. Show a compact persistent warning whenever freshness becomes uncertain.

## Design direction

**Desktop** — Keep the full-width week when browsing. Group Vandaag, previous/next and a clickable range on the left. Keep view changes and + Nieuw on the right. Show one narrow row of actionable exceptions. Give today a clear header and use quiet hour rules, tabular times and a visible current-time marker that avoids overprinting names. Collapse the all-day lane when empty while preserving an explicit all-day creation path.

**Scheduling** — Open a 340–380 px side panel on wide screens. When remaining columns become too narrow, keep the selected day alongside the panel. Selecting a gap changes the preview. Choosing a suggested time locates it in the grid. The final action states the time. Show the notification consequence before saving and the mail result separately afterwards. Selecting an appointment puts its most likely next task first. Keep cancellation separated from routine actions.

**Phone** — Begin with the current day, a seven-day date strip and a chronological list of appointments with bookable gaps. Keep the time grid available. A tap opens a bottom sheet with the date, person and next action visible above the fold. Use a full-height step for client search or text entry. Keep the summary and confirmation reachable with the software keyboard open. Week remains opt-in.

**Admin** — Prioritise a readable team day and a compact weekly count of concurrent sessions. Selecting a therapist restores a precise week with that professional prefilled. Availability suggestions for the team require scoped data. The current admin endpoint supplies occupancy, not the practitioner’s offer slots.

## Delivery sequence

| Phase | Deliverable | Acceptance gate |
|---|---|---|
| 1 · Trust | Lock in the six verified improvements above. Stabilise the refresh test and add the crowded-day fixture. | No stale client ID in either form. Saturday is discoverable. All month labels are correct. Short events retain a readable name. Repeated outage tests explain every read. |
| 2 · Read the day | New tile hierarchy, filter visibility, clickable exceptions, team clusters and phone day list. | With four parallel bookings and an external overlap, identify the affected people allowed by the role, the time and the next action without trial clicks. |
| 3 · Plan in context | Share scheduling state across agenda, record and appointment. Match offers and show alternative slots. Start with practice, then add scoped admin availability. | From a known appointment, propose the right follow-up in at most three actions before confirmation when one offer matches. A race or refresh preserves the draft and explains recovery. |
| 4 · Validate and expand | Compare team-day columns with the cluster list, profile dense months and refine touch and keyboard use. | Local browser, role and disposable database tests pass. Verify the phone on physical iOS and Android and conduct a task walkthrough with a practitioner and an administrator. |

**Build order** — Keep date range, visibility rules, slot matching and editor state in independently tested functions. Move card rendering, the scheduling panel and exception navigation out of the main component incrementally. A new calendar library, paid scheduler and Google sync are outside this plan. Keep local verification and the existing Vercel Hobby integration.

**Measure success** — Compare current and proposed flows on the same fixtures. Record time and wrong turns for finding the next client, resolving a collision, planning a follow-up and moving a booking. Proposed release targets are zero wrong-client submissions, zero undisclosed hidden appointments in the fixture, and no lost draft after a simulated conflict. The action count above is a target, not a measured improvement.

## Evidence and limits

Reviewed the current working tree based on `3b7ba9a`, including existing uncommitted agenda changes. An isolated Astro fixture used the actual layouts, styles and React component with synthetic appointments, a fixed Brussels clock and intercepted API requests. Chrome ran at 1440 × 900, 1280 × 720, 900 × 740, 390 × 844 and 320 × 640. Tested keyboard activation and focus return, simulated phone taps, view switching, filters, slot selection and a mock submission. Rechecked after concurrent calendar edits, with the 774-line version of UnifiedAgenda.tsx (SHA-256 prefix a9b9b6e7a93a). The fixture route differs from the signed-in route, including the sidebar highlight. No real appointments were created.

30 local tests passed across `admin-agenda.test.mjs`, `agenda-refresh.test.ts`, `appointments.test.ts` and `workday.test.ts`. The local agenda-integrity-browser.mjs test passed with both the practice picker and the native admin field. See finding 07 for the mixed refresh results. Test runs interrupted by local fixture setup were excluded. Production response times, database acceptance, real sync, real mail, screen-reader use, physical touch gestures and browser zoom remain unverified.

The source detector reported 33 advisory differences against the public Startpunt palette, type scale and radii. These were advisory checks against the public site. The agenda has different density needs. The actionable pattern is scattered card geometry across component logic and styles. Review also used the [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md).

## Recommended actions

1. **P1** — $impeccable layout for 01, $impeccable shape for 02 and $impeccable clarify for 03.
2. **P2** — $impeccable adapt for 04 and 06, $impeccable clarify for 05 and $impeccable harden for 07. Profile 08 with $impeccable optimize.
3. **P3** — $impeccable colorize for 09, then $impeccable polish.

You can ask me to run these one at a time, all at once, or in any order you prefer. Re-run $impeccable audit after fixes to see your score improve.
