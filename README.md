# Fiber Work Orders

An internal work order tool for a fiber field operations team. It is plain HTML, CSS and JavaScript with nothing to install.

**Live app:** https://kpadilla-collab.github.io/fiber-work-orders/

**Run it yourself** (or in a GitHub Codespace):

```
git clone https://github.com/kpadilla-collab/fiber-work-orders.git && cd fiber-work-orders
python3 -m http.server 8000
```

Then open http://localhost:8000. To run the tests: `node --test` (Node 18 or later).

## How the messy sample rows are handled

| Row | Problem | What the app does |
|---|---|---|
| WO-1002 (twice) | Same order, different capitalization | Keeps one, skips the other and reports it |
| WO-1002, WO-1006 | `medium`, `new`, `In progress` | Corrects the capitalization and logs it |
| WO-1006 | Due date is `11/08/2026` | Reads it as month/day, November 8, and logs it |
| WO-1005 | No priority | Shows "Not set" and flags it |
| WO-1008 | Completed with no technician | Loads it and flags it |
| WO-1010 | Due before it was created | Loads it and flags it |
| All rows | No team or number of customers affected | Guesses both from the customer name and issue, and logs it |

Rows with no usable ID, status or dates are rejected with a reason. The Import report lists everything.

## Assumptions

- Status moves one step at a time. Any status can be cancelled, including Completed, and Cancelled is final.
- An order due today is not past due yet.
- The old export has no completion date, so average days open uses the due date for those orders and says it is estimated. Orders completed in the app use the real date.
- Importing never overwrites an order already in the system.
- Technicians see and update only their own orders. Dispatchers run the work orders. Admins manage technicians and see team totals.
- Orders affecting more than one customer come first. After that, past due, then may need rescheduling, then the rest, with business orders first in each group because of their SLA. The brief gives no SLA time limit, so the app does not count down to one.
- "Needs additional work" on a finished order opens a linked follow-up, so status never moves backwards.
- "Nearest" is a straight line between town centers, based on the technician's current or next job.

## What works and what does not

Works: everything on the required list and both optional items. I also added notes, rescheduling flags, technician recommendations, call-ins and teams.

Does not:
- **Data is saved in one browser only.** Users do not share data. I chose this so the app runs with no setup.
- **There is no login.** The three views show how roles behave but are not security.
- **MBS is not connected.** Changes wait in a queue that shows what would be sent.
- Technician changes, such as call-ins, are not in the audit log.

## How I used Claude

I gave Claude the brief and sample data, then directed changes after seeing each version: the brand color, role views, one-tap technician actions, rescheduling flags and teams. Claude wrote the code, the tests and the first draft of this README, and published through my browser. [PROMPTS.md](PROMPTS.md) has my prompts and what came of each. [STEPS.md](STEPS.md) has the build log.

## Before using real customer data

1. Move the data to a server and database, with logins and role checks on the server. Send MBS updates from there, never from the browser.
2. Make the audit log impossible to edit, and record the real user.
3. Confirm the date format, teams and true completion dates with the old vendor.
4. Have someone fix the flagged orders, and compare totals with the old tool.
5. Add backups and handle two people editing the same order.
