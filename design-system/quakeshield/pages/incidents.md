# /incidents (responder workspace) overrides
- Layout: full viewport height, no page scroll. Top bar 48 px. Desktop (>= 1024 px): map fills the left, queue/detail panel 400 px on the right. Tablet (640-1023): map on top (45% height), panel below. Narrow (< 640): map first; the queue is a bottom sheet that scrolls; the detail replaces the queue with a Back control.
- The map is the dominant area (at least 60% of the width on desktop). Legend and filter summary float over the map's top-left, never over its controls (zoom stays top-right).
- Selection is mirrored: the queue is the keyboard path to every marker. Each queue row is a button; Enter selects, the map flies to it (instant when reduced motion is on).
- Detail order: priority + verification state, what happened, where, why (evidence), uncertainty, missing information, related reports, recommended human action, original report (collapsible), timeline (collapsible).
- There are no controls that confirm, clear or dispatch. The panel says verification happens on the ground.
