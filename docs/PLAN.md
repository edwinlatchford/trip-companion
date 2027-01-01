# One trip app: plan

We are building one trip app: a single web app, opened from the home-screen icon, that takes the place of the guide page, the PDF and the present app, and is generated whole from the trip file. The phases go from the inside out: first a safe place to build and a trip file that can hold a trip with no timetable, then the path from trip file to encrypted data, then the reading app, and only then what sits on top of it (no signal, asking, the map, what is next), ending with the skill rewritten around the one product.

**Status:** waiting for approval. No code is written until this plan is approved.

This file sits in a public place, so it names no person, place, date, hotel, booking or agent. Trip-specific notes live in the project's private folder.

## What you will have

- One icon, added once on each phone. It opens on the trip: a cover photograph, then the days to read like an article, with full-width photographs and galleries to swipe. It opens scrolled to where you are in the day.
- On a planned day, one line under the top bar says what is now and what is next.
- For a trip with a base and no timetable, the top bar reads Today, Outings and Map in place of the days.
- Outings is a screen of thumbnails to choose from, nearest first, which you can narrow to swims, walks or half-days. Tap one to read about it (the drive, the hours, the cost, the catch, what needs booking, and a notice when something is closed) and add it to today.
- Today is what you added, written out like a planned day, with small pictures on top to see it at a glance. On a day that is still open it starts with the forecast and the outings that suit it.
- Map is a second look at the same outings: a map drawn by the phone itself, which shows the trip as a row of stops until you go closer, with the list under it on the same screen. The app never opens on it.
- Ask, one tap away: type or dictate a question, get an answer from the plan and the web, and hear it read aloud if you like.
- More, one button at the end of the top bar, for everything that is not a day or an outing: bookings, eat and drink, good to know, a button to each Google Maps list, settings and credits.
- The whole trip on the phone. Once a line says that it is all there, the app opens with no signal, pictures included.
- A new trip appears behind the same icon with nothing for the travellers to do.

## What this optimises, and what it gives up

It optimises for one thing to open, for reading with pictures, for asking one tap away, and for being made from the trip file at the pace of a weekend planned in a day. Nothing private is readable in a public place.

The trade-off is that one product has to do every job, so some jobs are done more simply than a specialist would do them. What is given up:

- **The present address and icon.** The new app has its own, so each phone adds one icon and pastes one link. In return, no step of this build can break the app you have now.
- **A file to print or send.** There is no PDF. The app covers the no-signal job.
- **A spoken conversation.** Talk and Mute go. One Ask field takes typing or the keyboard's microphone, and an answer can be read aloud.
- **Booking references in the app.** A page that opens by link must not print one, so they stay in the confirmations and the essentials doc.
- **A planned day on one screen.** A planned day is read by scrolling. The line for now and next, and Ask, do the finding.
- **One step at a time.** The deck of cards was the strongest other way to read a day, and it is not built. Its tap-through pictures live inside each place.
- **A Places tab.** A place is read where the plan uses it. Browsing places by type, or by what is near, is the job of the Google Maps lists, one tap away.
- **Typed "My updates".** Nobody used them. A change goes through Claude into the trip file and reaches both phones.
- **Comments on a guide page inside Claude.** You read the app itself and say what to change in the project chat.
- **The skill building the reading product on its own.** The app's builder lives in the app's repository, so the app is made by a thread that has the repository. A plain chat can still plan a trip and keep its trip file.

## Decisions the plan rests on

