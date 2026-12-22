# Desk

One window for the things you flick between all day: Claude, ChatGPT, Grok Bot, WhatsApp, LinkedIn, Search Console, Cloudflare, three Outlook mailboxes, one calendar covering all of them, a to-do list, your terminals, and launch buttons for PowerPoint, Excel and Chrome.

Every web app stays loaded in the background, so switching is instant and you never lose your place. Logins are saved between restarts.

## Run it (MacBook)

1. Install Node.js: download the LTS installer from nodejs.org and run it.
2. Download Desk: on github.com, open this repository, switch to the branch `claude/keen-mccarthy-wq7l66`, click the green **Code** button, then **Download ZIP**. Double-click the ZIP in Downloads to unzip it.
3. Open the Terminal app and run:

```bash
cd ~/Downloads/mcp_server-claude-keen-mccarthy-wq7l66/desk
npm install
npm start
```

The first time, sign in to each app inside Desk. After that it remembers you.

## Open Desk without Terminal

Run this once, in the desk folder:

```bash
npm run install-app
```

It puts Desk in your Applications folder with its own icon. From then on:

- Open it with Spotlight (⌘Space, type Desk) or Launchpad, or keep it in the Dock (right-click its Dock icon, Options, Keep in Dock).
- It opens when you log in. Switch that off in the Desk menu (top left), Open at Login.
- The red close button hides Desk rather than quitting, so your pages stay loaded. Click its Dock icon or press Option+Space to bring it back. ⌘Q quits.
- Updates: `git pull`, then quit Desk and open it again. No need to rerun the install.

macOS asks for permissions again for the new app (moving windows for docking, Full Disk Access for login codes), because it sees Desk.app as a different app from Terminal. Switch on Desk in each list when asked. If Desk keeps asking although it's switched on, press ⌘K, type `permission` and choose **Fix permission to move windows**. macOS is holding an approval for an older copy of Desk, and this replaces it.

## Shortcuts

| Keys | What it does |
| --- | --- |
| ⌥ Space | Bring Desk forward from anywhere, or hide it |
| ⌘K | Jump to anything, open a URL, or ask an AI |
| ⌘1 to ⌘9 | Switch to the app in that sidebar slot (hold ⌘ to see numbers) |
| ⌃Tab | Flip back to the last app you used |
| ⌘\ | Split view (up to 3 side by side). Shift-click any app to add it to the split |
| ⌘J | To-do list, from anywhere |
| ⌘E | New terminal (⌘⇧E opens it in a split) |
| ⌘⇧O | Send the current page to your other screen |
| ⌘⇧M | Move the whole Desk window to your other screen |
| ⌘− / ⌘= | Smaller or larger text in the current app (remembered per app) |
| ⌘W | Close the pane or tab |
| ⌘R, ⌘[, ⌘] | Reload, back, forward |
| ⌘0 | Home |
| ⌘⇧S | Collapse the sidebar to icons |

## Mail: three Outlook accounts at once

Mail 1, Mail 2 and Mail 3 each keep their own login, so all three stay signed in side by side. Sign in to a different account in each the first time. Right-click one and choose Edit to rename it (Work, Consulting, Personal or whatever fits). Links you open from Mail 2 open signed in as Mail 2.

The "Separate login" box in Add app works the same way for any site, such as a second Google account.

## One calendar for all three

Desk reads each account's published calendar link and shows everything in one week view, colour-coded by account. If the same meeting is in two inboxes, it shows once with both colours. Teams and Zoom meetings get a Join button, and the next three things you have on show up on Home.

Setup takes about a minute per account:

1. Open the account in Desk, click the gear icon, then **Calendar**, then **Shared calendars**.
2. Under **Publish a calendar**, choose **Calendar** and **Can view all details**, then **Publish**.
3. Copy the **ICS** link and paste it into Calendar, then **Accounts** in Desk.

Things to know:
- It's read-only. To accept, move or create a meeting, use that account's Outlook. Click Mail 1, 2 or 3 and it's right there.
- Outlook refreshes published calendars on its own schedule, so a meeting booked a minute ago can take a while to appear. Desk checks every 10 minutes.
- Treat the ICS links like passwords: anyone with one can read that calendar. They're stored only on your Mac.
- If **Publish** is greyed out, that organisation has switched it off. The fallback is to share that account's calendar with your main account (Outlook: Share > enter your main address > "Can view all details") and view it there.

