# Build log

**Part 6 started:** Monday, December 28, 2026, 2:25 PM Central

**Part 6 ended:** 3:33 PM Central (68 minutes). After that I changed only the written files: this end time, my testing notes, and a shorter README. The app code did not change.

1. **Read the brief.** Claude read the attached file and the Google Doc and confirmed they match.
2. **Checked the text copied from the document.** The exported copy adds backslashes that are not part of the code or data.
   - The CSV header `assigned\_to` was corrected to `assigned_to`.
   - Capitalization differs between rows: `medium` / `Medium`, `new` / `New`, `In progress` / `In Progress`. The sample file was left exactly as given, and the app corrects this when it loads the file, so future files are handled too.
   - WO-1007 does not appear in the sample. No order was made up to fill the gap.
3. **Chose the design.** Plain HTML, CSS and JavaScript with browser storage, because it hosts free and runs with no setup. The cost is that data is not shared between users.
4. **Wrote the rules (`logic.js`)** separately from the page: CSV import, status flow, validation, audit log, filters, summary and export.
5. **Wrote the page (`index.html`, `styles.css`, `app.js`).**
6. **Wrote 13 automated tests (`tests/logic.test.js`).** All passed.
7. **Ran the app in a test browser** through loading, creating, editing, every status step, the no-technician block, the audit log, export, import, the technician view and reset. No page errors.
8. **Fixed what the browser run showed.** The audit log used "Created" for both a new order and its created date. The first is now "New work order".
9. **Fixed the form layout.** Text boxes in the work order form were touching each other.
10. **Published through Chrome:** created the public GitHub repository, uploaded the files and turned on GitHub Pages.
11. **Improved the design after reviewing the live app.** I asked for the IdeaTek blue (`#188CCC`) and an app that is easier to read and navigate. Summary counts now filter the list, setup tools have their own menu, statuses are color-coded, and phones show cards. Buttons and links use a darker shade because white text on `#188CCC` is hard to read at small sizes.
12. **Added scheduling help.** Most urgent orders come first. Orders are flagged when a technician is out, delayed, or on two jobs at once, or when a job is still in progress after its due date. The app recommends technicians: right team, then available, then nearest.
13. **Added notes, additional work and MBS updates.** Changes wait in a queue that can be downloaded. Nothing is sent.
14. **Split the app into Technician, Dispatcher and Admin views** with Residential and Business teams. The technician view is built for a phone.
15. **Tested again:** 32 automated tests, plus a run through all three views at desktop and phone size. That run showed the dispatcher list had lost its phone layout, which was fixed.
16. **Expedited business orders and shared outages.** Orders affecting more customers come first. Within past due, may need rescheduling and other open work, business orders come before residential.
17. **Added call-ins for technicians.** They mark themselves out in one tap. The dispatcher gets a list of jobs to cover, most urgent first, and can reassign each one. The call-in is logged on every affected order.
18. **Added vacation and overtime.** Jobs due during a vacation are flagged. Technicians near 40 hours are recommended after others.
19. **Shortened the README** to fit the one-page limit and listed future connections: MBS, Paylocity and Zoho Desk.
20. **Replaced the layered sort with a points score.** The earlier rules could not say when a residential outage outranks an enterprise customer. The score can, shows its reasons, and is used for "Work next". It replaces the order in steps 12 and 16.
21. **Added weekend coverage.** Business trouble is marked "Respond today" on Saturday and Sunday. Tested with the clock set to a Saturday.
22. **Added a performance dashboard, fair workload and repeat-caller flags.** A test caught a bug: correcting `In progress` to `In Progress` on import was counted as a late arrival. Fixed, so only a technician's own tap counts.
23. **Put hospitals and schools first.** They go ahead of any score, with schools limited to the school year.
24. **Added Send back to dispatch** after I tested the live app as a technician and needed a way to hand a job back. A note is required. Setting a new due date clears it.
25. **Put the most urgent job at the top on phones.** I opened the app on my phone and the urgent work was at the bottom. The technician page is now one list in urgency order.

[PROMPTS.md](PROMPTS.md) lists what I asked for at each point.

## Decisions made along the way

- WO-1008 and WO-1010 are loaded and flagged, not rejected, so no job is lost in the move.
- WO-1005 stays "Not set". Guessing a priority would hide the gap.
- The status buttons show only allowed moves, and the rule is also checked when the change is saved.
- "Needs additional work" on a finished order opens a linked follow-up instead of reopening it. The required status flow never runs backwards, and the finished order keeps its history.
- Rescheduling flags are suggestions. A dispatcher decides and changes the date.
