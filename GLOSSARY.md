# QuakeShield

QuakeShield helps citizens report emergencies after an earthquake in Dhaka and helps authorised responders turn those
reports into verified incidents, rescue missions and a reliable record of what happened.

## People and roles

**Citizen**:
A member of the public who submits reports. Anonymous; never assigns, verifies or closes anything.
_Avoid_: User, victim (a citizen may be a witness, not a victim)

**Organisation**:
The body a coordinator or field responder acts for; every verification and mission names it. In the demo every organisation is simulated and labelled so.
_Avoid_: Agency, authority (unless a real one is meant)

**Location Consent**:
A citizen's explicit agreement to share a precise location with responders for one report.

**Coordinator**:
An authorised official in the operations centre who verifies incidents, links reports, creates and assigns missions and closes incidents.
_Avoid_: Admin, operator, verifier

**Field Responder**:
An authorised member of a rescue team who reports progress and observations on missions assigned to their team.
_Avoid_: Rescuer, volunteer

## Information

**Report**:
One submission from a citizen, kept exactly as submitted, forever. A report is evidence, not a fact.
_Avoid_: Alert, message, SOS (an SOS is a kind of report)

**SOS**:
A report with only a location and a time, sent with one tap. The fastest kind of report.
_Avoid_: Alert, panic button

**Report Update**:
A new report that refers to an earlier report from the same device; it always belongs to the same incident.
_Avoid_: Edit (a report is never edited)

**Incident**:
One real-world event (for example one collapsed building) that one or more reports describe. Every report belongs to exactly one incident.
_Avoid_: Case, ticket, event

**Link**:
A coordinator's decision that a report describes an existing incident. Reversible and recorded.
_Avoid_: Merge, dedupe

**Assessment**:
The AI's structured, advisory reading of one report: type, priority, evidence, uncertainty, missing information. Never a verification.
_Avoid_: Analysis, classification, AI verdict

**Suggestion**:
An AI proposal that a human may accept or ignore, such as a possible link between reports.
_Avoid_: Recommendation (when it implies an action is decided), match

**Verification**:
A coordinator's recorded statement of what was confirmed, by whom, for which organisation, how and when. Only coordinators verify; field responders contribute observations.
_Avoid_: Confirmation by AI, validation

**Observation**:
Something a field responder saw on site, recorded with time and source.
_Avoid_: Field report (confuses with Report)

**Reported Count**:
A number of people as one source stated it, possibly a range or unknown. Counts from different sources are shown side by side, never added.
_Avoid_: Survivor count (implies verified), casualties

**Possibly Trapped**:
People a report says may be trapped. Stays "possible" until a field observation confirms someone alive.
_Avoid_: Trapped (unqualified), victims

**Confirmed Alive**:
People a field responder has observed alive at the site, recorded as an observation with its source and time.
_Avoid_: Verified survivors (when only reported)

**Survivor Group**:
People at one incident described together, with a reported or verified count, condition (trapped, injured) and rescue status. Not a list of named individuals.
_Avoid_: Victims, persons

**Conflict**:
Two sources stating different values for the same thing, shown to the coordinator rather than resolved automatically. An incident with a conflict keeps its more urgent priority until verified.

**Merged Incident**:
An incident whose reports have all been linked into another incident. Kept for history; never deleted.

**Dismissal**:
A coordinator's recorded decision that an incident is a duplicate or not real. Undone automatically if a new report is linked to it.

## Response

**Team**:
A rescue unit with capabilities and an availability status. In the demo every team is simulated and labelled so.
_Avoid_: Unit, squad, resource

**Mission**:
A coordinator's request for one team to work on one incident, with its own lifecycle and update history. It starts as "requested".
_Avoid_: Dispatch, assignment, task, job

**Mission Update**:
A dated change to a mission's status or counts, recorded with who made it.

**Hazard**:
A reported or verified dangerous condition (fire, gas, blocked road) with its source, time and verification status.
_Avoid_: Danger, threat

**Road Obstruction Report**:
A report that a road may be blocked. It becomes a road closure only through verification.
_Avoid_: Road closure (unless verified)

## Places

**Demo Area**:
The neighbourhood the demonstration covers. Not an official ward.
_Avoid_: Ward (unless an official boundary is meant)

**Grid Cell**:
A fixed square of the demo area used to show where information exists and where it does not.
_Avoid_: Zone, sector (reserved for official sectorisation)

**Information Gap**:
A grid cell with no recent reports or field assessment. Means "unknown", never "safe" or "no survivors".
_Avoid_: Clear area, quiet area