## To-do list

Press ⌘J from anywhere, including inside Outlook or a terminal, and the list slides in from the right. Type and press Enter to add. Click a line to edit it, drag to reorder, and tick to complete. Your top five also sit on the Home screen with an add box, and from ⌘K you can type `todo call the bank` to add one without opening anything. The list is saved on your Mac.

**Order.** Drag a row by its dots, or drag it on Home. The top one becomes **Do this now**.

**Days.** Hover a to-do and click ◷, or click **Another day** on the top card. Pick Tomorrow, Next week, New year (November and December only) or any date. It waits under **Later** and joins the list on its day. **Move several** lets you pick a batch and move them together. You can also type the day at the end: `Call Priya on 5 Jan`, `Chase invoice next week`, `Review contract in the new year`. Dated to-dos show along the top of the calendar.

**Prep and files.** Hover a to-do and click +, or click **Prep or files** on the top card. Add small steps to tick off first, and attach files or Desk docs. You can also drop files from Finder straight onto a to-do. Desk links to the file rather than copying it, so if you move or delete it, attach it again.

Give a to-do a time and it blocks out that slot in the calendar. Either type it in, like `Call Priya tomorrow at 10am for 5 min`, or hover a to-do and click ◷ to pick a date, time and length (5 minutes up to 2 hours; 15 if you don't say). Timed to-dos show as dashed orange blocks; click one for Done or Change time. Desk pops up a reminder when it's due. These blocks live in Desk's calendar only, not in Outlook.

### Making it fun

- **Do this now** puts one to-do up front. **Not now** passes over it until tomorrow; the ↑ on any other row brings that one up.
- **Daily goal:** the ring fills as you tick things off. Click it to change the goal (3, 5, 8 or 10).
- **Streak:** days in a row with at least one done. Quiet weekends and Christmas (24 December to 3 January) don't break it.
- Turn the sound off at the bottom of the list, once you've ticked something off.

## If a web app flashes or goes blank

Right-click it in the sidebar and choose **Watch for flashing (1 minute)**, then carry on using it. Desk compares what the page draws with what its own window shows, and works out which of the two went blank. It keeps only brightness numbers, never pictures of your screen. When it finishes, right-click again and choose **Copy a report on this app**.

Desk needs macOS 13 or later, and Node 22.12 or later to install.

## From your phone

Send to-dos and things to read later from your iPhone. In Desk press ⌘K, choose **Add from your phone…**, and type your tunnel address (the one from "An HTTPS address" below). Desk shows:

- a QR code for a small page where you type or paste, then tap **Add to to-do** or **Read later**. In Safari, Share > Add to Home Screen gives you a Desk icon.
- links for a **Send to Desk** shortcut, so you can use the Share button in any app (Safari, Notes, Kindle highlights). The steps are on that screen.

Things you save to read later show under **To read** on Home. Open one and click **Done reading** to take it off the list.

The page and the links go through your Mac, so the Mac needs to be awake with Desk open and the tunnel running. The links contain Desk's key; keep them to yourself.

When the Mac is asleep, email yourself instead. From one of the addresses connected in Email accounts, send an email to yourself with a subject starting `To-do:` (then the to-do) or `Read:` (then a title, with the text or link in the email). Desk picks it up within 15 minutes of the Mac being awake, however long it's been. Only emails from your own connected addresses count, so nobody else can add to your list this way. A Shortcut with **Send Email** (Show Compose Sheet off) does this from the Share button.

## Docs from your assistants

When Grok Bot, Cursor or Claude writes you something worth keeping (a crib sheet before a call, meeting prep, a summary), ask it to "save it to Desk". It uses Desk's `save_doc` tool, and the doc appears in a Docs section on Home, under your to-do list. Click one to open it in a pane, like any app; Shift-click opens it beside what you're doing. ⌘K finds docs by title too.

If the assistant says which meeting it's for, the doc shows on that meeting in the calendar and opens beside the call when you join. Assistants can also list, read and add to docs (for example, adding notes after the call).

Each doc is a Markdown file in Desk's Docs folder (Show in Finder from any doc). You can edit a doc in Desk, or drop your own `.md` files into that folder.

## Calls inside Desk

Join from Next up on Home or from a meeting in the calendar, and the Teams (or Zoom or Google Meet) call opens in a Desk pane instead of the Teams app. It's signed in with the Outlook login that goes with that calendar: set this per calendar in Calendar accounts, or Desk matches the calendar's name to your mail apps. The first time, Teams may ask whether to use the app or "Continue on this browser"; pick the browser. macOS asks once for the microphone and camera, and for screen recording the first time you share your screen.

If the meeting has a crib sheet, it opens beside the call. Desk also opens your notetaker: Granola (which takes notes from your Mac's audio, so it works with calls in Desk), or Grok Bot with the meeting link copied for it. Change this, or go back to joining in the Teams app, with ⌘K, "Calls". Each meeting card also has an App button to open just that one in the Teams app.

## The board on Home

The space either side of the Home column is a board. With Home showing, press ⌘V and whatever you copied lands where your pointer is: text becomes a sticky note, a web address becomes a link card, and a screenshot or picture is added as a picture. You can also drag in files from Finder, or pictures and links from a browser. Double-click empty space for a new note.

Drag things to move them, drag the bottom-right corner to resize, and double-click a note to edit it (or a picture to see it full size). Right-click for colours, Add to to-do, Show in Finder and Remove. Remove by mistake? ⌘Z brings it back. Pictures are kept in Desk's own folder on your Mac, so they stay put even if the original file goes.

## WhatsApp

WhatsApp sits in the sidebar under Chat. The first time you open it, scan the QR code with your phone (WhatsApp > Settings > Linked devices > Link a device). It stays linked after that, and unread chats show as a badge.

## Login codes from Messages

When a login code arrives by text, Desk copies it to the clipboard and shows a notification, so you can press ⌘V on the sign-in page. The Messages row in the sidebar shows the last code for ten minutes.

It needs two things, once:

1. On your iPhone: Settings, Apps, Messages, Text Message Forwarding, and switch on your Mac. Without this only iMessage codes reach the Mac, not ordinary SMS.
2. On the Mac: System Settings, Privacy & Security, Full Disk Access, and switch on Desk. While you run it with `npm start` it shows as Terminal (or whichever terminal app you use). Quit Desk with ⌘Q and start it again.

Desk reads new texts from the Messages database on your Mac, read-only, looks for a code and ignores everything else. Nothing is sent anywhere. To turn it off, right-click Messages in the sidebar, or search "login codes" with ⌘K.

## Mac apps

Grok Bot, PowerPoint, Excel, Chrome, Messages, Music and Podcasts show their real icons, read from the apps installed on your Mac. Music and Podcasts open normally; the others snap beside Desk.

## Adding to the to-do list

- Select text on any page in Desk, right-click, **Add to to-do**. The to-do keeps a link back to the page or email it came from.
- In any other Mac app, select text, right-click, **Services**, **Add to Desk To-do**. `npm run install-app` adds this to the Services menu. To give it a keyboard shortcut: System Settings, Keyboard, Keyboard Shortcuts, Services, Text.
- Or select text in any app and press **⌥⌘J**. It's added straight away. With nothing selected, ⌥⌘J opens the list so you can type. (⌥⌘J also opens Chrome's JavaScript console, which Desk now takes over.)
- ⌘K, type `todo` and what to add.

### Who's in a meeting

Click a meeting and the card lists the organiser and everyone invited, with their reply: ✓ accepted, ✕ declined, ? maybe, · no reply yet. Click the copy button next to someone for their email address.

Published calendar links often leave the guest list out. When that happens Desk asks Microsoft 365 instead, which needs one extra permission (reading your calendar). Click **See who's invited** on the meeting card and sign in to that account once. After that it just shows up.

## Let Grok Bot (or any MCP app) use your to-do list

Desk runs a small MCP server on your Mac with three tools: add a to-do, list your to-dos, and tick one off. Then you can say "add calling Priya to my to-do list" in Grok Bot.

It can also see your upcoming meetings (`list_meetings`: times, join links, who's invited, and any crib sheets), so "join my 3:30" or "write me a crib sheet for my next call" work too.

Run `npm run mcp-config` in the desk folder. It prints what to paste into the app's MCP settings: either the URL `http://127.0.0.1:47821/mcp`, or a command and arguments. Use the URL if the app takes one; otherwise the command.

It only listens on this Mac. Apps on the Mac use it freely; anything else must send Desk's secret key. Desk must be open to list or tick off to-dos; adding one opens Desk if it isn't.

### An HTTPS address (Cloudflare Tunnel)

For apps that only accept https addresses, or that call MCP servers from their own servers rather than your Mac:

1. `brew install cloudflared`
2. Open Desk (it makes its secret key the first time), then in the desk folder run `npm run tunnel`.
3. It prints an address like `https://something.trycloudflare.com/mcp?key=…`. Paste that into the app. If the app has a separate token or header field, use the address without `?key=…` and give it `Authorization: Bearer <key>`.

Leave that Terminal window open while you want it reachable. A quick tunnel gets a new address every time you start it. For a fixed address on your own Cloudflare domain, once:

```
cloudflared tunnel login
cloudflared tunnel create desk
cloudflared tunnel route dns desk desk.yourdomain.com
```

then start it with `npm run tunnel -- --name desk --hostname desk.yourdomain.com`.

To keep it running at every login without a Terminal window, a launch agent that runs `cloudflared tunnel --no-autoupdate run desk` (with RunAtLoad and KeepAlive) is more dependable on recent macOS than `cloudflared service install`. Load it with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/app.desk.tunnel.plist`.

Every request through the tunnel needs the key, and anyone who has it can read and change your to-do list. To change the key, quit Desk, delete `~/Library/Application Support/Desk/desk-mcp-key`, and open Desk again.

## Weather and deliveries on the home page

**Weather** comes from Open-Meteo. In the UK it uses the Met Office's own 2 km model (UKV), the most accurate short-range forecast for the UK; elsewhere it uses the best local model. Desk asks macOS for your location. If that isn't allowed, type your town once in the card. Click the place name to change it.

**Deliveries** come from order and shipping emails in your connected email accounts (see below). Click one to open its tracking page, × to hide it.

## News on the home page

The card shows Times headlines from the last two days, newest first, by section. Click one to read it in Desk. The first time, sign in with your Times account; it stays signed in. Stories share one tab, and Shift-click opens one in a tab of its own.

The headlines come from Google News, because The Times has no feed of its own. They refresh every 15 minutes while Home is open.

The **X** tab shows your own feed, signed in as you. It only loads when you pick it, goes quiet when you leave Home, and closes after ten minutes away. To hide the card, press ⌘K and type "news".

## Email: deliveries and to-do suggestions

Desk reads your email directly from Microsoft and Google, read-only. Apple Mail isn't involved and nothing is downloaded to the Mac. Every 15 minutes it looks at new emails and:

- picks out order and shipping emails for the Deliveries card (worked out on your Mac),
- sends the other new emails from the last two days to Claude, which suggests to-dos: "Reply to Sam about the Q1 numbers", "Post the eBay order to J. Smith". They appear at the top of the to-do list (⌘J) and on the home page. Click **+** to add one, **↗** to open the email, **×** to dismiss it. A suggestion disappears by itself once you reply to that email.
- puts every new email from a sender you've listed (Suma Forms to start with) straight on the to-do list, no asking. Change the list in Email accounts, under **Always add to my to-do list**. It matches the sender's name, address or domain, or words in the subject.

Set it up with ⌘K, **Email accounts**, or the **Connect email** button on the Deliveries card.

**Microsoft 365** (one-off, about 3 minutes). Microsoft only lets apps it knows read mail, so you register Desk in your organisation once:

1. Go to entra.microsoft.com, App registrations, New registration.
2. Name: `Desk`. Supported account types: **Accounts in any organizational directory**.
3. Redirect URI: **Public client/native (mobile & desktop)**, `https://login.microsoftonline.com/common/oauth2/nativeclient`. Click Register.
4. Copy the **Application (client) ID** into Desk's Email accounts screen.
5. Pick which mail app the account belongs to (so links open there, already signed in) and click **Sign in with Microsoft**. Repeat for each account.

If your organisation stops you registering apps, or the sign-in says an admin must approve, ask IT to register it or grant consent for Mail.Read. No secret or certificate is needed.

**Gmail.** Turn on 2-Step Verification, make an app password at myaccount.google.com/apppasswords called Desk, and paste it with your address.

**To-do suggestions** need a Claude API key from platform.claude.com (API keys). Paste it in the same screen. Untick "Suggest to-dos" to turn it off, or tick "Add them straight away" to skip the + step.

Cost and privacy: each check sends the text of new non-delivery emails (cut to about 2,500 characters each) to Anthropic's API, using Claude Opus 5.5. For around 50 new emails a day expect something like 20 to 40p a day. Newsletters still get read, then skipped. If Claude declines a batch, the API retries it on a fallback model automatically. Tokens, app passwords and the API key are encrypted with your Mac's keychain and stored in Desk's own settings file.

## Things worth knowing

- **Ask all.** Type a question on the Home screen (or ⌘K, then pick "Ask all") and Desk opens Claude and ChatGPT side by side with the question filled in. Grok Bot is a Mac app, so Desk copies the question and opens Grok Bot: press ⌘V to paste it. The Claude and ChatGPT part works through each site's `?q=` link, so if one of them changes that, the app still opens but you'll paste the question yourself.
- **Terminals** are your normal login shell (zsh with your usual config), not a lookalike. Open as many as you want, put one next to Claude in a split, and Desk shows the running command as the tab name. Shells don't survive quitting Desk.
- **Two screens.** With an iPad as a Sidecar display, ⌘⇧O pops the current page out full-size onto the other screen, still signed in. ⌘⇧M moves Desk itself across. ⌥ Space summons Desk on whichever screen it's on.
- **Mac apps dock beside Desk.** Click Grok Bot, PowerPoint, Excel or Chrome and Desk moves to the left of the screen while the app snaps into the right, so they work as one split. Drag Desk's right edge and the app follows when you let go. Click **Undock** next to it in the sidebar to put Desk back to full size. Right-click for "Open without docking". The first time, macOS asks you to allow Desk under Privacy & Security > Accessibility (while you run it with npm start it may be listed as Electron or Terminal). Quit and restart Desk after switching it on.
- **PowerPoint and Excel web versions:** right-click either and choose "Open web version here" to work in Office online inside a Desk pane.
- **Links that open new windows** become tabs under "Open" in the sidebar. Right-click one to pin it. Sign-in popups (Google, Microsoft) still open as popups.
- **Unread counts** show as badges when a site puts the count in its page title. Outlook doesn't, so the mail items won't show badges yet.
- **Memory.** Each loaded app is a Chrome tab's worth of memory. Right-click an app and choose "Unload" to free it.
- **Your own apps.** Click "Add app" for any website (Notion, Slack, Outlook, Jira) or any Mac app by name (Microsoft Word, Finder). Right-click anything to edit or remove it.

## Preview without installing

Open `renderer/index.html` in a browser to click around the interface. Pages show as placeholders there, because sites like Gmail won't load inside a normal web page. The real thing needs `npm start`.

## Files

- `main.js`: window, global hotkey, terminals, launching Mac apps, second-screen handling, calendar downloads
- `preload.js`: the narrow bridge between the window and the main process
- `renderer/app.js`: sidebar, panes, split view, palette, shortcuts
- `renderer/calendar.js`: merged calendar
- `renderer/todo.js`: to-do list
- `email.js`: connects to Microsoft 365 and Gmail, finds deliveries, asks Claude for to-dos
- `deliveries.js`: reads order and shipping emails
- `renderer/email-ui.js`: email accounts screen and to-do suggestions
- `docs.js`, `renderer/docs.js`: docs saved by assistants (Markdown files), and showing them
- `renderer/calls.js`: joining calls inside Desk, with the crib sheet and notetaker
- `renderer/board.js`: the board on Home (notes, pictures, links and files you paste or drop)
- `renderer/home-extras.js`: weather and deliveries cards
- `renderer/index.html`, `renderer/styles.css`: layout and look (plain HTML, CSS and JS, no build step)