1. **One frame for every trip, and each kind of screen does one job.** A slim bar on top, the read under it, and one Ask button at the bottom. To read in order there is the long read: a planned day, an outing, and the today you build. To choose from a set there are thumbnails. To see where things are there is the map, which is a second view and never the first. The bar holds the days of a trip with a timetable, and Today, Outings and Map for a trip without one. A More button at its end holds everything else.
2. **A web app with a repository, an address and an icon of its own.** The present repository is public, and its history names real places, which your own rule forbids and only a force-push could take out. A fresh one starts clean, and the app you have now is never touched. There is no native app: nothing found in the reference study needs one.
3. **The new repository owns everything from trip file to phone. The skill owns everything up to the trip file.** One builder, one renderer and one set of checks replace three builders. This is the main structural choice.
4. **An outing is a day without a date.** It has the same steps, swaps and wet-weather version as a day, plus what a road trip needs. A dated day can hold one or two outings.
5. **Pictures travel encrypted, under random names, padded to a few standard sizes.** The list of which is which is inside the encrypted data. No map tiles are used.
6. **Booking references never enter the app's data.** The build fails if one does.
7. **A new key and a new private link.** The old link opens only the old app. Each phone pastes the new one once, when it adds the icon.
8. **Your phone first, then both.** Your phone has the new app from the first look (phase 7) and takes each later phase as an update. The second phone joins when updates have proved themselves (phase 12). The phones see what is on `main`, and nothing reaches it without your go-ahead.
9. **Asking goes from the phone straight to Claude, with a key that stays on the phone.** There is no server of ours in between. Asking is a setting of the trip, on or off, and the app is whole without it. What talks to Claude sits in one module, so that another service can take its place where Claude cannot be reached. Questions go to Claude Opus 5.6, which keeps requests for 30 days under Anthropic's standard retention. An estimate until phase 14 measures it: 5 to 15 US cents for a first question on a weekend's plan, up to about 30 on a trip with a large pool of outings, and 1 to 7 for a follow-up within five minutes.
10. **Change runs one way: Claude, then the trip file, then the app and the Maps lists.** The app never edits a list and never changes the plan.
11. **What both phones must see comes through the trip file.** What a traveller adds or types on a phone (today's outings, the conversation, the key) stays on that phone, and no update may delete it. The app also asks the phone to keep it, because a phone short of space can clear what a site has stored.
12. **Hosting stays public and free.** The data is safe to host in public because it is encrypted. What an outsider can still see is whose account it is, when the data changed, how many pictures there are and roughly how much data.

## What happens to what exists today

| Thing | What happens |
| --- | --- |
| The guide page | Retired. The app is the guide, and every section of the page has a home in it (phase 8). Its design moves from the skill into the app's repository. |
| The PDF | Retired, with its script. Its no-signal job goes to the app. Its job as the editor's page-by-page check goes to a plain proof page that the builder writes. |
| The present app | Never touched. It stays at its own address, with its own icon and data, for as long as you want it. After that its repository can be made private, which takes its page and its history out of public view and can be undone (phase 19). |
| The voice assistant | Not in this build. Its agent and keys belong to the other project's clean-up. |
| Maps lists | Stay, on every trip: one per activity, or one for a whole pool of outings. The app gets a button to each, from view-only links. A compare tool catches a place added straight into a list. A link that invites editing never goes into the app, the repository or the project's folders. |
| Essentials | Stays the home for references. On a Light trip it becomes a short doc of its own instead of a block in the guide. |
| Countdown, fact sheet, brief, podcasts | Unchanged. |
| Knowledge pack | Unchanged in how it is made. It now feeds Ask. |
| The skill's table of outputs | Guide, Guide PDF and Voice companion become one row, "The trip app". Outside audit reads the plan, the copy and the app's proof. |
| The tiers | Unchanged: Light, Standard and Full, with the same tests. The app on a Light trip is one read. On a Full trip it has journey steps. |
| The builders and their checks | The guide builder, its check, the PDF script, the companion builder and the agent script move to the skill's archive with their tests. Nothing is deleted. Every rule their checks enforce is carried to a new test or given a reason it no longer applies. |
| The trip-file tools, the copy deck, the photo pipeline | Stay in the skill. They gain outings (phases 2 and 3) and the list compare (phase 17). |
| The three copies of the skill | Two releases, at phases 3 and 18. Each goes to the SlipBox source, the Claude Code copy and Chat by the versioning steps, and the three are matched before the phase is done. |
| Reading and commenting before a trip | Happens in the app from the first time that trip is packed: on your phone, and on both once the second has joined (phase 12). Changes are asked for in the project chat. |
| Where a trip is run | In this project: a folder for each trip, and a thread that has the skill and the app's repository makes and publishes its app data. |
| A trip that falls before both phones have the app | Read on the private page its own thread keeps, and in the new app on your phone once it can show that kind of trip (phase 7 for days, phase 10 for outings). No guide page, PDF or voice companion is made for it. |

## The limits learned the hard way

| Limit | What the plan does |
| --- | --- |
| No signal | From its first open the app fetches the whole trip with all its pictures, and says when they are all there (phase 11). A first open with no signal cannot work. Asking needs signal. |
| A public repository and site | Data and pictures are encrypted, with random names and padded sizes (phase 5). A check for trip words reads every version of every file and every commit message before a push (phase 1), and the repository stays private until the first look (phase 7). Apart from the old app, no other project is served from the same site address, because its pages could read what this app keeps on a phone. |
| No reference on a page that opens by link | References never enter the app's data, and the build fails if one does (phase 4). |
| Nothing needed may depend on one service | Reading, pictures, the map and what is next need no service once loaded. Asking is the only part that does, and the app is whole without it. |
| Voice costs money and cannot be tried from the cloud | No voice service is in the build. Asking is tested against a stand-in, then with five real questions on a phone (phases 13 and 14). |
| Two phones, no accounts | Each phone keeps its own conversation, marks and key. One storage test guards them through every update (phase 6). |
| Copy is written to a shape | The shapes stay. The deck gains the outing slots with the day's word budgets (phase 3). |
| Before the trip is a moment too | Before the first day the app opens on the cover, the trip at a glance and what is still to confirm (phase 8). |
| An output nobody opens is a cost | Three outputs become one. A weekend goes from trip file to both phones with no step by hand except the reviews, and is timed (phase 18). |

What the design still allows later: any trip the skill plans, from a weekend with one base to several legs; a place where Claude cannot be reached; a trip with no asking at all; a new trip behind the same icon in about half a day with none of the travellers' time.

## Phases

Fourteen of the nineteen phases are review points: the ones that end a stage, and the ones that handle, store, send or publish private data, keys or paid calls. At each one the build thread reviews its own code, then a model from a different family reviews it, and on the phases marked "tries to break it" that model also attacks the code. Findings go to `docs/reviews/`. The other five phases (2, 8, 9, 16 and 17) are read with the next review point.

### Phase 1: A safe place to build

**Review point:** private data. The outside model tries to break it.

**Goal:** Give the new app a repository and a set of checks of its own, so that nothing private can reach a public place and the app you have now is never touched.

**Approach:** A fresh repository, kept private until the first look on your phone, and a search for words from the private trip files that runs before every push. The main choice is to start clean and not build inside the present repository: it costs a new address, and one new icon on each phone.

- [ ] The new repository exists under a neutral name, is private, and is attached to this project. Its first commit holds the README, this plan, `AGENTS.md` as approved, a one-line `CLAUDE.md` that imports it, and a `.gitignore` that covers `.env`, `node_modules/`, test output, screenshots of real trips and the private build folder.
- [ ] `npm test` runs every unit test and `npm run e2e` runs the phone-size browser tests. Both pass on the empty skeleton. They run in the build thread and never on GitHub's own machines, whose logs would become public with the repository.
- [ ] `npm run check:public` fails if a file, an earlier version of a file, a commit's message or author, or the text of a pull request names a person, place, hotel, booking, date or agent found in the private trip files. Its word list is built when it runs and is never saved in the repository.
- [ ] A file that is not text fails the check too, unless it is an icon, a drawn tile or a file that the pack script encrypted. A test plants a photograph and a screenshot.
- [ ] Every push runs the check first, on everything the push would send. A test puts a private word in one commit, takes it out in the next, and sees the push stopped.
- [ ] Ordinary words that a trip file happens to share pass only by a short list kept in the private folder, with a reason beside each. With no private files to read, the check fails.
- [ ] The test data is an invented trip with days. Its pictures are drawn tiles, because a photograph of a real place has no home in a public repository.
- [ ] What is taken over from the old app's code is listed, file by file, and passes the check. The old repository's `main` is still at the commit it had before this build, and the same look is taken at every review point.

### Phase 2: The trip file learns outings

**Goal:** Give a trip with no timetable a proper home in the trip file, so that nothing about an outing is kept by hand.

**Approach:** An outing is a day without a date: the same steps, swaps and wet-weather version, plus the drive, the hours, the cost, when it is good, the catch and what to book. The main choice is to extend the shapes the writers and the checks already know. This phase changes only what the file can hold and what its check refuses.

- [ ] The trip-file reference describes an outing; nights away that draw on other outings, with a stay that may still be a choice; an outing that goes with another on the same day; an outing that is a stop between two stays; and a notice that says whether an outing is on, or names a danger there, with the day it was checked. A notice that has to be seen before choosing also has a label of two or three words.
- [ ] It also describes a day that holds one or two outings, a day that is still open (its forecast, the time it was read and the outings that suit it), a private home as a base, a trip that is already under way, hours that are spoken for (past midnight if need be), and places and food cards that belong to an outing.
- [ ] For each Maps list it holds the link, whether that link is view-only, and the day a person looked. For a place it can hold the name that Google Maps gave back for its link, and the day, because the words that find a place are not always its name.
- [ ] Every need that the first test trip recorded for the app has its answer written beside it: a field, a rule, or a line under "Later".
- [ ] An invented trip with a base and no timetable joins the test data. Its ten outings cover every kind the trip file can hold. The trip-file check accepts it and rejects each broken version of it, with one test per rule.
- [ ] Given the version of the same trip that was last sent to the phones, the check refuses a new one from which an outing is gone or has another id. An outing that is no longer on offer is marked as dropped and stays in the file, because a phone may hold it in its today.
- [ ] Every existing test of the skill still passes, and the project's real trip files still pass the check (run privately, reported as counts).

### Phase 3: The skill's tools learn them, and the first release

**Review point:** private data, and a release of the skill. It covers phase 2 as well.

**Goal:** Let the writers, the photographs and the Maps lists work with outings, and bring the skill's three copies up to date.

**Approach:** The copy deck, the photo tools and the Maps list plan each gain the outing as one more thing they know. The main choice is one release for phases 2 and 3 together, because each release asks something of you.

- [ ] The copy deck gives the writers the outing's slots with the day's word budgets, and an over-long outing fails as an over-long day does. The editor's own rows (the cost, when it is good, the catch, what to book) have limits too, so that an outing can be reviewed on one screen.
- [ ] The photo tools give each outing a slot for its lead photograph: the shot list asks for one, and the slot check counts it. A photograph is kept whole, with the one point in it that has to stay in sight, so that the same picture serves a cover, a thumbnail and a round pin. They warn when the camera stood far from the outing, wherever the picture's own page says where it stood.
- [ ] One command writes the drive to every outing from each place the travellers sleep, asked of a public route service. It sends town centres and the positions of outings, and never a private home. Such a drive is marked as an estimate, and one that a person looked up stands.
- [ ] The Maps list plan never prints a private home, and labels an outing's places with the outing.
- [ ] The outings that the first test trip gathered before the trip file could hold them move into its trip file by script, with none retyped, and pass the new check (run privately, reported as counts).
- [ ] Every existing test of the skill still passes, and the project's real trip files still pass the check (run privately, reported as counts).
- [ ] The skill's version, archive and changelog are updated by the versioning steps, and its three copies match: the SlipBox source by fingerprint, the Claude Code copy by one Remote Control session, Chat by the prompt you paste.

### Phase 4: One builder, from trip file to app data

**Review point:** private data. The outside model tries to break it.

**Goal:** Turn the trip file into everything the app shows in one step, with no private number in it.

**Approach:** A new builder in the app's repository reads the trip file directly and replaces the guide builder and the companion builder. The main choice is decision 3: one product to check, at the price that the skill alone can no longer make it.

- [ ] The builder is told where the skill is, and runs the skill's own check on the trip file first. It refuses a trip file that fails it, a version of the trip file it does not know, and a trip that has not reached the gate at which the skill allows a guide to be built. The short-notice exception stays.
- [ ] Built from the invented trips, the data holds every day, outing, step, place, card, tip and photo credit in the trip file, each joined to its copy and its photographs. A test counts them against the trip file.
- [ ] The build fails if a booking reference, a loyalty number, the name a booking is held under, a private essentials row or a person's phone number from the trip file appears anywhere in what it wrote, or if anything there is shaped like a payment card number. A test plants each one and sees the failure.
- [ ] It refuses a photograph with no author, licence or page of its own, and one that is not from Wikimedia Commons, unless it is marked as the travellers' own. A drawn tile passes only in an invented trip. A test plants each fault.
- [ ] It leaves out the link to a Maps list, and says so, unless the trip file records that the link is view-only and the day a person looked. A test plants one without. It lists every place whose own Maps link nobody has opened yet.
- [ ] The builder writes a proof: a plain page with every text in reading order and its slot name, for the editor's read and the outside audit. It goes to the private trip folder and never to the repository.
- [ ] A list of rules carried over maps every rule that the guide's and the companion's checks enforce today to a new test, to the skill's own check, or to the reason it no longer applies. None is dropped silently.
- [ ] The same trip file and pictures always give the same data, byte for byte.
- [ ] The project's real trip files build without error (run privately, reported as counts).

### Phase 5: Pack and key

**Review point:** secrets and private data. The outside model tries to break it.

**Goal:** Put the trip and its photographs on a public site so that an outsider learns nothing from them.

**Approach:** Today's encryption, extended to pictures: each is encrypted on its own, given a random name and padded to one of a few sizes, and the list of which is which travels inside the encrypted data. The main choice is decision 7: a new key and a new link.

- [ ] One script makes the key and the private link once, in a private project folder, and prints only the path of the file. Tests prove that no command prints, logs or commits either.
- [ ] Packing writes the encrypted trip and one encrypted file for each picture, in a reading size (at most 250 KB) and a small size for lists and pins (at most 30 KB), padding included, and prints the trip's total.
- [ ] Names are random, and every size is rounded up to one of a few steps, so that a file gives away no more than roughly how big its picture is. A test checks both.
- [ ] A test decrypts every packed file with the key and gets the builder's output back exactly. A wrong key or one changed byte fails loudly. No two files are ever encrypted with the same starting value.
- [ ] Packing twice changes nothing, and a picture that did not change keeps its file, so a phone downloads only what is new.
- [ ] `check:public` passes on everything packed.
- [ ] Pictures the trip no longer uses are listed, and are removed only in the way you have chosen (see "Choices that are yours").

### Phase 6: The shell: unlock, load, remember

**Review point:** secrets and stored state. The outside model tries to break it.

**Goal:** Open from the icon, unlock once with the private link, load the trip, and keep safe what each phone holds.

**Approach:** A small app in plain JavaScript with no framework, where everything a phone keeps goes through one storage module. The main choice: it stores everything under names of its own and never reads, changes or removes what the old app stored, because in Safari the two share one store.

- [ ] Opened in Safari, the private link unlocks the app there. Opened from its icon, the app asks once for the link to be pasted, because the phone keeps an icon's data apart from Safari's, and later opens need nothing. A wrong or old link gets a plain message and the same box.
- [ ] The key leaves the address as soon as the page opens, and no error, log or test output ever prints it or the address that held it. A test opens the app with a fake key and searches everything that was written.
- [ ] The encrypted trip is fetched, decrypted and shown as a first screen with the trip's name.
- [ ] A phone seeded with the old app's stored items and the new app's own keeps every one unchanged, byte for byte, through a first run, a data update, a code update and a change of trip. This storage test runs in every later phase.
- [ ] The key and anything typed or marked are never kept in the phone's file cache, which holds only what can be fetched again: the old app's offline worker empties every file cache but its own when it is set up. A browser test opens the old app and the new one on one site, in both orders, and finds every stored item intact and each app showing its own trip.
- [ ] The app asks the phone to keep its data, and shows whether the phone agreed. Both answers are tested.
- [ ] When a new trip replaces the old one, what the phone held for the old trip is set aside under that trip and not deleted. Nothing is taken from its place until the copy is safely written, and a phone with no room for the copy keeps it where it is and says so. A test fills the store and changes the trip, because the old app loses it there.
- [ ] The page allows scripts and connections only from the app itself and the named answer services, asks search engines not to list it, and tells no other site which page a tap came from. Everything from a trip file or a model reaches the page as text, never as markup. A test feeds it a trip full of markup.
- [ ] The app installs with a name and a picture that nobody can mistake for the old app's, and opens full screen. Its address never changes after the first look, so that the icon goes on working. A test holds it.
- [ ] The storage and decryption modules have unit tests for every path, including a full store and a wiped one.

### Phase 7: The long read, and a first look on your phone

**Review point:** the first time private data reaches a public address. The outside model tries to break it.

**Goal:** Make a day, or an outing, read like a good travel article with photographs, and put it on your phone early, because some things only a phone can show.

**Approach:** One article layout serves a day, an outing and the today you build, because an outing is a day without a date: cover, introduction, steps with full-width photographs, and a gallery to swipe where a place has several. It sits in the frame of decision 1, and the main choice is to keep today's copy shapes.

- [ ] At 402 by 874 points the top bar with its days, the cover and every step of the invented trip show their text, places, getting-there line and photographs, with no sideways scroll and no clipped text. Browser tests and screenshots show it.
- [ ] The app's own bars take no more than a tenth of the screen's height. The rest is the read.
- [ ] Pictures are decrypted as they come near the screen. Where there is no photograph the app draws a patterned ground with a sign for the kind of place or outing, never a broken picture.
- [ ] A credit sits on each large photograph, with a caption when the picture needs one, and a credits page lists every picture with its author and licence.
- [ ] A place opens with its tap-through pictures, its line, its hours and a button to Google Maps.
- [ ] Swaps and the wet-weather version sit with their day. Food cards and options sit where they are used.
- [ ] A day of twenty steps keeps only nearby pictures in memory as it scrolls. A test asserts the limit.
- [ ] The app follows the phone's light or dark setting. In both, text to read is at least 17 points, all text has a contrast of at least 4.5 to 1, and every button is at least 44 points high to the touch. A test measures them.
- [ ] Each piece that turns data into page has unit tests, and one screenshot of each screen is kept for the editor's phone review. Screenshots of a real trip go to the private folder only.
- [ ] On your go-ahead the repository becomes public and its site is switched on, which are two settings only you can change. First, `check:public` passes on the whole history of every branch, and the repository holds no run logs, stored outputs, issues or pull requests that the check has not read, because they become public too. Afterwards a browser without the key finds nothing to read but the box that asks for the link.
- [ ] The first look is the days of the last finished trip, to read with their pictures. You add the icon to your phone, paste the link once, and say how it reads and how it scrolls. That icon stays for good. Beside it the old icon still opens the old app with everything it held.

### Phase 8: Everything else the guide held

**Goal:** Give every section of today's guide a home in the app, so that nothing is lost when the page goes.

**Approach:** One More button at the end of the top bar opens a plain list of everything that is not a day or an outing. Before the first day the same things sit around the cover. The main choice: bookings and essentials show what a traveller needs and never a reference.

- [ ] First hours, the trip at a glance, bookings, eat and drink as a set to browse with pictures, more options, good to know, the open essentials, what is still to confirm and the credits each have a place, at most two taps from the read. So do the buttons to the Maps lists and the settings. A test lists every section of the guide and finds it.
- [ ] A booking shows what, when, its status and the last moment to cancel it, and says that the reference is in the essentials doc. An outing that is booked says so on its thumbnail, with the day.
- [ ] An essentials row shows only when the trip file marks it as open.
- [ ] A Maps list gets its button only after a person has opened its link in a window that is not signed in and seen no way to edit, because a program cannot tell. The day goes into the trip file, and the builder leaves out a link without it (phase 4).
- [ ] Before the first day the app opens on the cover, the trip at a glance and what is still to confirm. After the last day it stays readable, with no "now".
- [ ] Which day it is comes from one pure function, in the trip's own time zone, and is worked out afresh each time the app comes to the front. The day turns at four in the morning, so that a late night stays on its own day. Tests cover the eve of the trip, its first and last day, a phone set to another zone, and a phone that slept overnight.
- [ ] On a Light trip the app is one read. On a Full trip the journey steps show.
- [ ] Each section has unit tests and a screenshot.

### Phase 9: Outings to choose from

**Goal:** Let a traveller on a trip with no timetable choose what to do from a screen of pictures.

**Approach:** The top bar reads Today and Outings in place of the days, and Outings is a grid of thumbnails that open as the long read of phase 7. The main choice is decision 11: "Add to today" is a mark on that phone only, and a day's plan that both phones see comes through the trip file.

- [ ] On a trip with outings and no timetable, the top bar reads Today and Outings, with the More button at its end. A trip with days and no outings looks as it did.
- [ ] Outings shows every outing as a thumbnail with its name, its drive and how long it takes, nearest first from where the travellers sleep that night, under plain headings such as "Up to half an hour". The screen itself has no title and no count.
- [ ] One line on top says where the drives are measured from. A tap changes it to another bed of the trip, or to where the phone is, and nothing but that choice asks for the phone's position. From the phone the distance is a straight line and says so, because across water a straight line misleads.
- [ ] One row of filters narrows the thumbnails: half-days, days, nights away, what works in the rain, and up to six tags that the trip file names, such as swims or walks. Filters add up, and when nothing fits the screen says so. A test fills it with fifty outings.
- [ ] A tap opens the outing to read, with its photographs, the drive, the hours, the cost, when it is good, the catch and what needs booking, and with "Add to today" and a button to Google Maps. It names the outings that go with it, one tap away.
- [ ] A notice with a label, such as a closure or a danger, shows the label on the thumbnail and comes first on the outing, with the day it was checked. The others wait in a fold at the end, and none shows past its end date. A stop between two stays says so.
- [ ] Nights away show the number of nights and the outings they draw on, without repeating them. A stay that is still a choice shows its candidates side by side, each with a picture of where it is, the outings nearest to it, a price with the day it was read, what it gives up, and a link.
- [ ] "Add to today" stays on the phone, is labelled as such, and passes the storage test. An outing that the trip file marks as done moves to the end of the screen, and a dropped one is not shown.

### Phase 10: Today, and the first working version

**Review point:** the first working version.

**Goal:** Turn what a traveller added into a day they can read, and put the first working version on your phone.

**Approach:** Today is laid out by the same code as a planned day: each outing that was added, with its own steps, in the order it was added. The main choice: a dated day from the trip file and what the phone added share one page, so there is one place to look.

- [ ] Today lists what was added as a long read, in the order added. Once there are two, a row of small pictures on top shows today at a glance, and a tap on one jumps to it.
- [ ] The app opens on Today when the day has a forecast, a plan or something added. When it has none of these, Today says so and points to Outings, and the app opens on Outings.
- [ ] What was added belongs to its date. The next morning Today starts afresh, and what was added the day before is back among the outings with that day's name on it. There is no "done" button to press.
- [ ] An outing taken out of today stays on the page, greyed, until the traveller leaves the page, so that one tap puts it back.
- [ ] A dated day from the trip file shows in Today on its date, with the outings it holds, and what the phone added follows it. A day that holds only spoken-for hours shows them without a writer's text.
- [ ] A day that is still open shows what is already set, its forecast with the time it was read, and the outings that suit it as thumbnails to add, under the trip file's own headings such as "On the way home". An outing ruled out for that day is named with the reason.
- [ ] Dated days still ahead are listed under Today, each with its forecast when it has one, and each opens as its own read. An open day that has passed is no longer listed.
- [ ] A trip with both a timetable and outings keeps its days in the top bar, with Outings after them, and an outing added to today shows at the end of today's page.
- [ ] One command takes an invented trip file all the way to a phone-size browser and checks what is on the screen.
- [ ] On your go-ahead your phone takes this version as an update, and you use it. It shows the first test trip if its file is ready, and the last finished trip if not. You measure from where you are on two different openings, to see whether the phone remembers your yes to location.

### Phase 11: No signal

**Review point:** stored state. The outside model tries to break it.

**Goal:** Let the app open with no signal and the whole trip in it, and have it say plainly when it is ready for that.

**Approach:** The phone keeps the app's own files, the trip and its encrypted pictures. The main choice: a phone keeps all of a trip's pictures, at one reading size and one small size, fetched quietly after the words. That is about 7 MB for a weekend of thirty pictures, and up to about 30 MB for a long trip.

- [ ] Once a trip has been opened with signal, all its words are on the phone. Its pictures follow without being asked for.
- [ ] A line counts the pictures as they arrive and says when the whole trip is on the phone. From then on the trip opens in airplane mode with every picture. Before then it opens with plain tiles for those still missing.
- [ ] An app closed half-way through carries on at the next open, and fetches no picture twice. A test closes it at several points.
- [ ] The old app, set up in the same browser after the new one has stored its trip, takes nothing from it: the new app still opens in airplane mode with every picture. A browser test does this in both orders.
- [ ] When the phone will store no more, the app says so and keeps the words and everything the traveller typed or marked. Pictures that did not fit still show while there is signal.
- [ ] Settings shows how many of the trip's pictures are on the phone, how much room they take, and when the trip was last updated.
- [ ] A phone that has the app but not yet the trip shows a plain message and a retry when there is no signal. A phone that has never opened the app shows the phone's own error page, which no web app can change.
- [ ] A wiped phone is back to a full trip after one paste of the link.
- [ ] On your phone, the last finished trip opens in airplane mode with every picture, also after you have opened the old app from its own icon. The room it takes is written down against the estimate above.

### Phase 12: Updates, and the second phone

**Review point:** stored state, and both phones use the app. The outside model tries to break it.

**Goal:** Prove that an update, a change of trip or a broken download never loses anything, and then put the app on both phones.

**Approach:** The app looks for something newer each time it opens with signal, and changes over only when what it fetched is whole. The main choice: the second phone joins only now, when yours has taken several updates with nothing lost. The old app stays beside it for as long as you like.

- [ ] An update to the trip arrives at the next open with signal, its words first. Pictures that did not change are not downloaded again.
- [ ] A new version of the app's own files takes over only when all of them have arrived. New trip data replaces the old only when it has arrived whole, opens with the key and is of a kind this version knows. Pictures no longer used leave the phone only after the new ones are there. A test cuts each of the three downloads half-way and finds the last whole version working.
- [ ] Data made for a newer app than the phone has is refused with a plain message, and the last good trip stays on screen.
- [ ] An outing that a traveller added to today, and that an update then changes or drops, is still in today, with a line that says what happened to it.
- [ ] Every stored item comes through each of these unchanged, by the storage test of phase 6.
- [ ] On your phone one trip gives way to another behind the same icon, with nothing for you to do but open it, and what you had typed or marked for the first is set aside and not lost. The time from finished trip file to phone is written down.
- [ ] One command puts the app and the trip back as they were before the last update, with a new commit and no force-push. What a phone stored in between stays. It is done once for real on your phone.
- [ ] The trip that the second phone will open first builds from its real trip file, passes its proof read and its photo edit, and is packed. On your go-ahead that phone adds the icon and pastes the link once.
- [ ] From then on, an update to the trip reaches `main` only as a change to the encrypted trip and its pictures. The publishing script refuses to push anything else.
- [ ] The old app still opens from its own icon on both phones.

### Phase 13: Ask, built against a stand-in

**Review point:** secrets and stored state. The outside model tries to break it.

**Goal:** Build the whole of Ask without spending anything: the field, the key, the conversation, and every way an answer can fail.

**Approach:** One Ask field takes typing or the keyboard's microphone, and a stand-in service plays Claude in the tests, so that each failure can be produced on demand. The main choice is decision 9: no server of ours, so the key stays on the phone.

- [ ] With no key the app is whole, and Ask says in one line how to add one. A trip can switch asking off. Until Ask is live the button is not shown.
- [ ] The key goes into a password field, so that the phone's password manager can offer it and a wiped phone needs one fill. Whether it does so in an app opened from an icon is for your phone to show (phase 14). The key is never in the repository, the trip data, a log or an error message. Tests search for a planted fake key.
- [ ] Against the stand-in an answer streams in. A refusal, a busy service, a wrong key, a spent limit, no signal and a cut-off answer each get a plain message and what to do next.
- [ ] Every question carries a limit on web searches: three to start with. A test reads it in the request.
- [ ] Answers appear as text, never as markup. A test feeds in an answer full of markup.
- [ ] Where an answer names a place in the plan, a button under the answer opens that place.
- [ ] The conversation stays on the phone, passes the storage test and can be cleared by the traveller.

### Phase 14: Ask, live

**Review point:** a paid API, input from strangers and private data. The outside model tries to break it.

**Goal:** Connect Ask to Claude and the web, and learn what an answer really costs and how long it takes.

**Approach:** The app calls Claude through Anthropic's own library, sends the plan with each question as one unchanging block, and keeps to the search limit of phase 13. The main choice: the spending limit is set in your Claude Console, and you choose again if the wait is poor.

- [ ] The plan is sent as one unchanging block, so that repeat questions are billed at the cached rate. A test shows the block is identical between questions, and in the live check the usage figures show that the second question read it from the cache.
- [ ] What is sent holds the plan and the knowledge pack, and nothing that the builder refuses in phase 4. The same check runs on it.
- [ ] Web sources are listed under an answer, and each link is one the search returned, never one the model wrote. Nothing a web page says can change what the app does.
- [ ] A question can carry where the phone is, so that "near here" works. This is off until the traveller switches it on beside the Ask field, and the position leaves the phone in no other way.
- [ ] An answer can be read aloud in the phone's own voice. The button is removed with a note if the phone stays silent.
- [ ] On your phone, in the app opened from its icon, the password manager offers the key. If it does not, the key is pasted once, and the line that asks for it says so.
- [ ] You confirm that the spending limit is set before the first live question.
- [ ] One live check on a phone: five real questions, with the wait and the cost of each written down. The first also shows whether your account takes calls from a web page. If the wait is poor, you get the numbers for a lighter setting and choose.

### Phase 15: The map

**Review point:** a major feature.

**Goal:** Show where the outings are, on the same screen as their list, without telling a map company where the trip is.

**Approach:** Map joins Today and Outings in the top bar as a second look at the same outings, with the map on top and the list under it. Shorelines, water, main roads and town names are cut from OpenStreetMap when the trip is built, simplified, and carried inside the encrypted data for the phone to draw. The main choice: no map tiles, which would name the region to an outside server on every open and fail with no signal.

- [ ] The builder cuts the outlines for the trip's area, and they add no more than 300 KB to the data. The OpenStreetMap credit shows on the map.
- [ ] Map sits after Outings in the top bar, and the app never opens on it.
- [ ] Each outing has a pin with its photograph, and its name where there is room. Outings too close together to tell apart share one pin with a count, named after the nearest town, and a tap goes closer. Names never lie over each other. The bed has its own mark, and outings already in today are marked on the map and in the list.
- [ ] The widest view shows a long trip as a row of stops, the same ones on a short screen as on a tall one. A test measures it at four sizes.
- [ ] A tap on a pin or on a row opens that outing in place under the map: its picture, its line and "Add to today" all in sight at once. The map moves to show it, and closing it puts the map back.
- [ ] The list under the map holds the outings in view, in the same order as Outings and narrowed by the same filters. When the traveller allows it, the phone's own position shows as a dot.
- [ ] The way positions are placed is unit-tested against known coordinates, and each real trip's map is checked by eye against a reference map before it is published.
- [ ] The map moves and zooms under one thumb, one button brings the whole trip back, and the list under it scrolls by itself.
- [ ] It works with no signal, and the app makes no request to any map service. A test watches the network.

### Phase 16: What is now and what is next

**Goal:** On a day with times, say what is now and what is next, correctly, each time the app is opened.

**Approach:** First reproduce the old fault in a test on the old code and prove its cause, then build the new line so that the same test passes. The main choice: the time is read afresh whenever the app comes to the front, and the line names the step you are on and the one after it.

- [ ] The old fault (the line falling behind after the phone slept) is reproduced on a copy of the old code, and its cause is stated in one sentence with the evidence.
- [ ] What is now and what is next are decided by pure functions of the plan and a clock. Unit tests cover before the trip, between steps, during a step, a suggested time, a fixed time, past midnight, the trip's time zone against the phone's, and after the trip.
- [ ] The same reproduction passes on the new app: the page sleeps for hours, wakes, and the line is right at once.
- [ ] The line sits under the top bar on the day that is today. It names the step you are on and the next step with its time, and a tap jumps to the step you are on. When a booked time is ahead, it says how long until it.
- [ ] On a day with times the app opens at the step you are on.
- [ ] On a trip with no timetable the line shows only on a dated day that has times.

### Phase 17: Maps lists in step

**Goal:** Give a place that was added straight into a Google Maps list a sure way into the trip file.

**Approach:** The buttons to the lists have been in the app since phase 8, and the app never edits a list. The main choice is decision 10: change runs one way, and a compare tool catches what was added on the day.

- [ ] A compare command takes the lists' present contents and reports what is in a list and not in the trip file, and the reverse. It is tested on invented lists and released with phase 18.
- [ ] A place found that way enters the trip file as an option at the next change, by the skill's logged-change steps.
- [ ] The skill's method says how a person looks at a list's link signed out, and where the day goes.
- [ ] A check finds no link that invites editing anywhere in the repository, the built data or the project's folders.

### Phase 18: The skill becomes a one-product skill

**Review point:** the end of a stage, and a change to the editorial process.

**Goal:** Make the skill describe and produce one product, so that no thread builds a guide page or a PDF again.

**Approach:** Rewrite only what one product forces: the table of outputs, the steps from building the guide to the freeze, the offline test, and the guide reference, which becomes the app reference. The main choice: the old builders move to the skill's archive and nothing is deleted.

- [ ] The table of outputs has one row for the trip app in place of Guide, Guide PDF and Voice companion. Essentials says where references live on each tier. The tiers and their tests are unchanged.
- [ ] The app reference covers build, check, proof, pack, preview and publish, and the three eye reviews: the proof read, the phone review from screenshots, and the photo edit, which also rules out generated pictures, because Wikimedia Commons holds some.
- [ ] A search finds no mention of the PDF, the guide page or the voice companion outside the archive and the changelog.
- [ ] The guide builder, its check, the PDF script, the companion builder and the agent script are in the skill's archive with their tests and assets, and a note says how to run them.
- [ ] The outside audit's third prompt reads the proof.
- [ ] The skill's remaining tests pass, and its three evals are rewritten for the app.
- [ ] A weekend trip goes from a finished trip file to both phones with no step by hand except the reviews, and with nothing for the travellers to do but open the app. It takes no more than about half a day. If it takes longer, the phase is not done until the cause is fixed or you have accepted the longer time.
- [ ] Version, archive and changelog are updated, and the three copies match as in phase 3.

### Phase 19: Close

**Review point:** the end of the build.

**Goal:** Leave nothing half-moved: the old app, the project's documents, and your own picture of how it works.

**Approach:** Retire the old app only on your yes, bring the documents up to date, and finish with your three sentences. The main choice: the old repository is made private and not deleted, because that can be undone.

- [ ] When you no longer want the old app, you get the one setting that makes its repository private. Its page, its history and its old encrypted trips leave public view, and nothing is deleted. A copy that somebody else has made cannot be called back. GitHub showed none when this plan was written.
- [ ] `check:public` passes on the whole new repository, its history included.
- [ ] A review of the whole app by a model from a different family is filed, and each finding is fixed or answered.
- [ ] The project's design decisions, roadmap and system map describe what was built, and are written back to SlipBox.
- [ ] The old voice agent and its keys are listed for the clean-up that the other project owns. Nothing of theirs is deleted here.
- [ ] The app is live on both phones, and you explain in three sentences how it fits together.

## Not yet proven

Each of these is reasoned from the code or the documentation and has not been tested. The phase named proves it before anything depends on it.

- The old app and the new one share one site address in Safari without disturbing each other (phases 6 and 11, in a browser). Opened from their icons, each is expected to keep its data apart (phases 7 and 11, on your phone).
- An app opened from its icon remembers a yes to location (phase 10), and is offered the key by the phone's password manager (phase 14). If not, location is asked for again and the key is pasted once.
- The pictures of a long trip, padding included, fit on a phone and scroll without filling its memory (phases 7 and 11).
- One trip gives way to the next behind the icon in about half a day, with none of the travellers' time (phases 12 and 18).
- Claude answers a phone directly, and the first words arrive quickly enough (phase 14). Checked while planning, with no key and no cost: its service accepts calls from a web page, and Anthropic's library runs in one at about 100 KB compressed. Some organisations' settings refuse such calls, so yours has to be tried.
- A follow-up question is billed at the cached rate (phase 14).
- Read aloud works in an installed web app on these phones (phase 14).
- The outlines for a wide region are right as well as small (phase 15). In the design a long coast took about 50 KB and read well, but the shore had to be pieced together from several outlines and mended by eye in three places.
- Only a phone can show how the app installs, behaves with no signal and sits under the keyboard. Those checks are yours, at phases 7, 10, 11, 12 and 14.

## Choices that are yours

Approving the plan accepts the recommendation in each. Say so if you want another.

1. **Where the new app lives.** A fresh repository, with an address and an icon of its own (recommended), or the present repository and address. The fresh one takes about five minutes of your time on GitHub, and each phone adds one icon. In return, nothing this build does can break the app you have now, your rule about public places holds for the whole of the new app, and the old history can leave public view when you are done with the old app. Staying put saves those five minutes, but the history stays public, and the change-over on both phones becomes the riskiest step of the build.
2. **Asking.** Claude from the phone with your own key (recommended), or no asking in the first version.
3. **Pictures no longer used.** Encrypted pictures of a trip that has left the app are listed for your yes each time a new trip is packed. That is the plan's default, because the other way is a standing permission to delete. Say so in words if you would rather they were removed without asking. Either way an encrypted copy stays in the repository's history.
4. **The order once both phones have the app.** Phases 13 to 17 can change order, except that phase 14 follows phase 13. The plan takes Ask first, then the map, and until Ask is live you ask in the Claude app, as now. Say if the map matters more.

## What needs you

- About five minutes on GitHub before the first look: make the new repository public and switch its site on. I create it, private, on your approval, and one tap adds it to this project. When the first look is ready I give you the two links with what to press.
- Your go-ahead each time something reaches `main`: the first look, the first working version, each phase after it, and each update to the trip. Asking for an update to the trip is the go-ahead for that update.
- The new private link, which waits in a private file: you open it on your phone and send it to the second phone yourself. Each phone adds the icon and pastes the link once.
- For Ask: link your plan's monthly API credit to a Claude Console organisation, give Ask its own workspace with a spending limit, make a key there, keep it in your password manager and fill it in once on each phone. The key is never pasted in a chat.
- Fourteen outside reviews, about US$25 in all by my estimate. Either you save one OpenAI key among the project's network secrets, and they run without you on credit you already have, or each runs through ChatGPT on your Mac with the Mac on and one Allow.
- One card to let the cloud environment reach OpenStreetMap's data, or I fetch the outlines once through the Mac's browser.
- For each of the two skill releases: one Allow for the Remote Control session that refreshes the Claude Code copy, and one prompt pasted into Chat.
- Your yes before the old app's repository is made private.

Approving this plan is also your yes to two things in it: creating the new repository in your GitHub account (phase 1), and a new data key and private link (phase 5).

## Later, not in this build

- A spoken conversation, and a paid voice for read aloud.
- Another service behind Ask, for a place where Claude cannot be reached.
- Passing "Add to today" from one phone to the other.
- Sorting outings by the weather: rain, cloud, wind and heat.
- A reading of the forecast and of closures on each morning of a trip, run on a schedule and sent to the phones without asking each time. Until then each update is asked for, the app says how old a reading is, and Ask can look.
- Several threads writing outings into one trip file at once. Until then each writes to its own file, and one editor moves them in.
- Outings grouped under headings of the editor's own.
- Pointing to a credited photograph that an earlier trip already holds, without fetching it again.
- A map for a trip with days.
- The two other ways to read a planned day that the design options tried: the whole day at a glance, and one step at a time.
- A second trip waiting behind the first, and an archive of past trips.
- Sharing the app with another household.
- A line that says what changed in the last update.
- Moving the skill into its own Git repository.

## How this plan is kept

The checklist is the final word on what is done. A box is ticked only when its test has run and the evidence has been shown. The build runs in its own thread, on Opus at max effort, with `AGENTS.md` as its instructions. At the end of each phase it explains in plain English what changed and why. Until it is approved this file sits on a branch of the present repository, and it moves to the new one with the first commit.
