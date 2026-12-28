# Fiber Work Orders

A work order tool for a fiber field team. **Live app:** https://kpadilla-collab.github.io/fiber-work-orders/

**Run it yourself** (nothing to install), then open http://localhost:8000. Tests: `node --test`.

```
git clone https://github.com/kpadilla-collab/fiber-work-orders.git && cd fiber-work-orders
python3 -m http.server 8000
```

## Messy sample rows

| Row | What the app does |
|---|---|
| WO-1002 twice; `medium`, `new`, `In progress`; date `11/08/2026` | Skips the duplicate, corrects the rest and logs it |
| WO-1005 no priority, WO-1008 completed with no technician, WO-1010 due before created | Loads and flags them for a person to fix |
| Team, outage and customers affected are not in the file | Guesses and logs them |
| Any row without a usable ID, status or dates | Rejects it with a reason |

## Assumptions

- Status moves one step at a time. Any status can be cancelled, and Cancelled is final. More work on a finished order opens a linked follow-up.
- The old export has no completion date, so average days open uses the due date and says so.
- Hospitals with trouble come first, and so do schools from August 10 to May 31. After that, a points score sets the order: 50 homes down equal one enterprise customer down. Claude suggested the point values. They are not company policy, and an admin can change them.

## What works and what does not

Works: everything required, both optional items, and the extras in [STEPS.md](STEPS.md). Does not:

- **Data stays in one browser.** This keeps the app running with no setup.
- **There is no login.** The views show how roles behave but are not security.
- **Nothing is connected.** MBS updates wait in a queue. Time off and hours are entered by hand.
- Jobs already In Progress in the old export have no arrival time, so they are left out of the on-time number.

## How I used Claude

I gave Claude the brief, then directed changes after seeing each version. Claude chose the technical design and wrote the code, tests and first draft of this README. [PROMPTS.md](PROMPTS.md) has my prompts and results. I tested the live app as a technician, on my computer and my phone. That showed me technicians needed a way to send a job back to dispatch, with a required note, and that the most urgent job had to be at the top on a phone.

## Before real customer data

1. Add a server, database, backups, logins, role checks and a locked audit log.
2. Stop two people from overwriting the same order.
3. Agree on dates, teams and points, then connect MBS, Paylocity and Zoho Desk.
