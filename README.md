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
| Team and customers affected are not in the file | Guesses both and logs it |

Rows with no usable ID, status or dates are rejected with a reason.

## Assumptions

- Status moves one step at a time. Any status can be cancelled, and Cancelled is final.
- The old export has no completion date, so average days open uses the due date and says so.
- Orders affecting more customers come first, then past due, then may need rescheduling. Business goes first within each group because of its SLA.
- More work on a finished order opens a linked follow-up, so status never moves backwards.
- "Nearest" technician is a straight line between towns. Near overtime is 35 hours a week.

## What works and what does not

Works: everything required, both optional items, plus notes, teams, time off, rescheduling flags and technician recommendations.

Does not:
- **Data stays in one browser.** Users do not share it. I chose this so the app runs with no setup.
- **There is no login.** The views show how roles behave but are not security.
- **Nothing is connected.** MBS updates wait in a queue. Time off and hours are entered by hand.

## How I used Claude

I gave Claude the brief, then directed changes after seeing each version. Claude wrote the code, tests and first draft of this README. [PROMPTS.md](PROMPTS.md) has my prompts and results. [STEPS.md](STEPS.md) has the build log.

## Before real customer data

1. Add a server, database and logins, with role checks on the server.
2. Make the audit log impossible to edit.
3. Confirm the date format, teams and completion dates with the vendor, and fix flagged orders.
4. Add backups and handle two people editing one order.
5. Then connect MBS, Paylocity (time off, hours) and Zoho Desk (escalations to engineering or phone teams) through the server.
