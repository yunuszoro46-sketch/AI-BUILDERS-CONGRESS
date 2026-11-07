# QuakeShield Product Direction v2

**Status:** approved by the project owner, 4 Nov 2026 (in chat, "S4 Authorization: Reconcile, Build, Verify").
This document defines **what** we build. [Master Plan v8](MASTER-PLAN-v3.md) defines **how** and **when**.
Changing anything here needs the owner's explicit approval.

## 1. Identity

- **Name:** QuakeShield.
- **Positioning:** AI-Powered Disaster Intelligence.
- **Core promise:** turning fragmented emergency information into organised, actionable rescue intelligence.
- **Hazards:** a multi-hazard disaster response platform.
  - Earthquake is the full operational demonstration.
  - Flood and cyclone are hazard-specific examples and demonstrations, not complete operational workflows.
  - Not every hazard is a climate disaster; do not describe them all that way.

## 2. AI: three intelligence capabilities

1. **Individual incident intelligence:** one report or incident.
2. **Disaster-level intelligence:** across incidents and areas.
3. **Rescue coordination intelligence:** what needs attention, what is missing, what is unresolved.

**Operating model:**

- automatic basic AI updates;
- deeper analysis started by a coordinator;
- a real AI provider for **synthetic demonstration data**, with a mock fallback for reliability;
- event-driven execution, caching, rate limiting, structured output validation.

**AI is advisory only.** It cannot verify incidents, set official priority, dispatch teams, change mission states or
establish authoritative survivor counts. Deterministic application logic owns permissions, lifecycle, timestamps,
audit history, official counts and authoritative state. Reported, inferred, verified and unknown information stay
distinct.

**Privacy:** no actual citizen data goes to an external AI until a legal and privacy review allows it. Only synthetic
(simulated, labelled) demonstration data does.

## 3. People counts and incident intelligence

- Counts stay separated by source.
- Unverified survivor counts are never added together.
- Conflicting reports are flagged.
- An official count is explicitly verified by an authorised person under the approved workflow; today that means a coordinator.
- The coordinator controls official incident priority.
- AI may identify uncertainty and suggest follow-up; it never establishes authoritative facts.
- No individual survivor records (PersonRecords) unless explicitly approved.

## 4. Dashboard and geographic intelligence

- An integrated geographic map and rescue operations board.
- An action-first coordinator experience, with detailed operational information for authorised responders.
- The deterministic 250 m geographic grid is preserved, with the legend "No reports does not mean no survivors."
- New geographic overlays stay separate from the grid's meaning.

## 5. Citizen and responder experience

**Citizens:**

- extremely simple and approachable, with minimal time, typing and thought;
- anonymous by default;
- reporting an emergency and checking their own report's status only;
- no operational dashboard, no unnecessary AI content or technical language;
- receiving a report is never presented as confirmation that rescue has been dispatched.

**Coordinators and responders:** detailed incidents and reports, map and geographic context, AI assessments and
uncertainty, team requests and mission progress, verification and decision history.

**Visual direction:** friendly and approachable.

**Core UX principle:** "In an emergency, don't make people learn the software. Make the software easy enough that
people can use it under stress."

## 6. Primary demonstration

A prepared earthquake scenario in Old Dhaka on the Buriganga riverfront (owner, 7 Nov 2026, Plan v9; it was Shyamoli,
which stays as the second map area). The street-level details below are from the Shyamoli version and are set again
for Old Dhaka in S10:

- a Road 5 building collapse;
- possible trapped occupants;
- a duplicate report;
- a blocked road;
- smoke;
- a responder field update;
- the coordinator's outcome.

How the simulation behaves:

- It injects events into the **real** application workflows, not a mock-up.
- It preserves replay and reset, event order and timestamps, and simulated teams, locations and missions.
- Simulated data is always visibly labelled.
- Judges can also submit a live public report.
- There is no custom scenario generator.

## 7. Deadline

**Delivery: Friday 20 November 2026** (owner, 4 Nov 2026; replaces the earlier "Thu 19 Nov").
