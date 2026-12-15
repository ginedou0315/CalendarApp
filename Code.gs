/**
 * KalenDaria: appointment booking app
 * A small booking app: Google Apps Script web app + Google Calendar.
 *
 * How it works (short version):
 *  1. doGet() serves the booking page (Index.html).
 *  2. The page calls getSlots(): the server builds 20-minute slots from
 *     WEEKLY_HOURS, removes anything in the past / too soon, and removes
 *     anything that clashes with a busy time in your Google Calendar.
 *  3. The page shows those slots in the visitor's own timezone.
 *  4. When the visitor books, bookSlot() takes a lock, re-checks the slot
 *     is still free (double-booking prevention), creates the calendar
 *     event with a Google Meet link, invites the visitor and emails you.
 */

// ─────────────────────────── SETTINGS ───────────────────────────
const CONFIG = {
  APP_NAME: 'KalenDaria',
  TITLE: 'Meet with Ginelle',
  SUBTITLE: '⏱️ 20 minutes  ·  🎥 Google Meet  ·  🌍 any timezone',
  OWNER_NAME: 'Ginelle',

  TIMEZONE: 'Europe/Zurich',   // the timezone WEEKLY_HOURS is written in
  CALENDAR_ID: 'primary',      // your main Google Calendar

  SLOT_MINUTES: 20,
  BUFFER_MINUTES: 10,          // gap kept free before/after each meeting
  MIN_NOTICE_HOURS: 24,        // no bookings sooner than this
  MAX_BOOKINGS: 0,             // stop offering slots after this many upcoming bookings (0 = no limit)

  MEETING: 'meet',             // 'meet' = Google Meet link created automatically
                               // 'teams' = use TEAMS_LINK below
  TEAMS_LINK: '',

  // Your regular weekly hours, in TIMEZONE (1 = Monday … 7 = Sunday).
  // Anything already in your Google Calendar is removed automatically.
  WEEKLY_HOURS: {
    1: [['09:00', '12:00'], ['13:00', '17:00']],   // lunch 12–13
    2: [['09:00', '12:00'], ['13:00', '17:00']],   // lunch 12–13
    3: [['09:00', '12:00'], ['13:00', '17:00']],   // lunch 12–13
    4: [['09:00', '12:00'], ['13:00', '17:00']],   // lunch 12–13
    5: [['09:00', '12:00']],
  },
  DAYS_AHEAD: 45,              // how far ahead people can book (about 6 weeks)
  DAYS_OFF: ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-31', '2027-01-01'],

  BOOKING_TAG: 'kalendaria', // hidden marker on events this app creates
};

