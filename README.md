# Fiber Work Orders

A work order tool for a fiber field team, with Technician, Dispatcher and Admin views.

**Live app:** https://kpadilla-collab.github.io/fiber-work-orders/

**Run it yourself** (nothing to install), then open http://localhost:8000. Tests: `node --test`.

```
git clone https://github.com/kpadilla-collab/fiber-work-orders.git && cd fiber-work-orders
python3 -m http.server 8000
```

## Messy sample rows

| Row | What the app does |
|---|---|
| WO-1002, listed twice | Keeps one and reports the duplicate |
| `medium`, `new`, `In progress` | Corrects the capitalization and logs it |
| WO-1006, due `11/08/2026` | Reads it as November 8 and logs it |
| WO-1005 no priority, WO-1008 completed with no technician, WO-1010 due before created | Loads and flags them for a person to fix |
| Team, outage and customers affected are not in the file | Guesses and logs them. Line damage asks a dispatcher for the real count |

Rows with no usable ID, status or dates are rejected with a reason.

## Assumptions

- Status moves one step at a time. Any status can be cancelled, and Cancelled is final.
- The old export has no completion date, so average days open uses the due date and says so.
- **Hospitals with trouble always come first**, and so do school districts from August 10 to May 31.
- **After that, order of work is a points score.** Each home affected is 1, each business 10, plus 20 for an MDU bulk agreement, 30 for a top revenue account and 40 for an enterprise SLA. Slow service counts less than an outage. So 50 homes down equal one enterprise customer down. An admin can change the points. They are my starting values, not company policy.
- Business trouble is covered seven days a week. On weekends it gains 20 points and is marked "Respond today".
- More work on a finished order opens a linked follow-up, so status never moves backwards.
- Arrival is when the technician taps Arrived, and finish is when they mark the job complete. Time allowed is a standard per job type, half again as long for business, and a dispatcher can change it.
- Technicians are recommended by team, then fair workload, availability, overtime and distance (a straight line between towns). Speed is never counted, so quick workers are not loaded up.

## What works and what does not

Works: everything required, both optional items, plus the score, a performance dashboard, repeat-caller flags, notes, teams, time off, rescheduling flags and technician recommendations.

Does not:
- **Data stays in one browser.** Users do not share it. I chose this so the app runs with no setup.
- **There is no login.** The views show how roles behave but are not security.
- **Nothing is connected.** MBS updates wait in a queue. Time off and hours are entered by hand.

## How I used Claude

I gave Claude the brief, then directed changes after seeing each version. Claude wrote the code, tests and first draft of this README. [PROMPTS.md](PROMPTS.md) has my prompts and results. [STEPS.md](STEPS.md) has the build log.

I tested the live app as a technician, on my computer and my phone. I completed the fiber cut and flagged the slow speeds job as needing an additional router. That showed me three things to change: technicians needed a way to send a job back to dispatch, it had to require a note, and the most urgent job had to be at the top on a phone. I also found a gap: jobs already In Progress in the old export have no arrival time, so they are left out of the on-time number.

## Before real customer data

1. Add a server, database and logins, with role checks on the server.
2. Make the audit log impossible to edit.
3. Confirm the date format, teams and completion dates with the vendor, and fix flagged orders.
4. Add backups and handle two people editing one order.
5. Agree the points with operations. Then connect MBS (customer counts, revenue, discovery notes), Paylocity (time off, hours) and Zoho Desk (escalations to engineering or phone teams) through the server.
