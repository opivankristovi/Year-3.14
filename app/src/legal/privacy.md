# Privacy Policy

Effective date: {{EFFECTIVE_DATE}}

Year-3.14 is a piano rhythm game that works with your own MIDI keyboard. It is run by {{LEGAL_NAME}} ("we", "us"), based in {{COUNTRY}}. You can reach us at {{CONTACT_EMAIL}}.

The short version: the game runs on your device, your music files never leave it, an account is optional, and we use no ads, no analytics and no cookies.

## 1. What stays on your device

These things are stored only on your computer or in your browser. We never receive them.

- Your song library and every file you import (MIDI, MusicXML and similar).
- Hand splits, part assignments, bookmarks, recordings and your practice progress.
- Settings, calibration offsets, key bindings and language.
- Your sign-in session, if you sign in. In the desktop app it is kept in the keychain. In the browser it is kept in the browser's local storage.

Clearing your browser data or uninstalling the app removes this local data. We cannot restore it for you.

## 2. If you create an account

An account is optional. You only need one to post runs to leaderboards or play the daily challenge ranked. If you do sign up, we store:

- **Sign-in details.** Your email address (we send a one-time sign-in link, and there are no passwords) or your Discord account identifier and email address if you sign in with Discord.
- **Profile.** A display name you choose, an optional two-letter country code, your XP and level, and an optional Steam ID if you link Steam. Your display name, country code and rank are visible to other players on leaderboards.
- **Ranked runs.** Score, accuracy, note counts, combo, grade, speed, mode, time played, and a hash that identifies the chart. Runs the server rejects are deleted automatically after 30 days.
- **Replays.** For verified and flagged runs we keep a compressed log of your key presses (which key, and when). It does not contain the song's notes.
- **Reports.** If you report a run or a display name, we store your reason and your optional note.
- **Rate-limit counters.** To stop abuse we keep short-lived counters keyed to a hash of your IP address or account. They are purged hourly or daily. We do not store raw IP addresses in our database.

### What happens to song content when you submit a run

To check that a ranked run is honest, the app sends the playable notes of the chart along with your key presses. The server checks the notes against the chart's hash, re-scores your run, and then throws the notes away. They are never stored or logged. Your original files are never uploaded.

## 3. What we do not do

- No advertising and no ad networks.
- No analytics, tracking pixels or behavioural profiling.
- No cookies. The web version uses your browser's local storage and IndexedDB only for the local data described above.
- We do not sell your data.
- Crash reporting is not used yet. If we turn it on later, we will update this policy first and say what it collects.

## 4. Who processes data for us

We use these service providers. Each one only receives what it needs for the job listed.

| Provider | What it does | Data it handles |
| --- | --- | --- |
| Supabase | Database, sign-in, private replay storage and server functions | Account, profile, runs, replays, reports |
| Resend | Sends the one-time sign-in email | Your email address and the sign-in link |
| Discord | Optional "Sign in with Discord" | Discord identifier and email address, shared with your consent |
| Cloudflare | Hosting and content delivery for the browser version and downloads | Standard web request data such as IP address and browser type |
| Valve (Steam) | Steam build distribution, Steam sign-in ticket and achievements, only if you use the Steam build | Steam ID and the things Steam itself collects under Valve's policy |
| Sentry | Crash and error reports | Not used yet |

These providers have their own privacy policies for the data they collect directly from you, such as Discord at login.

## 5. Why we use your data

- To run the features you asked for (accounts and leaderboards). This is needed to provide the service you chose.
- To keep leaderboards fair and the service secure, for example by checking runs and limiting abuse. This is our legitimate interest.
- To answer you when you contact us.

## 6. How long we keep it

- Local data: until you remove it.
- Account, profile, runs and replays: until you delete your account.
- Rejected runs: 30 days.
- Rate-limit counters: hours to a day.
- Backups: our database host keeps routine backups for a short time (currently up to 7 days), so deleted data can remain there until those backups expire.

## 7. Your choices and rights

You can:

- **Delete your account** yourself at any time in Account, then "Delete my account". This immediately removes your replays and your sign-in record, which also removes your profile, runs, achievements and reports. Your local files and progress on your device stay as they are.
- **Ask for access or a copy.** Email us and we will send you the data we hold about you in a common file format. This is also how you export your data.
- **Ask us to correct** your data. You can change your display name in Account yourself.
- **Object to or limit** how we use your data, or ask for your data to be moved to another service.
- **Complain** to your local data protection authority if you think we handled your data wrongly.

If you live in the EU, UK or a similar region, these rights come from the GDPR or equivalent law. We aim to answer within 30 days. We may need to confirm that a request really comes from you.

## 8. Children

There is no minimum age for using Year-3.14. The app works offline without an account, and when you use it that way it collects nothing about you. The optional online account is different: children below the age of digital consent in their country (13 in the US; between 13 and 16 in the EU, depending on the country) need a parent's or guardian's permission to create an account. We do not check ages. If you believe a child has made an account without that permission, email us and we will delete it.

## 9. International transfers

Our providers operate in several countries, so your data may be processed outside the country where you live, including outside the EU or UK. Where the law requires it, we rely on safeguards such as the European Commission's standard contractual clauses or an adequacy decision.

## 10. Security

Data is sent over HTTPS. Sign-in uses one-time links or Discord, so we never hold a password. Replays are kept in a private storage bucket and access to account data is limited by database rules. No system is perfectly secure, and we cannot promise otherwise.

## 11. Changes to this policy

If we change this policy in a way that matters, we will update the effective date above and, for larger changes, show a notice in the app. Older versions are available on request.

## 12. Contact

{{LEGAL_NAME}}, {{COUNTRY}}

Email: {{CONTACT_EMAIL}}