// ─────────────────────────── WEB APP ───────────────────────────
function doGet() {
  const t = HtmlService.createTemplateFromFile('Index');
  t.config = { app: CONFIG.APP_NAME, title: CONFIG.TITLE, subtitle: CONFIG.SUBTITLE, owner: CONFIG.OWNER_NAME };
  return t.evaluate()
    .setTitle(CONFIG.TITLE + ' · ' + CONFIG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // lets you embed it on your website
}

// Called by the page. Returns free slots as UTC timestamps; the browser
// converts them to the visitor's timezone.
function getSlots() {
  if (bookingLimitReached_()) return { slots: [], full: true };
  return {
    slots: computeFreeSlots_().map(s => ({ start: s.start.toISOString(), end: s.end.toISOString() })),
    full: false,
  };
}

// Called by the page when the visitor confirms.
function bookSlot(startIso, name, email, note) {
  name = String(name || '').trim();
  email = String(email || '').trim();
  note = String(note || '').trim();

  if (!name || name.length > 100) throw new Error('Please enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new Error('Please enter a valid email address.');
  if (note.length > 1000) throw new Error('Your note is a little long. Please shorten it.');

  // One booking at a time: two people clicking the same slot can't both win.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('The booking page is busy. Please try again in a moment.');

  try {
    if (bookingLimitReached_()) throw new Error('Sorry, all times are booked right now.');

    // Re-check against the live calendar right now, not what the page showed earlier.
    const slot = computeFreeSlots_().find(s => s.start.toISOString() === startIso);
    if (!slot) throw new Error('Sorry, that time was just taken. Please pick another slot.');

    const event = {
      summary: `${name} & ${CONFIG.OWNER_NAME}`,
      description:
        `${CONFIG.SLOT_MINUTES}-minute meeting booked via ${CONFIG.APP_NAME}.\n\n` +
        `Booked by: ${name} <${email}>` +
        (note ? `\n\nNote:\n${note}` : '') +
        (CONFIG.MEETING === 'teams' && CONFIG.TEAMS_LINK ? `\n\nJoin on Microsoft Teams: ${CONFIG.TEAMS_LINK}` : ''),
      start: { dateTime: slot.start.toISOString(), timeZone: CONFIG.TIMEZONE },
      end: { dateTime: slot.end.toISOString(), timeZone: CONFIG.TIMEZONE },
      attendees: [{ email: email, displayName: name }],
      extendedProperties: { private: { [CONFIG.BOOKING_TAG]: '1' } },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] },
    };

    if (CONFIG.MEETING === 'meet') {
      event.conferenceData = {
        createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
      };
    } else if (CONFIG.TEAMS_LINK) {
      event.location = CONFIG.TEAMS_LINK;
    }

    const created = Calendar.Events.insert(event, CONFIG.CALENDAR_ID, {
      conferenceDataVersion: 1,
      sendUpdates: 'all', // Google emails the visitor a calendar invite
    });

    const joinLink = created.hangoutLink || (CONFIG.MEETING === 'teams' ? CONFIG.TEAMS_LINK : '');
    notifyOwner_(name, email, note, slot, joinLink);

    return { start: slot.start.toISOString(), end: slot.end.toISOString(), joinLink: joinLink };
  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────── LOGIC ───────────────────────────
function computeFreeSlots_() {
  const step = (CONFIG.SLOT_MINUTES + CONFIG.BUFFER_MINUTES) * 60000;
  const len = CONFIG.SLOT_MINUTES * 60000;
  const buffer = CONFIG.BUFFER_MINUTES * 60000;
  const earliest = Date.now() + CONFIG.MIN_NOTICE_HOURS * 3600000;

  // 1. Turn your weekly hours into candidate slots for the next DAYS_AHEAD days.
  let candidates = [];
  const noonToday = Utilities.parseDate(Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd') + ' 12:00', CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm');
  for (let i = 0; i <= CONFIG.DAYS_AHEAD; i++) {
    const day = new Date(noonToday.getTime() + i * 86400000);   // noon avoids daylight-saving edge cases
    const date = Utilities.formatDate(day, CONFIG.TIMEZONE, 'yyyy-MM-dd');
    const weekday = Number(Utilities.formatDate(day, CONFIG.TIMEZONE, 'u'));
    if (CONFIG.DAYS_OFF.indexOf(date) !== -1) continue;
    (CONFIG.WEEKLY_HOURS[weekday] || []).forEach(([from, to]) => {
      const winStart = Utilities.parseDate(`${date} ${from}`, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm').getTime();
      const winEnd = Utilities.parseDate(`${date} ${to}`, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm').getTime();
      for (let t = winStart; t + len <= winEnd; t += step) {
        if (t >= earliest) candidates.push({ start: new Date(t), end: new Date(t + len) });
      }
    });
  }
  if (!candidates.length) return [];

  // 2. Ask Google Calendar when you're busy across that whole range.
  const busy = getBusy_(candidates[0].start, candidates[candidates.length - 1].end);

  // 3. Keep only slots (plus buffer) that don't overlap anything busy.
  return candidates.filter(s =>
    !busy.some(b => s.start.getTime() - buffer < b.end && s.end.getTime() + buffer > b.start)
  );
}

function getBusy_(from, to) {
  // Ask Google Calendar in 14-day chunks: Free/Busy rejects very long ranges.
  const CHUNK = 14 * 86400000;
  const start = from.getTime() - 3600000;
  const end = to.getTime() + 3600000;
  let busy = [];
  for (let t = start; t < end; t += CHUNK) {
    const res = Calendar.Freebusy.query({
      timeMin: new Date(t).toISOString(),
      timeMax: new Date(Math.min(t + CHUNK, end)).toISOString(),
      items: [{ id: CONFIG.CALENDAR_ID }],
    });
    const cal = res.calendars[CONFIG.CALENDAR_ID] || res.calendars[Object.keys(res.calendars)[0]] || {};
    busy = busy.concat((cal.busy || []).map(b => ({ start: new Date(b.start).getTime(), end: new Date(b.end).getTime() })));
  }
  return busy;
}

function bookingLimitReached_() {
  if (!CONFIG.MAX_BOOKINGS) return false;
  const res = Calendar.Events.list(CONFIG.CALENDAR_ID, {
    privateExtendedProperty: `${CONFIG.BOOKING_TAG}=1`,
    timeMin: new Date().toISOString(),
    singleEvents: true,
    maxResults: 50,
  });
  // Cancelled events aren't returned, so deleting a booking frees the slot again.
  return (res.items || []).length >= CONFIG.MAX_BOOKINGS;
}

function notifyOwner_(name, email, note, slot, joinLink) {
  const when = Utilities.formatDate(slot.start, CONFIG.TIMEZONE, "EEEE d MMMM yyyy 'at' HH:mm") + ` (${CONFIG.TIMEZONE})`;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: `New booking: ${name}, ${when}`,
    body: `${name} <${email}> booked a ${CONFIG.SLOT_MINUTES}-minute meeting.\n\nWhen: ${when}` +
      (joinLink ? `\nJoin: ${joinLink}` : '') +
      (note ? `\n\nNote:\n${note}` : '') +
      `\n\nIt's already in your Google Calendar.`,
  });
}

// ─────────────────────────── SETUP HELPER ───────────────────────────
// Run this once from the editor: it asks for permissions and logs the
// slots the page will offer, so you can check them before sharing.
function testSetup() {
  const slots = computeFreeSlots_();
  Logger.log(`Booking limit reached: ${bookingLimitReached_()}`);
  Logger.log(`${slots.length} free slots:`);
  slots.forEach(s => Logger.log(Utilities.formatDate(s.start, CONFIG.TIMEZONE, 'EEE d MMM HH:mm')));
}
