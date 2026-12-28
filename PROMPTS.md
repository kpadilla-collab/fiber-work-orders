# Prompts and results

What I asked Claude for during the timed build, in order, in my own words, and what came of it. Assessment questions outside Part 6 are not included.

| # | Prompt | Result |
|---|---|---|
| 1 | "I have vs studio code and github open and available I need to build the requested app and outline each step I have taken to do so. Please check code as we go to ensure code in the google doc is correct or any appropriate changes are made such as capitalization in the code sequence and record my start time of 2:25 PM." | First version of the app, tests and step log. The `assigned\_to` header and the mixed capitalization were found and handled. |
| 2 | "this is timed and will need to use claude to drive each step via chrome" | Claude created the repository, uploaded files and turned on hosting in my Chrome browser. I approved making it public first. |
| 3 | "add ideatek brand color 188ccc and make easier to read and navigate." | Brand color, clickable counts, clearer layout. A darker shade is used for buttons so white text is readable. |
| 4 | "Go ahead and add the technician view along with the dispatcher view. Late and overdue prioritized and also highlight ones that may need rescheduled due to conflicts such as call ins or jobs taking longer than expected, running behind, etc. Can recommend technicians available starting with nearest available" | Urgent-first sorting, rescheduling flags with reasons, call-ins, and recommended technicians. |
| 5 | "add the ability to mark as complete, put notes in, and needs additional work/return to work order. This should flow to MBS to update the master record" | Notes, additional work and a queue of updates. Claude did not connect to the live system: this app is public and the brief bans real data. |
| 6 | "I want an app that is easy to view in mobile form with color association on brand with IdeaTek, eliminate extra clicks for the technician, and streamline admin and dispatcher views. admin should be able to see teams such as residential and business, and these should also be distinguished for the technician as well." | Three role views, phone cards with one-tap actions, and Residential and Business teams. |
| 7 | "keep audit log and prompts to submit." | Audit log kept, this file added, and one confirmation before Complete or Cancel because those cannot be undone. |
| 8 | "business work orders should be expedited due to our SLA" | Business orders sort first within each urgency level and are tagged. No SLA time limit was made up. |
| 9 | "expedite any work orders that affect multiple customers over just one, etc." | New "Who is affected" field: One customer, Multiple customers or Area outage. Larger impact sorts first. |
| 10 | "add a spot for call ins and prioritizing reschedules for the technician. this can be connected to paylocity in the future" | One-tap call-in on the technician page, a jobs-to-cover list for dispatch, and rescheduled jobs moved up. Paylocity is not connected. |
| 11 | "this is also how vacation time availability can be connected to the app for real time data. Can also track who is approaching overtime etc" | Vacation dates and weekly hours that affect flags and recommendations. Entered by hand until a payroll system is connected. |
| 12 | "can connectors be added to the app to include escalations to engineering phone team etc in the future via our current zoho desk workflows" | Yes, once there is a server. Listed in the README as a future connection, not built. |
