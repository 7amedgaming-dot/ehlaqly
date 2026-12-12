# Smart startup V2

The introductory animation plays on the first landing visit and dismisses itself. Subsequent visits reuse the existing device preference. The root waits for a confirmed account role before opening a staff page. Supabase keeps the session and handles refresh. A temporary request failure keeps the local display state. Installed clients can open the customer home as a guest.

The desk starts on requests for Basic and Pro, on the management screen for System, and restores the last allowed page where the plan permits it. Existing shop and branch selection continues through the server-scoped desk.

Customer GPS refresh runs only on nearby discovery in the foreground, with an existing GPS choice and granted permission. The search origin moves when the change exceeds 500 metres and both accuracy margins. Manual areas and registered shop locations stay under the user's control. The nearby list can show one cached public page while offline.

After the service worker has installed, reopening the customer home or discovery offline can show up to 12 public shop names from the last successful nearby search for 24 hours. The fallback identifies the list as saved, shows a manual area name when available, and reloads on reconnection. It reads no private session, booking, or shop desk data. Native-only offline screens and a cold start of the barber desk remain separate.

Existing Location System 2.0 covers fixed shop and branch coordinates, map editing and the admin review queue. The December 12 production dry run found 3 location issues among 33 shops and proposed no automatic change. Physical-device QA is still open.

The first customer discovery visit opens a permission explanation with GPS, manual area and skip choices. A pending device reading cannot replace a manually selected area. The barber's explanation appears on their first explicit GPS action in the shop editor. Registration before plan selection and shops on System Only show copy about storing the shop address. The editor uses the shared location reader with a fresh reading and a 50 metre accuracy limit, leaving the draft pin in place on failure. The owner confirms and saves the shop location separately.

Five production Chrome mobile simulations on each version measured a median of 1.37 s to the previous inline prompt and 1.42 s to the new permission sheet. Both samples recorded zero nearby requests before a location choice. This small startup sample measures the permission UI only. Supabase billing and native device timing still need separate measurement.
