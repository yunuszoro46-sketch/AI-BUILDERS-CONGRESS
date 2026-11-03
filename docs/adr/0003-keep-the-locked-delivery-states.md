---
status: accepted (owner, Stage I, 4 Nov 2026)
---
# The locked report state machine stays; the directive's delivery states are a display mapping

`src/lib/state.ts` (saved → gateway → acknowledged, plus the derived requires_review) is locked and fully tested, so the directive's LOCAL_QUEUED / SERVER_RECEIVED / ACKNOWLEDGED / FAILED_FINAL are shown as labels mapped onto it, and SENDING is a transient UI flag, not a stored state. This avoids a second state machine for the same report. FAILED_RETRYABLE is not a state: a network failure changes nothing and the report stays queued.
