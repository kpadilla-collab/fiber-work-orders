# Build log

**Part 6 started:** Monday, December 28, 2026, 2:25 PM Central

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

## Decisions made along the way

- WO-1008 and WO-1010 are loaded and flagged, not rejected, so no job is lost in the move.
- WO-1005 stays "Not set". Guessing a priority would hide the gap.
- The status buttons show only allowed moves, and the rule is also checked when the change is saved.
