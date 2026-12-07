# Training Log: setup

There are three one-time steps, about 20 minutes in all:

1. Put the app online so your iPhone can open it.
2. Create a free Google sign-in key so the app can write to your Drive.
3. Connect the app's Drive folder to Obsidian.

Your workout data never passes through a server of mine or anyone else's. It lives on your phone, and the app copies it straight to your own Google Drive.

---

## 1. Put the app online (free, with GitHub Pages)

Google sign-in only works from an `https://` address, so the app needs a home on the web.

1. Create a free account at <https://github.com> if you don't have one.
2. Click **+ → New repository**. Name it `training-log`, set it to **Public** (free Pages hosting needs this; your workout data is never stored there, only the app's code), and click **Create repository**.
3. On the new repository page, click **uploading an existing file**. Drag in every file from this folder (`index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.json` and the three `.png` icons). You can leave out `SETUP.md`. Click **Commit changes**.
4. Go to **Settings → Pages**. Under *Branch*, choose `main` and `/ (root)`, then click **Save**.
5. After about a minute your app is live at **`https://YOUR-GITHUB-NAME.github.io/training-log/`**.

## 2. Create your Google sign-in key (OAuth Client ID)

1. Go to <https://console.cloud.google.com/> and sign in with the Google account whose Drive you use for Obsidian.
2. Create a project using the project picker at the top: **New project**, name it `Training Log`, then **Create**.
3. Turn on the Drive API: open <https://console.cloud.google.com/apis/library/drive.googleapis.com> and click **Enable**.
4. Set up the consent screen under **APIs & Services → OAuth consent screen** (labelled *Google Auth Platform* on newer consoles):
   - App name: `Training Log`. User support email: your email.
   - Audience: **External**.
   - Under **Audience → Test users**, add **your own Gmail address**.
5. Create the key under **Credentials → Create credentials → OAuth client ID** (or **Clients → Create client**):
   - Application type: **Web application**.
   - **Authorized JavaScript origins**: `https://YOUR-GITHUB-NAME.github.io`
   - **Authorized redirect URIs**: `https://YOUR-GITHUB-NAME.github.io/training-log/`. Include the trailing slash; this has to match exactly.
   - Click **Create**, then copy the **Client ID**. It ends in `.apps.googleusercontent.com`.

The app only asks for the `drive.file` permission, which means it can **only see and change files it created itself**. It can't read the rest of your Drive. When you sign in, Google will warn that the app "hasn't been verified". That's expected for a personal app: tap **Continue**.

## 3. Install on your iPhone and connect

1. Open your `https://…github.io/training-log/` address in **Safari**.
2. Tap **Share → Add to Home Screen**. From then on, open it from the home screen icon. It runs full-screen and works offline.
3. In the app, go to **Settings**, paste your Client ID, and tap **Connect Google Drive**. Sign in and allow access.
4. The app creates a **Training** folder in your Drive (you can rename it in Settings before you connect):

```
Training/
├── Training Dashboard.md   ← summary tables (needs the Dataview plugin)
├── training-data.json      ← full backup; "Restore from Drive backup" uses it
├── Workouts/  2026-12-07 Push Day.md, …
├── Exercises/ Bench Press.md, …   (full history of each lift)
└── Body/      2026-12-07.md, …   (weight + energy check-ins)
```

## 4. Connect to Obsidian

Your vault already lives in Google Drive, so:

1. Open <https://drive.google.com> and **move the `Training` folder into your vault folder**. The app keeps syncing after the move because it tracks the folder by its ID, not its location.
2. Let your usual Drive sync pull it into Obsidian.
3. In Obsidian, install the **Dataview** community plugin (Settings → Community plugins → Browse) so the dashboard tables work.

What you get in Obsidian:

- **Workout notes** have properties (`date`, `energy`, `bodyweight_kg`, `duration_min`, `working_sets`, `volume_kg`, `exercises`) and a table per exercise, with supersets grouped together.
- **Exercise notes** list every session you've done, your best set and estimated 1RM, each linked back to the workout note.
- **Tags** `#workout`, `#exercise` and `#body` let you write your own Dataview queries for planning.

The app writes the workout and exercise notes. If you change a workout in the app, its note is rewritten, so write your plans and reflections in your own notes and link to these ones.

---

## Things to know

- **Your data lives on the phone first.** Drive is a copy for Obsidian plus a backup. Logging works with no signal, and changes sync once you're back online.
- **Signing in again:** Google's sign-in lasts about an hour. When it has expired, the app briefly jumps to Google and back when it syncs. If Google needs you to sign in again, a yellow banner appears.
- **Rest timer:** it beeps and flashes when rest is over, but only while the app is open on screen. iOS pauses web apps in the background and when the phone is locked. "Keep screen on during workouts" in Settings helps, and silent mode mutes the beep.
- **If Google sign-in won't work from the home-screen app:** use **Share as Markdown note** on any workout and save it to Drive through the iPhone share sheet. Settings → **Export backup file** also works.
- **Updating the app:** upload the changed files to the same GitHub repository. Your phone picks them up the next time you open the app.
