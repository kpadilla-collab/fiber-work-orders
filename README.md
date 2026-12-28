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

Rows with no usable ID, status or dates are rejected with a reason. The Import report lists everything.

## Assumptions

- Status moves one step at a time. Any status can be cancelled, including Completed, and Cancelled is final.
- An order due today is not past due yet.
- The old export has no completion date, so average days open uses the due date for those orders and says it is estimated. Orders completed in the app use the real date.
- Importing never overwrites an order already in the system.
- Technicians can move their own orders forward. Only dispatchers create, edit, cancel or import.

## What works and what does not

Works: everything on the required list, plus both optional items (technician view, CSV import with rejected rows).

Does not:
- **Data is saved in one browser only.** Users do not share data. I chose this so the app runs with no setup.
- **There is no login.** "View as" shows how the roles behave but is not security.
- There is no admin role. A dispatcher can add technicians but not remove them.

## How I used Claude

I gave Claude the brief and sample data. I asked it to build the app, check the code and capitalization in the document, log each step, and publish through my Chrome browser. After seeing the first version live, I asked for IdeaTek's brand color and easier reading and navigation. Claude wrote the code, the tests and the first draft of this README. [STEPS.md](STEPS.md) lists each step and what was changed along the way.

## Before using real customer data

1. Move the data to a server and database, with logins and role checks on the server.
2. Make the audit log impossible to edit, and record the real user.
3. Confirm the date format and get true completion dates from the old vendor.
4. Have someone fix the flagged orders, and compare totals with the old tool.
5. Add backups and handle two people editing the same order.
