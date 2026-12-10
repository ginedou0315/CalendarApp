# Meet with Ginelle: interview booking app

A small, mobile-friendly booking page, similar to Calendly, built with **Google Apps Script** and **Google Calendar**. Visitors pick a free 20-minute slot in their own timezone. The app checks my live calendar, books the meeting, creates a Google Meet link and sends the invite automatically.

**Live page:** _[add your Apps Script web app URL here]_

<img src="docs/screenshot.png" alt="Booking page showing dates and available times" width="360">

## Why I built it

Headswap asked me to set up a simple way for them to book an interview with me. I could have used Calendly. Instead, I built the workflow myself to show the kind of automation I'd bring to CRM and operations work: a real integration, business rules and no manual steps.

## Features

- **Live availability**: slots come from my set time windows, minus anything busy in my Google Calendar (Free/Busy API)
- **Automatic timezone handling**: times are sent as UTC and shown in the visitor's own timezone, which they can change
- **No double bookings**: a script lock plus a live re-check of the calendar when someone books
- **One-step booking**: creates the calendar event, generates a Google Meet link, emails the guest an invite and notifies me
- **Business rules in one config block**: slot length, buffers, minimum notice, maximum number of bookings
- **Secure by default**: everything is checked on the server, and nothing a visitor types can run as code on the page
- **Matches my brand**: design tokens taken from [ginelledoubek.com](https://www.ginelledoubek.com)

## How it works

```
Visitor's browser                Google Apps Script (runs as me)         Google Calendar
─────────────────                ───────────────────────────────         ───────────────
Index.html ── getSlots() ──────▶  build slots from AVAILABILITY
                                  drop past / too-soon slots
                                  Free/Busy query ─────────────────────▶ busy times
           ◀── free slots (UTC) ─ remove clashes (+ buffer)

pick slot, enter details
           ── bookSlot() ──────▶  take lock → re-check slot is free
                                  Events.insert + Meet link ───────────▶ event + invite to guest
                                  email notification to me
           ◀── confirmation ────  release lock
```

| File | Purpose |
|---|---|
| `Code.gs` | Server logic: settings, slot calculation, Calendar API calls, booking |
| `Index.html` | The booking page: UI, timezone handling, booking flow |
| `appsscript.json` | Manifest: turns on the Calendar API and makes the web app public |
| `SETUP.md` | Step-by-step deployment guide |

## Run your own copy

See [SETUP.md](SETUP.md). In short: create an Apps Script project, paste in the three files, set `AVAILABILITY` in `Code.gs`, run `testSetup` once to grant calendar access, then **Deploy → Web app** (Execute as: Me, Access: Anyone).

## Ideas for next steps

- Reschedule and cancel links in the confirmation email
- Reminder emails 24 hours before the meeting
- Log every booking to a Google Sheet for reporting
- The same flow in Salesforce (Experience Cloud + Flow + Scheduler)

---

Built by [Ginelle Doubek](https://www.ginelledoubek.com): CRM · Data · AI & Automation
