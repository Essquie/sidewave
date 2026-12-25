Groovy

Setup (Termux): pkg update && pkg install python unzip ffmpeg ; termux-setup-storage
Install: unzip -o ~/storage/downloads/sidewave.zip -d ~
Run:     bash ~/sidewave/start.sh 127.0.0.1
Then publish it in a second Termux session with a Cloudflare tunnel:
   bash tunnel.sh          free address that changes each run (testing)
   bash tunnel.sh named    your permanent address (token from the Cloudflare dashboard, asked once)

Admin: the username you type at start-up. Create that account FIRST (before sharing the invite code);
it sees every song request under the Requests button, and can mark them added or delete them.

Accounts: people create their own account with the invite code you chose at start-up.
Share the code only with people you want to allow.
Accounts and playlists are stored in ~/sidewave/data/users.json. Back it up before updating;
unzipping over the folder keeps it. Passwords are stored hashed, never as plain text.
Share only music you have the right to share.

Security checklist (host phone)
- Use a long, unique invite code and 10+ character passwords (the admin account matters most).
- Keep Android, Termux (from F-Droid) and packages updated: pkg update && pkg upgrade
- Use a screen lock. Do not root the phone. Do not run other servers in Termux.
- Publish through a tunnel (Cloudflare or Tailscale) only. Never forward a router port.
- The tunnel token (~/.groovy-tunnel-token) is a secret: never share it. If it leaks, delete the tunnel in the dashboard.
- Back up ~/sidewave/data/users.json. Failed logins and wrong invite codes print in the Termux window.
- Too many failed logins from one address lock that address out for 10 minutes.

Listening parties
- Party button: start a party (you are the host) or join with a 6-character code or invite link.
- Exactly ONE phone in the party plays the sound. Anyone can pick which phone it is; all other phones are remotes.
- Anyone in the party can play, pause, seek anywhere, skip 10s forward/back, go to the next or previous song,
  and add songs to the shared queue. Only the host can end the party.
- Parties live in memory and end when the server restarts.
- A phone chosen remotely may need one tap on "Tap to start audio" (browser rule).
- "Choose speaker or headphones" works only in browsers that support it (mostly Chrome).

Look and feel
- Material You style, light and dark themes (button at the top right; remembered per device).
- Library tabs: Songs, Artists, Recent, Liked, Playlists. Artists come from "Artist - Title.mp3" file names,
  otherwise from the folder name. Recent is saved per account.
- Layout adapts: phone = bottom navigation + tap the mini player for the full player;
  tablet/desktop = side navigation rail + player bar.

Admin tools
- The admin sees a pencil button on every song: edit the song name and artist. Saved on the server, shown to everyone,
  and the library re-sorts by artist automatically. "Reset to file name" undoes it.
- Edits are kept in data/users.json together with accounts, so back that file up.

Party playback
- The playing phone tells the server when a song ends, so songs switch together without repeating the opening seconds.
- Small timing drift is corrected by nudging the speed; only large drift makes the player jump.

New in this version
- Home page: greeting, Continue listening card, personal playlists, artists, recently played. The Groovy logo is a Home button.
- Library tabs: Songs, Artists, Albums, Recent, Liked, Playlists. Songs can have several artists and an album (admin: pencil button).
- Shuffle: random order, no repeats until every song in the list has played, then a new round.
- Play on (device icon in the player): choose which of YOUR devices plays; the others become remotes (like Spotify Connect).
- Top bar: theme, quality (Auto / HD / Low), request a song, profile. Bottom bar: Home, Library, Playlists, Party.
- Profile page: first/last name, username, password. Admin also gets "Manage users" (reset password, suspend, delete).
- Desktop (900px and wider): sidebar (Browse Music / Library), breadcrumb + tabs on top, big hero card, album grids,
  full-width player bar with volume. At 1200px and wider a right panel adds a Now playing card with Playlists / Albums / Up next.

Updating from GitHub (phone)
- First time: git clone your repository to ~/sidewave, then copy your old data/ folder into it.
- Every update: bash ~/sidewave/update.sh   (then restart the server). It rolls back by itself if the new code is broken.
- data/, cache/ and secrets are listed in .gitignore. Never upload data/ to GitHub: it holds your accounts.

Speed notes
- Phones keep one request open (up to 4 s) and get changes the moment they happen, so switching the playing device,
  pausing from another phone, etc. is near-instant. The server allows up to 192 connections at once.
- If anyone listens on Low, the Low copy of the current and next song is made in the background ahead of time.

Latest changes
- Shuffle: plays every song of the list you are in once, then carries on with random songs from the whole library,
  and starts over when everything has played. It never stops and never plays the same song twice in a row.
- Seeking: dragging the bar only moves the bar; the song jumps once when you let go. In "Play on" and parties the
  playing phone jumps immediately. Songs can be kept privately by the browser for an hour (private, never by Cloudflare).
- Select button (next to search): tick several songs, then "Add to playlist". Duplicates are skipped.
- Playlists: delete is in a small three-dot menu.
- Smaller, calmer sizes throughout. The Groovy logo always goes Home. Lock-screen controls (play/pause/next/previous).

Parties (updated)
- Starting a party keeps playing the song you are listening to; the party starts with it, at the same spot.
- Two play modes (anyone in the party can switch): "All devices" = every phone plays in sync (default),
  "One device" = only the chosen phone plays and the others are remotes.
- A phone that reloads the page or loses its connection rejoins its party by itself.
- The song that is playing shows a small play/pause button in lists; tapping its row also pauses/resumes.

Phone look
- Deep purple glass style (dark) or lilac glass (light): big artwork card on Home, glass list panels, floating
  nav, and a full-screen player with artwork behind a glass control card (time left, shuffle, Play on).
- The desktop layout is unchanged (black with lime accents).

Look and feel (latest)
- Popups (party box, menus, selection bar) are solid on phones, so the text is easy to read; they slide up as sheets.
- Seek bar: a wavy line up to the knob (flows while a song plays), a straight line after it. Uses the theme colour.
- Smooth, springy motion everywhere: pages and lists glide in, buttons press down, hearts pop, sheets and the
  full-screen player slide away. Turned off automatically if the phone's "reduce motion" setting is on.
