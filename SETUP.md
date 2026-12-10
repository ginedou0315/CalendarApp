# Meet with Ginelle: setup and how it works

## Put it live (about 10 minutes)

1. **Open Apps Script.** Sign in to your Gmail account, go to script.google.com and click **New project**. Rename it "Meet with Ginelle".
2. **Show the manifest.** Click ⚙️ **Project Settings** and tick **Show "appsscript.json" manifest file in editor**.
3. **Paste the three files** into the **Editor**:
   - `Code.gs`: replace everything in the default file.
   - `appsscript.json`: replace its contents. This turns on the Google Calendar service and makes the page public.
   - `Index.html`: click **+ → HTML**, name it `Index` (Apps Script adds the `.html`) and paste.
4. **Set your availability.** At the top of `Code.gs`, check `WEEKLY_HOURS` (your regular hours, Swiss time), `DAYS_AHEAD` and `DAYS_OFF`. You don't need to enter meetings: anything in your Google Calendar is blocked automatically. Click 💾 to save.
5. **Connect your calendar.** Pick `testSetup` from the function dropdown and click **Run**. Google asks for permission. Choose your Gmail account, click **Advanced → Go to Meet with Ginelle (unsafe)** (Google shows this warning for any personal script), then **Allow**. The log lists the slots visitors will see.
6. **Deploy.** Click **Deploy → New deployment → ⚙️ Web app**. Set "Execute as" to **Me** and "Who has access" to **Anyone**, then click **Deploy** and copy the **Web app URL**. That URL is your booking link: share it with anyone.
7. **Test it.** Open the link in a private window and book a slot with a second email address of yours. Check that the event, the Meet link and both emails arrive. Then delete the test event from your calendar: that frees the slot again.

To change something after you deploy, edit the code, then go to **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.

Note: Google adds a small grey banner to scripts run from personal accounts ("created by another user"). This is normal.

## How it works

- **Architecture.** The front end is one HTML page. The back end is Google Apps Script, serverless JavaScript running on Google's servers under my account. It talks to Google Calendar through the Calendar API (an "advanced service").
- **Availability.** I set my regular weekly hours in a config block. The server cuts them into 20-minute slots with 10-minute buffers, drops anything less than 24 hours away, and calls the Calendar **Free/Busy** API to remove anything that clashes with my real calendar.
- **Timezones.** The server sends every slot as a UTC timestamp. The visitor's browser detects their timezone and displays the slots locally, and they can switch timezone from a dropdown. Times are never stored as "local" strings, so daylight-saving bugs don't happen.
- **No double bookings.** The page can be out of date, so booking takes a **lock** (`LockService`), so only one booking runs at a time. Then it **re-checks the slot against the live calendar** before creating the event. If the slot was taken, the visitor gets a friendly message and a refreshed list. Setting `MAX_BOOKINGS` (e.g. to 1) closes the page after that many upcoming bookings; cancelling an event reopens it.
- **Automation on booking.** One API call creates the calendar event, generates a Google Meet link, and makes Google email the invite to the guest. A second email notifies me. Each event gets a hidden tag, so the app can count its own bookings without a separate database.
- **Security.** All input is checked on the server, not just in the browser. Everything shown on the page is inserted as plain text, so nothing can inject code. The script uses my Google permissions, but visitors only ever reach the two functions the page exposes.
- **What I'd add next.** Reschedule/cancel links, reminder emails, logging bookings to a Google Sheet, or the same flow in Salesforce (e.g. Experience Cloud + Flow).
